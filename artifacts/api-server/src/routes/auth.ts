import { Router, type IRouter } from "express";
import { and, eq, isNull } from "drizzle-orm";
import {
  db,
  sessionsTable,
  userPreferencesTable,
  usersTable,
} from "@workspace/db";
import {
  GetCurrentUserResponse,
  LoginUserBody,
  LoginUserResponse,
  LogoutUserBody,
  LogoutUserResponse,
  RefreshSessionBody,
  RefreshSessionResponse,
  RegisterUserBody,
  RegisterUserResponse,
} from "@workspace/api-zod";
import {
  createIssuedSession,
  hashPassword,
  hashRefreshToken,
  verifyPassword,
} from "../lib/auth";
import { isAdult, validateResponse } from "../lib/response";
import { requireAuth } from "../middlewares/auth";
import { rateLimitAuth } from "../middlewares/rate-limit";

const router: IRouter = Router();

type UserPreferencesRow = typeof userPreferencesTable.$inferSelect;

function publicProfile(
  user: typeof usersTable.$inferSelect,
  preferences?: Pick<
    UserPreferencesRow,
    "maxDistanceKm" | "strictDistance"
  > | null,
) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    dateOfBirth: user.dateOfBirth,
    bio: user.bio,
    relationshipIntentions: user.relationshipIntentions,
    interests: user.interests,
    city: user.city,
    latitude: user.latitude ?? null,
    longitude: user.longitude ?? null,
    maxDistanceKm: preferences?.maxDistanceKm ?? 50,
    strictDistance: preferences?.strictDistance ?? false,
    showAge: user.showAge,
    showCity: user.showCity,
    onboardingCompleted: user.onboardingCompleted,
    verificationStatus: user.verificationStatus,
    visibility: user.visibility,
  };
}

async function getUserPreferences(userId: string) {
  const [pref] = await db
    .select({
      maxDistanceKm: userPreferencesTable.maxDistanceKm,
      strictDistance: userPreferencesTable.strictDistance,
    })
    .from(userPreferencesTable)
    .where(eq(userPreferencesTable.userId, userId))
    .limit(1);
  return pref ?? null;
}

async function storeIssuedSession(
  userId: string,
  familyId?: string,
) {
  const issued = createIssuedSession(userId, familyId);
  await db.insert(sessionsTable).values({
    id: issued.sessionId,
    familyId: issued.familyId,
    userId,
    refreshTokenHash: issued.refreshTokenHash,
    expiresAt: issued.refreshExpiresAt,
  });
  return issued;
}

function authResponse(
  user: typeof usersTable.$inferSelect,
  issued: ReturnType<typeof createIssuedSession>,
  preferences?: Pick<
    UserPreferencesRow,
    "maxDistanceKm" | "strictDistance"
  > | null,
) {
  return {
    accessToken: issued.accessToken,
    refreshToken: issued.refreshToken,
    accessTokenExpiresAt: issued.accessTokenExpiresAt,
    profile: publicProfile(user, preferences),
  };
}

router.post("/auth/register", rateLimitAuth(), async (req, res): Promise<void> => {
  const parsed = RegisterUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the details and try again." });
    return;
  }

  const input = parsed.data;
  const dateOfBirth = input.dateOfBirth.toISOString().slice(0, 10);
  if (
    !input.acceptAdultTerms ||
    !input.acceptTerms ||
    !isAdult(dateOfBirth)
  ) {
    res.status(400).json({ error: "You must be 18 or older to create an account." });
    return;
  }

  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  try {
    const { user, preferences } = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(usersTable)
        .values({
          email,
          passwordHash,
          displayName: input.displayName.trim(),
          dateOfBirth,
          adultConfirmedAt: new Date(),
          termsAcceptedAt: new Date(),
        })
        .returning();

      if (!created) throw new Error("ACCOUNT_CREATE_FAILED");
      const [createdPrefs] = await tx
        .insert(userPreferencesTable)
        .values({ userId: created.id })
        .returning({
          maxDistanceKm: userPreferencesTable.maxDistanceKm,
          strictDistance: userPreferencesTable.strictDistance,
        });
      return { user: created, preferences: createdPrefs ?? null };
    });

    const issued = await storeIssuedSession(user.id);
    const response = authResponse(user, issued, preferences);
    res
      .status(201)
      .json(validateResponse(RegisterUserResponse, response));
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "";
    if (code === "23505") {
      res.status(409).json({ error: "This email cannot be registered." });
      return;
    }
    console.error("[POST /api/auth/register] failed:", error);
    throw error;
  }
});

router.post("/auth/login", rateLimitAuth(), async (req, res): Promise<void> => {
  const parsed = LoginUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the details and try again." });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, email))
    .limit(1);
  const passwordMatches = await verifyPassword(
    parsed.data.password,
    user?.passwordHash ?? null,
  );
  if (!user || !passwordMatches) {
    res.status(401).json({ error: "Email or password is incorrect." });
    return;
  }

  const preferences = await getUserPreferences(user.id);
  const issued = await storeIssuedSession(user.id);
  const response = authResponse(user, issued, preferences);
  res.json(validateResponse(LoginUserResponse, response));
});

router.post("/auth/refresh", rateLimitAuth(30), async (req, res): Promise<void> => {
  const parsed = RefreshSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(401).json({ error: "Session expired. Sign in again." });
    return;
  }

  const tokenHash = hashRefreshToken(parsed.data.refreshToken);
  const now = new Date();
  const rotated = await db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.refreshTokenHash, tokenHash))
      .for("update")
      .limit(1);
    if (!session) return null;

    if (session.revokedAt) {
      await tx
        .update(sessionsTable)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sessionsTable.familyId, session.familyId),
            isNull(sessionsTable.revokedAt),
          ),
        );
      return null;
    }
    if (session.expiresAt <= now) {
      await tx
        .update(sessionsTable)
        .set({ revokedAt: now })
        .where(eq(sessionsTable.id, session.id));
      return null;
    }

    const issued = createIssuedSession(session.userId, session.familyId);
    await tx
      .update(sessionsTable)
      .set({ revokedAt: now })
      .where(eq(sessionsTable.id, session.id));
    await tx.insert(sessionsTable).values({
      id: issued.sessionId,
      familyId: issued.familyId,
      userId: session.userId,
      refreshTokenHash: issued.refreshTokenHash,
      expiresAt: issued.refreshExpiresAt,
    });
    return { issued, userId: session.userId };
  });

  if (!rotated) {
    res.status(401).json({ error: "Session expired. Sign in again." });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, rotated.userId))
    .limit(1);
  if (!user) {
    res.status(401).json({ error: "Session expired. Sign in again." });
    return;
  }

  const preferences = await getUserPreferences(user.id);
  const response = authResponse(user, rotated.issued, preferences);
  res.json(validateResponse(RefreshSessionResponse, response));
});

router.post("/auth/logout", rateLimitAuth(30), async (req, res): Promise<void> => {
  const parsed = LogoutUserBody.safeParse(req.body);
  if (parsed.success) {
    await db
      .update(sessionsTable)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(
            sessionsTable.refreshTokenHash,
            hashRefreshToken(parsed.data.refreshToken),
          ),
          isNull(sessionsTable.revokedAt),
        ),
      );
  }
  res.json(validateResponse(LogoutUserResponse, { ok: true }));
});

router.get("/auth/me", requireAuth, async (req, res): Promise<void> => {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.auth!.userId))
    .limit(1);
  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  const preferences = await getUserPreferences(user.id);
  const response = publicProfile(user, preferences);
  res.json(validateResponse(GetCurrentUserResponse, response));
});

export default router;