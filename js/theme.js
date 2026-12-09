/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * Themes (v4.6.0) — 6 colour themes + Light / Dark / Same as phone.
 *  - Each user picks his own; saved in the Users sheet ("Theme") so it follows him to any phone.
 *  - Works offline (saved on the phone, sent at the next sync).
 *  - Status colours (Valid / Completed green, On Track blue, For Review yellow, Invalid / Behind red) never change.
 *
 *  v4.9.0: plantation photos (images/farm-1.jpg … farm-6.jpg) — sign-in slideshow, sidebar header,
 *  dashboard welcome banner and a soft page background. Each user picks a photo (or "changes daily" / none).
 *
 *  v5.0.0: three-colour theme “Moss & Mustard” (Moss #576238, Mustard #FFD95E, Eggshell #F0EADC).
 *
 * Load LAST in index.html:  <script src="js/theme.js"></script>
 */

const THEMES = {
  palm:    { name: '🌴 Palm Green',     c: ['#064e3b', '#14532d', '#166534', '#15803d', '#22c55e', '#4ade80', '#f0fdf4', '#bbf7d0'] },
  ocean:   { name: '🌊 Ocean Blue',     c: ['#0c4a6e', '#075985', '#0369a1', '#0284c7', '#0ea5e9', '#38bdf8', '#f0f9ff', '#bae6fd'] },
  sunset:  { name: '🌅 Sunset Orange',  c: ['#7c2d12', '#9a3412', '#c2410c', '#ea580c', '#f97316', '#fb923c', '#fff7ed', '#fed7aa'] },
  purple:  { name: '🍇 Royal Purple',   c: ['#3b0764', '#581c87', '#6b21a8', '#7e22ce', '#a855f7', '#c084fc', '#faf5ff', '#e9d5ff'] },
  coconut: { name: '🥥 Coconut Brown',  c: ['#451a03', '#78350f', '#92400e', '#a16207', '#ca8a04', '#eab308', '#fefce8', '#fde68a'] },
  slate:   { name: '🪨 Slate Gray',     c: ['#0f172a', '#1e293b', '#334155', '#475569', '#64748b', '#94a3b8', '#f8fafc', '#cbd5e1'] },
  // three-colour theme (v5.0): Moss #576238 + Mustard #FFD95E + Eggshell #F0EADC
  moss:    { name: '🫒 Moss & Mustard', c: ['#3d4527', '#576238', '#66723f', '#7a874a', '#9aa65f', '#c3cd8c', '#F0EADC', '#dcd3bd'],
             accent: '#FFD95E', page: '#F0EADC', surface: '#fbf8f0', darkPage: '#1b1d13', darkSurface: '#25291a', darkHover: '#323823',
             swatch: ['#576238', '#FFD95E', '#F0EADC'] }
};
const THEME_MODE_LABELS = [['light', '☀️ Light'], ['dark', '🌙 Dark'], ['auto', '📱 Same as phone']];
const THEME_LS = 'farmops-theme';
const THEME_PHOTOS = 6;   // images/farm-1.jpg … images/farm-6.jpg (+ farm-N-thumb.jpg)
const THEME_STRENGTH = { soft: 0.88, medium: 0.78, off: 1 };

const themeService = {
  current: { colour: 'palm', mode: 'light', photo: 'auto', strength: 'soft' },

  parse(v) {
    const [colour, mode, photo, strength] = String(v || '').split('|');
    const photos = ['auto', 'none'].concat(Array.from({ length: THEME_PHOTOS }, (x, i) => String(i + 1)));
    return {
      colour: THEMES[colour] ? colour : 'palm', mode: ['light', 'dark', 'auto'].includes(mode) ? mode : 'light',
      photo: photos.includes(photo) ? photo : 'auto', strength: THEME_STRENGTH[strength] ? strength : 'soft'
    };
  },

  value(t) { return [t.colour, t.mode, t.photo, t.strength].join('|'); },

  /** Photo number to use today (1–6), or 0 for none. */
  photoNo(t) {
    if (t.photo === 'none') return 0;
    if (t.photo !== 'auto') return parseInt(t.photo, 10);
    const d = new Date();
    const day = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
    return (day % THEME_PHOTOS) + 1;
  },

  /** Sets the photo, theme tints and the page veil (CSS variables used by css()). */
  applyPhotos() {
    const t = this.current;
    const html = document.documentElement;
    const n = this.photoNo(t);
    const rgba = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;
    const c = THEMES[t.colour].c;
    const dark = html.dataset.mode === 'dark';
    html.style.setProperty('--bg-photo', n ? `url("images/farm-${n}.jpg")` : 'none');
    html.style.setProperty('--tint-a', rgba(c[0], n ? 0.88 : 1));
    html.style.setProperty('--tint-b', rgba(c[1], n ? 0.55 : 1));
    html.style.setProperty('--tint-c', rgba(c[1], n ? 0.68 : 1));
    html.style.setProperty('--veil', dark ? `rgba(11, 17, 32, ${THEME_STRENGTH[t.strength]})` : `rgba(248, 250, 252, ${THEME_STRENGTH[t.strength]})`);
    html.dataset.photo = n ? 'on' : 'off';
    html.dataset.photoPage = n && t.strength !== 'off' ? 'on' : 'off';
  },

  /** Sign-in screen: slow slideshow of every photo (re-added whenever the sign-in box is drawn again). */
  loginSlideshow() {
    const w = document.getElementById('login-view-wrapper');
    if (!w) return;
    const add = () => {
      if (w.querySelector('.lg-slide')) return;
      const html = Array.from({ length: THEME_PHOTOS }, (x, i) => `<div class="lg-slide${i === 0 ? ' on' : ''}" style="background-image:url('images/farm-${i + 1}.jpg')"></div>`).join('') + '<div class="lg-veil"></div>';
      w.insertAdjacentHTML('afterbegin', html);
    };
    add();
    new MutationObserver(add).observe(w, { childList: true });
    let i = 0;
    setInterval(() => {
      if (document.hidden || getComputedStyle(w).display === 'none') return;
      const s = w.querySelectorAll('.lg-slide');
      if (!s.length) return;
      s[i % s.length].classList.remove('on');
      i = (i + 1) % s.length;
      s[i].classList.add('on');
    }, 6000);
  },

  isDark(mode) {
    return mode === 'dark' || (mode === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  },

  css() {
    const hex = (h, a) => h + Math.round(a * 255).toString(16).padStart(2, '0');
    let out = '';
    Object.entries(THEMES).forEach(([k, t]) => {
      const [dark, primary, medium, bright, emerald, light, subtle, border] = t.c;
      out += `html[data-theme="${k}"] { --brand-1:${dark}; --brand-2:${primary}; --brand-3:${medium};
        --palm-dark:${dark}; --palm-primary:${primary}; --palm-medium:${medium}; --palm-bright:${bright}; --palm-emerald:${emerald};
        --palm-light:${light}; --palm-subtle:${subtle}; --palm-border:${border}; --border-focus:${bright}; --shadow-palm:0 12px 24px -4px ${hex(primary, 0.15)}; }
      html[data-theme="${k}"][data-mode="dark"] { --palm-dark:${light}; --palm-primary:${bright}; --palm-medium:${medium}; --palm-bright:${light};
        --palm-subtle:${hex(bright, 0.14)}; --palm-border:${hex(bright, 0.4)}; --border-focus:${light}; }\n`;
      if (t.accent) {
        // three-colour theme: page + cards in the third colour, accent lines in the second
        const L = `html[data-theme="${k}"]:not([data-mode="dark"])`, Dk = `html[data-theme="${k}"][data-mode="dark"]`, A = `html[data-theme="${k}"]`;
        out += `${L} { --bg-page:${t.page}; --bg-surface:${t.surface}; --bg-hover:${border}; --border:${border}; }
        ${L} body, ${L} #main-content { background-color:${t.page}; }
        ${L} #sidebar, ${L} #top-bar, ${L} .card, ${L} .stat-card, ${L} .activity-hub-card, ${L} .filter-toolbar, ${L} .modal-container, ${L} #bottom-nav { background-color:${t.surface} !important; }
        ${Dk} { --bg-page:${t.darkPage}; --bg-surface:${t.darkSurface}; --bg-hover:${t.darkHover}; --border:#3b412a; }
        ${Dk} body { background-color:${t.darkPage}; }
        ${Dk} #sidebar, ${Dk} #top-bar, ${Dk} .btn-outline, ${Dk} .form-control, ${Dk} .stat-card, ${Dk} .activity-hub-card, ${Dk} .filter-toolbar, ${Dk} .modal-container, ${Dk} .toast, ${Dk} #bottom-nav, ${Dk} .card { background-color:${t.darkSurface} !important; }
        ${A} .sidebar-header, ${A} .welcome-hero { box-shadow: inset 0 -4px 0 ${t.accent}; }
        ${A} #top-bar { border-bottom: 3px solid ${t.accent}; }
        ${A} .nav-link.active { box-shadow: inset 4px 0 0 ${t.accent}; }
        ${A} .bottom-nav-item.active { color:${dark}; box-shadow: inset 0 3px 0 ${t.accent}; }
        ${Dk} .bottom-nav-item.active { color:${light}; }
        ${A} .card-title::after { content:""; display:block; width:36px; height:3px; border-radius:2px; background:${t.accent}; margin-top:4px; }
        ${A} .badge-ongoing { background:${t.accent}; color:#4a3a00; }
        ${A} .form-control:focus { box-shadow: 0 0 0 3px ${hex(t.accent, 0.45)}; }\n`;
      }
    });
    const D = 'html[data-mode="dark"]';
    const tint = (colours, bg, fg, bd) => colours.map((c) => `${D} [style*="background:${c}"], ${D} [style*="background: ${c}"], ${D} [style*="background-color:${c}"], ${D} [style*="background-color: ${c}"]`).join(', ') +
      ` { background-color:${bg} !important; color:${fg} !important; border-color:${bd} !important; }\n`;
    const text = (colours, fg) => colours.map((c) => `${D} [style*="color:${c}"], ${D} [style*="color: ${c}"]`).join(', ') + ` { color:${fg} !important; }\n`;
    out += `
      /* brand areas keep the strong theme colour in light and dark */
      .sidebar-header { background: linear-gradient(135deg, var(--tint-a, var(--brand-1)) 0%, var(--tint-b, var(--brand-2)) 100%), var(--bg-photo, none) center 40% / cover, linear-gradient(135deg, var(--brand-1), var(--brand-2)) !important; }
      .sidebar-header h1, .sidebar-header p { text-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); color: #ffffff !important; }
      .sidebar-header p { opacity: 0.9; }
      .welcome-hero { background: linear-gradient(90deg, var(--tint-a, var(--brand-1)) 0%, var(--tint-c, var(--brand-2)) 45%, rgba(0, 0, 0, 0.05) 100%), var(--bg-photo, none) center 45% / cover, linear-gradient(135deg, var(--brand-1), var(--brand-3)) !important; min-height: 170px; }
      html[data-photo="on"] .welcome-hero svg { display: none; }
      html[data-photo-page="on"] body { background-color: transparent !important; }
      html[data-photo-page="on"] { background-color: var(--bg-page); }
      html[data-photo-page="on"] body::before { content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none;
        background: linear-gradient(var(--veil), var(--veil)), var(--bg-photo) center / cover no-repeat; }
      #login-view-wrapper { position: relative; overflow: hidden; }
      #login-view-wrapper > :not(.lg-slide):not(.lg-veil) { position: relative; z-index: 2; }
      .lg-slide { position: absolute; inset: 0; background-size: cover; background-position: center; opacity: 0; transition: opacity 1.6s ease; animation: lgZoom 16s ease-in-out infinite alternate; z-index: 0; }
      .lg-slide.on { opacity: 1; }
      .lg-veil { position: absolute; inset: 0; z-index: 1; background: linear-gradient(135deg, var(--tint-a, rgba(6, 78, 59, 0.85)) 0%, rgba(0, 0, 0, 0.35) 60%, var(--tint-b, rgba(22, 101, 52, 0.55)) 100%); }
      @keyframes lgZoom { from { transform: scale(1.03); } to { transform: scale(1.12); } }
      @media (prefers-reduced-motion: reduce) { .lg-slide { animation: none; transition: none; } }
      .user-avatar { background: linear-gradient(135deg, var(--brand-3), var(--brand-2)); }
      .btn-primary { background-color: var(--brand-2); border-color: var(--brand-2); }
      .btn-primary:hover { background-color: var(--brand-3); }
      .nav-link.active { background-color: var(--brand-2) !important; }
      .pg-tab.on { background: var(--brand-2) !important; border-color: var(--brand-2) !important; }
      .stat-icon.green { background: var(--palm-subtle); color: var(--palm-bright); }
      .btn-secondary:hover { background-color: var(--palm-subtle); }

      ${D} { --bg-page:#0b1120; --bg-surface:#111827; --bg-hover:#1f2937; --text-main:#e5e7eb; --text-muted:#9ca3af; --text-light:#6b7280;
        --border:#2b3545; --coconut-cream:#2a2410; --sun-light:#4a3b0a; color-scheme: dark; }
      ${D} body { background-color: var(--bg-page); color: var(--text-main); }
      ${D} #sidebar, ${D} #top-bar, ${D} .btn-outline, ${D} .form-control, ${D} .stat-card, ${D} .activity-hub-card, ${D} .filter-toolbar,
      ${D} .modal-container, ${D} .toast, ${D} #bottom-nav, ${D} .card { background-color: var(--bg-surface) !important; color: var(--text-main); }
      ${D} .table th, ${D} .modal-footer, ${D} .gps-pill { background-color: var(--bg-hover) !important; }
      ${D} .table td, ${D} .table th { border-color: var(--border); }
      ${D} .form-control:disabled { background-color: #1f2937 !important; }
      ${D} .form-control::placeholder { color: #6b7280; }
      ${D} select.form-control option { background: #111827; color: #e5e7eb; }
      ${D} .activity-card-footer { border-top-color: var(--border); }
      ${D} .modal-overlay { background-color: rgba(0, 0, 0, 0.65); }
      ${D} .btn-danger { background-color: #3f1515; border-color: #7f1d1d; color: #fecaca; }
      ${D} .btn-danger:hover { background-color: #5b1d1d; }
      ${D} .status-online { background: #12301f; color: #86efac; border-color: #166534; }
      ${D} .status-offline { background: #3f1515; color: #fca5a5; border-color: #7f1d1d; }
      ${D} .status-pending { background: #3a2a0c; color: #fcd34d; border-color: #78350f; }
      ${D} .status-syncing { background: #0f2e2b; color: #5eead4; border-color: #115e59; }
      ${D} .gps-pill.gps-active { background: #172554 !important; color: #93c5fd; border-color: #1e3a8a; }
      ${D} .stat-icon.amber { background: #3a2a0c; color: #fcd34d; }
      ${D} .stat-icon.blue { background: #172554; color: #93c5fd; }
      ${D} .stat-icon.emerald { background: #12301f; color: #6ee7b7; }
      ${D} .stat-icon.brown { background: #3a1d0c; color: #fdba74; }
      ${D} .badge-completed { background: #14532d; color: #bbf7d0; }
      ${D} .badge-ahead { background: #0c4a6e; color: #bae6fd; }
      ${D} .badge-ontrack { background: #12301f; color: #86efac; border-color: #166534; }
      ${D} .badge-behind { background: #7f1d1d; color: #fecaca; }
      ${D} .badge-ongoing { background: #78350f; color: #fde68a; }
      ${D} .badge-notstarted { background: #1f2937; color: #9ca3af; }
      ${D} svg text[fill="#064e3b"], ${D} svg text[fill="#0f172a"], ${D} svg text[fill="#334155"], ${D} svg text[fill="#475569"], ${D} svg text[fill="#64748b"] { fill: #d1d5db; }
      ${D} svg line[stroke="#e2e8f0"], ${D} svg line[stroke="#f1f5f9"] { stroke: #2b3545; }
      ${D} .pg-blocks, ${D} .pg-bc, ${D} .pg-tab:not(.on), ${D} .ph-view-box, ${D} .ph-view-bar { background: var(--bg-surface) !important; color: var(--text-main); }
      ${D} .pg-blocks { background: #0f1623 !important; }
      ${D} .pg-bar, ${D} .pg-acts span { background: #374151 !important; }
      /* light boxes written inside the pages */
      ${tint(['#fff', '#ffffff', '#fafafa', '#f8fafc'], 'var(--bg-surface)', 'inherit', 'var(--border)')}
      ${tint(['#f1f5f9', '#e5e7eb', '#e2e8f0'], '#1f2937', 'inherit', 'var(--border)')}
      ${tint(['#fffbeb', '#fef3c7', '#fef9c3', '#fefce8', '#fff7ed'], '#3a2a0c', '#fde68a', '#78350f')}
      ${tint(['#fef2f2', '#fee2e2'], '#3f1515', '#fecaca', '#7f1d1d')}
      ${tint(['#f0fdf4', '#dcfce7', '#ecfdf5'], '#12301f', '#bbf7d0', '#166534')}
      ${tint(['#dbeafe', '#eff6ff', '#e0f2fe', '#f0f9ff'], '#172554', '#bfdbfe', '#1e3a8a')}
      ${tint(['#ede9fe', '#faf5ff', '#f5f3ff'], '#2e1065', '#ddd6fe', '#5b21b6')}
      ${text(['#0f172a', '#1e293b', '#334155', '#374151'], '#e5e7eb')}
      ${text(['#475569', '#64748b'], '#9ca3af')}
      ${text(['#92400e', '#854d0e', '#b45309', '#78350f'], '#fcd34d')}
      ${text(['#991b1b', '#b91c1c', '#dc2626'], '#fca5a5')}
      ${text(['#166534', '#15803d', '#047857', '#064e3b'], '#86efac')}
      ${text(['#1e40af', '#1d4ed8', '#0369a1', '#0284c7'], '#93c5fd')}
      ${text(['#5b21b6', '#6b21a8'], '#c4b5fd')}
      ${D} .ph-thumb, ${D} .av-img { border-color: #1f2937; }
      ${D} .jo-banner { background: linear-gradient(90deg, var(--palm-subtle), #2a2410) !important; color: var(--text-main); }
      ${D} .jo-banner * { color: inherit; }
      ${D} .jo-notif.unread { background: var(--palm-subtle); }
    `;
    return out;
  },

  apply(colour, mode, photo, strength) {
    const t = this.parse([colour, mode, photo || this.current.photo, strength || this.current.strength].join('|'));
    this.current = t;
    const html = document.documentElement;
    html.dataset.theme = t.colour;
    html.dataset.mode = this.isDark(t.mode) ? 'dark' : 'light';
    if (!document.getElementById('theme-style')) {
      const st = document.createElement('style');
      st.id = 'theme-style';
      st.textContent = this.css();
      document.head.appendChild(st);
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', html.dataset.mode === 'dark' ? '#111827' : THEMES[t.colour].c[1]);
    this.applyPhotos();
    try { localStorage.setItem(THEME_LS, this.value(t)); } catch (e) { /* private mode */ }
  },

  /** Theme of the signed-in user (a change waiting to sync on this phone wins). */
  applyUser(user) {
    let v = user && user.theme;
    try {
      const p = JSON.parse(localStorage.getItem(THEME_LS + '-pending') || 'null');
      if (p && user && p.userId === user.userId) v = p.value;
    } catch (e) { /* ignore */ }
    if (v) { const t = this.parse(v); this.apply(t.colour, t.mode, t.photo, t.strength); }
  }
};

/* apply the last theme used on this phone right away (also on the sign-in screen) */
(function () {
  let saved = '';
  try { saved = localStorage.getItem(THEME_LS) || ''; } catch (e) { /* ignore */ }
  const t = themeService.parse(saved);
  themeService.apply(t.colour, t.mode, t.photo, t.strength);
  try { themeService.loginSlideshow(); } catch (e) { /* no sign-in screen */ }
  if (window.matchMedia) {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (themeService.current.mode === 'auto') themeService.apply(themeService.current.colour, 'auto'); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
})();

Object.assign(FarmOpsApp.prototype, {

  themePickerHtml() {
    const cur = themeService.current;
    const e = (v) => this.esc(v);
    return `
      <div class="card" id="theme-card" style="max-width: 680px; margin: 18px auto 0;">
        <div class="card-header"><div><div class="card-title">🎨 Theme</div>
          <div class="card-subtitle">Only changes the app on your account. Saved with your profile, so it follows you to any phone.</div></div></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;">
          ${Object.entries(THEMES).map(([k, t]) => `
            <button type="button" onclick="app.themeChoose('${k}', null)" aria-pressed="${k === cur.colour}"
              style="text-align:left;border:2px solid ${k === cur.colour ? 'var(--text-main)' : 'var(--border)'};border-radius:14px;padding:10px;background:var(--bg-surface);color:var(--text-main);cursor:pointer;font:inherit;">
              <div style="height:42px;border-radius:9px;display:flex;overflow:hidden;margin-bottom:8px;">${(t.swatch || [t.c[0], t.c[2], t.c[4], t.c[6]]).map((x) => `<i style="flex:1;--sw:${x};background:var(--sw)"></i>`).join('')}</div>
              <span style="font-weight:700;font-size:13px;">${e(t.name)}</span>${k === cur.colour ? '<span style="float:right;">✓</span>' : ''}
            </button>`).join('')}
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
          ${THEME_MODE_LABELS.map(([k, l]) => `
            <button type="button" onclick="app.themeChoose(null, '${k}')" aria-pressed="${k === cur.mode}"
              style="border:2px solid ${k === cur.mode ? 'var(--text-main)' : 'var(--border)'};border-radius:12px;padding:9px 14px;background:var(--bg-surface);color:var(--text-main);cursor:pointer;font:inherit;font-size:13.5px;font-weight:600;">${l}</button>`).join('')}
        </div>
        <div class="form-helper" style="margin-top:10px;">Status colours (green Valid / Completed, blue On Track, yellow For Review, red Invalid / Behind) stay the same in every theme.</div>
        <div style="font-weight:700;margin-top:18px;">🖼️ Background Photo</div>
        <div class="form-helper">For the side menu, the welcome banner and the soft page background. The sign-in screen always shows all photos.</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;margin-top:8px;">
          ${[['auto', '🔄 Changes daily', themeService.photoNo({ photo: 'auto' })]].concat(Array.from({ length: THEME_PHOTOS }, (x, i) => [String(i + 1), 'Photo ' + (i + 1), i + 1])).concat([['none', '🚫 None', 0]]).map(([k, l, n]) => `
            <button type="button" onclick="app.themeChoose(null, null, '${k}')" aria-pressed="${k === cur.photo}"
              style="border:2px solid ${k === cur.photo ? 'var(--text-main)' : 'var(--border)'};border-radius:12px;padding:0;overflow:hidden;background:var(--bg-surface);color:var(--text-main);cursor:pointer;font:inherit;">
              <span style="display:block;height:54px;${n ? `background:url('images/farm-${n}-thumb.jpg') center / cover;` : 'background-color:var(--bg-hover);'}"></span>
              <span style="display:block;padding:4px;font-size:12px;font-weight:600;">${e(l)}</span>
            </button>`).join('')}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px;font-size:13px;">
          <span>Page background:</span>
          ${[['soft', 'Soft'], ['medium', 'Medium'], ['off', 'Off']].map(([k, l]) => `
            <button type="button" onclick="app.themeChoose(null, null, null, '${k}')" aria-pressed="${k === cur.strength}"
              style="border:2px solid ${k === cur.strength ? 'var(--text-main)' : 'var(--border)'};border-radius:999px;padding:5px 12px;background:var(--bg-surface);color:var(--text-main);cursor:pointer;font:inherit;font-size:13px;">${l}</button>`).join('')}
        </div>
      </div>`;
  },

  async themeChoose(colour, mode, photo, strength) {
    const cur = themeService.current;
    const next = { colour: colour || cur.colour, mode: mode || cur.mode, photo: photo || cur.photo, strength: strength || cur.strength };
    themeService.apply(next.colour, next.mode, next.photo, next.strength);
    const card = document.getElementById('theme-card');
    if (card) card.outerHTML = this.themePickerHtml();
    const user = auth.getCurrentUser();
    if (!user) return;
    const value = themeService.value(themeService.current);
    try { localStorage.setItem(THEME_LS + '-pending', JSON.stringify({ userId: user.userId, value })); } catch (e) { /* ignore */ }
    await this.themeSyncPending();
  },

  /** Sends a theme chosen offline (or just now). */
  async themeSyncPending() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(THEME_LS + '-pending') || 'null'); } catch (e) { p = null; }
    const user = auth.getCurrentUser();
    if (!p || !user || p.userId !== user.userId || !navigator.onLine || !auth.getToken()) return;
    const t = themeService.parse(p.value);
    try {
      const res = await syncService.apiCall('SET_THEME', { colour: t.colour, mode: t.mode, photo: t.photo, strength: t.strength });
      await auth.updateProfile({ ...auth.getCurrentUser(), theme: res.theme });
      const still = JSON.parse(localStorage.getItem(THEME_LS + '-pending') || 'null');
      if (still && still.value === p.value) localStorage.removeItem(THEME_LS + '-pending');
    } catch (err) { console.warn('[Theme] not sent yet:', err.message); }
  }
});

/* ===== hooks ===== */
(function () {
  const origHeader = FarmOpsApp.prototype.renderUserMetaHeader;
  FarmOpsApp.prototype.renderUserMetaHeader = function (...args) {
    try { themeService.applyUser(auth.getCurrentUser()); } catch (err) { console.warn('[Theme]', err); }
    return origHeader.apply(this, args);
  };

  const origProfile = FarmOpsApp.prototype.renderProfileView;
  FarmOpsApp.prototype.renderProfileView = async function (container) {
    const res = await origProfile.call(this, container);
    if (container && !document.getElementById('theme-card')) container.insertAdjacentHTML('beforeend', this.themePickerHtml());
    return res;
  };

  const origSync = syncService.syncPendingRecords.bind(syncService);
  syncService.syncPendingRecords = async function () {
    const res = await origSync();
    app.themeSyncPending().catch(() => {});
    return res;
  };

  try { themeService.applyUser(auth.getCurrentUser()); } catch (e) { /* not signed in yet */ }
})();
