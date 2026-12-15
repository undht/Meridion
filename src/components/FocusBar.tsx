import React from 'react';
import { CheckCircle2, FastForward, Square } from 'lucide-react';
import { ACCENT_COLORS } from '../core/colors';
import type { ActiveFocusSession, CalendarBlock, Goal } from '../core/types';

interface FocusBarProps {
  session: ActiveFocusSession;
  block: CalendarBlock;
  goal: Goal | null;
  onSkipReset: () => void;
  onComplete: () => void;
  onRequestEndEarly: () => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const FocusBar: React.FC<FocusBarProps> = ({
  session,
  block,
  goal,
  onSkipReset,
  onComplete,
  onRequestEndEarly,
}) => {
  const plannedSeconds = Math.max(60, (block.endMinute - block.startMinute) * 60);
  const remainingSeconds = Math.max(0, plannedSeconds - session.elapsedSeconds);
  const accent = ACCENT_COLORS[block.color];

  // Breathing phase indicator during 3-minute focus reset (4s inhale / 4s exhale)
  const breathCycle = session.resetRemainingSeconds % 8;
  const breathPrompt = breathCycle >= 4 ? 'Inhale steadily' : 'Exhale slowly';

  return (
    <div
      data-testid="focus-execution-bar"
      className="bg-slate-900 dark:bg-[#18181b] text-white border-b border-slate-800 dark:border-zinc-800 px-5 py-2.5 shrink-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${accent.swatch}`} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-white truncate">
                {block.title}
              </span>
              {goal && (
                <span className="text-xs text-slate-400 truncate hidden sm:inline">
                  · {goal.title}
                </span>
              )}
            </div>
            {session.phase === 'reset' ? (
              <div className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-2">
                <span>Focus Reset Countdown</span>
                <span aria-hidden="true">·</span>
                <span className="text-blue-300">{breathPrompt}</span>
              </div>
            ) : (
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                Elapsed {formatClock(session.elapsedSeconds)} · Remaining{' '}
                {formatClock(remainingSeconds)}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {session.phase === 'reset' ? (
            <>
              {/* Calm breathing dot visual */}
              <div
                aria-hidden="true"
                className="w-6 h-6 rounded-full border border-blue-400/50 flex items-center justify-center"
              >
                <div
                  className="w-3 h-3 rounded-full bg-blue-400 transition-transform duration-1000"
                  style={{
                    transform: breathCycle >= 4 ? 'scale(1.25)' : 'scale(0.65)',
                  }}
                />
              </div>
              <span className="font-mono tabular-nums text-sm font-semibold text-blue-200 min-w-[48px] text-right">
                {formatClock(session.resetRemainingSeconds)}
              </span>
              <button
                type="button"
                onClick={onSkipReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                <FastForward className="w-3.5 h-3.5" />
                Start Now
              </button>
            </>
          ) : (
            <>
              <span className="font-mono tabular-nums text-base font-semibold text-white min-w-[56px] text-right">
                {formatClock(session.elapsedSeconds)}
              </span>
              <button
                type="button"
                onClick={onComplete}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Complete
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onRequestEndEarly}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-rose-700 text-slate-200 hover:text-white border border-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Square className="w-3 h-3 fill-current" />
            End Early
          </button>
        </div>
      </div>
    </div>
  );
};
