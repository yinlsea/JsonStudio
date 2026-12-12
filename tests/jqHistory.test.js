import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addJqHistoryEntry,
  clearJqHistory,
  loadJqHistory,
  saveJqHistory,
} from '../src/lib/services/jqHistory.js';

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

test('jq history deduplicates and keeps the newest ten entries', () => {
  let history = [];
  for (let index = 0; index < 12; index += 1) {
    history = addJqHistoryEntry(history, `query-${index}`, index);
  }

  assert.equal(history.length, 10);
  assert.equal(history[0].filter, 'query-11');
  assert.equal(history.at(-1).filter, 'query-2');

  history = addJqHistoryEntry(history, 'query-5', 99);
  assert.equal(history.length, 10);
  assert.equal(history[0].filter, 'query-5');
  assert.equal(history[0].usedAt, 99);
  assert.equal(history.filter((entry) => entry.filter === 'query-5').length, 1);
});

test('jq history ignores blank expressions', () => {
  assert.deepEqual(addJqHistoryEntry([], '   '), []);
});

test('jq history persists, reloads, and clears', () => {
  const storage = createStorage();
  const history = [{ filter: 'keys', usedAt: 1 }];

  saveJqHistory(history, storage);
  assert.deepEqual(loadJqHistory(storage), history);

  clearJqHistory(storage);
  assert.deepEqual(loadJqHistory(storage), []);
});

test('jq history ignores malformed storage', () => {
  const storage = createStorage();
  storage.setItem('jsonstudio_jq_history_v1', '{not-json');
  assert.deepEqual(loadJqHistory(storage), []);

  storage.setItem('jsonstudio_jq_history_v1', JSON.stringify([
    { filter: 'keys', usedAt: 1 },
    { filter: '', usedAt: 2 },
    null,
  ]));
  assert.deepEqual(loadJqHistory(storage), [{ filter: 'keys', usedAt: 1 }]);
});
