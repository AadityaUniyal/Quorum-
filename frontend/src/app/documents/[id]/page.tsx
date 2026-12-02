'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { DocumentView } from '@/components/document/DocumentView';

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-white/[0.06] px-5 py-2">
        <Link href="/documents" className="inline-flex items-center gap-1 text-[12px] text-zinc-500 hover:text-zinc-200">
          <ChevronLeft className="h-3.5 w-3.5" /> Documents
        </Link>
      </div>
      <div className="min-h-0 flex-1">
        <DocumentView documentId={id} mode="review" />
      </div>
    </div>
  );
}
