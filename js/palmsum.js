/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Palm Category Summary (v4.7.0; v5.6.0 🔄 Reset census for the Administrator)
 *
 *  Land owner on the left • palm categories across the top • Overall Total on the right.
 *  - Source: Palm Category Activity reports (census) on this device (downloaded with Sync).
 *  - Latest census per parcel / Farm & Block (and per palm range, when the census covers part of a block),
 *    so a block counted twice is not doubled.
 *  - Problem Palms: own column, NOT added to the Overall Total.
 *  - Registered = Palm Count from Land Owner Enrollment (only parcels that have a census).
 *  - Admin: everything • Farm Officer / Supervisor / Field: own Farm & Blocks.
 *
 * Load AFTER app.js in index.html:  <script src="js/palmsum.js"></script>
 */

const PS_CATS = [
  { key: 'seedlingStage', label: 'Seedling', color: '#a3e635' },
  { key: 'juvenileStage', label: 'Juvenile', color: '#4ade80' },
  { key: 'preTrunkReproductiveStage', label: 'Semi Juvenile', color: '#22c55e' },
  { key: 'preTrunkFruitingStage', label: 'Semi Mature', color: '#16a34a' },
  { key: 'matureStage', label: 'Mature', color: '#15803d' },
  { key: 'fruitingStage', label: 'Fruiting', color: '#ca8a04' }
];

Object.assign(FarmOpsApp.prototype, {

  psStyle() {
    if (document.getElementById('ps-style')) return;
    document.head.insertAdjacentHTML('beforeend', `<style id="ps-style">
      .ps-tw { overflow:auto; max-height:70vh; padding:0; }
      .ps-reset { border:1px solid #b0372b; color:#b0372b; background:transparent; border-radius:8px; padding:2px 8px; font:inherit; font-size:11.5px; font-weight:700; cursor:pointer; margin-left:6px; white-space:nowrap; }
      html[data-mode="dark"] .ps-reset { border-color:#ff8a7a; color:#ff8a7a; }
      .ps-restore { border:1px solid currentColor; background:transparent; color:inherit; border-radius:8px; padding:1px 8px; font:inherit; font-size:11.5px; font-weight:700; cursor:pointer; margin-left:6px; }
      .ps-hist { border:1px dashed var(--border-color, #d6cfa8); border-radius:10px; padding:6px 9px; margin-top:6px; font-size:12px; white-space:normal; max-width:520px; font-weight:400; }
      .ps-card-blocks > div { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:6px; border-top:1px dashed var(--border-color, #ddd); padding:6px 0; font-size:13px; }
      .ps-card-blocks .ps-hist { flex-basis:100%; }
      .ps-opt { display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; } .ps-opt label { flex:1 1 13em; display:flex; gap:8px; align-items:flex-start; border:1px solid var(--pedge, #ddd); border-radius:12px; padding:8px 10px; font-weight:600; font-size:14px; cursor:pointer; margin:0; }
      .ps-opt label:has(input:checked) { border-color:var(--pm, #1E3B2F); box-shadow:inset 0 0 0 1px var(--pm, #1E3B2F); } .ps-opt input { width:auto; margin:3px 0 0; } .ps-opt small { display:block; font-weight:400; opacity:.75; }
      .ps-rl td { white-space:nowrap; } .ps-rl input { width:auto; margin:0; }
      .ps-ba { display:grid; grid-template-columns:1fr auto 1fr; gap:8px; align-items:center; margin-top:10px; text-align:center; } .ps-ba div { background:var(--ptint, #eee); border-radius:12px; padding:8px; } .ps-ba b { display:block; font-size:20px; } .ps-ba small { opacity:.75; }
      .ps-ok { display:flex; gap:8px; align-items:flex-start; font-weight:600; font-size:13.5px; margin-top:10px; } .ps-ok input { width:auto; margin:3px 0 0; }
      #form-modal-submit-btn.ps-danger { background:#b0372b !important; border-color:#b0372b !important; color:#fff !important; } #form-modal-submit-btn:disabled { opacity:.45; cursor:not-allowed; }
      .ps-table { border-collapse:separate; border-spacing:0; width:100%; font-size:13px; min-width:1060px; }
      .ps-table th, .ps-table td { padding:9px 8px; border-bottom:1px solid var(--border); text-align:right; white-space:nowrap; }
      .ps-table thead th { white-space:normal; line-height:1.25; }
      .ps-table th { background:var(--bg-hover); font-size:11px; text-transform:uppercase; letter-spacing:.03em; color:var(--text-muted); position:sticky; top:0; z-index:2; vertical-align:bottom; }
      .ps-table .ps-name { text-align:left; position:sticky; left:0; background:var(--bg-surface); z-index:1; min-width:200px; border-right:1px solid var(--border); }
      .ps-table th.ps-name { background:var(--bg-hover); z-index:3; }
      .ps-table .ps-total { position:sticky; right:0; z-index:1; font-weight:800; color:var(--palm-primary); border-left:2px solid var(--palm-border);
        background:linear-gradient(var(--palm-subtle), var(--palm-subtle)), var(--bg-surface); }
      .ps-table th.ps-total { z-index:3; }
      .ps-table .ps-prob { color:#b91c1c; font-weight:700; }
      .ps-table .ps-reg { color:var(--text-muted); }
      .ps-table .ps-prod { color:#6b21a8; background:rgba(168, 85, 247, 0.06); }
      html[data-mode="dark"] .ps-table .ps-prod { color:#d8b4fe; background:rgba(168, 85, 247, 0.10); }
      .ps-dot { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:4px; vertical-align:-1px; }
      .ps-zero { color:var(--text-light, #cbd5e1); }
      .ps-sub { font-size:11.5px; color:var(--text-muted); font-weight:500; }
      .ps-lo { cursor:pointer; } .ps-lo:hover td { background-color:var(--bg-hover); }
      .ps-chev { display:inline-block; width:16px; color:var(--text-muted); transition:transform .15s; } .ps-lo.open .ps-chev { transform:rotate(90deg); }
      .ps-row td { font-size:12.5px; } .ps-row td.ps-name { padding-left:34px; }
      .ps-mix { display:flex; height:6px; border-radius:4px; overflow:hidden; margin-top:5px; width:150px; background:var(--bg-hover); }
      .ps-foot td { background:var(--brand-2, #14532d) !important; color:#fff !important; font-weight:800; border:0; }
      .ps-diff { font-size:11.5px; font-weight:700; } .ps-up { color:#b45309; } .ps-dn { color:#1d4ed8; } .ps-eq { color:#16a34a; }
      .ps-cards { display:none; }
      .ps-card { background:var(--bg-surface); border:1px solid var(--border); border-radius:12px; padding:10px 12px; margin-bottom:8px; }
      .ps-card-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-top:8px; font-size:11.5px; }
      .ps-card-grid div { background:var(--bg-hover); border-radius:8px; padding:5px 7px; } .ps-card-grid b { display:block; font-size:13px; }
      @media (max-width: 760px) { .ps-tw { display:none; } .ps-cards { display:block; } }
      html[data-mode="dark"] .ps-up { color:#fcd34d; } html[data-mode="dark"] .ps-dn { color:#93c5fd; } html[data-mode="dark"] .ps-table .ps-prob { color:#fca5a5; }
    </style>`);
  },

  /** Builds land owner → parcel rows from the census reports this user may see. */
  async psCompute() {
    await auth.refreshScope();
    const f = this._ps;
    const blocks = (await db.getAll('farmsAndBlocks')).filter((b) => (b.status || 'Active') !== 'Deactivated');
    const byRec = new Map(blocks.filter((b) => b.recordId).map((b) => [String(b.recordId), b]));
    const byKey = new Map(blocks.map((b) => [AuthService.key(b.landOwnerName, b.parcelNumber, b.farmBlockName), b]));
    const allCensus = auth.filterAuthorizedRecords(await db.getAll('reports'))
      .filter((r) => r.activityType === 'Palm Category Activity' && r.syncStatus !== 'REJECTED');
    // v5.6: reports marked "Replaced" by a Reset census are not counted (kept for history / Restore)
    const reports = allCensus.filter((r) => r.censusStatus !== 'Replaced');
    const replaced = allCensus.filter((r) => r.censusStatus === 'Replaced');
    const stamp = (r) => `${r.date || ''}|${r.timestamp || r.createdTimestamp || r.serverTimestamp || ''}`;
    const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
    const defHours = this.pdDefaultHours ? await this.pdDefaultHours() : 8;
    const shares = this.pdCensusShares ? this.pdCensusShares(allCensus, defHours) : null;   // one day's hours counted once

    const where = (r) => {
      const blk = (r.recordId && byRec.get(String(r.recordId))) || byKey.get(AuthService.key(r.landOwnersName, r.parcelNumber, r.farmBlock)) || null;
      return { blk, rowKey: blk ? 'B:' + blk.blockId : 'R:' + AuthService.key(r.landOwnersName, r.parcelNumber, r.farmBlock) };
    };
    const liveBy = new Map(), repBy = new Map();
    const addTo = (m, k, r) => { if (!m.has(k)) m.set(k, []); m.get(k).push(r); };
    // latest census per row (+ palm range)
    const latest = new Map();
    reports.forEach((r) => {
      const { blk, rowKey } = where(r);
      addTo(liveBy, rowKey, r);
      const k = f.mode === 'latest' ? rowKey + '|' + String(r.palmNumber || '').trim().toLowerCase() : r.reportId;
      const old = latest.get(k);
      if (!old || stamp(r) > stamp(old.r)) latest.set(k, { r, blk, rowKey });
    });

    // rows (parcel / Farm & Block)
    const rows = new Map();
    const mkRow = (r, blk, rowKey) => {
      if (!rows.has(rowKey)) {
        const info = blk ? this.farmBlockInfo(blk) : this.farmBlockInfo({ farmBlockName: r.farmBlock });
        rows.set(rowKey, {
          blk, info, ownerKey: blk ? 'O:' + blk.landOwnerId : 'N:' + String(r.landOwnersName).toLowerCase() + '|' + (r.landOwnerNo || ''),
          ownerName: blk ? blk.landOwnerName : r.landOwnersName, claif: (blk && blk.landOwnerNo) || r.landOwnerNo || '',
          parcel: blk ? blk.parcelNumber : r.parcelNumber, farmBlock: blk ? blk.farmBlockName : r.farmBlock,
          category: blk ? this.entryCategory(blk) : '', registered: blk ? (parseInt(blk.palmCount, 10) || 0) : 0,
          v: Object.fromEntries(PS_CATS.map((c) => [c.key, 0])), problem: 0, last: '', censuses: 0, wh: 0, rowKey
        });
      }
      return rows.get(rowKey);
    };
    latest.forEach(({ r, blk, rowKey }) => {
      const row = mkRow(r, blk, rowKey);
      PS_CATS.forEach((c) => { row.v[c.key] += num(r[c.key]); });
      row.problem += num(r.problemPalms);
      row.wh += shares ? (shares.get(r.reportId) || 0) : (num(r.manpowerCount) || num(r.manpower) || 1) * (num(r.hoursWorked) || defHours);   // this census' share of the day
      row.censuses++;
      if (String(r.date || '') >= row.last) { row.last = String(r.date || ''); row.lastUser = r.userId; }
    });

    // blocks whose census was reset: shown as "No census yet" with the replaced reports
    replaced.forEach((r) => { const { blk, rowKey } = where(r); addTo(repBy, rowKey, r); if (f.mode === 'latest') mkRow(r, blk, rowKey); });
    rows.forEach((row, k) => { row.live = liveBy.get(k) || []; row.replaced = (repBy.get(k) || []).sort((a, b) => String(a.date).localeCompare(String(b.date))); });

    // filters
    const q = (f.q || '').trim().toLowerCase();
    const list = [...rows.values()].filter((row) =>
      (f.farm === 'ALL' || row.info.farmCode === f.farm) && (f.cat === 'ALL' || row.category === f.cat));

    // land owners
    const owners = new Map();
    list.forEach((row) => {
      if (!owners.has(row.ownerKey)) owners.set(row.ownerKey, { key: row.ownerKey, name: row.ownerName, claif: row.claif, rows: [], v: Object.fromEntries(PS_CATS.map((c) => [c.key, 0])), problem: 0, registered: 0, regRows: 0, diff: 0, last: '', wh: 0 });
      const o = owners.get(row.ownerKey);
      o.rows.push(row);
      PS_CATS.forEach((c) => { o.v[c.key] += row.v[c.key]; });
      o.problem += row.problem;
      o.wh += row.wh;
      row.total = PS_CATS.reduce((s, c) => s + row.v[c.key], 0);
      if (row.registered > 0 && row.censuses) { o.registered += row.registered; o.regRows++; o.diff += row.total - row.registered; }
      if (row.last > o.last) o.last = row.last;
    });
    let ownerList = [...owners.values()].filter((o) => !q || `${o.name} ${o.claif}`.toLowerCase().includes(q));
    ownerList.forEach((o) => {
      o.total = PS_CATS.reduce((s, c) => s + o.v[c.key], 0);
      o.rows.sort((a, b) => String(a.parcel).localeCompare(String(b.parcel), undefined, { numeric: true }) || String(a.farmBlock).localeCompare(String(b.farmBlock), undefined, { numeric: true }));
    });
    ownerList.sort((a, b) => (f.sort === 'total' ? b.total - a.total : f.sort === 'problem' ? b.problem - a.problem : 0) ||
      String(a.name).localeCompare(String(b.name)) || String(a.claif).localeCompare(String(b.claif), undefined, { numeric: true }));

    const farms = [...new Map([...rows.values()].map((r) => [r.info.farmCode, r.info.farm])).entries()]
      .sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
    const noPalmCount = ownerList.reduce((s, o) => s + o.rows.filter((r) => !(r.registered > 0)).length, 0);
    const inScope = auth.getAuthorizedBlocks().filter((b) => (b.status || 'Active') !== 'Deactivated');
    const censused = new Set([...rows.values()].filter((r) => r.blk && r.censuses).map((r) => r.blk.blockId));
    const noCensus = inScope.filter((b) => !censused.has(b.blockId)).length;
    // census days (one supervisor, one date) for ✏️ Edit hours
    const days = new Map();
    reports.forEach((r) => {
      const date = String(r.date || '').slice(0, 10);
      const k = r.userId + '|' + date;
      if (!days.has(k)) days.set(k, { userId: r.userId, name: r.employeeName || r.userId, date, forms: 0, palms: 0, hours: 0, when: '', manpower: 0 });
      const d = days.get(k);
      d.forms++;
      d.palms += PS_CATS.reduce((s2, c) => s2 + num(r[c.key]), 0);
      const when = String(r.timestamp || r.createdTimestamp || r.serverTimestamp || '');
      if (num(r.hoursWorked) > 0 && when >= d.when) { d.hours = num(r.hoursWorked); d.when = when; }
      d.manpower = Math.max(d.manpower, num(r.manpowerCount) || num(r.manpower) || 0);
    });
    return { owners: ownerList, farms, noPalmCount, noCensus, reportCount: reports.length, days: [...days.values()], defHours };
  },

  async renderPalmSummaryView(container) {
    if (!this._ps) this._ps = { q: '', mode: 'latest', farm: 'ALL', cat: 'ALL', sort: 'name', showReg: true, open: new Set() };
    this.psStyle();
    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
        <div>
          <h2 style="font-size:20px;font-weight:800;color:var(--text-main);">🌴 Palm Category Summary</h2>
          <p style="font-size:13px;color:var(--text-muted);">Palm census per land owner from Palm Category Activity reports &bull; ${auth.isAdmin() ? 'all Farm &amp; Blocks' : 'your Farm &amp; Blocks only'}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${auth.isAdmin() ? '<button class="btn btn-outline" onclick="app.psEditHours()">✏️ Edit hours</button>' : ''}
          <button class="btn btn-outline" onclick="app.psRefresh()">🔄 Refresh</button>
          <button class="btn btn-primary" onclick="app.psExport()">📊 Export to Excel</button>
        </div>
      </div>
      <div id="ps-stats"></div>
      <div class="filter-toolbar" style="flex-wrap:wrap;">
        <input type="text" class="form-control" placeholder="🔍 Search land owner or CLAIF..." value="${this.esc(this._ps.q)}" oninput="app._ps.q=this.value; app.psRender()" style="flex:1;min-width:200px;" />
        <select class="form-control" id="ps-mode" onchange="app._ps.mode=this.value; app.psRender()">
          <option value="latest">Latest census per parcel / block</option><option value="all">Sum of all census reports</option>
        </select>
        <select class="form-control" id="ps-farm" onchange="app._ps.farm=this.value; app.psRender()"></select>
        <select class="form-control" id="ps-cat" onchange="app._ps.cat=this.value; app.psRender()">
          <option value="ALL">All categories (Priority / Not)</option><option value="Priority">Priority</option><option value="Not Priority">Not Priority</option>
        </select>
        <select class="form-control" id="ps-sort" onchange="app._ps.sort=this.value; app.psRender()">
          <option value="name">Sort: Land owner A–Z</option><option value="total">Sort: Most palms</option><option value="problem">Sort: Most problem palms</option>
        </select>
        <label style="display:flex;align-items:center;gap:6px;font-size:13px;white-space:nowrap;"><input type="checkbox" id="ps-reg" onchange="app._ps.showReg=this.checked; app.psRender()" /> Compare with registered palms</label>
      </div>
      <div id="ps-body"></div>`;
    ['mode', 'cat', 'sort'].forEach((k) => { document.getElementById('ps-' + k).value = this._ps[k]; });
    document.getElementById('ps-reg').checked = this._ps.showReg;
    await this.psRender();
  },

  async psRender() {
    const body = document.getElementById('ps-body');
    if (!body) return;
    const f = this._ps;
    const d = await this.psCompute();
    this._psData = d;
    const e = (v) => this.esc(v);
    const n = (v) => (v ? Number(v).toLocaleString() : '<span class="ps-zero">0</span>');
    const farmSel = document.getElementById('ps-farm');
    farmSel.innerHTML = `<option value="ALL">All Farms</option>` + d.farms.map(([k, l]) => `<option value="${e(k)}" ${k === f.farm ? 'selected' : ''}>${e(l.replace(/^Farm 0+(\d)/, 'Farm $1'))}</option>`).join('');
    const G = Object.fromEntries(PS_CATS.map((c) => [c.key, d.owners.reduce((s, o) => s + o.v[c.key], 0)]));
    const gt = PS_CATS.reduce((s, c) => s + G[c.key], 0);
    const gp = d.owners.reduce((s, o) => s + o.problem, 0);
    const gr = d.owners.reduce((s, o) => s + o.registered, 0);
    const gd = d.owners.reduce((s, o) => s + o.diff, 0);
    const big = PS_CATS.slice().sort((a, b) => G[b.key] - G[a.key])[0];
    const diff = (row, reg, dv) => (!(reg > 0) ? '<span class="ps-zero">—</span>'
      : dv === 0 ? '<span class="ps-diff ps-eq">= same</span>' : `<span class="ps-diff ${dv > 0 ? 'ps-up' : 'ps-dn'}">${dv > 0 ? '+' : ''}${dv.toLocaleString()}</span>`);
    const mix = (o, w = '150px') => { const t = o.total || 1; return `<div class="ps-mix" style="width:${w}">${PS_CATS.map((c) => `<i style="width:${o.v[c.key] / t * 100}%;--c:${c.color};background:var(--c)"></i>`).join('')}</div>`; };

    document.getElementById('ps-stats').innerHTML = `<div class="stats-grid">
      <div class="stat-card"><div class="stat-icon green">👤</div><div class="stat-info"><div class="stat-label">Land Owners</div><div class="stat-value">${d.owners.length}</div><div class="stat-sub">with a palm census</div></div></div>
      <div class="stat-card"><div class="stat-icon emerald">🌴</div><div class="stat-info"><div class="stat-label">Total Palms Counted</div><div class="stat-value">${gt.toLocaleString()}</div><div class="stat-sub">all 6 categories</div></div></div>
      <div class="stat-card"><div class="stat-icon brown">⚠️</div><div class="stat-info"><div class="stat-label">Problem Palms</div><div class="stat-value">${gp.toLocaleString()}</div><div class="stat-sub">${gt ? (gp / gt * 100).toFixed(1) : 0}% of counted palms</div></div></div>
      <div class="stat-card"><div class="stat-icon amber">📊</div><div class="stat-info"><div class="stat-label">Biggest Category</div><div class="stat-value" style="font-size:18px;">${gt ? e(big.label) : '—'}</div><div class="stat-sub">${gt ? `${G[big.key].toLocaleString()} palms (${Math.round(G[big.key] / gt * 100)}%)` : 'no census yet'}</div></div></div>
    </div>`;

    if (!d.owners.length) {
      body.innerHTML = `<div class="card" style="text-align:center;color:var(--text-muted);padding:30px;">${d.reportCount ? 'No land owners match the filters.' : 'No Palm Category census yet. Reports from the Palm Category form appear here (press 🔄 Refresh to download the latest).'}</div>`;
      return;
    }
    const gw = d.owners.reduce((s, o) => s + o.wh, 0);
    const prodCols = (x) => { const rate = x.wh > 0 ? x.total / x.wh : 0;
      return `<td class="ps-prod">${x.wh ? Math.round(x.wh * 10) / 10 : '—'}</td><td class="ps-prod">${rate ? (rate >= 10 ? rate.toFixed(0) : rate.toFixed(1)) : '—'}</td><td class="ps-prod"><strong>${rate ? (60 / rate < 1 ? Math.round(3600 / rate) + ' sec' : (60 / rate).toFixed(1) + ' min') : '—'}</strong></td>`; };
    const regCols = (reg, dv, star) => (f.showReg ? `<td class="ps-reg">${reg > 0 ? reg.toLocaleString() + (star ? '*' : '') : '<span class="ps-zero">—</span>'}</td><td>${diff(null, reg, dv)}</td>` : '');
    const short = (s) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
    const admin = auth.isAdmin();
    this._psRows = [];

    body.innerHTML = `
      <div class="card ps-tw"><table class="ps-table">
        <thead><tr><th class="ps-name">Land Owner</th>
          ${PS_CATS.map((c) => `<th><span class="ps-dot" style="--c:${c.color};background:var(--c)"></span>${e(c.label)}</th>`).join('')}
          <th class="ps-prob">⚠️ Problem</th>${f.showReg ? '<th class="ps-reg">Registered</th><th>Difference</th>' : ''}<th class="ps-prod">Worker-hours</th><th class="ps-prod">Palms / worker-hr</th><th class="ps-prod">⏱️ Time / palm</th><th class="ps-total">Overall Total</th></tr></thead>
        <tbody>${d.owners.map((o) => {
          const open = f.open.has(o.key);
          return `<tr class="ps-lo ${open ? 'open' : ''}" onclick="app.psToggle('${e(o.key)}')">
              <td class="ps-name"><span class="ps-chev">▶</span><strong>${e(o.name)}</strong> <span class="ps-sub">${e(o.claif)} &bull; ${o.rows.length} parcel(s)</span> <button type="button" class="ps-restore" title="Month-by-month history of this land owner" onclick="event.stopPropagation(); app.phOpenOwner('${e(String(o.name).replace(/'/g, "\\'"))}')">📈</button>${admin && o.rows.filter((x) => x.live.length).length > 1 ? ` <button type="button" class="ps-reset" title="Start the census of all blocks of this land owner again" onclick="event.stopPropagation(); app.psResetOpen(${this.psRowIdx(o.rows[0])}, true)">🔄 Reset all</button>` : ''}${mix(o)}</td>
              ${PS_CATS.map((c) => `<td>${n(o.v[c.key])}</td>`).join('')}
              <td class="ps-prob">${n(o.problem)}</td>${regCols(o.registered, o.diff, o.regRows && o.regRows < o.rows.length)}${prodCols(o)}
              <td class="ps-total">${o.total.toLocaleString()}</td></tr>` +
            (open ? o.rows.map((r) => `<tr class="ps-row">
              <td class="ps-name">${e(r.parcel)} &bull; ${e(r.info.full.replace(/^Farm 0+(\d)/, 'Farm $1'))} <span class="ps-sub">${r.censuses ? `census ${short(r.last)}${r.censuses > 1 ? ` &bull; ${r.censuses} ranges/reports` : ''}` : '<strong>No census yet</strong> &bull; count from palm 1'}</span>${admin && r.live.length ? ` <button type="button" class="ps-reset" title="Start this block's census again from zero" onclick="event.stopPropagation(); app.psResetOpen(${this.psRowIdx(r)}, false)">🔄 Reset</button>` : ''}${this.psHistHtml(r)}${auth.isAdmin() && r.lastUser ? ` <button type="button" class="btn btn-outline" style="padding:2px 8px;font-size:11.5px;" title="Edit the hours of this census day" onclick="event.stopPropagation(); app.psEditHours('${e(r.lastUser)}', '${e(r.last)}')">✏️ hours</button>` : ''}</td>
              ${PS_CATS.map((c) => `<td>${n(r.v[c.key])}</td>`).join('')}
              <td class="ps-prob">${n(r.problem)}</td>${regCols(r.registered, r.total - r.registered, false)}${prodCols(r)}
              <td class="ps-total">${r.total.toLocaleString()}</td></tr>`).join('') : '');
        }).join('')}</tbody>
        <tfoot><tr class="ps-foot"><td class="ps-name">TOTAL &bull; ${d.owners.length} land owner(s)</td>
          ${PS_CATS.map((c) => `<td>${G[c.key].toLocaleString()}</td>`).join('')}<td>${gp.toLocaleString()}</td>
          ${f.showReg ? `<td>${gr.toLocaleString()}</td><td>${(gd > 0 ? '+' : '') + gd.toLocaleString()}</td>` : ''}${prodCols({ total: gt, wh: gw }).replace(/ class="ps-prod"/g, '')}<td class="ps-total" style="background:var(--brand-1, #064e3b) !important;">${gt.toLocaleString()}</td></tr></tfoot>
      </table></div>
      <div class="ps-cards">${d.owners.map((o) => `
        <div class="ps-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div><strong>${e(o.name)}</strong><div class="ps-sub">${e(o.claif)} &bull; ${o.rows.length} parcel(s)</div></div>
            <div style="text-align:right;"><div class="ps-sub">Total</div><strong style="font-size:18px;color:var(--palm-primary);">${o.total.toLocaleString()}</strong></div>
          </div>
          ${mix(o, '100%')}
          <div class="ps-card-grid">${PS_CATS.map((c) => `<div>${e(c.label)}<b>${o.v[c.key].toLocaleString()}</b></div>`).join('')}</div>
          ${admin || o.rows.some((x) => x.replaced.length) ? `<div class="ps-card-blocks">${o.rows.map((r) => `<div><span>${e(r.parcel)} &bull; ${e(r.info.full.replace(/^Farm 0+(\d)/, 'Farm $1'))} <span class="ps-sub">${r.censuses ? r.total.toLocaleString() + ' palms' : 'No census yet'}</span></span>${admin && r.live.length ? `<button type="button" class="ps-reset" onclick="app.psResetOpen(${this.psRowIdx(r)}, false)">🔄 Reset</button>` : ''}${this.psHistHtml(r)}</div>`).join('')}</div>` : ''}
          <div class="ps-sub" style="margin-top:6px;">${o.wh ? `⏱️ <strong>${(60 / (o.total / o.wh)).toFixed(1)} min / palm</strong> &bull; ${Math.round(o.wh)} worker-hrs<br>` : ''}<span style="color:#b91c1c;">⚠️ Problem: ${o.problem.toLocaleString()}</span>${f.showReg && o.registered ? ` &bull; Registered ${o.registered.toLocaleString()} (${o.diff > 0 ? '+' : ''}${o.diff.toLocaleString()})` : ''}</div>
        </div>`).join('')}
        <div class="ps-card"><strong>TOTAL</strong> &bull; ${gt.toLocaleString()} palms &bull; <span style="color:#b91c1c;">⚠️ ${gp.toLocaleString()}</span></div>
      </div>
      <div class="form-helper" style="margin-top:8px;">
        ${f.mode === 'latest' ? 'Latest census of each parcel / Farm &amp; Block (and each palm range) — older counts of the same palms are not added again.' : 'Sum of every census report — a block counted twice is added twice.'}
        Problem Palms are not added to the Overall Total. Worker-hours: each supervisor’s day (manpower × hours of the day) is counted once and shared between that day’s census forms by palms; Time / palm = minutes one worker spends per palm.
        ${f.showReg ? 'Registered = Palm Count in Land Owner Enrollment (parcels with a census).' : ''}
        ${f.showReg && d.noPalmCount ? `<br>⚠️ <strong>${d.noPalmCount}</strong> parcel(s) here have no registered Palm Count yet (shown as —${d.owners.some((o) => o.regRows && o.regRows < o.rows.length) ? '; * = only part of the land owner\'s parcels have one' : ''}). Add it in Land Owner Enrollment ✏️ or the Palm Count column of the FarmsAndBlocks sheet.` : ''}
        ${d.noCensus ? `<br>${d.noCensus} parcel / Farm &amp; Block row(s) you can see have no census yet.` : ''}
      </div>`;
  },

  /** Administrator: correct Hours Worked / Manpower of every census form of one supervisor on one date. */
  psEditHours(userId, date) {
    const d = this._psData;
    if (!d || !d.days.length) { this.showToast('No census reports to edit.', 'warning'); return; }
    const e = (v) => this.esc(v);
    const sups = [...new Map(d.days.map((x) => [x.userId, x.name])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    const firstUser = userId && sups.some(([u]) => u === userId) ? userId : sups[0][0];
    document.getElementById('form-modal-title').textContent = '✏️ Edit hours of a census day';
    document.getElementById('form-modal-body').innerHTML = `
      <div class="form-helper" style="margin-bottom:12px;">Changes <strong>Hours Worked</strong> (and Manpower) on <strong>every</strong> Palm Category form of that supervisor on that date. The palm counts are not changed.</div>
      <div class="form-grid-2">
        <div class="form-group"><label class="form-label required">Supervisor</label>
          <select id="psh-user" class="form-control">${sups.map(([u, n]) => `<option value="${e(u)}" ${u === firstUser ? 'selected' : ''}>${e(n)}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label required">Date</label><select id="psh-date" class="form-control"></select></div>
      </div>
      <div id="psh-info" class="card" style="padding:10px 12px;font-size:13px;margin-bottom:12px;background:var(--bg-hover);"></div>
      <div class="form-grid-2">
        <div class="form-group"><label class="form-label required">⏱️ Hours worked that day (whole day)</label>
          <input type="number" id="psh-hours" class="form-control" min="0.5" max="24" step="0.5" /></div>
        <div class="form-group"><label class="form-label required">Manpower</label>
          <input type="number" id="psh-mp" class="form-control" min="1" step="1" /></div>
      </div>
      <div id="psh-calc" class="form-helper"></div>`;
    const userSel = document.getElementById('psh-user');
    const dateSel = document.getElementById('psh-date');
    const day = () => d.days.find((x) => x.userId === userSel.value && x.date === dateSel.value);
    const calc = () => {
      const x = day(); if (!x) return;
      const h = parseFloat(document.getElementById('psh-hours').value) || 0, m = parseFloat(document.getElementById('psh-mp').value) || 0;
      const wh = h * m;
      document.getElementById('psh-calc').innerHTML = wh > 0 && x.palms > 0
        ? `New result: ${m} × ${h} h = <strong>${wh} worker-hours</strong> for ${x.palms.toLocaleString()} palms → <strong>${(wh * 60 / x.palms).toFixed(1)} min per palm</strong>.` : '';
    };
    const fillDay = () => {
      const x = day(); if (!x) return;
      document.getElementById('psh-info').innerHTML = `<strong>${e(x.name)}</strong> &bull; ${e(x.date)} &bull; ${x.forms} form(s) &bull; ${x.palms.toLocaleString()} palms<br>
        Now: ${x.hours ? `${x.hours} hours` : `no hours typed (counted as ${d.defHours})`} &bull; manpower ${x.manpower || 1}`;
      document.getElementById('psh-hours').value = x.hours || d.defHours;
      document.getElementById('psh-mp').value = x.manpower || 1;
      calc();
    };
    const fillDates = (pick) => {
      const ds = d.days.filter((x) => x.userId === userSel.value).sort((a, b) => b.date.localeCompare(a.date));
      dateSel.innerHTML = ds.map((x) => `<option value="${e(x.date)}" ${x.date === pick ? 'selected' : ''}>${e(x.date)} — ${x.forms} form(s), ${x.palms} palms</option>`).join('');
      fillDay();
    };
    userSel.onchange = () => fillDates();
    dateSel.onchange = fillDay;
    document.getElementById('psh-hours').oninput = calc;
    document.getElementById('psh-mp').oninput = calc;
    fillDates(date);
    const btn = document.getElementById('form-modal-submit-btn');
    btn.style.display = '';
    btn.textContent = '💾 Save hours';
    btn.onclick = async () => {
      if (!navigator.onLine) { this.showToast('Editing hours needs internet.', 'warning'); return; }
      const hours = parseFloat(document.getElementById('psh-hours').value);
      const manpower = parseFloat(document.getElementById('psh-mp').value);
      if (!(hours > 0 && hours <= 24)) { this.showToast('Hours must be between 0.5 and 24.', 'warning'); return; }
      if (!(manpower >= 1)) { this.showToast('Manpower must be at least 1.', 'warning'); return; }
      btn.disabled = true;
      try {
        const res = await syncService.apiCall('SET_DAY_HOURS', { activityType: 'Palm Category Activity', userId: userSel.value, date: dateSel.value, hoursWorked: hours, manpower });
        // update this phone right away, then download the reports again
        const local = await db.getAll('reports');
        for (const r of local) {
          if (r.activityType === 'Palm Category Activity' && r.userId === userSel.value && String(r.date || '').slice(0, 10) === dateSel.value) {
            await db.put('reports', { ...r, hoursWorked: hours, manpowerCount: manpower });
          }
        }
        this.closeModal('form-modal');
        this.showToast(res.message || 'Hours saved.', 'success');
        try { await syncService.pullReports({ activityType: 'Palm Category Activity' }); } catch (err) { /* local copy already updated */ }
        await this.psRender();
      } catch (err) {
        this.showToast(err.message, 'error');
      } finally { btn.disabled = false; }
    };
    this.openModal('form-modal');
  },

  psRowIdx(r) { const i = this._psRows.indexOf(r); if (i >= 0) return i; this._psRows.push(r); return this._psRows.length - 1; },
  psHistHtml(r) {
    if (!r.replaced || !r.replaced.length) return '';
    const e = (v) => this.esc(v), x = r.replaced[r.replaced.length - 1];
    const sum = (q) => PS_CATS.reduce((s, c) => s + (parseFloat(q[c.key]) || 0), 0);
    return `<div class="ps-hist">${r.replaced.length} replaced report${r.replaced.length > 1 ? 's' : ''}${x.replacedOn ? ` &bull; reset ${e(this.prodShort ? this.prodShort(x.replacedOn) : x.replacedOn)}` : ''}${x.replacedBy ? ' by ' + e(x.replacedBy) : ''}${x.resetReason ? ` &bull; “${e(x.resetReason)}”` : ''}
      ${auth.isAdmin() ? `<button type="button" class="ps-restore" onclick="event.stopPropagation(); app.psRestore(${this.psRowIdx(r)})">↩ Restore</button>` : ''}
      <div class="ps-sub">${r.replaced.map((q) => `${e(q.date)} &bull; ${e(q.palmNumber || 'whole block')} &bull; ${sum(q).toLocaleString()} palms &bull; ${e(q.employeeName || '')}`).join('<br>')}</div></div>`;
  },
  /** Administrator: start the census of one block (or every block of the land owner) again from zero. */
  psResetOpen(idx, allBlocks) {
    const row = this._psRows[idx];
    if (!row) return;
    const d = this._psData, e = (v) => this.esc(v);
    const owner = d.owners.find((o) => o.rows.includes(row));
    const sum = (q) => PS_CATS.reduce((s, c) => s + (parseFloat(q[c.key]) || 0), 0);
    this._psReset = { idx, all: !!allBlocks, owner };
    const blocks = (allBlocks ? owner.rows : [row]).filter((x) => x.live.length);
    const reps = blocks.flatMap((b) => b.live.map((q) => ({ q, b }))).sort((a, b) => String(a.q.date).localeCompare(String(b.q.date)));
    const pending = reps.filter((x) => x.q.syncStatus && x.q.syncStatus !== 'SENT' && !x.q.fromServer).length;
    const before = blocks.reduce((s, b) => s + b.total, 0);
    const blkName = (b) => `${e(b.parcel)} &bull; ${e(b.info.full.replace(/^Farm 0+(\d)/, 'Farm $1'))}`;
    this.pmModal(`🔄 Reset census · ${owner.name}`, `
      <p class="pr-cap" style="margin-top:0">${allBlocks ? `All ${blocks.length} counted blocks of ${e(owner.name)}` : blkName(row)}. The ticked reports stop counting on every phone. They are <b>not deleted</b> and can be restored.</p>
      <div class="ps-opt"><label><input type="radio" name="ps-sc" ${allBlocks ? '' : 'checked'} onchange="app.psResetOpen(${idx}, false)"> This block only</label>
        <label><input type="radio" name="ps-sc" ${allBlocks ? 'checked' : ''} ${owner.rows.filter((x) => x.live.length).length > 1 ? '' : 'disabled'} onchange="app.psResetOpen(${idx}, true)"> All blocks of ${e(owner.name)}</label></div>
      <div class="ps-opt"><label><input type="radio" name="ps-wh" value="all" checked onchange="app.psResetPv()"> All census reports <small>start completely from zero</small></label>
        <label><input type="radio" name="ps-wh" value="upto" onchange="app.psResetPv()"> Only up to a date <small>keep a recount already started</small></label></div>
      <div id="ps-upto" class="pr-fields" style="display:none"><label>Replace reports dated on or before<input type="date" id="ps-ud" value="${this.prodToday ? this.prodToday() : ''}" onchange="app.psResetPv()"></label></div>
      <div class="pr-scroll" style="max-height:260px;overflow:auto;margin-top:8px"><table class="pr-inv ps-rl"><thead><tr><th></th><th>Date</th><th>Block</th><th>Range</th><th>Counted by</th><th class="num">Palms</th></tr></thead><tbody>
      ${reps.map(({ q, b }) => `<tr data-d="${e(q.date)}"><td><input type="checkbox" class="ps-rc" value="${e(q.reportId)}" data-p="${sum(q)}" checked onchange="app.psResetPv()"></td><td>${e(q.date)}</td><td>${blkName(b)}</td><td>${e(q.palmNumber || 'whole block')}</td><td>${e(q.employeeName || '')}</td><td class="num">${sum(q).toLocaleString()}</td></tr>`).join('')}</tbody></table></div>
      <div class="ps-ba"><div><b>${before.toLocaleString()}</b><small>palms counted now</small></div><span>→</span><div><b id="ps-af">0</b><small>after reset</small></div></div>
      ${pending ? `<p class="pr-cap" style="color:var(--pred)">${pending} of these reports are not sent yet from this phone. Sync first, then reset.</p>` : ''}
      <div class="pr-fields"><label class="full">Reason *<select id="ps-rs" onchange="app.psResetPv()"><option value="">— choose —</option><option>Census not finished – count again</option><option>Wrong count / wrong block</option><option>Block replanted or cleared</option><option>Palm numbering changed</option><option>Other</option></select></label></div>
      <label class="ps-ok"><input type="checkbox" id="ps-ok" onchange="app.psResetPv()"> I understand: these reports stop counting on all phones. They are not deleted and can be restored.</label>`,
    '🔄 Reset census', () => this.psResetSave());
    this._psReset.before = before;
    this.psResetPv();
  },
  psResetPv() {
    const upto = (document.querySelector('input[name=ps-wh]:checked') || {}).value === 'upto';
    const box = document.getElementById('ps-upto'); if (box) box.style.display = upto ? '' : 'none';
    const ud = (document.getElementById('ps-ud') || {}).value || '';
    document.querySelectorAll('.ps-rl tbody tr').forEach((tr) => { const c = tr.querySelector('.ps-rc'); if (upto) c.checked = !!ud && tr.dataset.d <= ud; c.disabled = upto; });
    const sel = [...document.querySelectorAll('.ps-rc:checked')];
    const af = document.getElementById('ps-af');
    // after = palms counted now minus the replaced reports (latest-per-range: an older report may show again, the summary recomputes after saving)
    if (af) af.textContent = Math.max(0, (this._psReset.before || 0) - sel.reduce((s, c) => s + (+c.dataset.p || 0), 0)).toLocaleString();
    const btn = document.getElementById('form-modal-submit-btn');
    const ok = sel.length && (document.getElementById('ps-rs') || {}).value && (document.getElementById('ps-ok') || {}).checked;
    if (btn) { btn.disabled = !ok; btn.textContent = `🔄 Reset census (${sel.length} report${sel.length === 1 ? '' : 's'})`; btn.classList.add('ps-danger'); }
  },
  async psResetSave() {
    const ids = [...document.querySelectorAll('.ps-rc:checked')].map((c) => c.value);
    const reason = (document.getElementById('ps-rs') || {}).value;
    if (!ids.length || !reason || !(document.getElementById('ps-ok') || {}).checked) return;
    if (!navigator.onLine) { this.showToast('Reset needs internet, so every phone gets the same census.', 'warning'); return; }
    const btn = document.getElementById('form-modal-submit-btn'); btn.disabled = true;
    try {
      const res = await syncService.apiCall('PS_RESET', { reportIds: ids, reason });
      await this.psApplyStatus(ids, { censusStatus: 'Replaced', replacedOn: res.date, replacedBy: res.by, resetReason: reason });
      this.closeModal('form-modal');
      this.showToast(res.message, 'success');
      await this.psRender();
    } catch (err) { this.showToast(err.message, 'error'); btn.disabled = false; }
  },
  async psRestore(idx) {
    const row = this._psRows[idx];
    if (!row || !row.replaced.length) return;
    if (!confirm(`Restore ${row.replaced.length} replaced census report(s) of ${row.parcel} • ${row.farmBlock}? They will count again.`)) return;
    if (!navigator.onLine) { this.showToast('Restore needs internet.', 'warning'); return; }
    const ids = row.replaced.map((q) => q.reportId);
    try {
      const res = await syncService.apiCall('PS_RESET', { reportIds: ids, restore: true });
      await this.psApplyStatus(ids, { censusStatus: '', replacedOn: '', replacedBy: '', resetReason: '' });
      this.showToast(res.message, 'success');
      await this.psRender();
    } catch (err) { this.showToast(err.message, 'error'); }
  },
  async psApplyStatus(ids, ch) {
    const want = new Set(ids.map(String));
    const recs = (await db.getAll('reports')).filter((r) => want.has(String(r.reportId))).map((r) => ({ ...r, ...ch }));
    if (recs.length) await db.putBatch('reports', recs);
  },

  psToggle(key) {
    if (this._ps.open.has(key)) this._ps.open.delete(key); else this._ps.open.add(key);
    this.psRender();
  },

  async psRefresh() {
    if (!navigator.onLine) { this.showToast('You are offline. Showing the census saved on this phone.', 'warning'); return; }
    try {
      await syncService.pullReports({ activityType: 'Palm Category Activity' });
      this.showToast('Palm census updated.', 'success');
    } catch (err) { this.showToast(err.message, 'error'); }
    await this.psRender();
  },

  psExport() {
    const d = this._psData;
    if (!d || !d.owners.length) { this.showToast('Nothing to export.', 'warning'); return; }
    const e = (v) => this.esc(v);
    const reg = this._ps.showReg;
    const head = `<tr style="background:#14532d;color:#ffffff;font-weight:bold;"><th>CLAIF Number</th><th>Land Owner</th><th>Parcel</th><th>Farm &amp; Block</th><th>Last Census</th>
      ${PS_CATS.map((c) => `<th>${e(c.label)}</th>`).join('')}<th>Problem Palms</th>${reg ? '<th>Registered</th><th>Difference</th>' : ''}<th>Worker-hours</th><th>Palms per worker-hour</th><th>Minutes per palm</th><th>Overall Total</th></tr>`;
    const line = (o, r) => `<tr${r ? '' : ' style="font-weight:bold;background:#f0fdf4;"'}><td>${e(o.claif)}</td><td>${e(o.name)}</td><td>${r ? e(r.parcel) : 'ALL'}</td><td>${r ? e(r.farmBlock) : ''}</td><td>${r ? e(r.last) : e(o.last)}</td>
      ${PS_CATS.map((c) => `<td>${(r || o).v[c.key]}</td>`).join('')}<td>${(r || o).problem}</td>
      ${reg ? `<td>${(r ? r.registered : o.registered) || ''}</td><td>${r ? (r.registered ? r.total - r.registered : '') : (o.registered ? o.diff : '')}</td>` : ''}${(() => { const x = r || o; const rate = x.wh > 0 ? x.total / x.wh : 0; return `<td>${Math.round(x.wh * 10) / 10}</td><td>${rate ? rate.toFixed(2) : ''}</td><td>${rate ? (60 / rate).toFixed(2) : ''}</td>`; })()}<td>${(r || o).total}</td></tr>`;
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"></head><body>
      <table border="1">${head}${d.owners.map((o) => line(o, null) + o.rows.map((r) => line(o, r)).join('')).join('')}</table></body></html>`;
    const blob = new Blob([html], { type: 'application/vnd.ms-excel' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Palm_Category_Summary_${new Date().toISOString().slice(0, 10)}.xls`;
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    this.showToast('Palm Category Summary exported.', 'success');
  },

  /** Button on the Palm Category form. */
  psAddFormButton() {
    const form = document.getElementById('form-palm-category');
    if (!form || document.getElementById('ps-form-btn')) return;
    const back = form.closest('.card') && form.closest('.card').querySelector('.card-header .btn');
    const html = `<button type="button" id="ps-form-btn" class="btn btn-outline" onclick="app.navigateTo('palm-summary')">🌴 Palm Category Summary</button>`;
    if (back) back.insertAdjacentHTML('beforebegin', html); else form.insertAdjacentHTML('afterbegin', `<div style="margin-bottom:12px;">${html}</div>`);
  }
});

(function () {
  const orig = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (...args) {
    const res = await orig.apply(this, args);
    try { this.psAddFormButton(); } catch (err) { console.warn('[PalmSummary]', err); }
    return res;
  };
})();

/* v5.6: the shared form modal goes back to normal after a Reset census dialog */
(function () {
  const oc = FarmOpsApp.prototype.closeModal;
  FarmOpsApp.prototype.closeModal = function (id) {
    if (id === 'form-modal') { const b = document.getElementById('form-modal-submit-btn'); if (b) { b.classList.remove('ps-danger'); b.disabled = false; } }
    return oc.apply(this, arguments);
  };
})();
