import {drawRadar} from './live/radar.js';
import {createOverlay} from './live/overlay.js';
import {loadDrill} from './live/motion-demo.js';
import {scorecard} from './live/drills/scorecard.js';

const el = id => document.getElementById(id);
const stage = el('stage'), radar = el('radar'), field = el('field');
const clock = time => [Math.floor(time/60),Math.floor(time%60)].map(n=>String(n).padStart(2,'0')).join(':');
const autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const demos = Object.fromEntries(['2v2', '5v5'].map(kind => {
  return [kind, {time:0, running:autoplay, rate:1}];
}));
const params = new URLSearchParams(location.search);
let kind = (params.get('demo') ?? params.get('match')) === '5v5' ? '5v5' : '2v2';
let visible = true, current;
const state = () => demos[kind];
function close() {
  if (!current) return;
  const old = current;
  current = null;
  old.overlay?.dispose();
  old.controller.abort();
  field.replaceChildren();
  radar.hidden = true;
}
function controls() {
  const {time, duration, running} = state();
  if (!duration) return;
  el('pause').textContent = running ? 'Ⅱ' : '▶';
  el('pause').setAttribute('aria-label', running ? '暂停' : '播放');
  el('seek').max = duration;
  if (!el('seek').matches(':active')) el('seek').value = time;
}
async function start() {
  if (!visible || document.hidden || current) return;
  const demo = state();
  const session = current = {controller:new AbortController()};
  const {signal} = session.controller;
  el('feed').textContent = `${kind} · 加载演示…`;
  el('watch').textContent = kind === '5v5' ? '切换 2v2' : '切换 5v5';
  el('scoreline').textContent = '';
  el('retry').hidden = el('replay-controls').hidden = radar.hidden = true;
  el('heat').onchange();
  el('rate').value = demo.rate;
  function fail(error) {
    if (current !== session) return;
    console.warn('3D',error);
    close();
    el('feed').textContent = '3D 加载失败';
    el('retry').hidden = false;
    el('replay-controls').hidden = true;
  }
  try {
    const [{startMatch}, source] = await Promise.all([
      import('./live/exhibition.js?v=motion1'), demo.source ?? loadDrill(kind, signal),
    ]);
    if (signal.aborted) return;
    demo.source = source;
    demo.duration = source.duration;
    session.match = await startMatch(field, {signal, source:demo.source, playback:demo, onError:fail,
      onScene(arena) {
        if (signal.aborted) return;
        radar.hidden = el('map').getAttribute('aria-pressed') !== 'true';
        if (!radar.hidden) drawRadar(radar, arena.frame, arena.config.field);
        if (el('heat').value !== 'off') session.overlay ??= createOverlay(arena);
        session.overlay?.update(arena.frame, el('heat').value, el('side').value, el('opacity').valueAsNumber/100, source.activity);
      },
      onFrame({blue, red, seconds}) {
        if (signal.aborted) return;
        const label = `${blue} : ${red}　${clock(seconds)}`;
        if (el('scoreline').textContent !== label) el('scoreline').textContent = label;
        controls();
      }
    });
    if (signal.aborted) return;
    el('feed').textContent = `${kind} · 射门训练`;
    el('replay-controls').hidden = false;
    el('goals').replaceChildren(new Option('回看', ''), new Option('触球慢放', 'touch'));
    for (const [t, b, r] of demo.source.goals) el('goals').add(new Option(`${clock(t)} · ${b}:${r}`, t));
    controls();
  } catch (error) { fail(error); }
}
el('watch').onclick = () => {
  close(); kind = kind === '5v5' ? '2v2' : '5v5';
  const url = new URL(location.href);
  url.searchParams.delete('match');
  url.searchParams.set('demo', kind);
  history.replaceState(null,'',url);
  start();
};
el('retry').onclick = start;
el('reset-camera').onclick = () => current?.match?.reset();
el('map').onclick = event => {
  const button = event.currentTarget;
  const shown = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(shown));
  radar.hidden = !shown || !current?.match;
};
el('heat').onchange = () => {
  el('opacity').hidden = el('heat').value === 'off';
  const activity = el('heat').value === 'activity';
  const both = el('side').querySelector('[value=both]');
  both.hidden = !activity;
  if (!activity && el('side').value === 'both') el('side').value = 'blue';
  el('side').hidden = el('opacity').hidden || el('heat').value === 'control';
};
el('heat').onchange();
el('fold').onclick = () => {
  const folded = el('detail').hidden = !el('detail').hidden;
  el('fold').setAttribute('aria-expanded', String(!folded));
  el('fold').setAttribute('aria-label', folded ? '展开面板' : '收起面板');
  el('fold').textContent = folded ? '⌃' : '⌄';
};
el('pause').onclick = () => {
  const p = state();
  if (p.time >= p.duration) { p.time = 0; p.running = true; }
  else p.running = !p.running;
  controls();
};
el('seek').oninput = event => { state().time = event.target.valueAsNumber; };
el('rate').onchange = event => { state().rate = Number(event.target.value); };
el('restart').onclick = () => { state().time = 0; state().running = true; };
el('goals').onchange = event => {
  if (!event.target.value) return;
  const demo = state();
  if (event.target.value === 'touch') {
    demo.time = Math.max(0, demo.source.touch - .55);
    demo.rate = .25;
    el('rate').value = demo.rate;
  } else demo.time = Math.max(0, Number(event.target.value)-3);
  demo.running = true;
  event.target.value = '';
};
window.addEventListener('pagehide', close);
window.addEventListener('pageshow', start);
document.addEventListener('visibilitychange', () => document.hidden ? close() : start());
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  if (visible) start(); else close();
}).observe(stage);
start();

// Scorecard and player use the same recorded drill.
const card = document.querySelector('.scoreboard');
const {score:[blue, red], duration, goals} = scorecard;
el('match-score').replaceChildren(document.createTextNode(`${blue} `), Object.assign(document.createElement('small'), {textContent: ':'}), document.createTextNode(` ${red}`));
el('match-end').textContent = `${clock(duration)} 演练结束`;
el('match-duration').textContent = clock(duration);
card.setAttribute('aria-label', `查看 5v5 射门训练，蓝队 ${blue} 比 ${red} 红队`);
let previousBlue = 0;
for (const [time, b] of goals) {
  const marker = document.createElement('i');
  marker.style.left = `${time / duration * 100}%`;
  if (b > previousBlue) marker.className = 'blue';
  el('match-timeline').append(marker);
  previousBlue = b;
}
