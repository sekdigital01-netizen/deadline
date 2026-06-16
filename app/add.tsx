import DateTimePicker from '@react-native-community/datetimepicker';
import { eq } from 'drizzle-orm';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '../db/client';
import { assignments, attachments, type Attachment, type AssignmentType } from '../db/schema';
import { colors, radius } from '../constants/theme';
import { trackAttachmentAdded } from '../lib/analytics';
import { deleteAttachmentFile, pickDocument, pickImage, type PersistedFile } from '../lib/attachments';
import { fullWhen } from '../lib/format';
import { addAssignment, deleteAssignment, setDone, updateAssignment } from '../lib/repository';

const TYPES: { value: AssignmentType; label: string }[] = [
  { value: 'assignment', label: 'Assignment' },
  { value: 'group', label: 'Group' },
  { value: 'exam', label: 'Exam' },
];

function defaultDue(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(23, 59, 0, 0);
  return d;
}

export default function AddScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const editingId = params.id ? Number(params.id) : null;

  const [title, setTitle] = useState('');
  const [course, setCourse] = useState('');
  const [type, setType] = useState<AssignmentType>('assignment');
  const [due, setDue] = useState<Date>(defaultDue);
  const [hours, setHours] = useState('1');
  const [showPicker, setShowPicker] = useState<'date' | 'time' | null>(null);
  const [saved, setSaved] = useState<Attachment[]>([]); // already-in-DB (edit mode)
  const [pending, setPending] = useState<PersistedFile[]>([]); // picked, not yet inserted
  const [busy, setBusy] = useState(false);
  // True when editing a resolved (completed/missed) item — saving reschedules + reopens it.
  const [wasResolved, setWasResolved] = useState(false);

  // Load the existing assignment + its attachments when editing.
  useEffect(() => {
    if (editingId == null) return;
    (async () => {
      const row = await db.query.assignments.findFirst({ where: eq(assignments.id, editingId) });
      if (!row) return;
      setTitle(row.title);
      setCourse(row.course ?? '');
      setType(row.type);
      setDue(new Date(row.dueDate));
      setHours(String(row.estimatedHours));
      setWasResolved(row.isDone || row.missedAt != null);
      const files = await db.select().from(attachments).where(eq(attachments.assignmentId, editingId));
      setSaved(files);
    })();
  }, [editingId]);

  const onPickImage = async () => {
    const file = await pickImage();
    if (file) {
      setPending((p) => [...p, file]);
      trackAttachmentAdded(file.kind);
    }
  };
  const onPickDoc = async () => {
    const file = await pickDocument();
    if (file) {
      setPending((p) => [...p, file]);
      trackAttachmentAdded(file.kind);
    }
  };

  const removeSaved = async (att: Attachment) => {
    deleteAttachmentFile(att);
    await db.delete(attachments).where(eq(attachments.id, att.id));
    setSaved((s) => s.filter((a) => a.id !== att.id));
  };
  const removePending = (file: PersistedFile) => {
    deleteAttachmentFile(file);
    setPending((p) => p.filter((f) => f !== file));
  };

  const onSave = async () => {
    if (!title.trim()) {
      Alert.alert('Add a title', 'Give this deadline a name first.');
      return;
    }
    if (due.getTime() <= Date.now()) {
      Alert.alert(
        'Pick a future date',
        wasResolved ? 'Set a new future due date to reopen this deadline.' : 'The due date needs to be in the future.',
      );
      return;
    }
    setBusy(true);
    try {
      const input = {
        title,
        course: course || null,
        dueDate: due.getTime(),
        type,
        estimatedHours: Math.max(0.25, Number(hours) || 1),
      };
      let assignmentId = editingId;
      if (editingId == null) {
        const created = await addAssignment(input);
        assignmentId = created.id;
      } else {
        await updateAssignment(editingId, input, { reopen: wasResolved });
      }
      if (assignmentId != null && pending.length > 0) {
        await db.insert(attachments).values(
          pending.map((f) => ({
            assignmentId: assignmentId as number,
            relativePath: f.relativePath,
            fileName: f.fileName,
            mimeType: f.mimeType,
            kind: f.kind,
            createdAt: Date.now(),
          })),
        );
      }
      router.back();
    } finally {
      setBusy(false);
    }
  };

  const onComplete = async () => {
    if (editingId == null) return;
    await setDone(editingId, true);
    router.back();
  };

  const onDelete = () => {
    if (editingId == null) return;
    Alert.alert('Delete deadline?', 'This also removes its calendar event and attachments.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteAssignment(editingId);
          router.back();
        },
      },
    ]);
  };

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 100, paddingHorizontal: 18 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.topRow}>
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Text style={styles.cancel}>Cancel</Text>
          </Pressable>
          <Text style={styles.heading}>{editingId == null ? 'New deadline' : wasResolved ? 'Reschedule' : 'Edit'}</Text>
          <View style={{ width: 50 }} />
        </View>

        {wasResolved && (
          <View style={styles.reopenHint}>
            <Text style={styles.reopenHintText}>
              This deadline is resolved. Set a new future due date to reopen it into your active list.
            </Text>
          </View>
        )}

        <Text style={styles.label}>Title</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="History essay"
          placeholderTextColor={colors.faint}
        />

        <Text style={styles.label}>Course</Text>
        <TextInput
          style={styles.input}
          value={course}
          onChangeText={setCourse}
          placeholder="HIST 204"
          placeholderTextColor={colors.faint}
        />

        <Text style={styles.label}>Type</Text>
        <View style={styles.segment}>
          {TYPES.map((t) => (
            <Pressable
              key={t.value}
              style={[styles.segmentItem, type === t.value && styles.segmentItemActive]}
              onPress={() => setType(t.value)}
            >
              <Text style={[styles.segmentText, type === t.value && styles.segmentTextActive]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Due</Text>
        <View style={styles.dueRow}>
          <Pressable style={styles.dueBtn} onPress={() => setShowPicker('date')}>
            <Text style={styles.dueText}>{fullWhen(due.getTime())}</Text>
          </Pressable>
          {Platform.OS === 'android' && (
            <Pressable style={styles.timeBtn} onPress={() => setShowPicker('time')}>
              <Text style={styles.dueText}>Time</Text>
            </Pressable>
          )}
        </View>
        {showPicker && (
          <DateTimePicker
            value={due}
            mode={Platform.OS === 'ios' ? 'datetime' : showPicker}
            onChange={(_, selected) => {
              setShowPicker(Platform.OS === 'ios' ? showPicker : null);
              if (selected) setDue(selected);
            }}
          />
        )}

        <Text style={styles.label}>Estimated hours</Text>
        <TextInput
          style={styles.input}
          value={hours}
          onChangeText={setHours}
          keyboardType="decimal-pad"
          placeholder="1"
          placeholderTextColor={colors.faint}
        />

        <Text style={styles.label}>Attachments</Text>
        <View style={styles.attachRow}>
          <Pressable style={styles.attachBtn} onPress={onPickImage}>
            <Text style={styles.attachText}>＋ Image</Text>
          </Pressable>
          <Pressable style={styles.attachBtn} onPress={onPickDoc}>
            <Text style={styles.attachText}>＋ Document</Text>
          </Pressable>
        </View>
        {saved.map((att) => (
          <AttachmentRow key={`s-${att.id}`} name={att.fileName ?? att.relativePath} onRemove={() => removeSaved(att)} />
        ))}
        {pending.map((f, i) => (
          <AttachmentRow key={`p-${i}`} name={f.fileName ?? f.relativePath} onRemove={() => removePending(f)} />
        ))}

        {editingId != null && (
          <View style={styles.editActions}>
            {!wasResolved && (
              <Pressable style={styles.completeBtn} onPress={onComplete}>
                <Text style={styles.completeText}>✓ Mark complete</Text>
              </Pressable>
            )}
            <Pressable style={styles.deleteBtn} onPress={onDelete}>
              <Text style={styles.deleteText}>Delete</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      <Pressable style={[styles.save, { bottom: insets.bottom + 16 }]} disabled={busy} onPress={onSave}>
        <Text style={styles.saveText}>
          {editingId == null ? 'Add deadline' : wasResolved ? 'Reschedule & reopen' : 'Save changes'}
        </Text>
      </Pressable>
    </View>
  );
}

function AttachmentRow({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <View style={styles.attachItem}>
      <Text style={styles.attachItemName} numberOfLines={1}>
        {name}
      </Text>
      <Pressable hitSlop={10} onPress={onRemove}>
        <Text style={styles.attachRemove}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.night },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  cancel: { color: colors.muted, fontSize: 15, width: 50 },
  heading: { color: colors.text, fontSize: 17, fontWeight: '600' },
  reopenHint: {
    backgroundColor: 'rgba(176,108,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(176,108,255,0.35)',
    borderRadius: 14,
    padding: 13,
  },
  reopenHintText: { color: colors.purpleLt, fontSize: 13, lineHeight: 18 },
  label: { color: colors.faint, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 18, marginBottom: 8 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 15,
  },
  segment: { flexDirection: 'row', gap: 8 },
  segmentItem: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  segmentItemActive: { backgroundColor: colors.purple, borderColor: colors.purpleLt },
  segmentText: { color: colors.muted, fontSize: 14, fontWeight: '500' },
  segmentTextActive: { color: '#fff' },
  dueRow: { flexDirection: 'row', gap: 8 },
  dueBtn: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13 },
  timeBtn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 18, justifyContent: 'center' },
  dueText: { color: colors.text, fontSize: 15 },
  attachRow: { flexDirection: 'row', gap: 8 },
  attachBtn: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  attachText: { color: colors.purpleLt, fontSize: 14, fontWeight: '500' },
  attachItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 8,
  },
  attachItemName: { color: colors.text, fontSize: 13, flex: 1, marginRight: 10 },
  attachRemove: { color: colors.faint, fontSize: 14 },
  editActions: { marginTop: 28, gap: 10 },
  completeBtn: { backgroundColor: colors.mint, borderRadius: 15, paddingVertical: 14, alignItems: 'center' },
  completeText: { color: '#06251C', fontSize: 15, fontWeight: '700' },
  deleteBtn: { borderRadius: 15, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,69,186,0.45)' },
  deleteText: { color: colors.pink, fontSize: 15, fontWeight: '600' },
  save: {
    position: 'absolute',
    left: 18,
    right: 18,
    backgroundColor: colors.purple,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: colors.pinkHot,
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
