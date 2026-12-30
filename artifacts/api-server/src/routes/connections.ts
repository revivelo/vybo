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

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ConnectionMode = "DATING" | "FRIENDSHIP" | "PLANS";

function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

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

  for (const row of likeRows) {
    const candidate = row.intentMode;
    const normalized = normalizeMode(candidate);
    if (normalized) found.add(normalized);
  }

  if (
    found.size === 0 &&
    Array.isArray(viewerIntentions) &&
    Array.isArray(otherIntentions)
  ) {
    const viewerSet = new Set(
      viewerIntentions
        .map(normalizeMode)
        .filter((m): m is ConnectionMode => m !== null),
    );
    for (const item of otherIntentions) {
      const normalized = normalizeMode(item);
      if (normalized && viewerSet.has(normalized)) {
        found.add(normalized);
      }
    }
  }

  if (found.size === 0 && Array.isArray(otherIntentions)) {
    for (const item of otherIntentions) {
      const normalized = normalizeMode(item);
      if (normalized) found.add(normalized);
    }
  }

  return found.size > 0 ? Array.from(found) : ["FRIENDSHIP"];
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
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
        or(eq(matchesTable.userA, viewerId), eq(matchesTable.userB, viewerId)),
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
    otherIds.map(
      async (otherId) =>
        [otherId, await isBlockedBetween(viewerId, otherId)] as const,
    ),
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
          photoUrl:
            primaryPhotoByUser.get(profile.id) ?? baseProfile.photoUrl ?? null,
        },
        connectedAt: match.createdAt,
      },
    ];
  });

  res.json(validateResponse(GetConnectionsResponse, results));
});

router.get(
  "/connections/requests",
  requireAuth,
  async (req, res): Promise<void> => {
    const viewerId = req.auth!.userId;
    const [viewer] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, viewerId))
      .limit(1);
    if (!viewer || !canUseDatingFeatures(viewer)) {
      res.status(403).json({ error: "Complete verification to view requests." });
      return;
    }

    const [activeMatches, relatedLikes] = await Promise.all([
      db
        .select({ userA: matchesTable.userA, userB: matchesTable.userB })
        .from(matchesTable)
        .where(
          and(
            eq(matchesTable.status, "ACTIVE"),
            or(eq(matchesTable.userA, viewerId), eq(matchesTable.userB, viewerId)),
          ),
        ),
      db
        .select()
        .from(likesTable)
        .where(
          or(eq(likesTable.actorId, viewerId), eq(likesTable.targetId, viewerId)),
        )
        .orderBy(desc(likesTable.createdAt))
        .limit(200),
    ]);

    const matchedPairs = new Set(
      activeMatches.map((m) => pairKey(m.userA, m.userB)),
    );

    const candidates = relatedLikes.filter((like) => {
      const otherId = like.actorId === viewerId ? like.targetId : like.actorId;
      return (
        otherId !== viewerId && !matchedPairs.has(pairKey(viewerId, otherId))
      );
    });

    const otherIds = Array.from(
      new Set(
        candidates.map((like) =>
          like.actorId === viewerId ? like.targetId : like.actorId,
        ),
      ),
    );

    if (otherIds.length === 0) {
      res.json({ outgoing: [], incoming: [] });
      return;
    }

    const [otherUsers, photoRows, blockedPairs] = await Promise.all([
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
      Promise.all(
        otherIds.map(
          async (otherId) =>
            [otherId, await isBlockedBetween(viewerId, otherId)] as const,
        ),
      ),
    ]);

    const otherById = new Map(otherUsers.map((user) => [user.id, user]));
    const blockedIds = new Set(
      blockedPairs.filter(([, blocked]) => blocked).map(([otherId]) => otherId),
    );
    const primaryPhotoByUser = new Map<string, string>();
    for (const row of photoRows) {
      if (!primaryPhotoByUser.has(row.userId)) {
        primaryPhotoByUser.set(row.userId, row.dataUri);
      }
    }

    const outgoing: Array<Record<string, unknown>> = [];
    const incoming: Array<Record<string, unknown>> = [];

    for (const like of candidates) {
      const isOutgoing = like.actorId === viewerId;
      const otherId = isOutgoing ? like.targetId : like.actorId;
      const profile = otherById.get(otherId);
      if (
        !profile ||
        profile.verificationStatus !== "VERIFIED" ||
        blockedIds.has(otherId)
      ) {
        continue;
      }

      const modes = resolveConnectionModes(
        [like as Record<string, unknown>],
        viewer.relationshipIntentions,
        profile.relationshipIntentions,
      );
      const baseProfile = toDiscoveryProfile(profile, "WITHIN_YOUR_PREFERENCES");
      const entry = {
        requestId: like.id,
        status: isOutgoing ? "PENDING" : "RECEIVED",
        direction: isOutgoing ? "OUTGOING" : "INCOMING",
        mode: modes[0],
        modes,
        createdAt: like.createdAt,
        profile: {
          ...baseProfile,
          photoUrl:
            primaryPhotoByUser.get(profile.id) ?? baseProfile.photoUrl ?? null,
        },
      };

      if (isOutgoing) outgoing.push(entry);
      else incoming.push(entry);
    }

    res.json({ outgoing, incoming });
  },
);

router.post(
  "/connections/requests/:requestId/accept",
  requireAuth,
  async (req, res): Promise<void> => {
    const viewerId = req.auth!.userId;
    const requestId = req.params.requestId;
    if (!isValidUuid(requestId)) {
      res.status(400).json({ error: "Invalid request id." });
      return;
    }

    const outcome = await db.transaction(async (tx) => {
      const [incomingLike] = await tx
        .select()
        .from(likesTable)
        .where(
          and(
            eq(likesTable.id, requestId),
            eq(likesTable.targetId, viewerId),
          ),
        )
        .limit(1);
      if (!incomingLike) return null;

      const actorId = incomingLike.actorId;
      if (await isBlockedBetween(viewerId, actorId)) {
        return { blocked: true as const };
      }

      await tx
        .insert(likesTable)
        .values({
          actorId: viewerId,
          targetId: actorId,
          intentMode: incomingLike.intentMode,
        })
        .onConflictDoNothing();

      const [userA, userB] =
        viewerId < actorId ? [viewerId, actorId] : [actorId, viewerId];

      let [match] = await tx
        .select()
        .from(matchesTable)
        .where(
          and(eq(matchesTable.userA, userA), eq(matchesTable.userB, userB)),
        )
        .limit(1);

      if (!match) {
        [match] = await tx
          .insert(matchesTable)
          .values({ userA, userB, status: "ACTIVE" })
          .returning();
      } else if (match.status !== "ACTIVE") {
        [match] = await tx
          .update(matchesTable)
          .set({ status: "ACTIVE", updatedAt: new Date() })
          .where(eq(matchesTable.id, match.id))
          .returning();
      }

      let [conversation] = await tx
        .select()
        .from(conversationsTable)
        .where(eq(conversationsTable.matchId, match.id))
        .limit(1);

      if (!conversation) {
        [conversation] = await tx
          .insert(conversationsTable)
          .values({ matchId: match.id })
          .returning();
      } else if (conversation.deletedAt) {
        [conversation] = await tx
          .update(conversationsTable)
          .set({ deletedAt: null })
          .where(eq(conversationsTable.id, conversation.id))
          .returning();
      }

      return {
        blocked: false as const,
        matchId: match.id,
        conversationId: conversation.id,
      };
    });

    if (!outcome) {
      res.status(404).json({ error: "Connection request not found." });
      return;
    }
    if (outcome.blocked) {
      res.status(403).json({ error: "Connection is unavailable." });
      return;
    }

    res.json({
      ok: true,
      matchId: outcome.matchId,
      conversationId: outcome.conversationId,
    });
  },
);

router.post(
  "/connections/requests/:requestId/reject",
  requireAuth,
  async (req, res): Promise<void> => {
    const viewerId = req.auth!.userId;
    const requestId = req.params.requestId;
    if (!isValidUuid(requestId)) {
      res.status(400).json({ error: "Invalid request id." });
      return;
    }

    const deleted = await db.transaction(async (tx) =>
      tx
        .delete(likesTable)
        .where(
          and(
            eq(likesTable.id, requestId),
            eq(likesTable.targetId, viewerId),
          ),
        )
        .returning({ id: likesTable.id }),
    );

    if (deleted.length === 0) {
      res.status(404).json({ error: "Connection request not found." });
      return;
    }

    res.json({ ok: true });
  },
);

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
            or(eq(matchesTable.userA, viewerId), eq(matchesTable.userB, viewerId)),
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