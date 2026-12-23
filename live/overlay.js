// The modules under tactics/ are copied from Arena's workbench/tactics
// (4e470fd), with no browser or server dependency on the Arena checkout.
import { createHeatClient } from "./tactics/client.js";
import { replayOrientation } from "./tactics/field.js";
import { HEAT_MODES } from "./tactics/model.js";
import { frameAtPose, metadata, withPrevious } from "./tactics/sources/common.js";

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
  let opacity = 0, shown, shownOpacity, activeMode, activityData, activitySide, activitySurface;
  const client = createHeatClient(present);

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
        const max = Math.max(1, ...heatmap.blue, ...heatmap.red);
        for (let i = 0; i < heatmap.blue.length; i++) {
          const b = side === "red" ? 0 : Math.sqrt(heatmap.blue[i] / max);
          const r = side === "blue" ? 0 : Math.sqrt(heatmap.red[i] / max);
          const total = b + r, j = 4 * i;
          if (!total) continue;
          image.data[j] = (60*b + 245*r) / total;
          image.data[j+1] = (150*b + 70*r) / total;
          image.data[j+2] = (250*b + 85*r) / total;
          image.data[j+3] = 220 * Math.min(1, total);
        }
        ctx.putImageData(image, 0, 0);
        activitySurface = {canvas};
      }
      present(activitySurface);
      return;
    }
    if (config !== arena.config) {
      clear();
      config = arena.config;
      meta = metadata(config);
    }
    if (!frame || !meta || !HEAT_MODES.includes(mode)) {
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
    opacity = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
    const surface = client.render(snapshot, side === "red" ? 2 : 1, mode, {
      context, key: JSON.stringify([sample, snapshot.previous]),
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
