'use client';

import React, { useCallback, useState } from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { useDropzone } from 'react-dropzone';
import { useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { AlertCircle, CheckCircle2, FileUp, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useUploadDialog } from './useUploadDialog';

type Row = { name: string; state: 'uploading' | 'done' | 'error'; id?: string; message?: string };

const ACCEPT = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/tiff': ['.tif', '.tiff'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
};
const MAX_BYTES = 20 * 1024 * 1024;

/** Upload from anywhere in the workspace. Each file is sent on its own so one bad file never blocks the rest. */
export function UploadDialog() {
  const { open, setOpen } = useUploadDialog();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[]>([]);

  const onDrop = useCallback(
    async (files: File[]) => {
      setRows((r) => [...files.map((f) => ({ name: f.name, state: 'uploading' as const })), ...r]);
      for (const file of files) {
        try {
          const doc = await api.uploadDocument(file);
          setRows((r) => r.map((x) => (x.name === file.name && x.state === 'uploading' ? { ...x, state: 'done', id: doc.id } : x)));
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Upload failed';
          setRows((r) => r.map((x) => (x.name === file.name && x.state === 'uploading' ? { ...x, state: 'error', message } : x)));
        }
      }
      for (const key of ['documents', 'review-queue', 'kpis', 'charts', 'audit-logs']) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    [queryClient],
  );

  const { getRootProps, getInputProps, isDragActive, fileRejections } = useDropzone({
    onDrop,
    accept: ACCEPT,
    maxSize: MAX_BYTES,
    multiple: true,
  });

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o && rows.every((r) => r.state !== 'uploading')) setRows([]);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(92vw,520px)] -translate-x-1/2 rounded-2xl border border-white/[0.08] bg-[#0c0c0e] p-5 text-white shadow-[0_40px_120px_-20px_rgba(0,0,0,0.95)]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-[17px] font-semibold tracking-[-0.01em]">Upload documents</Dialog.Title>
              <Dialog.Description className="mt-1 text-[13px] text-zinc-400">
                Invoices, receipts and purchase orders. Each one is read, checked and either accepted or sent to review.
              </Dialog.Description>
            </div>
            <Dialog.Close className="rounded-md p-1.5 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200" aria-label="Close">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div
            {...getRootProps()}
            className={clsx(
              'mt-5 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2997ff]',
              isDragActive ? 'border-[#2997ff] bg-[#2997ff]/[0.06]' : 'border-white/[0.12] hover:border-white/25 hover:bg-white/[0.02]',
            )}
          >
            <input {...getInputProps()} aria-label="Choose files to upload" />
            <FileUp className="h-6 w-6 text-zinc-400" />
            <p className="mt-3 text-[14px] text-zinc-200">{isDragActive ? 'Drop to upload' : 'Drop files here, or click to choose'}</p>
            <p className="mt-1 text-[12px] text-zinc-500">PDF, PNG, JPG, TIFF or DOCX, up to 20 MB each</p>
          </div>

          {(rows.length > 0 || fileRejections.length > 0) && (
            <ul className="mt-4 max-h-60 space-y-1 overflow-y-auto" aria-live="polite">
              {fileRejections.map(({ file, errors }) => (
                <li key={`rej-${file.name}`} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px]">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#ff453a]" />
                  <span className="min-w-0 flex-1 truncate text-zinc-300">{file.name}</span>
                  <span className="shrink-0 text-[12px] text-zinc-500">{errors[0]?.code === 'file-too-large' ? 'Over 20 MB' : 'Unsupported type'}</span>
                </li>
              ))}
              {rows.map((r, i) => (
                <li key={`${r.name}-${i}`} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px]">
                  {r.state === 'uploading' && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-400" />}
                  {r.state === 'done' && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#30d158]" />}
                  {r.state === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-[#ff453a]" />}
                  <span className="min-w-0 flex-1 truncate text-zinc-300">{r.name}</span>
                  {r.state === 'done' && r.id && (
                    <Link
                      href={`/documents/${r.id}`}
                      onClick={() => setOpen(false)}
                      className="shrink-0 text-[12px] text-[#2997ff] hover:underline"
                    >
                      Open
                    </Link>
                  )}
                  {r.state === 'error' && <span className="max-w-[40%] shrink-0 truncate text-[12px] text-zinc-500">{r.message}</span>}
                </li>
              ))}
            </ul>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
