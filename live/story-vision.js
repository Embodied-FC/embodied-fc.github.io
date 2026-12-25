import * as T from '/vendor/three/three.module.js';
import { linkShadow } from './static/timeline.js';

// T2 v1p2-games-2026 body camera parameters; archives only store qpos.
const imageSize = [544, 448];
const intrinsics = [208.712941, 208.883379, 272, 224];
const mount = new T.Vector3(.08622, .03420, .08288);
const mountRotation = new T.Quaternion(0, .3001231509, 0, .9539004635).normalize();
const maxRange = 16, near = .05, margin = .02;
const [width, height] = imageSize;
const [fx, fy, cx, cy] = intrinsics;
const left = cx / fx, right = (width - 1 - cx) / fx;
const top = cy / fy, bottom = (height - 1 - cy) / fy;
const degrees = T.MathUtils.radToDeg;
const fov = [degrees(Math.atan(left) + Math.atan(right)), degrees(Math.atan(top) + Math.atan(bottom))];
const cornerDirections = [[left, top], [-right, top], [-right, -bottom], [left, -bottom]];
const cyan = 0x49eaff, amber = 0xffad5c;
const v3 = (x, y, z) => new T.Vector3(x, y, z);

export function t2LensOrigin(head, target) {
  return target.copy(mount).applyMatrix4(head.matrixWorld);
}

// Convex polygon intersection; signed(point) is positive on the kept side.
function clip(points, signed, between) {
  if (!points.length) return points;
  const result = [];
  let a = points.at(-1), sa = signed(a);
  for (const b of points) {
    const sb = signed(b);
    if ((sa >= 0) !== (sb >= 0)) result.push(between(a, b, sa / (sa - sb)));
    if (sb >= 0) result.push(b);
    a = b;
    sa = sb;
  }
  return result;
}

const mix2 = ([x, y], [u, v], t) => [x + (u-x)*t, y + (v-y)*t];
const mix3 = (a, b, t) => a.clone().lerp(b, t);
const toTriangles = (points, out) => {
  for (let i = 1; i < points.length - 1; i++) out.push(points[0], points[i], points[i+1]);
};

function surface(group, size, options) {
  const geometry = new T.BufferGeometry();
  const position = new T.BufferAttribute(new Float32Array(size * 3), 3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  const material = new T.MeshBasicMaterial({ transparent:true, depthWrite:false, side:T.DoubleSide,
    toneMapped:false, ...options });
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  group.add(mesh);
  return {mesh, set(points) {
    const count = Math.min(points.length, position.count);
    for (let i = 0; i < count; i++) {
      const p = points[i];
      position.setXYZ(i, p.x, p.y, p.z);
    }
    position.needsUpdate = true;
    geometry.setDrawRange(0, count);
  }};
}

function trace(group, radius, color) {
  const geometry = new T.CylinderGeometry(radius, radius, 1, 8);
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({color, toneMapped:false}));
  const direction = v3(), axis = v3(0, 1, 0);
  group.add(mesh);
  return {mesh, set(a, b) {
    direction.subVectors(b, a);
    const length = direction.length();
    mesh.visible = length > .001;
    if (!mesh.visible) return;
    mesh.position.copy(a).lerp(b, .5);
    mesh.quaternion.setFromUnitVectors(axis, direction.divideScalar(length));
    mesh.scale.y = length;
  }};
}

function dot(group, radius, color) {
  const mesh = new T.Mesh(new T.SphereGeometry(radius, 12, 8),
    new T.MeshBasicMaterial({color, toneMapped:false}));
  group.add(mesh);
  return mesh;
}

// Same 4 calibrated planes, pitch rectangle and 24-sided range cap as
// CameraPerception.ground_footprint, before subtracting link shadows.
function footprint(field, origin, forward, lateral, up) {
  const x = field.length / 2, y = field.width / 2;
  let points = [[-x,-y], [x,-y], [x,y], [-x,y]];
  const planes = [
    forward.clone().multiplyScalar(left).sub(lateral),
    forward.clone().multiplyScalar(right).add(lateral),
    forward.clone().multiplyScalar(top).sub(up),
    forward.clone().multiplyScalar(bottom).add(up),
  ];
  for (const normal of planes)
    points = clip(points, ([x, y]) => normal.x*x + normal.y*y - normal.dot(origin), mix2);
  const radius = Math.sqrt(Math.max(0, maxRange**2 - origin.z**2)) * Math.cos(Math.PI / 24);
  for (let i = 0; i < 24 && points.length; i++) {
    const angle = i * Math.PI / 12, x = Math.cos(angle), y = Math.sin(angle);
    points = clip(points, p => radius - x*(p[0]-origin.x) - y*(p[1]-origin.y), mix2);
  }
  return points;
}

// Arena's ball-sphere acceptance at the image edge, with optical X right and Y down.
function ballPixel(delta, forward, lateral, up, radius) {
  const z = delta.dot(forward);
  if (z <= near || delta.lengthSq() > maxRange**2) return null;
  const x = -delta.dot(lateral), y = -delta.dot(up);
  const u = Math.atan2(x, z), v = Math.atan2(y, z);
  const mx = Math.asin(Math.min(1, radius / Math.hypot(x, z)));
  const my = Math.asin(Math.min(1, radius / Math.hypot(y, z)));
  if (u < -Math.atan(left) - mx || u > Math.atan(right) + mx ||
      v < -Math.atan(top) - my || v > Math.atan(bottom) + my) return null;
  const clamp = T.MathUtils.clamp;
  return [clamp(cx + fx*x/z, 0, width-1), clamp(cy + fy*y/z, 0, height-1)];
}

export function createStoryVision() {
  let group, glass, turf, shade, edges, lens, ballRay, hitDot;
  const eye = v3(), forward = v3(), lateral = v3(), up = v3(), delta = v3();
  const rotation = new T.Quaternion(), ray = new T.Ray(), localRay = new T.Ray();
  const inverse = new T.Matrix4(), localHit = v3(), target = v3();

  function setup(world) {
    group = new T.Group();
    world.add(group);
    glass = surface(group, 60, {color:cyan, opacity:.13});
    turf = surface(group, 90, {color:cyan, opacity:.25});
    shade = surface(group, 12000, {color:0x041820, opacity:.58, stencilWrite:true,
      stencilRef:1, stencilFunc:T.NotEqualStencilFunc, stencilZPass:T.ReplaceStencilOp});
    // Stencil paints the union of the link shadows after the footprint without overdraw.
    turf.mesh.renderOrder = -2;
    shade.mesh.renderOrder = -1;
    edges = Array.from({length:12}, () => trace(group, .007, cyan));
    lens = dot(group, .031, cyan);
    ballRay = trace(group, .012, cyan);
    hitDot = dot(group, .038, amber);
  }

  function update(arena, seat) {
    const head = arena.units.get(seat)?.head;
    if (!head?.visible || !arena.world) {
      if (group) group.visible = false;
      return null;
    }
    if (!group) setup(arena.world);
    group.visible = true;
    t2LensOrigin(head, eye);
    head.getWorldQuaternion(rotation).multiply(mountRotation);
    forward.set(1, 0, 0).applyQuaternion(rotation);
    lateral.set(0, 1, 0).applyQuaternion(rotation);
    up.set(0, 0, 1).applyQuaternion(rotation);
    lens.position.copy(eye);

    // Compact three-dimensional cutaway; the full calibrated range is on the grass.
    const distance = 1.05;
    const far = cornerDirections.map(([x,y]) =>
      eye.clone().addScaledVector(forward, distance).addScaledVector(lateral, x*distance)
        .addScaledVector(up, y*distance));
    const faces = [[...far]];
    for (let i = 0; i < 4; i++) faces.push([eye, far[i], far[(i+1)%4]]);
    const glassPoints = [], sides = [];
    for (const face of faces) {
      const polygon = clip(face, p => p.z - .016, mix3);
      toTriangles(polygon, glassPoints);
      // Keep the cutaway perimeter and its ground intersection, deduplicating shared edges.
      polygon.forEach((b, i) => {
        const a = polygon[(i+polygon.length-1)%polygon.length];
        if (!sides.some(([p,q]) => (p.distanceToSquared(a) + q.distanceToSquared(b) < 1e-8) ||
            (p.distanceToSquared(b) + q.distanceToSquared(a) < 1e-8))) sides.push([a,b]);
      });
    }
    edges.forEach((edge, i) => {
      if (sides[i]) edge.set(...sides[i]);
      else edge.mesh.visible = false;
    });
    glass.set(glassPoints);

    const field = arena.config.field, radius = arena.config.ball_radius;
    const ground = footprint(field, eye, forward, lateral, up), points = [], shadows = [];
    toTriangles(ground.map(([x,y]) => v3(x,y,.020)), points);
    turf.set(points);
    const ball = arena.frame.ball;
    const uv = ball ? ballPixel(delta.set(ball.x, ball.y, ball.z).sub(eye), forward, lateral, up, radius) : null;
    const state = {state:ball ? 'outside' : 'missing', uv:null};
    const distanceToBall = uv ? delta.length() : 0;
    let closest = distanceToBall - radius - margin;
    if (uv) ray.set(eye, delta.multiplyScalar(1 / distanceToBall));
    for (const [other, unit] of arena.units) {
      if (seat === other || !unit.root.visible || unit.root.position.distanceToSquared(eye) > (maxRange+1)**2) continue;
      unit.links.forEach((link, i) => {
        const {bounds, geometry} = arena.rig[i];
        if (uv) {
          inverse.copy(link.matrixWorld).invert();
          localRay.copy(ray).applyMatrix4(inverse);
          if (localRay.intersectBox(geometry.boundingBox, localHit)) {
            const hit = localHit.applyMatrix4(link.matrixWorld).distanceTo(eye);
            if (hit < closest) closest = hit;
          }
        }
        if (!ground.length) return;
        let hull = linkShadow(eye, bounds.map(p => p.clone().applyMatrix4(link.matrixWorld)), 2*maxRange);
        ground.forEach(([x,y], i) => {
          const [u,v] = ground[(i+1)%ground.length];
          hull = clip(hull, ([a,b]) => (u-x)*(b-y) - (v-y)*(a-x), mix2);
        });
        toTriangles(hull.map(([x,y]) => v3(x,y,.023)), shadows);
      });
    }
    shade.set(shadows);

    if (uv) {
      const blocked = closest < distanceToBall - radius - margin;
      state.state = blocked ? 'occluded' : 'visible';
      state.uv = uv;
      ray.at(blocked ? closest : distanceToBall - radius, target);
      ballRay.mesh.material.color.setHex(blocked ? amber : cyan);
      ballRay.set(eye, target);
      if (blocked) hitDot.position.copy(target);
      hitDot.visible = blocked;
    } else {
      ballRay.mesh.visible = hitDot.visible = false;
    }
    return {imageSize, fov, ball:state, origin:eye.toArray(), forward:forward.toArray()};
  }

  return {update};
}
