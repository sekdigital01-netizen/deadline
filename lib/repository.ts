import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { assignments, attachments, type Assignment, type AssignmentType } from '../db/schema';
import { trackAssignmentAdded, trackAssignmentCompleted } from './analytics';
import { deleteAttachmentFile } from './attachments';
import { deleteDeadlineEvent, upsertDeadlineEvent } from './calendar';
import { rescheduleAll } from './notifications';

const DAY_MS = 86_400_000;

export interface AssignmentInput {
  title: string;
  course?: string | null;
  dueDate: number; // epoch ms
  type: AssignmentType;
  estimatedHours: number;
}

/** Insert an assignment, create its far-horizon calendar event, and reschedule. */
export async function addAssignment(input: AssignmentInput): Promise<Assignment> {
  const now = Date.now();
  const [row] = await db
    .insert(assignments)
    .values({
      title: input.title.trim(),
      course: input.course?.trim() || null,
      dueDate: input.dueDate,
      type: input.type,
      estimatedHours: input.estimatedHours,
      createdAt: now,
    })
    .returning();

  // Calendar lifecycle: create the >=3d event and persist its id (null if denied).
  const eventId = await upsertDeadlineEvent({ title: row.title, deadline: row.dueDate, now });
  if (eventId) {
    await db.update(assignments).set({ calendarEventId: eventId }).where(eq(assignments.id, row.id));
  }

  trackAssignmentAdded(input.type, Math.round((input.dueDate - now) / DAY_MS));
  await rescheduleAll();
  return { ...row, calendarEventId: eventId };
}

/** Edit an assignment; keeps the calendar event and the notification queue in sync. */
export async function updateAssignment(
  id: number,
  input: AssignmentInput,
  opts: { reopen?: boolean } = {},
): Promise<void> {
  const existing = await db.query.assignments.findFirst({ where: eq(assignments.id, id) });
  if (!existing) return;

  const fields = {
    title: input.title.trim(),
    course: input.course?.trim() || null,
    dueDate: input.dueDate,
    type: input.type,
    estimatedHours: input.estimatedHours,
    // Editing a resolved item through the form clears both resolution flags so the
    // new (future) due date returns it to the active list — reschedule-to-reopen.
    ...(opts.reopen ? { isDone: false, missedAt: null } : {}),
  };

  await db.update(assignments).set(fields).where(eq(assignments.id, id));

  const eventId = await upsertDeadlineEvent({
    title: input.title,
    deadline: input.dueDate,
    existingId: existing.calendarEventId,
  });
  await db.update(assignments).set({ calendarEventId: eventId }).where(eq(assignments.id, id));

  await rescheduleAll();
}

/** Mark done/undone. Completing deletes the calendar event (no orphans) + reschedules. */
export async function setDone(id: number, done: boolean): Promise<void> {
  const existing = await db.query.assignments.findFirst({ where: eq(assignments.id, id) });
  if (!existing) return;

  // Completing also clears any "missed" verdict — an item is never both (e.g. reclassifying
  // a missed item to completed from the history view).
  await db.update(assignments).set(done ? { isDone: true, missedAt: null } : { isDone: false }).where(eq(assignments.id, id));

  if (done) {
    await deleteDeadlineEvent(existing.calendarEventId);
    await db.update(assignments).set({ calendarEventId: null }).where(eq(assignments.id, id));
    trackAssignmentCompleted();
  } else {
    // Re-open: recreate the far event if any far rung is still in the future.
    const eventId = await upsertDeadlineEvent({ title: existing.title, deadline: existing.dueDate });
    await db.update(assignments).set({ calendarEventId: eventId }).where(eq(assignments.id, id));
  }

  await rescheduleAll();
}

/**
 * Past-due "Missed" verdict: resolve the item out of the active list without marking
 * it completed. Deletes its (now-stale) calendar event and reschedules. No analytics
 * event — the four sanctioned events don't include "missed" (see CLAUDE.md › Telemetry).
 */
export async function setMissed(id: number): Promise<void> {
  const existing = await db.query.assignments.findFirst({ where: eq(assignments.id, id) });
  if (!existing) return;

  await db.update(assignments).set({ missedAt: Date.now() }).where(eq(assignments.id, id));
  await deleteDeadlineEvent(existing.calendarEventId);
  await db.update(assignments).set({ calendarEventId: null }).where(eq(assignments.id, id));

  await rescheduleAll();
}

/** Delete an assignment: its calendar event, its attachment files, then the row. */
export async function deleteAssignment(id: number): Promise<void> {
  const existing = await db.query.assignments.findFirst({ where: eq(assignments.id, id) });
  if (!existing) return;

  await deleteDeadlineEvent(existing.calendarEventId);

  // Clean up attachment bytes before the CASCADE drops their rows.
  const files = await db.select().from(attachments).where(eq(attachments.assignmentId, id));
  for (const f of files) deleteAttachmentFile(f);

  await db.delete(assignments).where(eq(assignments.id, id));
  await rescheduleAll();
}
