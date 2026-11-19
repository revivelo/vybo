# Vínculo mobile

Vínculo is a native Expo app for adults, centered on authentic profiles,
privacy, clear verification, and meaningful connections.

## Current foundation

- Spanish and English interface strings, with Spanish selected by default.
- Dark theme by default; a saved light/dark preference is available in Profile.
- Supabase email sign-in and account-creation flows are wired to environment
  configuration.
- Account creation checks age locally and again in the database trigger.
- Onboarding records only public profile details and relationship intentions.
- Discovery and messaging stay gated until a real-person verification result is
  confirmed by a provider.
- No sample dating profiles or simulated verification results are included.
- The first normalized PostgreSQL schema and row-level policies are in
  `supabase/migrations/202611190001_initial_schema.sql`.

## Supabase setup

1. Create a Supabase project.
2. Apply the SQL migration in the Supabase SQL Editor.
3. Add the project URL as `EXPO_PUBLIC_SUPABASE_URL`.
4. Add the project publishable key as `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
   The app also accepts the legacy `EXPO_PUBLIC_SUPABASE_ANON_KEY` name.
5. Restart the mobile workflow after setting these values.
6. Configure email confirmation and the app's allowed redirect URLs in Supabase.

Only the publishable/anon key belongs in the mobile app. Never place a service
role key or verification-provider secret in an `EXPO_PUBLIC_` variable or the
mobile bundle.

The Supabase connection and live identity verification are not configured in
this workspace yet. Until a real provider confirms a user's status, the app
must not show a verification badge or allow dating interactions.

## Planned service boundaries

- Supabase Auth and PostgreSQL/RLS for accounts and persistent data.
- Supabase Storage for private profile-photo uploads; photos remain unavailable
  to discovery until moderation approves them.
- A server-side verification adapter for Veriff, Sumsub, or an approved
  equivalent. Provider results must be validated before updating verification
  status.
- A separate, role-restricted web administration experience for moderation.

The administration panel, production verification, push notifications, video
calls, and store submission are not implemented in this first mobile foundation.

## Run and check

- `pnpm --filter @workspace/mobile run dev`
- `pnpm --filter @workspace/mobile run typecheck`
- `pnpm run typecheck`
