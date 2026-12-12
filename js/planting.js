/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Planting Materials Monitoring (v5.1.0) — group tracing of seednuts
 *
 *  Seednut Collection report  ->  Nursery Receiving (batch code, e.g. 150P11470B126)
 *  ->  Nursery (bed / row, moves, losses)  ->  Planting (new palm codes, e.g. 210P5003)
 *  A planted palm can be a mother palm later, so Trace follows the line back any number of generations.
 *
 *  Batch code = Area Code (LandOwners sheet) + "P" + mother palm number + "B" + batch no. + last 2 digits of the year.
 *  Who (v5.1.1): Administrator, Planting Materials Supervisor, Planting Materials Officer.
 *  Setup (batch numbering): Administrator and Planting Materials Supervisor.
 *  Planting Materials staff see only this module (+ the Seednut Collection form, Sync, Settings, Profile).
 *  v5.4.1: dark mode buttons (mustard) so Save etc. are visible.
 *  v5.4: Dashboard with drill-down to mother palm numbers, batch ages; 🌱 Sow / move to seed bed;
 *        losses as nuts (before sowing) or seedlings (after). Only sown seedlings can be planted.
 *  v5.2: Collections tab (sent vs received), nursery age from the FIRST received date:
 *        warning at 5 months (“plantable soon”), plantable at 6 months (both set in Setup).
 *  Colours: Butter Cream 60 %, Forest Green #1E3B2F 30 %, Mustard 10 %.
 *
 * Load after production.js and before theme.js in index.html.
 */

const PM_TABS = [['dash', '📊', 'Dashboard'], ['col', '🥥', 'Collections'], ['rec', '📥', 'Nursery Receiving'], ['nur', '🌱', 'Nursery'], ['pla', '🌴', 'Planting'], ['tra', '🔎', 'Trace'], ['set', '⚙️', 'Setup']];
const PM_ROLES_UI = ['Administrator', 'Planting Materials Supervisor', 'Planting Materials Officer'];
const PM_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

Object.assign(FarmOpsApp.prototype, {

  pmAllowed() { const u = auth.getCurrentUser(); return !!u && PM_ROLES_UI.includes(u.role); },
  /** Planting Materials Supervisor / Officer: only this module. */
  pmOnly() { const u = auth.getCurrentUser(); return !!u && /^Planting Materials /.test(u.role); },
  pmCanSetup() { const u = auth.getCurrentUser(); return !!u && ['Administrator', 'Planting Materials Supervisor'].includes(u.role); },
  pmState() {
    if (!this._pm) this._pm = { tab: 'dash', open: new Set(), month: 'All', farm: 'All', q: '', recSel: new Set() };
    return this._pm;
  },
  pmDate(ymd) { const p = String(ymd || '').split('-'); return p.length === 3 ? `${+p[2]} ${PM_MON[+p[1] - 1]} ${p[0]}` : (ymd || ''); },
  pmFarmOf(fb) { const m = String(fb || '').match(/^(.*?)[\s\-–,/]*\b(block|blk)\b/i); return (m && m[1].trim()) || String(fb || '') || '—'; },
  pmAddMonths(ymd, n) {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    let y = +m[1], mo = +m[2] - 1 + n;
    y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
    const last = new Date(y, mo + 1, 0).getDate();
    return `${y}-${String(mo + 1).padStart(2, '0')}-${String(Math.min(+m[3], last)).padStart(2, '0')}`;
  },
  /** Nursery stage of a batch, from its first received date. */
  pmStage(b) {
    const cfg = ((this.pmState().data || {}).settings) || {};
    const pm = cfg.plantMonths || 6, wm = cfg.warnMonths != null ? cfg.warnMonths : pm - 1, today = this.prodToday();
    const ready = this.pmAddMonths(b.date, pm), warn = this.pmAddMonths(b.date, wm);
    const months = b.date ? Math.max(0, Math.floor((new Date(today) - new Date(b.date)) / 2629800000)) : 0;
    const time = ready && today >= ready ? 'ready' : warn && today >= warn ? 'soon' : 'grow';
    const status = b.seedlings > 0 ? time : b.waiting > 0 ? 'wait' : time;
    const ageTxt = months >= 12 ? `${Math.floor(months / 12)} y${months % 12 ? ' ' + (months % 12) + ' mo' : ''}` : `${months} mo`;
    return { ready, warn, months, ageTxt, status, label: { ready: '✅ Plantable', soon: '⏳ Plantable soon', grow: '🌱 Growing', wait: '🥥 Waiting to sow' }[status] };
  },
  pmAlertHtml(withPicker) {
    const e = (v) => this.esc(v), f = (n) => this.prodFmt(n);
    const bs = this.pmBatches().filter((b) => b.seedlings > 0).map((b) => ({ ...b, stage: this.pmStage(b) }));
    const ready = bs.filter((b) => b.stage.status === 'ready').sort((a, b) => a.date.localeCompare(b.date));
    const soon = bs.filter((b) => b.stage.status === 'soon').sort((a, b) => a.stage.ready.localeCompare(b.stage.ready));
    if (!ready.length && !soon.length) return '';
    const sum = (a) => a.reduce((s, b) => s + b.seedlings, 0);
    return `<div class="pm-alert">
      ${ready.length ? `<div class="pm-al ready"><div><b>✅ Plantable seedlings: ${f(sum(ready))}</b> in ${ready.length} batch${ready.length > 1 ? 'es' : ''}</div>
        ${withPicker !== false ? `<div class="pm-alrow"><select id="pm-al-pick" aria-label="Plantable batch">${ready.map((b) => `<option value="${e(b.code)}">${e(b.code)} · ${f(b.seedlings)} seedlings · ${e(b.seedBed || [b.nursery, b.bed].filter(Boolean).join(' › '))} · ${b.stage.ageTxt}</option>`).join('')}</select>
        <button type="button" class="pr-btn sm" onclick="app.pmPlantFrom(document.getElementById('pm-al-pick').value)">🌴 Plant this batch</button></div>` : ''}</div>` : ''}
      ${soon.length ? `<div class="pm-al soon"><b>⏳ Plantable soon: ${f(sum(soon))}</b> seedlings in ${soon.length} batch${soon.length > 1 ? 'es' : ''}
        <div class="pr-cap" style="margin:4px 0 0">${soon.slice(0, 8).map((b) => `<span class="pm-tag">${e(b.code)}</span> ${f(b.seedlings)} from ${e(this.pmDate(b.stage.ready))}`).join(' · ')}${soon.length > 8 ? ' …' : ''}</div></div>` : ''}
    </div>`;
  },
  pmPalmNo(v) { const s = String(v == null ? '' : v).trim().replace(/\s+/g, '').replace(/^P/i, '').toUpperCase(); return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s; },

  /* ---------------- data & sending ---------------- */

  async pmLoad(force) {
    const st = this.pmState();
    if (!st.data) st.data = await db.getSetting('pm:data', null);
    st.queue = (await db.getSetting('pm:queue', null)) || [];
    if (navigator.onLine && (force || !st.loadedAt || Date.now() - st.loadedAt > 60000)) {
      try {
        await this.pmFlush();
        const res = await syncService.apiCall('PM_GET', {});
        delete res.success;
        st.data = res; st.loadedAt = Date.now();
        await db.setSetting('pm:data', res);
        if (res.fathers) await db.setSetting('pm:fathers', res.fathers.filter((f) => f.status !== 'Inactive'));
      } catch (err) {
        if (err.code === 'FORBIDDEN') throw err;
        console.warn('[Planting] using saved data:', err.message);
      }
    }
    return st.data;
  },

  async pmFlush() {
    const st = this.pmState();
    if (st.flushing) return st.flushing;
    st.flushing = (async () => {
      const q = (await db.getSetting('pm:queue', null)) || [];
      const send = q.filter((x) => !x.error);
      if (!send.length || !navigator.onLine || !auth.getToken()) return 0;
      const res = await syncService.apiCall('PM_SUBMIT', { entries: send.map((x) => x.entry) });
      const by = new Map(res.results.map((r) => [r.entryId, r]));
      const latest = (await db.getSetting('pm:queue', null)) || [];
      st.queue = latest.map((x) => { const r = by.get(x.entry.entryId); return !r ? x : r.ok ? null : { ...x, error: r.error }; }).filter(Boolean);
      await db.setSetting('pm:queue', st.queue);
      const n = res.results.filter((r) => r.ok).length;
      if (n) st.loadedAt = 0;
      return n;
    })();
    try { return await st.flushing; } catch (err) { console.warn('[Planting] not sent yet:', err.message); return 0; } finally { st.flushing = null; }
  },

  /** items: [{entry, label}]. Online: saved at once (errors shown). No signal: waits on the phone. */
  async pmSubmit(items) {
    const st = this.pmState();
    if (navigator.onLine) {
      try {
        const res = await syncService.apiCall('PM_SUBMIT', { entries: items.map((x) => x.entry) });
        const bad = res.results.filter((r) => !r.ok);
        if (bad.length) this.showToast(bad[0].error, 'error');
        st.loadedAt = 0;
        return res.results;
      } catch (err) {
        if (err.code !== 'NETWORK' && err.code !== 'OFFLINE') { this.showToast(err.message, 'error'); return null; }
      }
    }
    st.queue = (await db.getSetting('pm:queue', null)) || [];
    items.forEach((x) => st.queue.push({ ...x, savedAt: new Date().toISOString() }));
    await db.setSetting('pm:queue', st.queue);
    this.showToast('Saved on this phone. It is sent at the next sync.', 'warning');
    return items.map((x) => ({ entryId: x.entry.entryId, ok: true, queued: true }));
  },
  async pmRemoveQueued(id) {
    if (!confirm('Remove this entry from the phone? It was not saved on the server.')) return;
    const st = this.pmState();
    st.queue = ((await db.getSetting('pm:queue', null)) || []).filter((x) => x.entry.entryId !== id);
    await db.setSetting('pm:queue', st.queue);
    this.pmRender();
  },
  async pmSyncNow() { const n = await this.pmFlush(); await this.pmLoad(true); this.showToast(n ? `${n} sent.` : 'Up to date.', n ? 'success' : 'info'); this.pmRender(); },

  /* ---------------- derived data ---------------- */

  pmBatches() {
    const d = this.pmState().data || {};
    return (d.batches || []).map((b) => {
      const inNursery = Math.max(0, b.received - b.lost - b.planted);
      const legacy = b.sown == null;   // received before v5.4: everything counts as seedlings
      const waiting = legacy ? 0 : Math.max(0, b.received - b.sown - (b.lost - (b.lostSown || 0)));
      const seedlings = legacy ? inNursery : Math.max(0, b.sown - (b.lostSown || 0) - b.planted);
      return { ...b, inNursery, legacy, waiting, seedlings, sownTotal: legacy ? b.received - (b.lost || 0) : b.sown };
    });
  },
  pmPending() {
    const d = this.pmState().data || {};
    const used = new Set();
    (d.batches || []).forEach((b) => b.reportIds.forEach((id) => used.add(id)));
    (this.pmState().queue || []).forEach((x) => (x.entry.reportIds || []).forEach((id) => used.add(id)));
    const groups = {}, noArea = [], early = [];
    (d.collections || []).forEach((c) => {
      if (used.has(c.id)) return;
      if (!c.area) { noArea.push(c); return; }
      if (!c.batch) { early.push(c); return; }
      const g = groups[c.batch] || (groups[c.batch] = { code: c.batch, lo: c.lo, fb: c.fb, father: '', rows: [], nuts: 0, good: 0 });
      g.rows.push(c); g.nuts += c.nuts; g.good += Math.max(0, c.nuts - c.rejected); if (c.father) g.father = c.father;
    });
    return { groups: Object.values(groups).sort((a, b) => a.code.localeCompare(b.code)), noArea, early };
  },
  pmBatchNo(ymd) {
    const cfg = ((this.pmState().data || {}).settings) || {};
    if (!cfg.startYm) return 0;
    const [sy, sm] = cfg.startYm.split('-').map(Number), y = +String(ymd).slice(0, 4), m = +String(ymd).slice(5, 7);
    if (!y || !m || y * 12 + m < sy * 12 + sm) return 0;
    if (cfg.reset && y > sy) return m;
    return cfg.startNo + (y * 12 + m) - (sy * 12 + sm);
  },

  /* ---------------- page ---------------- */

  async renderPlantingView(container, tab) {
    const st = this.pmState();
    if (tab) st.tab = tab;
    container.innerHTML = `<div class="prod-root pm-root"><div class="pr-loading">Loading Planting Materials…</div></div>`;
    try { await this.pmLoad(); } catch (err) {
      container.innerHTML = `<div class="prod-root pm-root"><div class="pr-card pr-pad"><b>Planting Materials</b><p class="pr-cap">${this.esc(err.message)}</p></div></div>`;
      return;
    }
    this.pmRender();
  },

  pmRender() {
    const root = document.getElementById('view-content-root');
    if (!root || !String(this.currentView || '').startsWith('planting')) return;
    const st = this.pmState(), e = (v) => this.esc(v);
    const pend = st.queue || [];
    let body;
    if (!st.data) body = `<div class="pr-card pr-pad"><b>No data on this phone yet.</b><p class="pr-cap">Connect to the internet once to load Planting Materials.</p></div>`;
    else body = ({ dash: () => this.pmDashHtml(), col: () => this.pmColHtml(), rec: () => this.pmRecHtml(), nur: () => this.pmNurHtml(), pla: () => this.pmPlaHtml(), tra: () => this.pmTraHtml(), set: () => this.pmSetHtml() }[st.tab] || (() => this.pmDashHtml()))();
    root.innerHTML = `<div class="prod-root pm-root">
      <div class="pr-tabs" role="tablist">${PM_TABS.map(([k, ic, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" class="${st.tab === k ? 'on' : ''}" onclick="app.navigateTo('planting:${k}')">${ic} ${e(l)}</button>`).join('')}</div>
      ${pend.length ? `<div class="pr-pending ${pend.some((q) => q.error) ? 'bad' : ''}"><div><b>${pend.length} entr${pend.length === 1 ? 'y' : 'ies'} waiting on this phone</b>
        ${pend.map((q) => `<div class="pr-pq"><span>${e(q.label)}</span>${q.error ? `<span class="pr-err">${e(q.error)}</span><button type="button" class="pr-x" onclick="app.pmRemoveQueued('${e(q.entry.entryId)}')">Remove</button>` : ''}</div>`).join('')}</div>
        <button type="button" class="pr-btn" onclick="app.pmSyncNow()">Sync now</button></div>` : ''}
      ${body}
      ${st.data ? `<p class="pr-cap pr-foot">Data from ${e(new Date(st.data.serverTime || Date.now()).toLocaleString())}${navigator.onLine ? '' : ' · offline'}</p>` : ''}
    </div>`;
    if (st.tab === 'pla') this.pmPlaUpdate();
    if (st.tab === 'tra') this.pmTraceRun();
    if (st.tab === 'set') this.pmSetPreview();
  },

  /* ---------------- dashboard ---------------- */

  pmDashHtml() {
    const st = this.pmState(), d = st.data, e = (v) => this.esc(v), f = (n) => this.prodFmt(n);
    const months = [...new Set(d.collections.map((c) => c.date.slice(0, 7)))].sort().reverse();
    const farms = [...new Set(d.collections.map((c) => this.pmFarmOf(c.fb)))].sort();
    const okC = (c) => (st.month === 'All' || c.date.startsWith(st.month)) && (st.farm === 'All' || this.pmFarmOf(c.fb) === st.farm);
    const okB = (b) => (st.month === 'All' || b.month === st.month) && (st.farm === 'All' || this.pmFarmOf(b.fb) === st.farm);
    const cols = d.collections.filter(okC);
    const bs = this.pmBatches().filter(okB);
    const sum = (a, k) => a.reduce((s, x) => s + (typeof k === 'function' ? k(x) : (+x[k] || 0)), 0);
    const pc = (c) => `${c.area}P${c.palm}`;
    const area = {}; (d.landOwners || []).forEach((l) => { area[l.name.toLowerCase()] = l.areaCode; });
    const plantable = bs.filter((b) => b.seedlings > 0 && this.pmStage(b).status === 'ready');
    // pipeline
    const collected = sum(cols, 'nuts'), rec = sum(bs, 'received'), sown = sum(bs, 'sownTotal');
    const steps = [['Nuts collected', collected, `${f(sum(cols, 'rejected'))} rejected`], ['Received by nursery', rec, ''], ['Sown in seed bed', sown, sum(bs, 'waiting') ? `${f(sum(bs, 'waiting'))} waiting to sow` : ''],
      ['In the nursery now', sum(bs, 'inNursery'), sum(bs, 'lost') ? `${f(sum(bs, 'lost'))} lost` : ''], ['Plantable now', sum(plantable, 'seedlings'), ''], ['Planted', sum(bs, 'planted'), '']];
    const mx = Math.max(1, ...steps.map((x) => x[1]));
    const pipe = `<div class="pm-pipe">${steps.map(([l, n, x]) => `<div><b>${f(n)}</b><small>${l}</small>${x ? `<span class="pm-pl">${x}</span>` : ''}<i style="width:${(n / mx) * 100}%"></i></div>`).join('')}</div>`;
    // land owner → farm → block → palm
    const row = (lab, cs, b2, cls, attr) => `<tr class="${cls}" ${attr || ''}><td>${lab}</td><td class="num">${f(sum(cs, 'nuts'))}</td><td class="num">${f(sum(b2, 'received'))}</td><td class="num">${f(sum(b2, 'sownTotal'))}</td><td class="num">${f(sum(b2, 'planted'))}</td></tr>`;
    const lname = (x) => String(x || '').toLowerCase();
    const los = [...new Set(cols.map((c) => c.lo).concat(bs.map((b) => b.lo)))].filter(Boolean).sort();
    st.openF = st.openF || new Set(); st.openB = st.openB || new Set();
    const rows = los.map((lo) => {
      const cs = cols.filter((c) => c.lo === lo), b1 = bs.filter((b) => lname(b.lo) === lname(lo)), op = st.open.has(lo), ac = area[lname(lo)] || (cs[0] && cs[0].area) || '';
      let h = row(`<span class="chev">${op ? '▾' : '▸'}</span>${ac ? `<span class="pm-tag">${e(ac)}</span> ` : '<span class="pr-pill out">no area code</span> '}${e(lo)}`, cs, b1, `it pm-lo ${op ? 'sel' : ''}`, `data-k="${e(lo)}" data-l="lo"`);
      if (!op) return h;
      [...new Set(cs.map((c) => this.pmFarmOf(c.fb)).concat(b1.map((b) => this.pmFarmOf(b.fb))))].sort().forEach((fm) => {
        const kf = lo + '|' + fm, cf = cs.filter((c) => this.pmFarmOf(c.fb) === fm), bf = b1.filter((b) => this.pmFarmOf(b.fb) === fm), of = st.openF.has(kf);
        h += row(`<span class="chev">${of ? '▾' : '▸'}</span>🌴 ${e(fm)}`, cf, bf, 'it pm-lo pm-sub', `data-k="${e(kf)}" data-l="f"`);
        if (!of) return;
        [...new Set(cf.map((c) => c.fb).concat(bf.map((b) => b.fb)))].sort().forEach((fb) => {
          const kb = kf + '|' + fb, cb = cf.filter((c) => c.fb === fb), bb = bf.filter((b) => b.fb === fb), ob = st.openB.has(kb);
          const palms = [...new Set(cb.map(pc).concat(bb.map((b) => b.mother)))].sort();
          h += row(`<span class="chev">${ob ? '▾' : '▸'}</span>${e(fb)} · ${palms.length} mother palm${palms.length === 1 ? '' : 's'}`, cb, bb, 'it pm-lo pm-sub pm-sub2', `data-k="${e(kb)}" data-l="b"`);
          if (!ob) return;
          palms.forEach((p) => {
            const cp = cb.filter((c) => pc(c) === p), bp = bb.filter((b) => b.mother === p);
            h += `<tr class="pm-palm"><td><button type="button" class="pm-tag" onclick="app.pmTraceCode('${e(p)}')">${e(p)}</button> <span class="pr-cap">${cp.length} collection${cp.length === 1 ? '' : 's'}${bp.length ? ' · ' + bp.map((b) => b.code.slice(p.length)).join(', ') : ''}</span></td><td class="num">${f(sum(cp, 'nuts'))}</td><td class="num">${f(sum(bp, 'received'))}</td><td class="num">${f(sum(bp, 'sownTotal'))}</td><td class="num">${f(sum(bp, 'planted'))}</td></tr>`;
          });
        });
      });
      return h;
    }).join('') || '<tr><td colspan="5" class="pr-cap">No seednut collections for this filter.</td></tr>';
    // batch ages
    const ages = bs.filter((b) => b.inNursery > 0).map((b) => ({ ...b, g: this.pmStage(b) })).sort((a, b) => a.date.localeCompare(b.date));
    const pm = (d.settings || {}).plantMonths || 6, scale = Math.max(pm * 2, 12);
    const ageRows = ages.map((b) => `<tr><td><button type="button" class="pm-tag" onclick="app.pmTraceCode('${e(b.code)}')">${e(b.code)}</button><div class="pr-cap" style="margin:2px 0 0">${e(b.lo)} · ${e(b.fb)}<br>${f(b.seedlings)} seedlings${b.waiting ? ` · ${f(b.waiting)} to sow` : ''}</div></td>
      <td class="num">${f(b.sownTotal)}</td>
      <td style="min-width:118px"><b>${b.g.ageTxt}</b><div class="pm-ab"><i class="${b.g.status === 'ready' ? 'g' : b.g.status === 'soon' ? 'y' : ''}" style="width:${Math.min(100, (b.g.months / scale) * 100)}%"></i><em style="left:${(pm / scale) * 100}%"></em></div><span style="display:inline-block;margin-top:4px" class="pr-pill ${b.g.status === 'ready' ? 'ok pm-ready' : b.g.status === 'soon' || b.g.status === 'wait' ? 'low' : ''}">${b.g.label}</span></td></tr>`).join('') || '<tr><td colspan="3" class="pr-cap">The nursery is empty.</td></tr>';
    // per month
    const last = months.slice(0, 12).reverse();
    const allB = this.pmBatches();
    const per = last.map((m) => ({ m, c: sum(d.collections.filter((c) => c.date.startsWith(m)), 'nuts'), r: sum(allB.filter((b) => b.month === m), 'received'), s: sum(allB.filter((b) => b.month === m), 'sownTotal') }));
    const pmx = Math.max(1, ...per.map((p) => Math.max(p.c, p.r, p.s)));
    return `${this.pmAlertHtml()}
      <div class="pr-filt" style="margin-top:0"><select aria-label="Month" onchange="app.pmSet('month', this.value)"><option value="All">All months</option>${months.map((m) => `<option value="${m}" ${m === st.month ? 'selected' : ''}>${PM_MON[+m.slice(5) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select>
        <select aria-label="Farm" onchange="app.pmSet('farm', this.value)"><option value="All">All farms</option>${farms.map((x) => `<option ${x === st.farm ? 'selected' : ''}>${e(x)}</option>`).join('')}</select></div>
      ${pipe}
      <div class="pr-grid2"><div class="pr-card">${this.prodHead('📊', 'Per land owner', 'Tap a land owner → farm → block → mother palm numbers')}
        <div class="pr-body"><div class="pr-scroll"><table class="pr-inv"><thead><tr><th>Land owner / palm</th><th class="num">Collected</th><th class="num">Received</th><th class="num">Sown</th><th class="num">Planted</th></tr></thead><tbody onclick="app.pmDashClick(event)">${rows}</tbody></table></div>
        <p class="pr-cap">Collected = nuts in the Seednut Collection reports. Received, sown and planted follow the batches of those mother palms.</p></div></div>
        <div><div class="pr-card">${this.prodHead('🌱', 'Batch age in the nursery', `From the first received date · plantable at ${pm} months`)}<div class="pr-body"><div class="pr-scroll"><table class="pr-inv"><thead><tr><th>Batch</th><th class="num">Sown</th><th>Age · stage</th></tr></thead><tbody>${ageRows}</tbody></table></div>
          <p class="pr-cap">The tick on each bar is the ${pm}-month mark.</p></div></div>
        <div class="pr-card">${this.prodHead('📅', 'Per month', 'Collected, received and sown')}<div class="pr-body"><div class="pm-key"><span style="--c:var(--pm)">Collected</span><span style="--c:#e6b800">Received</span><span style="--c:#2e9e5b">Sown</span></div>
          ${per.length ? per.map((p) => `<div class="pm-bar"><span>${PM_MON[+p.m.slice(5) - 1]} ${p.m.slice(2, 4)}</span><i style="width:${(p.c / pmx) * 100}%"></i><span class="num">${f(p.c)}</span></div><div class="pm-bar"><span class="pr-cap">B${this.pmBatchNo(p.m + '-01') || '–'}</span><i class="y" style="width:${(p.r / pmx) * 100}%"></i><span class="num">${f(p.r)}</span></div><div class="pm-bar"><span></span><i class="g" style="width:${(p.s / pmx) * 100}%"></i><span class="num">${f(p.s)}</span></div>`).join('') : '<p class="pr-cap">No collections yet.</p>'}</div></div></div></div>`;
  },
  pmBedTxt(x) { x = String(x || ''); return /^\s*seed\s*bed/i.test(x) ? x : 'Seed bed ' + x; },
  pmDashClick(ev) {
    const tr = ev.target.closest('tr.pm-lo');
    if (!tr || ev.target.closest('button')) return;
    const st = this.pmState(), k = tr.dataset.k, set = tr.dataset.l === 'b' ? st.openB : tr.dataset.l === 'f' ? st.openF : st.open;
    if (set.has(k)) set.delete(k); else set.add(k);
    this.pmRender();
  },
  /* ---------------- collections: what was sent and what the nursery received ---------------- */

  pmColHtml() {
    const st = this.pmState(), d = st.data, e = (v) => this.esc(v), f = (n) => this.prodFmt(n);
    const me = auth.getEmployeeName();
    const people = [...new Set(d.collections.map((c) => c.by).filter(Boolean))].sort();
    if (st.colBy === undefined) st.colBy = people.includes(me) ? me : 'All';
    const months = [...new Set(d.collections.map((c) => c.date.slice(0, 7)))].sort().reverse();
    const cols = d.collections.filter((c) => (st.colBy === 'All' || c.by === st.colBy) && (st.month === 'All' || c.date.startsWith(st.month)))
      .sort((a, b) => b.date.localeCompare(a.date));
    const bmap = new Map(this.pmBatches().map((b) => [b.code, b]));
    const inBatch = new Map();
    this.pmBatches().forEach((b) => b.reportIds.forEach((id) => inBatch.set(id, b)));
    const good = (c) => Math.max(0, c.nuts - c.rejected);
    const sum = (a, fn) => a.reduce((s, x) => s + fn(x), 0);
    // per batch: good nuts sent (these filters) vs received by the nursery
    const groups = {};
    cols.forEach((c) => { const b = inBatch.get(c.id); const k = b ? b.code : (c.batch || '—'); (groups[k] = groups[k] || { code: k, b, rows: [] }).rows.push(c); });
    const gl = Object.values(groups).sort((a, b) => (b.rows[0].date).localeCompare(a.rows[0].date));
    const recvd = sum(gl.filter((g) => g.b), (g) => g.b.received);
    const waiting = cols.filter((c) => !inBatch.has(c.id));
    return `<div class="pr-tiles" style="margin-bottom:14px"><div class="t"><b>${f(sum(cols, (c) => c.nuts))}</b><small>Nuts collected</small></div><div class="t"><b>${f(sum(cols, good))}</b><small>Good nuts sent</small></div>
      <div class="t"><b>${f(recvd)}</b><small>Received by the nursery</small></div><div class="t ${waiting.length ? 'warn' : ''}"><b>${f(sum(waiting, good))}</b><small>Waiting at the nursery (${waiting.length} report${waiting.length === 1 ? '' : 's'})</small></div></div>
      <div class="pr-card">${this.prodHead('🥥', 'Collections', 'What was collected and sent, and what the nursery received', '')}
      <div class="pr-body"><div class="pr-filt" style="margin-top:0">
        <select aria-label="Collected by" onchange="app.pmSet('colBy', this.value)"><option value="All">Everyone</option>${people.map((p) => `<option ${p === st.colBy ? 'selected' : ''}>${e(p)}</option>`).join('')}</select>
        <select aria-label="Month" onchange="app.pmSet('month', this.value)"><option value="All">All months</option>${months.map((m) => `<option value="${m}" ${m === st.month ? 'selected' : ''}>${PM_MON[+m.slice(5) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select>
        ${this.pmOnly() || auth.isAdmin() ? `<button type="button" class="pr-btn sm" style="margin:0" onclick="app.navigateTo('seednut-collection')">➕ New collection</button>` : ''}</div>
        <div class="pr-scroll"><table class="pr-inv"><thead><tr><th>Batch</th><th>Collected</th><th class="num">Good sent</th><th class="num">Received</th><th>Nursery</th></tr></thead><tbody>
        ${gl.map((g) => {
          const sent = sum(g.rows, good);
          const status = g.b ? `<span class="pr-pill ok">received ${e(this.prodShort(g.b.date))}</span>${g.b.received < sent ? ` <span class="pr-pill low">${f(sent - g.b.received)} short</span>` : ''}`
            : g.code === '—' ? `<span class="pr-pill out">${g.rows[0].area ? 'before numbering' : 'no area code'}</span>` : '<span class="pr-pill low">waiting</span>';
          return `<tr><td>${g.code === '—' ? '—' : `<span class="pm-tag">${e(g.code)}</span>`}<div class="pr-cap" style="margin:2px 0 0">${e(g.rows[0].lo)} · ${e(g.rows[0].fb)}</div></td>
            <td>${g.rows.map((c) => `<div style="font-size:13px">${e(this.prodShort(c.date))} · ${f(c.nuts)} nuts${c.rejected ? `, ${f(c.rejected)} rejected` : ''}${c.by ? ` · <span class="pr-cap">${e(c.by)}</span>` : ''}</div>`).join('')}</td>
            <td class="num"><b>${f(sent)}</b></td><td class="num">${g.b ? `<b>${f(g.b.received)}</b>` : '—'}</td><td>${status}${g.b ? `<div class="pr-cap" style="margin:2px 0 0">${e([g.b.nursery, g.b.bed].filter(Boolean).join(' › '))}</div>` : ''}</td></tr>`;
        }).join('') || '<tr><td colspan="5" class="pr-cap">No collections for this filter.</td></tr>'}</tbody></table></div>
        <p class="pr-cap">“Received” is the batch total the nursery counted. One batch = one mother palm in one month, so several collections can share it.</p></div></div>`;
  },
  pmToggleLo(lo) { const st = this.pmState(); st.open.has(lo) ? st.open.delete(lo) : st.open.add(lo); this.pmRender(); },
  pmSet(k, v) { this.pmState()[k] = v; this.pmRender(); },

  /* ---------------- nursery receiving ---------------- */

  pmLocFields(prefix, loc) {
    const e = (v) => this.esc(v);
    const bs = this.pmBatches();
    const list = (k) => [...new Set(bs.map((b) => b[k]).filter(Boolean))].sort();
    return `<label>Nursery *<input id="${prefix}-nur" list="${prefix}-nl" value="${e(loc ? loc.nursery : '')}" placeholder="e.g. Nursery A"><datalist id="${prefix}-nl">${list('nursery').map((x) => `<option value="${e(x)}">`).join('')}</datalist></label>
      <label>Bed<input id="${prefix}-bed" list="${prefix}-bl" value="${e(loc ? loc.bed : '')}" placeholder="e.g. Bed 3"><datalist id="${prefix}-bl">${list('bed').map((x) => `<option value="${e(x)}">`).join('')}</datalist></label>
      <label>Row / plot<input id="${prefix}-row" value="${e(loc ? loc.row : '')}" placeholder="e.g. Row 2"></label>`;
  },

  pmRecHtml() {
    const st = this.pmState(), d = st.data, e = (v) => this.esc(v), f = (n) => this.prodFmt(n);
    const cfg = d.settings || {};
    if (!cfg.startYm) return `<div class="pr-card">${this.prodHead('📥', 'Nursery Receiving', 'Batch numbering not started')}<div class="pr-body"><p>Batch codes are made only after the Administrator or the Planting Materials Supervisor sets the <b>start month and start batch number</b> in <a href="#" onclick="app.navigateTo('planting:set');return false;">⚙️ Setup</a>.</p></div></div>`;
    const { groups, noArea, early } = this.pmPending();
    const exist = new Map(this.pmBatches().map((b) => [b.code, b]));
    const list = groups.map((g) => {
      const b = exist.get(g.code), on = st.recSel.has(g.code);
      return `<div class="pm-grp"><input type="checkbox" ${on ? 'checked' : ''} onchange="app.pmRecTick('${e(g.code)}', this.checked)" aria-label="Receive ${e(g.code)}">
        <div><span class="pm-tag">${e(g.code)}</span>${g.father ? ` <span class="pr-pill low">hybrid × ${e(g.father)}</span>` : ''}${b ? ` <span class="pr-pill">adds to batch in ${e(b.nursery)}</span>` : ''}
        <div class="pr-cap" style="margin:2px 0 0">${e(g.lo)} · ${e(g.fb)} · ${g.rows.length} collection(s): ${g.rows.map((c) => this.prodShort(c.date)).join(', ')} · ${f(g.nuts)} nuts, ${f(g.good)} good</div></div>
        <input id="pm-q-${e(g.code)}" inputmode="numeric" value="${g.good}" aria-label="Good nuts received for ${e(g.code)}"></div>`;
    }).join('') || '<p class="pr-cap">Nothing waiting. New Seednut Collection reports appear here after they sync.</p>';
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('📥', 'Nursery Receiving', 'By batch · one batch = one mother palm in one month', auth.getUserRole())}
      <div class="pr-body"><p class="pr-cap" style="margin-top:0">Tick the batches that arrived and type the good nuts received.</p>${list}
        ${groups.length ? `<div class="pr-fields" style="margin-top:6px"><label>Receiving date *<input type="date" id="pm-r-date" value="${this.prodToday()}" max="${this.prodToday()}"></label>${this.pmLocFields('pm-r')}</div>
        <button type="button" class="pr-btn" onclick="app.pmRecSubmit()">Receive ticked batches</button>` : ''}
        ${noArea.length ? `<p class="pr-found bad" style="margin-top:12px">${noArea.length} collection report(s) have no area code (${e([...new Set(noArea.map((c) => c.lo))].join(', '))}). Type the Area Code of these land owners in the LandOwners sheet.</p>` : ''}
        ${early.length ? `<p class="pr-cap">${early.length} collection report(s) are before batch numbering starts (${e(cfg.startYm)}) and get no batch code.</p>` : ''}</div></div>
      <div class="pr-card">${this.prodHead('🏷️', 'How the batch code is made', 'Example')}<div class="pr-body">
        <div class="pm-big">150P11470B126</div><div class="pm-parts"><span><b>150</b> area code</span><span><b>P11470</b> mother palm</span><span><b>B1</b> batch</span><span><b>26</b> year</span></div>
        <p class="pr-cap">Numbering starts at B${cfg.startNo} in ${PM_MON[+cfg.startYm.slice(5) - 1]} ${cfg.startYm.slice(0, 4)} and goes up by one each month${cfg.reset ? ', back to B1 every January' : ''}. Collections of the same palm in the same month are one batch.</p>
        <div class="pr-sub">Recently received</div><div class="pr-mv big">${this.pmBatches().slice(-6).reverse().map((b) => `<div><span>${e(this.prodShort(b.date))}</span><span><span class="pm-tag">${e(b.code)}</span><br><small class="pr-cap">${e([b.nursery, b.bed, b.row].filter(Boolean).join(' › '))}</small></span><span class="in">+${f(b.received)}</span></div>`).join('') || '<p class="pr-cap">Nothing yet.</p>'}</div></div></div></div>`;
  },
  pmRecTick(code, on) { const s = this.pmState().recSel; on ? s.add(code) : s.delete(code); },
  async pmRecSubmit() {
    const st = this.pmState(), v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    const { groups } = this.pmPending();
    const sel = groups.filter((g) => st.recSel.has(g.code));
    if (!sel.length) { this.showToast('Tick the batches that arrived.', 'warning'); return; }
    const exist = new Set(this.pmBatches().map((b) => b.code));
    if (sel.some((g) => !exist.has(g.code)) && !v('pm-r-nur')) { this.showToast('Type the nursery.', 'warning'); document.getElementById('pm-r-nur').focus(); return; }
    const items = [];
    for (const g of sel) {
      const q = parseInt(v('pm-q-' + g.code), 10);
      if (!(q > 0)) { this.showToast(`Type the good nuts received for ${g.code}.`, 'warning'); return; }
      items.push({ entry: { entryId: this.prodNewId('PR'), kind: 'receive', date: v('pm-r-date'), qty: q, reportIds: g.rows.map((c) => c.id), nursery: v('pm-r-nur'), bed: v('pm-r-bed'), row: v('pm-r-row') }, label: `Receive ${g.code} · ${q} nuts` });
    }
    const res = await this.pmSubmit(items);
    if (!res) return;
    const ok = res.filter((r) => r.ok && !r.queued).length;
    if (ok) this.showToast(`${ok} batch${ok > 1 ? 'es' : ''} received.`, 'success');
    st.recSel.clear();
    await this.pmLoad(true);
    this.pmRender();
  },

  /* ---------------- nursery ---------------- */

  pmNurHtml() {
    const e = (v) => this.esc(v), f = (n) => this.prodFmt(n);
    const bs = this.pmBatches().filter((b) => b.inNursery > 0);
    const sum = (a, k) => a.reduce((s, x) => s + (+x[k] || 0), 0);
    const beds = {};
    bs.forEach((b) => { const k = [b.nursery, b.bed, b.row].filter(Boolean).join(' › ') || 'No location'; (beds[k] = beds[k] || []).push(b); });
    const age = (ymd) => { const d = new Date(ymd + 'T00:00:00'); return isNaN(d) ? '' : Math.max(0, Math.floor((Date.now() - d) / 2629800000)); };
    const all = this.pmBatches();
    return `${this.pmAlertHtml()}<div class="pr-tiles" style="margin-bottom:14px"><div class="t"><b>${bs.length}</b><small>Batches in the nursery</small></div><div class="t"><b>${f(sum(bs, 'seedlings'))}</b><small>Seedlings in seed beds</small></div><div class="t ${sum(bs, 'waiting') ? 'warn' : ''}"><b>${f(sum(bs, 'waiting'))}</b><small>Nuts waiting to sow</small></div>
      <div class="t ${sum(all, 'lost') ? 'warn' : ''}"><b>${f(sum(all, 'lost'))}</b><small>Losses (culled / dead)</small></div><div class="t"><b>${Object.keys(beds).length}</b><small>Beds in use</small></div></div>
      <div class="pr-card">${this.prodHead('🌱', 'Nursery inventory', 'Where every batch is now')}<div class="pr-body">
        ${Object.keys(beds).length ? `<div class="pm-beds">${Object.entries(beds).sort().map(([k, list]) => `<div class="pm-bed"><h4>📍 ${e(k)}</h4>${list.map((b) => `<div class="pm-bb">
          <span class="pm-tag">${e(b.code)}</span>${b.father ? ' <span class="pr-pill low">hybrid</span>' : ''}
          <div><b>${f(b.seedlings)}</b> seedlings${b.waiting ? ` · <b>${f(b.waiting)}</b> nuts waiting to sow` : ''} · first received ${e(this.pmDate(b.date))} · <span class="pr-pill">${this.pmStage(b).ageTxt}</span>${b.lost ? ` <span class="pr-pill out">${f(b.lost)} lost</span>` : ''}</div>
          ${b.seedBed ? `<div class="pr-cap" style="margin:2px 0 0">🌱 ${e(this.pmBedTxt(b.seedBed))}${b.sownDate ? ' · first sown ' + e(this.pmDate(b.sownDate)) : ''}</div>` : ''}
          <div>${(() => { const g = this.pmStage(b); return `<span class="pr-pill ${g.status === 'ready' ? 'ok pm-ready' : g.status === 'soon' || g.status === 'wait' ? 'low' : ''}">${g.label}</span> ${g.status === 'ready' ? '' : `<span class="pr-cap">plantable from ${e(this.pmDate(g.ready))}</span>`}`; })()}</div>
          <div class="pr-row">${b.waiting > 0 && !b.legacy ? `<button type="button" class="pr-btn sm" onclick="app.pmSowOpen('${e(b.code)}')">🌱 Sow</button>` : ''}<button type="button" class="pr-btn o sm" onclick="app.pmMoveOpen('${e(b.code)}')">↔ Move</button><button type="button" class="pr-btn o sm" onclick="app.pmLossOpen('${e(b.code)}')">✕ Record loss</button>${this.pmStage(b).status === 'ready' ? `<button type="button" class="pr-btn o sm" onclick="app.pmPlantFrom('${e(b.code)}')">🌴 Plant</button>` : ''}<button type="button" class="pr-btn o sm" onclick="app.pmTraceCode('${e(b.code)}')">🔎</button></div></div>`).join('')}</div>`).join('')}</div>` : '<p class="pr-cap">The nursery is empty. Receive batches in 📥 Nursery Receiving.</p>'}
        <p class="pr-cap">Sowing, moves and losses are kept in the batch history, so Trace shows them. Only sown seedlings can be planted.</p></div></div>`;
  },

  pmModal(title, body, label, onSave) {
    document.getElementById('form-modal-title').textContent = title;
    document.getElementById('form-modal-body').innerHTML = `<div class="prod-root pm-root" style="margin:0;padding:4px 0;background:none">${body}</div>`;
    const btn = document.getElementById('form-modal-submit-btn');
    btn.textContent = label;
    btn.onclick = onSave;
    this.openModal('form-modal');
  },
  pmMoveOpen(code) {
    const b = this.pmBatches().find((x) => x.code === code);
    this.pmModal(`Move ${code}`, `<p class="pr-cap">Now: ${this.esc([b.nursery, b.bed, b.row].filter(Boolean).join(' › '))} · ${b.inNursery} seedlings</p>
      <div class="pr-fields"><label>Date *<input type="date" id="pm-m-date" value="${this.prodToday()}" max="${this.prodToday()}"></label>${this.pmLocFields('pm-m')}<label class="full">Note<input id="pm-m-note" maxlength="200"></label></div>`, 'Save move', async () => {
      const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
      if (!v('pm-m-nur')) { this.showToast('Type the nursery.', 'warning'); return; }
      const r = await this.pmSubmit([{ entry: { entryId: this.prodNewId('PM'), kind: 'move', batch: code, date: v('pm-m-date'), nursery: v('pm-m-nur'), bed: v('pm-m-bed'), row: v('pm-m-row'), note: v('pm-m-note') }, label: `Move ${code}` }]);
      if (!r || !r[0].ok) return;
      if (!r[0].queued) this.showToast(`${code} moved.`, 'success');
      this.closeModal('form-modal'); await this.pmLoad(true); this.pmRender();
    });
  },
  pmSowOpen(code) {
    const b = this.pmBatches().find((x) => x.code === code);
    this.pmModal(`🌱 Sow · ${code}`, `<p class="pr-cap">${b.waiting} nuts waiting to be sown (received ${this.esc(this.pmDate(b.date))}).</p>
      <div class="pr-fields"><label>Date sown *<input type="date" id="pm-w-date" value="${this.prodToday()}" max="${this.prodToday()}"></label><label>Number sown *<input id="pm-w-qty" inputmode="numeric" value="${b.waiting}"></label>
      <label>Seed bed<input id="pm-w-bed" value="${this.esc((b.seedBed || '').split(' › ')[0] || '')}" placeholder="e.g. Seed bed 2"></label><label>Row<input id="pm-w-row" value="${this.esc((b.seedBed || '').split(' › ')[1] || '')}" placeholder="e.g. Row 4"></label></div>`, 'Save sowing', async () => {
      const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
      const q = parseInt(v('pm-w-qty'), 10);
      if (!(q > 0) || q > b.waiting) { this.showToast(`Type a number from 1 to ${b.waiting}.`, 'warning'); return; }
      const r = await this.pmSubmit([{ entry: { entryId: this.prodNewId('PW'), kind: 'sow', batch: code, date: v('pm-w-date'), qty: q, bed: v('pm-w-bed'), row: v('pm-w-row') }, label: `Sow ${code} · ${q}` }]);
      if (!r || !r[0].ok) return;
      if (!r[0].queued) this.showToast(`${q} nuts sown.`, 'success');
      this.closeModal('form-modal'); await this.pmLoad(true); this.pmRender();
    });
  },
  pmLossOpen(code) {
    const b = this.pmBatches().find((x) => x.code === code);
    const both = !b.legacy && b.waiting > 0 && b.seedlings > 0;
    const def = b.legacy || b.waiting === 0 ? 'seedling' : 'nut';
    this.pmModal(`Record loss · ${code}`, `<p class="pr-cap">${b.seedlings} seedlings${b.waiting ? ` · ${b.waiting} nuts waiting to sow` : ''}.</p>
      <div class="pr-fields"><label>Date *<input type="date" id="pm-l-date" value="${this.prodToday()}" max="${this.prodToday()}"></label><label>Number lost *<input id="pm-l-qty" inputmode="numeric"></label>
      <label class="full">Lost as<select id="pm-l-stage" ${both ? '' : 'disabled'}><option value="nut" ${def === 'nut' ? 'selected' : ''}>Nuts before sowing (rotten, not germinated)</option><option value="seedling" ${def === 'seedling' ? 'selected' : ''}>Seedlings (culled, dead)</option></select></label>
      <label class="full">Reason<select id="pm-l-why"><option>Culled – weak / off-type</option><option>Dead</option><option>Rotten nut / not germinated</option><option>Pest / disease</option><option>Other</option></select></label></div>`, 'Save loss', async () => {
      const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
      const stage = v('pm-l-stage') || def;
      const max = stage === 'nut' ? b.waiting : b.seedlings;
      const q = parseInt(v('pm-l-qty'), 10);
      if (!(q > 0) || q > max) { this.showToast(`Type a number from 1 to ${max}.`, 'warning'); return; }
      const r = await this.pmSubmit([{ entry: { entryId: this.prodNewId('PL'), kind: 'loss', batch: code, date: v('pm-l-date'), qty: q, stage, reason: v('pm-l-why') }, label: `Loss ${code} · ${q}` }]);
      if (!r || !r[0].ok) return;
      if (!r[0].queued) this.showToast('Loss recorded.', 'success');
      this.closeModal('form-modal'); await this.pmLoad(true); this.pmRender();
    });
  },
  pmPlantFrom(code) { this.pmState().plaBatch = code; this.navigateTo('planting:pla'); },
  pmTraceCode(code) { this.pmState().q = code; this.navigateTo('planting:tra'); },

  /* ---------------- planting ---------------- */

  pmPlaHtml() {
    const st = this.pmState(), d = st.data, e = (v) => this.esc(v), f = (n) => this.prodFmt(n);
    const bs = this.pmBatches().filter((b) => b.seedlings > 0 && this.pmStage(b).status === 'ready');
    const later = this.pmBatches().filter((b) => b.inNursery > 0 && !(b.seedlings > 0 && this.pmStage(b).status === 'ready')).sort((a, b) => a.date.localeCompare(b.date));
    const los = (d.landOwners || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    const recent = (d.events || []).filter((x) => x.type === 'Planted').slice(-8).reverse();
    return `${this.pmAlertHtml(false)}<div class="pr-grid2"><div class="pr-card">${this.prodHead('🌴', 'Planting', 'Seedlings leave the nursery; each palm gets a new palm code', auth.getUserRole())}
      <div class="pr-body">${bs.length ? `<div class="pr-fields">
        <label class="full">Plantable batch * <em>(${(st.data.settings || {}).plantMonths || 6}+ months in the nursery)</em><select id="pm-p-b" onchange="app.pmPlaUpdate()">${bs.map((b) => `<option value="${e(b.code)}" ${b.code === st.plaBatch ? 'selected' : ''}>${e(b.code)} · ${f(b.seedlings)} seedlings · ${this.pmStage(b).ageTxt} · ${e(b.seedBed || [b.nursery, b.bed].filter(Boolean).join(' › '))}</option>`).join('')}</select></label>
        <label>Planting date *<input type="date" id="pm-p-date" value="${this.prodToday()}" max="${this.prodToday()}"></label>
        <label>Land owner (planting site) *<select id="pm-p-lo" onchange="app.pmPlaLo()"><option value="">—</option>${los.map((l) => `<option value="${e(l.id)}">${e(l.name)}${l.claif ? ' · ' + e(l.claif) : ''}${l.areaCode ? ` (${e(l.areaCode)})` : ' — no area code'}</option>`).join('')}</select></label>
        <label class="full">Parcel · Farm &amp; Block<select id="pm-p-fb"><option value="">—</option></select></label>
        <label class="full">New palm number(s) * <em>e.g. 5001-5020, 5025</em><input id="pm-p-nums" oninput="app.pmPlaUpdate()" placeholder="5001-5020"></label></div>
        <div class="pr-lot-box"><small id="pm-p-head">New palm codes</small><div id="pm-p-codes" class="pm-palms"></div><div class="how" id="pm-p-how"></div></div>
        <button type="button" class="pr-btn" id="pm-p-save" onclick="app.pmPlaSubmit()">Save planting</button>` : `<p class="pr-found" style="margin-top:0">No plantable seedlings yet. Seedlings can be planted ${(st.data.settings || {}).plantMonths || 6} months after their batch was first received.</p>`}
        ${later.length ? `<div class="pr-sub">Still growing</div><div class="pr-mv big">${later.map((b) => `<div><span>${e(this.prodShort(this.pmStage(b).ready))}</span><span><span class="pm-tag">${e(b.code)}</span><br><small class="pr-cap">${f(b.seedlings)} seedlings${b.waiting ? `, ${f(b.waiting)} to sow` : ''} · ${this.pmStage(b).label}</small></span><span class="pr-cap">${this.pmStage(b).ageTxt}</span></div>`).join('')}</div>` : ''}</div></div>
      <div class="pr-card">${this.prodHead('🕘', 'Recent planting', 'Last 8')}<div class="pr-body pr-mv big">${recent.map((x) => `<div><span>${e(this.prodShort(x.date))}</span><span><span class="pm-tag">${e(x.batch)}</span><br><small class="pr-cap">${e(x.to)} · ${e(x.details)}</small></span><span class="in">${f(x.qty)} 🌴</span></div>`).join('') || '<p class="pr-cap">Nothing planted yet.</p>'}</div></div></div>`;
  },
  pmPlaLo() {
    const st = this.pmState(), id = document.getElementById('pm-p-lo').value, e = (v) => this.esc(v);
    const bl = (st.data.blocks || []).filter((b) => b.loId === id);
    document.getElementById('pm-p-fb').innerHTML = '<option value="">—</option>' + bl.map((b, i) => `<option value="${i}">Parcel ${e(b.parcel)} · ${e(b.fb)}</option>`).join('');
    this.pmPlaUpdate();
  },
  pmParseNums(txt) {
    const out = [];
    for (const part of String(txt || '').split(/[,;\s]+/).filter(Boolean)) {
      const m = part.match(/^(\d+)-(\d+)$/);
      if (m) { const a = +m[1], b = +m[2]; if (b >= a && b - a < 500) for (let i = a; i <= b; i++) out.push(String(i)); else return { error: `Range ${part} is not valid.` }; }
      else out.push(this.pmPalmNo(part));
    }
    return { nums: out };
  },
  pmPlaUpdate() {
    const box = document.getElementById('pm-p-codes');
    if (!box) return;
    const st = this.pmState(), e = (v) => this.esc(v);
    const b = this.pmBatches().find((x) => x.code === document.getElementById('pm-p-b').value);
    const lo = (st.data.landOwners || []).find((l) => l.id === document.getElementById('pm-p-lo').value);
    const p = this.pmParseNums(document.getElementById('pm-p-nums').value);
    const how = document.getElementById('pm-p-how'), btn = document.getElementById('pm-p-save');
    let err = p.error || '';
    const taken = new Set((st.data.palms || []).map((x) => x.code));
    const codes = lo && lo.areaCode && p.nums ? p.nums.map((n) => `${lo.areaCode}P${n}`) : [];
    if (!err && lo && !lo.areaCode) err = `${lo.name} has no area code. Type it in the LandOwners sheet.`;
    if (!err && b && codes.length > b.seedlings) err = `Only ${b.seedlings} sown seedlings of ${b.code} are in the seed bed.`;
    const dup = codes.filter((c, i) => taken.has(c) || codes.indexOf(c) !== i);
    if (!err && dup.length) err = `Already used: ${dup.slice(0, 3).join(', ')}`;
    document.getElementById('pm-p-head').textContent = codes.length ? `${codes.length} new palm code(s), each linked to ${b ? b.code : ''} (mother ${b ? b.mother : ''}${b && b.father ? ' × ' + b.father : ''})` : 'New palm codes';
    box.innerHTML = codes.slice(0, 200).map((c) => `<span class="pm-tag ${dup.includes(c) ? 'bad' : ''}">${e(c)}</span>`).join('') + (codes.length > 200 ? ` <span class="pr-cap">+${codes.length - 200} more</span>` : '');
    how.textContent = err || (lo ? `Area code ${lo.areaCode} (planting land owner) + P + palm number` : 'Choose the planting land owner.');
    how.style.color = err ? 'var(--pred)' : '';
    btn.disabled = !!err || !codes.length;
  },
  async pmPlaSubmit() {
    const st = this.pmState(), v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    const code = v('pm-p-b'), lo = (st.data.landOwners || []).find((l) => l.id === v('pm-p-lo'));
    const bl = (st.data.blocks || []).filter((b) => lo && b.loId === lo.id)[+v('pm-p-fb')] || null;
    const p = this.pmParseNums(v('pm-p-nums'));
    if (!lo || !p.nums || !p.nums.length) return;
    if (!confirm(`Plant ${p.nums.length} palm(s) from ${code} at ${lo.name}?`)) return;
    const r = await this.pmSubmit([{ entry: { entryId: this.prodNewId('PP'), kind: 'plant', batch: code, date: v('pm-p-date'), landOwnerId: lo.id, parcel: bl ? bl.parcel : '', farmBlock: bl ? bl.fb : '', palmNumbers: p.nums }, label: `Plant ${p.nums.length} from ${code}` }]);
    if (!r || !r[0].ok) return;
    if (!r[0].queued) this.showToast(`${p.nums.length} palm(s) planted.`, 'success');
    st.plaBatch = code;
    await this.pmLoad(true);
    this.pmRender();
  },

  /* ---------------- trace ---------------- */

  pmTraHtml() {
    const st = this.pmState();
    return `<div class="pr-card">${this.prodHead('🔎', 'Trace', 'Type or scan a batch code or a palm code')}
      <div class="pr-body"><div class="pr-filt" style="margin-top:0"><input id="pm-t-q" value="${this.esc(st.q)}" placeholder="e.g. 150P11470B126 or 210P5003" oninput="app.pmTraceInput(this.value)" style="flex:1 1 260px;text-transform:uppercase"></div>
      <div id="pm-t-out"></div></div></div>`;
  },
  pmTraceInput(v) { this.pmState().q = v; clearTimeout(this._pmT); this._pmT = setTimeout(() => this.pmTraceRun(), 250); },
  pmNormCode(v) {
    const s = String(v || '').trim().toUpperCase().replace(/\s+/g, '');
    const b = s.match(/^(.+?)P([0-9A-Z-]+?)B(\d+)(\d{2})$/);
    if (b && /^\d+$/.test(b[2])) return `${b[1]}P${this.pmPalmNo(b[2])}B${b[3]}${b[4]}`;
    const p = s.match(/^(.+?)P([0-9A-Z-]+)$/);
    return p ? `${p[1]}P${this.pmPalmNo(p[2])}` : s;
  },
  pmTraceRun() {
    const out = document.getElementById('pm-t-out');
    if (!out) return;
    const st = this.pmState(), d = st.data, e = (v) => this.esc(v), f = (n) => this.prodFmt(n);
    const q = this.pmNormCode(st.q);
    if (!q) { out.innerHTML = '<p class="pr-cap">Type a code to see where it came from and where it went.</p>'; return; }
    const bs = this.pmBatches(), byCode = new Map(bs.map((b) => [b.code, b]));
    const palms = new Map((d.palms || []).map((p) => [p.code, p]));
    const cols = new Map((d.collections || []).map((c) => [c.id, c]));
    const ev = (code) => (d.events || []).filter((x) => x.batch === code);
    const batchSteps = (b, hi) => {
      const cs = b.reportIds.map((id) => cols.get(id)).filter(Boolean);
      return cs.map((c) => `<div class="pm-st"><h4>🥥 Collected ${e(this.pmDate(c.date))}</h4><p>${f(c.nuts)} nuts, ${f(c.rejected)} rejected · ${e(c.lo)} · ${e(c.fb)}${c.by ? ' · ' + e(c.by) : ''}</p></div>`).join('') +
        ev(b.code).map((x) => `<div class="pm-st"><h4>${{ Received: '📥', Sown: '🌱', Moved: '↔', Loss: '✕', Planted: '🌴' }[x.type] || '•'} ${e(x.type)} ${e(this.pmDate(x.date))}${x.type === 'Received' ? ` as <span class="pm-tag">${e(b.code)}</span>` : ''}</h4>
          <p>${[x.qty ? f(x.qty) + ({ Planted: ' palms', Loss: ' lost', Moved: ' seedlings' }[x.type] || ' nuts') : '', x.from ? e(x.from) + ' → ' + e(x.to) : e(x.to), e(x.details), e(x.by)].filter(Boolean).join(' · ')}</p>
          ${x.type === 'Planted' ? `<div class="pm-palms">${(d.palms || []).filter((p) => p.batch === b.code && p.date === x.date).map((p) => `<button type="button" class="pm-tag ${p.code === hi ? 'hi' : ''}" onclick="app.pmTraceCode('${e(p.code)}')">${e(p.code)}</button>`).join('')}</div>` : ''}</div>`).join('') +
        `<div class="pm-st"><h4>📍 Now</h4><p>${f(b.seedlings)} seedlings${b.waiting ? ' + ' + f(b.waiting) + ' nuts to sow' : ''} in ${e(b.seedBed ? this.pmBedTxt(b.seedBed) : [b.nursery, b.bed, b.row].filter(Boolean).join(' › ') || 'the nursery')} · ${f(b.planted)} planted · ${f(b.lost)} lost</p></div>`;
    };
    const offspring = (palm) => bs.filter((b) => b.mother === palm);
    let html = '', cur = null, palmCode = '', gen = 0, guard = 0;
    if (byCode.has(q)) { cur = byCode.get(q); html += `<div class="pm-gen"><div class="pm-gh">Batch <span class="pm-tag">${e(q)}</span> <span class="pr-pill">mother ${e(cur.mother)}</span>${cur.father ? ` <span class="pr-pill low">father ${e(cur.father)}</span>` : ''}</div><div class="pm-tl">${batchSteps(cur, '')}</div></div>`; palmCode = cur.mother; gen = 1; }
    else palmCode = q;
    const label = (g) => g === 0 ? 'This palm' : g === 1 ? 'Mother palm' : g === 2 ? 'Grandmother palm' : `Mother line · ${g} generations up`;
    while (palmCode && guard++ < 20) {
      const p = palms.get(palmCode);
      const kids = offspring(palmCode);
      if (p) {
        const b = byCode.get(p.batch);
        html += `<div class="pm-gen"><div class="pm-gh">${label(gen)} <span class="pm-tag">${e(p.code)}</span>${p.father ? ` <span class="pr-pill low">father ${e(p.father)}</span>` : ''}</div>
          <p class="pr-cap">Planted ${e(this.pmDate(p.date))} at ${e([p.lo, p.parcel && 'Parcel ' + p.parcel, p.fb].filter(Boolean).join(' · '))} · from batch <span class="pm-tag">${e(p.batch)}</span>${kids.length ? ` · gave ${kids.length} batch(es) of its own: ${kids.map((k) => `<button type="button" class="pm-tag" onclick="app.pmTraceCode('${e(k.code)}')">${e(k.code)}</button>`).join(' ')}` : ''}</p>
          ${b ? `<div class="pm-tl">${batchSteps(b, p.code)}</div>` : ''}</div>`;
        palmCode = p.mother; gen++;
      } else {
        const known = (d.collections || []).some((c) => `${c.area}P${c.palm}` === palmCode) || kids.length;
        html += `<div class="pm-gen founder"><div class="pm-gh">${label(gen)} <span class="pm-tag">${e(palmCode)}</span> <span class="pr-pill">${known ? 'start of the line (already on the farm)' : 'not found'}</span></div>
          ${kids.length ? `<p class="pr-cap">Batches from this palm: ${kids.map((k) => `<button type="button" class="pm-tag" onclick="app.pmTraceCode('${e(k.code)}')">${e(k.code)}</button>`).join(' ')}</p>` : ''}</div>`;
        break;
      }
    }
    out.innerHTML = html || '<p class="pr-cap">Not found.</p>';
  },

  /* ---------------- setup ---------------- */

  pmSetHtml() {
    const st = this.pmState(), d = st.data, cfg = d.settings || {}, e = (v) => this.esc(v), admin = this.pmCanSetup();
    const ym = cfg.startYm || this.prodToday().slice(0, 7);
    const los = (d.landOwners || []).slice().sort((a, b) => (a.areaCode ? 1 : 0) - (b.areaCode ? 1 : 0) || a.name.localeCompare(b.name));
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('⚙️', 'Batch numbering', admin ? 'You choose where it starts; later months follow by themselves' : 'Set by the Administrator or the Planting Materials Supervisor')}
      <div class="pr-body">${cfg.startYm ? '' : '<p class="pr-found bad" style="margin-top:0">Not started yet: no batch codes are made until this is saved.</p>'}
        <div class="pr-fields"><label>Start month<input type="month" id="pm-s-ym" value="${e(ym)}" ${admin ? '' : 'disabled'} oninput="app.pmSetPreview()"></label>
        <label>Start batch number<input id="pm-s-no" inputmode="numeric" value="${cfg.startNo || 1}" ${admin ? '' : 'disabled'} oninput="app.pmSetPreview()"></label>
        <label class="full" style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" id="pm-s-r" ${cfg.reset !== false ? 'checked' : ''} ${admin ? '' : 'disabled'} onchange="app.pmSetPreview()" style="width:20px;height:20px;margin:0"> Start again at B1 every January</label>
        <label>Months in the nursery before planting<input id="pm-s-pm" inputmode="numeric" value="${cfg.plantMonths || 6}" ${admin ? '' : 'disabled'}></label>
        <label>Warning “plantable soon” at month<input id="pm-s-wm" inputmode="numeric" value="${cfg.warnMonths != null ? cfg.warnMonths : 5}" ${admin ? '' : 'disabled'}></label>
        <p class="pr-cap full" style="margin:4px 0 0">Counted from the first received date of each batch.</p></div>
        <div class="pr-scroll" style="margin-top:10px"><table class="pr-inv"><thead><tr><th>Month</th><th>Batch</th><th>Example code</th></tr></thead><tbody id="pm-s-prev"></tbody></table></div>
        ${admin ? '<button type="button" class="pr-btn" onclick="app.pmSetSave()">Save batch numbering</button><p class="pr-cap">Batches already received keep their code.</p>' : ''}</div></div>
      <div><div class="pr-card">${this.prodHead('📋', 'Area codes', 'Typed by the Administrator in the LandOwners sheet, column “Area Code”')}<div class="pr-body">
        <div class="pr-scroll tall"><table class="pr-inv"><thead><tr><th>Land owner</th><th>CLAIF</th><th>Area code</th></tr></thead><tbody>${los.map((l) => `<tr><td>${e(l.name)}</td><td>${e(l.claif)}</td><td>${l.areaCode ? `<span class="pm-tag">${e(l.areaCode)}</span>` : '<span class="pr-pill out">missing</span>'}</td></tr>`).join('')}</tbody></table></div>
        <p class="pr-cap">The Seednut Collection form fills the area code from the land owner.</p></div></div>
      <div class="pr-card">${this.prodHead('🧬', 'Father palms', 'Sheet “FatherPalms”: Father Palm Code · Name / Variety · Notes · Status')}<div class="pr-body">
        <div class="pr-scroll"><table class="pr-inv"><thead><tr><th>Father palm</th><th>Name / variety</th><th>Notes</th></tr></thead><tbody>${(d.fathers || []).map((x) => `<tr><td><span class="pm-tag">${e(x.code)}</span></td><td>${e(x.name)}</td><td>${e(x.notes)}${x.status === 'Inactive' ? ' <span class="pr-pill">inactive</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="3" class="pr-cap">None yet. Type them in the FatherPalms sheet (code = area code + P + palm number, e.g. 150P321).</td></tr>'}</tbody></table></div>
        <p class="pr-cap">These appear as “Father palm” on the Seednut Collection form, for hybrid nuts. Status “Inactive” hides one.</p></div></div></div></div>`;
  },
  pmSetPreview() {
    const tb = document.getElementById('pm-s-prev');
    if (!tb) return;
    const ym = document.getElementById('pm-s-ym').value || this.prodToday().slice(0, 7);
    const cfg = { startYm: ym, startNo: Math.max(1, parseInt(document.getElementById('pm-s-no').value, 10) || 1), reset: document.getElementById('pm-s-r').checked };
    const no = (y, m) => { const [sy, sm] = cfg.startYm.split('-').map(Number); if (cfg.reset && y > sy) return m; return cfg.startNo + (y * 12 + m) - (sy * 12 + sm); };
    const [y0, m0] = ym.split('-').map(Number);
    tb.innerHTML = Array.from({ length: 15 }, (x, i) => { const dt = new Date(y0, m0 - 1 + i, 1), y = dt.getFullYear(), m = dt.getMonth() + 1, n = no(y, m);
      return `<tr><td>${PM_MON[m - 1]} ${y}</td><td>B${n}</td><td><span class="pm-tag">150P11470B${n}${String(y).slice(2)}</span></td></tr>`; }).join('');
  },
  async pmSetSave() {
    const v = (id) => (document.getElementById(id) || {}).value;
    if (!confirm('Save these settings? Batches already received keep their code.')) return;
    try {
      const res = await syncService.apiCall('PM_SAVE_SETTINGS', { startYm: v('pm-s-ym'), startNo: parseInt(v('pm-s-no'), 10) || 1, reset: document.getElementById('pm-s-r').checked, plantMonths: parseInt(v('pm-s-pm'), 10), warnMonths: parseInt(v('pm-s-wm'), 10) });
      this.showToast(res.message, 'success');
      await this.pmLoad(true); this.pmRender();
    } catch (err) { this.showToast(err.message, 'error'); }
  },

  /* ---------------- seednut form: area code from the land owner + father palm ---------------- */

  async pmEnhanceSeednutForm() {
    const form = document.getElementById('form-seednut');
    if (!form || document.getElementById('seed-father')) return;
    const palm = document.getElementById('seed-palm-number');
    const group = palm && palm.closest('.form-group');
    let fathers = (await db.getSetting('pm:fathers', null)) || [];
    if (group) group.insertAdjacentHTML('afterend', `<div class="form-group" id="seed-father-wrap"><label class="form-label">Father Palm <span style="font-weight:400;color:var(--text-muted);">(hybrid nuts only)</span></label>
      <select id="seed-father" class="form-control"></select></div>`);
    const fill = () => {
      const sel = document.getElementById('seed-father');
      if (!sel) return;
      const cur = sel.value;
      sel.innerHTML = '<option value="">— Open pollinated (no father palm) —</option>' + fathers.map((f) => `<option value="${this.esc(f.code)}">${this.esc(f.code)}${f.name ? ' · ' + this.esc(f.name) : ''}</option>`).join('');
      sel.value = cur;
    };
    fill();
    if (navigator.onLine && auth.getToken()) {
      syncService.apiCall('PM_FATHERS', {}).then(async (r) => { fathers = r.fathers || []; await db.setSetting('pm:fathers', fathers); fill(); }).catch(() => {});
    }
    const lo = document.getElementById('seed-landowner'), area = document.getElementById('seed-area-code');
    if (lo && area) {
      const setArea = async () => {
        const all = await db.getAll('landowners');
        const l = all.find((x) => String(x.landOwnerId) === String(lo.value) || x.landOwnerName === lo.value);
        if (l && l.areaCode) { area.value = l.areaCode; area.readOnly = true; area.title = 'From the land owner list'; }
        else { area.readOnly = false; area.title = ''; }
      };
      lo.addEventListener('change', setArea);
      setArea();
    }
  },

  /* ---------------- navigation ---------------- */

  pmNavHtml() {
    const v = String(this.currentView || ''), tab = v.startsWith('planting') ? (v.split(':')[1] || 'dash') : '';
    return `<div class="nav-section-title">Planting Materials</div>` + PM_TABS.map(([k, ic, l]) =>
      `<div class="nav-link ${tab === k ? 'active' : ''}" onclick="app.navigateTo('planting:${k}')"><span style="width:18px;text-align:center;">${ic}</span><span>${this.esc(l)}</span></div>`).join('') +
      (this.pmOnly() ? `<div class="nav-link ${v === 'seednut-collection' ? 'active' : ''}" onclick="app.navigateTo('seednut-collection')"><span style="width:18px;text-align:center;">➕</span><span>Seednut Collection form</span></div>` : '');
  }
});

/* ===== hooks ===== */
(function () {
  const origNav = FarmOpsApp.prototype.renderNavLinks;
  FarmOpsApp.prototype.renderNavLinks = function (...args) {
    const res = origNav.apply(this, args);
    try {
      const side = document.getElementById('sidebar-nav-links');
      if (side && this.pmOnly()) {
        // Planting Materials staff: only this module + Sync / Settings / Profile
        const keep = [...side.querySelectorAll('.nav-link')].filter((n) => /'(sync|settings|profile)'/.test(n.getAttribute('onclick') || ''));
        side.innerHTML = this.pmNavHtml() + '<div class="nav-section-title">System</div>';
        keep.forEach((n) => side.appendChild(n));
        const bottom = document.getElementById('bottom-nav-links');
        const v = String(this.currentView || ''), tab = v.startsWith('planting') ? (v.split(':')[1] || 'dash') : '';
        if (bottom) bottom.innerHTML = PM_TABS.filter((t) => t[0] !== 'set').map(([k, ic, l]) => `<div class="bottom-nav-item ${tab === k ? 'active' : ''}" onclick="app.navigateTo('planting:${k}')"><span style="font-size:18px;line-height:20px;">${ic}</span><span>${this.esc(l.split(' ').pop())}</span></div>`).join('');
      } else if (side && this.pmAllowed()) {
        const titles = [...side.querySelectorAll('.nav-section-title')];
        const at = titles.find((t) => /Production/.test(t.textContent)) || titles.find((t) => /KPI/.test(t.textContent)) || titles.find((t) => /System/.test(t.textContent));
        if (at) at.insertAdjacentHTML('beforebegin', this.pmNavHtml()); else side.insertAdjacentHTML('beforeend', this.pmNavHtml());
      }
    } catch (err) { console.warn('[Planting] nav', err); }
    return res;
  };

  const origGo = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (viewName, ...rest) {
    let v = String(viewName || '');
    if (this.pmOnly() && ['daily-monitoring', 'activity-selection'].includes(v)) v = 'planting:col';   // after / instead of the Seednut form
    if (this.pmOnly() && !v.startsWith('planting') && !['profile', 'settings', 'sync', 'seednut-collection'].includes(v)) v = 'planting:dash';
    if (!v.startsWith('planting')) {
      const res = await origGo.call(this, v, ...rest);
      if (v === 'seednut-collection') { try { await this.pmEnhanceSeednutForm(); } catch (err) { console.warn('[Planting] seednut form', err); } }
      if (v === 'seednut-collection' && this.pmOnly()) this.renderNavLinks();
      return res;
    }
    if (!this.pmAllowed()) { this.showToast('Planting Materials is only for the Administrator and Planting Materials staff.', 'warning'); return origGo.call(this, 'dashboard'); }
    const tab = v.split(':')[1] || this.pmState().tab || 'dash';
    this.currentView = 'planting:' + tab;
    this.closeSidebar();
    this.renderNavLinks();
    const titleEl = document.getElementById('page-title-text');
    if (titleEl) titleEl.textContent = 'Planting Materials · ' + ((PM_TABS.find((t) => t[0] === tab) || [])[2] || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await this.renderPlantingView(document.getElementById('view-content-root'), tab);
  };

  // Seednut Collection reports carry the father palm (hybrid nuts)
  const origSubmit = syncService.submitReportLocally.bind(syncService);
  syncService.submitReportLocally = async function (report, ...rest) {
    if (report && report.activityType === 'Seednut Collection') {
      const f = document.getElementById('seed-father');
      if (f && report.fatherPalm === undefined) report.fatherPalm = f.value || '';
    }
    return origSubmit(report, ...rest);
  };

  const origSync = syncService.syncPendingRecords.bind(syncService);
  syncService.syncPendingRecords = async function () {
    const res = await origSync();
    if (typeof app !== 'undefined' && app.pmAllowed && app.pmAllowed()) {
      app.pmFlush().then((n) => { if (n && String(app.currentView).startsWith('planting')) app.pmLoad(true).then(() => app.pmRender()); }).catch(() => {});
    }
    return res;
  };
  window.addEventListener('online', () => setTimeout(() => {
    if (typeof app === 'undefined' || !app.pmAllowed || !app.pmAllowed()) return;
    app.pmFlush().then(() => { if (String(app.currentView).startsWith('planting')) app.pmLoad(true).then(() => app.pmRender()); });
  }, 2500));

  /* Butter Cream 60 % · Forest Green #1E3B2F 30 % · Mustard 10 % (re-uses the Production styles) */
  const css = `
  .prod-root.pm-root { --pm:#1E3B2F; --pm2:#2c5241; --pe:#F5ECCB; --pink:#1c2a22; --pmut:#5f6650; --pcard:#FFF9E4; --pedge:#e3d6a6; --ptint:#eee3b9; --ptx:#1E3B2F; }
  html[data-mode="dark"] .prod-root.pm-root { --pe:#13261e; --pink:#F5ECCB; --pmut:#b7c4b6; --pcard:#1E3B2F; --pedge:#2f5444; --ptint:#284a3c; --ptx:#bcd6c5; }
  /* v5.4.1 dark mode: forest-green fills disappear on forest-green cards, so use mustard there */
  html[data-mode="dark"] .pm-root .pr-btn:not(.o) { background:#FFD95E; color:#13261e; }
  html[data-mode="dark"] .pm-root .pr-btn:not(.o):hover { background:#ffe27f; }
  html[data-mode="dark"] .pm-root .pr-pill.pm-ready { background:#FFD95E; color:#13261e; }
  html[data-mode="dark"] .pm-root .pr-chip.on { background:#FFD95E; color:#13261e; border-color:#FFD95E; }
  html[data-mode="dark"] .pm-root .pm-ab i:not(.y):not(.g), html[data-mode="dark"] .pm-root .pm-key span:first-child:before { background:var(--ptx); }
  html[data-mode="dark"] .pm-root .pm-al.ready, html[data-mode="dark"] .pm-root .pr-stage.now { border-color:#FFD95E; }
  html[data-mode="dark"] .pm-root .pm-gen { border-left-color:#FFD95E; } html[data-mode="dark"] .pm-root .pm-st:before { background:#FFD95E; }
  html[data-mode="dark"] .pm-root .pm-tag.hi { outline-color:#FFD95E; }
  .pm-root .pr-head { color:#F5ECCB; } .pm-root .pr-tabs button.on, .pm-root .pr-btn:not(.o) { color:#F5ECCB; }
  .pm-root .pm-tag { display:inline-block; font:700 13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; background:color-mix(in srgb,var(--pmu) 45%,var(--pcard)); color:var(--pink); border:1px dashed #b38f00; border-radius:8px; padding:1px 7px; white-space:nowrap; cursor:default; }
  .pm-root button.pm-tag { cursor:pointer; } .pm-root .pm-tag.hi { outline:3px solid var(--pm); } .pm-root .pm-tag.bad { border-color:var(--pred); color:var(--pred); }
  .pm-root tr.pm-sub td { font-size:13px; } .pm-root tr.pm-sub td:first-child { padding-left:28px; } .pm-root tr.pm-sub2 td:first-child { padding-left:48px; color:var(--pmut); }
  .pm-root .pm-bar { display:grid; grid-template-columns:64px minmax(0,1fr) 60px; gap:8px; align-items:center; font-size:13px; margin:4px 0; }
  .pm-root .pm-bar i { display:block; height:14px; border-radius:4px; background:var(--pm); min-width:2px; } .pm-root .pm-bar i.y { background:var(--pmu); }
  html[data-mode="dark"] .pm-root .pm-bar i:not(.y) { background:var(--ptx); }
  .pm-root .pm-grp { display:grid; grid-template-columns:auto minmax(0,1fr) 84px; gap:10px; align-items:center; border-top:1px solid var(--pedge); padding:9px 0; }
  .pm-root .pm-grp input[type=checkbox] { width:22px; height:22px; margin:0; }
  .pm-root .pm-grp input:not([type]) , .pm-root .pm-grp input[inputmode] { margin:0; text-align:right; }
  .pm-root .pm-big { font:800 clamp(20px,3vw,28px) ui-monospace,Consolas,monospace; overflow-wrap:anywhere; }
  .pm-root .pm-parts { display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; font-size:12.5px; } .pm-root .pm-parts span { background:var(--ptint); border-radius:8px; padding:2px 8px; }
  .pm-root .pm-beds { display:grid; grid-template-columns:repeat(auto-fill,minmax(260px,1fr)); gap:10px; }
  .pm-root .pm-bed { border:1px solid var(--pedge); border-radius:14px; padding:10px 12px; background:var(--pe); } .pm-root .pm-bed h4 { margin:0 0 6px; font-size:14.5px; }
  .pm-root .pm-bb { border-top:1px dashed var(--pedge); padding:8px 0 2px; font-size:13.5px; } .pm-root .pm-bb .pr-btn { margin-top:6px; }
  .pm-root .pm-alert { display:grid; gap:10px; margin-bottom:14px; }
  .pm-root .pm-al { border-radius:14px; padding:12px 14px; border:2px solid var(--pmu); background:color-mix(in srgb,var(--pmu) 22%,var(--pcard)); }
  .pm-root .pm-al.ready { border-color:var(--pm); background:color-mix(in srgb,var(--pm) 10%,var(--pcard)); }
  .pm-root .pm-al b { font-size:16px; } .pm-root .pm-alrow { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:8px; }
  .pm-root .pm-alrow select { flex:1 1 260px; width:auto; margin:0; } .pm-root .pm-alrow .pr-btn { margin:0; min-height:42px; }
  .pm-root .pr-pill.pm-ready { background:var(--pm); color:#F5ECCB; }
  .pm-root .pm-pipe { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); border:1px solid var(--pedge); border-radius:16px; overflow:hidden; margin-bottom:14px; background:var(--pcard); }
  .pm-root .pm-pipe > div { padding:12px 14px; border-right:1px solid var(--pedge); } .pm-root .pm-pipe > div:last-child { border-right:0; }
  .pm-root .pm-pipe b { display:block; font-size:26px; font-weight:800; line-height:1.1; } .pm-root .pm-pipe small { display:block; color:var(--pmut); font-size:12.5px; }
  .pm-root .pm-pipe i { display:block; height:6px; border-radius:3px; background:var(--pm); margin-top:8px; min-width:2px; } html[data-mode="dark"] .pm-root .pm-pipe i { background:var(--ptx); }
  .pm-root .pm-pl { display:block; color:var(--pred); font-size:12px; }
  @media (max-width:860px) { .pm-root .pm-pipe { grid-template-columns:repeat(3,minmax(0,1fr)); } .pm-root .pm-pipe > div { border-bottom:1px solid var(--pedge); } }
  @media (max-width:460px) { .pm-root .pm-pipe { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  .pm-root tr.pm-palm td { font-size:13px; background:color-mix(in srgb,var(--ptint) 45%,var(--pcard)); } .pm-root tr.pm-palm td:first-child { padding-left:62px; }
  .pm-root .pm-ab { height:10px; border-radius:5px; background:var(--ptint); position:relative; overflow:hidden; margin-top:3px; }
  .pm-root .pm-ab i { position:absolute; inset:0 auto 0 0; background:var(--pm); border-radius:5px; } .pm-root .pm-ab i.y { background:#e6b800; } .pm-root .pm-ab i.g { background:#2e9e5b; }
  .pm-root .pm-ab em { position:absolute; top:0; bottom:0; width:2px; background:var(--pink); opacity:.4; }
  .pm-root .pm-bar i.g { background:#2e9e5b; }
  .pm-root .pm-key { display:flex; gap:12px; flex-wrap:wrap; font-size:12.5px; color:var(--pmut); margin-bottom:6px; } .pm-root .pm-key span:before { content:""; display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:5px; vertical-align:-1px; background:var(--c); }
  .pm-root .pm-palms { display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; }
  .pm-root .pm-gen { border:1px solid var(--pedge); border-left:5px solid var(--pm); border-radius:14px; padding:10px 14px; margin-bottom:12px; background:var(--pcard); }
  .pm-root .pm-gen.founder { border-left-color:var(--pmu); } .pm-root .pm-gh { font-weight:800; font-size:15.5px; display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .pm-root .pm-tl { position:relative; margin:8px 0 0; padding-left:26px; } .pm-root .pm-tl:before { content:""; position:absolute; left:9px; top:6px; bottom:6px; width:3px; background:var(--pedge); border-radius:2px; }
  .pm-root .pm-st { position:relative; margin-bottom:10px; } .pm-root .pm-st:before { content:""; position:absolute; left:-23px; top:4px; width:14px; height:14px; border-radius:50%; background:var(--pmu); border:3px solid var(--pm); }
  .pm-root .pm-st h4 { margin:0; font-size:14.5px; } .pm-root .pm-st p { margin:2px 0 0; font-size:13px; color:var(--pmut); }
  @media (max-width:600px) { .pm-root .pm-grp { grid-template-columns:auto minmax(0,1fr); } .pm-root .pm-grp > input[inputmode] { grid-column:2; } }
  `;
  const st = document.createElement('style');
  st.id = 'pm-style';
  st.textContent = css;
  document.head.appendChild(st);
})();
