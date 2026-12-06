/**
 * ui.js
 * Renders all workspace views in a crisp, monochrome-first editorial SaaS layout.
 */

import { escapeHtml, getHostname, renderMarkdownFragment, safeUrl } from './sanitize.js?v=3';
import { todayIsoDate } from './state.js?v=3';
import { formatClock, TIMER_PRESETS } from './timer.js?v=3';

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'notes', label: 'Notes' },
  { id: 'bookmarks', label: 'Bookmarks' },
  { id: 'focus', label: 'Focus & Habits' },
  { id: 'google', label: 'Google Hub' }
];

function iconSvg(id) {
  const map = {
    overview: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
    tasks: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    notes: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>',
    bookmarks: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>',
    focus: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    google: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>'
  };
  return map[id] || '';
}

function getCounts(store) {
  return {
    tasks: store.data.tasks.filter((t) => t.status !== 'done').length || null,
    notes: store.data.notes.length || null,
    bookmarks: store.data.bookmarks.length || null,
    google: store.meta.googleHub?.gmail?.unreadCount || null
  };
}

export function renderNavigation(store, activeView) {
  const counts = getCounts(store);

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

  const currentMeta = NAV_ITEMS.find((i) => i.id === activeView) || NAV_ITEMS[0];
  const crumb = document.getElementById('breadcrumb-view');
  if (crumb) crumb.textContent = currentMeta.label;
}

export function renderMainView({ store, activeView, uiState, timerState }) {
  const container = document.getElementById('main-content');
  const headerAndTabs = renderPageShellHeader(store, activeView);

  if (activeView === 'overview') {
    container.innerHTML = `${headerAndTabs}${buildOverviewHtml(store, timerState)}`;
    return;
  }
  if (activeView === 'tasks') {
    container.innerHTML = `${headerAndTabs}${buildTasksHtml(store, uiState)}`;
    return;
  }
  if (activeView === 'notes') {
    container.innerHTML = `${headerAndTabs}${buildNotesHtml(store, uiState)}`;
    hydrateMarkdownPreviews(container, filterNotes(store.data.notes, uiState));
    return;
  }
  if (activeView === 'bookmarks') {
    container.innerHTML = `${headerAndTabs}${buildBookmarksHtml(store, uiState)}`;
    return;
  }
  if (activeView === 'focus') {
    container.innerHTML = `${headerAndTabs}${buildFocusHtml(store, timerState)}`;
    return;
  }
  if (activeView === 'google') {
    container.innerHTML = `${headerAndTabs}${buildGoogleHubHtml(store, uiState)}`;
  }
}

function renderPageShellHeader(store, activeView) {
  const counts = getCounts(store);
  const currentMeta = NAV_ITEMS.find((i) => i.id === activeView) || NAV_ITEMS[0];
  const statusPill = store.isConfigured()
    ? '<span class="pill pill-info">Synced</span>'
    : '<span class="pill pill-warn">Local Mode</span>';

  const dateLabel = new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const headingText = activeView === 'overview'
    ? (store.config.ownerName || 'Personal Workspace')
    : currentMeta.label;

  const ctaMap = {
    overview: { action: 'new-task', label: '+ New task' },
    tasks: { action: 'new-task', label: '+ New task' },
    notes: { action: 'new-note', label: '+ New note' },
    bookmarks: { action: 'new-bookmark', label: '+ Add bookmark' },
    focus: { action: 'new-habit', label: '+ New habit' },
    google: { action: 'sync-now', label: 'Refresh Google' }
  };
  const primaryCta = ctaMap[activeView] || ctaMap.overview;

  const tabsHtml = NAV_ITEMS.map((item) => {
    const isCurrent = item.id === activeView;
    const count = counts[item.id];
    return `
      <button type="button" class="tab-btn" data-view-target="${item.id}" ${isCurrent ? 'aria-current="page"' : ''}>
        <span>${escapeHtml(item.label)}</span>
        ${count ? `<span class="tab-count">${count}</span>` : ''}
      </button>
    `;
  }).join('');

  return `
    <div class="page-header-row">
      <div class="page-title-group">
        <h1 class="page-title">${escapeHtml(headingText)}</h1>
        ${statusPill}
        <span class="page-meta-inline">${escapeHtml(dateLabel)} • ${escapeHtml(store.config.workspaceTitle || 'Personal Workspace')}</span>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="new-note">Quick note</button>
        <button type="button" class="btn btn-primary btn-sm" data-action="${primaryCta.action}">${escapeHtml(primaryCta.label)}</button>
      </div>
    </div>

    <nav class="underline-tabs" aria-label="Workspace sections">
      ${tabsHtml}
    </nav>
  `;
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
  const tasks = store.data.tasks;
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const doneToday = tasks.filter((t) => t.status === 'done').length;
  const focusTodayMins = store.data.focusLogs
    .filter((f) => String(f.completedAt || '').startsWith(today))
    .reduce((acc, f) => acc + Number(f.minutes || 0), 0);

  const calEvents = store.meta.googleHub?.calendar?.events || [];
  const gmailThreads = store.meta.googleHub?.gmail?.threads || [];
  const gmailUnread = store.meta.googleHub?.gmail?.unreadCount || 0;
  const habitsDoneToday = store.data.habits.filter((h) => Array.isArray(h.completedDates) && h.completedDates.includes(today)).length;

  const steps = [
    {
      label: 'Cloud sync',
      meta: store.isConfigured() ? 'Connected' : 'Local mode',
      state: store.isConfigured() ? 'done' : 'active is-warn'
    },
    {
      label: 'Daily tasks',
      meta: openTasks.length === 0 ? 'All done' : `${openTasks.length} remaining`,
      state: openTasks.length === 0 && tasks.length > 0 ? 'done' : (store.isConfigured() ? 'active' : 'pending')
    },
    {
      label: 'Deep focus',
      meta: focusTodayMins > 0 ? `${focusTodayMins} min logged` : 'Not started',
      state: focusTodayMins >= 25 ? 'done' : 'pending'
    },
    {
      label: 'Habits',
      meta: store.data.habits.length ? `${habitsDoneToday}/${store.data.habits.length} today` : 'No habits',
      state: store.data.habits.length > 0 && habitsDoneToday === store.data.habits.length ? 'done' : 'pending'
    },
    {
      label: 'Inbox digest',
      meta: gmailUnread ? `${gmailUnread} unread` : 'Clear',
      state: store.meta.googleHub?.gmail?.ok && gmailUnread === 0 ? 'done' : 'pending'
    }
  ];

  const completedSteps = steps.filter((s) => s.state === 'done').length;

  const stepperHtml = steps.map((s, idx) => {
    const isDone = s.state === 'done';
    const isLast = idx === steps.length - 1;
    return `
      <div class="step-node is-${s.state}">
        <div class="step-dot-row">
          <span class="step-circle">${isDone ? '✓' : idx + 1}</span>
          ${!isLast ? '<span class="step-line" aria-hidden="true"></span>' : ''}
        </div>
        <span class="step-label">${escapeHtml(s.label)}</span>
        <span class="step-meta">${escapeHtml(s.meta)}</span>
      </div>
    `;
  }).join('');

  const calloutText = !store.isConfigured()
    ? 'Apps Script is not connected yet — running smoothly in offline local mode.'
    : `${openTasks.length} active task${openTasks.length === 1 ? '' : 's'} and ${gmailUnread} unread email${gmailUnread === 1 ? '' : 's'} need attention today.`;

  const calloutAction = !store.isConfigured()
    ? '<button type="button" class="btn btn-secondary btn-sm" data-action="open-settings">Connect Apps Script</button>'
    : '<button type="button" class="btn btn-secondary btn-sm" data-action="sync-now">Sync now</button>';

  const activeTasksHtml = openTasks.slice(0, 5).map((t) => {
    const badgeClass = t.priority === 'high' ? 'pill-danger' : t.priority === 'medium' ? 'pill-warn' : 'pill-ok';
    return `
      <li class="divided-row">
        <div class="row-leading">
          <input type="checkbox" aria-label="Mark ${escapeHtml(t.title)} done" data-toggle-task="${escapeHtml(t.id)}">
          <div class="row-text">
            <span class="row-title">${escapeHtml(t.title)}</span>
            <span class="row-sub">${escapeHtml(t.category || 'Personal')}${t.dueDate ? ` • Due ${escapeHtml(t.dueDate)}` : ''}</span>
          </div>
        </div>
        <div class="toolbar-group">
          <span class="pill ${badgeClass}">${escapeHtml(t.priority || 'medium')}</span>
          <span class="row-time-meta">${t.status === 'in_progress' ? 'In progress' : 'To do'}</span>
        </div>
      </li>
    `;
  }).join('') || '<li class="empty-state">No open tasks. Add one above to get started.</li>';

  const recentActivityHtml = [
    ...store.data.notes.slice(0, 2).map((n) => ({
      icon: '📝',
      title: `Note: ${n.title}`,
      meta: n.updatedAt
    })),
    ...gmailThreads.slice(0, 2).map((m) => ({
      icon: '✉️',
      title: `${m.subject}`,
      meta: m.date,
      url: m.gmailUrl
    }))
  ].slice(0, 4).map((act) => `
    <li class="divided-row">
      <div class="row-leading">
        <span class="row-icon-box" aria-hidden="true">${act.icon}</span>
        <div class="row-text">
          ${act.url
            ? `<a class="bookmark-link" href="${safeUrl(act.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(act.title)}</a>`
            : `<span class="row-title">${escapeHtml(act.title)}</span>`
          }
        </div>
      </div>
      <span class="row-time-meta">${formatDateTime(act.meta, { month: 'short', day: 'numeric' })}</span>
    </li>
  `).join('') || '<li class="empty-state">Recent notes and inbox highlights appear here.</li>';

  const meetingsHtml = calEvents.length
    ? calEvents.slice(0, 3).map((ev, idx) => {
        const timeText = ev.isAllDay ? 'All day' : formatDateTime(ev.start, { hour: '2-digit', minute: '2-digit' });
        const dayText = formatDateTime(ev.start, { weekday: 'short', day: 'numeric', month: 'short' });
        return `
          <div class="meeting-row">
            <div class="meeting-time">
              <strong>${escapeHtml(timeText)}</strong>
              <span>${escapeHtml(dayText)}</span>
            </div>
            <span class="meeting-accent ${idx % 2 === 1 ? 'is-amber' : ''}" aria-hidden="true"></span>
            <div class="row-text" style="flex:1;">
              <span class="row-title">${escapeHtml(ev.title)}</span>
              <span class="row-sub">${escapeHtml(ev.location || store.meta.googleHub?.calendar?.calendarName || 'Google Calendar')}</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-view-target="google">View</button>
          </div>
        `;
      }).join('')
    : `<div class="empty-state">${escapeHtml(store.meta.googleHub?.calendar?.error || 'No upcoming events in the next 7 days.')}</div>`;

  const quickBookmarksHtml = store.data.bookmarks.slice(0, 4).map((b) => {
    const host = getHostname(b.url);
    return `
      <li class="divided-row">
        <div class="row-leading">
          <span class="user-avatar" aria-hidden="true">${escapeHtml(host.slice(0, 2).toUpperCase())}</span>
          <div class="row-text">
            <span class="row-title">${escapeHtml(b.title)}</span>
            <span class="row-sub">${escapeHtml(b.category || 'Tools')} • ${escapeHtml(host)}</span>
          </div>
        </div>
        <a class="icon-btn" href="${safeUrl(b.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(b.title)}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" x2="21" y1="14" y2="3"/></svg>
        </a>
      </li>
    `;
  }).join('') || '<li class="empty-state">No bookmarks saved yet.</li>';

  return `
    <div class="workspace-split">
      <!-- Left Main Column -->
      <div class="stack-col">
        <section class="card" aria-labelledby="daily-progress-heading">
          <div class="card-header">
            <div>
              <h2 id="daily-progress-heading" class="card-title">Daily progress</h2>
              <p class="card-subtitle">${completedSteps} of ${steps.length} milestones completed</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-view-target="focus">${formatClock(timerState.remainingSeconds)} Focus</button>
          </div>
          <div class="stepper-track">${stepperHtml}</div>
          <div class="inline-callout">
            <span>${escapeHtml(calloutText)}</span>
            ${calloutAction}
          </div>
        </section>

        <section class="card" aria-labelledby="workspace-summary-heading">
          <div class="card-header">
            <h2 id="workspace-summary-heading" class="card-title">Workspace overview</h2>
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-settings">Edit</button>
          </div>
          <div class="kv-grid">
            <div class="kv-item">
              <span class="kv-label">Open tasks</span>
              <span class="kv-val">${openTasks.length} active (${doneToday} done)</span>
            </div>
            <div class="kv-item">
              <span class="kv-label">Focus today</span>
              <span class="kv-val">${focusTodayMins} min (${store.data.focusLogs.length} logs)</span>
            </div>
            <div class="kv-item">
              <span class="kv-label">Gmail unread</span>
              <span class="kv-val">${gmailUnread} messages</span>
            </div>
            <div class="kv-item">
              <span class="kv-label">Calendar events</span>
              <span class="kv-val">${calEvents.length} next 7 days</span>
            </div>
            <div class="kv-item">
              <span class="kv-label">Habits today</span>
              <span class="kv-val">${habitsDoneToday} / ${store.data.habits.length} checked</span>
            </div>
            <div class="kv-item">
              <span class="kv-label">Timezone</span>
              <span class="kv-val">${escapeHtml(store.meta.timeZone || 'Local')}</span>
            </div>
          </div>
        </section>

        <section class="card" aria-labelledby="active-tasks-heading">
          <div class="card-header">
            <div>
              <h2 id="active-tasks-heading" class="card-title">Active tasks &amp; quick capture</h2>
              <p class="card-subtitle">Synced with your Google Sheets database</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-view-target="tasks">View all</button>
          </div>
          <form id="quick-task-form" class="quick-capture-form">
            <label for="quick-task-input" class="visually-hidden">Add a quick task</label>
            <input type="text" id="quick-task-input" name="title" required placeholder="Add a quick task and press Enter…" enterkeyhint="done">
            <button type="submit" class="btn btn-primary btn-sm">Add</button>
          </form>
          <ul class="divided-list">${activeTasksHtml}</ul>
        </section>

        <section class="card" aria-labelledby="recent-activity-heading">
          <div class="card-header">
            <div>
              <h2 id="recent-activity-heading" class="card-title">Recent notes &amp; inbox</h2>
              <p class="card-subtitle">Latest updates across your workspace</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-view-target="notes">View all</button>
          </div>
          <ul class="divided-list">${recentActivityHtml}</ul>
        </section>
      </div>

      <!-- Right Secondary Column -->
      <div class="stack-col">
        <section class="card" aria-labelledby="status-card-heading">
          <div class="card-header">
            <h2 id="status-card-heading" class="card-title">Status &amp; integration</h2>
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-settings">Edit</button>
          </div>
          <div class="kv-rows">
            <div class="kv-row">
              <span class="kv-label">Backend</span>
              <span class="pill ${store.isConfigured() ? 'pill-info' : 'pill-warn'}">${store.isConfigured() ? 'Apps Script' : 'Local Storage'}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">Sync queue</span>
              <span class="pill ${store.queue.length ? 'pill-warn' : 'pill-ok'}">${store.queue.length ? `${store.queue.length} pending` : 'Up to date'}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">Owner</span>
              <span class="kv-val">${escapeHtml(store.config.ownerName || 'Dion Ananta')}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">Google Account</span>
              <span class="kv-val">${escapeHtml(store.meta.ownerEmail || 'Not linked')}</span>
            </div>
            <div class="kv-row">
              <span class="kv-label">Google Sheet DB</span>
              <span class="kv-val">${store.meta.sheetUrl ? `<a class="bookmark-link" href="${safeUrl(store.meta.sheetUrl)}" target="_blank" rel="noopener noreferrer">Open Sheet →</a>` : 'Pending setup'}</span>
            </div>
          </div>
        </section>

        <section class="card" aria-labelledby="upcoming-schedule-heading">
          <div class="card-header">
            <h2 id="upcoming-schedule-heading" class="card-title">Upcoming schedule</h2>
            <button type="button" class="btn btn-secondary btn-sm" data-view-target="google">Calendar</button>
          </div>
          <div style="display:flex; flex-direction:column; gap:0.65rem;">${meetingsHtml}</div>
        </section>

        <section class="card" aria-labelledby="pinned-links-heading">
          <div class="card-header">
            <h2 id="pinned-links-heading" class="card-title">Quick links</h2>
            <button type="button" class="btn btn-secondary btn-sm" data-action="new-bookmark">Add</button>
          </div>
          <ul class="divided-list">${quickBookmarksHtml}</ul>
        </section>
      </div>
    </div>
  `;
}

function renderTaskRow(task, { compact = false } = {}) {
  const isDone = task.status === 'done';
  const nextStatus = task.status === 'todo' ? 'in_progress' : task.status === 'in_progress' ? 'done' : 'todo';
  const nextLabel = task.status === 'todo' ? 'Start' : task.status === 'in_progress' ? 'Done' : 'Reopen';
  const badgeClass = task.priority === 'high' ? 'pill-danger' : task.priority === 'medium' ? 'pill-warn' : 'pill-ok';

  return `
    <li class="task-card-row">
      <input type="checkbox" aria-label="Mark ${escapeHtml(task.title)} done" ${isDone ? 'checked' : ''} data-toggle-task="${escapeHtml(task.id)}">
      <div class="row-text" style="flex:1;">
        <span class="row-title ${isDone ? 'is-done' : ''}">${escapeHtml(task.title)}</span>
        ${!compact && task.description ? `<p class="row-sub">${escapeHtml(task.description)}</p>` : ''}
        <div class="toolbar-group" style="margin-top:0.35rem;">
          <span class="pill ${badgeClass}">${escapeHtml(task.priority || 'medium')}</span>
          <span class="pill">${escapeHtml(task.category || 'Personal')}</span>
          ${task.dueDate ? `<span class="row-time-meta">${escapeHtml(task.dueDate)}</span>` : ''}
        </div>
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-secondary btn-sm" data-cycle-task="${escapeHtml(task.id)}" data-next-status="${nextStatus}">${nextLabel}</button>
        <button type="button" class="icon-btn" data-edit-entity="tasks" data-id="${escapeHtml(task.id)}" aria-label="Edit task">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
        </button>
        <button type="button" class="icon-btn" data-delete-entity="tasks" data-id="${escapeHtml(task.id)}" aria-label="Delete task">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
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
        <input type="search" id="task-search-input" value="${escapeHtml(uiState.taskSearch || '')}" placeholder="Filter tasks by title or category…">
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
      </div>
    </div>
  `;

  if (layout === 'list') {
    const rows = filtered.map((t) => renderTaskRow(t)).join('') || '<div class="empty-state">No matching tasks found.</div>';
    return `${toolbar}<section class="card"><ul class="divided-list" style="gap:0.6rem;">${rows}</ul></section>`;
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
          <span class="pill">${colItems.length}</span>
        </div>
        <ul style="display:flex; flex-direction:column; gap:0.6rem;">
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
    </div>
  `;

  const cards = filtered.map((n) => `
    <article class="note-card" data-accent="${escapeHtml(n.color || 'slate')}">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(n.title)}</h2>
          <div class="toolbar-group" style="margin-top:0.35rem;">
            <span class="pill">${escapeHtml(n.tag || 'General')}</span>
            ${n.pinned ? '<span class="pill pill-info">Pinned</span>' : ''}
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="icon-btn" data-edit-entity="notes" data-id="${escapeHtml(n.id)}" aria-label="Edit note">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
          </button>
          <button type="button" class="icon-btn" data-delete-entity="notes" data-id="${escapeHtml(n.id)}" aria-label="Delete note">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
      </div>
      <div class="markdown-body" data-note-preview="${escapeHtml(n.id)}"></div>
    </article>
  `).join('') || '<div class="empty-state">No notes yet. Click "+ New note" to create one.</div>';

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
    </div>
  `;

  const cards = filtered.map((b) => {
    const host = getHostname(b.url);
    return `
      <article class="bookmark-card">
        <div class="row-leading">
          <span class="user-avatar" aria-hidden="true">${escapeHtml(host.slice(0, 2).toUpperCase())}</span>
          <div class="row-text">
            <a class="bookmark-link" href="${safeUrl(b.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.title)}</a>
            <span class="row-sub">${escapeHtml(host)}</span>
          </div>
        </div>
        ${b.description ? `<p class="row-sub">${escapeHtml(b.description)}</p>` : ''}
        <div class="card-header">
          <div class="toolbar-group">
            <span class="pill">${escapeHtml(b.category || 'Tools')}</span>
            ${b.pinned ? '<span class="pill pill-info">Pinned</span>' : ''}
          </div>
          <div class="toolbar-group">
            <button type="button" class="icon-btn" data-edit-entity="bookmarks" data-id="${escapeHtml(b.id)}" aria-label="Edit bookmark">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
            </button>
            <button type="button" class="icon-btn" data-delete-entity="bookmarks" data-id="${escapeHtml(b.id)}" aria-label="Delete bookmark">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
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
  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - (timerState.progress || 0));
  const days = getLast7Days();

  const habitsHtml = store.data.habits.map((h) => {
    const completed = Array.isArray(h.completedDates) ? h.completedDates : [];
    const weekCount = days.filter((d) => completed.includes(d.iso)).length;
    return `
      <li class="divided-row">
        <div class="row-text" style="flex:1;">
          <span class="row-title">${escapeHtml(h.name)}</span>
          <span class="row-sub">${weekCount}/${Number(h.targetPerWeek || 5)} days this week</span>
          <div class="habit-days">
            ${days.map((d) => {
              const checked = completed.includes(d.iso);
              return `<button type="button" class="habit-day-btn ${checked ? 'is-checked' : ''}" data-toggle-habit="${escapeHtml(h.id)}" data-date="${d.iso}" aria-pressed="${checked}" title="${d.iso}">${escapeHtml(d.label)}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="icon-btn" data-edit-entity="habits" data-id="${escapeHtml(h.id)}" aria-label="Edit habit">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
          </button>
          <button type="button" class="icon-btn" data-delete-entity="habits" data-id="${escapeHtml(h.id)}" aria-label="Delete habit">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
      </li>
    `;
  }).join('') || '<div class="empty-state">Add your first daily habit to track streaks.</div>';

  const recentLogs = store.data.focusLogs.slice(0, 6).map((log) => `
    <li class="divided-row">
      <div class="row-text">
        <span class="row-title">${escapeHtml(log.taskTitle || 'Deep Focus')}</span>
        <span class="row-sub">${Number(log.minutes || 25)} min</span>
      </div>
      <span class="row-time-meta">${formatDateTime(log.completedAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
    </li>
  `).join('') || '<div class="empty-state">Complete a focus session to log it to your Google Sheet.</div>';

  return `
    <div class="workspace-split">
      <section class="card timer-card" aria-labelledby="timer-heading">
        <h2 id="timer-heading" class="card-title">Focus timer</h2>
        <div class="toolbar-group">
          ${Object.entries(TIMER_PRESETS).map(([key, p]) => `
            <button type="button" class="btn btn-sm ${timerState.mode === key ? 'btn-primary' : 'btn-secondary'}" data-timer-mode="${key}">${escapeHtml(p.label)}</button>
          `).join('')}
        </div>

        <div class="timer-ring-wrap">
          <svg class="timer-svg" viewBox="0 0 210 210" aria-hidden="true">
            <circle class="timer-track" cx="105" cy="105" r="${radius}"></circle>
            <circle class="timer-progress" id="timer-progress-circle" cx="105" cy="105" r="${radius}" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"></circle>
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

      <div class="stack-col">
        <section class="card" aria-labelledby="habits-heading">
          <div class="card-header">
            <h2 id="habits-heading" class="card-title">Daily habits (7 days)</h2>
            <button type="button" class="btn btn-secondary btn-sm" data-action="new-habit">Add</button>
          </div>
          <ul class="divided-list">${habitsHtml}</ul>
        </section>

        <section class="card" aria-labelledby="focus-logs-heading">
          <h2 id="focus-logs-heading" class="card-title">Recent focus sessions</h2>
          <ul class="divided-list">${recentLogs}</ul>
        </section>
      </div>
    </div>
  `;
}

function buildGoogleHubHtml(store, uiState) {
  const cal = store.meta.googleHub?.calendar || { ok: false, events: [] };
  const gmail = store.meta.googleHub?.gmail || { ok: false, unreadCount: 0, threads: [] };
  const onlyUnread = Boolean(uiState.gmailUnreadOnly);
  const threads = (gmail.threads || []).filter((t) => !onlyUnread || t.isUnread);

  return `
    <div class="workspace-split">
      <section class="card" aria-labelledby="hub-gmail-heading">
        <div class="card-header">
          <div>
            <h2 id="hub-gmail-heading" class="card-title">Gmail inbox digest</h2>
            <p class="card-subtitle">${gmail.unreadCount || 0} unread in primary inbox</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-toggle-gmail-unread>
            ${onlyUnread ? 'Show All' : 'Unread Only'}
          </button>
        </div>
        ${!gmail.ok && gmail.error ? `<div class="empty-state">${escapeHtml(gmail.error)}</div>` : ''}
        <ul class="divided-list">
          ${threads.map((m) => `
            <li class="divided-row">
              <div class="row-text" style="flex:1;">
                <a class="bookmark-link" href="${safeUrl(m.gmailUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.subject)}</a>
                <span class="row-sub">${escapeHtml(m.from)}</span>
                ${m.snippet ? `<span class="row-sub">${escapeHtml(m.snippet)}</span>` : ''}
              </div>
              <div class="toolbar-group">
                ${m.isUnread ? '<span class="pill pill-info">Unread</span>' : ''}
                <span class="row-time-meta">${formatDateTime(m.date, { month: 'short', day: 'numeric' })}</span>
              </div>
            </li>
          `).join('') || (gmail.ok ? '<div class="empty-state">No matching inbox threads.</div>' : '')}
        </ul>
      </section>

      <section class="card" aria-labelledby="hub-cal-heading">
        <div class="card-header">
          <div>
            <h2 id="hub-cal-heading" class="card-title">Google Calendar</h2>
            <p class="card-subtitle">Next 7 days • ${cal.events?.length || 0} events</p>
          </div>
          ${store.meta.sheetUrl ? `<a class="btn btn-secondary btn-sm" href="${safeUrl(store.meta.sheetUrl)}" target="_blank" rel="noopener noreferrer">Sheet DB</a>` : ''}
        </div>
        ${!cal.ok && cal.error ? `<div class="empty-state">${escapeHtml(cal.error)}</div>` : ''}
        <div style="display:flex; flex-direction:column; gap:0.65rem;">
          ${(cal.events || []).map((ev, idx) => `
            <div class="meeting-row">
              <div class="meeting-time">
                <strong>${ev.isAllDay ? 'All day' : formatDateTime(ev.start, { hour: '2-digit', minute: '2-digit' })}</strong>
                <span>${formatDateTime(ev.start, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
              </div>
              <span class="meeting-accent ${idx % 2 === 1 ? 'is-amber' : ''}" aria-hidden="true"></span>
              <div class="row-text" style="flex:1;">
                <span class="row-title">${escapeHtml(ev.title)}</span>
                <span class="row-sub">${escapeHtml(ev.location || ev.description || 'Calendar event')}</span>
              </div>
            </div>
          `).join('') || (cal.ok ? '<div class="empty-state">Your schedule is clear for the next 7 days.</div>' : '')}
        </div>
      </section>
    </div>
  `;
}
