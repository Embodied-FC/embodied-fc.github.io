import * as THREE from "./vendor/three/three.module.js";
import { Arena } from "./live/static/arena.js";
import { makeStadium, robotMaterials } from "./live/static/stadium.js";
import { framePlateCamera, hologram, outlinePlayers, plateRobotMaterial, readLeagueFrame, teamMaterial } from "./league-scene.js?v=starter2";

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const stage = (p, begin, end) => smoothstep(p, begin, end);

function capture(world) {
  const view = new Map();
  world.traverse(node => view.set(node, {
    visible: node.visible, material: node.material, geometry: node.geometry, renderOrder: node.renderOrder,
  }));
  return view;
}

function restore(view, alternate) {
  for (const [node, properties] of view) Object.assign(node, properties);
  for (const node of alternate.keys()) if (!view.has(node)) node.visible = false;
}

function triangleGeometry(source) {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  const count = geometry.attributes.position.count;
  const corners = new Uint8Array(3 * count);
  for (let i = 0; i < count; i++) corners[3 * i + i % 3] = 255;
  geometry.setAttribute("triangleCorner", new THREE.Uint8BufferAttribute(corners, 3, true));
  return geometry;
}

function triangleMaterial(color, strength, fill) {
  const material = new THREE.MeshBasicMaterial({ color, toneMapped: false, side: THREE.FrontSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.lineStrength = { value: strength };
    shader.uniforms.solidStrength = { value: fill };
    shader.vertexShader = `attribute vec3 triangleCorner; varying vec3 corner;\n${shader.vertexShader}`
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ncorner = triangleCorner;");
    shader.fragmentShader = `varying vec3 corner; uniform float lineStrength, solidStrength;\n${shader.fragmentShader}`
      .replace("#include <opaque_fragment>", `
        vec3 pixel = fwidth(corner);
        vec3 inside = smoothstep(pixel * .20, pixel * 1.6, corner);
        float meshEdge = (1. - min(min(inside.x, inside.y), inside.z));
        // Use the real triangle edges; attenuate only those sub-pixel faces
        // which would otherwise turn the model into a bright solid patch.
        float undersampled = smoothstep(.64, 1.48, max(max(pixel.x, pixel.y), pixel.z));
        outgoingLight = diffuseColor.rgb * (solidStrength +
          meshEdge * lineStrength * mix(1., .2, undersampled));
        #include <opaque_fragment>
      `);
  };
  return material;
}

function makeWireStyle(photo, ground, field) {
  const { length, width } = field;
  const geometry = new Map();
  const get = native => {
    if (!geometry.has(native)) geometry.set(native, triangleGeometry(native));
    return geometry.get(native);
  };
  const chassis = triangleMaterial(0xd0fff5, .76, .04);
  const kit = triangleMaterial(0xeaedff, .86, .18);
  const turf = triangleMaterial(0x54ddbc, .35, .10);
  const stands = triangleMaterial(0x45a79a, .65, .12);
  const goal = triangleMaterial(0xe5fff9, .68, .20);
  const ball = triangleMaterial(0xf4ffde, .92, .2);
  const wire = new Map();
  for (const [node, state] of photo) {
    let material = state.material, mesh = state.geometry, visible = state.visible;
    if (node === ground.ball) {
      material = ball;
      mesh = get(mesh);
    } else if (node.isMesh) {
      const params = mesh.parameters;
      const markings = params?.width === length + .4 && params?.height === width + .4;
      if (params?.radius > 10 || params?.width > 100) visible = false;
      else if (material.isShaderMaterial || markings || material.transparent) {
        // Preserve the painted rules, net apertures and shadow alpha masks.
      } else {
        mesh = get(mesh);
        material = node.isInstancedMesh ? stands : params?.width > length ? turf : goal;
      }
    }
    wire.set(node, { ...state, material, geometry: mesh, visible });
  }
  return { wire, kit, chassis, get, dispose() {
    for (const mesh of geometry.values()) mesh.dispose();
    for (const material of [kit, chassis, turf, stands, goal, ball]) material.dispose();
  } };
}

function makeBlender(renderer) {
  const type = renderer.extensions.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType;
  // Allocate for the viewport once. Docking only changes the occupied region,
  // so scrolling does not repeatedly rebuild the two depth/color buffers.
  const scale = resolutionScale(innerWidth, innerHeight);
  const width = Math.max(1, Math.round(innerWidth * scale));
  const height = Math.max(1, Math.round(innerHeight * scale));
  const target = () => new THREE.WebGLRenderTarget(width, height, { type });
  const from = target(), to = target();
  const screen = new THREE.Scene();
  const uniforms = { fromScene: { value: from.texture }, toScene: { value: to.texture },
    blend: { value: 0 }, photo: { value: false }, toneMappingExposure: { value: 1 },
    sampleSize: { value: new THREE.Vector2(1, 1) },
  };
  const material = new THREE.ShaderMaterial({ uniforms, toneMapped: false, depthTest: false,
    depthWrite: false, blending: THREE.NoBlending,
    vertexShader: `varying vec2 coords;
      void main() { coords = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `
      #include <tonemapping_pars_fragment>
      varying vec2 coords;
      uniform sampler2D fromScene, toScene;
      uniform vec2 sampleSize;
      uniform float blend;
      uniform bool photo;
      void main() {
        vec2 uv = coords * sampleSize;
        vec4 a = texture2D(fromScene, uv);
        // These textures contain linear, premultiplied pixels.
        if (photo) a.rgb = AgXToneMapping(a.rgb / max(a.a, 1e-4)) * a.a;
        vec4 c = blend > 0. ? mix(a, texture2D(toScene, uv), blend) : a;
        gl_FragColor = vec4(linearToOutputTexel(vec4(c.rgb / max(c.a, 1e-4), 1.)).rgb * c.a, c.a);
      }`,
  });
  const plane = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(plane, material);
  quad.frustumCulled = false;
  screen.add(quad);
  const projection = new THREE.Camera();
  return { from, to,
    size(w, h) {
      const fit = Math.min(1, width / w, height / h);
      const sw = Math.max(1, Math.round(w * fit)), sh = Math.max(1, Math.round(h * fit));
      from.viewport.set(0, 0, sw, sh);
      to.viewport.copy(from.viewport);
      uniforms.sampleSize.value.set(sw / width, sh / height);
    },
    paint(blend, photo) {
      uniforms.blend.value = blend;
      uniforms.photo.value = photo;
      renderer.setRenderTarget(null);
      renderer.render(screen, projection);
    },
    dispose() { from.dispose(); to.dispose(); plane.dispose(); material.dispose(); },
  };
}

function resolutionScale(width, height) {
  return Math.min(1.35, devicePixelRatio, Math.sqrt(1_100_000 / (width * height)));
}

function movingCamera(field, pose) {
  const camera = new THREE.PerspectiveCamera(41, 1, .07, 120);
  const plate = new THREE.OrthographicCamera(-1, 1, 1, -1, .5, 120);
  const focus = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const close = new THREE.Vector3(pose[0] + .23, pose[1], .72);
  camera.up.set(0, 0, 1);
  return (p, aspect) => {
    framePlateCamera(plate, aspect, field);
    if (p >= .92) return plate;
    const travel = stage(p, .25, .92);
    const ortho = stage(p, .49, .92);
    const detail = stage(p, 0, .24);
    focus.copy(close).lerp(origin, travel);
    const yaw = lerp(lerp(1.00, .94, detail), Math.atan2(plate.position.x, -plate.position.y), travel);
    const finalDistance = plate.position.length();
    const pitch = lerp(lerp(.075, .15, detail), Math.asin(plate.position.z / finalDistance), travel);
    const closeDistance = 3.25 * Math.max(1, .76 / aspect);
    const distance = closeDistance * Math.pow(finalDistance / closeDistance, travel);
    const reach = distance * Math.cos(pitch);
    camera.position.set(Math.sin(yaw) * reach, -Math.cos(yaw) * reach, distance * Math.sin(pitch)).add(focus);
    camera.lookAt(focus);
    camera.aspect = aspect;
    const plateFov = THREE.MathUtils.radToDeg(2 * Math.atan((plate.top - plate.bottom) / (2 * finalDistance)));
    camera.fov = lerp(41, plateFov, travel);
    camera.near = lerp(.07, .5, travel);
    camera.updateProjectionMatrix();
    // Give the homogeneous projections equal W at the focus before blending.
    // This takes the perspective continuously to the exported orthographic view.
    const matrix = camera.projectionMatrix.elements;
    const flat = plate.projectionMatrix.elements;
    for (let i = 0; i < matrix.length; i++) matrix[i] = lerp(matrix[i] / distance, flat[i], ortho);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
    return camera;
  };
}

function preloadImages() {
  return Promise.all(["./turf.png", "./football.png"].map(async src => {
    const image = new Image();
    image.src = new URL(src, import.meta.url);
    await image.decode();
    return image;
  }));
}

// This controller owns only the canvas. Scroll and fallback remain with its host.
export async function createTransition(host) {
  const abort = new AbortController();
  const [{ config, frame }, [turfImage, ballImage]] = await Promise.all([
    readLeagueFrame(abort.signal), preloadImages(),
  ]);
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none";

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    throw Error([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join("\n"));
  };
  const world = new THREE.Scene();
  const ground = makeStadium(world, config.field, config.ball_radius);
  const background = world.background, fog = world.fog;
  // The stadium's hemisphere can cross the horizon in the close, low shot.
  // Use the existing sky clear color throughout that shot.
  for (const node of world.children) if (node.geometry?.parameters?.radius > 10) node.visible = false;
  const photoWorld = capture(world);
  const field = hologram(world, config.field, ground);
  const holoWorld = capture(world);
  restore(photoWorld, holoWorld);
  const turf = world.children.find(({ geometry, position }) =>
    geometry?.parameters?.width === field.length && geometry?.parameters?.height === field.width && position.z === 0);
  for (const [map, image] of [[turf.material.map, turfImage], [ground.ball.material.map, ballImage]]) {
    // Stadium also loads these textures, but the first rendered frame must not
    // depend on either loader callback winning a race with T2 initialization.
    map.image = image;
    map.needsUpdate = true;
  }
  const materials = robotMaterials();
  const photoKit = materials.kit;
  const holoKit = teamMaterial();
  const holoInk = materials.ink.clone();
  holoInk.color.set(0x597a8d);
  holoInk.roughness = .56;
  holoInk.metalness = .12;
  const photoBall = ground.ball.material;
  const holoBall = photoBall.clone();
  holoBall.map = null;
  holoBall.color.set(0xf8ffdf);
  // Match the homepage finish and turf without a scrolling shadow-map pass.
  const arena = new Arena(host, null, () => {}, { quality: "balanced", finish: "pearl", shadows: false, fps: 30 });
  const archive = { readRig: () => fetch(new URL("./live/static/t2.json", import.meta.url), { signal: abort.signal }) };
  Object.assign(arena, { config, canvas, renderer, world, ground, materials, abort, playback: archive,
    mode: "broadcast", latest: frame, replay: frame,
    turfOverlay: { advance() {}, dispose() {} },
  });
  const photoSky = background.clone();
  const wireSky = new THREE.Color(0x101f27);
  let wireStyle, outlines = [], photoBatches, blend, resize, request;
  let progress = 0, posed = false, disposed = false, previousProgress, previousWidth, previousHeight;
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(request);
    resize?.disconnect();
    blend?.dispose();
    wireStyle?.dispose();
    for (const [node, state] of holoWorld) {
      if (state.material !== photoWorld.get(node)?.material) {
        state.material?.uniforms?.marks?.value?.dispose();
        state.material?.dispose();
      }
    }
    for (const detached of [holoKit, holoInk, holoBall]) detached.dispose();
    materials.kit = photoKit;
    if (arena.world) {
      restore(photoWorld, holoWorld);
      photoBatches?.forEach((state, i) => Object.assign(arena.batches[i], state));
    }
    arena.detach();
  }
  try {
    arena.configure();
    await arena.rigs.full;
    if (!arena.rig || !arena.batches) throw Error(arena.detail || "T2 mesh unavailable");
    photoBatches = arena.batches.map(batch => ({ material: batch.material, geometry: batch.geometry }));
    outlines = outlinePlayers(arena);
    wireStyle = makeWireStyle(photoWorld, ground, config.field);
    const wireBatches = arena.batches.map((batch, i) => ({ geometry: wireStyle.get(batch.geometry),
      material: plateRobotMaterial(arena.rig[i].name, wireStyle.kit, wireStyle.chassis),
    }));
    const holoBatches = arena.batches.map((batch, i) => ({ geometry: batch.geometry,
      material: plateRobotMaterial(arena.rig[i].name, holoKit, holoInk),
    }));
    const cameraAt = movingCamera(field, frame.poses.blue_2);
    const styles = {
      photo: { nodes: photoWorld, batches: photoBatches, kit: photoKit, sky: photoSky, fog, environment: ground.reflection },
      wire: { nodes: wireStyle.wire, batches: wireBatches, kit: wireStyle.kit },
      hologram: { nodes: holoWorld, batches: holoBatches, kit: holoKit },
    };
    function setStyle(style) {
      const view = styles[style];
      restore(view.nodes, style === "hologram" ? photoWorld : holoWorld);
      world.background = view.sky ?? null;
      world.fog = view.fog ?? null;
      world.environment = view.environment ?? null;
      materials.kit = view.kit;
      arena.batches.forEach((batch, i) => Object.assign(batch, view.batches[i]));
      const plate = style === "hologram";
      outlines.forEach(line => line.visible = plate);
      if (plate) ground.ball.material = holoBall;
      else ground.updateStands(arena.camera.position);
    }
    function draw(style, target = null) {
      renderer.setRenderTarget(target);
      renderer.toneMapping = style === "photo" ? THREE.AgXToneMapping : THREE.NoToneMapping;
      renderer.setClearColor(style === "wire" ? wireSky : 0, style === "wire" ? 1 - stage(progress, .42, .67) : 0);
      setStyle(style);
      arena.camera.layers.enable(1);
      arena.drawRobots();
      renderer.render(world, arena.camera);
    }
    function paint(now, first = false) {
      request = undefined;
      if (disposed || (!first && document.hidden)) return;
      if (renderer.getContext().isContextLost()) throw Error("League WebGL context lost");
      const width = host.clientWidth, height = host.clientHeight;
      if (first && !(width && height)) throw Error("League transition viewport is unavailable");
      if (!(width && height) || (width === previousWidth && height === previousHeight && progress === previousProgress)) return;
      previousWidth = width;
      previousHeight = height;
      previousProgress = progress;
      arena.camera = cameraAt(progress, width / height);
      if (!posed) {
        // Arena applies the archival quaternions, joints, foot contacts and ball pose once.
        arena.frameCamera = () => {};
        renderer.toneMapping = THREE.AgXToneMapping;
        setStyle("photo");
        arena.render(now);
        posed = arena.status === "ready";
        if (!posed) throw Error("League did not render the archival pose");
      }
      const scale = resolutionScale(width, height);
      const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
      if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
      const scan = stage(progress, .08, .30), projection = stage(progress, .62, .88);
      if (projection === 1) draw("hologram");
      else if (scan === 1 && projection === 0) draw("wire");
      else {
        blend ??= makeBlender(renderer);
        blend.size(w, h);
        const fromPhoto = scan < 1;
        draw(fromPhoto ? "photo" : "wire", blend.from);
        if (scan > 0) draw(fromPhoto ? "wire" : "hologram", blend.to);
        blend.paint(fromPhoto ? scan : projection, fromPhoto);
      }
    }
    const queue = () => {
      if (disposed || request !== undefined) return;
      request = requestAnimationFrame(now => {
        try {
          paint(now);
        } catch (error) {
          dispose();
          console.warn("League transition", error);
          host.dispatchEvent(new Event("league-render-error"));
        }
      });
    };
    resize = new ResizeObserver(queue);
    resize.observe(host);
    host.append(canvas);
    paint(performance.now(), true);
    return { update(value) { if (Number.isFinite(value)) { progress = clamp(value, 0, 1); queue(); } }, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
