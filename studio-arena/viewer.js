import { DefaultLoadingManager } from "/vendor/three/three.module.js";
import { Arena } from "../live/static/arena.js";

const pitch = document.querySelector("#pitch");
const caption = document.querySelector("#caption");
const initial = [0.9, "blue_2"];
let selection = initial, data, ready = false, paintRequest;

const arena = new Arena(pitch, null, () => {
  if (arena.status === "error") showError();
}, {
  quality: "balanced", finish: "pearl", fps: 30, shadows: true,
  angle: 33, distance: 4.8, smoothing: 0,
});

function showError(error) {
  if (error) console.error("Studio Arena replay", error);
  ready = false;
  caption.textContent = "同场 3D 回放无法加载";
}

function schedulePaint() {
  if (ready && paintRequest === undefined) paintRequest = requestAnimationFrame(paint);
}

function paint(now) {
  paintRequest = undefined;
  if (!ready || !pitch.clientWidth || !pitch.clientHeight) return;
  const [seconds, requestedSeat] = selection;
  const { config, frames } = data;
  const seat = Object.hasOwn(config.teams, requestedSeat) ? requestedSeat : initial[1];
  // Scrub to an actual recorded pose, including at the bounds of the clip.
  const frame = frames.reduce((best, sample) =>
    Math.abs(sample.sim_time - seconds) < Math.abs(best.sim_time - seconds) ? sample : best);
  arena.setSpectatorFocus(seat);
  arena.snap = true;
  arena.latest = arena.replay = frame;
  try {
    arena.render(now);
    if (arena.status === "ready") {
      const team = config.teams[seat] === 1 ? "蓝队" : "红队";
      caption.textContent = `${team} ${config.player_numbers[seat]} 号 · ${frame.sim_time.toFixed(2)} s`;
    }
  } catch (error) {
    arena.detach();
    showError(error);
  }
}

const pending = window.showFrame.pending;
window.showFrame = (seconds, seat) => {
  if (!Number.isFinite(seconds)) return;
  selection = [seconds, seat];
  schedulePaint();
};
if (pending) window.showFrame(...pending);

const observer = new ResizeObserver(schedulePaint);
observer.observe(pitch);
// The renderer uses Three's shared texture loader for pitch and football.
// In this standalone viewer a completed texture load also invalidates a frame.
DefaultLoadingManager.onLoad = schedulePaint;

const abort = new AbortController();
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  abort.abort();
  observer.disconnect();
  cancelAnimationFrame(paintRequest);
  arena.detach();
});

async function load() {
  const { signal } = abort;
  const version = new URLSearchParams(location.search).get("v");
  const source = new URL("./poses.json", import.meta.url);
  if (/^[a-f0-9]{12}$/.test(version)) source.searchParams.set("v", version);
  const response = await fetch(source, { signal, cache: "no-cache" });
  if (!response.ok) throw Error(`poses.json: HTTP ${response.status}`);
  data = await response.json();
  if (!data.frames.length) throw Error("No recorded Arena poses");
  await arena.attach(null, null, data.config, {
    readRig: () => fetch("../live/static/t2.json", { signal }),
    invalidate: schedulePaint,
  });
  if (signal.aborted) return;
  if (!arena.rig || !arena.renderer) throw Error(arena.detail || "WebGL unavailable");
  arena.setCamera("follow");
  ready = true;
  schedulePaint();
}

load().catch(error => { if (!abort.signal.aborted) showError(error); });
