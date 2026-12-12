<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { t } from '$lib/i18n';
  import { openExternalUrl } from '$lib/services/externalLinks.js';
  import { runJq, type JqResult } from '$lib/services/jq';
  import {
    addJqHistoryEntry,
    clearJqHistory,
    loadJqHistory,
    saveJqHistory,
  } from '$lib/services/jqHistory.js';
  import {
    addJqFavorite,
    hasJqFavorite,
    loadJqFavorites,
    removeJqFavorite,
    saveJqFavorites,
  } from '$lib/services/jqFavorites.js';
  import type MonacoEditor from './MonacoEditor.svelte';

  type JqHistoryEntry = {
    filter: string;
    usedAt: number;
  };

  type JqFavorite = {
    id: string;
    name?: string;
    labelKey?: string;
    filter: string;
  };

  const DOCS_URL = 'https://jqlang.org/manual/';

  let {
    content,
    editor,
    activeTabId,
    tabSize = 2,
    onToast,
  } = $props<{
    content: string;
    editor: MonacoEditor | null;
    activeTabId: string;
    tabSize?: number;
    onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  }>();

  let filter = $state('');
  let result = $state<JqResult | null>(null);
  let error = $state('');
  let isRunning = $state(false);
  let rawOutput = $state(false);
  let compact = $state(false);
  let history = $state<JqHistoryEntry[]>([]);
  let favorites = $state<JqFavorite[]>([]);
  let historyOpen = $state(false);
  let favoritesOpen = $state(false);
  let customFavoriteOpen = $state(false);
  let favoriteNameDraft = $state('');
  let favoriteFilterDraft = $state('');
  let resultSource = $state('');
  let resultTabId = $state('');
  let filterInput = $state<HTMLTextAreaElement | null>(null);
  let favoriteNameInput = $state<HTMLInputElement | null>(null);
  let favoriteForm = $state<HTMLDivElement | null>(null);
  let favoritesButton = $state<HTMLButtonElement | null>(null);
  let historyButton = $state<HTMLButtonElement | null>(null);
  let menuLeft = $state(0);
  let menuTop = $state(0);
  let menuWidth = $state(0);

  const filtersByTab = new Map<string, string>();
  let previousTabId: string | null = null;
  let runVersion = 0;

  let isStale = $derived(Boolean(result && resultSource !== content));
  let isFavorite = $derived(hasJqFavorite(favorites, filter));
  let canReplace = $derived(Boolean(
    result
    && !rawOutput
    && result.outputCount > 0
    && result.output
    && !isStale
    && resultTabId === activeTabId,
  ));

  onMount(() => {
    history = loadJqHistory();
    favorites = loadJqFavorites();
    filtersByTab.set(activeTabId, filter);
  });

  $effect(() => {
    const tabId = activeTabId;
    if (previousTabId === null) {
      previousTabId = tabId;
      return;
    }
    if (tabId === previousTabId) return;

    filtersByTab.set(previousTabId, filter);
    previousTabId = tabId;
    filter = filtersByTab.get(tabId) ?? '';
    result = null;
    error = '';
    resultSource = '';
    resultTabId = '';
  });

  function handleInput(event: Event) {
    filter = (event.currentTarget as HTMLTextAreaElement).value;
    filtersByTab.set(activeTabId, filter);
  }

  async function run() {
    const query = filter.trim();
    if (!query) {
      onToast($t('jq.emptyFilter'), 'info');
      return;
    }
    if (!content.trim()) {
      onToast($t('jq.noContent'), 'info');
      return;
    }

    const source = content;
    const tabId = activeTabId;
    const version = ++runVersion;
    isRunning = true;
    error = '';
    favoritesOpen = false;
    historyOpen = false;

    try {
      const next = await runJq(source, query, {
        indent: compact ? 0 : tabSize,
        rawOutput,
      });
      if (version !== runVersion || tabId !== activeTabId) return;
      if (content !== source) {
        onToast($t('jq.contentChanged'), 'info');
        return;
      }

      result = next;
      resultSource = source;
      resultTabId = tabId;
      const nextHistory = addJqHistoryEntry(history, query);
      history = nextHistory;
      saveJqHistory(nextHistory);
    } catch (e) {
      if (version !== runVersion || tabId !== activeTabId) return;
      result = null;
      resultSource = '';
      resultTabId = '';
      error = String(e instanceof Error ? e.message : e);
    } finally {
      if (version === runVersion) isRunning = false;
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void run();
    } else if (event.key === 'Escape') {
      favoritesOpen = false;
      historyOpen = false;
    }
  }

  function toggleFavorites(event: MouseEvent) {
    event.stopPropagation();
    if (!favoritesOpen) positionMenu(favoritesButton, 340);
    favoritesOpen = !favoritesOpen;
    historyOpen = false;
    if (!favoritesOpen) customFavoriteOpen = false;
  }

  function toggleHistory(event: MouseEvent) {
    event.stopPropagation();
    if (!historyOpen) positionMenu(historyButton, 300);
    historyOpen = !historyOpen;
    favoritesOpen = false;
    customFavoriteOpen = false;
  }

  function positionMenu(anchor: HTMLButtonElement | null, preferredWidth: number) {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(preferredWidth, window.innerWidth - 16);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    menuLeft = Math.min(Math.max(8, rect.left), maxLeft);
    menuTop = rect.bottom + 5;
    menuWidth = width;
  }

  function selectFilter(nextFilter: string) {
    filter = nextFilter;
    filtersByTab.set(activeTabId, nextFilter);
    favoritesOpen = false;
    customFavoriteOpen = false;
    historyOpen = false;
    filterInput?.focus();
  }

  function clearFilter() {
    filter = '';
    filtersByTab.set(activeTabId, '');
    result = null;
    resultSource = '';
    resultTabId = '';
    error = '';
    filterInput?.focus();
  }

  function clearHistory() {
    history = [];
    clearJqHistory();
    historyOpen = false;
  }

  function getFavoriteLabel(favorite: JqFavorite): string {
    return favorite.name || (favorite.labelKey ? $t(favorite.labelKey) : favorite.filter);
  }

  async function saveCurrentFavorite(event: MouseEvent) {
    event.stopPropagation();
    const query = filter.trim();
    if (!query) {
      onToast($t('jq.emptyFilter'), 'info');
      return;
    }
    if (hasJqFavorite(favorites, query)) {
      onToast($t('jq.favoriteExists'), 'info');
      return;
    }

    positionMenu(favoritesButton, 340);
    favoritesOpen = true;
    historyOpen = false;
    await openCustomFavorite();
  }

  async function openCustomFavorite() {
    customFavoriteOpen = true;
    favoriteNameDraft = '';
    favoriteFilterDraft = filter.trim();
    await tick();
    favoriteForm?.scrollIntoView({ block: 'nearest' });
    favoriteNameInput?.focus({ preventScroll: true });
  }

  function cancelCustomFavorite() {
    customFavoriteOpen = false;
    favoriteNameDraft = '';
    favoriteFilterDraft = '';
  }

  function addCustomFavorite() {
    const name = favoriteNameDraft.trim();
    const query = favoriteFilterDraft.trim();
    if (!name) {
      onToast($t('jq.emptyFavoriteName'), 'info');
      favoriteNameInput?.focus();
      return;
    }
    if (!query) {
      onToast($t('jq.emptyFavoriteFilter'), 'info');
      return;
    }
    if (hasJqFavorite(favorites, query)) {
      onToast($t('jq.favoriteExists'), 'info');
      return;
    }

    const next = addJqFavorite(favorites, {
      name,
      filter: query,
    });
    favorites = next;
    saveJqFavorites(next);
    customFavoriteOpen = false;
    favoritesOpen = false;
    favoriteNameDraft = '';
    favoriteFilterDraft = '';
    onToast($t('jq.favoriteSaved'), 'success');
  }

  function deleteFavorite(event: MouseEvent, favorite: JqFavorite) {
    event.stopPropagation();
    const next = removeJqFavorite(favorites, favorite.id);
    favorites = next;
    saveJqFavorites(next);
    onToast($t('jq.favoriteRemoved'), 'success');
  }

  function handleWindowClick(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.jq-menu')) return;
    favoritesOpen = false;
    historyOpen = false;
    customFavoriteOpen = false;
  }

  async function copyOutput() {
    if (!result?.output) return;
    try {
      await navigator.clipboard.writeText(result.output);
      onToast($t('jq.copied'), 'success');
    } catch {
      onToast($t('jq.copyFailed'), 'error');
    }
  }

  function replaceOutput() {
    if (!result) return;
    if (isStale) {
      onToast($t('jq.replaceStale'), 'info');
      return;
    }
    if (!canReplace) return;
    if (!window.confirm($t('jq.confirmReplace'))) return;
    editor?.setValue(result.output);
    onToast($t('jq.replaceSuccess'), 'success');
  }
</script>

<svelte:window onclick={handleWindowClick} />

<div class="jq-panel" data-testid="jq-panel">
  <div class="jq-toolbar">
    <div class="jq-heading">
      <span class="jq-title">jq</span>
      <div class="jq-heading-actions">
        <button
          class="jq-btn jq-btn--compact"
          type="button"
          onclick={saveCurrentFavorite}
          disabled={isRunning || !filter.trim() || isFavorite}
          data-testid="jq-save-favorite"
        >
          {isFavorite ? $t('jq.favorited') : $t('jq.saveFavorite')}
        </button>
        <button
          class="jq-docs-btn"
          type="button"
          onclick={() => openExternalUrl(DOCS_URL)}
          title={$t('jq.docs')}
          aria-label={$t('jq.docs')}
        >
          {$t('jq.docs')}
        </button>
      </div>
    </div>

    <textarea
      class="jq-filter"
      bind:this={filterInput}
      value={filter}
      oninput={handleInput}
      onkeydown={handleKeydown}
      placeholder={$t('jq.placeholder')}
      spellcheck="false"
      rows="2"
      data-testid="jq-filter"
    ></textarea>

    <div class="jq-actions">
      <button
        class="jq-btn jq-btn--primary"
        type="button"
        onclick={() => void run()}
        disabled={isRunning}
        data-testid="jq-run"
      >
        {isRunning ? $t('jq.running') : $t('jq.run')}
      </button>
      <button class="jq-btn" type="button" onclick={clearFilter} disabled={isRunning}>
        {$t('jq.clear')}
      </button>

      <div class="jq-menu-wrap">
        <button
          class="jq-btn"
          class:is-active={favoritesOpen}
          type="button"
          onclick={toggleFavorites}
          bind:this={favoritesButton}
          aria-haspopup="menu"
          aria-expanded={favoritesOpen}
          data-testid="jq-favorites"
        >
          {$t('jq.favorites')}
        </button>
        {#if favoritesOpen}
          <div
            class="jq-menu jq-favorites-menu"
            style={`top: ${menuTop}px; left: ${menuLeft}px; width: ${menuWidth}px;`}
            role="menu"
            tabindex="-1"
            data-testid="jq-favorites-menu"
          >
            {#if favorites.length === 0}
              <div class="jq-menu-empty">{$t('jq.noFavorites')}</div>
            {:else}
              {#each favorites as favorite (favorite.id)}
                <div class="jq-favorite-item">
                  <button
                    class="jq-menu-item jq-favorite-select"
                    type="button"
                    role="menuitem"
                    onclick={() => selectFilter(favorite.filter)}
                  >
                    <span class="jq-menu-label">{getFavoriteLabel(favorite)}</span>
                    <code>{favorite.filter}</code>
                  </button>
                  <button
                    class="jq-favorite-delete"
                    type="button"
                    onclick={(event) => deleteFavorite(event, favorite)}
                    title={$t('jq.deleteFavorite')}
                    aria-label={$t('jq.deleteFavorite')}
                  >
                    ×
                  </button>
                </div>
              {/each}
            {/if}

            <button
              class="jq-menu-clear"
              type="button"
              onclick={() => void openCustomFavorite()}
              data-testid="jq-custom-favorite"
            >
              {$t('jq.customFavorite')}
            </button>

            {#if customFavoriteOpen}
              <div class="jq-favorite-form" bind:this={favoriteForm}>
                <label class="jq-favorite-field">
                  <span>{$t('jq.favoriteName')}</span>
                  <input
                    bind:this={favoriteNameInput}
                    bind:value={favoriteNameDraft}
                    placeholder={$t('jq.favoriteNamePlaceholder')}
                    required
                    data-testid="jq-favorite-name"
                    onkeydown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        addCustomFavorite();
                      }
                    }}
                  />
                </label>
                <label class="jq-favorite-field">
                  <span>{$t('jq.favoriteFilter')}</span>
                  <textarea
                    bind:value={favoriteFilterDraft}
                    rows="2"
                    spellcheck="false"
                    data-testid="jq-favorite-filter"
                  ></textarea>
                </label>
                <div class="jq-favorite-form-actions">
                  <button class="jq-btn" type="button" onclick={cancelCustomFavorite}>
                    {$t('jq.cancel')}
                  </button>
                  <button
                    class="jq-btn jq-btn--primary"
                    type="button"
                    onclick={addCustomFavorite}
                    data-testid="jq-add-favorite"
                  >
                    {$t('jq.addFavorite')}
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/if}
      </div>

      <div class="jq-menu-wrap">
        <button
          class="jq-btn"
          class:is-active={historyOpen}
          type="button"
          onclick={toggleHistory}
          bind:this={historyButton}
          aria-haspopup="menu"
          aria-expanded={historyOpen}
        >
          {$t('jq.history')}
        </button>
        {#if historyOpen}
          <div
            class="jq-menu jq-history-menu"
            style={`top: ${menuTop}px; left: ${menuLeft}px; width: ${menuWidth}px;`}
            role="menu"
            tabindex="-1"
          >
            {#if history.length === 0}
              <div class="jq-menu-empty">{$t('jq.historyEmpty')}</div>
            {:else}
              {#each history as entry}
                <button
                  class="jq-menu-item"
                  type="button"
                  role="menuitem"
                  onclick={() => selectFilter(entry.filter)}
                >
                  <code>{entry.filter}</code>
                </button>
              {/each}
              <button class="jq-menu-clear" type="button" onclick={clearHistory}>
                {$t('jq.clearHistory')}
              </button>
            {/if}
          </div>
        {/if}
      </div>
    </div>

    <div class="jq-options">
      <span class="jq-options-label">{$t('jq.outputMode')}</span>
      <label class="jq-option">
        <input type="radio" bind:group={rawOutput} value={false} />
        <span>{$t('jq.jsonOutput')}</span>
      </label>
      <label class="jq-option">
        <input type="radio" bind:group={rawOutput} value={true} data-testid="jq-raw" />
        <span>{$t('jq.rawOutput')}</span>
      </label>
      {#if !rawOutput}
        <label class="jq-option jq-option--check">
          <input type="checkbox" bind:checked={compact} />
          <span>{$t('jq.compact')}</span>
        </label>
      {/if}
    </div>
  </div>

  {#if result?.precisionWarning}
    <div class="jq-notice jq-notice--warning" data-testid="jq-precision-warning">
      {$t('jq.precisionWarning')}
    </div>
  {/if}

  <div class="jq-result">
    {#if error}
      <div class="jq-error" data-testid="jq-error">
        <div class="jq-error-title">{$t('jq.error')}</div>
        <pre>{error}</pre>
      </div>
    {:else if result}
      <div class="jq-result-head">
        <div class="jq-result-meta">
          <span>{$t('jq.outputCount')}: {result.outputCount}</span>
          <span>{$t('jq.elapsed')}: {result.elapsedMs} ms</span>
        </div>
        <div class="jq-result-actions">
          <button
            class="jq-btn"
            type="button"
            onclick={() => void copyOutput()}
            disabled={!result.output}
          >
            {$t('jq.copy')}
          </button>
          {#if !rawOutput}
            <button
              class="jq-btn"
              type="button"
              onclick={replaceOutput}
              disabled={!canReplace}
              title={isStale ? $t('jq.replaceStale') : $t('jq.replace')}
              data-testid="jq-replace"
            >
              {$t('jq.replace')}
            </button>
          {/if}
        </div>
      </div>

      {#if isStale}
        <div class="jq-notice">{$t('jq.resultStale')}</div>
      {/if}
      {#if result.truncated}
        <div class="jq-notice jq-notice--warning">{$t('jq.truncated')}</div>
      {/if}

      {#if result.output}
        <pre class="jq-output" data-testid="jq-output">{result.output}</pre>
      {:else}
        <div class="jq-empty">{$t('jq.noOutput')}</div>
      {/if}
    {:else}
      <div class="jq-empty">{$t('jq.emptyHint')}</div>
    {/if}
  </div>
</div>

<style>
  .jq-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    overflow: hidden;
    background: var(--bg-primary);
    color: var(--text-primary);
  }

  .jq-toolbar {
    flex-shrink: 0;
    padding: 10px;
    border-bottom: 1px solid var(--border);
    background: var(--bg-secondary);
  }

  .jq-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 7px;
  }

  .jq-heading-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .jq-title {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    font-weight: 700;
    color: var(--accent);
  }

  .jq-docs-btn {
    border: 0;
    background: transparent;
    color: var(--text-tertiary);
    font-size: 11px;
    cursor: pointer;
    padding: 2px 0;
  }

  .jq-docs-btn:hover {
    color: var(--accent);
  }

  .jq-btn.jq-btn--compact {
    padding: 4px 7px;
    font-size: 10px;
  }

  .jq-filter {
    width: 100%;
    min-height: 58px;
    max-height: 160px;
    resize: vertical;
    box-sizing: border-box;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    padding: 7px 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 1.45;
    outline: none;
  }

  .jq-filter:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent);
  }

  .jq-filter::placeholder {
    color: var(--text-tertiary);
  }

  .jq-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
    margin-top: 7px;
  }

  .jq-btn {
    border: 1px solid var(--border);
    border-radius: 5px;
    background: var(--bg-primary);
    color: var(--text-secondary);
    font-size: 11px;
    line-height: 1;
    padding: 6px 8px;
    cursor: pointer;
    white-space: nowrap;
  }

  .jq-btn:hover:not(:disabled),
  .jq-btn.is-active {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, var(--bg-primary));
  }

  .jq-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .jq-btn--primary {
    border-color: var(--accent);
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .jq-btn--primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent) 86%, #000);
    color: #fff;
  }

  .jq-menu-wrap {
    position: relative;
  }

  .jq-menu {
    position: fixed;
    z-index: 50;
    width: min(300px, calc(100vw - 16px));
    max-height: 260px;
    overflow: auto;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--bg-secondary);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
  }

  .jq-favorites-menu {
    max-height: min(420px, calc(100vh - 80px));
  }

  .jq-menu-item,
  .jq-menu-clear {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-secondary);
    padding: 6px 7px;
    text-align: left;
    cursor: pointer;
    font-size: 11px;
  }

  .jq-menu-item:hover,
  .jq-menu-clear:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .jq-menu-label {
    flex-shrink: 0;
  }

  .jq-menu-item code {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-tertiary);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }

  .jq-menu-empty {
    padding: 10px;
    color: var(--text-tertiary);
    font-size: 11px;
    text-align: center;
  }

  .jq-menu-clear {
    justify-content: center;
    margin-top: 3px;
    border-top: 1px solid var(--border);
    border-radius: 0 0 5px 5px;
    color: var(--text-tertiary);
  }

  .jq-favorite-item {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .jq-favorite-select {
    flex: 1;
    min-width: 0;
  }

  .jq-favorite-select code {
    max-width: 180px;
  }

  .jq-favorite-delete {
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-tertiary);
    font-size: 15px;
    line-height: 1;
    cursor: pointer;
  }

  .jq-favorite-delete:hover {
    background: color-mix(in srgb, #ef4444 12%, transparent);
    color: #ef4444;
  }

  .jq-favorite-form {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin-top: 4px;
    padding: 8px 6px 6px;
    border-top: 1px solid var(--border);
  }

  .jq-favorite-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
    color: var(--text-tertiary);
    font-size: 10px;
  }

  .jq-favorite-field input,
  .jq-favorite-field textarea {
    box-sizing: border-box;
    width: 100%;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-primary);
    color: var(--text-primary);
    padding: 5px 6px;
    font-family: inherit;
    font-size: 11px;
    outline: none;
  }

  .jq-favorite-field textarea {
    min-height: 44px;
    resize: vertical;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }

  .jq-favorite-field input:focus,
  .jq-favorite-field textarea:focus {
    border-color: var(--accent);
  }

  .jq-favorite-form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 5px;
  }

  .jq-options {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-top: 8px;
    color: var(--text-secondary);
    font-size: 11px;
  }

  .jq-options-label {
    color: var(--text-tertiary);
  }

  .jq-option {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
  }

  .jq-option input {
    margin: 0;
    accent-color: var(--accent);
  }

  .jq-option--check {
    margin-left: auto;
  }

  .jq-notice {
    flex-shrink: 0;
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
    background: color-mix(in srgb, var(--accent) 8%, var(--bg-primary));
    color: var(--text-secondary);
    font-size: 11px;
    line-height: 1.45;
  }

  .jq-notice--warning {
    background: color-mix(in srgb, #f59e0b 12%, var(--bg-primary));
    color: color-mix(in srgb, #b45309 70%, var(--text-primary));
  }

  .jq-result {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow: auto;
  }

  .jq-result-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 7px 10px;
    border-bottom: 1px solid var(--border);
    background: var(--bg-secondary);
    font-size: 11px;
  }

  .jq-result-meta {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--text-tertiary);
    white-space: nowrap;
  }

  .jq-result-actions {
    display: flex;
    gap: 5px;
  }

  .jq-output,
  .jq-error pre {
    margin: 0;
    padding: 10px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text-primary);
  }

  .jq-output {
    flex: 1;
    min-height: 0;
  }

  .jq-error {
    padding: 10px;
    color: #ef4444;
  }

  .jq-error-title {
    margin-bottom: 5px;
    font-size: 11px;
    font-weight: 700;
  }

  .jq-error pre {
    padding: 0;
    color: inherit;
    font-size: 11px;
  }

  .jq-empty {
    padding: 18px 12px;
    color: var(--text-tertiary);
    font-size: 11px;
    text-align: center;
  }
</style>
