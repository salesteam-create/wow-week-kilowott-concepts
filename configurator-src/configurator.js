/* WOW Week · 3D fabric configurator
   Pick a piece of furniture and one of the DSCO fabrics and see it upholstered in real time.
   Three.js scene: physically based velvet (sheen), per-fabric weave relief, baked ambient
   occlusion, soft contact shadows and a studio environment. Switching fabric sweeps the new
   cloth across the sofa. Bundled with esbuild into assets/js/configurator.min.js. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, OrthographicCamera, Group, Mesh, PlaneGeometry,
  MeshPhysicalMaterial, MeshBasicMaterial, MeshDepthMaterial, ShaderMaterial, DirectionalLight,
  PMREMGenerator, TextureLoader, SRGBColorSpace, NoColorSpace, RepeatWrapping, LinearMipmapLinearFilter,
  NeutralToneMapping, PCFShadowMap, ShaderChunk, Color, Vector2, Vector3, Box3, Raycaster, WebGLRenderTarget, MathUtils, Spherical
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';

const BASE = (document.querySelector('[data-config]') || {}).dataset?.base || 'assets/';
/* Furniture. Each model is prepared by tools/prep-model.mjs: upholstery uses a material named "fabric"
   and a second UV set (uv1) laid out in metres, pattern upright on every panel.
   detail: strength of the model's own normal map (seams, buttons, creases) on top of the fabric. */
const MODELS = {
  curved:   { file: 'models/curved-sofa.glb', detail: 0,   zoom: 1.05 },
  sofa:     { file: 'models/sofa.glb',        detail: 0.9, zoom: 1.0 },
  armchair: { file: 'models/armchair.glb',    detail: 0.9, zoom: 0.85 },
  chair:    { file: 'models/chair.glb',       detail: 0.9, zoom: 0.75 }
};

/* Fabric library. size: real-world size of one texture tile (m); look: how the cloth handles light. */
const LOOK = {
  velvet:   { roughness: 0.9,  sheen: 0.75, sheenRoughness: 0.62, sheenLift: 0.3, normal: 0.7,  spec: 0.08 },
  print:    { roughness: 0.92, sheen: 0.3, sheenRoughness: 0.65, sheenLift: 0.25, normal: 0.8,  spec: 0.08 },
  woven:    { roughness: 0.94, sheen: 0.4, sheenRoughness: 0.6, sheenLift: 0.25, normal: 1.0,  spec: 0.08 },
  corduroy: { roughness: 0.9,  sheen: 0.8, sheenRoughness: 0.5, sheenLift: 0.3, normal: 1.0,  spec: 0.08 }
};
const FABRICS = {
  cycas:  { size: [0.3745, 0.4883], avg: [0.367, 0.376, 0.221], kind: 'velvet' },
  flora:  { size: [0.366, 0.576],   avg: [0.563, 0.477, 0.399], kind: 'velvet' },
  spice:  { size: [0.345, 0.3843],  avg: [0.769, 0.521, 0.284], kind: 'print' },
  orient: { size: [0.264, 0.432],   avg: [0.472, 0.352, 0.172], kind: 'velvet' },
  raku:   { size: [0.3771, 0.5857], avg: [0.338, 0.333, 0.238], kind: 'velvet' },
  mira:   { size: [0.2173, 0.1962], avg: [0.615, 0.526, 0.368], kind: 'woven' },
  maroc:  { size: [0.36, 0.4753],   avg: [0.598, 0.413, 0.379], kind: 'velvet' },
  terra:  { size: [0.12, 0.12],     avg: [0.69, 0.392, 0.271],  kind: 'corduroy' },
  carres: { size: [0.232, 0.3843],  avg: [0.462, 0.423, 0.379], kind: 'woven' }
};

const root = document.querySelector('[data-config]');
if (root) init(root);

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2')); } catch (e) { return false; }
}

function init(root) {
  const view = root.querySelector('.config__view');
  const canvas = root.querySelector('.config__canvas');
  const rail = root.querySelector('.config__fabrics');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const buttons = Array.from(rail.querySelectorAll('[data-fabric]'));
  const nameEl = root.querySelector('[data-current-name]');
  const subEl = root.querySelector('[data-current-sub]');

  function markActive(id) {
    buttons.forEach((b) => {
      const on = b.dataset.fabric === id;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      if (on) {
        nameEl.textContent = b.querySelector('b').textContent;
        subEl.textContent = b.querySelector('small').textContent;
      }
    });
  }

  if (!webglOK()) { root.classList.add('is-static'); return; }

  let started = false;
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting) && !started) { started = true; io.disconnect(); start(); }
  }, { rootMargin: '150% 0px' });
  io.observe(root);

  // a click on a card in the fabric deck above picks that fabric and brings you here
  document.querySelectorAll('.deck .swatch').forEach((card, i) => {
    const id = buttons[i] && buttons[i].dataset.fabric;
    if (!id) return;
    card.style.cursor = 'pointer';
    card.addEventListener('click', () => {
      pending = id; markActive(id);
      if (api) api.select(id);
      const L = window.WOW_LENIS;
      if (L) L.scrollTo(root, { offset: -40, duration: 1.6 }); else root.scrollIntoView({ behavior: 'smooth' });
    });
  });

  let api = null, pending = root.dataset.default || 'orient';
  markActive(pending);

  const modelBtns = Array.from(root.querySelectorAll('[data-model]'));
  let pendingModel = (modelBtns.find((b) => b.getAttribute('aria-checked') === 'true') || modelBtns[0] || { dataset: { model: 'curved' } }).dataset.model;
  function markModel(id) {
    modelBtns.forEach((b) => { const on = b.dataset.model === id; b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
  }
  markModel(pendingModel);
  modelBtns.forEach((b, i) => {
    b.addEventListener('click', () => { pendingModel = b.dataset.model; markModel(pendingModel); if (api) api.setModel(pendingModel); });
    b.addEventListener('keydown', (e) => {
      const d = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const nb = modelBtns[(i + d + modelBtns.length) % modelBtns.length];
      nb.focus(); nb.click();
    });
  });

  buttons.forEach((b, i) => {
    b.addEventListener('click', () => { pending = b.dataset.fabric; markActive(pending); if (api) api.select(pending); });
    b.addEventListener('keydown', (e) => {
      const d = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const nb = buttons[(i + d + buttons.length) % buttons.length];
      nb.focus(); nb.click();
    });
  });

  function start() {
    buildScene({ root, view, canvas, reduce, firstModel: pendingModel }).then((a) => {
      api = a;
      if (pending) api.select(pending, true);
      if (pendingModel) api.setModel(pendingModel);
    }).catch((err) => { console.error(err); root.classList.add('is-static'); });
  }
}

async function buildScene({ root, view, canvas, reduce, firstModel }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
  scene.environmentIntensity = 0.72;
  scene.environmentRotation.y = -0.6;

  // key light from the front left (velvet sheen comes alive with a directional light), soft rim from behind
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const key = new DirectionalLight(0xfff4e8, 2.3); key.position.set(-2.2, 3.4, 2.8); scene.add(key);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.radius = 4;
  const rim = new DirectionalLight(0xe8f0ff, 0.9); rim.position.set(2.5, 2.2, -3.0); scene.add(rim);

  const camera = new PerspectiveCamera(28, 1, 0.05, 50);
  const target = new Vector3(0, 0.36, 0);

  /* ---------- fabrics ---------- */
  const loader = new TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const cache = {};
  function loadTex(url, color) {
    return new Promise((res, rej) => loader.load(url, (t) => {
      t.wrapS = t.wrapT = RepeatWrapping;
      t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
      t.flipY = false;
      t.channel = 1;                       // fabric layout UVs (metres)
      t.anisotropy = Math.min(8, maxAniso);
      t.minFilter = LinearMipmapLinearFilter;
      renderer.initTexture(t);
      res(t);
    }, undefined, rej));
  }
  function getFabric(id) {
    if (!cache[id]) cache[id] = Promise.all([loadTex(BASE + 'fabrics/' + id + '.webp', true), loadTex(BASE + 'fabrics/' + id + '_n.webp', false)])
      .then(([map, nrm]) => ({ id, map, nrm, def: FABRICS[id], look: LOOK[FABRICS[id].kind] }));
    return cache[id];
  }

  // uniforms shared by the fabric material of every model
  const U = {
    mapB: { value: null }, nrmB: { value: null },
    repA: { value: new Vector2(1, 1) }, repB: { value: new Vector2(1, 1) },
    nsA: { value: 1 }, nsB: { value: 1 },
    uWipe: { value: -1 },
    uX: { value: new Vector2(-1.2, 1.2) }
  };
  const mats = [];   // every fabric material; the look is applied to all of them

  function makeFabricMaterial(ao, detailTex, detail, origTex) {
    const mat = new MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.85, metalness: 0,
      sheen: 1, sheenRoughness: 0.4, sheenColor: new Color(1, 1, 1),
      specularIntensity: 0.25, aoMap: ao || null, aoMapIntensity: 1.0, envMapIntensity: 1.0
    });
    mat.normalScale.set(1, -1); // glTF tangent space
    // origTex (only on models where wood and upholstery share triangles): original colour, alpha 1 = upholstery
    const own = { detailN: { value: detailTex || null }, uDetail: { value: detailTex ? detail : 0 }, origTex: { value: origTex || null }, uOrig: { value: origTex ? 1 : 0 } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, own);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec2 vUv0;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvUv0 = uv;');
      const pre = `
        varying vec3 vWPos; varying vec2 vUv0;
        uniform sampler2D mapB; uniform sampler2D nrmB; uniform sampler2D detailN; uniform float uDetail;
        uniform sampler2D origTex; uniform float uOrig;
        uniform vec2 repA; uniform vec2 repB; uniform float nsA; uniform float nsB;
        uniform float uWipe; uniform vec2 uX;
        float hash21(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
        float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y); }
        float wipeMask() {
          float x = (vWPos.x - uX.x) / (uX.y - uX.x);
          float n = vnoise(vWPos.yz * 9.0 + vWPos.x * 3.0) * 0.5 + vnoise(vWPos.xy * 23.0) * 0.25;
          return 1.0 - smoothstep(uWipe - 0.06, uWipe + 0.06, x + (n - 0.375) * 0.16 - (vWPos.y - 0.4) * 0.12);
        }`;
      // velvet sheen follows the cushion's form (including the model's own seams and creases), not every fibre
      const sheenPars = ShaderChunk.lights_physical_pars_fragment
        .replace('BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal,', 'BRDF_Sheen( directLight.direction, geometryViewDir, sheenN,')
        .replace('float sheenAlbedoV = IBLSheenBRDF( geometryNormal,', 'float sheenAlbedoV = IBLSheenBRDF( sheenN,')
        .replace('IBLSheenBRDF( geometryNormal, directLight.direction,', 'IBLSheenBRDF( sheenN, directLight.direction,')
        .replace('float sheenAlbedo = IBLSheenBRDF( geometryNormal,', 'float sheenAlbedo = IBLSheenBRDF( sheenN,');
      if ((sheenPars.match(/sheenN/g) || []).length < 4) console.warn('configurator: sheen patch incomplete');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvec3 sheenN;\n' + pre)
        .replace('#include <lights_physical_pars_fragment>', sheenPars)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 formN = nonPerturbedNormal;
          if (uDetail > 0.0) {
            mat3 tbn0 = getTangentFrame( - vViewPosition, nonPerturbedNormal, vUv0 );
            vec3 dN = texture2D(detailN, vUv0).xyz * 2.0 - 1.0;
            dN.xy *= vec2(uDetail, -uDetail);
            vec3 dW = normalize(tbn0 * dN) - nonPerturbedNormal;
            formN = normalize(nonPerturbedNormal + dW);
            normal = normalize(normal + dW);
          }
          sheenN = normalize(mix(formN, normal, 0.12));`)
        .replace('#include <map_fragment>', `
          float wB = wipeMask();
          float fabMask = 1.0;
          #ifdef USE_MAP
          vec4 cA = texture2D(map, vMapUv * repA);
          vec4 cB = texture2D(mapB, vMapUv * repB);
          vec4 fabC = mix(cA, cB, wB);
          if (uOrig > 0.5) { vec4 o = texture2D(origTex, vUv0); fabMask = smoothstep(0.35, 0.65, o.a); fabC = mix(vec4(o.rgb, 1.0), fabC, fabMask); }
          diffuseColor *= fabC;
          #endif`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.42, roughnessFactor, fabMask);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_SHEEN\nmaterial.sheenColor *= fabMask;\n#endif')
        .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `
          vec3 nA = texture2D(normalMap, vNormalMapUv * repA).xyz * 2.0 - 1.0; nA.xy *= nsA;
          vec3 nB = texture2D(nrmB, vNormalMapUv * repB).xyz * 2.0 - 1.0; nB.xy *= nsB;
          vec3 mapN = mix(nA, nB, wB); mapN.xy *= fabMask; mapN = normalize(mapN);`);
      if (sh.fragmentShader.indexOf('wipeMask()') < 0) console.warn('configurator: shader patch not applied');
    };
    mats.push(mat);
    if (cur) applyTo(mat, cur);
    return mat;
  }

  /* ---------- furniture models (loaded on demand, kept once loaded) ---------- */
  const gltfLoader = new GLTFLoader();
  const models = {};
  function loadModel(id) {
    if (models[id]) return models[id];
    const def = MODELS[id];
    models[id] = gltfLoader.loadAsync(BASE + def.file).then((gltf) => {
      const obj = gltf.scene;
      let box = new Box3().setFromObject(obj);
      const c = box.getCenter(new Vector3());
      obj.position.x -= c.x; obj.position.z -= c.z; obj.position.y -= box.min.y;
      obj.updateMatrixWorld(true);
      box = new Box3().setFromObject(obj);
      const fabric = [];
      obj.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        if (o.material.name === 'fabric') {
          const old = o.material;
          o.material = makeFabricMaterial(old.aoMap, old.normalMap, def.detail, old.map);
          o.material.side = old.side;
          fabric.push(o);
        }
      });
      scene.add(obj);
      const shadow = buildContactShadow(renderer, scene, obj, box);
      obj.visible = false; shadow.visible = false;
      const size = box.getSize(new Vector3());
      return { id, def, obj, box, size, fabric, shadow };
    });
    return models[id];
  }

  let model = null;   // the model on show
  function showModel(m) {
    if (model) { model.obj.visible = false; model.shadow.visible = false; }
    model = m;
    m.obj.visible = true; m.shadow.visible = true;
    U.uX.value.set(m.box.min.x - 0.1, m.box.max.x + 0.1);
    const half = Math.max(m.size.x, m.size.z) / 2 + 0.3;
    Object.assign(key.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: 9 });
    key.shadow.camera.updateProjectionMatrix();
    HOME.ty = m.size.y * 0.45; HOME.tx = 0; HOME.tz = 0;
    zoomed = false; root.classList.remove('is-zoomed');
    goal.tx = 0; goal.ty = HOME.ty; goal.tz = 0;
    HOME.r = fitRadius(); goal.r = HOME.r;
  }

  let modelWant = null;
  async function setModel(id) {
    modelWant = id;
    root.classList.add('is-loading-model');
    const m = await loadModel(id);
    if (modelWant !== id) return;
    root.classList.remove('is-loading-model');
    if (model === m) return;
    if (!model || reduce) { showModel(m); snapCamera(); loop(); return; }
    // quick fade between pieces of furniture
    view.classList.add('is-swapping');
    await new Promise((r) => setTimeout(r, 260));
    if (modelWant !== id) return;
    showModel(m); snapCamera();
    requestAnimationFrame(() => view.classList.remove('is-swapping'));
    loop();
  }
  function preloadModels() {
    const ids = Object.keys(MODELS); let i = 0;
    const step = () => { if (i < ids.length) loadModel(ids[i++]).then(() => setTimeout(step, 200), () => setTimeout(step, 200)); };
    (window.requestIdleCallback || setTimeout)(step);
  }

  /* ---------- camera controls: drag to turn, click the fabric to look closer ---------- */
  const sph = new Spherical(4.6, MathUtils.degToRad(74), MathUtils.degToRad(-28));
  const goal = { r: sph.radius, phi: sph.phi, theta: sph.theta, tx: target.x, ty: target.y, tz: target.z };
  const HOME = { ...goal };
  let vel = 0, dragging = false, moved = 0, last = null, lastInteract = performance.now(), zoomed = false;

  function fitRadius() {
    // keep the whole piece in frame whatever the canvas proportions
    if (!model) return 4.6;
    const aspect = camera.aspect, vfov = MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const span = Math.max(model.size.x, model.size.z * 0.9);
    const needW = (span * 1.12) / 2 / Math.tan(hfov / 2) + model.size.z * 0.5;
    const needH = (model.size.y * 1.45) / 2 / Math.tan(vfov / 2) + model.size.z * 0.5;
    return Math.max(needW, needH, 1.8);
  }
  function snapCamera() {
    goal.theta = sph.theta = HOME.theta; goal.phi = sph.phi = HOME.phi; sph.radius = goal.r;
    target.set(goal.tx, goal.ty, goal.tz); vel = 0;
  }

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true; moved = 0; last = { x: e.clientX, y: e.clientY }; vel = 0;
    if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
    view.classList.add('is-grabbing');
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY };
    moved += Math.abs(dx) + Math.abs(dy);
    const k = 2.2 / Math.max(320, view.clientWidth);
    goal.theta -= dx * k; vel = -dx * k;
    if (e.pointerType === 'mouse') goal.phi = MathUtils.clamp(goal.phi - dy * k, MathUtils.degToRad(50), MathUtils.degToRad(88));
    lastInteract = performance.now();
    hideHint();
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false; view.classList.remove('is-grabbing');
    if (moved < 6) clickAt(e);
    lastInteract = performance.now();
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', () => { dragging = false; view.classList.remove('is-grabbing'); });

  const ray = new Raycaster();
  function clickAt(e) {
    if (!model) return;
    const r = canvas.getBoundingClientRect();
    const p = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    const hit = ray.intersectObjects(model.fabric, false)[0];
    if (hit && !zoomed) zoomTo(hit.point); else if (zoomed) resetView();
  }
  function zoomTo(pt) {
    zoomed = true; root.classList.add('is-zoomed');
    goal.tx = pt.x; goal.ty = pt.y; goal.tz = pt.z; goal.r = model ? model.def.zoom : 1;
    hideHint();
  }
  function resetView() {
    zoomed = false; root.classList.remove('is-zoomed');
    goal.tx = HOME.tx; goal.ty = HOME.ty; goal.tz = HOME.tz; goal.r = fitRadius();
  }
  const btnZoom = root.querySelector('[data-config-zoom]');
  if (btnZoom) btnZoom.addEventListener('click', () => {
    if (zoomed || !model) { resetView(); return; }
    // a point on the seat, slightly left of centre and towards the front
    const b = model.box, s = model.size;
    const p = new Vector3(b.min.x + s.x * 0.38, 0, b.min.z + s.z * 0.7);
    ray.set(new Vector3(p.x, b.max.y + 1, p.z), new Vector3(0, -1, 0));
    const hit = ray.intersectObjects(model.fabric, false)[0];
    zoomTo(hit ? hit.point : new Vector3(p.x, s.y * 0.5, p.z));
  });
  const hint = root.querySelector('.config__hint');
  let hintHidden = false;
  function hideHint() { if (!hintHidden && hint) { hintHidden = true; hint.classList.add('is-off'); } }

  /* ---------- sizing & render loop ---------- */
  function resize() {
    const w = view.clientWidth, h = view.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 700 ? 34 : 28;
    camera.updateProjectionMatrix();
    HOME.r = fitRadius();
    if (!zoomed) goal.r = HOME.r;
  }

  let visible = true;
  new IntersectionObserver((en) => { visible = en[0].isIntersecting; if (visible) loop(); }, { rootMargin: '10% 0px' }).observe(view);

  let cur = null, trans = null, prev = performance.now(), running = false;

  function applyLook(f) {
    const L = f.look, a = f.def.avg;
    // sheen colour: the fabric's own hue, lifted towards white (fibres catch light paler than the dye)
    const s = new Color(a[0], a[1], a[2]).convertSRGBToLinear().lerp(new Color(1, 1, 1), L.sheenLift);
    return { roughness: L.roughness, sheen: L.sheen, sheenRoughness: L.sheenRoughness, sheenColor: s, spec: L.spec, ns: L.normal };
  }
  function repOf(f) { return new Vector2(1 / f.def.size[0], 1 / f.def.size[1]); }
  function applyTo(mat, f) {
    const p = applyLook(f);
    const changed = mat.map !== f.map;
    mat.map = f.map; mat.normalMap = f.nrm;
    mat.roughness = p.roughness; mat.sheen = p.sheen; mat.sheenRoughness = p.sheenRoughness;
    mat.sheenColor.copy(p.sheenColor); mat.specularIntensity = p.spec;
    if (changed) mat.needsUpdate = true;
  }
  function setA(f) {
    cur = f; const p = applyLook(f);
    U.repA.value.copy(repOf(f)); U.nsA.value = p.ns;
    mats.forEach((m) => applyTo(m, f));
    U.uWipe.value = -1;
  }

  let want = null, ready = false;
  async function select(id, instant, durMs) {
    want = id;
    const f = await getFabric(id);
    if (want !== id) return;
    if (!cur) { setA(f); return; }
    if (cur.id === id && !trans) return;
    if (trans) { setA(trans.to); trans = null; }   // finish the running sweep at once
    const pa = applyLook(cur), pb = applyLook(f);
    U.mapB.value = f.map; U.nrmB.value = f.nrm; U.repB.value.copy(repOf(f)); U.nsB.value = pb.ns;
    trans = { to: f, t0: performance.now(), dur: durMs || ((instant || reduce || !ready) ? 1 : 1500), pa, pb };
    loop();
  }
  function preloadRest() {
    const ids = Object.keys(FABRICS);
    let i = 0;
    const step = () => { if (i < ids.length) getFabric(ids[i++]).then(() => setTimeout(step, 120)); };
    (window.requestIdleCallback || setTimeout)(step);
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    // idle sway when nobody is touching it
    if (!dragging) {
      goal.theta += vel; vel *= 0.92;
      if (!reduce && !zoomed && now - lastInteract > 3500) goal.theta += Math.sin(now / 4200) * 0.0009;
    }
    const k = 1 - Math.pow(0.0025, dt);
    sph.theta += (goal.theta - sph.theta) * k;
    sph.phi += (goal.phi - sph.phi) * k;
    sph.radius += (goal.r - sph.radius) * k;
    target.x += (goal.tx - target.x) * k; target.y += (goal.ty - target.y) * k; target.z += (goal.tz - target.z) * k;
    camera.position.setFromSpherical(sph).add(target);
    camera.lookAt(target);

    if (trans) {
      const t = Math.min(1, (now - trans.t0) / trans.dur);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      U.uWipe.value = MathUtils.lerp(-0.15, 1.15, e);
      mats.forEach((mat) => {
        mat.roughness = MathUtils.lerp(trans.pa.roughness, trans.pb.roughness, e);
        mat.sheen = MathUtils.lerp(trans.pa.sheen, trans.pb.sheen, e);
        mat.sheenRoughness = MathUtils.lerp(trans.pa.sheenRoughness, trans.pb.sheenRoughness, e);
        mat.sheenColor.copy(trans.pa.sheenColor).lerp(trans.pb.sheenColor, e);
        mat.specularIntensity = MathUtils.lerp(trans.pa.spec, trans.pb.spec, e);
      });
      if (t >= 1) { const to = trans.to; trans = null; setA(to); }
    }
    renderer.render(scene, camera);
  }
  function loop() {
    if (running || !ready) return;
    running = true;
    const tick = (now) => {
      if (!visible || document.hidden) { running = false; return; }
      frame(now);
      requestAnimationFrame(tick);
    };
    prev = performance.now();
    requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });

  // first paint: the chosen model and the chosen fabric, then everything else in the background
  const first = root.dataset.default || 'orient';
  const [m0] = await Promise.all([loadModel(firstModel || 'curved'), select(first, true)]);
  showModel(m0);
  resize(); snapCamera();
  new ResizeObserver(resize).observe(view);
  ready = true;
  root.classList.add('is-ready');
  loop();
  preloadRest(); preloadModels();

  // debug / QA hooks
  window.WOW_CONFIG = { select, setModel, setView: (theta, phi, r) => { if (theta != null) goal.theta = sph.theta = theta; if (phi != null) goal.phi = sph.phi = phi; if (r != null) goal.r = sph.radius = r; }, zoomTo: (x, y, z) => zoomTo(new Vector3(x, y, z)), mats, renderer };
  return { select, setModel };
}

function buildContactShadow(renderer, scene, sofa, box) {
  const W = (box.max.x - box.min.x) + 1.2, D = (box.max.z - box.min.z) + 1.0, H = 0.55;
  const group = new Group(); scene.add(group);
  const layers = [
    { res: 512, blur: 4.0, opacity: 0.55, darkness: 1.1, far: H },
    { res: 1024, blur: 0.9, opacity: 0.75, darkness: 2.2, far: 0.06 }   // tight contact under the feet
  ];
  const hb = new ShaderMaterial(HorizontalBlurShader); hb.depthTest = false;
  const vb = new ShaderMaterial(VerticalBlurShader); vb.depthTest = false;
  const geo = new PlaneGeometry(W, D).rotateX(Math.PI / 2);
  const blurPlane = new Mesh(geo); blurPlane.visible = false; group.add(blurPlane);
  const depthMat = new MeshDepthMaterial();
  let darkness = 1;
  depthMat.onBeforeCompile = (sh) => {
    sh.uniforms.darkness = { get value() { return darkness; } };
    sh.fragmentShader = 'uniform float darkness;\n' + sh.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );');
  };
  depthMat.depthTest = false; depthMat.depthWrite = false;

  const prevBg = scene.background, prevEnv = scene.environment;
  const others = [];
  scene.children.forEach((c) => { if (c !== sofa && c !== group) { others.push([c, c.visible]); c.visible = false; } });
  scene.background = null; scene.environment = null;
  const clear = renderer.getClearAlpha(), clearColor = new Color(); renderer.getClearColor(clearColor);
  renderer.setClearColor(0x000000, 0);

  layers.forEach((L) => {
    const rt = new WebGLRenderTarget(L.res, Math.round(L.res * D / W)); rt.texture.generateMipmaps = false;
    const rtB = new WebGLRenderTarget(rt.width, rt.height); rtB.texture.generateMipmaps = false;
    const cam = new OrthographicCamera(-W / 2, W / 2, D / 2, -D / 2, 0, L.far);
    cam.rotation.x = Math.PI / 2; cam.position.y = 0.0;   // looks up from the floor
    darkness = L.darkness;
    scene.overrideMaterial = depthMat;
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
    scene.overrideMaterial = null;
    const blur = (amount) => {
      blurPlane.visible = true;
      blurPlane.material = hb; hb.uniforms.tDiffuse.value = rt.texture; hb.uniforms.h.value = amount / 256;
      renderer.setRenderTarget(rtB); renderer.render(blurPlane, cam);
      blurPlane.material = vb; vb.uniforms.tDiffuse.value = rtB.texture; vb.uniforms.v.value = amount / 256;
      renderer.setRenderTarget(rt); renderer.render(blurPlane, cam);
      blurPlane.visible = false;
    };
    blur(L.blur); blur(L.blur * 0.4);
    renderer.setRenderTarget(null);
    const plane = new Mesh(geo, new MeshBasicMaterial({ map: rt.texture, transparent: true, opacity: L.opacity, depthWrite: false }));
    plane.scale.y = -1; plane.position.y = 0.001;
    plane.renderOrder = -1;
    group.add(plane);
    rtB.dispose();
  });
  group.remove(blurPlane);
  others.forEach(([c, v]) => { c.visible = v; });
  scene.background = prevBg; scene.environment = prevEnv;
  renderer.setClearColor(clearColor, clear);
  return group;
}
