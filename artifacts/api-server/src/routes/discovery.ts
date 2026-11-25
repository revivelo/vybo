import { Router, type IRouter } from "express";
import {
  and,
  desc,
  eq,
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

router.get("/discover", requireAuth, async (req, res): Promise<void> => {
  const query = GetDiscoverProfilesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Invalid recommendation limit." });
    return;
  }

  const [viewer] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.auth!.userId))
    .limit(1);
  if (!viewer || !canUseDatingFeatures(viewer) || viewer.visibility !== "ACTIVE") {
    res.status(403).json({ error: "Complete verification before discovery." });
    return;
  }

  const [preferences] = await db
    .select()
    .from(userPreferencesTable)
    .where(eq(userPreferencesTable.userId, viewer.id))
    .limit(1);
  const [likedRows, passedRows, blockRows, candidates] = await Promise.all([
    db
      .select({ profileId: likesTable.targetId })
      .from(likesTable)
      .where(eq(likesTable.actorId, viewer.id)),
    db
      .select({ profileId: passesTable.targetId })
      .from(passesTable)
      .where(eq(passesTable.actorId, viewer.id)),
    db
      .select({ blockerId: blocksTable.blockerId, blockedId: blocksTable.blockedId })
      .from(blocksTable)
      .where(
        or(
          eq(blocksTable.blockerId, viewer.id),
          eq(blocksTable.blockedId, viewer.id),
        ),
      ),
    db
      .select({
        id: usersTable.id,
        displayName: usersTable.displayName,
        dateOfBirth: usersTable.dateOfBirth,
        showAge: usersTable.showAge,
        city: usersTable.city,
        showCity: usersTable.showCity,
        bio: usersTable.bio,
        relationshipIntentions: usersTable.relationshipIntentions,
        interests: usersTable.interests,
        verificationStatus: usersTable.verificationStatus,
        onboardingCompleted: usersTable.onboardingCompleted,
        visibility: usersTable.visibility,
        updatedAt: usersTable.updatedAt,
      })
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

  const excludedIds = new Set([
    ...likedRows.map((row) => row.profileId),
    ...passedRows.map((row) => row.profileId),
    ...blockRows.map((row) =>
      row.blockerId === viewer.id ? row.blockedId : row.blockerId,
    ),
  ]);
  const minAge = preferences?.ageMin ?? 18;
  const maxAge = preferences?.ageMax ?? 99;
  const intentionPreferences = preferences?.relationshipIntentions ?? [];

  const results = candidates
    .filter((candidate) => {
      if (excludedIds.has(candidate.id)) return false;
      const age = ageFromBirthDate(candidate.dateOfBirth);
      if (age < minAge || age > maxAge) return false;
      if (
        intentionPreferences.length > 0 &&
        !candidate.relationshipIntentions.some((intention) =>
          intentionPreferences.includes(intention),
        )
      ) {
        return false;
      }
      return true;
    })
    .slice(0, query.data.limit ?? 12)
    .map((candidate) => {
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
      return toDiscoveryProfile(candidate, reason);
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
        .insert(passesTable)
        .values({ actorId: viewerId, targetId })
        .onConflictDoNothing();
      res.json(validateResponse(DecideOnProfileResponse, { matched: false }));
      return;
    }

    const matched = await db.transaction(async (tx) => {
      await tx
        .insert(likesTable)
        .values({ actorId: viewerId, targetId })
        .onConflictDoNothing();

      const [mutualLike] = await tx
        .select({ id: likesTable.id })
        .from(likesTable)
        .where(
          and(
            eq(likesTable.actorId, targetId),
            eq(likesTable.targetId, viewerId),
          ),
        )
        .limit(1);
      if (!mutualLike) return false;

      const userA = viewerId < targetId ? viewerId : targetId;
      const userB = viewerId < targetId ? targetId : viewerId;
      const [insertedMatch] = await tx
        .insert(matchesTable)
        .values({ userA, userB, status: "ACTIVE" })
        .onConflictDoNothing()
        .returning();
      const [match] = insertedMatch
        ? [insertedMatch]
        : await tx
            .select()
            .from(matchesTable)
            .where(
              and(
                eq(matchesTable.userA, userA),
                eq(matchesTable.userB, userB),
                eq(matchesTable.status, "ACTIVE"),
              ),
            )
            .limit(1);
      if (!match) return false;

      await tx
        .insert(conversationsTable)
        .values({ matchId: match.id })
        .onConflictDoNothing();
      return true;
    });

    res.json(validateResponse(DecideOnProfileResponse, { matched }));
  },
);

export default router;
