/* Live AR on phones: "In jouw kamer" opens the camera.
   Android (Chrome + ARCore): WebXR immersive-ar. The phone tracks the room; hit tests find the floor
   and the walls. The piece lands on the floor in front of you, upright, facing you; drag it to move
   it over the real floor, drag beside it to turn it, twist with two fingers to turn it too, and it
   snaps flush against a wall when you push it there. Size, furniture and fabric are on screen.
   iPhone (Safari has no WebXR AR): the current piece in the current fabric is exported to USDZ on the
   device and opened in Apple's AR Quick Look, which does the floor detection, moving, turning and
   scaling with your fingers. */
import {
  Group, Mesh, RingGeometry, CircleGeometry, MeshBasicMaterial, ShadowMaterial, PlaneGeometry, Vector3, Vector2,
  Quaternion, Matrix4, Box3, Raycaster, Plane, MathUtils, MeshStandardMaterial, PerspectiveCamera
} from 'three';
import { XREstimatedLight } from 'three/examples/jsm/webxr/XREstimatedLight.js';

export async function arSupport() {
  const r = { webxr: false, quicklook: false };
  try { r.webxr = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch (e) { /* no */ }
  try { const a = document.createElement('a'); r.quicklook = !!(a.relList && a.relList.supports && a.relList.supports('ar')); } catch (e) { /* no */ }
  return r;
}

/* ctx: { renderer, scene, stage, key, U, getModel, studioEnv, onEnter, onExit, frame, ui } */
export function createAR(ctx) {
  const { renderer, scene, stage, key, U } = ctx;
  const ui = ctx.ui;                 // { root, hint, size, msg(k) }
  const arCam = new PerspectiveCamera(60, 1, 0.02, 40);
  const ray = new Raycaster();
  const up = new Vector3(0, 1, 0);

  // reticle: where the piece will land
  const reticle = new Group();
  const ring = new Mesh(new RingGeometry(0.16, 0.19, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }));
  const dot = new Mesh(new CircleGeometry(0.03, 24).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }));
  reticle.add(ring, dot); reticle.visible = false; reticle.renderOrder = 10;
  // shadow on the real floor
  const catcher = new Mesh(new PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new ShadowMaterial({ opacity: 0.38, transparent: true, depthWrite: false }));
  catcher.receiveShadow = true; catcher.position.y = 0.002; catcher.renderOrder = 1;

  let session = null, refSpace = null, hitSource = null, xrLight = null;
  let placed = false, floorY = 0, stable = 0, lastFloor = null, centreWall = null, scale = 1;
  const walls = [];                  // { p: Vector3, n: Vector3 } vertical surfaces seen so far
  const saved = {};

  // light from the room itself, where the phone supports it (listens for every AR session)
  try {
    xrLight = new XREstimatedLight(renderer);
    xrLight.addEventListener('estimationstart', () => {
      if (!session) return;
      scene.add(xrLight); if (xrLight.environment) scene.environment = xrLight.environment;
      key.intensity = 0.7;                                     // the room's own light does most of the work; the key keeps the shadow
    });
    xrLight.addEventListener('estimationend', () => { scene.remove(xrLight); if (session) { scene.environment = saved.env; key.intensity = 1.1; } });
  } catch (e) { xrLight = null; }

  function hint(k) { if (ui.hint) ui.hint.textContent = ui.msg(k); }
  function showSize() { if (ui.size) ui.size.textContent = Math.round(scale * 100) + '%'; }

  async function start() {
    // must be the first thing in the click: the browser only opens AR from a user gesture
    const s = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay', 'light-estimation', 'plane-detection', 'local-floor'],
      domOverlay: { root: ui.root }
    });
    session = s;
    ui.root.hidden = false; document.documentElement.classList.add('is-ar');
    ctx.onEnter();
    Object.assign(saved, { env: scene.environment, envI: scene.environmentIntensity, envRot: scene.environmentRotation.y, keyPos: key.position.clone(), keyI: key.intensity, bg: scene.background });
    scene.background = null;
    scene.environmentRotation.set(0, 0, 0);
    scene.add(reticle); stage.add(catcher); scene.add(key.target);
    stage.visible = false; placed = false; stable = 0; walls.length = 0; scale = 1; showSize();
    stage.scale.setScalar(1);
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(s);
    refSpace = renderer.xr.getReferenceSpace();
    const viewer = await s.requestReferenceSpace('viewer');
    hitSource = await s.requestHitTestSource({ space: viewer });
    scene.environmentIntensity = 0.9;
    key.intensity = 1.1;
    hint('scan');
    s.addEventListener('end', end);
    renderer.setAnimationLoop(onFrame);
  }

  function end() {
    renderer.setAnimationLoop(null);
    renderer.xr.enabled = false;
    if (hitSource) { try { hitSource.cancel(); } catch (e) { /* gone */ } }
    hitSource = null; session = null;
    if (xrLight) scene.remove(xrLight);
    scene.remove(reticle); stage.remove(catcher);
    stage.position.set(0, 0, 0); stage.rotation.set(0, 0, 0); stage.scale.setScalar(1); stage.visible = true;
    U.uStageInv.value.identity();
    scene.environment = saved.env; scene.environmentIntensity = saved.envI; scene.environmentRotation.set(0, saved.envRot, 0);
    key.position.copy(saved.keyPos); key.intensity = saved.keyI; key.target.position.set(0, 0, 0); scene.background = saved.bg;
    ui.root.hidden = true; document.documentElement.classList.remove('is-ar');
    ctx.onExit();
  }

  function camPos() { return new Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld); }
  function viewCam() { return arCam; }                // three keeps this camera in step with the phone

  function poseOf(hit) {
    const p = hit.getPose(refSpace); if (!p) return null;
    const t = p.transform, o = t.orientation;
    const q = new Quaternion(o.x, o.y, o.z, o.w);
    return { p: new Vector3(t.position.x, t.position.y, t.position.z), n: up.clone().applyQuaternion(q) };
  }

  function onFrame(time, frame) {
    if (frame && hitSource) {
      const hits = frame.getHitTestResults(hitSource);
      const cp = camPos();
      let floor = null; centreWall = null;
      for (const h of hits) {
        const r = poseOf(h); if (!r) continue;
        if (!floor && r.n.y > 0.85 && cp.y - r.p.y > 0.4) floor = r;                    // floor: facing up, well below the phone
        else if (!centreWall && Math.abs(r.n.y) < 0.3) centreWall = r;                    // wall: upright surface
      }
      if (centreWall) rememberWall(centreWall);
      readPlanes(frame);
      if (!placed) {
        reticle.visible = !!floor;
        if (floor) {
          reticle.position.copy(floor.p);
          const d = Math.hypot(floor.p.x - cp.x, floor.p.z - cp.z);
          stable = (lastFloor && floor.p.distanceTo(lastFloor) < 0.08 && d > 0.7 && d < 5) ? stable + 1 : 0;
          lastFloor = floor.p.clone();
          if (stable > 24) place(floor.p);                                                // the floor is found: put the piece down
          else hint('scan');
        } else stable = 0;
      } else if (floor && floor.p.y < floorY - 0.03 && Math.abs(floor.p.y - floorY) < 0.25) {
        floorY = floor.p.y; stage.position.y = floorY;                                       // a lower floor reading: settle onto it
      }
    }
    U.uStageInv.value.copy(stage.matrixWorld).invert();
    if (placed) {
      // key light from above, a little in front, following the piece; shadows land on the real floor
      key.target.position.copy(stage.position);
      key.position.copy(stage.position).add(new Vector3(-1.2, 4.5, 1.6));
    }
    ctx.frame(time);
    renderer.render(scene, arCam);
  }

  function place(p) {
    const cp = camPos();
    floorY = p.y;
    stage.position.set(p.x, floorY, p.z);
    stage.rotation.set(0, Math.atan2(cp.x - p.x, cp.z - p.z), 0);       // upright, front towards you
    placed = true; stage.visible = true; reticle.visible = false;
    snapToWall(true);
    stage.updateMatrixWorld(true);
    hint('placed');
    if (navigator.vibrate) navigator.vibrate(12);
  }

  /* walls: from hit tests in the middle of the screen and, where the phone offers it, detected planes */
  function rememberWall(w) {
    const n = new Vector3(w.n.x, 0, w.n.z).normalize();
    const cp = camPos();
    if (n.dot(new Vector3(cp.x - w.p.x, 0, cp.z - w.p.z)) < 0) n.negate();                // point into the room
    for (const o of walls) if (o.n.dot(n) > 0.96 && Math.abs(new Vector3().subVectors(w.p, o.p).dot(n)) < 0.1) { o.p.lerp(w.p, 0.1); return; }
    walls.push({ p: w.p.clone(), n });
    if (walls.length > 12) walls.shift();
  }
  function readPlanes(frame) {
    if (!frame.detectedPlanes) return;
    frame.detectedPlanes.forEach((pl) => {
      if (pl.orientation !== 'vertical') return;
      const pose = frame.getPose(pl.planeSpace, refSpace); if (!pose) return;
      const o = pose.transform.orientation;
      rememberWall({ p: new Vector3(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z), n: up.clone().applyQuaternion(new Quaternion(o.x, o.y, o.z, o.w)) });
    });
  }
  // back of the piece against a wall when it is close and roughly parallel to it
  function snapToWall(gentle) {
    const m = ctx.getModel(); if (!m) return false;
    const back = -m.box.min.z * scale, front = new Vector3(0, 0, 1).applyAxisAngle(up, stage.rotation.y);
    let best = null;
    for (const w of walls) {
      const dist = new Vector3().subVectors(stage.position, w.p).dot(w.n) - back;        // gap between the back and the wall
      const ang = front.angleTo(w.n);
      if (Math.abs(dist) < (gentle ? 0.45 : 0.3) && ang < (gentle ? 0.6 : 0.4) && (!best || Math.abs(dist) < Math.abs(best.dist))) best = { w, dist };
    }
    if (!best) return false;
    stage.rotation.y = Math.atan2(best.w.n.x, best.w.n.z);
    stage.position.addScaledVector(best.w.n, -best.dist + 0.01);
    stage.position.y = floorY;
    return true;
  }

  /* touch: direct, like the studio */
  const pts = new Map();
  let grab = null, spin = null, twist = null, moved = 0, snapped = false;
  function ndc(t) { return new Vector2((t.clientX / window.innerWidth) * 2 - 1, -(t.clientY / window.innerHeight) * 2 + 1); }
  function floorAt(t) {
    ray.setFromCamera(ndc(t), viewCam());
    return ray.ray.intersectPlane(new Plane(up, -floorY), new Vector3());
  }
  function onPiece(t) {
    const m = ctx.getModel(); if (!m || !placed) return false;
    ray.setFromCamera(ndc(t), viewCam());
    // anywhere within the piece's outline counts (thin chair legs are hard to hit with a finger)
    return !!ray.ray.intersectBox(new Box3().setFromObject(m.obj).expandByScalar(0.06), new Vector3());
  }
  const surface = ui.root.querySelector('.ar__touch');
  surface.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0;
    try { surface.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      twist = { a0: Math.atan2(b.y - a.y, b.x - a.x), y0: stage.rotation.y }; grab = null; spin = null;
    } else if (pts.size === 1) {
      grab = null; spin = null;
      if (onPiece(e)) { const h = floorAt(e); if (h) grab = { dx: stage.position.x - h.x, dz: stage.position.z - h.z }; }
      else spin = true;
    }
  });
  surface.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x; moved += Math.abs(dx) + Math.abs(e.clientY - p.y);
    p.x = e.clientX; p.y = e.clientY;
    if (twist && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      stage.rotation.y = twist.y0 - (Math.atan2(b.y - a.y, b.x - a.x) - twist.a0);
    } else if (grab) {
      const h = floorAt(e);
      if (h) {
        stage.position.set(h.x + grab.dx, floorY, h.z + grab.dz);
        const s = snapToWall(false);
        if (s && !snapped && navigator.vibrate) navigator.vibrate(8);
        snapped = s;
      }
    } else if (spin && moved > 4) {
      stage.rotation.y += dx * 4 / window.innerWidth;
    }
  });
  const release = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (spin && moved < 8) {                                         // a tap: place it there (or put it down)
      if (!placed && reticle.visible) place(reticle.position.clone());
      else if (placed) { const h = floorAt(e); if (h) { stage.position.set(h.x, floorY, h.z); snapToWall(false); } }
    }
    if (pts.size < 2) twist = null;
    if (pts.size === 0) { grab = null; spin = null; }
  };
  surface.addEventListener('pointerup', release);
  surface.addEventListener('pointercancel', release);
  // taps on the on-screen controls are not AR "select" events
  ui.root.addEventListener('beforexrselect', (e) => e.preventDefault());

  ui.root.querySelectorAll('[data-ar-size]').forEach((b) => b.addEventListener('click', () => {
    scale = MathUtils.clamp(+(scale * (+b.dataset.arSize > 0 ? 1.05 : 1 / 1.05)).toFixed(3), 0.5, 2);
    if (Math.abs(scale - 1) < 0.02) scale = 1;
    stage.scale.setScalar(scale); showSize();
  }));
  ui.root.querySelectorAll('[data-ar-true]').forEach((b) => b.addEventListener('click', () => { scale = 1; stage.scale.setScalar(1); showSize(); }));
  ui.root.querySelectorAll('[data-ar-replace]').forEach((b) => b.addEventListener('click', () => { placed = false; stable = 0; stage.visible = false; hint('scan'); }));
  ui.root.querySelectorAll('[data-ar-close]').forEach((b) => b.addEventListener('click', () => { if (session) session.end(); }));

  /* a model was swapped while in AR: keep it on the floor where the last one stood */
  function modelChanged() { if (session && placed) { stage.position.y = floorY; snapToWall(true); } }

  /* ---------- iPhone: AR Quick Look with a USDZ made on the device ---------- */
  async function quickLook(fabric) {
    const m = ctx.getModel(); if (!m) return;
    const { USDZExporter } = await import('three/examples/jsm/exporters/USDZExporter.js');
    const root = new Group();
    const clone = m.obj.clone(true);
    clone.visible = true;
    clone.traverse((o) => {
      if (!o.isMesh) return;
      if (ctx.mats.includes(o.material)) {
        // the fabric, as a plain PBR material the AR viewer understands (tile size in the texture repeat)
        const tex = (t) => { const c = t.clone(); c.repeat.set(1 / fabric.def.size[0], 1 / fabric.def.size[1]); c.channel = 1; c.needsUpdate = true; return c; };
        o.material = new MeshStandardMaterial({ map: tex(fabric.map), normalMap: tex(fabric.nrm), roughness: 0.9, metalness: 0, aoMap: o.material.aoMap || null });
      }
    });
    root.add(clone);
    const bytes = await new USDZExporter().parseAsync(root, { quickLookCompatible: true, maxTextureSize: 1024, ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } } });
    const url = URL.createObjectURL(new Blob([bytes], { type: 'model/vnd.usdz+zip' }));
    const a = document.createElement('a');
    a.rel = 'ar'; a.href = url + '#allowsContentScaling=1';
    a.appendChild(document.createElement('img'));
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return bytes.byteLength;
  }

  return { start, quickLook, modelChanged, get active() { return !!session; }, _onPiece: (x, y) => onPiece({ clientX: x, clientY: y }) };
}
