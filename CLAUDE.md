# CLAUDE.md — Deadline Reminder

> Working title. A local-first student deadline tracker: students log assignments,
> group projects, and exams as they receive them; the app sorts by urgency and fires
> escalating local reminders so nothing slips. **v1 is fully offline — no backend.**

---

## Stack

- **Expo** (React Native) + **TypeScript** (strict mode)
- **expo-notifications** — local scheduled notifications only (no remote push, no server)
- **expo-sqlite** + **Drizzle ORM** (`drizzle-orm/expo-sqlite`) — local persistence
- **expo-router** for navigation (file-based)
- **posthog-react-native** — anonymous product analytics (SDK only, not a backend we own)
- **expo-image-picker** + **expo-document-picker** — pick an image or document attachment
- **expo-file-system** — persist attachments on-device (use the modern `File`/`Paths` API)
- **expo-calendar** — write far-horizon (≥3-day) reminders as calendar events (see Scheduling)

No auth, no Supabase, no Firebase, no server we run in v1. The only outbound network calls
are PostHog telemetry, which is fire-and-forget and must never block the UI. App data lives
on-device.

---

## Commands

```bash
npx expo start                 # dev server
npx expo run:ios               # build + run a DEV BUILD on iOS (needed for notifications)
npx expo run:android           # build + run a DEV BUILD on Android
npx expo install <pkg>         # always use this, not npm/yarn add — pins Expo-compatible versions
npx tsc --noEmit               # typecheck
npx drizzle-kit generate       # generate SQL migrations after schema changes
```

Migrations are generated with drizzle-kit and applied at runtime via the Expo migrator
(`useMigrations` from `drizzle-orm/expo-sqlite/migrator`) on app start.

---

## Project Structure

```
app/                 # expo-router screens
  index.tsx          # assignment list (sorted by urgency)
  add.tsx            # add/edit assignment form
db/
  schema.ts          # Drizzle table definitions
  client.ts          # sqlite + drizzle setup
  migrations/        # generated SQL (do not hand-edit)
lib/
  notifications.ts   # local notification manager (bundled, stateless rebuild) — see Scheduling
  scheduling.ts      # the reminder ladder + due-day queue + eviction — see Scheduling Algorithm
  calendar.ts        # expo-calendar event lifecycle (create/update/delete) — see Scheduling
  priority.ts        # urgency sort
  analytics.ts       # PostHog init + event helpers — see Telemetry below
  attachments.ts     # pick / persist / delete attachment files — see Attachments below
```

---

## Data Model

```ts
// db/schema.ts
assignments {
  id            integer PK autoincrement
  title         text not null
  course        text
  dueDate       integer not null     // epoch ms, UTC — NEVER a localized string
  type          text                 // 'assignment' | 'group' | 'exam'
  estimatedHours real default 1
  isDone        integer default 0     // boolean as 0/1 — the "Completed" verdict
  missedAt      integer               // epoch ms, nullable — set on the "Missed" verdict for a past-due item
  createdAt     integer not null
  calendarEventId text                // OS calendar event id for far-horizon reminders (nullable)
}
//
// NOTE: there is intentionally NO per-assignment notification-id field. Local notifications
// are bundled per due-DAY and rebuilt from scratch on every reschedule (see Scheduling
// Algorithm), so individual ids are never tracked. Only the CALENDAR event is tracked here,
// because it has a lifecycle (update on edit, delete on complete/delete).

attachments {
  id            integer PK autoincrement
  assignmentId  integer not null     // FK -> assignments.id, ON DELETE CASCADE
  relativePath  text not null        // filename only, NOT an absolute URI — see Attachments
  fileName      text                 // original display name
  mimeType      text
  kind          text                 // 'image' | 'doc'
  createdAt     integer not null
}
```

Store `dueDate` and `createdAt` as epoch milliseconds (UTC). Convert to local only for display.
An assignment has zero or more attachments (separate table, not a column).

An assignment is **resolved** (out of the active list and off the reminder schedule) when
`isDone` is true OR `missedAt` is set. When a deadline passes while still unresolved, the home
screen surfaces a "needs a verdict" card asking *Completed* (sets `isDone`) or *Missed* (sets
`missedAt`). "Missed" deliberately fires no analytics event — the four sanctioned events have no
"missed" — and, like completion, deletes the assignment's calendar event.

---

## Priority Sort (`lib/priority.ts`)

Order incomplete assignments by **urgency**, not just due date:

- Primary: ascending `dueDate` (soonest first).
- Weight by `estimatedHours` so a 10-hour project due in 3 days outranks a 1-hour task
  due tomorrow. A simple ratio works: `urgency = estimatedHours / hoursUntilDue`.
- Completed items (`isDone`) drop to the bottom or hide.

---

## Notification Rules (CRITICAL — read before touching `lib/notifications.ts`)

These are OS-level constraints, not preferences. Violating them makes reminders fail **silently**.
The scheduling *logic* lives in the next section; these are the platform rules it must obey.

1. **iOS caps pending notifications at 64 app-wide.** Exceeding it drops them with no error.
   The day-bundling + rolling window in the Scheduling Algorithm keeps you far under this, but
   never schedule unboundedly.

2. **One source of truth: a single notification manager.** On app foreground AND on any data
   change, it does exactly: `cancelAllScheduledNotificationsAsync()` → recompute the full
   queue → reschedule. Local notifications are **stateless** — fully rebuilt every time, never
   tracked by id, never scheduled incrementally from multiple call sites.

3. **Android setup is mandatory.** Create the notification channel at startup and request
   `POST_NOTIFICATIONS` permission on Android 13+. Missing channel = silent drop.

4. **Timezone-safe scheduling.** Schedule against explicit local-time dates; never fire a
   trigger already in the past.

---

## Scheduling Algorithm (CRITICAL — this is the heart of the app)

> If this is wrong, the app is worthless. Implement it exactly. Do NOT "simplify" it back into
> per-assignment if-statements — the day-based unit and the deadline-sorted eviction are load-
> bearing, and the rationale is written inline so it survives refactors.

### Core unit: the due-DAY, not the assignment

Urgency is measured in **time-to-deadline at day granularity**. The thing we remind about is a
**due-day** — a calendar day that holds one or more assignments. Assignments due the same day
are equal in urgency and are reminded about **together**.

### The reminder ladder

For each due-day, the full set of reminder rungs (offsets before the deadline) is:

```
offset before due-day   mechanism      rationale
──────────────────────────────────────────────────────────────────
7 days                  calendar       far horizon — must fire even if app is never opened
3 days                  calendar       far horizon
2 days                  local notif    near horizon
1 day                   local notif    near horizon
morning-of (08:00 local) local notif   near horizon
```

**Mechanism split is by offset, with a hard handoff at 3 days:** calendar owns rungs ≥ 3 days
out, local notifications own rungs < 3 days out. They share no rung, so a day can never be
double-notified by both layers.

**Why two mechanisms:** a local notification is only (re)scheduled while the app is open, so it
is unreliable for far-out dates a user hasn't opened the app to refresh. A **calendar event
fires on its own with no app involvement and no 64-cap**, so it is the only reliable tool for
long-lead reminders — and by keeping far due-days in the calendar, it also removes them from
competition for the scarce local slots (see eviction).

### The one rule that generates the schedule

Compute `lead = dueDay − now`. **Schedule every rung whose fire-time is still in the future;
drop every rung already past.** That single rule replaces all special cases:

- `lead ≥ 7d` → calendar @7d, @3d; local @2d, @1d, @morning-of (full ladder)
- `lead = 4–6d` → 7d rung is past, dropped; calendar @3d; local @2d, @1d, @morning-of
- `lead = 3d` → calendar @3d (≈now — may skip as redundant); local @2d, @1d, @morning-of
- `lead = 1–2d` → only the surviving local rungs fire
- `lead < 1d` → single local "due soon" nudge (or immediately if morning-of is already past)
- `lead ≤ 0` → schedule nothing

No lead-time range is uncovered.

### Bundling (this is how the priority rule + same-day rule are satisfied)

At each rung time, fire **ONE** notification for the whole due-day, listing the subject names
of every assignment due that day. Never one notification per assignment.

```
Title: 3 assignments due tomorrow
Body:  Essay, Lab Report, Problem Set
```

List the subject/title names. (If a day ever holds many, list the first few then "+N more" —
but names, not just a count.)

This bundling is not cosmetic — it **rebases the budget on days, not assignments**:

```
local notifications ≈ (distinct near-term due-days) × (~3 local rungs)
```

Assignments-per-day are free. A rolling window only schedules local rungs firing within the
next ~4 days, so you would need ~16+ distinct due-days inside a 4-day window to approach 64 —
effectively impossible. The cap becomes a theoretical backstop, not a real limit. (Per-
assignment notifications, by contrast, would blow the cap in exactly the busy-week scenario
this app exists for.)

### Priority / eviction — sort by DEADLINE, never by fire-time

Your rule: *the assignment(s) closest to due get notified first when slots are scarce.* This
holds **only if the sort key is the due-day, not the fire-time of individual reminders.** They
look identical and one is wrong:

> Budget = 1 slot left. Assignment X due in ~1 day (its morning-of rung fires in 18h).
> Assignment Y due in ~2 days (its 2-day rung fires in 2h). Sorting by **fire-time**, Y's 2h
> rung beats X's 18h rung — so Y takes the slot and X, *the sooner deadline*, gets nothing.
> That violates the rule. Sorting by **deadline**, X wins the slot. Correct.

So if the queue ever exceeds budget:

1. Sort **due-days** soonest-first.
2. Allocate each day's local rungs top-down until budget is spent.
3. A due-day that doesn't fit is dropped **whole** — never notify some of a day's assignments
   and drop others. Eviction always falls on the **furthest** days, never the nearest.

Because allocation is nearest-day-first, a more-urgent day can never be evicted by a less-
urgent one — the priority rule holds by construction. Calendar rungs have no cap and are never
in this competition.

### Calendar lifecycle (`expo-calendar` — track every event)

The calendar half is reliable but stateful, and orphaned events are worse than orphaned files
because they sit visibly in the user's *personal* calendar:

- Requires `expo-calendar` and **calendar write permission**. If denied, fall back to local
  notifications for the far rungs too (degraded but functional) — never crash.
- Store the created event id in `assignment.calendarEventId`.
- Edit deadline → update the event. Complete or delete the assignment → **delete the event.**
- Leaking calendar events causes uninstalls and 1-star reviews. Cleanup here is as load-bearing
  as any other rule in this file.

---

## Attachments (CRITICAL — read before touching `lib/attachments.ts`)

Students attach an image (camera or library, via `expo-image-picker`) or a document
(`expo-document-picker`) to an assignment. Storing these wrong loses files silently, so these
rules are non-negotiable:

1. **Copy into permanent storage immediately.** Pickers return files in a **cache/temp**
   location the OS can purge at any time. On pick, copy the file into the app's **document
   directory** and reference that copy. Never store the picker's returned URI directly.

2. **Persist the RELATIVE path, never the absolute URI.** The document directory's absolute
   path **changes between app installs and updates** (especially on iOS) — a stored full
   `file://…` URI will point at nothing after the next update. Store only the filename
   (`relativePath`) in SQLite, and rebuild the full path at read time:
   `new File(Paths.document, attachment.relativePath)`.

3. **Use the modern API.** Import `File`, `Directory`, `Paths` from `expo-file-system` (the
   class-based API). Do **not** use the deprecated functional API (`FileSystem.copyAsync`,
   `FileSystem.documentDirectory`) from `expo-file-system/legacy`.

4. **Clean up on delete.** When an assignment (or attachment) is deleted, delete its file
   from disk too — the `ON DELETE CASCADE` only clears the DB row, not the bytes. Orphaned
   files leak storage forever.

5. Generate a unique stored filename (e.g. `${id}-${uuid}.${ext}`) so two attachments named
   `scan.jpg` don't collide.

Optional nicety: iOS rich notifications can display an image attachment — only wire this up
after the core flow works, and keep it iOS-guarded.

---

## Telemetry (`lib/analytics.ts`)

Product analytics via **PostHog**. This is the admin/usage dashboard — we build no custom
dashboard and run no backend. The PostHog web UI *is* the dashboard.

- **Init once** at app root with `posthog-react-native`. Autocapture handles app opens,
  screen views, and lifecycle events automatically.
- **Fire exactly these four custom events** at their moments — they define the core-loop funnel.
  Do not invent ad-hoc events scattered through the code; route everything through
  `lib/analytics.ts` helpers:
  - `assignment_added` — on successful insert (include `type`, days-until-due as properties)
  - `assignment_completed` — when `isDone` flips to true
  - `notification_scheduled` — when the manager schedules a reminder
  - `notification_tapped` — when a reminder is opened
  - (optional) `attachment_added` — only if you want to measure attachment usage; if added,
    it goes through the same `lib/analytics.ts` helper, never a raw `capture()` call
- **Keep it anonymous.** Rely on PostHog's default anonymous device ID. **Never call
  `identify()` with a name, email, or anything personal** — these are students; staying
  anonymous keeps privacy obligations minimal.
- **Offline-safe by default.** The SDK batches and flushes on reconnect; never block UI or
  the core flow on an analytics call.
- Requires the **dev build** (native SDK), same as notifications — won't run in Expo Go.
- Provide an **opt-out toggle** in settings that disables capture.

The funnel (added → completed) and a retention view are defined once in the PostHog dashboard,
not in code.

---

## Testing Notifications

- **Physical device required.** Emulators/simulators do not fire local notifications.
- **Use a dev build** (`expo run:ios` / `run:android`), NOT Expo Go — Expo Go has notification
  limitations as of recent SDKs.

---

## Conventions

- Functional components + hooks only; no class components.
- TypeScript strict; no `any` — model DB rows with Drizzle's inferred types.
- Keep side effects (scheduling, permissions) in `lib/`, not inside screen components.

---

## Out of Scope for v1 (do not build unless asked)

- Any backend, account system, or cloud sync we operate (PostHog analytics is the one
  sanctioned exception — it's a managed SDK, not infrastructure we run).
- Shared / group-project deadlines across multiple users — this is the v2 feature that
  will justify a backend (Supabase realtime). Keep v1's schema clean so it can extend later.
- Widgets and monetization plumbing. (Calendar integration is now IN scope — it's the
  far-horizon reminder mechanism in the Scheduling Algorithm, not a nice-to-have.)
