/**
 * FARM OPERATIONS, ACTIVITY MONITORING & KPI MANAGEMENT SYSTEM
 * "Submit another?" (v5.1.2)
 *
 * After an activity report is saved (Regular, Irregular, Other Farm, Palm Category, Seednut,
 * Pest & Disease and custom activities), a box asks whether to submit another one.
 * "➕ Submit another" opens the same form again, with the same date, land owner, parcel and
 * Farm & Block already picked (can be switched off with the tick box).
 * Not shown when the Data Validator flags the report (it opens the validator instead).
 *
 * Load after planting.js and before theme.js in index.html.
 */

Object.assign(FarmOpsApp.prototype, {

  /** Reads what the form being submitted used, before the app leaves it. */
  againCapture() {
    const view = String(this.currentView || '');
    if (!this.isActivityForm || !this.isActivityForm(view)) return;
    const root = document.getElementById('view-content-root');
    if (!root) return;
    const land = root.querySelector('select[id$="-landowner"]');
    const prefix = land ? land.id.replace(/-landowner$/, '') : '';
    const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
    const date = root.querySelector('form input[type="date"]');
    const title = root.querySelector('.card-title');
    this._again = {
      view, at: Date.now(), prefix,
      title: title ? title.textContent.replace(/^[^\w]+/, '').replace(/\s*Registration$/i, '').trim() : 'report',
      date: date ? { id: date.id, value: date.value } : null,
      land: prefix ? val(prefix + '-landowner') : '',
      parcel: prefix ? val(prefix + '-parcel') : '',
      block: prefix ? val(prefix + '-block') : ''
    };
  },

  againAsk() {
    const a = this._again;
    if (!a) return;
    const e = (v) => this.esc(v);
    document.getElementById('form-modal-title').textContent = '✅ Report saved';
    document.getElementById('form-modal-body').innerHTML = `
      <p style="font-size:16px;margin:0 0 12px;">Do you want to submit another <strong>${e(a.title)}</strong>?</p>
      ${a.prefix && a.land ? `<label style="display:flex;gap:10px;align-items:flex-start;font-size:14px;cursor:pointer;">
        <input type="checkbox" id="again-keep" checked style="width:20px;height:20px;margin-top:1px;flex:none;">
        <span>Keep the same ${a.date ? 'date, ' : ''}land owner, parcel and Farm &amp; Block</span></label>` : ''}`;
    const btn = document.getElementById('form-modal-submit-btn');
    btn.textContent = '➕ Submit another';
    btn.onclick = () => {
      const keep = !document.getElementById('again-keep') || document.getElementById('again-keep').checked;
      const saved = this._again;
      this.closeModal('form-modal');
      this.againOpen(keep, saved);
    };
    const cancel = document.querySelector('#form-modal-footer .btn-outline');
    if (cancel) { cancel.dataset.againOld = cancel.textContent; cancel.textContent = 'No, I\'m done'; }
    this.openModal('form-modal');
  },

  async againOpen(keep, a) {
    this._again = null;
    if (!a) return;
    this._againOpening = true;
    try { await this.navigateTo(a.view); } finally { this._againOpening = false; }
    if (!keep) return;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const setSel = async (id, value) => {
      const el = document.getElementById(id);
      if (!el || !value) return false;
      for (let i = 0; i < 20 && ![...el.options].some((o) => o.value === value); i++) await wait(100);   // dropdowns fill a moment later
      if (![...el.options].some((o) => o.value === value)) return false;
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(120);
      return true;
    };
    if (a.date) { const d = document.getElementById(a.date.id); if (d && a.date.value) { d.value = a.date.value; d.dispatchEvent(new Event('change', { bubbles: true })); } }
    if (a.prefix && await setSel(a.prefix + '-landowner', a.land) && await setSel(a.prefix + '-parcel', a.parcel)) await setSel(a.prefix + '-block', a.block);
    const first = document.querySelector('#view-content-root form input:not([type=hidden]):not([readonly]):not([type=date]):not([type=datetime-local]), #view-content-root form textarea');
    if (first) { try { first.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
  }
});

(function () {
  // remember the form at the moment a report is saved on the phone
  const origSubmit = syncService.submitReportLocally.bind(syncService);
  syncService.submitReportLocally = async function (report, ...rest) {
    try { if (typeof app !== 'undefined') app.againCapture(); } catch (err) { console.warn('[Again]', err); }
    return origSubmit(report, ...rest);
  };

  // after the normal "saved → Daily Monitoring" step, ask
  const origGo = FarmOpsApp.prototype.navigateTo;
  FarmOpsApp.prototype.navigateTo = async function (viewName, ...rest) {
    const res = await origGo.call(this, viewName, ...rest);
    const a = this._again;
    if (a && !this._againOpening && String(viewName) === 'daily-monitoring' && Date.now() - a.at < 8000) {
      setTimeout(() => this.againAsk(), 250);
    } else if (a && String(viewName) !== a.view && Date.now() - a.at >= 8000) {
      this._again = null;
    }
    return res;
  };

  // put the Cancel label back when the box closes
  const origClose = FarmOpsApp.prototype.closeModal;
  FarmOpsApp.prototype.closeModal = function (id, ...rest) {
    if (id === 'form-modal') {
      const c = document.querySelector('#form-modal-footer .btn-outline');
      if (c && c.dataset.againOld) { c.textContent = c.dataset.againOld; delete c.dataset.againOld; this._again = null; }
    }
    return origClose.call(this, id, ...rest);
  };
})();
