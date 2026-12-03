import React from 'react';
import clsx from 'clsx';
import { LINES, RULES } from './invoice';

const TONE = { ink: '#1d1d1f', soft: '#5b5b60', faint: '#6e6e73' } as const;

/**
 * The paper itself. Purely presentational and aria-hidden: the surrounding section describes in text
 * what the picture shows. `override` swaps a line's text (used to show a tampered total).
 */
export function InvoicePaper({
  className,
  override,
  children,
}: {
  className?: string;
  override?: Partial<Record<string, { text: string; color?: string }>>;
  children?: React.ReactNode;
}) {
  return (
    <div
      aria-hidden
      className={clsx(
        'paper relative aspect-[3/4] w-full overflow-hidden rounded-[1.4cqw] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9),0_0_0_1px_rgba(0,0,0,0.06)]',
        className,
      )}
    >
      {RULES.map((y) => (
        <div key={y} className="absolute left-[6%] right-[6%] h-px bg-black/10" style={{ top: `${y}%` }} />
      ))}
      {LINES.map((l) => {
        const o = override?.[l.id];
        return (
          <div
            key={l.id}
            className={clsx('absolute whitespace-nowrap leading-none', l.mono && 'font-mono tabular')}
            style={{
              left: `${l.x}%`,
              top: `${l.y}%`,
              width: `${l.w}%`,
              fontSize: `${l.size}cqw`,
              fontWeight: l.weight ?? 400,
              textAlign: l.align ?? 'left',
              letterSpacing: l.tracking ? '0.12em' : undefined,
              color: o?.color ?? TONE[l.tone ?? 'ink'],
              transition: 'color 300ms ease',
            }}
          >
            {o?.text ?? l.text}
          </div>
        );
      })}
      {children}
    </div>
  );
}
