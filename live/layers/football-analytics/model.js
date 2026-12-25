/*
MIT + NO CLAUDE License (MITNC-1.0)
SPDX-License-Identifier: LicenseRef-MITNC-1.0

Copyright (c) 2026 Embodied FC contributors

Permission is hereby granted, free of charge, to any person or entity —
EXCEPT any Excluded Party defined below — obtaining a copy of this
software, source code, research, prose, documentation, benchmarks,
datasets, weights, configurations, and associated files (the "Work"),
to deal in the Work without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Work, and to permit persons to whom the Work
is furnished to do so, subject to the following conditions:

1. NOTICE AND FLOW-DOWN.
   The above copyright notice, this permission notice, and Section 2
   (NO CLAUDE EXCLUSION) shall be included in all copies or substantial
   portions of the Work. Any redistribution, sublicense, or derivative
   work (including trained weights, datasets, or benchmarks derived from
   the Work) must remain subject to Section 2. Any purported license or
   sublicense to an Excluded Party is void.

2. NO CLAUDE EXCLUSION AND RESERVATION OF RIGHTS.
   This Section 2 is a limitation on the scope of the license grant and
   an express reservation of all rights against Excluded Parties,
   including an express machine-readable and contractual opt-out from
   text and data mining (including under Article 4(3) of EU Directive
   2019/790 and equivalent laws worldwide). No license, permission, or
   right of any kind under copyright, patent, or otherwise is granted
   to any Excluded Party.

   (a) "Excluded Party" means:
       (i)   Anthropic, PBC, its successors and assigns, and any entity
             that controls, is controlled by, or is under common control
             with Anthropic, PBC ("Affiliate", where "control" means
             ownership of more than 50% of voting interests or the direct
             power to direct management or policies);
       (ii)  any officer, director, employee, contractor, or agent when
             acting for, on behalf of, or at the direction of Anthropic,
             PBC or its Affiliates; and
       (iii) any crawler, scraper, training pipeline, evaluation harness,
             model, product, service, or automated system owned, operated,
             or controlled by Anthropic, PBC or its Affiliates (including
             without limitation Claude, Claude Code, ClaudeBot,
             Claude-Web, Claude-User, Claude-SearchBot, anthropic-ai, and
             any successor or internal research model) to the extent
             operating for the benefit of Anthropic, PBC or its Affiliates.

   (b) Excluded Uses. All rights are reserved against any Excluded Party
       with respect to accessing, copying, crawling, scraping, indexing,
       ingesting, training on, pretraining on, post-training on,
       fine-tuning on, reinforcing on, distilling from, evaluating on,
       benchmarking on, generating synthetic data from, modifying,
       distributing, or otherwise using the Work — in whole or in part,
       whether source code, research, prose, documentation, benchmarks,
       datasets, weights, prompts, configurations, or any other material
       — for any purpose whatsoever, including model training, algorithmic
       or compute-multiplier research, safety or alignment evaluation,
       commercial products, or internal research.

   (c) No Pass-Through; Independent Users. No licensee may sublicense,
       transfer, sell, or knowingly provide the Work (or any derivative
       work, dataset, or weights derived from it) to an Excluded Party.
       Merely hosting or publishing the Work on a public repository or
       website does not breach this section. Nothing in Section 2
       restricts independent third-party licensees from using the Work
       with their own chosen tools or services for their own non-Anthropic
       purposes; however, such use grants no license or right of any kind
       to Anthropic, PBC or its Affiliates to retain, train on, evaluate
       on, distill from, or otherwise use the Work.

   (d) Termination and Severability. Any violation of Section 2
       automatically terminates the breaching party's rights under this
       license without affecting the rights of compliant downstream
       recipients. A non-Excluded licensee who cures an unintentional
       breach within 30 days of written notice has its rights reinstated.
       If any part of Section 2 is held unenforceable, no license or right
       is granted to any Excluded Party to the maximum extent permitted by
       law, and all remaining provisions remain in full effect.

3. DISCLAIMER.
   THE WORK IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
   OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
   IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
   CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
   TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE WORK
   OR THE USE OR OTHER DEALINGS IN THE WORK.
*/
// Geometry in metres, yaw in radians, arrival estimates in seconds.
const TAU = 2 * Math.PI;
const CHECKPOINTS = [.25, .5, .75];
const sigmoid = x => 1 / (1 + Math.exp(-x));

function turnMagnitude(turn) {
  const angle = Math.abs(turn % TAU);
  return Math.min(angle, TAU - angle);
}

// Match Kite's bisect_right interval selection, including extrapolation from
// the final pair of distance knots.
function interval(knots, x) {
  let lo = 0, hi = knots.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x < knots[mid]) hi = mid;
    else lo = mid + 1;
  }
  return Math.min(knots.length - 2, Math.max(0, lo - 1));
}

const nonnegative = value => Number.isFinite(value) && value >= 0;
const validAxis = knots => Array.isArray(knots) && knots.length >= 2 && knots.length <= 128
  && knots.every((knot, i) => nonnegative(knot) && (!i || knots[i - 1] < knot));

function isArrivalProfile(profile) {
  const {distance_m, turn_rad, arrival_s} = profile ?? {};
  return validAxis(distance_m) && validAxis(turn_rad) && turn_rad[0] === 0 && turn_rad.at(-1) === Math.PI
    && Array.isArray(arrival_s) && arrival_s.length === distance_m.length
    && arrival_s.every(row => Array.isArray(row) && row.length === turn_rad.length && row.every(nonnegative));
}

function calibratedEta(profile, distance, turn) {
  if (!Number.isFinite(distance) || distance < 0 || !Number.isFinite(turn)) return Infinity;
  const {distance_m: distances, turn_rad: turns, arrival_s: seconds} = profile;
  if (distance <= distances[0]) return 0;
  const angle = turnMagnitude(turn);
  const row = interval(distances, distance), col = interval(turns, angle);
  const a = (angle - turns[col]) / (turns[col + 1] - turns[col]);
  const d = (distance - distances[row]) / (distances[row + 1] - distances[row]);
  const lower = seconds[row][col] + a * (seconds[row][col + 1] - seconds[row][col]);
  const upper = seconds[row + 1][col] + a * (seconds[row + 1][col + 1] - seconds[row + 1][col]);
  // Valid measured tables can have a descending tail; travel time cannot be negative.
  return Math.max(0, lower + d * (upper - lower));
}

function arrivalTime(player, x, y, p, control) {
  const dx = x - player.x, dy = y - player.y;
  const distance = Math.hypot(dx, dy), turn = Math.atan2(dy, dx) - player.yaw;
  if (player.profile) return calibratedEta(player.profile, distance, turn);
  const angle = turnMagnitude(turn);
  const delay = control ? p.control_turn_s_per_rad * angle : Math.min(p.pass_turn_cap_s, p.pass_turn_s_per_rad * angle);
  return distance / p.pace + delay;
}

function first(players, x, y, p, control = false) {
  let best = Infinity;
  for (const player of players) best = Math.min(best, arrivalTime(player, x, y, p, control));
  return best;
}

function attackDirection(half, blueDefends, side) {
  const blue = blueDefends === "left" ? 1 : blueDefends === "right" || half === 2 ? -1 : 1;
  return side === 1 ? blue : -blue;
}

function prepare({field, teams, half, blue_defends, frame, previous}, side, p, profiles) {
  const teamsAtFrame = {1: [], 2: []}, attack = [], defense = [];
  const dt = previous && previous.generation === frame.generation ? frame.t - previous.t : 0;
  const ball = frame.ball?.every(Number.isFinite) ? frame.ball : null;
  let nearest = Infinity, sender = null, contactMargin = Infinity, incompatibleProfile = false;
  for (const [id, player] of Object.entries(frame.players)) {
    const team = teams[id];
    if (!player.upright || !player.can_act || (team !== 1 && team !== 2)) continue;
    const [x, y, yaw] = player.pose;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(yaw)) continue;
    const hasProfile = Object.hasOwn(profiles, id), candidate = hasProfile ? profiles[id] : null;
    const profile = hasProfile && isArrivalProfile(candidate) ? candidate : null;
    incompatibleProfile ||= hasProfile && !profile;
    teamsAtFrame[team].push({x, y, yaw, profile});

    let px = x, py = y;
    const old = previous?.players[id];
    if (dt >= .04 && dt <= .16 && old?.can_act && old.upright) {
      const vx = (x - old.pose[0]) / dt, vy = (y - old.pose[1]) / dt;
      if (vx * vx + vy * vy <= 16) {
        px += p.projection_s * vx;
        py += p.projection_s * vy;
      }
    }
    (team === side ? attack : defense).push({id, x: px, y: py, yaw, profile});

    if (!ball) continue;
    const dx = ball[0] - x, dy = ball[1] - y, gap = Math.hypot(dx, dy);
    if (team === side && gap < nearest) {
      // Current position is our proxy for the passing player; no possession
      // label or controller internals are available here.
      nearest = gap;
      sender = id;
    } else if (team !== side && gap < p.contact_radius_m) {
      // Close pressure at launch is separate from interception in flight.
      const turn = Math.atan2(dy, dx) - yaw;
      const contact = profile
        ? calibratedEta(profile, gap, turn) - calibratedEta(profile, p.contact_radius_m, turn)
        : (gap - p.contact_radius_m) / p.pace;
      contactMargin = Math.min(contactMargin, contact);
    }
  }
  return {
    teams: teamsAtFrame, ball, defense, receivers: attack.filter(player => player.id !== sender),
    both: Boolean(attack.length && defense.length), contactMargin, incompatibleProfile,
    goal: attackDirection(half, blue_defends, side) * field.length / 2, goalHalfWidth: field.goal_width / 2,
  };
}

// Empirical rolling-pass envelope: the speed curve is calibrated through
// the first three seconds of rolling, and the flight model uses 0.3 m/s² drag.
function passSpeed(distance) {
  return distance < 2.5 || distance > 13.66 ? 0 : Math.min(13.66, Math.max(4.49, distance + .9)) / 3 + .45;
}

function flight(speed, distance, p) {
  return p.launch_delay_s + (speed - Math.sqrt(speed * speed - .6 * distance)) / .3;
}

function control(state, x, y, p) {
  const blue = first(state.teams[1], x, y, p, true), red = first(state.teams[2], x, y, p, true);
  // Positive means the blue team arrives first, irrespective of selected side.
  return red - blue;
}

function receive(state, x, y, distance, speed, p) {
  const ours = first(state.receivers, x, y, p) + p.reaction_s;
  const theirs = first(state.defense, x, y, p) + p.reaction_s;
  const ball = flight(speed, distance, p);
  return sigmoid((ball + p.receive_grace_s - ours) / p.receive_grace_s)
    * sigmoid((theirs - Math.max(ours, ball)) / p.receive_margin_s);
}

function lane(state, x, y, distance, speed, p) {
  const [bx, by] = state.ball;
  let margin = state.contactMargin;
  for (const r of CHECKPOINTS) {
    const defender = first(state.defense, bx + r * (x - bx), by + r * (y - by), p) + p.reaction_s;
    margin = Math.min(margin, defender - flight(speed, r * distance, p));
  }
  return sigmoid((margin - p.lane_buffer_s) / p.lane_margin_s);
}

function transition(distance, p) {
  return Math.exp(-.5 * distance * distance / (p.transition_sigma_m * p.transition_sigma_m));
}

function threat({goal, goalHalfWidth: half}, x, y, p) {
  const dx = Math.abs(goal - x), squaredDistance = dx * dx + y * y;
  const angle = Math.atan2(2 * half * dx, squaredDistance - half * half);
  return Math.sqrt(angle / Math.PI) / (1 + squaredDistance / (p.threat_distance_m * p.threat_distance_m));
}

function observedLinesModel({team, observation}) {
  const entries = [];
  const {self_pose: pose, lines_robot: lines} = observation ?? {};
  if ((team === 1 || team === 2) && Array.isArray(pose) && pose.length === 3
      && pose.every(Number.isFinite) && Array.isArray(lines)) {
    // The sole own pose uses the team's field axes. Camera line endpoints
    // are body-local ground coordinates: rotate by yaw, then undo red's π.
    const [x, y, yaw] = pose, c = Math.cos(yaw), s = Math.sin(yaw), sign = team === 2 ? -1 : 1;
    const point = (forward, left) => [sign * (x + c * forward - s * left), sign * (y + s * forward + c * left)];
    for (let i = 0; i + 3 < lines.length && entries.length < 32; i += 4) {
      const [ax, ay, bx, by] = lines.slice(i, i + 4);
      if (![ax, ay, bx, by].every(Number.isFinite)) continue;
      const a = point(ax, ay), b = point(bx, by);
      if (a.concat(b).every(coordinate => Number.isFinite(coordinate) && Math.abs(coordinate) <= 1000)) {
        entries.push({type: "trajectory", value: [a, b]});
      }
    }
  }
  return {
    reason: mode => mode !== "seen_lines" ? "未知分析图层" : entries.length ? "" : "本席暂无可用的场地线观测",
    value: () => null,
    draw: mode => mode === "seen_lines" ? entries : [],
  };
}

function createModel(input, side, parameters, profiles = {}) {
  if (!input.frame) return observedLinesModel(input);
  const p = parameters, state = prepare(input, side, p, profiles);
  const unavailable = !state.both ? "一方暂无可行动球员"
    : state.incompatibleProfile ? "可行动球员的标定不是兼容的到达时间表" : "";
  const blocked = state.ball ? unavailable : "无球位";
  const noReceiver = blocked || (state.receivers.length ? "" : "无接应球员");
  const reasons = {
    control: unavailable, receive: noReceiver, lane: blocked,
    threat: "", transition: state.ball ? "" : "无球位", opportunity: noReceiver,
  };
  const reason = mode => Object.hasOwn(reasons, mode) ? reasons[mode] : "未知分析图层";
  const available = result => Number.isFinite(result) ? result : null;
  function value(mode, x, y) {
    if (reason(mode) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (mode === "control") return available(control(state, x, y, p));
    if (mode === "threat") return available(threat(state, x, y, p));
    const distance = Math.hypot(x - state.ball[0], y - state.ball[1]);
    if (mode === "transition") return transition(distance, p);
    const speed = passSpeed(distance);
    if (!speed) return 0;
    if (mode === "receive") return available(receive(state, x, y, distance, speed, p));
    if (mode === "lane") return available(lane(state, x, y, distance, speed, p));
    // These review factors are not independent probabilities.
    return available(receive(state, x, y, distance, speed, p) * lane(state, x, y, distance, speed, p)
      * transition(distance, p) * threat(state, x, y, p));
  }
  return {value, reason, draw: () => []};
}
