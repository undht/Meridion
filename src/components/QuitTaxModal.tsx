import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { countWords } from '../core/security';

interface QuitTaxModalProps {
  blockTitle: string;
  elapsedSeconds: number;
  onResume: () => void;
  onConfirmQuit: (reason: string) => void;
}

const MIN_WORDS = 10;

export const QuitTaxModal: React.FC<QuitTaxModalProps> = ({
  blockTitle,
  elapsedSeconds,
  onResume,
  onConfirmQuit,
}) => {
  const [reason, setReason] = useState('');
  const [attempted, setAttempted] = useState(false);

  const wordCount = countWords(reason);
  const meetsRequirement = wordCount >= MIN_WORDS;
  const remainingWords = Math.max(0, MIN_WORDS - wordCount);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (!meetsRequirement) return;
    onConfirmQuit(reason.trim());
  };

  const elapsedMins = Math.max(1, Math.round(elapsedSeconds / 60));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quit-tax-title"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h3 id="quit-tax-title" className="text-sm font-semibold text-slate-900">
              End Focus Block Early
            </h3>
          </div>
          <button
            type="button"
            onClick={onResume}
            aria-label="Close and resume focus"
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            You are ending <strong className="text-slate-900">{blockTitle}</strong>{' '}
            after <span className="font-mono tabular-nums">{elapsedMins}m</span>.
            Before abandoning a scheduled commitment, write a brief reflection
            explaining what pulled you away (minimum {MIN_WORDS} words).
          </p>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="quit-tax-reason"
                className="text-xs font-medium text-slate-700"
              >
                Reflection Reason
              </label>
              <span
                data-testid="quit-tax-word-count"
                className={`text-xs font-mono tabular-nums ${
                  meetsRequirement ? 'text-emerald-700 font-medium' : 'text-slate-500'
                }`}
              >
                {wordCount} / {MIN_WORDS} words
              </span>
            </div>
            <textarea
              id="quit-tax-reason"
              rows={4}
              autoFocus
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this block is ending early and what adjustment you will make next..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600 resize-none"
            />
            {attempted && !meetsRequirement && (
              <p role="alert" className="mt-1.5 text-xs text-rose-700">
                Add at least {remainingWords} more word{remainingWords === 1 ? '' : 's'}{' '}
                to log this early exit.
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onResume}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              Resume Focus
            </button>
            <button
              type="submit"
              disabled={!meetsRequirement}
              className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors ${
                meetsRequirement
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-slate-100 text-slate-400 border border-slate-200'
              }`}
            >
              Log Early Exit
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
