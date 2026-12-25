import {
  Clock,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  FolderOpen,
  LogIn,
  Trash2,
} from 'lucide-react';
import { formatFileSize, getCategoryLabel } from '../services/fileProcessor';
import type { SavedDocumentSummary } from '../services/documentStore';
import type { FileCategory } from '../types/document';

interface SavedRecordsListProps {
  authReady: boolean;
  userEmail: string | null;
  records: SavedDocumentSummary[];
  loadingRecordId: string | null;
  onSignIn: () => void;
  onOpenRecord: (record: SavedDocumentSummary) => void;
  onDeleteRecord: (record: SavedDocumentSummary) => void;
}

function SmallFileIcon({ category }: { category: FileCategory }) {
  const cls = 'h-4 w-4 shrink-0 text-blue-700';
  switch (category) {
    case 'spreadsheet':
      return <FileSpreadsheet className={cls} aria-hidden="true" />;
    case 'image':
      return <FileImage className={cls} aria-hidden="true" />;
    case 'audio':
      return <FileAudio className={cls} aria-hidden="true" />;
    case 'video':
      return <FileVideo className={cls} aria-hidden="true" />;
    case 'text':
      return <FileCode2 className={cls} aria-hidden="true" />;
    default:
      return <FileText className={cls} aria-hidden="true" />;
  }
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SavedRecordsList({
  authReady,
  userEmail,
  records,
  loadingRecordId,
  onSignIn,
  onOpenRecord,
  onDeleteRecord,
}: SavedRecordsListProps) {
  if (!authReady) {
    return null;
  }

  if (!userEmail) {
    return (
      <section
        aria-label="Firebase file history"
        className="mt-8 flex flex-col items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center"
      >
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Save uploaded and updated files to Firebase
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Sign in with Google to store a permanent record of every uploaded file, file updates,
            and Q&amp;A history in your private Firestore database.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
        >
          <LogIn className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
          Sign in with Google
        </button>
      </section>
    );
  }

  return (
    <section aria-label="Saved file records" className="mt-8 border-t border-slate-200 pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Saved file records</h2>
        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
          {records.length} {records.length === 1 ? 'record' : 'records'} · {userEmail}
        </span>
      </div>

      {records.length === 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          No files saved yet. Upload a document above and Nabin will store its record and Q&amp;A
          history automatically in Firebase.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {records.map((record) => {
            const isOpening = loadingRecordId === record.id;
            const meta = [
              getCategoryLabel(record.category),
              formatFileSize(record.sizeBytes),
              `${record.questionCount} ${record.questionCount === 1 ? 'question' : 'questions'}`,
              formatDate(record.updatedAt),
            ];

            return (
              <li
                key={record.id}
                className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50"
              >
                <button
                  type="button"
                  disabled={Boolean(loadingRecordId)}
                  onClick={() => onOpenRecord(record)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left disabled:opacity-60"
                >
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
                    <SmallFileIcon category={record.category} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{record.name}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      <Clock className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate">{meta.join(' · ')}</span>
                    </p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(loadingRecordId)}
                    onClick={() => onOpenRecord(record)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    {isOpening ? 'Opening…' : 'Open'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(loadingRecordId)}
                    onClick={() => onDeleteRecord(record)}
                    aria-label={`Delete saved record ${record.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
