import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// All timestamps are epoch MILLISECONDS, UTC. Convert to local only for display.
export const assignments = sqliteTable('assignments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  course: text('course'),
  dueDate: integer('due_date').notNull(), // epoch ms, UTC — never a localized string
  type: text('type', { enum: ['assignment', 'group', 'exam'] })
    .notNull()
    .default('assignment'),
  estimatedHours: real('estimated_hours').notNull().default(1),
  isDone: integer('is_done', { mode: 'boolean' }).notNull().default(false), // 0/1 in SQLite
  // Set (epoch ms) when the user gives a past-due item the "Missed" verdict. Null = not missed.
  // An item is "resolved" (out of the active list) when isDone OR missedAt != null.
  missedAt: integer('missed_at'),
  createdAt: integer('created_at').notNull(),
  // OS calendar event id for the far-horizon (>=3d) reminders. Nullable.
  // This is the ONLY notification handle we persist — local notifications are
  // rebuilt statelessly per due-day and never tracked by id (see lib/scheduling.ts).
  calendarEventId: text('calendar_event_id'),
});

export const attachments = sqliteTable('attachments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  assignmentId: integer('assignment_id')
    .notNull()
    .references(() => assignments.id, { onDelete: 'cascade' }),
  // Filename (relative to the document dir), NOT an absolute file:// URI.
  // The absolute document-dir path changes across installs/updates — see lib/attachments.ts.
  relativePath: text('relative_path').notNull(),
  fileName: text('file_name'), // original display name
  mimeType: text('mime_type'),
  kind: text('kind', { enum: ['image', 'doc'] }),
  createdAt: integer('created_at').notNull(),
});

export type Assignment = typeof assignments.$inferSelect;
export type NewAssignment = typeof assignments.$inferInsert;
export type Attachment = typeof attachments.$inferSelect;
export type NewAttachment = typeof attachments.$inferInsert;
export type AssignmentType = Assignment['type'];
