/**
 * ui.js
 * Renders all workspace views safely using escaped markup and DOM fragments.
 */

import { escapeHtml, getHostname, renderMarkdownFragment, safeUrl } from './sanitize.js';
import { todayIsoDate } from './state.js';
import { formatClock, TIMER_PRESETS } from './timer.js';

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', subtitle: 'Your personal command center' },
  { id: 'tasks', label: 'Tasks & Kanban', subtitle: 'Manage priorities, status, and due dates' },
  { id: 'notes', label: 'Notes & Docs', subtitle: 'Markdown scratchpad synced to Google Sheets' },
  { id: 'bookmarks', label: 'Bookmarks', subtitle: 'Quick-launch vault for essential links' },
  { id: 'focus', label: 'Focus & Habits', subtitle: 'Pomodoro timer and daily habit streaks' },
  { id: 'google', label: 'Google Hub', subtitle: 'Google Calendar agenda & Gmail digest' }
];

function iconSvg(id) {
  const map = {
    overview: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>',
    tasks: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    notes: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>',
    bookmarks: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>',
    focus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    google: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>'
  };
  return map[id] || '';
}

export function renderNavigation(store, activeView) {
  const openTasks = store.data.tasks.filter((t) => t.status !== 'done').length;
  const unreadMail = store.meta.googleHub?.gmail?.unreadCount || 0;
  const counts = {
    tasks: openTasks || null,
    notes: store.data.notes.length || null,
    bookmarks: store.data.bookmarks.length || null,
    google: unreadMail || null
  };

  const navMarkup = NAV_ITEMS.map((item) => {
    const isCurrent = item.id === activeView;
    const badge = counts[item.id] ? `<span class="nav-badge">${counts[item.id]}</span>` : '';
    return `
      <li>
        <button type="button" class="nav-btn" data-view-target="${item.id}" ${isCurrent ? 'aria-current="page"' : ''}>
          ${iconSvg(item.id)}
          <span>${escapeHtml(item.label)}</span>
          ${badge}
        </button>
      </li>
    `;
  }).join('');

  document.querySelectorAll('[data-nav-list]').forEach((ul) => {
    ul.innerHTML = navMarkup;
  });

  document.querySelectorAll('.bottom-nav-item').forEach((btn) => {
    if (btn.dataset.viewTarget === activeView) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
}

export function renderMainView({ store, activeView, uiState, timerState }) {
  const container = document.getElementById('main-content');
  const currentMeta = NAV_ITEMS.find((i) => i.id === activeView) || NAV_ITEMS[0];
  document.getElementById('view-title').textContent = currentMeta.label;
  document.getElementById('view-subtitle').textContent = currentMeta.subtitle;

  if (activeView === 'overview') {
    container.innerHTML = buildOverviewHtml(store, timerState);
    hydrateMarkdownPreviews(container, store.data.notes.filter((n) => n.pinned).slice(0, 2));
    return;
  }
  if (activeView === 'tasks') {
    container.innerHTML = buildTasksHtml(store, uiState);
    return;
  }
  if (activeView === 'notes') {
    container.innerHTML = buildNotesHtml(store, uiState);
    const filtered = filterNotes(store.data.notes, uiState);
    hydrateMarkdownPreviews(container, filtered);
    return;
  }
  if (activeView === 'bookmarks') {
    container.innerHTML = buildBookmarksHtml(store, uiState);
    return;
  }
  if (activeView === 'focus') {
    container.innerHTML = buildFocusHtml(store, timerState);
    return;
  }
  if (activeView === 'google') {
    container.innerHTML = buildGoogleHubHtml(store, uiState);
  }
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatDateTime(iso, opts) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(undefined, opts).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

function buildOverviewHtml(store, timerState) {
  const today = todayIsoDate();
  const openTasks = store.data.tasks.filter((t) => t.status !== 'done');
  const dueTodayCount = openTasks.filter((t) => t.dueDate === today).length;
  const focusTodayMins = store.data.focusLogs
    .filter((f) => String(f.completedAt || '').startsWith(today))
    .reduce((acc, f) => acc + Number(f.minutes || 0), 0);

  const calEvents = store.meta.googleHub?.calendar?.events || [];
  const gmailThreads = store.meta.googleHub?.gmail?.threads || [];
  const gmailUnread = store.meta.googleHub?.gmail?.unreadCount || 0;
  const pinnedNotes = store.data.notes.filter((n) => n.pinned).slice(0, 2);
  const pinnedBookmarks = store.data.bookmarks.filter((b) => b.pinned).slice(0, 4);

  const setupBanner = !store.isConfigured() ? `
    <div class="notice-banner">
      <div>
        <strong>Running in Offline / Local Mode.</strong>
        Connect your deployed Google Apps Script Web App URL &amp; Access Key to sync with Google Sheets, Calendar, and Gmail.
      </div>
      <button type="button" class="btn btn-primary btn-sm" data-action="open-settings">Connect Apps Script</button>
    </div>
  ` : '';

  const now = new Date();
  const clockStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  const tasksMarkup = openTasks.slice(0, 5).map((t) => renderTaskRow(t)).join('') ||
    '<div class="empty-state">All caught up! Add a task above to plan your next milestone.</div>';

  const calendarMarkup = calEvents.length
    ? calEvents.slice(0, 4).map((ev) => `
      <li class="item-row">
        <div class="item-body">
          <span class="item-title">${escapeHtml(ev.title)}</span>
          <span class="item-meta">
            <span>${ev.isAllDay ? 'All day' : formatDateTime(ev.start, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            ${ev.location ? `<span>• ${escapeHtml(ev.location)}</span>` : ''}
          </span>
        </div>
      </li>
    `).join('')
    : `<div class="empty-state">${escapeHtml(store.meta.googleHub?.calendar?.error || 'No upcoming events in the next 7 days.')}</div>`;

  const gmailMarkup = gmailThreads.length
    ? gmailThreads.slice(0, 4).map((m) => `
      <li class="item-row">
        <div class="item-body">
          <a class="bookmark-link" href="${safeUrl(m.gmailUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.subject)}</a>
          <span class="item-desc">${escapeHtml(m.from)}</span>
          <span class="item-meta">
            ${m.isUnread ? '<span class="chip chip-brand">Unread</span>' : ''}
            <span>${formatDateTime(m.date, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </span>
        </div>
      </li>
    `).join('')
    : `<div class="empty-state">${escapeHtml(store.meta.googleHub?.gmail?.error || 'No recent inbox threads.')}</div>`;

  const notesMarkup = pinnedNotes.length
    ? pinnedNotes.map((n) => `
      <article class="note-card" data-accent="${escapeHtml(n.color || 'indigo')}">
        <div class="card-header">
          <strong>${escapeHtml(n.title)}</strong>
          <span class="chip">${escapeHtml(n.tag || 'General')}</span>
        </div>
        <div class="markdown-body" data-note-preview="${escapeHtml(n.id)}"></div>
      </article>
    `).join('')
    : '<div class="empty-state">Pin a note to keep key references visible here.</div>';

  const habitsMarkup = store.data.habits.slice(0, 4).map((h) => {
    const checkedToday = Array.isArray(h.completedDates) && h.completedDates.includes(today);
    return `
      <li class="item-row">
        <input type="checkbox" id="dash-habit-${escapeHtml(h.id)}" ${checkedToday ? 'checked' : ''} data-toggle-habit="${escapeHtml(h.id)}" data-date="${today}">
        <label for="dash-habit-${escapeHtml(h.id)}" class="item-body" style="cursor:pointer;">
          <span class="item-title">${escapeHtml(h.name)}</span>
          <span class="item-meta">Target: ${Number(h.targetPerWeek || 5)} days/week</span>
        </label>
      </li>
    `;
  }).join('') || '<div class="empty-state">No habits added yet.</div>';

  const quickLinksMarkup = pinnedBookmarks.length
    ? `<div class="toolbar-group">${pinnedBookmarks.map((b) => `
        <a class="btn btn-secondary btn-sm" href="${safeUrl(b.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.title)}</a>
      `).join('')}</div>`
    : '';

  return `
    ${setupBanner}
    <section class="bento-hero" aria-label="Daily overview header">
      <div>
        <h2 class="hero-greeting">${getGreeting()}, ${escapeHtml(store.config.ownerName || 'Friend')}</h2>
        <p class="hero-meta">${escapeHtml(dateStr)} ${store.meta.sheetUrl ? `• <a href="${safeUrl(store.meta.sheetUrl)}" target="_blank" rel="noopener noreferrer">Open Google Sheet DB</a>` : ''}</p>
        ${quickLinksMarkup ? `<div style="margin-top:0.85rem;">${quickLinksMarkup}</div>` : ''}
      </div>
      <div style="text-align:end;">
        <div class="hero-clock" id="live-hero-clock">${escapeHtml(clockStr)}</div>
        <div class="hero-meta">${escapeHtml(TIMER_PRESETS[timerState.mode].label)}: ${formatClock(timerState.remainingSeconds)}</div>
      </div>
    </section>

    <section class="kpi-grid" aria-label="Workspace metrics">
      <div class="kpi-card">
        <span class="kpi-label">Open Tasks</span>
        <span class="kpi-value">${openTasks.length}</span>
        <span class="kpi-note">${dueTodayCount} due today</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Focus Today</span>
        <span class="kpi-value">${focusTodayMins}m</span>
        <span class="kpi-note">${store.data.focusLogs.length} total sessions</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Calendar (7d)</span>
        <span class="kpi-value">${calEvents.length}</span>
        <span class="kpi-note">${escapeHtml(store.meta.googleHub?.calendar?.calendarName || 'Primary Calendar')}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Gmail Unread</span>
        <span class="kpi-value">${gmailUnread}</span>
        <span class="kpi-note">${gmailThreads.length} inbox digests loaded</span>
      </div>
    </section>

    <div class="bento-grid">
      <section class="card span-7" aria-labelledby="dash-tasks-heading">
        <div class="card-header">
          <h2 id="dash-tasks-heading" class="card-title">Quick Capture &amp; Active Tasks</h2>
          <button type="button" class="card-link-btn" data-view-target="tasks">View all →</button>
        </div>
        <form id="quick-task-form" class="quick-capture-form">
          <label for="quick-task-input" class="visually-hidden">Add a quick task</label>
          <input type="text" id="quick-task-input" name="title" required placeholder="Quick add a task (press Enter)…" enterkeyhint="done">
          <button type="submit" class="btn btn-primary btn-sm">Add</button>
        </form>
        <ul class="item-list">${tasksMarkup}</ul>
      </section>

      <section class="card span-5" aria-labelledby="dash-cal-heading">
        <div class="card-header">
          <h2 id="dash-cal-heading" class="card-title">Upcoming Schedule</h2>
          <button type="button" class="card-link-btn" data-view-target="google">Google Hub →</button>
        </div>
        <ul class="item-list">${calendarMarkup}</ul>
      </section>

      <section class="card span-6" aria-labelledby="dash-notes-heading">
        <div class="card-header">
          <h2 id="dash-notes-heading" class="card-title">Pinned Notes</h2>
          <button type="button" class="card-link-btn" data-view-target="notes">All Notes →</button>
        </div>
        <div style="display:grid; gap:0.85rem;">${notesMarkup}</div>
      </section>

      <section class="card span-6" aria-labelledby="dash-gmail-heading">
        <div class="card-header">
          <h2 id="dash-gmail-heading" class="card-title">Gmail Digest &amp; Daily Habits</h2>
          <button type="button" class="card-link-btn" data-view-target="focus">Focus &amp; Habits →</button>
        </div>
        <ul class="item-list">${habitsMarkup}</ul>
        <ul class="item-list">${gmailMarkup}</ul>
      </section>
    </div>
  `;
}

function renderTaskRow(task, { compact = false } = {}) {
  const isDone = task.status === 'done';
  const nextStatus = task.status === 'todo' ? 'in_progress' : task.status === 'in_progress' ? 'done' : 'todo';
  const nextLabel = task.status === 'todo' ? 'Start' : task.status === 'in_progress' ? 'Done' : 'Reopen';
  const priorityClass = `chip-${task.priority || 'medium'}`;

  return `
    <li class="item-row ${isDone ? 'is-done' : ''}">
      <input type="checkbox" aria-label="Mark ${escapeHtml(task.title)} done" ${isDone ? 'checked' : ''} data-toggle-task="${escapeHtml(task.id)}">
      <div class="item-body">
        <span class="item-title">${escapeHtml(task.title)}</span>
        ${!compact && task.description ? `<p class="item-desc">${escapeHtml(task.description)}</p>` : ''}
        <div class="item-meta">
          <span class="chip ${priorityClass}">${escapeHtml(task.priority || 'medium')}</span>
          <span class="chip">${escapeHtml(task.category || 'Personal')}</span>
          ${task.dueDate ? `<span>Due ${escapeHtml(task.dueDate)}</span>` : ''}
        </div>
      </div>
      <div class="item-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-cycle-task="${escapeHtml(task.id)}" data-next-status="${nextStatus}">${nextLabel}</button>
        <button type="button" class="icon-btn" data-edit-entity="tasks" data-id="${escapeHtml(task.id)}" aria-label="Edit task">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
        </button>
        <button type="button" class="icon-btn" data-delete-entity="tasks" data-id="${escapeHtml(task.id)}" aria-label="Delete task">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
        </button>
      </div>
    </li>
  `;
}

function buildTasksHtml(store, uiState) {
  const q = (uiState.taskSearch || '').toLowerCase();
  const priorityFilter = uiState.taskPriority || 'all';
  const layout = uiState.taskLayout || 'kanban';

  const filtered = store.data.tasks.filter((t) => {
    const matchText = !q || `${t.title} ${t.description} ${t.category}`.toLowerCase().includes(q);
    const matchPrio = priorityFilter === 'all' || t.priority === priorityFilter;
    return matchText && matchPrio;
  });

  const toolbar = `
    <div class="view-toolbar">
      <search class="toolbar-group" style="flex:1 1 260px;">
        <label for="task-search-input" class="visually-hidden">Search tasks</label>
        <input type="search" id="task-search-input" value="${escapeHtml(uiState.taskSearch || '')}" placeholder="Filter tasks by title, category…">
      </search>
      <div class="toolbar-group">
        <label for="task-prio-filter" class="visually-hidden">Priority filter</label>
        <select id="task-prio-filter" style="width:auto;">
          <option value="all" ${priorityFilter === 'all' ? 'selected' : ''}>All Priorities</option>
          <option value="high" ${priorityFilter === 'high' ? 'selected' : ''}>High</option>
          <option value="medium" ${priorityFilter === 'medium' ? 'selected' : ''}>Medium</option>
          <option value="low" ${priorityFilter === 'low' ? 'selected' : ''}>Low</option>
        </select>
        <button type="button" class="btn btn-secondary btn-sm" data-set-task-layout="${layout === 'kanban' ? 'list' : 'kanban'}">
          ${layout === 'kanban' ? 'List View' : 'Kanban View'}
        </button>
        <button type="button" class="btn btn-primary btn-sm" data-action="new-task">+ Add Task</button>
      </div>
    </div>
  `;

  if (layout === 'list') {
    const rows = filtered.map((t) => renderTaskRow(t)).join('') || '<div class="empty-state">No matching tasks found.</div>';
    return `${toolbar}<section class="card"><ul class="item-list">${rows}</ul></section>`;
  }

  const columns = [
    { key: 'todo', label: 'To Do' },
    { key: 'in_progress', label: 'In Progress' },
    { key: 'done', label: 'Done' }
  ];

  const colsHtml = columns.map((col) => {
    const colItems = filtered.filter((t) => (t.status || 'todo') === col.key);
    return `
      <section class="kanban-col" aria-label="${col.label}">
        <div class="kanban-col-header">
          <span>${col.label}</span>
          <span class="chip">${colItems.length}</span>
        </div>
        <ul class="item-list">
          ${colItems.map((t) => renderTaskRow(t, { compact: true })).join('') || '<li class="empty-state">Empty</li>'}
        </ul>
      </section>
    `;
  }).join('');

  return `${toolbar}<div class="kanban-board">${colsHtml}</div>`;
}

function filterNotes(notes, uiState) {
  const q = (uiState.noteSearch || '').toLowerCase();
  return [...notes]
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
    .filter((n) => !q || `${n.title} ${n.content} ${n.tag}`.toLowerCase().includes(q));
}

function buildNotesHtml(store, uiState) {
  const filtered = filterNotes(store.data.notes, uiState);
  const toolbar = `
    <div class="view-toolbar">
      <search class="toolbar-group" style="flex:1 1 260px;">
        <label for="note-search-input" class="visually-hidden">Search notes</label>
        <input type="search" id="note-search-input" value="${escapeHtml(uiState.noteSearch || '')}" placeholder="Search markdown notes or tags…">
      </search>
      <button type="button" class="btn btn-primary btn-sm" data-action="new-note">+ New Note</button>
    </div>
  `;

  const cards = filtered.map((n) => `
    <article class="note-card" data-accent="${escapeHtml(n.color || 'indigo')}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(n.title)}</h2>
          <div class="item-meta">
            <span class="chip">${escapeHtml(n.tag || 'General')}</span>
            ${n.pinned ? '<span class="chip chip-brand">Pinned</span>' : ''}
          </div>
        </div>
        <div class="item-actions">
          <button type="button" class="icon-btn" data-edit-entity="notes" data-id="${escapeHtml(n.id)}" aria-label="Edit note">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
          </button>
          <button type="button" class="icon-btn" data-delete-entity="notes" data-id="${escapeHtml(n.id)}" aria-label="Delete note">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
      </div>
      <div class="markdown-body" data-note-preview="${escapeHtml(n.id)}"></div>
    </article>
  `).join('') || '<div class="empty-state">No notes yet. Create your first Markdown note!</div>';

  return `${toolbar}<div class="notes-grid">${cards}</div>`;
}

function hydrateMarkdownPreviews(root, notes) {
  for (const note of notes) {
    const el = root.querySelector(`[data-note-preview="${CSS.escape(String(note.id))}"]`);
    if (el) {
      el.replaceChildren(renderMarkdownFragment(note.content || ''));
    }
  }
}

function buildBookmarksHtml(store, uiState) {
  const q = (uiState.bookmarkSearch || '').toLowerCase();
  const filtered = [...store.data.bookmarks]
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
    .filter((b) => !q || `${b.title} ${b.url} ${b.category} ${b.description}`.toLowerCase().includes(q));

  const toolbar = `
    <div class="view-toolbar">
      <search class="toolbar-group" style="flex:1 1 260px;">
        <label for="bookmark-search-input" class="visually-hidden">Search bookmarks</label>
        <input type="search" id="bookmark-search-input" value="${escapeHtml(uiState.bookmarkSearch || '')}" placeholder="Search bookmarks…">
      </search>
      <button type="button" class="btn btn-primary btn-sm" data-action="new-bookmark">+ Add Bookmark</button>
    </div>
  `;

  const cards = filtered.map((b) => {
    const host = getHostname(b.url);
    return `
      <article class="bookmark-card">
        <div class="bookmark-head">
          <div class="bookmark-avatar" aria-hidden="true">${escapeHtml(host.slice(0, 2).toUpperCase())}</div>
          <div class="item-body">
            <a class="bookmark-link" href="${safeUrl(b.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.title)}</a>
            <span class="item-meta">${escapeHtml(host)}</span>
          </div>
        </div>
        ${b.description ? `<p class="item-desc">${escapeHtml(b.description)}</p>` : ''}
        <div class="card-header">
          <div class="item-meta">
            <span class="chip">${escapeHtml(b.category || 'Tools')}</span>
            ${b.pinned ? '<span class="chip chip-brand">Pinned</span>' : ''}
          </div>
          <div class="item-actions">
            <button type="button" class="icon-btn" data-edit-entity="bookmarks" data-id="${escapeHtml(b.id)}" aria-label="Edit bookmark">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
            </button>
            <button type="button" class="icon-btn" data-delete-entity="bookmarks" data-id="${escapeHtml(b.id)}" aria-label="Delete bookmark">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
            </button>
          </div>
        </div>
      </article>
    `;
  }).join('') || '<div class="empty-state">No bookmarks saved yet.</div>';

  return `${toolbar}<div class="bookmarks-grid">${cards}</div>`;
}

function getLast7Days() {
  const days = [];
  const base = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = d.toLocaleDateString([], { weekday: 'narrow' });
    days.push({ iso, label });
  }
  return days;
}

function buildFocusHtml(store, timerState) {
  const radius = 96;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - (timerState.progress || 0));
  const days = getLast7Days();

  const habitsHtml = store.data.habits.map((h) => {
    const completed = Array.isArray(h.completedDates) ? h.completedDates : [];
    const weekCount = days.filter((d) => completed.includes(d.iso)).length;
    return `
      <li class="item-row">
        <div class="item-body">
          <span class="item-title">${escapeHtml(h.name)}</span>
          <span class="item-meta">${weekCount}/${Number(h.targetPerWeek || 5)} this week</span>
          <div class="habit-days">
            ${days.map((d) => {
              const checked = completed.includes(d.iso);
              return `<button type="button" class="habit-day-btn ${checked ? 'is-checked' : ''}" data-toggle-habit="${escapeHtml(h.id)}" data-date="${d.iso}" aria-pressed="${checked}" title="${d.iso}">${escapeHtml(d.label)}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="item-actions">
          <button type="button" class="icon-btn" data-edit-entity="habits" data-id="${escapeHtml(h.id)}" aria-label="Edit habit">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
          </button>
          <button type="button" class="icon-btn" data-delete-entity="habits" data-id="${escapeHtml(h.id)}" aria-label="Delete habit">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
      </li>
    `;
  }).join('') || '<div class="empty-state">Add your first daily habit to track streaks.</div>';

  const recentLogs = store.data.focusLogs.slice(0, 6).map((log) => `
    <li class="item-row">
      <div class="item-body">
        <span class="item-title">${escapeHtml(log.taskTitle || 'Deep Focus')}</span>
        <span class="item-meta">${Number(log.minutes || 25)} min • ${formatDateTime(log.completedAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </li>
  `).join('') || '<div class="empty-state">Complete a focus session to log it to your Google Sheet.</div>';

  return `
    <div class="bento-grid">
      <section class="card timer-card span-5" aria-labelledby="timer-heading">
        <h2 id="timer-heading" class="card-title">Focus Timer</h2>
        <div class="toolbar-group">
          ${Object.entries(TIMER_PRESETS).map(([key, p]) => `
            <button type="button" class="btn btn-sm ${timerState.mode === key ? 'btn-primary' : 'btn-secondary'}" data-timer-mode="${key}">${escapeHtml(p.label)}</button>
          `).join('')}
        </div>

        <div class="timer-ring-wrap">
          <svg class="timer-svg" viewBox="0 0 220 220" aria-hidden="true">
            <circle class="timer-track" cx="110" cy="110" r="${radius}"></circle>
            <circle class="timer-progress" id="timer-progress-circle" cx="110" cy="110" r="${radius}" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"></circle>
          </svg>
          <div class="timer-readout">
            <span class="timer-clock" id="timer-clock-display">${formatClock(timerState.remainingSeconds)}</span>
            <span class="timer-mode-label">${escapeHtml(TIMER_PRESETS[timerState.mode].label)}</span>
          </div>
        </div>

        <div class="form-field" style="inline-size:100%; max-inline-size:320px; text-align:start;">
          <label for="focus-task-label">Current Focus Intention</label>
          <input type="text" id="focus-task-label" placeholder="What are you focusing on?">
        </div>

        <div class="toolbar-group">
          <button type="button" class="btn btn-primary" data-timer-toggle>${timerState.running ? 'Pause' : 'Start Focus'}</button>
          <button type="button" class="btn btn-secondary" data-timer-reset>Reset</button>
          <button type="button" class="btn btn-secondary" data-timer-log>Complete &amp; Log</button>
        </div>
      </section>

      <section class="card span-7" aria-labelledby="habits-heading">
        <div class="card-header">
          <h2 id="habits-heading" class="card-title">Daily Habit Tracker (Last 7 Days)</h2>
          <button type="button" class="btn btn-primary btn-sm" data-action="new-habit">+ Add Habit</button>
        </div>
        <ul class="item-list">${habitsHtml}</ul>

        <h3 class="card-title" style="margin-top:0.5rem;">Recent Focus Logs</h3>
        <ul class="item-list">${recentLogs}</ul>
      </section>
    </div>
  `;
}

function buildGoogleHubHtml(store, uiState) {
  const cal = store.meta.googleHub?.calendar || { ok: false, events: [] };
  const gmail = store.meta.googleHub?.gmail || { ok: false, unreadCount: 0, threads: [] };
  const onlyUnread = Boolean(uiState.gmailUnreadOnly);

  const threads = (gmail.threads || []).filter((t) => !onlyUnread || t.isUnread);

  return `
    <div class="view-toolbar">
      <div class="toolbar-group">
        ${store.meta.ownerEmail ? `<span class="chip chip-brand">${escapeHtml(store.meta.ownerEmail)}</span>` : ''}
        ${store.meta.sheetUrl ? `<a class="btn btn-secondary btn-sm" href="${safeUrl(store.meta.sheetUrl)}" target="_blank" rel="noopener noreferrer">Open Google Sheet DB</a>` : ''}
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-primary btn-sm" data-action="sync-now">Refresh Google Data</button>
      </div>
    </div>

    <div class="bento-grid">
      <section class="card span-6" aria-labelledby="hub-cal-heading">
        <div class="card-header">
          <h2 id="hub-cal-heading" class="card-title">Google Calendar (Next 7 Days)</h2>
          <span class="chip">${cal.events?.length || 0} events</span>
        </div>
        ${!cal.ok && cal.error ? `<div class="empty-state">${escapeHtml(cal.error)}</div>` : ''}
        <ul class="item-list">
          ${(cal.events || []).map((ev) => `
            <li class="item-row">
              <div class="item-body">
                <span class="item-title">${escapeHtml(ev.title)}</span>
                ${ev.description ? `<p class="item-desc">${escapeHtml(ev.description)}</p>` : ''}
                <span class="item-meta">
                  <span class="chip chip-brand">${ev.isAllDay ? 'All Day' : `${formatDateTime(ev.start, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`}</span>
                  ${ev.location ? `<span>${escapeHtml(ev.location)}</span>` : ''}
                </span>
              </div>
            </li>
          `).join('') || (cal.ok ? '<div class="empty-state">Your schedule is clear for the next 7 days.</div>' : '')}
        </ul>
      </section>

      <section class="card span-6" aria-labelledby="hub-gmail-heading">
        <div class="card-header">
          <h2 id="hub-gmail-heading" class="card-title">Gmail Inbox Digest (${gmail.unreadCount || 0} unread)</h2>
          <button type="button" class="btn btn-secondary btn-sm" data-toggle-gmail-unread>
            ${onlyUnread ? 'Show All' : 'Unread Only'}
          </button>
        </div>
        ${!gmail.ok && gmail.error ? `<div class="empty-state">${escapeHtml(gmail.error)}</div>` : ''}
        <ul class="item-list">
          ${threads.map((m) => `
            <li class="item-row">
              <div class="item-body">
                <a class="bookmark-link" href="${safeUrl(m.gmailUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.subject)}</a>
                <span class="item-meta">
                  <strong>${escapeHtml(m.from)}</strong>
                  <span>• ${formatDateTime(m.date, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  ${m.isUnread ? '<span class="chip chip-brand">Unread</span>' : ''}
                </span>
                ${m.snippet ? `<p class="item-desc">${escapeHtml(m.snippet)}</p>` : ''}
              </div>
            </li>
          `).join('') || (gmail.ok ? '<div class="empty-state">No matching inbox threads.</div>' : '')}
        </ul>
      </section>
    </div>
  `;
}
