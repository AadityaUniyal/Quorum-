import React from 'react';
import { clsx } from 'clsx';

/** Workspace surfaces, matching the Overview page. Shared by the Accuracy and Web sources pages. */

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-[#0a0a0a] p-4">
      <dt className="text-[12px] text-zinc-500">{label}</dt>
      <dd className={clsx('tabular mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.02em]', tone ?? 'text-white')}>{value}</dd>
      {hint && <dd className="mt-2 text-[12px] leading-snug text-zinc-500">{hint}</dd>}
    </div>
  );
}

export function Panel({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx('rounded-xl border border-white/[0.06] bg-[#0a0a0a]', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
        <h2 className="text-[13px] font-medium text-zinc-200">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A plain horizontal bar for a percentage. Static: no animation. */
export function Meter({ value, label, tone = 'bg-[#2997ff]' }: { value: number; label: string; tone?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label={label}>
      <div className={clsx('h-full rounded-full', tone)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Tabs<K extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: K;
  onChange: (k: K) => void;
  items: readonly { key: K; label: string }[];
  label: string;
}) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = items[(i + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length];
    onChange(next.key);
    const list = e.currentTarget.parentElement;
    list?.querySelector<HTMLButtonElement>(`[data-tab="${next.key}"]`)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1">
      {items.map((t, i) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          id={`tab-${t.key}`}
          data-tab={t.key}
          aria-selected={value === t.key}
          aria-controls={`panel-${t.key}`}
          tabIndex={value === t.key ? 0 : -1}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={clsx(
            'h-8 rounded-md px-3 text-[13px] transition-colors',
            value === t.key ? 'bg-white/[0.09] text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
