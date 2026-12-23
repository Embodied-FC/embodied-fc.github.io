import { Arena } from './static/arena.js';

// The static demo owns playback; the caller provides the recorded drill.
export async function startMatch(container, {signal, onFrame, onError, onScene, source, playback}) {
  let arena, request, last, paintedTime, started = false, closed = false;
  const clamp = time => Math.max(0, Math.min(source.duration, time));

  function dispose() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(request);
    signal.removeEventListener('abort', dispose);
    arena?.detach();
  }
  function fail(error) {
    if (closed) return;
    dispose();
    onError?.(error);
  }
  function reset() {
    if (closed) return;
    const portrait = container.clientWidth < .85 * container.clientHeight;
    arena.free = portrait ? {yaw:-1.11, pitch:.47, distance:7.2}
                          : {yaw:-.34, pitch:.31, distance:5.9};
    arena.free.focusSeat = 'blue1';
    arena.setCamera('free');
  }

  function draw(now) {
    if (closed) return;
    request = requestAnimationFrame(draw);
    if (last != null && now - last < 31) return;
    const elapsed = last == null ? 0 : Math.min(now - last, 250) / 1000;
    last = now;
    try {
      const seek = playback.time !== paintedTime;
      const advance = !seek && playback.running;
      const next = playback.time + (advance ? elapsed * playback.rate : 0);
      // Loop short drills, but scrubbing to the end should hold the final pose.
      const time = advance ? next % source.duration : clamp(next);
      const frame = source.at(time);
      if (seek || time < paintedTime || frame.generation !== arena.replay?.generation) arena.snap = true;
      playback.time = paintedTime = time;
      if (time >= source.duration) playback.running = false;
      arena.latest = arena.replay = frame;
      arena.render(now);
      onScene?.(arena);
      const {score:[blue, red], clock} = frame;
      onFrame?.({blue, red, seconds:Math.floor(clock)});
    } catch (error) {
      if (!started) throw error;
      fail(error);
    }
  }

  signal.addEventListener('abort', dispose, {once:true});
  try {
    signal.throwIfAborted();
    playback.time = clamp(playback.time);
    arena = new Arena(container, null, () => {
      if (started && arena.status === 'error') queueMicrotask(() => fail(Error(arena.detail || 'WebGL unavailable')));
    }, {quality:'auto', fps:30, finish:'pearl', shadows:true, smoothing:125, standFocus:true});
    await arena.attach(null, null, source.config, {
      readRig: () => fetch(new URL('./static/t2.json', import.meta.url)), invalidate() {},
    });
    signal.throwIfAborted();
    if (!arena.rig || !arena.renderer) throw Error(arena.detail || 'WebGL unavailable');
    Object.assign(arena.canvas.style, {display:'block', width:'100%', height:'100%', touchAction:'pan-y'});
    reset();
    draw(performance.now());
    started = true;
    return {reset};
  } catch (error) { dispose(); throw error; }
}
