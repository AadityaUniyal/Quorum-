import { create } from 'zustand';

/** Whether a request is currently waiting for the API to wake up (free hosting sleeps when idle). */
export const useServerStatus = create<{ waking: boolean }>(() => ({ waking: false }));

export function setServerWaking(waking: boolean): void {
  if (useServerStatus.getState().waking !== waking) useServerStatus.setState({ waking });
}
