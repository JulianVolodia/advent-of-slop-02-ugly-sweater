import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PAINT_SIZE, type Point, dumpFileName, parseBrushSize, strokePlan, uvToCanvas } from './paint';
import { type Part3mf, build3mf, modelFileName } from './threemf';
import { sleeveProfile, torsoProfile } from './profiles';
import { type NetPart, layoutNet, netFileName, netSvg, tileGrid } from './net';

// Ugly sweater: a knitted sweater whose knit is an animated Voronoi pattern with curved cell edges,
// drawn by a shader. Paint strokes go onto a canvas per body part; the shader mixes them over the knit.

const app = document.querySelector<HTMLElement>('#app');
const colorInput = document.querySelector<HTMLInputElement>('#color');
const sizeInput = document.querySelector<HTMLInputElement>('#size');
const modeButton = document.querySelector<HTMLButtonElement>('#mode');
const clearButton = document.querySelector<HTMLButtonElement>('#clear');
const saveFrameButton = document.querySelector<HTMLButtonElement>('#save-frame');
const savePaintButton = document.querySelector<HTMLButtonElement>('#save-paint');
const generateButton = document.querySelector<HTMLButtonElement>('#generate');
const previewImage = document.querySelector<HTMLImageElement>('#preview-img');
const previewEmpty = document.querySelector<HTMLElement>('#preview-empty');
const netSvgButton = document.querySelector<HTMLButtonElement>('#net-svg');
const printNetButton = document.querySelector<HTMLButtonElement>('#print-net');
const netPrint = document.querySelector<HTMLElement>('#net-print');
if (!netSvgButton || !printNetButton || !netPrint) {
  throw new Error('Missing page elements in index.html (#net-svg, #print-net, #net-print)');
}
if (
  !app ||
  !colorInput ||
  !sizeInput ||
  !modeButton ||
  !clearButton ||
  !saveFrameButton ||
  !savePaintButton ||
  !generateButton ||
  !previewImage ||
  !previewEmpty
) {
  throw new Error('Missing page elements in index.html (controls, #generate, #preview-img, #preview-empty)');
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
  uniform float uLit; // 1 on screen, 0 when the texture is baked for export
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
    cols[0] = vec3(0.48, 0.12, 0.18); // burgundy #7b1e2e
    cols[1] = vec3(0.12, 0.35, 0.27); // forest #1f5a45
    cols[2] = vec3(0.85, 0.64, 0.23); // mustard #d9a23a
    cols[3] = vec3(0.95, 0.90, 0.80); // oatmeal #f1e6cc
    int k = int(floor(h.x * 4.0));
    vec3 base = cols[k];

    vec3 knit = base * (0.7 + 0.3 * smoothstep(0.0, 0.12, edge));
    float seam = 1.0 - smoothstep(0.0, 0.035, edge);
    knit = mix(knit, vec3(0.165, 0.06, 0.07), seam); // dark wine seams

    vec3 N = normalize(vN);
    float light = mix(1.0, 0.55 + 0.45 * max(dot(N, normalize(vec3(0.3, 0.8, 0.6))), 0.0), uLit);
    knit *= light;

    vec4 paint = texture2D(uPaint, vUv);
    vec3 col = mix(knit, paint.rgb * light, paint.a);
    gl_FragColor = vec4(col, 1.0);
  }
`;

interface Layer {
  name: string;
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  uniforms: {
    uTime: { value: number };
    uScale: { value: THREE.Vector2 };
    uPaint: { value: THREE.CanvasTexture };
    uLit: { value: number };
  };
}

const layers: Layer[] = [];

// A knitted tube made by spinning a profile around the Y axis. The v coordinate runs along the
// profile by arc length, so the cells keep the same size all over the part.
function makeKnitPart(name: string, profile: THREE.Vector2[], position: THREE.Vector3, rotationZ: number): Layer {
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
    uLit: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(position);
  // The lathe starts its UV seam facing +Z (the camera). Turning the part half a revolution puts the seam
  // on the back. Turning by PI first flips the tilt, so the tilt sign is flipped too to keep the shape.
  mesh.rotation.set(0, Math.PI, -rotationZ);
  return { name, mesh, canvas, ctx, texture, uniforms };
}

// Renderer, scene, camera.
// preserveDrawingBuffer keeps the last frame readable, so "Save frame" can export it from a click.
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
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
  'torso',
  torsoProfile.map((p) => new THREE.Vector2(p.r, p.y)),
  new THREE.Vector3(0, 0, 0),
  0,
);
const sleeveVectors = sleeveProfile.map((p) => new THREE.Vector2(p.r, p.y));
const rightSleeve = makeKnitPart('right-sleeve', sleeveVectors, new THREE.Vector3(1.02, 0.3, 0), 0.35);
const leftSleeve = makeKnitPart('left-sleeve', sleeveVectors, new THREE.Vector3(-1.02, 0.3, 0), -0.35);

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

// Saving. A saved file is a download, made from the canvas data at the moment of the click.
function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
  });
}

// Saves the frame as it is on screen right now, animation included.
saveFrameButton.addEventListener('click', () => {
  renderer.render(scene, camera);
  void toPngBlob(renderer.domElement).then((blob) => {
    download(blob, dumpFileName('frame', 'sweater', new Date()));
  });
});

// Saves the paint texture of each part, without the knit.
savePaintButton.addEventListener('click', () => {
  const now = new Date();
  for (const layer of layers) {
    void toPngBlob(layer.canvas).then((blob) => {
      download(blob, dumpFileName('paint', layer.name, now));
    });
  }
});

// Generating. The texture of a part is the knit with the paint on top, rendered once in UV space,
// so the image lines up with the model's UV coordinates. Lighting is off, so the colours are the true ones.
const bakeVertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN; // the knit shader reads it; unused when lighting is off
  void main() {
    vUv = uv;
    vN = vec3(0.0, 0.0, 1.0);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const bakeGeometry = new THREE.PlaneGeometry(2, 2);
const bakeScene = new THREE.Scene();
const bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// Returns the baked texture as a PNG. The GL framebuffer starts at the bottom, so the rows are flipped.
function bakeTexture(layer: Layer): Promise<Blob> {
  const target = new THREE.WebGLRenderTarget(PAINT_SIZE, PAINT_SIZE);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: layer.uniforms.uTime.value },
      uScale: { value: layer.uniforms.uScale.value },
      uPaint: { value: layer.uniforms.uPaint.value },
      uLit: { value: 0 },
    },
    vertexShader: bakeVertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(bakeGeometry, material);
  bakeScene.add(quad);
  renderer.setRenderTarget(target);
  renderer.render(bakeScene, bakeCamera);
  renderer.setRenderTarget(null);

  const pixels = new Uint8Array(PAINT_SIZE * PAINT_SIZE * 4);
  renderer.readRenderTargetPixels(target, 0, 0, PAINT_SIZE, PAINT_SIZE, pixels);
  bakeScene.remove(quad);
  material.dispose();
  target.dispose();

  const row = PAINT_SIZE * 4;
  const flipped = new Uint8ClampedArray(pixels.length);
  for (let y = 0; y < PAINT_SIZE; y++) {
    flipped.set(pixels.subarray((PAINT_SIZE - 1 - y) * row, (PAINT_SIZE - y) * row), y * row);
  }
  const canvas = document.createElement('canvas');
  canvas.width = PAINT_SIZE;
  canvas.height = PAINT_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('2D canvas is not available'));
  ctx.putImageData(new ImageData(flipped, PAINT_SIZE, PAINT_SIZE), 0, 0);
  return toPngBlob(canvas);
}

// The part's mesh in world units, with its UV coordinates and triangles.
function partMesh(layer: Layer): Omit<Part3mf, 'name' | 'texturePng'> {
  layer.mesh.updateMatrix();
  const geometry = layer.mesh.geometry as THREE.BufferGeometry;
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const vertices: number[] = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(layer.mesh.matrix);
    vertices.push(point.x, point.y, point.z);
  }
  const uvs: number[] = [];
  for (let i = 0; i < uv.count; i++) uvs.push(uv.getX(i), uv.getY(i));
  const index = geometry.getIndex();
  const triangles: number[] = [];
  const count = index ? index.count : position.count;
  for (let i = 0; i < count; i++) triangles.push(index ? index.getX(i) : i);
  return { vertices, triangles, uvs };
}

const preview: HTMLImageElement = previewImage;
const emptyNote: HTMLElement = previewEmpty;
const generate_: HTMLButtonElement = generateButton;

function showPreview(blob: Blob): void {
  if (preview.src) URL.revokeObjectURL(preview.src);
  preview.src = URL.createObjectURL(blob);
  preview.hidden = false;
  emptyNote.hidden = true;
}

async function generate(): Promise<void> {
  generate_.disabled = true;
  try {
    const stamp = new Date();
    const textures: Blob[] = [];
    for (const layer of layers) textures.push(await bakeTexture(layer));

    const parts: Part3mf[] = [];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      const blob = textures[i];
      if (!layer || !blob) throw new Error('Missing layer or texture');
      parts.push({ name: layer.name, ...partMesh(layer), texturePng: new Uint8Array(await blob.arrayBuffer()) });
    }
    download(new Blob([new Uint8Array(build3mf(parts))], { type: 'model/3mf' }), modelFileName(stamp));

    // The preview is the three textures, one under the other, as they are in the model.
    const sheet = document.createElement('canvas');
    sheet.width = PAINT_SIZE;
    sheet.height = PAINT_SIZE * layers.length;
    const ctx = sheet.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    for (let i = 0; i < textures.length; i++) {
      const blob = textures[i];
      if (!blob) continue;
      ctx.drawImage(await createImageBitmap(blob), 0, i * PAINT_SIZE);
    }
    showPreview(await toPngBlob(sheet));
  } finally {
    generate_.disabled = false;
  }
}

generate_.addEventListener('click', () => {
  generate().catch((error: unknown) => {
    console.error(error);
  });
});

// Papercraft net: the same profiles as the model, flattened to real size in millimetres.
const NET_PARTS: NetPart[] = [
  { name: 'torso', profile: torsoProfile },
  { name: 'right-sleeve', profile: sleeveProfile },
  { name: 'left-sleeve', profile: sleeveProfile },
];
// The printable area of an A4 page with a 10 mm margin.
const PRINT_WIDTH = 190;
const PRINT_HEIGHT = 277;

const netButton: HTMLButtonElement = netSvgButton;
const printButton: HTMLButtonElement = printNetButton;
const printSheet: HTMLElement = netPrint;

netButton.addEventListener('click', () => {
  const net = layoutNet(NET_PARTS);
  download(new Blob([netSvg(net)], { type: 'image/svg+xml' }), netFileName(new Date()));
});

// One A4 page per window of the net. The sheet is hidden on screen and shown only by the print dialog.
printButton.addEventListener('click', () => {
  const net = layoutNet(NET_PARTS);
  const { cols, rows } = tileGrid(net.width, net.height, PRINT_WIDTH, PRINT_HEIGHT);
  const pages: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const view = { x: c * PRINT_WIDTH, y: r * PRINT_HEIGHT, width: PRINT_WIDTH, height: PRINT_HEIGHT };
      pages.push(
        `<section class="print-page">${netSvg(net, view)}` +
          `<p class="page-label">Page ${r + 1}.${c + 1} of ${rows}×${cols}. Line up the edges with the neighbouring pages.</p>` +
          `</section>`,
      );
    }
  }
  printSheet.innerHTML = pages.join('');
  printSheet.dataset.pages = String(pages.length);
  window.print();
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
