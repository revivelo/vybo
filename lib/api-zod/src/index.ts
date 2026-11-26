import * as zod from "zod";

export * from "./generated/api";
export * from "./generated/types";

const photoDataUriSchema = zod.string().refine(
  (val) =>
    val.startsWith("data:image/") ||
    /^https?:\/\//i.test(val) ||
    val.startsWith("/"),
  { message: "Must be a valid image data URI or URL" },
);

export const ProfilePhotoSchema = zod.object({
  id: zod.string().uuid(),
  userId: zod.string().uuid().optional(),
  dataUri: photoDataUriSchema,
  mimeType: zod.string().nullable().optional(),
  isAvatar: zod.boolean(),
  sortOrder: zod.number().int().min(0),
  createdAt: zod.coerce.date().optional(),
  updatedAt: zod.coerce.date().optional(),
});

export const AddProfilePhotoBody = zod.object({
  dataUri: photoDataUriSchema,
  mimeType: zod.string().nullable().optional(),
  isAvatar: zod.boolean().optional(),
  sortOrder: zod.number().int().min(0).optional(),
});

export const AddProfilePhotoResponse = zod.object({
  photo: ProfilePhotoSchema,
  photos: zod.array(ProfilePhotoSchema),
});

export const ListProfilePhotosResponse = zod.object({
  photos: zod.array(ProfilePhotoSchema),
});

export const SetProfileAvatarResponse = zod.object({
  avatarPhotoId: zod.string().uuid(),
  photos: zod.array(ProfilePhotoSchema),
});

export const DeleteProfilePhotoResponse = zod.object({
  ok: zod.boolean(),
  photos: zod.array(ProfilePhotoSchema),
});