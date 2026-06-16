import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import type { Attachment } from '../db/schema';

// Subfolder under the app's document directory where attachment bytes live.
const ATTACH_DIR = 'attachments';

export interface PersistedFile {
  relativePath: string; // e.g. "attachments/1718000000-ab12cd.jpg" — stored in SQLite
  fileName: string | null; // original display name
  mimeType: string | null;
  kind: 'image' | 'doc';
}

function attachmentsDir(): Directory {
  const dir = new Directory(Paths.document, ATTACH_DIR);
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

function uniqueName(displayName: string): string {
  const dot = displayName.lastIndexOf('.');
  const ext = dot > -1 ? displayName.slice(dot + 1).toLowerCase() : 'bin';
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${id}.${ext}`;
}

/**
 * Copy a picked file from its (purgeable) cache/temp location into permanent
 * storage and return a record to save. We persist only the RELATIVE path — the
 * absolute document-dir path changes between installs/updates, so a stored
 * file:// URI would dangle. Rebuild the full path at read time with resolveAttachment().
 */
function persist(sourceUri: string, displayName: string, mimeType: string | null, kind: 'image' | 'doc'): PersistedFile {
  const dir = attachmentsDir();
  const stored = uniqueName(displayName);
  const dest = new File(dir, stored);
  new File(sourceUri).copy(dest);
  return { relativePath: `${ATTACH_DIR}/${stored}`, fileName: displayName, mimeType, kind };
}

/** Pick an image from the library and persist it. Returns null if cancelled. */
export async function pickImage(): Promise<PersistedFile | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.8 });
  if (result.canceled || result.assets.length === 0) return null;
  const asset = result.assets[0];
  const name = asset.fileName ?? `photo-${Date.now()}.jpg`;
  return persist(asset.uri, name, asset.mimeType ?? 'image/jpeg', 'image');
}

/** Take a photo with the camera and persist it. Returns null if cancelled. */
export async function takePhoto(): Promise<PersistedFile | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
  if (result.canceled || result.assets.length === 0) return null;
  const asset = result.assets[0];
  const name = asset.fileName ?? `photo-${Date.now()}.jpg`;
  return persist(asset.uri, name, asset.mimeType ?? 'image/jpeg', 'image');
}

/** Pick a document and persist it. Returns null if cancelled. */
export async function pickDocument(): Promise<PersistedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
  if (result.canceled || result.assets.length === 0) return null;
  const asset = result.assets[0];
  return persist(asset.uri, asset.name, asset.mimeType ?? null, 'doc');
}

/** Rebuild the absolute File handle from a stored relative path (for display/open). */
export function resolveAttachment(attachment: Pick<Attachment, 'relativePath'>): File {
  return new File(Paths.document, attachment.relativePath);
}

/**
 * Delete an attachment's bytes from disk. ON DELETE CASCADE only clears the DB row —
 * orphaned files would leak storage forever, so call this whenever a row is removed.
 */
export function deleteAttachmentFile(attachment: Pick<Attachment, 'relativePath'>): void {
  try {
    const file = new File(Paths.document, attachment.relativePath);
    if (file.exists) file.delete();
  } catch {
    // best-effort cleanup
  }
}
