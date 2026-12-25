import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, createPartFromUri, type Content, type Part } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_BYTES = 105 * 1024 * 1024; // 105 MB cap (covers 50 MB PDFs & 100 MB media)
const VALID_GEMINI_FILE_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_MODEL_IDS = new Set([
  'auto',
  'gemini-flash-latest',
  'gemini-3-flash-preview',
  'gemini-helium',
  'gemini-pro-latest',
]);

const PREFERRED_MODEL_ORDER: string[] = [
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-flash-latest',
  'gemini-2.5-flash',
  'gemini-helium',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash-lite',
  'gemini-pro-latest',
  'gemini-2.5-pro',
];

const EXCLUDED_MODEL_SUBSTRINGS = [
  '1.0',
  '1.5',
  '2.0',
  'tts',
  'image',
  'embedding',
  'aqa',
  'imagen',
  'veo',
  'lyria',
  'robotics',
  'transcribe',
  'live',
  'omni',
  'decision',
  'genie',
  'nano-banana',
  'customtools',
];

const ALLOWED_MIME_PREFIXES = ['text/', 'image/', 'audio/', 'video/'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/pdf',
  'application/json',
  'application/xml',
  'application/javascript',
  'application/rtf',
]);

function isAllowedMimeType(mime: string): boolean {
  const normalized = mime.split(';')[0].trim().toLowerCase();
  if (!normalized || normalized.length > 128) return false;
  if (ALLOWED_EXACT_MIMES.has(normalized)) return true;
  return ALLOWED_MIME_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable Gemini.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

let cachedDiscoveredModels: string[] | null = null;
let cachedWorkingModel: string | null = null;
let interactionsUnsupported = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isFileNotFoundError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    (msg.includes('404') || msg.includes('not_found') || msg.includes('not found')) &&
    (msg.includes('files/') || msg.includes('uploaded file') || msg.includes('file uri'))
  );
}

function isInteractionsPathUnsupportedError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('unsupported gemini api path') ||
    msg.includes('/v1beta/interactions') ||
    msg.includes('/v1/interactions') ||
    (msg.includes('interactions') &&
      (msg.includes('404') || msg.includes('not_found') || msg.includes('unsupported')))
  );
}

function isModelUnavailableError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (isFileNotFoundError(error) || isInteractionsPathUnsupportedError(error)) return false;
  return (
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('not found') ||
    msg.includes('no longer available') ||
    msg.includes('not supported for') ||
    msg.includes('invalid model') ||
    msg.includes('model_not_found')
  );
}

function isTransientServerError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('service_unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('internal error')
  );
}

function formatServerGeminiError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'An unexpected error occurred while contacting Gemini.';

  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('401')
  ) {
    return 'The server Gemini API key was rejected. Please verify the key in Settings > Secrets.';
  }

  if (lower.includes('permission_denied') || lower.includes('403')) {
    return 'Permission denied by the Gemini API. Please check your API key in Settings > Secrets.';
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return 'Gemini API rate limit or quota reached. Wait a moment and try again, or switch to Auto (Flash) in Model settings.';
  }

  if (isFileNotFoundError(error)) {
    return 'The uploaded file expired on Gemini (files expire after 48 hours). Upload or update the file to continue asking questions.';
  }

  if (
    lower.includes('503') ||
    lower.includes('service_unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable')
  ) {
    return 'Google Gemini is briefly experiencing high demand. Please click "Try again" in a few seconds.';
  }

  if (lower.includes('too large') || lower.includes('413') || lower.includes('exceeds')) {
    return 'This file is too large for the request. Try compressing the document or splitting it into smaller sections.';
  }

  return raw;
}

async function discoverAvailableModels(ai: GoogleGenAI): Promise<string[]> {
  if (cachedDiscoveredModels && cachedDiscoveredModels.length > 0) {
    return cachedDiscoveredModels;
  }

  try {
    const pager = await ai.models.list();
    const available = new Set<string>();

    for await (const m of pager) {
      const fullName = m.name ?? '';
      if (!fullName.includes('gemini')) continue;
      const shortName = fullName.replace(/^models\//, '');
      const lower = shortName.toLowerCase();

      if (EXCLUDED_MODEL_SUBSTRINGS.some((bad) => lower.includes(bad))) {
        continue;
      }

      const actions = m.supportedActions ?? [];
      if (actions.length > 0 && !actions.includes('generateContent')) {
        continue;
      }

      available.add(shortName);
    }

    const prioritized: string[] = [];
    for (const preferred of PREFERRED_MODEL_ORDER) {
      if (available.has(preferred)) {
        prioritized.push(preferred);
        available.delete(preferred);
      }
    }

    const remaining = Array.from(available).sort((a, b) => {
      const aFlash = a.includes('flash') ? 0 : 1;
      const bFlash = b.includes('flash') ? 0 : 1;
      if (aFlash !== bFlash) return aFlash - bFlash;
      return b.localeCompare(a);
    });

    const combined = [...prioritized, ...remaining];
    if (combined.length > 0) {
      cachedDiscoveredModels = combined;
      return combined;
    }
  } catch {
    // Fall back to ordered defaults if listing fails
  }

  return [...PREFERRED_MODEL_ORDER];
}

async function getCandidateModels(ai: GoogleGenAI, requestedModel: string): Promise<string[]> {
  const discovered = await discoverAvailableModels(ai);
  const ordered: string[] = [];
  const pushUnique = (id?: string | null) => {
    if (id && id !== 'auto' && !ordered.includes(id)) {
      ordered.push(id);
    }
  };

  if (requestedModel !== 'auto') {
    pushUnique(requestedModel);
  } else if (cachedWorkingModel) {
    pushUnique(cachedWorkingModel);
  }

  for (const id of discovered) pushUnique(id);
  for (const id of PREFERRED_MODEL_ORDER) pushUnique(id);

  return ordered;
}

interface DocPayload {
  name: string;
  category: string;
  transport: 'files-api' | 'inline-binary' | 'inline-text';
  geminiFileUri?: string;
  geminiMimeType: string;
  inlineData?: string;
}

interface HistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

function buildSystemInstruction(docName: string): string {
  return [
    `You are a careful, factual document analyst answering questions about the uploaded file "${docName}".`,
    '',
    'Strict grounding rules:',
    '1. Answer ONLY using information explicitly present in the uploaded file. Never invent facts, assume unstated details, or bring in outside knowledge.',
    '2. If the answer is not in the file, state that plainly in one direct sentence (for example: "That information is not mentioned in this document."). If related information exists in the file, briefly note what is covered instead.',
    '3. Whenever you can identify where information appears—such as a **page number**, **section heading**, **table**, **sheet name and row**, or **timestamp**—cite it clearly in your answer.',
    '4. Write in clear, everyday language formatted for effortless reading:',
    '   - Use short paragraphs (2–3 sentences).',
    '   - Use bullet points or numbered lists when presenting multiple facts, steps, or comparisons.',
    '   - **Bold** key terms, figures, dates, or names so answers are easy to scan.',
    '   - Use Markdown tables when comparing structured data.',
    '5. When quoting numbers, clauses, or terms from the file, preserve them accurately.',
  ].join('\n');
}

function validateGeminiFileUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'generativelanguage.googleapis.com' &&
      parsed.pathname.includes('/files/')
    );
  } catch {
    return false;
  }
}

function buildInteractionDocumentBlock(doc: DocPayload): Record<string, unknown> {
  if (doc.transport === 'inline-text') {
    return {
      type: 'text',
      text: `Uploaded file content ("${doc.name}"):\n\n${doc.inlineData ?? ''}`,
    };
  }

  const blockType =
    doc.category === 'image'
      ? 'image'
      : doc.category === 'audio'
        ? 'audio'
        : doc.category === 'video'
          ? 'video'
          : 'document';

  if (doc.transport === 'files-api' && doc.geminiFileUri) {
    return {
      type: blockType,
      uri: doc.geminiFileUri,
      mime_type: doc.geminiMimeType,
    };
  }

  return {
    type: blockType,
    data: doc.inlineData ?? '',
    mime_type: doc.geminiMimeType,
  };
}

function buildGenerateContentDocumentPart(doc: DocPayload): Part {
  if (doc.transport === 'inline-text') {
    return {
      text: `Uploaded file content ("${doc.name}"):\n\n${doc.inlineData ?? ''}`,
    };
  }

  if (doc.transport === 'files-api' && doc.geminiFileUri) {
    return createPartFromUri(doc.geminiFileUri, doc.geminiMimeType);
  }

  return {
    inlineData: {
      data: doc.inlineData ?? '',
      mimeType: doc.geminiMimeType,
    },
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // 1. Upload file to Gemini Files API (raw binary stream/buffer, up to 105 MB)
  app.post(
    '/api/gemini/upload',
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    async (req: Request, res: Response) => {
      try {
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.length === 0) {
          res.status(400).json({ error: 'Uploaded file payload is empty.' });
          return;
        }

        const rawMime = String(req.header('x-file-mime-type') || 'application/octet-stream');
        const mimeType = rawMime.split(';')[0].trim().toLowerCase();
        if (!isAllowedMimeType(mimeType)) {
          res.status(400).json({ error: `Unsupported MIME type: ${mimeType}` });
          return;
        }

        const rawName = String(req.header('x-file-name') || 'document');
        let displayName = 'document';
        try {
          displayName = decodeURIComponent(rawName).trim().slice(0, 128) || 'document';
        } catch {
          displayName = rawName.trim().slice(0, 128) || 'document';
        }

        const ai = getGeminiClient();
        const blob = new Blob([new Uint8Array(body)], { type: mimeType });

        const uploaded = await ai.files.upload({
          file: blob,
          config: {
            mimeType,
            displayName,
          },
        });

        if (!uploaded.uri || !uploaded.name) {
          res.status(502).json({ error: 'Gemini Files API did not return a file URI.' });
          return;
        }

        let fileState = uploaded.state;
        let pollAttempt = 0;
        let clientClosed = false;
        res.on('close', () => {
          if (!res.writableEnded) {
            clientClosed = true;
          }
        });

        while (fileState === 'PROCESSING' && pollAttempt < 45) {
          if (clientClosed) {
            ai.files.delete({ name: uploaded.name }).catch(() => {});
            return;
          }
          pollAttempt += 1;
          await sleep(Math.min(1500 + pollAttempt * 250, 4000));
          const status = await ai.files.get({ name: uploaded.name });
          fileState = status.state;
          if (fileState === 'FAILED') {
            res.status(422).json({
              error:
                'Gemini could not process this file. Make sure it is not password-protected or corrupted.',
            });
            return;
          }
        }

        if (fileState === 'PROCESSING') {
          res.status(504).json({
            error: 'Document processing timed out. Please try again with a smaller file.',
          });
          return;
        }

        res.json({
          geminiFileName: uploaded.name,
          geminiFileUri: uploaded.uri,
          geminiMimeType: uploaded.mimeType || mimeType,
        });
      } catch (err) {
        const message = formatServerGeminiError(err);
        res.status(500).json({ error: message });
      }
    }
  );

  // 2. Delete an uploaded file from Gemini Files API
  app.delete('/api/gemini/files/:fileId', async (req: Request, res: Response) => {
    const fileId = String(req.params.fileId || '');
    if (!VALID_GEMINI_FILE_ID.test(fileId)) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      await ai.files.delete({ name: `files/${fileId}` });
      res.json({ deleted: true });
    } catch {
      // Cleanup is best-effort; Gemini auto-expires files after 48 hours
      res.json({ deleted: false });
    }
  });

  // 3. Stream document-grounded Q&A via SSE
  app.post(
    '/api/gemini/chat/stream',
    express.json({ limit: '25mb' }),
    async (req: Request, res: Response) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid request body.' });
        return;
      }

      const rawModel = typeof body.model === 'string' ? body.model : 'auto';
      const requestedModel = ALLOWED_MODEL_IDS.has(rawModel) ? rawModel : 'auto';

      const question = typeof body.question === 'string' ? body.question.trim() : '';
      if (!question || question.length > 32000) {
        res.status(400).json({ error: 'Question must be between 1 and 32,000 characters.' });
        return;
      }

      const rawDoc = body.doc as Record<string, unknown> | undefined;
      if (!rawDoc || typeof rawDoc !== 'object') {
        res.status(400).json({ error: 'Missing document metadata.' });
        return;
      }

      const transport = rawDoc.transport;
      if (transport !== 'files-api' && transport !== 'inline-binary' && transport !== 'inline-text') {
        res.status(400).json({ error: 'Invalid document transport mode.' });
        return;
      }

      const docName =
        typeof rawDoc.name === 'string' && rawDoc.name.trim()
          ? rawDoc.name.trim().slice(0, 260)
          : 'document';
      const docCategory = typeof rawDoc.category === 'string' ? rawDoc.category : 'text';
      const docMime =
        typeof rawDoc.geminiMimeType === 'string' && isAllowedMimeType(rawDoc.geminiMimeType)
          ? rawDoc.geminiMimeType.split(';')[0].trim().toLowerCase()
          : 'text/plain';

      const geminiFileUri =
        typeof rawDoc.geminiFileUri === 'string' ? rawDoc.geminiFileUri.trim() : undefined;
      if (transport === 'files-api') {
        if (!geminiFileUri || !validateGeminiFileUri(geminiFileUri)) {
          res.status(400).json({ error: 'Invalid or missing Gemini file URI.' });
          return;
        }
      }

      const inlineData =
        typeof rawDoc.inlineData === 'string' ? rawDoc.inlineData : undefined;

      const doc: DocPayload = {
        name: docName,
        category: docCategory,
        transport,
        geminiFileUri,
        geminiMimeType: docMime,
        inlineData,
      };

      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const history: HistoryItem[] = [];
      for (const item of rawHistory.slice(-40)) {
        if (
          item &&
          typeof item === 'object' &&
          ((item as Record<string, unknown>).role === 'user' ||
            (item as Record<string, unknown>).role === 'assistant') &&
          typeof (item as Record<string, unknown>).content === 'string' &&
          ((item as Record<string, unknown>).content as string).trim().length > 0
        ) {
          history.push({
            role: (item as Record<string, unknown>).role as 'user' | 'assistant',
            content: ((item as Record<string, unknown>).content as string).slice(0, 32000),
          });
        }
      }

      const previousInteractionId =
        typeof body.previousInteractionId === 'string' &&
        body.previousInteractionId.length > 0 &&
        body.previousInteractionId.length <= 256
          ? body.previousInteractionId
          : null;

      // Configure SSE stream headers
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      let aborted = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          aborted = true;
        }
      });

      const sendEvent = (payload: Record<string, unknown>) => {
        if (!aborted && !res.writableEnded) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      };

      try {
        const ai = getGeminiClient();
        const systemInstruction = buildSystemInstruction(doc.name);
        const candidates = await getCandidateModels(ai, requestedModel);
        const modelsToTry = candidates.slice(0, 6);

        const runViaInteractions = async (
          targetModel: string,
          usePreviousId: boolean
        ): Promise<{ text: string; interactionId: string | null }> => {
          let input: unknown;

          if (usePreviousId && previousInteractionId) {
            input = question;
          } else {
            const docBlock = buildInteractionDocumentBlock(doc);
            if (history.length === 0) {
              input = [docBlock, { type: 'text', text: question }];
            } else {
              const turns: Array<Record<string, unknown>> = [];
              let attachedDoc = false;

              for (const msg of history) {
                if (msg.role === 'user') {
                  if (!attachedDoc) {
                    turns.push({
                      type: 'user_input',
                      content: [docBlock, { type: 'text', text: msg.content }],
                    });
                    attachedDoc = true;
                  } else {
                    turns.push({
                      type: 'user_input',
                      content: [{ type: 'text', text: msg.content }],
                    });
                  }
                } else {
                  turns.push({
                    type: 'model_output',
                    content: [{ type: 'text', text: msg.content }],
                  });
                }
              }

              turns.push({
                type: 'user_input',
                content: [{ type: 'text', text: question }],
              });

              input = turns;
            }
          }

          const stream = await ai.interactions.create({
            model: targetModel,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            input: input as any,
            system_instruction: systemInstruction,
            stream: true,
            ...(usePreviousId && previousInteractionId
              ? { previous_interaction_id: previousInteractionId }
              : {}),
          });

          let fullText = '';
          let nextInteractionId: string | null = previousInteractionId;

          for await (const event of stream) {
            if (aborted) break;

            if (event.event_type === 'error') {
              const errObj =
                'error' in event
                  ? (event.error as { message?: string } | undefined)
                  : undefined;
              throw new Error(errObj?.message || 'Gemini returned a streaming error.');
            }

            if (
              (event.event_type === 'interaction.created' ||
                event.event_type === 'interaction.completed') &&
              'interaction' in event &&
              event.interaction
            ) {
              if (event.interaction.id) {
                nextInteractionId = event.interaction.id;
              }
              if (
                event.event_type === 'interaction.completed' &&
                !fullText &&
                'output_text' in event.interaction &&
                typeof event.interaction.output_text === 'string' &&
                event.interaction.output_text.trim()
              ) {
                fullText = event.interaction.output_text;
                sendEvent({ type: 'delta', text: fullText });
              }
            } else if (
              event.event_type === 'step.delta' &&
              'delta' in event &&
              event.delta?.type === 'text' &&
              event.delta.text
            ) {
              fullText += event.delta.text;
              sendEvent({ type: 'delta', text: event.delta.text });
            }
          }

          return { text: fullText.trim(), interactionId: nextInteractionId };
        };

        const runViaGenerateContentStream = async (
          targetModel: string
        ): Promise<{ text: string; interactionId: string | null }> => {
          const docPart = buildGenerateContentDocumentPart(doc);
          const contents: Content[] = [];
          let attachedDoc = false;

          for (const msg of history) {
            if (msg.role === 'user') {
              if (!attachedDoc) {
                contents.push({ role: 'user', parts: [docPart, { text: msg.content }] });
                attachedDoc = true;
              } else {
                contents.push({ role: 'user', parts: [{ text: msg.content }] });
              }
            } else {
              contents.push({ role: 'model', parts: [{ text: msg.content }] });
            }
          }

          contents.push({
            role: 'user',
            parts: attachedDoc ? [{ text: question }] : [docPart, { text: question }],
          });

          const stream = await ai.models.generateContentStream({
            model: targetModel,
            contents,
            config: { systemInstruction },
          });

          let fullText = '';
          for await (const chunk of stream) {
            if (aborted) break;
            const delta = chunk.text ?? '';
            if (delta) {
              fullText += delta;
              sendEvent({ type: 'delta', text: delta });
            }
          }

          return { text: fullText.trim(), interactionId: null };
        };

        let lastError: unknown = null;
        let completedResult: { text: string; interactionId: string | null } | null = null;

        for (let i = 0; i < modelsToTry.length; i += 1) {
          if (aborted) break;
          const candidateModel = modelsToTry[i];

          if (!interactionsUnsupported) {
            const canReusePreviousId = i === 0 && Boolean(previousInteractionId);
            try {
              completedResult = await runViaInteractions(candidateModel, canReusePreviousId);
              cachedWorkingModel = candidateModel;
              break;
            } catch (err) {
              if (aborted) break;
              lastError = err;

              if (isInteractionsPathUnsupportedError(err)) {
                interactionsUnsupported = true;
              } else {
                const msg = err instanceof Error ? err.message.toLowerCase() : '';
                if (
                  canReusePreviousId &&
                  (msg.includes('previous_interaction') ||
                    (msg.includes('interaction') &&
                      (msg.includes('404') || msg.includes('not_found'))))
                ) {
                  try {
                    completedResult = await runViaInteractions(candidateModel, false);
                    cachedWorkingModel = candidateModel;
                    break;
                  } catch (replayErr) {
                    lastError = replayErr;
                    if (isInteractionsPathUnsupportedError(replayErr)) {
                      interactionsUnsupported = true;
                    } else if (
                      isModelUnavailableError(replayErr) ||
                      isTransientServerError(replayErr)
                    ) {
                      if (isTransientServerError(replayErr)) await sleep(600);
                      continue;
                    } else {
                      throw replayErr;
                    }
                  }
                } else if (isModelUnavailableError(err) || isTransientServerError(err)) {
                  if (isTransientServerError(err)) await sleep(600);
                  continue;
                } else {
                  throw err;
                }
              }
            }
          }

          // Fallback transport when /v1beta/interactions is unavailable
          try {
            completedResult = await runViaGenerateContentStream(candidateModel);
            cachedWorkingModel = candidateModel;
            break;
          } catch (err) {
            if (aborted) break;
            lastError = err;
            if (isModelUnavailableError(err) || isTransientServerError(err)) {
              if (isTransientServerError(err)) await sleep(600);
              continue;
            }
            throw err;
          }
        }

        if (!aborted) {
          if (completedResult) {
            sendEvent({
              type: 'done',
              text: completedResult.text,
              interactionId: completedResult.interactionId,
            });
          } else {
            sendEvent({
              type: 'error',
              message: formatServerGeminiError(lastError),
            });
          }
        }
      } catch (err) {
        if (!aborted) {
          sendEvent({
            type: 'error',
            message: formatServerGeminiError(err),
          });
        }
      } finally {
        if (!res.writableEnded) {
          res.end();
        }
      }
    }
  );

  // Mount Vite dev middleware or serve static production build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nabin server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
