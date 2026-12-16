/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Manpower Attendance (v5.8.0) — CocoTrack v3 moved into FarmOps, plus time per block
 *
 *  🕐 Time IN / OUT  supervisor: TIME IN (start of day, face photo) · MOVE TO BLOCK (crew moves; one crew photo,
 *                    optional by default) · TIME OUT (end of day, face photo). Fresh GPS + block geofence each time.
 *  📋 Day board      blocks per worker as a timeline, Day IN / OUT, hours, OT, flags; Admin adjusts; leave.
 *  📅 Cut-off        CocoTrack rules: present / absent / leave / late / hours / OT + hours per block, CSV for payroll.
 *  👥 Employees      photo required for new employees; supervisors see only their crew.
 *  ⚙ Rules          (Admin) photo / GPS / pay rules, HR spreadsheet link, block GPS, import from CocoTrack.
 *
 *  Everything is saved on the phone first (att:queue, photos att:ph:<id>) and sent when there is signal.
 *  The server writes the responses to the separate HR spreadsheet.
 */

const ATT_TABS = [['tio', '🕐', 'Time IN / OUT'], ['day', '📋', 'Day board'], ['cut', '📅', 'Cut-off summary'], ['emp', '👥', 'Employees'], ['rules', '⚙️', 'Rules']];
const ATT_ROLES_UI = ['Administrator', 'Supervisor', 'Farm Officer', 'Production Supervisor', 'Planting Materials Supervisor'];
const ATT_COLORS = ['#1E3B2F', '#c99a00', '#2e9e5b', '#8a4fbf', '#d0562c', '#2f6db5', '#7a6a2a', '#b0372b'];

/* ---------------- GPS + camera (from CocoTrack v3) ---------------- */
class AttGeo {
  getFreshPosition(timeoutMs = 15000) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy), at: new Date(pos.timestamp || Date.now()).toISOString() }),
        (err) => resolve({ error: err && err.code === 1 ? 'PERMISSION_DENIED' : 'UNAVAILABLE' }),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 });
    });
  }
  distance(lat1, lng1, lat2, lng2) {
    const R = 6371000, r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }
  check(pos, g, settings) {
    if (!pos || pos.error) return { status: 'NO_GPS', text: 'No GPS' };
    if (!g || g.lat === '' || g.lat == null || isNaN(Number(g.lat)) || (!Number(g.lat) && !Number(g.lng))) return { status: 'NO_BLOCK_GPS', text: 'Block has no GPS set' };
    const radius = Number(g.radius) || Number(settings.defaultRadius) || 300, d = this.distance(pos.lat, pos.lng, Number(g.lat), Number(g.lng));
    return { status: d <= radius ? 'INSIDE' : 'OUTSIDE', distance: d, radius, weak: pos.acc > Number(settings.maxAcc || 100), text: `${d <= radius ? 'Inside' : 'OUTSIDE'} block · ${d} m (radius ${radius} m)` };
  }
  format(pos) { return !pos || pos.error ? 'GPS unavailable' : `${pos.lat.toFixed(6)}, ${pos.lng.toFixed(6)} (±${pos.acc} m)`; }
}

class AttCamera {
  constructor() { this.stream = null; this.facingMode = 'environment'; this.maxSide = 1280; this.quality = 0.72; }
  hasLiveCamera() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  stopStream() { if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; } }
  async startStream(video) {
    this.stopStream();
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: this.facingMode }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    video.srcObject = this.stream;
    video.style.transform = this.facingMode === 'user' ? 'scaleX(-1)' : 'none';
    await video.play().catch(() => {});
  }
  /** info: { kind:'IN'|'OUT'|'MOVE', title, sub, lines[], refPhoto, geofenceText, allowSkip } → { dataUrl, takenAt, source } | { skipped } | null */
  capture(info) {
    return new Promise(async (resolve) => {
      this.facingMode = (await db.getSetting('att:camFacing', 'environment')) || 'environment';
      const esc = (v) => app.esc(v);
      const ov = document.createElement('div');
      ov.className = 'att-cam';
      ov.innerHTML = `<div class="att-cam-top"><div><div class="att-cam-kind k-${info.kind.toLowerCase()}">${info.kind === 'MOVE' ? 'MOVE TO BLOCK' : 'TIME ' + info.kind} PHOTO</div>
          <div class="att-cam-emp">${esc(info.title)} <small>${esc(info.sub || '')}</small></div></div>
          ${info.refPhoto ? `<div class="att-cam-ref"><img src="${info.refPhoto}" alt="Registered photo"><span>Registered<br>photo</span></div>` : ''}
          <button type="button" class="att-cam-ghost" data-act="cancel" aria-label="Cancel">✕</button></div>
        <div class="att-cam-stage"><video playsinline muted autoplay></video><img class="att-cam-prev" alt="Photo preview" style="display:none"><div class="att-cam-msg" style="display:none"></div></div>
        ${info.geofenceText ? `<div class="att-cam-geo">${esc(info.geofenceText)}</div>` : ''}
        <div class="att-cam-ctl live"><button type="button" class="att-cam-ghost" data-act="switch" title="Switch camera">⟲</button><button type="button" class="att-cam-shutter" data-act="shoot" aria-label="Take photo"></button>
          ${info.allowSkip ? '<button type="button" class="att-cam-ghost small" data-act="skip">Skip</button>' : '<span style="width:48px"></span>'}</div>
        <div class="att-cam-ctl review" style="display:none"><button type="button" class="pr-btn o" data-act="retake">↺ Retake</button><button type="button" class="pr-btn" data-act="use">✓ Use photo</button></div>
        <input type="file" accept="image/*" capture="environment" style="display:none">`;
      document.body.appendChild(ov);
      const video = ov.querySelector('video'), prev = ov.querySelector('.att-cam-prev'), msg = ov.querySelector('.att-cam-msg'), file = ov.querySelector('input[type=file]');
      const live = ov.querySelector('.live'), review = ov.querySelector('.review');
      let result = null, source = 'camera';
      const close = (v) => { this.stopStream(); ov.remove(); resolve(v); };
      const say = (t) => { msg.textContent = t; msg.style.display = 'flex'; video.style.display = 'none'; };
      const showReview = () => { prev.src = result.dataUrl; prev.style.display = 'block'; video.style.display = 'none'; msg.style.display = 'none'; live.style.display = 'none'; review.style.display = 'flex'; };
      const backToLive = async () => {
        result = null; prev.style.display = 'none'; review.style.display = 'none'; live.style.display = 'flex';
        if (source === 'camera') { video.style.display = 'block'; try { await this.startStream(video); } catch (e) { source = 'file'; say('Camera stopped. Tap the shutter to use the phone camera app.'); } }
        else say('Tap the shutter button to open the camera.');
      };
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0]; if (!f) return;
        try { const img = await this.fileToImage(f); result = this.stamp(img, img.naturalWidth, img.naturalHeight, info, 'FILE'); showReview(); } catch (e) { say('Could not read that photo. Please try again.'); }
      });
      ov.addEventListener('click', async (ev) => {
        const el = ev.target.closest('[data-act]'); if (!el) return;
        const act = el.dataset.act;
        if (act === 'cancel') return close(null);
        if (act === 'skip') return close({ skipped: true });
        if (act === 'retake') return backToLive();
        if (act === 'use') return close(Object.assign({ source }, result));
        if (act === 'switch' && source === 'camera') { this.facingMode = this.facingMode === 'environment' ? 'user' : 'environment'; await db.setSetting('att:camFacing', this.facingMode); try { await this.startStream(video); } catch (e) { /* keep */ } return; }
        if (act === 'shoot') {
          if (source === 'file') { file.value = ''; return file.click(); }
          if (!video.videoWidth) return;
          result = this.stamp(video, video.videoWidth, video.videoHeight, info, 'CAMERA'); this.stopStream(); showReview();
        }
      });
      if (this.hasLiveCamera()) {
        try { await this.startStream(video); } catch (e) { source = 'file'; say(e && e.name === 'NotAllowedError' ? 'Camera permission is blocked. Allow the camera for this site, or tap the shutter to use the phone camera app.' : 'Live camera is not available. Tap the shutter to use the phone camera app.'); }
      } else { source = 'file'; say('Tap the shutter button to open the camera.'); }
    });
  }
  fileToImage(f) { return new Promise((res, rej) => { const u = URL.createObjectURL(f), img = new Image(); img.onload = () => { URL.revokeObjectURL(u); res(img); }; img.onerror = (e) => { URL.revokeObjectURL(u); rej(e); }; img.src = u; }); }
  stamp(src, w0, h0, info, tag) {
    const takenAt = new Date(), sc = Math.min(1, this.maxSide / Math.max(w0, h0)), W = Math.round(w0 * sc), H = Math.round(h0 * sc);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'); ctx.drawImage(src, 0, 0, W, H);
    this.watermark(ctx, W, H, info, takenAt, tag);
    return { dataUrl: c.toDataURL('image/jpeg', this.quality), takenAt: takenAt.toISOString() };
  }
  watermark(ctx, W, H, info, t, tag) {
    const base = Math.max(14, Math.round(Math.min(W, H) / 26)), pad = Math.round(base * 0.8), lh = Math.round(base * 1.35), font = '-apple-system, "Segoe UI", Roboto, Arial, sans-serif';
    const p = (n) => String(n).padStart(2, '0'); let h = t.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    const timeStr = `${p(h)}:${p(t.getMinutes())}:${p(t.getSeconds())} ${ap}`, dateStr = t.toLocaleDateString('en-PH', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
    const lines = (info.lines || []).concat([`Source: ${tag}  •  FarmOps`]).filter(Boolean);
    const headH = Math.round(base * 2.1), band = pad * 2 + headH + lines.length * lh;
    const g = ctx.createLinearGradient(0, H - band - base * 2, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.18, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0.8)');
    ctx.fillStyle = g; ctx.fillRect(0, H - band - base * 2, W, band + base * 2);
    let y = H - band + pad;
    const badge = info.kind === 'MOVE' ? 'MOVE' : 'TIME ' + info.kind;
    ctx.font = `800 ${Math.round(base * 1.05)}px ${font}`;
    const bw = ctx.measureText(badge).width + pad * 1.6, bh = Math.round(base * 1.7);
    ctx.fillStyle = info.kind === 'OUT' ? '#b0372b' : info.kind === 'MOVE' ? '#c99a00' : '#1f8a4c';
    ctx.beginPath(); const r = Math.round(base * 0.35); ctx.moveTo(pad + r, y); ctx.arcTo(pad + bw, y, pad + bw, y + bh, r); ctx.arcTo(pad + bw, y + bh, pad, y + bh, r); ctx.arcTo(pad, y + bh, pad, y, r); ctx.arcTo(pad, y, pad + bw, y, r); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(badge, pad + pad * 0.8, y + bh / 2);
    ctx.font = `800 ${Math.round(base * 1.55)}px ${font}`; ctx.fillText(timeStr, pad + bw + pad, y + bh / 2);
    const tw = ctx.measureText(timeStr).width; ctx.font = `500 ${Math.round(base * 0.95)}px ${font}`; ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillText(dateStr, pad + bw + pad * 2 + tw, y + bh / 2);
    y += headH; ctx.textBaseline = 'top';
    lines.forEach((ln, i) => {
      ctx.font = `${i === 0 ? 700 : 500} ${Math.round(base * (i === 0 ? 1 : 0.82))}px ${font}`; ctx.fillStyle = i === 0 ? '#fff' : 'rgba(255,255,255,0.92)';
      let s = ln; while (s.length > 4 && ctx.measureText(s).width > W - pad * 2) s = s.slice(0, -2); ctx.fillText(s === ln ? s : s + '…', pad, y); y += lh;
    });
  }
  /** square 240×240 JPEG for employee photos */
  pickProfilePhoto(title) {
    return new Promise(async (resolve) => {
      const prevFacing = this.facingMode; this.facingMode = 'environment';
      const ov = document.createElement('div'); ov.className = 'att-cam';
      ov.innerHTML = `<div class="att-cam-top"><div><div class="att-cam-emp">${app.esc(title || 'Employee photo')}</div><small style="opacity:.8">Center the face inside the circle</small></div>
          <button type="button" class="att-cam-ghost" data-act="cancel" aria-label="Cancel">✕</button></div>
        <div class="att-cam-stage"><video playsinline muted autoplay></video><div class="att-cam-guide"></div><img class="att-cam-prev" alt="Preview" style="display:none;max-width:min(80vw,60vh);border-radius:50%"><div class="att-cam-msg" style="display:none"></div></div>
        <div class="att-cam-ctl live"><button type="button" class="att-cam-ghost small" data-act="upload" title="Upload from gallery">🖼</button><button type="button" class="att-cam-shutter" data-act="shoot" aria-label="Take photo"></button><button type="button" class="att-cam-ghost" data-act="switch">⟲</button></div>
        <div class="att-cam-ctl review" style="display:none"><button type="button" class="pr-btn o" data-act="retake">↺ Retake</button><button type="button" class="pr-btn" data-act="use">✓ Use photo</button></div>
        <input type="file" accept="image/*" style="display:none">`;
      document.body.appendChild(ov);
      const video = ov.querySelector('video'), guide = ov.querySelector('.att-cam-guide'), prev = ov.querySelector('.att-cam-prev'), msg = ov.querySelector('.att-cam-msg'), file = ov.querySelector('input[type=file]');
      const live = ov.querySelector('.live'), review = ov.querySelector('.review'); let result = null;
      const close = (v) => { this.stopStream(); this.facingMode = prevFacing; ov.remove(); resolve(v); };
      const show = () => { prev.src = result; prev.style.display = 'block'; video.style.display = 'none'; guide.style.display = 'none'; msg.style.display = 'none'; live.style.display = 'none'; review.style.display = 'flex'; };
      const start = async () => {
        prev.style.display = 'none'; review.style.display = 'none'; live.style.display = 'flex';
        if (!this.hasLiveCamera()) { msg.textContent = 'Camera not available. Tap 🖼 to upload a photo.'; msg.style.display = 'flex'; guide.style.display = 'none'; return; }
        try { video.style.display = 'block'; guide.style.display = 'block'; msg.style.display = 'none'; await this.startStream(video); }
        catch (e) { video.style.display = 'none'; guide.style.display = 'none'; msg.textContent = 'Camera is blocked or not available. Tap 🖼 to upload a photo instead.'; msg.style.display = 'flex'; }
      };
      file.addEventListener('change', async () => { const f = file.files && file.files[0]; if (!f) return; try { const img = await this.fileToImage(f); result = this.square(img, img.naturalWidth, img.naturalHeight); this.stopStream(); show(); } catch (e) { msg.textContent = 'Could not read that photo.'; msg.style.display = 'flex'; } });
      ov.addEventListener('click', async (ev) => {
        const el = ev.target.closest('[data-act]'); if (!el) return; const act = el.dataset.act;
        if (act === 'cancel') return close(null);
        if (act === 'use') return close(result);
        if (act === 'retake') { result = null; return start(); }
        if (act === 'upload') { file.value = ''; return file.click(); }
        if (act === 'switch') { this.facingMode = this.facingMode === 'user' ? 'environment' : 'user'; try { await this.startStream(video); } catch (e) { /* keep */ } return; }
        if (act === 'shoot' && video.videoWidth) { result = this.square(video, video.videoWidth, video.videoHeight); this.stopStream(); show(); }
      });
      start();
    });
  }
  square(src, w, h) {
    const side = Math.min(w, h), o = document.createElement('canvas'); o.width = 240; o.height = 240;
    o.getContext('2d').drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 240, 240);
    let q = 0.82, u = o.toDataURL('image/jpeg', q); while (u.length > 45000 && q > 0.3) { q -= 0.1; u = o.toDataURL('image/jpeg', q); } return u;
  }
}
const attGeo = new AttGeo();
const attCamera = new AttCamera();

Object.assign(FarmOpsApp.prototype, {

  attAllowed() { const u = auth.getCurrentUser(); return !!u && ATT_ROLES_UI.includes(u.role); },
  attIsAdmin() { return auth.isAdmin(); },
  attTabs() { return ATT_TABS.filter((t) => t[0] !== 'rules' || this.attIsAdmin()); },
  attState() { if (!this._att) this._att = { tab: 'tio', sel: new Set(), date: '', q: '', cut: null }; return this._att; },
  attToday() { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; },
  attNowHMS() { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; },
  attMin(t) { const m = String(t || '').match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/); if (!m) return null; let h = +m[1]; const mi = +m[2];
    if (m[3]) { const pm = m[3].toUpperCase() === 'PM'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; } return h * 60 + mi; },
  attFmt(min) { if (min == null) return ''; const h = Math.floor(min / 60) % 24, m = min % 60, ap = h >= 12 ? 'PM' : 'AM', hh = h % 12 || 12; return `${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ap}`; },
  attHours(a, b, s) { if (a == null || b == null) return { hours: '', ot: '' }; let d = b - a; if (d < 0) d += 1440; if (d >= Number(s.breakAfter) * 60) d -= Number(s.breakMin) || 0;
    const h = Math.round(Math.max(0, d) / 60 * 100) / 100; return { hours: h, ot: Math.max(0, Math.round((h - Number(s.regularHours)) * 100) / 100) }; },
  attLate(a, s) { const st = this.attMin(s.workStart || '07:00'); if (a == null || st == null) return 0; const l = a - st; return l > Number(s.grace || 0) ? l : 0; },
  attNewId(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },

  /* ---------------- data ---------------- */

  async attLoad(force) {
    const st = this.attState();
    if (!st.data) st.data = await db.getSetting('att:data', null);
    st.queue = (await db.getSetting('att:queue', null)) || [];
    st.phq = (await db.getSetting('att:phq', null)) || [];
    if (!st.photos) st.photos = (await db.getSetting('att:empPhotos', null)) || {};
    if (navigator.onLine && auth.getToken() && (force || !st.loadedAt || Date.now() - st.loadedAt > 60000)) {
      try {
        await this.attFlush();
        const t0 = Date.now();
        const res = await syncService.apiCall('ATT_GET', {});
        const t1 = Date.now();
        delete res.success;
        st.data = res; st.loadedAt = t1;
        await db.setSetting('att:data', res);
        await db.setSetting('att:clockOff', Math.round((Date.parse(res.serverTime) - (t0 + t1) / 2) / 60000));
        const since = (await db.getSetting('att:empPhotosAt', '')) || '';
        const ph = await syncService.apiCall('ATT_PHOTOS', { since });
        if (ph.photos && ph.photos.length) { ph.photos.forEach((p) => { st.photos[p.id] = p.image; }); await db.setSetting('att:empPhotos', st.photos); }
        await db.setSetting('att:empPhotosAt', ph.now);
      } catch (err) { if (err.code === 'FORBIDDEN') throw err; console.warn('[Attendance] using saved data:', err.message); }
    }
    return st.data;
  },
  async attFlush() {
    const st = this.attState();
    if (st.flushing) return st.flushing;
    st.flushing = (async () => {
      if (!navigator.onLine || !auth.getToken()) return 0;
      let sent = 0;
      let q = (await db.getSetting('att:queue', null)) || [];
      const send = q.filter((x) => !x.error);
      for (let i = 0; i < send.length; i += 20) {
        const part = send.slice(i, i + 20);
        const res = await syncService.apiCall('ATT_SUBMIT', { events: part.map((x) => x.entry) });
        const by = new Map(res.results.map((r) => [r.eventId, r]));
        q = ((await db.getSetting('att:queue', null)) || []).map((x) => { const r = by.get(x.entry.eventId); if (!r) return x; if (r.ok) { sent++; if (r.notes && r.notes.length) this.showToast(r.notes.slice(0, 3).join(' · '), 'warning'); return null; } return { ...x, error: r.error }; }).filter(Boolean);
        await db.setSetting('att:queue', q);
      }
      // photos after their records (one per request: phone uploads can be slow)
      let phq = (await db.getSetting('att:phq', null)) || [];
      for (const p of phq.slice()) {
        const dataUrl = await db.getSetting('att:ph:' + p.id, null);
        if (!dataUrl) { phq = phq.filter((x) => x.id !== p.id); continue; }
        try {
          const res = await syncService.apiCall('ATT_PHOTO_UPLOAD', { photos: [{ photoId: p.id, dataUrl, label: p.label, takenAt: p.takenAt }] });
          if ((res.uploaded || []).includes(p.id)) { phq = phq.filter((x) => x.id !== p.id); await db.setSetting('att:ph:' + p.id, null); }
          else if (res.failed && res.failed[0] && !res.failed[0].retry) { phq = phq.map((x) => (x.id === p.id ? { ...x, error: res.failed[0].error } : x)); }
        } catch (err) { break; }
        await db.setSetting('att:phq', phq);
      }
      await db.setSetting('att:phq', phq);
      st.queue = (await db.getSetting('att:queue', null)) || []; st.phq = phq;
      if (sent) st.loadedAt = 0;
      return sent;
    })();
    try { return await st.flushing; } catch (err) { console.warn('[Attendance] not sent yet:', err.message); return 0; } finally { st.flushing = null; }
  },
  async attQueue(entry, label) {
    const st = this.attState();
    st.queue = (await db.getSetting('att:queue', null)) || [];
    st.queue.push({ entry, label, savedAt: new Date().toISOString() });
    await db.setSetting('att:queue', st.queue);
  },
  async attSavePhoto(id, shot, label, date) {
    await db.setSetting('att:ph:' + id, shot.dataUrl);
    const st = this.attState();
    st.phq = (await db.getSetting('att:phq', null)) || [];
    st.phq.push({ id, label, date, takenAt: shot.takenAt });
    await db.setSetting('att:phq', st.phq);
  },
  async attSyncNow() { const n = await this.attFlush(); await this.attLoad(true); this.showToast(n ? `${n} sent.` : 'Up to date.', n ? 'success' : 'info'); this.attRender(); },
  async attRemoveQueued(id) {
    if (!confirm('Remove this entry from the phone? It was not saved on the server.')) return;
    const st = this.attState();
    st.queue = ((await db.getSetting('att:queue', null)) || []).filter((x) => x.entry.eventId !== id);
    await db.setSetting('att:queue', st.queue); this.attRender();
  },

  /** status of each employee on a date: server rows + entries still on this phone */
  attStatus(date) {
    const st = this.attState(), d = st.data || {}, out = {};
    (d.days || []).filter((x) => x.date === date).forEach((x) => { out[x.emp] = { state: x.type === 'LEAVE' ? 'leave' : x.tout ? 'out' : x.tin ? 'in' : 'none', tin: x.tin, tout: x.tout, block: '', lo: x.lo }; });
    (d.blocks || []).filter((b) => b.date === date && b.status === 'OPEN').forEach((b) => { if (out[b.emp] && out[b.emp].state === 'in') { out[b.emp].block = b.fb; out[b.emp].lo = b.lo; out[b.emp].since = b.bin; } });
    (st.queue || []).filter((q) => q.entry.date === date && !q.error).forEach((q) => {
      const e = q.entry, t = this.attFmt(this.attMin(e.time));
      e.employeeIds.forEach((id) => {
        const s = out[id] || (out[id] = { state: 'none' });
        if (e.kind === 'in' && s.state === 'none') Object.assign(s, { state: 'in', tin: t, block: e.farmBlock, lo: e.landOwner, since: t, pending: true });
        else if (e.kind === 'move' && s.state === 'in') Object.assign(s, { block: e.farmBlock, lo: e.landOwner, since: t, pending: true });
        else if (e.kind === 'out' && s.state === 'in') Object.assign(s, { state: 'out', tout: t, block: '', pending: true });
      });
    });
    return out;
  },
  attEmployees() { const d = (this.attState().data || {}); return (d.employees || []).slice().sort((a, b) => a.name.localeCompare(b.name)); },
  attBlocksList() {
    const bl = (auth.getAuthorizedBlocks ? auth.getAuthorizedBlocks() : []).filter((b) => (b.status || 'Active') !== 'Deactivated');
    return bl.slice().sort((a, b) => String(a.landOwnerName).localeCompare(String(b.landOwnerName)) || String(a.parcelNumber).localeCompare(String(b.parcelNumber), undefined, { numeric: true }) || String(a.farmBlockName).localeCompare(String(b.farmBlockName), undefined, { numeric: true }));
  },

  /* ---------------- page ---------------- */

  async renderAttendanceView(container, tab) {
    const st = this.attState();
    if (tab) st.tab = tab;
    if (!this.attTabs().some((t) => t[0] === st.tab)) st.tab = 'tio';
    this.attStyle();
    container.innerHTML = '<div class="prod-root pm-root att-root"><div class="pr-loading">Loading Manpower Attendance…</div></div>';
    try { await this.attLoad(); } catch (err) { container.innerHTML = `<div class="prod-root pm-root att-root"><div class="pr-card pr-pad"><b>Manpower Attendance</b><p class="pr-cap">${this.esc(err.message)}</p></div></div>`; return; }
    this.attRender();
  },
  attRender() {
    const root = document.getElementById('view-content-root');
    if (!root || !String(this.currentView || '').startsWith('attendance')) return;
    const st = this.attState(), e = (v) => this.esc(v), pend = st.queue || [], phq = st.phq || [];
    let body;
    if (!st.data) body = '<div class="pr-card pr-pad"><b>No data on this phone yet.</b><p class="pr-cap">Connect to the internet once to load Manpower Attendance.</p></div>';
    else if (!st.data.hrReady && st.tab !== 'rules') body = `<div class="pr-card pr-pad"><b>The HR spreadsheet is not set yet.</b><p class="pr-cap">${this.attIsAdmin() ? 'Open ⚙️ Rules and paste the link of the HR Google Sheet.' : 'Ask the Administrator to set it in Manpower Attendance → Rules.'}</p>${this.attIsAdmin() ? '<button type="button" class="pr-btn" onclick="app.navigateTo(\'attendance:rules\')">⚙️ Open Rules</button>' : ''}</div>`;
    else body = ({ tio: () => this.attTioHtml(), day: () => this.attDayHtml(), cut: () => this.attCutHtml(), emp: () => this.attEmpHtml(), rules: () => this.attRulesHtml() }[st.tab] || (() => this.attTioHtml()))();
    root.innerHTML = `<div class="prod-root pm-root att-root">
      <div class="pr-tabs" role="tablist">${this.attTabs().map(([k, ic, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" class="${st.tab === k ? 'on' : ''}" onclick="app.navigateTo('attendance:${k}')">${ic} ${e(l)}</button>`).join('')}</div>
      ${pend.length || phq.length ? `<div class="pr-pending ${pend.some((q) => q.error) ? 'bad' : ''}"><div><b>${pend.length} entr${pend.length === 1 ? 'y' : 'ies'}${phq.length ? ` and ${phq.length} photo${phq.length === 1 ? '' : 's'}` : ''} waiting on this phone</b><span class="pr-cap">They are sent when there is signal.</span></div>
        <button type="button" class="pr-btn sm" onclick="app.attSyncNow()">🔄 Send now</button>
        ${pend.filter((q) => q.error).map((q) => `<div class="pr-pq"><span>${e(q.label)}</span><span class="pr-err">${e(q.error)}</span><button type="button" class="pr-x" onclick="app.attRemoveQueued('${e(q.entry.eventId)}')">Remove</button></div>`).join('')}</div>` : ''}
      ${body}</div>`;
    if (st.tab === 'tio') this.attGpsBadge();
  },

  /* ---------------- 🕐 Time IN / OUT ---------------- */

  attTioHtml() {
    const st = this.attState(), e = (v) => this.esc(v), s = st.data.settings, today = this.attToday();
    const blocks = this.attBlocksList(), los = [...new Set(blocks.map((b) => b.landOwnerName))];
    if (!st.lo || !los.includes(st.lo)) st.lo = los[0] || '';
    const lb = blocks.filter((b) => b.landOwnerName === st.lo);
    if (!lb.some((b) => b.blockId === st.blockId)) st.blockId = (lb[0] || {}).blockId || '';
    const status = this.attStatus(today);
    const emps = this.attEmployees().filter((x) => x.status === 'Active' && (!st.q || `${x.name} ${x.id}`.toLowerCase().includes(st.q.toLowerCase())));
    const pill = (x) => { const v = status[x.id] || { state: 'none' };
      return v.state === 'in' ? `<span class="att-st in">● Working${v.pending ? ' · on phone' : ''}</span>` : v.state === 'out' ? `<span class="att-st out">Out ${e(v.tout || '')}</span>` : v.state === 'leave' ? '<span class="att-st lv">On leave</span>' : '<span class="att-st no">Not in yet</span>'; };
    const sub = (x) => { const v = status[x.id] || {}; return v.state === 'in' ? ` · in ${e(v.block || '—')} since ${e(v.since || v.tin || '')}` : v.state === 'out' ? ` · ${e(v.tin)} – ${e(v.tout)}` : ''; };
    const av = (x) => st.photos[x.id] ? `<img class="att-av" src="${st.photos[x.id]}" alt="">` : `<span class="att-av ph">${e(x.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}</span>`;
    const counts = { in: 0, out: 0, none: 0 }; emps.forEach((x) => { const v = (status[x.id] || {}).state || 'none'; counts[v === 'leave' ? 'none' : v]++; });
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('🕐', `Time IN / OUT · ${new Date().toLocaleDateString('en-PH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`, `${counts.in} working · ${counts.out} out · ${counts.none} not in yet`)}
      <div class="pr-body"><div class="att-gps" id="att-gps">📍 Checking GPS…</div>
        <div class="pr-fields"><label>Land owner<select onchange="app.attSet('lo', this.value)">${los.map((l) => `<option ${l === st.lo ? 'selected' : ''}>${e(l)}</option>`).join('') || '<option value="">No blocks assigned</option>'}</select></label>
          <label>Block now<select onchange="app.attSet('blockId', this.value)">${lb.map((b) => `<option value="${e(b.blockId)}" ${b.blockId === st.blockId ? 'selected' : ''}>${e(b.parcelNumber)} · ${e(b.farmBlockName)}</option>`).join('')}</select></label></div>
        <div class="att-selrow"><label class="att-all"><input type="checkbox" onchange="app.attSelAll(this.checked)" ${emps.length && emps.every((x) => st.sel.has(x.id)) ? 'checked' : ''}> Select whole crew</label>
          <input type="search" placeholder="Search name or ID" value="${e(st.q)}" oninput="app.attSearch(this.value)" aria-label="Search employee"></div>
        <div class="att-crew">${emps.map((x) => `<label class="att-wk"><input type="checkbox" ${st.sel.has(x.id) ? 'checked' : ''} onchange="app.attSel('${e(x.id)}', this.checked)">${av(x)}<span><b>${e(x.name)}</b><small>${e(x.id)}${x.position ? ' · ' + e(x.position) : ''}${sub(x)}</small></span>${pill(x)}</label>`).join('') || `<p class="pr-cap">No employees yet. Add them in 👥 Employees${this.attIsAdmin() ? ' or import from CocoTrack in ⚙️ Rules' : ''}.</p>`}</div>
        <div class="att-acts"><button type="button" class="i" onclick="app.attAct('in')">🟢 TIME IN<small>start of day${s.photoMode !== 'off' ? ' · photo' : ''}</small></button>
          <button type="button" class="m" onclick="app.attAct('move')">➡ MOVE TO BLOCK<small>to the block chosen above${s.movePhotoMode !== 'off' ? ' · crew photo' : ''}</small></button>
          <button type="button" class="o" onclick="app.attAct('out')">🔴 TIME OUT<small>end of day${s.photoMode !== 'off' ? ' · photo' : ''}</small></button></div>
        <p class="pr-cap">Tick one worker or the whole crew. Time IN / OUT: one face photo per worker. Move to block: one crew photo (${s.movePhotoMode === 'required' ? 'required' : s.movePhotoMode === 'optional' ? 'you can skip it' : 'off'}). Everything is saved on the phone first.</p></div></div>
      <div>${this.attLogHtml(today)}</div></div>`;
  },
  attLogHtml(date) {
    const st = this.attState(), e = (v) => this.esc(v), d = st.data;
    const names = new Map((d.employees || []).map((x) => [x.id, x.name]));
    const items = [];
    (st.queue || []).filter((q) => q.entry.date === date).forEach((q) => items.push({ t: this.attMin(q.entry.time), kind: q.entry.kind, who: q.entry.employeeIds.map((i) => names.get(i) || i), where: q.entry.farmBlock, pend: true, err: q.error }));
    (d.blocks || []).filter((b) => b.date === date).forEach((b) => { items.push({ t: this.attMin(b.bin), kind: 'blk', who: [b.name], where: b.fb, txt: `${b.bin} – ${b.bout || '…'}` }); });
    items.sort((a, b) => (b.t || 0) - (a.t || 0));
    const ic = { in: '🟢', move: '➡', out: '🔴', blk: '▸' };
    return `<div class="pr-card">${this.prodHead('🧾', 'Today', 'On this phone (waiting) and saved in the HR sheet')}<div class="pr-body att-log">${items.slice(0, 40).map((x) => `<div>${ic[x.kind]} <b>${e(x.who.length > 3 ? x.who.slice(0, 3).join(', ') + ` +${x.who.length - 3}` : x.who.join(', '))}</b> ${x.kind === 'blk' ? `${e(x.where)} · ${e(x.txt)}` : `${e(this.attFmt(x.t))} · ${x.kind === 'out' ? 'Time OUT' : x.kind === 'in' ? 'Time IN · ' + e(x.where) : 'moved to ' + e(x.where)}`}${x.pend ? ` <span class="pr-pill ${x.err ? 'out' : 'low'}">${x.err ? 'error' : 'on phone'}</span>` : ''}</div>`).join('') || '<p class="pr-cap">Nothing yet today.</p>'}</div></div>`;
  },
  attSet(k, v) { const st = this.attState(); st[k] = v; if (k === 'lo') st.blockId = ''; this.attRender(); },
  attSel(id, on) { const st = this.attState(); if (on) st.sel.add(id); else st.sel.delete(id); },
  attSelAll(on) { const st = this.attState(); this.attEmployees().filter((x) => x.status === 'Active' && (!st.q || `${x.name} ${x.id}`.toLowerCase().includes(st.q.toLowerCase()))).forEach((x) => (on ? st.sel.add(x.id) : st.sel.delete(x.id))); this.attRender(); },
  attSearch(v) { const st = this.attState(); st.q = v; clearTimeout(this._attQ); this._attQ = setTimeout(() => { this.attRender(); const i = document.querySelector('.att-selrow input[type=search]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250); },
  async attGpsBadge() {
    const el = document.getElementById('att-gps'); if (!el) return;
    const st = this.attState(), pos = await attGeo.getFreshPosition(12000);
    st.lastPos = pos;
    const g = (st.data.geofences || []).find((x) => x.blockId === st.blockId), c = attGeo.check(pos, g, st.data.settings);
    const el2 = document.getElementById('att-gps'); if (!el2) return;
    el2.className = 'att-gps ' + (c.status === 'INSIDE' ? 'ok' : c.status === 'OUTSIDE' ? 'bad' : '');
    el2.textContent = pos && !pos.error ? `📍 GPS ±${pos.acc} m · ${c.text}` : pos && pos.error === 'PERMISSION_DENIED' ? '📍 Location is blocked — allow it for this site' : '📍 No GPS signal yet';
  },

  async attAct(kind) {
    const st = this.attState(), s = st.data.settings, today = this.attToday(), status = this.attStatus(today);
    const emps = this.attEmployees().filter((x) => st.sel.has(x.id));
    if (!emps.length) { this.showToast('Tick at least one worker.', 'warning'); return; }
    const blk = this.attBlocksList().find((b) => b.blockId === st.blockId);
    if (kind !== 'out' && !blk) { this.showToast('Choose the block.', 'warning'); return; }
    const ok = emps.filter((x) => { const v = (status[x.id] || {}).state || 'none'; return kind === 'in' ? v === 'none' : v === 'in' && (kind === 'out' || (status[x.id].block !== blk.farmBlockName || status[x.id].lo !== blk.landOwnerName)); });
    const skip = emps.length - ok.length;
    if (!ok.length) { this.showToast(kind === 'in' ? 'They already have Time IN today (or are on leave).' : kind === 'move' ? 'Nobody to move: they are not working or already in that block.' : 'Nobody to time out: they are not working.', 'warning'); return; }
    this.showToast('Getting GPS…', 'info');
    const pos = await attGeo.getFreshPosition(15000);
    const g = blk ? (st.data.geofences || []).find((x) => x.blockId === blk.blockId) : null;
    const chk = kind === 'out' ? attGeo.check(pos, g || (st.data.geofences || []).find((x) => x.blockId === st.blockId), s) : attGeo.check(pos, g, s);
    if (chk.status === 'OUTSIDE' && kind !== 'out') {
      if (s.geofenceMode === 'block') { this.showToast(`Outside the block (${chk.distance} m). Time IN / Move is blocked here.`, 'error'); return; }
      if (s.geofenceMode === 'warn' && !confirm(`You are ${chk.distance} m from ${blk.farmBlockName} (radius ${chk.radius} m). Save anyway? It will be flagged.`)) return;
    }
    if (pos && pos.error === 'PERMISSION_DENIED' && !confirm('Location is blocked, so there is no GPS for this entry. Save anyway?')) return;
    const clock = (await db.getSetting('att:clockOff', 0)) || 0;
    const sup = (auth.getCurrentUser() || {}).fullName || auth.getEmployeeName();
    const base = { date: today, landOwner: blk ? blk.landOwnerName : '', parcel: blk ? blk.parcelNumber : '', farmBlock: blk ? blk.farmBlockName : '', blockId: blk ? blk.blockId : '',
      lat: pos && !pos.error ? pos.lat : '', lng: pos && !pos.error ? pos.lng : '', acc: pos && !pos.error ? pos.acc : '', clockOffsetMin: clock };
    const geoText = chk.text + (chk.weak ? ' · weak GPS' : '');
    let saved = 0;
    if (kind === 'move') {
      let photoId = '';
      if (s.movePhotoMode !== 'off') {
        const shot = await attCamera.capture({ kind: 'MOVE', title: `Crew photo · ${ok.length} worker${ok.length === 1 ? '' : 's'}`, sub: `→ ${blk.farmBlockName}`, allowSkip: s.movePhotoMode === 'optional', geofenceText: geoText,
          lines: [`${ok.length} worker${ok.length === 1 ? '' : 's'}: ${ok.map((x) => x.name).join(', ')}`, `Land owner: ${blk.landOwnerName}  |  Moved to: ${blk.parcelNumber} · ${blk.farmBlockName}`, `GPS: ${attGeo.format(pos)}`, `Geofence: ${geoText}`, `Supervisor: ${sup}`] });
        if (!shot) return;
        if (!shot.skipped) { photoId = this.attNewId('PH'); await this.attSavePhoto(photoId, shot, `MOVE ${ok.length} workers → ${blk.farmBlockName}`, today); }
      }
      const ev = { ...base, eventId: this.attNewId('EV'), kind: 'move', time: this.attNowHMS(), employeeIds: ok.map((x) => x.id), photoId, deviceTime: new Date().toISOString() };
      await this.attQueue(ev, `Move ${ok.length} → ${blk.farmBlockName}`); saved = ok.length;
    } else {
      const K = kind === 'in' ? 'IN' : 'OUT';
      for (const x of ok) {
        let photoId = '';
        if (s.photoMode !== 'off') {
          const shot = await attCamera.capture({ kind: K, title: x.name, sub: `(${x.id})`, refPhoto: st.photos[x.id], allowSkip: s.photoMode === 'optional', geofenceText: geoText,
            lines: [`${x.name}  (ID ${x.id})`, `Land owner: ${base.landOwner || (status[x.id] || {}).lo || '-'}  |  Block: ${base.farmBlock || (status[x.id] || {}).block || '-'}`, `GPS: ${attGeo.format(pos)}`, `Geofence: ${geoText}`, `Supervisor: ${sup}`] });
          if (!shot) break;   // cancelled: stop here, the ones already done are saved
          if (!shot.skipped) { photoId = this.attNewId('PH'); await this.attSavePhoto(photoId, shot, `${K} ${x.name} ${x.id}`, today); }
        }
        const ev = { ...base, eventId: this.attNewId('EV'), kind, time: this.attNowHMS(), employeeIds: [x.id], photoIds: photoId ? { [x.id]: photoId } : {}, deviceTime: new Date().toISOString() };
        if (kind === 'out') { const v = status[x.id] || {}; ev.farmBlock = ev.farmBlock || v.block || ''; }
        await this.attQueue(ev, `Time ${K} ${x.name}`); saved++;
      }
    }
    if (!saved) return;
    st.sel.clear();
    this.showToast(`${saved} saved${skip ? ` · ${skip} skipped (already ${kind === 'in' ? 'in' : 'out or not working'})` : ''}.`, 'success');
    this.attRender();
    if (navigator.onLine) { await this.attFlush(); await this.attLoad(true); this.attRender(); }
  },

  /* ---------------- 📋 Day board ---------------- */

  attDayHtml() {
    const st = this.attState(), e = (v) => this.esc(v), d = st.data, s = d.settings;
    if (!st.date) st.date = this.attToday();
    const date = st.date, status = this.attStatus(date);
    const emps = this.attEmployees();
    const days = new Map((d.days || []).filter((x) => x.date === date).map((x) => [x.emp, x]));
    const blks = (d.blocks || []).filter((b) => b.date === date);
    const colors = {}; let ci = 0;
    blks.forEach((b) => { if (!colors[b.fb]) colors[b.fb] = ATT_COLORS[ci++ % ATT_COLORS.length]; });
    const X = (m) => Math.max(0, Math.min(100, (m - 300) / 840 * 100));   // 05:00 – 19:00
    const nowM = date === this.attToday() ? new Date().getHours() * 60 + new Date().getMinutes() : 1140;
    const rows = emps.filter((x) => days.has(x.id) || status[x.id]).map((x) => {
      const r = days.get(x.id), v = status[x.id] || {}, mine = blks.filter((b) => b.emp === x.id).sort((a, b) => this.attMin(a.bin) - this.attMin(b.bin));
      const flags = [];
      if (r && r.late) flags.push(`Late ${r.late} min`);
      if (r && /^OUTSIDE/.test(r.geoIn)) flags.push('Outside block at IN');
      if (mine.some((b) => /^OUTSIDE/.test(b.geoIn))) flags.push('Outside block at a move');
      if (r && r.clock) flags.push(r.clock);
      if (r && r.tin && !r.tout && date < this.attToday()) flags.push('No Time OUT');
      if (r && r.adjustedBy) flags.push('Adjusted');
      if (v.pending) flags.push('Changes on phone');
      const bar = mine.map((b) => { const a = this.attMin(b.bin), z = b.bout ? this.attMin(b.bout) : nowM; return `<div style="left:${X(a)}%;width:${Math.max(0.8, X(z) - X(a))}%;background:${colors[b.fb]}${b.bout ? '' : ';opacity:.65'}" title="${e(b.fb)} ${e(b.bin)} – ${e(b.bout || 'now')}">${e(b.fb.replace(/^Farm\s*/i, 'F').replace(/\s*Block\s*/i, ' B'))}</div>`; }).join('');
      return `<tr><td><b>${e(x.name)}</b><div class="pr-cap" style="margin:0">${e(x.id)}</div></td>
        <td style="min-width:300px">${r && r.type === 'LEAVE' ? `<span class="pr-pill">🏖 ${e(r.leaveType || 'Leave')}</span>` : `<div class="att-tl">${bar}</div><div class="att-ax"><span>5</span><span>8</span><span>11</span><span>14</span><span>17</span><span>19</span></div>
          <div class="pr-cap" style="margin:2px 0 0">${mine.map((b) => `${e(b.fb)} ${e(b.bin)}–${e(b.bout || '…')}${b.hours !== '' ? ` (${b.hours} h)` : ''}${this.attIsAdmin() ? ` <button type="button" class="att-mini" onclick="app.attAdjOpen('block','${e(b.id)}')">✏️</button>` : ''}${b.photo && /^https/.test(b.photo) ? ` <button type="button" class="att-mini" onclick="app.attPhotoView('${e(b.photo)}')">📷</button>` : ''}`).join(' · ') || (v.pending ? 'On this phone, not sent yet' : '')}</div>`}</td>
        <td>${e(r ? r.tin : v.tin || '')}${r && /^https/.test(r.photoIn) ? ` <button type="button" class="att-mini" onclick="app.attPhotoView('${e(r.photoIn)}')">📷</button>` : ''}</td>
        <td>${e(r ? r.tout : v.tout || '')}${r && /^https/.test(r.photoOut) ? ` <button type="button" class="att-mini" onclick="app.attPhotoView('${e(r.photoOut)}')">📷</button>` : ''}</td>
        <td class="num">${r && r.hours !== '' ? r.hours.toFixed(2) : '—'}</td><td class="num">${r && r.ot ? r.ot.toFixed(2) : r && r.hours !== '' ? '0' : '—'}</td>
        <td>${flags.length ? `<span class="att-flag">${e(flags.join(' · '))}</span>` : '✓'}${this.attIsAdmin() && r && r.type !== 'LEAVE' ? ` <button type="button" class="att-mini" onclick="app.attAdjOpen('day','${e(r.id)}')">✏️ Adjust</button>` : ''}</td></tr>`;
    });
    return `<div class="pr-card">${this.prodHead('📋', 'Day board', 'Time per block for each worker · first IN = day Time IN, last OUT = day Time OUT')}
      <div class="pr-body"><div class="pr-filt" style="margin-top:0"><input type="date" value="${e(date)}" max="${this.attToday()}" onchange="app.attSet('date', this.value)" aria-label="Date">
        <button type="button" class="pr-btn o sm" style="margin:0" onclick="app.attLeaveOpen()">🏖 Mark leave</button><button type="button" class="pr-btn o sm" style="margin:0" onclick="app.attSyncNow()">🔄 Refresh</button></div>
      <div class="pr-scroll"><table class="pr-inv att-day"><thead><tr><th>Worker</th><th>Blocks (05:00 – 19:00)</th><th>Day IN</th><th>Day OUT</th><th class="num">Hours</th><th class="num">OT</th><th>Flags</th></tr></thead>
      <tbody>${rows.join('') || '<tr><td colspan="7" class="pr-cap">No attendance on this date.</td></tr>'}</tbody></table></div>
      <p class="pr-cap">Hours = Day OUT − Day IN − ${e(s.breakMin)} min break (when the day is ${e(s.breakAfter)} h or more). OT = above ${e(s.regularHours)} h. Block hours = time inside each block; the gap between blocks is travel. Days older than ${e(s.daysKept)} days are in the HR sheet and in 📅 Cut-off (online).</p></div></div>`;
  },
  async attPhotoView(url) {
    if (!navigator.onLine) { this.showToast('Photos open when there is internet.', 'warning'); return; }
    try {
      const res = await syncService.apiCall('ATT_PHOTO_GET', { url });
      this.pmModal('📷 Attendance photo', `<img src="data:image/jpeg;base64,${res.data}" alt="Attendance photo" style="width:100%;border-radius:12px">`, 'Close', () => this.closeModal('form-modal'));
    } catch (err) { this.showToast(err.message, 'error'); }
  },
  attAdjOpen(kind, id) {
    const d = this.attState().data, e = (v) => this.esc(v);
    const r = kind === 'day' ? (d.days || []).find((x) => x.id === id) : (d.blocks || []).find((x) => x.id === id);
    if (!r) return;
    const a = kind === 'day' ? r.tin : r.bin, b = kind === 'day' ? r.tout : r.bout;
    const to24 = (t) => { const m = this.attMin(t); return m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
    this.pmModal(`✏️ Adjust ${kind === 'day' ? 'day' : 'block time'} · ${r.name}`, `<p class="pr-cap">${e(r.date)}${kind === 'block' ? ' · ' + e(r.fb) : ''}. The original time is kept in the HR sheet with your name and the reason.</p>
      <div class="pr-fields"><label>${kind === 'day' ? 'Time IN' : 'Block IN'} *<input type="time" id="att-a-in" value="${to24(a)}"></label><label>${kind === 'day' ? 'Time OUT' : 'Block OUT'}<input type="time" id="att-a-out" value="${to24(b)}"></label>
      <label class="full">Reason *<input id="att-a-why" maxlength="200" placeholder="e.g. forgot to Time OUT"></label></div>`, 'Save adjustment', async () => {
      const v = (i) => ((document.getElementById(i) || {}).value || '').trim();
      const f = (t) => (t ? this.attFmt(this.attMin(t)) : '');
      if (!v('att-a-in') || !v('att-a-why')) { this.showToast('Time IN and reason are needed.', 'warning'); return; }
      try {
        const res = await syncService.apiCall('ATT_ADJUST', kind === 'day' ? { kind, recordId: id, timeIn: f(v('att-a-in')), timeOut: f(v('att-a-out')), reason: v('att-a-why') } : { kind, logId: id, blockIn: f(v('att-a-in')), blockOut: f(v('att-a-out')), reason: v('att-a-why') });
        this.closeModal('form-modal'); this.showToast(res.message, 'success'); await this.attLoad(true); this.attRender();
      } catch (err) { this.showToast(err.message, 'error'); }
    });
  },
  attLeaveOpen() {
    const e = (v) => this.esc(v), emps = this.attEmployees().filter((x) => x.status === 'Active');
    this.pmModal('🏖 Mark leave', `<div class="pr-fields"><label>From *<input type="date" id="att-l-from" value="${this.attToday()}"></label><label>To *<input type="date" id="att-l-to" value="${this.attToday()}"></label>
      <label>Leave type<select id="att-l-type"><option>Sick leave</option><option>Vacation leave</option><option>Emergency leave</option><option>Day off</option><option>Other</option></select></label><label>Remarks<input id="att-l-rem" maxlength="200"></label></div>
      <div class="att-leave-list">${emps.map((x) => `<label><input type="checkbox" class="att-l-emp" value="${e(x.id)}"> ${e(x.name)} <small>${e(x.id)}</small></label>`).join('')}</div>
      <p class="pr-cap">Rest days and days that already have attendance are skipped.</p>`, 'Save leave', async () => {
      const ids = [...document.querySelectorAll('.att-l-emp:checked')].map((c) => c.value), v = (i) => ((document.getElementById(i) || {}).value || '').trim();
      if (!ids.length) { this.showToast('Tick at least one employee.', 'warning'); return; }
      if (!navigator.onLine) { this.showToast('Leave needs internet.', 'warning'); return; }
      try { const res = await syncService.apiCall('ATT_LEAVE', { employeeIds: ids, from: v('att-l-from'), to: v('att-l-to'), leaveType: v('att-l-type'), remarks: v('att-l-rem') }); this.closeModal('form-modal'); this.showToast(res.message, 'success'); await this.attLoad(true); this.attRender(); }
      catch (err) { this.showToast(err.message, 'error'); }
    });
  },

  /* ---------------- 📅 Cut-off summary ---------------- */

  attCutoff(ds) { const [y, m, d] = ds.split('-').map(Number), last = new Date(y, m, 0).getDate(), ym = `${y}-${String(m).padStart(2, '0')}`; return d <= 15 ? { from: `${ym}-01`, to: `${ym}-15` } : { from: `${ym}-16`, to: `${ym}-${last}` }; },
  attShift(ds, n) { const [y, m, d] = ds.split('-').map(Number), t = new Date(y, m - 1, d + n), p = (x) => String(x).padStart(2, '0'); return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`; },
  attCutHtml() {
    const st = this.attState(), e = (v) => this.esc(v);
    if (!st.cut) st.cut = { ...this.attCutoff(this.attToday()), sup: '' };
    const c = st.cut, key = `${c.from}|${c.to}`;
    if (!st.cutData || st.cutData.key !== key) { this.attCutLoad(); return `<div class="pr-card pr-pad">Loading ${e(c.from)} → ${e(c.to)}…</div>`; }
    const sum = this.attCutCompute(st.cutData);
    const quick = [['cur', 'This cut-off'], ['prev', 'Previous cut-off'], ['month', 'This month'], ['lmonth', 'Last month']];
    const fm = (m) => (m ? `${Math.floor(m / 60) ? Math.floor(m / 60) + 'h ' : ''}${String(m % 60).padStart(Math.floor(m / 60) ? 2 : 1, '0')}m` : '0');
    st.cutRows = sum.rows;
    return `<div class="pr-card">${this.prodHead('📅', `Cut-off summary · ${c.from} → ${c.to}`, `${sum.workDays} working day(s) · ${st.cutData.source === 'server' ? 'from the HR sheet' : 'phone only (offline)'}`)}<div class="pr-body">
      <div class="pr-filt" style="margin-top:0">${quick.map(([k, l]) => `<button type="button" class="pr-btn o sm" style="margin:0" onclick="app.attCutQuick('${k}')">${l}</button>`).join('')}
        <input type="date" value="${e(c.from)}" onchange="app.attCutSet('from', this.value)" aria-label="From"><input type="date" value="${e(c.to)}" onchange="app.attCutSet('to', this.value)" aria-label="To">
        ${this.attIsAdmin() ? `<select onchange="app.attCutSet('sup', this.value)" aria-label="Supervisor"><option value="">All supervisors</option>${(st.data.supervisors || []).map((x) => `<option value="${e(x.id)}" ${x.id === c.sup ? 'selected' : ''}>${e(x.name)}</option>`).join('')}</select>` : ''}
        <button type="button" class="pr-btn sm" style="margin:0" onclick="app.attCsv()">⬇ CSV for payroll</button></div>
      <div class="pr-tiles"><div class="t"><b>${sum.rows.length}</b><small>Manpower</small></div><div class="t"><b>${sum.tot.present}</b><small>Days present</small></div><div class="t ${sum.tot.absent ? 'bad' : ''}"><b>${sum.tot.absent}</b><small>Absent</small></div><div class="t"><b>${sum.tot.leave}</b><small>Leave</small></div><div class="t ${sum.tot.late ? 'warn' : ''}"><b>${sum.tot.late}</b><small>Times late</small></div><div class="t"><b>${Math.round(sum.tot.hours * 10) / 10}</b><small>Hours</small></div><div class="t"><b>${Math.round(sum.tot.ot * 10) / 10}</b><small>OT hours</small></div></div>
      <div class="pr-scroll"><table class="pr-inv att-cut"><thead><tr><th>Employee</th><th>Supervisor</th><th class="num">Present</th><th class="num">Absent</th><th class="num">Leave</th><th class="num">Late</th><th class="num">Late time</th><th class="num">Hours</th><th class="num">OT</th><th>Hours per block</th></tr></thead><tbody>
      ${sum.groups.map((g) => g.rows.map((r) => `<tr class="it" onclick="app.attCutOpen('${e(r.id)}')"><td><b>${e(r.name)}</b> <small class="pr-cap">${e(r.id)}</small>${r.noOut ? ` <span class="att-flag">${r.noOut} no OUT</span>` : ''}</td><td>${e(r.sup)}</td><td class="num">${r.present}</td><td class="num ${r.absent ? 'att-flag' : ''}">${r.absent}</td><td class="num">${r.leave}</td><td class="num">${r.late}</td><td class="num">${fm(r.lateMin)}</td><td class="num"><b>${r.hours.toFixed(2)}</b></td><td class="num">${r.ot.toFixed(2)}</td><td><small>${e(r.blockTxt)}</small></td></tr>
        ${st.cutOpen === r.id ? `<tr><td colspan="10"><div class="att-days">${r.days.map((dd) => `<span class="${dd.status.toLowerCase()}">${e(dd.date.slice(5))} ${dd.status === 'PRESENT' ? `${e(dd.tin)}–${e(dd.tout || '…')}${dd.late ? ` · late ${dd.late}m` : ''}` : dd.status === 'LEAVE' ? e(dd.note) : 'absent'}</span>`).join('')}</div></td></tr>` : ''}`).join('') + (this.attIsAdmin() && sum.groups.length > 1 ? `<tr class="att-sub"><td colspan="2">${e(g.name)} — subtotal</td><td class="num">${g.present}</td><td class="num">${g.absent}</td><td class="num">${g.leave}</td><td class="num">${g.late}</td><td class="num">${fm(g.lateMin)}</td><td class="num">${g.hours.toFixed(2)}</td><td class="num">${g.ot.toFixed(2)}</td><td></td></tr>` : '')).join('') || '<tr><td colspan="10" class="pr-cap">No employees.</td></tr>'}</tbody></table></div>
      <p class="pr-cap">Present = a day with Time IN. Late = Time IN after ${e(st.data.settings.workStart)} + ${e(st.data.settings.grace)} min grace (counted from ${e(st.data.settings.workStart)}). Absent = a working day up to today with no Time IN and no leave (rest day and days before Date Enrolled not counted). Tap a person for the day-by-day list.</p></div></div>`;
  },
  async attCutLoad() {
    const st = this.attState(), c = st.cut, key = `${c.from}|${c.to}`;
    if (this._attCutLoading === key) return;
    this._attCutLoading = key;
    let data = null;
    if (navigator.onLine) { try { const r = await syncService.apiCall('ATT_GET', { from: c.from, to: c.to }); data = { key, days: r.days, blocks: r.blocks, employees: r.employees, source: 'server' }; } catch (err) { data = null; } }
    if (!data) { const d = st.data; data = { key, days: (d.days || []).filter((x) => x.date >= c.from && x.date <= c.to), blocks: (d.blocks || []).filter((x) => x.date >= c.from && x.date <= c.to), employees: d.employees || [], source: 'phone' }; }
    this._attCutLoading = '';
    if (`${st.cut.from}|${st.cut.to}` !== key) return;
    st.cutData = data; this.attRender();
  },
  attCutCompute(cd) {
    const st = this.attState(), s = st.data.settings, c = st.cut, today = this.attToday(), rest = Number(s.restDay);
    const work = []; for (let d = c.from; d <= c.to && d <= today; d = this.attShift(d, 1)) { const [y, m, dd] = d.split('-').map(Number); if (new Date(y, m - 1, dd).getDay() !== rest) work.push(d); }
    let emps = cd.employees || []; if (c.sup) emps = emps.filter((x) => x.supervisorId === c.sup);
    const byEmp = new Map(); (cd.days || []).forEach((r) => { if (!byEmp.has(r.emp)) byEmp.set(r.emp, new Map()); byEmp.get(r.emp).set(r.date, r); });
    const blkBy = new Map(); (cd.blocks || []).forEach((b) => { if (b.hours === '' || b.hours == null) return; const m = blkBy.get(b.emp) || new Map(); m.set(b.fb, (m.get(b.fb) || 0) + Number(b.hours)); blkBy.set(b.emp, m); });
    const rows = emps.filter((x) => x.status === 'Active' || byEmp.has(x.id)).map((x) => {
      const recs = byEmp.get(x.id) || new Map(), enrolled = x.enrolled || '0000-00-00';
      let present = 0, absent = 0, leave = 0, late = 0, lateMin = 0, hours = 0, ot = 0, noOut = 0; const days = [];
      [...new Set([...work, ...recs.keys()])].sort().forEach((d) => {
        if (d > today) return;
        const r = recs.get(d);
        if (r && r.type === 'LEAVE') { leave++; days.push({ date: d, status: 'LEAVE', note: r.leaveType || 'Leave' }); }
        else if (r && r.tin) {
          present++; const lm = r.late != null && r.late !== '' ? Number(r.late) : this.attLate(this.attMin(r.tin), s); if (lm) { late++; lateMin += lm; }
          const h = r.hours !== '' && r.hours != null ? { hours: Number(r.hours), ot: Number(r.ot) || 0 } : this.attHours(this.attMin(r.tin), this.attMin(r.tout), s);
          if (h.hours === '' || isNaN(h.hours)) noOut++; else { hours += h.hours; ot += h.ot; }
          days.push({ date: d, status: 'PRESENT', tin: r.tin, tout: r.tout, late: lm });
        } else if (work.includes(d) && d >= enrolled) { absent++; days.push({ date: d, status: 'ABSENT' }); }
      });
      const bm = [...(blkBy.get(x.id) || new Map()).entries()].sort((a, b) => b[1] - a[1]);
      return { id: x.id, name: x.name, sup: x.supervisorName || 'Unassigned', supId: x.supervisorId, present, absent, leave, late, lateMin, hours: Math.round(hours * 100) / 100, ot: Math.round(ot * 100) / 100, noOut, days,
        blocks: bm, blockTxt: bm.slice(0, 3).map(([k, v]) => `${k} ${Math.round(v * 10) / 10}`).join(' · ') + (bm.length > 3 ? ` +${bm.length - 3}` : '') };
    }).sort((a, b) => a.sup.localeCompare(b.sup) || a.name.localeCompare(b.name));
    const groups = []; rows.forEach((r) => { let g = groups.find((x) => x.id === r.supId); if (!g) groups.push(g = { id: r.supId, name: r.sup, rows: [], present: 0, absent: 0, leave: 0, late: 0, lateMin: 0, hours: 0, ot: 0 });
      g.rows.push(r); ['present', 'absent', 'leave', 'late', 'lateMin', 'hours', 'ot'].forEach((k) => { g[k] += r[k]; }); });
    const tot = { present: 0, absent: 0, leave: 0, late: 0, hours: 0, ot: 0 }; rows.forEach((r) => Object.keys(tot).forEach((k) => { tot[k] += r[k]; }));
    return { rows, groups, tot, workDays: work.length };
  },
  attCutQuick(k) {
    const st = this.attState(), t = this.attToday(), cur = this.attCutoff(t), [y, m] = t.split('-').map(Number), p = (n) => String(n).padStart(2, '0');
    const r = k === 'cur' ? cur : k === 'prev' ? this.attCutoff(this.attShift(cur.from, -1)) : k === 'month' ? { from: `${y}-${p(m)}-01`, to: `${y}-${p(m)}-${new Date(y, m, 0).getDate()}` }
      : (() => { const ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1; return { from: `${ly}-${p(lm)}-01`, to: `${ly}-${p(lm)}-${new Date(ly, lm, 0).getDate()}` }; })();
    st.cut = { ...st.cut, ...r }; st.cutData = null; this.attRender();
  },
  attCutSet(k, v) { const st = this.attState(); st.cut[k] = v; if (k !== 'sup') st.cutData = null; this.attRender(); },
  attCutOpen(id) { const st = this.attState(); st.cutOpen = st.cutOpen === id ? '' : id; this.attRender(); },
  attCsv() {
    const st = this.attState(), rows = st.cutRows || [], c = st.cut;
    const allBlocks = [...new Set(rows.flatMap((r) => r.blocks.map((b) => b[0])))].sort();
    const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [['Employee ID', 'Employee Name', 'Supervisor', 'From', 'To', 'Days Present', 'Days Absent', 'Leave', 'Times Late', 'Late Minutes', 'Hours Worked', 'Overtime Hours', 'Days without Time OUT'].concat(allBlocks.map((b) => 'Hours · ' + b)).map(q).join(',')];
    rows.forEach((r) => { const bm = new Map(r.blocks); lines.push([`'${r.id}`, r.name, r.sup, c.from, c.to, r.present, r.absent, r.leave, r.late, r.lateMin, r.hours, r.ot, r.noOut].concat(allBlocks.map((b) => (bm.has(b) ? Math.round(bm.get(b) * 100) / 100 : ''))).map(q).join(',')); });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = `attendance-cutoff-${c.from}-to-${c.to}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },

  /* ---------------- 👥 Employees ---------------- */

  attEmpHtml() {
    const st = this.attState(), e = (v) => this.esc(v), emps = this.attEmployees().filter((x) => !st.eq || `${x.name} ${x.id} ${x.position}`.toLowerCase().includes(st.eq.toLowerCase()));
    return `<div class="pr-card">${this.prodHead('👥', 'Employees', this.attIsAdmin() ? 'All crews' : 'Your crew')}<div class="pr-body">
      <div class="pr-filt" style="margin-top:0"><input type="search" placeholder="Search" value="${e(st.eq || '')}" oninput="app.attEq(this.value)" aria-label="Search employees"><button type="button" class="pr-btn sm" style="margin:0" onclick="app.attEmpOpen('')">➕ Register employee</button></div>
      <div class="pr-scroll"><table class="pr-inv"><thead><tr><th></th><th>Employee ID</th><th>Name</th><th>Position</th><th>Supervisor</th><th>Land owner</th><th>Status</th><th>Enrolled</th><th></th></tr></thead><tbody>
      ${emps.map((x) => `<tr><td>${st.photos[x.id] ? `<img class="att-av sm" src="${st.photos[x.id]}" alt="">` : '<span class="att-av sm ph" title="No photo">?</span>'}</td><td>${e(x.id)}</td><td><b>${e(x.name)}</b></td><td>${e(x.position)}</td><td>${e(x.supervisorName)}</td><td>${e(x.landOwner)}</td>
        <td><span class="pr-pill ${x.status === 'Active' ? '' : 'out'}">${e(x.status)}</span></td><td>${e(x.enrolled)}</td><td><button type="button" class="att-mini" onclick="app.attEmpOpen('${e(x.id)}')">✏️</button></td></tr>`).join('') || '<tr><td colspan="9" class="pr-cap">No employees yet.</td></tr>'}</tbody></table></div>
      <p class="pr-cap">A photo is required for a new employee. It shows at the top of the Time IN / OUT camera so the supervisor can compare faces.</p></div></div>`;
  },
  attEq(v) { this.attState().eq = v; clearTimeout(this._attEq); this._attEq = setTimeout(() => { this.attRender(); const i = document.querySelector('.att-root input[type=search]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250); },
  attEmpOpen(id) {
    const st = this.attState(), e = (v) => this.esc(v), x = this.attEmployees().find((y) => y.id === id) || null;
    const los = [...new Set(this.attBlocksList().map((b) => b.landOwnerName))];
    st.empPhoto = '';
    this.pmModal(x ? `✏️ ${x.name}` : '➕ Register employee', `<div class="att-emp-ph"><span id="att-e-ph">${x && st.photos[x.id] ? `<img class="att-av lg" src="${st.photos[x.id]}" alt="">` : '<span class="att-av lg ph">📷</span>'}</span>
        <button type="button" class="pr-btn o sm" onclick="app.attEmpPhoto()">📷 ${x && st.photos[x.id] ? 'Change photo' : 'Take photo *'}</button></div>
      <div class="pr-fields"><label>Employee ID *<input id="att-e-id" value="${e(x ? x.id : '')}" ${x ? 'readonly' : ''} maxlength="30" placeholder="e.g. 0007"></label><label>Name *<input id="att-e-name" value="${e(x ? x.name : '')}" maxlength="80"></label>
        <label>Position<input id="att-e-pos" value="${e(x ? x.position : '')}" maxlength="60" list="att-pos"></label><label>Department<input id="att-e-dep" value="${e(x ? x.department : '')}" maxlength="60"></label>
        ${this.attIsAdmin() ? `<label>Supervisor *<select id="att-e-sup">${(st.data.supervisors || []).map((s) => `<option value="${e(s.id)}" ${x && x.supervisorId === s.id ? 'selected' : ''}>${e(s.name)}</option>`).join('')}</select></label>` : ''}
        <label>Land owner<select id="att-e-lo"><option value="">—</option>${los.map((l) => `<option ${x && x.landOwner === l ? 'selected' : ''}>${e(l)}</option>`).join('')}${x && x.landOwner && !los.includes(x.landOwner) ? `<option selected>${e(x.landOwner)}</option>` : ''}</select></label>
        <label>Status<select id="att-e-st"><option ${!x || x.status === 'Active' ? 'selected' : ''}>Active</option><option ${x && x.status === 'Inactive' ? 'selected' : ''}>Inactive</option></select></label>
        <label>Date enrolled<input type="date" id="att-e-en" value="${e(x ? x.enrolled : this.attToday())}"></label></div>
      <datalist id="att-pos"><option>Harvester</option><option>Weeder</option><option>Pruner</option><option>Climber</option><option>Helper</option><option>Laborer</option></datalist>`, 'Save employee', async () => {
      const v = (i) => ((document.getElementById(i) || {}).value || '').trim();
      if (!navigator.onLine) { this.showToast('Saving employees needs internet.', 'warning'); return; }
      if (!x && !st.empPhoto) { this.showToast('Take the employee photo first.', 'warning'); return; }
      const btn = document.getElementById('form-modal-submit-btn'); btn.disabled = true;
      try {
        const res = await syncService.apiCall('ATT_SAVE_EMPLOYEE', { employee: { isNew: !x, id: v('att-e-id'), name: v('att-e-name'), position: v('att-e-pos'), department: v('att-e-dep'), supervisorId: v('att-e-sup'), landOwner: v('att-e-lo'), status: v('att-e-st'), enrolled: v('att-e-en'), photo: st.empPhoto || undefined } });
        if (st.empPhoto) { st.photos[res.employee.id] = st.empPhoto; await db.setSetting('att:empPhotos', st.photos); }
        this.closeModal('form-modal'); this.showToast(res.message, 'success'); await this.attLoad(true); this.attRender();
      } catch (err) { this.showToast(err.message, 'error'); } finally { btn.disabled = false; }
    });
  },
  async attEmpPhoto() {
    const url = await attCamera.pickProfilePhoto('Employee photo');
    if (!url) return;
    this.attState().empPhoto = url;
    const el = document.getElementById('att-e-ph'); if (el) el.innerHTML = `<img class="att-av lg" src="${url}" alt="">`;
  },

  /* ---------------- ⚙️ Rules (Admin) ---------------- */

  attRulesHtml() {
    const st = this.attState(), e = (v) => this.esc(v), s = st.data.settings;
    const opt = (id, vals, cur) => `<select id="${id}">${vals.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const blocks = this.attBlocksList(), geos = new Map((st.data.geofences || []).map((g) => [g.blockId, g]));
    return `<div class="pr-grid2"><div class="pr-card">${this.prodHead('⚙️', 'Photo, GPS & Pay Rules', 'Same settings as CocoTrack')}<div class="pr-body"><div class="pr-fields">
      <label class="full">HR spreadsheet link *<input id="att-s-hr" value="${s.hrSheetId ? 'https://docs.google.com/spreadsheets/d/' + e(s.hrSheetId) + '/edit' : ''}" placeholder="https://docs.google.com/spreadsheets/d/…/edit"></label>
      <label>Photo at Time IN / OUT${opt('att-s-ph', [['required', 'Required'], ['optional', 'Optional (Skip button)'], ['off', 'Off']], s.photoMode)}</label>
      <label>Photo at Move to block${opt('att-s-mph', [['optional', 'Optional (Skip button)'], ['required', 'Required'], ['off', 'Off']], s.movePhotoMode)}</label>
      <label>Geofence${opt('att-s-geo', [['warn', 'Warn & flag'], ['block', 'Block'], ['off', 'Off']], s.geofenceMode)}</label>
      <label>Default block radius (m)<input id="att-s-rad" inputmode="numeric" value="${e(s.defaultRadius)}"></label>
      <label>Weak GPS above (m)<input id="att-s-acc" inputmode="numeric" value="${e(s.maxAcc)}"></label>
      <label>Work starts at<input type="time" id="att-s-start" value="${e(s.workStart)}"></label>
      <label>Late grace (min)<input id="att-s-grace" inputmode="numeric" value="${e(s.grace)}"></label>
      <label>Regular hours / day<input id="att-s-reg" inputmode="decimal" value="${e(s.regularHours)}"></label>
      <label>Break (min)<input id="att-s-brk" inputmode="numeric" value="${e(s.breakMin)}"></label>
      <label>Break after (hours)<input id="att-s-brka" inputmode="decimal" value="${e(s.breakAfter)}"></label>
      <label>Rest day${opt('att-s-rest', [[0, 'Sunday'], [1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [-1, 'None']], s.restDay)}</label>
      <label>Phone clock tolerance (min)<input id="att-s-clk" inputmode="numeric" value="${e(s.clockTol)}"></label>
      <label>Days kept on phones<input id="att-s-days" inputmode="numeric" value="${e(s.daysKept)}"></label></div>
      <button type="button" class="pr-btn" onclick="app.attRulesSave()">💾 Save rules</button>
      <p class="pr-cap">HR spreadsheet: create an empty Google Sheet, share it with HR (view only), paste its link here. FarmOps writes 4 tabs: Daily Attendance, Block Time Logs, Employees, Attendance Audit. The Google account that runs FarmOps must own it or be an editor.</p></div></div>
      <div><div class="pr-card">${this.prodHead('📍', 'Block GPS (geofence)', 'Stand in the middle of the block and tap 📍')}<div class="pr-body"><div class="pr-scroll" style="max-height:420px;overflow:auto"><table class="pr-inv att-geo"><thead><tr><th>Block</th><th>Lat, Lng</th><th class="num">Radius</th><th></th></tr></thead><tbody>
        ${blocks.map((b) => { const g = geos.get(b.blockId); return `<tr><td>${e(b.landOwnerName)}<div class="pr-cap" style="margin:0">${e(b.parcelNumber)} · ${e(b.farmBlockName)}</div></td><td>${g && g.lat ? `${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}` : '<span class="pr-cap">not set</span>'}</td><td class="num"><input class="att-rad" id="att-r-${e(b.blockId)}" inputmode="numeric" value="${e(g && g.radius ? g.radius : '')}" placeholder="${e(s.defaultRadius)}"></td>
          <td><button type="button" class="att-mini" onclick="app.attGeoHere('${e(b.blockId)}')">📍 Use my GPS</button></td></tr>`; }).join('')}</tbody></table></div>
        <p class="pr-cap">Blocks without GPS are not checked (the entry says “Block has no GPS set”).</p></div></div>
      <div class="pr-card">${this.prodHead('📥', 'Move from CocoTrack', 'One time: employees and past attendance')}<div class="pr-body">
        <div class="pr-fields"><label class="full">CocoTrack spreadsheet link<input id="att-s-coco" placeholder="https://docs.google.com/spreadsheets/d/…/edit"></label></div>
        <button type="button" class="pr-btn o" onclick="app.attImport()">📥 Import employees + attendance</button>
        <p class="pr-cap">Copies Employees and Attendance into the HR sheet (IDs keep their leading zeros, Drive photo links stay). Existing IDs and days are not copied twice, so it is safe to run again. Supervisors are matched to FarmOps users by name. Employee face photos: add them again in 👥 Employees.</p></div></div></div></div>`;
  },
  async attRulesSave() {
    const v = (i) => ((document.getElementById(i) || {}).value || '').trim();
    const settings = { hrSheetId: v('att-s-hr'), photoMode: v('att-s-ph'), movePhotoMode: v('att-s-mph'), geofenceMode: v('att-s-geo'), defaultRadius: v('att-s-rad'), maxAcc: v('att-s-acc'), workStart: v('att-s-start'),
      grace: v('att-s-grace'), regularHours: v('att-s-reg'), breakMin: v('att-s-brk'), breakAfter: v('att-s-brka'), restDay: v('att-s-rest'), clockTol: v('att-s-clk'), daysKept: v('att-s-days') };
    if (!navigator.onLine) { this.showToast('Saving rules needs internet.', 'warning'); return; }
    try { const res = await syncService.apiCall('ATT_SAVE_SETTINGS', { settings }); this.showToast(res.message, 'success'); await this.attLoad(true); this.attRender(); }
    catch (err) { this.showToast(err.message, 'error'); }
  },
  async attGeoHere(blockId) {
    this.showToast('Getting GPS…', 'info');
    const pos = await attGeo.getFreshPosition(20000);
    if (!pos || pos.error) { this.showToast('No GPS. Allow location and try again outside.', 'error'); return; }
    if (pos.acc > 50 && !confirm(`GPS is only ±${pos.acc} m right now. Save anyway?`)) return;
    const rad = ((document.getElementById('att-r-' + blockId) || {}).value || '').trim();
    try { const res = await syncService.apiCall('ATT_SAVE_GEOFENCE', { blockId, lat: pos.lat, lng: pos.lng, radius: rad }); this.showToast(res.message, 'success'); await this.attLoad(true); this.attRender(); }
    catch (err) { this.showToast(err.message, 'error'); }
  },
  async attImport() {
    const link = ((document.getElementById('att-s-coco') || {}).value || '').trim();
    if (!link) { this.showToast('Paste the CocoTrack spreadsheet link.', 'warning'); return; }
    if (!confirm('Copy CocoTrack employees and attendance into the HR sheet?')) return;
    try { this.showToast('Importing… this can take a minute.', 'info'); const res = await syncService.apiCall('ATT_IMPORT', { sheet: link }); this.showToast(res.message, 'success'); await this.attLoad(true); this.attRender(); }
    catch (err) { this.showToast(err.message, 'error'); }
  },

  attNavHtml() {
    const v = String(this.currentView || ''), tab = v.startsWith('attendance') ? (v.split(':')[1] || 'tio') : '';
    return '<div class="nav-section-title">Manpower Attendance</div>' + this.attTabs().map(([k, ic, l]) =>
      `<div class="nav-link ${tab === k ? 'active' : ''}" onclick="app.navigateTo('attendance:${k}')"><span style="width:18px;text-align:center;">${ic}</span><span>${this.esc(l)}</span></div>`).join('');
  },

  attStyle() {
    if (document.getElementById('att-style')) return;
    document.head.insertAdjacentHTML('beforeend', `<style id="att-style">
      .att-root .att-gps { border-radius:12px; padding:8px 12px; background:var(--ptint); font-weight:700; font-size:13.5px; margin-bottom:6px; }
      .att-root .att-gps.ok { background:color-mix(in srgb,#1f8a4c 14%,var(--pcard)); color:#1f8a4c; } .att-root .att-gps.bad { background:color-mix(in srgb,var(--pred) 14%,var(--pcard)); color:var(--pred); }
      html[data-mode="dark"] .att-root .att-gps.ok { color:#7ee2a4; }
      .att-root .att-selrow { display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin:10px 0 6px; } .att-root .att-selrow input[type=search] { flex:1 1 160px; margin:0; }
      .att-root .att-all { display:flex; gap:8px; align-items:center; font-weight:600; margin:0; } .att-root .att-all input { width:auto; margin:0; }
      .att-root .att-crew { display:flex; flex-direction:column; gap:8px; max-height:520px; overflow:auto; padding:2px; }
      .att-root .att-wk { display:grid; grid-template-columns:auto auto minmax(0,1fr) auto; gap:10px; align-items:center; border:1px solid var(--pedge); border-radius:14px; padding:8px 11px; background:var(--pe); margin:0; cursor:pointer; font-weight:400; }
      .att-root .att-wk input { width:20px; height:20px; margin:0; } .att-root .att-wk b { display:block; } .att-root .att-wk small { color:var(--pmut); font-size:12.5px; }
      .att-root .att-av, .att-av { width:40px; height:40px; border-radius:50%; object-fit:cover; display:grid; place-items:center; font-weight:800; font-size:13px; flex:none; }
      .att-av.ph { background:var(--ptint, #eee); color:var(--pmut, #666); border:2px dashed var(--pedge, #ccc); } .att-av.sm { width:30px; height:30px; font-size:11px; } .att-av.lg { width:96px; height:96px; font-size:28px; }
      .att-root .att-st { font-size:12px; font-weight:700; border-radius:99px; padding:2px 9px; white-space:nowrap; }
      .att-root .att-st.in { background:color-mix(in srgb,#1f8a4c 16%,var(--pcard)); color:#1f8a4c; } html[data-mode="dark"] .att-root .att-st.in { color:#7ee2a4; }
      .att-root .att-st.out { background:var(--ptint); color:var(--pmut); } .att-root .att-st.no { background:color-mix(in srgb,#FFD95E 40%,var(--pcard)); color:#6b5200; } html[data-mode="dark"] .att-root .att-st.no { color:#FFD95E; }
      .att-root .att-st.lv { background:var(--ptint); color:var(--ptx); }
      .att-root .att-acts { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin-top:12px; }
      .att-root .att-acts button { border:0; border-radius:14px; font:inherit; font-weight:800; min-height:60px; cursor:pointer; font-size:15px; }
      .att-root .att-acts small { display:block; font-weight:500; font-size:11.5px; opacity:.85; }
      .att-root .att-acts .i { background:#1E3B2F; color:#F5ECCB; } html[data-mode="dark"] .att-root .att-acts .i { background:#2e9e5b; color:#fff; }
      .att-root .att-acts .m { background:#FFD95E; color:#2a2e1a; } .att-root .att-acts .o { background:#b0372b; color:#fff; }
      @media (max-width:520px) { .att-root .att-acts { grid-template-columns:minmax(0,1fr); } }
      .att-root .att-log > div { border-bottom:1px dashed var(--pedge); padding:5px 0; font-size:13.5px; }
      .att-root .att-tl { position:relative; height:28px; border-radius:8px; background:var(--ptint); overflow:hidden; }
      .att-root .att-tl div { position:absolute; top:0; bottom:0; display:grid; place-items:center; color:#fff; font-size:11px; font-weight:700; white-space:nowrap; overflow:hidden; }
      .att-root .att-ax { display:flex; justify-content:space-between; font-size:10.5px; color:var(--pmut); }
      .att-root .att-day td { vertical-align:top; } .att-root .att-flag { color:var(--pred); font-weight:700; }
      .att-root .att-mini { border:1px solid var(--pedge); background:var(--pe); color:var(--pink); border-radius:8px; padding:1px 7px; font:inherit; font-size:12px; cursor:pointer; }
      .att-root .att-cut tr.it { cursor:pointer; } .att-root .att-sub td { font-weight:800; background:var(--ptint); }
      .att-root .att-days { display:flex; flex-wrap:wrap; gap:5px; } .att-root .att-days span { border-radius:8px; padding:2px 8px; font-size:12px; background:var(--ptint); }
      .att-root .att-days .absent { background:color-mix(in srgb,var(--pred) 15%,var(--pcard)); color:var(--pred); } .att-root .att-days .leave { background:color-mix(in srgb,#2f6db5 15%,var(--pcard)); }
      .att-root .att-rad { width:80px; margin:0; padding:5px 7px; }
      .att-leave-list { display:grid; grid-template-columns:repeat(auto-fill,minmax(180px,1fr)); gap:4px 12px; max-height:240px; overflow:auto; margin-top:10px; }
      .att-leave-list label { display:flex; gap:6px; align-items:center; font-weight:500; margin:0; } .att-leave-list input { width:auto; margin:0; }
      .att-emp-ph { display:flex; align-items:center; gap:14px; margin-bottom:6px; }
      .att-cam { position:fixed; inset:0; z-index:3000; background:#000; color:#fff; display:flex; flex-direction:column; padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
      .att-cam-top { display:flex; justify-content:space-between; align-items:center; padding:12px 16px; gap:12px; }
      .att-cam-kind { font-size:11px; font-weight:800; letter-spacing:.08em; padding:3px 8px; border-radius:6px; display:inline-block; background:#1f8a4c; }
      .att-cam-kind.k-out { background:#b0372b; } .att-cam-kind.k-move { background:#c99a00; color:#1c1c1c; }
      .att-cam-emp { font-size:16px; font-weight:700; margin-top:4px; } .att-cam-emp small { font-weight:400; opacity:.8; }
      .att-cam-ref { display:flex; align-items:center; gap:8px; font-size:11px; opacity:.9; } .att-cam-ref img { width:44px; height:44px; border-radius:50%; object-fit:cover; border:2px solid #fff; }
      .att-cam-stage { flex:1; position:relative; display:flex; align-items:center; justify-content:center; overflow:hidden; background:#111; }
      .att-cam-stage video, .att-cam-stage .att-cam-prev { max-width:100%; max-height:100%; width:100%; height:100%; object-fit:contain; }
      .att-cam-msg { position:absolute; inset:0; align-items:center; justify-content:center; text-align:center; padding:24px; font-size:15px; line-height:1.5; color:#e5e7eb; }
      .att-cam-geo { text-align:center; font-size:12px; padding:6px 12px; background:rgba(255,255,255,.08); }
      .att-cam-ctl { display:flex; align-items:center; justify-content:space-around; padding:18px 16px 22px; gap:12px; } .att-cam-ctl.review .pr-btn { flex:1; margin:0; }
      .att-cam .pr-btn { border:0; border-radius:10px; padding:12px; font:inherit; font-weight:700; background:#FFD95E; color:#1c1c1c; cursor:pointer; } .att-cam .pr-btn.o { background:transparent; color:#fff; border:1px solid #fff; }
      .att-cam-shutter { width:74px; height:74px; border-radius:50%; border:5px solid #fff; background:rgba(255,255,255,.25); cursor:pointer; } .att-cam-shutter:active { background:#fff; }
      .att-cam-ghost { width:48px; height:48px; border-radius:50%; border:1px solid rgba(255,255,255,.35); background:rgba(255,255,255,.08); color:#fff; font-size:20px; cursor:pointer; } .att-cam-ghost.small { font-size:13px; }
      .att-cam-guide { position:absolute; width:min(70vw,60vh); aspect-ratio:1; border:3px solid rgba(255,255,255,.85); border-radius:50%; box-shadow:0 0 0 9999px rgba(0,0,0,.45); pointer-events:none; }
    </style>`);
  }
});

/* ---------------- route, nav, sync hooks ---------------- */
(function () {
  const origNav = FarmOpsApp.prototype.renderNavLinks;
  FarmOpsApp.prototype.renderNavLinks = function (...args) {
    const res = origNav.apply(this, args);
    try {
      const side = document.getElementById('sidebar-nav-links');
      if (!side || !this.attAllowed() || side.querySelector('[data-att-nav]')) return res;
      const html = `<div data-att-nav>${this.attNavHtml()}</div>`;
      const sys = [...side.querySelectorAll('.nav-section-title')].find((t) => /System/.test(t.textContent));
      if (sys) sys.insertAdjacentHTML('beforebegin', html); else side.insertAdjacentHTML('beforeend', html);
    } catch (err) { console.warn('[Attendance] nav', err); }
    return res;
  };
  const origGo = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (viewName, ...rest) {
    const v = String(viewName || '');
    if (!v.startsWith('attendance')) return origGo.call(this, viewName, ...rest);
    if (!this.attAllowed()) { this.showToast('Manpower Attendance is not available for your role.', 'warning'); return origGo.call(this, 'dashboard'); }
    const tab = v.split(':')[1] || this.attState().tab || 'tio';
    this.currentView = 'attendance:' + tab;
    if (this.closeSidebar) this.closeSidebar();
    this.renderNavLinks();
    const titleEl = document.getElementById('page-title-text');
    if (titleEl) titleEl.textContent = 'Manpower Attendance · ' + ((ATT_TABS.find((t) => t[0] === tab) || [])[2] || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await this.renderAttendanceView(document.getElementById('view-content-root'), tab);
  };
  const origSync = syncService.syncPendingRecords.bind(syncService);
  syncService.syncPendingRecords = async function () {
    const res = await origSync();
    if (typeof app !== 'undefined' && app.attAllowed && app.attAllowed()) app.attFlush().then((n) => { if (n && String(app.currentView).startsWith('attendance')) app.attLoad(true).then(() => app.attRender()); }).catch(() => {});
    return res;
  };
  window.addEventListener('online', () => setTimeout(() => { if (typeof app !== 'undefined' && app.attAllowed && app.attAllowed()) app.attFlush().then((n) => { if (n && String(app.currentView).startsWith('attendance')) app.attLoad(true).then(() => app.attRender()); }); }, 2500));
})();
