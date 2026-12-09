/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Production & Services Monitoring (v5.0.2 — lot code date DDMMYYYY; ➕ several BOF turnings at once)
 *
 *  - Only Administrators and Production Supervisors can open it (the server checks every call).
 *  - Inventory: stock on hand per item, each item opens into its lots, each lot into its movements.
 *  - Receiving: every entry gets a lot code  CODE + DDMMYYYY (date received) + "-" + batch (B001…),
 *    the code is looked up in the Code Dictionary.
 *  - Withdrawal: scan / type a lot code, never more than its balance.
 *  - Production logs (BOF, MTPX, BOPX, FPJ, IMO, SLF, KAA): a batch stays open until harvest;
 *    the lot code is made from the harvest date.
 *  - Codes & Lists: the Code Dictionary and the dropdown lists (Admin + Production Supervisor).
 *  - Works offline: entries wait on the phone and are sent at the next sync.
 *  - Colours: Moss #576238, Mustard #FFD95E, Eggshell #F0EADC.
 *
 * Load after productivity.js and before theme.js in index.html.
 */

const PROD_TABS = [
  ['inv', '📊', 'Inventory'], ['rec', '📥', 'Receiving'], ['wd', '📤', 'Withdrawal'],
  ['log', '🧪', 'Production Logs'], ['codes', '📘', 'Codes & Lists']
];
const PROD_LIST_NAMES = ['Location', 'Packaging Material', 'Unit', 'Purpose', 'Place', 'Appearance', 'Syrup', 'Staff'];
const PROD_LIST_HELP = {
  Location: 'Storage locations (Receiving, harvest)', 'Packaging Material': 'Receiving', Unit: 'Units of measure',
  Purpose: 'Withdrawal purpose', Place: 'Origin / Destination (farms are added automatically)', Appearance: 'Harvest appearance',
  Syrup: 'Syrup kinds', Staff: 'Requester / Receiver / Prepared by (active users are added automatically)'
};

AuthService.prototype.isProduction = function () { return !!this.currentUser && this.currentUser.role === 'Production Supervisor'; };

Object.assign(FarmOpsApp.prototype, {

  prodAllowed() { return auth.isAdmin() || auth.isProduction(); },

  prodState() {
    if (!this._prod) this._prod = { tab: 'inv', kind: 'All', loc: 'All', q: '', open: new Set(), logForm: 'bof', logBatch: 'new', recType: 'Raw material', codeEdit: null };
    return this._prod;
  },

  prodToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },
  prodDmY(ymd) { const p = String(ymd || '').split('-'); return p.length === 3 ? p[2] + p[1] + p[0] : ''; },   // day, month, year
  prodShort(ymd) { const p = String(ymd || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0].slice(2)}` : ''; },   // dd/mm/yy
  prodFmt(n) { return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString(); },
  prodBatch(v) {
    const s = String(v || '').trim().toUpperCase().replace(/\s+/g, '');
    return /^\d+$/.test(s) ? 'B' + String(parseInt(s, 10)).padStart(3, '0') : s;
  },
  prodNewId(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },

  /* ---------------- data ---------------- */

  async prodLoad(force) {
    const st = this.prodState();
    if (!st.data) st.data = await db.getSetting('prod:data', null);
    st.queue = (await db.getSetting('prod:queue', null)) || [];
    if (navigator.onLine && (force || !st.loadedAt || Date.now() - st.loadedAt > 60000)) {
      try {
        await this.prodFlush();
        const res = await syncService.apiCall('PROD_GET', {});
        delete res.success;
        st.data = res;
        st.loadedAt = Date.now();
        await db.setSetting('prod:data', res);
      } catch (err) {
        if (err.code === 'FORBIDDEN') throw err;
        console.warn('[Production] using saved data:', err.message);
      }
    }
    return st.data;
  },

  async prodSaveQueue() { await db.setSetting('prod:queue', this.prodState().queue || []); },

  /** Sends entries saved offline (one run at a time). */
  async prodFlush() {
    const st = this.prodState();
    if (st.flushing) return st.flushing;
    st.flushing = (async () => {
      st.queue = (await db.getSetting('prod:queue', null)) || [];
      const send = st.queue.filter((q) => !q.error);
      if (!send.length || !navigator.onLine || !auth.getToken()) return 0;
      const res = await syncService.apiCall('PROD_SUBMIT', { entries: send.map((q) => q.entry) });
      const byId = new Map(res.results.map((r) => [r.entryId, r]));
      const latest = (await db.getSetting('prod:queue', null)) || [];
      st.queue = latest.map((q) => {
        const r = byId.get(q.entry.entryId);
        if (!r) return q;
        return r.ok ? null : { ...q, error: r.error };
      }).filter(Boolean);
      await this.prodSaveQueue();
      const sent = res.results.filter((r) => r.ok).length;
      if (sent) st.loadedAt = 0;
      return sent;
    })();
    try { return await st.flushing; } catch (err) { console.warn('[Production] not sent yet:', err.message); return 0; } finally { st.flushing = null; }
  },

  /** Online: saved at once (errors shown, nothing queued). Offline / no signal: waits on the phone. */
  async prodSubmit(entry, label) {
    const st = this.prodState();
    if (navigator.onLine) {
      try {
        const res = await syncService.apiCall('PROD_SUBMIT', { entries: [entry] });
        const r = res.results[0];
        if (!r.ok) { this.showToast(r.error, 'error'); return null; }
        this.showToast(entry.kind === 'withdraw' ? `Withdrawn from ${r.lotCode}. Balance ${this.prodFmt(r.balance)}.` : r.lotCode ? `Saved. Lot code ${r.lotCode}` : `${label} saved.`, 'success');
        st.loadedAt = 0;
        return r;
      } catch (err) {
        if (err.code !== 'NETWORK' && err.code !== 'OFFLINE') { this.showToast(err.message, 'error'); return null; }
      }
    }
    st.queue = (await db.getSetting('prod:queue', null)) || [];
    st.queue.push({ entry, label, savedAt: new Date().toISOString() });
    await this.prodSaveQueue();
    this.showToast(`${label} saved on this phone. It is sent at the next sync.`, 'warning');
    return { queued: true };
  },

  async prodRemoveQueued(entryId) {
    if (!confirm('Remove this entry from the phone? It was not saved on the server.')) return;
    const st = this.prodState();
    st.queue = ((await db.getSetting('prod:queue', null)) || []).filter((q) => q.entry.entryId !== entryId);
    await this.prodSaveQueue();
    this.prodRender();
  },

  async prodSyncNow() {
    const n = await this.prodFlush();
    await this.prodLoad(true);
    this.showToast(n ? `${n} entr${n === 1 ? 'y' : 'ies'} sent.` : 'Up to date.', n ? 'success' : 'info');
    this.prodRender();
  },

  prodCodes(activeOnly) {
    const d = this.prodState().data;
    const list = (d && d.codes) || [];
    return activeOnly ? list.filter((c) => c.status !== 'Deactivated') : list;
  },
  prodList(name) {
    const d = this.prodState().data || {};
    if (name === 'Staff') return d.people || [];
    if (name === 'Place') return d.places || [];
    return (d.lists && d.lists[name]) || [];
  },
  /** Lots with what is still waiting on this phone taken into account. */
  prodLots() {
    const st = this.prodState();
    const lots = ((st.data && st.data.lots) || []).map((l) => ({ ...l }));
    (st.queue || []).forEach((q) => {
      if (q.error) return;
      const e = q.entry;
      if (e.kind === 'withdraw') {
        const l = lots.find((x) => x.lotCode === String(e.lotCode).toUpperCase());
        if (l) { l.qtyOut += Number(e.quantity) || 0; l.balance = l.qtyIn - l.qtyOut; l.pending = true; }
      }
    });
    return lots;
  },
  prodNextBatch(code) {
    const st = this.prodState();
    let max = 0;
    const see = (b) => { const m = String(b || '').match(/^B(\d+)$/); if (m) max = Math.max(max, parseInt(m[1], 10)); };
    ((st.data && st.data.lots) || []).forEach((l) => { if (l.code === code) see(l.batch); });
    ((st.data && st.data.batches) || []).forEach((b) => { if (st.data.forms && st.data.forms[b.form] && st.data.forms[b.form].code === code) see(b.batch); });
    (st.queue || []).forEach((q) => {
      const e = q.entry;
      if (e.kind === 'receive' && e.itemCode === code) see(e.batchNumber);
      if (e.kind === 'log' && st.data && st.data.forms[e.form] && st.data.forms[e.form].code === code) see(this.prodBatch(e.values && e.values.batchNumber));
    });
    return 'B' + String(max + 1).padStart(3, '0');
  },

  /* ---------------- page ---------------- */

  async renderProductionView(container, tab) {
    const st = this.prodState();
    if (tab) st.tab = tab;
    container.innerHTML = `<div class="prod-root"><div class="pr-loading">Loading Production &amp; Services…</div></div>`;
    try { await this.prodLoad(); } catch (err) {
      container.innerHTML = `<div class="prod-root"><div class="pr-card pr-pad"><b>Production &amp; Services</b><p class="pr-cap">${this.esc(err.message)}</p></div></div>`;
      return;
    }
    this.prodRender();
  },

  prodRender() {
    const root = document.getElementById('view-content-root');
    if (!root || !String(this.currentView || '').startsWith('production')) return;
    const st = this.prodState();
    const e = (v) => this.esc(v);
    const pend = st.queue || [];
    const errs = pend.filter((q) => q.error);
    let body = '';
    if (!st.data) body = `<div class="pr-card pr-pad"><b>No data on this phone yet.</b><p class="pr-cap">Connect to the internet once to load the Code Dictionary and inventory.</p></div>`;
    else if (st.tab === 'rec') body = this.prodRecHtml();
    else if (st.tab === 'wd') body = this.prodWdHtml();
    else if (st.tab === 'log') body = this.prodLogHtml();
    else if (st.tab === 'codes') body = this.prodCodesHtml();
    else body = this.prodInvHtml();
    root.innerHTML = `<div class="prod-root">
      <div class="pr-tabs" role="tablist">${PROD_TABS.map(([k, ic, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" class="${st.tab === k ? 'on' : ''}" onclick="app.navigateTo('production:${k}')">${ic} ${e(l)}</button>`).join('')}</div>
      ${pend.length ? `<div class="pr-pending ${errs.length ? 'bad' : ''}"><div><b>${pend.length} entr${pend.length === 1 ? 'y' : 'ies'} waiting on this phone</b>
        ${pend.map((q) => `<div class="pr-pq"><span>${e(q.label)} · ${e(this.prodShort(String(q.savedAt).slice(0, 10)))}</span>${q.error ? `<span class="pr-err">${e(q.error)}</span><button type="button" class="pr-x" onclick="app.prodRemoveQueued('${e(q.entry.entryId)}')">Remove</button>` : ''}</div>`).join('')}</div>
        <button type="button" class="pr-btn" onclick="app.prodSyncNow()">Sync now</button></div>` : ''}
      ${body}
      ${st.data ? `<p class="pr-cap pr-foot">Data from ${e(new Date(st.data.serverTime || Date.now()).toLocaleString())}${navigator.onLine ? '' : ' · offline'}</p>` : ''}
    </div>`;
    this.prodAfterRender();
  },

  prodAfterRender() {
    const st = this.prodState();
    if (st.tab === 'rec') this.prodRecItem();
    if (st.tab === 'wd') this.prodWdCheck();
    if (st.tab === 'log') this.prodLogUpdate();
  },

  prodHead(icon, title, sub, badge) {
    const e = (v) => this.esc(v);
    return `<div class="pr-head"><div><b>${icon} ${e(title)}</b><small>${e(sub)}</small></div>${badge ? `<span class="pr-badge">${e(badge)}</span>` : ''}</div>`;
  },
  prodOpts(list, sel, blank) {
    const e = (v) => this.esc(v);
    return (blank ? `<option value="">${e(blank)}</option>` : '') + list.map((v) => `<option ${v === sel ? 'selected' : ''}>${e(v)}</option>`).join('');
  },

  /* ---------------- inventory ---------------- */

  prodExp(ymd) {
    if (!ymd) return ['', ''];
    const today = this.prodToday();
    const d30 = new Date(); d30.setDate(d30.getDate() + 30);
    const lim = `${d30.getFullYear()}-${String(d30.getMonth() + 1).padStart(2, '0')}-${String(d30.getDate()).padStart(2, '0')}`;
    if (ymd < today) return ['Expired', 'exp'];
    if (ymd <= lim) return ['Expires ' + this.prodShort(ymd), 'low'];
    return [this.prodShort(ymd), 'ok'];
  },

  prodItems() {
    const lots = this.prodLots();
    const items = {};
    const codes = this.prodCodes(false);
    codes.forEach((c) => { if (c.status !== 'Deactivated') items[c.code] = { code: c.code, name: c.description, unit: c.unit, kind: c.kind, min: c.minStock || 0, bal: 0, lots: 0, locs: new Set() }; });
    lots.forEach((l) => {
      const c = codes.find((x) => x.code === l.code);
      const it = items[l.code] || (items[l.code] = { code: l.code, name: l.name, unit: l.unit, kind: (c && c.kind) || l.kind, min: (c && c.minStock) || 0, bal: 0, lots: 0, locs: new Set() });
      it.unit = it.unit || l.unit;
      it.bal += l.balance;
      if (l.balance > 0) { it.lots++; it.locs.add(l.location); }
    });
    return { items: Object.values(items), lots };
  },

  prodInvHtml() {
    const st = this.prodState();
    const e = (v) => this.esc(v);
    const f = (n) => this.prodFmt(n);
    const { items, lots } = this.prodItems();
    const status = (i) => (i.bal <= 0 ? ['Out of stock', 'out'] : i.bal < i.min ? ['Low', 'low'] : ['OK', 'ok']);
    const live = lots.filter((l) => l.balance > 0);
    const shown = items.filter((i) => i.bal > 0 || i.min > 0 || i.lots);
    const lowN = shown.filter((i) => status(i)[1] !== 'ok').length;
    const soon = live.filter((l) => this.prodExp(l.expiry)[1] === 'low').length;
    const expd = live.filter((l) => this.prodExp(l.expiry)[1] === 'exp').length;
    const locs = ['All', ...new Set(lots.map((l) => l.location).filter(Boolean))];
    const q = st.q.toLowerCase();
    const order = { out: 0, low: 1, ok: 2 };
    const vis = shown.filter((i) => (st.kind === 'All' || i.kind === st.kind) && (st.loc === 'All' || i.locs.has(st.loc)) &&
      (!q || `${i.code} ${i.name}`.toLowerCase().includes(q)))
      .sort((a, b) => order[status(a)[1]] - order[status(b)[1]] || a.name.localeCompare(b.name));
    const moves = this.prodMoves();

    const lotList = (code) => {
      const ls = lots.filter((l) => l.code === code).sort((a, b) => a.date.localeCompare(b.date));
      if (!ls.length) return '<p class="pr-cap">No lots yet. Receive or produce this item to add one.</p>';
      const tin = ls.reduce((a, l) => a + l.qtyIn, 0), tout = ls.reduce((a, l) => a + l.qtyOut, 0), u = ls[0].unit;
      return `<p class="pr-lsum">${ls.length} lot${ls.length > 1 ? 's' : ''} · ${f(tin)} ${e(u)} in − ${f(tout)} ${e(u)} out = <b>${f(tin - tout)} ${e(u)} on hand</b></p>` +
        ls.map((l) => {
          const x = this.prodExp(l.expiry);
          const mv = moves.filter((m) => m.lotCode === l.lotCode);
          return `<details class="pr-lot ${l.balance <= 0 ? 'zero' : ''}"><summary><code>${e(l.lotCode)}</code><span>${e(l.source)} ${e(this.prodShort(l.date))}</span><span class="bl"><b>${f(l.balance)}</b> ${e(l.unit)}</span>
            <span class="meta"><span>📍 ${e(l.location || '—')}</span>${x[1] ? `<span class="pr-pill ${x[1]}">${e(x[0])}</span>` : ''}${l.balance <= 0 ? '<span class="pr-pill out">Used up</span>' : ''}${l.pending ? '<span class="pr-pill low">Waiting to sync</span>' : ''}</span></summary>
            <div class="pr-lb"><div class="ln"><i style="width:${l.qtyIn ? Math.max(0, Math.min(100, (l.balance / l.qtyIn) * 100)) : 0}%"></i></div>
              <table><tbody><tr><td>${l.source === 'Produced' ? 'Harvested' : 'Received'}</td><td class="num">+${f(l.qtyIn)} ${e(l.unit)}</td></tr>
              <tr><td>Withdrawn</td><td class="num">−${f(l.qtyOut)} ${e(l.unit)}</td></tr><tr><td><b>Balance</b></td><td class="num"><b>${f(l.balance)} ${e(l.unit)}</b></td></tr></tbody></table>
              <div class="pr-mv">${mv.length ? mv.map((m) => `<div><span>${e(this.prodShort(m.date))}</span><span>${e(m.what)}</span><span class="${m.dir}">${m.dir === 'in' ? '+' : '−'}${f(m.qty)} ${e(m.unit)}</span></div>`).join('') : '<p class="pr-cap">No movements.</p>'}</div>
              <button type="button" class="pr-btn o sm" onclick="app.prodWithdrawLot('${e(l.lotCode)}')" ${l.balance > 0 ? '' : 'disabled'}>📤 Withdraw from this lot</button>
            </div></details>`;
        }).join('');
    };

    const rows = vis.map((i) => {
      const s = status(i), mx = Math.max(i.min * 2, i.bal, 1), op = st.open.has(i.code);
      return `<tr class="it ${op ? 'sel' : ''}" onclick="app.prodToggleItem(event, '${e(i.code)}')" aria-expanded="${op}">
        <td><span class="chev">▸</span><code class="cd">${e(i.code)}</code> ${e(i.name)}<div class="bar ${s[1]}"><i style="width:${Math.min(100, (Math.max(i.bal, 0) / mx) * 100)}%"></i>${i.min ? `<em style="left:${(i.min / mx) * 100}%"></em>` : ''}</div></td>
        <td class="num"><b>${f(i.bal)}</b> ${e(i.unit)}</td>
        <td class="num"><input class="pr-min" inputmode="decimal" value="${i.min || ''}" aria-label="Minimum stock of ${e(i.name)}" onchange="app.prodSetMin('${e(i.code)}', this.value)" onclick="event.stopPropagation()"></td>
        <td class="num lc">${i.lots}</td><td><span class="pr-pill ${s[1]}">${s[0]}</span></td></tr>
        ${op ? `<tr class="det"><td colspan="5">${lotList(i.code)}</td></tr>` : ''}`;
    }).join('') || '<tr><td colspan="5" class="pr-cap">No items match.</td></tr>';

    const exp = live.filter((l) => ['low', 'exp'].includes(this.prodExp(l.expiry)[1])).sort((a, b) => a.expiry.localeCompare(b.expiry));
    return `<div class="pr-card">${this.prodHead('📊', 'Inventory', 'Updates with every receiving, harvest and withdrawal', 'As of ' + this.prodShort(this.prodToday()))}
      <div class="pr-body">
        <div class="pr-tiles"><div class="t"><b>${shown.filter((i) => i.bal > 0).length}</b><small>Items in stock</small></div><div class="t"><b>${live.length}</b><small>Lots with balance</small></div>
          <div class="t ${lowN ? 'warn' : ''}"><b>${lowN}</b><small>Low or out of stock</small></div><div class="t ${expd ? 'bad' : soon ? 'warn' : ''}"><b>${soon + expd}</b><small>${expd ? expd + ' expired · ' : ''}Expiring in 30 days</small></div></div>
        <div class="pr-filt">${['All', ...((this.prodState().data || {}).kinds || [])].map((k) => `<button type="button" class="pr-chip ${k === st.kind ? 'on' : ''}" onclick="app.prodSetFilter('kind', '${e(k)}')">${e(k)}</button>`).join('')}
          <select aria-label="Location" onchange="app.prodSetFilter('loc', this.value)">${locs.map((l) => `<option value="${e(l)}" ${l === st.loc ? 'selected' : ''}>${e(l === 'All' ? 'All locations' : l)}</option>`).join('')}</select>
          <input id="pr-inv-q" placeholder="🔍 Search item or code" value="${e(st.q)}" oninput="app.prodSearch(this.value)"></div>
        <div class="pr-scroll"><table class="pr-inv"><thead><tr><th>Item</th><th class="num">On hand</th><th class="num">Min</th><th class="num lc">Lots</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="pr-cap">Tap an item to open its lots; tap a lot to see its movements. The dark tick on each bar is the minimum stock — type a new minimum to change it.</p>
        <div class="pr-sub">Lots expiring or expired</div>
        ${exp.length ? `<div class="pr-scroll"><table class="pr-inv pr-exp"><thead><tr><th>Lot code</th><th class="hm">Item</th><th class="num">Balance</th><th class="hm">Location</th><th>Expiry</th></tr></thead><tbody>${exp.map((l) => { const x = this.prodExp(l.expiry); return `<tr><td><code class="cd" style="white-space:nowrap">${e(l.lotCode)}</code><div class="sm-only pr-cap">${e(l.name)}</div></td><td class="hm">${e(l.name)}</td><td class="num"><b>${f(l.balance)}</b> ${e(l.unit)}</td><td class="hm">${e(l.location)}</td><td><span class="pr-pill ${x[1]}">${e(x[0])}</span></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="pr-cap">None. 👍</p>'}
        <div class="pr-sub">Recent movements</div>
        <div class="pr-mv big">${moves.slice(0, 12).map((m) => `<div><span>${e(this.prodShort(m.date))}</span><span><code class="cd">${e(m.lotCode)}</code><br><small class="pr-cap">${e(m.name)} · ${e(m.what)}</small></span><span class="${m.dir}">${m.dir === 'in' ? '+' : '−'}${f(m.qty)} ${e(m.unit)}</span></div>`).join('') || '<p class="pr-cap">Nothing yet.</p>'}</div>
      </div></div>`;
  },

  prodMoves() {
    const d = this.prodState().data || {};
    const mv = [];
    (d.receiving || []).forEach((r) => mv.push({ date: r.date, ts: r.timestamp, lotCode: r.lotCode, name: r.name, qty: r.qty, unit: r.unit, dir: 'in', what: 'Received' + (r.prf ? ' · ' + r.prf : '') }));
    (d.lots || []).filter((l) => l.source === 'Produced').forEach((l) => mv.push({ date: l.date, ts: l.createdAt, lotCode: l.lotCode, name: l.name, qty: l.qtyIn, unit: l.unit, dir: 'in', what: 'Harvest' }));
    (d.withdrawals || []).forEach((w) => mv.push({ date: w.date, ts: w.timestamp, lotCode: w.lotCode, name: w.name, qty: w.qty, unit: w.unit, dir: 'out', what: [w.purpose, w.destination].filter(Boolean).join(' · ') || 'Withdrawn' }));
    return mv.sort((a, b) => (b.date + b.ts).localeCompare(a.date + a.ts));
  },

  prodToggleItem(ev, code) {
    if (ev && ev.target.closest('input')) return;
    const st = this.prodState();
    if (st.open.has(code)) st.open.delete(code); else st.open.add(code);
    this.prodRender();
  },
  prodSetFilter(k, v) { this.prodState()[k] = v; this.prodRender(); },
  prodSearch(v) {
    this.prodState().q = v;
    clearTimeout(this._prodQ);
    this._prodQ = setTimeout(() => {
      this.prodRender();
      const i = document.getElementById('pr-inv-q');
      if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    }, 300);
  },
  async prodSetMin(code, v) {
    try {
      await syncService.apiCall('PROD_SAVE_CODE', { code: { code, minStock: v === '' ? 0 : v } });
      const c = this.prodCodes(false).find((x) => x.code === code);
      if (c) c.minStock = parseFloat(v) || 0;
      await db.setSetting('prod:data', this.prodState().data);
      this.showToast(`Minimum stock of ${code} saved.`, 'success');
      this.prodRender();
    } catch (err) { this.showToast(err.message, 'error'); }
  },
  prodWithdrawLot(lot) { this.prodState().wdLot = lot; this.navigateTo('production:wd'); },

  /* ---------------- receiving ---------------- */

  prodRecHtml() {
    const st = this.prodState();
    const e = (v) => this.esc(v);
    const kinds = (st.data.kinds || ['Raw material', 'Product', 'Packaging']);
    const items = this.prodCodes(true).filter((c) => c.kind === st.recType);
    const recent = (st.data.receiving || []).slice(-6).reverse();
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('📥', 'Receiving', 'Stock in · the lot code is made automatically', auth.isAdmin() ? 'Administrator' : 'Prod. Supervisor')}
      <form class="pr-body" id="pr-rec" onsubmit="event.preventDefault(); app.prodRecSubmit();" autocomplete="off">
        <div class="pr-fields">
          <label>Type of received<select id="pr-r-type" onchange="app.prodRecType(this.value)">${this.prodOpts(kinds, st.recType)}</select></label>
          <label>Date received<input type="date" id="pr-r-date" value="${this.prodToday()}" max="${this.prodToday()}" oninput="app.prodRecUpdate()" required></label>
          <label class="full">Item code <em>(pick, type or scan)</em>
            <span class="pr-pair"><input id="pr-r-scan" placeholder="Code" maxlength="8" oninput="app.prodRecScan(this.value)" style="max-width:110px">
            <select id="pr-r-item" onchange="app.prodRecItem()" required>${items.length ? items.map((c) => `<option value="${e(c.code)}">${e(c.code)} · ${e(c.description)}</option>`).join('') : '<option value="">No codes of this kind — add one in Codes &amp; Lists</option>'}</select></span></label>
          <label>Quantity<input id="pr-r-qty" inputmode="decimal" required></label>
          <label>Unit of measure<select id="pr-r-unit">${this.prodOpts(this.prodList('Unit'), '')}</select></label>
          <label>PRF number<input id="pr-r-prf" maxlength="40"></label>
          <label>Batch no. <em>(automatic — you may type one)</em><input id="pr-r-batch" maxlength="12" oninput="this.dataset.typed = this.value ? '1' : ''; app.prodRecUpdate()"></label>
          <label>Location (storage)<select id="pr-r-loc">${this.prodOpts(this.prodList('Location'), '')}</select></label>
          <label>Expiration date<input type="date" id="pr-r-exp"></label>
          <label>Packaging material<select id="pr-r-pack">${this.prodOpts(this.prodList('Packaging Material'), '', '—')}</select></label>
          <label class="full">Remarks<input id="pr-r-rem" maxlength="300" placeholder="Optional"></label>
        </div>
        <div class="pr-lot-box"><small>Lot code</small><b id="pr-r-lot">—</b><div id="pr-r-how" class="how"></div></div>
        <button class="pr-btn" id="pr-r-save" type="submit">Submit receiving</button>
      </form></div>
      <div class="pr-card">${this.prodHead('🕘', 'Recently received', 'Last 6 entries')}
        <div class="pr-body pr-mv big">${recent.map((r) => `<div><span>${e(this.prodShort(r.date))}</span><span><code class="cd">${e(r.lotCode)}</code><br><small class="pr-cap">${e(r.name)} · ${e(r.by)}</small></span><span class="in">+${this.prodFmt(r.qty)} ${e(r.unit)}</span></div>`).join('') || '<p class="pr-cap">Nothing yet.</p>'}</div></div></div>`;
  },

  prodRecType(v) { this.prodState().recType = v; this.prodRender(); },
  prodRecScan(v) {
    const code = String(v || '').trim().toUpperCase();
    const c = this.prodCodes(true).find((x) => x.code === code);
    if (!c) return;
    const st = this.prodState();
    if (c.kind !== st.recType) { st.recType = c.kind; this.prodRender(); document.getElementById('pr-r-scan').value = code; }
    document.getElementById('pr-r-item').value = code;
    this.prodRecItem();
  },
  prodRecItem() {
    const b = document.getElementById('pr-r-batch');
    if (b) b.dataset.typed = '';
    const c = this.prodCodes(true).find((x) => x.code === (document.getElementById('pr-r-item') || {}).value);
    const u = document.getElementById('pr-r-unit');
    if (c && u && c.unit) {
      if (![...u.options].some((o) => o.value === c.unit)) u.insertAdjacentHTML('afterbegin', `<option>${this.esc(c.unit)}</option>`);
      u.value = c.unit;
    }
    this.prodRecUpdate();
  },
  prodRecUpdate() {
    const item = document.getElementById('pr-r-item');
    if (!item) return;
    const code = item.value, date = document.getElementById('pr-r-date').value;
    const b = document.getElementById('pr-r-batch');
    if (!b.dataset.typed) b.value = code ? this.prodNextBatch(code) : '';
    const batch = this.prodBatch(b.value);
    const lot = code && date && batch ? code + this.prodDmY(date) + '-' + batch : '';
    const dup = lot && this.prodLots().some((l) => l.lotCode === lot);
    document.getElementById('pr-r-lot').textContent = lot || '—';
    document.getElementById('pr-r-how').textContent = dup ? 'This lot code already exists. Change the batch number.'
      : lot ? `${code} (dictionary) + ${this.prodDmY(date)} (date received) + ${batch}` : 'Pick an item and the date received.';
    document.getElementById('pr-r-save').disabled = !lot || dup;
  },
  async prodRecSubmit() {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const b = document.getElementById('pr-r-batch');
    const qty = parseFloat(v('pr-r-qty'));
    if (!v('pr-r-item')) { this.showToast('Pick an item.', 'warning'); return; }
    if (!(qty > 0)) { this.showToast('Enter the quantity received.', 'warning'); return; }
    const entry = {
      entryId: this.prodNewId('R'), kind: 'receive', type: v('pr-r-type'), dateReceived: v('pr-r-date'), itemCode: v('pr-r-item'),
      batchNumber: this.prodBatch(b.value), batchAuto: !b.dataset.typed, quantity: qty, unit: v('pr-r-unit'), prfNumber: v('pr-r-prf').trim(),
      location: v('pr-r-loc'), expirationDate: v('pr-r-exp'), packaging: v('pr-r-pack'), remarks: v('pr-r-rem').trim()
    };
    const btn = document.getElementById('pr-r-save');
    btn.disabled = true;
    const r = await this.prodSubmit(entry, `Receiving ${entry.itemCode} ${qty} ${entry.unit}`);
    btn.disabled = false;
    if (!r) return;
    await this.prodLoad(true);
    this.prodRender();
  },

  /* ---------------- withdrawal ---------------- */

  prodWdHtml() {
    const st = this.prodState();
    const e = (v) => this.esc(v);
    const lots = this.prodLots().filter((l) => l.balance > 0);
    const people = this.prodList('Staff'), places = this.prodList('Place');
    const recent = (st.data.withdrawals || []).slice(-6).reverse();
    const lot0 = st.wdLot || '';
    st.wdLot = '';
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('📤', 'Withdrawal', 'Stock out of one lot', auth.isAdmin() ? 'Administrator' : 'Prod. Supervisor')}
      <form class="pr-body" id="pr-wd" onsubmit="event.preventDefault(); app.prodWdSubmit();" autocomplete="off">
        <div class="pr-fields">
          <label class="full">Batch / lot code <em>(scan or type)</em><input id="pr-w-lot" list="pr-w-lots" value="${e(lot0)}" oninput="app.prodWdCheck()" placeholder="e.g. BOF12012026-B036" required>
            <datalist id="pr-w-lots">${lots.map((l) => `<option value="${e(l.lotCode)}">${e(l.name)} · ${this.prodFmt(l.balance)} ${e(l.unit)}</option>`).join('')}</datalist>
            <div id="pr-w-found" class="pr-found"></div></label>
          <label>Withdrawal date<input type="date" id="pr-w-date" value="${this.prodToday()}" max="${this.prodToday()}" required></label>
          <label>Quantity <em id="pr-w-unit"></em><input id="pr-w-qty" inputmode="decimal" oninput="app.prodWdCheck()" required></label>
          <label>Requester<select id="pr-w-req">${this.prodOpts(people, '', '—')}</select></label>
          <label>Receiver<select id="pr-w-rcv">${this.prodOpts(people, '', '—')}</select></label>
          <label>Origin<select id="pr-w-ori">${this.prodOpts(places, '', '—')}</select></label>
          <label>Destination<select id="pr-w-dst">${this.prodOpts(places, '', '—')}</select></label>
          <label>Purpose<select id="pr-w-pur">${this.prodOpts(this.prodList('Purpose'), '', '—')}</select></label>
          <label>Request number<input id="pr-w-rn" maxlength="40"></label>
        </div>
        <button class="pr-btn" id="pr-w-save" type="submit">Submit withdrawal</button>
      </form></div>
      <div class="pr-card">${this.prodHead('🕘', 'Recent withdrawals', 'Last 6 entries')}
        <div class="pr-body pr-mv big">${recent.map((w) => `<div><span>${e(this.prodShort(w.date))}</span><span><code class="cd">${e(w.lotCode)}</code><br><small class="pr-cap">${e(w.name)} · ${e([w.purpose, w.destination].filter(Boolean).join(' · '))}</small></span><span class="out">−${this.prodFmt(w.qty)} ${e(w.unit)}</span></div>`).join('') || '<p class="pr-cap">Nothing yet.</p>'}</div></div></div>`;
  },

  prodWdCheck() {
    const inp = document.getElementById('pr-w-lot');
    if (!inp) return;
    const code = inp.value.trim().toUpperCase();
    const lot = this.prodLots().find((l) => l.lotCode === code);
    const q = parseFloat(document.getElementById('pr-w-qty').value) || 0;
    const fd = document.getElementById('pr-w-found');
    const btn = document.getElementById('pr-w-save');
    document.getElementById('pr-w-unit').textContent = lot ? `(${lot.unit})` : '';
    if (!code) { fd.className = 'pr-found'; fd.textContent = 'Scan or type a lot code.'; btn.disabled = true; return; }
    if (!lot) { fd.className = 'pr-found bad'; fd.textContent = 'Lot code not found.'; btn.disabled = true; return; }
    const over = q > lot.balance + 1e-9;
    fd.className = 'pr-found' + (over || lot.balance <= 0 ? ' bad' : '');
    fd.textContent = `${lot.name} · in stock ${this.prodFmt(lot.balance)} ${lot.unit} · 📍 ${lot.location || '—'}` + (over ? ` · only ${this.prodFmt(lot.balance)} ${lot.unit} left` : '');
    btn.disabled = over || lot.balance <= 0 || !(q > 0);
  },
  async prodWdSubmit() {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const lot = this.prodLots().find((l) => l.lotCode === v('pr-w-lot').trim().toUpperCase());
    if (!lot) { this.showToast('Lot code not found.', 'warning'); return; }
    const entry = {
      entryId: this.prodNewId('W'), kind: 'withdraw', lotCode: lot.lotCode, withdrawalDate: v('pr-w-date'), quantity: parseFloat(v('pr-w-qty')),
      requester: v('pr-w-req'), receiver: v('pr-w-rcv'), origin: v('pr-w-ori'), destination: v('pr-w-dst'), purpose: v('pr-w-pur'), requestNumber: v('pr-w-rn').trim()
    };
    const btn = document.getElementById('pr-w-save');
    btn.disabled = true;
    const r = await this.prodSubmit(entry, `Withdrawal ${lot.lotCode} ${entry.quantity} ${lot.unit}`);
    btn.disabled = false;
    if (!r) return;
    await this.prodLoad(true);
    this.prodRender();
  },

  /* ---------------- production logs ---------------- */

  prodField(f, id, value) {
    const e = (v) => this.esc(v);
    const lab = `${e(f.l)}${f.u ? ` <em>(${e(f.u)})</em>` : ''}${f.req ? ' *' : ''}`;
    const val = value === undefined || value === null ? '' : value;
    if (f.t === 'date') return `<label>${lab}<input type="date" id="${id}" value="${e(val)}" ${f.k === 'expirationDate' ? '' : `max="${this.prodToday()}"`} oninput="app.prodLogUpdate()"></label>`;
    if (f.t === 'sel') {
      const opts = this.prodList(f.list);
      const def = val || (f.k === 'location' ? (opts.includes('Production House') ? 'Production House' : '') : '');
      return `<label>${lab}<select id="${id}">${this.prodOpts(opts.includes(def) || !def ? opts : [def, ...opts], def, '—')}</select></label>`;
    }
    if (f.t === 'batch') return `<label>${lab}<input id="${id}" value="${e(val)}" maxlength="12" oninput="app.prodLogUpdate()"></label>`;
    if (f.t === 'num') return `<label>${lab}<input id="${id}" inputmode="decimal" value="${e(val)}" placeholder="0" oninput="app.prodLogUpdate()"></label>`;
    return `<label>${lab}<input id="${id}" value="${e(val)}" maxlength="120"></label>`;
  },

  prodLogHtml() {
    const st = this.prodState();
    const e = (v) => this.esc(v);
    const forms = st.data.forms || {};
    if (!forms[st.logForm]) st.logForm = Object.keys(forms)[0];
    const fid = st.logForm, form = forms[fid];
    const multi = form.stages.length > 1;
    const batches = (st.data.batches || []).filter((b) => b.form === fid);
    const open = batches.filter((b) => b.status === 'Open');
    if (st.logBatch !== 'new' && !open.some((b) => b.batchId === st.logBatch)) st.logBatch = 'new';
    const cur = open.find((b) => b.batchId === st.logBatch);
    const chips = Object.entries(forms).map(([k, f]) => {
      const n = (st.data.batches || []).filter((b) => b.form === k && b.status === 'Open').length;
      return `<button type="button" class="pr-chip ${k === fid ? 'on' : ''}" onclick="app.prodLogPick('${k}')">${f.icon} ${e(f.name)}${n ? ` <span class="pr-n">${n}</span>` : ''}</button>`;
    }).join('');

    const vals = (cur && cur.values) || {};
    let html = '';
    form.stages.forEach((s, i) => {
      const first = i === 0;
      const state = !multi ? 'now' : first ? (cur ? 'done' : 'now') : (cur ? 'now' : 'later');
      const stageVals = first && cur ? vals : {};
      const fields = s.fields.map((f, j) => {
        let v = stageVals[f.k];
        if (f.t === 'batch' && !cur) v = this.prodNextBatch(form.code);
        if (f.t === 'date' && !v && (f.k === 'date' || f.k === 'harvestDate' || f.k === 'dateOfTurning') && state === 'now') v = this.prodToday();
        return this.prodField(f, `pr-l-${s.id}-${f.k}`, v);
      }).join('');
      let inner;
      if (state === 'done') {
        inner = `<div class="pr-saved">${s.fields.filter((f) => vals[f.k] !== undefined && vals[f.k] !== '').map((f) => `<span><small>${e(f.l)}</small>${e(f.t === 'date' ? this.prodShort(vals[f.k]) : vals[f.k])}${f.u && f.t === 'num' ? ' ' + e(f.u) : ''}</span>`).join('')}</div>
          <p class="pr-cap">Started by ${e(cur.startedBy)} · ${e(new Date(cur.startedAt).toLocaleDateString())}</p>`;
      } else if (state === 'later') {
        inner = `<p class="pr-cap">After step 1 is submitted, continue this batch any day from “Continue open batch”.</p>`;
      } else {
        const checks = s.repeat && cur ? cur.checks || [] : [];
        inner = (checks.length ? `<div class="pr-scroll"><table class="pr-inv sm"><thead><tr><th>#</th><th>Date</th><th class="num">Turn</th><th class="num">°C</th><th class="num">Moist. %</th><th class="num">pH</th></tr></thead><tbody>${checks.map((c, n) => `<tr><td>${n + 1}</td><td>${e(this.prodShort(c.date))}</td><td class="num">${e(c.count)}</td><td class="num">${e(c.temperature)}</td><td class="num">${e(c.moisture)}</td><td class="num">${e(c.ph)}</td></tr>`).join('')}</tbody></table></div>` : '') +
          (s.repeat ? this.prodTurnRowsHtml(s, cur) : `<div class="pr-fields">${fields}</div>`) +
          (s.harvest ? `<div class="pr-lot-box"><small>Lot code (from harvest date)</small><b id="pr-l-lot-${s.id}">—</b><div class="how" id="pr-l-how-${s.id}"></div></div>` : '') +
          `<button type="button" class="pr-btn ${s.repeat ? 'o' : ''}" onclick="app.prodLogSubmit('${s.id}')">${s.repeat ? `💾 Save ${st.turn && st.turn.rows.length > 1 ? st.turn.rows.length + ' turnings' : 'turning'} (batch stays open)` : s.harvest ? 'Harvest &amp; close batch' : `Submit step ${i + 1} (batch stays open)`}</button>`;
      }
      html += `<div class="pr-stage ${state}"><h4>${multi ? `Step ${i + 1} · ` : ''}${e(s.title)}${s.repeat ? ' <small>(repeat until harvest)</small>' : ''}<span>${state === 'done' ? 'Saved' : state === 'now' ? 'Fill now' : 'Later'}</span></h4>${inner}</div>`;
    });

    const done = batches.filter((b) => b.status !== 'Open').slice(-8).reverse();
    return `<div class="pr-filt wrap">${chips}</div>
      <div class="pr-grid2"><div class="pr-card">${this.prodHead(form.icon, form.name, multi ? `Production log · code ${form.code} · stays open until harvest` : `Production log · code ${form.code} · one form`, auth.isAdmin() ? 'Administrator' : 'Prod. Supervisor')}
        <div class="pr-body">
          ${multi ? `<div class="pr-cont"><b>Batch:</b><select onchange="app.prodLogBatch(this.value)"><option value="new">＋ Start new batch</option>${open.map((b) => `<option value="${e(b.batchId)}" ${b.batchId === st.logBatch ? 'selected' : ''}>Continue ${e(b.batch)} · started ${e(this.prodShort(b.values.date))}${b.checks && b.checks.length ? ` · ${b.checks.length} check(s)` : ''}</option>`).join('')}</select></div>` : ''}
          ${html}
        </div></div>
        <div class="pr-card">${this.prodHead('🏷️', 'Recent ' + form.code + ' lots', 'Harvested batches')}
          <div class="pr-body pr-mv big">${done.map((b) => `<div><span>${e(this.prodShort(b.values.harvestDate))}</span><span><code class="cd">${e(b.lotCode)}</code><br><small class="pr-cap">Batch ${e(b.batch)}</small></span><span class="in">+${this.prodFmt(b.values.harvestQty)}</span></div>`).join('') || '<p class="pr-cap">No harvested batches yet.</p>'}
          </div>${open.length ? `<div class="pr-body" style="padding-top:0"><div class="pr-sub" style="margin-top:0">Open batches</div><div class="pr-mv big">${open.map((b) => `<div><span>${e(this.prodShort(b.values.date))}</span><span><b>${e(b.batch)}</b><br><small class="pr-cap">${e(b.startedBy)}</small></span><button type="button" class="pr-btn o sm" onclick="app.prodLogBatch('${e(b.batchId)}')">Continue</button></div>`).join('')}</div></div>` : ''}</div></div>`;
  },

  prodLogPick(k) { const st = this.prodState(); st.logForm = k; st.logBatch = 'new'; this.prodRender(); },
  prodLogBatch(v) { this.prodState().logBatch = v; this.prodRender(); },

  prodLogBatchNo() {
    const st = this.prodState();
    const form = st.data.forms[st.logForm];
    const cur = (st.data.batches || []).find((b) => b.batchId === st.logBatch);
    if (cur) return cur.batch;
    const inp = document.getElementById(`pr-l-${form.stages[0].id}-batchNumber`);
    return this.prodBatch(inp ? inp.value : '');
  },

  prodLogUpdate() {
    const st = this.prodState();
    if (!st.data || !st.data.forms) return;
    const form = st.data.forms[st.logForm];
    if (!form) return;
    const batch = this.prodLogBatchNo();
    form.stages.filter((s) => s.harvest).forEach((s) => {
      const lotEl = document.getElementById(`pr-l-lot-${s.id}`);
      if (!lotEl) return;
      const hd = (document.getElementById(`pr-l-${s.id}-harvestDate`) || {}).value || '';
      const lot = batch && hd ? form.code + this.prodDmY(hd) + '-' + batch : '';
      const dup = lot && this.prodLots().some((l) => l.lotCode === lot);
      lotEl.textContent = lot || '—';
      document.getElementById(`pr-l-how-${s.id}`).textContent = dup ? 'This lot code already exists.' : `${form.code} (dictionary) + ${hd ? this.prodDmY(hd) : 'harvest date'} + ${batch || 'batch no.'}`;
    });
  },

  /* ---- turning checks: several at once, ➕ adds another (v5.0.2) ---- */
  prodTurnRowsHtml(s, cur) {
    const st = this.prodState();
    const e = (v) => this.esc(v);
    if (!st.turn || st.turn.key !== cur.batchId) st.turn = { key: cur.batchId, rows: [{}] };
    const base = (cur.checks || []).length;
    return st.turn.rows.map((r, i) => `<div class="pr-turn"><div class="pr-turn-h"><b>🔄 Turning #${base + i + 1}</b>${st.turn.rows.length > 1 ? `<button type="button" class="pr-x" title="Remove this turning" onclick="app.prodTurnDel(${i})">✕ Remove</button>` : ''}</div>
      <div class="pr-fields">${s.fields.map((f) => {
        let v = r[f.k];
        if (v === undefined && f.k === 'dateOfTurning') v = this.prodToday();
        if (v === undefined && f.k === 'countOfTurn') v = base + i + 1;
        return this.prodField(f, `pr-t-${i}-${f.k}`, v);
      }).join('')}</div></div>`).join('') +
      `<button type="button" class="pr-btn o sm pr-add" onclick="app.prodTurnAdd()" title="Add another turning">➕ Add another turning</button>`;
  },
  prodTurnRead() {
    const st = this.prodState();
    const s = st.data.forms[st.logForm].stages.find((x) => x.repeat);
    if (!st.turn || !s) return;
    st.turn.rows = st.turn.rows.map((r, i) => {
      const o = {};
      s.fields.forEach((f) => { const el = document.getElementById(`pr-t-${i}-${f.k}`); if (el) o[f.k] = el.value; });
      return o;
    });
  },
  prodTurnAdd() {
    this.prodTurnRead();
    const rows = this.prodState().turn.rows;
    const last = rows[rows.length - 1] || {};
    rows.push(last.dateOfTurning ? { dateOfTurning: last.dateOfTurning } : {});
    this.prodRender();
    const n = document.querySelectorAll('.pr-turn');
    if (n.length) n[n.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
  },
  prodTurnDel(i) { this.prodTurnRead(); this.prodState().turn.rows.splice(i, 1); this.prodRender(); },

  async prodTurnSubmit(form, stage) {
    const st = this.prodState();
    this.prodTurnRead();
    const batch = this.prodLogBatchNo();
    const items = [];
    for (let i = 0; i < st.turn.rows.length; i++) {
      const r = st.turn.rows[i], values = { batchNumber: batch };
      for (const f of stage.fields) {
        const v = String(r[f.k] || '').trim();
        const el = document.getElementById(`pr-t-${i}-${f.k}`);
        if (f.req && !v) { this.showToast(`Turning #${i + 1}: ${f.l} is required.`, 'warning'); if (el) el.focus(); return; }
        if (f.t === 'num' && v && !(parseFloat(v) >= 0)) { this.showToast(`Turning #${i + 1}: ${f.l} must be a number.`, 'warning'); if (el) el.focus(); return; }
        if (v) values[f.k] = f.t === 'num' ? parseFloat(v) : v;
      }
      items.push({ entry: { entryId: this.prodNewId('L'), kind: 'log', form: st.logForm, stage: stage.id, values }, label: `${form.code} ${batch} · turning ${values.dateOfTurning}` });
    }
    let queued = !navigator.onLine;
    if (!queued) {
      try {
        const res = await syncService.apiCall('PROD_SUBMIT', { entries: items.map((x) => x.entry) });
        const bad = res.results.filter((r) => !r.ok);
        const okIds = new Set(res.results.filter((r) => r.ok).map((r) => r.entryId));
        st.turn.rows = st.turn.rows.filter((r, i) => !okIds.has(items[i].entry.entryId));
        if (!st.turn.rows.length) st.turn.rows = [{}];
        if (bad.length) this.showToast(bad[0].error, 'error');
        if (okIds.size) this.showToast(`${okIds.size} turning${okIds.size > 1 ? 's' : ''} saved. Batch ${batch} stays open.`, 'success');
        await this.prodLoad(true);
        this.prodRender();
        return;
      } catch (err) {
        if (err.code !== 'NETWORK' && err.code !== 'OFFLINE') { this.showToast(err.message, 'error'); return; }
        queued = true;
      }
    }
    st.queue = (await db.getSetting('prod:queue', null)) || [];
    items.forEach((x) => st.queue.push({ ...x, savedAt: new Date().toISOString() }));
    await this.prodSaveQueue();
    st.turn.rows = [{}];
    this.showToast(`${items.length} turning${items.length > 1 ? 's' : ''} saved on this phone. Sent at the next sync.`, 'warning');
    this.prodRender();
  },

  async prodLogSubmit(stageId) {
    const st = this.prodState();
    const form = st.data.forms[st.logForm];
    const stage = form.stages.find((s) => s.id === stageId);
    if (stage.repeat) return this.prodTurnSubmit(form, stage);
    const values = {};
    for (const f of stage.fields) {
      const el = document.getElementById(`pr-l-${stage.id}-${f.k}`);
      const v = el ? el.value.trim() : '';
      if (f.req && !v) { this.showToast(`${f.l} is required.`, 'warning'); if (el) el.focus(); return; }
      if (f.t === 'num' && v && !(parseFloat(v) >= 0)) { this.showToast(`${f.l} must be a number.`, 'warning'); if (el) el.focus(); return; }
      if (v) values[f.k] = f.t === 'num' ? parseFloat(v) : v;
    }
    values.batchNumber = this.prodLogBatchNo();
    if (!values.batchNumber) { this.showToast('Batch number is required.', 'warning'); return; }
    if (stage.harvest && !(values.harvestQty > 0)) { this.showToast('Enter the harvested quantity.', 'warning'); return; }
    if (stage.harvest && !confirm(`Harvest and close ${form.code} batch ${values.batchNumber}?\nLot code: ${form.code}${this.prodDmY(values.harvestDate)}-${values.batchNumber}`)) return;
    const entry = { entryId: this.prodNewId('L'), kind: 'log', form: st.logForm, stage: stage.id, values };
    const r = await this.prodSubmit(entry, `${form.code} ${values.batchNumber} · ${stage.title}`);
    if (!r) return;
    if (!r.queued) {
      await this.prodLoad(true);
      const b = (st.data.batches || []).find((x) => x.form === st.logForm && x.batch === (r.batch || values.batchNumber) && x.status === 'Open');
      st.logBatch = b ? b.batchId : 'new';
    }
    this.prodRender();
  },

  /* ---------------- codes & lists ---------------- */

  prodCodesHtml() {
    const st = this.prodState();
    const e = (v) => this.esc(v);
    const kinds = st.data.kinds || ['Raw material', 'Product', 'Packaging'];
    const codes = this.prodCodes(true).slice().sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.code.localeCompare(b.code));
    const ed = st.codeEdit ? codes.find((c) => c.code === st.codeEdit) : null;
    const lists = st.data.lists || {};
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('📘', 'Code Dictionary', 'Receiving and production logs look their lot code up here', codes.length + ' codes')}
      <div class="pr-body">
        <div class="pr-scroll tall"><table class="pr-inv"><thead><tr><th>Code</th><th>Description</th><th>Kind</th><th>Unit</th><th class="num">Min</th><th></th></tr></thead><tbody>
          ${codes.map((c) => `<tr class="${ed && ed.code === c.code ? 'sel' : ''}"><td><code class="cd">${e(c.code)}</code></td><td>${e(c.description)}</td><td><span class="pr-pill">${e(c.kind)}</span></td><td>${e(c.unit)}</td><td class="num">${c.minStock || ''}</td>
            <td style="white-space:nowrap"><button type="button" class="pr-x ed" title="Edit" onclick="app.prodCodeEdit('${e(c.code)}')">✏️</button><button type="button" class="pr-x" title="Remove" onclick="app.prodCodeDelete('${e(c.code)}')">✕</button></td></tr>`).join('')}
        </tbody></table></div>
        <form class="pr-fields" style="margin-top:12px" onsubmit="event.preventDefault(); app.prodCodeSave();">
          <div class="full pr-sub" style="margin:0">${ed ? `Edit ${e(ed.code)}` : 'Add a code'}</div>
          <label>Code<input id="pr-c-code" maxlength="8" value="${e(ed ? ed.code : '')}" ${ed ? 'readonly' : ''} placeholder="e.g. FFJ" style="text-transform:uppercase"></label>
          <label>Kind<select id="pr-c-kind">${this.prodOpts(kinds, ed ? ed.kind : 'Raw material')}</select></label>
          <label class="full">Description<input id="pr-c-desc" maxlength="80" value="${e(ed ? ed.description : '')}" placeholder="e.g. Fermented Fruit Juice"></label>
          <label>Unit<select id="pr-c-unit">${this.prodOpts([...new Set([...(ed && ed.unit ? [ed.unit] : []), ...this.prodList('Unit')])], ed ? ed.unit : '')}</select></label>
          <label>Minimum stock<input id="pr-c-min" inputmode="decimal" value="${ed && ed.minStock ? ed.minStock : ''}" placeholder="0"></label>
          <div class="full pr-row"><button class="pr-btn" type="submit">${ed ? 'Save changes' : '+ Add code'}</button>${ed ? '<button type="button" class="pr-btn o" onclick="app.prodCodeEdit(null)">Cancel</button>' : ''}</div>
        </form>
        <p class="pr-cap">Lot code = code + date (DDMMYYYY) + “-” + batch, e.g. BOF01122026-B036 (1 Dec 2026). Removing a code keeps its lots in the inventory.</p>
      </div></div>
      <div class="pr-card">${this.prodHead('📋', 'Dropdown lists', 'One choice per line')}
        <div class="pr-body">${PROD_LIST_NAMES.map((n) => `<details class="pr-lot" ${n === st.listOpen ? 'open' : ''}><summary><b>${e(n)}</b><span class="pr-cap">${e(PROD_LIST_HELP[n] || '')}</span><span class="bl">${(lists[n] || []).length}</span></summary>
          <div class="pr-lb"><textarea id="pr-list-${e(n.replace(/\s/g, '_'))}" rows="5">${e((lists[n] || []).join('\n'))}</textarea>
          <button type="button" class="pr-btn sm" onclick="app.prodListSave('${e(n)}')">Save ${e(n)}</button></div></details>`).join('')}</div></div></div>`;
  },

  prodCodeEdit(code) { this.prodState().codeEdit = code; this.prodRender(); },
  async prodCodeSave() {
    const st = this.prodState();
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const code = { code: v('pr-c-code').trim().toUpperCase(), description: v('pr-c-desc').trim(), kind: v('pr-c-kind'), unit: v('pr-c-unit'), minStock: v('pr-c-min').trim(), isNew: !st.codeEdit };
    if (!/^[A-Z0-9]{2,8}$/.test(code.code)) { this.showToast('Code must be 2–8 letters or numbers.', 'warning'); return; }
    if (!code.description) { this.showToast('Add a description.', 'warning'); return; }
    try {
      const res = await syncService.apiCall('PROD_SAVE_CODE', { code });
      this.showToast(res.message, 'success');
      st.codeEdit = null;
      await this.prodLoad(true);
      this.prodRender();
    } catch (err) { this.showToast(err.message, 'error'); }
  },
  async prodCodeDelete(code) {
    if (!confirm(`Remove ${code} from the Code Dictionary?\nIts lots stay in the inventory.`)) return;
    try {
      const res = await syncService.apiCall('PROD_DELETE_CODE', { code });
      this.showToast(res.message, 'success');
      await this.prodLoad(true);
      this.prodRender();
    } catch (err) { this.showToast(err.message, 'error'); }
  },
  async prodListSave(name) {
    const ta = document.getElementById('pr-list-' + name.replace(/\s/g, '_'));
    const values = ta.value.split('\n').map((s) => s.trim()).filter(Boolean);
    try {
      const res = await syncService.apiCall('PROD_SAVE_LIST', { list: name, values });
      this.showToast(res.message, 'success');
      this.prodState().listOpen = name;
      await this.prodLoad(true);
      this.prodRender();
    } catch (err) { this.showToast(err.message, 'error'); }
  },

  /* ---------------- navigation ---------------- */

  prodNavHtml(bottom) {
    const v = String(this.currentView || '');
    const tab = v.startsWith('production') ? (v.split(':')[1] || 'inv') : '';
    if (bottom) {
      return PROD_TABS.map(([k, ic, l]) => `<div class="bottom-nav-item ${tab === k ? 'active' : ''}" onclick="app.navigateTo('production:${k}')"><span style="font-size:18px;line-height:20px;">${ic}</span><span>${this.esc(l.split(' ')[0])}</span></div>`).join('');
    }
    return `<div class="nav-section-title">Production &amp; Services</div>` + PROD_TABS.map(([k, ic, l]) =>
      `<div class="nav-link ${tab === k ? 'active' : ''}" onclick="app.navigateTo('production:${k}')"><span style="width:18px;text-align:center;">${ic}</span><span>${this.esc(l)}</span></div>`).join('');
  }
});

/* ===== hooks ===== */
(function () {
  const origNav = FarmOpsApp.prototype.renderNavLinks;
  FarmOpsApp.prototype.renderNavLinks = function (...args) {
    const res = origNav.apply(this, args);
    try {
      const side = document.getElementById('sidebar-nav-links');
      if (!side) return res;
      if (auth.isProduction()) {
        // Production Supervisor: only Production & Services + profile / settings / sync
        const keep = [...side.querySelectorAll('.nav-link')].filter((n) => /'(sync|settings|profile)'/.test(n.getAttribute('onclick') || ''));
        side.innerHTML = this.prodNavHtml(false) + '<div class="nav-section-title">System</div>';
        keep.forEach((n) => side.appendChild(n));
        const bottom = document.getElementById('bottom-nav-links');
        if (bottom) bottom.innerHTML = this.prodNavHtml(true);
      } else if (auth.isAdmin()) {
        const titles = [...side.querySelectorAll('.nav-section-title')];
        const at = titles.find((t) => /KPI/.test(t.textContent)) || titles.find((t) => /System/.test(t.textContent));
        if (at) at.insertAdjacentHTML('beforebegin', this.prodNavHtml(false));
      }
    } catch (err) { console.warn('[Production] nav', err); }
    return res;
  };

  const origGo = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (viewName, ...rest) {
    let v = String(viewName || '');
    if (auth.isProduction() && !v.startsWith('production') && !['profile', 'settings', 'sync'].includes(v)) v = 'production:inv';
    if (!v.startsWith('production')) return origGo.call(this, viewName, ...rest);
    if (!this.prodAllowed()) {
      this.showToast('Production & Services is only for Administrators and Production Supervisors.', 'warning');
      return origGo.call(this, 'dashboard');
    }
    const tab = v.split(':')[1] || this.prodState().tab || 'inv';
    this.currentView = 'production:' + tab;
    this.closeSidebar();
    this.renderNavLinks();
    const titleEl = document.getElementById('page-title-text');
    if (titleEl) titleEl.textContent = 'Production & Services · ' + ((PROD_TABS.find((t) => t[0] === tab) || [])[2] || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await this.renderProductionView(document.getElementById('view-content-root'), tab);
  };

  const origSync = syncService.syncPendingRecords.bind(syncService);
  syncService.syncPendingRecords = async function () {
    const res = await origSync();
    if (typeof app !== 'undefined' && app.prodAllowed && app.prodAllowed()) {
      app.prodFlush().then((n) => { if (n && String(app.currentView).startsWith('production')) app.prodLoad(true).then(() => app.prodRender()); }).catch(() => {});
    }
    return res;
  };

  window.addEventListener('online', () => setTimeout(() => {
    if (typeof app === 'undefined' || !app.prodAllowed || !app.prodAllowed()) return;
    app.prodFlush().then(() => { if (String(app.currentView).startsWith('production')) app.prodLoad(true).then(() => app.prodRender()); });
  }, 2000));

  /* Moss · Mustard · Eggshell */
  const css = `
  .prod-root { --pm:#576238; --pm2:#6b7744; --pmu:#FFD95E; --pe:#F0EADC; --pink:#2a2e1a; --pmut:#66654f; --pcard:#fbf8f0; --pedge:#dcd3bd; --ptint:#e3dfc6; --pred:#b0372b; --ptx:#576238;
    color: var(--pink); background: var(--pe); margin: -4px; padding: 12px; border-radius: 18px; }
  html[data-mode="dark"] .prod-root { --pe:#1b1d13; --pink:#F0EADC; --pmut:#bdb8a2; --pcard:#25291a; --pedge:#3b412a; --ptint:#323823; --pred:#ff8a7a; --ptx:#c3cd8c; }
  .prod-root * { box-sizing: border-box; min-width: 0; }
  .prod-root .pr-loading { padding: 40px; text-align: center; color: var(--pmut); }
  .prod-root .pr-tabs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; margin-bottom: 12px; }
  .prod-root .pr-tabs button { flex: 0 0 auto; border: 1px solid var(--pedge); background: var(--pcard); color: var(--pink); border-radius: 999px; padding: 8px 14px; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; min-height: 40px; }
  .prod-root .pr-tabs button.on { background: var(--pm); color: var(--pe); border-color: var(--pm); box-shadow: inset 0 -3px 0 var(--pmu); }
  .prod-root .pr-card { background: var(--pcard); border: 1px solid var(--pedge); border-radius: 18px; overflow: hidden; margin-bottom: 14px; }
  .prod-root .pr-pad { padding: 16px; }
  .prod-root .pr-head { background: var(--pm); color: var(--pe); padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; gap: 8px; border-bottom: 4px solid var(--pmu); }
  .prod-root .pr-head b { font-size: 16px; display: block; } .prod-root .pr-head small { font-size: 12px; opacity: .85; }
  .prod-root .pr-badge { background: var(--pmu); color: #2a2e1a; border-radius: 999px; padding: 2px 10px; font-size: 12px; font-weight: 700; white-space: nowrap; }
  .prod-root .pr-body { padding: 14px 16px 16px; }
  .prod-root .pr-cap { font-size: 12.5px; color: var(--pmut); margin: 6px 0; }
  .prod-root .pr-foot { text-align: right; }
  .prod-root .pr-sub { font-weight: 700; margin: 16px 0 6px; font-size: 15px; }
  .prod-root .pr-grid2 { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 14px; align-items: start; }
  @media (max-width: 900px) { .prod-root .pr-grid2 { grid-template-columns: minmax(0, 1fr); } }
  .prod-root .pr-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
  .prod-root .pr-fields .full { grid-column: 1 / -1; }
  @media (max-width: 460px) { .prod-root .pr-fields { grid-template-columns: minmax(0, 1fr); } }
  .prod-root label { display: block; font-size: 13px; font-weight: 600; margin: 8px 0 0; }
  .prod-root label em { font-style: normal; font-weight: 400; color: var(--pmut); }
  .prod-root input, .prod-root select, .prod-root textarea { display: block; width: 100%; margin-top: 4px; font: inherit; font-size: 16px; padding: 9px 10px; border: 1px solid var(--pedge); border-radius: 10px; background: var(--pe); color: var(--pink); }
  .prod-root input:focus, .prod-root select:focus, .prod-root textarea:focus { outline: 2px solid var(--pmu); border-color: var(--pm); }
  .prod-root input[readonly] { opacity: .7; }
  .prod-root .pr-pair { display: flex; gap: 6px; }
  .prod-root .pr-btn { border: 0; border-radius: 10px; padding: 10px 16px; font: inherit; font-weight: 700; font-size: 15px; background: var(--pm); color: var(--pe); cursor: pointer; min-height: 44px; margin-top: 12px; }
  .prod-root .pr-btn:hover { background: var(--pm2); }
  .prod-root .pr-btn.o { background: transparent; color: var(--ptx); border: 1px solid var(--ptx); }
  .prod-root .pr-btn.sm { min-height: 36px; padding: 6px 12px; font-size: 13.5px; margin-top: 8px; }
  .prod-root .pr-btn:disabled { opacity: .45; cursor: not-allowed; }
  .prod-root .pr-row { display: flex; gap: 8px; flex-wrap: wrap; }
  .prod-root .pr-lot-box { margin-top: 14px; border: 2px dashed var(--pmu); border-radius: 14px; padding: 10px 12px; background: color-mix(in srgb, var(--pmu) 14%, var(--pcard)); }
  .prod-root .pr-lot-box small { display: block; font-size: 12px; color: var(--pmut); }
  .prod-root .pr-lot-box b { font: 700 clamp(18px, 2.4vw, 22px) ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
  .prod-root .pr-lot-box .how { font-size: 12px; color: var(--pmut); }
  .prod-root code.cd, .prod-root .pr-lot summary code { font: 700 12.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--ptx); background: none; padding: 0; overflow-wrap: anywhere; }
  .prod-root .pr-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(8.5em, 1fr)); gap: 10px; }
  .prod-root .pr-tiles .t { border: 1px solid var(--pedge); border-radius: 14px; padding: 10px 12px; background: var(--pe); }
  .prod-root .pr-tiles b { display: block; font-size: 28px; line-height: 1.1; font-weight: 800; } .prod-root .pr-tiles small { color: var(--pmut); font-size: 12.5px; }
  .prod-root .pr-tiles .warn b { color: #9a7400; } html[data-mode="dark"] .prod-root .pr-tiles .warn b { color: var(--pmu); } .prod-root .pr-tiles .bad b { color: var(--pred); }
  .prod-root .pr-filt { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 8px; align-items: center; }
  .prod-root .pr-filt.wrap { margin-top: 0; }
  .prod-root .sm-only { display: none; }
  @media (max-width: 600px) { .prod-root .lc, .prod-root .hm { display: none; } .prod-root .sm-only { display: block; margin: 0; } .prod-root .pr-inv { font-size: 13px; } .prod-root .pr-inv td, .prod-root .pr-inv th { padding: 7px 3px; } .prod-root .pr-min { width: 52px; } .prod-root tr.det > td { padding-left: 4px; } .prod-root .pr-lb { padding-left: 10px; } }
  @media (max-width: 600px) { .prod-root .pr-filt.wrap { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; } .prod-root .pr-filt.wrap .pr-chip { flex: 0 0 auto; } .prod-root .pr-badge { display: none; } .prod-root { margin: -8px; padding: 8px; } }
  .prod-root .pr-filt select, .prod-root .pr-filt input { width: auto; flex: 1 1 150px; margin: 0; padding: 7px 10px; }
  .prod-root .pr-chip { border: 1px solid var(--pedge); background: var(--pcard); color: var(--pink); border-radius: 999px; padding: 6px 12px; font: inherit; font-size: 13.5px; cursor: pointer; min-height: 36px; }
  .prod-root .pr-chip.on { background: var(--pm); color: var(--pmu); border-color: var(--pm); font-weight: 700; }
  .prod-root .pr-n { background: var(--pmu); color: #2a2e1a; border-radius: 999px; padding: 0 6px; font-size: 11px; font-weight: 800; }
  .prod-root .pr-scroll { overflow-x: auto; } .prod-root .pr-scroll.tall { max-height: 460px; overflow-y: auto; }
  .prod-root table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  .prod-root th { text-align: left; color: var(--pmut); font-weight: 600; border-bottom: 1px solid var(--pedge); padding: 7px 6px; background: none; }
  .prod-root td { border-bottom: 1px solid var(--pedge); padding: 7px 6px; vertical-align: middle; background: none; color: inherit; }
  .prod-root .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .prod-root .pr-inv tr.it { cursor: pointer; } .prod-root .pr-inv tr.it:hover td, .prod-root tr.sel td { background: var(--ptint); }
  .prod-root tr.det > td { background: color-mix(in srgb, var(--ptint) 55%, var(--pcard)); padding: 4px 8px 10px 22px; }
  .prod-root .chev { display: inline-block; width: 16px; color: var(--pmut); transition: transform .15s; } .prod-root .sel .chev { transform: rotate(90deg); color: var(--ptx); }
  .prod-root .bar { height: 8px; border-radius: 4px; background: var(--ptint); position: relative; min-width: 70px; margin-top: 4px; }
  .prod-root .bar i { position: absolute; inset: 0 auto 0 0; border-radius: 4px; background: var(--pm); } html[data-mode="dark"] .prod-root .bar i { background: var(--ptx); }
  .prod-root .bar em { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--pink); opacity: .5; }
  .prod-root .bar.low i { background: #e6b800; } .prod-root .bar.out i { background: var(--pred); }
  .prod-root .pr-pill { font-size: 12px; padding: 2px 8px; border-radius: 999px; white-space: nowrap; background: var(--ptint); color: var(--ptx); }
  .prod-root .pr-pill.low { background: var(--pmu); color: #4a3a00; }
  .prod-root .pr-pill.out, .prod-root .pr-pill.exp { background: color-mix(in srgb, var(--pred) 18%, var(--pcard)); color: var(--pred); }
  .prod-root .pr-min { width: 70px; margin: 0 0 0 auto; padding: 4px 6px; font-size: 14px; text-align: right; }
  .prod-root .pr-lsum { font-size: 13px; color: var(--pmut); margin: 6px 0; } .prod-root .pr-lsum b { color: var(--pink); }
  .prod-root .pr-lot { border: 1px solid var(--pedge); border-radius: 12px; background: var(--pcard); margin: 6px 0; }
  .prod-root .pr-lot summary { list-style: none; cursor: pointer; display: grid; grid-template-columns: 18px minmax(0, 1.6fr) minmax(0, 1fr) auto; gap: 4px 10px; align-items: center; padding: 8px 10px; font-size: 13px; }
  .prod-root .pr-lot summary::-webkit-details-marker { display: none; }
  .prod-root .pr-lot summary::before { content: '▸'; color: var(--pmut); } .prod-root .pr-lot[open] summary::before { content: '▾'; color: var(--ptx); }
  .prod-root .pr-lot .bl { text-align: right; white-space: nowrap; } .prod-root .pr-lot .bl b { font-size: 15px; }
  .prod-root .pr-lot .meta { grid-column: 2 / -1; color: var(--pmut); display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; }
  .prod-root .pr-lot.zero { opacity: .6; }
  .prod-root .pr-lb { padding: 0 10px 10px 32px; }
  .prod-root .pr-lb .ln { height: 6px; border-radius: 3px; background: color-mix(in srgb, var(--pred) 30%, var(--pcard)); overflow: hidden; margin: 4px 0 8px; }
  .prod-root .pr-lb .ln i { display: block; height: 100%; background: var(--pm); }
  .prod-root .pr-lb table td { padding: 4px; }
  .prod-root .pr-mv > div { display: grid; grid-template-columns: 70px minmax(0, 1fr) auto; gap: 8px; font-size: 13px; border-top: 1px solid var(--pedge); padding: 6px 0; align-items: center; }
  .prod-root .pr-mv .in { color: var(--ptx); font-weight: 700; white-space: nowrap; } .prod-root .pr-mv .out { color: var(--pred); font-weight: 700; white-space: nowrap; }
  .prod-root .pr-mv .pr-btn { margin: 0; }
  .prod-root .pr-found { font-size: 13px; margin-top: 6px; padding: 8px 10px; border-radius: 10px; background: var(--ptint); font-weight: 500; }
  .prod-root .pr-found.bad { background: color-mix(in srgb, var(--pred) 15%, var(--pcard)); color: var(--pred); }
  .prod-root .pr-cont { display: flex; gap: 8px; align-items: center; background: var(--ptint); border-radius: 12px; padding: 8px 10px; flex-wrap: wrap; }
  .prod-root .pr-cont select { flex: 1 1 200px; width: auto; margin: 0; }
  .prod-root .pr-stage { border: 1px solid var(--pedge); border-radius: 14px; padding: 4px 12px 12px; margin-top: 12px; }
  .prod-root .pr-stage h4 { margin: 8px 0 0; font-size: 15px; display: flex; justify-content: space-between; gap: 8px; align-items: center; }
  .prod-root .pr-stage h4 small { font-weight: 400; color: var(--pmut); margin-right: auto; margin-left: 4px; }
  .prod-root .pr-stage h4 > span { font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: var(--ptint); color: var(--pmut); white-space: nowrap; }
  .prod-root .pr-stage.now { border: 2px solid var(--pm); } .prod-root .pr-stage.now h4 > span { background: var(--pm); color: var(--pmu); }
  .prod-root .pr-stage.later { opacity: .55; } .prod-root .pr-stage.done { background: var(--pe); }
  .prod-root .pr-saved { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 8px; font-size: 13.5px; }
  .prod-root .pr-saved small { display: block; font-size: 11.5px; color: var(--pmut); }
  .prod-root .pr-pending { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; background: color-mix(in srgb, var(--pmu) 30%, var(--pcard)); border: 1px solid var(--pmu); border-radius: 14px; padding: 10px 14px; margin-bottom: 12px; font-size: 13.5px; }
  .prod-root .pr-pending.bad { border-color: var(--pred); }
  .prod-root .pr-pq { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 2px; }
  .prod-root .pr-err { color: var(--pred); font-weight: 600; }
  .prod-root .pr-x { background: none; border: 0; color: var(--pred); cursor: pointer; font-size: 15px; padding: 4px 6px; font-weight: 600; }
  .prod-root .pr-x.ed { color: var(--ptx); }
  .prod-root textarea { resize: vertical; font-size: 15px; }
  .prod-root .pr-turn { border: 1px dashed var(--pedge); border-left: 4px solid var(--pmu); border-radius: 12px; padding: 6px 10px 10px; margin-top: 10px; background: var(--pcard); }
  .prod-root .pr-turn-h { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .prod-root .pr-add { display: block; width: 100%; border-style: dashed; }
  `;
  const st = document.createElement('style');
  st.id = 'prod-style';
  st.textContent = css;
  document.head.appendChild(st);
})();
