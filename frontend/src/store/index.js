const resetters = new Map();

export function registerStoreResetter(name, reset) {
  resetters.set(name, reset);
  return () => resetters.delete(name);
}

export function resetAllStores() {
  for (const reset of resetters.values()) reset();
}
