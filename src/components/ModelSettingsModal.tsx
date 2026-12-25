import { useEffect, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { GEMINI_MODELS, type GeminiModelId } from '../types/document';

interface ModelSettingsModalProps {
  isOpen: boolean;
  model: GeminiModelId;
  onSave: (model: GeminiModelId) => void;
  onClose: () => void;
}

export function ModelSettingsModal({
  isOpen,
  model,
  onSave,
  onClose,
}: ModelSettingsModalProps) {
  const [draftModel, setDraftModel] = useState<GeminiModelId>(model);

  useEffect(() => {
    if (isOpen) {
      setDraftModel(model);
    }
  }, [isOpen, model]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draftModel);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-settings-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-blue-700" aria-hidden="true" />
            <h2
              id="model-settings-title"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Model Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model settings"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-6">
          <div>
            <p className="mb-2 text-sm font-medium text-slate-900">Gemini Model</p>
            <p className="mb-3 text-xs leading-relaxed text-slate-600">
              Choose which Gemini model analyzes your uploaded documents. All requests run through
              the app server automatically.
            </p>
            <div className="space-y-2">
              {GEMINI_MODELS.map((option) => {
                const selected = draftModel === option.id;
                return (
                  <label
                    key={option.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                      selected
                        ? 'border-blue-700 bg-blue-50/40'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="gemini-model"
                      value={option.id}
                      checked={selected}
                      onChange={() => setDraftModel(option.id)}
                      className="mt-1 h-4 w-4 accent-blue-700"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{option.name}</span>
                        <span className="font-mono text-[11px] text-slate-500">{option.id}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">{option.summary}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{option.tierNote}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
