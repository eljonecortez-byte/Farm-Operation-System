/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Trip route, kilometres & speed (v5.5.0; v5.6.1 resume / live update fix) — part of Travel Monitoring
 *
 *  GPS records on the driver's phone ONLY while the vehicle is moving:
 *     🚜 Departure → 📍 Field arrival            = leg 1
 *     ↩ Field departure → 📍 next stop / 🏁 Return = leg 2, 3 …   (double hauling = more legs)
 *  Between legs (unloading) the app can be closed. While recording, FarmOps must stay on screen
 *  (phones stop GPS for web apps in the background); the screen is kept on. If the app was closed
 *  while moving, recording continues when it is opened again and the missing part is marked as a gap.
 *
 *  Each leg: Kilometer, Duration, Max Speed (km/h), Avg Speed (km/h). Saved on the phone first,
 *  then sent (TM_SUBMIT kind 'track') to the TmTracks sheet. Totals go to TmRequests.
 *  🗺 Trips tab: every trip with the four numbers and a route map (OpenStreetMap, needs internet),
 *  Download KML (Google Earth / Google My Maps) and Open in Google Maps.
 */

const TM_GPS = {
  maxAcc: 50,        // m: fixes less exact than this are skipped
  minStep: 10,       // m: a point is kept after moving at least this far
  maxKmh: 130,       // km/h: anything faster is a GPS jump
  gapSec: 90,        // s without points + moved > gapM = gap (app was closed)
  gapM: 300,
  saveEvery: 15000,  // ms: save the track on the phone
  sendEvery: 300000  // ms: send the running leg when online (in case the phone dies)
};
const TM_LEG_COLORS = ['#1E3B2F', '#c99a00', '#2e9e5b', '#8a4fbf', '#d0562c', '#2f6db5', '#7a6a2a'];

Object.assign(FarmOpsApp.prototype, {

  /* ---------------- maths ---------------- */

  tmHav(a, b) {
    const R = 6371000, r = Math.PI / 180;
    const dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  },
  tmEnc(pts) {
    let out = '', pla = 0, plo = 0;
    const enc = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
    pts.forEach((p) => { const la = Math.round(p[0] * 1e5), lo = Math.round(p[1] * 1e5); out += enc(la - pla) + enc(lo - plo); pla = la; plo = lo; });
    return out;
  },
  tmDec(str) {
    const pts = []; let i = 0, la = 0, lo = 0;
    const next = () => { let r = 0, s = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20 && i <= str.length); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < str.length) { la += next(); lo += next(); pts.push([la / 1e5, lo / 1e5]); }
    return pts;
  },
  /** Fewer points for upload; keeps the given indexes (gaps, max speed). Returns { pts, map } where map[old] = new index. */
  tmThin(pts, keep, tol) {
    const n = pts.length; if (n < 3) return { pts: pts.slice(), map: pts.map((_, i) => i) };
    const k = new Uint8Array(n); k[0] = k[n - 1] = 1; (keep || []).forEach((i) => { if (i >= 0 && i < n) k[i] = 1; });
    const mPer = 111320, cos = Math.cos(pts[0][0] * Math.PI / 180);
    const xy = pts.map((p) => [p[1] * mPer * cos, p[0] * mPer]);
    const stack = [];
    for (let a = 0, b = 1; b < n; b++) if (k[b]) { stack.push([a, b]); a = b; }
    while (stack.length) {
      const [a, b] = stack.pop(); if (b - a < 2) continue;
      const [x1, y1] = xy[a], [x2, y2] = xy[b], dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
      let md = -1, mi = -1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * xy[i][0] - dx * xy[i][1] + x2 * y1 - y2 * x1) / L; if (d > md) { md = d; mi = i; } }
      if (md > tol) { k[mi] = 1; stack.push([a, mi], [mi, b]); }
    }
    const out = [], map = new Array(n); let j = -1;
    for (let i = 0; i < n; i++) { if (k[i]) { out.push(pts[i]); j++; } map[i] = Math.max(0, j); }
    return { pts: out, map };
  },
  tmLegPack(l) {
    let tol = 3, r, s;
    do { r = this.tmThin(l.pts, (l.gaps || []).concat([l.maxAt || 0]), tol); s = this.tmEnc(r.pts); tol *= 2; } while (s.length > 45000 && tol < 5000);
    return { leg: l.leg, from: l.from, to: l.to, start: l.start, end: l.end || '', km: +(l.km / 1000).toFixed(3), maxSpd: +(l.maxSpd || 0).toFixed(1),
      gapKm: +((l.gapM || 0) / 1000).toFixed(3), pts: s, gaps: (l.gaps || []).map((i) => r.map[i]), maxAt: r.map[l.maxAt || 0] || 0, n: r.pts.length };
  },
  tmLegStats(l) {
    const end = l.end ? Date.parse(l.end) : Date.now();
    const min = Math.max(0, (end - Date.parse(l.start)) / 60000), km = (l.km || 0) / 1000;
    return { km, min, maxSpd: l.maxSpd || 0, avgSpd: min > 0.5 ? km / (min / 60) : 0 };
  },
  tmFmtMin(m) { if (m == null || isNaN(m)) return '—'; m = Math.round(m); return m < 60 ? `${m} m` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`; },
  tmF1(v) { return v == null || v === '' || isNaN(v) ? '—' : (Math.round(v * 10) / 10).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }); },

  /* ---------------- recorder ---------------- */

  async tmGps() {
    if (!this._gps) this._gps = (await db.getSetting('tm:gps', null)) || { rn: '', legs: [], active: null };
    return this._gps;
  },
  async tmGpsSave() { if (this._gps) { await db.setSetting('tm:gps', this._gps); this._gpsSavedAt = Date.now(); } },
  tmGpsActiveLeg() { const g = this._gps; return g && g.active != null ? g.legs[g.active] : null; },

  async tmGpsStart(rn, from, to) {
    if (!('geolocation' in navigator)) { this.showToast('This phone has no GPS for the browser. Kilometres can still be typed.', 'warning'); return; }
    const g = await this.tmGps();
    if (g.active != null && g.rn === rn) return;              // already recording this trip
    if (g.active != null) await this.tmGpsStop('');            // another trip was left running
    if (g.rn !== rn) { if (g.rn && g.legs.some((l) => !l.sent)) await this.tmGpsSend(true); g.rn = rn; g.legs = []; }
    g.legs.push({ leg: g.legs.length + 1, from: from || '', to: to || '', start: new Date().toISOString(), end: '', pts: [], gaps: [], km: 0, gapM: 0, maxSpd: 0, maxAt: 0, sent: false });
    g.active = g.legs.length - 1;
    await this.tmGpsSave();
    this.tmGpsWatch();
    this.showToast(`GPS recording leg ${g.legs.length}. Keep FarmOps open while driving.`, 'info');
  },
  async tmGpsStop(to) {
    const g = await this.tmGps();
    const l = this.tmGpsActiveLeg();
    if (!l) return;
    l.end = new Date().toISOString(); if (to) l.to = to;
    g.active = null; l.sent = false;
    this.tmGpsUnwatch();
    await this.tmGpsSave();
    await this.tmGpsSend(true);
  },
  tmGpsWatch() {
    if (this._gpsWatch != null || !this.tmGpsActiveLeg()) return;
    this._gpsLive = this._gpsLive || { now: null, acc: null, at: 0, err: '' };
    this._gpsWatch = navigator.geolocation.watchPosition((p) => this.tmGpsFix(p), (err) => {
      this._gpsLive.err = err.code === 1 ? 'Location is blocked. Allow location for this site in the browser settings.' : 'Waiting for GPS signal…';
      this.tmLiveUpdate();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    this.tmWake(true);
    if (!this._gpsSendT) this._gpsSendT = setInterval(() => { if (this.tmGpsActiveLeg() && navigator.onLine) this.tmGpsSend(true, true); }, TM_GPS.sendEvery);
  },
  tmGpsUnwatch() {
    if (this._gpsWatch != null) navigator.geolocation.clearWatch(this._gpsWatch);
    this._gpsWatch = null; this.tmWake(false);
    clearInterval(this._gpsSendT); this._gpsSendT = null;
    if (this._gpsLive) this._gpsLive.now = null;
  },
  async tmWake(on) {
    try {
      if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') { if (!this._wake) { this._wake = await navigator.wakeLock.request('screen'); this._wake.addEventListener('release', () => { this._wake = null; }); } }
      else if (!on && this._wake) { await this._wake.release(); this._wake = null; }
    } catch (e) { /* not supported: the screen may turn off */ }
  },
  tmGpsFix(p) {
    const l = this.tmGpsActiveLeg(), live = this._gpsLive;
    if (!l) return;
    const c = p.coords, t = p.timestamp || Date.now(), pt = [c.latitude, c.longitude, t];
    live.acc = c.accuracy; live.at = t; live.err = '';
    const dopp = typeof c.speed === 'number' && c.speed >= 0 ? c.speed * 3.6 : null;
    if (c.accuracy > TM_GPS.maxAcc) { this.tmLiveUpdate(); return; }
    const last = l.pts[l.pts.length - 1];
    if (!last) { l.pts.push(pt); live.now = dopp; this.tmLiveUpdate(); return; }
    const d = this.tmHav(last, pt), dt = (t - last[2]) / 1000;
    if (dt <= 0) return;
    const v = d / dt * 3.6;
    if (dt > TM_GPS.gapSec && d > TM_GPS.gapM) {          // the app was closed or GPS lost while moving
      l.pts.push(pt); l.gaps.push(l.pts.length - 1); l.km += d; l.gapM += d; this._gpsPrevV = null;
    } else {
      if (v > TM_GPS.maxKmh) {                              // jump: skipped, unless the next fixes agree with it
        const rj = this._gpsRej || (this._gpsRej = []), pr = rj[rj.length - 1];
        if (pr && (this.tmHav(pr, pt) / Math.max(1, (t - pr[2]) / 1000)) * 3.6 <= TM_GPS.maxKmh) rj.push(pt); else this._gpsRej = [pt];
        if (this._gpsRej.length >= 3) { l.pts.push(pt); l.gaps.push(l.pts.length - 1); const dj = this.tmHav(last, pt); l.km += dj; l.gapM += dj; this._gpsRej = []; this._gpsPrevV = null; }
        return;
      }
      this._gpsRej = [];
      if (d < Math.max(TM_GPS.minStep, c.accuracy * 0.6)) { live.now = dopp != null ? dopp : (dt < 15 ? live.now : 0); this.tmLiveUpdate(); return; }
      l.pts.push(pt); l.km += d;
      const sp = dopp != null ? dopp : v;
      // max speed = held for 2 points in a row (one bad fix is not a top speed)
      if (this._gpsPrevV != null) { const held = Math.min(sp, this._gpsPrevV); if (held > l.maxSpd && held <= TM_GPS.maxKmh) { l.maxSpd = held; l.maxAt = l.pts.length - 1; } }
      this._gpsPrevV = sp;
      live.now = sp;
    }
    if (Date.now() - (this._gpsSavedAt || 0) > TM_GPS.saveEvery) this.tmGpsSave();
    this.tmLiveUpdate();
  },
  /** Send the legs of this phone's trip (online now, else waits in the queue — one entry per trip). */
  async tmGpsSend(quiet, runningOnly) {
    const g = await this.tmGps();
    if (!g.rn || !g.legs.length) return;
    const legs = g.legs.filter((l) => runningOnly ? !l.end : !l.sent);
    if (!legs.length) return;
    const entry = { entryId: this.prodNewId('TK'), kind: 'track', rn: g.rn, legs: legs.map((l) => this.tmLegPack(l)) };
    const mark = () => { legs.forEach((l) => { if (l.end) l.sent = true; }); return this.tmGpsSave(); };
    if (navigator.onLine && auth.getToken()) {
      try {
        const res = await syncService.apiCall('TM_SUBMIT', { entries: [entry] });
        const r = res.results[0];
        if (r.ok) { await mark(); this.tmState().loadedAt = 0; return; }
        if (!quiet) this.showToast(r.error, 'error');
        return;
      } catch (err) { /* no signal: queue */ }
    }
    if (runningOnly) return;
    const st = this.tmState();
    st.queue = ((await db.getSetting('tm:queue', null)) || []).filter((x) => !(x.entry.kind === 'track' && x.entry.rn === g.rn));
    // the queued entry carries every leg so far (each send replaces the leg on the server)
    entry.legs = g.legs.map((l) => this.tmLegPack(l));
    st.queue.push({ entry, label: `Route ${g.rn} · ${g.legs.length} leg${g.legs.length === 1 ? '' : 's'}`, savedAt: new Date().toISOString() });
    await db.setSetting('tm:queue', st.queue);
    await mark();
  },
  async tmGpsResume() {
    const g = await this.tmGps();
    if (this.tmGpsActiveLeg() && auth.getCurrentUser()) {
      this.tmGpsWatch();
      this.showToast(`GPS recording continues (${g.rn}, leg ${g.active + 1}).`, 'info');
    }
  },

  /* ---------------- driver: events from the travel log ---------------- */

  tmTripPlaces(r) {
    const st = this.tmState();
    const stops = st.dbl === 'Yes' ? (st.stops || []) : [];
    return { origin: r.origin || 'Origin', dest: r.destination || 'Field', stops: stops.map((s, i) => s.place || `Stop ${i + 2}`) };
  },
  /** k: dep / arr / fdep / ret, or stop:i:arr / stop:i:dep */
  async tmGpsEvent(k, r) {
    if (!r) return;
    const P = this.tmTripPlaces(r);
    if (k === 'dep') return this.tmGpsStart(r.rn, P.origin, P.dest);
    if (k === 'arr') return this.tmGpsStop(P.dest);
    if (k === 'fdep') return this.tmGpsStart(r.rn, P.dest, P.stops[0] || P.origin);
    if (k === 'ret') return this.tmGpsStop(P.origin);
    const m = String(k).match(/^stop:(\d+):(arr|dep)$/);
    if (!m) return;
    const i = +m[1];
    if (m[2] === 'arr') return this.tmGpsStop(P.stops[i]);
    return this.tmGpsStart(r.rn, P.stops[i], P.stops[i + 1] || P.origin);
  },
  async tmStopTap(i, k) {
    const st = this.tmState(), r = (st.data.requests || []).find((x) => x.rn === st.rn);
    if (!r || !st.stops || !st.stops[i]) return;
    this.tmTrvKeep();
    const was = st.stops[i][k];
    st.stops[i][k] = this.tmNow();
    this.tmRender();
    if (!was) await this.tmGpsEvent(`stop:${i}:${k}`, r);
    await this.tmTrvSave(true);
  },
  /** the next thing the driver does on this trip */
  tmNextStep(r) {
    const st = this.tmState(), v = (k) => ((document.getElementById('tm-t-' + k) || {}).value || r[k] || '');
    if (!v('dep')) return { k: 'dep', l: '🚜 Departure' };
    if (!v('arr')) return { k: 'arr', l: '📍 Field arrival' };
    if (!v('fdep')) return { k: 'fdep', l: '↩ Field departure' };
    if (st.dbl === 'Yes') for (let i = 0; i < (st.stops || []).length; i++) {
      const s = st.stops[i], nm = s.place || `stop ${i + 2}`;
      if (!s.arr) return { k: `stop:${i}:arr`, l: `📍 Arrived at ${nm}` };
      if (!s.dep) return { k: `stop:${i}:dep`, l: `↩ Left ${nm}` };
    }
    if (!v('ret')) return { k: 'ret', l: '🏁 Return to origin' };
    return null;
  },
  tmNextTap() {
    const st = this.tmState(), r = (st.data.requests || []).find((x) => x.rn === st.rn);
    const n = r && this.tmNextStep(r);
    if (!n) return;
    const m = n.k.match(/^stop:(\d+):(arr|dep)$/);
    return m ? this.tmStopTap(+m[1], m[2]) : this.tmTap(n.k);
  },
  tmLiveHtml(r) {
    const g = this._gps || { rn: '', legs: [] };
    const mine = g.rn === r.rn ? g.legs : [];
    const l = g.rn === r.rn ? this.tmGpsActiveLeg() : null, live = this._gpsLive || {};
    let km = 0, min = 0, mx = 0;
    mine.forEach((x) => { const s = this.tmLegStats(x); km += s.km; min += s.min; mx = Math.max(mx, s.maxSpd); });
    const e = (v) => this.esc(v), next = this.tmNextStep(r);
    const status = l ? `<div class="tm-rec on"><i></i>Recording · leg ${l.leg} · ${e(l.from)} → ${e(l.to)}</div>` + (live.err ? `<p class="pr-cap" style="color:var(--pred)">${e(live.err)}</p>` : live.acc ? `<p class="pr-cap">GPS ±${Math.round(live.acc)} m</p>` : '<p class="pr-cap">Waiting for GPS signal…</p>')
      : mine.length && r.ret ? '<div class="tm-rec off">⏹ Trip finished · route saved</div>' : mine.length ? '<div class="tm-rec off">⏸ Paused at the field — you can close the app while unloading</div>'
      : `<div class="tm-rec off">GPS starts when you tap Departure</div>`;
    return `${status}
      <div class="tm-live"><div class="wide"><b>${this.tmF1(km)} km</b><small>Kilometer (all legs)</small></div><div><b>${this.tmFmtMin(min)}</b><small>Duration (driving)</small></div>
        <div><b>${l && live.now != null ? Math.round(live.now) : '—'}</b><small>Speed now (km/h)</small></div><div><b>${mine.length ? Math.round(mx) : '—'}</b><small>Max Speed (km/h)</small></div>
        <div><b>${min > 0.5 ? this.tmF1(km / (min / 60)) : '—'}</b><small>Avg Speed (km/h)</small></div></div>
      ${next ? `<button type="button" class="tm-big ${l ? '' : 'g'}" onclick="app.tmNextTap()">${e(next.l)}</button>` : ''}
      <p class="pr-cap">${l ? 'Keep FarmOps open while driving. The screen stays on.' : 'Recording runs only while moving: Departure → Field arrival, Field departure → next stop / Return.'}</p>
      ${mine.length ? `<div class="tm-legs">${mine.map((x, i) => { const s = this.tmLegStats(x); return `<div class="tm-leg"><span class="n" style="background:${TM_LEG_COLORS[i % TM_LEG_COLORS.length]}">${x.leg}</span><b>${e(x.from)} → ${e(x.to)}</b><span>${x.end ? (x.sent ? '✓' : '⏳') : '●'}</span>
        <small>${this.tmF1(s.km)} km · ${this.tmFmtMin(s.min)} · max ${Math.round(s.maxSpd)} · avg ${this.tmF1(s.avgSpd)}${x.gapM > 50 ? ` · <span style="color:var(--pred)">${this.tmF1(x.gapM / 1000)} km gap</span>` : ''}</small></div>`; }).join('')}</div>` : ''}`;
  },
  tmLiveUpdate() {
    const el = document.getElementById('tm-live');
    if (!el) return;
    const st = this.tmState(), r = st.data && (st.data.requests || []).find((x) => x.rn === st.rn);
    if (r) el.innerHTML = this.tmLiveHtml(r);
  },

  /* ---------------- 🗺 trips ---------------- */

  tmTripsHtml() {
    const st = this.tmState(), d = st.data, e = (v) => this.esc(v);
    if (st.mapRn) return this.tmMapHtml();
    const all = (d.requests || []).filter((r) => r.dep || r.legs || r.km !== '');
    const months = [...new Set(all.map((r) => String(r.delivery || r.scheduled || r.date).slice(0, 7)).filter(Boolean))].sort().reverse();
    if (!st.tripMonth) st.tripMonth = months[0] || 'All';
    const drivers = [...new Set(all.map((r) => r.driver).filter(Boolean))].sort();
    const rows = all.filter((r) => (st.tripMonth === 'All' || String(r.delivery || r.scheduled || r.date).startsWith(st.tripMonth)) && (!st.tripDriver || st.tripDriver === 'All' || r.driver === st.tripDriver))
      .sort((a, b) => String(b.delivery || b.scheduled).localeCompare(String(a.delivery || a.scheduled)) || b.rn.localeCompare(a.rn));
    const kmOf = (r) => r.gpsKm !== '' && r.gpsKm != null && r.legs ? +r.gpsKm : r.km !== '' ? +r.km : 0;
    let tk = 0, tm = 0, tg = 0, mx = 0;
    rows.forEach((r) => { tk += kmOf(r); if (r.legs) { tm += +r.driveMin || 0; tg += +r.gpsKm || 0; mx = Math.max(mx, +r.maxSpd || 0); } });
    const route = (r) => [r.origin, r.destination].concat((r.stops || []).map((s) => s.place).filter(Boolean)).map(e).join(' → ');
    return `<div class="pr-card">${this.prodHead('🗺', 'Trips', 'Kilometer, duration and speed from the driver\'s GPS')}
      <div class="pr-body"><div class="pr-filt" style="margin-top:0"><select aria-label="Month" onchange="app.tmTripSet('tripMonth', this.value)"><option value="All">All months</option>${months.map((m) => `<option value="${m}" ${m === st.tripMonth ? 'selected' : ''}>${PM_MON[+m.slice(5) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select>
        ${this.tmIsDriver() ? '' : `<select aria-label="Driver" onchange="app.tmTripSet('tripDriver', this.value)"><option value="All">All drivers</option>${drivers.map((x) => `<option ${x === st.tripDriver ? 'selected' : ''}>${e(x)}</option>`).join('')}</select>`}</div>
      <div class="pr-scroll"><table class="pr-inv tm-trips"><thead><tr><th>Request No.</th><th>Date</th><th>Driver · vehicle</th><th>Route</th><th class="num">Kilometer</th><th class="num">Duration</th><th class="num">Max Speed (km/h)</th><th class="num">Avg Speed (km/h)</th><th>Route</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><span class="pm-tag">${e(r.rn)}</span></td><td>${e(this.prodShort(r.delivery || r.scheduled))}</td><td>${e(r.driver)}<div class="pr-cap" style="margin:0">${e([r.tractor, r.truck].filter(Boolean).join(' · '))}</div></td>
        <td>${route(r)}${(r.stops || []).length ? ' <span class="pr-pill low">double hauling</span>' : ''}</td>
        <td class="num">${r.legs ? this.tmF1(r.gpsKm) + (r.gapKm > 0.05 ? `<div class="pr-cap" style="margin:0;color:var(--pred)">${this.tmF1(r.gapKm)} gap</div>` : '') : r.km !== '' ? `${this.tmF1(r.km)} <span class="pr-pill">typed</span>` : '—'}</td>
        <td class="num">${r.legs ? this.tmFmtMin(r.driveMin) : '—'}</td><td class="num">${r.legs ? Math.round(r.maxSpd) : '—'}</td><td class="num">${r.legs && r.avgSpd !== '' ? this.tmF1(r.avgSpd) : '—'}</td>
        <td>${r.legs ? `<button type="button" class="pr-btn sm" style="margin:0" onclick="app.tmMapOpen('${e(r.rn)}')">🗺 View</button>` : '<span class="pr-cap">no GPS</span>'}</td></tr>`).join('') || '<tr><td colspan="9" class="pr-cap">No trips for this filter.</td></tr>'}</tbody></table></div>
      <div class="tm-tot"><div><b>${this.tmF1(tk)} km</b><small>Total kilometer</small></div><div><b>${this.tmFmtMin(tm)}</b><small>Driving (GPS trips)</small></div><div><b>${tm ? this.tmF1(tg / (tm / 60)) : '—'} km/h</b><small>Avg speed</small></div><div><b>${mx ? Math.round(mx) : '—'} km/h</b><small>Highest max speed</small></div></div>
      <p class="pr-cap">Trips without GPS show the kilometre typed by the driver. Driving time does not count unloading at the fields.</p></div></div>`;
  },
  tmTripSet(k, v) { this.tmState()[k] = v; this.tmRender(); },
  tmMapOpen(rn) { const st = this.tmState(); st.mapRn = rn; st.mapData = null; if (st.tab !== 'trips') this.navigateTo('travel:trips'); else this.tmRender(); },
  tmMapClose() { const st = this.tmState(); st.mapRn = ''; st.mapData = null; this.tmRender(); },
  tmMapHtml() {
    const st = this.tmState(), e = (v) => this.esc(v), rn = st.mapRn;
    if (!st.mapData) { this.tmMapLoad(rn); return `<div class="pr-card pr-pad"><b>🗺 ${e(rn)}</b><p class="pr-cap">Loading the route…</p></div>`; }
    const m = st.mapData;
    if (m.error) return `<div class="pr-card pr-pad"><b>🗺 ${e(rn)}</b><p class="pr-cap">${e(m.error)}</p><button type="button" class="pr-btn o sm" onclick="app.tmMapClose()">← All trips</button></div>`;
    const t = m.trip || {}, legs = m.legs;
    let km = 0, min = 0, mx = 0, gap = 0;
    legs.forEach((l) => { km += l.km; min += l.min || 0; mx = Math.max(mx, l.maxSpd); gap += l.gapKm || 0; });
    const first = legs[0], last = legs[legs.length - 1];
    const whole = first && last && last.end ? (Date.parse(last.end) - Date.parse(first.start)) / 60000 : null;
    const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    return `<div class="pr-grid2 tm-mapgrid"><div class="pr-card">${this.prodHead('🗺', `Route · ${rn}`, [this.prodShort(t.delivery || t.scheduled), t.driver, t.tractor || t.truck, t.material && `${t.material} ${t.qty} ${t.unit}`].filter(Boolean).join(' · '), `${legs.length} leg${legs.length === 1 ? '' : 's'}`)}
        <div class="pr-body"><div id="tm-map" class="tm-map">${navigator.onLine ? '' : '<p class="pr-cap" style="padding:12px">The map needs internet. The numbers below are saved.</p>'}</div>
        <div class="tm-lg">${legs.map((l, i) => `<span style="--c:${TM_LEG_COLORS[i % TM_LEG_COLORS.length]}">Leg ${l.leg} · ${e(l.from)} → ${e(l.to)}</span>`).join('')}${gap > 0.05 ? '<span class="gap" style="--c:var(--pmut)">dashed = no GPS (app was closed)</span>' : ''}</div>
        <div class="pr-row" style="margin-top:10px"><button type="button" class="pr-btn sm" style="margin:0" onclick="app.tmKml()">⬇ Download KML</button><button type="button" class="pr-btn o sm" style="margin:0" onclick="app.tmGmaps()">Open in Google Maps</button>
          <button type="button" class="pr-btn o sm" style="margin:0" onclick="app.tmMapClose()">← All trips</button></div>
        <p class="pr-cap">The map uses OpenStreetMap. KML opens in Google Earth, or in Google My Maps (Create map → Import). Google Maps shows its suggested road, not the exact path.</p></div></div>
      <div><div class="tm-tot" style="margin-top:0"><div><b>${this.tmF1(km)} km</b><small>Kilometer</small></div><div><b>${this.tmFmtMin(min)}</b><small>Driving duration</small></div>
        <div><b>${Math.round(mx)} km/h</b><small>Max speed</small></div><div><b>${min ? this.tmF1(km / (min / 60)) : '—'} km/h</b><small>Avg speed</small></div>
        <div><b>${this.tmFmtMin(whole)}</b><small>Whole trip (with unloading)</small></div><div><b>${whole != null ? this.tmFmtMin(Math.max(0, whole - min)) : '—'}</b><small>Stopped at fields</small></div></div>
        ${t.km !== '' && t.km != null ? `<p class="pr-cap">Kilometre on the trip: ${this.tmF1(t.km)} km · GPS: ${this.tmF1(km)} km.</p>` : ''}</div></div>
      <div class="pr-card">${this.prodHead('📏', 'Per leg', 'From the GPS points')}<div class="pr-body"><div class="pr-scroll"><table class="pr-inv"><thead><tr><th>Leg</th><th class="num">Kilometer</th><th class="num">Duration</th><th class="num">Max Speed (km/h)</th><th class="num">Avg Speed (km/h)</th></tr></thead><tbody>
        ${legs.map((l, i) => `<tr><td style="min-width:11em"><span class="tm-dot" style="background:${TM_LEG_COLORS[i % TM_LEG_COLORS.length]}"></span><b>${l.leg}</b> ${e(l.from)} → ${e(l.to)}<div class="pr-cap" style="margin:0">${hm(l.start)} – ${l.end ? hm(l.end) : 'recording'}${l.gapKm > 0.05 ? ` · <span style="color:var(--pred)">${this.tmF1(l.gapKm)} km gap</span>` : ''}</div></td>
          <td class="num">${this.tmF1(l.km)}</td><td class="num">${this.tmFmtMin(l.min)}</td><td class="num">${Math.round(l.maxSpd)}</td><td class="num">${l.avgSpd != null ? this.tmF1(l.avgSpd) : '—'}</td></tr>`).join('')}
        <tr class="tm-sum"><td>Total</td><td class="num">${this.tmF1(km)}</td><td class="num">${this.tmFmtMin(min)}</td><td class="num">${Math.round(mx)}</td><td class="num">${min ? this.tmF1(km / (min / 60)) : '—'}</td></tr></tbody></table></div></div></div>`;
  },
  /** legs from the server; this phone's own (not yet sent) recording is used when offline */
  async tmMapLoad(rn) {
    const st = this.tmState();
    if (this._mapLoading === rn) return;
    this._mapLoading = rn;
    let data = null;
    try {
      if (navigator.onLine) { const res = await syncService.apiCall('TM_TRACK', { rn }); data = { trip: res.trip, legs: res.legs }; }
    } catch (err) { data = { error: err.message }; }
    const g = await this.tmGps();
    if ((!data || data.error || !data.legs.length) && g.rn === rn && g.legs.length) {
      data = { trip: (st.data.requests || []).find((x) => x.rn === rn) || {}, legs: g.legs.map((l) => { const p = this.tmLegPack(l), s = this.tmLegStats(l); return { ...p, min: l.end ? s.min : null, avgSpd: l.end ? s.avgSpd : null }; }) };
    }
    if (!data) data = { error: 'No route yet. It shows after the driver\'s phone sends it.' };
    if (!data.error && !data.legs.length) data = { error: 'No GPS route was recorded for this trip.' };
    this._mapLoading = '';
    if (st.mapRn !== rn) return;
    st.mapData = data;
    this.tmRender();
  },
  tmLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (this._leafletP) return this._leafletP;
    this._leafletP = new Promise((res, rej) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = () => res(window.L); s.onerror = () => { this._leafletP = null; rej(new Error('Map could not load (no internet?)')); };
      document.head.appendChild(s);
    });
    return this._leafletP;
  },
  async tmMapDraw() {
    const el = document.getElementById('tm-map'), m = this.tmState().mapData;
    if (!el || !m || !navigator.onLine) return;
    let L;
    try { L = await this.tmLeaflet(); } catch (err) { el.innerHTML = `<p class="pr-cap" style="padding:12px">${this.esc(err.message)}</p>`; return; }
    if (this._map) { try { this._map.remove(); } catch (e) { /* gone */ } }
    const map = this._map = L.map(el, { scrollWheelZoom: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
    const all = [];
    const pin = (ll, txt, cls) => L.marker(ll, { icon: L.divIcon({ className: '', html: `<span class="tm-pin ${cls || ''}">${txt}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }) });
    let mxSpd = 0, mxLL = null;
    m.legs.forEach((l, i) => {
      const pts = this.tmDec(l.pts); if (!pts.length) return;
      const col = TM_LEG_COLORS[i % TM_LEG_COLORS.length], gaps = new Set(l.gaps || []);
      let seg = [pts[0]];
      for (let j = 1; j < pts.length; j++) {
        if (gaps.has(j)) { if (seg.length > 1) L.polyline(seg, { color: col, weight: 5 }).addTo(map); L.polyline([pts[j - 1], pts[j]], { color: col, weight: 4, dashArray: '8 8' }).addTo(map); seg = [pts[j]]; }
        else seg.push(pts[j]);
      }
      if (seg.length > 1) L.polyline(seg, { color: col, weight: 5 }).addTo(map);
      all.push(...pts);
      if (i === 0) pin(pts[0], 'A', 'o').bindTooltip(this.esc(l.from)).addTo(map);
      pin(pts[pts.length - 1], i === m.legs.length - 1 && l.to === m.legs[0].from ? 'A' : String(i + 1), i === m.legs.length - 1 && l.to === m.legs[0].from ? 'o' : '').bindTooltip(this.esc(l.to)).addTo(map);
      if (l.maxSpd > mxSpd && pts[l.maxAt]) { mxSpd = l.maxSpd; mxLL = pts[l.maxAt]; }
    });
    if (mxLL) L.circleMarker(mxLL, { radius: 7, color: '#fff', weight: 2, fillColor: '#c0392b', fillOpacity: 1 }).bindTooltip(`Max ${Math.round(mxSpd)} km/h`, { permanent: true, direction: 'top' }).addTo(map);
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [24, 24] });
  },
  tmKml() {
    const m = this.tmState().mapData; if (!m || !m.legs) return;
    const x = (s) => String(s || '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
    const hex = (c) => 'ff' + c.slice(5, 7) + c.slice(3, 5) + c.slice(1, 3);   // KML colour = aabbggrr
    const rn = this.tmState().mapRn, t = m.trip || {};
    let k = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${x(rn)}</name><description>${x([t.material, t.driver, t.delivery].filter(Boolean).join(' · '))}</description>`;
    m.legs.forEach((l, i) => {
      const pts = this.tmDec(l.pts), col = TM_LEG_COLORS[i % TM_LEG_COLORS.length];
      k += `<Style id="l${i}"><LineStyle><color>${hex(col)}</color><width>5</width></LineStyle></Style>`;
      k += `<Placemark><name>Leg ${l.leg}: ${x(l.from)} → ${x(l.to)}</name><description>${this.tmF1(l.km)} km · ${this.tmFmtMin(l.min)} · max ${Math.round(l.maxSpd)} km/h · avg ${l.avgSpd != null ? this.tmF1(l.avgSpd) : '—'} km/h</description><styleUrl>#l${i}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${pts.map((p) => `${p[1]},${p[0]},0`).join(' ')}</coordinates></LineString></Placemark>`;
      if (pts.length) { if (i === 0) k += `<Placemark><name>${x(l.from)}</name><Point><coordinates>${pts[0][1]},${pts[0][0]},0</coordinates></Point></Placemark>`; k += `<Placemark><name>${x(l.to)}</name><Point><coordinates>${pts[pts.length - 1][1]},${pts[pts.length - 1][0]},0</coordinates></Point></Placemark>`; }
    });
    k += '</Document></kml>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([k], { type: 'application/vnd.google-earth.kml+xml' }));
    a.download = `${rn}-route.kml`; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },
  tmGmaps() {
    const m = this.tmState().mapData; if (!m || !m.legs) return;
    const ends = m.legs.map((l) => this.tmDec(l.pts)).filter((p) => p.length);
    if (!ends.length) return;
    const f = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
    const o = ends[0][0], d = ends[ends.length - 1][ends[ends.length - 1].length - 1];
    const way = ends.slice(0, -1).map((p) => f(p[p.length - 1])).slice(0, 9);
    window.open(`https://www.google.com/maps/dir/?api=1&origin=${f(o)}&destination=${f(d)}${way.length ? '&waypoints=' + encodeURIComponent(way.join('|')) : ''}&travelmode=driving`, '_blank', 'noopener');
  }
});

/* ---------------- hooks into Travel Monitoring ---------------- */
(function () {
  const P = FarmOpsApp.prototype;
  // 🗺 Trips tab for everyone who uses Travel Monitoring
  const origTabs = P.tmTabs;
  P.tmTabs = function () { const t = origTabs.call(this).slice(); const at = t.findIndex((x) => x[0] === 'tra'); t.splice(at < 0 ? t.length : at, 0, ['trips', '🗺', 'Trips']); return t; };
  // the map is drawn again whenever the page is
  const origRender = P.tmRender;
  P.tmRender = function () {
    const r = origRender.apply(this, arguments);
    const st = this.tmState();
    if (st.tab === 'trips' && st.mapRn && st.mapData && !st.mapData.error) this.tmMapDraw();
    return r;
  };
  // GPS follows the time buttons
  const origTap = P.tmTap;
  P.tmTap = async function (k) {
    const st = this.tmState(), r = st.data && (st.data.requests || []).find((x) => x.rn === st.rn);
    const was = ((document.getElementById('tm-t-' + k) || {}).value || '').trim();
    if (!was && r) await this.tmGpsEvent(k, r);
    return origTap.call(this, k);
  };
  // live panel on top of the travel log + tap buttons on the double hauling stops
  const origTrv = P.tmTrvHtml;
  P.tmTrvHtml = function () {
    let h = origTrv.call(this);
    const st = this.tmState(), r = st.data && (st.data.requests || []).find((x) => x.rn === st.rn);
    if (!r) return h;
    (st.stops || []).forEach((s, i) => {
      const mark = `onclick="app.tmStopDel(${i})">✕ Remove stop</button>`;
      h = h.replace(mark, `${mark} <button type="button" class="pr-btn ${s.arr ? 'o ' : ''}sm" onclick="app.tmStopTap(${i}, 'arr')">📍 Arrived${s.arr ? ' ' + this.esc(s.arr) : ''}</button> <button type="button" class="pr-btn ${s.dep ? 'o ' : ''}sm" onclick="app.tmStopTap(${i}, 'dep')">↩ Left${s.dep ? ' ' + this.esc(s.dep) : ''}</button>`);
    });
    const g = this._gps;
    const kmNote = g && g.rn === r.rn && g.legs.length ? (() => { let km = 0; g.legs.forEach((l) => { km += l.km; }); return ` <em>(GPS: ${this.tmF1(km / 1000)} km)</em>`; })() : r.legs ? ` <em>(GPS: ${this.tmF1(r.gpsKm)} km)</em>` : '';
    h = h.replace('<label>Total kilometre travelled<input', `<label>Total kilometre travelled${kmNote}<input`);
    return `<div class="pr-card tm-livecard">${this.prodHead('🛰', 'Route & speed', 'GPS while moving', r.rn)}<div class="pr-body" id="tm-live">${this.tmLiveHtml(r)}</div></div>` + h;
  };
  // ticket shows the GPS numbers
  const origTicket = P.tmTicket;
  P.tmTicket = function (r) {
    let h = origTicket.call(this, r);
    if (r && r.legs) h = h.replace('<span>Status</span>', `<span>GPS</span><span>${this.tmF1(r.gpsKm)} km · ${this.tmFmtMin(r.driveMin)} · max ${Math.round(r.maxSpd)} · avg ${this.tmF1(r.avgSpd)} km/h <button type="button" class="pm-tag" onclick="app.tmMapOpen('${this.esc(r.rn)}')">🗺 Route</button></span><span>Status</span>`);
    return h;
  };
  // keep the live numbers moving; pick up the recording when the app opens again
  setInterval(() => { if (document.getElementById('tm-live') && typeof app !== 'undefined') app.tmLiveUpdate(); }, 2000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || typeof app === 'undefined' || !app.tmGpsActiveLeg || !app.tmGpsActiveLeg()) return;
    // phones may have stopped the GPS while hidden: start it again
    if (app._gpsWatch != null) { navigator.geolocation.clearWatch(app._gpsWatch); app._gpsWatch = null; }
    app._wake = null; app.tmGpsWatch();
  });
  window.addEventListener('pagehide', () => { if (typeof app !== 'undefined' && app._gps) db.setSetting('tm:gps', app._gps); });
  window.addEventListener('online', () => { if (typeof app !== 'undefined' && app._gps && app._gps.legs.some((l) => l.end && !l.sent)) app.tmGpsSend(true); });
  const boot = () => { if (typeof app !== 'undefined' && typeof auth !== 'undefined' && auth.getCurrentUser()) app.tmGpsResume(); else setTimeout(boot, 2000); };
  setTimeout(boot, 2500);
})();

/* ---------------- styles ---------------- */
(function () {
  const css = document.createElement('style');
  css.textContent = `
  .tm-root .tm-rec { display:flex; align-items:center; gap:8px; border-radius:12px; padding:9px 12px; font-weight:700; font-size:14px; }
  .tm-root .tm-rec.on { background:color-mix(in srgb,var(--pred) 14%,var(--pcard)); color:var(--pred); }
  .tm-root .tm-rec.on i { width:11px; height:11px; border-radius:50%; background:var(--pred); animation:tmbl 1.2s infinite; flex:none; }
  .tm-root .tm-rec.off { background:var(--ptint); color:var(--ptx); }
  @keyframes tmbl { 50% { opacity:.25; } } @media (prefers-reduced-motion:reduce) { .tm-root .tm-rec.on i { animation:none; } }
  .tm-root .tm-live { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; margin-top:10px; }
  .tm-root .tm-live div { background:var(--pcard); border:1px solid var(--pedge); border-radius:12px; padding:8px 10px; }
  .tm-root .tm-live b { display:block; font-size:22px; font-variant-numeric:tabular-nums; line-height:1.15; } .tm-root .tm-live small { color:var(--pmut); font-size:12px; }
  .tm-root .tm-live .wide { grid-column:1/-1; background:#1E3B2F; color:#F5ECCB; border-color:#1E3B2F; } .tm-root .tm-live .wide small { color:#dfe8d8; } .tm-root .tm-live .wide b { font-size:32px; }
  @media (max-width:560px) { .tm-root .tm-live { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  .tm-root .tm-big { display:block; width:100%; border:0; border-radius:16px; background:#FFD95E; color:#2a2e1a; font:inherit; font-weight:800; font-size:18px; min-height:62px; margin-top:12px; cursor:pointer; }
  .tm-root .tm-big.g { background:#1E3B2F; color:#F5ECCB; } html[data-mode="dark"] .tm-root .tm-big.g { background:#FFD95E; color:#13261e; }
  .tm-root .tm-legs { margin-top:8px; } .tm-root .tm-leg { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:2px 10px; align-items:center; border-bottom:1px dashed var(--pedge); padding:7px 0; font-size:13.5px; }
  .tm-root .tm-leg .n { width:24px; height:24px; border-radius:50%; display:grid; place-items:center; font-weight:800; font-size:12px; color:#fff; } .tm-root .tm-leg small { color:var(--pmut); grid-column:2/-1; }
  .tm-root .tm-livecard { margin-bottom:14px; }
  .tm-root .tm-map { height:420px; border-radius:14px; overflow:hidden; border:1px solid var(--pedge); background:var(--ptint); }
  @media (max-width:560px) { .tm-root .tm-map { height:320px; } }
  .tm-root .tm-lg { display:flex; gap:12px; flex-wrap:wrap; font-size:12.5px; color:var(--pmut); margin-top:8px; }
  .tm-root .tm-lg span:before { content:""; display:inline-block; width:16px; height:4px; border-radius:2px; background:var(--c); margin-right:5px; vertical-align:3px; }
  .tm-root .tm-lg span.gap:before { background:repeating-linear-gradient(90deg,var(--c) 0 4px,transparent 4px 7px); }
  .tm-root .tm-dot { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:6px; }
  .tm-root tr.tm-sum td { font-weight:800; background:var(--ptint); }
  .tm-root .tm-mapgrid { margin-bottom:14px; }
  .tm-pin { display:grid; place-items:center; width:26px; height:26px; border-radius:50%; background:#FFD95E; color:#1E3B2F; border:3px solid #1E3B2F; font:800 12px system-ui,sans-serif; box-sizing:border-box; }
  .tm-pin.o { background:#1E3B2F; color:#fff; border-color:#FFD95E; }
  .tm-root .tm-trips td { vertical-align:top; }
  `;
  document.head.appendChild(css);
})();
