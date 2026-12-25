const manifestUrl = new URL('../replay/poses/manifest.json?v=9394c96163fa', import.meta.url);
const poseWidth = 7 + 31, ballWidth = 7;
const frameWidth = 10 * poseWidth + ballWidth;
const rowBytes = 2 * (1 + frameWidth);
const cacheSize = 5;
const epsilon = 1e-8;
const clamp = (t, max) => Math.max(0, Math.min(max, t));
const positive = value => Number.isFinite(value) && value > 0;

function validate(manifest) {
  const {version, duration_s, source_dt_s, scale, frame_width, seats, teams, player_numbers,
    field, ball_radius, chunks, goals, final_score} = manifest;
  if (version !== 1 || ![0,1].includes(manifest.first_tick) || frame_width !== frameWidth || !positive(duration_s) || !positive(source_dt_s) ||
      !positive(scale) || !positive(field?.length) || !positive(field?.width) || !positive(ball_radius) ||
      !Array.isArray(seats) || seats.length !== 10 || new Set(seats).size !== 10 ||
      seats.some(seat => typeof seat !== 'string' || ![1, 2].includes(teams?.[seat]) || !positive(player_numbers?.[seat])) ||
      !Array.isArray(chunks) || !chunks.length || !Array.isArray(goals) ||
      !Array.isArray(final_score) || final_score.length !== 2) throw Error('Invalid 5v5 replay manifest');
  for (const [i, chunk] of chunks.entries()) {
    const {file, start_s, end_s, frames} = chunk;
    const start = i === 0 ? 0 : chunks[i-1].end_s;
    if (typeof file !== 'string' || !/^chunk_\d{4}_[0-9a-f]{12}\.bin\.gz$/.test(file) || !Number.isFinite(start_s) || !Number.isFinite(end_s) ||
        Math.abs(start_s - start) > epsilon || start_s >= end_s || !Number.isInteger(frames) || frames < 2)
      throw Error('Invalid 5v5 replay chunk directory');
  }
  if (Math.abs(chunks.at(-1).end_s - duration_s) > epsilon) throw Error('Incomplete 5v5 replay chunk directory');
}

async function decode(response, chunk, dt, firstTick) {
  let buffer = await response.arrayBuffer();
  const header = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  // A host can serve .gz as bytes or use Content-Encoding to unpack it in fetch.
  if (header[0] === 0x1f && header[1] === 0x8b) {
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(stream).arrayBuffer();
  }
  if (buffer.byteLength !== chunk.frames * rowBytes) throw Error(`Invalid pose data in ${chunk.file}`);
  const view = new DataView(buffer);
  const ticks = new Uint16Array(chunk.frames), values = new Int16Array(chunk.frames * frameWidth);
  for (let row = 0; row < ticks.length; row++) {
    const offset = row * rowBytes;
    ticks[row] = view.getUint16(offset, true);
    if (row && ticks[row] <= ticks[row-1]) throw Error(`Unordered pose data in ${chunk.file}`);
    for (let col = 0; col < frameWidth; col++) values[row * frameWidth + col] = view.getInt16(offset + 2 + 2 * col, true);
  }
  if (ticks[0] !== firstTick || Math.abs(chunk.start_s + ticks.at(-1) * dt - chunk.end_s) > epsilon)
    throw Error(`Incomplete pose data in ${chunk.file}`);
  return {ticks, values};
}

function floorIndex(count, value, key) {
  let low = 0, high = count - 1;
  while (low < high) {
    const middle = Math.floor((low + high + 1) / 2);
    if (key(middle) <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

function samplePose(values, a, b, size, scale, weight) {
  const delta = j => values[b+j] - values[a+j];
  // A kickoff reset or ball placement jumps between recorded states.
  const blend = Math.hypot(delta(0), delta(1), delta(2)) > scale ? 0 : weight;
  let dot = 0;
  for (let j = 3; j < 7; j++) dot += values[a+j] * values[b+j];
  const sign = dot < 0 ? -1 : 1;
  const pose = Array.from({length:size}, (_, j) => {
    const end = values[b+j] * (j >= 3 && j < 7 ? sign : 1);
    return (values[a+j] + (end - values[a+j]) * blend) / scale;
  });
  const length = Math.hypot(pose[3], pose[4], pose[5], pose[6]);
  if (length > 0) for (let j = 3; j < 7; j++) pose[j] /= length;
  return pose;
}

export async function five(signal) {
  const response = await fetch(manifestUrl, {signal, cache:'no-cache'});
  if (!response.ok) throw Error(`Missing 5v5 replay (HTTP ${response.status})`);
  const manifest = await response.json();
  validate(manifest);
  signal?.throwIfAborted();
  const {duration_s:duration, source_dt_s:dt, scale, seats, teams, player_numbers, field, ball_radius,
    chunks, goals, final_score} = manifest;
  const config = {field, ball_radius, teams, player_numbers};
  const loaded = new Map(), requests = new Map(), failures = new Map();
  let closed = false;
  const indexAt = t => floorIndex(chunks.length, t, i => chunks[i].start_s);

  function close() {
    closed = true;
    signal?.removeEventListener('abort', close);
    requests.forEach(({controller}) => controller.abort());
    requests.clear();
    loaded.clear();
    failures.clear();
  }
  signal?.addEventListener('abort', close, {once:true});

  function prepare(index) {
    if (closed) return;
    // Scrubbing across a match doesn't keep downloading chunks the viewer skipped.
    for (const [i, request] of requests) {
      if (i !== index && i !== index + 1) {
        requests.delete(i);
        request.controller.abort();
      }
    }
    load(index);
  }

  function load(index) {
    if (closed || !chunks[index] || loaded.has(index)) return;
    if (requests.has(index)) return requests.get(index).promise;
    const failure = failures.get(index);
    if (failure?.retryAt > performance.now()) return;
    const chunk = chunks[index];
    const controller = new AbortController();
    const request = {controller};
    const timeout = setTimeout(() => controller.abort(), 12000);
    requests.set(index, request);
    request.promise = (async () => {
      try {
        const response = await fetch(new URL(chunk.file, manifestUrl), {signal:controller.signal, cache: failure ? 'reload' : 'default'});
        if (!response.ok) throw Error(`Could not load ${chunk.file} (HTTP ${response.status})`);
        const data = await decode(response, chunk, dt, index === 0 ? manifest.first_tick : 0);
        if (requests.get(index) !== request) return;
        failures.delete(index);
        loaded.set(index, data);
        if (loaded.size > cacheSize) loaded.delete(loaded.keys().next().value);
        return data;
      } catch (error) {
        if (requests.get(index) === request) {
          const count = (failure?.count ?? 0) + 1;
          const retryAt = performance.now() + Math.min(8000, 500 * 2 ** (count - 1));
          failures.set(index, {count, retryAt});
          if (!failure) console.warn('5v5 replay chunk will retry', error);
        }
      } finally {
        clearTimeout(timeout);
        if (requests.get(index) === request) requests.delete(index);
      }
    })();
    return request.promise;
  }

  async function preload(time) {
    const index = indexAt(clamp(time, duration));
    prepare(index);
    if (!loaded.has(index)) await requests.get(index)?.promise;
    signal?.throwIfAborted();
    if (!loaded.has(index)) throw Error(`Could not start the 5v5 replay (${chunks[index].file})`);
  }

  function at(time, lookahead = 2) {
    const t = clamp(time, duration);
    const index = indexAt(t);
    prepare(index);
    const data = loaded.get(index);
    if (!data) return null;
    loaded.delete(index);
    loaded.set(index, data);
    if (chunks[index].end_s - t <= lookahead) load(index + 1);

    const {ticks, values} = data;
    const tick = Math.max(ticks[0], (t - chunks[index].start_s) / dt);
    const base = floorIndex(ticks.length, tick + epsilon, i => ticks[i]);
    const next = Math.min(base + 1, ticks.length - 1);
    const weight = base === next ? 0 : clamp((tick - ticks[base]) / (ticks[next] - ticks[base]), 1);
    const a = base * frameWidth, b = next * frameWidth;
    const poses = Object.fromEntries(seats.map((seat, i) => [seat,
      samplePose(values, a + i * poseWidth, b + i * poseWidth, poseWidth, scale, weight)]));
    const ball = samplePose(values, a + 10 * poseWidth, b + 10 * poseWidth, ballWidth, scale, weight);
    let score = [0, 0];
    for (const [goal, blue, red] of goals) {
      if (t < goal) break;
      score = [blue, red];
    }
    if (t === duration) score = final_score;
    return {sim_time:t, clock:t, score, poses, ball};
  }

  return {manifest, config, duration, preload, at, close};
}
