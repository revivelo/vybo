# Vínculo mobile

Vínculo is a native Expo app for adults, centered on authentic profiles,
privacy, clear verification, and meaningful connections.

## Current foundation

- Spanish and English interface strings, with Spanish selected by default.
- Dark theme by default; a saved light/dark preference is available in Profile.
- The mobile app uses the existing Express API and PostgreSQL/Drizzle workspace.
- Account creation checks age on the device and API, and records consent.
- Access and refresh tokens are stored in SecureStore on native devices.
- Onboarding records only public profile details and relationship intentions.
- Discovery and messaging stay gated until a real-person verification result is
  confirmed by a provider.
- No sample dating profiles or simulated verification results are included.

## Backend setup

1. Start the API workflow at `artifacts/api-server`.
2. Set up the workspace PostgreSQL schema with
   `pnpm --filter @workspace/db run push`.
3. Keep `SESSION_SECRET` configured as a Replit secret with at least 32
   characters. Do not put it in the mobile app or an `EXPO_PUBLIC_` variable.
4. The mobile development workflow reads the API host from Replit's development
   domain; do not hardcode a host or port in app code.

## Service boundaries

- Express owns authentication, authorization, profile access, matching,
  messaging, reporting, and blocking. Mobile clients never access PostgreSQL
  directly.
- PostgreSQL stores password hashes, rotated refresh-token hashes, profiles,
  matches, messages, blocks, and reports.
- A server-side verification adapter for Veriff, Sumsub, or an approved
  equivalent. Provider results must be validated before updating verification
  status.
- Private photo storage and photo moderation are not configured; profiles
  currently use a neutral image fallback.
- A separate, role-restricted web administration experience for moderation.

The administration panel, production verification, push notifications, video
calls, and store submission are not implemented in this MVP foundation.

## Run and check

- `pnpm --filter @workspace/mobile run dev`
- `pnpm --filter @workspace/mobile run typecheck`
- `pnpm --filter @workspace/api-server run typecheck`
- `pnpm run typecheck`
