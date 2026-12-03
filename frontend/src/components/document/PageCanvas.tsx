'use client';

import React, { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import type { ExtractedField } from '@/lib/api';
import { fieldLabel, fieldState } from './fields';

const BOX_TONE = {
  accepted: 'border-[#30d158]/70 bg-[#30d158]/[0.08]',
  check: 'border-[#ff9f0a]/80 bg-[#ff9f0a]/[0.10]',
  flagged: 'border-[#ff453a] bg-[#ff453a]/[0.12]',
  corrected: 'border-[#64d2ff]/80 bg-[#64d2ff]/[0.10]',
  missing: 'border-transparent',
} as const;

/**
 * The original page with a box around every value Quorum read from it. Boxes are page fractions, so they
 * stay on the text at any width. Falls back to the extracted text when the original is not available.
 */
export function PageCanvas({
  documentId,
  fields,
  selected,
  onSelect,
  fallbackText,
}: {
  documentId: string;
  fields: ExtractedField[];
  selected: string | null;
  onSelect: (key: string) => void;
  fallbackText?: string | null;
}) {
  const lastFieldPage = Math.max(1, ...fields.map((f) => f.page_number ?? 1));
  const [pages, setPages] = useState<number[]>(() => Array.from({ length: lastFieldPage }, (_, i) => i + 1));
  const [probe, setProbe] = useState<number | null>(lastFieldPage + 1);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setPages(Array.from({ length: lastFieldPage }, (_, i) => i + 1));
    setProbe(lastFieldPage + 1);
    setFailed(false);
  }, [documentId, lastFieldPage]);

  // Scroll the selected field's box into view.
  useEffect(() => {
    if (!selected) return;
    document.getElementById(`box-${selected}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [selected]);

  if (failed) {
    return (
      <div className="rounded-lg border border-white/[0.06] bg-[#0a0a0a] p-5">
        <p className="mb-3 text-[12px] text-zinc-500">The original file is not available, so here is the text Quorum read from it.</p>
        <pre className="whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-zinc-300">{fallbackText || 'No text.'}</pre>
      </div>
    );
  }

  const src = (n: number) => `/api/documents/${documentId}/pages/${n}`;

  return (
    <div className="space-y-4">
      {pages.map((n) => (
        <div key={n} className="relative overflow-hidden rounded-md bg-white shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]">
          <img
            src={src(n)}
            alt={`Page ${n} of the original document`}
            className="block w-full select-none"
            draggable={false}
            onError={() => n === 1 && setFailed(true)}
          />
          {fields
            .filter((f) => f.bounding_box && (f.page_number ?? 1) === n)
            .map((f) => {
              const [x0, y0, x1, y1] = f.bounding_box as number[];
              const state = fieldState(f);
              const on = selected === f.field_key;
              return (
                <button
                  key={f.field_key}
                  id={`box-${f.field_key}`}
                  type="button"
                  onClick={() => onSelect(f.field_key)}
                  // A pointer shortcut sized to the printed text. Keyboard and screen-reader users get the same
                  // action from the full-size row in the Fields list (WCAG 2.5.8 "equivalent"), without duplicates.
                  tabIndex={-1}
                  aria-hidden="true"
                  className={clsx(
                    'absolute rounded-[3px] border-[1.5px] transition-[box-shadow,opacity] duration-150',
                    BOX_TONE[state],
                    on ? 'z-10 shadow-[0_0_0_4px_rgba(41,151,255,0.45)]' : selected ? 'opacity-50 hover:opacity-100' : '',
                  )}
                  style={{
                    left: `calc(${x0 * 100}% - 3px)`,
                    top: `calc(${y0 * 100}% - 2px)`,
                    width: `calc(${(x1 - x0) * 100}% + 6px)`,
                    height: `calc(${(y1 - y0) * 100}% + 4px)`,
                  }}
                >
                  {on && (
                    // values on the right half (amounts, dates) get their label to the left, where the page is
                    // usually blank, so it never covers the figures above or below
                    <span
                      className={clsx(
                        'absolute whitespace-nowrap rounded bg-[#0071e3] px-1.5 py-0.5 text-[11px] font-medium text-white',
                        x0 > 0.5 ? 'right-full top-1/2 mr-2 -translate-y-1/2' : '-top-6 left-0',
                      )}
                    >
                      {fieldLabel(f.field_key)}
                    </span>
                  )}
                </button>
              );
            })}
        </div>
      ))}
      {probe !== null && probe <= 30 && (
        <img
          key={`probe-${probe}`}
          src={src(probe)}
          alt=""
          className="hidden"
          onLoad={() => {
            setPages((p) => (p.includes(probe) ? p : [...p, probe]));
            setProbe(probe + 1);
          }}
          onError={() => setProbe(null)}
        />
      )}
    </div>
  );
}
