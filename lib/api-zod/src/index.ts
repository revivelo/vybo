import * as zod from "zod";
import {
  CompleteOnboardingBody as BaseCompleteOnboardingBody,
  CompleteOnboardingResponse as BaseCompleteOnboardingResponse,
  GetConnectionsResponse as BaseGetConnectionsResponse,
  GetCurrentUserResponse as BaseGetCurrentUserResponse,
  GetProfileResponse as BaseGetProfileResponse,
  LoginUserResponse as BaseLoginUserResponse,
  RefreshSessionResponse as BaseRefreshSessionResponse,
  RegisterUserResponse as BaseRegisterUserResponse,
  UpdateProfileBody as BaseUpdateProfileBody,
  UpdateProfileResponse as BaseUpdateProfileResponse,
} from "./generated/api";

export * from "./generated/api";
export * from "./generated/types";

const locationFieldsSchema = {
  latitude: zod.number().min(-90).max(90).nullable().optional(),
  longitude: zod.number().min(-180).max(180).nullable().optional(),
  maxDistanceKm: zod.number().int().min(1).max(1000).optional(),
  strictDistance: zod.boolean().optional(),
};

const locationResponseFieldsSchema = {
  latitude: zod.number().nullable().optional(),
  longitude: zod.number().nullable().optional(),
  maxDistanceKm: zod.number().int().optional(),
  strictDistance: zod.boolean().optional(),
};

const profileObjectSchema = zod.object({}).extend(locationResponseFieldsSchema);

function extendAuthProfileResponse<T extends zod.ZodRawShape>(
  schema: zod.ZodObject<T>,
) {
  const shape = schema.shape as Record<string, zod.ZodTypeAny>;
  if (!shape.profile || !(shape.profile instanceof zod.ZodObject)) {
    return schema;
  }
  return schema.extend({
    profile: shape.profile.extend(locationResponseFieldsSchema),
  });
}

export const GetCurrentUserResponse = BaseGetCurrentUserResponse.extend(
  locationResponseFieldsSchema,
);

export const LoginUserResponse = extendAuthProfileResponse(
  BaseLoginUserResponse,
);

export const RegisterUserResponse = extendAuthProfileResponse(
  BaseRegisterUserResponse,
);

export const RefreshSessionResponse = extendAuthProfileResponse(
  BaseRefreshSessionResponse,
);

export const GetProfileResponse = BaseGetProfileResponse.extend(
  locationResponseFieldsSchema,
);

export const UpdateProfileBody = BaseUpdateProfileBody.extend(
  locationFieldsSchema,
);

export const UpdateProfileResponse = BaseUpdateProfileResponse.extend(
  locationResponseFieldsSchema,
);

export const CompleteOnboardingBody = BaseCompleteOnboardingBody.extend(
  locationFieldsSchema,
);

export const CompleteOnboardingResponse = BaseCompleteOnboardingResponse.extend(
  locationResponseFieldsSchema,
);

const connectionModeSchema = zod.enum(["DATING", "FRIENDSHIP", "PLANS"]);

export const GetConnectionsResponse = BaseGetConnectionsResponse.superRefine(
  (items, ctx) => {
    for (let i = 0; i < items.length; i++) {
      const item = items[i] as Record<string, unknown>;
      if (item.mode !== undefined && item.mode !== null) {
        const parsed = connectionModeSchema.safeParse(item.mode);
        if (!parsed.success) {
          ctx.addIssue({
            code: zod.ZodIssueCode.custom,
            path: [i, "mode"],
            message: "Invalid connection mode",
          });
        }
      }
      if (item.modes !== undefined && item.modes !== null) {
        const parsed = zod.array(connectionModeSchema).safeParse(item.modes);
        if (!parsed.success) {
          ctx.addIssue({
            code: zod.ZodIssueCode.custom,
            path: [i, "modes"],
            message: "Invalid connection modes",
          });
        }
      }
    }
  },
);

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

void profileObjectSchema;