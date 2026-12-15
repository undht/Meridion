import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  List,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { NOTE_COLORS, NOTE_COLOR_LIST } from '../core/colors';
import { generateId } from '../core/security';
import type { NoteColor, QuickNote } from '../core/types';
import { SafeMarkdown, toggleChecklistLineInMarkdown } from './SafeMarkdown';

interface NotesViewProps {
  notes: QuickNote[];
  onAddNote: (note: QuickNote) => void;
  onUpdateNote: (note: QuickNote) => void;
  onDeleteNote: (noteId: string) => void;
}

export const NotesView: React.FC<NotesViewProps> = ({
  notes,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [search, setSearch] = useState('');
  const [colorFilter, setColorFilter] = useState<NoteColor | 'all'>('all');
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [color, setColor] = useState<NoteColor>('white');
  const [pinned, setPinned] = useState(false);
  const [editingNote, setEditingNote] = useState<QuickNote | null>(null);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (colorFilter !== 'all' && n.color !== colorFilter) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
      );
    });
  }, [notes, search, colorFilter]);

  const pinnedNotes = useMemo(
    () => filteredNotes.filter((n) => n.pinned),
    [filteredNotes]
  );
  const otherNotes = useMemo(
    () => filteredNotes.filter((n) => !n.pinned),
    [filteredNotes]
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !content.trim()) return;
    onAddNote({
      id: generateId('note'),
      title: title.trim() || 'Untitled Note',
      content: content.trim(),
      color,
      pinned,
      updatedAt: new Date().toISOString(),
    });
    setTitle('');
    setContent('');
    setColor('white');
    setPinned(false);
    setComposerOpen(false);
  };

  const appendTemplateLine = (prefix: string) => {
    setContent((prev) => (prev ? `${prev}\n${prefix}` : prefix));
  };

  const renderCard = (note: QuickNote) => {
    const palette = NOTE_COLORS[note.color];
    return (
      <article
        key={note.id}
        className={`break-inside-avoid mb-4 rounded-xl border ${palette.cardBg} ${palette.cardBorder} p-4 transition-colors hover:border-slate-300 dark:hover:border-zinc-600 group`}
      >
        <div className="flex items-start justify-between gap-2 mb-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 leading-snug">
            {note.title || 'Untitled Note'}
          </h3>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                onUpdateNote({
                  ...note,
                  pinned: !note.pinned,
                  updatedAt: new Date().toISOString(),
                })
              }
              aria-label={note.pinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
              className={`p-1 rounded transition-colors ${
                note.pinned
                  ? 'text-slate-900 dark:text-zinc-100 bg-slate-900/10 dark:bg-white/15'
                  : 'text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditingNote(note)}
              aria-label={`Edit ${note.title}`}
              className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-800 dark:hover:text-zinc-200 rounded"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteNote(note.id)}
              aria-label={`Delete ${note.title}`}
              className="p-1 text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <SafeMarkdown
          content={note.content}
          onToggleChecklistLine={(lineIndex) => {
            const updatedContent = toggleChecklistLineInMarkdown(
              note.content,
              lineIndex
            );
            onUpdateNote({
              ...note,
              content: updatedContent,
              updatedAt: new Date().toISOString(),
            });
          }}
        />
      </article>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-50/50 dark:bg-[#121214]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#18181b] shrink-0">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">Quick Notes</h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Fast Markdown bullets and interactive checklists ·{' '}
            <span className="font-mono tabular-nums">{notes.length}</span> saved locally
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter notes..."
              aria-label="Filter notes"
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-700 rounded-lg w-48 focus:outline-none focus:bg-white dark:focus:bg-zinc-950 focus:border-blue-600"
            />
          </div>

          <div
            role="group"
            aria-label="Filter notes by color"
            className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-900 p-1 rounded-lg border border-transparent dark:border-zinc-800"
          >
            <button
              type="button"
              onClick={() => setColorFilter('all')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                colorFilter === 'all'
                  ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              All
            </button>
            {NOTE_COLOR_LIST.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColorFilter(c)}
                aria-label={`Filter ${NOTE_COLORS[c].label} notes`}
                className={`w-4 h-4 rounded-sm ${NOTE_COLORS[c].swatch} ${
                  colorFilter === c ? 'ring-2 ring-slate-900 dark:ring-zinc-100' : 'opacity-80'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Note
          </button>
        </div>
      </div>

      {/* Main Scrollable Masonry Canvas */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
        {/* Fast Keep-style Composer */}
        <div className="max-w-2xl mx-auto">
          {!composerOpen ? (
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="w-full text-left px-4 py-3 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 rounded-xl text-sm text-slate-500 dark:text-zinc-400 transition-colors"
            >
              Capture a quick note, bullet list, or checklist...
            </button>
          ) : (
            <form
              onSubmit={handleCreate}
              className={`rounded-xl border ${NOTE_COLORS[color].cardBg} ${NOTE_COLORS[color].cardBorder} p-4 shadow-xs space-y-3`}
            >
              <input
                type="text"
                autoFocus
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Note title"
                aria-label="Note title"
                className="w-full text-sm font-semibold text-slate-900 dark:text-zinc-100 bg-transparent focus:outline-none placeholder:text-slate-400 dark:placeholder:text-zinc-500"
              />
              <textarea
                rows={4}
                maxLength={10000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Use '- ' for bullets or '- [ ] ' for interactive checkboxes..."
                aria-label="Note body"
                className="w-full text-xs text-slate-700 dark:text-zinc-200 bg-transparent focus:outline-none resize-y placeholder:text-slate-400 dark:placeholder:text-zinc-500 font-sans leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-zinc-700/80">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => appendTemplateLine('- [ ] ')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-900/5 dark:hover:bg-white/10 rounded"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    Checklist
                  </button>
                  <button
                    type="button"
                    onClick={() => appendTemplateLine('- ')}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-900/5 dark:hover:bg-white/10 rounded"
                  >
                    <List className="w-3.5 h-3.5" />
                    Bullet
                  </button>

                  <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">
                    |
                  </span>

                  <div className="flex items-center gap-1">
                    {NOTE_COLOR_LIST.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColor(c)}
                        aria-label={`Color ${NOTE_COLORS[c].label}`}
                        className={`w-4 h-4 rounded-sm ${NOTE_COLORS[c].swatch} ${
                          color === c ? 'ring-2 ring-slate-900 dark:ring-zinc-100' : ''
                        }`}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPinned((p) => !p)}
                    aria-pressed={pinned}
                    aria-label="Pin note to top"
                    className={`p-1 rounded ${
                      pinned
                        ? 'text-slate-900 dark:text-zinc-100 bg-slate-900/10 dark:bg-white/15'
                        : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setComposerOpen(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
                  >
                    Save Note
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Pinned Masonry Section */}
        {pinnedNotes.length > 0 && (
          <section aria-label="Pinned notes">
            <h3 className="text-xs font-medium text-slate-500 dark:text-zinc-400 mb-3">Pinned</h3>
            <div className="columns-1 sm:columns-2 lg:columns-3 gap-4">
              {pinnedNotes.map(renderCard)}
            </div>
          </section>
        )}

        {/* Other Notes Masonry Section */}
        {otherNotes.length > 0 && (
          <section aria-label="All notes">
            {pinnedNotes.length > 0 && (
              <h3 className="text-xs font-medium text-slate-500 dark:text-zinc-400 mb-3">Notes</h3>
            )}
            <div className="columns-1 sm:columns-2 lg:columns-3 gap-4">
              {otherNotes.map(renderCard)}
            </div>
          </section>
        )}

        {filteredNotes.length === 0 && (
          <div className="text-center py-12 text-xs text-slate-500 dark:text-zinc-400">
            No notes match the current filter.
          </div>
        )}
      </div>

      {/* Edit Note Modal */}
      {editingNote && (
        <EditNoteModal
          note={editingNote}
          onClose={() => setEditingNote(null)}
          onSave={(updated) => {
            onUpdateNote(updated);
            setEditingNote(null);
          }}
        />
      )}
    </div>
  );
};

interface EditNoteModalProps {
  note: QuickNote;
  onClose: () => void;
  onSave: (note: QuickNote) => void;
}

const EditNoteModal: React.FC<EditNoteModalProps> = ({
  note,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [color, setColor] = useState<NoteColor>(note.color);
  const [pinned, setPinned] = useState(note.pinned);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...note,
      title: title.trim() || 'Untitled Note',
      content,
      color,
      pinned,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-note-title"
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800">
          <h3 id="edit-note-title" className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Edit Note
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close note editor"
            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <input
            type="text"
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Edit note title"
            className="w-full px-3 py-2 text-sm font-semibold bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
          />

          <textarea
            rows={7}
            maxLength={10000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            aria-label="Edit note content"
            className="w-full px-3 py-2 text-xs font-mono leading-relaxed bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700 rounded-lg focus:outline-none focus:border-blue-600"
          />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {NOTE_COLOR_LIST.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Set color ${NOTE_COLORS[c].label}`}
                  className={`w-5 h-5 rounded-sm ${NOTE_COLORS[c].swatch} ${
                    color === c ? 'ring-2 ring-slate-900 dark:ring-zinc-100' : ''
                  }`}
                />
              ))}
            </div>

            <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              Pinned to top
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 rounded-lg"
            >
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
