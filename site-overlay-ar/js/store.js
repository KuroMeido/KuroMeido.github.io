// Session store: checks, issues, timing log. Kept in localStorage on this device only.
export const STATUS_COLORS = { OK: '#22c55e', Deviation: '#f59e0b', Missing: '#ef4444', Other: '#a78bfa' };
const KEY = 'siteoverlay_session_v1';

export class Store {
  constructor() {
    try { Object.assign(this, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* fresh */ }
    this.issues ??= []; this.log_ ??= []; this.meta ??= {}; this.nudges ??= 0;
  }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify({ issues: this.issues, log_: this.log_, meta: this.meta, nudges: this.nudges })); }
    catch (e) { console.warn('storage full', e); alert('This device is out of storage for the session. Export the report now.'); }
  }
  startSession({ modelName, sessionName }) {
    if (this.meta.modelName !== modelName) { this.issues = []; this.log_ = []; this.nudges = 0; this.meta = {}; }
    this.meta.modelName = modelName;
    if (sessionName) this.meta.sessionName = sessionName;
    this.meta.startedAt ??= Date.now();
    this.log('model_loaded'); this.save();
  }
  log(event) { this.log_.push({ event, t: Date.now() }); this.save(); }
  setAlignment(info) { this.meta.alignment = { ...info, at: Date.now() }; this.log('aligned'); }
  noteNudge() { this.nudges++; this.save(); }
  addIssue(it) {
    const n = (this.issues.reduce((m, x) => Math.max(m, x.n), 0) || 0) + 1;
    this.issues.push({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()), n, createdAt: Date.now(), photo: null, ...it });
    this.log('check'); this.save();
  }
  removeIssue(id) { this.issues = this.issues.filter((x) => x.id !== id); this.save(); }
  setPhoto(id, dataUrl) { const it = this.issues.find((x) => x.id === id); if (it) { it.photo = dataUrl; this.save(); } }
  clear() { const m = this.meta.modelName; this.issues = []; this.log_ = []; this.nudges = 0; this.meta = { modelName: m, startedAt: Date.now() }; this.save(); }
  latestStatusByElement() {
    const map = new Map();
    for (const it of this.issues) if (it.type === 'model' && it.elementId) map.set(it.elementId, it.status);
    return map;
  }
  evidence() {
    const first = (e) => this.log_.find((x) => x.event === e);
    const start = first('ar_start') || first('desktop_start') || first('model_loaded');
    const aligned = this.log_.filter((x) => x.event === 'aligned').pop();
    const checks = this.issues.map((x) => x.createdAt).sort((a, b) => a - b);
    const gaps = checks.slice(1).map((t, i) => (t - checks[i]) / 1000).sort((a, b) => a - b);
    const byStatus = {};
    for (const it of this.issues) byStatus[it.status] = (byStatus[it.status] || 0) + 1;
    return {
      sessionName: this.meta.sessionName || '', modelName: this.meta.modelName || '',
      mode: first('ar_start') ? 'AR on phone' : first('desktop_start') ? 'Desktop preview (simulated site)' : '-',
      startedAt: start ? start.t : null,
      secondsToAlign: start && aligned ? Math.round((aligned.t - start.t) / 1000) : null,
      alignment: this.meta.alignment || null, nudges: this.nudges,
      checks: this.issues.filter((x) => x.type === 'model').length,
      issuesOpen: this.issues.filter((x) => x.status !== 'OK').length, byStatus,
      medianSecondsBetweenChecks: gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)]) : null,
      checkingMinutes: checks.length > 1 ? +((checks[checks.length - 1] - checks[0]) / 60000).toFixed(1) : null,
    };
  }
}
