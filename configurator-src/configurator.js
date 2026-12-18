/* WOW Week · 3D fabric configurator
   Pick a piece of furniture and one of the DSCO fabrics and see it upholstered in real time.
   Three.js scene: physically based velvet (sheen), per-fabric weave relief, baked ambient
   occlusion, soft contact shadows and a studio environment. Switching fabric sweeps the new
   cloth across the sofa. Bundled with esbuild into assets/js/configurator.min.js. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, OrthographicCamera, Group, Mesh, PlaneGeometry,
  MeshPhysicalMaterial, MeshBasicMaterial, MeshDepthMaterial, ShaderMaterial, DirectionalLight,
  PMREMGenerator, TextureLoader, SRGBColorSpace, NoColorSpace, RepeatWrapping, LinearMipmapLinearFilter,
  NeutralToneMapping, PCFShadowMap, ShaderChunk, Color, Vector2, Vector3, Box3, Raycaster, WebGLRenderTarget, MathUtils, Spherical,
  ShadowMaterial, BufferGeometry, BufferAttribute, Matrix4, Plane, CanvasTexture, EquirectangularReflectionMapping
} from 'three';
import { analyseRoom, fallbackRoom, fovFromFocal35, roomDepth, roomBasis, lightFromPhoto } from './room-math.js';
import { photoFromFile, photoFromUrl, depthFromPng, prepareDepth, depthFromPhoto, thumbPixels, envCanvas } from './room.js';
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

  /* floating call to action: shown while the configurator is on screen, carries the choice to the sign-up form */
  const cta = document.querySelector('[data-config-cta]');
  if (cta) {
    document.body.appendChild(cta);                       // fixed to the window, whatever the section's transforms
    const ctaName = cta.querySelector('[data-cta-name]'), ctaImg = cta.querySelector('[data-cta-img]');
    const form = document.querySelector('[data-form]');
    const choice = () => {
      const f = buttons.find((b) => b.getAttribute('aria-checked') === 'true') || buttons[0];
      const m = root.querySelector('[data-model][aria-checked="true"] span');
      return { f, text: f.querySelector('b').textContent + (m ? ' · ' + m.textContent : '') };
    };
    const refresh = () => { const c = choice(); ctaName.textContent = c.f.querySelector('b').textContent; ctaImg.src = c.f.querySelector('img').src; };
    new MutationObserver(refresh).observe(root, { subtree: true, attributes: true, attributeFilter: ['aria-checked'] });
    refresh();
    let seen = false;
    const viewEl = root.querySelector('.config__view'), narrow = matchMedia('(max-width: 700px)');
    const show = () => {
      // phones: keep the furniture bar at the bottom of the 3D view clear
      let blocked = false;
      if (narrow.matches && viewEl) { const r = viewEl.getBoundingClientRect(); blocked = r.top < innerHeight && r.bottom > innerHeight - 100; }
      const on = seen && !blocked && !root.classList.contains('is-picking');
      cta.classList.toggle('is-on', on); document.documentElement.classList.toggle('cta-on', on);
    };
    new IntersectionObserver((es) => { seen = es[0].isIntersecting; show(); }, { threshold: 0.25 }).observe(root.querySelector('.config__body') || root);
    new MutationObserver(show).observe(root, { attributes: true, attributeFilter: ['class'] });
    let raf = 0; window.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; show(); }); }, { passive: true });
    cta.addEventListener('click', () => {
      if (!form) return;
      const c = choice(), box = form.querySelector('[data-form-choice]'), inp = form.querySelector('[name="interest"]');
      if (inp) inp.value = c.text;
      if (box) { box.querySelector('b').textContent = c.text; box.hidden = false; }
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

  // a link from the QR code on a computer: ?ar=1&m=armchair&f=terra#configurator
  const q = new URLSearchParams(location.search);
  const deep = q.get('ar') === '1';
  let api = null, pending = (q.get('f') && buttons.some((b) => b.dataset.fabric === q.get('f'))) ? q.get('f') : (root.dataset.default || 'orient');
  markActive(pending);

  const modelBtns = Array.from(root.querySelectorAll('[data-model]'));
  let pendingModel = (modelBtns.find((b) => b.dataset.model === q.get('m')) || modelBtns.find((b) => b.getAttribute('aria-checked') === 'true') || modelBtns[0] || { dataset: { model: 'curved' } }).dataset.model;
  if (deep) {
    root.classList.add('is-deep');
    const go = () => { const L = window.WOW_LENIS; const v = root.querySelector('.config__view'); if (L) L.scrollTo(v, { offset: -70, immediate: true }); else v.scrollIntoView(); };
    if (document.readyState === 'complete') setTimeout(go, 300); else window.addEventListener('load', () => setTimeout(go, 300));
  }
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
  // phones: 1.5x is visually the same on a small screen and roughly halves the pixels to shade
  const small = matchMedia('(max-width: 700px)').matches || (matchMedia('(pointer: coarse)').matches && !matchMedia('(hover: hover)').matches);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const stage = new Group(); scene.add(stage);   // holds the piece and its shadow; moved in live AR
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
  scene.environmentIntensity = 0.72;
  scene.environmentRotation.y = -0.6;

  // key light from the front left (velvet sheen comes alive with a directional light), soft rim from behind
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const key = new DirectionalLight(0xfff4e8, 2.3); key.position.set(-2.2, 3.4, 2.8); scene.add(key);
  key.castShadow = true;
  key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.radius = 4;
  const rim = new DirectionalLight(0xe8f0ff, 0.9); rim.position.set(2.5, 2.2, -3.0); scene.add(rim);

  const camera = new PerspectiveCamera(28, 1, 0.05, 50);
  const room = { on: false };   // see-it-in-your-room state (filled in further down)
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
    uX: { value: new Vector2(-1.2, 1.2) },
    uStageInv: { value: new Matrix4() }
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
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec2 vUv0;\nuniform mat4 uStageInv;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (uStageInv * modelMatrix * vec4(transformed, 1.0)).xyz;\nvUv0 = uv;');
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
      stage.add(obj); stage.add(shadow);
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
    if (room.on) { if (!room.userMoved) placeDefault(); roomLights(); }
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
    if (room.on) { roomDown(e); return; }
    dragging = true; moved = 0; last = { x: e.clientX, y: e.clientY }; vel = 0;
    if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
    view.classList.add('is-grabbing');
  });
  window.addEventListener('pointermove', (e) => {
    if (room.on) { roomMove(e); return; }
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
    if (room.on) { roomUp(e); return; }
    if (!dragging) return;
    dragging = false; view.classList.remove('is-grabbing');
    if (moved < 6) clickAt(e);
    lastInteract = performance.now();
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', (e) => { dragging = false; view.classList.remove('is-grabbing'); if (room.on) roomUp(e, true); });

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
    if (room.on) { roomCamera(); return; }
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
    if (room.on) roomFrame(dt); else orbitFrame(dt, now);
    fabricFrame(now);
    renderer.render(scene, camera);
  }
  function orbitFrame(dt, now) {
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
  }
  function fabricFrame(now) {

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
  }
  function loop() {
    if (running || !ready) return;
    running = true;
    const tick = (now) => {
      if (!visible || document.hidden || (arApi && arApi.active)) { running = false; return; }
      frame(now);
      requestAnimationFrame(tick);
    };
    prev = performance.now();
    requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loop(); });

  /* ---------- your room: the furniture placed into a photo of the visitor's room ----------
     The photo is shown as it is (behind a transparent canvas). The 3D camera takes the photo's lens
     and tilt, so the floor in 3D lines up with the floor in the photo. A depth mesh of the room,
     invisible, hides the furniture where something in the room stands in front of it and catches
     its shadow; an invisible floor plane catches the rest of the shadow. The room's own colours
     light the furniture, with a key light from the brightest part of the photo. */
  const CAM_H = 1.35;                                      // assumed camera height (m), tuned by the size slider
  const ui = {
    img: root.querySelector('.config__room'),
    picker: root.querySelector('.config__picker'),
    scan: root.querySelector('.config__scan'),
    status: root.querySelector('[data-room-status]'),
    bar: root.querySelector('[data-room-bar]'),
    file: root.querySelector('[data-room-file]'),
    tools: root.querySelector('.config__roomtools'),
    modes: Array.from(root.querySelectorAll('[data-mode]'))
  };
  const msg = (k) => { const el = root.querySelector('[data-room-msg="' + k + '"]'); return el ? el.textContent : ''; };
  const rig = new Group();
  const roomMeshes = new Group();                          // camera space: depth occluder + shadow catcher
  const occMat = new MeshBasicMaterial({ colorWrite: false });
  const wallShadowMat = new ShadowMaterial({ opacity: 0.4, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const floorShadowMat = new ShadowMaterial({ opacity: 0.45, transparent: true, depthWrite: false });
  const floorMesh = new Mesh(new PlaneGeometry(80, 80).rotateX(-Math.PI / 2), floorShadowMat);
  floorMesh.receiveShadow = true; floorMesh.renderOrder = 2;
  rig.add(floorMesh);
  const studio = { env: scene.environment, envI: scene.environmentIntensity, envRot: scene.environmentRotation.y, key: key.position.clone(), keyI: key.intensity, keyC: key.color.clone(), rimI: rim.intensity, fov: camera.fov, radius: key.shadow.radius };
  const yAxis = new Vector3(0, 1, 0), floorPlane = new Plane(new Vector3(0, 1, 0), 0);
  Object.assign(room, {
    data: null,            // analysed photo
    P: new Vector3(), goalP: new Vector3(), psi: 0, goalPsi: 0, H: CAM_H, tilt: 0,
    env: null, light: null, pointers: new Map(), grab: null, twist: null, moved: 0
  });

  function setStatus(text, frac) {
    if (ui.status) ui.status.textContent = text;
    if (ui.bar) ui.bar.style.transform = 'scaleX(' + (frac == null ? 0 : frac) + ')';
    root.classList.toggle('has-progress', frac != null);
  }
  function openPicker() {
    root.classList.add('is-picking'); ui.picker.hidden = false;
    prepareDepth(BASE).catch(() => {});                    // start the model download while they choose
    const first = ui.picker.querySelector('label, button[data-room-sample]');
    if (first) setTimeout(() => (ui.picker.querySelector('.config__upload') || first).focus(), 50);
  }
  function closePicker() { root.classList.remove('is-picking'); ui.picker.hidden = true; }
  function markMode(on) {
    ui.modes.forEach((b) => b.setAttribute('aria-pressed', (b.dataset.mode === 'room') === on ? 'true' : 'false'));
  }

  async function loadRoom(kind, src) {
    closePicker();
    root.classList.add('is-scanning'); ui.scan.hidden = false;
    setStatus(msg('depth'), null);
    try {
      const photo = kind === 'file' ? await photoFromFile(src) : await photoFromUrl(BASE + 'rooms/' + src + '.jpg');
      const url = await new Promise((r) => photo.canvas.toBlob((b) => r(URL.createObjectURL(b)), 'image/jpeg', 0.92));
      if (ui.img.dataset.url) URL.revokeObjectURL(ui.img.dataset.url);
      ui.img.src = url; ui.img.dataset.url = url; ui.img.hidden = false;
      await (ui.img.decode ? ui.img.decode().catch(() => {}) : Promise.resolve());
      root.classList.add('has-photo');
      const aspect = photo.canvas.width / photo.canvas.height;
      const { tanH, tanV } = fovFromFocal35(photo.focal || (kind === 'file' ? 26 : 24), aspect);
      let dep = null;
      try {
        if (kind === 'file') {
          const ready = await Promise.race([prepareDepth(BASE).then(() => true), new Promise((r) => setTimeout(() => r(false), 120))]);
          if (!ready) setStatus(msg('download'), 0);
          dep = await depthFromPhoto(BASE, photo.canvas, (f) => setStatus(msg('download'), f));
          setStatus(msg('depth'), null);
        } else dep = await depthFromPng(BASE + 'rooms/' + src + '-depth.png');
      } catch (e) { console.warn('depth', e); }
      setStatus(msg('floor'), null);
      await new Promise((r) => setTimeout(r, 30));
      let data;
      if (dep) {
        let r = analyseRoom(dep.depth, dep.w, dep.h, tanH, tanV);
        if (!r || !r.ok) r = fallbackRoom(dep.depth, dep.w, dep.h, tanH, tanV);
        const { dist, floor } = roomDepth(r, dep.depth, CAM_H);
        data = { ...r, dist, floor, tanH, tanV, aspect, photoW: photo.canvas.width, photoH: photo.canvas.height };
      } else {
        const pitch = 0.08;
        data = { n: [0, Math.cos(pitch), Math.sin(pitch)], tanH, tanV, aspect, photoW: photo.canvas.width, photoH: photo.canvas.height, noDepth: true };
      }
      const t = thumbPixels(photo.canvas);
      data.light = lightFromPhoto(t.px, t.w, t.h, tanH, tanV);
      data.envCanvas = envCanvas(photo.canvas);
      applyRoom(data);
      enterRoom();
      root.classList.toggle('is-flat', !!data.noDepth);
    } catch (e) {
      console.error(e);
      setStatus(msg('error'), null);
      await new Promise((r) => setTimeout(r, 2200));
      if (!room.data) { root.classList.remove('has-photo'); ui.img.hidden = true; }
    }
    root.classList.remove('is-scanning'); ui.scan.hidden = true;
  }

  function applyRoom(d) {
    room.data = d;
    // depth mesh of the room in camera space
    roomMeshes.clear();
    if (room.geo) room.geo.dispose();
    room.geo = null;
    if (!d.noDepth) {
      room.geo = roomGeometry(d);
      const occ = new Mesh(room.geo, occMat); occ.renderOrder = -100;
      const sh = new Mesh(room.geo, wallShadowMat); sh.receiveShadow = true; sh.renderOrder = 3;
      roomMeshes.add(occ, sh);
    }
    // the room lights the furniture
    if (room.env) room.env.dispose();
    const tex = new CanvasTexture(d.envCanvas);
    tex.mapping = EquirectangularReflectionMapping; tex.colorSpace = SRGBColorSpace;
    room.env = pmrem.fromEquirectangular(tex).texture; tex.dispose();
    room.tilt = 0; room.roll = 0; room.H = CAM_H; room.userMoved = false;
    placeDefault();
  }

  function roomGeometry(d) {
    const { w, h, dist, floor, tanH, tanV } = d;
    const pos = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, z = dist[i] * 1.015;            // a little behind the surface: furniture right against a wall stays visible
      pos[i * 3] = ((x + 0.5) / w - 0.5) * 2 * tanH * z;
      pos[i * 3 + 1] = (0.5 - (y + 0.5) / h) * 2 * tanV * z;
      pos[i * 3 + 2] = -z;
    }
    const idx = [];
    const ok = (a, b, c) => {
      if (floor[a] + floor[b] + floor[c] >= 2) return false;            // the floor itself is the analytic plane
      const za = dist[a], zb = dist[b], zc = dist[c];
      const lo = Math.min(za, zb, zc), hi = Math.max(za, zb, zc);
      return hi / lo < 1.1 && hi < 39;                                   // no curtains across depth edges, nothing at infinity
    };
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const a = y * w + x, b = a + 1, c = a + w, e = c + 1;
      if (ok(a, c, b)) idx.push(a, c, b);
      if (ok(b, c, e)) idx.push(b, c, e);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setIndex(new BufferAttribute(new Uint32Array(idx), 1));
    g.computeVertexNormals();
    return g;
  }

  function currentN() {
    // the floor as estimated, then tilted (pitch) and slanted (roll) by the visitor's hand
    const [nx0, ny0, nz] = room.data.n, a = room.tilt || 0, r = room.roll || 0;
    const nx = nx0 * Math.cos(r) - ny0 * Math.sin(r), ny = nx0 * Math.sin(r) + ny0 * Math.cos(r);
    return [nx, ny * Math.cos(a) - nz * Math.sin(a), ny * Math.sin(a) + nz * Math.cos(a)];
  }
  // the part of the photo the view shows (object-fit: cover)
  function visibleUV() {
    const d = room.data, vw = view.clientWidth, vh = view.clientHeight;
    const k = Math.max(vw / d.photoW, vh / d.photoH);
    const fw = d.photoW * k, fh = d.photoH * k;
    return { u0: (fw - vw) / 2 / fw, u1: 1 - (fw - vw) / 2 / fw, v0: (fh - vh) / 2 / fh, v1: 1 - (fh - vh) / 2 / fh, fw, fh, vw, vh };
  }
  function placeDefault() {
    const d = room.data, n = currentN(), basis = roomBasis(n);
    const vis = visibleUV();
    const sz = model ? model.size : new Vector3(2, 0.8, 0.9);
    const span = Math.max(sz.x, sz.z);
    // as far away as it takes for the piece to fill about half the view's width
    const want = MathUtils.clamp(span / (0.5 * 2 * d.tanH * (vis.u1 - vis.u0)) + sz.z / 2, 2, 6);
    const H = room.H, scale = H / CAM_H;
    // room point -> view fraction (0..1 across the visible part) and distance along the view axis
    const proj = (x, y, z) => {
      const X = [0, 1, 2].map((c) => basis[0][c] * x + basis[1][c] * (y - H) + basis[2][c] * z);
      if (X[2] > -0.05) return null;
      const u = 0.5 + X[0] / -X[2] / (2 * d.tanH), v = 0.5 - X[1] / -X[2] / (2 * d.tanV);
      return { u, v, fu: (u - vis.u0) / (vis.u1 - vis.u0), fv: (v - vis.v0) / (vis.v1 - vis.v0), z: -X[2] };
    };
    const b = model ? model.box : new Box3(new Vector3(-1, 0, -0.45), new Vector3(1, 0.8, 0.45));
    const corners = [];
    for (const cx of [b.min.x, (b.min.x + b.max.x) / 2, b.max.x]) for (const cz of [b.min.z, b.max.z]) for (const cy of [0.02, b.max.y * 0.5, b.max.y]) corners.push([cx, cy, cz]);
    // keep it clear of the furniture bar at the bottom of the view
    const bar = root.querySelector('.config__models');
    const barTop = bar ? MathUtils.clamp((bar.getBoundingClientRect().top - view.getBoundingClientRect().top) / view.clientHeight - 0.02, 0.6, 0.95) : 0.84;
    let best = null, bestScore = -Infinity;
    for (let dist = 1.6; dist <= 8; dist += 0.2) for (let side = -0.6; side <= 0.6001; side += 0.1) {
      const x = side * dist, z = -dist;
      const psi = Math.atan2(-x, -z) - 0.42, c = Math.cos(psi), sn = Math.sin(psi);
      let score = -Math.abs(dist - want) * 1.2 - Math.abs(side) * 2.5;
      let hidden = 0, out = 0, low = 0;
      for (const [lx, ly, lz] of corners) {
        const wx = x + lx * c + lz * sn, wz = z - lx * sn + lz * c;     // the piece turned by psi, at (x, z)
        const q = proj(wx, ly, wz);
        if (!q || q.fu < 0.02 || q.fu > 0.98 || q.fv < 0.02) { out++; continue; }
        if (q.fv > barTop) low++;                                          // behind the furniture bar
        if (!d.noDepth) {
          const px = Math.min(d.w - 1, Math.max(0, Math.floor(q.u * d.w))), py = Math.min(d.h - 1, Math.max(0, Math.floor(q.v * d.h)));
          if (q.z > d.dist[py * d.w + px] * scale * 1.04 + 0.05) hidden++;   // something in the room stands in front of it
        }
      }
      score -= hidden * 3 + out * 2 + low * 3;
      if (score > bestScore) { bestScore = score; best = { x, z, psi }; }
    }
    room.P.set(best.x, 0, best.z); room.goalP.copy(room.P);
    room.psi = room.goalPsi = best.psi;
  }

  // is this floor spot hidden behind something in the photo (a wall, a cupboard)?
  function behindRoom(x, z) {
    const d = room.data; if (!d || d.noDepth) return false;
    const basis = roomBasis(currentN()), H = room.H;
    const X = [0, 1, 2].map((c) => basis[0][c] * x + basis[1][c] * (0.05 - H) + basis[2][c] * z);
    if (X[2] > -0.05) return false;
    const u = 0.5 + X[0] / -X[2] / (2 * d.tanH), v = 0.5 - X[1] / -X[2] / (2 * d.tanV);
    if (u < 0 || u > 1 || v < 0 || v > 1) return false;
    if (!d.floorTop) {
      // per column of the photo: the farthest row that is still floor (3 floor pixels in a row, to skip noise)
      d.floorTop = new Int16Array(d.w).fill(d.h);
      for (let x = 0; x < d.w; x++) for (let y = 0; y < d.h - 2; y++) {
        if (d.floor[y * d.w + x] && d.floor[(y + 1) * d.w + x] && d.floor[(y + 2) * d.w + x]) { d.floorTop[x] = y; break; }
      }
    }
    // beyond the far edge of the floor in that column: behind a wall
    const px = Math.min(d.w - 1, Math.floor(u * d.w)), py = Math.floor(v * d.h);
    return py < d.floorTop[px] - 2;
  }
  function roomCamera() {
    const d = room.data; if (!d) return;
    const vis = visibleUV();
    camera.fov = MathUtils.radToDeg(2 * Math.atan(d.tanV));
    camera.aspect = d.photoW / d.photoH;
    camera.near = 0.05; camera.far = 80;
    camera.setViewOffset(vis.fw, vis.fh, (vis.fw - vis.vw) / 2, (vis.fh - vis.vh) / 2, vis.vw, vis.vh);
    const basis = roomBasis(currentN());
    const m = new Matrix4().makeBasis(new Vector3(...basis[0]), new Vector3(...basis[1]), new Vector3(...basis[2]));
    camera.quaternion.setFromRotationMatrix(m).invert();
    camera.position.set(0, room.H, 0);
    roomMeshes.scale.setScalar(room.H / CAM_H);
  }

  function roomRig() {
    rig.rotation.set(0, -room.psi, 0);
    rig.position.set(room.P.x, 0, room.P.z).applyAxisAngle(yAxis, -room.psi).negate();
    rig.updateMatrixWorld(true);
    scene.environmentRotation.set(0, -room.psi, 0);
    const L = room.data.light, basis = roomBasis(currentN());
    // light direction in room space: towards the brightest part of the photo, raised to a natural angle
    const dc = L.dir, dr = [basis[0][0] * dc[0] + basis[0][1] * dc[1] + basis[0][2] * dc[2], 0, basis[2][0] * dc[0] + basis[2][1] * dc[1] + basis[2][2] * dc[2]];
    const hl = Math.hypot(dr[0], dr[2]) || 1;
    const elev = MathUtils.degToRad(64);                    // indoor light comes mostly from above
    const dir = new Vector3(dr[0] / hl * Math.cos(elev), Math.sin(elev), dr[2] / hl * Math.cos(elev)).applyAxisAngle(yAxis, -room.psi);
    key.position.copy(dir).multiplyScalar(7);
  }

  function roomLights() {
    if (!room.data || !model) return;
    const L = room.data.light;
    const half = Math.max(model.size.x, model.size.z) / 2 + 1.6;
    Object.assign(key.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: 16 });
    key.shadow.camera.updateProjectionMatrix();
    key.intensity = MathUtils.clamp(0.6 + 0.35 * (L.contrast - 2), 0.5, 2.6);
    key.color.setRGB(0.55 + 0.45 * L.colour[0], 0.55 + 0.45 * L.colour[1], 0.55 + 0.45 * L.colour[2]);
    // the brighter the room, the more its light reaches the furniture
    scene.environmentIntensity = MathUtils.clamp(0.7 + L.meanL * 2.6, 0.75, 1.5);
    const sh = MathUtils.clamp(0.16 + 0.05 * L.contrast, 0.2, 0.45);
    floorShadowMat.opacity = sh; wallShadowMat.opacity = sh * 0.8;
    key.shadow.radius = 14;                                 // soft indoor shadow edges
    model.shadow.children.forEach((c) => { if (c.material && c.material.map) { c.material.userData.o ??= c.material.opacity; c.material.opacity = Math.min(1, c.material.userData.o * 1.35); } });
  }

  function enterRoom() {
    if (!room.data) { openPicker(); return; }
    room.on = true; markMode(true);
    root.classList.add('is-room'); root.classList.remove('room-hint-off'); ui.tools.hidden = false;
    if (zoomed) resetView();
    scene.add(rig); rig.add(camera); camera.add(roomMeshes);
    scene.environment = room.env; rim.intensity = 0;
    roomCamera(); roomRig(); roomLights();
    hideHint();
    loop();
  }
  function leaveRoom() {
    room.on = false; markMode(false);
    root.classList.remove('is-room'); ui.tools.hidden = true;
    camera.remove(roomMeshes); rig.remove(camera); scene.remove(rig);
    camera.clearViewOffset(); camera.quaternion.identity();
    scene.environment = studio.env; scene.environmentIntensity = studio.envI; scene.environmentRotation.set(0, studio.envRot, 0);
    key.position.copy(studio.key); key.intensity = studio.keyI; key.shadow.radius = studio.radius;
    Object.values(models).forEach((pm) => pm.then && pm.then((m) => m.shadow.children.forEach((c) => { if (c.material && c.material.userData.o != null) c.material.opacity = c.material.userData.o; }))); key.color.copy(studio.keyC); rim.intensity = studio.rimI;
    if (model) showModel(model);
    resize(); snapCamera(); loop();
  }

  /* placing the piece: drag it, tap the floor to send it there, twist with two fingers */
  function floorHit(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const w = ray.ray.intersectPlane(floorPlane, new Vector3());
    if (!w) return null;
    // world -> room
    return w.applyMatrix4(new Matrix4().copy(rig.matrixWorld).invert());
  }
  function onFurniture(e) {
    if (!model) return false;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    return ray.intersectObject(model.obj, true).length > 0;
  }
  /* direct control, as in the studio: drag the piece to move it over the floor; drag beside it to turn it
     (sideways) and tilt it to the floor's angle (up and down); twist two fingers to straighten a slant;
     tap the floor to send it there. */
  function roomDown(e) {
    room.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    room.moved = 0;
    if (room.pointers.size === 2) {
      const [a, b] = [...room.pointers.values()];
      room.twist = { a0: Math.atan2(b.y - a.y, b.x - a.x), roll0: room.roll }; room.grab = null; room.spin = null;
    } else if (room.pointers.size === 1) {
      room.grab = null; room.spin = null;
      if (onFurniture(e)) {
        // the piece follows the pointer at the size it has now; only the size buttons change its size
        const a = new Vector3(0, 0, 0).project(camera), r = canvas.getBoundingClientRect();
        room.grab = { ox: r.left + (a.x + 1) / 2 * r.width - e.clientX, oy: r.top + (1 - a.y) / 2 * r.height - e.clientY, dist: Math.hypot(room.P.x, room.P.z) };
        room.goalP.copy(room.P);
        view.classList.add('is-grabbing');
      } else room.spin = { x: e.clientX, y: e.clientY };
    }
    lastInteract = performance.now();
  }
  function roomMove(e) {
    if (!room.pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') view.classList.toggle('is-over', onFurniture(e));
      return;
    }
    const p = room.pointers.get(e.pointerId);
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    room.moved += Math.abs(dx) + Math.abs(dy);
    p.x = e.clientX; p.y = e.clientY;
    if (room.twist && room.pointers.size >= 2) {
      const [a, b] = [...room.pointers.values()];
      room.roll = MathUtils.clamp(room.twist.roll0 + (Math.atan2(b.y - a.y, b.x - a.x) - room.twist.a0), -0.3, 0.3);
      room.userMoved = true; roomCamera();
    } else if (room.grab) {
      moveTo(e.clientX + room.grab.ox, e.clientY + room.grab.oy, room.grab.dist);
    } else if (room.spin && room.moved > 4) {
      const k = 2.6 / Math.max(320, view.clientWidth);
      room.goalPsi += dx * k; room.psi = room.goalPsi;
      room.tilt = MathUtils.clamp(room.tilt + dy * k * 0.35, -0.35, 0.35);
      room.userMoved = true; view.classList.add('is-grabbing'); roomCamera();
    }
    lastInteract = performance.now(); hideRoomHint();
  }
  function roomUp(e, cancel) {
    if (!room.pointers.has(e.pointerId)) return;
    room.pointers.delete(e.pointerId);
    if (!cancel && room.spin && room.moved < 8) {
      moveTo(e.clientX, e.clientY, Math.hypot(room.P.x, room.P.z));
    }
    if (room.pointers.size < 2) room.twist = null;
    if (room.pointers.size === 0) { room.grab = null; room.spin = null; view.classList.remove('is-grabbing'); }
  }
  /* put the piece's foot point on the floor under this screen point, keeping its distance (and so its size on
     screen): the room is measured larger or smaller around it instead, as the size buttons do */
  function moveTo(x, y, dist) {
    const h = floorHit({ clientX: x, clientY: y });
    if (!h || h.z > -0.2) return;
    const d = Math.hypot(h.x, h.z); if (d < 1e-3) return;
    const H = MathUtils.clamp(room.H * dist / d, CAM_H * 0.35, CAM_H * 2.5), f = H / room.H;
    const nx = h.x * f, nz = h.z * f, sH = room.H;
    room.H = H;
    if (behindRoom(nx, nz) && !behindRoom(room.P.x, room.P.z)) { room.H = sH; return; }   // stop at the wall
    room.P.set(nx, 0, nz); room.goalP.copy(room.P);
    room.userMoved = true; roomCamera();
  }
  function hideRoomHint() { root.classList.add('room-hint-off'); }
  function clampP() {
    // keep it in front of the camera and within a sensible distance
    const g = room.goalP, r = Math.hypot(g.x, g.z), rMin = model ? Math.max(model.size.x, model.size.z) * 0.45 + 0.6 : 1;
    if (r < rMin) g.multiplyScalar(rMin / Math.max(r, 1e-3));
    if (r > 14) g.multiplyScalar(14 / r);
    if (g.z > -0.3) g.z = -0.3;
  }
  function roomFrame(dt) {
    const k = 1 - Math.pow(0.0008, dt);
    room.P.lerp(room.goalP, room.grab ? 1 : k);
    room.psi += (room.goalPsi - room.psi) * k;
    roomRig();
  }

  /* phones: "Live AR" opens the camera; computers get a QR code that opens the same piece on a phone */
  const phone = matchMedia('(pointer: coarse)').matches && !matchMedia('(hover: hover)').matches;
  let arCan = { webxr: false, quicklook: false }, arApi = null, arLoading = null;
  const arRoot = document.querySelector('[data-ar]');
  const note = Object.assign(document.createElement('p'), { className: 'config__toast', hidden: true });
  if (!note.parentNode) view.appendChild(note);
  let noteT = 0;
  function showNote(k, ms) {
    const el = arRoot && arRoot.querySelector('[data-ar-msg="' + k + '"]');
    note.textContent = el ? el.textContent : ''; note.hidden = false;
    clearTimeout(noteT); if (ms) noteT = setTimeout(() => { note.hidden = true; }, ms);
  }
  const arMsg = (k) => { const el = arRoot && arRoot.querySelector('[data-ar-msg="' + k + '"]'); return el ? el.textContent : ''; };
  function sync() {
    if (!arRoot) return;
    arRoot.querySelectorAll('[data-model], [data-fabric]').forEach((c) => {
      const sel = c.dataset.model ? '.config__models [data-model="' + c.dataset.model + '"]' : '.config__fabrics [data-fabric="' + c.dataset.fabric + '"]';
      const o = root.querySelector(sel); if (o) c.setAttribute('aria-checked', o.getAttribute('aria-checked'));
    });
  }
  // the AR code is only fetched on phones that can use it
  function loadAR() {
    if (arLoading) return arLoading;
    arLoading = import('./ar.js').then(({ createAR }) => {
      arApi = createAR({
        renderer, scene, stage, key, U, mats, getModel: () => model,
        frame: (now) => fabricFrame(now),
        ui: { root: arRoot, hint: arRoot.querySelector('.ar__hint'), size: arRoot.querySelector('[data-ar-pct]'), msg: arMsg },
        onEnter: () => {
          if (room.on) leaveRoom();
          closePicker(); rim.intensity = 0.35;
          // furniture and fabric chips, copies of the ones on the page
          const mdl = arRoot.querySelector('.ar__models'), fab = arRoot.querySelector('.ar__fabrics');
          mdl.innerHTML = ''; fab.innerHTML = '';
          const copy = (src, into) => src.forEach((b) => {
            const c = b.cloneNode(true); c.removeAttribute('id'); c.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; }); into.appendChild(c);
            c.addEventListener('click', () => { b.click(); setTimeout(sync, 0); });
          });
          copy(root.querySelectorAll('.config__models [data-model]'), mdl);
          copy(root.querySelectorAll('.config__fabrics [data-fabric]'), fab);
          sync();
        },
        onExit: () => { rim.intensity = studio.rimI; markMode(false); resize(); snapCamera(); loop(); }
      });
      return arApi;
    });
    return arLoading;
  }
  if (arRoot) {
    document.body.appendChild(arRoot);                     // the overlay covers the whole screen in AR
    if (phone) arSupport().then((r) => {
      arCan = r;
      const can = r.webxr || r.quicklook;
      root.classList.toggle('has-ar', can);
      if (can) loadAR();
      if (can && deepAR) root.querySelector('[data-ar-go]').hidden = false;
    });
  }
  async function openLive() {
    if (!arCan.webxr && !arCan.quicklook) return false;
    const api = arApi || await loadAR();
    if (arCan.webxr) {
      markMode(true);
      api.start().catch((e) => { console.warn('AR', e); markMode(false); showNote('none', 5000); openPicker(); });
      return true;
    }
    if (model && cur) {
      showNote('ql');
      api.quickLook(cur).catch((e) => console.warn('Quick Look', e)).finally(() => { note.hidden = true; });
      return true;
    }
    return false;
  }
  const deepAR = new URLSearchParams(location.search).get('ar') === '1';
  root.querySelectorAll('[data-ar-go]').forEach((b) => b.addEventListener('click', () => { b.hidden = true; openLive(); }));

  // computers: QR code for the phone, with the chosen piece and fabric
  const qrCard = root.querySelector('.config__qr');
  if (qrCard && !phone) {
    root.querySelectorAll('[data-ar-qr]').forEach((b) => { b.hidden = false; b.addEventListener('click', async () => {
      if (!qrCard.hidden) { qrCard.hidden = true; b.setAttribute('aria-expanded', 'false'); return; }
      const u = new URL(location.href); u.hash = 'configurator';
      u.search = ''; u.searchParams.set('ar', '1'); if (model) u.searchParams.set('m', model.id); if (cur) u.searchParams.set('f', cur.id);
      if (document.documentElement.lang === 'en') u.searchParams.set('lang', 'en');
      const QR = (await import('qrcode')).default;
      qrCard.querySelector('[data-qr]').innerHTML = await QR.toString(u.toString(), { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#1d2340', light: '#ffffff' } });
      qrCard.hidden = false; b.setAttribute('aria-expanded', 'true');
    }); });
    root.querySelectorAll('[data-qr-close]').forEach((b) => b.addEventListener('click', () => { qrCard.hidden = true; root.querySelectorAll('[data-ar-qr]').forEach((x) => x.setAttribute('aria-expanded', 'false')); }));
  }

  ui.modes.forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.mode === 'room' && phone) {
      if (arCan.webxr || arCan.quicklook) { openLive(); return; }
      showNote('none', 5000);
    }
    if (b.dataset.mode === 'room') { if (room.data) enterRoom(); else openPicker(); }
    else { closePicker(); if (room.on) leaveRoom(); }
  }));
  root.querySelectorAll('[data-room-close]').forEach((b) => b.addEventListener('click', closePicker));
  root.querySelectorAll('[data-room-new]').forEach((b) => b.addEventListener('click', openPicker));
  root.querySelectorAll('[data-room-sample]').forEach((b) => b.addEventListener('click', () => loadRoom('sample', b.dataset.roomSample)));
  if (ui.file) ui.file.addEventListener('change', () => { const f = ui.file.files && ui.file.files[0]; if (f) loadRoom('file', f); ui.file.value = ''; });
  root.querySelectorAll('[data-room-size]').forEach((b) => b.addEventListener('click', () => {
    // bigger piece = the room measured smaller around it (the camera height scales the whole room)
    const H = MathUtils.clamp(room.H * Math.pow(1.08, -(+b.dataset.roomSize)), CAM_H * 0.5, CAM_H * 2);
    room.P.multiplyScalar(H / room.H); room.goalP.multiplyScalar(H / room.H);
    room.H = H; room.userMoved = true; roomCamera(); loop();
  }));
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('is-picking')) closePicker(); });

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
  room.debug = { behindRoom, floorShadowMat, wallShadowMat, key, rig, roomMeshes, getModel: () => model, scene,
    screenOf: () => { const b = new Box3().setFromObject(model.obj), c = b.getCenter(new Vector3()); c.y = b.min.y + (b.max.y - b.min.y) * 0.4; c.project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height }; } };
  window.WOW_CONFIG = { select, setModel, room, loadRoom, enterRoom, leaveRoom, ar: () => ({ api: arApi, can: arCan, stage, phone }), quickLook: async () => (arApi || await loadAR()).quickLook(cur), setView: (theta, phi, r) => { if (theta != null) goal.theta = sph.theta = theta; if (phi != null) goal.phi = sph.phi = phi; if (r != null) goal.r = sph.radius = r; }, zoomTo: (x, y, z) => zoomTo(new Vector3(x, y, z)), mats, renderer };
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

/* can this phone place furniture in the room live? Android: WebXR AR; iPhone/iPad: AR Quick Look */
async function arSupport() {
  const r = { webxr: false, quicklook: false };
  try { r.webxr = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch (e) { /* no */ }
  try { const a = document.createElement('a'); r.quicklook = !!(a.relList && a.relList.supports && a.relList.supports('ar')); } catch (e) { /* no */ }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !r.webxr) r.quicklook = true;                // every iOS browser runs on Safari's engine and hands .usdz to Quick Look
  return r;
}
