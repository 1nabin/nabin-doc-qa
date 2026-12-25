import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ChatMessage, FileCategory, UploadedDocument } from '../types/document';

export interface SavedDocumentSummary {
  id: string;
  ownerId: string;
  name: string;
  sizeBytes: number;
  category: FileCategory;
  transport: 'files-api' | 'inline-binary' | 'inline-text';
  geminiFileName?: string;
  geminiFileUri?: string;
  geminiMimeType: string;
  previewExcerpt?: string;
  inlineTextSnippet?: string;
  details: string[];
  questionCount: number;
  status: 'active' | 'archived';
  createdAt: number;
  updatedAt: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function createSafeId(prefix: string): string {
  const raw = crypto.randomUUID
    ? `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function toSafeId(id: string, fallbackPrefix: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return VALID_ID_REGEX.test(cleaned) ? cleaned : createSafeId(fallbackPrefix);
}

function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function sanitizeDetails(details: string[]): string[] {
  return details
    .filter((d) => typeof d === 'string' && d.trim().length > 0)
    .slice(0, 8)
    .map((d) => d.trim().slice(0, 80));
}

function buildFileFields(uploaded: UploadedDocument): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: uploaded.name.trim().slice(0, 260) || 'Untitled document',
    sizeBytes: Math.max(0, Math.min(Math.round(uploaded.sizeBytes), 2147483648)),
    category: uploaded.category,
    transport: uploaded.transport,
    geminiMimeType: uploaded.geminiMimeType.trim().slice(0, 128) || 'application/octet-stream',
    details: sanitizeDetails(uploaded.details),
  };

  if (uploaded.geminiFileName) {
    payload.geminiFileName = uploaded.geminiFileName.slice(0, 256);
  }
  if (uploaded.geminiFileUri) {
    payload.geminiFileUri = uploaded.geminiFileUri.slice(0, 512);
  }
  if (uploaded.previewExcerpt) {
    payload.previewExcerpt = uploaded.previewExcerpt.slice(0, 600);
  }
  // Persist bounded extracted text for text/Word/spreadsheet docs so reopening a saved record works seamlessly
  if (uploaded.transport === 'inline-text' && uploaded.inlineData) {
    payload.inlineTextSnippet = uploaded.inlineData.slice(0, 200000);
  }

  return payload;
}

export function subscribeUserDocuments(
  uid: string,
  onUpdate: (records: SavedDocumentSummary[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'documents';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const records: SavedDocumentSummary[] = snapshot.docs.map((snap) => {
        const data = snap.data();
        return {
          id: snap.id,
          ownerId: String(data.ownerId ?? uid),
          name: String(data.name ?? 'Untitled document'),
          sizeBytes: Number(data.sizeBytes ?? 0),
          category: (data.category as FileCategory) ?? 'text',
          transport: (data.transport as SavedDocumentSummary['transport']) ?? 'inline-text',
          geminiFileName:
            typeof data.geminiFileName === 'string' ? data.geminiFileName : undefined,
          geminiFileUri: typeof data.geminiFileUri === 'string' ? data.geminiFileUri : undefined,
          geminiMimeType: String(data.geminiMimeType ?? 'text/plain'),
          previewExcerpt:
            typeof data.previewExcerpt === 'string' ? data.previewExcerpt : undefined,
          inlineTextSnippet:
            typeof data.inlineTextSnippet === 'string' ? data.inlineTextSnippet : undefined,
          details: Array.isArray(data.details)
            ? data.details.filter((d): d is string => typeof d === 'string')
            : [],
          questionCount: Number(data.questionCount ?? 0),
          status: data.status === 'archived' ? 'archived' : 'active',
          createdAt: timestampToMs(data.createdAt),
          updatedAt: timestampToMs(data.updatedAt),
        };
      });

      records.sort((a, b) => b.updatedAt - a.updatedAt);
      onUpdate(records);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createDocumentRecord(
  uid: string,
  uploaded: UploadedDocument
): Promise<string> {
  const docId = toSafeId(uploaded.id, 'doc');
  const path = `documents/${docId}`;

  try {
    const fileFields = buildFileFields(uploaded);
    await setDoc(doc(db, 'documents', docId), {
      ownerId: uid,
      ...fileFields,
      questionCount: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDocumentRecordFile(
  docId: string,
  uploaded: UploadedDocument
): Promise<void> {
  const safeDocId = toSafeId(docId, 'doc');
  const path = `documents/${safeDocId}`;

  try {
    const fileFields = buildFileFields(uploaded);
    await updateDoc(doc(db, 'documents', safeDocId), {
      ...fileFields,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveMessagePairToRecord(
  uid: string,
  docId: string,
  userContent: string,
  assistantContent: string,
  nextQuestionCount: number
): Promise<void> {
  const safeDocId = toSafeId(docId, 'doc');
  const path = `documents/${safeDocId}/messages`;

  try {
    const batch = writeBatch(db);
    const userMsgId = createSafeId('u');
    const assistantMsgId = createSafeId('a');

    batch.set(doc(db, 'documents', safeDocId, 'messages', userMsgId), {
      ownerId: uid,
      documentId: safeDocId,
      role: 'user',
      content: userContent.trim().slice(0, 32000) || '(Empty question)',
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'documents', safeDocId, 'messages', assistantMsgId), {
      ownerId: uid,
      documentId: safeDocId,
      role: 'assistant',
      content: assistantContent.trim().slice(0, 32000) || '(Empty answer)',
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'documents', safeDocId), {
      questionCount: Math.max(0, Math.min(nextQuestionCount, 100000)),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadDocumentMessages(
  uid: string,
  docId: string
): Promise<ChatMessage[]> {
  const safeDocId = toSafeId(docId, 'doc');
  const path = `documents/${safeDocId}/messages`;

  try {
    const q = query(
      collection(db, 'documents', safeDocId, 'messages'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      const role: 'user' | 'assistant' = data.role === 'user' ? 'user' : 'assistant';
      return {
        id: d.id,
        role,
        content: String(data.content ?? ''),
        timestamp: timestampToMs(data.createdAt),
        // Preserve user-before-assistant order when saved in the same batch serverTimestamp
        orderTieBreak: role === 'user' ? 0 : 1,
      };
    });

    items.sort((a, b) => {
      if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
      return a.orderTieBreak - b.orderTieBreak;
    });

    return items.map(({ id, role, content, timestamp }) => ({
      id,
      role,
      content,
      timestamp,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function clearDocumentMessagesInStore(uid: string, docId: string): Promise<void> {
  const safeDocId = toSafeId(docId, 'doc');
  const path = `documents/${safeDocId}/messages`;

  try {
    const q = query(
      collection(db, 'documents', safeDocId, 'messages'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.update(doc(db, 'documents', safeDocId), {
      questionCount: 0,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteDocumentRecordInStore(uid: string, docId: string): Promise<void> {
  const safeDocId = toSafeId(docId, 'doc');
  const path = `documents/${safeDocId}`;

  try {
    const q = query(
      collection(db, 'documents', safeDocId, 'messages'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.docs.length > 0) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'documents', safeDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function savedRecordToUploadedDocument(record: SavedDocumentSummary): UploadedDocument {
  return {
    id: record.id,
    name: record.name,
    sizeBytes: record.sizeBytes,
    category: record.category,
    transport: record.transport,
    geminiFileName: record.geminiFileName,
    geminiFileUri: record.geminiFileUri,
    geminiMimeType: record.geminiMimeType,
    inlineData: record.inlineTextSnippet,
    previewExcerpt: record.previewExcerpt,
    details: record.details,
    uploadedAt: record.updatedAt,
    firestoreId: record.id,
  };
}
