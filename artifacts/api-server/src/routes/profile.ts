import { Router, type IRouter } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import {
  db,
  userPhotosTable,
  userPreferencesTable,
  usersTable,
} from "@workspace/db";
import {
  AddProfilePhotoBody,
  AddProfilePhotoResponse,
  CompleteOnboardingBody,
  CompleteOnboardingResponse,
  DeleteProfilePhotoResponse,
  GetProfileResponse,
  ListProfilePhotosResponse,
  SetProfileAvatarResponse,
  UpdateProfileBody,
  UpdateProfileResponse,
} from "@workspace/api-zod";
import { validateResponse } from "../lib/response";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();
const MAX_PHOTOS_PER_USER = 6;

type ProfileInputExtras = {
  latitude?: number | null;
  longitude?: number | null;
  maxDistanceKm?: number;
  strictDistance?: boolean;
};

function publicProfile(
  user: typeof usersTable.$inferSelect,
  preferences?: {
    maxDistanceKm?: number | null;
    strictDistance?: boolean | null;
  } | null,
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
    latitude: (user as Record<string, unknown>).latitude ?? null,
    longitude: (user as Record<string, unknown>).longitude ?? null,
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
    .select()
    .from(userPreferencesTable)
    .where(eq(userPreferencesTable.userId, userId))
    .limit(1);
  return pref ?? null;
}

async function listUserPhotos(userId: string) {
  return db
    .select()
    .from(userPhotosTable)
    .where(eq(userPhotosTable.userId, userId))
    .orderBy(
      desc(userPhotosTable.isAvatar),
      asc(userPhotosTable.sortOrder),
      asc(userPhotosTable.createdAt),
    );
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
  const preferences = await getUserPreferences(user.id);
  res.json(
    validateResponse(GetProfileResponse, publicProfile(user, preferences)),
  );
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
    const raw = req.body as ProfileInputExtras;
    const normalizedCity = input.city?.trim() || null;

    const userUpdates: Record<string, unknown> = {
      displayName: input.displayName.trim(),
      bio: input.bio.trim(),
      relationshipIntentions: input.relationshipIntentions,
      interests: input.interests ?? [],
      city: normalizedCity,
      showAge: input.showAge ?? false,
      showCity: input.showCity ?? Boolean(normalizedCity),
      onboardingCompleted: true,
      updatedAt: new Date(),
    };

    if (raw.latitude !== undefined) userUpdates.latitude = raw.latitude;
    if (raw.longitude !== undefined) userUpdates.longitude = raw.longitude;

    const [user] = await db
      .update(usersTable)
      .set(userUpdates as Partial<typeof usersTable.$inferInsert>)
      .where(eq(usersTable.id, req.auth!.userId))
      .returning();

    if (!user) {
      res.status(404).json({ error: "Profile not found." });
      return;
    }

    const maxDistanceKm =
      typeof raw.maxDistanceKm === "number" && raw.maxDistanceKm > 0
        ? Math.round(raw.maxDistanceKm)
        : 50;
    const strictDistance =
      typeof raw.strictDistance === "boolean" ? raw.strictDistance : false;

    const prefValues: Record<string, unknown> = {
      userId: user.id,
      relationshipIntentions: input.relationshipIntentions,
      maxDistanceKm,
      strictDistance,
      updatedAt: new Date(),
    };

    const [savedPref] = await db
      .insert(userPreferencesTable)
      .values(prefValues as typeof userPreferencesTable.$inferInsert)
      .onConflictDoUpdate({
        target: userPreferencesTable.userId,
        set: {
          relationshipIntentions: input.relationshipIntentions,
          maxDistanceKm,
          strictDistance,
          updatedAt: new Date(),
        } as Partial<typeof userPreferencesTable.$inferInsert>,
      })
      .returning();

    res.json(
      validateResponse(
        CompleteOnboardingResponse,
        publicProfile(user, savedPref),
      ),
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
  const raw = req.body as ProfileInputExtras;
  const updates: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (input.displayName !== undefined) {
    updates.displayName = input.displayName.trim();
  }
  if (input.bio !== undefined) updates.bio = input.bio.trim();
  if (input.relationshipIntentions !== undefined) {
    updates.relationshipIntentions = input.relationshipIntentions;
  }
  if (input.interests !== undefined) updates.interests = input.interests;
  if (input.city !== undefined) updates.city = input.city?.trim() || null;
  if (raw.latitude !== undefined) updates.latitude = raw.latitude;
  if (raw.longitude !== undefined) updates.longitude = raw.longitude;
  if (input.showAge !== undefined) updates.showAge = input.showAge;
  if (input.showCity !== undefined) updates.showCity = input.showCity;
  if (input.visibility !== undefined) updates.visibility = input.visibility;

  const [user] = await db
    .update(usersTable)
    .set(updates as Partial<typeof usersTable.$inferInsert>)
    .where(eq(usersTable.id, req.auth!.userId))
    .returning();

  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }

  let preferences = await getUserPreferences(user.id);
  const hasDistanceUpdate =
    raw.maxDistanceKm !== undefined || raw.strictDistance !== undefined;

  if (hasDistanceUpdate || input.relationshipIntentions !== undefined) {
    const nextMaxDistance =
      typeof raw.maxDistanceKm === "number" && raw.maxDistanceKm > 0
        ? Math.round(raw.maxDistanceKm)
        : (preferences?.maxDistanceKm ?? 50);
    const nextStrictDistance =
      typeof raw.strictDistance === "boolean"
        ? raw.strictDistance
        : (preferences?.strictDistance ?? false);
    const nextIntentions =
      input.relationshipIntentions ??
      preferences?.relationshipIntentions ??
      user.relationshipIntentions;

    const [savedPref] = await db
      .insert(userPreferencesTable)
      .values({
        userId: user.id,
        relationshipIntentions: nextIntentions,
        maxDistanceKm: nextMaxDistance,
        strictDistance: nextStrictDistance,
        updatedAt: new Date(),
      } as typeof userPreferencesTable.$inferInsert)
      .onConflictDoUpdate({
        target: userPreferencesTable.userId,
        set: {
          relationshipIntentions: nextIntentions,
          maxDistanceKm: nextMaxDistance,
          strictDistance: nextStrictDistance,
          updatedAt: new Date(),
        } as Partial<typeof userPreferencesTable.$inferInsert>,
      })
      .returning();

    preferences = savedPref ?? preferences;
  }

  res.json(
    validateResponse(UpdateProfileResponse, publicProfile(user, preferences)),
  );
});

router.get("/profile/photos", requireAuth, async (req, res): Promise<void> => {
  const photos = await listUserPhotos(req.auth!.userId);
  res.json(validateResponse(ListProfilePhotosResponse, { photos }));
});

router.post("/profile/photos", requireAuth, async (req, res): Promise<void> => {
  const parsed = AddProfilePhotoBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid photo data." });
    return;
  }

  const userId = req.auth!.userId;
  const existingPhotos = await listUserPhotos(userId);
  if (existingPhotos.length >= MAX_PHOTOS_PER_USER) {
    res
      .status(400)
      .json({ error: `You can upload up to ${MAX_PHOTOS_PER_USER} photos.` });
    return;
  }

  const shouldBeAvatar =
    parsed.data.isAvatar === true || existingPhotos.length === 0;

  if (shouldBeAvatar && existingPhotos.length > 0) {
    await db
      .update(userPhotosTable)
      .set({ isAvatar: false, updatedAt: new Date() })
      .where(eq(userPhotosTable.userId, userId));
  }

  const nextSortOrder = parsed.data.sortOrder ?? existingPhotos.length;

  const [created] = await db
    .insert(userPhotosTable)
    .values({
      userId,
      dataUri: parsed.data.dataUri,
      mimeType: parsed.data.mimeType,
      isAvatar: shouldBeAvatar,
      sortOrder: nextSortOrder,
    })
    .returning();

  const photos = await listUserPhotos(userId);
  res
    .status(201)
    .json(
      validateResponse(AddProfilePhotoResponse, {
        photo: created,
        photos,
      }),
    );
});

router.patch(
  "/profile/photos/:photoId/avatar",
  requireAuth,
  async (req, res): Promise<void> => {
    const { photoId } = req.params;
    const userId = req.auth!.userId;

    const [target] = await db
      .select()
      .from(userPhotosTable)
      .where(
        and(eq(userPhotosTable.id, photoId), eq(userPhotosTable.userId, userId)),
      )
      .limit(1);

    if (!target) {
      res.status(404).json({ error: "Photo not found." });
      return;
    }

    await db
      .update(userPhotosTable)
      .set({ isAvatar: false, updatedAt: new Date() })
      .where(eq(userPhotosTable.userId, userId));

    await db
      .update(userPhotosTable)
      .set({ isAvatar: true, updatedAt: new Date() })
      .where(
        and(eq(userPhotosTable.id, photoId), eq(userPhotosTable.userId, userId)),
      );

    const photos = await listUserPhotos(userId);
    res.json(
      validateResponse(SetProfileAvatarResponse, {
        avatarPhotoId: photoId,
        photos,
      }),
    );
  },
);

router.delete(
  "/profile/photos/:photoId",
  requireAuth,
  async (req, res): Promise<void> => {
    const { photoId } = req.params;
    const userId = req.auth!.userId;

    const [deleted] = await db
      .delete(userPhotosTable)
      .where(
        and(eq(userPhotosTable.id, photoId), eq(userPhotosTable.userId, userId)),
      )
      .returning();

    if (!deleted) {
      res.status(404).json({ error: "Photo not found." });
      return;
    }

    const remaining = await listUserPhotos(userId);
    if (deleted.isAvatar && remaining.length > 0 && !remaining.some((p) => p.isAvatar)) {
      await db
        .update(userPhotosTable)
        .set({ isAvatar: true, updatedAt: new Date() })
        .where(
          and(
            eq(userPhotosTable.id, remaining[0].id),
            eq(userPhotosTable.userId, userId),
          ),
        );
    }

    const photos = await listUserPhotos(userId);
    res.json(
      validateResponse(DeleteProfilePhotoResponse, {
        ok: true,
        photos,
      }),
    );
  },
);

export default router;