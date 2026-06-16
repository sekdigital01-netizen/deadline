import type { Assignment } from '../db/schema';

const HOUR_MS = 3_600_000;

/**
 * Urgency = estimatedHours / hoursUntilDue, so a 10-hour project due in 3 days
 * outranks a 1-hour task due tomorrow. Higher score = more urgent.
 * Overdue (and not done) items are treated as maximally urgent.
 */
export function urgencyScore(a: Assignment, now: number = Date.now()): number {
  const hoursUntilDue = (a.dueDate - now) / HOUR_MS;
  if (hoursUntilDue <= 0) return Number.POSITIVE_INFINITY;
  return a.estimatedHours / hoursUntilDue;
}

/**
 * Order incomplete assignments by urgency; completed items sink to the bottom.
 * Ties on urgency fall back to soonest dueDate.
 */
export function sortByUrgency(items: Assignment[], now: number = Date.now()): Assignment[] {
  return [...items].sort((a, b) => {
    if (a.isDone !== b.isDone) return a.isDone ? 1 : -1; // done last
    const ua = urgencyScore(a, now);
    const ub = urgencyScore(b, now);
    if (ub !== ua) return ub - ua; // more urgent first
    return a.dueDate - b.dueDate; // soonest first
  });
}
