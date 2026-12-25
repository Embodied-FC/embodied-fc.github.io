import {drawRadar} from './live/radar.js';
import {createOverlay} from './live/overlay.js?v=official-layers1';
import {matchStory} from './match-story.js?v=starter2';

const el = id => document.getElementById(id);
const stage = el('stage'), radar = el('radar'), field = el('field');
const heat = el('heat'), side = el('side'), opacity = el('opacity');
const bothOption = side.querySelector('[value=both]');
const clock = time => [Math.floor(time/60),Math.floor(time%60)].map(n=>String(n).padStart(2,'0')).join(':');
const autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const timeline = (rate, layer) => ({time:0, running:autoplay, rate, layer});
const matches = [timeline(.5, 'off'), timeline(1, 'control')];
const query = new URLSearchParams(location.search);
let full = query.get('match') === '5v5';
const startAt = Number(query.get('t'));
if (full && Number.isFinite(startAt) && startAt > 0) matches[1].time = startAt;
let visible = true, current;
const story = matchStory(() => current?.match);
const state = () => matches[Number(full)];

// A replay link opens on the pitch. Switching views keeps the current frame and camera.
function focusView(focused) {
  field.toggleAttribute('data-intro', !focused);
  el('focus-view').setAttribute('aria-pressed', String(focused));
  el('focus-view').querySelector('span').textContent = focused ? '显示介绍' : '专注观赛';
}
focusView(full || query.get('demo') === '2v2');
el('focus-view').hidden = false;
el('focus-view').onclick = () => focusView(field.hasAttribute('data-intro'));

function disclosure(button, panel) {
  const expanded = () => button.getAttribute('aria-expanded') === 'true';
  function toggle(show) {
    button.setAttribute('aria-expanded', String(show));
    panel.hidden = !show;
  }
  button.onclick = () => toggle(!expanded());
  const outside = event => {
    if (expanded() && !button.contains(event.target) && !panel.contains(event.target)) toggle(false);
  };
  document.addEventListener('pointerdown', outside);
  document.addEventListener('focusin', outside);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && expanded()) {
      toggle(false);
      button.focus({preventScroll:true});
    }
  });
  return toggle;
}
const settings = disclosure(el('fold'), el('detail'));
const menu = disclosure(el('menu'), el('products'));
const compact = matchMedia('(max-width: 760px)');
function layoutMenu() {
  el('menu').hidden = !compact.matches;
  menu(false);
  el('products').hidden = compact.matches;
  const docs = document.querySelector('.site-header .nav-docs');
  if (compact.matches) el('menu').before(docs);
  else el('products').after(docs);
}
compact.addEventListener('change', layoutMenu);
layoutMenu();
el('products').addEventListener('click', event => {
  if (compact.matches && event.target.closest('a')) menu(false);
});

function close() {
  if (!current) return;
  const old = current;
  current = null;
  old.overlay?.dispose();
  old.controller.abort();
  field.replaceChildren();
  radar.hidden = true;
  settings(false);
}
function playButton() {
  const label = state().running ? '暂停' : '播放';
  if (el('pause').getAttribute('aria-label') !== label) el('pause').setAttribute('aria-label', label);
}
function controls(paintedTime) {
  const {time, duration, buffering} = state();
  playButton();
  const feed = full ? (buffering ? '5v5 缓冲中' : '5v5 回放') : '2v2 回放';
  if (el('feed').textContent !== feed) el('feed').textContent = feed;
  // Keep the thumb at the requested time; only advance the clock with the picture.
  const seek = el('seek');
  if (Number(seek.max) !== duration) {
    seek.max = duration;
    seek.removeAttribute('aria-valuetext');
  }
  if (!seek.matches(':active')) seek.value = time;
  const target = Math.round(seek.valueAsNumber * 10);
  const text = `${clock(target / 10)}.${target % 10}`;
  if (seek.getAttribute('aria-valuetext') !== text) {
    seek.setAttribute('aria-valuetext', text);
    seek.style.setProperty('--played', `${seek.valueAsNumber / duration * 100}%`);
  }
  const elapsed = clock(paintedTime);
  if (el('elapsed').textContent !== elapsed) el('elapsed').textContent = elapsed;
}
async function start() {
  if (!visible || document.hidden || current) return;
  const session = current = {controller:new AbortController()};
  el('story-retry').hidden = true;
  el('story-play').disabled = true;
  el('story-play').textContent = '加载球场…';
  const {signal} = session.controller;
  el('feed').textContent = '加载回放…';
  el('match-teams').hidden = !full;
  el('watch').textContent = full ? '切换 2v2' : '切换 5v5';
  el('scoreline').hidden = el('goals').hidden = el('fold').hidden = true;
  el('retry').hidden = el('replay-controls').hidden = radar.hidden = true;
  heat.value = state().layer;
  heat.onchange();
  el('rate').value = state().rate;
  function fail(error) {
    if (current !== session) return;
    console.warn('3D',error);
    close();
    el('feed').textContent = '回放加载失败';
    el('retry').hidden = false;
    el('story-retry').hidden = false;
    el('story-play').hidden = true;
    el('replay-controls').hidden = el('scoreline').hidden = el('fold').hidden = el('goals').hidden = true;
  }
  try {
    const {startMatch} = await import('./live/exhibition.js?v=starter2');
    if (signal.aborted) return;
    session.match = await startMatch(field, {signal, full, playback:state(), onError:fail,
      onScene(arena, sample) {
        if (signal.aborted) return;
        story.update(sample, state().running, full);
        radar.hidden = story.active || el('map').getAttribute('aria-pressed') !== 'true';
        if (!radar.hidden) drawRadar(radar, arena.frame, arena.config.field);
        const mode = story.active ? story.mode : heat.value;
        if (mode !== 'off') session.overlay ??= createOverlay(arena);
        session.overlay?.update(arena.frame, mode, story.active ? 'both' : side.value,
          story.active ? .95 : opacity.valueAsNumber/100, state().heatmap);
      },
      onFrame({blue, red, paintedTime}) {
        if (signal.aborted) return;
        const label = `${blue} : ${red}`;
        if (el('scoreline').textContent !== label) {
          el('scoreline').textContent = label;
          el('scoreline').setAttribute('aria-label', `蓝队 ${blue} 比 ${red} 红队`);
        }
        controls(paintedTime);
      }
    });
    if (signal.aborted) return;
    story.sync();
    el('story-play').hidden = el('story-play').disabled = false;
    el('duration').textContent = clock(state().duration);
    el('replay-controls').hidden = el('scoreline').hidden = el('fold').hidden = false;
    el('goals').hidden = !full || !state().manifest.goals.length;
    if (full) {
      el('goals').replaceChildren(new Option('进球', ''));
      for (const [t,b,r] of state().manifest.goals) el('goals').add(new Option(`${clock(t)} · ${b}:${r}`, t));
    }
  } catch (error) { fail(error); }
}
el('watch').onclick = () => {
  close(); full = !full;
  const url = new URL(location.href);
  url.searchParams.delete('t');
  url.searchParams.delete(full ? 'demo' : 'match');
  if (full) {
    url.searchParams.set('match', '5v5');
    focusView(true);
  } else if (!field.hasAttribute('data-intro')) url.searchParams.set('demo', '2v2');
  history.replaceState(null,'',url);
  start();
};
el('retry').onclick = start;
el('story-retry').onclick = start;
el('reset-camera').onclick = () => current?.match?.reset();
el('map').onclick = event => {
  const button = event.currentTarget;
  button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
};
heat.onchange = () => {
  state().layer = heat.value;
  opacity.hidden = heat.value === 'off';
  if (heat.value === 'activity') {
    if (!bothOption.parentNode) side.prepend(bothOption);
  } else {
    if (side.value === 'both') side.value = 'blue';
    bothOption.remove();
  }
  side.hidden = opacity.hidden || heat.value === 'control' || heat.value === 'transition';
  side.setAttribute('aria-label', heat.value === 'activity' ? '活动队伍' : '进攻方');
};
el('pause').onclick = () => {
  const p = state();
  if (p.time >= p.duration) { p.time = 0; p.running = true; }
  else p.running = !p.running;
  playButton();
};
el('seek').oninput = event => { state().time = event.target.valueAsNumber; };
el('rate').onchange = event => { state().rate = Number(event.target.value); };
el('restart').onclick = () => { state().time = 0; state().running = true; settings(false); el('pause').focus({preventScroll:true}); };
el('goals').onchange = event => {
  if (!event.target.value) return;
  state().time = Math.max(0, Number(event.target.value)-5); state().running = true;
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
