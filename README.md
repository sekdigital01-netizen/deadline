# Deadline Reminder

Local-first student deadline tracker (Expo + TypeScript). See `CLAUDE.md` for the full
spec and architecture. **v1 is fully offline — no backend.**

## Setup

```bash
npm install --legacy-peer-deps      # --legacy-peer-deps: a transitive RN peer (worklets) conflicts
npm run typecheck                   # tsc --noEmit
```

### Run on a device (required for notifications + analytics)

Notifications and the PostHog native SDK do **not** work in Expo Go or on a simulator —
you need a **dev build on a physical device**.

```bash
npm run ios        # = expo run:ios     (build + install a dev build)
npm run android    # = expo run:android
npm start          # dev server (--dev-client) once a dev build is installed
```

## Database migrations

Schema lives in `db/schema.ts`. After changing it:

```bash
npm run db:generate   # drizzle-kit generate → db/migrations/*.sql + migrations.js
```

Migrations are applied at runtime on app start via `useMigrations` in `app/_layout.tsx`.

## Analytics (optional)

Telemetry is off until you set a key. Put your PostHog project key in `app.json` →
`expo.extra.posthogApiKey`. With no key the app runs fine; analytics simply no-op.
There's an opt-out toggle in Settings.

## Layout

- `app/` — expo-router screens (`index` list, `add` form, `settings`)
- `db/` — Drizzle schema, client, generated migrations
- `lib/` — side effects: `scheduling`, `notifications`, `calendar`, `attachments`,
  `priority`, `analytics`, `repository` (DB writes + calendar + reschedule wiring)
- `constants/theme.ts` — palette from `deadlines-ui-direction.html`
