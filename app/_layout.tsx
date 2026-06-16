import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { PostHogProvider } from 'posthog-react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import 'react-native-get-random-values';

import { db } from '../db/client';
import migrations from '../db/migrations/migrations';
import { colors } from '../constants/theme';
import { initAnalytics, trackNotificationTapped } from '../lib/analytics';
import { rescheduleAll, setupNotifications } from '../lib/notifications';

// Foreground presentation for local notifications (SDK 56 banner/list API).
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export default function RootLayout() {
  const { success, error } = useMigrations(db, migrations);
  const posthog = useMemo(() => initAnalytics(), []);

  // Once the DB is ready: set up permissions/channel and build the first queue.
  useEffect(() => {
    if (!success) return;
    let cancelled = false;
    (async () => {
      await setupNotifications();
      if (!cancelled) await rescheduleAll();
    })();
    return () => {
      cancelled = true;
    };
  }, [success]);

  // Single source of truth: rebuild the queue every time the app comes to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && success) rescheduleAll();
    });
    return () => sub.remove();
  }, [success]);

  // Track reminder taps (the funnel's notification_tapped event).
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(() => {
      trackNotificationTapped();
    });
    return () => sub.remove();
  }, []);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errText}>Database migration failed</Text>
        <Text style={styles.errSub}>{error.message}</Text>
      </View>
    );
  }

  if (!success) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.pinkHot} />
      </View>
    );
  }

  const tree = (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.night },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="detail" />
        <Stack.Screen name="history" />
        <Stack.Screen name="add" options={{ presentation: 'modal' }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
      </Stack>
    </SafeAreaProvider>
  );

  // Autocapture handles app opens / screen views automatically when configured.
  return posthog ? (
    <PostHogProvider client={posthog} autocapture>
      {tree}
    </PostHogProvider>
  ) : (
    tree
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.night, gap: 8 },
  errText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  errSub: { color: colors.muted, fontSize: 13, paddingHorizontal: 32, textAlign: 'center' },
});
