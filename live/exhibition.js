import { Arena } from './static/arena.js';
import { atTime } from './static/timeline.js';
import { activityGrid } from './activity.js';
import { createStoryCamera } from './story-camera.js?v=kickoff3';

async function shortReplay(signal) {
  const response = await fetch(new URL('./static/game.json?v=starter2', import.meta.url), {signal});
  if (!response.ok) throw Error('Missing exhibition replay');
  const {config, frames} = await response.json();
  const first = frames[0].sim_time;
  return {
    config, duration:frames.at(-1).sim_time - first, at:t => atTime(frames, first + t),
    heatmap:activityGrid(frames, config),
  };
}

class ExhibitionArena extends Arena {
  frameCamera(dt) {
    const portrait = Math.max(0, Math.min(1, (.95 - this.w / this.h) / .50));
    if (this.mode !== 'free' || !portrait) {
      return super.frameCamera(dt);
    }
    // Look further along the pitch so the ball and chasing players share
    // the narrow frame. Keep these offsets separate from the user's orbit.
    const orbit = this.free;
    this.free = {
      yaw: orbit.yaw - .67 * portrait,
      pitch: Math.min(1.54, orbit.pitch + .30 * portrait),
      distance: orbit.distance + 1.2 * portrait,
    };
    try {
      return super.frameCamera(dt);
    } finally {
      this.free = orbit;
    }
  }
}

// Static Pages owns the playback clock; it never subscribes to a local match.
export async function startMatch(container, {signal, onFrame, onError, onScene, full, playback}) {
  let source, arena, request, last, paintedTime, waitingTime, started = false, closed = false;
  const director = createStoryCamera();
  playback.buffering = Boolean(full);
  const clamp = time => Math.max(0, Math.min(source.duration, time));

  function dispose() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(request);
    signal.removeEventListener('abort', dispose);
    source?.close?.();
    arena?.detach();
    playback.buffering = false;
  }
  function fail(error) {
    if (closed) return;
    dispose();
    onError?.(error);
  }
  function reset() {
    if (closed) return;
    arena.free = {yaw:-.55, pitch:.26, distance:full ? 9 : container.clientWidth < 650 ? 7 : 5.6};
    arena.setCamera('free');
  }

  function story(chapter, progress) {
    if (closed) return;
    director.select(chapter, progress);
    arena.setCamera(Number.isInteger(chapter) && chapter >= 0 && chapter < 4 ? 'story' : 'free', false);
  }

  function draw(now) {
    if (closed) return;
    request = requestAnimationFrame(draw);
    if (last != null && now - last < 31) return;
    const elapsed = last == null ? 0 : Math.min(now - last, 250) / 1000;
    last = now;
    try {
      const seek = playback.time !== paintedTime;
      let time = clamp(playback.time);
      if (!seek && playback.running) time = waitingTime ?? time + elapsed * playback.rate;
      const looped = !full && !seek && playback.running && time >= source.duration;
      time = looped ? time % source.duration : clamp(time);
      const frame = source.at(time, Math.max(2, playback.rate * 2));
      playback.buffering = !frame;
      waitingTime = !frame && !seek ? time : undefined;
      if (frame) {
        playback.time = paintedTime = time;
        if (full && time >= source.duration) playback.running = false;
        if (seek || looped) arena.snap = true;
        arena.latest = arena.replay = frame;
      }
      // Keep the last picture responsive while a seek or the next chunk loads.
      if (!arena.replay) return;
      arena.render(now);
      if (arena.frame) onScene?.(arena, director.telemetry(arena, paintedTime));
      const {score:[blue, red]} = arena.replay;
      onFrame?.({blue, red, paintedTime});
    } catch (error) {
      if (!started) throw error;
      fail(error);
    }
  }

  signal.addEventListener('abort', dispose, {once:true});
  try {
    signal.throwIfAborted();
    source = full ? await (await import('./five.js?v=starter2')).five(signal) : await shortReplay(signal);
    signal.throwIfAborted();
    playback.manifest = source.manifest;
    playback.heatmap = source.heatmap ?? source.manifest?.heatmap;
    playback.duration = source.duration;
    playback.time = clamp(playback.time);
    const ReplayArena = full ? Arena : ExhibitionArena;
    arena = new ReplayArena(container, null, () => {
      if (started && arena.status === 'error') queueMicrotask(() => fail(Error(arena.detail || 'WebGL unavailable')));
    }, {quality:'auto', fps:30, finish:'pearl', shadows:true, smoothing:125,
      standFocus:true, scrollPage:true, storyVision:true});
    await Promise.all([
      source.preload?.(playback.time),
      arena.attach(null, null, source.config, {readRig: () => fetch(new URL('./static/t2.json', import.meta.url), {signal}), invalidate() {}}),
    ]);
    signal.throwIfAborted();
    if (!arena.rig || !arena.renderer) throw Error(arena.detail || 'WebGL unavailable');
    Object.assign(arena.canvas.style, {display:'block', width:'100%', height:'100%', touchAction:'pan-y'});
    arena.exhibitionCamera = director;
    reset();
    draw(performance.now());
    started = true;
    return {reset, dispose, story};
  } catch (error) { dispose(); throw error; }
}
