// SiteOverlay AR prototype. Our own code; three.js (MIT) for rendering.
// Two modes share one scene:
//   AR      : WebXR immersive-ar on Chrome for Android (ARCore). The "real" point is the
//             hit-test result under the screen centre.
//   Desktop : orbit view over a simulated site (floor, columns, partitions, known offsets)
//             so the workflow can be shown and tested without a phone. Click = act at pointer.
import * as THREE from 'three';
import { GLTFLoader } from '../lib/addons/loaders/GLTFLoader.js';
import { OrbitControls } from '../lib/addons/controls/OrbitControls.js';
import { solveTwoPoint, modelToWorld } from './align.js';
import { Store, STATUS_COLORS } from './store.js';
import { downloadCsv, downloadJson, downloadDocx } from './report.js';
import { Capture, download, shareFile } from './capture.js';

const $ = (id) => document.getElementById(id);
const store = new Store();
const Y = new THREE.Vector3(0, 1, 0);

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.localClippingEnabled = true;
renderer.xr.enabled = true;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.02, 500);
camera.position.set(-4, 7, 11);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(5, 10, 4); scene.add(sun);

const modelRoot = new THREE.Group(); modelRoot.name = 'modelRoot'; scene.add(modelRoot);
const issueMarkers = new THREE.Group(); modelRoot.add(issueMarkers);
const cutPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);

const reticle = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.065, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
reticle.renderOrder = 10; reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);
const markA = makePin(0x22c55e), markB = makePin(0x2f8cff); scene.add(markA, markB);

let controls = null, simSite = null, mode = 'none';
let model = null, modelName = '', elements = [], refs = null, categories = new Map();
let opacity = 0.75, cutHeight = 0, selected = null, pickedStatus = null;
let realA = null, realB = null, aimTool = 'pick';
let hitSource = null, xrHit = null; // latest real hit (world Vector3) and its normal
const pointer = new THREE.Vector2(0, 0); // NDC, desktop hover/click
const raycaster = new THREE.Raycaster();
const matCache = new Map();
const capture = new Capture({ renderer, scene, getOverlayText: () => (mode === 'none' ? '' : $('readout').textContent),
  toast: (m) => toast(m), onSaved: () => renderCaptures(), log: (ev, data) => store.log(ev, data) });

function makePin(color) {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color, depthTest: false });
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.3), m); stick.position.y = 0.15;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.03), m); head.position.y = 0.3;
  stick.renderOrder = head.renderOrder = 11; g.add(stick, head); g.visible = false; return g;
}

// ---------- model loading ----------
const loader = new GLTFLoader();
async function loadModel(source, name) {
  $('modelInfo').textContent = 'Loading…';
  try {
    const gltf = typeof source === 'string' ? await loader.loadAsync(source)
      : await new Promise((res, rej) => loader.parse(source, '', res, rej));
    if (model) modelRoot.remove(model);
    model = gltf.scene; modelName = name;
    modelRoot.position.set(0, 0, 0); modelRoot.rotation.set(0, 0, 0); modelRoot.updateMatrixWorld(true);
    // Recentre models exported with survey coordinates (float jitter in AR far from origin)
    const box = new THREE.Box3().setFromObject(model);
    let note = '';
    if (box.getCenter(new THREE.Vector3()).length() > 1000) {
      model.position.sub(new THREE.Vector3(box.min.x, box.min.y, box.min.z));
      note = ' Model was far from origin and has been moved near (0,0,0).';
    }
    modelRoot.add(model); modelRoot.updateMatrixWorld(true);
    indexElements();
    refs = findRefs();
    buildCategoryChips();
    applyMaterials();
    store.startSession({ modelName: name, sessionName: $('sessionName').value.trim() });
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    $('modelInfo').textContent = `${name}: ${elements.length} elements, ${size.x.toFixed(1)} × ${size.z.toFixed(1)} × ${size.y.toFixed(1)} m. `
      + (refs.fromModel ? 'REF A/B found in model.' : 'No REF_A/REF_B in model: using two bottom corners.') + note;
    $('btnDesktop').disabled = false;
    $('btnAR').disabled = !arSupported;
    renderIssues();
  } catch (e) {
    console.error(e); $('modelInfo').textContent = 'Could not open model: ' + e.message;
  }
}

function elementOf(obj) {
  // glTF node extras land in userData; walk up until we find a node that has them
  let o = obj;
  while (o && o !== model) { if (o.userData && (o.userData.Category || o.userData.ElementId)) return o; o = o.parent; }
  return obj;
}

function indexElements() {
  elements = []; categories = new Map(); matCache.clear();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const el = elementOf(o);
    const cat = el.userData.Category || (o.material && o.material.name) || 'Uncategorized';
    o.userData._el = el; o.userData._cat = cat; o.userData._base = o.material;
    if (!categories.has(cat)) categories.set(cat, { visible: true, color: '#' + (o.material.color ? o.material.color.getHexString() : '888888') });
    if (!elements.includes(el)) elements.push(el);
  });
}

function findRefs() {
  const pts = {};
  model.traverse((o) => {
    const k = o.userData && o.userData.AlignRef;
    if (k && !pts[k]) {
      const b = new THREE.Box3().setFromObject(o); // modelRoot is identity here
      pts[k] = new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2);
    }
  });
  if (pts.A && pts.B) return { A: pts.A, B: pts.B, fromModel: true };
  const b = new THREE.Box3().setFromObject(model);
  return { A: new THREE.Vector3(b.min.x, b.min.y, b.min.z), B: new THREE.Vector3(b.max.x, b.min.y, b.min.z), fromModel: false };
}

// ---------- materials: opacity, cut, status tint ----------
function tinted(base, key) {
  const id = base.uuid + '|' + key;
  if (!matCache.has(id)) {
    const m = base.clone();
    const c = new THREE.Color(key === 'selected' ? '#22d3ee' : STATUS_COLORS[key]);
    if (m.emissive) { m.emissive = c; m.emissiveIntensity = 0.55; } else { m.color = c; }
    matCache.set(id, m);
  }
  return matCache.get(id);
}

function applyMaterials() {
  if (!model) return;
  const statusByEl = store.latestStatusByElement();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const el = o.userData._el, base = o.userData._base;
    const st = statusByEl.get(String(el.userData.ElementId ?? el.uuid));
    o.material = selected === el ? tinted(base, 'selected') : st ? tinted(base, st) : base;
    o.visible = categories.get(o.userData._cat)?.visible !== false;
  });
  const mats = new Set();
  model.traverse((o) => { if (o.isMesh) mats.add(o.userData._base); });
  for (const m of matCache.values()) mats.add(m);
  for (const m of mats) {
    m.transparent = opacity < 1; m.opacity = opacity; m.depthWrite = opacity >= 0.95;
    m.clippingPlanes = cutHeight > 0 ? [cutPlane] : null; m.side = THREE.DoubleSide; m.needsUpdate = true;
  }
  updateCutPlane();
}
function updateCutPlane() { cutPlane.constant = -(modelRoot.position.y + cutHeight); }

function buildCategoryChips() {
  const wrap = $('cats'); wrap.innerHTML = '';
  for (const [cat, info] of categories) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" ${info.visible ? 'checked' : ''}><i style="background:${info.color}"></i>${escapeHtml(cat)}`;
    l.querySelector('input').onchange = (e) => { info.visible = e.target.checked; applyMaterials(); };
    wrap.appendChild(l);
  }
}

// ---------- simulated site (desktop only) ----------
// "True" placement of the building relative to the scene, plus two built-in deviations,
// so alignment and deviation readouts can be checked against known numbers.
const SIM = { yawDeg: 23, pos: new THREE.Vector3(1.2, 0, -2.0), colShiftCm: 4, wallShiftCm: 6 };
function buildSimSite() {
  const g = new THREE.Group(); g.name = 'simSite';
  const grey = new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 1, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x3b4650, roughness: 1 }));
  floor.position.y = -0.0005; g.add(floor);
  const grid = new THREE.GridHelper(40, 40, 0x5a6b7a, 0x4a5763); grid.position.y = 0.001; g.add(grid);
  const site = new THREE.Group();
  const boxAt = (x0, y0, z0, x1, y1, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), grey);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); site.add(m); return m;
  };
  const cs = SIM.colShiftCm / 100;
  boxAt(0, 0, 0, 0.5, 3.6, 0.5); boxAt(7.5 + cs, 0, 0, 8 + cs, 3.6, 0.5); // C2 built 4 cm off in X
  boxAt(0, 0, 5.5, 0.5, 3.6, 6); boxAt(7.5, 0, 5.5, 8, 3.6, 6);
  const ws = SIM.wallShiftCm / 100;
  boxAt(3.95, 0, 2.5, 4.05, 2.7, 3.0); boxAt(3.95, 0, 3.9, 4.05, 2.7, 5.5);
  boxAt(4.05, 0, 2.45 + ws, 7.5, 2.7, 2.55 + ws);                          // W3 built 6 cm off in Z
  boxAt(0, 3.6, 0, 8, 3.8, 6); // slab above (ceiling and MEP not installed yet)
  site.rotation.y = THREE.MathUtils.degToRad(SIM.yawDeg); site.position.copy(SIM.pos);
  g.add(site); g.userData.site = site;
  return g;
}

// ---------- real-world hit + model hit along a ray ----------
function centreRay() {
  const o = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const d = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
  return new THREE.Ray(o, d);
}
function currentRay() {
  if (mode === 'ar') return centreRay();
  raycaster.setFromCamera(pointer, camera); return raycaster.ray.clone();
}
function realHit(ray) {
  if (mode === 'ar') return xrHit ? xrHit.clone() : null;
  if (!simSite) return null;
  raycaster.set(ray.origin, ray.direction);
  const h = raycaster.intersectObject(simSite, true)[0];
  return h ? h.point : null;
}
function modelHit(ray) {
  if (!model) return null;
  raycaster.set(ray.origin, ray.direction);
  const minY = cutHeight > 0 ? modelRoot.position.y + cutHeight : -Infinity;
  const hits = raycaster.intersectObject(model, true)
    .filter((h) => h.object.visible && h.object.userData._cat !== 'Reference' && h.point.y >= minY);
  return hits[0] || null;
}

// ---------- alignment ----------
function setRealPoint(which) {
  const p = realHit(currentRay());
  if (!p) return toast('No real surface under the cross yet. Move the phone slowly to scan the floor.');
  if (which === 'A') { realA = p; markA.position.copy(p); markA.visible = true; }
  else { realB = p; markB.position.copy(p); markB.visible = true; }
  store.log('point_' + which);
  if (realA && realB) solveAlignment(); else toast(`Point ${which} set. Now set point ${which === 'A' ? 'B' : 'A'}.`);
}

function solveAlignment() {
  try {
    const s = solveTwoPoint(refs.A, refs.B, realA, realB);
    modelRoot.rotation.set(0, s.yaw, 0); modelRoot.position.set(s.position.x, s.position.y, s.position.z);
    modelRoot.updateMatrixWorld(true); updateCutPlane();
    const info = { method: 'two-point', yawDeg: +THREE.MathUtils.radToDeg(s.yaw).toFixed(2),
      scaleErrorCm: +s.scaleErrorCm.toFixed(1), heightGapCm: +s.heightGapCm.toFixed(1), refDistanceM: +s.modelDistance.toFixed(3) };
    store.setAlignment(info);
    $('alignInfo').innerHTML = `Aligned. Turn ${info.yawDeg}°. Distance A–B: model ${s.modelDistance.toFixed(3)} m, real ${s.realDistance.toFixed(3)} m `
      + `(<b>${fmtSigned(info.scaleErrorCm)} cm</b>). Height gap A–B ${fmtSigned(info.heightGapCm)} cm.`
      + (Math.abs(info.scaleErrorCm) > 3 ? ' <span style="color:var(--dev)">Gap over 3 cm: check the two points.</span>' : '');
    toast('Model aligned. Check a column edge, then fine tune if needed.');
  } catch (e) { toast(e.message); }
}

function quickPlace() {
  const p = realHit(currentRay());
  if (!p) return toast('No real surface under the cross yet.');
  // REF A at the point; model X axis along the camera's right direction
  const right = new THREE.Vector3(1, 0, 0).transformDirection(camera.matrixWorld); right.y = 0; right.normalize();
  const yaw = Math.atan2(-right.z, right.x);
  const r = refs.A.clone().applyAxisAngle(Y, yaw);
  modelRoot.rotation.set(0, yaw, 0); modelRoot.position.copy(p).sub(r); modelRoot.updateMatrixWorld(true); updateCutPlane();
  store.setAlignment({ method: 'quick place' });
  $('alignInfo').textContent = 'Quick placed (rough). Use Set A / Set B for an accurate fit.';
}

function nudge(kind) {
  const step = parseFloat($('nudgeStep').value);
  const [axis, sign] = [kind[0], kind[1] === '+' ? 1 : -1];
  if (axis === 'r') modelRoot.rotateY(THREE.MathUtils.degToRad(0.5) * sign);
  else if (axis === 'y') modelRoot.position.y += step * sign;
  else if (axis === 'x') modelRoot.translateX(step * sign);
  else modelRoot.translateZ(step * sign);
  modelRoot.updateMatrixWorld(true); updateCutPlane();
  store.noteNudge(kind, step);
}

// ---------- picking + checks ----------
function act() {
  if (aimTool === 'A' || aimTool === 'B') { setRealPoint(aimTool); aimTool = 'pick'; return; }
  if (aimTool === 'reality') { addRealityIssue(); aimTool = 'pick'; return; }
  pick();
}

function pick() {
  const h = modelHit(currentRay());
  if (!h) { selectEl(null); return toast('No model element under the cross.'); }
  selectEl(h.object.userData._el, h.point);
}

function selectEl(el, point) {
  selected = el; pendingReal = null; pickedStatus = null; lastPickPoint = point ? modelRoot.worldToLocal(point.clone()) : null;
  document.querySelectorAll('.status button').forEach((b) => b.classList.remove('on'));
  $('btnSave').disabled = true;
  if (!el) { $('elInfo').textContent = 'Nothing selected.'; $('checkForm').hidden = true; applyMaterials(); return; }
  const d = el.userData;
  const rows = Object.entries(d).filter(([k]) => !k.startsWith('_'))
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(String(v))}</td></tr>`).join('');
  $('elInfo').innerHTML = `<b>${escapeHtml(d.Name || el.name || 'Element')}</b><table class="ev">${rows}</table>`;
  $('checkForm').hidden = false;
  if (liveDeviationCm != null) $('devCm').value = liveDeviationCm.toFixed(1); else $('devCm').value = '';
  $('note').value = '';
  showTab('check');
  applyMaterials();
}
let lastPickPoint = null;

function saveCheck() {
  if (!pickedStatus || (!selected && !pendingReal)) return;
  const dev = $('devCm').value === '' ? null : parseFloat($('devCm').value);
  const round = (v) => v.toArray().map((x) => +x.toFixed(3));
  if (pendingReal) {
    store.addIssue({ type: 'reality', status: pickedStatus, elementId: '', elementName: 'Real point', category: '', level: '',
      posModel: round(pendingReal), deviationCm: dev, note: $('note').value.trim() });
    toast(`Saved: real point = ${pickedStatus}`);
  } else {
    const d = selected.userData;
    store.addIssue({ type: 'model', status: pickedStatus, elementId: String(d.ElementId ?? selected.uuid),
      elementName: d.Name || selected.name, category: d.Category || '', level: d.Level || '',
      posModel: lastPickPoint ? round(lastPickPoint) : null, deviationCm: dev, note: $('note').value.trim() });
    toast(`Saved: ${d.Name || 'element'} = ${pickedStatus}`);
  }
  selectEl(null); renderIssues(); applyMaterials();
}

function addRealityIssue() {
  const p = realHit(currentRay());
  if (!p) return toast('No real surface under the cross.');
  selectEl(null);
  pendingReal = modelRoot.worldToLocal(p.clone());
  $('elInfo').innerHTML = '<b>Issue at a real point</b> (not linked to a model element)';
  $('checkForm').hidden = false; $('devCm').value = ''; $('note').value = '';
  showTab('check');
}
let pendingReal = null;

function rebuildIssueMarkers() {
  issueMarkers.clear();
  for (const it of store.issues) {
    if (!it.posModel || it.status === 'OK') continue;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12),
      new THREE.MeshBasicMaterial({ color: STATUS_COLORS[it.status], depthTest: false }));
    m.renderOrder = 12; m.position.fromArray(it.posModel); issueMarkers.add(m);
  }
}

// ---------- live readout ----------
let liveDeviationCm = null;
function updateReadout() {
  const ray = currentRay();
  const r = realHit(ray), mh = modelHit(ray);
  if (mode !== 'ar') {
    if (r) { reticle.visible = true; reticle.matrix.makeTranslation(r.x, r.y + 0.002, r.z); } else reticle.visible = false;
  }
  let txt;
  liveDeviationCm = null;
  if (aimTool === 'A' || aimTool === 'B') txt = `Aim at the real point for REF ${aimTool}, then tap`;
  else if (aimTool === 'reality') txt = 'Aim at the real spot, then tap';
  else if (mh && r) {
    const dm = mh.distance, dr = ray.origin.distanceTo(r);
    liveDeviationCm = (dr - dm) * 100;
    const name = mh.object.userData._el.userData.Name || mh.object.userData._cat;
    txt = `${name} · model ${dm.toFixed(2)} m · real ${dr.toFixed(2)} m · Δ ${fmtSigned(liveDeviationCm.toFixed(1))} cm`;
  } else if (mh) txt = `${mh.object.userData._el.userData.Name || mh.object.userData._cat} · no real surface behind`;
  else if (r) txt = `Real surface ${ray.origin.distanceTo(r).toFixed(2)} m · no model element`;
  else txt = mode === 'ar' ? 'Scanning… move the phone slowly' : 'Point at the scene';
  $('readout').textContent = txt;
}

// ---------- AR session ----------
let arSupported = false, controllerReady = false;
(async () => {
  try { arSupported = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch { arSupported = false; }
  $('arSupport').textContent = arSupported ? 'AR is available on this device.'
    : (window.isSecureContext ? 'AR is not available here (needs Chrome on an ARCore Android phone). Desktop preview works.'
      : 'AR needs HTTPS (or localhost). Desktop preview works.');
})();

async function startAR() {
  enterWorkMode('ar');
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'local-floor', 'camera-access'],
      domOverlay: { root: $('overlay') } });
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    const viewerSpace = await session.requestReferenceSpace('viewer');
    hitSource = await session.requestHitTestSource({ space: viewerSpace });
    session.addEventListener('end', () => { capture.stopVideo(); hitSource = null; xrHit = null; reticle.visible = false; leaveWorkMode(); });
    if (!controllerReady) {
      const controller = renderer.xr.getController(0);
      controller.addEventListener('select', act);
      scene.add(controller); controllerReady = true;
    }
    store.log('ar_start');
    if (!session.domOverlayState) toast('This browser has no screen overlay in AR: tap the screen to pick.');
  } catch (e) {
    console.error(e); toast('Could not start AR: ' + e.message); leaveWorkMode();
  }
}

function startDesktop() {
  enterWorkMode('desktop');
  document.body.classList.add('desktop');
  if (!simSite) { simSite = buildSimSite(); scene.add(simSite); }
  simSite.visible = true; $('simToggleWrap').hidden = false;
  if (!controls) { controls = new OrbitControls(camera, renderer.domElement); controls.target.set(5, 1, 1); controls.update(); }
  controls.enabled = true;
  store.log('desktop_start');
  toast('Desktop preview: grey boxes = simulated site (turned 23°, column C2 built 4 cm off, wall W3 6 cm off). Align on REF A (column C1) and REF B (column C4).');
}

function enterWorkMode(m) {
  mode = m; $('start').hidden = true; $('hud').hidden = false; $('panel').hidden = false; $('bar').hidden = false;
  showTab('align'); renderIssues();
}
function leaveWorkMode() {
  capture.stopVideo();
  if (mode === 'desktop') { document.body.classList.remove('desktop'); if (simSite) simSite.visible = false; if (controls) controls.enabled = false; }
  mode = 'none'; $('start').hidden = false; $('hud').hidden = true; $('panel').hidden = true; $('bar').hidden = true;
  markA.visible = markB.visible = false; realA = realB = null; reticle.visible = false;
}

renderer.setAnimationLoop((t, frame) => {
  if (frame && hitSource) {
    const res = frame.getHitTestResults(hitSource);
    if (res.length) {
      const pose = res[0].getPose(renderer.xr.getReferenceSpace());
      reticle.matrix.fromArray(pose.transform.matrix); reticle.visible = true;
      xrHit = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
    } else { reticle.visible = false; xrHit = null; }
  }
  if (mode !== 'none' && model) updateReadout();
  renderer.render(scene, camera);
  capture.afterRender(frame);
  if (capture.recording) $('btnRec').textContent = '■ ' + fmtTime(capture.elapsed());
});

// ---------- UI wiring ----------
function showTab(name) {
  document.querySelectorAll('#tabs button[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== name; });
  $('panel').classList.remove('collapsed');
  if (name === 'evidence') renderEvidence();
}
document.querySelectorAll('#tabs button[data-tab]').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$('btnCollapse').onclick = () => $('panel').classList.toggle('collapsed');
$('btnPanel').onclick = () => $('panel').classList.toggle('collapsed');
$('btnExit').onclick = () => { const s = renderer.xr.getSession(); if (s) s.end(); else leaveWorkMode(); };
// Taps on the UI must not also fire an AR "select"
$('btnPhoto').onclick = () => capture.takePhoto();
$('btnRec').onclick = () => {
  if (capture.recording) { capture.stopVideo(); $('btnRec').textContent = '● Video'; $('btnRec').classList.remove('rec'); }
  else if (capture.startVideo() !== false) { $('btnRec').classList.add('rec'); }
};
function renderCaptures() {
  const box = $('captureList'); if (!box) return;
  box.innerHTML = capture.items.length ? '' : '<p class="small muted">No photos or videos yet. Use 📷 and ● at the top.</p>';
  for (const it of capture.items) {
    const div = document.createElement('div'); div.className = 'item';
    div.innerHTML = `${it.kind === 'video' ? '🎬' : '📷'} ${escapeHtml(it.name)} <span class="tag">${(it.blob.size / 1e6).toFixed(1)} MB</span>
      <div class="acts"><button data-a="save">Save again</button><button data-a="share">Share / save to gallery</button></div>`;
    div.querySelector('[data-a=save]').onclick = () => download(it.blob, it.name);
    div.querySelector('[data-a=share]').onclick = async () => {
      if (renderer.xr.isPresenting) { toast('Leave AR first, then share.'); return; }
      try { if (!(await shareFile(it.blob, it.name))) toast('Sharing files is not supported here. Use Save again.'); }
      catch (e) { if (e.name !== 'AbortError') toast('Share failed: ' + e.message); }
    };
    box.appendChild(div);
  }
}
renderCaptures();
['panel', 'bar', 'start'].forEach((id) => $(id).addEventListener('beforexrselect', (e) => e.preventDefault()));

$('btnSample').onclick = () => loadModel('samples/sample_office_corner.glb', 'sample_office_corner.glb (mock)');
async function openModelFile(f) {
  if (!f) return;
  const buf = await f.arrayBuffer();
  // Decide by content, not by name: a downloaded copy can lose its .glb ending
  const magic = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(4, buf.byteLength)));
  if (magic === 'glTF') return loadModel(buf, f.name);
  if (f.name.toLowerCase().endsWith('.gltf') || new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(64, buf.byteLength))).trim().startsWith('{'))
    return loadModel(new TextDecoder().decode(buf), f.name);
  toast('This file is not a glTF model (.glb or .gltf).');
}
$('fileModel').onchange = (e) => { openModelFile(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', (e) => { if (mode === 'none') e.preventDefault(); });
addEventListener('drop', (e) => { if (mode !== 'none') return; e.preventDefault(); openModelFile(e.dataTransfer.files[0]); });
$('btnAR').onclick = startAR;
$('btnDesktop').onclick = startDesktop;
// In AR the next screen tap sets the point; on desktop the next click on the scene does.
$('btnSetA').onclick = () => (mode === 'ar' ? setRealPoint('A') : (aimTool = 'A', toast('Click the real corner for REF A.')));
$('btnSetB').onclick = () => (mode === 'ar' ? setRealPoint('B') : (aimTool = 'B', toast('Click the real corner for REF B.')));
$('btnQuick').onclick = () => (mode === 'ar' ? quickPlace() : (aimTool = 'quick', toast('Click a floor point.')));
document.querySelectorAll('[data-nudge]').forEach((b) => (b.onclick = () => nudge(b.dataset.nudge)));
$('opacity').oninput = (e) => { opacity = parseFloat(e.target.value); applyMaterials(); };
$('cut').oninput = (e) => { cutHeight = parseFloat(e.target.value); $('cutVal').textContent = cutHeight > 0 ? cutHeight.toFixed(2) + ' m' : 'off'; applyMaterials(); };
$('simToggle').onchange = (e) => { if (simSite) simSite.visible = e.target.checked; };
$('btnPick').onclick = () => (mode === 'ar' ? pick() : toast('Click an element in the scene.'));
$('btnReality').onclick = () => (mode === 'ar' ? addRealityIssue() : (aimTool = 'reality', toast('Click a real surface.')));
document.querySelectorAll('.status button').forEach((b) => (b.onclick = () => {
  pickedStatus = b.dataset.status;
  document.querySelectorAll('.status button').forEach((x) => x.classList.toggle('on', x === b));
  $('btnSave').disabled = false;
}));
$('btnSave').onclick = saveCheck;
$('btnCsv').onclick = () => downloadCsv(store);
$('btnJson').onclick = () => downloadJson(store);
$('btnDocx').onclick = () => downloadDocx(store).catch((e) => toast('Report failed: ' + e.message));
$('btnClear').onclick = () => { if (renderer.xr.isPresenting) return toast('Leave AR first.'); if (confirm('Delete all checks and issues of this session on this device?')) { store.clear(); renderIssues(); applyMaterials(); } };

// Desktop: click (not drag) = act at pointer; hover updates the readout.
let downAt = null;
renderer.domElement.addEventListener('pointermove', (e) => { pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); });
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (mode !== 'desktop' || !downAt) return;
  if (Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (aimTool === 'quick') { aimTool = 'pick'; quickPlace(); return; }
  act();
});
addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});

// ---------- issues + evidence panels ----------
let photoFor = null;
function renderIssues() {
  $('issueCount').textContent = store.issues.length;
  rebuildIssueMarkers();
  const list = $('issueList');
  if (!store.issues.length) { list.innerHTML = '<p class="small muted">No checks yet.</p>'; return; }
  list.innerHTML = '';
  for (const it of [...store.issues].reverse()) {
    const div = document.createElement('div'); div.className = 'item'; div.style.borderLeftColor = STATUS_COLORS[it.status];
    div.innerHTML = `<b>#${it.n} ${escapeHtml(it.elementName)}</b> <span class="tag">${it.status}</span> <span class="tag">${it.type === 'model' ? 'model element' : 'real point'}</span>
      <div class="muted">${escapeHtml(it.category)} ${it.deviationCm != null ? '· Δ ' + fmtSigned(it.deviationCm) + ' cm' : ''} · ${new Date(it.createdAt).toLocaleTimeString()}</div>
      ${it.note ? `<div>${escapeHtml(it.note)}</div>` : ''}${it.photo ? `<img src="${it.photo}" alt="photo">` : ''}
      <div class="acts"><button data-a="photo">${it.photo ? 'Replace photo' : 'Add photo'}</button><button data-a="del">Delete</button></div>`;
    div.querySelector('[data-a=photo]').onclick = () => {
      if (renderer.xr.isPresenting) return toast('Leave AR first, then add the photo.');
      photoFor = it.id; $('photoInput').value = ''; $('photoInput').click();
    };
    div.querySelector('[data-a=del]').onclick = () => { store.removeIssue(it.id); renderIssues(); applyMaterials(); };
    list.appendChild(div);
  }
}
$('photoInput').onchange = async (e) => {
  const f = e.target.files[0]; if (!f || !photoFor) return;
  try { store.setPhoto(photoFor, await shrinkImage(f, 1280)); renderIssues(); }
  catch (err) { toast('Photo not saved: ' + err.message); }
};

function renderEvidence() {
  const ev = store.evidence();
  const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  $('evidence').innerHTML = `<p class="muted">Measured by the app on this device. Use these numbers as measured evidence; label any comparison with the old way as an estimate unless you timed it.</p>
  <table class="ev">
  ${row('Session', escapeHtml(ev.sessionName || '-'))}
  ${row('Model', escapeHtml(ev.modelName || '-'))}
  ${row('Mode', ev.mode)}
  ${row('Time from start to aligned', ev.secondsToAlign != null ? ev.secondsToAlign + ' s' : '-')}
  ${row('Alignment method', ev.alignment ? ev.alignment.method : '-')}
  ${row('A–B distance gap', ev.alignment && ev.alignment.scaleErrorCm != null ? fmtSigned(ev.alignment.scaleErrorCm) + ' cm' : '-')}
  ${row('Fine-tune moves', ev.nudges)}
  ${row('Elements checked', ev.checks)}
  ${row('Issues (not OK)', ev.issuesOpen)}
  ${row('By status', Object.entries(ev.byStatus).map(([k, v]) => `${k} ${v}`).join(', ') || '-')}
  ${row('Median time between checks', ev.medianSecondsBetweenChecks != null ? ev.medianSecondsBetweenChecks + ' s' : '-')}
  ${row('Checking time (first to last)', ev.checkingMinutes != null ? ev.checkingMinutes + ' min' : '-')}
  </table>`;
}

// ---------- helpers ----------
let toastTimer = null;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 4000);
}
function fmtTime(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function fmtSigned(v) { const n = Number(v); return (n > 0 ? '+' : '') + (Number.isInteger(n) ? n : n.toFixed(1)); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function shrinkImage(file, max) {
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => rej(new Error('cannot read image')); img.src = url;
  });
}

// Test hook for automated checks (desktop only)
window.__siteoverlay = { loadModel, startDesktop, setRealPoint, solveAlignment, modelRoot, store, pointer, camera, SIM,
  refs: () => refs, act, selectEl, get liveDeviationCm() { return liveDeviationCm; }, modelToWorld,
  setAim: (t) => (aimTool = t), capture, updateReadout, controls: () => controls, renderIssues, applyMaterials };
