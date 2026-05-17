#!/usr/bin/env bash
# ================================================
#  DownBurst Launcher — Linux / macOS
#  Fast. Local. Yours.  |  wmcyber.uk
# ================================================

set -euo pipefail

DB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB_PORT=6800
DB_UI_PORT=8080
DB_TOKEN_FILE="$DB_DIR/.db_token"
DB_ARIA2_LOG="$DB_DIR/logs/aria2.log"
DB_PID_FILE="$DB_DIR/.aria2.pid"

# Detect OS
OS="unknown"
case "$OSTYPE" in
  linux*)  OS="linux"  ;;
  darwin*) OS="mac"    ;;
  *)       OS="other"  ;;
esac

# Downloads folder
if [ "$OS" = "mac" ]; then
  DB_DOWNLOADS="$HOME/Downloads/DownBurst"
else
  DB_DOWNLOADS="$HOME/Downloads/DownBurst"
fi

# ── Colors ────────────────────────────────────────
RED='\033[0;31m'; ORANGE='\033[0;33m'; GREEN='\033[0;32m'
GOLD='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'; BOLD='\033[1m'

clear
echo -e "${GOLD}"
echo "  ██████╗  ██████╗ ██╗    ██╗███╗   ██╗██████╗ ██╗   ██╗██████╗ ███████╗████████╗"
echo "  ██╔══██╗██╔═══██╗██║    ██║████╗  ██║██╔══██╗██║   ██║██╔══██╗██╔════╝╚══██╔══╝"
echo "  ██║  ██║██║   ██║██║ █╗ ██║██╔██╗ ██║██████╔╝██║   ██║██████╔╝███████╗   ██║   "
echo "  ██║  ██║██║   ██║██║███╗██║██║╚██╗██║██╔══██╗██║   ██║██╔══██╗╚════██║   ██║   "
echo "  ██████╔╝╚██████╔╝╚███╔███╔╝██║ ╚████║██████╔╝╚██████╔╝██║  ██║███████║   ██║   "
echo "  ╚═════╝  ╚═════╝  ╚══╝╚══╝ ╚═╝  ╚═══╝╚═════╝  ╚═════╝ ╚═╝  ╚═╝╚══════╝   ╚═╝  "
echo -e "${NC}"
echo -e "                     ${ORANGE}Fast. Local. Yours.${NC}  |  wmcyber.uk"
echo -e "  ─────────────────────────────────────────────────────────────────────"
echo ""

log_ok()   { echo -e "  ${GREEN}✓${NC}  $1"; }
log_info() { echo -e "  ${CYAN}→${NC}  $1"; }
log_warn() { echo -e "  ${ORANGE}⚠${NC}  $1"; }
log_err()  { echo -e "  ${RED}✗${NC}  $1"; }
log_step() { echo -e "\n  ${GOLD}[$1]${NC} $2"; }

# ── STEP 1: Create folders ─────────────────────────
log_step "1/5" "Checking system requirements..."
mkdir -p "$DB_DIR/bin" "$DB_DIR/logs" "$DB_DOWNLOADS"

# ── STEP 2: Find or install aria2 ─────────────────
ARIA2_CMD=""

find_aria2() {
  local candidates=("$DB_DIR/bin/aria2c" "/usr/local/bin/aria2c" "/usr/bin/aria2c" "/opt/homebrew/bin/aria2c")
  for c in "${candidates[@]}"; do
    if [ -x "$c" ]; then ARIA2_CMD="$c"; return 0; fi
  done
  if command -v aria2c &>/dev/null; then
    ARIA2_CMD="$(command -v aria2c)"; return 0
  fi
  return 1
}

install_aria2() {
  log_info "aria2 not found. Installing..."

  if [ "$OS" = "mac" ]; then
    if command -v brew &>/dev/null; then
      log_info "Installing via Homebrew..."
      brew install aria2 && ARIA2_CMD="$(command -v aria2c)" && return 0
    fi
  fi

  if [ "$OS" = "linux" ]; then
    # Debian/Ubuntu
    if command -v apt-get &>/dev/null; then
      log_info "Installing via apt..."
      sudo apt-get update -qq && sudo apt-get install -y aria2
      ARIA2_CMD="$(command -v aria2c)" && return 0
    fi
    # Fedora/RHEL
    if command -v dnf &>/dev/null; then
      log_info "Installing via dnf..."
      sudo dnf install -y aria2
      ARIA2_CMD="$(command -v aria2c)" && return 0
    fi
    # Arch
    if command -v pacman &>/dev/null; then
      log_info "Installing via pacman..."
      sudo pacman -Sy --noconfirm aria2
      ARIA2_CMD="$(command -v aria2c)" && return 0
    fi
    # Alpine
    if command -v apk &>/dev/null; then
      log_info "Installing via apk..."
      sudo apk add aria2
      ARIA2_CMD="$(command -v aria2c)" && return 0
    fi
    # OpenSUSE
    if command -v zypper &>/dev/null; then
      log_info "Installing via zypper..."
      sudo zypper install -y aria2
      ARIA2_CMD="$(command -v aria2c)" && return 0
    fi
  fi

  # Fallback: download static binary (Linux x64 only)
  if [ "$OS" = "linux" ]; then
    log_info "Downloading static aria2 binary..."
    local ARIA2_URL="https://github.com/aria2/aria2/releases/download/release-1.37.0/aria2-1.37.0-linux-gnu-64bit-build1.tar.bz2"
    local ARIA2_TAR="/tmp/aria2.tar.bz2"
    if command -v curl &>/dev/null; then
      curl -L --progress-bar "$ARIA2_URL" -o "$ARIA2_TAR"
    elif command -v wget &>/dev/null; then
      wget -q --show-progress "$ARIA2_URL" -O "$ARIA2_TAR"
    else
      log_err "Neither curl nor wget found. Cannot download aria2."
      return 1
    fi
    tar -xjf "$ARIA2_TAR" -C /tmp/
    local ARIA2_BIN
    ARIA2_BIN="$(find /tmp -name 'aria2c' -type f | head -1)"
    if [ -n "$ARIA2_BIN" ]; then
      cp "$ARIA2_BIN" "$DB_DIR/bin/aria2c"
      chmod +x "$DB_DIR/bin/aria2c"
      ARIA2_CMD="$DB_DIR/bin/aria2c"
      rm -f "$ARIA2_TAR"
      return 0
    fi
  fi

  return 1
}

if ! find_aria2; then
  if ! install_aria2; then
    log_err "Could not install aria2 automatically."
    echo ""
    echo "  Please install aria2 manually:"
    if [ "$OS" = "mac" ]; then
      echo "    brew install aria2"
    else
      echo "    sudo apt install aria2   (Debian/Ubuntu)"
      echo "    sudo dnf install aria2   (Fedora)"
      echo "    sudo pacman -S aria2     (Arch)"
    fi
    echo ""
    exit 1
  fi
fi
log_ok "aria2: $ARIA2_CMD"

# ── STEP 3: Check web server ───────────────────────
log_step "2/5" "Checking web server..."
PYTHON_CMD=""
if command -v python3 &>/dev/null; then
  PYTHON_CMD="python3"
  log_ok "Python 3 found"
elif command -v python &>/dev/null; then
  if python --version 2>&1 | grep -q "Python 3"; then
    PYTHON_CMD="python"
    log_ok "Python found"
  fi
fi
[ -z "$PYTHON_CMD" ] && log_warn "Python not found, will open index.html directly"

# ── STEP 4: Secret token ───────────────────────────
log_step "3/5" "Configuring security token..."
if [ -f "$DB_TOKEN_FILE" ]; then
  DB_SECRET=$(cat "$DB_TOKEN_FILE")
  log_ok "Token loaded from config"
else
  DB_SECRET=$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32)
  echo "$DB_SECRET" > "$DB_TOKEN_FILE"
  chmod 600 "$DB_TOKEN_FILE"
  log_ok "New token generated"
fi

# ── STEP 5: Kill existing aria2 ───────────────────
log_step "4/5" "Starting aria2 daemon..."
if [ -f "$DB_PID_FILE" ]; then
  OLD_PID=$(cat "$DB_PID_FILE")
  if kill -0 "$OLD_PID" 2>/dev/null; then
    log_info "Stopping existing aria2 (PID $OLD_PID)..."
    kill "$OLD_PID" 2>/dev/null || true
    sleep 1
  fi
  rm -f "$DB_PID_FILE"
fi

# Also kill any stray aria2c processes
pkill -f "aria2c.*$DB_PORT" 2>/dev/null || true
sleep 0.5

# ── Start aria2 ────────────────────────────────────
"$ARIA2_CMD" \
  --enable-rpc \
  --rpc-listen-all=false \
  --rpc-listen-port="$DB_PORT" \
  --rpc-allow-origin-all \
  --rpc-secret="$DB_SECRET" \
  --header="Access-Control-Allow-Private-Network: true" \
  \
  --continue=true \
  --max-concurrent-downloads=3 \
  --split=5 \
  --max-connection-per-server=4 \
  --min-split-size=20M \
  \
  --file-allocation=none \
  --http-accept-gzip=true \
  --summary-interval=0 \
  \
  --connect-timeout=30 \
  --timeout=120 \
  --retry-wait=10 \
  --max-tries=0 \
  --always-resume=true \
  --max-resume-failure-tries=0 \
  --lowest-speed-limit=0 \
  --user-agent="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36" \
  \
  --dir="$DB_DOWNLOADS" \
  --auto-file-renaming=false \
  --log="$DB_ARIA2_LOG" \
  --log-level=warn \
  \
  --save-session="$DB_DIR/session.dat" \
  --save-session-interval=30 \
  --input-file="$DB_DIR/session.dat" \
  \
  --bt-save-metadata=true \
  --bt-max-peers=50 \
  --seed-ratio=1.0 \
  --check-certificate=true \
  --daemon=true \
  --stop-with-process=$$ \
  2>/dev/null || true

sleep 1.5

# Get PID
ARIA2_PID=$(pgrep -f "aria2c.*$DB_PORT" 2>/dev/null | head -1 || true)
if [ -n "$ARIA2_PID" ]; then
  echo "$ARIA2_PID" > "$DB_PID_FILE"
  log_ok "aria2 started (PID $ARIA2_PID)"
else
  log_warn "aria2 PID not found — it may still be running"
fi

# ── STEP 6: Write config for UI ────────────────────
log_step "5/5" "Launching DownBurst UI..."

cat > "$DB_DIR/js/config.js" << EOF
/* Auto-generated by DownBurst Launcher — do not edit manually */
window.DB_CONFIG = {
  rpcUrl:      'http://localhost:${DB_PORT}/jsonrpc',
  secret:      '${DB_SECRET}',
  downloadsDir: '${DB_DOWNLOADS}',
  version:     'community',
  autoConnect:  true
};
EOF

sleep 0.5

# Open browser function
open_browser() {
  local URL="$1"
  if command -v xdg-open &>/dev/null; then
    xdg-open "$URL" &>/dev/null &
  elif command -v gnome-open &>/dev/null; then
    gnome-open "$URL" &>/dev/null &
  elif command -v open &>/dev/null; then
    open "$URL"
  elif command -v wslview &>/dev/null; then
    wslview "$URL" &>/dev/null &
  else
    log_warn "Could not open browser. Open manually: $URL"
  fi
}

# Start UI server & open browser
if [ -n "$PYTHON_CMD" ]; then
  UI_URL="http://localhost:$DB_UI_PORT"
  $PYTHON_CMD -m http.server "$DB_UI_PORT" --directory "$DB_DIR" \
    >/dev/null 2>&1 &
  HTTP_PID=$!
  sleep 1
  open_browser "$UI_URL"
  log_ok "UI served at $UI_URL"
else
  UI_URL="file://$DB_DIR/index.html"
  open_browser "$UI_URL"
  log_ok "UI opened from file"
fi

echo ""
echo -e "  ─────────────────────────────────────────────────────────────────────"
echo ""
echo -e "  ${GOLD}DownBurst is running!${NC}"
echo ""
echo -e "  ${CYAN}RPC:${NC}       http://localhost:$DB_PORT/jsonrpc"
echo -e "  ${CYAN}UI:${NC}        $UI_URL"
echo -e "  ${CYAN}Downloads:${NC} $DB_DOWNLOADS"
echo -e "  ${CYAN}Logs:${NC}      $DB_ARIA2_LOG"
echo ""
echo -e "  Press ${BOLD}Ctrl+C${NC} to stop DownBurst"
echo ""
echo -e "  ─────────────────────────────────────────────────────────────────────"

# ── Watchdog: restart aria2 if it crashes ─────────
cleanup() {
  echo -e "\n\n  ${ORANGE}Shutting down DownBurst...${NC}"
  [ -n "${ARIA2_PID:-}" ] && kill "$ARIA2_PID" 2>/dev/null || true
  [ -n "${HTTP_PID:-}" ]  && kill "$HTTP_PID"  2>/dev/null || true
  pkill -f "aria2c.*$DB_PORT" 2>/dev/null || true
  rm -f "$DB_PID_FILE"
  echo -e "  ${GREEN}Done. Goodbye!${NC}\n"
  exit 0
}
trap cleanup SIGINT SIGTERM

while true; do
  sleep 10
  if ! pgrep -f "aria2c.*$DB_PORT" >/dev/null 2>&1; then
    log_warn "aria2 stopped. Restarting..."
    "$ARIA2_CMD" \
      --enable-rpc --rpc-listen-all=false \
      --rpc-listen-port="$DB_PORT" --rpc-allow-origin-all \
      --rpc-secret="$DB_SECRET" \
      --header="Access-Control-Allow-Private-Network: true" \
      --continue=true \
      --max-concurrent-downloads=3 --split=5 \
      --max-connection-per-server=4 --min-split-size=20M \
      --file-allocation=none --http-accept-gzip=true \
      --summary-interval=0 --retry-wait=10 --max-tries=0 \
      --always-resume=true --max-resume-failure-tries=0 \
      --lowest-speed-limit=0 \
      --auto-file-renaming=false \
      --dir="$DB_DOWNLOADS" \
      --log="$DB_ARIA2_LOG" --log-level=warn \
      --save-session="$DB_DIR/session.dat" \
      --save-session-interval=30 \
      --daemon=true 2>/dev/null || true
    sleep 2
    log_ok "aria2 restarted"
  fi
done
