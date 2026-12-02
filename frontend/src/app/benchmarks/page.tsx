'use client';

import React, { useState } from 'react';
import { Tabs } from '@/components/benchmarks/surface';
import { SroieResults } from '@/components/benchmarks/SroieResults';
import { SyntheticRun } from '@/components/benchmarks/SyntheticRun';

const TABS = [
  { key: 'sroie', label: 'Real receipts (SROIE)' },
  { key: 'synthetic', label: 'Synthetic regression check' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export default function AccuracyPage() {
  const [tab, setTab] = useState<TabKey>('sroie');

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Tabs value={tab} onChange={setTab} items={TABS} label="Evaluation" />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="mt-4">
        {/* The synthetic run hits the server (and may start a run), so it mounts only when asked for. */}
        {tab === 'sroie' ? <SroieResults /> : <SyntheticRun />}
      </div>
    </div>
  );
}
