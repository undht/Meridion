import React from 'react';
import { Check } from 'lucide-react';

interface SafeMarkdownProps {
  content: string;
  onToggleChecklistLine?: (lineIndex: number) => void;
}

type InlineToken =
  | { kind: 'text'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'code'; value: string };

/**
 * Pure TypeScript inline Markdown tokenizer — ZERO HTML string parsing,
 * ZERO dangerouslySetInnerHTML, immune to XSS payloads.
 */
function tokenizeInline(line: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ kind: 'text', value: line.slice(lastIdx, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ kind: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ kind: 'code', value: raw.slice(1, -1) });
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < line.length) {
    tokens.push({ kind: 'text', value: line.slice(lastIdx) });
  }
  return tokens;
}

function renderInlineTokens(text: string): React.ReactNode {
  const tokens = tokenizeInline(text);
  return tokens.map((tok, i) => {
    if (tok.kind === 'bold') {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-zinc-100">
          {tok.value}
        </strong>
      );
    }
    if (tok.kind === 'code') {
      return (
        <code
          key={i}
          className="font-mono text-[11px] bg-slate-900/5 dark:bg-zinc-800 px-1 py-0.5 rounded text-slate-800 dark:text-zinc-200"
        >
          {tok.value}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok.value}</React.Fragment>;
  });
}

export function toggleChecklistLineInMarkdown(
  content: string,
  lineIndex: number
): string {
  const lines = content.split('\n');
  const line = lines[lineIndex];
  if (line === undefined) return content;

  if (/^\s*[-*]\s+\[\s\]\s*/.test(line)) {
    lines[lineIndex] = line.replace(/^(\s*[-*]\s+)\[\s\](\s*)/, '$1[x]$2');
  } else if (/^\s*[-*]\s+\[[xX]\]\s*/.test(line)) {
    lines[lineIndex] = line.replace(/^(\s*[-*]\s+)\[[xX]\](\s*)/, '$1[ ]$2');
  }
  return lines.join('\n');
}

export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({
  content,
  onToggleChecklistLine,
}) => {
  const lines = content.split('\n');

  return (
    <div className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300 leading-relaxed break-words">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }

        // Interactive checklist line: `- [ ] ...` or `- [x] ...`
        const checkMatch = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
        if (checkMatch) {
          const checked = checkMatch[1].toLowerCase() === 'x';
          const text = checkMatch[2];
          return (
            <div key={idx} className="flex items-start gap-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                aria-label={`Toggle checklist item: ${text}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleChecklistLine?.(idx);
                }}
                className={`mt-0.5 w-3.5 h-3.5 rounded-xs border flex items-center justify-center shrink-0 transition-colors ${
                  checked
                    ? 'bg-slate-800 dark:bg-zinc-200 border-slate-800 dark:border-zinc-200 text-white dark:text-zinc-900'
                    : 'bg-white dark:bg-zinc-900 border-slate-400 dark:border-zinc-600 hover:border-slate-700 dark:hover:border-zinc-400'
                }`}
              >
                {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
              </button>
              <span className={checked ? 'line-through text-slate-400 dark:text-zinc-500' : 'text-slate-800 dark:text-zinc-200'}>
                {renderInlineTokens(text)}
              </span>
            </div>
          );
        }

        // Bullet item: `- ...` or `* ...`
        const bulletMatch = /^\s*[-*]\s+(.*)$/.exec(line);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-1.5 w-1 h-1 rounded-full bg-slate-500 dark:bg-zinc-400 shrink-0"
              />
              <span>{renderInlineTokens(bulletMatch[1])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineTokens(line)}</p>;
      })}
    </div>
  );
};
