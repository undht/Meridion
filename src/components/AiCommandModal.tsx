import React, { useMemo, useState } from 'react';
import { Check, ClipboardCopy, FileCode2, ShieldCheck, X } from 'lucide-react';
import { generateAiPrompt, type PromptTemplateKind } from '../core/aiPrompts';
import { parseAndValidateAiCommands } from '../core/security';
import { buildAiCommandDiff, type AiDiffSummary } from '../core/store';
import type { WorkspaceState } from '../core/types';

interface AiCommandModalProps {
  state: WorkspaceState;
  initialTab?: 'prompt' | 'paste';
  initialJson?: string;
  onClose: () => void;
  onApplyDiff: (diff: AiDiffSummary) => void;
}

export const AiCommandModal: React.FC<AiCommandModalProps> = ({
  state,
  initialTab = 'paste',
  initialJson = '',
  onClose,
  onApplyDiff,
}) => {
  const [tab, setTab] = useState<'prompt' | 'paste'>(initialTab);
  const [templateKind, setTemplateKind] =
    useState<PromptTemplateKind>('goal_breakdown');
  const [copied, setCopied] = useState(false);
  const [rawJson, setRawJson] = useState(initialJson);

  const generatedPrompt = useMemo(
    () => generateAiPrompt(templateKind, state),
    [templateKind, state]
  );

  const validation = useMemo<{
    diff: AiDiffSummary | null;
    error: string | null;
  }>(() => {
    const trimmed = rawJson.trim();
    if (!trimmed) return { diff: null, error: null };

    // Strip optional ```json ... ``` markdown fences if user pasted directly from chat
    const unfenced = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    try {
      const payload = parseAndValidateAiCommands(unfenced);
      const diff = buildAiCommandDiff(state, payload);
      if (diff.totalOperations === 0) {
        return {
          diff: null,
          error: 'JSON is valid, but contains zero goals, tasks, blocks, routines, holidays, or notes to apply.',
        };
      }
      return { diff, error: null };
    } catch (err) {
      return {
        diff: null,
        error:
          err instanceof Error
            ? err.message
            : 'Invalid AI JSON payload.',
      };
    }
  }, [rawJson, state]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted clipboard environments
    }
  };

  const handleApply = () => {
    if (!validation.diff) return;
    onApplyDiff(validation.diff);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-command-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/45 dark:bg-black/75 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-slate-700 dark:text-zinc-300" />
            <h3
              id="ai-command-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              AI Command Drop Bridge (Zero API Key)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Command Drop"
            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-4 shrink-0">
          <button
            type="button"
            onClick={() => setTab('paste')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'paste'
                ? 'border-slate-900 dark:border-zinc-100 text-slate-900 dark:text-zinc-100'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
            }`}
          >
            Paste AI Commands (Diff Preview)
          </button>
          <button
            type="button"
            onClick={() => setTab('prompt')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'prompt'
                ? 'border-slate-900 dark:border-zinc-100 text-slate-900 dark:text-zinc-100'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
            }`}
          >
            Copy AI Prompt & Schema
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'prompt' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Prompt template type"
                  className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-950 p-1 rounded-lg border border-transparent dark:border-zinc-800"
                >
                  {(
                    [
                      ['goal_breakdown', 'Goal Breakdown'],
                      ['week_schedule', 'Week Schedule'],
                      ['holiday_import', 'Holiday Dates'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTemplateKind(key)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        templateKind === key
                          ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied Prompt
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="w-3.5 h-3.5" />
                      Copy Prompt
                    </>
                  )}
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-zinc-400">
                Paste this prompt into any external AI chat. It includes your active grey
                routine blocks and strict JSON schema so the response can be dropped back
                here safely.
              </p>

              <pre className="p-4 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-lg text-[11px] font-mono text-slate-800 dark:text-zinc-200 whitespace-pre-wrap overflow-x-auto leading-relaxed">
                {generatedPrompt}
              </pre>
            </>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="ai-json-textarea"
                    className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                  >
                    Paste JSON Output
                  </label>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Strict Zod + anti-prototype-pollution validated
                  </span>
                </div>
                <textarea
                  id="ai-json-textarea"
                  rows={8}
                  autoFocus
                  value={rawJson}
                  onChange={(e) => setRawJson(e.target.value)}
                  placeholder='{"summary": "Plan week", "goals": [...], "blocks": [...], "holidays": [...]}'
                  className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              {validation.error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-200 font-mono whitespace-pre-wrap"
                >
                  {validation.error}
                </div>
              )}

              {validation.diff && (
                <div
                  data-testid="ai-diff-preview"
                  className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      Diff Preview — {validation.diff.summary}
                    </h4>
                    <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                      +{validation.diff.totalOperations} items
                    </span>
                  </div>

                  <div className="space-y-2 text-xs text-slate-700 dark:text-zinc-300">
                    {validation.diff.goalsToAdd.length > 0 && (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-zinc-100 mb-1">
                          Goals to add ({validation.diff.goalsToAdd.length})
                        </div>
                        <ul className="space-y-0.5 pl-3">
                          {validation.diff.goalsToAdd.map((g) => (
                            <li key={g.id} className="truncate">
                              + {g.title} (due {g.targetDate})
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {validation.diff.tasksToAdd.length > 0 && (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-zinc-100 mb-1">
                          Nested sub-tasks to add ({validation.diff.tasksToAdd.length})
                        </div>
                        <ul className="space-y-0.5 pl-3 max-h-28 overflow-y-auto">
                          {validation.diff.tasksToAdd.map((t) => (
                            <li key={t.id} className="truncate">
                              + {t.title}
                              {t.estimatedMinutes != null && t.estimatedMinutes > 0
                                ? ` (${t.estimatedMinutes}m)`
                                : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {validation.diff.blocksToAdd.length > 0 && (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-zinc-100 mb-1">
                          Calendar blocks to schedule (
                          {validation.diff.blocksToAdd.length})
                        </div>
                        <ul className="space-y-0.5 pl-3 max-h-28 overflow-y-auto">
                          {validation.diff.blocksToAdd.map((b) => (
                            <li key={b.id} className="truncate font-mono text-[11px]">
                              + {b.date} · {b.title}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {validation.diff.holidaysToAdd.length > 0 && (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-zinc-100 mb-1">
                          Holiday exceptions ({validation.diff.holidaysToAdd.length})
                        </div>
                        <ul className="space-y-0.5 pl-3">
                          {validation.diff.holidaysToAdd.map((h) => (
                            <li key={h.id}>
                              + {h.label} ({h.startDate}
                              {h.endDate !== h.startDate ? ` to ${h.endDate}` : ''})
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {validation.diff.routinesToAdd.length > 0 && (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-zinc-100 mb-1">
                          Routines ({validation.diff.routinesToAdd.length})
                        </div>
                        <ul className="space-y-0.5 pl-3">
                          {validation.diff.routinesToAdd.map((r) => (
                            <li key={r.id}>+ {r.label}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {validation.diff.notesToAdd.length > 0 && (
                      <div>
                        <div className="font-medium text-slate-900 dark:text-zinc-100 mb-1">
                          Quick notes ({validation.diff.notesToAdd.length})
                        </div>
                        <ul className="space-y-0.5 pl-3">
                          {validation.diff.notesToAdd.map((n) => (
                            <li key={n.id}>+ {n.title || 'Untitled Note'}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between shrink-0 bg-slate-50/70 dark:bg-zinc-950">
          <span className="text-[11px] text-slate-500 dark:text-zinc-400">
            Applied atomically · Revert anytime with Undo (Ctrl+Z)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800 rounded-lg"
            >
              Close
            </button>
            {tab === 'paste' && (
              <button
                type="button"
                disabled={!validation.diff}
                onClick={handleApply}
                className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors ${
                  validation.diff
                    ? 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200'
                    : 'bg-slate-200 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500'
                }`}
              >
                Apply Atomically
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
