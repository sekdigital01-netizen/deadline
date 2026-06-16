import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { db } from '../db/client';
import { assignments } from '../db/schema';
import { trackNotificationScheduled } from './analytics';
import { buildLocalQueue } from './scheduling';

export const CHANNEL_ID = 'deadlines';

/**
 * One-time startup setup: Android notification channel (mandatory — a missing channel
 * silently drops every notification) + permission request (POST_NOTIFICATIONS on
 * Android 13+, alert/sound on iOS). Returns whether we may post notifications.
 */
export async function setupNotifications(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Deadline reminders',
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#FF45BA',
    });
  }
  const settings = await Notifications.getPermissionsAsync();
  let granted = settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  if (!granted) {
    const req = await Notifications.requestPermissionsAsync();
    granted = req.granted || req.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  }
  return granted;
}

// Guard against overlapping rebuilds (e.g. foreground + data-change firing together).
let rebuilding = false;

/**
 * THE single source of truth for local notifications. Called on app foreground and
 * after ANY data change. Always: cancel everything → recompute the full queue from
 * scratch → reschedule. Local notifications are stateless — never tracked by id,
 * never scheduled incrementally from anywhere else.
 */
export async function rescheduleAll(): Promise<void> {
  if (rebuilding) return;
  rebuilding = true;
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();

    const rows = await db.select().from(assignments);
    const queue = buildLocalQueue(rows);

    for (const n of queue) {
      await Notifications.scheduleNotificationAsync({
        content: { title: n.title, body: n.body },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(n.fireAt),
          channelId: CHANNEL_ID,
        },
      });
    }

    trackNotificationScheduled(queue.length);
  } finally {
    rebuilding = false;
  }
}
