/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Travel Monitoring (v5.3.0)
 *
 *  One Request Number (TR-2026-0001) follows a delivery of any registered material:
 *   📝 Request (anyone except Drivers) → 🗓 Scheduling (Administrator / Logistics Officer)
 *   → 🚜 Travel log (the assigned Driver: departure, field arrival, double-hauling stops, field departure, return)
 *   → 📥 Receiving at the destination (field supervisor / planting team).
 *  📦 Materials & lists (Administrator / Logistics Officer). 🔎 Trace shows every step with the time between.
 *  Logistics Officers and Drivers see only this module (+ Messages, Sync, Settings, Profile).
 *  Entries made without signal wait on the phone and are sent at the next sync.
 *
 * Load after again.js and before messages.js / theme.js in index.html.
 */

const TM_TABS = [['board', '📋', 'Board'], ['req', '📝', 'Request'], ['sch', '🗓', 'Scheduling'], ['trv', '🚜', 'Travel log'], ['rcv', '📥', 'Receiving'], ['mat', '📦', 'Materials'], ['tra', '🔎', 'Trace']];
const TM_STAGES = [['Requested', ''], ['Scheduled', ''], ['On the road', 'mv'], ['Returned', ''], ['Received', '']];

Object.assign(FarmOpsApp.prototype, {

  tmRole() { const u = auth.getCurrentUser(); return u ? u.role : ''; },
  tmAllowed() { const r = this.tmRole(); return !!r && r !== 'Field Personnel'; },
  tmOnly() { return ['Logistics Officer', 'Driver'].includes(this.tmRole()); },
  tmIsDriver() { return this.tmRole() === 'Driver'; },
  tmCanSchedule() { return ['Administrator', 'Logistics Officer'].includes(this.tmRole()); },
  tmTabs() {
    if (this.tmIsDriver()) return TM_TABS.filter((t) => ['board', 'trv', 'tra'].includes(t[0]));
    if (this.tmCanSchedule()) return TM_TABS;
    return TM_TABS.filter((t) => ['board', 'req', 'rcv', 'tra'].includes(t[0]));
  },
  tmState() { if (!this._tm) this._tm = { tab: 'board', stops: null, rn: '' }; return this._tm; },
  tmNow() { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; },
  tmMin(t) { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; },
  tmDiff(a, b) { if (a == null || b == null) return null; const d = b - a; return d < 0 ? d + 1440 : d; },
  tmDur(m) { return m == null || m === '' || isNaN(m) ? '—' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`; },
  tmStage(r) { return r.status === 'Declined' ? -1 : Math.max(0, TM_STAGES.findIndex((s) => s[0] === r.status)); },

  /* ---------------- data ---------------- */

  async tmLoad(force) {
    const st = this.tmState();
    if (!st.data) st.data = await db.getSetting('tm:data', null);
    st.queue = (await db.getSetting('tm:queue', null)) || [];
    if (navigator.onLine && (force || !st.loadedAt || Date.now() - st.loadedAt > 60000)) {
      try {
        await this.tmFlush();
        const res = await syncService.apiCall('TM_GET', {});
        delete res.success;
        st.data = res; st.loadedAt = Date.now();
        await db.setSetting('tm:data', res);
      } catch (err) { if (err.code === 'FORBIDDEN') throw err; console.warn('[Travel] using saved data:', err.message); }
    }
    return st.data;
  },
  async tmFlush() {
    const st = this.tmState();
    if (st.flushing) return st.flushing;
    st.flushing = (async () => {
      const q = (await db.getSetting('tm:queue', null)) || [];
      const send = q.filter((x) => !x.error);
      if (!send.length || !navigator.onLine || !auth.getToken()) return 0;
      const res = await syncService.apiCall('TM_SUBMIT', { entries: send.map((x) => x.entry) });
      const by = new Map(res.results.map((r) => [r.entryId, r]));
      const latest = (await db.getSetting('tm:queue', null)) || [];
      st.queue = latest.map((x) => { const r = by.get(x.entry.entryId); return !r ? x : r.ok ? null : { ...x, error: r.error }; }).filter(Boolean);
      await db.setSetting('tm:queue', st.queue);
      const n = res.results.filter((r) => r.ok).length;
      if (n) st.loadedAt = 0;
      return n;
    })();
    try { return await st.flushing; } catch (err) { console.warn('[Travel] not sent yet:', err.message); return 0; } finally { st.flushing = null; }
  },
  /** Online: saved now (errors shown). No signal: waits on the phone (also shown on the board). */
  async tmSubmit(entry, label, quiet) {
    const st = this.tmState();
    if (navigator.onLine) {
      try {
        const res = await syncService.apiCall('TM_SUBMIT', { entries: [entry] });
        const r = res.results[0];
        if (!r.ok) { this.showToast(r.error, 'error'); return null; }
        if (!quiet) this.showToast(`${label} saved.${r.rn ? ' ' + r.rn : ''}`, 'success');
        st.loadedAt = 0;
        return r;
      } catch (err) { if (err.code !== 'NETWORK' && err.code !== 'OFFLINE') { this.showToast(err.message, 'error'); return null; } }
    }
    st.queue = (await db.getSetting('tm:queue', null)) || [];
    st.queue.push({ entry, label, savedAt: new Date().toISOString() });
    await db.setSetting('tm:queue', st.queue);
    // show it on this phone at once
    this.tmApplyLocal(entry);
    this.showToast(`${label} saved on this phone. It is sent when there is signal.`, 'warning');
    return { queued: true };
  },
  tmApplyLocal(en) {
    const d = this.tmState().data;
    if (!d) return;
    const r = (d.requests || []).find((x) => x.rn === en.rn);
    if (en.kind === 'travel' && r) Object.assign(r, { delivery: en.delivery, dep: en.dep, arr: en.arr, fdep: en.fdep, ret: en.ret, dbl: en.dbl, stops: en.stops || [], km: en.km, route: en.route, status: r.status === 'Received' ? r.status : en.ret ? 'Returned' : en.dep ? 'On the road' : r.status, pending: true });
    if (en.kind === 'receive' && r) Object.assign(r, { status: 'Received', received: en.date, receivedTime: en.time, qtyReceived: en.qty, finalStatus: en.finalStatus, pending: true });
    if (en.kind === 'request') d.requests.push({ rn: '(waiting) ' + en.entryId.slice(-4), status: 'Requested', date: en.date, requester: auth.getEmployeeName(), material: en.material, qty: en.qty, unit: en.unit, origin: en.origin, destination: en.destination, desc: en.desc, link: en.link, stops: [], pending: true });
    db.setSetting('tm:data', d);
  },
  async tmRemoveQueued(id) {
    if (!confirm('Remove this entry from the phone? It was not saved on the server.')) return;
    const st = this.tmState();
    st.queue = ((await db.getSetting('tm:queue', null)) || []).filter((x) => x.entry.entryId !== id);
    await db.setSetting('tm:queue', st.queue);
    this.tmRender();
  },
  async tmSyncNow() { const n = await this.tmFlush(); await this.tmLoad(true); this.showToast(n ? `${n} sent.` : 'Up to date.', n ? 'success' : 'info'); this.tmRender(); },

  /* ---------------- page ---------------- */

  async renderTravelView(container, tab) {
    const st = this.tmState();
    if (tab) st.tab = tab;
    if (!this.tmTabs().some((t) => t[0] === st.tab)) st.tab = 'board';
    container.innerHTML = `<div class="prod-root pm-root"><div class="pr-loading">Loading Travel Monitoring…</div></div>`;
    try { await this.tmLoad(); } catch (err) {
      container.innerHTML = `<div class="prod-root pm-root"><div class="pr-card pr-pad"><b>Travel Monitoring</b><p class="pr-cap">${this.esc(err.message)}</p></div></div>`;
      return;
    }
    this.tmRender();
  },

  tmRender() {
    const root = document.getElementById('view-content-root');
    if (!root || !String(this.currentView || '').startsWith('travel')) return;
    const st = this.tmState(), e = (v) => this.esc(v), pend = st.queue || [];
    let body;
    if (!st.data) body = `<div class="pr-card pr-pad"><b>No data on this phone yet.</b><p class="pr-cap">Connect to the internet once to load Travel Monitoring.</p></div>`;
    else body = ({ board: () => this.tmBoardHtml(), req: () => this.tmReqHtml(), sch: () => this.tmSchHtml(), trv: () => this.tmTrvHtml(), rcv: () => this.tmRcvHtml(), mat: () => this.tmMatHtml(), tra: () => this.tmTraHtml(), trips: () => this.tmTripsHtml() }[st.tab] || (() => this.tmBoardHtml()))();
    root.innerHTML = `<div class="prod-root pm-root tm-root">
      <div class="pr-tabs" role="tablist">${this.tmTabs().map(([k, ic, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" class="${st.tab === k ? 'on' : ''}" onclick="app.navigateTo('travel:${k}')">${ic} ${e(l)}</button>`).join('')}</div>
      ${pend.length ? `<div class="pr-pending ${pend.some((q) => q.error) ? 'bad' : ''}"><div><b>${pend.length} entr${pend.length === 1 ? 'y' : 'ies'} waiting on this phone</b>
        ${pend.map((q) => `<div class="pr-pq"><span>${e(q.label)}</span>${q.error ? `<span class="pr-err">${e(q.error)}</span><button type="button" class="pr-x" onclick="app.tmRemoveQueued('${e(q.entry.entryId)}')">Remove</button>` : ''}</div>`).join('')}</div>
        <button type="button" class="pr-btn" onclick="app.tmSyncNow()">Sync now</button></div>` : ''}
      ${body}
      ${st.data ? `<p class="pr-cap pr-foot">Data from ${e(new Date(st.data.serverTime || Date.now()).toLocaleString())}${navigator.onLine ? '' : ' · offline'}</p>` : ''}
    </div>`;
    if (st.tab === 'trv') this.tmTotals();
    if (st.tab === 'sch') this.tmSchVehicle();
    if (st.tab === 'tra') this.tmTraceRun();
  },

  tmTicket(r) {
    const e = (v) => this.esc(v);
    if (!r) return '<p class="pr-cap">Choose a request.</p>';
    const veh = [r.tractor, r.trailer && 'trailer ' + r.trailer, r.truck].filter(Boolean).join(' + ');
    return `<div class="pr-lot-box"><small>Request Number</small><b>${e(r.rn)}</b>
      <div class="tm-kv"><span>Material</span><span>${e(r.material)} · <b>${e(r.qty)} ${e(r.unit)}</b></span><span>From → to</span><span>${e(r.origin)} → ${e(r.destination)}</span>
      ${r.desc ? `<span>Description</span><span>${e(r.desc)}</span>` : ''}${r.link ? `<span>Linked to</span><span><span class="pm-tag">${e(r.link)}</span></span>` : ''}
      <span>Requested</span><span>${e(this.prodShort(r.date))} · ${e(r.requester)}</span>
      ${r.driver ? `<span>Vehicle</span><span>${e(r.vehicle)} ${e(veh)}</span><span>Driver</span><span>${e(r.driver)} · ${e(this.prodShort(r.scheduled))}</span>` : ''}
      <span>Status</span><span>${this.tmPill(r)}</span></div></div>`;
  },
  tmPill(r) {
    const s = this.tmStage(r);
    return `<span class="pr-pill ${s === -1 ? 'out' : s === 2 ? 'low' : s === 4 ? 'ok pm-ready' : ''}">${s === 2 ? '🚜 ' : ''}${this.esc(r.status || 'Requested')}${r.pending ? ' · on phone' : ''}</span>`;
  },

  /* ---------------- board ---------------- */

  tmBoardHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    const reqs = (d.requests || []).slice().sort((a, b) => String(b.date + b.rn).localeCompare(a.date + a.rn));
    const declined = reqs.filter((r) => r.status === 'Declined');
    const col = (i) => reqs.filter((r) => this.tmStage(r) === i);
    const card = (r) => `<button type="button" class="tm-tk" onclick="app.tmOpen('${e(r.rn)}')"><span class="pm-tag">${e(r.rn)}</span> <b>${e(r.material)}</b> · ${e(r.qty)} ${e(r.unit)}
      <small>${e(r.origin)} → ${e(r.destination)}${r.driver ? ' · 🚜 ' + e(r.driver) : ''}${r.scheduled && this.tmStage(r) === 1 ? ' · ' + e(this.prodShort(r.scheduled)) : ''}</small></button>`;
    return `<div class="tm-board">${TM_STAGES.map(([l, c], i) => { const list = col(i); return `<div class="tm-col ${c}"><h3>${i === 2 ? '🚜 ' : ''}${l}<b>${list.length}</b></h3>${list.slice(0, 30).map(card).join('') || '<p class="pr-cap" style="margin:0">—</p>'}${list.length > 30 ? `<p class="pr-cap">+${list.length - 30} more</p>` : ''}</div>`; }).join('')}</div>
      ${declined.length ? `<details class="pr-lot"><summary><b>Declined</b><span class="pr-cap">${declined.length}</span><span></span></summary><div class="pr-lb">${declined.map((r) => `<div>${card(r)}<p class="pr-cap">${e(r.declined)}</p></div>`).join('')}</div></details>` : ''}
      ${this.tmIsDriver() ? '<p class="pr-cap">You see the trips assigned to you. Tap a trip to open its travel log.</p>' : ''}
      ${!this.tmIsDriver() ? `<div class="pr-row"><button type="button" class="pr-btn" onclick="app.navigateTo('travel:req')">📝 New delivery request</button></div>` : ''}`;
  },
  tmOpen(rn) {
    const st = this.tmState(), r = (st.data.requests || []).find((x) => x.rn === rn);
    st.rn = rn; st.stops = null;
    const s = r ? this.tmStage(r) : 0;
    const tab = this.tmIsDriver() ? (s >= 1 && s <= 3 ? 'trv' : 'tra') : s === 0 && this.tmCanSchedule() ? 'sch' : (s === 2 || s === 3) && !this.tmIsDriver() ? 'rcv' : 'tra';
    this.navigateTo('travel:' + tab);
  },

  /* ---------------- request ---------------- */

  tmReqHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    const mats = (d.materials || []).filter((m) => m.status !== 'Inactive');
    const mine = (d.requests || []).filter((r) => r.requester === auth.getEmployeeName()).slice(-6).reverse();
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('📝', 'Delivery request', 'Schedule of delivery · the Request Number is made when you send it', auth.getUserRole())}
      <form class="pr-body" onsubmit="event.preventDefault(); app.tmReqSubmit();" autocomplete="off"><div class="pr-fields">
        <label>Date requested *<input type="date" id="tm-r-date" value="${this.prodToday()}"></label><label>Requester<input value="${e(auth.getEmployeeName())}" readonly></label>
        <label class="full">Description of request<input id="tm-r-desc" maxlength="300" placeholder="e.g. BOF for Farm 3 fertilizing"></label>
        <label>Origin *<input id="tm-r-from" list="tm-places" placeholder="e.g. Production House"></label><label>Destination *<input id="tm-r-to" list="tm-places" placeholder="e.g. Farm 3 Block 2"></label>
        <datalist id="tm-places">${(d.places || []).map((p) => `<option value="${e(p)}">`).join('')}</datalist>
        <label class="full">Materials *<select id="tm-r-mat" onchange="app.tmReqMat()">${mats.map((m) => `<option value="${e(m.name)}" data-unit="${e(m.unit)}">${e(m.name)} · ${e(m.category)}</option>`).join('')}</select></label>
        <label>Quantity *<input id="tm-r-qty" inputmode="decimal"></label><label>Unit<input id="tm-r-unit" maxlength="20"></label>
        <label class="full">Link to <em>(lot or batch code, for traceability)</em><input id="tm-r-link" list="tm-links" placeholder="e.g. BOF01122026-B036 or 210P4410B126"><datalist id="tm-links">${(d.links || []).map((l) => `<option value="${e(l.code)}">${e(l.label)}</option>`).join('')}</datalist></label>
      </div><button class="pr-btn" type="submit">Send request</button></form></div>
      <div class="pr-card">${this.prodHead('🕘', 'My requests', 'Last 6')}<div class="pr-body pr-mv big">${mine.map((r) => `<div><span>${e(this.prodShort(r.date))}</span><span><span class="pm-tag">${e(r.rn)}</span><br><small class="pr-cap">${e(r.material)} · ${e(r.qty)} ${e(r.unit)} → ${e(r.destination)}</small></span><span>${this.tmPill(r)}</span></div>`).join('') || '<p class="pr-cap">None yet.</p>'}</div></div></div>`;
  },
  tmReqMat() {
    const sel = document.getElementById('tm-r-mat'), u = document.getElementById('tm-r-unit');
    if (sel && u) u.value = (sel.selectedOptions[0] && sel.selectedOptions[0].dataset.unit) || '';
  },
  async tmReqSubmit() {
    const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    if (!v('tm-r-from') || !v('tm-r-to')) { this.showToast('Type the origin and the destination.', 'warning'); return; }
    if (!(parseFloat(v('tm-r-qty')) > 0)) { this.showToast('Type the quantity.', 'warning'); return; }
    const entry = { entryId: this.prodNewId('TQ'), kind: 'request', date: v('tm-r-date'), desc: v('tm-r-desc'), origin: v('tm-r-from'), destination: v('tm-r-to'), material: v('tm-r-mat'), qty: parseFloat(v('tm-r-qty')), unit: v('tm-r-unit'), link: v('tm-r-link').toUpperCase() };
    const r = await this.tmSubmit(entry, `Request ${entry.material} ${entry.qty} ${entry.unit}`);
    if (!r) return;
    await this.tmLoad(true);
    this.navigateTo('travel:board');
  },

  /* ---------------- scheduling ---------------- */

  tmSchHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    const open = (d.requests || []).filter((r) => ['Requested', 'Scheduled'].includes(r.status) && !r.pending);
    if (!open.some((r) => r.rn === st.rn)) st.rn = (open.find((r) => r.status === 'Requested') || open[0] || {}).rn || '';
    const r = open.find((x) => x.rn === st.rn);
    const L = d.lists || {};
    const upcoming = (d.requests || []).filter((x) => x.status === 'Scheduled').sort((a, b) => a.scheduled.localeCompare(b.scheduled));
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('🗓', 'Tractor scheduling', 'Approve the request and assign the vehicle and driver', 'Logistics')}
      <div class="pr-body">${open.length ? `<div class="pr-fields">
        <label class="full">Request Number<select onchange="app.tmPick(this.value)">${open.map((x) => `<option value="${e(x.rn)}" ${x.rn === st.rn ? 'selected' : ''}>${e(x.rn)} · ${e(x.material)} ${e(x.qty)} ${e(x.unit)} · ${e(x.destination)} (${e(x.status.toLowerCase())})</option>`).join('')}</select></label>
        <label>Date approved *<input type="date" id="tm-s-ap" value="${e(r.approved || this.prodToday())}"></label><label>Date scheduled *<input type="date" id="tm-s-sd" value="${e(r.scheduled || this.prodToday())}"></label>
        <label>Vehicle type<select id="tm-s-vt" onchange="app.tmSchVehicle()"><option ${r.vehicle !== 'Truck' ? 'selected' : ''}>Tractor</option><option ${r.vehicle === 'Truck' ? 'selected' : ''}>Truck</option></select></label>
        <label>Assigned driver *<select id="tm-s-drv"><option value="">—</option>${(d.drivers || []).map((x) => `<option value="${e(x.id)}" ${x.id === r.driverId ? 'selected' : ''}>${e(x.name)}</option>`).join('')}</select></label>
        <label class="tm-tr">Tractor number<select id="tm-s-tr"><option value="">—</option>${this.prodOpts(L.Tractor || [], r.tractor)}</select></label>
        <label class="tm-tr">Trailer number<select id="tm-s-tl"><option value="">—</option>${this.prodOpts(L.Trailer || [], r.trailer)}</select></label>
        <label class="tm-tk">Truck number<select id="tm-s-tk"><option value="">—</option>${this.prodOpts(L.Truck || [], r.truck)}</select></label></div>
        ${(d.drivers || []).length ? '' : '<p class="pr-found bad">No Driver accounts yet. Add users with the role “Driver” in User Management.</p>'}
        <div class="pr-row"><button type="button" class="pr-btn" onclick="app.tmSchSubmit()">${r.status === 'Scheduled' ? 'Save changes' : 'Approve &amp; schedule'}</button><button type="button" class="pr-btn o" onclick="app.tmDecline()">Decline</button></div>` : '<p class="pr-cap">No requests waiting. 👍</p>'}</div></div>
      <div class="pr-card">${this.prodHead('🎫', 'Trip ticket', '')}<div class="pr-body">${this.tmTicket(r)}</div></div></div>
      <div class="pr-card">${this.prodHead('📅', 'Schedule', 'Scheduled trips by date')}<div class="pr-body"><div class="pr-scroll"><table class="pr-inv"><thead><tr><th>Date</th><th>Request</th><th>Vehicle</th><th>Driver</th><th>From → to</th></tr></thead><tbody>
        ${upcoming.map((x) => `<tr><td>${e(this.prodShort(x.scheduled))}</td><td><span class="pm-tag">${e(x.rn)}</span></td><td>${e(x.vehicle)} ${e([x.tractor, x.trailer, x.truck].filter(Boolean).join(' + '))}</td><td>${e(x.driver)}</td><td>${e(x.origin)} → ${e(x.destination)}</td></tr>`).join('') || '<tr><td colspan="5" class="pr-cap">Nothing scheduled.</td></tr>'}</tbody></table></div></div></div>`;
  },
  tmPick(rn) { const st = this.tmState(); st.rn = rn; st.stops = null; this.tmRender(); },
  tmSchVehicle() {
    const vt = document.getElementById('tm-s-vt');
    if (!vt) return;
    const truck = vt.value === 'Truck';
    document.querySelectorAll('.tm-tr').forEach((x) => { x.hidden = truck; });
    document.querySelectorAll('.tm-tk').forEach((x) => { x.hidden = !truck; });
  },
  async tmSchSubmit() {
    const st = this.tmState(), v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    if (!v('tm-s-drv')) { this.showToast('Choose the driver.', 'warning'); return; }
    const entry = { entryId: this.prodNewId('TS'), kind: 'schedule', rn: st.rn, approved: v('tm-s-ap'), scheduled: v('tm-s-sd'), vehicle: v('tm-s-vt'), tractor: v('tm-s-tr'), trailer: v('tm-s-tl'), truck: v('tm-s-tk'), driverId: v('tm-s-drv') };
    const r = await this.tmSubmit(entry, `Schedule ${st.rn}`);
    if (!r) return;
    await this.tmLoad(true); this.tmRender();
  },
  async tmDecline() {
    const st = this.tmState();
    const reason = prompt(`Decline ${st.rn}? Reason:`, 'No vehicle available');
    if (reason === null) return;
    const r = await this.tmSubmit({ entryId: this.prodNewId('TD'), kind: 'decline', rn: st.rn, reason }, `Decline ${st.rn}`);
    if (!r) return;
    await this.tmLoad(true); this.tmRender();
  },

  /* ---------------- travel log (driver) ---------------- */

  tmTrvHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    const trips = (d.requests || []).filter((r) => ['Scheduled', 'On the road', 'Returned', 'Received'].includes(r.status) && (!this.tmIsDriver() || true))
      .filter((r) => r.status !== 'Received' || r.rn === st.rn || r.dep)
      .sort((a, b) => (a.status === 'Received') - (b.status === 'Received') || String(a.scheduled).localeCompare(b.scheduled));
    if (!trips.some((r) => r.rn === st.rn)) { st.rn = (trips.find((r) => r.status !== 'Received') || trips[0] || {}).rn || ''; st.stops = null; }
    const r = trips.find((x) => x.rn === st.rn);
    if (!r) return `<div class="pr-card pr-pad"><b>No trips assigned.</b><p class="pr-cap">Trips appear here when the Logistics Officer schedules them for you.</p></div>`;
    if (!st.stops) { st.stops = (r.stops || []).map((s) => ({ ...s })); st.dbl = r.dbl || 'No'; }
    const places = d.places || [];
    const btn = (k, ic, l, s) => `<button type="button" class="${r[k] ? 'done' : ''}" onclick="app.tmTap('${k}')">${ic} ${l}<small>${r[k] ? e(r[k]) + ' · tap again to change' : 'tap = now · ' + s}</small></button>`;
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('🚜', 'Travel log', 'Tap a button when it happens. Times can be corrected below.', 'Driver')}
      <div class="pr-body"><div class="pr-fields">
        <label class="full">Request Number${this.tmIsDriver() ? ' <em>(trips assigned to me)</em>' : ''}<select onchange="app.tmPick(this.value)">${trips.map((x) => `<option value="${e(x.rn)}" ${x.rn === r.rn ? 'selected' : ''}>${e(x.rn)} · ${e(x.material)} → ${e(x.destination)} · ${e(x.status.toLowerCase())}</option>`).join('')}</select></label>
        <label>Date of delivery<input type="date" id="tm-t-dd" value="${e(r.delivery || r.scheduled || this.prodToday())}"></label>
        <label>Double hauling <em>(goes on to other places before returning)</em><select id="tm-t-dbl" onchange="app.tmDbl(this.value)"><option ${st.dbl !== 'Yes' ? 'selected' : ''}>No</option><option ${st.dbl === 'Yes' ? 'selected' : ''}>Yes</option></select></label></div>
        <div class="tm-btns">${btn('dep', '🚜', 'Departure', 'left the origin')}${btn('arr', '📍', 'Field arrival', 'at the destination')}${btn('fdep', '↩', 'Field departure', 'left the field')}${btn('ret', '🏁', 'Return to origin', 'back at the origin')}</div>
        <div class="pr-fields"><label>Departure time<input type="time" id="tm-t-dep" value="${e(r.dep)}" oninput="app.tmTotals()"></label><label>Field arrival<input type="time" id="tm-t-arr" value="${e(r.arr)}" oninput="app.tmTotals()"></label>
          <label>Field departure<input type="time" id="tm-t-fdep" value="${e(r.fdep)}" oninput="app.tmTotals()"></label><label>Return time to origin<input type="time" id="tm-t-ret" value="${e(r.ret)}" oninput="app.tmTotals()"></label></div>
        ${st.dbl === 'Yes' ? `<div class="tm-stops"><b>🔁 Double hauling stops</b> <span class="pr-cap">after the first field, before going back</span>
          ${st.stops.map((s, i) => `<div class="pr-fields tm-stop"><label class="full">Stop ${i + 2} · place<input list="tm-places2" value="${e(s.place)}" oninput="app.tmStop(${i}, 'place', this.value)"></label>
            <label>Arrival<input type="time" value="${e(s.arr)}" oninput="app.tmStop(${i}, 'arr', this.value)"></label><label>Departure<input type="time" value="${e(s.dep)}" oninput="app.tmStop(${i}, 'dep', this.value)"></label>
            <label class="full">What was moved / unloaded<input value="${e(s.note)}" maxlength="200" oninput="app.tmStop(${i}, 'note', this.value)" placeholder="e.g. moved 15 sacks to Block 5"></label>
            <div class="full"><button type="button" class="pr-btn o sm" onclick="app.tmStopDel(${i})">✕ Remove stop</button></div></div>`).join('')}
          <datalist id="tm-places2">${places.map((p) => `<option value="${e(p)}">`).join('')}</datalist>
          <button type="button" class="pr-btn o sm" onclick="app.tmStopAdd()">➕ Add another stop</button></div>` : ''}
        <div class="pr-fields"><label>Total kilometre travelled<input id="tm-t-km" inputmode="decimal" value="${e(r.km)}" placeholder="odometer end − start"></label>
          <label class="full">Route<input id="tm-t-route" value="${e(r.route)}" maxlength="300" placeholder="e.g. Production House → Farm road 1 → Block 3"></label></div>
        <div class="tm-tot" id="tm-tot"></div>
        <button type="button" class="pr-btn" onclick="app.tmTrvSave()">💾 Save trip</button></div></div>
      <div class="pr-card">${this.prodHead('🎫', 'Trip ticket', '')}<div class="pr-body">${this.tmTicket(r)}</div></div></div>`;
  },
  tmDbl(v) { this.tmTrvKeep(); this.tmState().dbl = v; if (v === 'Yes' && !this.tmState().stops.length) this.tmState().stops.push({ place: '', arr: '', dep: '', note: '' }); this.tmRender(); },
  tmStop(i, k, v) { this.tmState().stops[i][k] = v; if (k !== 'place' && k !== 'note') this.tmTotals(); },
  tmStopAdd() { this.tmTrvKeep(); this.tmState().stops.push({ place: '', arr: '', dep: '', note: '' }); this.tmRender(); },
  tmStopDel(i) { this.tmTrvKeep(); this.tmState().stops.splice(i, 1); this.tmRender(); },
  /** keep typed times when the form is drawn again */
  tmTrvKeep() {
    const st = this.tmState(), r = (st.data.requests || []).find((x) => x.rn === st.rn);
    if (!r) return;
    const v = (id) => (document.getElementById(id) || {}).value;
    ['dep', 'arr', 'fdep', 'ret'].forEach((k) => { const x = v('tm-t-' + k); if (x !== undefined) r[k] = x; });
    if (v('tm-t-km') !== undefined) r.km = v('tm-t-km');
    if (v('tm-t-route') !== undefined) r.route = v('tm-t-route');
    if (v('tm-t-dd') !== undefined) r.delivery = v('tm-t-dd');
  },
  tmTotals() {
    const el = document.getElementById('tm-tot');
    if (!el) return;
    const st = this.tmState(), g = (k) => this.tmMin((document.getElementById('tm-t-' + k) || {}).value);
    const dep = g('dep'), arr = g('arr'), fd = g('fdep'), ret = g('ret');
    const seq = [{ a: arr, d: fd }].concat(st.dbl === 'Yes' ? (st.stops || []).map((s) => ({ a: this.tmMin(s.arr), d: this.tmMin(s.dep) })) : []);
    const total = dep != null && ret != null ? this.tmDiff(dep, ret) : null;
    let road = null, field = null;
    if (dep != null && ret != null && seq.every((s) => s.a != null && s.d != null)) {
      road = this.tmDiff(dep, seq[0].a); field = 0;
      seq.forEach((s, i) => { field += this.tmDiff(s.a, s.d); if (i) road += this.tmDiff(seq[i - 1].d, s.a); });
      road += this.tmDiff(seq[seq.length - 1].d, ret);
    }
    el.innerHTML = [[this.tmDur(total), 'Total time (out → back)'], [this.tmDur(road), 'Total time travelled (on the road)'], [this.tmDur(field), seq.length > 1 ? `Time at ${seq.length} stops` : 'Time at the field'], [this.tmDur(dep != null && arr != null ? this.tmDiff(dep, arr) : null), 'Origin → field']]
      .map(([v, l]) => `<div><b>${v}</b><small>${l}</small></div>`).join('');
  },
  async tmTap(k) {
    const inp = document.getElementById('tm-t-' + k);
    if (!inp) return;
    inp.value = this.tmNow();
    this.tmTotals();
    await this.tmTrvSave(true);
  },
  async tmTrvSave(quick) {
    const st = this.tmState(), v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    const km = v('tm-t-km');
    if (km && !(parseFloat(km) >= 0)) { this.showToast('Kilometre must be a number.', 'warning'); return; }
    const entry = { entryId: this.prodNewId('TT'), kind: 'travel', rn: st.rn, delivery: v('tm-t-dd'), dep: v('tm-t-dep'), arr: v('tm-t-arr'), fdep: v('tm-t-fdep'), ret: v('tm-t-ret'),
      dbl: st.dbl === 'Yes' ? 'Yes' : 'No', stops: st.dbl === 'Yes' ? st.stops.filter((s) => s.place || s.arr || s.dep || s.note) : [], km: km === '' ? '' : parseFloat(km), route: v('tm-t-route') };
    const r = await this.tmSubmit(entry, `Trip ${st.rn}`, quick);
    if (!r) return;
    if (quick && !r.queued) this.showToast(`${st.rn}: time saved.`, 'success');
    st.stops = null;
    if (!r.queued) await this.tmLoad(true);
    this.tmRender();
  },

  /* ---------------- receiving ---------------- */

  tmRcvHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    const open = (d.requests || []).filter((r) => ['Scheduled', 'On the road', 'Returned'].includes(r.status) && !r.pending);
    if (!open.some((r) => r.rn === st.rn)) st.rn = ((open.find((r) => r.status !== 'Scheduled') || open[0]) || {}).rn || '';
    const r = open.find((x) => x.rn === st.rn);
    const done = (d.requests || []).filter((x) => x.status === 'Received').slice(-8).reverse();
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('📥', 'Receiving', 'Field supervisor or planting team at the destination', auth.getUserRole())}
      <div class="pr-body">${r ? `<div class="pr-fields">
        <label class="full">Request Number<select onchange="app.tmPick(this.value)">${open.map((x) => `<option value="${e(x.rn)}" ${x.rn === r.rn ? 'selected' : ''}>${e(x.rn)} · ${e(x.material)} ${e(x.qty)} ${e(x.unit)} · ${e(x.destination)} (${e(x.status.toLowerCase())})</option>`).join('')}</select></label>
        <label>Date received *<input type="date" id="tm-c-date" value="${this.prodToday()}"></label><label>Time *<input type="time" id="tm-c-time" value="${this.tmNow()}"></label>
        <label>Quantity *<input id="tm-c-qty" inputmode="decimal" value="${e(r.qty)}"></label><label>Unit<input id="tm-c-unit" value="${e(r.unit)}" maxlength="20"></label>
        <label class="full">Final status<select id="tm-c-st"><option>Complete</option><option value="Partial">Partial – short / damaged</option><option>Rejected</option></select></label>
        <label class="full">Remarks<input id="tm-c-rem" maxlength="300" placeholder="e.g. 2 sacks torn"></label></div>
        <button type="button" class="pr-btn" onclick="app.tmRcvSubmit()">Save receiving</button>` : '<p class="pr-cap">No deliveries on the way.</p>'}</div></div>
      <div class="pr-card">${this.prodHead('🎫', 'Trip ticket', '')}<div class="pr-body">${this.tmTicket(r)}
        <div class="pr-sub">Received lately</div><div class="pr-mv big">${done.map((x) => `<div><span>${e(this.prodShort(x.received))}</span><span><span class="pm-tag">${e(x.rn)}</span><br><small class="pr-cap">${e(x.material)} · ${e(x.qtyReceived)}/${e(x.qty)} ${e(x.unit)}</small></span><span class="pr-pill ${x.finalStatus === 'Complete' ? 'ok' : 'low'}">${e(x.finalStatus)}</span></div>`).join('') || '<p class="pr-cap">Nothing yet.</p>'}</div></div></div></div>`;
  },
  async tmRcvSubmit() {
    const st = this.tmState(), v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    if (!(parseFloat(v('tm-c-qty')) >= 0) || v('tm-c-qty') === '') { this.showToast('Type the quantity received.', 'warning'); return; }
    const entry = { entryId: this.prodNewId('TC'), kind: 'receive', rn: st.rn, date: v('tm-c-date'), time: v('tm-c-time'), qty: parseFloat(v('tm-c-qty')), unit: v('tm-c-unit'), finalStatus: v('tm-c-st'), remarks: v('tm-c-rem') };
    const r = await this.tmSubmit(entry, `Receiving ${st.rn}`);
    if (!r) return;
    if (!r.queued) await this.tmLoad(true);
    this.tmRender();
  },

  /* ---------------- materials & lists ---------------- */

  tmMatHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    const ed = st.matEdit ? (d.materials || []).find((m) => m.name === st.matEdit) : null;
    const L = d.lists || {};
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('📦', 'Materials for travel monitoring', 'The list the Request form picks from', 'Logistics')}<div class="pr-body">
      <div class="pr-scroll tall"><table class="pr-inv"><thead><tr><th>Material</th><th>Category</th><th>Unit</th><th>Traceable with</th><th></th></tr></thead><tbody>
      ${(d.materials || []).map((m) => `<tr class="${m.status === 'Inactive' ? 'tm-off' : ''}"><td><b>${e(m.name)}</b>${m.status === 'Inactive' ? ' <span class="pr-pill">inactive</span>' : ''}</td><td><span class="pr-pill">${e(m.category)}</span></td><td>${e(m.unit)}</td><td>${e(m.traceable)}</td><td><button type="button" class="pr-x ed" onclick="app.tmMatEdit('${e(m.name).replace(/'/g, '&#39;')}')">✏️</button></td></tr>`).join('')}</tbody></table></div>
      <form class="pr-fields" style="margin-top:12px" onsubmit="event.preventDefault(); app.tmMatSave();">
        <div class="full pr-sub" style="margin:0">${ed ? 'Edit ' + e(ed.name) : 'Add a material'}</div>
        <label class="full">Material<input id="tm-m-name" maxlength="80" value="${e(ed ? ed.name : '')}" placeholder="e.g. Seaweed Liquid Fertilizer"></label>
        <label>Category<select id="tm-m-cat">${this.prodOpts(d.categories || [], ed ? ed.category : 'Other')}</select></label>
        <label>Unit<input id="tm-m-unit" maxlength="20" value="${e(ed ? ed.unit : '')}" placeholder="pc, sack, L, kg"></label>
        <label>Traceable with<select id="tm-m-tr">${this.prodOpts(['', 'Production lot', 'Planting Materials batch'], ed ? ed.traceable : '')}</select></label>
        <label>Status<select id="tm-m-st"><option ${!ed || ed.status !== 'Inactive' ? 'selected' : ''}>Active</option><option ${ed && ed.status === 'Inactive' ? 'selected' : ''}>Inactive</option></select></label>
        <div class="full pr-row"><button class="pr-btn" type="submit">${ed ? 'Save changes' : '+ Add material'}</button>${ed ? '<button type="button" class="pr-btn o" onclick="app.tmMatEdit(null)">Cancel</button>' : ''}</div></form></div></div>
      <div class="pr-card">${this.prodHead('📋', 'Places and vehicles', 'One per line')}<div class="pr-body">
        ${[['Place', 'Origins / destinations (farms & blocks are added automatically)'], ['Tractor', 'Tractor numbers'], ['Trailer', 'Trailer numbers'], ['Truck', 'Truck numbers']].map(([n, h]) => `<details class="pr-lot"><summary><b>${n}</b><span class="pr-cap">${h}</span><span class="bl">${(L[n] || []).length}</span></summary>
          <div class="pr-lb"><textarea id="tm-list-${n}" rows="5">${e((L[n] || []).join('\n'))}</textarea><button type="button" class="pr-btn sm" onclick="app.tmListSave('${n}')">Save ${n}</button></div></details>`).join('')}
        <p class="pr-cap">Drivers are the users with the role “Driver” (User Management).</p></div></div></div>`;
  },
  tmMatEdit(n) { this.tmState().matEdit = n; this.tmRender(); },
  async tmMatSave() {
    const st = this.tmState(), v = (id) => ((document.getElementById(id) || {}).value || '').trim();
    if (!v('tm-m-name')) { this.showToast('Type the material name.', 'warning'); return; }
    try {
      const res = await syncService.apiCall('TM_SAVE_MATERIAL', { material: { name: v('tm-m-name'), original: st.matEdit || '', category: v('tm-m-cat'), unit: v('tm-m-unit'), traceable: v('tm-m-tr'), status: v('tm-m-st'), isNew: !st.matEdit } });
      this.showToast(res.message, 'success'); st.matEdit = null; await this.tmLoad(true); this.tmRender();
    } catch (err) { this.showToast(err.message, 'error'); }
  },
  async tmListSave(n) {
    const values = document.getElementById('tm-list-' + n).value.split('\n').map((s) => s.trim()).filter(Boolean);
    try { const res = await syncService.apiCall('TM_SAVE_LIST', { list: n, values }); this.showToast(res.message, 'success'); await this.tmLoad(true); this.tmRender(); }
    catch (err) { this.showToast(err.message, 'error'); }
  },

  /* ---------------- trace ---------------- */

  tmTraHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    const all = (d.requests || []).slice().sort((a, b) => String(b.date + b.rn).localeCompare(a.date + a.rn));
    if (!st.rn && all[0]) st.rn = all[0].rn;
    return `<div class="pr-card">${this.prodHead('🔎', 'Trace', 'Every step of one Request Number, with the time between steps')}<div class="pr-body">
      <div class="pr-filt" style="margin-top:0"><input id="tm-q" list="tm-rns" value="${e(st.rn)}" placeholder="Request Number or lot / batch code" oninput="app.tmTraceInput(this.value)" style="flex:1 1 260px;text-transform:uppercase">
      <datalist id="tm-rns">${all.map((r) => `<option value="${e(r.rn)}">${e(r.material)} → ${e(r.destination)}</option>`).join('')}</datalist></div><div id="tm-t-out"></div></div></div>`;
  },
  tmTraceInput(v) { this.tmState().rn = String(v || '').trim().toUpperCase(); clearTimeout(this._tmT); this._tmT = setTimeout(() => this.tmTraceRun(), 250); },
  tmTraceRun() {
    const out = document.getElementById('tm-t-out');
    if (!out) return;
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v), q = String(st.rn || '').toUpperCase();
    let list = (d.requests || []).filter((r) => r.rn.toUpperCase() === q);
    if (!list.length && q.length >= 4) list = (d.requests || []).filter((r) => String(r.link || '').toUpperCase().includes(q));
    if (!list.length) { out.innerHTML = '<p class="pr-cap">Type a Request Number (e.g. TR-2026-0001), or a lot / batch code to find its trips.</p>'; return; }
    const M = (t) => this.tmMin(t), D = (a, b) => this.tmDur(a && b ? this.tmDiff(M(a), M(b)) : null);
    out.innerHTML = list.map((r) => {
      const seq = [{ place: r.destination, arr: r.arr, dep: r.fdep, first: true }].concat(r.dbl === 'Yes' ? r.stops || [] : []);
      const steps = [];
      steps.push(`<div class="pm-st"><h4>📝 Requested ${e(this.pmDate(r.date))} · <span class="pm-tag">${e(r.rn)}</span></h4><p>${[e(r.requester), e(r.desc), `${e(r.material)} ${e(r.qty)} ${e(r.unit)}`, r.link ? 'linked ' + e(r.link) : ''].filter(Boolean).join(' · ')}</p></div>`);
      if (r.status === 'Declined') steps.push(`<div class="pm-st"><h4>✕ Declined</h4><p>${e(r.declined)}</p></div>`);
      if (r.approved) steps.push(`<div class="pm-st"><h4>🗓 Approved ${e(this.pmDate(r.approved))} · scheduled ${e(this.pmDate(r.scheduled))}</h4><p>${e(r.vehicle)} ${e([r.tractor, r.trailer && 'trailer ' + r.trailer, r.truck].filter(Boolean).join(' + '))} · driver ${e(r.driver)} · by ${e(r.scheduledBy)}</p></div>`);
      if (r.dep) steps.push(`<div class="pm-st"><h4>🚜 Departed ${e(r.origin)} ${e(r.dep)}${r.delivery ? ' · ' + e(this.pmDate(r.delivery)) : ''}</h4><p>${r.route ? 'Route: ' + e(r.route) : ''}</p></div>`);
      let prev = r.dep;
      seq.forEach((s, i) => {
        if (!s.arr && !s.dep) return;
        if (prev && s.arr) steps.push(`<span class="tm-dur">⏱ ${D(prev, s.arr)} on the road</span>`);
        steps.push(`<div class="pm-st"><h4>📍 ${i ? 'Stop ' + (i + 1) + ': ' : 'Field arrival: '}${e(s.place)} ${e(s.arr)}${s.dep ? ' → left ' + e(s.dep) : ''}</h4><p>${s.arr && s.dep ? D(s.arr, s.dep) + ' there' : ''}${s.note ? ' · ' + e(s.note) : ''}${i === 0 && r.dbl === 'Yes' ? ' · double hauling' : ''}</p></div>`);
        prev = s.dep || s.arr;
      });
      if (r.ret) { if (prev) steps.push(`<span class="tm-dur">⏱ ${D(prev, r.ret)} on the road</span>`); steps.push(`<div class="pm-st"><h4>🏁 Back at ${e(r.origin)} ${e(r.ret)}</h4><p>${r.km !== '' ? e(r.km) + ' km in total' : ''}</p></div>`); }
      if (r.received) steps.push(`<div class="pm-st"><h4>📥 Received ${e(this.pmDate(r.received))} ${e(r.receivedTime)}</h4><p>${e(r.qtyReceived)} of ${e(r.qty)} ${e(r.unitReceived || r.unit)} · ${e(r.finalStatus)} · ${e(r.receivedBy)}${r.remarks ? ' · ' + e(r.remarks) : ''}</p></div>`);
      return `<div class="pm-gen"><div class="pm-gh"><span class="pm-tag">${e(r.rn)}</span> ${e(r.material)} · ${e(r.origin)} → ${e(r.destination)} ${this.tmPill(r)}</div>
        <div class="tm-tot"><div><b>${this.tmDur(r.totalMin)}</b><small>Total time</small></div><div><b>${this.tmDur(r.travelMin)}</b><small>Time travelled</small></div><div><b>${r.km !== '' ? e(r.km) + ' km' : '—'}</b><small>Kilometres</small></div><div><b>${r.received ? e(r.qtyReceived) + ' / ' + e(r.qty) : '—'}</b><small>Received / sent</small></div></div>
        <div class="pm-tl">${steps.join('')}</div></div>`;
    }).join('');
  },

  tmNavHtml() {
    const v = String(this.currentView || ''), tab = v.startsWith('travel') ? (v.split(':')[1] || 'board') : '';
    return `<div class="nav-section-title">Travel Monitoring</div>` + this.tmTabs().map(([k, ic, l]) =>
      `<div class="nav-link ${tab === k ? 'active' : ''}" onclick="app.navigateTo('travel:${k}')"><span style="width:18px;text-align:center;">${ic}</span><span>${this.esc(l)}</span></div>`).join('');
  }
});

/* ===== hooks ===== */
(function () {
  const origNav = FarmOpsApp.prototype.renderNavLinks;
  FarmOpsApp.prototype.renderNavLinks = function (...args) {
    const res = origNav.apply(this, args);
    try {
      const side = document.getElementById('sidebar-nav-links');
      if (!side || !this.tmAllowed()) return res;
      if (this.tmOnly()) {
        const keep = [...side.querySelectorAll('.nav-link')].filter((n) => /'(sync|settings|profile)'/.test(n.getAttribute('onclick') || ''));
        side.innerHTML = this.tmNavHtml() + '<div class="nav-section-title">System</div>';
        keep.forEach((n) => side.appendChild(n));
        const bottom = document.getElementById('bottom-nav-links');
        const v = String(this.currentView || ''), tab = v.startsWith('travel') ? (v.split(':')[1] || 'board') : '';
        if (bottom) bottom.innerHTML = this.tmTabs().slice(0, 4).map(([k, ic, l]) => `<div class="bottom-nav-item ${tab === k ? 'active' : ''}" onclick="app.navigateTo('travel:${k}')"><span style="font-size:18px;line-height:20px;">${ic}</span><span>${this.esc(l.split(' ')[0])}</span></div>`).join('');
      } else {
        const sys = [...side.querySelectorAll('.nav-section-title')].find((t) => /System/.test(t.textContent));
        if (sys) sys.insertAdjacentHTML('beforebegin', this.tmNavHtml()); else side.insertAdjacentHTML('beforeend', this.tmNavHtml());
      }
    } catch (err) { console.warn('[Travel] nav', err); }
    return res;
  };

  const origGo = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (viewName, ...rest) {
    let v = String(viewName || '');
    if (this.tmOnly() && !v.startsWith('travel') && !v.startsWith('messages') && !['profile', 'settings', 'sync'].includes(v)) v = 'travel:board';
    if (!v.startsWith('travel')) return origGo.call(this, v, ...rest);
    if (!this.tmAllowed()) { this.showToast('Travel Monitoring is not available for your role.', 'warning'); return origGo.call(this, 'dashboard'); }
    const tab = v.split(':')[1] || this.tmState().tab || 'board';
    this.currentView = 'travel:' + tab;
    this.closeSidebar();
    this.renderNavLinks();
    const titleEl = document.getElementById('page-title-text');
    if (titleEl) titleEl.textContent = 'Travel Monitoring · ' + ((this.tmTabs().find((t) => t[0] === tab) || [])[2] || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await this.renderTravelView(document.getElementById('view-content-root'), tab);
  };

  const origSync = syncService.syncPendingRecords.bind(syncService);
  syncService.syncPendingRecords = async function () {
    const res = await origSync();
    if (typeof app !== 'undefined' && app.tmAllowed && app.tmAllowed()) {
      app.tmFlush().then((n) => { if (n && String(app.currentView).startsWith('travel')) app.tmLoad(true).then(() => app.tmRender()); }).catch(() => {});
    }
    return res;
  };
  window.addEventListener('online', () => setTimeout(() => {
    if (typeof app === 'undefined' || !app.tmAllowed || !app.tmAllowed()) return;
    app.tmFlush().then(() => { if (String(app.currentView).startsWith('travel')) app.tmLoad(true).then(() => app.tmRender()); });
  }, 3000));

  const css = `
  .tm-root .tm-board { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; margin-bottom:14px; }
  @media (max-width:900px) { .tm-root .tm-board { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  @media (max-width:460px) { .tm-root .tm-board { grid-template-columns:minmax(0,1fr); } }
  .tm-root .tm-col { background:var(--pcard); border:1px solid var(--pedge); border-radius:14px; padding:10px; }
  .tm-root .tm-col.mv { background:color-mix(in srgb,var(--pmu) 26%,var(--pcard)); }
  .tm-root .tm-col h3 { margin:0 0 8px; font-size:13.5px; display:flex; justify-content:space-between; gap:6px; } .tm-root .tm-col h3 b { background:var(--ptint); border-radius:99px; padding:0 8px; }
  .tm-root .tm-tk { display:block; width:100%; text-align:left; border:1px solid var(--pedge); border-radius:10px; padding:7px 9px; margin-bottom:6px; background:var(--pe); color:var(--pink); font:inherit; font-size:13px; cursor:pointer; }
  .tm-root .tm-tk:hover { border-color:var(--pm); } .tm-root .tm-tk small { display:block; color:var(--pmut); font-size:12px; margin-top:2px; }
  .tm-root .tm-kv { display:grid; grid-template-columns:auto minmax(0,1fr); gap:3px 12px; font-size:13.5px; margin-top:8px; } .tm-root .tm-kv > span:nth-child(odd) { color:var(--pmut); }
  .tm-root .tm-btns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; margin:12px 0 4px; }
  .tm-root .tm-btns button { border:2px solid var(--pm); background:var(--pe); color:var(--pink); border-radius:14px; padding:12px; font:inherit; font-weight:800; font-size:16px; cursor:pointer; min-height:70px; text-align:left; }
  .tm-root .tm-btns button small { display:block; font-weight:500; font-size:12.5px; color:var(--pmut); }
  .tm-root .tm-btns button.done { background:var(--pm); color:#F5ECCB; } .tm-root .tm-btns button.done small { color:#dfe8d8; }
  html[data-mode="dark"] .tm-root .tm-btns button { border-color:var(--ptx); }
  .tm-root .tm-stops { margin-top:12px; border:1px dashed var(--pedge); border-radius:12px; padding:8px 10px 12px; background:var(--pe); }
  .tm-root .tm-stop { border-top:1px solid var(--pedge); margin-top:8px; padding-top:2px; }
  .tm-root .tm-tot { display:grid; grid-template-columns:repeat(auto-fit,minmax(8.5em,1fr)); gap:8px; margin-top:12px; }
  .tm-root .tm-tot div { background:var(--ptint); border-radius:12px; padding:8px 10px; } .tm-root .tm-tot b { display:block; font-size:20px; } .tm-root .tm-tot small { color:var(--pmut); font-size:12.5px; }
  .tm-root .tm-dur { display:inline-block; margin:0 0 10px -6px; font-size:12px; font-weight:700; color:var(--ptx); background:var(--ptint); border-radius:99px; padding:1px 9px; }
  .tm-root tr.tm-off td { opacity:.55; }
  `;
  const st = document.createElement('style');
  st.id = 'tm-style';
  st.textContent = css;
  document.head.appendChild(st);
})();
