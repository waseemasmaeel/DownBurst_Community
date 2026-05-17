/**
 * DownBurst Extension — Background Service Worker
 * Manifest V3 — Chrome/Edge compatible
 *
 * Fixes applied:
 *  1. Single onInstalled handler (was duplicated → context menu errors)
 *  2. Keep-alive via chrome.alarms (service worker was sleeping after ~30s)
 *  3. LNA: Access-Control-Request-Private-Network header on aria2 fetch
 *  4. sync.json read via chrome.runtime.getURL (correct for MV3 packages)
 *  5. testAria2Connection() exposed to popup via message
 */

// ── Default config ────────────────────────────────────────────────────────────
const DEFAULT_CFG = {
  rpcUrl:  'http://localhost:6800/jsonrpc',
  secret:  '',
  enabled: true,
};

// ── Download extensions ───────────────────────────────────────────────────────
const DL_EXTENSIONS = new Set([
  'zip','rar','7z','tar','gz','bz2','xz','zst',
  'exe','msi','dmg','pkg','deb','rpm','apk',
  'iso','img',
  'mp4','mkv','avi','mov','wmv','flv','webm','m4v','ts',
  'mp3','flac','aac','wav','ogg','m4a',
  'pdf','epub','mobi',
  'torrent',
  'bin','dat','sqlite','db',
]);

// ── Helpers ───────────────────────────────────────────────────────────────────
function getCfg() {
  return new Promise(resolve => chrome.storage.sync.get(DEFAULT_CFG, resolve));
}

function isDownloadUrl(url) {
  try {
    const ext = new URL(url).pathname.toLowerCase().split('.').pop();
    return DL_EXTENSIONS.has(ext);
  } catch { return false; }
}

function fileName(url) {
  try {
    return decodeURIComponent(new URL(url).pathname).split('/').pop() || url;
  } catch { return url; }
}

// ── Keep-alive: prevent service worker from sleeping ─────────────────────────
// MV3 service workers are terminated after ~30s idle.
// chrome.alarms fires every 25s to keep the SW alive without draining battery.
function setupKeepAlive() {
  chrome.alarms.get('db-keepalive', alarm => {
    if (!alarm) {
      chrome.alarms.create('db-keepalive', { periodInMinutes: 0.4 });
    }
  });
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'db-keepalive') {
    chrome.storage.sync.get('enabled', () => {});
  }
});

// ── Auto-sync secret from launcher ───────────────────────────────────────────
// sync.json is written by downburst_tray.py on every launch.
// chrome.runtime.getURL reads it from inside the extension package —
// no cross-origin fetch, no LNA issue.
async function syncFromLauncher() {
  try {
    const res = await fetch(chrome.runtime.getURL('sync.json'), { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data.secret && data.rpcUrl) {
      await chrome.storage.sync.set({ rpcUrl: data.rpcUrl, secret: data.secret, enabled: true });
    }
  } catch { /* absent — user configures manually in popup */ }
}

// ── aria2 fetch (with LNA header) ────────────────────────────────────────────
// The service worker has host_permissions for localhost:6800 which exempts
// it from LNA restrictions. The header is added for robustness on Chrome 130+.
async function aria2Fetch(method, params = []) {
  const cfg = await getCfg();
  const tokenParams = cfg.secret ? [`token:${cfg.secret}`, ...params] : params;

  const res = await fetch(cfg.rpcUrl, {
    method:  'POST',
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Request-Private-Network': 'true',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id:      Date.now().toString(),
      method,
      params:  tokenParams,
    }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.result;
}

// ── Send URL to aria2 ────────────────────────────────────────────────────────
async function sendToAria2(url) {
  const cfg = await getCfg();
  if (!cfg.enabled) return { ok: false, reason: 'Extension is disabled' };
  try {
    const gid = await aria2Fetch('aria2.addUri', [[url]]);
    return { ok: true, gid };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

// ── Test connection ───────────────────────────────────────────────────────────
async function testConnection() {
  try {
    const result = await aria2Fetch('aria2.getVersion');
    return { ok: true, version: result.version };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

// ── Notification ─────────────────────────────────────────────────────────────
function notify(title, message) {
  chrome.notifications.create('db-' + Date.now(), {
    type:     'basic',
    iconUrl:  'icons/icon48.png',
    title,
    message,
    priority: 0,
  });
}

// ── onInstalled (single handler — was duplicated before) ─────────────────────
chrome.runtime.onInstalled.addListener(({ reason }) => {
  // Remove all first to avoid "already exists" error on extension reload
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id:       'db-send-link',
      title:    'Download with DownBurst',
      contexts: ['link', 'image', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id:       'db-send-page',
      title:    'Download page URL with DownBurst',
      contexts: ['page'],
    });
  });

  // Sync token and setup keep-alive (non-blocking)
  syncFromLauncher();
  setupKeepAlive();

  if (reason === 'install') {
    notify('DownBurst installed!', 'Right-click any download link → Download with DownBurst');
  }
});

// Re-sync + keep-alive on browser startup
chrome.runtime.onStartup.addListener(() => {
  syncFromLauncher();
  setupKeepAlive();
});

// ── Context menu click ────────────────────────────────────────────────────────
chrome.contextMenus.onClicked.addListener(async (info) => {
  const url = info.linkUrl || info.srcUrl || info.pageUrl;
  if (!url) return;

  const result = await sendToAria2(url);
  if (result.ok) {
    notify('DownBurst', `Added: ${fileName(url)}`);
  } else {
    notify('DownBurst — Failed', result.reason || 'Could not reach aria2');
  }
});

// ── Message handler ───────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {

  if (msg.type === 'SEND_URL') {
    sendToAria2(msg.url).then(sendResponse);
    return true;
  }

  if (msg.type === 'TEST_CONNECTION') {
    testConnection().then(sendResponse);
    return true;
  }

  if (msg.type === 'GET_CFG') {
    getCfg().then(sendResponse);
    return true;
  }

  if (msg.type === 'SAVE_CFG') {
    chrome.storage.sync.set(msg.cfg, () => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'CHECK_URL') {
    sendResponse({ intercept: isDownloadUrl(msg.url) });
    return false;
  }

  if (msg.type === 'INTERCEPT_URL') {
    sendToAria2(msg.url).then(result => {
      sendResponse(result);
      if (result.ok) {
        notify('DownBurst', `Added: ${fileName(msg.url)}`);
      } else {
        notify('DownBurst — Failed', result.reason || 'Could not reach aria2');
      }
    });
    return true;
  }

  return false;
});
