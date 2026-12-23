const CONFIG = new URL("./match-config.json", import.meta.url);
const POSES = new URL("./match.ndjson", import.meta.url);
const STARTUP_MS = 30_000;

async function description(signal) {
  const response = await fetch(CONFIG, { signal, cache: "no-store" });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
    throw Error("The local Arena exhibition is unavailable");
  const config = await response.json();
  if (![config.field?.length, config.field?.width, config.ball_radius].every(x => Number.isFinite(x) && x > 0) ||
      !config.teams || !Object.keys(config.teams).length || !config.player_numbers)
    throw Error("Arena returned an incomplete exhibition description");
  return config;
}

export async function startMatch(container, { onFrame, onError, signal, onScene } = {}) {
  const scope = new AbortController();
  let arena, painted = false, closed = false, scoreline;
  let show, reject;
  const firstPaint = new Promise((resolve, fail) => { show = resolve; reject = fail; });
  const timer = setTimeout(() => stop(Error("Arena did not render in time")), STARTUP_MS);
  const cancel = () => stop();

  function stop(error) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    scope.abort();
    arena?.detach();
    if (!painted) reject(error ?? new DOMException("The exhibition was closed", "AbortError"));
    else if (error) onError?.(error);
  }

  function reset() {
    if (!closed) arena.setCamera("auto");
  }

  if (signal?.aborted) cancel();
  if (!closed) {
    signal?.addEventListener("abort", cancel, { once: true });
    window.addEventListener("pagehide", cancel, { signal: scope.signal });
    void Promise.all([description(scope.signal), import("./arena/arena.js")]).then(([config, { Arena }]) => {
      if (closed) return;
      const seats = Object.keys(config.teams);
      const change = () => {
        if (arena.status === "error") {
          stop(Error(arena.detail || "The Arena exhibition disconnected"));
          return;
        }
        if (arena.status !== "ready") return;
        onScene(arena);
        const { score, clock, poses, ball } = arena.frame;
        if (!ball || !Array.isArray(score) || score.length !== 2 ||
            ![...score, clock].every(Number.isFinite) ||
            Object.keys(poses).length !== seats.length || seats.some(seat => !poses[seat])) {
          stop(Error("The Arena exhibition frame does not match its description"));
          return;
        }
        const [blue, red] = score, seconds = Math.floor(clock);
        const next = `${blue}:${red}:${seconds}`;
        if (next !== scoreline) {
          scoreline = next;
          onFrame?.({ blue, red, seconds });
        }
        if (closed || painted) return;
        painted = true;
        clearTimeout(timer);
        show();
      };
      arena = new Arena(container, null, change, {
        quality: "auto", fps: 30, finish: "pearl", shadows: true,
        smoothing: 105, reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
      const render = arena.render;
      arena.render = now => {
        if (closed) return;
        try { render(now); }
        catch (error) { stop(error); }
      };
      void arena.attach(null, null, config, null, { poseUrl: POSES, startupMs: STARTUP_MS }).catch(stop);
      if (closed) return;
      arena.canvas.setAttribute("aria-hidden", "true");
      Object.assign(arena.canvas.style, { display: "block", width: "100%", height: "100%" });
      reset();
    }).catch(stop);
  }
  await firstPaint;
  return { dispose: cancel, reset };
}
