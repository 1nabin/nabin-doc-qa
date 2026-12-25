import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type { FileCategory, PreparedFile } from '../types/document';

const MB = 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 50 * MB; // Gemini PDF/document native limit
export const MAX_IMAGE_BYTES = 25 * MB;
export const MAX_MEDIA_BYTES = 100 * MB;

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'xml',
  'html',
  'htm',
  'rtf',
  'yaml',
  'yml',
  'toml',
  'ini',
  'log',
  'js',
  'jsx',
  'ts',
  'tsx',
  'mjs',
  'cjs',
  'py',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'sh',
  'bash',
  'zsh',
  'css',
  'scss',
  'less',
  'svg',
  'tex',
  'env',
  'gitignore',
]);

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  mp3: 'audio/mp3',
  wav: 'audio/wav',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
};

const VIDEO_MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
};

const SPREADSHEET_BINARY_EXTENSIONS = new Set(['xlsx', 'xls', 'ods', 'xlsm', 'xlsb']);
const DELIMITED_EXTENSIONS = new Set(['csv', 'tsv']);

export function getFileExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / MB).toFixed(2)} MB`;
}

export function getCategoryLabel(category: FileCategory): string {
  switch (category) {
    case 'pdf':
      return 'PDF Document';
    case 'word':
      return 'Word Document';
    case 'spreadsheet':
      return 'Spreadsheet';
    case 'text':
      return 'Text / Code';
    case 'image':
      return 'Image';
    case 'audio':
      return 'Audio';
    case 'video':
      return 'Video';
  }
}

export function getStarterQuestions(category: FileCategory): string[] {
  switch (category) {
    case 'pdf':
    case 'word':
      return [
        'Give me a concise executive summary of this document.',
        'What are the main sections and key takeaways?',
        'List any important dates, numbers, or action items with their page or section.',
        'Are there any risks, requirements, or conditions mentioned?',
      ];
    case 'spreadsheet':
      return [
        'What sheets and columns are included in this spreadsheet?',
        'Summarize the main totals, trends, or highest values.',
        'Are there any missing values, anomalies, or outliers?',
        'List the top 5 entries based on the primary numeric column.',
      ];
    case 'image':
      return [
        'Describe everything visible in this image in detail.',
        'Transcribe all text, labels, or numbers shown in this image.',
        'If this is a chart, diagram, or form, summarize the data it presents.',
      ];
    case 'audio':
    case 'video':
      return [
        'Summarize the key points discussed in this recording.',
        'List the main topics with approximate timestamps.',
        'What decisions, dates, or action items are mentioned?',
      ];
    case 'text':
      return [
        'Summarize the purpose and main contents of this file.',
        'What are the most important details or definitions in here?',
        'Highlight any potential issues, tasks, or notable sections.',
      ];
  }
}

/**
 * Safely converts mammoth HTML output to clean, structured plain text/markdown
 * using the browser's DOMParser so headings, lists, and tables stay intact for Gemini.
 */
function htmlToStructuredText(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const lines: string[] = [];

  function walk(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const text = el.textContent?.trim();
      if (text) {
        lines.push('', `${'#'.repeat(level)} ${text}`, '');
      }
      return;
    }

    if (tag === 'p') {
      const text = el.textContent?.trim();
      if (text) {
        lines.push(text, '');
      }
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter(
        (child) => child.tagName.toLowerCase() === 'li'
      );
      items.forEach((li, index) => {
        const text = li.textContent?.replace(/\s+/g, ' ').trim();
        if (text) {
          const prefix = tag === 'ol' ? `${index + 1}. ` : '- ';
          lines.push(`${prefix}${text}`);
        }
      });
      lines.push('');
      return;
    }

    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length > 0) {
        lines.push('');
        rows.forEach((tr, rowIdx) => {
          const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) =>
            (cell.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
          );
          if (cells.length > 0) {
            lines.push(`| ${cells.join(' | ')} |`);
            if (rowIdx === 0) {
              lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
            }
          }
        });
        lines.push('');
      }
      return;
    }

    Array.from(el.childNodes).forEach(walk);
  }

  Array.from(doc.body.childNodes).forEach(walk);
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildExcerpt(text: string, maxLength = 340): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength).trimEnd()}…`;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export async function prepareFileForGemini(
  file: File,
  onProgress?: (label: string, percent: number) => void
): Promise<PreparedFile> {
  if (!file || file.size === 0) {
    throw new Error('This file appears to be empty (0 bytes). Please choose a file with content.');
  }

  const ext = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();

  // Friendly, specific guidance for common unsupported legacy or archive formats
  if (ext === 'doc') {
    throw new Error(
      'Legacy Word (.doc) binary files cannot be read directly in the browser. Open the file in Word or Google Docs and save it as .docx or .pdf, then upload it here.'
    );
  }

  if (ext === 'ppt' || ext === 'pptx' || ext === 'key') {
    throw new Error(
      'Presentation files (.pptx / .key) should be exported as PDF first so every slide, chart, and layout is read accurately by Gemini.'
    );
  }

  if (['zip', 'rar', '7z', 'tar', 'gz', 'exe', 'dmg', 'app', 'msi', 'dll'].includes(ext)) {
    throw new Error(
      `".${ext}" archive or executable files are not supported. Please extract and upload the individual document, spreadsheet, or image.`
    );
  }

  onProgress?.('Checking file format and size…', 10);

  // 1. PDF
  if (ext === 'pdf' || mime === 'application/pdf') {
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new Error(
        `This PDF is ${formatFileSize(file.size)}, which exceeds the 50 MB limit for native PDF processing. Try compressing the PDF or splitting it into smaller parts.`
      );
    }
    const previewUrl = URL.createObjectURL(file);
    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'pdf',
      geminiMimeType: 'application/pdf',
      uploadBlob: file,
      previewUrl,
      details: ['Native PDF reading'],
    };
  }

  // 2. Word (.docx)
  if (
    ext === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new Error(
        `This Word document is ${formatFileSize(file.size)}, which exceeds the 50 MB limit.`
      );
    }
    onProgress?.('Extracting headings, tables, and text from Word document…', 25);
    const arrayBuffer = await file.arrayBuffer();

    let structuredText = '';
    try {
      const htmlResult = await mammoth.convertToHtml({ arrayBuffer });
      structuredText = htmlToStructuredText(htmlResult.value);
    } catch {
      // Fallback to raw text extraction if HTML conversion encounters unusual styles
      structuredText = '';
    }

    if (!structuredText) {
      const rawResult = await mammoth.extractRawText({ arrayBuffer });
      structuredText = rawResult.value.trim();
    }

    if (!structuredText) {
      throw new Error(
        'No readable text could be extracted from this .docx file. If it contains only scanned images, save it as a PDF and upload the PDF instead.'
      );
    }

    const words = countWords(structuredText);
    const wrapped = `# Document: ${file.name}\n\n${structuredText}`;
    const blob = new Blob([wrapped], { type: 'text/plain;charset=utf-8' });

    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'word',
      geminiMimeType: 'text/plain',
      uploadBlob: blob,
      extractedText: wrapped,
      previewExcerpt: buildExcerpt(structuredText),
      details: [`${words.toLocaleString()} words`],
    };
  }

  // 3. Binary Spreadsheets (.xlsx, .xls, .ods)
  if (
    SPREADSHEET_BINARY_EXTENSIONS.has(ext) ||
    mime.includes('spreadsheet') ||
    mime.includes('excel')
  ) {
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new Error(
        `This spreadsheet is ${formatFileSize(file.size)}, which exceeds the 50 MB limit.`
      );
    }
    onProgress?.('Reading workbook sheets and tables…', 25);
    const arrayBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: 'array' });

    if (!workbook.SheetNames.length) {
      throw new Error('This spreadsheet contains no readable sheets.');
    }

    let totalRows = 0;
    const sheetBlocks: string[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        blankrows: false,
      });

      totalRows += rows.length;
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false }).trim();
      const numberedCsv = csv
        ? csv
            .split('\n')
            .map((line, idx) => `Row ${idx + 1}: ${line}`)
            .join('\n')
        : '(Empty sheet)';

      sheetBlocks.push(
        `=== Sheet: "${sheetName}" (${rows.length.toLocaleString()} rows) ===\n${numberedCsv}`
      );
    }

    const combinedText = `# Spreadsheet: ${file.name}\nTotal Sheets: ${workbook.SheetNames.length}\n\n${sheetBlocks.join('\n\n')}`;
    const blob = new Blob([combinedText], { type: 'text/plain;charset=utf-8' });

    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'spreadsheet',
      geminiMimeType: 'text/plain',
      uploadBlob: blob,
      extractedText: combinedText,
      previewExcerpt: buildExcerpt(sheetBlocks[0] ?? combinedText),
      details: [
        `${workbook.SheetNames.length} ${workbook.SheetNames.length === 1 ? 'sheet' : 'sheets'}`,
        `${totalRows.toLocaleString()} rows`,
      ],
    };
  }

  // 4. Delimited Spreadsheets (.csv, .tsv)
  if (DELIMITED_EXTENSIONS.has(ext) || mime === 'text/csv' || mime === 'text/tab-separated-values') {
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new Error(
        `This CSV/TSV file is ${formatFileSize(file.size)}, which exceeds the 50 MB limit.`
      );
    }
    onProgress?.('Reading tabular data…', 25);
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const numbered = lines.map((line, idx) => `Row ${idx + 1}: ${line}`).join('\n');
    const wrapped = `# Spreadsheet (${ext.toUpperCase() || 'CSV'}): ${file.name}\n\n${numbered}`;
    const blob = new Blob([wrapped], { type: 'text/plain;charset=utf-8' });

    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'spreadsheet',
      geminiMimeType: 'text/plain',
      uploadBlob: blob,
      extractedText: wrapped,
      previewExcerpt: buildExcerpt(text),
      details: [`${lines.length.toLocaleString()} rows`],
    };
  }

  // 5. Images
  if (IMAGE_MIME_BY_EXT[ext] || mime.startsWith('image/')) {
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(
        `This image is ${formatFileSize(file.size)}, which exceeds the 25 MB image limit.`
      );
    }
    const resolvedMime = IMAGE_MIME_BY_EXT[ext] || mime || 'image/png';
    const previewUrl = URL.createObjectURL(file);
    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'image',
      geminiMimeType: resolvedMime,
      uploadBlob: file,
      previewUrl,
      details: [resolvedMime.replace('image/', '').toUpperCase()],
    };
  }

  // 6. Audio
  if (AUDIO_MIME_BY_EXT[ext] || mime.startsWith('audio/')) {
    if (file.size > MAX_MEDIA_BYTES) {
      throw new Error(
        `This audio file is ${formatFileSize(file.size)}, which exceeds the 100 MB media limit.`
      );
    }
    const resolvedMime = AUDIO_MIME_BY_EXT[ext] || mime || 'audio/mp3';
    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'audio',
      geminiMimeType: resolvedMime,
      uploadBlob: file,
      details: [resolvedMime.replace('audio/', '').toUpperCase()],
    };
  }

  // 7. Video
  if (VIDEO_MIME_BY_EXT[ext] || mime.startsWith('video/')) {
    if (file.size > MAX_MEDIA_BYTES) {
      throw new Error(
        `This video file is ${formatFileSize(file.size)}, which exceeds the 100 MB media limit.`
      );
    }
    const resolvedMime = VIDEO_MIME_BY_EXT[ext] || mime || 'video/mp4';
    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'video',
      geminiMimeType: resolvedMime,
      uploadBlob: file,
      details: [resolvedMime.replace('video/', '').toUpperCase()],
    };
  }

  // 8. Plain text, Markdown, JSON, HTML, Code, etc.
  if (
    TEXT_EXTENSIONS.has(ext) ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript'
  ) {
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new Error(
        `This text file is ${formatFileSize(file.size)}, which exceeds the 50 MB limit.`
      );
    }
    onProgress?.('Reading text file…', 25);
    const text = await file.text();
    const lines = text.split(/\r?\n/).length;
    const words = countWords(text);
    const wrapped = `# File: ${file.name}\n\n${text}`;
    const blob = new Blob([wrapped], { type: 'text/plain;charset=utf-8' });

    return {
      originalFile: file,
      name: file.name,
      sizeBytes: file.size,
      category: 'text',
      geminiMimeType: 'text/plain',
      uploadBlob: blob,
      extractedText: wrapped,
      previewExcerpt: buildExcerpt(text),
      details: [`${words.toLocaleString()} words`, `${lines.toLocaleString()} lines`],
    };
  }

  throw new Error(
    `Unsupported file type (${ext ? `.${ext}` : mime || 'unknown'}). Try uploading a PDF, Word (.docx), Excel (.xlsx/.xls), CSV, text/code file, image, audio, or video.`
  );
}
