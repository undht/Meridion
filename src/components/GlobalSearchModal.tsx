import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckSquare, FolderTree, Search, StickyNote, X } from 'lucide-react';
import { formatMinutesToTime } from '../core/security';
import type { WorkspaceState, WorkspaceTab } from '../core/types';

interface SearchResultItem {
  id: string;
  kind: 'goal' | 'task' | 'block' | 'note';
  title: string;
  subtitle: string;
  targetTab: WorkspaceTab;
  targetDate?: string;
}

interface GlobalSearchModalProps {
  state: WorkspaceState;
  onClose: () => void;
  onNavigate: (tab: WorkspaceTab, dateKey?: string) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  state,
  onClose,
  onNavigate,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const goalMap = new Map(state.goals.map((g) => [g.id, g.title]));
    const items: SearchResultItem[] = [];

    for (const g of state.goals) {
      if (g.archived) continue;
      if (
        !q ||
        g.title.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q)
      ) {
        items.push({
          id: `goal:${g.id}`,
          kind: 'goal',
          title: g.title,
          subtitle: `Goal · Due ${g.targetDate}`,
          targetTab: 'goals',
        });
      }
    }

    for (const t of state.tasks) {
      if (!q || t.title.toLowerCase().includes(q)) {
        const scopeLabel = t.goalId
          ? goalMap.get(t.goalId) ?? 'Goal'
          : t.taskKind === 'routine'
          ? 'Routine Task'
          : 'Standalone';
        items.push({
          id: `task:${t.id}`,
          kind: 'task',
          title: t.title,
          subtitle: `Task · ${scopeLabel}${
            t.estimatedMinutes != null && t.estimatedMinutes > 0 ? ` · ${t.estimatedMinutes}m` : ''
          }`,
          targetTab: t.goalId ? 'goals' : 'tasks',
        });
      }
    }

    for (const b of state.blocks) {
      if (!q || b.title.toLowerCase().includes(q) || b.date.includes(q)) {
        items.push({
          id: `block:${b.id}`,
          kind: 'block',
          title: b.title,
          subtitle: `Calendar · ${b.date} ${formatMinutesToTime(b.startMinute)}–${formatMinutesToTime(b.endMinute)}`,
          targetTab: 'calendar',
          targetDate: b.date,
        });
      }
    }

    for (const n of state.notes) {
      if (
        !q ||
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q)
      ) {
        items.push({
          id: `note:${n.id}`,
          kind: 'note',
          title: n.title || 'Untitled Note',
          subtitle: `Note · ${n.content.slice(0, 72).replace(/\n/g, ' ')}`,
          targetTab: 'notes',
        });
      }
    }

    return items.slice(0, 30);
  }, [query, state]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      const chosen = results[activeIndex];
      onNavigate(chosen.targetTab, chosen.targetDate);
      onClose();
    }
  };

  const iconFor = (kind: SearchResultItem['kind']) => {
    if (kind === 'block') return <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />;
    if (kind === 'note') return <StickyNote className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />;
    if (kind === 'task') return <CheckSquare className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />;
    return <FolderTree className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global workspace search"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-start justify-center pt-[12vh] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-zinc-800">
          <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 shrink-0" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search goals, nested tasks, calendar blocks, and notes..."
            aria-label="Search workspace"
            className="flex-1 text-sm bg-transparent text-slate-900 dark:text-zinc-100 focus:outline-none placeholder:text-slate-400 dark:placeholder:text-zinc-500"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close global search"
            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-zinc-400">
              No matching goals, tasks, calendar blocks, or notes.
            </div>
          ) : (
            results.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.targetTab, item.targetDate);
                  onClose();
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors ${
                  idx === activeIndex
                    ? 'bg-slate-100 dark:bg-zinc-800'
                    : 'bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800/60'
                }`}
              >
                {iconFor(item.kind)}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                    {item.subtitle}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 dark:bg-zinc-950 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
          <span>Use ↑ ↓ and Enter to jump</span>
          <span className="font-mono">Esc to close</span>
        </div>
      </div>
    </div>
  );
};
