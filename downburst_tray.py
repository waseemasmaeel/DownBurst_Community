"""
downburst_tray.py — DownBurst: single entry point for all operations
Handles: single-instance guard, token, config.js, aria2, HTTP server,
         watchdog, system tray icon
Launched by: setup.bat (first run) or DownBurst.vbs (Windows startup)
"""
import sys
import os
import secrets
import subprocess
import time
import threading
import shutil
import socket
from pathlib import Path

# ── [1] Single-instance guard ─────────────────────────────────────────────────
# Binds a local port as a mutex — if already bound, another instance is running
_LOCK_SOCK = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
try:
    _LOCK_SOCK.bind(('127.0.0.1', 19876))
except OSError:
    # Already running — bring it to focus by opening the browser
    import webbrowser
    webbrowser.open('http://localhost:8080/index.html')
    sys.exit(0)

# ── [2] Paths ─────────────────────────────────────────────────────────────────
DB_DIR        = Path(sys.argv[0]).parent.resolve()
DB_PORT       = 6800
DB_UI_PORT    = 8080
DB_TOKEN_FILE = DB_DIR / '.db_token'
DB_ARIA2_LOG  = DB_DIR / 'logs' / 'aria2.log'
DB_DOWNLOADS  = Path.home() / 'Downloads' / 'DownBurst'
DB_ARIA2_EXE  = DB_DIR / 'bin' / 'aria2c.exe'
DB_SESSION    = DB_DIR / 'session.dat'
DB_CONFIG_JS  = DB_DIR / 'js' / 'config.js'

# ── [3] Ensure required folders exist ────────────────────────────────────────
for _d in [DB_DIR / 'bin', DB_DIR / 'logs', DB_DOWNLOADS, DB_DIR / 'js']:
    _d.mkdir(parents=True, exist_ok=True)

# ── [4] Token: load existing or generate once ────────────────────────────────
def _load_or_create_token():
    if DB_TOKEN_FILE.exists():
        tok = DB_TOKEN_FILE.read_text(encoding='utf-8').strip()
        if tok:
            return tok
    tok = secrets.token_urlsafe(24)
    DB_TOKEN_FILE.write_text(tok, encoding='utf-8')
    return tok

SECRET = _load_or_create_token()

# ── [5] Write config.js (always refresh on startup) ──────────────────────────
DB_CONFIG_JS.write_text(
    'window.DB_CONFIG = {\n'
    f'  rpcUrl: "http://localhost:{DB_PORT}/jsonrpc",\n'
    f'  secret: "{SECRET}",\n'
    '  version: "community",\n'
    '  autoConnect: true\n'
    '};\n',
    encoding='utf-8'
)

# ── [6] Sync secret to Extension storage (Chrome/Edge) ───────────────────────
def _sync_extension_secret():
    """
    Write secret to a shared JSON file that the Extension reads on startup.
    Located at extension/sync.json — Extension's background.js checks this
    via chrome.storage.local on install/update.
    """
    import json
    sync_file = DB_DIR / 'extension' / 'sync.json'
    try:
        sync_file.write_text(
            json.dumps({
                'rpcUrl':  f'http://localhost:{DB_PORT}/jsonrpc',
                'secret':  SECRET,
                'version': 'community',
            }, indent=2),
            encoding='utf-8'
        )
    except Exception:
        pass  # non-critical — user can set manually in Extension popup

_sync_extension_secret()

# ── [7] Verify aria2c exists ──────────────────────────────────────────────────
aria2cmd = str(DB_ARIA2_EXE) if DB_ARIA2_EXE.exists() else shutil.which('aria2c')
if not aria2cmd:
    import ctypes
    ctypes.windll.user32.MessageBoxW(
        0,
        'aria2c.exe not found in bin\\\n\nPlease run setup.bat to install required tools.',
        'DownBurst — Setup Required',
        0x10)  # MB_ICONERROR
    _LOCK_SOCK.close()
    sys.exit(1)

# ── [8] Verify tray dependencies ─────────────────────────────────────────────
try:
    import pystray
    from PIL import Image, ImageDraw
except ImportError:
    import ctypes
    ctypes.windll.user32.MessageBoxW(
        0,
        'Required packages (pystray, pillow) are missing.\n\nPlease run setup.bat to install them.',
        'DownBurst — Setup Required',
        0x10)
    _LOCK_SOCK.close()
    sys.exit(1)

# ── [9] Session file ──────────────────────────────────────────────────────────
if not DB_SESSION.exists():
    DB_SESSION.touch()

# ── [10] aria2 launch ─────────────────────────────────────────────────────────
NO_WINDOW  = 0x08000000
aria2_args = [
    aria2cmd,

    # ── RPC ───────────────────────────────────────────
    '--enable-rpc', '--rpc-listen-all=false',
    f'--rpc-listen-port={DB_PORT}',
    '--rpc-allow-origin-all',
    f'--rpc-secret={SECRET}',
    # LNA fix: Chrome 130+ requires this header on responses from localhost.
    # aria2 echoes Access-Control-Allow-Private-Network: true when set.
    '--header=Access-Control-Allow-Private-Network: true',

    # ── Download behaviour (Community limits) ─────────
    '--continue=true',
    '--max-concurrent-downloads=3',        # Community: 3  |  Pro: unlimited
    '--split=5',                           # Community: 5  |  Pro: 16
    '--max-connection-per-server=4',       # Community: 4  |  Pro: 16
    '--min-split-size=20M',               # Community: 20M|  Pro: 1M

    # ── Performance ───────────────────────────────────
    '--file-allocation=none',              # start immediately, no pre-alloc
    '--http-accept-gzip=true',            # compress transfer where supported
    '--summary-interval=0',               # reduce CPU usage from console output

    # ── Network / retry (weak-connection resilient) ───
    '--connect-timeout=30',
    '--timeout=120',                       # أطول — يتحمل الاتصالات البطيئة
    '--retry-wait=10',                     # انتظار أطول بين المحاولات
    '--max-tries=0',                       # 0 = لا حد للمحاولات، يُعيد إلى الأبد
    '--always-resume=true',               # يستأنف دائماً من الـ partial file
    '--max-resume-failure-tries=0',       # 0 = لا يستسلم من فشل الاستئناف
    '--lowest-speed-limit=0',             # لا يلغي بسبب بطء السرعة
    '--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',

    # ── Output ────────────────────────────────────────
    f'--dir={DB_DOWNLOADS}',
    '--auto-file-renaming=false',
    f'--log={DB_ARIA2_LOG}',
    '--log-level=warn',

    # ── Session persistence ───────────────────────────
    f'--save-session={DB_SESSION}',
    '--save-session-interval=30',
    f'--input-file={DB_SESSION}',

    # ── BitTorrent ────────────────────────────────────
    '--bt-save-metadata=true',
    '--bt-max-peers=50',                   # Community: 50  |  Pro: unlimited
    '--seed-ratio=1.0',

    # ── Security ──────────────────────────────────────
    '--check-certificate=true',
]

def _start_aria2():
    return subprocess.Popen(
        aria2_args, creationflags=NO_WINDOW,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

aria2_proc = _start_aria2()

# ── [11] HTTP server ──────────────────────────────────────────────────────────
http_proc = subprocess.Popen(
    [sys.executable, '-m', 'http.server', str(DB_UI_PORT),
     '--directory', str(DB_DIR)],
    creationflags=NO_WINDOW,
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

# ── [12] Wait for HTTP server then open browser on first launch ───────────────
def _wait_and_open_browser():
    """Poll until HTTP server is ready, then open browser once."""
    import webbrowser, urllib.request, urllib.error
    url = f'http://localhost:{DB_UI_PORT}/index.html'
    for _ in range(20):          # max ~10 seconds
        try:
            urllib.request.urlopen(f'http://localhost:{DB_UI_PORT}/', timeout=1)
            break
        except (urllib.error.URLError, OSError):
            time.sleep(0.5)
    webbrowser.open(url)

threading.Thread(target=_wait_and_open_browser, daemon=True).start()

# ── [13] Watchdog: auto-restart aria2 if it crashes ──────────────────────────
def _watchdog():
    global aria2_proc
    while True:
        time.sleep(5)
        if aria2_proc.poll() is not None:
            aria2_proc = _start_aria2()

threading.Thread(target=_watchdog, daemon=True).start()

# ── [14] Tray icon ────────────────────────────────────────────────────────────
def _make_icon():
    """Load real logo, resize for tray. Fallback to generated icon if missing."""
    logo_path = DB_DIR / 'assets' / 'logo.png'
    try:
        img = Image.open(logo_path).convert('RGBA')
        img = img.resize((64, 64), Image.LANCZOS)
        return img
    except Exception:
        # Fallback: generated orange circle with 'D'
        img = Image.new('RGBA', (64, 64), (0, 0, 0, 0))
        d   = ImageDraw.Draw(img)
        d.ellipse([2, 2, 62, 62], fill=(245, 166, 35))
        d.ellipse([8, 8, 56, 56], fill=(200, 75, 10))
        d.text((22, 18), 'D', fill='white')
        return img

def _open_browser(icon=None, item=None):
    import webbrowser
    webbrowser.open(f'http://localhost:{DB_UI_PORT}/index.html')

def _open_extension_guide(icon=None, item=None):
    import webbrowser
    webbrowser.open(f'http://localhost:{DB_UI_PORT}/index.html#extension')

def _restart_aria2(icon, item):
    global aria2_proc
    aria2_proc.kill()
    time.sleep(0.5)
    aria2_proc = _start_aria2()
    icon.notify('aria2 restarted', 'DownBurst')

def _stop_all(icon, item):
    icon.stop()
    aria2_proc.kill()
    http_proc.kill()
    _LOCK_SOCK.close()
    sys.exit(0)

_menu = pystray.Menu(
    pystray.MenuItem('Open DownBurst',       _open_browser,       default=True),
    pystray.MenuItem('Install Extension…',   _open_extension_guide),
    pystray.MenuItem('Restart aria2',        _restart_aria2),
    pystray.Menu.SEPARATOR,
    pystray.MenuItem('Stop DownBurst',       _stop_all),
)

_icon = pystray.Icon('DownBurst', _make_icon(), 'DownBurst', _menu)
_icon.run()
