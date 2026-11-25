import { and, eq, isNull, or } from "drizzle-orm";
import {
  blocksTable,
  conversationsTable,
  db,
  matchesTable,
  usersTable,
} from "@workspace/db";
import { ageFromBirthDate } from "./response";

export type StoredUser = typeof usersTable.$inferSelect;
export type DiscoveryCandidate = Pick<
  StoredUser,
  | "id"
  | "displayName"
  | "dateOfBirth"
  | "showAge"
  | "city"
  | "showCity"
  | "bio"
  | "relationshipIntentions"
  | "interests"
  | "verificationStatus"
>;

export function canUseDatingFeatures(user: StoredUser): boolean {
  return (
    user.verificationStatus === "VERIFIED" &&
    user.onboardingCompleted
  );
}

export function toDiscoveryProfile(
  user: DiscoveryCandidate,
  recommendationReason:
    | "SIMILAR_INTENTIONS"
    | "SHARED_INTERESTS"
    | "WITHIN_YOUR_PREFERENCES",
) {
  return {
    id: user.id,
    displayName: user.displayName,
    age: user.showAge ? ageFromBirthDate(user.dateOfBirth) : null,
    city: user.showCity ? user.city : null,
    bio: user.bio,
    relationshipIntentions: user.relationshipIntentions,
    interests: user.interests,
    photoUrl: null,
    verified: user.verificationStatus === "VERIFIED",
    recommendationReason,
  };
}

export async function isBlockedBetween(
  userA: string,
  userB: string,
): Promise<boolean> {
  const [block] = await db
    .select({ id: blocksTable.id })
    .from(blocksTable)
    .where(
      or(
        and(
          eq(blocksTable.blockerId, userA),
          eq(blocksTable.blockedId, userB),
        ),
        and(
          eq(blocksTable.blockerId, userB),
          eq(blocksTable.blockedId, userA),
        ),
      ),
    )
    .limit(1);
  return Boolean(block);
}

export async function getConversationForUser(
  conversationId: string,
  userId: string,
) {
  const [viewer] = await db
    .select({
      id: usersTable.id,
      verificationStatus: usersTable.verificationStatus,
      onboardingCompleted: usersTable.onboardingCompleted,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (
    !viewer ||
    viewer.verificationStatus !== "VERIFIED" ||
    !viewer.onboardingCompleted
  ) {
    return null;
  }

  const [row] = await db
    .select({
      conversation: conversationsTable,
      match: matchesTable,
    })
    .from(conversationsTable)
    .innerJoin(
      matchesTable,
      eq(conversationsTable.matchId, matchesTable.id),
    )
    .where(
      and(
        eq(conversationsTable.id, conversationId),
        isNull(conversationsTable.deletedAt),
        eq(matchesTable.status, "ACTIVE"),
        or(
          eq(matchesTable.userA, userId),
          eq(matchesTable.userB, userId),
        ),
      ),
    )
    .limit(1);
  if (!row) return null;

  const otherUserId =
    row.match.userA === userId ? row.match.userB : row.match.userA;
  const [otherUser] = await db
    .select({
      id: usersTable.id,
      verificationStatus: usersTable.verificationStatus,
      onboardingCompleted: usersTable.onboardingCompleted,
    })
    .from(usersTable)
    .where(eq(usersTable.id, otherUserId))
    .limit(1);
  if (
    !otherUser ||
    otherUser.verificationStatus !== "VERIFIED" ||
    !otherUser.onboardingCompleted
  ) {
    return null;
  }
  if (await isBlockedBetween(userId, otherUserId)) return null;
  return { ...row, otherUser };
}
