import { FIELD, cancelShot, createGame, resetGame, step } from './engine.js?v=05368';
import { render, screenToWorld } from './render.js?v=05368';

const arena = document.querySelector('.arena');
const pitch = document.querySelector('#pitch');
const clock = document.querySelector('#clock');
const score = document.querySelector('#score');
const blueScore = document.querySelector('#blue-score');
const redScore = document.querySelector('#red-score');
const note = document.querySelector('#match-note');
const overlay = document.querySelector('#match-overlay');
const overlayLabel = document.querySelector('#overlay-label');
const overlayTitle = document.querySelector('#overlay-title');
const overlayDetail = document.querySelector('#overlay-detail');
const resume = document.querySelector('#resume');
const pause = document.querySelector('#pause');
const pauseLabel = pause.querySelector('span');
const pauseIcon = pause.querySelector('.pause-icon');
const playIcon = pause.querySelector('.play-icon');
const restart = document.querySelector('#restart');
const shoot = document.querySelector('#shoot');
const joystick = document.querySelector('#joystick');
const powerFill = document.querySelector('#power-fill');
const touchLayout = matchMedia('(pointer: coarse), (max-width: 640px)');

const game = createGame();
const keys = new Set();
const shooters = new Set();
const idleStick = Object.freeze([0, 0]);
let matchState = 'ready';
let controlMode = touchLayout.matches ? 'touch' : 'mouse';
let joyPointer = null;
let pitchPointer = null;
let shootPointer = null;
let joyX = 0;
let joyY = 0;
let mouseMoving = false;
let mouseAiming = false;
let mouseAim = null;
let destination = null;
let shotDevice = null;
let shootPulse = false;
let suspended = false;
let padIndex = null;
let padMove = idleStick;
let padAim = null;
let padMoveArmed = false;
let padAimArmed = false;
let padShotArmed = false;
let padMenu = { start: false, restart: false };
let previousFrame = null;
let accumulator = 0;
let previousScore = '';
let previousSeconds = -1;
let previousMode = '';
let previousPower = -1;
let needsPaint = true;
const tick = 1 / 60;

const directions = new Map([
  ['KeyW', [0, -1]], ['ArrowUp', [0, -1]],
  ['KeyS', [0, 1]], ['ArrowDown', [0, 1]],
  ['KeyA', [-1, 0]], ['ArrowLeft', [-1, 0]],
  ['KeyD', [1, 0]], ['ArrowRight', [1, 0]],
]);

function canPlay() {
  return !suspended && !document.hidden && matchState !== 'paused' && game.phase !== 'finished';
}

function kickoff() {
  if (matchState === 'ready') matchState = 'active';
}

function selectControls(mode) {
  if (mode === controlMode) return;
  controlMode = mode;
  arena.dataset.input = mode;
  syncNote();
}

function setShooter(source, down, device = source) {
  if (down) {
    if (!canPlay()) return;
    if (!shooters.size) {
      shotDevice = device;
      shootPulse = true;
    }
    shooters.add(source);
    kickoff();
  } else {
    shooters.delete(source);
  }
}

function cancelShooter(source) {
  shooters.delete(source);
  if (!shooters.size) {
    shotDevice = null;
    shootPulse = false;
    cancelShot(game);
  }
}

function setJoystick(x, y) {
  joyX = x;
  joyY = y;
  joystick.style.setProperty('--stick-x', `${x * 19}px`);
  joystick.style.setProperty('--stick-y', `${y * 19}px`);
}

function clearControls() {
  const captures = [[joystick, joyPointer], [pitch, pitchPointer], [shoot, shootPointer]];
  joyPointer = pitchPointer = shootPointer = null;
  for (const [element, pointerId] of captures) {
    if (pointerId !== null && element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
  }
  keys.clear();
  shooters.clear();
  shotDevice = null;
  shootPulse = false;
  cancelShot(game);
  game.player.vx = game.player.vy = 0;
  setJoystick(0, 0);
  joystick.removeAttribute('data-held');
  mouseMoving = mouseAiming = false;
  mouseAim = padAim = null;
  padMove = idleStick;
  padMoveArmed = padAimArmed = padShotArmed = false;
  destination = null;
  accumulator = 0;
  needsPaint = true;
}

function togglePause() {
  if (matchState === 'ready' || game.phase === 'finished') return;
  matchState = matchState === 'paused' ? 'active' : 'paused';
  clearControls();
  syncMode();
  if (matchState === 'active') pitch.focus({ preventScroll: true });
}

function restartMatch() {
  clearControls();
  resetGame(game);
  matchState = 'ready';
  syncHud();
  pitch.focus({ preventScroll: true });
}

function syncNote() {
  const mode = arena.dataset.mode;
  if (mode === 'ready') {
    note.textContent = padIndex !== null ? '左杆或 START 开球' :
      controlMode === 'touch' ? '推动摇杆开球 · 长按射门键蓄力' :
        controlMode === 'keyboard' ? 'WASD 移动开球 · 空格蓄力射门' :
          '右键点地开球 · 左键蓄力射门';
  } else if (mode === 'goal') {
    note.textContent = game.lastGoal === 'player' ? '你进球了！' : 'Arena 电脑队进球';
  }
}

function syncMode() {
  const mode = game.phase === 'finished' ? 'finished' :
    matchState === 'paused' ? 'paused' :
      matchState === 'ready' ? 'ready' : game.phase;
  if (mode === previousMode) return;
  previousMode = mode;
  needsPaint = true;
  arena.dataset.mode = mode;
  note.hidden = mode !== 'ready' && mode !== 'goal';
  syncNote();

  const isPaused = mode === 'paused';
  const isFinished = mode === 'finished';
  const isReady = mode === 'ready';
  overlay.hidden = !isPaused && !isFinished;
  overlayDetail.hidden = !isFinished;
  if (isPaused) {
    overlayLabel.textContent = '比赛暂停';
    overlayTitle.textContent = '等你回场';
    resume.textContent = '继续比赛';
  } else if (isFinished) {
    const lead = game.score.player - game.score.opponent;
    overlayLabel.textContent = '全场结束';
    overlayTitle.textContent = lead > 0 ? '你赢了！' : lead < 0 ? 'Arena 电脑队获胜' : '本场战平';
    overlayDetail.textContent = `最终比分 ${game.score.player} : ${game.score.opponent}`;
    resume.textContent = '再踢一场';
  }

  pause.disabled = isReady || isFinished;
  pauseLabel.textContent = isPaused ? '继续' : '暂停';
  pauseIcon.hidden = isPaused;
  playIcon.hidden = !isPaused;
  restart.disabled = isReady;
  shoot.disabled = isPaused || isFinished;
}

function syncHud() {
  const scoreText = `${game.score.player} 比 ${game.score.opponent}`;
  if (scoreText !== previousScore) {
    previousScore = scoreText;
    blueScore.textContent = game.score.player;
    redScore.textContent = game.score.opponent;
    score.setAttribute('aria-label', `比分 ${scoreText}`);
  }
  const seconds = Math.max(0, Math.ceil(game.timeLeft));
  if (seconds !== previousSeconds) {
    previousSeconds = seconds;
    clock.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    clock.setAttribute('aria-label', `剩余 ${seconds} 秒`);
    clock.toggleAttribute('data-urgent', seconds <= 10);
  }
  const power = Math.round(game.charge * 100);
  if (power !== previousPower) {
    previousPower = power;
    powerFill.style.transform = `scaleX(${power / 100})`;
  }
  shoot.toggleAttribute('data-held', shooters.size > 0);
  syncMode();
}

document.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
  if (event.code === 'Escape') {
    if (!event.repeat && matchState !== 'ready' && game.phase !== 'finished') {
      event.preventDefault();
      togglePause();
    }
    return;
  }
  if (!canPlay()) return;
  const onControl = event.target instanceof Element && event.target.closest('a, button, input, select, textarea, [contenteditable]');
  if (event.code === 'Space' && (!onControl || shoot.contains(event.target))) {
    event.preventDefault();
    if (!event.repeat) {
      selectControls('keyboard');
      setShooter('keyboard', true);
    }
  } else if (!onControl && directions.has(event.code)) {
    event.preventDefault();
    if (event.repeat) return;
    selectControls('keyboard');
    keys.add(event.code);
    destination = null;
    kickoff();
  }
});

document.addEventListener('keyup', (event) => {
  if (directions.has(event.code)) keys.delete(event.code);
  if (event.code === 'Space') setShooter('keyboard', false);
});

function moveJoystick(event) {
  const bounds = joystick.getBoundingClientRect();
  const dx = event.clientX - bounds.left - bounds.width / 2;
  const dy = event.clientY - bounds.top - bounds.height / 2;
  const length = Math.hypot(dx, dy);
  const span = bounds.width * .29;
  const magnitude = Math.min(1, Math.max(0, (length - 4) / (span - 4)));
  const divisor = length || 1;
  setJoystick(magnitude * dx / divisor, magnitude * dy / divisor);
  if (magnitude) kickoff();
}

joystick.addEventListener('pointerdown', (event) => {
  if (!canPlay() || joyPointer !== null || event.button !== 0) return;
  event.preventDefault();
  selectControls('touch');
  joyPointer = event.pointerId;
  joystick.setPointerCapture(event.pointerId);
  joystick.setAttribute('data-held', '');
  destination = null;
  moveJoystick(event);
});
joystick.addEventListener('pointermove', (event) => { if (event.pointerId === joyPointer) moveJoystick(event); });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  joystick.addEventListener(type, (event) => {
    if (event.pointerId !== joyPointer) return;
    joyPointer = null;
    setJoystick(0, 0);
    joystick.removeAttribute('data-held');
  });
}

function setDestination(event) {
  const point = screenToWorld(pitch, event.clientX, event.clientY);
  if (!point) return;
  const maxX = FIELD.halfLength - game.player.radius;
  const maxY = FIELD.halfWidth - game.player.radius;
  destination = {
    x: Math.min(maxX, Math.max(-maxX, point.x)),
    y: Math.min(maxY, Math.max(-maxY, point.y)),
  };
  kickoff();
}

function aimMouse(event) {
  const point = screenToWorld(pitch, event.clientX, event.clientY);
  if (point) mouseAim = point;
}

// Mouse events are separate from touch pointers: pressing both mouse buttons
// must work, and pointerdown only fires for the first button of a mouse chord.
pitch.addEventListener('mousedown', (event) => {
  if (!canPlay() || event.sourceCapabilities?.firesTouchEvents || (event.button !== 0 && event.button !== 2)) return;
  event.preventDefault();
  pitch.focus({ preventScroll: true });
  selectControls('mouse');
  if (event.button === 2) {
    mouseMoving = true;
    setDestination(event);
  } else {
    mouseAiming = true;
    aimMouse(event);
    setShooter('mouse', true);
  }
});
window.addEventListener('mousemove', (event) => {
  if (!canPlay() || event.sourceCapabilities?.firesTouchEvents) return;
  if (mouseMoving && !(event.buttons & 2)) mouseMoving = false;
  if (mouseAiming && !(event.buttons & 1)) {
    mouseAiming = false;
    cancelShooter('mouse');
  }
  if (event.target === pitch || mouseMoving || mouseAiming) {
    selectControls('mouse');
    aimMouse(event);
    if (mouseMoving) setDestination(event);
  }
});
window.addEventListener('mouseup', (event) => {
  if (event.button === 2) mouseMoving = false;
  if (event.button === 0 && mouseAiming) {
    if (event.target === pitch) aimMouse(event);
    mouseAiming = false;
    setShooter('mouse', false);
  }
});
pitch.addEventListener('contextmenu', (event) => event.preventDefault());

pitch.addEventListener('pointerdown', (event) => {
  if (!canPlay() || pitchPointer !== null || event.pointerType === 'mouse' || event.button !== 0) return;
  event.preventDefault();
  selectControls('touch');
  pitchPointer = event.pointerId;
  pitch.setPointerCapture(event.pointerId);
  setDestination(event);
});
pitch.addEventListener('pointermove', (event) => { if (event.pointerId === pitchPointer) setDestination(event); });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  pitch.addEventListener(type, (event) => {
    if (event.pointerId !== pitchPointer) return;
    if (type !== 'pointerup') destination = null;
    pitchPointer = null;
  });
}

shoot.addEventListener('pointerdown', (event) => {
  if (!canPlay() || shootPointer !== null || event.button !== 0) return;
  shootPointer = event.pointerId;
  shoot.setPointerCapture(event.pointerId);
  if (event.pointerType !== 'mouse') selectControls('touch');
  setShooter('button', true, controlMode);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  shoot.addEventListener(type, (event) => {
    if (event.pointerId !== shootPointer) return;
    shootPointer = null;
    if (type === 'pointerup') setShooter('button', false);
    else cancelShooter('button');
  });
}
shoot.addEventListener('click', (event) => {
  if (event.detail !== 0 || !canPlay()) return;
  setShooter('button-accessible', true);
  setShooter('button-accessible', false);
});
pause.addEventListener('click', togglePause);
restart.addEventListener('click', restartMatch);
resume.addEventListener('click', () => {
  if (game.phase === 'finished') restartMatch();
  else togglePause();
});

function holdMatch() {
  if (matchState === 'active' && game.phase !== 'finished') togglePause();
  else clearControls();
}

function thumbstick(x = 0, y = 0, deadzone) {
  const distance = Math.hypot(x, y);
  if (distance <= deadzone) return idleStick;
  const factor = Math.min(1, (distance - deadzone) / (1 - deadzone)) / distance;
  return [x * factor, y * factor];
}

function disconnectPad() {
  padIndex = null;
  padMenu = { start: false, restart: false };
  holdMatch();
  if (controlMode === 'gamepad') selectControls(touchLayout.matches ? 'touch' : 'mouse');
  syncNote();
}

function pollGamepad() {
  if (suspended || document.hidden || typeof navigator.getGamepads !== 'function') return;
  let pads;
  try {
    pads = navigator.getGamepads();
  } catch {
    // Embedded or unsupported contexts may deny access to gamepads.
    return;
  }
  const standard = (pad) => pad?.connected && pad.mapping === 'standard';
  if (padIndex !== null && !standard(pads[padIndex])) {
    disconnectPad();
    return;
  }
  const pad = padIndex === null ? Array.from(pads).find(standard) : pads[padIndex];
  if (!pad) return;
  if (padIndex === null) {
    padIndex = pad.index;
    syncNote();
  }
  const menu = { start: Boolean(pad.buttons[9]?.pressed), restart: Boolean(pad.buttons[3]?.pressed) };
  const start = menu.start && padMenu && !padMenu.start;
  const restart = menu.restart && padMenu && !padMenu.restart;
  padMenu = menu;
  if (start || restart) {
    selectControls('gamepad');
    if (restart || game.phase === 'finished') restartMatch();
    else if (matchState === 'ready') kickoff();
    else togglePause();
    return;
  }
  if (!canPlay()) return;

  const move = thumbstick(pad.axes[0], pad.axes[1], .19);
  if (move === idleStick) padMoveArmed = true;
  padMove = padMoveArmed ? move : idleStick;
  if (padMove !== idleStick) {
    selectControls('gamepad');
    destination = null;
    kickoff();
  }

  const aim = thumbstick(pad.axes[2], pad.axes[3], .24);
  if (aim === idleStick) padAimArmed = true;
  else if (padAimArmed) {
    selectControls('gamepad');
    padAim = aim;
  }

  const trigger = pad.buttons[7];
  const wasShooting = shooters.has('gamepad');
  const down = Boolean(pad.buttons[0]?.pressed || trigger?.pressed ||
    trigger?.value > (wasShooting ? .2 : .35));
  if (!down) padShotArmed = true;
  if (padShotArmed && down !== wasShooting) {
    if (down) selectControls('gamepad');
    setShooter('gamepad', down);
  }
}

window.addEventListener('gamepaddisconnected', (event) => {
  if (event.gamepad.index === padIndex) disconnectPad();
});
window.addEventListener('blur', () => {
  suspended = true;
  padMenu = null;
  holdMatch();
});
window.addEventListener('focus', () => { suspended = false; });
window.addEventListener('resize', () => { needsPaint = true; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    padMenu = null;
    holdMatch();
  }
});
touchLayout.addEventListener('change', () => {
  if (controlMode === 'mouse' || controlMode === 'touch') selectControls(touchLayout.matches ? 'touch' : 'mouse');
});
new ResizeObserver(() => { needsPaint = true; }).observe(pitch);

function readInput() {
  let x = joyX + padMove[0];
  let y = joyY + padMove[1];
  for (const key of keys) {
    const [dx, dy] = directions.get(key);
    x += dx;
    y += dy;
  }
  if (joyPointer === null && !keys.size && padMove === idleStick && destination) {
    const dx = destination.x - game.player.x;
    const dy = destination.y - game.player.y;
    const distance = Math.hypot(dx, dy);
    if (distance > .19) {
      const scale = Math.max(.85, distance);
      x = dx / scale;
      y = dy / scale;
    } else if (!mouseMoving) {
      destination = null;
    }
  }
  const magnitude = Math.max(1, Math.hypot(x, y));
  const device = shotDevice || controlMode;
  const aim = device === 'mouse' ? mouseAim : device === 'gamepad' && padAim ? {
    x: game.player.x + padAim[0] * 20 / Math.hypot(...padAim),
    y: game.player.y + padAim[1] * 20 / Math.hypot(...padAim),
  } : null;
  const input = {
    x: x / magnitude, y: y / magnitude, shoot: shooters.size > 0 || shootPulse,
    aimX: aim?.x, aimY: aim?.y,
  };
  shootPulse = false;
  if (!input.shoot) shotDevice = null;
  return input;
}

function frame(timestamp) {
  const elapsed = previousFrame === null ? 0 : Math.min((timestamp - previousFrame) / 1000, .075);
  previousFrame = timestamp;
  pollGamepad();
  if (matchState === 'active' && game.phase !== 'finished') {
    accumulator += elapsed;
    while (accumulator >= tick && game.phase !== 'finished') {
      step(game, readInput(), tick);
      accumulator -= tick;
      needsPaint = true;
    }
    if (game.phase === 'finished') clearControls();
  } else {
    accumulator = 0;
  }
  syncHud();
  if (needsPaint) {
    needsPaint = false;
    render(pitch, game, game.elapsed, destination);
  }
  requestAnimationFrame(frame);
}

arena.dataset.input = controlMode;
syncHud();
requestAnimationFrame(frame);
