// Photo and video capture of the working view, saved on the device (download), never uploaded.
// AR: Chrome composites the camera feed itself, so the page cannot read it from the screen.
// With the WebXR "camera-access" feature the page gets the camera image as a texture each
// frame; we draw it full screen, draw the model on top into the page's own canvas, and copy
// that canvas. Without camera access the capture shows the model on black.
// Desktop: the canvas already holds the frame.
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAG = 'uniform sampler2D map; uniform float flipY; varying vec2 vUv;\n' +
  'void main(){ vec2 uv = vec2(vUv.x, flipY > 0.5 ? 1.0 - vUv.y : vUv.y); gl_FragColor = vec4(texture2D(map, uv).rgb, 1.0); }';
const MAX_VIDEO_SECONDS = 120;
const VIDEO_MAX_SIDE = 1280;

export class Capture {
  constructor({ renderer, scene, getOverlayText, toast, onSaved, log }) {
    Object.assign(this, { renderer, scene, getOverlayText, toast, onSaved, log });
    this.items = [];            // { name, blob, kind, at }
    this.photoPending = false;
    this.rec = null;            // { recorder, chunks, canvas, ctx, started, timer }
    this.binding = null;
    this.warnedNoCamera = false;
    this.camTex = new THREE.Texture();
    this.camTex.version = 0;    // never uploaded by three; we point it at the XR texture
    this.bgScene = new THREE.Scene();
    this.bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.flip = new URLSearchParams(location.search).has('camflip') ? 1 : 0;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: { map: { value: this.camTex }, flipY: { value: this.flip } } }));
    quad.frustumCulled = false; this.bgScene.add(quad);
    this.capCam = new THREE.PerspectiveCamera();
    this.photoCanvas = document.createElement('canvas');
  }

  get recording() { return !!this.rec; }
  get busy() { return this.photoPending || this.recording; }

  takePhoto() { this.photoPending = true; }

  startVideo() {
    if (this.rec) return;
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      this.toast('This browser cannot record video. Use the phone\'s own screen recorder.'); return false;
    }
    const src = this.renderer.domElement;
    const k = Math.min(1, VIDEO_MAX_SIDE / Math.max(src.width, src.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(src.width * k / 2) * 2; canvas.height = Math.round(src.height * k / 2) * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(30);
    const mimeType = pickMime();
    let recorder;
    try { recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 5e6 } : undefined); }
    catch (e) { this.toast('Video could not start: ' + e.message); return false; }
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const started = performance.now();
    recorder.onstop = () => {
      const type = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunks, { type });
      const secs = Math.round((performance.now() - started) / 1000);
      this.save(blob, `siteoverlay_${stamp()}.${type.includes('mp4') ? 'mp4' : 'webm'}`, 'video');
      this.log && this.log('capture_video', { seconds: secs, bytes: blob.size });
    };
    recorder.start(1000);
    this.rec = { recorder, canvas, ctx, started, timer: setTimeout(() => this.stopVideo(), MAX_VIDEO_SECONDS * 1000) };
    return true;
  }

  stopVideo() {
    if (!this.rec) return;
    clearTimeout(this.rec.timer);
    const r = this.rec; this.rec = null;
    if (r.recorder.state !== 'inactive') r.recorder.stop();
  }

  elapsed() { return this.rec ? Math.floor((performance.now() - this.rec.started) / 1000) : 0; }

  // Call once per frame, after the main render. `xrCamera` is renderer.xr.getCamera() in AR.
  afterRender(frame) {
    if (!this.busy) return;
    const r = this.renderer;
    const inXR = !!(frame && r.xr.isPresenting);
    if (inXR) this.renderXRComposite(frame);
    const src = r.domElement;
    if (this.photoPending) {
      this.photoPending = false;
      const c = this.photoCanvas; c.width = src.width; c.height = src.height;
      const ctx = c.getContext('2d');
      this.paint(ctx, c.width, c.height, src, inXR);
      c.toBlob((blob) => {
        if (!blob) { this.toast('Photo failed.'); return; }
        this.save(blob, `siteoverlay_${stamp()}.jpg`, 'photo');
        this.log && this.log('capture_photo', { bytes: blob.size });
      }, 'image/jpeg', 0.9);
    }
    if (this.rec) this.paint(this.rec.ctx, this.rec.canvas.width, this.rec.canvas.height, src, inXR);
  }

  paint(ctx, w, h, src, inXR) {
    ctx.fillStyle = inXR ? '#000' : '#14212e'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    // Caption: live readout on top, time stamp at the bottom (evidence of when it was taken)
    const s = Math.max(1, w / 600);
    ctx.font = `${Math.round(14 * s)}px system-ui, sans-serif`; ctx.textBaseline = 'top';
    const top = (this.getOverlayText && this.getOverlayText()) || '';
    if (top) label(ctx, top, w / 2, 12 * s, s, 'center');
    label(ctx, `SiteOverlay AR (prototype) · ${new Date().toLocaleString()}`, 10 * s, h - 30 * s, s, 'left');
  }

  renderXRComposite(frame) {
    const r = this.renderer;
    const session = r.xr.getSession();
    const refSpace = r.xr.getReferenceSpace();
    const pose = refSpace && frame.getViewerPose(refSpace);
    if (!pose || !pose.views.length) return;
    const view = pose.views[0];
    let camGl = null;
    try {
      if (view.camera) {
        if (!this.binding) this.binding = r.xr.getBinding() || new XRWebGLBinding(session, r.getContext());
        camGl = this.binding.getCameraImage(view.camera);
      }
    } catch (e) { console.warn('camera image', e); camGl = null; }
    if (!camGl && !this.warnedNoCamera) {
      this.warnedNoCamera = true;
      this.toast('This phone did not share the camera image, so captures show the model only. Android\'s own screen recorder records everything.');
    }
    // Same view as the AR camera
    const xc = r.xr.getCamera().cameras[0] || r.xr.getCamera();
    xc.matrixWorld.decompose(this.capCam.position, this.capCam.quaternion, this.capCam.scale);
    this.capCam.updateMatrixWorld(true);
    this.capCam.projectionMatrix.copy(xc.projectionMatrix);
    this.capCam.projectionMatrixInverse.copy(xc.projectionMatrixInverse);

    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    r.xr.enabled = false;
    try {
      r.setRenderTarget(null);           // the page's own canvas (not shown during AR)
      r.setClearColor(0x000000, 1); r.clear();
      if (camGl) {
        r.properties.get(this.camTex).__webglTexture = camGl;
        r.properties.get(this.camTex).__webglInit = true;
        r.autoClear = false; r.render(this.bgScene, this.bgCam);
      }
      r.autoClear = false; r.render(this.scene, this.capCam);
    } finally {
      r.autoClear = prevAutoClear; r.setClearColor(0x000000, 0);
      r.xr.enabled = true; r.setRenderTarget(prevTarget);
    }
  }

  save(blob, name, kind) {
    this.items.unshift({ name, blob, kind, at: new Date() });
    if (this.items.length > 10) this.items.length = 10;   // keep memory in check
    download(blob, name);
    this.toast(kind === 'video' ? 'Video saved to Downloads: ' + name : 'Photo saved to Downloads: ' + name);
    this.onSaved && this.onSaved();
  }
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function shareFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
  return false;
}

function pickMime() {
  const list = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return list.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
}
function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
function label(ctx, text, x, y, s, align) {
  ctx.textAlign = align;
  const w = ctx.measureText(text).width, pad = 6 * s, hgt = 20 * s;
  const x0 = align === 'center' ? x - w / 2 - pad : x - pad;
  ctx.fillStyle = 'rgba(11,21,32,0.75)'; ctx.fillRect(x0, y - 3 * s, w + pad * 2, hgt);
  ctx.fillStyle = '#fff'; ctx.fillText(text, x, y);
}
