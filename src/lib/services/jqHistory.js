const STORAGE_KEY = 'jsonstudio_jq_history_v1';
const MAX_HISTORY = 10;

/** @typedef {{ filter: string, usedAt: number }} JqHistoryEntry */

/** @returns {JqHistoryEntry[]} */
export function loadJqHistory(storage = globalThis.localStorage) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry.filter === 'string' && entry.filter.trim())
      .map((entry) => ({
        filter: entry.filter.trim(),
        usedAt: typeof entry.usedAt === 'number' ? entry.usedAt : 0,
      }))
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

/** @param {JqHistoryEntry[]} history */
export function saveJqHistory(history, storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, MAX_HISTORY)));
  } catch {}
}

/**
 * @param {JqHistoryEntry[]} history
 * @param {string} filter
 * @param {number} [usedAt]
 * @returns {JqHistoryEntry[]}
 */
export function addJqHistoryEntry(history, filter, usedAt = Date.now()) {
  const normalized = filter.trim();
  if (!normalized) return history;
  return [
    { filter: normalized, usedAt },
    ...history.filter((entry) => entry.filter !== normalized),
  ].slice(0, MAX_HISTORY);
}

/** @param {Storage} [storage] */
export function clearJqHistory(storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {}
}
