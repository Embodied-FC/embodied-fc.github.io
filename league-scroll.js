const league = document.getElementById('league');
const stage = league.querySelector('.league-scroll-stage');
const host = stage.querySelector('.league-scroll-canvas');
const skip = stage.querySelector('.league-scroll-skip');
const summary = document.getElementById('league-summary');
const slot = document.getElementById('league-viewport');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const clamp = value => Math.min(1, Math.max(0, value));
function ease(start, end, value) {
  const t = clamp((value - start) / (end - start));
  return t * t * (3 - 2 * t);
}
const mix = (a, b, fraction) => a + (b - a) * fraction;
const px = value => `${Math.round(value)}px`;
const skipsOpening = () => summary.contains(document.getElementById(location.hash.slice(1)));

let scene;
let loading = false;
let failed = false;
let nearby = false;
let active = false;
let frame = 0;
let dockedSize = '';

const chapterLink = location.hash === '#league' ? league : location.hash === '#league-summary' ? summary : null;
let initialAnchor = performance.getEntriesByType('navigation')[0]?.type !== 'back_forward' ? chapterLink : null;
let anchorMoved = false;

function sync() {
  frame = 0;
  if (anchorMoved && initialAnchor) {
    // The lazy Workshop preview above League can expand after the browser
    // positions a direct link. Keep the anchor in place until input begins.
    if (initialAnchor.getBoundingClientRect().top >= -16) {
      initialAnchor.scrollIntoView({ behavior: 'instant' });
    } else {
      initialAnchor = null;
    }
    anchorMoved = false;
  }
  const shouldPlay = !reducedMotion.matches && !failed;
  if (!shouldPlay && active) {
    const isInOpening = stage.contains(host) && league.getBoundingClientRect().top < 0;
    active = false;
    league.classList.remove('is-animated');
    stage.append(host);
    skip.hidden = true;
    if (isInOpening) league.scrollIntoView({ behavior: 'instant' });
  }
  if (!shouldPlay || document.hidden) return;
  // Hash navigation can land before the observer delivers its first batch.
  if (!nearby && !(location.hash === '#league' && Math.abs(league.getBoundingClientRect().top) <= 2)) return;
  // A link to the result opened on its own does not need the animated scene.
  if (!active && skipsOpening()) return;
  if (!scene) {
    if (!loading) prepare();
    return;
  }

  // If the reader got here before WebGL did, keep the current layout. The
  // opening becomes available the next time they approach from above.
  const top = league.getBoundingClientRect().top;
  if (!active) {
    const atChapterLink = location.hash === '#league' && Math.abs(top) <= 2;
    if (top < 1 && !atChapterLink) return;
    active = true;
    league.classList.add('is-animated');
  }

  // Dock just before the summary reaches the top, without relying on a
  // scroll position that can move by a few pixels as mobile chrome resizes.
  const progress = clamp(-top / (summary.offsetTop - 16));
  skip.hidden = progress === 1;
  if (progress === 1) {
    const size = `${slot.clientWidth}/${slot.clientHeight}`;
    if (slot.contains(host) && dockedSize === size) return;
    if (!slot.contains(host)) slot.append(host);
    dockedSize = size;
  } else {
    const start = stage.getBoundingClientRect();
    const target = slot.getBoundingClientRect();
    const dock = ease(.67, 1, progress);
    if (!stage.contains(host)) stage.append(host);
    host.style.setProperty('--league-canvas-x', px((target.left - start.left) * dock));
    host.style.setProperty('--league-canvas-y', px((target.top - start.top) * dock));
    host.style.setProperty('--league-canvas-width', px(mix(start.width, target.width, dock)));
    host.style.setProperty('--league-canvas-height', px(mix(start.height, target.height, dock)));
    const feather = 16 * ease(.64, .77, progress) * (1 - ease(.84, .92, progress));
    stage.classList.toggle('is-blending', feather > .05);
    host.style.setProperty('--league-mask', `${feather}%`);
  }
  league.style.setProperty('--league-veil', 1 - ease(.28, .68, progress));
  league.style.setProperty('--league-intro', ease(.78, .91, progress));
  league.style.setProperty('--league-figure', ease(.73, .9, progress));
  league.style.setProperty('--league-cluster', ease(.75, .94, progress));
  league.style.setProperty('--league-panels', ease(.81, 1, progress));
  scene.update(progress);
}

function queueSync() {
  if (!frame) frame = requestAnimationFrame(sync);
}

function fallBack() {
  failed = true;
  scene?.dispose();
  scene = null;
  queueSync();
}

async function prepare() {
  loading = true;
  try {
    const { createTransition } = await import('./league-transition.js?v=starter2');
    const controller = await createTransition(host);
    if (failed) controller.dispose();
    else scene = controller;
  } catch (error) {
    console.warn('League 3D preview unavailable', error);
    fallBack();
  } finally {
    loading = false;
    queueSync();
  }
}

// Load ahead of the chapter, without competing for the homepage's initial match.
new IntersectionObserver(entries => {
  nearby = entries[entries.length - 1].isIntersecting;
  queueSync();
}, { rootMargin: '125% 0px' }).observe(league);
const resize = new ResizeObserver(queueSync);
resize.observe(slot);
resize.observe(stage);
if (initialAnchor) {
  const beforeLeague = new ResizeObserver(() => {
    anchorMoved = true;
    queueSync();
  });
  beforeLeague.observe(document.getElementById('platform'));
  const releaseAnchor = () => {
    initialAnchor = null;
    beforeLeague.disconnect();
    for (const type of anchorInput) window.removeEventListener(type, releaseAnchor);
  };
  const anchorInput = ['pointerdown', 'wheel', 'touchstart', 'keydown', 'hashchange'];
  for (const type of anchorInput) window.addEventListener(type, releaseAnchor, { passive: true });
}
host.addEventListener('webglcontextlost', fallBack, true);
host.addEventListener('league-render-error', fallBack);
skip.addEventListener('click', event => {
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  history.pushState(null, '', skip.hash);
  summary.scrollIntoView({ behavior: 'instant' });
  document.getElementById('league-title').focus({ preventScroll: true });
});
window.addEventListener('scroll', queueSync, { passive: true });
window.addEventListener('hashchange', queueSync);
window.addEventListener('pageshow', queueSync);
document.addEventListener('visibilitychange', queueSync);
reducedMotion.addEventListener('change', queueSync);
