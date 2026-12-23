import { FIELD } from './engine.js';

const { halfLength: HALF_LENGTH, halfWidth: HALF_WIDTH, goalHalfWidth: GOAL } = FIELD;
const VIEW_WIDTH = HALF_LENGTH * 2 + 3.8;
const VIEW_HEIGHT = HALF_WIDTH * 2 + 2.6;
const TAU = Math.PI * 2;
const caches = new WeakMap();
const mono = 'ui-monospace, SFMono-Regular, Menlo, monospace';

const BLUE = { hue: '#50e3ff', light: '#c2f9ff', body: '#28b3db', dark: '#126589', ink: '#0a2a3e', rgb: '80,227,255', number: '01' };
const RED = { hue: '#ff826c', light: '#ffe0c2', body: '#e95646', dark: '#993c37', ink: '#3b1b21', rgb: '255,130,108', number: '02' };

function camera(width, height) {
  return { x: width / 2, y: height / 2, scale: Math.min(width / VIEW_WIDTH, height / VIEW_HEIGHT) };
}

export function screenToWorld(canvas, clientX, clientY) {
  const box = canvas.getBoundingClientRect();
  const view = camera(box.width, box.height);
  if (!view.scale) return { x: 0, y: 0 };
  return {
    x: (clientX - box.left - view.x) / view.scale,
    y: (clientY - box.top - view.y) / view.scale,
  };
}

function round(ctx, x, y, w, h, r, fill, stroke, lineWidth = 0.035) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lineWidth; ctx.strokeStyle = stroke; ctx.stroke(); }
}

function polygon(ctx, points, fill, stroke, lineWidth = 0.035) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lineWidth; ctx.strokeStyle = stroke; ctx.stroke(); }
}

function circle(ctx, x, y, r, fill, stroke, lineWidth = 0.035) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lineWidth; ctx.strokeStyle = stroke; ctx.stroke(); }
}

function segment(ctx, x, y, x2, y2, color, lineWidth = 0.035) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function label(ctx, text, x, y, color, size = 0.27, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${mono}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function radial(ctx, x, y, r, inside, outside) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
  glow.addColorStop(0, inside);
  glow.addColorStop(1, outside);
  return glow;
}

function seededNoise(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function staticPitch(ctx, width, height) {
  const view = camera(width, height);
  const arena = ctx.createRadialGradient(width * 0.46, height * 0.46, width * 0.12, width * 0.49, height * 0.5, Math.max(width, height) * 0.63);
  arena.addColorStop(0, '#233c32');
  arena.addColorStop(1, '#0b1815');
  ctx.fillStyle = arena;
  ctx.fillRect(0, 0, width, height);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);

  for (let y = -Math.ceil(view.y / view.scale); y <= view.y / view.scale; y += 0.42) {
    for (let x = -Math.ceil(view.x / view.scale); x <= view.x / view.scale; x += 0.42) {
      ctx.fillStyle = '#b9ffd214';
      ctx.fillRect(x, y, 0.023, 0.023);
    }
  }

  round(ctx, -13.22, -7.52, 26.44, 15.31, 0.3, '#06120ecc');
  round(ctx, -13.22, -7.69, 26.44, 15.38, 0.3, '#263b31', '#577464', 0.032);
  round(ctx, -13.1, -7.57, 26.2, 15.14, 0.24, '#10271c', '#0b1914', 0.07);
  round(ctx, -12.84, -7.46, 25.68, 14.92, 0.18, '#233d2c', '#799b6d44', 0.025);

  const turfX = -12.08;
  const turfY = -7.09;
  const turfW = 24.16;
  const turfH = 14.18;
  ctx.save();
  ctx.beginPath();
  ctx.rect(turfX, turfY, turfW, turfH);
  ctx.clip();
  const grass = ctx.createLinearGradient(0, turfY, 0, -turfY);
  grass.addColorStop(0, '#365e43');
  grass.addColorStop(0.44, '#2c5941');
  grass.addColorStop(1, '#214632');
  ctx.fillStyle = grass;
  ctx.fillRect(turfX, turfY, turfW, turfH);

  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 ? '#b0e59f10' : '#03190d16';
    ctx.fillRect(-HALF_LENGTH + i * 2, turfY, 2, turfH);
  }

  const random = seededNoise(928_115);
  for (let i = 0; i < 23_000; i++) {
    const x = turfX + turfW * random();
    const y = turfY + turfH * random();
    ctx.fillStyle = i % 3 === 0 ? '#071b10' : '#d0efac';
    ctx.globalAlpha = 0.025 + random() * 0.09;
    ctx.fillRect(x, y, 0.015 + random() * 0.035, 0.014 + random() * 0.041);
  }
  ctx.globalAlpha = 1;

  ctx.fillStyle = radial(ctx, -7.7, -6.9, 14, '#beed831f', '#beed8300');
  ctx.fillRect(turfX, turfY, turfW, turfH);
  ctx.fillStyle = radial(ctx, 7.4, -7.4, 13, '#deffb326', '#deffb300');
  ctx.fillRect(turfX, turfY, turfW, turfH);

  const vignette = ctx.createRadialGradient(0, 0, 5.6, 0, 0, 14.6);
  vignette.addColorStop(0, '#040f0900');
  vignette.addColorStop(1, '#040f0960');
  ctx.fillStyle = vignette;
  ctx.fillRect(turfX, turfY, turfW, turfH);
  ctx.restore();

  const chalk = '#e0f5ce9c';
  ctx.strokeStyle = chalk;
  ctx.lineWidth = 0.054;
  ctx.strokeRect(-HALF_LENGTH, -HALF_WIDTH, HALF_LENGTH * 2, HALF_WIDTH * 2);
  segment(ctx, 0, -HALF_WIDTH, 0, HALF_WIDTH, chalk, 0.054);
  circle(ctx, 0, 0, 2, null, chalk, 0.054);
  circle(ctx, 0, 0, 0.073, chalk);

  for (const side of [-1, 1]) {
    const kit = side < 0 ? BLUE : RED;
    ctx.save();
    ctx.scale(side, 1);
    const tint = ctx.createLinearGradient(8.45, 0, 12, 0);
    tint.addColorStop(0, `rgba(${kit.rgb},0.02)`);
    tint.addColorStop(1, `rgba(${kit.rgb},0.12)`);
    ctx.fillStyle = tint;
    ctx.fillRect(8.45, -3.55, 3.55, 7.10);
    ctx.strokeStyle = chalk;
    ctx.lineWidth = 0.054;
    ctx.strokeRect(8.45, -3.55, 3.55, 7.10);
    ctx.strokeRect(10.6, -2.26, 1.4, 4.52);
    circle(ctx, 9.55, 0, 0.072, chalk);
    ctx.beginPath();
    ctx.arc(9.55, 0, 1.65, 2.3, TAU - 2.3);
    ctx.stroke();
    for (const corner of [-1, 1]) {
      ctx.save();
      ctx.scale(1, corner);
      ctx.beginPath();
      ctx.arc(12, 7, 0.33, Math.PI, Math.PI * 1.5);
      ctx.stroke();
      segment(ctx, 12.2, 7.09, 12.6, 7.09, kit.hue, 0.073);
      segment(ctx, 12.6, 7.09, 12.6, 6.70, kit.hue, 0.073);
      ctx.restore();
    }
    ctx.restore();
    drawNet(ctx, side, kit);

    for (const edge of [-1, 1]) {
      const end = side * 12.4;
      const railGradient = ctx.createLinearGradient(side * 2.3, 0, end, 0);
      railGradient.addColorStop(0, `rgba(${kit.rgb},.04)`);
      railGradient.addColorStop(0.74, `rgba(${kit.rgb},.32)`);
      railGradient.addColorStop(1, kit.hue);
      segment(ctx, side * 2.3, edge * 7.29, end, edge * 7.29, railGradient, 0.034);
      for (let i = 0; i < 10; i++) {
        const x = side * (5.5 + i * 0.47);
        segment(ctx, x, edge * 7.29, x + side * 0.11, edge * 7.40, `rgba(${kit.rgb},${i % 3 === 0 ? 0.38 : 0.17})`, 0.032);
      }
    }
  }

  for (const edge of [-1, 1]) {
    for (let i = -10; i <= 10; i++) {
      segment(ctx, i * 1.18, edge * 7.55, i * 1.18, edge * (i % 5 === 0 ? 7.67 : 7.61), '#a4c5ac66', 0.026);
    }
  }
  label(ctx, 'FIELD / 01', 0, -7.29, '#bad6bc', 0.205, 'center');
  label(ctx, 'E M B O D I E D   F C', 0, 7.31, '#c7dec7', 0.223, 'center');
}

function drawNet(ctx, side, kit) {
  ctx.save();
  ctx.scale(side, 1);
  const rim = 12.82;
  const back = 12.78;
  const tone = `rgba(${kit.rgb},.37)`;
  circle(ctx, 12.38, 0, 3.3, radial(ctx, 12.38, 0, 3.3, `rgba(${kit.rgb},.10)`, `rgba(${kit.rgb},0)`));
  polygon(ctx, [12, -GOAL - 0.06, rim + 0.11, -1.85, rim + 0.11, 1.99, 12, GOAL + 0.22], '#06130faa');
  polygon(ctx, [12, -GOAL, back, -1.82, back, 1.82, 12, GOAL], `rgba(${kit.rgb},.18)`, tone, 0.045);
  for (let i = 1; i < 4; i++) {
    const t = i / 4;
    const x = 12 + (back - 12) * t;
    const y = GOAL + (1.82 - GOAL) * t;
    segment(ctx, x, -y, x, y, tone, 0.023);
  }
  for (let i = 1; i < 14; i++) {
    const f = -1 + i / 7;
    segment(ctx, 12, GOAL * f, back, 1.82 * f, tone, 0.021);
  }
  segment(ctx, 12, -GOAL, back, -1.82, kit.hue, 0.04);
  segment(ctx, back, -1.82, back, 1.82, kit.hue, 0.04);
  segment(ctx, back, 1.82, 12, GOAL, kit.hue, 0.04);
  for (const y of [-GOAL, GOAL]) {
    circle(ctx, 12, y, 0.126, `rgba(${kit.rgb},.25)`);
    circle(ctx, 12, y, 0.074, '#f3fce3', kit.ink, 0.018);
  }
  ctx.restore();
}

function getView(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return null;
  const dpi = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
  const pixelWidth = Math.round(width * dpi);
  const pixelHeight = Math.round(height * dpi);
  let view = caches.get(canvas);
  if (view?.width === pixelWidth && view.height === pixelHeight) return view;
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const backdrop = canvas.ownerDocument.createElement('canvas');
  backdrop.width = pixelWidth;
  backdrop.height = pixelHeight;
  staticPitch(backdrop.getContext('2d'), pixelWidth, pixelHeight);
  view = {
    width: pixelWidth, height: pixelHeight, backdrop,
    clock: null, ballRoll: 0, ...camera(pixelWidth, pixelHeight),
  };
  caches.set(canvas, view);
  return view;
}

function shadow(ctx, x, y, w, h, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w, h);
  circle(ctx, 0, 0, 1, radial(ctx, 0, 0, 1, `rgba(1,10,6,${alpha})`, '#010a0600'));
  ctx.restore();
}

function stride(actor, time) {
  const speed = Math.hypot(actor.vx, actor.vy);
  return Math.sin(time * 16) * Math.min(1, speed / 4.9) * 0.145;
}

function drawRobot(ctx, actor, kit, time, selected, hasBall, kickAge) {
  const step = stride(actor, time);
  const size = actor.radius / 0.44;
  const kicking = kickAge >= 0 && kickAge < 0.2 ? Math.sin(kickAge / 0.2 * Math.PI) * 0.39 : 0;
  const radius = actor.radius + 0.25;
  shadow(ctx, actor.x + 0.10, actor.y + 0.14, 0.82 * size, 0.62 * size, 0.8);
  if (selected || hasBall) {
    circle(ctx, actor.x, actor.y, radius, `rgba(${kit.rgb},.09)`, `rgba(${kit.rgb},.64)`, 0.046);
  }

  ctx.save();
  ctx.translate(actor.x, actor.y);
  ctx.rotate(actor.angle);
  if (selected) {
    ctx.beginPath();
    ctx.arc(0, 0, radius + 0.074, -0.93, 0.93);
    ctx.strokeStyle = kit.light;
    ctx.lineWidth = 0.059;
    ctx.stroke();
  }
  ctx.scale(size, size);

  for (const s of [-1, 1]) {
    const leg = s * step + (s === 1 ? kicking : 0);
    const arm = -s * step * 0.85;
    const footY = s > 0 ? 0.145 : -0.335;
    const shoulderY = s > 0 ? 0.255 : -0.455;
    round(ctx, -0.54 + leg, footY, 0.47, 0.19, 0.045, kit.ink, '#071a1b', 0.045);
    round(ctx, -0.51 + leg, footY, 0.43, 0.14, 0.04, kit.dark, null);
    round(ctx, -0.49 + leg, footY + 0.025, 0.17, 0.092, 0.022, kit.body, null);
    segment(ctx, -0.43 + leg, footY + 0.035, -0.43 + leg, footY + 0.109, kit.light, 0.021);
    circle(ctx, -0.12 + arm, s * 0.36, 0.142, kit.ink, '#071a1b', 0.044);
    round(ctx, -0.25 + arm, shoulderY, 0.31, 0.2, 0.06, kit.dark, null);
    round(ctx, -0.22 + arm, shoulderY, 0.21, 0.149, 0.044, kit.body, kit.light, 0.019);
    round(ctx, 0.01 + arm, shoulderY + 0.023, 0.13, 0.151, 0.045, '#c4d9d6', kit.ink, 0.031);
  }

  const jacket = ctx.createLinearGradient(-0.31, 0.28, 0.25, -0.24);
  jacket.addColorStop(0, kit.dark);
  jacket.addColorStop(0.44, kit.body);
  jacket.addColorStop(1, kit.light);
  polygon(ctx, [-0.36, -0.18, -0.1, -0.32, 0.18, -0.25, 0.275, -0.13, 0.275, 0.13, 0.18, 0.25, -0.1, 0.32, -0.36, 0.18], jacket, kit.ink, 0.055);
  round(ctx, -0.30, -0.193, 0.25, 0.386, 0.053, kit.dark, kit.ink, 0.021);
  for (const slot of [-0.092, 0, 0.092]) {
    segment(ctx, -0.275, slot, -0.234, slot, kit.hue, 0.031);
  }
  polygon(ctx, [-0.01, -0.179, 0.21, -0.192, 0.351, -0.126, 0.365, 0.124, 0.218, 0.193, -0.014, 0.176, -0.057, 0], '#deebe3', kit.ink, 0.044);
  polygon(ctx, [0.2, -0.139, 0.35, -0.102, 0.356, 0.104, 0.2, 0.138, 0.171, 0], kit.ink, null);
  segment(ctx, 0.314, -0.075, 0.314, 0.075, kit.hue, 0.048);
  segment(ctx, 0.031, -0.11, 0.121, -0.11, '#ffffff', 0.022);
  ctx.restore();

  const labelY = actor.y - radius - 0.43;
  round(ctx, actor.x - 0.34, labelY - 0.13, 0.68, 0.28, 0.072, '#071a1de0', `rgba(${kit.rgb},.67)`, 0.023);
  label(ctx, kit.number, actor.x, labelY + 0.019, kit.light, 0.215, 'center', 700);
}

function drawAim(ctx, game) {
  if (!(game.charge > 0)) return;
  const { player, ball, charge, aimAngle } = game;
  const isReady = ball.owner === 'player';
  const origin = isReady ? ball : player;
  const start = isReady ? ball.radius + 0.14 : player.radius + 0.40;
  const end = start + 1.16 + 4.0 * charge;
  const color = isReady ? '#dbfb80' : '#c5d7c1';
  ctx.save();
  ctx.translate(origin.x, origin.y);
  ctx.rotate(aimAngle);
  const beam = ctx.createLinearGradient(start, 0, end, 0);
  beam.addColorStop(0, '#bde96b00');
  beam.addColorStop(1, isReady ? '#e4ff882c' : '#c5d7c116');
  polygon(ctx, [start, -0.09, end, -0.23, end, 0.23, start, 0.09], beam);
  ctx.setLineDash([0.19, 0.16]);
  segment(ctx, start, 0, end, 0, color, 0.041);
  ctx.setLineDash([]);
  polygon(ctx, [end + 0.27, 0, end - 0.08, -0.17, end - 0.02, 0, end - 0.08, 0.17], color);
  ctx.restore();
  const radius = player.radius + 0.43;
  ctx.beginPath();
  ctx.arc(player.x, player.y, radius, -Math.PI / 2, -Math.PI / 2 + TAU * charge);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.083;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function drawKick(ctx, kick, age) {
  const life = 0.35;
  if (!kick || age < 0 || age > life) return;
  const progress = age / life;
  const kit = kick.by === 'player' ? BLUE : RED;
  ctx.save();
  ctx.translate(kick.x, kick.y);
  ctx.rotate(kick.angle);
  for (let i = 0; i < 11; i++) {
    const oscillation = Math.sin(i * 7.26);
    const x = (0.4 + ((i * 17) % 7) * 0.16) * progress;
    const y = oscillation * (0.15 + progress * (0.48 + kick.power * 0.46));
    circle(ctx, x, y, 0.046 * (1 - progress * 0.8), `rgba(${kit.rgb},${1 - progress})`);
  }
  circle(ctx, 0, 0, 0.22 + progress * (0.54 + kick.power * 0.5), null, `rgba(${kit.rgb},${(1 - progress) * 0.72})`, 0.041);
  ctx.restore();
}

function drawBall(ctx, ball, roll, speed) {
  const r = ball.radius * 1.08;
  if (speed > 2 && !ball.owner) {
    const tail = Math.min(0.11, 1.85 / speed);
    const x = ball.x - ball.vx * tail;
    const y = ball.y - ball.vy * tail;
    const streak = ctx.createLinearGradient(x, y, ball.x, ball.y);
    streak.addColorStop(0, '#e6f9c400');
    streak.addColorStop(1, '#e6f9c490');
    ctx.lineCap = 'round';
    segment(ctx, x, y, ball.x, ball.y, streak, r * 1.02);
    ctx.lineCap = 'butt';
  }
  shadow(ctx, ball.x + r * 0.2, ball.y + r * 0.42, r * 1.55, r * 1.17, 0.85);
  ctx.save();
  ctx.translate(ball.x, ball.y);
  const cover = ctx.createLinearGradient(-r * 0.62, -r, r * 0.52, r);
  cover.addColorStop(0, '#fffdeb');
  cover.addColorStop(0.61, '#e7f1d9');
  cover.addColorStop(1, '#a2bfae');
  circle(ctx, 0, 0, r, cover, '#091d18', 0.047);
  ctx.rotate(roll);
  const pentagon = [];
  for (let i = 0; i < 5; i++) {
    const angle = i / 5 * TAU;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    pentagon.push(x * r * 0.39, y * r * 0.39);
    segment(ctx, x * r * 0.32, y * r * 0.32, x * r * 0.86, y * r * 0.86, '#658075', r * 0.105);
    circle(ctx, x * r * 0.77, y * r * 0.77, r * 0.137, '#304840');
  }
  polygon(ctx, pentagon, '#243b35');
  ctx.restore();
}

function drawGoalPulse(ctx, game) {
  if (game.phase !== 'goal') return;
  const scorer = game.lastGoal === 'player';
  const kit = scorer ? BLUE : RED;
  const side = scorer ? 1 : -1;
  const intensity = Math.max(0, Math.min(1, game.phaseTime));
  circle(ctx, side * 12.15, 0, 4.2, radial(ctx, side * 12.15, 0, 4.2, `rgba(${kit.rgb},${0.56 * intensity})`, `rgba(${kit.rgb},0)`));
  const start = scorer ? 12 : -12;
  ctx.save();
  ctx.translate(start, 0);
  ctx.scale(side, 1);
  const progress = 1 - intensity;
  for (let i = 0; i < 26; i++) {
    const offset = (i * 19 % 23) / 22;
    const angle = 1.5 + offset * 3.15;
    const distance = (0.8 + i % 5 * 0.25) * (0.35 + progress * 1.66);
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance + Math.sin(i * 4.5) * 1.34;
    const line = 0.07 + (i % 3) * 0.021;
    segment(ctx, x, y, x - line, y + line * 0.3, `rgba(${kit.rgb},${0.8 * intensity})`, 0.035);
  }
  ctx.restore();
}

export function render(canvas, game, time = 0) {
  const view = getView(canvas);
  if (!view) return;
  const clock = game.elapsed ?? time;
  const speed = Math.hypot(game.ball.vx, game.ball.vy);
  if (view.clock === null || clock < view.clock) {
    view.ballRoll = 0;
  } else {
    view.ballRoll = (view.ballRoll + speed * (clock - view.clock) / game.ball.radius) % TAU;
  }
  view.clock = clock;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(view.backdrop, 0, 0);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
  drawGoalPulse(ctx, game);
  drawAim(ctx, game);
  const kickAge = game.kick ? clock - game.kick.time : -1;
  drawKick(ctx, game.kick, kickAge);
  const blue = [game.player, BLUE, true, 'player'];
  const red = [game.opponent, RED, false, 'opponent'];
  const actors = game.player.y <= game.opponent.y ? [blue, red] : [red, blue];
  for (const [actor, kit, selected, team] of actors) {
    drawRobot(ctx, actor, kit, clock, selected, game.ball.owner === team, game.kick?.by === team ? kickAge : -1);
  }
  drawBall(ctx, game.ball, view.ballRoll, speed);
}
