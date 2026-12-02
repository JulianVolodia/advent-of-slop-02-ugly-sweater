import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PAINT_SIZE, type Point, parseBrushSize, strokePlan, uvToCanvas } from './paint';

// Ugly sweater: a knitted sweater whose knit is an animated Voronoi pattern with curved cell edges,
// drawn by a shader. Paint strokes go onto a canvas per body part; the shader mixes them over the knit.

const app = document.querySelector<HTMLElement>('#app');
const colorInput = document.querySelector<HTMLInputElement>('#color');
const sizeInput = document.querySelector<HTMLInputElement>('#size');
const modeButton = document.querySelector<HTMLButtonElement>('#mode');
const clearButton = document.querySelector<HTMLButtonElement>('#clear');
if (!app || !colorInput || !sizeInput || !modeButton || !clearButton) {
  throw new Error('Missing page elements (#app, #color, #size, #mode, #clear) in index.html');
}

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  void main() {
    vUv = uv;
    vN = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform vec2 uScale;
  uniform sampler2D uPaint;
  varying vec2 vUv;
  varying vec3 vN;

  vec2 hash2(vec2 p) {
    vec2 q = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(q) * 43758.5453);
  }

  void main() {
    // Knit cells, with the grid warped by slow waves so the cell edges curve.
    vec2 p = vUv * uScale * 0.25;
    p += 0.35 * vec2(sin(p.y * 1.3 + uTime * 0.3), cos(p.x * 1.1 - uTime * 0.25));

    vec2 n = floor(p);
    vec2 f = fract(p);
    float F1 = 8.0;
    float F2 = 8.0;
    vec2 cid = vec2(0.0);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash2(n + g);
        o = 0.5 + 0.5 * sin(uTime * 0.7 + 6.2831 * o); // seed points drift
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < F1) {
          F2 = F1;
          F1 = d;
          cid = n + g;
        } else if (d < F2) {
          F2 = d;
        }
      }
    }
    float edge = sqrt(F2) - sqrt(F1); // 0 on the cell borders

    // Each cell gets one of four ugly sweater colours.
    vec2 h = hash2(cid + 7.0);
    vec3 cols[4];
    cols[0] = vec3(0.72, 0.14, 0.18); // red
    cols[1] = vec3(0.06, 0.23, 0.18); // green
    cols[2] = vec3(0.85, 0.66, 0.20); // mustard
    cols[3] = vec3(0.96, 0.93, 0.84); // cream
    int k = int(floor(h.x * 4.0));
    vec3 base = cols[k];

    vec3 knit = base * (0.7 + 0.3 * smoothstep(0.0, 0.12, edge));
    float seam = 1.0 - smoothstep(0.0, 0.035, edge);
    knit = mix(knit, vec3(0.16, 0.04, 0.05), seam);

    vec3 N = normalize(vN);
    float light = 0.55 + 0.45 * max(dot(N, normalize(vec3(0.3, 0.8, 0.6))), 0.0);
    knit *= light;

    vec4 paint = texture2D(uPaint, vUv);
    vec3 col = mix(knit, paint.rgb * light, paint.a);
    gl_FragColor = vec4(col, 1.0);
  }
`;

interface Layer {
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  uniforms: { uTime: { value: number }; uScale: { value: THREE.Vector2 }; uPaint: { value: THREE.CanvasTexture } };
}

const layers: Layer[] = [];

// A knitted tube made by spinning a profile around the Y axis. The v coordinate runs along the
// profile by arc length, so the cells keep the same size all over the part.
function makeKnitPart(profile: THREE.Vector2[], position: THREE.Vector3, rotationZ: number): Layer {
  const geometry = new THREE.LatheGeometry(profile, 96);
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const n = profile.length;
  const cum: number[] = [0];
  for (let i = 1; i < n; i++) {
    cum.push((cum[i - 1] ?? 0) + (profile[i - 1] ?? new THREE.Vector2()).distanceTo(profile[i] ?? new THREE.Vector2()));
  }
  const total = cum[n - 1] ?? 1;
  for (let k = 0; k < uv.count; k++) {
    uv.setY(k, (cum[k % n] ?? 0) / total);
  }
  uv.needsUpdate = true;

  const radius = Math.max(...profile.map((p) => p.x));
  const canvas = document.createElement('canvas');
  canvas.width = PAINT_SIZE;
  canvas.height = PAINT_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const texture = new THREE.CanvasTexture(canvas);

  const uniforms = {
    uTime: { value: 0 },
    uScale: { value: new THREE.Vector2(2 * Math.PI * radius * 4, total * 4) },
    uPaint: { value: texture },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(position);
  mesh.rotation.z = rotationZ;
  return { mesh, canvas, ctx, texture, uniforms };
}

// Renderer, scene, camera.
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
app.replaceChildren(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0f3b2d');

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0.6, 7);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.2, 0);
controls.enableDamping = true;
controls.enabled = false; // starts in paint mode

// The sweater: a body and two sleeves.
const torso = makeKnitPart(
  [
    new THREE.Vector2(0.45, 1.3),
    new THREE.Vector2(0.6, 1.24),
    new THREE.Vector2(0.9, 1.02),
    new THREE.Vector2(1.0, 0.5),
    new THREE.Vector2(0.98, -0.2),
    new THREE.Vector2(1.02, -1.2),
  ],
  new THREE.Vector3(0, 0, 0),
  0,
);
const sleeveProfile = [
  new THREE.Vector2(0.34, 0.9),
  new THREE.Vector2(0.36, 0.5),
  new THREE.Vector2(0.3, 0.0),
  new THREE.Vector2(0.26, -0.6),
  new THREE.Vector2(0.28, -0.85),
];
const rightSleeve = makeKnitPart(sleeveProfile, new THREE.Vector3(1.02, 0.3, 0), 0.35);
const leftSleeve = makeKnitPart(sleeveProfile, new THREE.Vector3(-1.02, 0.3, 0), -0.35);

for (const layer of [torso, rightSleeve, leftSleeve]) {
  layers.push(layer);
  scene.add(layer.mesh);
}
const meshes = layers.map((l) => l.mesh);

// Painting.
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let mode: 'paint' | 'orbit' = 'paint';
let painting = false;
let last: { layer: Layer; p: Point } | null = null;

function pick(event: PointerEvent): { layer: Layer; p: Point } | null {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(meshes, false)[0];
  if (!hit || !hit.uv) return null;
  const layer = layers.find((l) => l.mesh === hit.object);
  if (!layer) return null;
  return { layer, p: uvToCanvas(hit.uv.x, hit.uv.y) };
}

function stroke(layer: Layer, from: Point | null, to: Point): void {
  const ctx = layer.ctx;
  const width = parseBrushSize(sizeInput?.value ?? '');
  ctx.strokeStyle = colorInput?.value ?? '#f6ecd6';
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const segment of strokePlan(from, to)) {
    ctx.beginPath();
    if (segment.kind === 'dot') {
      ctx.arc(segment.at.x, segment.at.y, width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(segment.from.x, segment.from.y);
      ctx.lineTo(segment.to.x, segment.to.y);
      ctx.stroke();
    }
  }
  layer.texture.needsUpdate = true;
}

renderer.domElement.addEventListener('pointerdown', (event) => {
  if (mode !== 'paint') return;
  const hit = pick(event);
  renderer.domElement.setPointerCapture(event.pointerId);
  if (!hit) {
    last = null;
    return;
  }
  painting = true;
  stroke(hit.layer, null, hit.p);
  last = hit;
});

renderer.domElement.addEventListener('pointermove', (event) => {
  if (!painting) return;
  const hit = pick(event);
  if (!hit) {
    last = null;
    return;
  }
  if (last && last.layer === hit.layer) {
    stroke(hit.layer, last.p, hit.p);
  } else {
    stroke(hit.layer, null, hit.p);
  }
  last = hit;
});

const endStroke = (): void => {
  painting = false;
  last = null;
};
renderer.domElement.addEventListener('pointerup', endStroke);
renderer.domElement.addEventListener('pointercancel', endStroke);

modeButton.addEventListener('click', () => {
  mode = mode === 'paint' ? 'orbit' : 'paint';
  controls.enabled = mode === 'orbit';
  modeButton.textContent = mode === 'paint' ? 'Mode: paint' : 'Mode: orbit';
});

clearButton.addEventListener('click', () => {
  for (const layer of layers) {
    layer.ctx.clearRect(0, 0, PAINT_SIZE, PAINT_SIZE);
    layer.texture.needsUpdate = true;
  }
});

// Resize and animation.
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop((time: number) => {
  for (const layer of layers) layer.uniforms.uTime.value = time / 1000;
  controls.update();
  renderer.render(scene, camera);
});
