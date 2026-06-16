const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Short countdown chip text, e.g. "6h left", "1d 9h", "4d", "overdue". */
export function countdownLabel(dueDate: number, now: number = Date.now()): string {
  const ms = dueDate - now;
  if (ms <= 0) return 'overdue';
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MIN))}m left`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h left`;
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}

/** Day-bucket heading for the grouped list: "Today", "Tomorrow", "Fri 20". */
export function dayHeading(dayStart: number, now: number = Date.now()): string {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((dayStart - today.getTime()) / DAY);
  if (diffDays < 0) return 'Past due';
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  const d = new Date(dayStart);
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
}

/** Long date+time for detail/forms, e.g. "Today, 11:59 PM". */
export function fullWhen(dueDate: number): string {
  return new Date(dueDate).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function localMidnight(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
