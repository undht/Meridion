import React, { useState } from 'react';
import { ImagePlus, Trash2, X } from 'lucide-react';
import { ACCENT_COLORS, ACCENT_COLOR_LIST } from '../core/colors';
import { sanitizeUploadedImage } from '../core/imageSanitizer';
import { deleteMediaBlob, saveMediaBlob } from '../core/indexedDb';
import { generateId } from '../core/security';
import type { AccentColor, PersonalizationConfig } from '../core/types';

interface PersonalizationPanelProps {
  config: PersonalizationConfig;
  coverPreviewUrl: string | null;
  onUpdateConfig: (next: PersonalizationConfig) => void;
  onCoverBlobChanged: (blob: Blob | null) => void;
  onClose: () => void;
}

export const PersonalizationPanel: React.FC<PersonalizationPanelProps> = ({
  config,
  coverPreviewUrl,
  onUpdateConfig,
  onCoverBlobChanged,
  onClose,
}) => {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setError(null);
    try {
      const sanitizedWebp = await sanitizeUploadedImage(file);
      const oldId = config.coverImageId;
      const newId = generateId('img');
      await saveMediaBlob(newId, sanitizedWebp);
      if (oldId) {
        await deleteMediaBlob(oldId);
      }
      onCoverBlobChanged(sanitizedWebp);
      onUpdateConfig({
        ...config,
        coverImageId: newId,
        showCoverBanner: true,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to sanitize uploaded image.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = async () => {
    if (config.coverImageId) {
      await deleteMediaBlob(config.coverImageId);
    }
    onCoverBlobChanged(null);
    onUpdateConfig({
      ...config,
      coverImageId: null,
      showCoverBanner: false,
    });
  };

  return (
    <div
      data-testid="customize-workspace-panel"
      className="bg-slate-50 dark:bg-[#18181b] border-b border-slate-200 dark:border-zinc-800 px-6 py-4 shrink-0"
    >
      <div className="max-w-5xl flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Customize Workspace (Guardrailed Mode)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
              Changes stay strictly local in IndexedDB. Uploaded images verify magic bytes
              and re-encode to EXIF-free WebP via offscreen canvas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Customize Workspace mode"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg"
          >
            <X className="w-3.5 h-3.5" />
            Done Customizing
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3 py-2"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
          {/* North-Star Motto */}
          <div>
            <label
              htmlFor="personal-motto-input"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
            >
              North-Star Motto / Affirmation
            </label>
            <input
              id="personal-motto-input"
              type="text"
              maxLength={200}
              value={config.motto}
              onChange={(e) =>
                onUpdateConfig({ ...config, motto: e.target.value })
              }
              placeholder="Write a calm north-star reminder..."
              className="w-full px-3 py-1.5 text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-300 dark:border-zinc-700 rounded-lg"
            />
          </div>

          {/* Primary Accent */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
              Workspace Accent
            </span>
            <div className="flex items-center gap-2">
              {ACCENT_COLOR_LIST.map((c: AccentColor) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdateConfig({ ...config, accentColor: c })}
                  aria-label={`Set workspace accent ${ACCENT_COLORS[c].label}`}
                  className={`w-6 h-6 rounded-md ${ACCENT_COLORS[c].swatch} ${
                    config.accentColor === c
                      ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-zinc-100 dark:ring-offset-zinc-900'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Cover / Mood Image */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
              Local Cover Image (PNG / JPEG / WebP, max 5 MB)
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{uploading ? 'Sanitizing...' : 'Upload Cover'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageUpload}
                  disabled={uploading}
                  className="sr-only"
                />
              </label>

              {coverPreviewUrl && (
                <>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.showCoverBanner}
                      onChange={(e) =>
                        onUpdateConfig({
                          ...config,
                          showCoverBanner: e.target.checked,
                        })
                      }
                    />
                    Show banner
                  </label>
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    aria-label="Remove cover image"
                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
