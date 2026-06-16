import * as Calendar from 'expo-calendar';
import { Platform } from 'react-native';

const DAY_MS = 86_400_000;
const MIN = 1; // expo-calendar alarm offsets are in MINUTES
const CALENDAR_TITLE = 'Deadline reminders';

// The calendar half owns the far rungs: 7 days and 3 days before the deadline.
// Each assignment gets ONE event (tracked via assignment.calendarEventId) whose
// alarms cover whichever far rungs are still in the future. Local notifications
// own everything < 3 days out, so the two layers never share a rung.
const FAR_RUNGS_DAYS = [7, 3] as const;

let cachedCalendarId: string | null = null;

/**
 * Ensure calendar write access and return a writable calendar id, or null if the
 * user denied permission. Callers MUST treat null as "fall back to local-only" and
 * never crash (see CLAUDE.md › Calendar lifecycle).
 */
export async function ensureCalendarAccess(): Promise<string | null> {
  const { status } = await Calendar.requestCalendarPermissionsAsync();
  if (status !== 'granted') return null;
  if (cachedCalendarId) return cachedCalendarId;

  const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  const existing = calendars.find((c) => c.title === CALENDAR_TITLE && c.allowsModifications);
  if (existing) {
    cachedCalendarId = existing.id;
    return cachedCalendarId;
  }

  // Create our own calendar so we never pollute (or fail to clean up) a system one.
  const source =
    Platform.OS === 'ios'
      ? await Calendar.getDefaultCalendarAsync().then((c) => c.source)
      : { isLocalAccount: true, name: CALENDAR_TITLE, type: Calendar.SourceType.LOCAL };

  cachedCalendarId = await Calendar.createCalendarAsync({
    title: CALENDAR_TITLE,
    color: '#FF45BA',
    entityType: Calendar.EntityTypes.EVENT,
    sourceId: Platform.OS === 'ios' ? (source as Calendar.Source).id : undefined,
    source: Platform.OS === 'android' ? (source as Calendar.Source) : undefined,
    name: CALENDAR_TITLE,
    ownerAccount: 'personal',
    accessLevel: Calendar.CalendarAccessLevel.OWNER,
  });
  return cachedCalendarId;
}

function futureFarAlarms(deadline: number, now: number): Calendar.Alarm[] {
  return FAR_RUNGS_DAYS.filter((d) => deadline - d * DAY_MS > now).map((d) => ({
    relativeOffset: -d * 24 * 60 * MIN, // minutes before the event start
  }));
}

/**
 * Create or update the far-horizon calendar event for an assignment.
 * Returns the event id to persist in assignment.calendarEventId, or null if we
 * couldn't write to the calendar (permission denied / no future far rungs).
 */
export async function upsertDeadlineEvent(opts: {
  title: string;
  deadline: number;
  existingId?: string | null;
  now?: number;
}): Promise<string | null> {
  const now = opts.now ?? Date.now();
  const alarms = futureFarAlarms(opts.deadline, now);

  // No far rung left in the future → no calendar event needed; clean up any old one.
  if (alarms.length === 0) {
    await deleteDeadlineEvent(opts.existingId);
    return null;
  }

  const calId = await ensureCalendarAccess();
  if (!calId) return null; // degraded but functional — local rungs still fire

  const details: Parameters<typeof Calendar.createEventAsync>[1] = {
    title: `Due: ${opts.title}`,
    startDate: new Date(opts.deadline),
    endDate: new Date(opts.deadline + 60 * 60 * 1000),
    alarms,
  };

  if (opts.existingId) {
    try {
      await Calendar.updateEventAsync(opts.existingId, details);
      return opts.existingId;
    } catch {
      // Event was deleted out from under us — fall through and recreate.
    }
  }
  return Calendar.createEventAsync(calId, details);
}

/** Delete the tracked event. Safe to call with null / a stale id. */
export async function deleteDeadlineEvent(id?: string | null): Promise<void> {
  if (!id) return;
  try {
    await Calendar.deleteEventAsync(id);
  } catch {
    // already gone — nothing to clean up
  }
}
