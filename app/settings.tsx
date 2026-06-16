import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../constants/theme';
import { isAnalyticsEnabled, setAnalyticsEnabled } from '../lib/analytics';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [analytics, setAnalytics] = useState(isAnalyticsEnabled());

  const toggleAnalytics = (value: boolean) => {
    setAnalytics(value);
    setAnalyticsEnabled(value);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 12 }]}>
      <View style={styles.topRow}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={styles.done}>Done</Text>
        </Pressable>
        <Text style={styles.heading}>Settings</Text>
        <View style={{ width: 44 }} />
      </View>

      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>Anonymous analytics</Text>
          <Text style={styles.rowSub}>Helps improve the app. No personal data, ever.</Text>
        </View>
        <Switch
          value={analytics}
          onValueChange={toggleAnalytics}
          trackColor={{ true: colors.purple, false: colors.borderSoft }}
          thumbColor="#fff"
        />
      </View>

      <Text style={styles.footnote}>Deadline · v1 · all data stays on this device.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.night, paddingHorizontal: 18 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  done: { color: colors.purpleLt, fontSize: 15, fontWeight: '600', width: 44 },
  heading: { color: colors.text, fontSize: 17, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 16,
    gap: 14,
  },
  rowText: { flex: 1 },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '500' },
  rowSub: { color: colors.muted, fontSize: 12, marginTop: 3 },
  footnote: { color: colors.faint, fontSize: 12, textAlign: 'center', marginTop: 'auto', marginBottom: 24 },
});
