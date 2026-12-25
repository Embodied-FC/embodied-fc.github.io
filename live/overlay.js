import { createLayerClient } from "./layers/client.js";
import { replayOrientation } from "./layers/field.js";
import { frameAtPose, metadata, withPrevious } from "./layers/sources/common.js";

let pluginRequest;

function loadPlugin() {
  async function get(path) {
    const url = new URL(`./layers/football-analytics/${path}`, import.meta.url);
    const response = await fetch(url, {mode: "same-origin", redirect: "error", cache: "no-cache"});
    if (!response.ok) throw Error("Football Analytics is unavailable");
    return response;
  }
  // The public replay only runs the bundled official example. Match data and
  // URL parameters cannot select a model or supply its parameters or profiles.
  return pluginRequest ??= (async () => {
    const [manifest, model] = await Promise.all([
      get("analysis.json").then(response => response.json()),
      get("model.js").then(response => response.arrayBuffer()),
    ]);
    if (manifest?.schema_version !== 1 || manifest.id !== "football-analytics" ||
        !Array.isArray(manifest.layers) || model.byteLength > 128 * 1024) return null;
    const digest = await crypto.subtle.digest("SHA-256", model);
    const sha = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    if (sha !== manifest.model_sha256) return null;
    return {manifest, source: new TextDecoder("utf-8", {fatal: true}).decode(model)};
  })().catch(() => null);
}

function upright(robot, q) {
  if (typeof robot.upright === "boolean") return robot.upright;
  if (Number.isFinite(robot.upright_cos)) return robot.upright_cos >= .55;
  if (!q) return true;
  const [, , , w, x, y, z] = q;
  const norm = w*w + x*x + y*y + z*z;
  return norm > 0 && Number.isFinite(norm) && 1 - 2*(x*x + y*y)/norm >= .55;
}

function frameSnapshot(meta, frame) {
  const sample = frameAtPose(meta, frame.robots, frame.sim_time, frame.generation ?? 0, (robot, seat) => robot && ({
    pose: [robot.x, robot.y, robot.yaw],
    upright: upright(robot, frame.poses?.[seat]),
    can_act: frame.can_act ? frame.can_act[seat] === true : robot.can_act !== false,
  }));
  if (!sample) return null;
  const { x, y } = frame.ball ?? {};
  sample.ball = Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
  return sample;
}

export function createOverlay(arena) {
  let disposed = false, config, meta, context, last, history = [];
  let requestedPlugin = false, plugin;
  let opacity = 0, shown, shownOpacity, activeMode, activityData, activitySide, activitySurface;
  const client = createLayerClient(present);

  function present(surface) {
    if (activeMode === "activity" && surface !== activitySurface && surface !== null) return;
    const next = surface && !surface.reason ? surface : null;
    if (shown === next && shownOpacity === opacity) return;
    shown = next;
    shownOpacity = opacity;
    arena.setTacticalSurface(next, { opacity });
    // Playback may be at a fixed time when the worker result arrives.
    arena.playback?.invalidate?.();
  }

  function clear() {
    if (!last) return;
    context = last = undefined;
    history = [];
    client.clear();
    present(null);
  }

  function update(frame, mode, side, alpha, heatmap) {
    if (disposed) return;
    if (mode !== activeMode) {
      clear();
      activeMode = mode;
      present(null);
    }
    opacity = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
    if (mode === "activity") {
      if (!heatmap || !Number.isInteger(heatmap.cols) || !Number.isInteger(heatmap.rows) ||
          heatmap.cols <= 0 || heatmap.rows <= 0 ||
          ![heatmap.blue, heatmap.red].every(values => Array.isArray(values) && values.length === heatmap.cols * heatmap.rows && values.every(v => Number.isFinite(v) && v >= 0))) {
        present(null);
        return;
      }
      if (heatmap !== activityData || side !== activitySide) {
        activityData = heatmap; activitySide = side;
        const canvas = document.createElement("canvas");
        canvas.width = heatmap.cols; canvas.height = heatmap.rows;
        const ctx = canvas.getContext("2d"), image = ctx.createImageData(canvas.width, canvas.height);
        const max = Math.max(1, ...(side === "red" ? [] : heatmap.blue),
          ...(side === "blue" ? [] : heatmap.red));
        for (let i = 0; i < heatmap.blue.length; i++) {
          const b = side === "red" ? 0 : Math.sqrt(heatmap.blue[i] / max);
          const r = side === "blue" ? 0 : Math.sqrt(heatmap.red[i] / max);
          const total = b + r, j = 4 * i;
          if (!total) continue;
          image.data[j] = (60*b + 245*r) / total;
          image.data[j+1] = (150*b + 70*r) / total;
          image.data[j+2] = (250*b + 85*r) / total;
          // Keep short runs visible alongside a stationary player's peak.
          image.data[j+3] = 255 * Math.sqrt(Math.min(1, total));
        }
        ctx.putImageData(image, 0, 0);
        activitySurface = {canvas};
      }
      present(activitySurface);
      return;
    }
    if (mode === "off") return;
    if (!requestedPlugin) {
      requestedPlugin = true;
      loadPlugin().then(asset => {
        if (disposed) return;
        plugin = asset;
        if (asset) arena.playback?.invalidate?.();
      });
    }
    if (!plugin?.manifest.layers.some(layer => layer?.id === mode &&
        (layer.input ?? "match") === "match" && (layer.output ?? "heatmap") === "heatmap")) return;
    if (config !== arena.config) {
      clear();
      config = arena.config;
      meta = metadata(config);
    }
    if (!frame || !meta) {
      clear();
      return;
    }
    const sample = frameSnapshot(meta, frame);
    if (!sample) {
      clear();
      return;
    }
    const orientation = replayOrientation(meta, frame);
    const key = JSON.stringify([orientation, sample.generation]);
    if (key !== context || sample.t < last?.t) {
      // Don't predict movement across a replay wrap, restart or side change.
      clear();
      context = key;
    }
    if (sample.t === last?.t) history[history.length - 1] = sample;
    else history.push(sample);
    last = sample;
    while (history.length > 1 && sample.t - history[0].t > .16 + 1e-8) history.shift();
    const previous = history.findLast(old => sample.t - old.t >= .04 - 1e-8);
    const snapshot = withPrevious({ ...meta, ...orientation, frame: sample }, previous);
    const surface = client.render(snapshot, side === "red" ? 2 : 1, mode, {
      plugin, context, key: JSON.stringify([sample, snapshot.previous]),
    });
    present(surface);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clear();
  }

  return { update, dispose };
}
