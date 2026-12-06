/**
 * app.js
 * Main PWA controller: routing, theme management, Apps Script sync,
 * offline queue flushing, native <dialog> modals & mobile drawer, and service worker registration.
 */

import { checkGasHealth, gasGet, gasPost, isValidGasUrl } from './api.js?v=3';
import { escapeHtml } from './sanitize.js?v=3';
import { createId, todayIsoDate, WorkspaceStore } from './state.js?v=3';
import { FocusTimer, formatClock, TIMER_PRESETS } from './timer.js?v=3';
import { renderMainView, renderNavigation } from './ui.js?v=3';

const store = new WorkspaceStore();
let activeView = 'overview';
let deferredInstallPrompt = null;

const uiState = {
  taskSearch: '',
  taskPriority: 'all',
  taskLayout: 'kanban',
  noteSearch: '',
  bookmarkSearch: '',
  gmailUnreadOnly: false
};

let timerState = {
  mode: 'focus',
  running: false,
  remainingSeconds: TIMER_PRESETS.focus.minutes * 60,
  totalSeconds: TIMER_PRESETS.focus.minutes * 60,
  progress: 0
};

const timer = new FocusTimer({
  onTick(next) {
    timerState = next;
    const clockEl = document.getElementById('timer-clock-display');
    const circleEl = document.getElementById('timer-progress-circle');
    if (clockEl) clockEl.textContent = formatClock(next.remainingSeconds);
    if (circleEl) {
      const circumference = 2 * Math.PI * 92;
      circleEl.setAttribute('stroke-dashoffset', String(circumference * (1 - next.progress)));
    }
  },
  async onComplete(session) {
    showToast(`Completed ${session.minutes}m ${TIMER_PRESETS[session.mode].label}!`);
    await persistFocusSession(session);
  }
});

// =========================================================================
// Theme Management (per Modern Web Guidance dark-mode-toggle)
// =========================================================================
const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');

function getSystemScheme() {
  return darkMedia.matches ? 'dark' : 'light';
}

function getEffectiveScheme() {
  const stored = safeGetLocal('color-scheme');
  if (stored === 'light' || stored === 'dark') return stored;
  return getSystemScheme();
}

function applyThemePreference(mode) {
  if (mode === 'light' || mode === 'dark') {
    safeSetLocal('color-scheme', mode);
    colorSchemeMeta.content = mode;
  } else {
    safeRemoveLocal('color-scheme');
    colorSchemeMeta.content = 'light dark';
  }
  updateThemeLabels();
}

function toggleQuickTheme() {
  const current = getEffectiveScheme();
  const target = current === 'dark' ? 'light' : 'dark';
  if (target === getSystemScheme()) {
    applyThemePreference('system');
  } else {
    applyThemePreference(target);
  }
}

function updateThemeLabels() {
  const sysEl = document.getElementById('theme-system-label');
  if (sysEl) {
    sysEl.textContent = `System (${getSystemScheme()})`;
  }
  const stored = safeGetLocal('color-scheme') || 'system';
  const radio = document.querySelector(`input[name="themeMode"][value="${stored}"]`);
  if (radio) radio.checked = true;
}

window.addEventListener('storage', (e) => {
  if (e.key === 'color-scheme') {
    colorSchemeMeta.content = e.newValue ?? 'light dark';
    updateThemeLabels();
  }
});

darkMedia.addEventListener('change', () => {
  updateThemeLabels();
});

function safeGetLocal(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}
function safeSetLocal(k, v) {
  try { localStorage.setItem(k, v); } catch {}
}
function safeRemoveLocal(k) {
  try { localStorage.removeItem(k); } catch {}
}

// =========================================================================
// Dialogs & Mobile Navigation Drawer
// =========================================================================
function initDialogFallbacks() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e, dialog); });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) dialog.close();
      });
    });
  }

  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });
  });

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-dialog');
      document.getElementById(id)?.close();
    });
  });
}

function initMobileDrawer() {
  const drawer = document.getElementById('mobile-drawer');
  const openBtn = document.getElementById('drawer-open');
  const closeBtn = document.getElementById('drawer-close');
  if (!drawer || !openBtn || !closeBtn) return;

  const scroller = drawer.querySelector('.Drawer-scroller');
  const sheet = drawer.querySelector('.Drawer-sheet');

  async function openDrawer() {
    drawer.showModal();
    if (!CSS.supports('scroll-initial-target', 'nearest')) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    scroller.scrollTo({ left: 0, behavior: 'auto' });
  }

  function closeDrawer() {
    scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' });
  }

  if (!CSS.supports('animation-timeline: scroll()')) {
    scroller.addEventListener('scroll', () => {
      const ratio = 1 - scroller.scrollLeft / Math.max(1, sheet.offsetWidth);
      drawer.style.setProperty('--drawer-backdrop', String(Math.max(0, Math.min(1, ratio))));
    });
  }

  const threshold = Math.max(0.001, 1 / Math.max(320, window.innerWidth));
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.at(-1);
      if (!entry) return;
      if (entry.intersectionRatio < threshold && drawer.open) {
        drawer.close();
        openBtn.setAttribute('aria-expanded', 'false');
      }
      if (entry.intersectionRatio >= 0.99) {
        openBtn.setAttribute('aria-expanded', 'true');
      }
    },
    { root: drawer, threshold: [threshold, 1] }
  );
  observer.observe(sheet);

  openBtn.addEventListener('click', openDrawer);
  closeBtn.addEventListener('click', closeDrawer);
  drawer.addEventListener('click', (e) => {
    if (!sheet.contains(e.target)) closeDrawer();
  });
  drawer.addEventListener('cancel', (e) => {
    if (e.cancelable) {
      e.preventDefault();
      closeDrawer();
    }
  });

  window.__closeMobileDrawer = closeDrawer;
}

// =========================================================================
// Toast & Confirmation Helper
// =========================================================================
function showToast(message) {
  const region = document.getElementById('toast-region');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  region.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function confirmAction(title, message) {
  return new Promise((resolve) => {
    const dialog = document.getElementById('confirm-dialog');
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    const onClose = () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.returnValue = '';
      dialog.removeEventListener('close', onClose);
      resolve(confirmed);
    };
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

// =========================================================================
// Sync Engine (Apps Script + Offline Queue)
// =========================================================================
function setSyncStatus(mode, label) {
  const pill = document.getElementById('sidebar-sync-pill');
  if (!pill) return;
  pill.className = `sync-pill is-${mode}`;
  pill.querySelector('.sync-label').textContent = label;
}

async function syncWithAppsScript({ showFeedback = false } = {}) {
  if (!store.isConfigured()) {
    setSyncStatus('local', 'Local');
    return;
  }
  if (!navigator.onLine) {
    setSyncStatus('offline', `Offline (${store.queue.length})`);
    return;
  }

  setSyncStatus('syncing', 'Syncing…');
  try {
    if (store.queue.length > 0) {
      await gasPost(store.config.gasUrl, store.config.workspaceKey, 'syncBatch', {
        operations: store.queue
      });
      store.clearQueue();
    }

    const res = await gasGet(store.config.gasUrl, store.config.workspaceKey, 'bootstrap', { days: 7 });
    store.replaceRemoteData(res.data, res.workspace, res.googleHub);
    setSyncStatus('connected', 'Synced');
    if (showFeedback) showToast('Workspace synced with Google Apps Script.');
  } catch (err) {
    setSyncStatus('offline', 'Sync error');
    if (showFeedback) showToast(`Sync failed: ${err.message}`);
  }
}

async function commitMutation(op) {
  if (!store.isConfigured()) {
    setSyncStatus('local', 'Local');
    return;
  }

  if (!navigator.onLine) {
    store.enqueueOp(op);
    setSyncStatus('offline', `Offline (${store.queue.length})`);
    showToast('Saved offline. Will sync automatically when back online.');
    return;
  }

  setSyncStatus('syncing', 'Saving…');
  try {
    await gasPost(store.config.gasUrl, store.config.workspaceKey, op.action, op);
    setSyncStatus('connected', 'Synced');
  } catch {
    store.enqueueOp(op);
    setSyncStatus('offline', `Queued (${store.queue.length})`);
    showToast('Saved locally; queued for next sync.');
  }
}

async function persistFocusSession(session) {
  const payload = { ...session, id: createId('focus') };
  store.upsertLocal('focusLogs', payload);
  await commitMutation({ action: 'logFocus', payload });
}

// =========================================================================
// Rendering & View Navigation
// =========================================================================
function computeInitials(name) {
  const parts = String(name || 'DA').trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(parts[0] || 'W').slice(0, 2).toUpperCase();
}

function renderAll() {
  const owner = store.config.ownerName || 'Personal';
  const title = store.config.workspaceTitle || 'Personal Workspace';
  const initials = computeInitials(owner);

  document.querySelectorAll('[data-brand-title]').forEach((el) => {
    el.textContent = title;
  });
  document.querySelectorAll('[data-brand-owner]').forEach((el) => {
    el.textContent = owner;
  });
  document.querySelectorAll('[data-user-initials]').forEach((el) => {
    el.textContent = initials;
  });
  document.querySelectorAll('[data-user-email]').forEach((el) => {
    el.textContent = store.meta.ownerEmail || (store.isConfigured() ? 'Apps Script linked' : 'Local Mode');
  });

  renderNavigation(store, activeView);
  renderMainView({ store, activeView, uiState, timerState });
}

function navigateTo(viewId) {
  activeView = viewId;
  renderAll();
  if (typeof window.__closeMobileDrawer === 'function') {
    const drawer = document.getElementById('mobile-drawer');
    if (drawer?.open) window.__closeMobileDrawer();
  }
}

// =========================================================================
// Modal Editors & Form Validation
// =========================================================================
function bindFormValidation(form) {
  const inputs = form.querySelectorAll('input[required], input[type="url"], textarea[required]');
  inputs.forEach((input) => {
    input.addEventListener('blur', () => validateField(input));
    input.addEventListener('input', () => clearFieldError(input));
  });
}

function validateField(input) {
  const errEl = document.getElementById(`${input.id}-error`);
  if (!input.checkValidity()) {
    input.setAttribute('aria-invalid', 'true');
    if (errEl) errEl.textContent = input.validationMessage;
    return false;
  }
  clearFieldError(input);
  return true;
}

function clearFieldError(input) {
  input.removeAttribute('aria-invalid');
  const errEl = document.getElementById(`${input.id}-error`);
  if (errEl) errEl.textContent = '';
}

function validateForm(form) {
  let firstInvalid = null;
  const fields = form.querySelectorAll('input, textarea, select');
  for (const field of fields) {
    if (!field.checkValidity()) {
      validateField(field);
      firstInvalid ??= field;
    }
  }
  if (firstInvalid) {
    firstInvalid.focus();
    return false;
  }
  return true;
}

function openTaskModal(task = null) {
  const form = document.getElementById('task-form');
  form.reset();
  form.querySelectorAll('[aria-invalid]').forEach(clearFieldError);
  document.getElementById('task-dialog-title').textContent = task ? 'Edit Task' : 'New Task';
  document.getElementById('task-id').value = task?.id || '';
  document.getElementById('task-title').value = task?.title || '';
  document.getElementById('task-desc').value = task?.description || '';
  document.getElementById('task-status').value = task?.status || 'todo';
  document.getElementById('task-priority').value = task?.priority || 'medium';
  document.getElementById('task-category').value = task?.category || 'Personal';
  document.getElementById('task-due').value = task?.dueDate || todayIsoDate();
  document.getElementById('task-dialog').showModal();
}

function openNoteModal(note = null) {
  const form = document.getElementById('note-form');
  form.reset();
  form.querySelectorAll('[aria-invalid]').forEach(clearFieldError);
  document.getElementById('note-dialog-title').textContent = note ? 'Edit Note' : 'New Note';
  document.getElementById('note-id').value = note?.id || '';
  document.getElementById('note-title').value = note?.title || '';
  document.getElementById('note-tag').value = note?.tag || 'General';
  document.getElementById('note-color').value = note?.color || 'slate';
  document.getElementById('note-content').value = note?.content || '';
  document.getElementById('note-pinned').checked = Boolean(note?.pinned);
  document.getElementById('note-dialog').showModal();
}

function openBookmarkModal(bm = null) {
  const form = document.getElementById('bookmark-form');
  form.reset();
  form.querySelectorAll('[aria-invalid]').forEach(clearFieldError);
  document.getElementById('bookmark-dialog-title').textContent = bm ? 'Edit Bookmark' : 'Add Bookmark';
  document.getElementById('bookmark-id').value = bm?.id || '';
  document.getElementById('bookmark-title').value = bm?.title || '';
  document.getElementById('bookmark-url').value = bm?.url || 'https://';
  document.getElementById('bookmark-category').value = bm?.category || 'Tools';
  document.getElementById('bookmark-desc').value = bm?.description || '';
  document.getElementById('bookmark-pinned').checked = Boolean(bm?.pinned);
  document.getElementById('bookmark-dialog').showModal();
}

function openHabitModal(habit = null) {
  const form = document.getElementById('habit-form');
  form.reset();
  form.querySelectorAll('[aria-invalid]').forEach(clearFieldError);
  document.getElementById('habit-dialog-title').textContent = habit ? 'Edit Habit' : 'New Habit';
  document.getElementById('habit-id').value = habit?.id || '';
  document.getElementById('habit-name').value = habit?.name || '';
  document.getElementById('habit-target').value = String(habit?.targetPerWeek || 5);
  document.getElementById('habit-color').value = habit?.color || 'emerald';
  document.getElementById('habit-dialog').showModal();
}

function openSettingsModal() {
  document.getElementById('setting-owner-name').value = store.config.ownerName || '';
  document.getElementById('setting-workspace-title').value = store.config.workspaceTitle || '';
  document.getElementById('setting-gas-url').value = store.config.gasUrl || '';
  document.getElementById('setting-gas-key').value = store.config.workspaceKey || '';
  document.getElementById('connection-status-msg').textContent = '';
  updateThemeLabels();
  document.getElementById('settings-dialog').showModal();
}

// =========================================================================
// Command Palette
// =========================================================================
function openCommandPalette() {
  const dialog = document.getElementById('command-dialog');
  const input = document.getElementById('command-input');
  input.value = '';
  renderCommandResults('');
  dialog.showModal();
}

function renderCommandResults(query) {
  const list = document.getElementById('command-results');
  const q = query.trim().toLowerCase();

  const entries = [
    { label: 'Create New Task', type: 'Action', run: () => openTaskModal() },
    { label: 'Create New Note', type: 'Action', run: () => openNoteModal() },
    { label: 'Add Bookmark', type: 'Action', run: () => openBookmarkModal() },
    { label: 'Sync with Google Apps Script', type: 'Action', run: () => syncWithAppsScript({ showFeedback: true }) },
    { label: 'Open Settings', type: 'Action', run: () => openSettingsModal() },
    ...store.data.tasks.map((t) => ({ label: t.title, type: `Task (${t.status})`, run: () => { navigateTo('tasks'); openTaskModal(t); } })),
    ...store.data.notes.map((n) => ({ label: n.title, type: `Note (${n.tag})`, run: () => { navigateTo('notes'); openNoteModal(n); } })),
    ...store.data.bookmarks.map((b) => ({ label: b.title, type: 'Bookmark', run: () => window.open(b.url, '_blank', 'noopener,noreferrer') }))
  ];

  const matched = entries.filter((e) => !q || `${e.label} ${e.type}`.toLowerCase().includes(q)).slice(0, 12);
  list.innerHTML = matched.map((item, idx) => `
    <li>
      <button type="button" class="command-item" data-cmd-idx="${idx}">
        <span>${escapeHtml(item.label)}</span>
        <span class="pill">${escapeHtml(item.type)}</span>
      </button>
    </li>
  `).join('') || '<li class="empty-state">No matching commands or items.</li>';

  list._items = matched;
}

// =========================================================================
// Event Wiring
// =========================================================================
function wireGlobalEvents() {
  document.addEventListener('click', async (e) => {
    const viewBtn = e.target.closest('[data-view-target]');
    if (viewBtn) {
      navigateTo(viewBtn.getAttribute('data-view-target'));
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.getAttribute('data-action');
      if (action === 'new-task') openTaskModal();
      else if (action === 'new-note') openNoteModal();
      else if (action === 'new-bookmark') openBookmarkModal();
      else if (action === 'new-habit') openHabitModal();
      else if (action === 'open-settings') openSettingsModal();
      else if (action === 'open-command') openCommandPalette();
      else if (action === 'sync-now') await syncWithAppsScript({ showFeedback: true });
      return;
    }

    const cycleBtn = e.target.closest('[data-cycle-task]');
    if (cycleBtn) {
      const id = cycleBtn.getAttribute('data-cycle-task');
      const nextStatus = cycleBtn.getAttribute('data-next-status');
      const task = store.data.tasks.find((t) => String(t.id) === String(id));
      if (task) {
        const updated = store.upsertLocal('tasks', { ...task, status: nextStatus });
        await commitMutation({ action: 'upsert', entity: 'tasks', payload: updated });
      }
      return;
    }

    const editBtn = e.target.closest('[data-edit-entity]');
    if (editBtn) {
      const entity = editBtn.getAttribute('data-edit-entity');
      const id = editBtn.getAttribute('data-id');
      const item = (store.data[entity] || []).find((i) => String(i.id) === String(id));
      if (!item) return;
      if (entity === 'tasks') openTaskModal(item);
      else if (entity === 'notes') openNoteModal(item);
      else if (entity === 'bookmarks') openBookmarkModal(item);
      else if (entity === 'habits') openHabitModal(item);
      return;
    }

    const delBtn = e.target.closest('[data-delete-entity]');
    if (delBtn) {
      const entity = delBtn.getAttribute('data-delete-entity');
      const id = delBtn.getAttribute('data-id');
      const ok = await confirmAction('Delete Item', 'This action removes the item from your workspace and Google Sheet.');
      if (!ok) return;
      store.deleteLocal(entity, id);
      await commitMutation({ action: 'delete', entity, id });
      showToast('Deleted item.');
      return;
    }

    const habitBtn = e.target.closest('button[data-toggle-habit]');
    if (habitBtn) {
      const id = habitBtn.getAttribute('data-toggle-habit');
      const date = habitBtn.getAttribute('data-date') || todayIsoDate();
      store.toggleHabitLocal(id, date);
      await commitMutation({ action: 'toggleHabit', id, date });
      return;
    }

    const layoutBtn = e.target.closest('[data-set-task-layout]');
    if (layoutBtn) {
      uiState.taskLayout = layoutBtn.getAttribute('data-set-task-layout');
      renderAll();
      return;
    }

    if (e.target.closest('[data-toggle-gmail-unread]')) {
      uiState.gmailUnreadOnly = !uiState.gmailUnreadOnly;
      renderAll();
      return;
    }

    const timerModeBtn = e.target.closest('[data-timer-mode]');
    if (timerModeBtn) {
      timer.setMode(timerModeBtn.getAttribute('data-timer-mode'));
      renderAll();
      return;
    }

    if (e.target.closest('[data-timer-toggle]')) {
      if (timerState.running) timer.pause();
      else timer.start();
      renderAll();
      return;
    }

    if (e.target.closest('[data-timer-reset]')) {
      timer.reset();
      renderAll();
      return;
    }

    if (e.target.closest('[data-timer-log]')) {
      timer.finish();
      renderAll();
      return;
    }

    const cmdBtn = e.target.closest('[data-cmd-idx]');
    if (cmdBtn) {
      const list = document.getElementById('command-results');
      const entry = list._items?.[Number(cmdBtn.getAttribute('data-cmd-idx'))];
      document.getElementById('command-dialog').close();
      entry?.run();
    }
  });

  document.addEventListener('change', async (e) => {
    const taskToggle = e.target.closest('input[data-toggle-task]');
    if (taskToggle) {
      const id = taskToggle.getAttribute('data-toggle-task');
      const task = store.data.tasks.find((t) => String(t.id) === String(id));
      if (task) {
        const nextStatus = taskToggle.checked ? 'done' : 'todo';
        const updated = store.upsertLocal('tasks', { ...task, status: nextStatus });
        await commitMutation({ action: 'upsert', entity: 'tasks', payload: updated });
      }
      return;
    }

    const habitChk = e.target.closest('input[data-toggle-habit]');
    if (habitChk) {
      const id = habitChk.getAttribute('data-toggle-habit');
      const date = habitChk.getAttribute('data-date') || todayIsoDate();
      store.toggleHabitLocal(id, date);
      await commitMutation({ action: 'toggleHabit', id, date });
      return;
    }

    if (e.target.id === 'task-prio-filter') {
      uiState.taskPriority = e.target.value;
      renderAll();
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'task-search-input') {
      uiState.taskSearch = e.target.value;
      renderAll();
      document.getElementById('task-search-input')?.focus();
    } else if (e.target.id === 'note-search-input') {
      uiState.noteSearch = e.target.value;
      renderAll();
      document.getElementById('note-search-input')?.focus();
    } else if (e.target.id === 'bookmark-search-input') {
      uiState.bookmarkSearch = e.target.value;
      renderAll();
      document.getElementById('bookmark-search-input')?.focus();
    } else if (e.target.id === 'focus-task-label') {
      timer.setTaskTitle(e.target.value);
    } else if (e.target.id === 'command-input') {
      renderCommandResults(e.target.value);
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'quick-task-form') {
      e.preventDefault();
      const input = document.getElementById('quick-task-input');
      const title = input.value.trim();
      if (!title) return;
      const item = store.upsertLocal('tasks', {
        title,
        status: 'todo',
        priority: 'medium',
        category: 'Personal',
        dueDate: todayIsoDate()
      });
      input.value = '';
      showToast('Task added.');
      await commitMutation({ action: 'upsert', entity: 'tasks', payload: item });
      return;
    }

    if (e.target.id === 'task-form') {
      e.preventDefault();
      if (!validateForm(e.target)) return;
      const fd = new FormData(e.target);
      const item = store.upsertLocal('tasks', {
        id: fd.get('id') || undefined,
        title: String(fd.get('title')).trim(),
        description: String(fd.get('description') || ''),
        status: String(fd.get('status') || 'todo'),
        priority: String(fd.get('priority') || 'medium'),
        category: String(fd.get('category') || 'Personal'),
        dueDate: String(fd.get('dueDate') || '')
      });
      document.getElementById('task-dialog').close();
      showToast('Task saved.');
      await commitMutation({ action: 'upsert', entity: 'tasks', payload: item });
      return;
    }

    if (e.target.id === 'note-form') {
      e.preventDefault();
      if (!validateForm(e.target)) return;
      const fd = new FormData(e.target);
      const item = store.upsertLocal('notes', {
        id: fd.get('id') || undefined,
        title: String(fd.get('title')).trim(),
        tag: String(fd.get('tag') || 'General'),
        color: String(fd.get('color') || 'slate'),
        content: String(fd.get('content') || ''),
        pinned: document.getElementById('note-pinned').checked
      });
      document.getElementById('note-dialog').close();
      showToast('Note saved.');
      await commitMutation({ action: 'upsert', entity: 'notes', payload: item });
      return;
    }

    if (e.target.id === 'bookmark-form') {
      e.preventDefault();
      if (!validateForm(e.target)) return;
      const fd = new FormData(e.target);
      const item = store.upsertLocal('bookmarks', {
        id: fd.get('id') || undefined,
        title: String(fd.get('title')).trim(),
        url: String(fd.get('url')).trim(),
        category: String(fd.get('category') || 'Tools'),
        description: String(fd.get('description') || ''),
        pinned: document.getElementById('bookmark-pinned').checked
      });
      document.getElementById('bookmark-dialog').close();
      showToast('Bookmark saved.');
      await commitMutation({ action: 'upsert', entity: 'bookmarks', payload: item });
      return;
    }

    if (e.target.id === 'habit-form') {
      e.preventDefault();
      if (!validateForm(e.target)) return;
      const fd = new FormData(e.target);
      const item = store.upsertLocal('habits', {
        id: fd.get('id') || undefined,
        name: String(fd.get('name')).trim(),
        targetPerWeek: Number(fd.get('targetPerWeek') || 5),
        color: String(fd.get('color') || 'emerald')
      });
      document.getElementById('habit-dialog').close();
      showToast('Habit saved.');
      await commitMutation({ action: 'upsert', entity: 'habits', payload: item });
      return;
    }

    if (e.target.id === 'settings-form') {
      e.preventDefault();
      const fd = new FormData(e.target);
      const themeMode = String(fd.get('themeMode') || 'system');
      applyThemePreference(themeMode);
      store.updateConfig({
        ownerName: String(fd.get('ownerName') || 'Personal').trim(),
        workspaceTitle: String(fd.get('workspaceTitle') || 'Personal Workspace').trim(),
        gasUrl: String(fd.get('gasUrl') || '').trim(),
        workspaceKey: String(fd.get('workspaceKey') || '').trim()
      });
      document.getElementById('settings-dialog').close();
      showToast('Settings saved.');
      await syncWithAppsScript({ showFeedback: store.isConfigured() });
    }
  });

  document.getElementById('theme-quick-toggle')?.addEventListener('click', toggleQuickTheme);

  document.getElementById('toggle-key-visibility')?.addEventListener('click', (e) => {
    const input = document.getElementById('setting-gas-key');
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-pressed', String(isHidden));
    e.currentTarget.textContent = isHidden ? 'Hide' : 'Show';
  });

  document.getElementById('test-gas-btn')?.addEventListener('click', async () => {
    const url = document.getElementById('setting-gas-url').value.trim();
    const key = document.getElementById('setting-gas-key').value.trim();
    const msgEl = document.getElementById('connection-status-msg');
    if (!isValidGasUrl(url)) {
      msgEl.textContent = 'Enter a valid https://script.google.com/.../exec URL.';
      return;
    }
    msgEl.textContent = 'Testing connection…';
    try {
      await checkGasHealth(url);
      if (!key) {
        msgEl.textContent = 'Web App reachable! Enter your Workspace Key to sync.';
        return;
      }
      const boot = await gasGet(url, key, 'bootstrap', { days: 7 });
      msgEl.textContent = `Connected! Sheet DB ready (${boot.data.tasks.length} tasks).`;
    } catch (err) {
      msgEl.textContent = `Error: ${err.message}`;
    }
  });

  document.getElementById('export-backup-btn')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), data: store.data }, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `personal-workspace-backup-${todayIsoDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Keyboard shortcuts: Cmd/Ctrl+K or '/' (when not typing in a field)
  document.addEventListener('keydown', (e) => {
    const target = e.target;
    const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCommandPalette();
    } else if (!isTyping && e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      openCommandPalette();
    }
  });

  window.addEventListener('online', () => {
    syncWithAppsScript({ showFeedback: true });
  });
  window.addEventListener('offline', () => {
    setSyncStatus('offline', 'Offline');
  });
}

// =========================================================================
// PWA Service Worker & Install Prompt
// =========================================================================
function initPwa() {
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
  }

  const installBtn = document.getElementById('install-pwa-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn) installBtn.hidden = false;
  });

  installBtn?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.hidden = true;
  });
}

function handleQueryParams() {
  const params = new URLSearchParams(window.location.search);
  const gasUrl = params.get('gasUrl');
  const key = params.get('key');
  const view = params.get('view');
  const action = params.get('action');

  if (gasUrl && isValidGasUrl(gasUrl) && key) {
    store.updateConfig({ gasUrl: gasUrl.trim(), workspaceKey: key.trim() });
    params.delete('gasUrl');
    params.delete('key');
    const cleanSearch = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`);
  }

  if (view && ['overview', 'tasks', 'notes', 'bookmarks', 'focus', 'google'].includes(view)) {
    activeView = view;
  }
  if (action === 'new-task') setTimeout(() => openTaskModal(), 50);
  if (action === 'new-note') setTimeout(() => openNoteModal(), 50);
}

// =========================================================================
// Boot
// =========================================================================
initDialogFallbacks();
initMobileDrawer();
initPwa();
wireGlobalEvents();
['task-form', 'note-form', 'bookmark-form', 'habit-form'].forEach((id) => {
  const f = document.getElementById(id);
  if (f) bindFormValidation(f);
});
handleQueryParams();
updateThemeLabels();
store.subscribe(() => renderAll());
renderAll();
syncWithAppsScript();
