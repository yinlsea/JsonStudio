import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_JQ_FAVORITES,
  addJqFavorite,
  hasJqFavorite,
  loadJqFavorites,
  removeJqFavorite,
  saveJqFavorites,
} from '../src/lib/services/jqFavorites.js';

function createStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

test('jq favorites start with the built-in expressions', () => {
  const favorites = loadJqFavorites(createStorage());
  assert.deepEqual(favorites, DEFAULT_JQ_FAVORITES);
});

test('jq favorites can be added, deduplicated, and removed', () => {
  let favorites = addJqFavorite([], { name: ' My query ', filter: ' .items[] ' }, 'fav-1');
  assert.deepEqual(favorites, [{ id: 'fav-1', name: 'My query', filter: '.items[]' }]);
  assert.equal(hasJqFavorite(favorites, '.items[]'), true);

  assert.deepEqual(addJqFavorite(favorites, { filter: '.items[]' }, 'fav-2'), favorites);

  favorites = removeJqFavorite(favorites, 'fav-1');
  assert.deepEqual(favorites, []);
});

test('jq favorites persist custom entries and keep an empty list empty', () => {
  const storage = createStorage();
  const favorites = [{ id: 'fav-1', name: 'Sum', filter: 'add' }];
  saveJqFavorites(favorites, storage);
  assert.deepEqual(loadJqFavorites(storage), favorites);

  saveJqFavorites([], storage);
  assert.deepEqual(loadJqFavorites(storage), []);
});

test('jq favorites ignore malformed storage entries', () => {
  const storage = createStorage();
  storage.setItem('jsonstudio_jq_favorites_v1', JSON.stringify([
    { id: 'ok', name: 'Keys', filter: 'keys' },
    { id: 'empty', filter: '  ' },
    null,
    { id: 'duplicate', filter: 'keys' },
  ]));

  assert.deepEqual(loadJqFavorites(storage), [
    { id: 'ok', name: 'Keys', filter: 'keys' },
  ]);
});
