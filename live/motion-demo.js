import {atTime} from './static/timeline.js';

// Each drill is recorded in MuJoCo. The browser only interpolates the sampled poses.
export async function loadDrill(kind, signal) {
  const response = await fetch(new URL(`./drills/${kind}.json`, import.meta.url), {signal});
  if (!response.ok) throw Error(`Drill ${response.status}`);
  const {field, frames, goals, touch} = await response.json();
  const seats = Object.keys(frames[0].poses);
  const config = {field, ball_radius:.11, teams:{}, player_numbers:{}};
  for (const seat of seats) {
    config.teams[seat] = seat.startsWith('blue') ? 1 : 2;
    config.player_numbers[seat] = Number(seat.match(/\d+$/)[0]);
  }
  const duration = frames.at(-1).sim_time;
  function at(time) {
    const goal = goals.findLast(([t]) => t <= time);
    return {...atTime(frames, time), generation:0, clock:time, sim_time:time,
      score:goal ? goal.slice(1) : [0,0]};
  }
  const cols = 32, rows = 20;
  const activity = {cols, rows, blue:Array(cols*rows).fill(0), red:Array(cols*rows).fill(0)};
  for (const {poses} of frames) {
    for (const seat of seats) {
      const [x,y] = poses[seat];
      const col = Math.floor((x / field.length + .5) * cols);
      const row = Math.floor((.5 - y / field.width) * rows);
      if (col >= 0 && col < cols && row >= 0 && row < rows)
        activity[config.teams[seat] === 1 ? 'blue' : 'red'][row * cols + col]++;
    }
  }
  return {config, duration, goals, touch, activity, at};
}
