/**
 * state.js
 * Central reactive store with localStorage persistence and offline mutation queue.
 */

const STORAGE_DATA_KEY = 'pw_workspace_data_v1';
const STORAGE_CONFIG_KEY = 'pw_workspace_config_v1';
const STORAGE_QUEUE_KEY = 'pw_workspace_queue_v1';
const STORAGE_META_KEY = 'pw_workspace_meta_v1';

export function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function getDefaultConfig() {
  return {
    ownerName: 'Dion Ananta',
    workspaceTitle: 'Personal Workspace',
    gasUrl: '',
    workspaceKey: ''
  };
}

export function getDefaultData() {
  const now = new Date().toISOString();
  const today = todayIsoDate();
  return {
    tasks: [
      {
        id: 'task_demo_1',
        title: 'Connect Google Apps Script Backend',
        description: 'Open Settings to paste your Apps Script Web App URL & Workspace Key for live Google Sheets, Calendar, and Gmail sync.',
        status: 'todo',
        priority: 'high',
        category: 'Setup',
        dueDate: today,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'task_demo_2',
        title: 'Plan Weekly Priorities & Deep Work',
        description: 'Review upcoming calendar events and block 2 focus sessions for top deliverables.',
        status: 'in_progress',
        priority: 'medium',
        category: 'Work',
        dueDate: today,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'task_demo_3',
        title: 'Install Workspace as Desktop/Mobile PWA',
        description: 'Use your browser Install button so this workspace runs standalone like a native app.',
        status: 'done',
        priority: 'low',
        category: 'Personal',
        dueDate: today,
        createdAt: now,
        updatedAt: now
      }
    ],
    notes: [
      {
        id: 'note_demo_1',
        title: 'Quick Markdown Scratchpad',
        content: '# Personal Workspace\n\nWelcome! This PWA stores data locally for instant offline access and syncs with your **Google Sheets** via **Apps Script**.\n\n- Press `Cmd/Ctrl + K` to open Command Palette\n- Drag or switch tasks between **To Do**, **In Progress**, and **Done**\n- Check **Google Hub** for Calendar & Gmail summary',
        tag: 'Guide',
        pinned: true,
        color: 'indigo',
        createdAt: now,
        updatedAt: now
      }
    ],
    bookmarks: [
      {
        id: 'bm_demo_1',
        title: 'Google Apps Script',
        url: 'https://script.google.com',
        category: 'Tools',
        description: 'Manage your backend Web App script and executions.',
        pinned: true,
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'bm_demo_2',
        title: 'GitHub Pages',
        url: 'https://github.com',
        category: 'Dev',
        description: 'Source repository and automated PWA deployment.',
        pinned: true,
        createdAt: now,
        updatedAt: now
      }
    ],
    habits: [
      {
        id: 'habit_demo_1',
        name: '25m Deep Focus Sprint',
        frequency: 'daily',
        targetPerWeek: 5,
        completedDates: [today],
        color: 'emerald',
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'habit_demo_2',
        name: 'Inbox Zero & Daily Review',
        frequency: 'daily',
        targetPerWeek: 5,
        completedDates: [],
        color: 'indigo',
        createdAt: now,
        updatedAt: now
      }
    ],
    focusLogs: []
  };
}

export function getDefaultMeta() {
  return {
    lastSyncedAt: null,
    sheetUrl: '',
    ownerEmail: '',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Makassar',
    googleHub: {
      calendar: { ok: false, error: 'Connect Apps Script in Settings to load Google Calendar.', events: [] },
      gmail: { ok: false, error: 'Connect Apps Script in Settings to load Gmail Digest.', unreadCount: 0, threads: [] }
    }
  };
}

function safeReadJson(key, fallbackFactory) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallbackFactory();
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallbackFactory();
  } catch {
    return fallbackFactory();
  }
}

function safeWriteJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or storage restriction errors gracefully
  }
}

export class WorkspaceStore {
  constructor() {
    this.config = { ...getDefaultConfig(), ...safeReadJson(STORAGE_CONFIG_KEY, getDefaultConfig) };
    const loadedData = safeReadJson(STORAGE_DATA_KEY, getDefaultData);
    const defaults = getDefaultData();
    this.data = {
      tasks: Array.isArray(loadedData.tasks) ? loadedData.tasks : defaults.tasks,
      notes: Array.isArray(loadedData.notes) ? loadedData.notes : defaults.notes,
      bookmarks: Array.isArray(loadedData.bookmarks) ? loadedData.bookmarks : defaults.bookmarks,
      habits: Array.isArray(loadedData.habits) ? loadedData.habits : defaults.habits,
      focusLogs: Array.isArray(loadedData.focusLogs) ? loadedData.focusLogs : defaults.focusLogs
    };
    this.queue = safeReadJson(STORAGE_QUEUE_KEY, () => []);
    if (!Array.isArray(this.queue)) this.queue = [];
    this.meta = { ...getDefaultMeta(), ...safeReadJson(STORAGE_META_KEY, getDefaultMeta) };
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) {
      fn(this);
    }
  }

  persistAll() {
    safeWriteJson(STORAGE_CONFIG_KEY, this.config);
    safeWriteJson(STORAGE_DATA_KEY, this.data);
    safeWriteJson(STORAGE_QUEUE_KEY, this.queue);
    safeWriteJson(STORAGE_META_KEY, this.meta);
  }

  isConfigured() {
    return Boolean(this.config.gasUrl && this.config.workspaceKey);
  }

  updateConfig(partial) {
    this.config = { ...this.config, ...partial };
    safeWriteJson(STORAGE_CONFIG_KEY, this.config);
    this.notify();
  }

  replaceRemoteData(remoteData, workspaceMeta = {}, googleHub = null) {
    if (remoteData) {
      this.data = {
        tasks: Array.isArray(remoteData.tasks) ? remoteData.tasks : [],
        notes: Array.isArray(remoteData.notes) ? remoteData.notes : [],
        bookmarks: Array.isArray(remoteData.bookmarks) ? remoteData.bookmarks : [],
        habits: Array.isArray(remoteData.habits) ? remoteData.habits : [],
        focusLogs: Array.isArray(remoteData.focusLogs) ? remoteData.focusLogs : []
      };
    }
    this.meta = {
      ...this.meta,
      ...workspaceMeta,
      googleHub: googleHub || this.meta.googleHub,
      lastSyncedAt: new Date().toISOString()
    };
    this.persistAll();
    this.notify();
  }

  upsertLocal(entity, payload) {
    const now = new Date().toISOString();
    const list = this.data[entity] || [];
    const id = payload.id || createId(entity.slice(0, 4));
    const idx = list.findIndex((item) => String(item.id) === String(id));
    const existing = idx >= 0 ? list[idx] : null;
    const item = {
      ...existing,
      ...payload,
      id,
      createdAt: existing?.createdAt || payload.createdAt || now,
      updatedAt: now
    };
    if (idx >= 0) {
      list[idx] = item;
    } else {
      list.unshift(item);
    }
    this.data[entity] = list;
    safeWriteJson(STORAGE_DATA_KEY, this.data);
    this.notify();
    return item;
  }

  deleteLocal(entity, id) {
    const list = this.data[entity] || [];
    this.data[entity] = list.filter((item) => String(item.id) !== String(id));
    safeWriteJson(STORAGE_DATA_KEY, this.data);
    this.notify();
  }

  toggleHabitLocal(id, dateStr = todayIsoDate()) {
    const habit = (this.data.habits || []).find((h) => String(h.id) === String(id));
    if (!habit) return null;
    const dates = Array.isArray(habit.completedDates) ? [...habit.completedDates] : [];
    const idx = dates.indexOf(dateStr);
    if (idx >= 0) {
      dates.splice(idx, 1);
    } else {
      dates.push(dateStr);
      dates.sort();
    }
    return this.upsertLocal('habits', { ...habit, completedDates: dates });
  }

  enqueueOp(op) {
    this.queue.push({
      ...op,
      opId: createId('op'),
      queuedAt: new Date().toISOString()
    });
    safeWriteJson(STORAGE_QUEUE_KEY, this.queue);
    this.notify();
  }

  clearQueue() {
    this.queue = [];
    safeWriteJson(STORAGE_QUEUE_KEY, this.queue);
    this.notify();
  }
}
