/**
 * api.js
 * Client for Google Apps Script Web App API.
 * Uses text/plain;charset=utf-8 for POST requests to avoid CORS preflight OPTIONS,
 * which Google Apps Script Web Apps do not serve.
 */

const REQUEST_TIMEOUT_MS = 20000;

/**
 * Validates that a string looks like a Google Apps Script Web App URL.
 * @param {string} url
 * @returns {boolean}
 */
export function isValidGasUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' && parsed.hostname === 'script.google.com';
  } catch {
    return false;
  }
}

/**
 * Runs a fetch with an AbortController timeout.
 * @param {string} url
 * @param {RequestInit} options
 * @returns {Promise<any>}
 */
async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      redirect: 'follow',
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Apps Script returned non-JSON response. Check Web App deployment permissions.');
    }

    if (!data.ok) {
      throw new Error(data.error || 'Apps Script request failed.');
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Performs an authenticated GET call to Apps Script.
 * @param {string} baseUrl
 * @param {string} token
 * @param {string} action
 * @param {Record<string, string | number>} extraParams
 */
export async function gasGet(baseUrl, token, action, extraParams = {}) {
  const url = new URL(baseUrl.trim());
  url.searchParams.set('action', action);
  if (token) {
    url.searchParams.set('token', token.trim());
  }
  for (const [k, v] of Object.entries(extraParams)) {
    if (v !== undefined && v !== null) {
      url.searchParams.set(k, String(v));
    }
  }
  return fetchJson(url.toString(), { method: 'GET' });
}

/**
 * Performs an authenticated POST call to Apps Script using text/plain CORS-simple content type.
 * @param {string} baseUrl
 * @param {string} token
 * @param {string} action
 * @param {Record<string, any>} payload
 */
export async function gasPost(baseUrl, token, action, payload = {}) {
  return fetchJson(baseUrl.trim(), {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify({
      token: token.trim(),
      action,
      ...payload
    })
  });
}

/**
 * Health check (no token required).
 * @param {string} baseUrl
 */
export async function checkGasHealth(baseUrl) {
  const url = new URL(baseUrl.trim());
  url.searchParams.set('action', 'health');
  return fetchJson(url.toString(), { method: 'GET' });
}
