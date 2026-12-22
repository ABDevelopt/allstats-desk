import { AsyncLocalStorage } from "node:async_hooks";

// Keep transport errors isolated per chat, including concurrent requests.
// No URLs, user text or credentials are retained here.
const health = new AsyncLocalStorage<{ degraded: boolean }>();

export function withSearchHealth<T>(run: () => T): T {
  return health.run({ degraded: false }, run);
}

export function recordSearchFailure(): void {
  const current = health.getStore();
  if (current) current.degraded = true;
}

export function searchDegraded(): boolean {
  return health.getStore()?.degraded ?? false;
}
