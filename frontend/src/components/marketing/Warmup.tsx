'use client';

import { useEffect } from 'react';

/**
 * The API sleeps when idle on free hosting. Wake it as soon as someone lands on the page, so it is usually up by
 * the time they click anything. Fire and forget: nothing depends on the answer.
 */
export function Warmup() {
  useEffect(() => {
    fetch('/health/live', { cache: 'no-store' }).catch(() => {});
  }, []);
  return null;
}
