/**
 * Personal Workspace API - Google Apps Script Web App Entrypoint
 * Supports GET/POST JSON requests from an external PWA (e.g. GitHub Pages).
 */

var API_VERSION = '1.0.0';
var PROP_KEY_TOKEN = 'WORKSPACE_KEY';
var PROP_KEY_SHEET_ID = 'SHEET_ID';

/**
 * Manual setup helper runnable from the Apps Script IDE.
 * Creates the backing Google Spreadsheet (if missing) and sets/generates WORKSPACE_KEY.
 * @param {string=} customKey Optional custom workspace access key.
 * @return {Object} Setup summary.
 */
function setupWorkspace(customKey) {
  var props = PropertiesService.getScriptProperties();
  var key = customKey ? String(customKey).trim() : props.getProperty(PROP_KEY_TOKEN);

  if (!key && typeof getDefaultWorkspaceKey_ === 'function') {
    key = String(getDefaultWorkspaceKey_() || '').trim();
  }
  if (!key) {
    key = generateSecureKey_();
  }

  props.setProperty(PROP_KEY_TOKEN, key);
  var ss = getOrCreateWorkspaceSpreadsheet_();

  var info = {
    ok: true,
    version: API_VERSION,
    sheetId: ss.getId(),
    sheetUrl: ss.getUrl(),
    workspaceKeyConfigured: true
  };
  Logger.log('Personal Workspace initialized: ' + JSON.stringify(info));
  return info;
}

/**
 * HTTP GET handler.
 * @param {GoogleAppsScript.Events.DoGet} e
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doGet(e) {
  var params = (e && e.parameter) || {};
  var action = String(params.action || 'health').trim();

  if (action === 'health') {
    return jsonResponse_({
      ok: true,
      status: 'ready',
      version: API_VERSION,
      timestamp: new Date().toISOString()
    });
  }

  if (!verifyToken_(params.token)) {
    return jsonResponse_({ ok: false, error: 'Unauthorized: invalid workspace key.', code: 'UNAUTHORIZED' });
  }

  try {
    if (action === 'bootstrap') {
      var days = clampInt_(params.days, 1, 30, 7);
      var ss = getOrCreateWorkspaceSpreadsheet_();
      var data = getAllWorkspaceData_(ss);
      var googleHub = getGoogleHubDigest_(days);

      return jsonResponse_({
        ok: true,
        version: API_VERSION,
        timestamp: new Date().toISOString(),
        workspace: {
          sheetId: ss.getId(),
          sheetUrl: ss.getUrl(),
          ownerEmail: safeGetEffectiveEmail_(),
          timeZone: Session.getScriptTimeZone()
        },
        data: data,
        googleHub: googleHub
      });
    }

    if (action === 'list') {
      var entity = String(params.entity || '').trim();
      var ssList = getOrCreateWorkspaceSpreadsheet_();
      return jsonResponse_({
        ok: true,
        entity: entity,
        items: listEntities_(ssList, entity)
      });
    }

    if (action === 'googleHub') {
      var hubDays = clampInt_(params.days, 1, 30, 7);
      return jsonResponse_({
        ok: true,
        googleHub: getGoogleHubDigest_(hubDays)
      });
    }

    return jsonResponse_({ ok: false, error: 'Unknown action: ' + action, code: 'BAD_REQUEST' });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
      code: 'SERVER_ERROR'
    });
  }
}

/**
 * HTTP POST handler. Accepts text/plain or application/json JSON payload.
 * @param {GoogleAppsScript.Events.DoPost} e
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doPost(e) {
  var body;
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    body = JSON.parse(raw);
  } catch (parseErr) {
    return jsonResponse_({ ok: false, error: 'Invalid JSON request body.', code: 'BAD_JSON' });
  }

  if (!verifyToken_(body.token)) {
    return jsonResponse_({ ok: false, error: 'Unauthorized: invalid workspace key.', code: 'UNAUTHORIZED' });
  }

  var action = String(body.action || '').trim();

  try {
    var ss = getOrCreateWorkspaceSpreadsheet_();

    if (action === 'setup') {
      return jsonResponse_({
        ok: true,
        workspace: {
          sheetId: ss.getId(),
          sheetUrl: ss.getUrl(),
          ownerEmail: safeGetEffectiveEmail_(),
          timeZone: Session.getScriptTimeZone()
        }
      });
    }

    if (action === 'upsert') {
      var saved = upsertEntity_(ss, body.entity, body.payload || {});
      return jsonResponse_({ ok: true, entity: body.entity, item: saved });
    }

    if (action === 'delete') {
      var deleted = deleteEntity_(ss, body.entity, body.id);
      return jsonResponse_({ ok: true, entity: body.entity, deleted: deleted, id: body.id });
    }

    if (action === 'logFocus') {
      var logItem = upsertEntity_(ss, 'focusLogs', body.payload || {});
      return jsonResponse_({ ok: true, item: logItem });
    }

    if (action === 'toggleHabit') {
      var habit = toggleHabitDate_(ss, body.id, body.date);
      return jsonResponse_({ ok: true, item: habit });
    }

    if (action === 'syncBatch') {
      var ops = Array.isArray(body.operations) ? body.operations : [];
      var results = processSyncBatch_(ss, ops);
      var freshData = getAllWorkspaceData_(ss);
      return jsonResponse_({
        ok: true,
        results: results,
        data: freshData,
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'rotateKey') {
      var nextKey = String(body.newKey || '').trim();
      if (nextKey.length < 12) {
        return jsonResponse_({ ok: false, error: 'Workspace key must be at least 12 characters.', code: 'WEAK_KEY' });
      }
      PropertiesService.getScriptProperties().setProperty(PROP_KEY_TOKEN, nextKey);
      return jsonResponse_({ ok: true, message: 'Workspace key updated.' });
    }

    return jsonResponse_({ ok: false, error: 'Unknown POST action: ' + action, code: 'BAD_REQUEST' });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
      code: 'SERVER_ERROR'
    });
  }
}

/**
 * Verifies the incoming workspace access token using constant-time comparison.
 * @param {string} providedToken
 * @return {boolean}
 */
function verifyToken_(providedToken) {
  if (!providedToken || typeof providedToken !== 'string') {
    return false;
  }

  var props = PropertiesService.getScriptProperties();
  var expected = props.getProperty(PROP_KEY_TOKEN);

  if (!expected && typeof getDefaultWorkspaceKey_ === 'function') {
    var fallbackKey = String(getDefaultWorkspaceKey_() || '').trim();
    if (fallbackKey) {
      props.setProperty(PROP_KEY_TOKEN, fallbackKey);
      expected = fallbackKey;
    }
  }

  if (!expected) {
    return false;
  }

  return safeCompare_(String(providedToken).trim(), String(expected).trim());
}

/**
 * Constant-time string equality check.
 * @param {string} a
 * @param {string} b
 * @return {boolean}
 */
function safeCompare_(a, b) {
  var lenA = a.length;
  var lenB = b.length;
  var maxLen = Math.max(lenA, lenB);
  var mismatch = lenA === lenB ? 0 : 1;

  for (var i = 0; i < maxLen; i++) {
    var charA = i < lenA ? a.charCodeAt(i) : 0;
    var charB = i < lenB ? b.charCodeAt(i) : 0;
    mismatch |= (charA ^ charB);
  }
  return mismatch === 0;
}

/**
 * Generates a URL-safe random secret key.
 * @return {string}
 */
function generateSecureKey_() {
  var bytes = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  return 'pw_' + bytes.slice(0, 32);
}

/**
 * Builds a JSON TextOutput response.
 * @param {Object} payload
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Clamps an integer parameter within bounds.
 * @param {*} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @return {number}
 */
function clampInt_(value, min, max, fallback) {
  var n = parseInt(value, 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Safely returns the effective user's email if authorized.
 * @return {string}
 */
function safeGetEffectiveEmail_() {
  try {
    return Session.getEffectiveUser().getEmail() || '';
  } catch (e) {
    return '';
  }
}
