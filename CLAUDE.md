# cyf-backend

Express + Prisma backend for **Call Your Friends**, an app for coordinating spontaneous phone calls with friends.

## Sibling repo: the frontend

The client lives at `../call-your-friends` (React Native + Expo, Redux Toolkit / RTK Query). Many features touch both repos; when changing an endpoint's request or response shape, update the frontend too.

- Frontend API calls: `../call-your-friends/services/*Api.ts` (RTK Query endpoints injected into `services/api.ts`)
- Base URL / auth header: `../call-your-friends/services/baseQuery.ts`, `../call-your-friends/environment.js`
- Frontend copies of shared types: `../call-your-friends/types/` (notably `meetings-offers.ts`, `userSignalsTypes.ts`)

**Types are duplicated, not shared.** State/enum types in `types.ts` (`MeetingState`, `OfferState`, `BroadcastSubState`, `SignalType`, etc.) are hand-copied into the frontend's `types/`. Keep both in sync when adding or changing a value.

## Layout

- `app.ts` – Express app; every route is registered here. Most endpoints are `POST /api/<verb-noun>` with JSON bodies, including reads (e.g. `/api/get-meetings`).
- `endpoint-handlers/` – one file per domain; thin request/response handlers (validate body, call into `backend/`, return JSON).
- `backend/` – domain logic (meetings, offers, broadcast, friendship, groups, invites, signals, AI).
  - `backend/query/` – read-only Prisma lookups
  - `backend/update/` – Prisma writes
  - `backend/events/` – internal event bus; `handlers/` react to events (e.g. send push notifications). Registered via side-effect import in `app.ts`.
  - `backend/ai/` – OpenAI-based meeting suggestions and "suggest new time"
  - `backend/auth.ts` – better-auth setup (mounted at `/api/auth/*`)
- `types.ts` – shared domain types, state constants and helpers like `isBroadcastMeeting`.
- `prisma/schema.prisma` – DB schema; client is generated into `generated/prisma`.
- `docs/` – design notes and migration plans (gitignored, may be stale).

## Domain concepts

- **Meeting** – a proposed or confirmed call. States: `DRAFT → SEARCHING → ACCEPTED`, plus `REJECTED`, `PAST`, `EXPIRED`, `CANCELED`, `DISMISSED_DRAFT`. `DRAFT` meetings are AI suggestions.
- **Offer** – a meeting sent to a target user (`OPEN | ACCEPTED | REJECTED | EXPIRED`).
- **Broadcast** – "I'm free now." Fanned out as offers to friends; first to accept claims it (`UNCLAIMED → PENDING_CLAIMED → CLAIMED`), and other offers are removed.
- **User signals** – user preferences/patterns (e.g. `SOCIAL_BATTERY`, `WORK_HOURS`) fed into AI suggestions.
- **Groups** – named sets of friends that meetings and broadcasts can target.

## Commands

- `npm test` – Jest (ESM via ts-jest); tests live in `tests/` (`unit/`, `events/`, `ai/`, shared mocks in `tests/helpers/`)
- `npx tsc --noEmit` – type-check
- `npx prisma migrate dev --name <name>` – after editing `schema.prisma`
- `npm run build` / `npm start` – compile to `dist/` and run (deployed on Render)

## Conventions

- ESM: relative imports use the `.js` extension even for `.ts` files.
- Background cleanup: `POST /api/cron/process-meetings` (needs `Authorization: Bearer $CRON_SECRET`) moves expired meetings to PAST and expires their offers. A GitHub Actions workflow (`.github/workflows/process-meetings.yml`) calls it every 15 minutes. Reads and accepts check `expiresAt` themselves, so correctness never depends on the job having run.
