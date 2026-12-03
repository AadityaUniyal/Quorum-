'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ArrowRight, Download, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { fieldLabel } from '@/components/document/fields';
import { VolumeChart, amount, type VolumeMetric } from '@/components/analytics/VolumeChart';
import { ago } from '@/lib/time';

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

/** Shape of /api/analytics/reconciliation-variances (the client types it as any). Only the field counts are used. */
interface FieldChecks {
  total_line_items: number;
  flagged_variances: number;
}

interface Vendor {
  vendor_name: string;
  invoice_count: number;
  /** counted invoices whose total is not confirmed yet, so not in total_spend */
  without_total?: number;
  total_spend: number;
  avg_invoice_value: number;
  /** ISO code read from the invoices; one row per vendor and currency, so amounts are never mixed */
  currency?: string | null;
}

function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-[#0a0a0a] p-4">
      <dt className="text-[12px] text-zinc-500">{label}</dt>
      <dd className={clsx('tabular mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.02em]', tone ?? 'text-white')}>{value}</dd>
      {hint && <dd className="mt-2 text-[12px] text-zinc-500">{hint}</dd>}
    </div>
  );
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
      <div className="flex min-h-[45px] flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <h2 className="text-[13px] font-medium text-zinc-200">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Tabs<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="tab"
          aria-selected={value === o.key}
          onClick={() => onChange(o.key)}
          className={clsx(
            'h-7 rounded-md px-2.5 text-[12px] transition-colors',
            value === o.key ? 'bg-white/[0.09] text-white' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex justify-center py-12">
      <Loader2 className="h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />
    </div>
  );
}

function categoryName(c: string) {
  const s = (c || 'unknown').replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "Document 'x.pdf' has flagged field 'tax' with value '12.00'." → parts, falling back to the raw message. */
function parseFlag(title: string, message: string) {
  const key = title.split(': ').slice(1).join(': ') || null;
  const m = message.match(/^Document '(.+)' has flagged field '.+?' with value '(.*)'\.?$/);
  return { key, filename: m?.[1] ?? null, value: m?.[2] ?? null };
}

function vendorCsv(rows: Vendor[]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['vendor', 'currency', 'invoices', 'total_as_read', 'average_as_read'];
  const body = rows.map((v) =>
    [v.vendor_name, v.currency ?? '', v.invoice_count, v.total_spend.toFixed(2), v.avg_invoice_value.toFixed(2)].map(esc).join(','),
  );
  return [head.join(','), ...body].join('\n');
}

export default function AnalyticsPage() {
  const [days, setDays] = useState<Range>(30);
  const [metric, setMetric] = useState<VolumeMetric>('count');

  const { data: kpis, isLoading } = useQuery({ queryKey: ['kpis'], queryFn: api.getKpis, refetchInterval: 15000 });
  const { data: charts } = useQuery({ queryKey: ['charts'], queryFn: api.getCharts, refetchInterval: 30000 });
  const volume = useQuery({ queryKey: ['volume-trends', days], queryFn: () => api.getVolumeTrends(days), refetchInterval: 30000 });
  const vendors = useQuery({ queryKey: ['spend-by-vendor', days], queryFn: () => api.getSpendByVendor(days), refetchInterval: 30000 });
  const { data: checks } = useQuery<FieldChecks>({
    queryKey: ['reconciliation-variances'],
    queryFn: api.getReconciliationVariances,
    refetchInterval: 30000,
  });
  const { data: alerts = [] } = useQuery({ queryKey: ['analytics-alerts'], queryFn: api.getSpendAlerts, refetchInterval: 30000 });

  const points = useMemo(() => volume.data ?? [], [volume.data]);
  const summary = useMemo(() => {
    const docs = points.reduce((s, p) => s + p.count, 0);
    const spend = points.reduce((s, p) => s + p.spend, 0);
    const peak = points.reduce<(typeof points)[number] | null>((best, p) => (!best || p.count > best.count ? p : best), null);
    return { docs, spend, peak };
  }, [points]);

  const failed = alerts.filter((a) => a.type === 'PRICE_VARIANCE').slice(0, 6);
  const vendorRows: Vendor[] = vendors.data ?? [];
  // Bars compare vendors within one currency only: a GBP total is not "bigger" than a USD one.
  const topSpendIn = (code?: string | null) =>
    Math.max(1, ...vendorRows.filter((v) => (v.currency ?? '') === (code ?? '')).map((v) => v.total_spend));
  const categories = [...(charts?.category_distribution ?? [])].sort((a, b) => b.count - a.count);
  const topCategory = Math.max(1, ...categories.map((c) => c.count));

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" aria-label="Loading" />
      </div>
    );
  }

  const total = kpis?.total_documents ?? 0;

  if (total === 0) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="rounded-xl border border-white/[0.06] bg-[#0a0a0a] px-6 py-16 text-center">
          <p className="text-[14px] text-zinc-300">Nothing to chart yet.</p>
          <p className="mt-1 text-[13px] text-zinc-500">
            Volume, spend by vendor and check results appear here once documents have been read.
          </p>
          <Link href="/documents" className="mt-4 inline-flex items-center gap-1 text-[13px] text-[#2997ff] hover:underline">
            Go to documents <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  const proven = Math.round(kpis?.auto_verified_rate ?? 0);
  const flaggedRate = checks && checks.total_line_items > 0 ? (checks.flagged_variances / checks.total_line_items) * 100 : 0;

  const chartLabel =
    metric === 'count'
      ? `Documents uploaded per day over the last ${days} days: ${summary.docs} in total${
          summary.peak && summary.peak.count > 0 ? `, busiest day ${summary.peak.date} with ${summary.peak.count}` : ''
        }.`
      : `Sum of invoice totals per day over the last ${days} days: ${amount(summary.spend)} in total, currencies not converted.`;

  const exportVendors = () => {
    const url = URL.createObjectURL(new Blob([vendorCsv(vendorRows)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `quorum-spend-by-vendor-${days}d.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Documents" value={total} hint={`${kpis?.processed_documents ?? 0} finished`} />
        <Stat label="Proven without a person" value={`${proven}%`} hint={`${kpis?.auto_verified_documents ?? 0} finished with no review or edit`} tone="text-[#30d158]" />
        <Stat
          label="Waiting for review"
          value={kpis?.pending_review ?? 0}
          hint={kpis?.pending_review ? 'in the review queue' : 'nothing to do'}
          tone={kpis?.pending_review ? 'text-[#ffb340]' : 'text-white'}
        />
        <Stat
          label="Failed to read"
          value={kpis?.failed_documents ?? 0}
          hint="unreadable or unsupported files"
          tone={kpis?.failed_documents ? 'text-[#ff6961]' : 'text-white'}
        />
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-zinc-500">Volume and spend below cover documents uploaded in the last {days} days.</p>
        <Tabs label="Time range" options={RANGES.map((r) => ({ key: r, label: `${r} days` }))} value={days} onChange={setDays} />
      </div>

      <Panel
        title={metric === 'count' ? 'Documents per day' : 'Invoice totals per day'}
        action={
          <Tabs
            label="Measure"
            options={[
              { key: 'count' as VolumeMetric, label: 'Documents' },
              { key: 'spend' as VolumeMetric, label: 'Invoice totals' },
            ]}
            value={metric}
            onChange={setMetric}
          />
        }
      >
        {volume.isLoading ? (
          <Spinner />
        ) : volume.isError ? (
          <p className="px-4 py-6 text-[13px] text-zinc-500">Could not load volume for this range.</p>
        ) : summary.docs === 0 ? (
          <p className="px-4 py-6 text-[13px] text-zinc-500">No documents were uploaded in the last {days} days.</p>
        ) : (
          <div className="px-4 pb-3 pt-4">
            <VolumeChart data={points} metric={metric} label={chartLabel} />
            <p className="mt-2 text-[12px] text-zinc-500">
              {metric === 'count' ? (
                <>
                  <span className="tabular text-zinc-300">{summary.docs}</span> document{summary.docs === 1 ? '' : 's'} uploaded
                  {summary.peak && summary.peak.count > 0 && (
                    <>
                      {' '}
                      · busiest day {summary.peak.date} with <span className="tabular text-zinc-300">{summary.peak.count}</span>
                    </>
                  )}
                </>
              ) : (
                <>
                  <span className="tabular text-zinc-300">{amount(summary.spend)}</span> in invoice totals as read. Currencies are
                  not converted, so mixed-currency totals are indicative only.
                </>
              )}
            </p>
          </div>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel
          title="Spend by vendor"
          action={
            vendorRows.length > 0 && (
              <button
                type="button"
                onClick={exportVendors}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 text-[13px] text-zinc-300 hover:border-white/20"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV
              </button>
            )
          }
        >
          {vendors.isLoading ? (
            <Spinner />
          ) : vendorRows.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-zinc-500">
              No vendors in this range. A vendor appears here once its name and invoice total have been read.
            </p>
          ) : (
            <>
              <table className="w-full table-fixed text-[13px]">
                <caption className="sr-only">Invoice totals by vendor, last {days} days, largest first</caption>
                <thead className="border-b border-white/[0.06] text-left text-[12px] text-zinc-500">
                  <tr>
                    <th scope="col" className="py-2.5 pl-4 font-normal">Vendor</th>
                    <th scope="col" className="w-20 py-2.5 text-right font-normal">Invoices</th>
                    <th scope="col" className="w-32 py-2.5 text-right font-normal">Total</th>
                    <th scope="col" className="hidden w-32 py-2.5 pr-4 text-right font-normal sm:table-cell">Average</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {vendorRows.map((v) => (
                    <tr key={`${v.vendor_name}-${v.currency ?? ''}`} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pl-4 pr-3">
                        <Link
                          href={`/search?q=${encodeURIComponent(v.vendor_name)}`}
                          className="block truncate text-zinc-100 hover:underline"
                          title={`Search documents for ${v.vendor_name}`}
                        >
                          {v.vendor_name}
                        </Link>
                        <div className="mt-1.5 h-1 rounded-full bg-white/[0.04]" aria-hidden="true">
                          <div className="h-1 rounded-full bg-[#2997ff]" style={{ width: `${Math.max(2, (v.total_spend / topSpendIn(v.currency)) * 100)}%` }} />
                        </div>
                      </td>
                      <td className="tabular py-2.5 text-right text-zinc-400">
                        {v.invoice_count}
                        {v.without_total ? (
                          <span className="block text-[11px] text-[#ffb340]" title="Their totals are waiting for review, so they are not in the sum">
                            {v.without_total} unconfirmed
                          </span>
                        ) : null}
                      </td>
                      <td className="tabular py-2.5 text-right text-zinc-100">
                        {amount(v.total_spend)}
                        {v.currency && <span className="ml-1 text-[11px] text-zinc-500">{v.currency}</span>}
                      </td>
                      <td className="tabular hidden py-2.5 pr-4 text-right text-zinc-400 sm:table-cell">
                        {amount(v.avg_invoice_value)}
                        {v.currency && <span className="ml-1 text-[11px] text-zinc-500">{v.currency}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="border-t border-white/[0.06] px-4 py-2.5 text-[12px] text-zinc-500">
                Top {vendorRows.length} vendors by invoice total as read from each document. Totals still waiting for review are not summed. Each currency has its own row and bar scale; nothing is converted.
              </p>
            </>
          )}
        </Panel>

        <div className="space-y-5">
          <Panel
            title="Field checks"
            action={
              (kpis?.pending_review ?? 0) > 0 && (
                <Link href="/review" className="inline-flex items-center gap-1 text-[12px] text-[#2997ff] hover:underline">
                  Review queue <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              )
            }
          >
            {!checks ? (
              <Spinner />
            ) : checks.total_line_items === 0 ? (
              <p className="px-4 py-6 text-[13px] text-zinc-500">No fields have been read yet.</p>
            ) : (
              <>
                <div className="px-4 py-4">
                  <p className="text-[13px] text-zinc-300">
                    <span className="tabular text-zinc-100">{checks.flagged_variances}</span> of{' '}
                    <span className="tabular text-zinc-100">{checks.total_line_items}</span> fields currently fail a check
                    <span className="tabular text-zinc-500"> ({flaggedRate.toFixed(1)}%)</span>
                  </p>
                  <div
                    className="mt-2.5 h-1.5 rounded-full bg-white/[0.06]"
                    role="img"
                    aria-label={`${flaggedRate.toFixed(1)} percent of fields fail a check`}
                  >
                    <div
                      className={clsx('h-1.5 rounded-full', checks.flagged_variances ? 'bg-[#ff453a]' : 'bg-transparent')}
                      style={{ width: `${Math.min(100, Math.max(checks.flagged_variances ? 1 : 0, flaggedRate))}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[12px] text-zinc-500">Arithmetic, format or source checks. Fields corrected by a reviewer no longer count.</p>
                </div>
                {failed.length > 0 && (
                  <ul className="divide-y divide-white/[0.04] border-t border-white/[0.06]">
                    {failed.map((a) => {
                      const f = parseFlag(a.title, a.message);
                      const body = (
                        <>
                          <span className="flex items-baseline gap-2">
                            <span className="h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full bg-[#ff453a]" />
                            <span className="min-w-0 flex-1 truncate text-[13px] text-zinc-200">
                              {f.key ? fieldLabel(f.key) : a.title}
                              {f.value && <span className="tabular text-zinc-500"> {f.value}</span>}
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate pl-3.5 text-[12px] text-zinc-500">
                            {f.filename ?? a.message} · {ago(a.timestamp)}
                          </span>
                        </>
                      );
                      return (
                        <li key={a.id}>
                          {a.document_id ? (
                            <Link href={`/documents/${a.document_id}`} className="block px-4 py-2.5 hover:bg-white/[0.02]">
                              {body}
                            </Link>
                          ) : (
                            <div className="px-4 py-2.5">{body}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </Panel>

          <Panel title="By document type">
            {categories.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-zinc-500">Document types appear here once files are classified.</p>
            ) : (
              <ul className="space-y-3 px-4 py-4">
                {categories.map((c) => (
                  <li key={c.category}>
                    <div className="flex items-baseline justify-between text-[13px]">
                      <span className="text-zinc-300">{categoryName(c.category)}</span>
                      <span className="tabular text-zinc-100">{c.count}</span>
                    </div>
                    <div className="mt-1.5 h-1 rounded-full bg-white/[0.04]" aria-hidden="true">
                      <div className="h-1 rounded-full bg-zinc-500" style={{ width: `${Math.max(2, (c.count / topCategory) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
