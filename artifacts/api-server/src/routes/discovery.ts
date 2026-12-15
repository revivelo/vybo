import { Router, type IRouter } from "express";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  ne,
  or,
} from "drizzle-orm";
import {
  blocksTable,
  conversationsTable,
  db,
  likesTable,
  matchesTable,
  passesTable,
  userPhotosTable,
  userPreferencesTable,
  usersTable,
} from "@workspace/db";
import {
  DecideOnProfileBody,
  DecideOnProfileParams,
  DecideOnProfileResponse,
  GetDiscoverProfilesQueryParams,
  GetDiscoverProfilesResponse,
} from "@workspace/api-zod";
import {
  canUseDatingFeatures,
  isBlockedBetween,
  toDiscoveryProfile,
} from "../lib/dating";
import { ageFromBirthDate, validateResponse } from "../lib/response";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

const VALID_MODES = [
  "friendship",
  "dating",
  "plans",
  "companionship",
  "relationship",
  "open",
] as const;
type DiscoverMode = (typeof VALID_MODES)[number];

interface PreferencesWithDistance {
  ageMin?: number | null;
  ageMax?: number | null;
  relationshipIntentions?: string[] | null;
  maxDistanceKm?: number | null;
  strictDistance?: boolean | null;
}

function parseDiscoverMode(raw: unknown): DiscoverMode | "all" {
  const value = String(raw ?? "all").trim().toLowerCase();
  if (!value || value === "all" || value === "todo") return "all";
  if (value === "amigos" || value === "friends") return "friendship";
  if (value === "citas" || value === "date") return "dating";
  if (value === "compania" || value === "compañia") return "companionship";
  return (VALID_MODES as readonly string[]).includes(value)
    ? (value as DiscoverMode)
    : "all";
}

function matchesModeFilter(
  candidateIntentions: string[],
  selectedMode: DiscoverMode | "all",
): boolean {
  if (selectedMode === "all") return true;
  if (selectedMode === "plans") {
    return (
      candidateIntentions.includes("plans") ||
      candidateIntentions.includes("companionship") ||
      candidateIntentions.includes("friendship") ||
      candidateIntentions.includes("open")
    );
  }
  if (selectedMode === "friendship") {
    return (
      candidateIntentions.includes("friendship") ||
      candidateIntentions.includes("companionship") ||
      candidateIntentions.includes("open")
    );
  }
  if (selectedMode === "dating") {
    return (
      candidateIntentions.includes("dating") ||
      candidateIntentions.includes("relationship")
    );
  }
  return candidateIntentions.includes(selectedMode);
}

function normalizeCity(city?: string | null): string {
  if (!city) return "";
  return city
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

function proximityScore(
  viewerCity: string,
  candidateCity?: string | null,
): number {
  if (!viewerCity) return 1;
  const normalizedCandidate = normalizeCity(candidateCity);
  if (!normalizedCandidate) return 2;
  if (normalizedCandidate === viewerCity) return 0;
  if (
    normalizedCandidate.includes(viewerCity) ||
    viewerCity.includes(normalizedCandidate)
  ) {
    return 1;
  }
  return 2;
}

router.get("/discover", requireAuth, async (req, res): Promise<void> => {
  const query = GetDiscoverProfilesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Invalid recommendation limit." });
    return;
  }

  const activeMode = parseDiscoverMode(req.query.mode);

  const [viewer] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.auth!.userId))
    .limit(1);
  if (
    !viewer ||
    !canUseDatingFeatures(viewer) ||
    viewer.visibility !== "ACTIVE"
  ) {
    res.status(403).json({ error: "Complete verification before discovery." });
    return;
  }

  const [rawPreferences] = await db
    .select()
    .from(userPreferencesTable)
    .where(eq(userPreferencesTable.userId, viewer.id))
    .limit(1);
  const preferences = rawPreferences as PreferencesWithDistance | undefined;

  const [likedRows, passedRows, blockRows, matchRows, candidates] =
    await Promise.all([
      db
        .select({
          profileId: likesTable.targetId,
          intentMode: likesTable.intentMode,
        })
        .from(likesTable)
        .where(eq(likesTable.actorId, viewer.id)),
      db
        .select({ profileId: passesTable.targetId })
        .from(passesTable)
        .where(eq(passesTable.actorId, viewer.id)),
      db
        .select({
          blockerId: blocksTable.blockerId,
          blockedId: blocksTable.blockedId,
        })
        .from(blocksTable)
        .where(
          or(
            eq(blocksTable.blockerId, viewer.id),
            eq(blocksTable.blockedId, viewer.id),
          ),
        ),
      db
        .select({
          userA: matchesTable.userA,
          userB: matchesTable.userB,
          intentMode: matchesTable.intentMode,
          status: matchesTable.status,
        })
        .from(matchesTable)
        .where(
          or(
            eq(matchesTable.userA, viewer.id),
            eq(matchesTable.userB, viewer.id),
          ),
        ),
      db
        .select()
        .from(usersTable)
        .where(
          and(
            ne(usersTable.id, viewer.id),
            eq(usersTable.verificationStatus, "VERIFIED"),
            eq(usersTable.onboardingCompleted, true),
            eq(usersTable.visibility, "ACTIVE"),
          ),
        )
        .orderBy(desc(usersTable.updatedAt))
        .limit(150),
    ]);

  const likedPairs = new Set(
    likedRows.map((row) => `${row.profileId}:${row.intentMode ?? "friendship"}`),
  );
  const passedIds = new Set(passedRows.map((row) => row.profileId));
  const blockedIds = new Set(
    blockRows.map((row) =>
      row.blockerId === viewer.id ? row.blockedId : row.blockerId,
    ),
  );

  const activeMatchPairs = new Set<string>();
  const activeMatchAnyModeIds = new Set<string>();
  const endedMatchIds = new Set<string>();
  for (const m of matchRows) {
    const otherId = m.userA === viewer.id ? m.userB : m.userA;
    if (m.status === "ACTIVE") {
      activeMatchAnyModeIds.add(otherId);
      activeMatchPairs.add(`${otherId}:${m.intentMode ?? "friendship"}`);
    } else {
      endedMatchIds.add(otherId);
    }
  }

  const minAge = preferences?.ageMin ?? 18;
  const maxAge = preferences?.ageMax ?? 99;
  const maxDistanceKm = preferences?.maxDistanceKm ?? 50;
  const strictDistance = Boolean(preferences?.strictDistance);
  const intentionPreferences = preferences?.relationshipIntentions ?? [];
  const viewerCity = normalizeCity(viewer.city);

  const viewerRecord = viewer as Record<string, unknown>;
  const viewerLat =
    typeof viewerRecord.latitude === "number" ? viewerRecord.latitude : null;
  const viewerLon =
    typeof viewerRecord.longitude === "number" ? viewerRecord.longitude : null;

  const getDistanceKm = (
    candidate: (typeof candidates)[number],
  ): number | null => {
    const candRecord = candidate as Record<string, unknown>;
    const candLat =
      typeof candRecord.latitude === "number" ? candRecord.latitude : null;
    const candLon =
      typeof candRecord.longitude === "number" ? candRecord.longitude : null;

    if (
      viewerLat !== null &&
      viewerLon !== null &&
      candLat !== null &&
      candLon !== null
    ) {
      return haversineDistanceKm(viewerLat, viewerLon, candLat, candLon);
    }
    return null;
  };

  const filteredCandidates = candidates
    .filter((candidate) => {
      if (blockedIds.has(candidate.id)) return false;
      if (passedIds.has(candidate.id)) return false;

      if (activeMode === "all") {
        if (activeMatchAnyModeIds.has(candidate.id)) return false;
      } else {
        if (
          likedPairs.has(`${candidate.id}:${activeMode}`) ||
          activeMatchPairs.has(`${candidate.id}:${activeMode}`)
        ) {
          return false;
        }
      }

      if (!matchesModeFilter(candidate.relationshipIntentions, activeMode)) {
        return false;
      }

      const distanceKm = getDistanceKm(candidate);
      const cityProx = proximityScore(viewerCity, candidate.city);
      const isWithinRadius =
        distanceKm !== null ? distanceKm <= maxDistanceKm : cityProx <= 1;

      if (endedMatchIds.has(candidate.id)) {
        const isNearbyOrSameCity =
          distanceKm !== null
            ? distanceKm <= maxDistanceKm
            : Boolean(viewerCity) && cityProx <= 1;
        if (!isNearbyOrSameCity) return false;
      }

      if (strictDistance && !isWithinRadius) {
        return false;
      }

      const age = ageFromBirthDate(candidate.dateOfBirth);
      if (age < minAge || age > maxAge) return false;
      if (
        activeMode === "all" &&
        intentionPreferences.length > 0 &&
        !candidate.relationshipIntentions.some((intention) =>
          intentionPreferences.includes(intention),
        )
      ) {
        return false;
      }
      return true;
    })
   .sort((a, b) => {
      const distA = getDistanceKm(a);
      const distB = getDistanceKm(b);

      if (distA !== null && distB !== null) {
        const insideA = distA <= maxDistanceKm ? 0 : 1;
        const insideB = distB <= maxDistanceKm ? 0 : 1;
        if (insideA !== insideB) return insideA - insideB;
        if (Math.abs(distA - distB) > 1) return distA - distB;
      } else {
        const proxDiff =
          proximityScore(viewerCity, a.city) - proximityScore(viewerCity, b.city);
        if (proxDiff !== 0) return proxDiff;
      }

      return b.updatedAt.getTime() - a.updatedAt.getTime();
    })
    .slice(0, query.data.limit ?? 12);

  const candidateIds = filteredCandidates.map((c) => c.id);
  const photoRows =
    candidateIds.length > 0
      ? await db
          .select({
            userId: userPhotosTable.userId,
            dataUri: userPhotosTable.dataUri,
            isAvatar: userPhotosTable.isAvatar,
          })
          .from(userPhotosTable)
          .where(inArray(userPhotosTable.userId, candidateIds))
          .orderBy(
            desc(userPhotosTable.isAvatar),
            asc(userPhotosTable.sortOrder),
            asc(userPhotosTable.createdAt),
          )
      : [];

  const primaryPhotoByUser = new Map<string, string>();
  for (const row of photoRows) {
    if (!primaryPhotoByUser.has(row.userId)) {
      primaryPhotoByUser.set(row.userId, row.dataUri);
    }
  }

  const results = filteredCandidates.map((candidate) => {
    const sharesIntentions = candidate.relationshipIntentions.some(
      (intention) => viewer.relationshipIntentions.includes(intention),
    );
    const sharesInterests = candidate.interests.some((interest) =>
      viewer.interests.includes(interest),
    );
    const reason = sharesIntentions
      ? "SIMILAR_INTENTIONS"
      : sharesInterests
        ? "SHARED_INTERESTS"
        : "WITHIN_YOUR_PREFERENCES";

    const baseProfile = toDiscoveryProfile(candidate, reason);
    return {
      ...baseProfile,
      photoUrl:
        primaryPhotoByUser.get(candidate.id) ?? baseProfile.photoUrl ?? null,
    };
  });

  res.json(validateResponse(GetDiscoverProfilesResponse, results));
});

router.post(
  "/discover/:profileId/decision",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = DecideOnProfileParams.safeParse(req.params);
    const body = DecideOnProfileBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid profile decision." });
      return;
    }

    const rawIntentMode = (req.body as Record<string, unknown> | undefined)
      ?.intentMode;
    const parsedMode = parseDiscoverMode(rawIntentMode);
    const effectiveMode: DiscoverMode =
      parsedMode === "all" ? "friendship" : parsedMode;

    const viewerId = req.auth!.userId;
    const targetId = params.data.profileId;
    if (viewerId === targetId) {
      res.status(404).json({ error: "Profile is unavailable." });
      return;
    }

    const [viewer, target] = await Promise.all([
      db.select().from(usersTable).where(eq(usersTable.id, viewerId)).limit(1),
      db.select().from(usersTable).where(eq(usersTable.id, targetId)).limit(1),
    ]);
    const actor = viewer[0];
    const candidate = target[0];
    if (
      !actor ||
      !canUseDatingFeatures(actor) ||
      actor.visibility !== "ACTIVE" ||
      !candidate ||
      !canUseDatingFeatures(candidate) ||
      candidate.visibility !== "ACTIVE" ||
      (await isBlockedBetween(viewerId, targetId))
    ) {
      res.status(404).json({ error: "Profile is unavailable." });
      return;
    }

    if (body.data.decision === "PASS") {
      await db
        .delete(likesTable)
        .where(
          and(
            eq(likesTable.actorId, viewerId),
            eq(likesTable.targetId, targetId),
          ),
        );
      await db
        .insert(passesTable)
        .values({ actorId: viewerId, targetId })
        .onConflictDoNothing();
      res.json(validateResponse(DecideOnProfileResponse, { matched: false }));
      return;
    }

    const matched = await db.transaction(async (tx) => {
      await tx
        .insert(likesTable)
        .values({
          actorId: viewerId,
          targetId,
          intentMode: effectiveMode,
        })
        .onConflictDoNothing();

      // Solo se hace match si la otra persona dio like en el mismo modo de conexión
      const [mutualLike] = await tx
        .select({ id: likesTable.id })
        .from(likesTable)
        .where(
          and(
            eq(likesTable.actorId, targetId),
            eq(likesTable.targetId, viewerId),
            eq(likesTable.intentMode, effectiveMode),
          ),
        )
        .limit(1);
      if (!mutualLike) return false;

      const userA = viewerId < targetId ? viewerId : targetId;
      const userB = viewerId < targetId ? targetId : viewerId;

      const [existingMatch] = await tx
        .select()
        .from(matchesTable)
        .where(
          and(
            eq(matchesTable.userA, userA),
            eq(matchesTable.userB, userB),
            eq(matchesTable.intentMode, effectiveMode),
          ),
        )
        .limit(1);

      let match = existingMatch;
      if (existingMatch) {
        if (existingMatch.status !== "ACTIVE") {
          const [reactivated] = await tx
            .update(matchesTable)
            .set({ status: "ACTIVE", updatedAt: new Date() })
            .where(eq(matchesTable.id, existingMatch.id))
            .returning();
          match = reactivated;
        }
      } else {
        const [inserted] = await tx
          .insert(matchesTable)
          .values({
            userA,
            userB,
            intentMode: effectiveMode,
            status: "ACTIVE",
          })
          .returning();
        match = inserted;
      }

      if (!match) return false;

      await tx
        .insert(conversationsTable)
        .values({ matchId: match.id })
        .onConflictDoUpdate({
          target: conversationsTable.matchId,
          set: { deletedAt: null },
        });
      return true;
    });

    res.json(validateResponse(DecideOnProfileResponse, { matched }));
  },
);

export default router;