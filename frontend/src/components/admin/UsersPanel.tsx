'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { Loader2 } from 'lucide-react';
import { api, type UserResponse } from '@/lib/api';
import { ago, serverDate } from '@/lib/time';
import { ConfirmDialog, btnDangerGhost, errorText } from '@/components/settings/ui';

const ROLES = [
  { value: 'ADMIN', label: 'Admin', hint: 'everything, plus users and webhooks' },
  { value: 'OPERATOR', label: 'Operator', hint: 'uploads, deletes and reviews documents' },
  { value: 'REVIEWER', label: 'Reviewer', hint: 'reviews documents; cannot upload or delete' },
  { value: 'VIEWER', label: 'Viewer', hint: 'read only' },
];

const roleLabel = (r: string) => ROLES.find((x) => x.value === r)?.label ?? r;

export function UsersPanel({ meId }: { meId: string }) {
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState<UserResponse | null>(null);
  const users = useQuery({ queryKey: ['team-users'], queryFn: api.listUsers });

  const setRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) => api.updateUserRole(id, role),
    onSuccess: (u) => {
      toast.success(`${u.full_name || u.email} is now ${roleLabel(u.role).toLowerCase()}`);
      queryClient.invalidateQueries({ queryKey: ['team-users'] });
    },
    onError: (e) => toast.error(errorText(e, 'Could not change the role')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteUser(id),
    onSuccess: () => {
      toast.success('User deleted');
      setDeleting(null);
      queryClient.invalidateQueries({ queryKey: ['team-users'] });
    },
    onError: (e) => toast.error(errorText(e, 'Could not delete the user')),
  });

  const list = users.data ?? [];

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
        {users.isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
          </div>
        ) : users.isError ? (
          <p className="px-4 py-8 text-[13px] text-[#ff6961]">{errorText(users.error, 'Could not load users')}</p>
        ) : list.length === 0 ? (
          <p className="px-4 py-8 text-[13px] text-zinc-500">No users.</p>
        ) : (
          <table className="w-full table-fixed text-[13px]">
            <thead className="border-b border-white/[0.06] text-left text-[12px] text-zinc-500">
              <tr>
                <th className="py-2.5 pl-4 font-normal">Name</th>
                <th className="hidden py-2.5 font-normal md:table-cell">Email</th>
                <th className="w-36 py-2.5 font-normal">Role</th>
                <th className="hidden w-32 py-2.5 font-normal sm:table-cell">Joined</th>
                <th className="w-24 py-2.5 pr-4 text-right font-normal">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {list.map((u) => {
                const isMe = u.id === meId;
                const pending = setRole.isPending && setRole.variables?.id === u.id;
                const joined = serverDate(u.created_at);
                return (
                  <tr key={u.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pl-4 pr-3">
                      <p className="truncate text-zinc-100">
                        {u.full_name || '—'}
                        {isMe && <span className="text-zinc-500"> (you)</span>}
                      </p>
                      <p className="truncate text-[12px] text-zinc-500 md:hidden">{u.email}</p>
                    </td>
                    <td className="hidden truncate py-2.5 pr-3 text-zinc-300 md:table-cell">{u.email}</td>
                    <td className="py-2.5 pr-3">
                      {isMe ? (
                        <span className="text-zinc-300">{roleLabel(u.role)}</span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <label htmlFor={`role-${u.id}`} className="sr-only">
                            Role for {u.full_name || u.email}
                          </label>
                          <select
                            id={`role-${u.id}`}
                            value={u.role}
                            disabled={pending}
                            onChange={(e) => setRole.mutate({ id: u.id, role: e.target.value })}
                            className="h-8 w-full rounded-md border border-white/[0.1] bg-black px-2 text-[13px] text-zinc-100 focus:border-[#2997ff] focus:outline-none disabled:opacity-50"
                          >
                            {ROLES.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                          {pending && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-500" />}
                        </div>
                      )}
                    </td>
                    <td
                      className="tabular hidden whitespace-nowrap py-2.5 text-zinc-500 sm:table-cell"
                      title={Number.isNaN(joined.getTime()) ? undefined : joined.toLocaleString()}
                    >
                      {ago(u.created_at)}
                    </td>
                    <td className="py-2.5 pr-4 text-right">
                      {!isMe && (
                        <button type="button" onClick={() => setDeleting(u)} className={btnDangerGhost}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-1 text-[12px] text-zinc-500 sm:grid-cols-2">
        {ROLES.map((r) => (
          <div key={r.value} className="flex gap-1.5">
            <dt className="text-zinc-300">{r.label}</dt>
            <dd>{r.hint}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[12px] text-zinc-500">
        Changing a role signs that person out so the new permissions apply. You cannot change your own role or delete yourself.
      </p>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.full_name || deleting?.email || 'this user'}?`}
        description={
          <>
            <span className="text-zinc-200">{deleting?.email}</span> can no longer sign in. Their account, API keys and notifications are
            removed; documents they uploaded stay, and their audit entries remain, attributed to &ldquo;System&rdquo;. This cannot be undone.
          </>
        }
        confirmLabel="Delete user"
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        pending={remove.isPending}
      />
    </>
  );
}
