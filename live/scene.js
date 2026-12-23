const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

// Preserve the original shot on wide screens. On a tall screen look further
// along the pitch, then back up enough to keep the players and goal together.
function frameCamera(arena, duration, orbit) {
  const { camera, frame, w, h } = arena;
  const aspect = w / h;
  const narrow = clamp((1.45 - aspect) / .96, 0, 1);
  const progress = clamp(frame.sim_time / (duration * .924), 0, 1);
  const ease = progress * progress * (3 - 2 * progress);
  const yaw = (-16 + 7 * ease) * Math.PI / 180 - .70 * narrow + orbit.yaw;
  const pitch = clamp((16 + 1.5 * ease) * Math.PI / 180 + .29 * narrow + orbit.pitch, .08, 1.44);
  const fit = Math.max(1, (1.45 / aspect) ** .65);
  const range = clamp((4.28 + .44 * ease) * fit * orbit.zoom, 1.9, 28);
  const horizontal = range * Math.cos(pitch);
  const x = 2.63 + .70 * ease;
  const y = -.43 - .14 * ease;
  const z = .67;

  camera.aspect = aspect;
  camera.fov = 42;
  camera.updateProjectionMatrix();
  camera.position.set(x + Math.sin(yaw) * horizontal, y - Math.cos(yaw) * horizontal,
    z + range * Math.sin(pitch));
  camera.lookAt(x, y, z);
}

function gestures(canvas, orbit, redraw, signal) {
  const pointers = new Map();
  const options = { signal };
  const adjustZoom = factor => { orbit.zoom = clamp(orbit.zoom * factor, .45, 3.8); };
  const position = event => ({ x: event.clientX, y: event.clientY });
  let touchAxis, touchStart;

  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    const point = position(event);
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point);
    if (event.pointerType === "touch" && pointers.size === 1) {
      touchStart = point;
      touchAxis = undefined;
    }
    canvas.style.cursor = "grabbing";
  }, options);
  canvas.addEventListener("pointermove", event => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const after = position(event);
    pointers.set(event.pointerId, after);
    if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
      const prior = distance(before, other), next = distance(after, other);
      if (prior <= 4 || next <= 4) return;
      adjustZoom(prior / next);
    } else if (event.pointerType === "touch") {
      // Let the browser take vertical pans, and don't rotate on incidental
      // side movement while it decides whether to start scrolling.
      if (!touchAxis) {
        const dx = after.x - touchStart.x, dy = after.y - touchStart.y;
        if (Math.hypot(dx, dy) < 8) return;
        touchAxis = Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
      }
      if (touchAxis !== "horizontal") return;
      orbit.yaw -= (after.x - before.x) * .008;
    } else {
      orbit.yaw -= (after.x - before.x) * .008;
      orbit.pitch = clamp(orbit.pitch + (after.y - before.y) * .006, -.8, 1.4);
    }
    redraw();
  }, options);
  const end = event => {
    if (!pointers.delete(event.pointerId)) return;
    touchStart = pointers.values().next().value;
    touchAxis = undefined;
    if (!pointers.size) canvas.style.cursor = "grab";
  };
  for (const event of ["lostpointercapture", "pointerup", "pointercancel"])
    canvas.addEventListener(event, end, options);
  canvas.addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    adjustZoom(Math.exp(clamp(event.deltaY * scale, -300, 300) * .0016));
    redraw();
  }, { signal, passive: false });
  canvas.addEventListener("keydown", event => {
    switch (event.key) {
      case "ArrowLeft": orbit.yaw += .11; break;
      case "ArrowRight": orbit.yaw -= .11; break;
      case "ArrowUp": orbit.pitch = clamp(orbit.pitch + .08, -.8, 1.4); break;
      case "ArrowDown": orbit.pitch = clamp(orbit.pitch - .08, -.8, 1.4); break;
      case "+": case "=": adjustZoom(.88); break;
      case "-": adjustZoom(1.14); break;
      case "Home": Object.assign(orbit, { yaw: 0, pitch: 0, zoom: 1 }); break;
      default: return;
    }
    event.preventDefault();
    redraw();
  }, options);
}

export async function mount(canvas) {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname))
    throw Error("The 3D clip needs the local Arena replay service");
  const response = await fetch(new URL("./poses.json", import.meta.url), { cache: "no-store" });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
    throw Error("The local Arena replay service is unavailable");
  const { config, duration, frames } = await response.json();
  if (!config || !Number.isFinite(duration) || duration <= 0 || !frames?.length)
    throw Error("The local Arena replay is incomplete");

  const [{ Arena }, { atTime }, { preferences }, { DefaultLoadingManager }] = await Promise.all([
    import("./arena/arena.js"),
    import("./arena/timeline.js"),
    import("./arena/settings.js"),
    import("/vendor/three/three.module.js"),
  ]);
  const output = canvas.getContext("2d");
  if (!output) throw Error("The replay canvas is unavailable");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    position: "fixed", top: 0, left: 0, width: 0, height: 0, overflow: "hidden",
    visibility: "hidden", pointerEvents: "none",
  });
  document.body.append(host);
  const controls = new AbortController();
  const original = { cursor: canvas.style.cursor, touchAction: canvas.style.touchAction,
    tabIndex: canvas.getAttribute("tabindex") };
  const settings = { ...preferences, quality: "high", finish: "silver", shadows: true };
  const orbit = { yaw: 0, pitch: 0, zoom: 1 };
  let observer, disposed = false, request = 0, time = 0, lastTime, dirty = true;
  const arena = new Arena(host, null, () => {
    if (arena.status === "error")
      canvas.dispatchEvent(new CustomEvent("arenasceneerror", { detail: arena.detail }));
  }, settings);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(request);
    observer?.disconnect();
    controls.abort();
    arena.detach();
    host.remove();
    canvas.style.cursor = original.cursor;
    canvas.style.touchAction = original.touchAction;
    if (original.tabIndex === null) canvas.removeAttribute("tabindex");
    else canvas.setAttribute("tabindex", original.tabIndex);
  }

  function draw(next = time) {
    if (disposed || !Number.isFinite(next)) return;
    if (!arena.renderer) throw Error("The Arena renderer is unavailable");
    time = clamp(next, 0, duration);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || !canvas.isConnected || canvas.inert || document.hidden) return;
    if (!dirty && lastTime === time) return;
    cancelAnimationFrame(request);
    request = 0;
    const source = arena.canvas;
    source.style.width = `${w}px`;
    source.style.height = `${h}px`;
    arena.latest = arena.replay = atTime(frames, time);
    arena.render(performance.now());
    if (arena.status !== "ready") throw Error("Arena did not render the replay frame");
    if (canvas.width !== source.width) canvas.width = source.width;
    if (canvas.height !== source.height) canvas.height = source.height;
    output.drawImage(source, 0, 0);
    lastTime = time;
    dirty = false;
  }

  function redraw() {
    dirty = true;
    if (!request && !disposed && !canvas.inert && !document.hidden) request = requestAnimationFrame(() => {
      request = 0;
      try { draw(); }
      catch (error) {
        dispose();
        canvas.dispatchEvent(new CustomEvent("arenasceneerror", { detail: String(error) }));
      }
    });
  }

  const manager = DefaultLoadingManager;
  const before = { onLoad: manager.onLoad, onError: manager.onError };
  const textures = new Promise((resolve, reject) => {
    manager.onLoad = () => { before.onLoad?.(); resolve(); };
    manager.onError = path => {
      before.onError?.(path);
      reject(Error(`Arena texture not found: ${path}`));
    };
  });
  try {
    await Promise.all([
      textures,
      arena.attach(null, null, config, { invalidate: redraw }).then(() => {
        if (!arena.rig || !arena.renderer) throw Error("Arena could not load the T2 visual rig");
      }),
    ]);
    arena.setCamera("free");
    arena.frameCamera = () => frameCamera(arena, duration, orbit);
    if (original.tabIndex === null) canvas.tabIndex = 0;
    canvas.style.touchAction = "pan-y";
    canvas.style.cursor = "grab";
    gestures(canvas, orbit, redraw, controls.signal);
    document.addEventListener("visibilitychange", redraw, { signal: controls.signal });
    observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    draw();
    return { draw, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    Object.assign(manager, before);
  }
}
