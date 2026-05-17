/**
 * AriaDash — UI Controller
 * State, rendering, events, polling
 */

const App = (() => {
  /* ── State ───────────────────────────────────── */
  let state = {
    downloads: {},
    view: 'all',
    selectedGid: null,
    polling: null,
    statsInterval: null,
    speedChart: null,
    donut: null,
    dlMaxSeen: 1024,
    ulMaxSeen: 256,
    splitCount: 5,      // from aria2 global option 'split'
    connPerServer: 4,   // from aria2 global option 'max-connection-per-server'
  };

  /* ── Logging ─────────────────────────────────── */
  function log(msg, type = 'info') {
    const list = document.getElementById('logList');
    const t = new Date().toLocaleTimeString('en', { hour12: false });
    const colors = { info: '#6b7280', ok: '#16a34a', error: '#dc2626', warn: '#d97706' };
    const item = document.createElement('div');
    item.className = 'log-item';
    item.innerHTML = `<span style="color:${colors[type]||colors.info}">${t}</span><span>${msg}</span>`;
    list.insertBefore(item, list.firstChild);
    if (list.children.length > 50) list.removeChild(list.lastChild);
  }

  /* ── Connection ──────────────────────────────── */
  function setStatus(status) {
    const dot   = document.getElementById('statusDot');
    const label = document.getElementById('statusLabel');
    dot.className = 'status-dot ' + status;
    const labels = { checking: 'Connecting…', online: 'Connected', offline: 'Disconnected' };
    label.textContent = labels[status] || status;
  }

  async function connect() {
    const url    = document.getElementById('rpcUrl').value;
    const secret = document.getElementById('rpcSecret').value;
    aria2.configure(url, secret);
    setStatus('checking');
    log('Connecting to ' + url);
    try {
      const v = await aria2.getVersion();
      aria2.connected = true;
      setStatus('online');
      document.getElementById('ariaVersion').textContent = 'DownBurst v2' + v.version;
      log('Connected — aria2 v' + v.version + ' (features: ' + (v.enabledFeatures || []).join(', ') + ')', 'ok');
      loadGlobalOptions();
      startPolling();
    } catch (e) {
      aria2.connected = false;
      setStatus('offline');
      log('Connection failed: ' + e.message, 'error');
    }
  }

  async function disconnect() {
    stopPolling();
    aria2.connected = false;
    setStatus('offline');
    state.downloads = {};
    renderList();
    if (state.speedChart) state.speedChart.reset();
    log('Disconnected');
  }

  /* ── Options ─────────────────────────────────── */
  async function loadGlobalOptions() {
    try {
      const opts = await aria2.getGlobalOption();

      // Speed limits → sliders
      const dlLimit = parseInt(opts['max-download-limit'] || 0);
      const ulLimit = parseInt(opts['max-upload-limit'] || 0);
      const maxConc = parseInt(opts['max-concurrent-downloads'] || 3);
      document.getElementById('dlLimit').value = Math.round(dlLimit / (1024*1024));
      document.getElementById('ulLimit').value = Math.round(ulLimit / (1024*1024));
      document.getElementById('connLimit').value = Math.min(maxConc, 3); // Community cap
      updateLimitDisplay('dl',   document.getElementById('dlLimit').value);
      updateLimitDisplay('ul',   document.getElementById('ulLimit').value);
      updateLimitDisplay('conn', document.getElementById('connLimit').value);

      // Settings panel fields
      document.getElementById('settingSavePath').value       = opts['dir']                          || '';
      document.getElementById('settingSeedTime').value       = opts['seed-time']                    || '60';
      document.getElementById('settingMaxConc').value        = Math.min(parseInt(opts['max-concurrent-downloads'] || 3), 3);
      document.getElementById('settingConnPerServer').value  = opts['max-connection-per-server']    || '4';
      document.getElementById('settingSplit').value          = opts['split']                        || '5';
      document.getElementById('settingMaxUl').value          = Math.round(parseInt(opts['max-upload-limit'] || 0) / (1024*1024));

      // Save to state for use in segment display
      state.splitCount    = parseInt(opts['split'] || 5);
      state.connPerServer = parseInt(opts['max-connection-per-server'] || 4);
    } catch (e) {
      log('Could not load options: ' + e.message, 'warn');
    }
  }

  /* ── Polling ─────────────────────────────────── */
  function startPolling() {
    stopPolling();
    refresh();
    state.polling      = setInterval(refresh, 2000);
    state.statsInterval = setInterval(updateStats, 1000);
    // طبقة أمان: كل 60 ثانية تُعيد تشغيل أي تنزيل وصل لحالة error تلقائياً
    state.autoRetry = setInterval(_autoRetryErrored, 60000);
  }

  function stopPolling() {
    clearInterval(state.polling);
    clearInterval(state.statsInterval);
    clearInterval(state.autoRetry);
    state.polling      = null;
    state.statsInterval = null;
    state.autoRetry    = null;
  }

  // ── Auto-retry: يُعيد تلقائياً أي تنزيل فاشل دون تدخل المستخدم ─────────────
  async function _autoRetryErrored() {
    const errored = Object.values(state.downloads).filter(d => d.status === 'error');
    for (const d of errored) {
      const uri = d.files?.[0]?.uris?.[0]?.uri;
      if (!uri) continue;
      try {
        await aria2.removeResult(d.gid);
        const opts = { 'continue': 'true' };
        if (d.dir) opts['dir'] = d.dir;
        await aria2.addUri([uri], opts);
        log('Auto-retrying: ' + (d.files?.[0]?.path?.split(/[\\/]/).pop() || d.gid), 'warn');
      } catch (_) { /* تجاهل — سيحاول في الدورة القادمة */ }
    }
    if (errored.length) setTimeout(refresh, 800);
  }

  async function refresh() {
    if (!aria2.connected) return;
    try {
      const all = await aria2.getAllDownloads();
      state.downloads = {};
      all.forEach(d => state.downloads[d.gid] = d);
      renderList();
      updateBadges();
      if (state.selectedGid) renderDetail(state.selectedGid);
    } catch (e) {
      aria2.connected = false;
      setStatus('offline');
      stopPolling();
      log('Lost connection: ' + e.message, 'error');
    }
  }

  async function updateStats() {
    if (!aria2.connected) return;
    try {
      const s = await aria2.getGlobalStat();
      const dl = parseInt(s.downloadSpeed) || 0;
      const ul = parseInt(s.uploadSpeed) || 0;
      const active  = parseInt(s.numActive) || 0;
      const waiting = parseInt(s.numWaiting) || 0;
      const stopped = parseInt(s.numStopped) || 0;

      // Topbar
      document.getElementById('topDl').textContent   = Fmt.speed(dl);
      document.getElementById('topUl').textContent   = Fmt.speed(ul);
      document.getElementById('topActive').textContent = active;

      // Right panel stats
      document.getElementById('statDl').textContent     = Fmt.speed(dl);
      document.getElementById('statUl').textContent     = Fmt.speed(ul);
      document.getElementById('statActive').textContent = active;
      document.getElementById('statWait').textContent   = waiting;

      // Gauges
      if (dl > state.dlMaxSeen) state.dlMaxSeen = dl;
      if (ul > state.ulMaxSeen) state.ulMaxSeen = ul;
      const dlPct = state.dlMaxSeen > 0 ? Math.min(100, Math.round(dl / state.dlMaxSeen * 100)) : 0;
      const ulPct = state.ulMaxSeen > 0 ? Math.min(100, Math.round(ul / state.ulMaxSeen * 100)) : 0;
      document.getElementById('dlGauge').style.width  = dlPct + '%';
      document.getElementById('ulGauge').style.width  = ulPct + '%';
      document.getElementById('dlGaugePct').textContent = dlPct + '%';
      document.getElementById('ulGaugePct').textContent = ulPct + '%';

      // Charts
      if (state.speedChart) state.speedChart.push(dl, ul);

      // Donut: active, waiting, complete, error
      const complete = Object.values(state.downloads).filter(d => d.status === 'complete').length;
      const error    = Object.values(state.downloads).filter(d => d.status === 'error').length;
      if (state.donut) state.donut.update(active, waiting, complete, error);

      // ── Dashboard live update ──────────────────────────────────────────────
      const dashDl = document.getElementById('dashDl');
      const dashUl = document.getElementById('dashUl');
      const dashActive = document.getElementById('dashActive');
      const dashWait   = document.getElementById('dashWait');
      const dashDone   = document.getElementById('dashDone');
      const dashErr    = document.getElementById('dashErr');
      const dashTotal  = document.getElementById('dashTotal');
      const dashSession= document.getElementById('dashSession');
      if (dashDl)      dashDl.textContent      = Fmt.speed(dl);
      if (dashUl)      dashUl.textContent      = Fmt.speed(ul);
      if (dashActive)  dashActive.textContent  = active;
      if (dashWait)    dashWait.textContent    = waiting;
      if (dashDone)    dashDone.textContent    = complete;
      if (dashErr)     dashErr.textContent     = error;
      if (dashTotal)   dashTotal.textContent   = Object.keys(state.downloads).length;
      if (dashSession) {
        const totalDl = Object.values(state.downloads)
          .reduce((acc, d) => acc + (parseInt(d.completedLength) || 0), 0);
        dashSession.textContent = Fmt.bytes(totalDl);
      }

    } catch (e) { /* stats can silently fail */ }
  }

  /* ── Rendering ───────────────────────────────── */
  function filterDownloads() {
    const all = Object.values(state.downloads);
    const filters = {
      all:      () => true,
      active:   d => d.status === 'active',
      waiting:  d => d.status === 'waiting',
      paused:   d => d.status === 'paused',
      complete: d => d.status === 'complete',
      error:    d => d.status === 'error'
    };
    return all.filter(filters[state.view] || filters.all);
  }

  function statusInfo(d) {
    const speed = parseInt(d.downloadSpeed) || 0;
    if (d.status === 'active' && speed > 0) return { label: 'Active',   cls: 'active'  };
    if (d.status === 'active')              return { label: 'Stalled',  cls: 'stalled' };
    if (d.status === 'paused')              return { label: 'Paused',   cls: 'paused'  };
    if (d.status === 'complete')            return { label: 'Done',     cls: 'done'    };
    if (d.status === 'error')               return { label: 'Error',    cls: 'error'   };
    if (d.status === 'waiting')             return { label: 'Queued',   cls: 'waiting' };
    return { label: d.status, cls: 'paused' };
  }

  function renderList() {
    const tbody   = document.getElementById('dlBody');
    const empty   = document.getElementById('emptyState');
    const items   = filterDownloads();

    if (!aria2.connected) {
      tbody.innerHTML = '';
      empty.style.display = 'block';
      empty.querySelector('.empty-msg').textContent = 'Not connected to aria2';
      empty.querySelector('.empty-sub').textContent = 'Enter the RPC URL and click Connect';
      return;
    }

    if (!items.length) {
      tbody.innerHTML = '';
      empty.style.display = 'block';
      empty.querySelector('.empty-msg').textContent = 'No downloads here';
      empty.querySelector('.empty-sub').textContent = 'Add a URL above to get started';
      return;
    }

    empty.style.display = 'none';
    tbody.innerHTML = items.map(rowHTML).join('');
  }

  function rowHTML(d) {
    const pct      = Fmt.percent(d.completedLength, d.totalLength);
    const speed    = parseInt(d.downloadSpeed) || 0;
    const remaining = Math.max(0, (parseInt(d.totalLength)||0) - (parseInt(d.completedLength)||0));
    const eta      = Fmt.eta(speed, remaining);
    const st       = statusInfo(d);
    const type     = Fmt.fileType(d);
    const name     = Fmt.fileName(d);
    const uri      = d.files?.[0]?.uris?.[0]?.uri || '';
    const size     = parseInt(d.totalLength) || 0;
    const progCls  = st.cls === 'done' ? 'done' : st.cls === 'error' ? 'err' : st.cls === 'paused' ? 'paused' : '';
    const selected = state.selectedGid === d.gid ? ' selected' : '';

    const typeIcon = { http: 'ti-link', torrent: 'ti-brand-bittorrent' };
    const typeIconCls = { http: 'icon-http', torrent: 'icon-torrent' };

    const pauseBtn  = d.status === 'active'
      ? `<button class="act-btn" onclick="App.pauseDl('${d.gid}')" title="Pause"><i class="ti ti-player-pause"></i></button>` : '';
    const resumeBtn = (d.status === 'paused' || d.status === 'waiting')
      ? `<button class="act-btn" onclick="App.resumeDl('${d.gid}')" title="Resume"><i class="ti ti-player-play"></i></button>` : '';
    const retryBtn  = d.status === 'error'
      ? `<button class="act-btn retry" onclick="App.retryDl('${d.gid}')" title="Retry"><i class="ti ti-refresh"></i></button>` : '';
    const removeBtn = `<button class="act-btn danger" onclick="App.removeDl('${d.gid}')" title="Remove"><i class="ti ti-trash"></i></button>`;

    // ── Segment progress — only show when truly parallel ─────────────────────
    // connections > 1 means aria2 is actually downloading in parallel chunks.
    // If connections = 1, showing multiple bars is misleading (sequential).
    let segmentBars = '';
    const numConns = parseInt(d.connections) || 0;

    if (d.files && d.files.length > 1 && size > 0) {
      // ── Torrent / multi-file: always real per-file progress ──
      console.log(`[DownBurst] Multi-file torrent: ${d.files.length} files`);
      segmentBars = `<div class="seg-bars">` +
        d.files.slice(0, 16).map(f => {
          const fLen  = parseInt(f.length) || 0;
          const fDone = parseInt(f.completedLength) || 0;
          const fPct  = fLen > 0 ? Math.round((fDone / fLen) * 100) : 0;
          const fname = (f.path || '').split(/[\\/]/).pop() || '';
          return `<div class="seg-bar" title="${fname} — ${fPct}%">
            <div class="seg-fill ${progCls}" style="width:${fPct}%"></div>
          </div>`;
        }).join('') +
        (d.files.length > 16 ? `<div class="seg-more">+${d.files.length - 16}</div>` : '') +
        `</div>`;

    } else if (d.bitfield && numConns > 1 && d.numPieces && parseInt(d.numPieces) > 0) {
      // ── HTTP: only show segments when connections > 1 (real parallel) ──
      console.log(`[DownBurst] Rendering segments: conn=${numConns} pieces=${d.numPieces} bf_len=${d.bitfield.length} split=${state.splitCount}`);
      const numPieces = parseInt(d.numPieces);
      // Use split count (actual number of parallel parts) not connections
      // split = how many parts aria2 divides the file into
      // connections = active TCP connections (may be less than split at start)
      const numSegs      = Math.min(state.splitCount, numPieces, 16);
      const piecesPerSeg = Math.ceil(numPieces / numSegs);

      const bits = d.bitfield.split('').flatMap(h =>
        parseInt(h, 16).toString(2).padStart(4, '0').split('').map(Number)
      ).slice(0, numPieces);

      const segPcts = Array.from({ length: numSegs }, (_, s) => {
        const start = s * piecesPerSeg;
        const end   = Math.min(start + piecesPerSeg, numPieces);
        const slice = bits.slice(start, end);
        return slice.length > 0
          ? Math.round(slice.reduce((a, b) => a + b, 0) / slice.length * 100)
          : 0;
      });

      segmentBars = `<div class="seg-wrap">
        <div class="seg-label">${numSegs} parallel segments · ${numConns} conn</div>
        <div class="seg-bars">` +
        segPcts.map((sp, i) =>
          `<div class="seg-bar" title="Segment ${i + 1}: ${sp}%">
            <div class="seg-fill ${progCls}" style="height:${sp}%"></div>
            <span class="seg-pct">${sp}%</span>
          </div>`
        ).join('') +
        `</div>
      </div>`;
    }
    // connections = 1 or 0 → no segment bars, main progress bar is enough

    return `<tr class="dl-row${selected}" data-gid="${d.gid}" onclick="App.selectRow('${d.gid}')">
      <td class="td-icon">
        <div class="file-icon ${typeIconCls[type]||'icon-http'}">
          <i class="ti ${typeIcon[type]||'ti-download'}"></i>
        </div>
      </td>
      <td class="td-name">
        <div class="fname" title="${name}">${name}</div>
        <div class="furl" title="${uri}">${uri || '—'}</div>
      </td>
      <td class="td-prog">
        <div class="prog-bar-wrap">
          <div class="prog-bg"><div class="prog-fill ${progCls}" style="width:${pct}%"></div></div>
          ${segmentBars}
          <div class="prog-labels"><span>${pct}%</span><span>${Fmt.bytes(d.completedLength)} / ${Fmt.bytes(size)}</span></div>
        </div>
      </td>
      <td class="td-speed ${speed>0?'speed-active':''}">${speed>0 ? Fmt.speed(speed) : '—'}</td>
      <td class="td-size">${size > 0 ? Fmt.bytes(size) : '—'}</td>
      <td class="td-eta">${eta}</td>
      <td class="td-conn" title="connections / numPieces / bitfield-length">
        <span class="conn-badge">${numConns}</span>
        <div class="conn-detail">pieces:${d.numPieces||'?'} bf:${d.bitfield ? d.bitfield.length : '—'}</div>
      </td>
      <td class="td-status"><span class="badge badge-${st.cls}">${st.label}</span></td>
      <td class="td-actions">${pauseBtn}${resumeBtn}${retryBtn}${removeBtn}</td>
    </tr>`;
  }

  function updateBadges() {
    const all     = Object.values(state.downloads);
    const active  = all.filter(d => d.status === 'active').length;
    document.getElementById('badgeAll').textContent    = all.length;
    document.getElementById('badgeActive').textContent = active;
    document.getElementById('badgeActive').style.display = active > 0 ? '' : 'none';
  }

  /* ── Detail panel ────────────────────────────── */
  function selectRow(gid) {
    state.selectedGid = state.selectedGid === gid ? null : gid;
    document.querySelectorAll('.dl-row').forEach(r => r.classList.remove('selected'));
    if (state.selectedGid) {
      const row = document.querySelector(`[data-gid="${gid}"]`);
      if (row) row.classList.add('selected');
      renderDetail(gid);
      document.getElementById('detailPanel').style.display = 'block';
    } else {
      document.getElementById('detailPanel').style.display = 'none';
    }
  }

  function renderDetail(gid) {
    const d = state.downloads[gid];
    if (!d) { document.getElementById('detailPanel').style.display = 'none'; return; }

    const speed    = parseInt(d.downloadSpeed) || 0;
    const usp      = parseInt(d.uploadSpeed) || 0;
    const pct      = Fmt.percent(d.completedLength, d.totalLength);
    const remaining = Math.max(0, (parseInt(d.totalLength)||0) - (parseInt(d.completedLength)||0));
    const conns    = parseInt(d.connections) || 0;
    const seeds    = parseInt(d.numSeeders) || 0;
    const peers    = parseInt(d.numPieces) || 0;
    const uri      = d.files?.[0]?.uris?.[0]?.uri || '—';
    const dir      = d.dir || '—';
    const err      = d.errorMessage ? `<div class="detail-error">${d.errorMessage}</div>` : '';

    document.getElementById('detailTitle').textContent = Fmt.fileName(d);
    document.getElementById('detailBody').innerHTML = `
      ${err}
      <div class="detail-grid">
        <div class="drow"><div class="dlbl">GID</div><div class="dval mono">${d.gid}</div></div>
        <div class="drow"><div class="dlbl">Status</div><div class="dval">${d.status}</div></div>
        <div class="drow"><div class="dlbl">Progress</div><div class="dval">${pct}%</div></div>
        <div class="drow"><div class="dlbl">Downloaded</div><div class="dval">${Fmt.bytes(d.completedLength)}</div></div>
        <div class="drow"><div class="dlbl">Total size</div><div class="dval">${Fmt.bytes(d.totalLength)}</div></div>
        <div class="drow"><div class="dlbl">Download speed</div><div class="dval accent">${Fmt.speed(speed)}</div></div>
        <div class="drow"><div class="dlbl">Upload speed</div><div class="dval">${Fmt.speed(usp)}</div></div>
        <div class="drow"><div class="dlbl">ETA</div><div class="dval">${Fmt.eta(speed, remaining)}</div></div>
        <div class="drow"><div class="dlbl">Connections</div><div class="dval">${conns}</div></div>
        ${seeds ? `<div class="drow"><div class="dlbl">Seeders</div><div class="dval">${seeds}</div></div>` : ''}
        <div class="drow" style="grid-column:1/-1"><div class="dlbl">Save directory</div><div class="dval mono">${dir}</div></div>
        <div class="drow" style="grid-column:1/-1"><div class="dlbl">URI</div><div class="dval mono url-wrap">${uri}</div></div>
      </div>`;
  }

  /* ── Download actions ────────────────────────── */
  async function addDownload() {
    const input   = document.getElementById('urlInput');
    const url     = input.value.trim();
    const savedir = document.getElementById('settingSavePath').value.trim();
    if (!url) return;
    if (!aria2.connected) { log('Not connected', 'error'); return; }
    try {
      const opts = savedir ? { dir: savedir } : {};
      const gid  = await aria2.addUri([url], opts);
      log('Added: ' + gid + ' — ' + url.slice(0, 60), 'ok');
      input.value = '';
      setTimeout(refresh, 500);
    } catch (e) { log('Add failed: ' + e.message, 'error'); }
  }

  async function addTorrentFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const b64 = reader.result.split(',')[1];
          const savedir = document.getElementById('settingSavePath').value.trim();
          const opts = savedir ? { dir: savedir } : {};
          const gid = await aria2.addTorrent(b64, opts);
          log('Added torrent: ' + gid, 'ok');
          setTimeout(refresh, 500);
          resolve(gid);
        } catch (e) { log('Torrent add failed: ' + e.message, 'error'); reject(e); }
      };
      reader.readAsDataURL(file);
    });
  }

  async function pauseDl(gid) {
    try { await aria2.pause(gid); log('Paused ' + gid); setTimeout(refresh, 400); }
    catch (e) { log('Pause failed: ' + e.message, 'error'); }
  }

  async function resumeDl(gid) {
    try { await aria2.unpause(gid); log('Resumed ' + gid, 'ok'); setTimeout(refresh, 400); }
    catch (e) { log('Resume failed: ' + e.message, 'error'); }
  }

  async function retryDl(gid) {
    const d = state.downloads[gid];
    if (!d) return;

    // استخراج الـ URI والمجلد من التنزيل الفاشل
    const uri = d.files?.[0]?.uris?.[0]?.uri;
    const dir = d.dir || '';

    if (!uri) {
      log('Cannot retry: no URI found for this download', 'error');
      return;
    }

    try {
      // حذف السجل الفاشل من aria2 (يُبقي الـ partial file على القرص)
      await aria2.removeResult(gid);

      // إعادة الإضافة مع continue=true ليستأنف من حيث توقف
      const opts = { 'continue': 'true' };
      if (dir) opts['dir'] = dir;
      await aria2.addUri([uri], opts);

      log('Retrying download…', 'ok');
      delete state.downloads[gid];
      setTimeout(refresh, 600);
    } catch (e) {
      log('Retry failed: ' + e.message, 'error');
    }
  }

  async function removeDl(gid) {
    const d = state.downloads[gid];
    try {
      if (d && ['active','paused','waiting'].includes(d.status)) await aria2.remove(gid);
      else await aria2.removeResult(gid);
      log('Removed ' + gid);
      delete state.downloads[gid];
      if (state.selectedGid === gid) { state.selectedGid = null; document.getElementById('detailPanel').style.display = 'none'; }
      renderList();
    } catch (e) { log('Remove failed: ' + e.message, 'error'); }
  }

  async function pauseAll()  {
    try { await aria2.pauseAll();   log('Paused all');          setTimeout(refresh,500); } catch(e){ log(e.message,'error'); }
  }
  async function resumeAll() {
    try { await aria2.unpauseAll(); log('Resumed all', 'ok');   setTimeout(refresh,500); } catch(e){ log(e.message,'error'); }
  }
  async function clearDone() {
    try { await aria2.purgeResults(); log('Cleared completed'); setTimeout(refresh,400); } catch(e){ log(e.message,'error'); }
  }

  /* ── Limits ──────────────────────────────────── */
  function updateLimitDisplay(type, val) {
    const v = parseInt(val);
    if (type === 'dl')   document.getElementById('dlLimitVal').textContent   = v === 0 ? 'Unlimited' : v + ' MB/s';
    if (type === 'ul')   document.getElementById('ulLimitVal').textContent   = v === 0 ? 'Unlimited' : v + ' MB/s';
    if (type === 'conn') document.getElementById('connLimitVal').textContent = v;
  }

  async function applyLimit(type, val) {
    updateLimitDisplay(type, val);
    if (!aria2.connected) return;
    const v = parseInt(val);
    try {
      if (type === 'dl')   await aria2.changeGlobalOption({ 'max-download-limit':   (v * 1024 * 1024).toString() });
      if (type === 'ul')   await aria2.changeGlobalOption({ 'max-upload-limit':     (v * 1024 * 1024).toString() });
      if (type === 'conn') await aria2.changeGlobalOption({ 'max-concurrent-downloads': v.toString() });
    } catch (e) { log('Limit apply failed: ' + e.message, 'warn'); }
  }

  /* ── Navigation ──────────────────────────────── */
  function setView(v, el) {
    state.view = v;
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    el.classList.add('active');
    const titles = {
      all: 'All Downloads', active: 'Active', waiting: 'Waiting',
      paused: 'Paused', complete: 'Completed', error: 'Errors',
      settings: 'Settings', dashboard: 'Dashboard'
    };
    document.getElementById('viewTitle').textContent = titles[v] || v;
    document.getElementById('addBar').style.display      = ['settings','dashboard'].includes(v) ? 'none' : 'flex';
    document.getElementById('dlTableWrap').style.display = ['settings','dashboard'].includes(v) ? 'none' : 'block';
    document.getElementById('settingsView').style.display   = v === 'settings'  ? 'block' : 'none';
    document.getElementById('dashboardView').style.display  = v === 'dashboard' ? 'block' : 'none';
    renderList();
  }

  /* ── Settings save ───────────────────────────── */
  async function saveSettings() {
    const btn = document.getElementById('saveSettingsBtn');
    if (!aria2.connected) {
      log('Not connected', 'error');
      if (btn) { btn.textContent = '✗ Not connected'; btn.style.background = 'var(--red)'; btn.style.color = '#fff'; setTimeout(() => { btn.textContent = '⚡ Save Settings to aria2'; btn.style.background = ''; btn.style.color = ''; }, 2500); }
      return;
    }
    const maxConc = Math.min(parseInt(document.getElementById('settingMaxConc').value) || 3, 3);
    const opts = {
      'dir':                       document.getElementById('settingSavePath').value.trim(),
      'seed-time':                 document.getElementById('settingSeedTime').value.trim(),
      'max-concurrent-downloads':  maxConc.toString(),
      'max-connection-per-server': document.getElementById('settingConnPerServer').value.trim(),
      'split':                     document.getElementById('settingSplit').value.trim(),
      'max-upload-limit':          (parseInt(document.getElementById('settingMaxUl').value || 0) * 1024 * 1024).toString(),
    };
    if (btn) { btn.textContent = 'Saving…'; btn.disabled = true; }
    try {
      await aria2.changeGlobalOption(opts);

      // ── تحديث state فوراً بدون انتظار polling ──────────────────────────────
      state.splitCount    = parseInt(opts['split'])               || state.splitCount;
      state.connPerServer = parseInt(opts['max-connection-per-server']) || state.connPerServer;

      // ── مزامنة شريط الحدود العلوية مع القيمة الجديدة ──────────────────────
      document.getElementById('connLimit').value = maxConc;
      updateLimitDisplay('conn', maxConc);

      // ── إعادة رسم التفاصيل فوراً إذا كان هناك تنزيل محدد ──────────────────
      if (state.selectedGid) renderDetail(state.selectedGid);

      log('Settings saved', 'ok');
      if (btn) {
        btn.textContent = '✓ Saved!';
        btn.style.background = 'var(--green)';
        btn.style.color = '#000';
        setTimeout(() => { btn.textContent = '⚡ Save Settings to aria2'; btn.style.background = ''; btn.style.color = ''; btn.disabled = false; }, 2000);
      }
    } catch (e) {
      log('Save failed: ' + e.message, 'error');
      if (btn) {
        btn.textContent = '✗ Failed';
        btn.style.background = 'var(--red)';
        btn.style.color = '#fff';
        setTimeout(() => { btn.textContent = '⚡ Save Settings to aria2'; btn.style.background = ''; btn.style.color = ''; btn.disabled = false; }, 2500);
      }
    }
  }

  /* ── Init ────────────────────────────────────── */
  function init() {
    state.speedChart = new SpeedChart('speedChart');
    state.donut      = new SessionDonut('donutChart');

    // URL input enter key
    document.getElementById('urlInput').addEventListener('keydown', e => {
      if (e.key === 'Enter') addDownload();
    });

    // Drag & drop torrent files
    const dropZone = document.getElementById('addBar');
    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', e => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      const files = [...e.dataTransfer.files].filter(f => f.name.endsWith('.torrent'));
      files.forEach(addTorrentFile);
      if (!files.length) log('Only .torrent files supported via drag & drop', 'warn');
    });

    // Torrent file picker
    document.getElementById('torrentFilePicker').addEventListener('change', e => {
      [...e.target.files].forEach(addTorrentFile);
      e.target.value = '';
    });

    // Limit sliders
    document.getElementById('dlLimit').addEventListener('input',   e => applyLimit('dl', e.target.value));
    document.getElementById('ulLimit').addEventListener('input',   e => applyLimit('ul', e.target.value));
    document.getElementById('connLimit').addEventListener('input', e => applyLimit('conn', e.target.value));

    setStatus('offline');
    log('AriaDash ready — enter RPC URL and connect');

    // Auto-connect if config provides credentials
    if (window.DB_CONFIG && window.DB_CONFIG.autoConnect) {
      const urlEl    = document.getElementById('rpcUrl');
      const secretEl = document.getElementById('rpcSecret');
      if (window.DB_CONFIG.rpcUrl)  urlEl.value    = window.DB_CONFIG.rpcUrl;
      if (window.DB_CONFIG.secret)  secretEl.value = window.DB_CONFIG.secret;
      // Retry connect until aria2 is ready (max 10 attempts)
      let attempts = 0;
      const tryConnect = async () => {
        attempts++;
        try {
          aria2.configure(urlEl.value, secretEl.value);
          setStatus('checking');
          const v = await aria2.getVersion();
          aria2.connected = true;
          setStatus('online');
          document.getElementById('ariaVersion').textContent = 'DownBurst V_' + v.version;
          log('Connected — aria2 v' + v.version, 'ok');
          loadGlobalOptions();
          startPolling();
        } catch (e) {
          aria2.connected = false;
          setStatus('offline');
          if (attempts < 10) {
            log('Waiting for aria2... (attempt ' + attempts + ')', 'warn');
            setTimeout(tryConnect, 1500);
          } else {
            log('Could not connect to aria2: ' + e.message, 'error');
          }
        }
      };
      setTimeout(tryConnect, 1000);
    }
  }

  /* ── Public API ──────────────────────────────── */
  return {
    init, connect, disconnect,
    setView, selectRow,
    addDownload, pauseDl, resumeDl, retryDl, removeDl,
    pauseAll, resumeAll, clearDone,
    saveSettings,
    applyLimit, updateLimitDisplay
  };
})();

document.addEventListener('DOMContentLoaded', App.init);
window.App = App;
