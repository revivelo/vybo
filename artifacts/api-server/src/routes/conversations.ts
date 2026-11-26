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
  blocksTable,
  conversationsTable,
  db,
  matchesTable,
  messagesTable,
  reportsTable,
  userPhotosTable,
  usersTable,
} from "@workspace/db";
import {
  BlockConversationParticipantParams,
  BlockConversationParticipantResponse,
  GetConversationMessagesParams,
  GetConversationMessagesResponse,
  GetConversationsResponse,
  ReportConversationParticipantBody,
  ReportConversationParticipantParams,
  ReportConversationParticipantResponse,
  SendConversationMessageBody,
  SendConversationMessageParams,
  SendConversationMessageResponse,
} from "@workspace/api-zod";
import {
  canUseDatingFeatures,
  getConversationForUser,
  toDiscoveryProfile,
} from "../lib/dating";
import { validateResponse } from "../lib/response";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

router.get("/conversations", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const [viewer] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, viewerId))
    .limit(1);
  if (!viewer || !canUseDatingFeatures(viewer)) {
    res.status(403).json({ error: "Complete verification to view conversations." });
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
    .orderBy(desc(matchesTable.updatedAt))
    .limit(100);
  if (matches.length === 0) {
    res.json(validateResponse(GetConversationsResponse, []));
    return;
  }

  const matchIds = matches.map((match) => match.id);
  const otherIds = matches.map((match) =>
    match.userA === viewerId ? match.userB : match.userA,
  );
  const [conversations, otherUsers, blocks, photoRows] = await Promise.all([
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
        blockerId: blocksTable.blockerId,
        blockedId: blocksTable.blockedId,
      })
      .from(blocksTable)
      .where(
        or(
          eq(blocksTable.blockerId, viewerId),
          eq(blocksTable.blockedId, viewerId),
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
  ]);

  const conversationByMatch = new Map(
    conversations.map((conversation) => [conversation.matchId, conversation]),
  );
  const userById = new Map(otherUsers.map((user) => [user.id, user]));
  const primaryPhotoByUser = new Map<string, string>();
  for (const row of photoRows) {
    if (!primaryPhotoByUser.has(row.userId)) {
      primaryPhotoByUser.set(row.userId, row.dataUri);
    }
  }
  const blockedIds = new Set(
    blocks.map((block) =>
      block.blockerId === viewerId ? block.blockedId : block.blockerId,
    ),
  );
  const conversationIds = conversations.map((conversation) => conversation.id);
  const allMessages =
    conversationIds.length > 0
      ? await db
          .select()
          .from(messagesTable)
          .where(
            and(
              inArray(messagesTable.conversationId, conversationIds),
              isNull(messagesTable.deletedAt),
            ),
          )
          .orderBy(desc(messagesTable.createdAt))
          .limit(5000)
      : [];
  const lastMessageByConversation = new Map<
    string,
    (typeof allMessages)[number]
  >();
  for (const message of allMessages) {
    if (!lastMessageByConversation.has(message.conversationId)) {
      lastMessageByConversation.set(message.conversationId, message);
    }
  }

  const result = matches.flatMap((match) => {
    const otherId = match.userA === viewerId ? match.userB : match.userA;
    const other = userById.get(otherId);
    const conversation = conversationByMatch.get(match.id);
    if (
      !other ||
      other.verificationStatus !== "VERIFIED" ||
      blockedIds.has(otherId) ||
      !conversation
    ) {
      return [];
    }
    const lastMessage = lastMessageByConversation.get(conversation.id);
    const baseProfile = toDiscoveryProfile(other, "WITHIN_YOUR_PREFERENCES");
    return [
      {
        id: conversation.id,
        matchId: match.id,
        otherProfile: {
          ...baseProfile,
          photoUrl: primaryPhotoByUser.get(other.id) ?? baseProfile.photoUrl ?? null,
        },
        lastMessage: lastMessage?.body ?? null,
        lastMessageAt: lastMessage?.createdAt ?? null,
      },
    ];
  });

  res.json(validateResponse(GetConversationsResponse, result));
});

router.get(
  "/conversations/:conversationId/messages",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = GetConversationMessagesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid conversation." });
      return;
    }
    const viewerId = req.auth!.userId;
    const access = await getConversationForUser(
      params.data.conversationId,
      viewerId,
    );
    if (!access) {
      res.status(404).json({ error: "Conversation is unavailable." });
      return;
    }

    const messages = await db
      .select()
      .from(messagesTable)
      .where(
        and(
          eq(messagesTable.conversationId, access.conversation.id),
          isNull(messagesTable.deletedAt),
        ),
      )
      .orderBy(asc(messagesTable.createdAt))
      .limit(200);
    const result = messages.map((message) => ({
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      body: message.body,
      createdAt: message.createdAt,
    }));
    res.json(
      validateResponse(GetConversationMessagesResponse, result),
    );
  },
);

router.post(
  "/conversations/:conversationId/messages",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = SendConversationMessageParams.safeParse(req.params);
    const body = SendConversationMessageBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Enter a message and try again." });
      return;
    }
    const viewerId = req.auth!.userId;
    const access = await getConversationForUser(
      params.data.conversationId,
      viewerId,
    );
    if (!access) {
      res.status(404).json({ error: "Conversation is unavailable." });
      return;
    }

    const message = await db.transaction(async (tx) => {
      const [activeMatch] = await tx
        .select({ id: matchesTable.id })
        .from(matchesTable)
        .where(
          and(
            eq(matchesTable.id, access.match.id),
            eq(matchesTable.status, "ACTIVE"),
            or(
              eq(matchesTable.userA, viewerId),
              eq(matchesTable.userB, viewerId),
            ),
          ),
        )
        .for("update")
        .limit(1);
      if (!activeMatch) return null;

      const [blocked] = await tx
        .select({ id: blocksTable.id })
        .from(blocksTable)
        .where(
          or(
            and(
              eq(blocksTable.blockerId, viewerId),
              eq(blocksTable.blockedId, access.otherUser.id),
            ),
            and(
              eq(blocksTable.blockerId, access.otherUser.id),
              eq(blocksTable.blockedId, viewerId),
            ),
          ),
        )
        .limit(1);
      if (blocked) return null;

      const [activeConversation] = await tx
        .select({ id: conversationsTable.id })
        .from(conversationsTable)
        .where(
          and(
            eq(conversationsTable.id, access.conversation.id),
            eq(conversationsTable.matchId, activeMatch.id),
            isNull(conversationsTable.deletedAt),
          ),
        )
        .limit(1);
      if (!activeConversation) return null;

      const [inserted] = await tx
        .insert(messagesTable)
        .values({
          conversationId: activeConversation.id,
          senderId: viewerId,
          body: body.data.body.trim(),
        })
        .returning();
      if (!inserted) return null;
      await tx
        .update(matchesTable)
        .set({ updatedAt: new Date() })
        .where(eq(matchesTable.id, activeMatch.id));
      return inserted;
    });
    if (!message) {
      res.status(404).json({ error: "Conversation is unavailable." });
      return;
    }

    const response = {
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      body: message.body,
      createdAt: message.createdAt,
    };
    res
      .status(201)
      .json(validateResponse(SendConversationMessageResponse, response));
  },
);

router.post(
  "/conversations/:conversationId/block",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = BlockConversationParticipantParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid conversation." });
      return;
    }
    const viewerId = req.auth!.userId;
    const access = await getConversationForUser(
      params.data.conversationId,
      viewerId,
    );
    if (!access) {
      res.status(404).json({ error: "Conversation is unavailable." });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .insert(blocksTable)
        .values({ blockerId: viewerId, blockedId: access.otherUser.id })
        .onConflictDoNothing();
      await tx
        .update(matchesTable)
        .set({ status: "BLOCKED", updatedAt: new Date() })
        .where(eq(matchesTable.id, access.match.id));
      await tx
        .update(conversationsTable)
        .set({ deletedAt: new Date() })
        .where(eq(conversationsTable.id, access.conversation.id));
    });

    res.json(
      validateResponse(BlockConversationParticipantResponse, { ok: true }),
    );
  },
);

router.post(
  "/conversations/:conversationId/report",
  requireAuth,
  async (req, res): Promise<void> => {
    const params = ReportConversationParticipantParams.safeParse(req.params);
    const body = ReportConversationParticipantBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Choose a report reason and try again." });
      return;
    }
    const viewerId = req.auth!.userId;
    const access = await getConversationForUser(
      params.data.conversationId,
      viewerId,
    );
    if (!access) {
      res.status(404).json({ error: "Conversation is unavailable." });
      return;
    }

    const [report] = await db
      .insert(reportsTable)
      .values({
        reporterId: viewerId,
        reportedUserId: access.otherUser.id,
        category: body.data.category,
        description: body.data.description?.trim() ?? "",
      })
      .returning({ id: reportsTable.id });
    if (!report) {
      res.status(500).json({ error: "Report could not be sent." });
      return;
    }

    const response = { id: report.id, status: "OPEN" as const };
    res
      .status(201)
      .json(
        validateResponse(ReportConversationParticipantResponse, response),
      );
  },
);

export default router;