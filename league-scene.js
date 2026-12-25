import * as THREE from "./vendor/three/three.module.js";
import { Arena } from "./live/static/arena.js";
import { makeStadium, robotMaterials } from "./live/static/stadium.js";

const WIDTH = 1110;
const HEIGHT = 600;
const FRAME_TIME = 1.90;
const asset = path => new URL(path, import.meta.url);
const vector = (x, y, z) => new THREE.Vector3(x, y, z);

function graphicMaterial(uniforms, fragmentShader) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec2 coords;
      void main() {
        coords = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 coords;
      ${fragmentShader}
      `,
    transparent: true,
    depthWrite: false,
  });
}

function pitchSurface(length, width) {
  return graphicMaterial({ extent: { value: new THREE.Vector2(length, width) } }, `
    uniform vec2 extent;
    void main() {
      vec2 position = (coords - .5) * extent;
      vec2 edgeDistance = (.5 - abs(coords - .5)) * extent;
      float edge = min(edgeDistance.x, edgeDistance.y);
      // Minor half-metre ticks and brighter two-metre grid, in pitch coordinates.
      vec2 ticks = abs(fract(position * 2. + .5) - .5) / 2.;
      vec2 major = abs(fract(position / 2. + .5) - .5) * 2.;
      float grid = 1. - smoothstep(.008, .030, min(ticks.x, ticks.y));
      float rule = 1. - smoothstep(.013, .048, min(major.x, major.y));
      float rim = 1. - smoothstep(.017, .070, edge);
      float glow = exp(-4.8 * edge);
      float finish = smoothstep(0., .9, coords.y);
      vec3 dark = mix(vec3(.009, .041, .053), vec3(.024, .108, .118), finish);
      gl_FragColor = vec4(dark + vec3(.07, .32, .33) * (.24 * grid + .32 * rule + .4 * glow)
        + rim * vec3(.25, .77, .72), .52 + .11 * grid + .08 * rule + .1 * glow + .15 * rim);
      #include <colorspace_fragment>
    }`);
}

function whiteMarkings(map) {
  return graphicMaterial({ marks: { value: map } }, `
    uniform sampler2D marks;
    void main() {
      float core = texture2D(marks, coords).a;
      vec2 delta = vec2(.0030, .0030);
      float glow = 0.;
      for (int x = -2; x <= 2; ++x) for (int y = -2; y <= 2; ++y) {
        vec2 distance = vec2(float(x), float(y));
        glow += exp(-.41 * dot(distance, distance)) * texture2D(marks, coords + delta * distance).a;
      }
      gl_FragColor = vec4(mix(vec3(.1, .68, .63), vec3(.91, 1., .98), core),
        clamp(.91 * core + .035 * glow, 0., 1.));
      #include <colorspace_fragment>
    }`);
}

export function hologram(world, field, ground) {
  const lightPaint = new THREE.MeshBasicMaterial({ color: 0xebfff9, toneMapped: false });
  const netPaint = new THREE.MeshBasicMaterial({ color: 0x89ece2, transparent: true,
    opacity: .44, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const original = new Set();
  const length = field.length + 2 * Math.max(1.5, field.border_strip_width ?? 0);
  const width = field.width + 2 * Math.max(1.5, field.border_strip_width ?? 0);
  for (const item of world.children) {
    if (item.isLight || item === ground.ball || item === ground.ballShadow) continue;
    const dimensions = item.geometry?.parameters;
    const surface = dimensions?.width === length && dimensions?.height === width && item.position.z === 0;
    const marks = dimensions?.width === field.length + .4 && dimensions?.height === field.width + .4;
    const goal = Math.abs(item.position.x) >= field.length / 2 && Math.abs(item.position.x) <=
      field.length / 2 + field.goal_depth && Math.abs(item.position.y) <= field.goal_width;
    if (!(surface || marks || goal)) {
      item.visible = false;
      continue;
    }
    original.add(item.material);
    if (surface) {
      item.renderOrder = 1;
      item.material = pitchSurface(length, width);
    } else if (marks) {
      item.renderOrder = 2;
      item.material = whiteMarkings(item.material.map);
    } else if (item.material.map) {
      const map = item.material.map;
      item.material = netPaint.clone();
      item.material.map = map;
      item.renderOrder = 3;
    } else {
      item.material = lightPaint;
    }
  }
  netPaint.dispose();
  // The projection plate follows Arena's real playing surface and run-off strip.
  const plate = new THREE.BoxGeometry(length - .026, width - .026, .23);
  const base = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({ color: 0x164f58,
    opacity: .33, transparent: true, depthWrite: false, toneMapped: false }));
  base.position.z = -.15;
  world.add(base);
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(plate), new THREE.LineBasicMaterial({
    color: 0x5fe8bf, transparent: true, opacity: .65, depthWrite: false, toneMapped: false,
  }));
  edge.position.copy(base.position);
  world.add(edge);
  return { original, length, width };
}

export function teamMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .46, metalness: .05 });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
      float edge = pow(1. - max(0., dot(normal, normalize(vViewPosition))), 3.);
      outgoingLight = outgoingLight * .28 + diffuseColor.rgb * .43;
      outgoingLight += (.035 + edge * .53) * mix(diffuseColor.rgb, vec3(.82, .95, 1.), .47);
      #include <opaque_fragment>
    `);
  };
  return material;
}

export function outlinePlayers(arena) {
  // Outlines are generated from the T2 link geometry, with shallow triangle
  // joins omitted. The outlines share the same authored joint poses as the skin.
  const edges = arena.rig.map(link => new THREE.EdgesGeometry(link.geometry, 46));
  const finish = {
    1: { paint: 0x2889fb, lines: 0x87c8ff },
    2: { paint: 0xf54850, lines: 0xffa39c },
  };
  const lines = Object.fromEntries(Object.entries(finish).map(([team, palette]) =>
    [team, new THREE.LineBasicMaterial({ color: palette.lines, toneMapped: false,
      transparent: true, opacity: .82, depthTest: true, depthWrite: false })]));
  const outlines = [];
  for (const unit of arena.units.values()) {
    unit.color.set(finish[unit.team].paint);
    arena.world.add(unit.root);
    unit.links.forEach((link, i) => {
      const outline = new THREE.LineSegments(edges[i], lines[unit.team]);
      // Raise edge samples off the surface just enough to avoid coplanar fighting.
      outline.scale.setScalar(1.009);
      outline.renderOrder = 4;
      link.add(outline);
      outlines.push(outline);
    });
  }
  return outlines;
}

export function framePlateCamera(camera, aspect, { length, width }) {
  camera.up.set(0, 0, 1);
  camera.position.set(13, -46, 32);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const bounds = new THREE.Box3().setFromPoints([-length / 2, length / 2].flatMap(x =>
    [-width / 2, width / 2].flatMap(y => [-.26, 0].map(z => vector(x, y, z)
      .applyMatrix4(camera.matrixWorldInverse)))));
  const height = Math.max((bounds.max.x - bounds.min.x) / (aspect * .94), (bounds.max.y - bounds.min.y) / .80);
  Object.assign(camera, {
    left: -height * aspect / 2, right: height * aspect / 2,
    bottom: bounds.min.y - height * .09, top: bounds.min.y + height * .91,
  });
  camera.updateProjectionMatrix();
}

export function plateRobotMaterial(name, kit, ink) {
  return /trunk|head_pitch|hip_yaw|knee_pitch|shoulder_pitch|elbow_yaw|wrist_pitch|ankle_roll/.test(name) ? kit : ink;
}

class LeaguePlate extends Arena {
  frameCamera() { framePlateCamera(this.camera, this.w / this.h, this.fieldDimensions); }
  dress() {
    const { kit, ink } = this.materials;
    this.batches.forEach((batch, i) => batch.material = plateRobotMaterial(this.rig[i].name, kit, ink));
  }
}

export async function readLeagueFrame(signal) {
  const response = await fetch(asset("./studio-arena/poses.json"), { signal, cache: "no-cache" });
  if (!response.ok) throw Error(`Studio Arena pose archive: HTTP ${response.status}`);
  const { config, frames } = await response.json();
  const frame = frames.find(sample => Math.abs(sample.sim_time - FRAME_TIME) < .005);
  if (!frame?.ball || Object.keys(config.teams).length !== 10 ||
      !Object.keys(config.teams).every(seat => frame.poses[seat])) throw Error("Expected a recorded 5v5 frame");
  return { config, frame };
}

// The homepage's fallback is baked from this scene rather than drawn separately.
export async function renderLeaguePitch(host) {
  const { config, frame } = await readLeagueFrame();
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `display:block;width:${WIDTH}px;height:${HEIGHT}px`;
  host.replaceChildren(canvas);
  const arena = new LeaguePlate(host, null, () => {}, {
    quality: "balanced", shadows: false, fps: 30, resolutionScale: 100 / Math.min(devicePixelRatio, 1),
  });
  const world = new THREE.Scene();
  const ground = makeStadium(world, config.field, config.ball_radius);
  const fieldDimensions = hologram(world, config.field, ground);
  const materials = robotMaterials();
  materials.kit.dispose();
  materials.kit = teamMaterial();
  materials.ink.color.set(0x597a8d);
  materials.ink.metalness = .12;
  materials.ink.roughness = .56;
  const abort = new AbortController();
  const clock = { readRig: () => fetch(asset("./live/static/t2.json"), { signal: abort.signal }) };
  Object.assign(arena, { config, canvas, world, ground, fieldDimensions, materials, abort,
    playback: clock, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, .5, 120),
    turfOverlay: { advance() {}, dispose() {} }, mode: "broadcast", latest: frame, replay: frame,
  });
  ground.updateStands = () => {};
  world.background = null;
  world.fog = null;
  const originalBallMap = ground.ball.material.map;
  ground.ball.material.map = null;
  ground.ball.material.color.set(0xf8ffdf);
  try {
    arena.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    arena.renderer.toneMapping = THREE.NoToneMapping;
    arena.configure();
    // Avoid sky/fog and HDR computations in the opaque stadium look.
    world.environment = null;
    await arena.rigs.full;
    if (!arena.rig || !arena.batches) throw Error(arena.detail || "T2 rig didn't load");
    outlinePlayers(arena);
    arena.render(performance.now());
    const getBlob = (type, quality) => new Promise((resolve, reject) => canvas.toBlob(blob =>
      blob ? resolve(blob) : reject(Error("Canvas export failed")), type, quality));
    return { canvas, frameTime: frame.sim_time, playerCount: arena.units.size, getBlob, dispose: () => arena.detach() };
  } catch (error) {
    arena.detach();
    throw error;
  } finally {
    fieldDimensions.original.forEach(material => material.dispose());
    originalBallMap.dispose();
  }
}
