import { updateKnees } from './joint-meter.js';
import { updateSystem } from './system-story.js';
const byId = id => document.getElementById(id);
const text = (id, value) => {
  const node = byId(id);
  if (node.textContent !== value) node.textContent = value;
};
const visibility = {visible:'球在视野内', outside:'球在视野外', occluded:'球被遮挡', missing:'暂无球位'};

export function matchStory(getMatch) {
  const wrapper = byId('match-story'), stage = byId('stage'), chapters = byId('chapters');
  const articles = [...chapters.querySelectorAll('article')];
  const links = [...chapters.querySelectorAll('.story-nav a')];
  const modes = [...chapters.querySelectorAll('[data-layer]')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const descriptions = {
    control: byId('layer-copy').textContent,
    activity: '把整场跑动铺回草坪。颜色越浓，球员在这里停留越久。看看两队在哪些区域反复交锋。',
    off: '只看比赛画面。暂停在传球之前，试着找出空当，再打开场控，看看你的判断和模型预测是否一致。'
  };
  let chapter = -1, progress = 0, layer = 'control';
  function sync() {
    const scroll = -wrapper.getBoundingClientRect().top / stage.offsetHeight;
    const next = scroll < .26 ? -1 : Math.min(3, Math.floor(scroll - .26));
    progress = reduced.matches ? .5 : Math.min(1, Math.max(0, (scroll - next - .26) / (next === 3 ? .74 : 1)));
    if (next !== chapter) {
      chapter = next;
      chapters.hidden = chapter < 0;
      byId('system-story').hidden = chapter !== 2;
      byId('deck').hidden = chapter >= 0;
      if (chapter >= 0 && !byId('detail').hidden) byId('fold').click();
      byId('field').inert = chapter >= 0;
      articles.forEach((a,i) => { a.hidden = i !== chapter; });
      links.forEach((a,i) => i === chapter ? a.setAttribute('aria-current','step') : a.removeAttribute('aria-current'));
    }
    getMatch()?.story?.(chapter, progress);
  }
  modes.forEach(button => button.onclick = () => {
    layer = button.dataset.layer;
    text('layer-copy', descriptions[layer]);
    for (const btn of modes) btn.setAttribute('aria-pressed', String(btn === button));
  });
  byId('story-play').onclick = () => byId('pause').click();
  wrapper.classList.add('enhanced');
  window.addEventListener('scroll', sync, {passive:true});
  window.addEventListener('resize', sync);
  sync();
  return {
    sync,
    get active() { return chapter >= 0; },
    get mode() { return chapter === 3 ? layer : 'off'; },
    update(sample, running, full) {
      if (!sample || chapter < 0) return;
      const {player, vision} = sample;
      if (!byId('story-play').disabled) text('story-play', `${running ? '暂停' : '播放'}　${byId('scoreline').textContent}　${byId('elapsed').textContent}`);
      if (chapter === 0) {
        const seat = player ? `${player.team === 'blue' ? '蓝' : '红'}队 ${player.number} 号` : '';
        text('story-player', [seat, visibility[vision?.ball?.state]].filter(Boolean).join(' · '));
      }
      if (chapter === 1) updateKnees(player);
      if (chapter === 2) {
        updateSystem(sample);
        text('system-count', full ? '5v5 容器部署示例 · 10 席' : '2v2 容器部署示例 · 4 席');
      }
    }
  };
}

function studioPreview() {
  const panel = byId('studio-editor'), container = byId('studio-frames');
  if (!panel || !container || !panel.showModal) return;

  const interact = byId('studio-interact'), expand = byId('studio-expand'), close = byId('studio-close');
  const links = [...document.querySelectorAll('[data-studio-mode]')];
  const modes = {
    blueprint: {name: 'Starter Team', action: '修改射程，对照 main.py', tip: '把 Shot distance 从 6 改为 8，按回车，看看蓝图和 Python 代码如何同步。试改只在本页生效，不会改变已录制的比赛。'},
    debug: {name: 'Arena 调试', action: '沿时间泳道逐步回放', tip: byId('studio-tip').textContent}
  };
  let mode = links.find(link => link.getAttribute('aria-current') === 'true').dataset.studioMode;
  const frames = new Map([[mode, container.querySelector('iframe')]]);
  let active = false;

  function setActive(value) {
    active = value;
    frames.get(mode).inert = !value;
    interact.setAttribute('aria-pressed', String(value));
    interact.textContent = value ? '结束操作' : '开始操作';
    byId('studio-tip').textContent = modes[mode].tip + (value ? ' 按 Esc 退出操作。' : '');
  }

  function escapeEditor(event) {
    if (event.key !== 'Escape' || !active || event.defaultPrevented) return;
    // Let a modal inside the iframe close before leaving the Studio stage.
    if (event.currentTarget !== panel && event.currentTarget.querySelector(':modal')) return;
    event.preventDefault();
    if (panel.matches(':modal')) panel.close();
    else {
      setActive(false);
      interact.focus({preventScroll:true});
    }
  }

  function connectFrame(frame) {
    frame.addEventListener('load', () => {
      frame.contentDocument?.addEventListener('keydown', escapeEditor);
    });
    frame.contentDocument?.addEventListener('keydown', escapeEditor);
  }
  connectFrame(frames.get(mode));
  panel.addEventListener('keydown', escapeEditor);
  matchMedia('(max-width: 760px)').addEventListener('change', ({matches}) => {
    if (matches && active && !panel.matches(':modal')) setActive(false);
  });
  interact.hidden = false;
  interact.addEventListener('click', () => {
    setActive(!active);
    if (active) frames.get(mode).focus({preventScroll:true});
  });

  for (const link of links) {
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const next = link.dataset.studioMode;
      if (next === mode) return;

      setActive(false);
      // Keep a viewport for each open canvas so hidden graphs don't refit at zero size.
      frames.get(mode).setAttribute('data-offstage', '');
      mode = next;
      if (!frames.has(mode)) {
        const iframe = document.createElement('iframe');
        iframe.title = `EFC Studio · ${modes[mode].name}`;
        iframe.src = link.href;
        iframe.inert = true;
        connectFrame(iframe);
        frames.set(mode, iframe);
        container.append(iframe);
      }
      frames.get(mode).removeAttribute('data-offstage');
      for (const item of links) {
        if (item === link) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
      }
      expand.href = link.href;
      byId('studio-editor-title').textContent = modes[mode].action;
      setActive(false);
    });
  }

  let opener, restoreMode;
  function openEditor(event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    opener = event.currentTarget;
    restoreMode = opener !== expand && mode !== 'blueprint' ? mode : null;
    if (restoreMode) links.find(link => link.dataset.studioMode === 'blueprint').click();
    frames.get(mode).loading = 'eager';
    panel.open = false;
    interact.hidden = expand.hidden = true;
    close.hidden = false;
    setActive(true);
    panel.showModal();
  }
  expand.addEventListener('click', openEditor);
  byId('try-blueprint').addEventListener('click', openEditor);
  close.addEventListener('click', () => panel.close());
  panel.addEventListener('close', () => {
    interact.hidden = expand.hidden = false;
    close.hidden = true;
    setActive(false);
    panel.open = true;
    if (restoreMode) links.find(link => link.dataset.studioMode === restoreMode).click();
    opener.focus({preventScroll:true});
  });
}

studioPreview();
