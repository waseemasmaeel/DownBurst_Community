/**
 * DownBurst Extension — Popup Script
 */

// ── Elements ──────────────────────────────────────────────────────────────────
const statusDot    = document.getElementById('statusDot');
const urlInput     = document.getElementById('urlInput');
const sendBtn      = document.getElementById('sendBtn');
const statusMsg    = document.getElementById('statusMsg');
const pageUrl      = document.getElementById('pageUrl');
const pageFavicon  = document.getElementById('pageFavicon');
const sendPageBtn  = document.getElementById('sendPageBtn');
const gearBtn      = document.getElementById('gearBtn');
const settingsPanel= document.getElementById('settingsPanel');
const cfgUrl       = document.getElementById('cfgUrl');
const cfgSecret    = document.getElementById('cfgSecret');
const saveBtn      = document.getElementById('saveBtn');

let currentTabUrl = '';
let settingsOpen  = false;

// ── Helpers ───────────────────────────────────────────────────────────────────
function setStatus(state) {
  statusDot.className = 'status-dot ' + state;
}

function setMsg(msg, type = '') {
  statusMsg.textContent = msg;
  statusMsg.className = type;
}

function resetBtn() {
  sendBtn.textContent = '⚡ Download with DownBurst';
  sendBtn.className   = '';
  sendBtn.disabled    = false;
}

function fileName(url) {
  try {
    const path = decodeURIComponent(new URL(url).pathname);
    return path.split('/').pop() || url.slice(0, 40);
  } catch { return url.slice(0, 40); }
}

// ── Check aria2 connection ────────────────────────────────────────────────────
// Route through background service worker — popup pages cannot bypass LNA.
// The SW has host_permissions so it can reach localhost:6800 without issues.
async function checkConnection() {
  setStatus('checking');
  const cfg = await chrome.runtime.sendMessage({ type: 'GET_CFG' });
  cfgUrl.value    = cfg.rpcUrl || '';
  cfgSecret.value = cfg.secret || '';

  const result = await chrome.runtime.sendMessage({ type: 'TEST_CONNECTION' });
  if (result && result.ok) {
    setStatus('online');
    setMsg('Connected — aria2 v' + result.version, 'ok');
  } else {
    setStatus('offline');
    setMsg(result?.reason || 'Cannot reach aria2 — is DownBurst running?', 'err');
  }
}

// ── Load current tab URL ──────────────────────────────────────────────────────
async function loadCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  currentTabUrl = tab.url || '';

  // Show favicon
  if (tab.favIconUrl) {
    pageFavicon.src = tab.favIconUrl;
  } else {
    pageFavicon.style.display = 'none';
  }

  // Truncate URL for display
  const display = currentTabUrl.length > 48
    ? currentTabUrl.slice(0, 45) + '…'
    : currentTabUrl;
  pageUrl.textContent = display || '—';
  pageUrl.title = currentTabUrl;
}

// ── Send URL to aria2 ─────────────────────────────────────────────────────────
async function sendUrl(url) {
  if (!url || !url.trim()) {
    setMsg('Please enter a URL', 'err');
    return;
  }
  url = url.trim();

  sendBtn.disabled    = true;
  sendBtn.textContent = 'Sending…';
  setMsg('');

  const result = await chrome.runtime.sendMessage({ type: 'SEND_URL', url });

  if (result && result.ok) {
    sendBtn.textContent = '✓ Added!';
    sendBtn.className   = 'success';
    setMsg('Added: ' + fileName(url), 'ok');
    urlInput.value = '';
    setTimeout(resetBtn, 2500);
  } else {
    sendBtn.textContent = '✗ Failed';
    sendBtn.className   = 'error';
    setMsg(result?.reason || 'Could not connect to aria2', 'err');
    setTimeout(resetBtn, 3000);
  }
}

// ── Send current page URL ─────────────────────────────────────────────────────
sendPageBtn.addEventListener('click', async () => {
  if (!currentTabUrl) return;
  sendPageBtn.textContent = '…';
  sendPageBtn.disabled    = true;

  const result = await chrome.runtime.sendMessage({
    type: 'SEND_URL',
    url:  currentTabUrl,
  });

  if (result && result.ok) {
    sendPageBtn.textContent = '✓ Sent';
    setMsg('Page URL added to DownBurst', 'ok');
  } else {
    sendPageBtn.textContent = '✗ Error';
    setMsg(result?.reason || 'Failed', 'err');
  }

  setTimeout(() => {
    sendPageBtn.textContent = '⚡ Send';
    sendPageBtn.disabled    = false;
  }, 2500);
});

// ── Main send button ──────────────────────────────────────────────────────────
sendBtn.addEventListener('click', () => sendUrl(urlInput.value));
urlInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') sendUrl(urlInput.value);
});

// ── Settings toggle ───────────────────────────────────────────────────────────
gearBtn.addEventListener('click', () => {
  settingsOpen = !settingsOpen;
  settingsPanel.style.display = settingsOpen ? 'block' : 'none';
  gearBtn.style.color = settingsOpen ? 'var(--fire-gold)' : '';
});

// ── Save settings ─────────────────────────────────────────────────────────────
saveBtn.addEventListener('click', async () => {
  const cfg = {
    rpcUrl:  cfgUrl.value.trim()    || 'http://localhost:6800/jsonrpc',
    secret:  cfgSecret.value.trim() || '',
    enabled: true,
  };
  await chrome.runtime.sendMessage({ type: 'SAVE_CFG', cfg });
  saveBtn.textContent = '✓ Saved';
  setTimeout(() => { saveBtn.textContent = 'Save Settings'; }, 1500);
  await checkConnection();
});

// ── Init ──────────────────────────────────────────────────────────────────────
(async () => {
  await loadCurrentTab();
  await checkConnection();
})();
