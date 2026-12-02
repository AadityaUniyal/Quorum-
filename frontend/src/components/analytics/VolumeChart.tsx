'use client';

import React from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface VolumePoint {
  date: string;
  count: number;
  spend: number;
}

export type VolumeMetric = 'count' | 'spend';

const AXIS_TICK = { fill: '#52525b', fontSize: 11 };

export const amount = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

function Tip({
  metric,
  active,
  payload,
  label,
}: {
  metric: VolumeMetric;
  active?: boolean;
  payload?: ReadonlyArray<{ value?: unknown }>;
  label?: string | number;
}) {
  if (!active || !payload?.length) return null;
  const v = Number(payload[0]?.value ?? 0);
  return (
    <div className="rounded-md border border-white/[0.08] bg-[#0c0c0e] px-2.5 py-1.5 text-[12px]">
      <div className="text-zinc-500">{label}</div>
      <div className="tabular text-zinc-100">
        {metric === 'count' ? `${v} document${v === 1 ? '' : 's'}` : amount(v)}
      </div>
    </div>
  );
}

/** Daily bars, one colour. The caller supplies the aria-label summary and the visible text summary. */
export function VolumeChart({ data, metric, label }: { data: VolumePoint[]; metric: VolumeMetric; label: string }) {
  return (
    <div role="img" aria-label={label} className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap={data.length > 40 ? 1 : '20%'}>
          <XAxis dataKey="date" axisLine={false} tickLine={false} tick={AXIS_TICK} interval="preserveStartEnd" minTickGap={28} />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={AXIS_TICK}
            width={44}
            allowDecimals={metric === 'spend'}
            tickFormatter={(v: number) => compact(v)}
          />
          <Tooltip cursor={{ fill: 'rgba(255,255,255,0.03)' }} content={<Tip metric={metric} />} isAnimationActive={false} />
          <Bar dataKey={metric} fill="#2997ff" radius={[2, 2, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
