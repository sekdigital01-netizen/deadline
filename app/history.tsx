import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '../db/client';
import { assignments, type Assignment } from '../db/schema';
import { colors, radius } from '../constants/theme';
import { fullWhen } from '../lib/format';
import { setDone } from '../lib/repository';

type Outcome = 'completed' | 'missed';

function outcomeOf(a: Assignment): Outcome {
  return a.isDone ? 'completed' : 'missed';
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data } = useLiveQuery(db.select().from(assignments));

  const rows = (data ?? []) as Assignment[];
  const resolved = useMemo(
    () => rows.filter((a) => a.isDone || a.missedAt != null).sort((a, b) => b.dueDate - a.dueDate),
    [rows],
  );
  const completed = resolved.filter((a) => a.isDone).length;
  const missed = resolved.length - completed;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40, paddingHorizontal: 18 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <Pressable style={styles.iconBtn} hitSlop={10} onPress={() => router.back()}>
            <Text style={styles.iconGlyph}>‹</Text>
          </Pressable>
          <Text style={styles.heading}>History</Text>
          <View style={{ width: 38 }} />
        </View>

        {resolved.length > 0 && (
          <Text style={styles.summary}>
            {completed} completed · {missed} missed
          </Text>
        )}

        {resolved.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No history yet</Text>
            <Text style={styles.emptySub}>Completed and missed deadlines land here.</Text>
          </View>
        ) : (
          resolved.map((item) => (
            <HistoryRow key={item.id} item={item} onPress={() => router.push(`/add?id=${item.id}`)} />
          ))
        )}
      </ScrollView>
    </View>
  );
}

function HistoryRow({ item, onPress }: { item: Assignment; onPress: () => void }) {
  const outcome = outcomeOf(item);
  const done = outcome === 'completed';
  const accent = done ? colors.mint : colors.pink;
  return (
    <Pressable style={styles.row} onPress={onPress}>
      <View style={[styles.badge, { backgroundColor: `${accent}22`, borderColor: `${accent}55` }]}>
        <Text style={[styles.badgeText, { color: accent }]}>{done ? '✓' : '✕'}</Text>
      </View>
      <View style={styles.body}>
        <Text style={[styles.title, done && styles.titleDone]} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {item.course ? `${item.course} · ` : ''}
          {item.type} · was due {fullWhen(item.dueDate)}
        </Text>
      </View>
      {done ? (
        <Text style={[styles.outcome, { color: accent }]}>Completed</Text>
      ) : (
        // Reclassify a missed item you actually finished. Nested Pressable captures the
        // tap so the row's reschedule press doesn't also fire.
        <Pressable style={styles.markDone} hitSlop={8} onPress={() => setDone(item.id, true)}>
          <Text style={styles.markDoneText}>✓ Mark done</Text>
        </Pressable>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.night },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGlyph: { color: colors.text, fontSize: 22, lineHeight: 24 },
  heading: { color: colors.text, fontSize: 17, fontWeight: '600' },
  summary: { color: colors.faint, fontSize: 12, marginBottom: 18, marginLeft: 2 },
  empty: { marginTop: 90, alignItems: 'center', gap: 6 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '600' },
  emptySub: { color: colors.muted, fontSize: 13, textAlign: 'center', paddingHorizontal: 40 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    borderRadius: radius.card,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 9,
  },
  badge: { width: 30, height: 30, borderRadius: 9, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 14, fontWeight: '700' },
  body: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 14, fontWeight: '500' },
  titleDone: { color: colors.muted },
  sub: { color: colors.faint, fontSize: 12, marginTop: 2 },
  outcome: { fontSize: 11, fontWeight: '600' },
  markDone: {
    backgroundColor: `${colors.mint}1F`,
    borderWidth: 1,
    borderColor: `${colors.mint}55`,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  markDoneText: { color: colors.mint, fontSize: 11, fontWeight: '700' },
});
