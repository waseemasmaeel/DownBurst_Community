/**
 * DownBurst Extension — Content Script
 * Detects download links on pages and shows a confirmation button
 */

const DL_EXTENSIONS = [
  'zip','rar','7z','tar','gz','bz2','xz','zst',
  'exe','msi','dmg','pkg','deb','rpm','apk',
  'iso','img',
  'mp4','mkv','avi','mov','wmv','flv','webm','m4v','ts',
  'mp3','flac','aac','wav','ogg','m4a',
  'pdf','epub','mobi',
  'torrent',
  'bin','dat',
];

function isDownloadHref(href) {
  if (!href || href.startsWith('#') || href.startsWith('javascript:')) return false;
  try {
    const path = new URL(href, location.href).pathname.toLowerCase();
    const ext  = path.split('.').pop();
    return DL_EXTENSIONS.includes(ext);
  } catch { return false; }
}

function fileName(href) {
  try {
    const path = decodeURIComponent(new URL(href, location.href).pathname);
    return path.split('/').pop() || href;
  } catch { return href; }
}

// ── Inject stylesheet once ────────────────────────────────────────────────────
function injectStyles() {
  if (document.getElementById('db-ext-style')) return;
  const s = document.createElement('style');
  s.id = 'db-ext-style';
  s.textContent = `
    .db-btn {
      display: inline-flex !important;
      align-items: center !important;
      gap: 4px !important;
      margin-left: 6px !important;
      padding: 2px 8px !important;
      background: #F5A623 !important;
      color: #000 !important;
      border: none !important;
      border-radius: 4px !important;
      font-size: 11px !important;
      font-weight: 700 !important;
      font-family: system-ui, sans-serif !important;
      cursor: pointer !important;
      text-decoration: none !important;
      vertical-align: middle !important;
      white-space: nowrap !important;
      letter-spacing: 0.3px !important;
      line-height: 1.6 !important;
      box-shadow: none !important;
      transition: background 0.15s !important;
      z-index: 99999 !important;
    }
    .db-btn:hover {
      background: #E8730A !important;
      color: #000 !important;
    }
    .db-btn.db-sent {
      background: #2ECC71 !important;
      color: #000 !important;
      pointer-events: none !important;
    }
    .db-btn.db-error {
      background: #E74C3C !important;
      color: #fff !important;
      pointer-events: none !important;
    }
    .db-toast {
      position: fixed !important;
      bottom: 24px !important;
      right: 24px !important;
      z-index: 2147483647 !important;
      background: #1a1a1a !important;
      color: #F5A623 !important;
      font-family: system-ui, sans-serif !important;
      font-size: 13px !important;
      font-weight: 500 !important;
      padding: 10px 16px !important;
      border-radius: 8px !important;
      border-left: 3px solid #F5A623 !important;
      box-shadow: 0 4px 20px rgba(0,0,0,0.4) !important;
      max-width: 320px !important;
      word-break: break-all !important;
      animation: db-slide-in 0.2s ease !important;
    }
    .db-toast.db-toast-err {
      color: #E74C3C !important;
      border-left-color: #E74C3C !important;
    }
    @keyframes db-slide-in {
      from { opacity: 0; transform: translateY(10px); }
      to   { opacity: 1; transform: translateY(0); }
    }
  `;
  document.head.appendChild(s);
}

// ── Toast notification ────────────────────────────────────────────────────────
function showToast(msg, isError = false) {
  const t = document.createElement('div');
  t.className = 'db-toast' + (isError ? ' db-toast-err' : '');
  t.textContent = (isError ? '⚠ DownBurst: ' : '⚡ DownBurst: ') + msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

// ── Inject DownBurst button next to a link ────────────────────────────────────
function injectButton(anchor) {
  if (anchor.dataset.dbInjected) return;
  anchor.dataset.dbInjected = '1';

  const btn = document.createElement('button');
  btn.className   = 'db-btn';
  btn.textContent = '⚡ DownBurst';
  btn.title       = 'Download with DownBurst: ' + (anchor.href || '');

  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const url = anchor.href;
    btn.textContent = '…';

    const result = await chrome.runtime.sendMessage({
      type: 'INTERCEPT_URL',
      url,
    });

    if (result && result.ok) {
      btn.textContent = '✓ Added';
      btn.classList.add('db-sent');
      showToast('Added: ' + fileName(url));
    } else {
      btn.textContent = '✗ Failed';
      btn.classList.add('db-error');
      showToast((result && result.reason) || 'Could not reach aria2', true);
      // Reset after 3s so user can retry
      setTimeout(() => {
        btn.textContent = '⚡ DownBurst';
        btn.classList.remove('db-error');
      }, 3000);
    }
  });

  // Insert right after the anchor
  anchor.insertAdjacentElement('afterend', btn);
}

// ── Scan DOM for download links ───────────────────────────────────────────────
function scanLinks() {
  document.querySelectorAll('a[href]').forEach(a => {
    if (isDownloadHref(a.href)) injectButton(a);
  });
}

// ── MutationObserver — handle dynamically loaded content ─────────────────────
const observer = new MutationObserver(mutations => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.tagName === 'A' && isDownloadHref(node.href)) {
        injectButton(node);
      }
      node.querySelectorAll?.('a[href]').forEach(a => {
        if (isDownloadHref(a.href)) injectButton(a);
      });
    }
  }
});

// ── Init ──────────────────────────────────────────────────────────────────────
injectStyles();
scanLinks();
observer.observe(document.body, { childList: true, subtree: true });
