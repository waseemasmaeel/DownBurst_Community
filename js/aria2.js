/**
 * AriaDash — aria2 JSON-RPC Client
 * Handles all communication with aria2 daemon
 */

class Aria2Client {
  constructor() {
    this.url = 'http://localhost:6800/jsonrpc';
    this.secret = '';
    this.connected = false;
    this._id = 0;
  }

  configure(url, secret) {
    this.url = url.trim();
    this.secret = secret.trim();
  }

  async call(method, params = []) {
    const id = ++this._id;
    const token = this.secret ? [`token:${this.secret}`, ...params] : params;

    const response = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params: token })
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (data.error) throw new Error(data.error.message || 'RPC error');
    return data.result;
  }

  async multicall(calls) {
    const id = ++this._id;
    const system_calls = calls.map(([method, params = []]) => {
      const token = this.secret ? [`token:${this.secret}`, ...params] : params;
      return { methodName: method, params: token };
    });
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method: 'system.multicall', params: [system_calls] })
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (data.error) throw new Error(data.error.message);
    return data.result;
  }

  /* ── Connection ───────────────────────────────── */
  async getVersion()      { return this.call('aria2.getVersion'); }
  async getGlobalStat()   { return this.call('aria2.getGlobalStat'); }
  async getGlobalOption() { return this.call('aria2.getGlobalOption'); }
  async changeGlobalOption(opts) { return this.call('aria2.changeGlobalOption', [opts]); }

  /* ── Download lists ───────────────────────────── */
  // Request bitfield + files so we get real per-segment progress
  _keys() {
    return ['gid','status','totalLength','completedLength','downloadSpeed',
            'uploadSpeed','connections','numSeeders','numPieces','pieceLength',
            'bitfield','files','bittorrent','dir','errorMessage'];
  }

  async tellActive()              { return this.call('aria2.tellActive',  [this._keys()]); }
  async tellWaiting(offset=0, num=100) { return this.call('aria2.tellWaiting', [offset, num, this._keys()]); }
  async tellStopped(offset=0, num=100) { return this.call('aria2.tellStopped', [offset, num, this._keys()]); }

  async getAllDownloads() {
    const [active, waiting, stopped] = await Promise.all([
      this.tellActive(),
      this.tellWaiting(),
      this.tellStopped()
    ]);
    return [...(active||[]), ...(waiting||[]), ...(stopped||[])];
  }

  /* ── Per-download ────────────────────────────── */
  async tellStatus(gid)       { return this.call('aria2.tellStatus', [gid]); }
  async getOption(gid)        { return this.call('aria2.getOption', [gid]); }
  async changeOption(gid, o)  { return this.call('aria2.changeOption', [gid, o]); }

  /* ── Add ─────────────────────────────────────── */
  async addUri(uris, opts = {})     { return this.call('aria2.addUri', [uris, opts]); }
  async addTorrent(b64, opts = {})  { return this.call('aria2.addTorrent', [b64, [], opts]); }
  async addMetalink(b64, opts = {}) { return this.call('aria2.addMetalink', [b64, opts]); }

  /* ── Control ─────────────────────────────────── */
  async pause(gid)      { return this.call('aria2.pause', [gid]); }
  async unpause(gid)    { return this.call('aria2.unpause', [gid]); }
  async pauseAll()      { return this.call('aria2.pauseAll'); }
  async unpauseAll()    { return this.call('aria2.unpauseAll'); }
  async remove(gid)     { return this.call('aria2.remove', [gid]); }
  async forceRemove(gid){ return this.call('aria2.forceRemove', [gid]); }
  async purgeResults()  { return this.call('aria2.purgeDownloadResult'); }
  async removeResult(gid){ return this.call('aria2.removeDownloadResult', [gid]); }

  /* ── Peers / Servers ─────────────────────────── */
  async getPeers(gid)   { return this.call('aria2.getPeers', [gid]); }
  async getServers(gid) { return this.call('aria2.getServers', [gid]); }

  /* ── Session ─────────────────────────────────── */
  async saveSession()   { return this.call('aria2.saveSession'); }
  async shutdown()      { return this.call('aria2.shutdown'); }
}

/* ── Utility formatters (shared) ──────────────── */
const Fmt = {
  bytes(b, d = 1) {
    if (!b || isNaN(b) || b === 0) return '0 B';
    const k = 1024, sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(b) / Math.log(k));
    return parseFloat((b / Math.pow(k, i)).toFixed(d)) + ' ' + sizes[i];
  },
  speed(b)    { return this.bytes(b) + '/s'; },
  percent(a, t) { return t > 0 ? Math.round((a / t) * 100) : 0; },
  eta(speed, remaining) {
    if (!speed || speed <= 0 || !remaining) return '—';
    const s = Math.round(remaining / speed);
    if (s > 86400 * 30) return '—';
    if (s >= 3600) return Math.floor(s/3600) + 'h ' + Math.floor((s%3600)/60) + 'm';
    if (s >= 60)   return Math.floor(s/60) + 'm ' + (s%60) + 's';
    return s + 's';
  },
  fileName(d) {
    if (d.bittorrent?.info?.name) return d.bittorrent.info.name;
    if (d.files?.[0]) {
      const p = d.files[0].path;
      if (p) return p.split(/[\\/]/).pop() || p;
      const u = d.files[0].uris?.[0]?.uri;
      if (u) { try { return decodeURIComponent(u.split('/').pop().split('?')[0]) || u; } catch { return u; } }
    }
    return d.gid || 'Unknown';
  },
  fileType(d) {
    const uri = d.files?.[0]?.uris?.[0]?.uri || '';
    if (uri.startsWith('magnet:') || d.bittorrent) return 'torrent';
    return 'http';
  }
};

window.aria2 = new Aria2Client();
window.Fmt   = Fmt;
