export type FileCategory =
  | 'pdf'
  | 'word'
  | 'spreadsheet'
  | 'text'
  | 'image'
  | 'audio'
  | 'video';

export type UploadStage =
  | 'idle'
  | 'validating'
  | 'extracting'
  | 'uploading'
  | 'processing'
  | 'ready'
  | 'error';

export interface UploadProgress {
  stage: UploadStage;
  percent: number;
  label: string;
}

export type GeminiModelId =
  | 'auto'
  | 'gemini-flash-latest'
  | 'gemini-3-flash-preview'
  | 'gemini-helium'
  | 'gemini-pro-latest';

export interface ModelOption {
  id: GeminiModelId;
  name: string;
  summary: string;
  tierNote: string;
}

export const GEMINI_MODELS: ModelOption[] = [
  {
    id: 'auto',
    name: 'Auto — Best Available Flash (Recommended)',
    summary:
      'Automatically detects the latest fast long-document Gemini Flash model enabled on your API key.',
    tierNote: 'Works with any free or paid Google AI Studio key',
  },
  {
    id: 'gemini-flash-latest',
    name: 'Gemini Flash (Latest)',
    summary:
      'Google’s always-current Flash alias for fast, accurate Q&A across long PDFs, tables, and images.',
    tierNote: 'Works with free & paid Google AI Studio keys',
  },
  {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash',
    summary: 'High-speed multimodal understanding for dense documents and spreadsheets.',
    tierNote: 'Works with free & paid Google AI Studio keys',
  },
  {
    id: 'gemini-pro-latest',
    name: 'Gemini Pro (Latest)',
    summary: 'Deepest multi-step reasoning for complex legal, financial, or technical documents.',
    tierNote: 'Higher accuracy; may require a billing-enabled key on higher usage',
  },
];

export interface PreparedFile {
  originalFile: File;
  name: string;
  sizeBytes: number;
  category: FileCategory;
  /** MIME type accepted natively by Gemini (e.g. application/pdf, text/plain, image/png) */
  geminiMimeType: string;
  /** Blob ready to upload to Gemini Files API if needed */
  uploadBlob: Blob;
  /** Extracted UTF-8 text for text/word/spreadsheet files */
  extractedText?: string;
  /** Short plain-text excerpt for sidebar preview */
  previewExcerpt?: string;
  /** Object URL for local image/PDF preview */
  previewUrl?: string;
  /** Human-readable metadata fragments (e.g. "3 sheets", "14,200 words") */
  details: string[];
}

export interface UploadedDocument {
  id: string;
  name: string;
  sizeBytes: number;
  category: FileCategory;
  transport: 'files-api' | 'inline-binary' | 'inline-text';
  geminiFileName?: string;
  geminiFileUri?: string;
  geminiMimeType: string;
  inlineData?: string;
  previewUrl?: string;
  previewExcerpt?: string;
  details: string[];
  uploadedAt: number;
  firestoreId?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  isError?: boolean;
}
