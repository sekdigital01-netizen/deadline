import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Link, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '../db/client';
import { assignments, type Assignment } from '../db/schema';
import { colors, radius, urgencyColor, urgencyForLead } from '../constants/theme';
import { countdownLabel, dayHeading, fullWhen, localMidnight } from '../lib/format';
import { sortByUrgency } from '../lib/priority';
import { setDone, setMissed } from '../lib/repository';

interface DaySection {
  dayStart: number;
  items: Assignment[];
}

/** Unresolved (not done, not missed) and still in the future → grouped by due-day. */
function groupByDay(rows: Assignment[], now: number): DaySection[] {
  const active = rows.filter((a) => !a.isDone && a.missedAt == null && a.dueDate > now);
  const map = new Map<number, Assignment[]>();
  for (const a of active) {
    const key = localMidnight(a.dueDate);
    const arr = map.get(key);
    if (arr) arr.push(a);
    else map.set(key, [a]);
  }
  return [...map.entries()]
    .map(([dayStart, items]) => ({ dayStart, items: sortByUrgency(items, now) }))
    .sort((a, b) => a.dayStart - b.dayStart);
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data } = useLiveQuery(db.select().from(assignments));
  const now = Date.now();

  const rows = (data ?? []) as Assignment[];
  const sections = useMemo(() => groupByDay(rows, now), [rows, now]);
  // Past-due and unresolved → these need a verdict (Completed or Missed).
  const verdicts = useMemo(
    () =>
      rows
        .filter((a) => !a.isDone && a.missedAt == null && a.dueDate <= now)
        .sort((a, b) => b.dueDate - a.dueDate), // most recently passed first
    [rows, now],
  );
  const doneCount = rows.filter((a) => a.isDone).length;
  const openCount = rows.filter((a) => !a.isDone && a.missedAt == null).length;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 110, paddingHorizontal: 18 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.hello}>
              {new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            </Text>
            <Text style={styles.title}>Deadlines</Text>
          </View>
          <View style={styles.headerBtns}>
            <Link href="/history" asChild>
              <Pressable style={styles.iconBtn} hitSlop={8}>
                <Text style={styles.iconGlyph}>🕘</Text>
              </Pressable>
            </Link>
            <Link href="/settings" asChild>
              <Pressable style={styles.iconBtn} hitSlop={8}>
                <Text style={styles.iconGlyph}>⚙</Text>
              </Pressable>
            </Link>
          </View>
        </View>

        {rows.length > 0 && (
          <Text style={styles.summary}>
            {doneCount} done · {openCount} open
          </Text>
        )}

        {verdicts.length > 0 && (
          <View>
            <View style={styles.dayLabel}>
              <Text style={styles.dayName}>Needs a verdict</Text>
              <Text style={styles.dayCount}>
                {verdicts.length} ITEM{verdicts.length > 1 ? 'S' : ''}
              </Text>
            </View>
            {verdicts.map((item) => (
              <VerdictCard key={item.id} item={item} />
            ))}
          </View>
        )}

        {sections.length === 0 && verdicts.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Nothing due</Text>
            <Text style={styles.emptySub}>Tap + to log an assignment, project, or exam.</Text>
          </View>
        )}

        {sections.map((section) => (
          <View key={section.dayStart}>
            <View style={styles.dayLabel}>
              <Text style={styles.dayName}>{dayHeading(section.dayStart, now)}</Text>
              <Text style={styles.dayCount}>{section.items.length} DUE</Text>
            </View>
            {section.items.map((item) => (
              <AssignmentCard key={item.id} item={item} now={now} onPress={() => router.push(`/detail?id=${item.id}`)} />
            ))}
          </View>
        ))}
      </ScrollView>

      <Pressable style={[styles.fab, { bottom: insets.bottom + 24 }]} onPress={() => router.push('/add')}>
        <Text style={styles.fabPlus}>+</Text>
      </Pressable>
    </View>
  );
}

function AssignmentCard({ item, now, onPress }: { item: Assignment; now: number; onPress: () => void }) {
  const urgency = urgencyForLead(item.dueDate - now);
  const accent = urgencyColor[urgency];
  return (
    <Pressable style={styles.card} onPress={onPress}>
      <View style={[styles.bar, { backgroundColor: accent }]} />
      <Pressable style={styles.checkbox} hitSlop={10} onPress={() => setDone(item.id, true)}>
        <View style={[styles.checkRing, { borderColor: accent }]} />
      </Pressable>
      <View style={styles.cardBody}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={styles.cardSub} numberOfLines={1}>
          {item.course ? `${item.course} · ` : ''}
          {item.type}
        </Text>
      </View>
      <View style={[styles.chip, { backgroundColor: `${accent}28` }]}>
        <Text style={[styles.chipText, { color: accent }]}>{countdownLabel(item.dueDate, now)}</Text>
      </View>
    </Pressable>
  );
}

function VerdictCard({ item }: { item: Assignment }) {
  // Gentle pulse on the "just passed" dot.
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.3, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={styles.verdict}>
      <View style={styles.verdictFlagRow}>
        <Animated.View style={[styles.pulseDot, { opacity: pulse }]} />
        <Text style={styles.verdictFlag}>Its deadline just passed</Text>
      </View>
      <Text style={styles.verdictTitle} numberOfLines={1}>
        {item.title}
      </Text>
      <Text style={styles.verdictSub} numberOfLines={1}>
        {item.course ? `${item.course} · ` : ''}was due {fullWhen(item.dueDate)}
      </Text>
      <Text style={styles.verdictAsk}>You hadn't marked this done. Did you get it in?</Text>
      <View style={styles.verdictActs}>
        <Pressable style={[styles.act, styles.actDone]} onPress={() => setDone(item.id, true)}>
          <Text style={styles.actDoneText}>✓ Completed</Text>
        </Pressable>
        <Pressable style={[styles.act, styles.actMiss]} onPress={() => setMissed(item.id)}>
          <Text style={styles.actMissText}>✕ Missed</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.night },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 14 },
  headerBtns: { flexDirection: 'row', gap: 8 },
  hello: { color: colors.muted, fontSize: 12 },
  title: { color: colors.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.5 },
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
  iconGlyph: { color: colors.muted, fontSize: 16 },
  summary: { color: colors.faint, fontSize: 12, marginBottom: 18 },
  empty: { marginTop: 80, alignItems: 'center', gap: 6 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '600' },
  emptySub: { color: colors.muted, fontSize: 13, textAlign: 'center', paddingHorizontal: 40 },
  dayLabel: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 18, marginBottom: 9, paddingHorizontal: 4 },
  dayName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  dayCount: { color: colors.faint, fontSize: 11, letterSpacing: 1 },
  verdict: {
    backgroundColor: colors.surfaceStrong,
    borderWidth: 1,
    borderColor: 'rgba(255,69,186,0.42)',
    borderRadius: radius.card,
    padding: 16,
    marginBottom: 9,
    shadowColor: colors.pinkHot,
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  verdictFlagRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 12 },
  pulseDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.pinkHot },
  verdictFlag: { color: '#FFB7E6', fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', fontWeight: '600' },
  verdictTitle: { color: colors.text, fontSize: 17, fontWeight: '600' },
  verdictSub: { color: colors.muted, fontSize: 12, marginTop: 3 },
  verdictAsk: { color: colors.text, fontSize: 13, marginTop: 15, marginBottom: 13 },
  verdictActs: { flexDirection: 'row', gap: 10 },
  act: { flex: 1, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  actDone: { backgroundColor: colors.mint },
  actDoneText: { color: '#06251C', fontSize: 14, fontWeight: '700' },
  actMiss: { backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,69,186,0.45)' },
  actMissText: { color: '#FFB7E6', fontSize: 14, fontWeight: '600' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.card,
    paddingVertical: 13,
    paddingLeft: 16,
    paddingRight: 14,
    marginBottom: 9,
    overflow: 'hidden',
  },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  checkbox: { padding: 2 },
  checkRing: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
  cardBody: { flex: 1, minWidth: 0 },
  cardTitle: { color: colors.text, fontSize: 14, fontWeight: '500' },
  cardSub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  chip: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.chip },
  chipText: { fontSize: 11, fontWeight: '600' },
  fab: {
    position: 'absolute',
    right: 20,
    width: 58,
    height: 58,
    borderRadius: radius.fab,
    backgroundColor: colors.purple,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.pinkHot,
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  fabPlus: { color: '#fff', fontSize: 28, lineHeight: 30, fontWeight: '300' },
});
