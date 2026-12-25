import type {
  ChatMessage,
  GeminiModelId,
  PreparedFile,
  UploadedDocument,
  UploadProgress,
} from '../types/document';

const MODEL_STORAGE_KEY = 'folio_gemini_model';
const INLINE_TEXT_THRESHOLD_BYTES = 180 * 1024; // 180 KB (~45,000 words) sent inline for instant setup
const INLINE_BINARY_FALLBACK_MAX_BYTES = 15 * 1024 * 1024; // 15 MB fallback if Files API upload fails

export function getStoredModel(): GeminiModelId {
  try {
    const saved = localStorage.getItem(MODEL_STORAGE_KEY);
    if (
      saved === 'auto' ||
      saved === 'gemini-flash-latest' ||
      saved === 'gemini-3-flash-preview' ||
      saved === 'gemini-pro-latest'
    ) {
      return saved;
    }
    if (saved) {
      localStorage.setItem(MODEL_STORAGE_KEY, 'auto');
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return 'auto';
}

export function setStoredModel(model: GeminiModelId): void {
  try {
    localStorage.setItem(MODEL_STORAGE_KEY, model);
  } catch {
    // Ignore storage write errors
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file bytes in the browser.'));
    reader.readAsDataURL(blob);
  });
}

export function formatGeminiError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'Request canceled.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error) {
    return error;
  }
  return 'An unexpected error occurred while contacting Gemini.';
}

/**
 * Uploads a prepared file to the server's /api/gemini/upload endpoint (which uploads
 * natively to Gemini's Files API for PDFs, images, audio, video, and large text files).
 */
export async function uploadDocumentToGemini(
  prepared: PreparedFile,
  onProgress: (progress: UploadProgress) => void,
  signal?: AbortSignal
): Promise<UploadedDocument> {
  const id = crypto.randomUUID ? crypto.randomUUID() : `doc_${Date.now()}`;

  // Fast path: compact extracted text/Office/CSV files (<= 180 KB) need no Files API round-trip
  if (
    prepared.extractedText !== undefined &&
    prepared.uploadBlob.size <= INLINE_TEXT_THRESHOLD_BYTES
  ) {
    onProgress({ stage: 'ready', percent: 100, label: 'Document ready' });
    return {
      id,
      name: prepared.name,
      sizeBytes: prepared.sizeBytes,
      category: prepared.category,
      transport: 'inline-text',
      geminiMimeType: 'text/plain',
      inlineData: prepared.extractedText,
      previewUrl: prepared.previewUrl,
      previewExcerpt: prepared.previewExcerpt,
      details: prepared.details,
      uploadedAt: Date.now(),
    };
  }

  if (signal?.aborted) {
    throw new DOMException('Upload canceled', 'AbortError');
  }

  try {
    onProgress({
      stage: 'uploading',
      percent: 48,
      label: 'Uploading file to Gemini…',
    });

    const response = await fetch('/api/gemini/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Mime-Type': prepared.geminiMimeType,
        'X-File-Name': encodeURIComponent(prepared.name.slice(0, 128)),
      },
      body: prepared.uploadBlob,
      signal,
    });

    const payload = (await response.json().catch(() => ({}))) as {
      geminiFileName?: string;
      geminiFileUri?: string;
      geminiMimeType?: string;
      error?: string;
    };

    if (!response.ok || !payload.geminiFileUri || !payload.geminiFileName) {
      throw new Error(payload.error || `Upload failed with status ${response.status}.`);
    }

    onProgress({ stage: 'ready', percent: 100, label: 'Document ready' });

    return {
      id,
      name: prepared.name,
      sizeBytes: prepared.sizeBytes,
      category: prepared.category,
      transport: 'files-api',
      geminiFileName: payload.geminiFileName,
      geminiFileUri: payload.geminiFileUri,
      geminiMimeType: payload.geminiMimeType || prepared.geminiMimeType,
      previewUrl: prepared.previewUrl,
      previewExcerpt: prepared.previewExcerpt,
      details: [...prepared.details, 'Gemini Files API'],
      uploadedAt: Date.now(),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }

    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    const isConfigOrAuthError =
      msg.includes('api key') ||
      msg.includes('gemini_api_key') ||
      msg.includes('secrets') ||
      msg.includes('permission denied');

    if (isConfigOrAuthError) {
      throw err;
    }

    // Graceful inline fallback for smaller files if Files API upload fails transiently
    if (prepared.extractedText !== undefined && prepared.uploadBlob.size <= 4 * 1024 * 1024) {
      onProgress({ stage: 'ready', percent: 100, label: 'Document ready' });
      return {
        id,
        name: prepared.name,
        sizeBytes: prepared.sizeBytes,
        category: prepared.category,
        transport: 'inline-text',
        geminiMimeType: 'text/plain',
        inlineData: prepared.extractedText,
        previewUrl: prepared.previewUrl,
        previewExcerpt: prepared.previewExcerpt,
        details: prepared.details,
        uploadedAt: Date.now(),
      };
    }

    if (prepared.uploadBlob.size <= INLINE_BINARY_FALLBACK_MAX_BYTES) {
      onProgress({
        stage: 'processing',
        percent: 80,
        label: 'Preparing document for analysis…',
      });
      const base64 = await blobToBase64(prepared.uploadBlob);
      onProgress({ stage: 'ready', percent: 100, label: 'Document ready' });
      return {
        id,
        name: prepared.name,
        sizeBytes: prepared.sizeBytes,
        category: prepared.category,
        transport: 'inline-binary',
        geminiMimeType: prepared.geminiMimeType,
        inlineData: base64,
        previewUrl: prepared.previewUrl,
        previewExcerpt: prepared.previewExcerpt,
        details: prepared.details,
        uploadedAt: Date.now(),
      };
    }

    throw err;
  }
}

export async function deleteGeminiFile(geminiFileName?: string): Promise<void> {
  if (!geminiFileName) return;
  const fileId = geminiFileName.replace(/^files\//, '');
  if (!fileId) return;
  try {
    await fetch(`/api/gemini/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
  } catch {
    // Cleanup is best-effort
  }
}

export interface StreamQuestionParams {
  model: GeminiModelId;
  doc: UploadedDocument;
  question: string;
  history: ChatMessage[];
  previousInteractionId: string | null;
  onChunk: (deltaText: string) => void;
  signal?: AbortSignal;
}

export interface StreamQuestionResult {
  text: string;
  interactionId: string | null;
}

/**
 * Streams a document-grounded answer from the server's /api/gemini/chat/stream SSE endpoint.
 */
export async function askDocumentQuestionStream({
  model,
  doc,
  question,
  history,
  previousInteractionId,
  onChunk,
  signal,
}: StreamQuestionParams): Promise<StreamQuestionResult> {
  const response = await fetch('/api/gemini/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      doc: {
        name: doc.name,
        category: doc.category,
        transport: doc.transport,
        geminiFileUri: doc.geminiFileUri,
        geminiMimeType: doc.geminiMimeType,
        inlineData: doc.inlineData,
      },
      question,
      history: history
        .filter((m) => !m.isError && m.content.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content })),
      previousInteractionId,
    }),
    signal,
  });

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || `Server returned status ${response.status}.`);
  }

  if (!response.body) {
    throw new Error('Streaming response body was unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let nextInteractionId: string | null = previousInteractionId;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const rawEvent of events) {
      const dataLines = rawEvent
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim());

      if (dataLines.length === 0) continue;

      let parsed: {
        type?: string;
        text?: string;
        interactionId?: string | null;
        message?: string;
      };
      try {
        parsed = JSON.parse(dataLines.join('\n'));
      } catch {
        continue;
      }

      if (parsed.type === 'delta' && parsed.text) {
        fullText += parsed.text;
        onChunk(parsed.text);
      } else if (parsed.type === 'done') {
        if (parsed.text && !fullText) {
          fullText = parsed.text;
          onChunk(parsed.text);
        }
        if (parsed.interactionId !== undefined) {
          nextInteractionId = parsed.interactionId;
        }
      } else if (parsed.type === 'error') {
        throw new Error(parsed.message || 'Gemini could not answer this question.');
      }
    }
  }

  return {
    text: fullText.trim(),
    interactionId: nextInteractionId,
  };
}
