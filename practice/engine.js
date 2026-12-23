export const FIELD = Object.freeze({ halfLength: 12, halfWidth: 7, goalHalfWidth: 2 });
export const MATCH_SECONDS = 60;

const { halfLength, halfWidth, goalHalfWidth } = FIELD;
const PLAYER_RADIUS = 0.53;
const BALL_RADIUS = 0.21;
const GRAB_RANGE = PLAYER_RADIUS + BALL_RADIUS + 0.17;
const CHARGE_SECONDS = 0.85;
const GOAL_PAUSE = 1.35;
const MAX_STEP = 1 / 120;
const EPSILON = 1e-7;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const approach = (value, target, delta) => value + clamp(target - value, -delta, delta);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function robot(x, y, angle) {
  return { x, y, vx: 0, vy: 0, angle, radius: PLAYER_RADIUS };
}

function kickoff(game) {
  const conceding = game.lastGoal === "player" ? "opponent" : "player";
  const initial = game.lastGoal === null;
  game.player = robot(conceding === "player" ? -2.05 : -5.2, initial ? 0 : 0.9, 0);
  game.opponent = robot(initial ? 6.8 : conceding === "opponent" ? 2.05 : 5.2, initial ? 3 : -0.9, Math.PI);
  game.ball = {
    x: initial ? -0.55 : 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: BALL_RADIUS,
    owner: null,
    lock: 0,
    ownerTime: 0,
  };
  game.aimAngle = 0;
  game.moveAngle = 0;
  game.charge = 0;
  game.shootHeld = false;
  game.phase = "playing";
  game.phaseTime = 0;
}

export function createGame() {
  const game = {
    score: { player: 0, opponent: 0 },
    timeLeft: MATCH_SECONDS,
    elapsed: 0,
    lastGoal: null,
    kick: null,
  };
  kickoff(game);
  return game;
}

export function resetGame(game) {
  Object.assign(game, createGame());
  return game;
}

export function cancelShot(game) {
  game.charge = 0;
  game.shootHeld = false;
}

function bounds(body) {
  const insetX = halfLength - body.radius;
  const insetY = halfWidth - body.radius;
  if (body.x < -insetX || body.x > insetX) {
    body.x = clamp(body.x, -insetX, insetX);
    body.vx = 0;
  }
  if (body.y < -insetY || body.y > insetY) {
    body.y = clamp(body.y, -insetY, insetY);
    body.vy = 0;
  }
}

function drive(body, dx, dy, speed, acceleration, dt) {
  const magnitude = Math.hypot(dx, dy);
  const scale = magnitude > 1 ? speed / magnitude : speed;
  const changeX = dx * scale - body.vx;
  const changeY = dy * scale - body.vy;
  const change = Math.hypot(changeX, changeY);
  if (change > EPSILON) {
    const blend = Math.min(1, acceleration * dt / change);
    body.vx += changeX * blend;
    body.vy += changeY * blend;
  }
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  bounds(body);
}

function separateRobots(player, opponent) {
  const dx = opponent.x - player.x;
  const dy = opponent.y - player.y;
  const dist = Math.hypot(dx, dy);
  const overlap = player.radius + opponent.radius - dist;
  if (overlap <= 0) return;
  const nx = dist > EPSILON ? dx / dist : 1;
  const ny = dist > EPSILON ? dy / dist : 0;
  player.x -= nx * overlap / 2;
  player.y -= ny * overlap / 2;
  opponent.x += nx * overlap / 2;
  opponent.y += ny * overlap / 2;
  const closing = (player.vx - opponent.vx) * nx + (player.vy - opponent.vy) * ny;
  if (closing > 0) {
    const impulse = closing * 0.58;
    player.vx -= nx * impulse;
    player.vy -= ny * impulse;
    opponent.vx += nx * impulse;
    opponent.vy += ny * impulse;
  }
  bounds(player);
  bounds(opponent);
}

function attach(game, side) {
  game.ball.owner = side;
  game.ball.ownerTime = 0;
  if (side === "opponent") game.opponent.lane = game.player.y >= game.opponent.y ? -1 : 1;
}

function carry(game) {
  const ball = game.ball;
  const carrier = game[ball.owner];
  const angle = ball.owner === "player" ? game.moveAngle : carrier.angle;
  const offset = carrier.radius + ball.radius + 0.06;
  ball.x = carrier.x + Math.cos(angle) * offset;
  ball.y = carrier.y + Math.sin(angle) * offset;
  ball.vx = carrier.vx;
  ball.vy = carrier.vy;
}

function kick(game, by, angle, power) {
  const ball = game.ball;
  const speed = 8.5 + 12 * power;
  ball.owner = null;
  ball.ownerTime = 0;
  ball.lock = 0.23;
  ball.vx = Math.cos(angle) * speed;
  ball.vy = Math.sin(angle) * speed;
  game.kick = { x: ball.x, y: ball.y, angle, power, by, time: game.elapsed };
}

function fromTarget(body, x, y, slowRange) {
  const dx = x - body.x;
  const dy = y - body.y;
  const scale = Math.max(slowRange, Math.hypot(dx, dy));
  return [dx / scale, dy / scale];
}

function opponentDrive(game, dt) {
  const { opponent, player, ball } = game;
  let x;
  let y;
  let speed;
  if (ball.owner === "opponent") {
    const gap = opponent.x - player.x;
    const blocked = gap > -0.3 && gap < 4.4 && Math.abs(player.y - opponent.y) < 1.85;
    x = blocked ? opponent.x - 0.85 : -halfLength;
    y = blocked ? player.y + 2.65 * opponent.lane : clamp(player.y * -0.35, -1.2, 1.2);
    speed = 4.25;
  } else if (ball.owner === "player") {
    // Open the path to goal less than a pure chase would, then close down the ball.
    x = ball.x + Math.min(0.85, Math.max(0, opponent.x - ball.x) * 0.45);
    y = ball.y + clamp(player.vy * 0.14, -0.65, 0.65);
    speed = 4.15;
  } else {
    x = ball.x + ball.vx * 0.14;
    y = ball.y + ball.vy * 0.14;
    speed = 4.6;
  }
  const [dx, dy] = fromTarget(opponent, x, y, 0.38);
  if (Math.hypot(dx, dy) > 0.04) opponent.angle = Math.atan2(dy, dx);
  drive(opponent, dx, dy, speed, 15, dt);
}

function bumpBall(ball, body, dt) {
  const dx = ball.x - body.x;
  const dy = ball.y - body.y;
  const dist = Math.hypot(dx, dy);
  const minDist = ball.radius + body.radius;
  if (dist >= minDist) return;
  const nx = dist > EPSILON ? dx / dist : Math.cos(body.angle);
  const ny = dist > EPSILON ? dy / dist : Math.sin(body.angle);
  ball.x = body.x + nx * minDist;
  ball.y = body.y + ny * minDist;
  const closing = (body.vx - ball.vx) * nx + (body.vy - ball.vy) * ny;
  if (closing > 0) {
    ball.vx += nx * closing * 1.43;
    ball.vy += ny * closing * 1.43;
  }
  ball.x += ball.vx * dt * 0.12;
  ball.y += ball.vy * dt * 0.12;
}

function challenge(game) {
  const { ball } = game;
  if (!ball.owner) return;
  const other = ball.owner === "player" ? "opponent" : "player";
  if (ball.ownerTime > 0.32 && distance(ball, game[other]) < GRAB_RANGE - 0.06) {
    attach(game, other);
    carry(game);
  }
}

function looseBall(game, dt) {
  const { ball, player, opponent } = game;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.vx = approach(ball.vx * Math.exp(-0.44 * dt), 0, 0.13 * dt);
  ball.vy = approach(ball.vy * Math.exp(-0.44 * dt), 0, 0.13 * dt);
  ball.lock = Math.max(0, ball.lock - dt);

  const playerDistance = distance(ball, player);
  const opponentDistance = distance(ball, opponent);
  if (ball.lock <= 0 && Math.min(playerDistance, opponentDistance) < GRAB_RANGE) {
    // Fast shots rebound; either side can take control of a slower ball.
    const side = playerDistance <= opponentDistance ? "player" : "opponent";
    const body = game[side];
    const relativeSpeed = Math.hypot(ball.vx - body.vx, ball.vy - body.vy);
    if (relativeSpeed < 7.8) {
      attach(game, side);
      carry(game);
      return;
    }
  }
  bumpBall(ball, player, dt);
  bumpBall(ball, opponent, dt);
}

function goal(game, side) {
  game.score[side] += 1;
  game.lastGoal = side;
  game.phase = "goal";
  game.phaseTime = GOAL_PAUSE;
  game.ball.owner = null;
  game.ball.vx = 0;
  game.ball.vy = 0;
  game.player.vx = game.player.vy = 0;
  game.opponent.vx = game.opponent.vy = 0;
  game.charge = 0;
}

function ballBoundary(game) {
  const { ball } = game;
  const maxY = halfWidth - ball.radius;
  if (Math.abs(ball.y) > maxY) {
    ball.y = Math.sign(ball.y) * maxY;
    if (ball.vy * ball.y > 0) ball.vy *= -0.72;
  }
  if (Math.abs(ball.y) < goalHalfWidth - ball.radius) {
    if (Math.abs(ball.x) > halfLength + ball.radius) {
      goal(game, ball.x > 0 ? "player" : "opponent");
    }
    return;
  }
  const maxX = halfLength - ball.radius;
  if (Math.abs(ball.x) > maxX) {
    ball.x = Math.sign(ball.x) * maxX;
    if (ball.vx * ball.x > 0) ball.vx *= -0.72;
  }
}

function play(game, input, dt) {
  const { player, opponent, ball } = game;
  const dx = clamp(Number.isFinite(input.x) ? input.x : 0, -1, 1);
  const dy = clamp(Number.isFinite(input.y) ? input.y : 0, -1, 1);
  const hasMove = Math.hypot(dx, dy) > 0.025;
  const hasAim =
    Number.isFinite(input.aimX) && Number.isFinite(input.aimY) &&
    Math.hypot(input.aimX - player.x, input.aimY - player.y) > 0.1;
  if (hasMove) game.moveAngle = Math.atan2(dy, dx);
  if (hasAim) {
    game.aimAngle = Math.atan2(input.aimY - ball.y, input.aimX - ball.x);
  } else {
    game.aimAngle = game.moveAngle;
  }
  player.angle = hasAim && (input.shoot || !hasMove) ? game.aimAngle : game.moveAngle;
  const speed = ball.owner === "player" ? 5.25 : 6.05;
  drive(player, dx, dy, speed * (input.sprint ? 1.22 : 1), hasMove ? 25 : 35, dt);
  opponentDrive(game, dt);
  separateRobots(player, opponent);

  if (input.shoot) {
    game.charge = Math.min(1, game.charge + dt / CHARGE_SECONDS);
  } else if (game.shootHeld) {
    if (ball.owner === "player" || (!ball.owner && ball.lock <= 0 && distance(ball, player) < GRAB_RANGE + 0.15)) {
      kick(game, "player", game.aimAngle, game.charge);
    }
    cancelShot(game);
  }
  game.shootHeld = Boolean(input.shoot);

  if (ball.owner) {
    ball.ownerTime += dt;
    carry(game);
    challenge(game);
    if (ball.owner === "opponent" && ball.ownerTime > 0.28 && ball.x < -4.8) {
      const targetY = clamp(player.y * -0.38, -1.35, 1.35);
      kick(game, "opponent", Math.atan2(targetY - ball.y, -halfLength - 0.5 - ball.x), 0.62);
    }
  } else {
    looseBall(game, dt);
  }
  ballBoundary(game);
}

export function step(game, input = {}, dt = 1 / 60) {
  if (!Number.isFinite(dt) || dt <= 0 || game.phase === "finished") return game;
  let remaining = dt;
  while (remaining > EPSILON && game.phase !== "finished") {
    if (game.phase === "goal") {
      const frame = Math.min(remaining, game.phaseTime);
      game.phaseTime -= frame;
      remaining -= frame;
      if (game.phaseTime <= EPSILON) {
        game.phaseTime = 0;
        if (game.timeLeft <= EPSILON) {
          game.phase = "finished";
        } else {
          kickoff(game);
        }
      }
      continue;
    }
    const frame = Math.min(remaining, MAX_STEP, game.timeLeft);
    game.timeLeft -= frame;
    game.elapsed += frame;
    remaining -= frame;
    play(game, input, frame);
    if (game.timeLeft <= EPSILON) {
      game.timeLeft = 0;
      if (game.phase === "playing") {
        game.phase = "finished";
        cancelShot(game);
      }
    }
  }
  return game;
}
