import { FIELD } from './engine.js?v=05368';

const { halfLength: L, halfWidth: W, goalHalfWidth: G } = FIELD;
const TAU = Math.PI * 2;
const FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const views = new WeakMap();
const BLUE = { rgb: '71,224,255', light: '#baf6ff', bright: '#46dbff', paint: '#229dc9', dark: '#254656', number: '01' };
const RED = { rgb: '255,123,93', light: '#ffd4be', bright: '#ff8063', paint: '#ca5348', dark: '#573632', number: '02' };
const LIME = '#e6ff8d';
const DECK_X = L + 1.84;
const DECK_Y = W + 0.84;
const clamp = (n, low, high) => Math.min(high, Math.max(n, low));
const rgba = (kit, alpha) => `rgba(${kit.rgb},${alpha})`;

// One fixed camera per viewport. At z=0 the projection is a homography, so
// clicking a painted point recovers its field coordinates without ray marching.
function camera(width, height) {
  const aspect = width / height;
  const sin = clamp(0.45 + (aspect - 1.23) * 0.33, 0.44, 0.67) + clamp((aspect - 2.2) * 0.12, 0, 0.10);
  const cos = Math.sqrt(1 - sin * sin);
  const distance = 43;
  const raw = (x, y, z = 0) => {
    const factor = distance / (distance - y * sin - z * cos);
    return [x * factor, (y * cos - z * sin) * factor];
  };
  const [left, bottom] = raw(-DECK_X, DECK_Y + 0.1, -0.94);
  const [, top] = raw(0, -DECK_Y - 0.18, 0.26);
  const scale = Math.min(width * 0.977 / (-2 * left), height * 0.85 / (bottom - top));
  const cy = height * 0.497 - (bottom + top) * scale / 2;
  return {
    scale, sin, cos, distance, cy,
    project(x, y, z = 0) {
      const [u, v] = raw(x, y, z);
      return [width / 2 + scale * u, cy + scale * v];
    },
    size(y, z = 0) { return scale * distance / (distance - y * sin - z * cos); },
  };
}

export function screenToWorld(canvas, clientX, clientY) {
  const box = canvas.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const { scale, cy, sin, cos, distance } = camera(box.width, box.height);
  const u = (clientX - box.left - box.width / 2) / scale;
  const v = (clientY - box.top - cy) / scale;
  const denominator = cos + v * sin / distance;
  if (denominator <= 0) return null;
  const y = v / denominator;
  return { x: u * (1 - y * sin / distance), y };
}

function path(ctx, points, close) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
  if (close) ctx.closePath();
}

function poly(ctx, points, fill, stroke, width = 1) {
  path(ctx, points, true);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function line(ctx, points, stroke, width = 1) {
  path(ctx, points, false);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

const footprint = (x0, y0, x1, y1, z = 0) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
const project = (view, points) => points.map(p => view.project(...p));
const surface = (ctx, view, points, fill, stroke, width) => poly(ctx, project(view, points), fill, stroke, width);
const worldLine = (ctx, view, points, color, width) => line(ctx, project(view, points), color, width);

function radial(ctx, x, y, radius, inner, outer) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  return g;
}

function disk(ctx, x, y, radius, color, edge, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  if (color) { ctx.fillStyle = color; ctx.fill(); }
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = width; ctx.stroke(); }
}

function groundArc(ctx, view, x, y, r, start, end, color, width) {
  const steps = Math.max(6, Math.ceil((end - start) * 7));
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = start + (end - start) * i / steps;
    return view.project(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
  });
  line(ctx, points, color, width);
}

function groundGlow(ctx, view, x, y, rx, ry, inside, outside) {
  const size = view.size(y);
  ctx.save();
  ctx.translate(...view.project(x, y));
  ctx.scale(rx * size, ry * size * view.cos);
  disk(ctx, 0, 0, 1, radial(ctx, 0, 0, 1, inside, outside));
  ctx.restore();
}

function text(ctx, value, x, y, size, color, align = 'center') {
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function plate(x, y, z, c = 0.45) {
  return [[-x + c, -y, z], [x - c, -y, z], [x, -y + c, z], [x, y - c, z],
    [x - c, y, z], [-x + c, y, z], [-x, y - c, z], [-x, -y + c, z]];
}

function platform(ctx, view) {
  const base = plate(DECK_X - 0.18, DECK_Y - 0.04, -0.84);
  const inset = plate(DECK_X - 0.16, DECK_Y - 0.02, -0.29);
  const rim = plate(DECK_X, DECK_Y, 0);
  const inner = plate(DECK_X - 0.19, DECK_Y - 0.13, 0.04);
  const edge = ['#1b332f', '#173329', '#263e34', '#315246', '#2b473b', '#315144', '#1f3d32', '#20372f'];
  const lower = ['#152622', '#152922', '#182c25', '#1d352d', '#1c3129', '#1b332c', '#142822', '#142822'];
  groundGlow(ctx, view, 0, 1.4, DECK_X + 1.2, DECK_Y + 2.7, '#010905db', '#01090500');
  ctx.save();
  const shadow = project(view, plate(DECK_X + 0.05, DECK_Y + 0.12, -0.98));
  ctx.filter = `blur(${Math.max(2, view.scale * 0.27)}px)`;
  poly(ctx, shadow, '#030a08e3');
  ctx.restore();
  for (let i = 0; i < base.length; i++) {
    const j = (i + 1) % base.length;
    surface(ctx, view, [base[i], base[j], inset[j], inset[i]], lower[i], lower[i], 0.7);
  }
  for (let i = 0; i < base.length; i++) {
    const j = (i + 1) % base.length;
    surface(ctx, view, [inset[i], inset[j], rim[j], rim[i]], edge[i], edge[i], 0.7);
  }
  surface(ctx, view, rim, '#587266', '#0d241a', Math.max(1, view.scale * 0.053));
  surface(ctx, view, inner, '#283e31', '#8aa597', Math.max(0.6, view.scale * 0.024));
  const cap = plate(DECK_X - 0.27, DECK_Y - 0.22, 0.05);
  surface(ctx, view, cap, '#1b3327', '#99b48c52', 0.8);
  for (let i = -3; i <= 3; i++) {
    const x = i * 3.36;
    const color = i < 0 ? BLUE.bright : i > 0 ? RED.bright : '#d6f584';
    worldLine(ctx, view, [[x - 0.39, DECK_Y - 0.005, -0.15], [x + 0.39, DECK_Y - 0.005, -0.15]], '#11281f', view.scale * 0.085);
    worldLine(ctx, view, [[x - 0.30, DECK_Y, -0.145], [x + 0.30, DECK_Y, -0.145]], color, Math.max(1, view.scale * 0.031));
    worldLine(ctx, view, [[x - 1.37, DECK_Y - 0.029, -0.53], [x + 1.37, DECK_Y - 0.029, -0.53]], '#64857558', 1);
  }
}

function seededNoise(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function staticPitch(ctx, view) {
  const { width, height, scale } = view;
  const bg = ctx.createRadialGradient(width * 0.49, height * 0.43, 0, width * 0.49, height * 0.43, Math.max(width, height) * 0.58);
  bg.addColorStop(0, '#2b4938');
  bg.addColorStop(0.56, '#122c21');
  bg.addColorStop(1, '#081711');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#b2e4b115';
  const grid = Math.max(9, scale * 0.49);
  for (let y = height / 2 % grid; y < height; y += grid) {
    for (let x = width / 2 % grid; x < width; x += grid) ctx.fillRect(x, y, 1, 1);
  }
  platform(ctx, view);

  const gx = L + 0.58, gy = W + 0.39;
  const paddedTurf = plate(DECK_X - 0.37, gy + 0.04, 0.022, 0.34);
  surface(ctx, view, paddedTurf, '#325439', '#0e3024', 1);
  const lawn = footprint(-gx, -gy, gx, gy, 0.024);
  const turf = ctx.createLinearGradient(...view.project(0, -gy), ...view.project(0, gy));
  turf.addColorStop(0, '#588653');
  turf.addColorStop(0.48, '#44794b');
  turf.addColorStop(1, '#285a3e');
  surface(ctx, view, lawn, turf);
  ctx.save();
  path(ctx, project(view, lawn), true);
  ctx.clip();
  for (let i = 0; i < 12; i++) {
    const x = -L + i * L / 6;
    surface(ctx, view, footprint(x, -gy, x + L / 6, gy, 0.025), i % 2 ? '#ddffb50d' : '#092b181c');
  }
  groundGlow(ctx, view, -5.8, -5.7, 11.3, 8.5, '#e3fa9830', '#e3fa9800');
  groundGlow(ctx, view, 5.7, -6.6, 11.3, 8.5, '#caee8728', '#caee8700');
  const random = seededNoise(284_402);
  const batchSize = Math.min(16000, Math.round(width * height / 24));
  for (let pass = 0; pass < 2; pass++) {
    ctx.fillStyle = pass ? '#061f122b' : '#f0ffa52b';
    ctx.beginPath();
    for (let i = 0; i < batchSize / 2; i++) {
      const x = gx * (2 * random() - 1), y = gy * (2 * random() - 1);
      const [u, v] = view.project(x, y);
      const size = scale * (0.012 + random() * 0.044);
      ctx.rect(u, v, size * 1.6, size * 0.65);
    }
    ctx.fill();
  }
  ctx.restore();

  const chalk = '#ecf4d5bc';
  const lineWidth = Math.max(0.8, scale * 0.047);
  surface(ctx, view, footprint(-L, -W, L, W), null, chalk, lineWidth);
  worldLine(ctx, view, [[0, -W], [0, W]], chalk, lineWidth);
  groundArc(ctx, view, 0, 0, 2, 0, TAU, chalk, lineWidth);
  disk(ctx, ...view.project(0, 0), Math.max(1, scale * 0.066), chalk);

  for (const side of [-1, 1]) {
    const kit = side < 0 ? BLUE : RED;
    const tint = ctx.createLinearGradient(...view.project(side * (L - 3.55), 0), ...view.project(side * L, 0));
    tint.addColorStop(0, rgba(kit, 0));
    tint.addColorStop(1, rgba(kit, 0.22));
    surface(ctx, view, footprint(side * (L - 3.55), -3.55, side * L, 3.55), tint, chalk, lineWidth);
    surface(ctx, view, footprint(side * (L - 1.4), -2.32, side * L, 2.32), null, chalk, lineWidth);
    groundArc(ctx, view, side * (L - 2.45), 0, 1.65,
      side === 1 ? 2.30 : -0.84, side === 1 ? TAU - 2.30 : 0.84, chalk, lineWidth);
    disk(ctx, ...view.project(side * (L - 2.45), 0), Math.max(1, scale * 0.057), chalk);
    for (const edge of [-1, 1]) {
      groundArc(ctx, view, side * L, edge * W, 0.36,
        edge === 1 ? (side === 1 ? Math.PI : -Math.PI / 2) : (side === 1 ? Math.PI / 2 : 0),
        edge === 1 ? (side === 1 ? Math.PI * 1.5 : 0) : (side === 1 ? Math.PI : Math.PI / 2), chalk, lineWidth);
      worldLine(ctx, view, [[side * (L + 0.15), edge * (W + 0.02)], [side * (L + 0.15), edge * (W + 0.29)],
        [side * (L - 0.21), edge * (W + 0.29)]], kit.bright, Math.max(1, scale * 0.045));
      worldLine(ctx, view, [[side * (L + 0.77), edge * 3.0], [side * (L + 0.77), edge * (W - 0.45)]], rgba(kit, 0.45), Math.max(0.7, scale * 0.026));
      for (let i = 0; i < 8; i++) {
        const x = side * (5.6 + i * 0.66), y = edge * (W + 0.28);
        worldLine(ctx, view, [[x, y], [x + side * 0.12, y + edge * 0.12]], rgba(kit, i % 3 ? 0.36 : 0.8), Math.max(0.65, scale * 0.025));
      }
    }
    text(ctx, kit.number, ...view.project(side * (L + 0.92), 3.28), Math.max(6, scale * 0.25), kit.light);
  }

  text(ctx, 'E M B O D I E D   F C', ...view.project(0, W + 0.54), Math.max(6, scale * 0.23), '#c4dfc7');
  text(ctx, 'T R A I N I N G   /   0 1', ...view.project(0, -W - 0.53), Math.max(5, scale * 0.19), '#c4dfc7');
}

function goalLayers(ctx, view, side, kit, foreground) {
  const x = L * side, back = (L + 1.28) * side, h = 1.68, low = 1.31;
  const p = (y, z) => [x, y, z];
  const b = (y, z) => [back, y, z];
  const mesh = rgba(kit, 0.37);
  const brace = rgba(kit, 0.73);
  const bar = (points, key = false) => {
    worldLine(ctx, view, points, '#0d2821e6', Math.max(1.7, view.scale * (key ? 0.146 : 0.11)));
    worldLine(ctx, view, points, key ? '#edfff3' : brace, Math.max(1, view.scale * (key ? 0.085 : 0.055)));
  };
  const wall = (edge) => {
    surface(ctx, view, [p(edge * G, 0), b(edge * G, 0), b(edge * G, low), p(edge * G, h)], rgba(kit, edge < 0 ? 0.08 : 0.042));
    for (let i = 1; i < 5; i++) {
      const t = i / 5;
      worldLine(ctx, view, [p(edge * G, h * t), b(edge * G, low * t)], mesh, Math.max(0.6, view.scale * 0.017));
      const depth = x + (back - x) * t;
      worldLine(ctx, view, [[depth, edge * G, 0], [depth, edge * G, h + (low - h) * t]], mesh, Math.max(0.6, view.scale * 0.017));
    }
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (foreground) {
    wall(1);
    bar([p(G, 0), p(G, h)], true);
    bar([p(G, 0), b(G, 0), b(G, low), p(G, h)]);
    ctx.lineCap = 'butt';
    return;
  }
  groundGlow(ctx, view, x + side * 0.52, 0, 2.0, 2.78, rgba(kit, 0.29), rgba(kit, 0));
  surface(ctx, view, [p(-G, 0), b(-G, 0), b(G, 0), p(G, 0)], '#142d29');
  const mat = ctx.createLinearGradient(...view.project(x, 0), ...view.project(back, 0));
  mat.addColorStop(0, rgba(kit, 0.26));
  mat.addColorStop(1, rgba(kit, 0.05));
  surface(ctx, view, [p(-G, 0), b(-G, 0), b(G, 0), p(G, 0)], mat);
  bar([p(-G, 0), b(-G, 0), b(G, 0)]);
  wall(-1);
  surface(ctx, view, [b(-G, 0), b(G, 0), b(G, low), b(-G, low)], rgba(kit, 0.12));
  surface(ctx, view, [p(-G, h), b(-G, low), b(G, low), p(G, h)], rgba(kit, 0.14));
  for (let i = 1; i < 13; i++) {
    const y = -G + 2 * G * i / 13;
    worldLine(ctx, view, [b(y, 0), b(y, low), p(y, h)], mesh, Math.max(0.6, view.scale * 0.017));
  }
  for (let i = 1; i < 5; i++) {
    const t = i / 5;
    worldLine(ctx, view, [b(-G, low * t), b(G, low * t)], mesh, Math.max(0.6, view.scale * 0.017));
    worldLine(ctx, view, [[x + (back - x) * t, -G, h + (low - h) * t], [x + (back - x) * t, G, h + (low - h) * t]], mesh, Math.max(0.6, view.scale * 0.017));
  }
  bar([p(-G, h), b(-G, low), b(G, low)]);
  bar([p(-G, 0), p(-G, h), p(G, h)], true);
  ctx.lineCap = 'butt';
}

function getView(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return null;
  const dpi = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
  const pixelWidth = Math.round(width * dpi), pixelHeight = Math.round(height * dpi);
  const existing = views.get(canvas);
  if (existing?.width === width && existing.height === height && existing.dpi === dpi) return existing;
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const layer = draw => {
    const cache = canvas.ownerDocument.createElement('canvas');
    cache.width = pixelWidth;
    cache.height = pixelHeight;
    const ctx = cache.getContext('2d');
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    draw(ctx);
    return cache;
  };
  const view = { ...camera(width, height), width, height, dpi, clock: null, ballRoll: 0 };
  view.backdrop = layer(ctx => staticPitch(ctx, view));
  view.goals = layer(ctx => {
    goalLayers(ctx, view, -1, BLUE, false);
    goalLayers(ctx, view, 1, RED, false);
  });
  view.goalFront = layer(ctx => {
    goalLayers(ctx, view, -1, BLUE, true);
    goalLayers(ctx, view, 1, RED, true);
  });
  views.set(canvas, view);
  return view;
}

const PANEL = { base: '#dcebe0', seam: '#152e34' };
const CARBON = { base: '#35494c', seam: '#14292c' };
const JOINT = { base: '#6b8583', seam: '#183134' };
const colors = new Map();
const robotScale = (view, actor) => Math.max(0.93, actor.radius / 0.53) *
  (1 + 0.24 * clamp((480 - view.width) / 130, 0, 1));

function lit(hex, factor) {
  const step = Math.round(factor * 25);
  const key = `${hex}:${step}`;
  if (!colors.has(key)) {
    const n = parseInt(hex.slice(1), 16);
    colors.set(key, `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map(c => clamp(Math.round(c * step / 25), 0, 255)).join(',')})`);
  }
  return colors.get(key);
}

function robotMesh(view, actor, kit, time, kickAge) {
  const size = robotScale(view, actor);
  const angle = actor.angle;
  const c = Math.cos(angle), s = Math.sin(angle);
  const speed = Math.hypot(actor.vx, actor.vy);
  const motion = Math.min(1, speed / 4.35);
  const phase = time * 17;
  const step = Math.sin(phase) * motion;
  const kick = kickAge >= 0 && kickAge < 0.23 ? Math.sin(kickAge * Math.PI / 0.23) : 0;
  const bob = Math.abs(Math.sin(phase)) * 0.053 * motion;
  const lean = motion * 0.074 + kick * 0.095;
  const shell = { base: kit.paint, seam: '#123237' };
  const faces = [];
  const toWorld = ([x, y, z]) => [actor.x + (c * x - s * y) * size, actor.y + (s * x + c * y) * size, z * size];
  const ring = (x, y, z, dx, dy, bevel) => [
    [x + dx, y - dy + bevel, z], [x + dx, y + dy - bevel, z],
    [x + dx - bevel, y + dy, z], [x - dx + bevel, y + dy, z],
    [x - dx, y + dy - bevel, z], [x - dx, y - dy + bevel, z],
    [x - dx + bevel, y - dy, z], [x + dx - bevel, y - dy, z],
  ];
  const cameraY = view.distance * view.sin;
  const cameraZ = view.distance * view.cos;
  const face = (local, nx, ny, nz, material, decal) => {
    const world = local.map(toWorld);
    const [x, y, z] = world.reduce(([sx, sy, sz], pt) => [sx + pt[0] / world.length, sy + pt[1] / world.length, sz + pt[2] / world.length], [0, 0, 0]);
    const wx = nx * c - ny * s, wy = nx * s + ny * c;
    if (-x * wx + (cameraY - y) * wy + (cameraZ - z) * nz <= 0) return;
    const light = 0.79 + nz * 0.31 - wx * 0.10 - wy * 0.16;
    faces.push({
      points: project(view, world), depth: y * view.sin + z * view.cos,
      color: lit(material.base, light), seam: material.seam, decal, light,
    });
  };
  const box = (x, y, z, dx, dy, h, bevel, material, { tip = 0, top = 1, armor, decal } = {}) => {
    const bottom = ring(x, y, z, dx, dy, bevel);
    const lid = ring(x + tip, y, z + h, dx * top, dy * top, bevel * top);
    for (let i = 0; i < bottom.length; i++) {
      const j = (i + 1) % bottom.length;
      const nx = bottom[j][1] - bottom[i][1], ny = bottom[i][0] - bottom[j][0];
      const norm = Math.hypot(nx, ny);
      face([bottom[i], bottom[j], lid[j], lid[i]], nx / norm, ny / norm, 0, armor?.[i] ?? material,
        decal && (i === 0 || i === 2 || i === 4 || i === 6) ? decal[i] : null);
    }
    face(lid, 0, 0, 1, material);
  };
  for (const side of [-1, 1]) {
    const y = side * 0.202;
    const swing = side * step;
    const strike = side > 0 ? kick : 0;
    const footX = 0.035 + swing * 0.215 + strike * 0.39;
    const footZ = 0.016 + Math.max(0, swing) * 0.086 + strike * 0.11;
    const kneeX = 0.046 + swing * 0.084 + strike * 0.24;
    box(footX, y, footZ, 0.262, 0.143, 0.135, 0.057, CARBON);
    box(footX + 0.06, y, footZ + 0.064, 0.183, 0.139, 0.141, 0.057, PANEL, { top: 0.85, armor: { 0: shell, 2: shell, 6: shell } });
    box(footX - 0.069, y, footZ + 0.17, 0.095, 0.087, 0.10, 0.03, JOINT);
    box(footX - 0.066, y, footZ + 0.23, 0.112, 0.117, 0.352 - footZ + bob,
      0.041, shell, { tip: kneeX - footX + 0.066, armor: { 0: PANEL } });
    box(kneeX, y, 0.51 + bob, 0.124, 0.127, 0.161, 0.046, JOINT);
    box(kneeX, y, 0.61 + bob, 0.134, 0.129, 0.32, 0.045, PANEL, { tip: lean - kneeX, armor: { 2: shell, 6: shell } });

    const shoulder = side * 0.413;
    const swingArm = -swing * 0.129 - strike * 0.08;
    box(lean + swingArm - 0.018, shoulder, 0.83 + bob, 0.126, 0.123, 0.19, 0.045, PANEL, { top: 0.82 });
    box(lean + swingArm - 0.001, shoulder, 1.00 + bob, 0.111, 0.110, 0.192, 0.041, shell, { tip: -swingArm * 0.48 });
    box(lean + swingArm * 0.51, shoulder, 1.17 + bob, 0.151, 0.148, 0.254, 0.058, PANEL,
      { top: 0.88, armor: { 0: shell, 2: shell, 6: shell }, decal: { 0: 'stripe', 2: 'stripe', 6: 'stripe' } });
  }
  box(lean - 0.015, 0, 0.87 + bob, 0.167, 0.259, 0.179, 0.058, CARBON);
  box(lean + 0.01, 0, 1.005 + bob, 0.209, 0.295, 0.419, 0.075, shell,
    { tip: 0.026, top: 1.09, armor: { 1: PANEL, 3: CARBON, 5: CARBON, 7: PANEL }, decal: { 0: 'core', 2: 'stripe', 4: 'vent', 6: 'stripe' } });
  box(lean + 0.032, 0, 1.419 + bob, 0.122, 0.144, 0.148, 0.041, CARBON);
  box(lean + 0.043, 0, 1.53 + bob, 0.223, 0.261, 0.292, 0.074, PANEL,
    { top: 0.98, armor: { 0: CARBON }, decal: { 0: 'visor', 2: 'ear', 4: 'vent', 6: 'ear' } });
  box(lean + 0.039, 0, 1.813 + bob, 0.213, 0.251, 0.079, 0.073, PANEL, { top: 0.8 });
  box(lean + 0.009, 0, 1.88 + bob, 0.118, 0.046, 0.018, 0.028, shell);
  return faces.sort((a, b) => a.depth - b.depth);
}

function quad(points, u0, v0, u1, v1) {
  const [a, b, c, d] = points;
  const at = (u, v) => [0, 1].map(i => (a[i] * (1 - u) + b[i] * u) * (1 - v) + (d[i] * (1 - u) + c[i] * u) * v);
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}

function drawRobot(ctx, view, actor, kit, clock, kickAge) {
  const size = view.size(actor.y);
  for (const { points, color, seam, decal, light } of robotMesh(view, actor, kit, clock, kickAge)) {
    poly(ctx, points, color, seam, Math.max(0.32, size * 0.021));
    if (decal === 'visor') {
      poly(ctx, quad(points, 0.04, 0.13, 0.96, 0.9), '#0a2026');
      poly(ctx, quad(points, 0.08, 0.52, 0.92, 0.8), '#284a53');
      poly(ctx, quad(points, 0.15, 0.36, 0.43, 0.63), kit.bright);
      poly(ctx, quad(points, 0.57, 0.36, 0.85, 0.63), kit.bright);
      poly(ctx, quad(points, 0.21, 0.50, 0.38, 0.62), kit.light);
      poly(ctx, quad(points, 0.62, 0.50, 0.79, 0.62), kit.light);
    } else if (decal === 'core') {
      poly(ctx, quad(points, 0.14, 0.19, 0.86, 0.84), lit(kit.dark, light));
      poly(ctx, quad(points, 0.25, 0.55, 0.75, 0.66), kit.light);
      poly(ctx, quad(points, 0.37, 0.37, 0.63, 0.47), kit.bright);
    } else if (decal === 'ear') {
      poly(ctx, quad(points, 0.17, 0.19, 0.81, 0.76), '#264650');
      poly(ctx, quad(points, 0.35, 0.36, 0.71, 0.61), kit.bright);
    } else if (decal === 'vent') {
      for (const i of [0.25, 0.48, 0.71]) poly(ctx, quad(points, i, 0.38, i + 0.12, 0.65), '#25474c');
    } else if (decal === 'stripe') {
      poly(ctx, quad(points, 0.18, 0.23, 0.82, 0.37), kit.light);
    }
  }
}

function robotGround(ctx, view, actor, kit, selected, hasBall) {
  const r = actor.radius;
  const size = view.size(actor.y);
  groundGlow(ctx, view, actor.x + 0.23, actor.y + 0.30, r * 2.05, r * 1.4, '#061a12c9', '#061a1200');
  groundGlow(ctx, view, actor.x + 0.04, actor.y + 0.07, r * 1.17, r * 0.96, '#03110cdb', '#03110c00');
  if (!selected && !hasBall) return;
  groundGlow(ctx, view, actor.x, actor.y, r + 0.48, r + 0.48, rgba(kit, 0.37), rgba(kit, 0));
  groundArc(ctx, view, actor.x, actor.y, r + 0.27, 0, TAU, rgba(kit, hasBall ? 0.91 : 0.68), Math.max(1, size * 0.047));
  groundArc(ctx, view, actor.x, actor.y, r + 0.38, actor.angle - 0.71, actor.angle + 0.71, kit.light, Math.max(1.4, size * 0.065));
}

function robotTag(ctx, view, actor, kit, selected, possession) {
  const [x, y] = view.project(actor.x, actor.y, robotScale(view, actor) * 2.14);
  const s = view.scale;
  const w = Math.max(14, s * 0.64) / 2, h = Math.max(9, s * 0.34) / 2;
  poly(ctx, [[x - w + 2, y - h], [x + w - 2, y - h], [x + w, y - h + 2], [x + w, y + h],
    [x - w, y + h], [x - w, y - h + 2]], selected ? '#0e2530f4' : '#2c1b1bef', rgba(kit, 0.68), 0.9);
  text(ctx, kit.number, x, y + 0.4, Math.max(6.5, s * 0.227), kit.light);
  if (possession) {
    const p = Math.max(2.5, s * 0.102);
    poly(ctx, [[x + w + p * 2, y - p], [x + w + p * 3, y], [x + w + p * 2, y + p], [x + w + p, y]],
      LIME, '#172c16', 0.75);
  }
}

function drawDestination(ctx, view, player, destination) {
  if (!destination || !Number.isFinite(destination.x) || !Number.isFinite(destination.y)) return;
  const { x, y } = destination;
  const dx = x - player.x, dy = y - player.y;
  const length = Math.hypot(dx, dy);
  const size = view.size(y);
  if (length > 1.8) {
    ctx.setLineDash([Math.max(1, size * 0.08), Math.max(2, size * 0.12)]);
    worldLine(ctx, view, [[player.x + dx / length, player.y + dy / length], [x - dx * 0.48 / length, y - dy * 0.48 / length]], '#90edff8a', Math.max(1, size * 0.03));
    ctx.setLineDash([]);
  }
  groundGlow(ctx, view, x, y, 0.58, 0.51, '#a7f7ff60', '#a7f7ff00');
  const edge = Math.max(1, size * 0.034);
  groundArc(ctx, view, x, y, 0.44, 0, TAU, '#102f37', edge * 2.4);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    groundArc(ctx, view, x, y, 0.44, a + 0.19, a + Math.PI / 2 - 0.19, BLUE.light, edge);
  }
  disk(ctx, ...view.project(x, y), Math.max(1.3, size * 0.052), BLUE.light);
}

function drawAim(ctx, view, game) {
  if (!(game.charge > 0) || !Number.isFinite(game.aimAngle)) return;
  const { player, ball, charge, aimAngle } = game;
  const ready = ball.owner === 'player';
  const origin = ready ? ball : player;
  const start = ready ? ball.radius + 0.14 : player.radius + 0.40;
  const end = start + 1.12 + 4.11 * charge;
  const c = Math.cos(aimAngle), s = Math.sin(aimAngle);
  const target = (forward, side = 0) => [origin.x + c * forward - s * side, origin.y + s * forward + c * side, 0.016];
  const [targetX, targetY] = target(end);
  const beam = ctx.createLinearGradient(...view.project(...target(start)), ...view.project(targetX, targetY));
  beam.addColorStop(0, '#dfff8300');
  beam.addColorStop(1, ready ? '#dfff837d' : '#f5f8d439');
  surface(ctx, view, [target(start, -0.06), target(end, -0.24), target(end, 0.24), target(start, 0.06)], beam);
  ctx.setLineDash([Math.max(2, view.scale * 0.18), Math.max(2, view.scale * 0.11)]);
  const color = ready ? LIME : '#dbe9ce';
  worldLine(ctx, view, [target(start), target(end)], '#163614c9', Math.max(2, view.scale * 0.094));
  worldLine(ctx, view, [target(start), target(end)], color, Math.max(1.1, view.scale * 0.041));
  ctx.setLineDash([]);
  surface(ctx, view, [target(end + 0.28), target(end - 0.02, -0.2), target(end + 0.018), target(end - 0.02, 0.20)], color, '#284021', 0.8);
  groundArc(ctx, view, player.x, player.y, player.radius + 0.52, -Math.PI / 2, Math.PI * 1.5, '#152f22c7', Math.max(2, view.scale * 0.13));
  ctx.lineCap = 'round';
  groundArc(ctx, view, player.x, player.y, player.radius + 0.52, -Math.PI / 2, -Math.PI / 2 + TAU * charge, color, Math.max(1.5, view.scale * 0.086));
  ctx.lineCap = 'butt';
}

function drawKick(ctx, view, kick, age) {
  if (!kick || age < 0 || age > 0.33) return;
  const progress = age / 0.33;
  const kit = kick.by === 'player' ? BLUE : RED;
  const c = Math.cos(kick.angle), s = Math.sin(kick.angle);
  const power = kick.power ?? 0.4;
  groundGlow(ctx, view, kick.x, kick.y, 1.25, 1.22, rgba(kit, (1 - progress) * 0.85), rgba(kit, 0));
  groundArc(ctx, view, kick.x, kick.y, 0.3 + progress * (0.56 + power * 0.55), 0, TAU, rgba(kit, (1 - progress) * 0.86), Math.max(1, view.scale * 0.050));
  for (let i = 0; i < 12; i++) {
    const side = Math.sin(i * 7.26) * (0.12 + progress * (0.50 + power * 0.47));
    const forward = 0.12 + progress * (0.55 + (i * 17 % 7) * 0.23);
    const x = kick.x + c * forward - s * side;
    const y = kick.y + s * forward + c * side;
    worldLine(ctx, view, [[x, y, 0.25], [x - c * (1 - progress) * 0.22, y - s * (1 - progress) * 0.22, 0.22]],
      rgba(kit, 0.98 - progress * 0.94), Math.max(1, view.scale * (1 - progress) * 0.064));
  }
}

function ballGround(ctx, view, ball, speed) {
  const { x, y, radius } = ball;
  groundGlow(ctx, view, x + radius * 0.33, y + radius * 0.28, radius * 1.7, radius * 1.4, '#02140de8', '#02140d00');
  if (ball.owner) {
    const kit = ball.owner === 'player' ? BLUE : RED;
    groundGlow(ctx, view, x, y, radius * 2.4, radius * 2, rgba(kit, 0.58), rgba(kit, 0));
    groundArc(ctx, view, x, y, radius * 1.53, 0, TAU, rgba(kit, 0.82), Math.max(1, view.scale * 0.035));
  }
  if (speed > 2.5 && !ball.owner) {
    const tail = Math.min(0.125, 1.95 / speed);
    const a = view.project(x - ball.vx * tail, y - ball.vy * tail, radius * 0.65);
    const b = view.project(x, y, radius * 0.85);
    const streak = ctx.createLinearGradient(...a, ...b);
    streak.addColorStop(0, '#e5fec100');
    streak.addColorStop(1, '#ecffc2a1');
    ctx.lineCap = 'round';
    line(ctx, [a, b], streak, Math.max(1, view.scale * radius * 1.2));
    ctx.lineCap = 'butt';
  }
}

function drawBall(ctx, view, ball) {
  const [x, y] = view.project(ball.x, ball.y, ball.radius);
  const r = Math.max(2.5, view.size(ball.y, ball.radius) * ball.radius * 1.08);
  const cover = ctx.createRadialGradient(x - r * 0.35, y - r * 0.42, 0, x, y, r * 1.12);
  cover.addColorStop(0, '#ffffee');
  cover.addColorStop(0.55, '#e9f3d7');
  cover.addColorStop(1, '#89a798');
  disk(ctx, x, y, r, cover, '#15322c', Math.max(0.75, r * 0.16));
  const pentagon = [];
  for (let i = 0; i < 5; i++) {
    const theta = view.ballRoll + i / 5 * TAU;
    const cx = Math.cos(theta), cy = Math.sin(theta);
    pentagon.push([x + cx * r * 0.38, y + cy * r * 0.38]);
    line(ctx, [[x + cx * r * 0.31, y + cy * r * 0.31], [x + cx * r * 0.79, y + cy * r * 0.79]], '#57756b', Math.max(0.6, r * 0.10));
    disk(ctx, x + cx * r * 0.73, y + cy * r * 0.73, r * 0.137, '#344a43');
  }
  poly(ctx, pentagon, '#253c34');
}

function drawHiddenBall(ctx, view, game, actors) {
  const { ball } = game;
  const [x, y] = view.project(ball.x, ball.y, ball.radius);
  const shadowed = actors.some(({ actor }) => {
    if (actor.y <= ball.y) return false;
    const feet = view.project(actor.x, actor.y);
    const scale = robotScale(view, actor);
    const height = feet[1] - view.project(actor.x, actor.y, 1.82 * scale)[1];
    const halfWidth = view.size(actor.y) * 0.44 * scale;
    return Math.abs(x - feet[0]) < halfWidth && y > feet[1] - height && y < feet[1] - height * 0.25;
  });
  if (!shadowed) return;
  const r = Math.max(3, view.size(ball.y) * ball.radius * 1.31);
  disk(ctx, x, y, r, '#1432258c', '#102c25', Math.max(1.8, r * 0.35));
  ctx.setLineDash([Math.max(1.6, r * 0.53), Math.max(1.0, r * 0.27)]);
  disk(ctx, x, y, r, null, '#f2ffdc', Math.max(0.8, r * 0.16));
  ctx.setLineDash([]);
  disk(ctx, x, y, r * 0.24, '#f2ffdc');
}

function drawGoalPulse(ctx, view, game) {
  if (game.phase !== 'goal') return;
  const blue = game.lastGoal === 'player';
  const kit = blue ? BLUE : RED;
  const side = blue ? 1 : -1;
  const intensity = clamp(game.phaseTime, 0, 1);
  const progress = 1 - intensity;
  const x = side * (L + 0.23);
  groundGlow(ctx, view, x, 0, 4.9, 4.1, rgba(kit, intensity * 0.62), rgba(kit, 0));
  groundArc(ctx, view, x, 0, 1.22 + progress * 2.2, blue ? 1.38 : -1.77, blue ? 4.9 : 1.77,
    rgba(kit, intensity * 0.94), Math.max(1.6, view.scale * 0.086));
  for (let i = 0; i < 28; i++) {
    const theta = 1.66 + (i * 19 % 23) / 22 * 2.94;
    const d = (0.77 + i % 5 * 0.35) * (0.44 + progress * 1.45);
    const px = x + Math.cos(theta) * d * side, py = Math.sin(theta) * d + Math.sin(i * 4.5) * 1.16;
    const z = 0.25 + (i % 5) * 0.12 + Math.sin(progress * Math.PI) * 0.67;
    worldLine(ctx, view, [[px, py, z], [px - side * 0.14, py + 0.032, z - 0.08]], rgba(kit, 0.88 * intensity), Math.max(1, view.scale * 0.048));
  }
}

export function render(canvas, game, time = 0, destination = null) {
  const view = getView(canvas);
  if (!view) return;
  const clock = game.elapsed ?? time;
  const { ball } = game;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (view.clock === null || clock < view.clock) view.ballRoll = 0;
  else view.ballRoll = (view.ballRoll + speed * (clock - view.clock) / ball.radius) % TAU;
  view.clock = clock;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(view.backdrop, 0, 0);
  ctx.drawImage(view.goals, 0, 0);
  ctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
  drawDestination(ctx, view, game.player, destination);
  drawAim(ctx, view, game);
  const kickAge = game.kick ? clock - game.kick.time : -1;
  drawKick(ctx, view, game.kick, kickAge);
  const actors = [
    { actor: game.player, kit: BLUE, team: 'player', selected: true },
    { actor: game.opponent, kit: RED, team: 'opponent', selected: false },
  ];
  for (const { actor, kit, team, selected } of actors) robotGround(ctx, view, actor, kit, selected, ball.owner === team);
  ballGround(ctx, view, ball, speed);
  const order = [...actors, { actor: ball }].sort((a, b) => a.actor.y - b.actor.y);
  for (const { actor, kit, team } of order) {
    if (kit) drawRobot(ctx, view, actor, kit, clock, game.kick?.by === team ? kickAge : -1);
    else drawBall(ctx, view, ball);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(view.goalFront, 0, 0);
  ctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
  drawGoalPulse(ctx, view, game);
  for (const { actor, kit, team, selected } of order) {
    if (kit) robotTag(ctx, view, actor, kit, selected, ball.owner === team);
  }
  drawHiddenBall(ctx, view, game, actors);
}
