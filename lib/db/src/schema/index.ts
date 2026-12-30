import { createInsertSchema } from "drizzle-zod";
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

const now = () => new Date();

export const INTENT_MODES = [
  "friendship",
  "dating",
  "plans",
  "open",
  "relationship",
  "companionship",
] as const;
export type IntentMode = (typeof INTENT_MODES)[number];

export const usersTable = pgTable(
  "vinculo_users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 320 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: varchar("display_name", { length: 40 }).notNull(),
    dateOfBirth: date("date_of_birth", { mode: "string" }).notNull(),
    adultConfirmedAt: timestamp("adult_confirmed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    bio: varchar("bio", { length: 300 }).notNull().default(""),
    relationshipIntentions: text("relationship_intentions")
      .array()
      .notNull()
      .default([]),
    interests: text("interests").array().notNull().default([]),
    city: varchar("city", { length: 80 }),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    showAge: boolean("show_age").notNull().default(false),
    showCity: boolean("show_city").notNull().default(false),
    onboardingCompleted: boolean("onboarding_completed")
      .notNull()
      .default(false),
    verificationStatus: varchar("verification_status", { length: 24 })
      .notNull()
      .default("NOT_STARTED"),
    visibility: varchar("visibility", { length: 12 })
      .notNull()
      .default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(now),
  },
  (table) => [
    uniqueIndex("vinculo_users_email_unique").on(table.email),
    index("vinculo_users_discovery_idx").on(
      table.verificationStatus,
      table.onboardingCompleted,
      table.visibility,
    ),
  ],
);

export const sessionsTable = pgTable(
  "vinculo_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    familyId: uuid("family_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    refreshTokenHash: varchar("refresh_token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("vinculo_sessions_refresh_hash_unique").on(
      table.refreshTokenHash,
    ),
    index("vinculo_sessions_family_idx").on(table.familyId),
    index("vinculo_sessions_user_idx").on(table.userId),
  ],
);

export const userPreferencesTable = pgTable("vinculo_user_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  ageMin: integer("age_min").notNull().default(18),
  ageMax: integer("age_max").notNull().default(99),
  maxDistanceKm: integer("max_distance_km").notNull().default(50),
  strictDistance: boolean("strict_distance").notNull().default(false),
  interestedIn: text("interested_in").array().notNull().default([]),
  relationshipIntentions: text("relationship_intentions")
    .array()
    .notNull()
    .default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(now),
});

export const userPhotosTable = pgTable(
  "vinculo_user_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    dataUri: text("data_uri").notNull(),
    mimeType: varchar("mime_type", { length: 64 })
      .notNull()
      .default("image/jpeg"),
    isAvatar: boolean("is_avatar").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(now),
  },
  (table) => [
    index("idx_vinculo_user_photos_user_sort").on(
      table.userId,
      table.sortOrder,
      table.createdAt,
    ),
    index("idx_vinculo_user_photos_user_avatar").on(
      table.userId,
      table.isAvatar,
    ),
  ],
);

export const likesTable = pgTable(
  "vinculo_likes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    targetId: uuid("target_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    intentMode: varchar("intent_mode", { length: 20 })
      .notNull()
      .default("friendship"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("vinculo_likes_actor_target_mode_unique").on(
      table.actorId,
      table.targetId,
      table.intentMode,
    ),
    index("vinculo_likes_target_idx").on(table.targetId),
  ],
);

export const passesTable = pgTable(
  "vinculo_passes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    targetId: uuid("target_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("vinculo_passes_actor_target_unique").on(
      table.actorId,
      table.targetId,
    ),
  ],
);

export const matchesTable = pgTable(
  "vinculo_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userA: uuid("user_a")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    userB: uuid("user_b")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    intentMode: varchar("intent_mode", { length: 20 })
      .notNull()
      .default("friendship"),
    status: varchar("status", { length: 12 }).notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(now),
  },
  (table) => [
    uniqueIndex("vinculo_matches_users_mode_unique").on(
      table.userA,
      table.userB,
      table.intentMode,
    ),
    index("vinculo_matches_user_a_idx").on(table.userA, table.status),
    index("vinculo_matches_user_b_idx").on(table.userB, table.status),
  ],
);

export const conversationsTable = pgTable(
  "vinculo_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    matchId: uuid("match_id")
      .notNull()
      .unique()
      .references(() => matchesTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [index("vinculo_conversations_match_idx").on(table.matchId)],
);

export const messagesTable = pgTable(
  "vinculo_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversationsTable.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    body: varchar("body", { length: 4000 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("vinculo_messages_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
  ],
);

export const plansTable = pgTable(
  "vinculo_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 80 }).notNull(),
    description: varchar("description", { length: 500 }).notNull().default(""),
    intentMode: varchar("intent_mode", { length: 20 })
      .notNull()
      .default("plans"),
    city: varchar("city", { length: 80 }).notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    imageUrl: text("image_url"),
    maxSpots: integer("max_spots").notNull().default(6),
    status: varchar("status", { length: 16 }).notNull().default("OPEN"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(now),
  },
  (table) => [
    index("vinculo_plans_city_status_idx").on(
      table.city,
      table.status,
      table.createdAt,
    ),
    index("vinculo_plans_creator_idx").on(table.creatorId),
  ],
);

export const planMembersTable = pgTable(
  "vinculo_plan_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plansTable.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 12 }).notNull().default("MEMBER"),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("vinculo_plan_members_plan_user_unique").on(
      table.planId,
      table.userId,
    ),
    index("vinculo_plan_members_user_idx").on(table.userId),
  ],
);

export const planMessagesTable = pgTable(
  "vinculo_plan_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plansTable.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    body: varchar("body", { length: 4000 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("vinculo_plan_messages_plan_created_idx").on(
      table.planId,
      table.createdAt,
    ),
  ],
);

export const blocksTable = pgTable(
  "vinculo_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("vinculo_blocks_pair_unique").on(
      table.blockerId,
      table.blockedId,
    ),
  ],
);

export const reportsTable = pgTable(
  "vinculo_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    reportedUserId: uuid("reported_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 32 }).notNull(),
    description: varchar("description", { length: 2000 })
      .notNull()
      .default(""),
    status: varchar("status", { length: 16 }).notNull().default("OPEN"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("vinculo_reports_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertSessionSchema = createInsertSchema(sessionsTable).omit({
  id: true,
  createdAt: true,
});
export const insertPreferenceSchema = createInsertSchema(
  userPreferencesTable,
).omit({ updatedAt: true });
export const insertUserPhotoSchema = createInsertSchema(userPhotosTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertMessageSchema = createInsertSchema(messagesTable).omit({
  id: true,
  createdAt: true,
});
export const insertPlanSchema = createInsertSchema(plansTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertPlanMessageSchema = createInsertSchema(
  planMessagesTable,
).omit({
  id: true,
  createdAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Session = typeof sessionsTable.$inferSelect;
export type UserPreferences = typeof userPreferencesTable.$inferSelect;
export type InsertUserPhoto = z.infer<typeof insertUserPhotoSchema>;
export type UserPhoto = typeof userPhotosTable.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Message = typeof messagesTable.$inferSelect;
export type InsertPlan = z.infer<typeof insertPlanSchema>;
export type Plan = typeof plansTable.$inferSelect;
export type PlanMember = typeof planMembersTable.$inferSelect;
export type InsertPlanMessage = z.infer<typeof insertPlanMessageSchema>;
export type PlanMessage = typeof planMessagesTable.$inferSelect;