'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Loader2 } from 'lucide-react';
import { api, type WebhookResponse } from '@/lib/api';
import { ago } from '@/lib/time';
import { ConfirmDialog, Field, Panel, Section, Spinner, btnDangerGhost, btnPrimary, errorText, inputCls } from './ui';

/** The only event the backend dispatches to webhooks (routes/review.py, on final approval). */
const EVENT = 'document.processed';

export function WebhooksSection() {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState('');
  const [removing, setRemoving] = useState<WebhookResponse | null>(null);

  const hooks = useQuery({ queryKey: ['webhooks'], queryFn: api.listWebhooks });

  const add = useMutation({
    mutationFn: () => api.registerWebhook({ url: url.trim(), event_type: EVENT }),
    onSuccess: () => {
      toast.success('Webhook added');
      setUrl('');
      queryClient.invalidateQueries({ queryKey: ['webhooks'] });
    },
    onError: (e) => toast.error(errorText(e, 'Could not add the webhook')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteWebhook(id),
    onSuccess: () => {
      toast.success('Webhook removed');
      setRemoving(null);
      queryClient.invalidateQueries({ queryKey: ['webhooks'] });
    },
    onError: (e) => toast.error(errorText(e, 'Could not remove the webhook')),
  });

  const list = hooks.data ?? [];

  return (
    <Section
      id="webhooks"
      title="Webhooks"
      description={
        <>
          Quorum POSTs a JSON body to these URLs when a document is fully approved (event{' '}
          <code className="font-mono text-zinc-300">{EVENT}</code>). Delivery runs through the background worker queue, so it needs the
          worker and RabbitMQ running. Private and local addresses are refused. Admins only.
        </>
      }
    >
      <Panel>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) add.mutate();
          }}
          className="flex flex-wrap items-end gap-3 border-b border-white/[0.06] p-4"
        >
          <div className="min-w-[220px] flex-1">
            <Field label="Endpoint URL" htmlFor="webhook-url">
              <input
                id="webhook-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/hooks/quorum"
                className={inputCls}
              />
            </Field>
          </div>
          <button type="submit" disabled={!url.trim() || add.isPending} className={btnPrimary}>
            {add.isPending && <Spinner />} Add webhook
          </button>
        </form>

        {hooks.isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
          </div>
        ) : hooks.isError ? (
          <p className="px-4 py-6 text-[13px] text-[#ff6961]">{errorText(hooks.error, 'Could not load webhooks')}</p>
        ) : list.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-zinc-500">No webhooks.</p>
        ) : (
          <ul className="divide-y divide-white/[0.04]">
            {list.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[13px] text-zinc-100">{h.url}</p>
                  <p className="mt-0.5 text-[12px] text-zinc-500">
                    <span className="font-mono">{h.event_type}</span>
                    {h.event_type !== EVENT && <span className="text-[#ff9f0a]"> · never sent by this version</span>}
                    {!h.is_active && <span> · inactive</span>}
                    {h.created_at && <> · added {ago(h.created_at)}</>}
                  </p>
                </div>
                <button type="button" onClick={() => setRemoving(h)} className={btnDangerGhost}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Remove this webhook?"
        description={
          <>
            <span className="break-all font-mono text-zinc-200">{removing?.url}</span> will stop receiving{' '}
            <span className="font-mono">{removing?.event_type}</span> events. Deliveries already queued may still arrive.
          </>
        }
        confirmLabel="Remove webhook"
        onConfirm={() => removing && remove.mutate(removing.id)}
        pending={remove.isPending}
      />
    </Section>
  );
}
