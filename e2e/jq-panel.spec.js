import { expect, test } from '@playwright/test';
import { installTauriEditorHarness } from './helpers/editorHarness.js';

const DOCUMENT = JSON.stringify({ items: [1, 2, 3], name: 'JsonStudio' }, null, 2);

async function openJqPanel(page) {
  await installTauriEditorHarness(page, DOCUMENT, { showTreeView: true });
  await page.addInitScript(() => {
    const originalInvoke = window.__TAURI_INTERNALS__.invoke;
    window.__JQ_CALLS__ = [];
    window.confirm = () => true;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command !== 'jq_query') return originalInvoke(command, args);
      window.__JQ_CALLS__.push(args);

      if (args.filter === 'bad') throw 'parse error: unexpected token';
      if (args.filter === 'big') {
        return {
          output: '9007199254740993',
          outputCount: 1,
          truncated: false,
          precisionWarning: true,
          elapsedMs: 4,
        };
      }
      if (args.filter === '.items[]') {
        return {
          output: args.options.rawOutput ? '1\n2\n3' : '[\n  1,\n  2,\n  3\n]',
          outputCount: 3,
          truncated: false,
          precisionWarning: false,
          elapsedMs: 6,
        };
      }
      return {
        output: '3',
        outputCount: 1,
        truncated: false,
        precisionWarning: false,
        elapsedMs: 5,
      };
    };
  });

  await page.goto('/');
  await expect(page.getByTestId('json-editor')).toBeVisible();
  await page.getByTestId('right-tab-jq').click();
  await expect(page.getByTestId('jq-panel')).toBeVisible();
}

test('runs a jq expression and shows the result', async ({ page }) => {
  await openJqPanel(page);

  await page.getByTestId('jq-filter').fill('.items | length');
  await page.getByTestId('jq-run').click();

  await expect(page.getByTestId('jq-output')).toHaveText('3');
  await expect(page.getByTestId('jq-panel')).toContainText('Results: 1');
});

test('supports raw output and hides the replace action', async ({ page }) => {
  await openJqPanel(page);

  await page.getByTestId('jq-raw').check();
  await page.getByTestId('jq-filter').fill('.items[]');
  await page.getByTestId('jq-run').click();

  await expect(page.getByTestId('jq-output')).toHaveText('1\n2\n3');
  await expect(page.getByTestId('jq-replace')).toHaveCount(0);
});

test('shows jq errors and big-integer warnings without touching the editor', async ({ page }) => {
  await openJqPanel(page);

  await page.getByTestId('jq-filter').fill('bad');
  await page.getByTestId('jq-run').click();
  await expect(page.getByTestId('jq-error')).toContainText('parse error');

  await page.getByTestId('jq-filter').fill('big');
  await page.getByTestId('jq-run').click();
  await expect(page.getByTestId('jq-precision-warning')).toBeVisible();
  await expect(page.getByTestId('jq-output')).toHaveText('9007199254740993');
});

test('replaces the editor only after the user confirms', async ({ page }) => {
  await openJqPanel(page);

  await page.getByTestId('jq-filter').fill('.items[]');
  await page.getByTestId('jq-run').click();
  await expect(page.getByTestId('jq-output')).toBeVisible();

  await page.getByTestId('jq-replace').click();

  await expect.poll(async () => page.evaluate(() => {
    const raw = localStorage.getItem('jsonstudio_tabs_state');
    return raw ? JSON.parse(raw).tabs[0].content : '';
  })).toContain('[\n  1,\n  2,\n  3\n]');
});

test('saves the current expression and supports custom favorites', async ({ page }) => {
  await openJqPanel(page);

  await page.getByTestId('jq-filter').fill('.items | length');
  await page.getByTestId('jq-save-favorite').click();
  await expect(page.getByTestId('jq-favorites-menu')).toBeVisible();
  await page.getByTestId('jq-favorite-name').fill('Count items');
  await page.getByTestId('jq-add-favorite').click();
  await expect(page.getByTestId('jq-save-favorite')).toBeDisabled();

  await page.getByTestId('jq-favorites').click();
  await expect(page.getByTestId('jq-favorites-menu')).toContainText('Count items');
  await expect(page.getByTestId('jq-favorites-menu')).toContainText('.items | length');

  await page.getByTestId('jq-custom-favorite').click();
  await page.getByTestId('jq-favorite-name').fill('Item names');
  await page.getByTestId('jq-favorite-filter').fill('[.items[].name]');
  await page.getByTestId('jq-add-favorite').click();

  await page.getByTestId('jq-favorites').click();
  await expect(page.getByTestId('jq-favorites-menu')).toContainText('Item names');

  await page.getByTestId('jq-favorites-menu').getByText('Item names').click();
  await expect(page.getByTestId('jq-filter')).toHaveValue('[.items[].name]');

  await page.getByTestId('jq-favorites').click();
  const customFavorite = page.getByTestId('jq-favorites-menu')
    .locator('.jq-favorite-item')
    .filter({ hasText: 'Item names' });
  await customFavorite.getByRole('button', { name: 'Delete favorite' }).click();
  await expect(page.getByTestId('jq-favorites-menu')).not.toContainText('Item names');
});
