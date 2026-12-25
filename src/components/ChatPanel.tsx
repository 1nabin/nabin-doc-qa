import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  ArrowUp,
  Check,
  Copy,
  Loader2,
  RotateCcw,
  Square,
} from 'lucide-react';
import { getStarterQuestions } from '../services/fileProcessor';
import type { ChatMessage, UploadedDocument } from '../types/document';

interface ChatPanelProps {
  document: UploadedDocument;
  messages: ChatMessage[];
  isStreaming: boolean;
  onSendMessage: (question: string) => void;
  onStopStreaming: () => void;
  onRetryLastQuestion: () => void;
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function CopyAnswerButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures on insecure origins
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 whitespace-nowrap"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" aria-hidden="true" />
          Copy
        </>
      )}
    </button>
  );
}

export function ChatPanel({
  document,
  messages,
  isStreaming,
  onSendMessage,
  onStopStreaming,
  onRetryLastQuestion,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input]);

  const submitCurrentInput = () => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    onSendMessage(trimmed);
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrentInput();
    }
  };

  const starterQuestions = getStarterQuestions(document.category);

  return (
    <section
      aria-label="Document conversation"
      className="flex min-h-0 flex-1 flex-col bg-slate-50"
    >
      {/* Scrollable Message Thread */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto flex w-full max-w-[74ch] flex-col gap-5">
          {messages.length === 0 ? (
            <div className="my-auto py-8 sm:py-12">
              <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl [text-wrap:balance]">
                Your file is ready. What would you like to know?
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Ask about any specific clause, page, table, number, or section in{' '}
                <span className="font-medium text-slate-900">{document.name}</span>.
              </p>

              <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {starterQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onSendMessage(q)}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 text-left text-sm leading-snug text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/30 hover:text-slate-900"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((message, index) => {
              const isLast = index === messages.length - 1;
              const isWaitingForFirstToken =
                isLast && isStreaming && message.role === 'assistant' && message.content === '';

              if (message.role === 'user') {
                return (
                  <div key={message.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-blue-700 px-4 py-3 text-sm leading-relaxed text-white sm:max-w-[75%]">
                      <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    </div>
                  </div>
                );
              }

              if (message.isError) {
                return (
                  <div
                    key={message.id}
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-900"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-red-950">Unable to answer</p>
                        <p className="mt-0.5 leading-relaxed text-red-800">{message.content}</p>
                        {isLast && (
                          <button
                            type="button"
                            onClick={onRetryLastQuestion}
                            className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Try again
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <article
                  key={message.id}
                  className="rounded-xl border border-slate-200 bg-white px-5 py-4 sm:px-6 sm:py-5"
                >
                  {isWaitingForFirstToken ? (
                    <div className="flex items-center gap-2.5 py-1 text-sm text-slate-600">
                      <Loader2
                        className="h-4 w-4 animate-spin text-blue-700"
                        aria-hidden="true"
                      />
                      <span>Reading document and drafting answer…</span>
                    </div>
                  ) : (
                    <>
                      <div className="doc-markdown">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {message.content}
                        </ReactMarkdown>
                      </div>

                      {!(isLast && isStreaming) && message.content && (
                        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5">
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            Grounded in {document.name} · {formatTime(message.timestamp)}
                          </span>
                          <CopyAnswerButton text={message.content} />
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Bottom Question Composer */}
      <div className="border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
        <div className="mx-auto w-full max-w-[74ch]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitCurrentInput();
            }}
            className="flex items-end gap-2.5 rounded-xl border border-slate-300 bg-white p-2 focus-within:border-blue-700 focus-within:ring-2 focus-within:ring-blue-700/15"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isStreaming}
              placeholder="Ask a question about this file…"
              aria-label="Ask a question about this file"
              className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop generating"
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send question"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </form>
          <p className="mt-1.5 hidden text-center text-[11px] text-slate-400 sm:block">
            Press Enter to send · Shift + Enter for a new line
          </p>
        </div>
      </div>
    </section>
  );
}
