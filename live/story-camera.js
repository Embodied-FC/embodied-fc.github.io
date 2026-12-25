import { MathUtils, Vector3 } from '/vendor/three/three.module.js';
import { createStoryVision, t2LensOrigin } from './story-vision.js';

const {clamp, lerp} = MathUtils;
const tau = 2 * Math.PI;
const angleDelta = (a, b) => MathUtils.euclideanModulo(b - a + Math.PI, tau) - Math.PI;
const desktop = {x:.69, y:.5, width:.55, height:.80};
const mobile = {x:.5, y:.34, width:.87, height:.52};
const landscapePhone = {x:.74, y:.51, width:.45, height:.82};

// Project the edges of the stadium into the usable part of the asymmetric
// frustum. Include space for both goals and the posts above the grass.
function groundDistance(field, yaw, pitch, aspect, fov, layout) {
  const x = field.length / 2 + (field.goal_depth ?? 0) + .35;
  const y = field.width / 2 + .50, h = field.goal_height ?? 1.5;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const up = Math.sin(pitch), horizontal = Math.cos(pitch);
  const tangent = Math.tan(fov * Math.PI / 360);
  let distance = 0;
  for (const a of [-x, x]) for (const b of [-y, y]) for (const z of [0, h]) {
    const across = a*cos + b*sin;
    const forward = a*sin - b*cos;
    const rise = z*horizontal - forward*up;
    const depth = forward*horizontal + z*up;
    distance = Math.max(distance, depth + Math.max(Math.abs(across) / (tangent*aspect*layout.width),
      Math.abs(rise) / (tangent*layout.height)));
  }
  return distance;
}

function focusPlayer(frame, current) {
  const {ball, robots} = frame;
  const gap = player => (ball ? Math.hypot(player.x-ball.x, player.y-ball.y) : 0) +
    (player.z < .42 ? 3 : 0);
  let closest = null;
  for (const player of Object.values(robots))
    if (!closest || gap(player) < gap(closest)) closest = player;
  const previous = robots[current];
  return previous && gap(previous) <= gap(closest) + 1.75 ? previous : closest;
}

export function createStoryCamera() {
  let chapter = -1, progress = 0, returnElapsed = 0, shot, player, vision;
  const narrow = matchMedia('(max-width: 760px), (max-aspect-ratio: 9/10)');
  const short = matchMedia('(max-height: 480px) and (orientation: landscape)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const focus = new Vector3(), offset = new Vector3();
  const across = new Vector3(), rise = new Vector3(), toward = new Vector3(), vertex = new Vector3();
  const outline = [];
  const firstAct = createStoryVision();
  let joints, rig, knee, hardwarePlayer;

  function hardwareDistance(arena, unit, yaw, pitch, width, height) {
    const s = Math.sin(yaw), c = Math.cos(yaw), up = Math.sin(pitch), h = Math.cos(pitch);
    across.set(c, s, 0);
    rise.set(-s*up, c*up, h);
    toward.set(s*h, -c*h, up);
    focus.copy(unit.root.position);
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity, count = 0;
    for (let i = 0; i < unit.links.length; i++) {
      const {matrixWorld} = unit.links[i];
      for (const corner of arena.rig[i].bounds) {
        const p = vertex.copy(corner).applyMatrix4(matrixWorld).sub(focus);
        const x = across.dot(p), y = rise.dot(p);
        l = Math.min(l,x); r = Math.max(r,x); b = Math.min(b,y); t = Math.max(t,y);
        (outline[count++] ??= new Vector3()).set(x, y, toward.dot(p));
      }
    }
    const mx = (l+r)/2, my = (b+t)/2;
    focus.addScaledVector(across,mx).addScaledVector(rise,my);
    const tangent = Math.tan(arena.camera.fov * Math.PI / 360);
    const viewportX = tangent * arena.camera.aspect * width, viewportY = tangent * height;
    let distance = 1.55;
    for (let i = 0; i < count; i++) {
      const {x, y, z} = outline[i];
      distance = Math.max(distance, z + Math.max(Math.abs(x-mx)/viewportX, Math.abs(y-my)/viewportY));
    }
    return distance;
  }

  function select(index, value = 0) {
    const next = Number.isInteger(index) && index >= 0 && index < 4 ? index : -1;
    if (chapter >= 0 && next < 0) returnElapsed = 0;
    if (next !== chapter) hardwarePlayer = null;
    chapter = next;
    progress = Number.isFinite(value) ? clamp(value, 0, 1) : 0;
  }

  function apply(arena, dt, snap) {
    const {camera, frame, config, w, h} = arena;
    if (chapter !== 0) vision = firstAct.update(arena, null);
    // Keep the ball clear of the introduction without changing the user's orbit.
    const intro = arena.host.hasAttribute('data-intro');
    const stacked = narrow.matches && !short.matches;
    const homeX = !intro || stacked ? .5 : .68;
    const homeY = !intro ? .46 : stacked ? .59 : .50;
    let yaw, pitch, distance, x, y;
    if (chapter < 0) {
      returnElapsed += dt;
      if (!shot || snap || reduced.matches || returnElapsed >= 560) {
        shot = player = null;
        camera.setViewOffset(w, h, (.5 - homeX) * w, (.5 - homeY) * h, w, h);
        return false;
      }
      // Return to the current free camera, including the user's orbit or zoom.
      focus.copy(arena.target);
      offset.subVectors(camera.position, focus);
      distance = offset.length();
      pitch = Math.asin(clamp(offset.z / (distance || 1), -1, 1));
      yaw = Math.atan2(offset.x, -offset.y);
      x = homeX;
      y = homeY;
    } else {
      const layout = short.matches ? landscapePhone : narrow.matches ? mobile : desktop;
      ({x, y} = layout);
      const p = reduced.matches ? .5 : progress;
      player = (chapter === 2 && frame.robots[hardwarePlayer]) || focusPlayer(frame, snap ? null : player?.name);
      const hardware = chapter === 2 && arena.units.get(player?.name);
      if (chapter === 0 && (vision = firstAct.update(arena, player?.name))) {
        const [dx, dy] = vision.forward;
        const heading = Math.hypot(dx, dy) < .15 ? player.yaw : Math.atan2(dy, dx);
        // Show the optical origin, the cutaway and the patch on the grass in the same shot.
        yaw = heading - Math.PI / 2 + lerp(.65, .98, p);
        pitch = lerp(.51, .62, p);
        const portrait = !short.matches && narrow.matches;
        if (portrait) { x = .48; y = .285; }
        else if (!short.matches) { x = .67; y = .45; }
        focus.set(vision.origin[0] + Math.cos(heading)*.64,
          vision.origin[1] + Math.sin(heading)*.64, Math.min(.8, vision.origin[2]*.60));
        distance = lerp(4.35, 4.95, p) * Math.max(1, (portrait ? .82 : .71) / (camera.aspect * layout.width));
        camera.zoom = 1;
      } else if (chapter < 2 && player) {
        yaw = player.yaw + Math.PI / 2 + lerp(.32, .83, p);
        pitch = lerp(-.055, .08, p);
        distance = lerp(3.15, 2.72, p) *
          Math.max(1, .55 / (camera.aspect * layout.width), .66 / layout.height);
        focus.set(player.x, player.y, .64);
      } else if (hardware) {
        hardwarePlayer = player.name;
        const portrait = !short.matches && narrow.matches;
        if (portrait) { x = .48; y = .31; }
        else if (!short.matches) y = .49;
        // T2's left-front quarter exposes the camera, chest and left knee in one view.
        yaw = player.yaw + Math.PI/2 + lerp(.38, .61, p);
        pitch = lerp(.06, .10, p);
        distance = hardwareDistance(arena, hardware, yaw, pitch,
          portrait ? .75 : short.matches ? .36 : .43, portrait ? .40 : .65);
        camera.zoom = 1;
      } else {
        const tactical = chapter === 3;
        const longways = camera.aspect * layout.width < .72;
        yaw = (longways ? Math.PI / 2 : 0) + (tactical ? lerp(-.10, .12, p) : lerp(-.45, -.20, p));
        pitch = tactical ? 1.44 : lerp(.95, 1.16, p);
        distance = groundDistance(config.field, yaw, pitch, camera.aspect, camera.fov, layout);
        focus.set(0, 0, 0);
      }
    }

    // Travel around the subject when cutting from behind it to in front of it.
    // Blending positions directly would move the camera through the player.
    if (!shot) {
      offset.subVectors(camera.position, arena.target);
      const baseDistance = offset.length();
      shot = {focus:arena.target.clone(), yaw:Math.atan2(offset.x, -offset.y),
        pitch:Math.asin(clamp(offset.z / (baseDistance || 1), -1, 1)),
        distance:baseDistance, x:homeX, y:homeY};
    }
    const alpha = snap || reduced.matches ? 1 : chapter < 0
      ? 1 - Math.exp(-dt / 82) : 1 - Math.exp(-Math.min(dt, 80) / 165);
    shot.focus.lerp(focus, alpha);
    shot.yaw += angleDelta(shot.yaw, yaw) * alpha;
    shot.pitch = lerp(shot.pitch, pitch, alpha);
    shot.distance = lerp(shot.distance, distance, alpha);
    shot.x = lerp(shot.x, x, alpha);
    shot.y = lerp(shot.y, y, alpha);
    const horizontal = shot.distance * Math.cos(shot.pitch);
    camera.position.set(Math.sin(shot.yaw) * horizontal, -Math.cos(shot.yaw) * horizontal,
      shot.distance * Math.sin(shot.pitch)).add(shot.focus);
    camera.position.z = Math.max(.20, camera.position.z);
    camera.lookAt(shot.focus);
    // The heat and markings sit millimetres above the turf. The close-up's
    // near plane loses that depth precision from across the stadium.
    camera.near = Math.max(.035, (shot.distance - 9) * .075);
    camera.setViewOffset(w, h, (.5 - shot.x) * w, (.5 - shot.y) * h, w, h);
    return chapter === 3 || chapter === 2 && !hardwarePlayer;
  }

  function telemetry(arena, time) {
    const {frame} = arena;
    const current = chapter >= 0 && player && frame.robots[player.name];
    const pose = current && frame.poses[current.name];
    if (rig !== arena.rig) {
      rig = arena.rig;
      joints = rig.filter(link => Number.isInteger(link.joint))
        .map(link => [link.name.replace(/_link$/, ''), 7 + link.joint]);
      knee = rig.findIndex(link => link.name === 'left_knee_pitch_link');
    }
    let hardware = null;
    const unit = chapter === 2 && arena.units.get(hardwarePlayer);
    if (unit?.head && knee >= 0) {
      const project = point => {
        point.project(arena.camera);
        if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) return null;
        return [(point.x + 1)*.5, (1 - point.y)*.5];
      };
      const head = project(t2LensOrigin(unit.head, vertex));
      const torso = project(rig[0].geometry.boundingBox.getCenter(vertex).applyMatrix4(unit.root.matrixWorld));
      const joint = project(vertex.setFromMatrixPosition(unit.links[knee].matrixWorld));
      if (head && torso && joint) hardware = {head, torso, knee:joint};
    }
    const {length, width} = arena.config.field;
    return {chapter, progress, time, clock:frame.clock, field:{length, width}, ball:frame.ball && {...frame.ball}, vision, hardware,
      player:pose ? {seat:current.name, team:current.team_color, number:current.player_id,
        x:current.x, y:current.y, z:current.z, joints:Object.fromEntries(joints.map(([name, i]) => [name, pose[i]]))}
        : null};
  }

  return {select, apply, telemetry, get solo() { return chapter === 2 ? hardwarePlayer : null; }};
}
