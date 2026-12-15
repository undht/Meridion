import type { AccentColor, NoteColor } from './types';

export interface AccentColorStyle {
  label: string;
  swatch: string;
  blockBg: string;
  blockBorder: string;
  blockText: string;
  blockSubtext: string;
  ghostBorder: string;
  progressFill: string;
  buttonBg: string;
  buttonHover: string;
  softBg: string;
  softText: string;
}

export const ACCENT_COLORS: Record<AccentColor, AccentColorStyle> = {
  blue: {
    label: 'Cobalt',
    swatch: 'bg-blue-600',
    blockBg: 'bg-blue-600',
    blockBorder: 'border-blue-700',
    blockText: 'text-white',
    blockSubtext: 'text-blue-100',
    ghostBorder: 'border-blue-500/70',
    progressFill: 'bg-blue-600',
    buttonBg: 'bg-blue-600',
    buttonHover: 'hover:bg-blue-700',
    softBg: 'bg-blue-50',
    softText: 'text-blue-800',
  },
  emerald: {
    label: 'Forest',
    swatch: 'bg-emerald-600',
    blockBg: 'bg-emerald-600',
    blockBorder: 'border-emerald-700',
    blockText: 'text-white',
    blockSubtext: 'text-emerald-100',
    ghostBorder: 'border-emerald-500/70',
    progressFill: 'bg-emerald-600',
    buttonBg: 'bg-emerald-600',
    buttonHover: 'hover:bg-emerald-700',
    softBg: 'bg-emerald-50',
    softText: 'text-emerald-800',
  },
  amber: {
    label: 'Ochre',
    swatch: 'bg-amber-600',
    blockBg: 'bg-amber-600',
    blockBorder: 'border-amber-700',
    blockText: 'text-white',
    blockSubtext: 'text-amber-100',
    ghostBorder: 'border-amber-500/70',
    progressFill: 'bg-amber-600',
    buttonBg: 'bg-amber-600',
    buttonHover: 'hover:bg-amber-700',
    softBg: 'bg-amber-50',
    softText: 'text-amber-900',
  },
  violet: {
    label: 'Indigo',
    swatch: 'bg-violet-600',
    blockBg: 'bg-violet-600',
    blockBorder: 'border-violet-700',
    blockText: 'text-white',
    blockSubtext: 'text-violet-100',
    ghostBorder: 'border-violet-500/70',
    progressFill: 'bg-violet-600',
    buttonBg: 'bg-violet-600',
    buttonHover: 'hover:bg-violet-700',
    softBg: 'bg-violet-50',
    softText: 'text-violet-800',
  },
  rose: {
    label: 'Crimson',
    swatch: 'bg-rose-600',
    blockBg: 'bg-rose-600',
    blockBorder: 'border-rose-700',
    blockText: 'text-white',
    blockSubtext: 'text-rose-100',
    ghostBorder: 'border-rose-500/70',
    progressFill: 'bg-rose-600',
    buttonBg: 'bg-rose-600',
    buttonHover: 'hover:bg-rose-700',
    softBg: 'bg-rose-50',
    softText: 'text-rose-800',
  },
  teal: {
    label: 'Teal',
    swatch: 'bg-teal-600',
    blockBg: 'bg-teal-600',
    blockBorder: 'border-teal-700',
    blockText: 'text-white',
    blockSubtext: 'text-teal-100',
    ghostBorder: 'border-teal-500/70',
    progressFill: 'bg-teal-600',
    buttonBg: 'bg-teal-600',
    buttonHover: 'hover:bg-teal-700',
    softBg: 'bg-teal-50',
    softText: 'text-teal-800',
  },
};

export const NOTE_COLORS: Record<
  NoteColor,
  { label: string; cardBg: string; cardBorder: string; swatch: string }
> = {
  white: {
    label: 'Paper',
    cardBg: 'bg-white dark:bg-zinc-900',
    cardBorder: 'border-slate-200 dark:border-zinc-800',
    swatch: 'bg-white dark:bg-zinc-800 border border-slate-300 dark:border-zinc-600',
  },
  slate: {
    label: 'Mist',
    cardBg: 'bg-slate-50 dark:bg-zinc-800/80',
    cardBorder: 'border-slate-200 dark:border-zinc-700',
    swatch: 'bg-slate-200 dark:bg-zinc-600',
  },
  amber: {
    label: 'Sand',
    cardBg: 'bg-amber-50/70 dark:bg-amber-950/35',
    cardBorder: 'border-amber-200/80 dark:border-amber-900/60',
    swatch: 'bg-amber-200 dark:bg-amber-700',
  },
  emerald: {
    label: 'Sage',
    cardBg: 'bg-emerald-50/60 dark:bg-emerald-950/35',
    cardBorder: 'border-emerald-200/80 dark:border-emerald-900/60',
    swatch: 'bg-emerald-200 dark:bg-emerald-700',
  },
  sky: {
    label: 'Ice',
    cardBg: 'bg-sky-50/70 dark:bg-sky-950/35',
    cardBorder: 'border-sky-200/80 dark:border-sky-900/60',
    swatch: 'bg-sky-200 dark:bg-sky-700',
  },
  rose: {
    label: 'Blush',
    cardBg: 'bg-rose-50/60 dark:bg-rose-950/35',
    cardBorder: 'border-rose-200/80 dark:border-rose-900/60',
    swatch: 'bg-rose-200 dark:bg-rose-700',
  },
};

export const ACCENT_COLOR_LIST: AccentColor[] = [
  'blue',
  'emerald',
  'amber',
  'violet',
  'rose',
  'teal',
];

export const NOTE_COLOR_LIST: NoteColor[] = [
  'white',
  'slate',
  'amber',
  'emerald',
  'sky',
  'rose',
];
