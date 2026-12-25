import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Database,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Loader2,
  LogIn,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatFileSize,
  getCategoryLabel,
  getStarterQuestions,
} from '../services/fileProcessor';
import type { FileCategory, UploadedDocument } from '../types/document';

const ACCEPTED_EXTENSIONS =
  '.pdf,.docx,.xlsx,.xls,.ods,.csv,.tsv,.txt,.md,.markdown,.json,.xml,.html,.htm,.rtf,.yaml,.yml,.log,.js,.ts,.tsx,.jsx,.py,.sql,.css,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.aac,.flac,.ogg,.m4a,.mp4,.webm,.mov';

interface DocumentSidebarProps {
  document: UploadedDocument;
  messageCount: number;
  isStreaming: boolean;
  isUpdatingFile: boolean;
  isSignedIn: boolean;
  syncNote: string | null;
  onSelectQuestion: (question: string) => void;
  onUpdateFileSelected: (file: File) => void;
  onSignIn: () => void;
  onClearChat: () => void;
  onStartOver: () => void;
}

function DocumentIcon({ category }: { category: FileCategory }) {
  const cls = 'h-5 w-5 shrink-0 text-blue-700';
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

export function DocumentSidebar({
  document,
  messageCount,
  isStreaming,
  isUpdatingFile,
  isSignedIn,
  syncNote,
  onSelectQuestion,
  onUpdateFileSelected,
  onSignIn,
  onClearChat,
  onStartOver,
}: DocumentSidebarProps) {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [showPreview, setShowPreview] = useState(document.category === 'image');
  const [imgFailed, setImgFailed] = useState(false);
  const updateInputRef = useRef<HTMLInputElement>(null);

  const starterQuestions = getStarterQuestions(document.category);
  const metaParts = [
    getCategoryLabel(document.category),
    formatFileSize(document.sizeBytes),
    ...document.details,
  ];

  const handleUpdateInput = (files: FileList | null) => {
    if (!files || files.length === 0 || isStreaming || isUpdatingFile) return;
    onUpdateFileSelected(files[0]);
    if (updateInputRef.current) {
      updateInputRef.current.value = '';
    }
  };

  return (
    <aside className="flex w-full flex-col border-b border-slate-200 bg-white lg:w-[320px] lg:shrink-0 lg:border-b-0 lg:border-r lg:overflow-y-auto">
      {/* Compact Header (Always visible on mobile and desktop) */}
      <div className="flex items-start justify-between gap-3 p-4 lg:p-5">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
            <DocumentIcon category={document.category} />
          </div>
          <div className="min-w-0">
            <h2
              className="break-words text-sm font-semibold leading-snug text-slate-900"
              title={document.name}
            >
              {document.name}
            </h2>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-slate-500 tabular-nums">
              {metaParts.join(' · ')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMobileExpanded((prev) => !prev)}
          aria-expanded={mobileExpanded}
          aria-label={mobileExpanded ? 'Hide file options' : 'Show file options'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
        >
          {mobileExpanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Collapsible Body on Mobile / Always Visible on Desktop */}
      <div
        className={`${
          mobileExpanded ? 'block' : 'hidden'
        } space-y-5 border-t border-slate-100 px-4 pb-5 pt-4 lg:block lg:px-5`}
      >
        {/* Firebase Record Status */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
          {isSignedIn ? (
            <div className="flex items-start gap-2 text-slate-700">
              <Database
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <div>
                <p className="font-medium text-slate-900">
                  {document.firestoreId ? 'Saved to Firebase record' : 'Syncing to Firebase…'}
                </p>
                {syncNote && <p className="mt-0.5 text-[11px] text-slate-500">{syncNote}</p>}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Sign in to store record in Firebase</span>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-blue-700 hover:underline whitespace-nowrap"
              >
                <LogIn className="h-3 w-3" aria-hidden="true" />
                Sign in
              </button>
            </div>
          )}
        </div>

        {/* File Preview */}
        {(document.previewUrl || document.previewExcerpt) && (
          <div>
            <button
              type="button"
              onClick={() => setShowPreview((prev) => !prev)}
              className="flex w-full items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900"
            >
              <span>File preview</span>
              {showPreview ? (
                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>

            {showPreview && (
              <div className="mt-2.5 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                {document.category === 'image' && document.previewUrl && !imgFailed ? (
                  <img
                    src={document.previewUrl}
                    alt={`Preview of ${document.name}`}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="max-h-52 w-full object-contain bg-slate-100"
                  />
                ) : document.category === 'pdf' && document.previewUrl ? (
                  <iframe
                    src={document.previewUrl}
                    title={`PDF preview of ${document.name}`}
                    className="h-64 w-full bg-white"
                  />
                ) : document.previewExcerpt ? (
                  <p className="max-h-40 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-slate-600">
                    {document.previewExcerpt}
                  </p>
                ) : (
                  <div className="flex items-center justify-center p-4 text-xs text-slate-500">
                    Preview unavailable for this file
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Suggested Starter Prompts */}
        <div>
          <p className="text-xs font-semibold text-slate-700">Suggested questions</p>
          <div className="mt-2 space-y-1.5">
            {starterQuestions.map((question) => (
              <button
                key={question}
                type="button"
                disabled={isStreaming || isUpdatingFile}
                onClick={() => {
                  onSelectQuestion(question);
                  setMobileExpanded(false);
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs leading-relaxed text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/40 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {question}
              </button>
            ))}
          </div>
        </div>

        {/* Grounding Notice */}
        <p className="border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500">
          Every answer is restricted to this file&apos;s contents. Uploading an updated file replaces
          the source while preserving your Firebase record.
        </p>

        {/* Actions */}
        <div className="space-y-2 pt-1">
          <input
            ref={updateInputRef}
            type="file"
            accept={ACCEPTED_EXTENSIONS}
            onChange={(e) => handleUpdateInput(e.target.files)}
            disabled={isStreaming || isUpdatingFile}
            className="sr-only"
            id="folio-update-file-input"
          />

          <label
            htmlFor="folio-update-file-input"
            className={`flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap ${
              isStreaming || isUpdatingFile ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            {isUpdatingFile ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Updating File…
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Update File in Record
              </>
            )}
          </label>

          <button
            type="button"
            onClick={onStartOver}
            disabled={isStreaming || isUpdatingFile}
            className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            All Files / Upload New
          </button>

          {messageCount > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              disabled={isStreaming || isUpdatingFile}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {messageCount > 2 ? (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Clear Conversation
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
