/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Palm Category History (v5.7.0)
 *
 *  One full Palm Category census per block each month → month-by-month history per land owner / block:
 *   📊 Category mix (% of the latest month, ▲▼ points)   📅 Month by month (▲▼ changes, incomplete months striped)
 *   🔁 Conversions between two months                     ⏳ Conversion period (≈ time palms stay in a category)
 *   📈 One small chart per category                       📋 Blocks not counted yet this month
 *
 *  Month snapshot of a block = latest census of each palm range dated in that month (like the summary's
 *  "latest census"). Replaced (reset) and rejected reports are not used.
 *  Conversions: palms only move forward (Seedling → … → Fruiting). Total up = new palms (as Seedling);
 *  total down = removed / dead (taken from each category in proportion). Group numbers, not palm by palm.
 *  A month is "incomplete" when a block's total is under 85% of its usual total (or a block was not counted);
 *  changes and conversions skip it and compare with the last complete month.
 *
 * Load AFTER palmsum.js in index.html:  <script src="js/pchist.js"></script>
 */

const PH_INCOMPLETE = 0.85;
const PH_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

Object.assign(FarmOpsApp.prototype, {

  phState() { if (!this._ph) this._ph = { owner: '', block: 'all', range: 6, sel: null }; return this._ph; },
  phMonthLabel(ym, short) { const m = String(ym || ''); return m.length >= 7 ? `${PH_MON[+m.slice(5, 7) - 1]}${short ? '' : ' ' + m.slice(0, 4)}` : m; },

  /** owners → blocks → months → category numbers */
  async phCompute() {
    await auth.refreshScope();
    const blocks = (await db.getAll('farmsAndBlocks')).filter((b) => (b.status || 'Active') !== 'Deactivated');
    const byRec = new Map(blocks.filter((b) => b.recordId).map((b) => [String(b.recordId), b]));
    const byKey = new Map(blocks.map((b) => [AuthService.key(b.landOwnerName, b.parcelNumber, b.farmBlockName), b]));
    const reports = auth.filterAuthorizedRecords(await db.getAll('reports'))
      .filter((r) => r.activityType === 'Palm Category Activity' && r.syncStatus !== 'REJECTED' && r.censusStatus !== 'Replaced' && String(r.date || '').length >= 7);
    const stamp = (r) => `${r.date || ''}|${r.timestamp || r.createdTimestamp || r.serverTimestamp || ''}`;
    const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
    const owners = new Map();
    const latest = new Map();   // block|month|range → report
    reports.forEach((r) => {
      const blk = (r.recordId && byRec.get(String(r.recordId))) || byKey.get(AuthService.key(r.landOwnersName, r.parcelNumber, r.farmBlock)) || null;
      const bKey = blk ? 'B:' + blk.blockId : 'R:' + AuthService.key(r.landOwnersName, r.parcelNumber, r.farmBlock);
      const oKey = blk ? 'O:' + blk.landOwnerId : 'N:' + String(r.landOwnersName || '').toLowerCase();
      if (!owners.has(oKey)) owners.set(oKey, { key: oKey, name: blk ? blk.landOwnerName : r.landOwnersName, claif: (blk && blk.landOwnerNo) || r.landOwnerNo || '', blocks: new Map() });
      const o = owners.get(oKey);
      if (!o.blocks.has(bKey)) o.blocks.set(bKey, { key: bKey, parcel: blk ? blk.parcelNumber : r.parcelNumber, name: blk ? blk.farmBlockName : r.farmBlock, months: new Map() });
      const ym = String(r.date).slice(0, 7);
      const k = `${oKey}|${bKey}|${ym}|${String(r.palmNumber || '').trim().toLowerCase()}`;
      const old = latest.get(k);
      if (!old || stamp(r) > stamp(old.r)) latest.set(k, { r, o, bKey, ym });
    });
    latest.forEach(({ r, o, bKey, ym }) => {
      const b = o.blocks.get(bKey);
      if (!b.months.has(ym)) b.months.set(ym, { v: PS_CATS.map(() => 0), problem: 0, reports: 0 });
      const m = b.months.get(ym);
      PS_CATS.forEach((c, i) => { m.v[i] += num(r[c.key]); });
      m.problem += num(r.problemPalms); m.reports++;
    });
    // incomplete: a block month far under its usual total
    owners.forEach((o) => o.blocks.forEach((b) => {
      const tots = [...b.months.values()].map((m) => m.v.reduce((s, x) => s + x, 0)).sort((a, c) => a - c);
      const usual = tots.length ? tots[Math.floor(tots.length / 2)] : 0;
      const top = tots.length ? Math.max(usual, tots[tots.length - 1] * 0.95) : 0;
      b.months.forEach((m) => { const t = m.v.reduce((s, x) => s + x, 0); m.total = t; m.inc = tots.length > 1 && t < PH_INCOMPLETE * top; });
    }));
    const list = [...owners.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    list.forEach((o) => { o.blockList = [...o.blocks.values()].sort((a, b) => String(a.parcel).localeCompare(String(b.parcel), undefined, { numeric: true }) || String(a.name).localeCompare(String(b.name), undefined, { numeric: true })); });
    return list;
  },

  /** months for the chosen owner / block: [{ ym, v[6], problem, inc, why }] */
  phMonths(o, blockKey, range) {
    const bl = blockKey === 'all' ? o.blockList : o.blockList.filter((b) => b.key === blockKey);
    const all = [...new Set(bl.flatMap((b) => [...b.months.keys()]))].sort();
    const yms = range ? all.slice(-range) : all;
    return yms.map((ym) => {
      const v = PS_CATS.map(() => 0); let problem = 0, inc = false; const why = [];
      bl.forEach((b) => {
        const m = b.months.get(ym);
        const counted = [...b.months.keys()].some((x) => x < ym);   // block existed before this month
        if (!m) { if (counted && bl.length > 1) { inc = true; why.push(`${b.name} not counted`); } return; }
        m.v.forEach((x, i) => { v[i] += x; }); problem += m.problem;
        if (m.inc) { inc = true; why.push(`${b.name} only partly counted`); }
      });
      return { ym, v, problem, inc, why };
    });
  },
  phConv(p, c) {
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    const d = sum(c) - sum(p), pp = p.slice(); let removed = 0, added = 0;
    if (d > 0) { pp[0] += d; added = d; }
    else if (d < 0) { removed = -d; const t = sum(p) || 1; let left = removed; pp.forEach((x, i) => { const r = i === pp.length - 1 ? left : Math.min(left, Math.round(x / t * removed)); pp[i] -= r; left -= r; }); }
    const f = []; let cp = 0, cc = 0;
    for (let k = 0; k < pp.length - 1; k++) { cp += pp[k]; cc += c[k]; f.push(cp - cc); }
    return { f: f.map((x) => Math.max(0, x)), bad: f.some((x) => x < 0), removed, added };
  },

  async renderPalmHistoryView(container) {
    const st = this.phState();
    container.innerHTML = '<div class="prod-root pm-root ph-root"><div class="pr-loading">Loading Palm Category History…</div></div>';
    this.phStyle();
    st.data = await this.phCompute();
    this.phRender();
  },
  async phRefresh() {
    if (navigator.onLine) { try { await syncService.pullReports({ activityType: 'Palm Category Activity' }); this.showToast('Palm census updated.', 'success'); } catch (err) { this.showToast(err.message, 'error'); } }
    else this.showToast('You are offline. Showing the census saved on this phone.', 'warning');
    this.phState().data = await this.phCompute();
    this.phRender();
  },
  phSet(k, v) { const st = this.phState(); st[k] = k === 'range' ? +v : v; if (k === 'owner') st.block = 'all'; st.sel = null; this.phRender(); },
  phPick(j) { this.phState().sel = j; this.phRender(); },

  phRender() {
    const root = document.getElementById('view-content-root');
    if (!root || this.currentView !== 'palm-history') return;
    const st = this.phState(), e = (v) => this.esc(v), f = (n) => Math.round(n).toLocaleString();
    const data = st.data || [];
    const head = `<div class="ph-top"><div><b>📈 Palm Category History</b><small>Monthly census per land owner and block: % mix, changes, conversions and conversion period</small></div>
      <div class="pr-row"><button type="button" class="pr-btn o sm" style="margin:0" onclick="app.navigateTo('palm-summary')">🌴 Summary</button><button type="button" class="pr-btn o sm" style="margin:0" onclick="app.phRefresh()">🔄 Refresh</button></div></div>`;
    if (!data.length) { root.innerHTML = `<div class="prod-root pm-root ph-root">${head}<div class="pr-card pr-pad"><b>No Palm Category census yet.</b><p class="pr-cap">History starts with the monthly Palm Category census. Press 🔄 Refresh to download the reports.</p></div></div>`; return; }
    if (!data.some((o) => o.key === st.owner)) st.owner = data[0].key;
    const o = data.find((x) => x.key === st.owner);
    if (st.block !== 'all' && !o.blockList.some((b) => b.key === st.block)) st.block = 'all';
    const M = this.phMonths(o, st.block, st.range);
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    const ctl = `<div class="pr-filt" style="margin-top:0">
      <select aria-label="Land owner" onchange="app.phSet('owner', this.value)">${data.map((x) => `<option value="${e(x.key)}" ${x.key === st.owner ? 'selected' : ''}>${e(x.name)}${x.claif ? ' · ' + e(x.claif) : ''}</option>`).join('')}</select>
      <select aria-label="Block" onchange="app.phSet('block', this.value)"><option value="all">All blocks (${o.blockList.length})</option>${o.blockList.map((b) => `<option value="${e(b.key)}" ${b.key === st.block ? 'selected' : ''}>${e(b.parcel)} · ${e(b.name)}</option>`).join('')}</select>
      <select aria-label="Months" onchange="app.phSet('range', this.value)">${[[6, 'Last 6 months'], [12, 'Last 12 months'], [0, 'All months']].map(([v, l]) => `<option value="${v}" ${v === st.range ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
    const prevOk = (j) => { for (let i = j - 1; i >= 0; i--) if (!M[i].inc) return M[i]; return null; };
    const last = [...M].reverse().find((x) => !x.inc) || M[M.length - 1];
    const lastIdx = M.indexOf(last), prev = prevOk(lastIdx);
    // 📊 mix
    const t = sum(last.v) || 1;
    const mix = `<div class="pr-card">${this.prodHead('📊', `Category mix · ${this.phMonthLabel(last.ym)}`, '% of all counted palms (Problem Palms not included)', f(sum(last.v)) + ' palms')}<div class="pr-body">
      <div class="ph-mix">${last.v.map((x, i) => { const pc = x / t * 100; return `<div class="${i < 2 ? 'lt' : ''}" style="width:${pc}%;background:${PS_CATS[i].color}" title="${e(PS_CATS[i].label)} ${pc.toFixed(1)}%">${pc >= 7 ? Math.round(pc) + '%' : ''}</div>`; }).join('')}</div>
      <div class="ph-leg">${last.v.map((x, i) => { const pc = x / t * 100, pv = prev ? prev.v[i] / (sum(prev.v) || 1) * 100 : null, dd = pv == null ? null : pc - pv;
        return `<span><i style="background:${PS_CATS[i].color}"></i>${e(PS_CATS[i].label)} <b>${pc.toFixed(1)}%</b>${dd == null ? '' : ` <small class="${dd > 0.05 ? 'up' : dd < -0.05 ? 'dn' : 'zr'}">${dd > 0.05 ? '▲' : dd < -0.05 ? '▼' : ''}${Math.abs(dd).toFixed(1)} pt</small>`}</span>`; }).join('')}</div>
      ${last !== M[M.length - 1] ? `<p class="pr-cap">${this.phMonthLabel(M[M.length - 1].ym)} is not complete yet, so the mix shows ${this.phMonthLabel(last.ym)}.</p>` : ''}</div></div>`;
    // 📅 table
    const cell = (v, pv, inc) => { const d = pv == null || inc ? null : v - pv;
      return `<td class="num ${inc ? 'inc' : ''}"><span class="v">${f(v)}</span>${d == null ? `<span class="d zr">${inc ? 'incomplete' : '—'}</span>` : `<span class="d ${d > 0 ? 'up' : d < 0 ? 'dn' : 'zr'}">${d > 0 ? '▲ +' : d < 0 ? '▼ ' : ''}${d === 0 ? '=' : f(d)}</span>`}</td>`; };
    const table = `<div class="pr-card">${this.prodHead('📅', 'Month by month', 'Each month = census of the block(s) · ▲▼ = change from the last complete month')}<div class="pr-body"><div class="pr-scroll"><table class="pr-inv ph-mt">
      <thead><tr><th>Category</th>${M.map((x) => `<th class="num ${x.inc ? 'inc' : ''}" title="${e(x.why.join(', '))}">${this.phMonthLabel(x.ym, M.length <= 12 && new Set(M.map((y) => y.ym.slice(0, 4))).size === 1)}${x.inc ? ' ⚠' : ''}</th>`).join('')}</tr></thead><tbody>
      ${PS_CATS.map((c, i) => `<tr><td class="cat"><span class="ph-dot" style="background:${c.color}"></span>${e(c.label)}</td>${M.map((x, j) => { const p = prevOk(j); return cell(x.v[i], p ? p.v[i] : null, x.inc); }).join('')}</tr>`).join('')}
      <tr class="tt"><td class="cat">Total</td>${M.map((x, j) => { const p = prevOk(j); return cell(sum(x.v), p ? sum(p.v) : null, x.inc); }).join('')}</tr>
      <tr class="pp"><td class="cat">⚠️ Problem</td>${M.map((x) => `<td class="num ${x.inc ? 'inc' : ''}">${f(x.problem)}</td>`).join('')}</tr></tbody></table></div>
      ${M.some((x) => x.inc) ? `<p class="pr-cap">⚠ Striped month = incomplete census (${e([...new Set(M.filter((x) => x.inc).flatMap((x) => x.why))].slice(0, 4).join('; '))}). It is shown, but changes and conversions skip it.</p>` : ''}
      ${M.length < 2 ? '<p class="pr-cap">Only one month so far. Changes and conversions show from the second monthly census.</p>' : ''}</div></div>`;
    // 🔁 conversions
    const pairs = []; for (let j = 1; j < M.length; j++) { const p = prevOk(j); pairs.push({ j, p, ok: !M[j].inc && !!p }); }
    const okPairs = pairs.filter((x) => x.ok);
    let pr = okPairs.find((x) => x.j === st.sel) || okPairs[okPairs.length - 1];
    let conv = '<p class="pr-cap">Needs two complete months.</p>';
    if (pr) {
      st.sel = pr.j;
      const r = this.phConv(pr.p.v, M[pr.j].v);
      conv = `<div class="ph-chips">${pairs.map((x) => `<button type="button" class="${x.j === pr.j ? 'on' : ''}" ${x.ok ? '' : 'disabled'} onclick="app.phPick(${x.j})">${x.p ? this.phMonthLabel(x.p.ym, true) : '—'} → ${this.phMonthLabel(M[x.j].ym, true)}</button>`).join('')}</div>
        <div class="ph-flow">${PS_CATS.map((c, i) => `<div class="ph-st" style="--c:${c.color}"><b>${e(c.label)}</b><small>${f(pr.p.v[i])} → ${f(M[pr.j].v[i])}</small></div>${i < PS_CATS.length - 1 ? `<div class="ph-arr ${r.f[i] ? '' : 'z'}"><i>↓</i>${f(r.f[i])} moved on to ${e(PS_CATS[i + 1].label)}</div>` : ''}`).join('')}</div>
        <div class="ph-ex">${r.added ? `<span class="add">+${f(r.added)} new / replanted (as Seedling)</span>` : ''}${r.removed ? `<span class="rem">−${f(r.removed)} removed / dead</span>` : ''}${r.bad ? '<span class="rem">Check the count: a category went backward</span>' : ''}${!r.added && !r.removed ? '<span>Total unchanged</span>' : ''}</div>`;
    }
    const convCard = `<div class="pr-card">${this.prodHead('🔁', 'Conversions', 'Who moved into the next category')}<div class="pr-body">${conv}
      <p class="pr-cap">Worked out from the changes: palms only move forward (Seedling → … → Fruiting). New palms (total up) count as new Seedlings; palms gone (total down) show as removed. Group numbers per block, not palm by palm.</p></div></div>`;
    // ⏳ period
    const fl = okPairs.map((x) => this.phConv(x.p.v, M[x.j].v).f);
    const per = `<div class="pr-card">${this.prodHead('⏳', 'Conversion period', 'About how long palms stay in each category')}<div class="pr-body"><div class="pr-scroll"><table class="pr-inv ph-per"><thead><tr><th>Category</th><th class="num">Now</th><th class="num">Moving on / mo</th><th>≈ Time in it</th></tr></thead><tbody>
      ${PS_CATS.map((c, i) => { if (i === PS_CATS.length - 1) return `<tr><td><span class="ph-dot" style="background:${c.color}"></span>${e(c.label)}</td><td class="num">${f(last.v[i])}</td><td class="num">—</td><td class="zr">final category</td></tr>`;
        const out = fl.length ? sum(fl.map((x) => x[i])) / fl.length : 0, stock = okPairs.length ? sum(okPairs.map((x) => x.p.v[i])) / okPairs.length : 0, mo = out ? stock / out : null;
        return `<tr><td><span class="ph-dot" style="background:${c.color}"></span>${e(c.label)}</td><td class="num">${f(last.v[i])}</td><td class="num">${out ? (out >= 10 ? f(out) : out.toFixed(1)) : '—'}</td><td><span class="ph-bar" style="width:${mo ? Math.min(60, mo * 2) : 0}px;background:${c.color}"></span>${mo ? (mo >= 12 ? `≈ ${(mo / 12).toFixed(1)} years` : `≈ ${mo.toFixed(0)} months`) : '—'}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="pr-cap">Average palms in the category ÷ average moving on per month, from ${okPairs.length} month-to-month change${okPairs.length === 1 ? '' : 's'}. It gets more accurate as months are added.</p></div></div>`;
    // 📈 small charts
    const charts = M.length < 2 ? '' : `<div class="pr-card">${this.prodHead('📈', 'Each category over time', 'Own scale per chart, so small changes show')}<div class="pr-body"><div class="ph-sm">${PS_CATS.map((c, i) => {
      const pts = M.map((x) => ({ v: x.v[i], inc: x.inc })), vs = pts.filter((p) => !p.inc).map((p) => p.v);
      if (!vs.length) return '';
      const mn = Math.min(...vs), mx = Math.max(...vs), pad = (mx - mn) * 0.25 || Math.max(5, mx * 0.05);
      const W = 240, H = 80, X = (j) => 10 + j * (W - 20) / Math.max(1, pts.length - 1), Y = (v) => H - 8 - (v - (mn - pad)) / ((mx + pad) - (mn - pad)) * (H - 16);
      const col = c.color === '#a3e635' ? '#7fb800' : c.color, d = vs[vs.length - 1] - vs[0];
      return `<div class="ph-sc"><h4><span><span class="ph-dot" style="background:${c.color}"></span>${e(c.label)}</span><em class="${d > 0 ? 'up' : d < 0 ? 'dn' : 'zr'}">${f(vs[vs.length - 1])} · ${d > 0 ? '▲ +' : d < 0 ? '▼ ' : ''}${f(d)}</em></h4>
        <svg viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="${e(c.label)} per month"><polyline fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" points="${pts.map((p, j) => (p.inc ? null : `${X(j)},${Y(p.v)}`)).filter(Boolean).join(' ')}"/>
        ${pts.map((p, j) => (p.inc ? `<text x="${X(j)}" y="${H / 2}" text-anchor="middle" class="lab">⚠</text>` : `<circle cx="${X(j)}" cy="${Y(p.v)}" r="3" fill="var(--pcard)" stroke="${col}" stroke-width="2"><title>${this.phMonthLabel(M[j].ym)}: ${f(p.v)}</title></circle>`)).join('')}
        ${M.map((x, j) => (M.length <= 12 || j % 2 === 0 ? `<text x="${X(j)}" y="${H + 12}" text-anchor="middle" class="lab">${this.phMonthLabel(x.ym, true)}</text>` : '')).join('')}</svg></div>`; }).join('')}</div></div></div>`;
    // 📋 census this month
    const thisYm = this.prodToday ? this.prodToday().slice(0, 7) : new Date().toISOString().slice(0, 7);
    const notYet = o.blockList.filter((b) => !b.months.has(thisYm));
    const month = `<div class="pr-card">${this.prodHead('📋', `Census this month · ${this.phMonthLabel(thisYm)}`, 'One full census per block each month keeps the history right')}<div class="pr-body">
      ${notYet.length ? `<p style="margin:0 0 6px"><b>${notYet.length} of ${o.blockList.length}</b> block${o.blockList.length === 1 ? '' : 's'} of ${e(o.name)} not counted yet:</p><div class="ph-tags">${notYet.map((b) => `<span>${e(b.parcel)} · ${e(b.name)}</span>`).join('')}</div>` : `<p style="margin:0">✅ Every block of ${e(o.name)} has a census this month.</p>`}
      ${o.blockList.filter((b) => b.months.get(thisYm) && b.months.get(thisYm).inc).map((b) => `<p class="pr-cap" style="color:var(--pred)">⚠ ${e(b.name)}: this month's count is much lower than usual — maybe not finished.</p>`).join('')}</div></div>`;
    root.innerHTML = `<div class="prod-root pm-root ph-root">${head}${ctl}${mix}${table}<div class="pr-grid2">${convCard}<div>${per}${month}</div></div>${charts}</div>`;
  },

  phStyle() {
    if (document.getElementById('ph-style')) return;
    document.head.insertAdjacentHTML('beforeend', `<style id="ph-style">
      .ph-root .ph-top { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
      .ph-root .ph-top b { display:block; font-size:20px; } .ph-root .ph-top small { color:var(--pmut); }
      .ph-root .ph-mix { display:flex; height:44px; border-radius:12px; overflow:hidden; border:1px solid var(--pedge); }
      .ph-root .ph-mix div { display:grid; place-items:center; font-weight:800; font-size:13px; color:#fff; min-width:0; overflow:hidden; white-space:nowrap; text-shadow:0 1px 2px #0005; }
      .ph-root .ph-mix div.lt { color:#1c2a22; text-shadow:none; }
      .ph-root .ph-leg { display:flex; flex-wrap:wrap; gap:6px 14px; margin-top:10px; font-size:13px; } .ph-root .ph-leg span { display:flex; align-items:center; gap:6px; } .ph-root .ph-leg i { width:12px; height:12px; border-radius:3px; display:inline-block; }
      .ph-root .up { color:#1f8a4c; } .ph-root .dn { color:var(--pred); } .ph-root .zr { color:var(--pmut); }
      html[data-mode="dark"] .ph-root .up { color:#7ee2a4; }
      .ph-root .ph-mt th, .ph-root .ph-mt td { white-space:nowrap; } .ph-root .ph-mt td.cat { font-weight:700; position:sticky; left:0; background:var(--pcard); z-index:1; } .ph-root .ph-mt th:first-child { position:sticky; left:0; background:var(--pcard); z-index:1; }
      .ph-root .ph-mt .v { display:block; font-weight:700; font-variant-numeric:tabular-nums; } .ph-root .ph-mt .d { display:block; font-size:12px; font-weight:700; }
      .ph-root .ph-mt .inc { background:repeating-linear-gradient(135deg,transparent 0 6px,color-mix(in srgb,#FFD95E 28%,transparent) 6px 12px); }
      .ph-root .ph-mt tr.tt td { border-top:2px solid var(--pm); font-weight:800; } html[data-mode="dark"] .ph-root .ph-mt tr.tt td { border-top-color:var(--ptx); } .ph-root .ph-mt tr.pp td { color:var(--pmut); }
      .ph-root .ph-dot { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:6px; }
      .ph-root .ph-chips { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px; } .ph-root .ph-chips button { border:1px solid var(--pedge); background:var(--pe); color:var(--pink); border-radius:99px; padding:6px 12px; font:inherit; font-size:13.5px; font-weight:600; cursor:pointer; min-height:36px; }
      .ph-root .ph-chips button.on { background:#1E3B2F; color:#F5ECCB; border-color:#1E3B2F; } html[data-mode="dark"] .ph-root .ph-chips button.on { background:#FFD95E; color:#13261e; border-color:#FFD95E; } .ph-root .ph-chips button[disabled] { opacity:.45; cursor:not-allowed; }
      .ph-root .ph-flow { display:flex; flex-direction:column; }
      .ph-root .ph-st { border-radius:12px; padding:7px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px; border:2px solid var(--c); background:color-mix(in srgb,var(--c) 14%,var(--pcard)); }
      .ph-root .ph-st b { font-size:14px; } .ph-root .ph-st small { color:var(--pmut); font-size:13px; font-variant-numeric:tabular-nums; }
      .ph-root .ph-arr { display:flex; align-items:center; gap:8px; padding:3px 0 3px 18px; font-weight:800; font-size:14px; } .ph-root .ph-arr i { font-style:normal; font-size:18px; } .ph-root .ph-arr.z { opacity:.35; }
      .ph-root .ph-ex { display:flex; gap:8px; flex-wrap:wrap; margin-top:12px; } .ph-root .ph-ex span { border-radius:99px; padding:3px 11px; font-weight:700; font-size:13px; background:var(--ptint); }
      .ph-root .ph-ex .add { background:color-mix(in srgb,#1f8a4c 15%,var(--pcard)); color:#1f8a4c; } .ph-root .ph-ex .rem { background:color-mix(in srgb,var(--pred) 15%,var(--pcard)); color:var(--pred); }
      .ph-root .ph-per td, .ph-root .ph-per th { white-space:nowrap; }
      .ph-root .ph-bar { display:inline-block; height:9px; border-radius:5px; vertical-align:middle; margin-right:6px; }
      .ph-root .ph-sm { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px; } @media (max-width:900px) { .ph-root .ph-sm { grid-template-columns:repeat(2,minmax(0,1fr)); } } @media (max-width:560px) { .ph-root .ph-sm { grid-template-columns:minmax(0,1fr); } }
      .ph-root .ph-sc { border:1px solid var(--pedge); border-radius:14px; padding:10px 12px; background:var(--pe); }
      .ph-root .ph-sc h4 { margin:0; font-size:14px; display:flex; justify-content:space-between; gap:6px; } .ph-root .ph-sc h4 em { font-style:normal; font-size:12.5px; }
      .ph-root .ph-sc svg { display:block; width:100%; height:auto; margin-top:4px; overflow:visible; } .ph-root .ph-sc .lab { font-size:10.5px; fill:var(--pmut); }
      .ph-root .ph-tags { display:flex; flex-wrap:wrap; gap:6px; } .ph-root .ph-tags span { background:var(--ptint); border-radius:99px; padding:3px 10px; font-size:13px; }
    </style>`);
  }
});

/* ---------------- route + links ---------------- */
(function () {
  const go = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (viewName, ...rest) {
    if (viewName !== 'palm-history') return go.call(this, viewName, ...rest);
    this.currentView = 'palm-history';
    if (this.closeSidebar) this.closeSidebar();
    this.renderNavLinks();
    const titleEl = document.getElementById('page-title-text');
    if (titleEl) titleEl.textContent = 'Palm Category History';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await this.renderPalmHistoryView(document.getElementById('view-content-root'));
  };
  // 📈 History button on the Palm Category Summary
  const ps = FarmOpsApp.prototype.renderPalmSummaryView;
  FarmOpsApp.prototype.renderPalmSummaryView = async function (container) {
    const r = await ps.call(this, container);
    const btn = container.querySelector('button[onclick="app.psExport()"]');
    if (btn && !container.querySelector('#ph-open')) btn.insertAdjacentHTML('beforebegin', '<button id="ph-open" class="btn btn-outline" onclick="app.navigateTo(\'palm-history\')">📈 History</button>');
    return r;
  };
  // land owner row in the summary → its history
  FarmOpsApp.prototype.phOpenOwner = function (name) {
    const st = this.phState(); st.ownerName = name; st.owner = ''; st.block = 'all'; st.sel = null;
    this.navigateTo('palm-history').then(() => { const o = (st.data || []).find((x) => String(x.name).toLowerCase() === String(name).toLowerCase()); if (o) { st.owner = o.key; this.phRender(); } });
  };
})();
