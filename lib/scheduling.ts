import type { Assignment } from '../db/schema';

// ─────────────────────────────────────────────────────────────────────────────
// The reminder ladder (see CLAUDE.md › Scheduling Algorithm).
//
// offset before due-day   mechanism      owned by
// ────────────────────────────────────────────────────
// 7 days                  calendar       lib/calendar.ts (event alarms)
// 3 days                  calendar       lib/calendar.ts (event alarms)
// 2 days                  local notif    THIS FILE + lib/notifications.ts
// 1 day                   local notif    THIS FILE + lib/notifications.ts
// morning-of (08:00)      local notif    THIS FILE + lib/notifications.ts
//
// Hard handoff at 3 days: calendar owns rungs >= 3d, local owns rungs < 3d. They
// share no rung, so a day is never double-notified. This file computes ONLY the
// local half — the near-horizon, day-bundled, budget-constrained notifications.
// ─────────────────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;
const MORNING_HOUR = 8;

/** iOS caps pending notifications at 64 app-wide. Stay well under with headroom. */
export const LOCAL_BUDGET = 60;

/** Only schedule local rungs firing within this rolling window from now. */
export const WINDOW_DAYS = 4;

export interface ScheduledNotification {
  /** epoch ms — always in the future relative to the `now` it was built with. */
  fireAt: number;
  title: string;
  body: string;
  /** local-midnight of the due-day this reminder is for (debug / dedupe key). */
  dueDayStart: number;
}

function localMidnight(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function atHour(dayStart: number, hour: number): number {
  const d = new Date(dayStart);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

// ─────────────────────────────────────────────────────────────────────────────
// Ladder description (for the detail screen). This presents the SAME ladder the
// scheduler acts on — calendar owns rungs >= 3d, local owns rungs < 3d — annotated
// with each rung's fire-time and whether it's still upcoming or already passed.
// Display-only; the actual queue is still built by buildLocalQueue / lib/calendar.ts.
// ─────────────────────────────────────────────────────────────────────────────

export type LadderMechanism = 'calendar' | 'local';

export interface LadderRung {
  key: string;
  label: string;
  mechanism: LadderMechanism;
  fireAt: number;
  status: 'upcoming' | 'passed';
}

const LADDER: { key: string; label: string; days: number; mechanism: LadderMechanism; anchor: 'deadline' | 'morning' }[] = [
  { key: '7d', label: '1 week before', days: 7, mechanism: 'calendar', anchor: 'deadline' },
  { key: '3d', label: '3 days before', days: 3, mechanism: 'calendar', anchor: 'deadline' },
  { key: '2d', label: '2 days before', days: 2, mechanism: 'local', anchor: 'morning' },
  { key: '1d', label: '1 day before', days: 1, mechanism: 'local', anchor: 'morning' },
  { key: 'morning', label: 'Morning of, 8:00 AM', days: 0, mechanism: 'local', anchor: 'morning' },
];

export function describeLadder(deadline: number, now: number = Date.now()): LadderRung[] {
  const morning = atHour(localMidnight(deadline), MORNING_HOUR);
  return LADDER.map((r) => {
    // Calendar rungs fire relative to the exact deadline; local rungs are 08:00-anchored.
    const fireAt = r.anchor === 'deadline' ? deadline - r.days * DAY_MS : morning - r.days * DAY_MS;
    const status: LadderRung['status'] = fireAt > now && fireAt < deadline ? 'upcoming' : 'passed';
    return { key: r.key, label: r.label, mechanism: r.mechanism, fireAt, status };
  });
}

type RungLabel = '2 days' | 'tomorrow' | 'today' | 'due-soon';

function bundle(titles: string[], label: RungLabel): { title: string; body: string } {
  const when =
    label === '2 days' ? 'in 2 days' : label === 'tomorrow' ? 'tomorrow' : label === 'today' ? 'today' : 'soon';
  const n = titles.length;
  const noun = n === 1 ? 'assignment' : 'assignments';
  const shown = titles.slice(0, 3).join(', ');
  const more = n > 3 ? `, +${n - 3} more` : '';
  return { title: `${n} ${noun} due ${when}`, body: shown + more };
}

interface DayPlan {
  dayStart: number;
  deadline: number; // latest dueDate among the day's assignments (drives countdown + sort)
  rungs: ScheduledNotification[];
}

/**
 * Build the full local-notification queue from scratch (stateless rebuild).
 *
 * The single generating rule: schedule every rung whose fire-time is still in the
 * future; drop every rung already past. Then apply the rolling window and, if the
 * queue still exceeds budget, evict whole due-days furthest-first (deadline sort).
 */
export function buildLocalQueue(items: Assignment[], now: number = Date.now()): ScheduledNotification[] {
  // 1. Group future, incomplete assignments by their local due-day.
  const byDay = new Map<number, Assignment[]>();
  for (const a of items) {
    if (a.isDone || a.missedAt != null) continue; // resolved → no reminders
    if (a.dueDate <= now) continue; // overdue gets no scheduled reminder (lead <= 0)
    const key = localMidnight(a.dueDate);
    const group = byDay.get(key);
    if (group) group.push(a);
    else byDay.set(key, [a]);
  }

  // 2. Compute the surviving local rungs for each due-day.
  const windowEnd = now + WINDOW_DAYS * DAY_MS;
  const dayPlans: DayPlan[] = [];

  for (const [dayStart, group] of byDay) {
    const deadline = Math.max(...group.map((a) => a.dueDate));
    const titles = group.map((a) => a.title);
    const morning = atHour(dayStart, MORNING_HOUR);
    const lead = deadline - now;
    const rungs: ScheduledNotification[] = [];

    const push = (fireAt: number, label: RungLabel) => {
      // future, before the deadline itself, and inside the rolling window
      if (fireAt > now && fireAt < deadline && fireAt <= windowEnd) {
        rungs.push({ fireAt, dueDayStart: dayStart, ...bundle(titles, label) });
      }
    };

    if (lead >= DAY_MS) {
      // Each rung anchored to 08:00 local; "1 day before" == morning-of minus a day.
      push(morning - 2 * DAY_MS, '2 days');
      push(morning - 1 * DAY_MS, 'tomorrow');
      push(morning, 'today');
    } else {
      // lead < 1 day: a single "due soon" nudge. If 08:00 already passed, nudge now-ish.
      const fireAt = morning > now ? morning : now + 60_000;
      if (fireAt < deadline && fireAt <= windowEnd) {
        rungs.push({ fireAt, dueDayStart: dayStart, ...bundle(titles, 'due-soon') });
      }
    }

    if (rungs.length > 0) dayPlans.push({ dayStart, deadline, rungs });
  }

  // 3. Eviction — sort due-days SOONEST-FIRST by deadline, allocate top-down until
  //    budget is spent. A day that doesn't fit is dropped WHOLE; because allocation
  //    is nearest-first, eviction can only fall on the furthest days. (Sorting by
  //    fire-time here would be a subtle bug — see CLAUDE.md.)
  dayPlans.sort((a, b) => a.deadline - b.deadline);

  const queue: ScheduledNotification[] = [];
  for (const plan of dayPlans) {
    if (queue.length + plan.rungs.length > LOCAL_BUDGET) break; // drop this + all further days
    queue.push(...plan.rungs);
  }

  return queue.sort((a, b) => a.fireAt - b.fireAt);
}
