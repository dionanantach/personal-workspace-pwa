import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { escapeHtml, getHostname, safeUrl } from '../pwa/js/sanitize.js';
import { isValidGasUrl } from '../pwa/js/api.js';
import { WorkspaceStore, todayIsoDate } from '../pwa/js/state.js';
import { NAV_ITEMS, renderMainView, renderNavigation } from '../pwa/js/ui.js';

// Minimal localStorage mock for Node test environment
const memoryStorage = new Map();
globalThis.localStorage = {
  getItem: (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
  setItem: (k, v) => memoryStorage.set(k, String(v)),
  removeItem: (k) => memoryStorage.delete(k)
};

test('escapeHtml neutralizes HTML injection characters', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml("O'Reilly & Co"), 'O&#39;Reilly &amp; Co');
});

test('safeUrl permits https/http/mailto and blocks javascript/data/relative URLs', () => {
  assert.equal(safeUrl('https://script.google.com/macros/s/abc/exec'), 'https://script.google.com/macros/s/abc/exec');
  assert.equal(safeUrl('mailto:test@example.com'), 'mailto:test@example.com');
  assert.equal(safeUrl('javascript:alert(1)'), '#');
  assert.equal(safeUrl('data:text/html,<script>alert(1)</script>'), '#');
  assert.equal(safeUrl('/relative/path'), '#');
});

test('getHostname extracts clean hostname', () => {
  assert.equal(getHostname('https://www.github.com/dionanantach'), 'github.com');
  assert.equal(getHostname('javascript:void(0)'), 'link');
});

test('isValidGasUrl accepts only https://script.google.com URLs', () => {
  assert.equal(isValidGasUrl('https://script.google.com/macros/s/AKfycb123/exec'), true);
  assert.equal(isValidGasUrl('http://script.google.com/macros/s/AKfycb123/exec'), false);
  assert.equal(isValidGasUrl('https://evil.example.com/exec'), false);
});

test('WorkspaceStore CRUD, habit toggle, and offline queue work reliably', () => {
  memoryStorage.clear();
  const store = new WorkspaceStore();
  const initialCount = store.data.tasks.length;

  const task = store.upsertLocal('tasks', { title: 'Test Task', status: 'todo', priority: 'high' });
  assert.equal(store.data.tasks.length, initialCount + 1);
  assert.equal(task.title, 'Test Task');

  store.upsertLocal('tasks', { id: task.id, status: 'done' });
  const updated = store.data.tasks.find((t) => t.id === task.id);
  assert.equal(updated.status, 'done');

  const today = todayIsoDate();
  const habit = store.upsertLocal('habits', { name: 'Read', completedDates: [] });
  const toggledOn = store.toggleHabitLocal(habit.id, today);
  assert.deepEqual(toggledOn.completedDates, [today]);
  const toggledOff = store.toggleHabitLocal(habit.id, today);
  assert.deepEqual(toggledOff.completedDates, []);

  store.enqueueOp({ action: 'delete', entity: 'tasks', id: task.id });
  assert.equal(store.queue.length, 1);
  store.clearQueue();
  assert.equal(store.queue.length, 0);

  store.deleteLocal('tasks', task.id);
  assert.equal(store.data.tasks.length, initialCount);
});

test('PWA manifest and service worker reference existing files', () => {
  const manifest = JSON.parse(fs.readFileSync('pwa/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const iconPath = path.join('pwa', icon.src.replace(/^\.\//, ''));
    assert.equal(fs.existsSync(iconPath), true, `Missing icon ${iconPath}`);
  }
  assert.equal(fs.existsSync('pwa/sw.js'), true);
});

test('GAS Secrets.gs is gitignored and appsscript.json has webapp config', () => {
  const gitignore = fs.readFileSync('.gitignore', 'utf8');
  assert.equal(gitignore.includes('gas/Secrets.gs'), true);

  const manifest = JSON.parse(fs.readFileSync('gas/appsscript.json', 'utf8'));
  assert.equal(manifest.runtimeVersion, 'V8');
  assert.equal(Boolean(manifest.webapp), true);
});

test('index.html contains all required shell IDs and all 6 UI views render without errors', () => {
  const html = fs.readFileSync('pwa/index.html', 'utf8');
  const requiredIds = [
    'main-content', 'breadcrumb-view', 'mobile-drawer', 'drawer-open', 'drawer-close',
    'sidebar-sync-pill', 'theme-quick-toggle', 'install-pwa-btn', 'toast-region',
    'task-dialog', 'note-dialog', 'bookmark-dialog', 'habit-dialog',
    'settings-dialog', 'confirm-dialog', 'command-dialog'
  ];
  for (const id of requiredIds) {
    assert.equal(html.includes(`id="${id}"`), true, `Missing id="${id}" in pwa/index.html`);
  }

  memoryStorage.clear();
  const store = new WorkspaceStore();
  const mainEl = { innerHTML: '', querySelector: () => null };
  const crumbEl = { textContent: '' };
  globalThis.CSS = { escape: (s) => String(s) };
  globalThis.document = {
    getElementById: (id) => (id === 'main-content' ? mainEl : id === 'breadcrumb-view' ? crumbEl : null),
    querySelectorAll: () => []
  };

  for (const nav of NAV_ITEMS) {
    mainEl.innerHTML = '';
    renderNavigation(store, nav.id);
    renderMainView({
      store,
      activeView: nav.id,
      uiState: { taskLayout: 'kanban' },
      timerState: { mode: 'focus', running: false, remainingSeconds: 1500, totalSeconds: 1500, progress: 0 }
    });
    assert.equal(mainEl.innerHTML.length > 100, true, `View ${nav.id} rendered empty`);
  }
});
