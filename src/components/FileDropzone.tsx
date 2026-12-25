import { useRef, useState } from 'react';
import { AlertCircle, FileUp, Loader2, X } from 'lucide-react';
import type { UploadProgress } from '../types/document';

interface FileDropzoneProps {
  progress: UploadProgress;
  error: string | null;
  onFileSelected: (file: File) => void;
  onCancelUpload: () => void;
  onDismissError: () => void;
}

const ACCEPTED_EXTENSIONS =
  '.pdf,.docx,.xlsx,.xls,.ods,.csv,.tsv,.txt,.md,.markdown,.json,.xml,.html,.htm,.rtf,.yaml,.yml,.log,.js,.ts,.tsx,.jsx,.py,.sql,.css,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.aac,.flac,.ogg,.m4a,.mp4,.webm,.mov';

export function FileDropzone({
  progress,
  error,
  onFileSelected,
  onCancelUpload,
  onDismissError,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const isBusy =
    progress.stage === 'validating' ||
    progress.stage === 'extracting' ||
    progress.stage === 'uploading' ||
    progress.stage === 'processing';

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || isBusy) return;
    onFileSelected(files[0]);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isBusy) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-6 lg:py-16">
      <div className="mb-8 text-center">
        <h1 className="mx-auto max-w-2xl text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
          Ask questions grounded strictly in your file
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-base leading-relaxed text-slate-600">
          Upload a 50-page PDF, Word document, spreadsheet, text file, or image. Nabin reads the
          full file with Google Gemini and cites relevant pages or sections.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <div>
              <p className="font-semibold text-red-950">Could not load file</p>
              <p className="mt-0.5 leading-relaxed text-red-800">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss error"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-red-700 transition-colors hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Drag-and-Drop Upload Surface */}
      <div
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative rounded-xl border-2 border-dashed bg-white p-8 text-center transition-colors sm:p-12 ${
          isDragging
            ? 'border-blue-700 bg-blue-50/40'
            : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          onChange={(e) => handleFiles(e.target.files)}
          disabled={isBusy}
          className="sr-only"
          id="folio-file-input"
        />

        {isBusy ? (
          <div className="mx-auto max-w-md py-4">
            <Loader2
              className="mx-auto h-9 w-9 animate-spin text-blue-700"
              aria-hidden="true"
            />
            <p className="mt-4 text-base font-semibold text-slate-900">{progress.label}</p>
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-blue-700 transition-all duration-300"
                style={{ width: `${Math.max(8, progress.percent)}%` }}
              />
            </div>
            <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
              <span className="font-mono tabular-nums">{progress.percent}%</span>
              <button
                type="button"
                onClick={onCancelUpload}
                className="font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-700">
              <FileUp className="h-6 w-6" aria-hidden="true" />
            </div>

            <p className="mt-4 text-base font-semibold text-slate-900">
              {isDragging ? 'Release to upload your file' : 'Drop a file here, or choose from your device'}
            </p>
            <p className="mt-1.5 text-sm text-slate-500">
              Large multi-page PDFs are processed natively through Gemini&apos;s Files API without
              manual splitting.
            </p>

            <div className="mt-6">
              <label
                htmlFor="folio-file-input"
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-700 whitespace-nowrap"
              >
                <FileUp className="h-4 w-4" aria-hidden="true" />
                Choose File
              </label>
            </div>

            {/* Clean unboxed metadata (zero-pill discipline) */}
            <div className="mt-7 border-t border-slate-100 pt-5 text-xs text-slate-500">
              <p className="font-mono leading-relaxed">
                PDF · Word (.docx) · Excel &amp; CSV · Text &amp; Code · Images · Audio &amp; Video
              </p>
              <p className="mt-1.5 text-slate-400 tabular-nums">
                Up to 50 MB for documents &amp; spreadsheets · 25 MB for images · 100 MB for
                audio/video
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Quiet 3-column capability strip */}
      <div className="mt-8 grid grid-cols-1 gap-4 border-t border-slate-200 pt-6 text-left sm:grid-cols-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Strictly grounded</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Answers come only from your uploaded file. If a detail isn&apos;t there, Nabin says so
            plainly instead of guessing.
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Long-document ready</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Reads 50-page PDFs, tables, charts, and multi-sheet spreadsheets with page or section
            references.
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Ready out of the box</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Upload a file and start asking immediately, or sign in to save updated files and Q&amp;A
            history to your private library.
          </p>
        </div>
      </div>
    </main>
  );
}
