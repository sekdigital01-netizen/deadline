import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { eq } from 'drizzle-orm';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '../db/client';
import { assignments, attachments, type Attachment } from '../db/schema';
import { colors, radius, urgencyColor, urgencyForLead } from '../constants/theme';
import { resolveAttachment } from '../lib/attachments';
import { countdownLabel, fullWhen } from '../lib/format';
import { setDone } from '../lib/repository';
import { describeLadder, type LadderRung } from '../lib/scheduling';

function rungWhen(fireAt: number): string {
  return new Date(fireAt).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function fileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id ? Number(params.id) : null;

  const { data: rows } = useLiveQuery(
    db.select().from(assignments).where(eq(assignments.id, id ?? -1)),
    [id],
  );
  const { data: files } = useLiveQuery(
    db.select().from(attachments).where(eq(attachments.assignmentId, id ?? -1)),
    [id],
  );

  const now = Date.now();
  const item = rows?.[0];
  const ladder = useMemo(() => (item ? describeLadder(item.dueDate, now) : []), [item?.dueDate, now]);

  if (!item) {
    return (
      <View style={styles.missing}>
        <Text style={styles.missingText}>This deadline is gone.</Text>
        <Pressable onPress={() => router.back()}>
          <Text style={styles.backLink}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  const urgency = urgencyForLead(item.dueDate - now);
  const accent = urgencyColor[urgency];
  const overdue = item.dueDate <= now;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 110, paddingHorizontal: 18 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <Pressable style={styles.iconBtn} hitSlop={10} onPress={() => router.back()}>
            <Text style={styles.iconGlyph}>‹</Text>
          </Pressable>
          <Link href={`/add?id=${item.id}`} asChild>
            <Pressable style={styles.iconBtn} hitSlop={10}>
              <Text style={[styles.iconGlyph, { fontSize: 16 }]}>✎</Text>
            </Pressable>
          </Link>
        </View>

        <View style={styles.pillRow}>
          <View style={[styles.pill, { backgroundColor: `${accent}28` }]}>
            <Text style={[styles.pillText, { color: accent }]}>
              {overdue ? 'OVERDUE' : countdownLabel(item.dueDate, now).toUpperCase()}
            </Text>
          </View>
          <Text style={styles.tag}>
            {item.course ? `${item.course} · ` : ''}
            {item.type}
          </Text>
        </View>

        <Text style={styles.title}>{item.title}</Text>
        <Text style={styles.when}>
          🕑 {fullWhen(item.dueDate)} · {countdownLabel(item.dueDate, now)}
        </Text>

        <Text style={styles.secLabel}>Reminder schedule</Text>
        <View style={styles.sched}>
          {ladder.map((rung, i) => (
            <LadderRow key={rung.key} rung={rung} last={i === ladder.length - 1} />
          ))}
        </View>

        {files && files.length > 0 && (
          <>
            <Text style={styles.secLabel}>{files.length > 1 ? 'Related files' : 'Related file'}</Text>
            {files.map((att) => (
              <FileRow key={att.id} att={att} />
            ))}
          </>
        )}
      </ScrollView>

      <Pressable style={[styles.cta, { bottom: insets.bottom + 16 }]} onPress={async () => {
        await setDone(item.id, !item.isDone);
        router.back();
      }}>
        <Text style={styles.ctaText}>{item.isDone ? '↩ Reopen' : '✓ Mark complete'}</Text>
      </Pressable>
    </View>
  );
}

function LadderRow({ rung, last }: { rung: LadderRung; last: boolean }) {
  const isCalendar = rung.mechanism === 'calendar';
  const tint = isCalendar ? colors.purpleLt : colors.peri;
  return (
    <View style={[styles.srow, last && styles.srowLast]}>
      <View style={[styles.srowIcon, { backgroundColor: `${tint}28` }]}>
        <Text style={[styles.srowGlyph, { color: tint }]}>{isCalendar ? '▦' : '🔔'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.srowLabel, rung.status === 'passed' && styles.srowPassed]}>{rung.label}</Text>
        <Text style={styles.srowWhen}>{rungWhen(rung.fireAt)}</Text>
      </View>
      <Text style={[styles.srowMech, rung.status === 'passed' && styles.srowPassed]}>
        {rung.status === 'passed' ? 'passed' : isCalendar ? 'calendar' : 'notify'}
      </Text>
    </View>
  );
}

function FileRow({ att }: { att: Attachment }) {
  const file = resolveAttachment(att);
  const isImage = att.kind === 'image';
  return (
    <View style={styles.file}>
      {isImage ? (
        <Image source={{ uri: file.uri }} style={styles.thumb} resizeMode="cover" />
      ) : (
        <View style={[styles.thumb, styles.thumbDoc]}>
          <Text style={styles.thumbGlyph}>📄</Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.fileName} numberOfLines={1}>
          {att.fileName ?? att.relativePath}
        </Text>
        <Text style={styles.fileMeta}>{[att.kind, fileSize(file.exists ? file.size : null)].filter(Boolean).join(' · ')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.night },
  missing: { flex: 1, backgroundColor: colors.night, alignItems: 'center', justifyContent: 'center', gap: 12 },
  missingText: { color: colors.text, fontSize: 16 },
  backLink: { color: colors.purpleLt, fontSize: 15, fontWeight: '600' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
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
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  pill: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 10 },
  pillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  tag: { color: colors.faint, fontSize: 11 },
  title: { color: colors.text, fontSize: 26, fontWeight: '700', letterSpacing: -0.5, marginBottom: 6 },
  when: { color: colors.muted, fontSize: 12, marginBottom: 24 },
  secLabel: { color: colors.faint, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', marginTop: 18, marginBottom: 10, marginLeft: 2 },
  sched: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, paddingHorizontal: 16 },
  srow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  srowLast: { borderBottomWidth: 0 },
  srowIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  srowGlyph: { fontSize: 14 },
  srowLabel: { color: colors.text, fontSize: 13, fontWeight: '500' },
  srowWhen: { color: colors.faint, fontSize: 11, marginTop: 2 },
  srowMech: { color: colors.faint, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.6 },
  srowPassed: { opacity: 0.45, textDecorationLine: 'line-through' },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.card,
    padding: 13,
    marginBottom: 9,
  },
  thumb: { width: 42, height: 42, borderRadius: 12 },
  thumbDoc: { backgroundColor: colors.purple, alignItems: 'center', justifyContent: 'center' },
  thumbGlyph: { fontSize: 18 },
  fileName: { color: colors.text, fontSize: 13, fontWeight: '500' },
  fileMeta: { color: colors.faint, fontSize: 11, marginTop: 2 },
  cta: {
    position: 'absolute',
    left: 18,
    right: 18,
    backgroundColor: colors.mint,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: colors.mint,
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  ctaText: { color: '#06251C', fontSize: 16, fontWeight: '700' },
});
