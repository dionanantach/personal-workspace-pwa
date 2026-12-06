/**
 * WorkspaceService.gs
 * Manages the Google Spreadsheet schema and CRUD operations for:
 * Tasks, Notes, Bookmarks, Habits, and FocusLogs.
 */

var ENTITY_SCHEMAS = {
  tasks: {
    sheetName: 'Tasks',
    columns: ['id', 'title', 'description', 'status', 'priority', 'category', 'dueDate', 'createdAt', 'updatedAt']
  },
  notes: {
    sheetName: 'Notes',
    columns: ['id', 'title', 'content', 'tag', 'pinned', 'color', 'createdAt', 'updatedAt']
  },
  bookmarks: {
    sheetName: 'Bookmarks',
    columns: ['id', 'title', 'url', 'category', 'description', 'pinned', 'createdAt', 'updatedAt']
  },
  habits: {
    sheetName: 'Habits',
    columns: ['id', 'name', 'frequency', 'targetPerWeek', 'completedDatesJson', 'color', 'createdAt', 'updatedAt']
  },
  focusLogs: {
    sheetName: 'FocusLogs',
    columns: ['id', 'mode', 'minutes', 'taskTitle', 'completedAt', 'createdAt', 'updatedAt']
  }
};

/**
 * Returns or provisions the backing Google Spreadsheet.
 * @return {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getOrCreateWorkspaceSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var sheetId = props.getProperty(PROP_KEY_SHEET_ID);

  if (sheetId) {
    try {
      var existing = SpreadsheetApp.openById(sheetId);
      ensureWorkspaceSheets_(existing, false);
      return existing;
    } catch (err) {
      // Sheet was deleted or inaccessible; fall through to recreate under lock.
    }
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    sheetId = props.getProperty(PROP_KEY_SHEET_ID);
    if (sheetId) {
      try {
        var rechecked = SpreadsheetApp.openById(sheetId);
        ensureWorkspaceSheets_(rechecked, false);
        return rechecked;
      } catch (e) {
        // Recreate below
      }
    }

    var ss = SpreadsheetApp.create('Personal Workspace DB');
    props.setProperty(PROP_KEY_SHEET_ID, ss.getId());
    ensureWorkspaceSheets_(ss, true);
    return ss;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Ensures all schema sheets exist with headers and optional starter rows.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {boolean} seedStarterData
 */
function ensureWorkspaceSheets_(ss, seedStarterData) {
  var entityKeys = Object.keys(ENTITY_SCHEMAS);
  var defaultSheet = ss.getSheetByName('Sheet1');

  for (var i = 0; i < entityKeys.length; i++) {
    var schema = ENTITY_SCHEMAS[entityKeys[i]];
    var sheet = ss.getSheetByName(schema.sheetName);

    if (!sheet) {
      sheet = ss.insertSheet(schema.sheetName);
      sheet.getRange(1, 1, 1, schema.columns.length).setValues([schema.columns]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, schema.columns.length)
        .setBackground('#0f172a')
        .setFontColor('#f8fafc')
        .setFontWeight('bold');
    } else if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, schema.columns.length).setValues([schema.columns]);
      sheet.setFrozenRows(1);
    }
  }

  if (defaultSheet && ss.getSheets().length > 1) {
    ss.deleteSheet(defaultSheet);
  }

  if (seedStarterData) {
    seedInitialWorkspaceData_(ss);
  }
}

/**
 * Populates clean starter records on brand-new DB creation.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 */
function seedInitialWorkspaceData_(ss) {
  var now = new Date().toISOString();
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');

  upsertEntity_(ss, 'tasks', {
    id: 'task_welcome_1',
    title: 'Explore Personal Workspace PWA',
    description: 'Try switching between List and Kanban views, adding a quick note, or starting a 25-minute focus sprint.',
    status: 'todo',
    priority: 'high',
    category: 'Personal',
    dueDate: today,
    createdAt: now,
    updatedAt: now
  });

  upsertEntity_(ss, 'notes', {
    id: 'note_welcome_1',
    title: 'Welcome to Your Personal Workspace',
    content: '# Workspace Ready\n\nAll tasks, notes, bookmarks, habits, and focus sessions sync directly to your **Google Sheets** database via **Apps Script**.\n\n- Works offline with automatic background sync\n- Integrates Google Calendar & Gmail digest\n- Supports Markdown notes & Focus timer',
    tag: 'Guide',
    pinned: true,
    color: 'indigo',
    createdAt: now,
    updatedAt: now
  });

  upsertEntity_(ss, 'bookmarks', {
    id: 'bm_welcome_1',
    title: 'Google Apps Script Dashboard',
    url: 'https://script.google.com',
    category: 'Tools',
    description: 'Manage your Apps Script deployments and execution logs.',
    pinned: true,
    createdAt: now,
    updatedAt: now
  });

  upsertEntity_(ss, 'habits', {
    id: 'habit_welcome_1',
    name: 'Deep Work (25m+)',
    frequency: 'daily',
    targetPerWeek: 5,
    completedDates: [],
    color: 'emerald',
    createdAt: now,
    updatedAt: now
  });
}

/**
 * Fetches all workspace collections in one pass.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @return {Object}
 */
function getAllWorkspaceData_(ss) {
  return {
    tasks: listEntities_(ss, 'tasks'),
    notes: listEntities_(ss, 'notes'),
    bookmarks: listEntities_(ss, 'bookmarks'),
    habits: listEntities_(ss, 'habits'),
    focusLogs: listEntities_(ss, 'focusLogs')
  };
}

/**
 * Lists all records for a given entity key.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {string} entity
 * @return {Array<Object>}
 */
function listEntities_(ss, entity) {
  var schema = ENTITY_SCHEMAS[entity];
  if (!schema) {
    throw new Error('Unsupported entity: ' + entity);
  }

  var sheet = ss.getSheetByName(schema.sheetName);
  if (!sheet || sheet.getLastRow() < 2) {
    return [];
  }

  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var items = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!row[0]) continue;
    items.push(rowToObject_(entity, headers, row));
  }
  return items;
}

/**
 * Inserts or updates a record by id.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {string} entity
 * @param {Object} payload
 * @return {Object}
 */
function upsertEntity_(ss, entity, payload) {
  var schema = ENTITY_SCHEMAS[entity];
  if (!schema) {
    throw new Error('Unsupported entity: ' + entity);
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ss.getSheetByName(schema.sheetName);
    var now = new Date().toISOString();
    var normalized = normalizePayload_(entity, payload, now);

    var lastRow = sheet.getLastRow();
    var targetRowIndex = -1;

    if (lastRow >= 2) {
      var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === String(normalized.id)) {
          targetRowIndex = i + 2;
          break;
        }
      }
    }

    var rowValues = objectToRow_(schema.columns, normalized);
    if (targetRowIndex > 0) {
      // Preserve original createdAt if omitted on update
      var existingCreatedAt = sheet.getRange(targetRowIndex, schema.columns.indexOf('createdAt') + 1).getValue();
      if (existingCreatedAt && !payload.createdAt) {
        normalized.createdAt = String(existingCreatedAt);
        rowValues = objectToRow_(schema.columns, normalized);
      }
      sheet.getRange(targetRowIndex, 1, 1, schema.columns.length).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }

    return toClientObject_(entity, normalized);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Deletes an entity row by id.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {string} entity
 * @param {string} id
 * @return {boolean}
 */
function deleteEntity_(ss, entity, id) {
  var schema = ENTITY_SCHEMAS[entity];
  if (!schema) {
    throw new Error('Unsupported entity: ' + entity);
  }
  if (!id) return false;

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ss.getSheetByName(schema.sheetName);
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return false;

    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(id)) {
        sheet.deleteRow(i + 2);
        return true;
      }
    }
    return false;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Toggles a YYYY-MM-DD completion date for a habit.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {string} id
 * @param {string} dateStr
 * @return {Object}
 */
function toggleHabitDate_(ss, id, dateStr) {
  var habits = listEntities_(ss, 'habits');
  var target = null;
  for (var i = 0; i < habits.length; i++) {
    if (String(habits[i].id) === String(id)) {
      target = habits[i];
      break;
    }
  }
  if (!target) {
    throw new Error('Habit not found: ' + id);
  }

  var dates = Array.isArray(target.completedDates) ? target.completedDates.slice() : [];
  var idx = dates.indexOf(dateStr);
  if (idx >= 0) {
    dates.splice(idx, 1);
  } else {
    dates.push(dateStr);
    dates.sort();
  }
  target.completedDates = dates;
  return upsertEntity_(ss, 'habits', target);
}

/**
 * Executes a batch of queued offline operations in order.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} ss
 * @param {Array<Object>} operations
 * @return {Array<Object>}
 */
function processSyncBatch_(ss, operations) {
  var results = [];
  for (var i = 0; i < operations.length; i++) {
    var op = operations[i];
    try {
      if (op.action === 'upsert') {
        var saved = upsertEntity_(ss, op.entity, op.payload || {});
        results.push({ ok: true, opId: op.opId, item: saved });
      } else if (op.action === 'delete') {
        var deleted = deleteEntity_(ss, op.entity, op.id);
        results.push({ ok: true, opId: op.opId, deleted: deleted });
      } else if (op.action === 'toggleHabit') {
        var habit = toggleHabitDate_(ss, op.id, op.date);
        results.push({ ok: true, opId: op.opId, item: habit });
      } else if (op.action === 'logFocus') {
        var logItem = upsertEntity_(ss, 'focusLogs', op.payload || {});
        results.push({ ok: true, opId: op.opId, item: logItem });
      } else {
        results.push({ ok: false, opId: op.opId, error: 'Unknown batch op: ' + op.action });
      }
    } catch (err) {
      results.push({ ok: false, opId: op.opId, error: err && err.message ? err.message : String(err) });
    }
  }
  return results;
}

/**
 * Normalizes incoming payload fields for storage.
 */
function normalizePayload_(entity, payload, nowIso) {
  var id = payload.id ? String(payload.id).trim() : entity + '_' + Utilities.getUuid().slice(0, 8);
  var createdAt = payload.createdAt ? String(payload.createdAt) : nowIso;
  var updatedAt = nowIso;

  if (entity === 'tasks') {
    return {
      id: id,
      title: String(payload.title || 'Untitled Task').trim(),
      description: String(payload.description || ''),
      status: String(payload.status || 'todo'),
      priority: String(payload.priority || 'medium'),
      category: String(payload.category || 'Personal'),
      dueDate: String(payload.dueDate || ''),
      createdAt: createdAt,
      updatedAt: updatedAt
    };
  }

  if (entity === 'notes') {
    return {
      id: id,
      title: String(payload.title || 'Untitled Note').trim(),
      content: String(payload.content || ''),
      tag: String(payload.tag || 'General'),
      pinned: Boolean(payload.pinned),
      color: String(payload.color || 'slate'),
      createdAt: createdAt,
      updatedAt: updatedAt
    };
  }

  if (entity === 'bookmarks') {
    return {
      id: id,
      title: String(payload.title || 'Untitled Bookmark').trim(),
      url: String(payload.url || 'https://').trim(),
      category: String(payload.category || 'Tools'),
      description: String(payload.description || ''),
      pinned: Boolean(payload.pinned),
      createdAt: createdAt,
      updatedAt: updatedAt
    };
  }

  if (entity === 'habits') {
    var dates = Array.isArray(payload.completedDates) ? payload.completedDates : [];
    return {
      id: id,
      name: String(payload.name || 'Daily Habit').trim(),
      frequency: String(payload.frequency || 'daily'),
      targetPerWeek: Number(payload.targetPerWeek || 5),
      completedDatesJson: JSON.stringify(dates),
      color: String(payload.color || 'indigo'),
      createdAt: createdAt,
      updatedAt: updatedAt
    };
  }

  if (entity === 'focusLogs') {
    return {
      id: id,
      mode: String(payload.mode || 'focus'),
      minutes: Number(payload.minutes || 25),
      taskTitle: String(payload.taskTitle || 'Deep Focus'),
      completedAt: String(payload.completedAt || nowIso),
      createdAt: createdAt,
      updatedAt: updatedAt
    };
  }

  throw new Error('Unsupported entity: ' + entity);
}

/**
 * Converts normalized storage object to row array matching schema.columns.
 */
function objectToRow_(columns, obj) {
  var row = [];
  for (var i = 0; i < columns.length; i++) {
    var val = obj[columns[i]];
    row.push(val === undefined || val === null ? '' : val);
  }
  return row;
}

/**
 * Maps a sheet row back to a client object.
 */
function rowToObject_(entity, headers, row) {
  var obj = {};
  for (var i = 0; i < headers.length; i++) {
    obj[headers[i]] = row[i];
  }
  return toClientObject_(entity, obj);
}

/**
 * Formats stored object fields cleanly for the PWA client.
 */
function toClientObject_(entity, obj) {
  if (entity === 'notes' || entity === 'bookmarks') {
    obj.pinned = obj.pinned === true || String(obj.pinned).toLowerCase() === 'true';
  }
  if (entity === 'habits') {
    var parsed = [];
    try {
      parsed = JSON.parse(obj.completedDatesJson || '[]');
    } catch (e) {
      parsed = [];
    }
    obj.completedDates = Array.isArray(parsed) ? parsed : [];
    delete obj.completedDatesJson;
    obj.targetPerWeek = Number(obj.targetPerWeek || 5);
  }
  if (entity === 'focusLogs') {
    obj.minutes = Number(obj.minutes || 25);
  }
  if (entity === 'tasks' && obj.dueDate instanceof Date) {
    obj.dueDate = Utilities.formatDate(obj.dueDate, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return obj;
}
