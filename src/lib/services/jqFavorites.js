const STORAGE_KEY = 'jsonstudio_jq_favorites_v1';
const MAX_FAVORITES = 50;

/** @typedef {{ id: string, name?: string, labelKey?: string, filter: string }} JqFavorite */
/** @typedef {{ id?: unknown, name?: unknown, labelKey?: unknown, filter?: unknown }} StoredJqFavorite */

/** @type {JqFavorite[]} */
export const DEFAULT_JQ_FAVORITES = [
  { id: 'builtin-keys', labelKey: 'jq.exampleKeys', filter: 'keys' },
  { id: 'builtin-length', labelKey: 'jq.exampleLength', filter: 'length' },
  { id: 'builtin-entries', labelKey: 'jq.exampleEntries', filter: 'to_entries | map({key, value})' },
  { id: 'builtin-number-sum', labelKey: 'jq.exampleNumberSum', filter: '[.. | numbers] | add' },
  { id: 'builtin-string-count', labelKey: 'jq.exampleStringCount', filter: '[.. | strings] | length' },
];

/**
 * @param {unknown} entry
 * @param {number} index
 * @returns {JqFavorite | null}
 */
function normalizeFavorite(entry, index) {
  if (!entry || typeof entry !== 'object') return null;
  const candidate = /** @type {StoredJqFavorite} */ (entry);
  if (typeof candidate.filter !== 'string' || !candidate.filter.trim()) return null;
  return {
    id: typeof candidate.id === 'string' && candidate.id ? candidate.id : `favorite-${index}`,
    ...(typeof candidate.name === 'string' && candidate.name.trim() ? { name: candidate.name.trim() } : {}),
    ...(typeof candidate.labelKey === 'string' && candidate.labelKey ? { labelKey: candidate.labelKey } : {}),
    filter: candidate.filter.trim(),
  };
}

/**
 * @param {JqFavorite | null} favorite
 * @returns {favorite is JqFavorite}
 */
function isStoredFavorite(favorite) {
  return favorite !== null;
}

/**
 * @param {JqFavorite[]} favorites
 * @returns {JqFavorite[]}
 */
function dedupeFavorites(favorites) {
  const seen = new Set();
  return favorites.filter((favorite) => {
    if (seen.has(favorite.filter)) return false;
    seen.add(favorite.filter);
    return true;
  }).slice(0, MAX_FAVORITES);
}

/** @returns {JqFavorite[]} */
export function loadJqFavorites(storage = globalThis.localStorage) {
  if (!storage) return [...DEFAULT_JQ_FAVORITES];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return [...DEFAULT_JQ_FAVORITES];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_JQ_FAVORITES];
    return dedupeFavorites(
      parsed.map(normalizeFavorite).filter(isStoredFavorite),
    );
  } catch {
    return [...DEFAULT_JQ_FAVORITES];
  }
}

/** @param {JqFavorite[]} favorites */
export function saveJqFavorites(favorites, storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(dedupeFavorites(favorites)));
  } catch {}
}

/** @param {JqFavorite[]} favorites @param {string} filter */
export function hasJqFavorite(favorites, filter) {
  const normalized = filter.trim();
  return Boolean(normalized) && favorites.some((favorite) => favorite.filter === normalized);
}

/**
 * @param {JqFavorite[]} favorites
 * @param {{ name?: string, filter: string }} favorite
 * @param {string} [id]
 * @returns {JqFavorite[]}
 */
export function addJqFavorite(favorites, favorite, id = createFavoriteId()) {
  const normalized = favorite.filter.trim();
  if (!normalized || hasJqFavorite(favorites, normalized)) return favorites;
  const name = favorite.name?.trim();
  return [
    {
      id,
      ...(name ? { name } : {}),
      filter: normalized,
    },
    ...favorites,
  ].slice(0, MAX_FAVORITES);
}

/** @param {JqFavorite[]} favorites @param {string} id */
export function removeJqFavorite(favorites, id) {
  return favorites.filter((favorite) => favorite.id !== id);
}

export function createFavoriteId() {
  return `favorite-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
