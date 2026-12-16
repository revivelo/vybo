import { Router, type IRouter } from "express";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import {
  conversationsTable,
  db,
  likesTable,
  matchesTable,
  userPhotosTable,
  usersTable,
} from "@workspace/db";
import {
  GetConnectionsResponse,
  RemoveConnectionParams,
  RemoveConnectionResponse,
} from "@workspace/api-zod";
import {
  canUseDatingFeatures,
  isBlockedBetween,
  toDiscoveryProfile,
} from "../lib/dating";
import { validateResponse } from "../lib/response";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

type ConnectionMode = "DATING" | "FRIENDSHIP" | "PLANS";

function normalizeMode(raw: unknown): ConnectionMode | null {
  if (typeof raw !== "string") return null;
  const val = raw.trim().toUpperCase();
  if (val === "DATING" || val === "CITAS" || val === "CITA") return "DATING";
  if (val === "PLANS" || val === "PLANES" || val === "COMPANIONSHIP") return "PLANS";
  if (val === "FRIENDSHIP" || val === "AMISTAD") return "FRIENDSHIP";
  return null;
}

function resolveConnectionModes(
  likeRows: Array<Record<string, unknown>>,
  viewerIntentions: unknown,
  otherIntentions: unknown,
): ConnectionMode[] {
  const found = new Set<ConnectionMode>();

  // 1. Modos guardados en likesTable entre ambos usuarios (si la tabla tiene mode/intent)
  for (const row of likeRows) {
    const candidate = row.mode ?? row.intent ?? row.connectionMode;
    const normalized = normalizeMode(candidate);
    if (normalized) found.add(normalized);
  }

  // 2. Si likesTable no guarda modo, usar la intersección de relationshipIntentions
  if (found.size === 0 && Array.isArray(viewerIntentions) && Array.isArray(otherIntentions)) {
    const viewerSet = new Set(
      viewerIntentions.map(normalizeMode).filter((m): m is ConnectionMode => m !== null),
    );
    for (const item of otherIntentions) {
      const normalized = normalizeMode(item);
      if (normalized && viewerSet.has(normalized)) {
        found.add(normalized);
      }
    }
  }

  // 3. Respaldo con las intenciones declaradas del otro perfil
  if (found.size === 0 && Array.isArray(otherIntentions)) {
    for (const item of otherIntentions) {
      const normalized = normalizeMode(item);
      if (normalized) found.add(normalized);
    }
  }

  return found.size > 0 ? Array.from(found) : ["FRIENDSHIP"];
}

router.get("/connections", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const [viewer] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, viewerId))
    .limit(1);
  if (!viewer || !canUseDatingFeatures(viewer)) {
    res.status(403).json({ error: "Complete verification to view connections." });
    return;
  }

  const matches = await db
    .select()
    .from(matchesTable)
    .where(
      and(
        eq(matchesTable.status, "ACTIVE"),
        or(
          eq(matchesTable.userA, viewerId),
          eq(matchesTable.userB, viewerId),
        ),
      ),
    )
    .orderBy(desc(matchesTable.createdAt))
    .limit(100);
  if (matches.length === 0) {
    res.json(validateResponse(GetConnectionsResponse, []));
    return;
  }

  const otherIds = matches.map((match) =>
    match.userA === viewerId ? match.userB : match.userA,
  );
  const matchIds = matches.map((match) => match.id);
  const [otherUsers, conversations, photoRows, mutualLikes] = await Promise.all([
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
      })
      .from(usersTable)
      .where(inArray(usersTable.id, otherIds)),
    db
      .select()
      .from(conversationsTable)
      .where(
        and(
          inArray(conversationsTable.matchId, matchIds),
          isNull(conversationsTable.deletedAt),
        ),
      ),
    db
      .select({
        userId: userPhotosTable.userId,
        dataUri: userPhotosTable.dataUri,
        isAvatar: userPhotosTable.isAvatar,
      })
      .from(userPhotosTable)
      .where(inArray(userPhotosTable.userId, otherIds))
      .orderBy(
        desc(userPhotosTable.isAvatar),
        asc(userPhotosTable.sortOrder),
        asc(userPhotosTable.createdAt),
      ),
    db
      .select()
      .from(likesTable)
      .where(
        or(
          and(
            eq(likesTable.actorId, viewerId),
            inArray(likesTable.targetId, otherIds),
          ),
          and(
            inArray(likesTable.actorId, otherIds),
            eq(likesTable.targetId, viewerId),
          ),
        ),
      ),
  ]);

  const otherById = new Map(otherUsers.map((user) => [user.id, user]));
  const conversationByMatch = new Map(
    conversations.map((conversation) => [conversation.matchId, conversation]),
  );
  const primaryPhotoByUser = new Map<string, string>();
  for (const row of photoRows) {
    if (!primaryPhotoByUser.has(row.userId)) {
      primaryPhotoByUser.set(row.userId, row.dataUri);
    }
  }

  const likesByOtherUser = new Map<string, Array<Record<string, unknown>>>();
  for (const like of mutualLikes) {
    const otherId = like.actorId === viewerId ? like.targetId : like.actorId;
    const list = likesByOtherUser.get(otherId) ?? [];
    list.push(like as Record<string, unknown>);
    likesByOtherUser.set(otherId, list);
  }

  const blockedPairs = await Promise.all(
    otherIds.map(async (otherId) => [
      otherId,
      await isBlockedBetween(viewerId, otherId),
    ] as const),
  );
  const blockedIds = new Set(
    blockedPairs.filter(([, blocked]) => blocked).map(([otherId]) => otherId),
  );

  const results = matches.flatMap((match) => {
    const profileId = match.userA === viewerId ? match.userB : match.userA;
    const profile = otherById.get(profileId);
    const conversation = conversationByMatch.get(match.id);
    if (
      !profile ||
      profile.verificationStatus !== "VERIFIED" ||
      blockedIds.has(profileId) ||
      !conversation
    ) {
      return [];
    }

    const modes = resolveConnectionModes(
      likesByOtherUser.get(profileId) ?? [],
      viewer.relationshipIntentions,
      profile.relationshipIntentions,
    );

    const baseProfile = toDiscoveryProfile(profile, "WITHIN_YOUR_PREFERENCES");
    return [
      {
        matchId: match.id,
        conversationId: conversation.id,
        mode: modes[0],
        modes,
        profile: {
          ...baseProfile,
          photoUrl: primaryPhotoByUser.get(profile.id) ?? baseProfile.photoUrl ?? null,
        },
        connectedAt: match.createdAt,
      },
    ];
  });

  res.json(validateResponse(GetConnectionsResponse, results));
});

router.delete(
  "/connections/:matchId",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = RemoveConnectionParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid connection." });
      return;
    }
    const viewerId = req.auth!.userId;
    const updated = await db.transaction(async (tx) => {
      const [match] = await tx
        .update(matchesTable)
        .set({ status: "UNMATCHED", updatedAt: new Date() })
        .where(
          and(
            eq(matchesTable.id, params.data.matchId),
            eq(matchesTable.status, "ACTIVE"),
            or(
              eq(matchesTable.userA, viewerId),
              eq(matchesTable.userB, viewerId),
            ),
          ),
        )
        .returning({
          id: matchesTable.id,
          userA: matchesTable.userA,
          userB: matchesTable.userB,
        });
      if (!match) return null;

      await tx
        .update(conversationsTable)
        .set({ deletedAt: new Date() })
        .where(eq(conversationsTable.matchId, match.id));

      await tx
        .delete(likesTable)
        .where(
          or(
            and(
              eq(likesTable.actorId, match.userA),
              eq(likesTable.targetId, match.userB),
            ),
            and(
              eq(likesTable.actorId, match.userB),
              eq(likesTable.targetId, match.userA),
            ),
          ),
        );

      return match;
    });

    if (!updated) {
      res.status(404).json({ error: "Connection is unavailable." });
      return;
    }

    res.json(validateResponse(RemoveConnectionResponse, { ok: true }));
  },
);

export default router;