/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Messages & Calls (v5.3.0)
 *
 *  - 💬 Direct messages between two users, and one trip chat per Travel Monitoring Request Number.
 *    Sending needs internet; new messages are checked about every minute while the app is open.
 *  - 📞 Calls open the phone's own dialer (tel:) with the person's number: no internet needed.
 *  - Each user's phone number: User Management (Administrator) or My Profile (the person).
 *
 * Load after travel.js and before theme.js in index.html.
 */

Object.assign(FarmOpsApp.prototype, {

  msgState() { if (!this._msg) this._msg = { thread: '', filter: 'All', q: '', data: null, mobileThread: false }; return this._msg; },
  msgDirect(a, b) { const x = [String(a), String(b)].sort(); return `U:${x[0]}|${x[1]}`; },
  msgInitials(n) { return String(n || '?').split(/\s+/).map((x) => x[0]).filter(Boolean).slice(0, 2).join('').toUpperCase(); },

  /* ---------------- data ---------------- */

  async msgLoadCache() {
    const st = this.msgState();
    if (!st.data) st.data = (await db.getSetting('msg:data', null)) || null;
    const u = auth.getCurrentUser();
    if (st.data && u && st.data.me !== u.userId) st.data = null;   // another user signed in on this phone
    return st.data;
  },

  /** Gets new messages (only what changed since the last check). */
  async msgSync() {
    const st = this.msgState();
    if (!navigator.onLine || !auth.getToken()) return false;
    if (st.syncing) return st.syncing;
    st.syncing = (async () => {
      await this.msgLoadCache();
      const since = st.data && st.data.serverTime ? st.data.serverTime : '';
      const res = await syncService.apiCall('MSG_SYNC', { since: st.data ? since : '' });
      const old = st.data && st.data.me === res.me ? st.data.messages : [];
      const map = new Map();
      old.concat(res.messages).forEach((m) => map.set(m.id, m));
      const messages = [...map.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-2000);
      st.data = { me: res.me, contacts: res.contacts, trips: res.trips, reads: { ...(st.data ? st.data.reads : {}), ...res.reads }, messages, serverTime: res.serverTime };
      await db.setSetting('msg:data', st.data);
      this.msgBadge();
      return true;
    })();
    try { return await st.syncing; } catch (err) { console.warn('[Messages]', err.message); return false; } finally { st.syncing = null; }
  },

  msgThreads() {
    const d = this.msgState().data;
    if (!d) return [];
    const me = d.me, list = [];
    d.contacts.forEach((c) => {
      const id = this.msgDirect(me, c.id);
      list.push({ id, kind: 'u', name: c.name, sub: c.role, phone: c.phone, photo: c.photo, contact: c });
    });
    d.trips.forEach((t) => list.push({ id: 'T:' + t.rn, kind: 't', name: t.rn, sub: `${t.material} ${t.qty} ${t.unit} · ${t.origin} → ${t.destination}`, people: t.people, status: t.status }));
    const by = {};
    d.messages.forEach((m) => { (by[m.thread] = by[m.thread] || []).push(m); });
    list.forEach((t) => {
      const ms = by[t.id] || [];
      t.last = ms[ms.length - 1] || null;
      const read = d.reads[t.id] || '';
      t.unread = ms.filter((m) => m.from !== me && m.at > read).length;
    });
    return list.sort((a, b) => (b.last ? b.last.at : '').localeCompare(a.last ? a.last.at : '') || a.name.localeCompare(b.name));
  },
  msgUnread() { return this.msgThreads().reduce((s, t) => s + t.unread, 0); },
  msgBadge() {
    const n = this.msgUnread();
    document.querySelectorAll('.msg-badge').forEach((b) => { b.textContent = n > 99 ? '99+' : n; b.hidden = !n; });
  },

  /* ---------------- page ---------------- */

  async renderMessagesView(container, thread) {
    const st = this.msgState();
    if (thread) { st.thread = thread; st.mobileThread = true; }
    await this.msgLoadCache();
    container.innerHTML = '<div class="msg-root"><div class="pr-loading" style="padding:30px;text-align:center;">Loading messages…</div></div>';
    if (navigator.onLine) await this.msgSync();
    this.msgRender();
    if (st.thread) this.msgMarkRead(st.thread);
  },

  msgRender(keepText) {
    const root = document.getElementById('view-content-root');
    if (!root || !String(this.currentView || '').startsWith('messages')) return;
    const st = this.msgState(), e = (v) => this.esc(v), d = st.data;
    const typed = keepText ? ((document.getElementById('msg-txt') || {}).value || '') : '';
    if (!d) { root.innerHTML = '<div class="msg-root"><div class="msg-card" style="padding:16px;"><b>No messages on this phone yet.</b><p class="msg-cap">Connect to the internet once to load your contacts.</p></div></div>'; return; }
    const threads = this.msgThreads();
    const F = ['All', 'Supervisors', 'Officers', 'Drivers', 'Trip chats'];
    const q = st.q.toLowerCase();
    const show = threads.filter((t) => {
      if (q && !`${t.name} ${t.sub}`.toLowerCase().includes(q)) return false;
      if (st.filter === 'Trip chats') return t.kind === 't';
      if (st.filter === 'Supervisors') return t.kind === 'u' && /Supervisor/.test(t.sub);
      if (st.filter === 'Officers') return t.kind === 'u' && /Officer/.test(t.sub);
      if (st.filter === 'Drivers') return t.kind === 'u' && /Driver/.test(t.sub);
      return true;
    });
    const cur = threads.find((t) => t.id === st.thread) || null;
    const online = navigator.onLine;
    const av = (t) => t.kind === 't' ? '<div class="msg-av y">🚜</div>' : t.photo ? `<img class="msg-av" src="${e(t.photo)}" alt="">` : `<div class="msg-av">${e(this.msgInitials(t.name))}</div>`;
    const ms = cur ? d.messages.filter((m) => m.thread === cur.id) : [];
    let lastDay = '';
    const bubbles = ms.map((m) => {
      const dt = new Date(m.at), day = dt.toLocaleDateString(), mine = m.from === d.me;
      const sep = day !== lastDay ? `<span class="msg-day">${e(day === new Date().toLocaleDateString() ? 'Today' : day)}</span>` : '';
      lastDay = day;
      return `${sep}<div class="msg-b ${mine ? 'out' : 'in'} ${m.pending ? 'wait' : ''}">${!mine && cur.kind === 't' ? `<span class="msg-who">${e(m.fromName)}</span>` : ''}${e(m.text).replace(/\n/g, '<br>')}<small>${e(dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}${mine ? (m.pending ? ' · sending' : ' ✓') : ''}</small></div>`;
    }).join('');
    root.innerHTML = `<div class="msg-root ${st.mobileThread && cur ? 'show-thread' : ''} ${online ? '' : 'offline'}">
      <div class="msg-net">${online ? '<span class="msg-dot"></span>Online' : '<span class="msg-dot off"></span>Offline · 📞 calls still work'}</div>
      <div class="msg-app">
        <div class="msg-card msg-list-card"><div class="msg-hd"><div><b>💬 Messages &amp; Calls</b><small>People and trip chats</small></div>${this.msgUnread() ? `<span class="msg-un">${this.msgUnread()} new</span>` : ''}</div>
          <div class="msg-filters">${F.map((f) => `<button type="button" class="${f === st.filter ? 'on' : ''}" onclick="app.msgSet('filter', '${f}')">${f}</button>`).join('')}</div>
          <div class="msg-search"><input id="msg-q" value="${e(st.q)}" placeholder="🔍 Search name or role" oninput="app.msgSearch(this.value)"></div>
          <div class="msg-list">${show.map((t) => `<div class="msg-ct ${cur && cur.id === t.id ? 'sel' : ''}" onclick="app.msgOpen('${e(t.id)}')">${av(t)}
            <div><b>${t.kind === 't' ? `<span class="msg-rn">${e(t.name)}</span>` : e(t.name)}${t.unread ? `<span class="msg-un">${t.unread}</span>` : ''}</b><small>${e(t.sub)}</small>${t.last ? `<small class="msg-last">${e((t.last.from === d.me ? 'You: ' : t.kind === 't' ? t.last.fromName + ': ' : '') + t.last.text).slice(0, 70)}</small>` : ''}</div>
            <div class="msg-acts">${t.kind === 'u' ? `<button type="button" class="msg-ib call" title="Call ${e(t.name)}" aria-label="Call ${e(t.name)}" onclick="event.stopPropagation(); app.msgCall('${e(t.contact.id)}')">📞</button>` : ''}<button type="button" class="msg-ib" aria-label="Message">💬</button></div></div>`).join('') || '<p class="msg-cap" style="padding:0 12px 12px">No one matches.</p>'}</div></div>
        <div class="msg-card msg-thread-card">${cur ? `<div class="msg-hd"><div class="msg-hd-who"><button type="button" class="msg-back" onclick="app.msgBack()" aria-label="Back">‹</button>${av(cur)}<div><b>${e(cur.name)}</b><small>${e(cur.sub)}${cur.phone ? ' · ' + e(cur.phone) : ''}${cur.people ? ' · ' + e(cur.people) : ''}</small></div></div>
            ${cur.kind === 'u' ? `<button type="button" class="msg-ib call" aria-label="Call ${e(cur.name)}" onclick="app.msgCall('${e(cur.contact.id)}')">📞</button>` : `<button type="button" class="msg-ib" title="Open the trip" onclick="app.tmState().rn='${e(cur.name)}'; app.navigateTo('travel:tra')">🔎</button>`}</div>
          <div class="msg-msgs" id="msg-msgs">${bubbles || '<span class="msg-day">No messages yet. Say hello 👋</span>'}</div>
          ${online ? '' : '<div class="msg-offbar">📵 No internet. Messages can be sent when the phone is online again.</div>'}
          <div class="msg-comp"><textarea id="msg-txt" rows="1" maxlength="2000" placeholder="${online ? 'Type a message' : 'Needs internet to send'}" ${online ? '' : 'disabled'} onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();app.msgSend();}">${e(typed)}</textarea><button type="button" class="msg-send" onclick="app.msgSend()" ${online ? '' : 'disabled'}>Send</button></div>`
          : '<div class="msg-empty">Choose a person or a trip chat.<br><span class="msg-cap">📞 calls a person with the phone\'s dialer · 💬 opens the chat</span></div>'}</div>
      </div></div>`;
    const box = document.getElementById('msg-msgs');
    if (box) box.scrollTop = box.scrollHeight;
  },

  msgSet(k, v) { this.msgState()[k] = v; this.msgRender(); },
  msgSearch(v) {
    this.msgState().q = v;
    clearTimeout(this._msgQ);
    this._msgQ = setTimeout(() => { this.msgRender(); const i = document.getElementById('msg-q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
  },
  msgOpen(id) {
    const st = this.msgState();
    st.thread = id; st.mobileThread = true;
    this.msgRender();
    this.msgMarkRead(id);
    const t = document.getElementById('msg-txt');
    if (t && window.innerWidth > 820) t.focus();
  },
  msgBack() { this.msgState().mobileThread = false; this.msgRender(); },

  async msgMarkRead(id) {
    const d = this.msgState().data;
    if (!d) return;
    const ms = d.messages.filter((m) => m.thread === id && !m.pending);
    const last = ms.length ? ms[ms.length - 1].at : '';
    if (!last || (d.reads[id] || '') >= last) return;
    d.reads[id] = last;
    await db.setSetting('msg:data', d);
    this.msgBadge();
    if (navigator.onLine) syncService.apiCall('MSG_READ', { thread: id, at: last }).catch(() => {});
  },

  async msgSend() {
    const st = this.msgState(), d = st.data, inp = document.getElementById('msg-txt');
    const text = inp ? inp.value.trim() : '';
    if (!text || !st.thread) return;
    if (!navigator.onLine) { this.showToast('No internet. Messages need internet to send.', 'warning'); return; }
    const clientId = this.prodNewId('M');
    const temp = { id: 'tmp-' + clientId, thread: st.thread, from: d.me, fromName: auth.getEmployeeName(), text, at: new Date().toISOString(), clientId, pending: true };
    d.messages.push(temp);
    inp.value = '';
    this.msgRender();
    try {
      const res = await syncService.apiCall('MSG_SEND', { thread: st.thread, text, clientId });
      const i = d.messages.indexOf(temp);
      if (i !== -1) d.messages.splice(i, 1, res.message);
      d.reads[st.thread] = res.message.at;
      await db.setSetting('msg:data', d);
    } catch (err) {
      d.messages.splice(d.messages.indexOf(temp), 1);
      this.showToast('Not sent: ' + err.message, 'error');
      const t = document.getElementById('msg-txt');
      if (t) t.value = text;
    }
    this.msgRender(true);
  },

  msgCall(id) {
    const d = this.msgState().data;
    const c = d && d.contacts.find((x) => x.id === id);
    if (!c) return;
    const e = (v) => this.esc(v);
    document.getElementById('form-modal-title').textContent = `📞 Call ${c.name}`;
    document.getElementById('form-modal-body').innerHTML = c.phone
      ? `<div style="text-align:center;"><div style="font:800 26px ui-monospace,Consolas,monospace;margin:6px 0 4px;">${e(c.phone)}</div><div style="color:var(--text-muted);font-size:13px;">${e(c.role)}</div>
         <a href="tel:${e(c.phone.replace(/[^0-9+]/g, ''))}" class="btn btn-primary btn-lg" style="display:block;margin-top:16px;text-decoration:none;">📞 Call now</a>
         <p style="color:var(--text-muted);font-size:12.5px;margin-top:10px;">Opens the phone's dialer. No internet needed.</p></div>`
      : `<p>${e(c.name)} has no phone number yet.</p><p style="color:var(--text-muted);font-size:13px;">The Administrator can add it in User Management, or ${e(c.name)} can add it in My Profile.</p>`;
    const btn = document.getElementById('form-modal-submit-btn');
    btn.style.display = 'none';
    this.openModal('form-modal');
  },

  /* ---------------- profile: my phone number ---------------- */

  msgPhoneCardHtml() {
    const u = auth.getCurrentUser() || {};
    return `<div class="card" id="msg-phone-card" style="max-width:680px;margin:18px auto 0;"><div class="card-header"><div><div class="card-title">📞 My phone number</div>
      <div class="card-subtitle">Shown in Messages &amp; Calls so others can call you.</div></div></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;"><input type="tel" id="msg-my-phone" class="form-control" style="flex:1 1 200px;" maxlength="24" value="${this.esc(u.phone || '')}" placeholder="e.g. 0917 555 0101">
      <button type="button" class="btn btn-primary" onclick="app.msgSavePhone()">Save</button></div></div>`;
  },
  async msgSavePhone() {
    const v = (document.getElementById('msg-my-phone') || {}).value || '';
    try {
      const res = await syncService.apiCall('SET_MY_PHONE', { phone: v });
      await auth.updateProfile({ ...auth.getCurrentUser(), phone: res.phone });
      this.showToast(res.message, 'success');
    } catch (err) { this.showToast(err.message, 'error'); }
  },

  msgNavHtml() {
    const on = String(this.currentView || '').startsWith('messages');
    return `<div class="nav-section-title">Communication</div><div class="nav-link ${on ? 'active' : ''}" onclick="app.navigateTo('messages')"><span style="width:18px;text-align:center;">💬</span><span>Messages &amp; Calls</span><span class="msg-badge" hidden></span></div>`;
  }
});

/* ===== hooks ===== */
(function () {
  // keep the phone number with the signed-in user (from the server and from My Profile)
  const origUp = AuthService.prototype.updateProfile;
  AuthService.prototype.updateProfile = async function (me, ...rest) {
    const res = await origUp.call(this, me, ...rest);
    if (me && this.currentUser && me.userId === this.currentUser.userId && me.phone !== undefined && this.currentUser.phone !== me.phone) {
      this.currentUser = { ...this.currentUser, phone: me.phone };
      await db.put('users', this.currentUser);
      await db.setSetting('currentUser', this.currentUser);
    }
    return res;
  };

  const origNav = FarmOpsApp.prototype.renderNavLinks;
  FarmOpsApp.prototype.renderNavLinks = function (...args) {
    const res = origNav.apply(this, args);
    try {
      const side = document.getElementById('sidebar-nav-links');
      if (side && auth.getCurrentUser()) {
        const sys = [...side.querySelectorAll('.nav-section-title')].find((t) => /System/.test(t.textContent));
        if (sys) sys.insertAdjacentHTML('beforebegin', this.msgNavHtml()); else side.insertAdjacentHTML('beforeend', this.msgNavHtml());
        this.msgBadge();
      }
    } catch (err) { console.warn('[Messages] nav', err); }
    return res;
  };

  const origGo = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (viewName, ...rest) {
    const v = String(viewName || '');
    if (!v.startsWith('messages')) return origGo.call(this, viewName, ...rest);
    this.currentView = 'messages';
    this.closeSidebar();
    this.renderNavLinks();
    const titleEl = document.getElementById('page-title-text');
    if (titleEl) titleEl.textContent = 'Messages & Calls';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await this.renderMessagesView(document.getElementById('view-content-root'), v.split(':').slice(1).join(':'));
  };

  const origProfile = FarmOpsApp.prototype.renderProfileView;
  FarmOpsApp.prototype.renderProfileView = async function (container) {
    const res = await origProfile.call(this, container);
    if (container && !document.getElementById('msg-phone-card')) container.insertAdjacentHTML('beforeend', this.msgPhoneCardHtml());
    return res;
  };

  const origClose = FarmOpsApp.prototype.closeModal;
  FarmOpsApp.prototype.closeModal = function (id, ...rest) {
    if (id === 'form-modal') { const b = document.getElementById('form-modal-submit-btn'); if (b) b.style.display = ''; }
    return origClose.call(this, id, ...rest);
  };

  // check for new messages about every minute while the app is open and online
  setInterval(async () => {
    if (typeof app === 'undefined' || !auth.getCurrentUser() || !navigator.onLine || document.hidden) return;
    const before = app.msgState().data ? app.msgState().data.messages.length : -1;
    const ok = await app.msgSync();
    if (ok && String(app.currentView).startsWith('messages') && app.msgState().data.messages.length !== before) {
      app.msgRender(true);
      if (app.msgState().thread) app.msgMarkRead(app.msgState().thread);
    }
  }, 60000);
  window.addEventListener('online', () => { if (typeof app !== 'undefined' && String(app.currentView).startsWith('messages')) app.msgRender(true); setTimeout(() => app.msgSync(), 2000); });
  window.addEventListener('offline', () => { if (typeof app !== 'undefined' && String(app.currentView).startsWith('messages')) app.msgRender(true); });
  setTimeout(() => { if (typeof app !== 'undefined' && auth.getCurrentUser()) app.msgSync(); }, 4000);

  const css = `
  .msg-root { --mm:#1E3B2F; --mc:#F5ECCB; --mcard:#FFF9E4; --medge:#e3d6a6; --mtint:#eee3b9; --mink:#1c2a22; --mmut:#5f6650; --my:#FFD95E; --mred:#b0372b; color:var(--mink); }
  html[data-mode="dark"] .msg-root { --mc:#13261e; --mcard:#1E3B2F; --medge:#2f5444; --mtint:#284a3c; --mink:#F5ECCB; --mmut:#b7c4b6; --mred:#ff8a7a; }
  .msg-root * { box-sizing:border-box; min-width:0; }
  .msg-net { font-size:13.5px; margin:0 0 10px; display:flex; align-items:center; gap:6px; }
  .msg-dot { width:10px; height:10px; border-radius:50%; background:#2e9e5b; display:inline-block; } .msg-dot.off { background:var(--mred); }
  .msg-app { display:grid; grid-template-columns:minmax(0,380px) minmax(0,1fr); gap:14px; align-items:start; }
  .msg-card { background:var(--mcard); border:1px solid var(--medge); border-radius:18px; overflow:hidden; }
  .msg-hd { background:var(--mm); color:#F5ECCB; padding:12px 14px; border-bottom:4px solid var(--my); display:flex; justify-content:space-between; align-items:center; gap:10px; }
  .msg-hd b { display:block; font-size:16px; } .msg-hd small { display:block; opacity:.85; font-size:12.5px; }
  .msg-hd-who { display:flex; gap:10px; align-items:center; min-width:0; } .msg-hd-who small { overflow:hidden; text-overflow:ellipsis; }
  .msg-back { display:none; background:none; border:0; color:#F5ECCB; font-size:30px; line-height:1; cursor:pointer; padding:0 6px 0 0; }
  .msg-filters { display:flex; gap:6px; padding:10px 12px 0; flex-wrap:wrap; }
  .msg-filters button { border:1px solid var(--medge); background:var(--mc); color:var(--mink); border-radius:99px; padding:6px 12px; font:inherit; font-size:13.5px; cursor:pointer; min-height:36px; }
  .msg-filters button.on { background:var(--mm); color:#F5ECCB; border-color:var(--mm); }
  .msg-search { padding:10px 12px; } .msg-search input { width:100%; font:inherit; font-size:16px; padding:9px 12px; border:1px solid var(--medge); border-radius:12px; background:var(--mc); color:var(--mink); }
  .msg-list { max-height:62vh; overflow-y:auto; }
  .msg-ct { display:grid; grid-template-columns:44px minmax(0,1fr) auto; gap:10px; align-items:center; padding:10px 12px; border-top:1px solid var(--medge); cursor:pointer; }
  .msg-ct:hover, .msg-ct.sel { background:var(--mtint); } .msg-ct b { display:block; font-size:15px; } .msg-ct small { display:block; color:var(--mmut); font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .msg-av { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; font-weight:800; color:#F5ECCB; background:var(--mm); font-size:16px; object-fit:cover; flex:none; }
  .msg-av.y { background:var(--my); color:#2a2e1a; } .msg-hd .msg-av { background:var(--my); color:#2a2e1a; }
  .msg-acts { display:flex; gap:6px; }
  .msg-ib { width:44px; height:44px; border-radius:50%; border:1px solid var(--medge); background:var(--mc); font-size:18px; cursor:pointer; display:grid; place-items:center; color:inherit; }
  .msg-ib.call { background:#2e9e5b; border-color:#2e9e5b; }
  .msg-un { background:var(--my); color:#2a2e1a; font-size:11.5px; font-weight:800; border-radius:99px; padding:0 7px; margin-left:6px; white-space:nowrap; }
  .msg-rn { font:700 13px ui-monospace,Consolas,monospace; background:color-mix(in srgb,var(--my) 45%,var(--mcard)); border:1px dashed #b38f00; border-radius:8px; padding:0 6px; }
  .msg-thread-card { display:flex; flex-direction:column; height:min(72vh,680px); }
  .msg-msgs { flex:1; overflow-y:auto; padding:14px 16px; display:flex; flex-direction:column; gap:8px; background:var(--mc); }
  .msg-day { align-self:center; font-size:12px; color:var(--mmut); background:var(--mtint); border-radius:99px; padding:1px 10px; }
  .msg-b { max-width:80%; padding:8px 12px; border-radius:16px; font-size:15px; line-height:1.4; overflow-wrap:anywhere; }
  .msg-b small { display:block; font-size:11.5px; opacity:.75; margin-top:2px; }
  .msg-b.in { align-self:flex-start; background:var(--mcard); border:1px solid var(--medge); border-bottom-left-radius:4px; }
  .msg-b.out { align-self:flex-end; background:var(--mm); color:#F5ECCB; border-bottom-right-radius:4px; } .msg-b.wait { opacity:.6; }
  html[data-mode="dark"] .msg-b.out { background:#2c5241; }
  .msg-who { display:block; font-weight:700; font-size:12.5px; }
  .msg-comp { display:flex; gap:8px; padding:10px 12px; border-top:1px solid var(--medge); background:var(--mcard); align-items:flex-end; }
  .msg-comp textarea { flex:1; font:inherit; font-size:16px; padding:9px 12px; border:1px solid var(--medge); border-radius:14px; background:var(--mc); color:var(--mink); resize:none; min-height:44px; max-height:120px; }
  .msg-send { border:0; border-radius:14px; background:var(--mm); color:#F5ECCB; font:inherit; font-weight:700; padding:0 16px; min-height:44px; cursor:pointer; } .msg-send:disabled { opacity:.45; cursor:not-allowed; }
  .msg-offbar { background:color-mix(in srgb,var(--mred) 15%,var(--mcard)); color:var(--mred); font-size:13.5px; padding:8px 12px; border-top:1px solid var(--medge); }
  .msg-empty { padding:40px 20px; text-align:center; color:var(--mink); } .msg-cap { color:var(--mmut); font-size:13px; }
  .msg-badge { margin-left:auto; background:#FFD95E; color:#2a2e1a; font-size:11.5px; font-weight:800; border-radius:99px; padding:0 7px; }
  @media (max-width:820px) {
    .msg-app { grid-template-columns:minmax(0,1fr); }
    .msg-root.show-thread .msg-list-card { display:none; } .msg-root:not(.show-thread) .msg-thread-card { display:none; }
    .msg-back { display:block; } .msg-thread-card { height:calc(100vh - 190px); } .msg-list { max-height:none; }
  }
  `;
  const st = document.createElement('style');
  st.id = 'msg-style';
  st.textContent = css;
  document.head.appendChild(st);
})();
