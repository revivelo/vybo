import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  userPreferencesTable,
  usersTable,
} from "@workspace/db";
import {
  CompleteOnboardingBody,
  CompleteOnboardingResponse,
  GetProfileResponse,
  UpdateProfileBody,
  UpdateProfileResponse,
} from "@workspace/api-zod";
import { validateResponse } from "../lib/response";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

function publicProfile(user: typeof usersTable.$inferSelect) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    dateOfBirth: user.dateOfBirth,
    bio: user.bio,
    relationshipIntentions: user.relationshipIntentions,
    interests: user.interests,
    city: user.city,
    showAge: user.showAge,
    showCity: user.showCity,
    onboardingCompleted: user.onboardingCompleted,
    verificationStatus: user.verificationStatus,
    visibility: user.visibility,
  };
}

router.get("/profile", requireAuth, async (req, res): Promise<void> => {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.auth!.userId))
    .limit(1);
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }
  res.json(validateResponse(GetProfileResponse, publicProfile(user)));
});

router.patch(
  "/profile/onboarding",
  requireAuth,
  async (req, res): Promise<void> => {
    const parsed = CompleteOnboardingBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Check your profile details and try again." });
      return;
    }

    const input = parsed.data;
    const [user] = await db
      .update(usersTable)
      .set({
        displayName: input.displayName.trim(),
        bio: input.bio.trim(),
        relationshipIntentions: input.relationshipIntentions,
        interests: input.interests ?? [],
        city: input.city?.trim() || null,
        showAge: input.showAge ?? false,
        showCity: input.showCity ?? false,
        onboardingCompleted: true,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, req.auth!.userId))
      .returning();

    if (!user) {
      res.status(404).json({ error: "Profile not found." });
      return;
    }

    if (
      input.relationshipIntentions.length > 0 ||
      input.interests?.length ||
      input.city !== undefined
    ) {
      await db
        .insert(userPreferencesTable)
        .values({
          userId: user.id,
          relationshipIntentions: input.relationshipIntentions,
        })
        .onConflictDoUpdate({
          target: userPreferencesTable.userId,
          set: {
            relationshipIntentions: input.relationshipIntentions,
            updatedAt: new Date(),
          },
        });
    }

    res.json(
      validateResponse(CompleteOnboardingResponse, publicProfile(user)),
    );
  },
);

router.patch("/profile", requireAuth, async (req, res): Promise<void> => {
  const parsed = UpdateProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check your profile details and try again." });
    return;
  }

  const input = parsed.data;
  const updates: Partial<typeof usersTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.displayName !== undefined) updates.displayName = input.displayName.trim();
  if (input.bio !== undefined) updates.bio = input.bio.trim();
  if (input.relationshipIntentions !== undefined) {
    updates.relationshipIntentions = input.relationshipIntentions;
  }
  if (input.interests !== undefined) updates.interests = input.interests;
  if (input.city !== undefined) updates.city = input.city?.trim() || null;
  if (input.showAge !== undefined) updates.showAge = input.showAge;
  if (input.showCity !== undefined) updates.showCity = input.showCity;
  if (input.visibility !== undefined) updates.visibility = input.visibility;

  const [user] = await db
    .update(usersTable)
    .set(updates)
    .where(eq(usersTable.id, req.auth!.userId))
    .returning();
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }

  res.json(validateResponse(UpdateProfileResponse, publicProfile(user)));
});

export default router;
