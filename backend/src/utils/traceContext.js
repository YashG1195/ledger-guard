import { AsyncLocalStorage } from 'node:async_hooks';

const traceStorage = new AsyncLocalStorage();

export function runWithTraceContext(context, fn) {
  return traceStorage.run(context, fn);
}

export function getTraceContext() {
  return traceStorage.getStore() || null;
}

export function getTraceId() {
  return traceStorage.getStore()?.traceId || null;
}

export function getTraceTenantId() {
  return traceStorage.getStore()?.tenantId || null;
}

export function setTraceTenantId(tenantId) {
  const store = traceStorage.getStore();
  if (store && typeof tenantId === 'string' && tenantId.trim()) {
    store.tenantId = tenantId.trim();
  }
}
