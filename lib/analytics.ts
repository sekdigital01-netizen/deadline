import Constants from 'expo-constants';
import { PostHog } from 'posthog-react-native';
import type { AssignmentType } from '../db/schema';

// One PostHog instance, created once. Helpers below are the ONLY sanctioned way to
// emit custom events — never call client.capture() ad-hoc elsewhere (see CLAUDE.md).
let client: PostHog | null = null;
let optedOut = false;

const extra = (Constants.expoConfig?.extra ?? {}) as {
  posthogApiKey?: string;
  posthogHost?: string;
};

/**
 * Initialise analytics once at app root. Returns the client so it can be handed to
 * <PostHogProvider> for autocapture. No-ops (returns null) if no API key is set, so
 * the app runs fine without telemetry configured. Stays anonymous — we never identify().
 */
export function initAnalytics(): PostHog | null {
  if (client) return client;
  const apiKey = extra.posthogApiKey?.trim();
  if (!apiKey) return null; // telemetry not configured — fine, run without it
  client = new PostHog(apiKey, { host: extra.posthogHost ?? 'https://us.i.posthog.com' });
  return client;
}

export function getAnalyticsClient(): PostHog | null {
  return client;
}

/** Settings opt-out toggle. Disables all capture without tearing down the client. */
export function setAnalyticsEnabled(enabled: boolean): void {
  optedOut = !enabled;
  if (!client) return;
  if (enabled) client.optIn();
  else client.optOut();
}

export function isAnalyticsEnabled(): boolean {
  return !optedOut;
}

// Fire-and-forget; must never throw into or block the core flow.
function capture(event: string, props?: Record<string, string | number | boolean>): void {
  if (!client || optedOut) return;
  try {
    client.capture(event, props);
  } catch {
    // swallow — analytics must never break the UI
  }
}

export function trackAssignmentAdded(type: AssignmentType, daysUntilDue: number): void {
  capture('assignment_added', { type, days_until_due: daysUntilDue });
}

export function trackAssignmentCompleted(): void {
  capture('assignment_completed');
}

export function trackNotificationScheduled(count: number): void {
  capture('notification_scheduled', { count });
}

export function trackNotificationTapped(): void {
  capture('notification_tapped');
}

export function trackAttachmentAdded(kind: 'image' | 'doc'): void {
  capture('attachment_added', { kind });
}
