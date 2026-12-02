'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Check, Copy, Loader2 } from 'lucide-react';
import { api, type ApiKeyResponse } from '@/lib/api';
import { ago, serverDate } from '@/lib/time';
import { ConfirmDialog, Field, Panel, Section, Spinner, btnDangerGhost, btnPrimary, errorText, inputCls } from './ui';

const EXPIRY = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
  { value: '', label: 'Never' },
];

function expiryLabel(k: ApiKeyResponse) {
  if (!k.expires_at) return { text: 'Never expires', tone: 'text-zinc-500' };
  const d = serverDate(k.expires_at);
  if (Number.isNaN(d.getTime())) return { text: '', tone: 'text-zinc-500' };
  if (d.getTime() < Date.now()) return { text: 'Expired', tone: 'text-[#ff453a]' };
  return { text: `Expires ${ago(k.expires_at)}`, tone: 'text-zinc-500' };
}

export function ApiKeysSection() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [days, setDays] = useState('90');
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyResponse | null>(null);

  const keys = useQuery({ queryKey: ['api-keys'], queryFn: api.listApiKeys });

  const create = useMutation({
    mutationFn: () => api.generateApiKey(name.trim(), days ? Number(days) : undefined),
    onSuccess: (res) => {
      setCreated({ name: res.name, key: res.api_key });
      setCopied(false);
      setName('');
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    },
    onError: (e) => toast.error(errorText(e, 'Could not create the key')),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeApiKey(id),
    onSuccess: () => {
      toast.success('Key revoked');
      setRevoking(null);
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
    },
    onError: (e) => toast.error(errorText(e, 'Could not revoke the key')),
  });

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.key);
      setCopied(true);
    } catch {
      toast.error('Copy failed; select the key and copy it manually');
    }
  };

  const list = keys.data ?? [];

  return (
    <Section
      id="api-keys"
      title="API keys"
      description={
        <>
          For scripts that call the Quorum API. Send the key in the <code className="font-mono text-zinc-300">X-API-Key</code> header; it acts as
          you, with your role.
        </>
      }
    >
      <Panel>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }}
          className="flex flex-wrap items-end gap-3 border-b border-white/[0.06] p-4"
        >
          <div className="min-w-[180px] flex-1">
            <Field label="Key name" htmlFor="key-name">
              <input
                id="key-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Nightly export"
                maxLength={80}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Expires" htmlFor="key-expiry">
            <select id="key-expiry" value={days} onChange={(e) => setDays(e.target.value)} className={`${inputCls} w-32`}>
              {EXPIRY.map((o) => (
                <option key={o.label} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <button type="submit" disabled={!name.trim() || create.isPending} className={btnPrimary}>
            {create.isPending && <Spinner />} Create key
          </button>
        </form>

        {created && (
          <div className="border-b border-white/[0.06] bg-[#30d158]/[0.04] p-4">
            <p className="text-[13px] text-zinc-200">
              Key <span className="font-medium text-white">{created.name}</span> created. Copy it now; it will not be shown again.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <label htmlFor="new-key" className="sr-only">
                New API key
              </label>
              <input id="new-key" readOnly value={created.key} onFocus={(e) => e.target.select()} className={`${inputCls} font-mono text-[13px]`} />
              <button type="button" onClick={copy} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-white/[0.1] px-3 text-[13px] text-zinc-200 hover:border-white/25">
                {copied ? <Check className="h-3.5 w-3.5 text-[#30d158]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button type="button" onClick={() => setCreated(null)} className="h-9 shrink-0 px-2 text-[13px] text-zinc-400 hover:text-zinc-200">
                Done
              </button>
            </div>
          </div>
        )}

        {keys.isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-600" />
          </div>
        ) : keys.isError ? (
          <p className="px-4 py-6 text-[13px] text-[#ff6961]">{errorText(keys.error, 'Could not load your keys')}</p>
        ) : list.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-zinc-500">No API keys yet.</p>
        ) : (
          <ul className="divide-y divide-white/[0.04]">
            {list.map((k) => {
              const exp = expiryLabel(k);
              return (
                <li key={k.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-zinc-100">{k.name}</p>
                    <p className="mt-0.5 truncate text-[12px] text-zinc-500">
                      <span className="font-mono">{k.prefix}</span> · created {ago(k.created_at)} ·{' '}
                      <span className={exp.tone}>{k.is_active ? exp.text : 'Inactive'}</span>
                    </p>
                  </div>
                  <button type="button" onClick={() => setRevoking(k)} className={btnDangerGhost}>
                    Revoke
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Revoke “${revoking?.name ?? ''}”?`}
        description="The key is deleted. Any script still using it will get 401 Unauthorized from now on. This cannot be undone."
        confirmLabel="Revoke key"
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
        pending={revoke.isPending}
      />
    </Section>
  );
}
