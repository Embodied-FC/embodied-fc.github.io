import { renderMarkdown } from './markdown.js';

const $ = selector => document.querySelector(selector);
const catalogTitle = document.title;
const labels = { opponent:'内置对手', project:'项目', team:'球队', tactic:'战术', skill:'技能', motion:'动作', model:'模型', scenario:'场景', stadium:'球场', robot:'机器人', replay:'回放', dataset:'数据集', tool:'工具', other:'其他' };
const catalogUrl = 'https://raw.githubusercontent.com/Embodied-FC/workshop/main/catalog.json';
const embedded = document.documentElement.hasAttribute('data-embed');
const toast = $('#toast');
const practice = { id:'builtin-browser-practice', name:'浏览器 1v1 练习机', author:'Embodied FC', kind:'opponent', description:'打开网页，立即与电脑对手踢一场 1v1。无需安装，独立于源码资产和策略镜像。', tags:['直接玩', '1v1', 'AI'], builtin:true };
let assets = [practice], selectedKind = 'all', state = 'loading', sourceLabel = '正在读取社区目录', usingSnapshot = false, toastTimer, activeAsset;
function el(tag, className, value) { const node = document.createElement(tag); if (className) node.className = className; if (value !== undefined) node.textContent = value; return node; }
function link(text, url, className = '') { const a = el('a', className, text); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
function showToast(message, anchor) { if (embedded) anchor.after(toast); toast.textContent = message; toast.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, 2600); }
function addMetadata(list, label, content) { list.append(el('dt', '', label)); const value = el('dd'); if (content instanceof Node) value.append(content); else value.textContent = content; list.append(value); }
function pinnedSource(asset) {
  const path = asset.path === '.' ? '' : '/' + asset.path.split('/').map(encodeURIComponent).join('/');
  return `${asset.repository}/tree/${asset.revision}${path}`;
}
function pinnedArchive(asset) { return `${asset.repository}/archive/${asset.revision}.zip`; }
function sourceLink(asset) { return link(asset.repository.replace('https://github.com/', ''), pinnedSource(asset)); }
function copyButton(label, text) {
  const button = el('button', 'copy', label);
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(text); showToast('已复制到剪贴板', button); }
    catch { showToast(`请手动复制：${text}`, button); }
  };
  return button;
}
function detailHref(asset) { return `#asset=${encodeURIComponent(asset.id)}`; }
const isVideo = url => /\.(mp4|webm)$/.test(url);
function safeMedia(asset, url) {
  if (typeof url !== 'string') return false;
  const repo = asset.repository.slice('https://github.com/'.length);
  const prefix = `https://raw.githubusercontent.com/${repo}/${asset.revision}/.efc/workshop/${asset.id}/`;
  return url.startsWith(prefix) && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\.(png|jpe?g|webp|gif|mp4|webm)$/.test(url.slice(prefix.length));
}
function imageNode(url, alt, className) { const img = el('img', className); img.src = url; img.alt = alt; img.loading = 'lazy'; img.addEventListener('error', () => img.remove()); return img; }
const key = 'efc.workshop.favorites';
let savedOnly = false, favorites = new Set();
try { favorites = new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch {}
function favorite(asset) {
  let active = favorites.has(asset.id);
  const button = el('button', 'favorite', active ? '★ 已收藏' : '☆ 收藏');
  button.setAttribute('aria-pressed', String(active));
  button.onclick = () => {
    if (active) favorites.delete(asset.id); else favorites.add(asset.id);
    try { localStorage.setItem(key, JSON.stringify([...favorites])); }
    catch { showToast('浏览器未允许存储，收藏仅在当前页面有效', button); }
    if (savedOnly && $('#detail').hidden) render();
    else {
      button.textContent = active ? '☆ 收藏' : '★ 已收藏';
      active = !active;
      button.setAttribute('aria-pressed',String(active));
    }
  };
  return button;
}
function card(asset) {
  const item = el('article', 'card'), open = el('a');
  open.href = asset === practice ? '../practice/' : detailHref(asset);
  if (asset === practice && embedded) { open.target = '_blank'; open.rel = 'noopener noreferrer'; }
  const cover = el('div', 'cover');
  if (asset === practice) { cover.classList.add('practice-cover'); cover.append(el('span', 'practice-mark', '1 VS 1')); }
  if (asset !== practice) {
    const picture = asset.cover || asset.gallery?.find(url => !isVideo(url));
    cover.append(el('span', 'cover-name', asset.name));
    if (picture) cover.append(imageNode(picture, '', 'card-cover'));
    if (asset.gallery?.some(isVideo)) cover.append(el('span', 'video-flag', '▶  视频'));
  }
  cover.append(el('span','kind',labels[asset.kind]));
  open.append(cover, el('h3','',asset.name), el('small','',asset === practice ? `${asset.author}  ·  免安装` : `${asset.author}  ·  v${asset.version}`), el('p','',asset.description));
  if (asset === practice) open.append(el('span', 'practice-action', '开始练习 →'));
  const tags = el('div','tags');
  asset.tags.slice(0,3).forEach(tag => tags.append(el('span','tag',tag)));
  tags.append(favorite(asset));
  item.append(open,tags);
  return item;
}
function formatSize(bytes) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`; if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`; return `${(bytes / 1073741824).toFixed(2)} GB`; }
function guideLink(text, url) {
  const a = el('a', 'guide-link', text);
  a.href = url;
  // Run documentation stays outside the compact homepage iframe.
  if (embedded) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  return a;
}
function usagePanel(asset) {
  const panel = el('section', 'usage');
  panel.append(el('h4', 'detail-title', '在 Studio 预览版获取'));
  const instruction = el('p', 'detail-text');
  const command = el('strong', '', usingSnapshot ? 'EFC Studio: 打开本地 Workshop 目录' : 'EFC Studio: 浏览 Workshop 资产');
  instruction.append('使用支持 Workshop 的 Studio 预览版，在 VS Code 命令面板运行「', command, '」。');
  if (usingSnapshot) {
    const snapshot = el('a', 'guide-link', '下载目录快照');
    snapshot.href = './catalog.json'; snapshot.download = 'catalog.json';
    instruction.append('先', snapshot, '并选中该文件。');
  }
  instruction.append(`搜索「${asset.name}」，选择「检出并查看」即可查看源码。`);
  if (asset.nodes) {
    instruction.append('要使用蓝图节点，请先按作品介绍准备依赖，再在已信任的项目中选择「安装到项目节点库」。');
  }
  panel.append(instruction, link('Studio 项目主页 ↗', 'https://github.com/Embodied-FC/studio', 'guide-link'));
  if (asset.kind === 'team') {
    if (asset.image) {
      panel.append(el('h4', 'detail-title', '在 League 本地对战'),
        el('p', 'detail-text', '核对镜像来源后，将确认过的固定摘要镜像装入本机 Docker。在自己的球队工程中用 Studio CLI 的 efc league --opponent 指定该镜像。'),
        guideLink('查看 League 本地参赛说明', '../wiki/competition/'));
    } else if (asset.repository.toLowerCase() === 'https://github.com/embodied-fc/starter-team' && asset.id === 'starter-team' && asset.path === '.') {
      panel.append(el('h4', 'detail-title', '在 Arena 试玩'),
        el('p', 'detail-text', '获取球队源码后，准备本机 Arena 和 T2 运控，在 Studio 中按 F5 启动 Playtest。'),
        guideLink('查看 Playtest 配置与操作', '../wiki/studio-guide/debug/'));
    }
  } else if (asset.repository.toLowerCase() === 'https://github.com/embodied-fc/walk-starter' && asset.id === 'walk-starter' && asset.path === '.') {
    panel.append(el('h4', 'detail-title', '开始行走训练'),
      el('p', 'detail-text', '准备 EFC Lab 和 T2 环境，在 Studio 训练中心选择 tasks/walk.py。训练后可评估检查点，导出技能并本地试跑。'),
      guideLink('查看行走训练与试跑步骤', '../wiki/studio-guide/gait/'));
  }
  return panel;
}
function gallery(asset, urls) {
  const group = el('section', 'gallery'), stage = el('div', 'stage'), strip = el('div', 'thumbnails');
  group.setAttribute('aria-label', '作品预览');
  group.append(stage);
  const buttons = urls.map((url, index) => {
    const button = el('button', 'thumb');
    button.setAttribute('aria-label', `查看${isVideo(url) ? '视频' : '图片'} ${index + 1} / ${urls.length}`);
    if (isVideo(url)) {
      if (asset.cover) button.append(imageNode(asset.cover, '', ''));
      button.append(el('span', 'play-icon', '▶'));
    } else button.append(el('span', 'thumb-index', index + 1), imageNode(url, '', ''));
    button.onclick = () => select(index);
    button.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const next = (index + (event.key === 'ArrowLeft' ? -1 : 1) + urls.length) % urls.length;
      buttons[next].focus();
      select(next);
    };
    return button;
  });
  if (urls.length > 1) { strip.append(...buttons); group.append(strip); }
  function select(index, retrying = false) {
    if (!retrying && buttons[index].getAttribute('aria-pressed') === 'true') return;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    stage.querySelector('video')?.pause();
    stage.replaceChildren();
    const url = urls[index];
    const label = `${asset.name} · 预览 ${index + 1} / ${urls.length}`;
    const media = el(isVideo(url) ? 'video' : 'img');
    media.onerror = () => {
      if (!stage.contains(media)) return;
      const focused = stage.contains(document.activeElement);
      const retry = el('button', '', '重新加载');
      retry.onclick = () => select(index, true);
      const error = el('div', 'preview-error');
      const message = el('span', '', '预览暂时无法显示');
      message.setAttribute('role', 'alert');
      error.append(message, retry, link('打开原文件 ↗', url));
      stage.replaceChildren(error);
      if (focused) retry.focus({preventScroll:true});
    };
    if (isVideo(url)) {
      media.setAttribute('aria-label', label);
      media.playsInline = true;
      media.preload = asset.cover ? 'none' : 'metadata';
      if (asset.cover) media.poster = asset.cover;
      const play = el('button', 'play-preview', '播放视频');
      play.prepend(el('span', 'play-icon', '▶'));
      media.onclick = () => play.click();
      play.onclick = () => {
        media.onclick = null;
        media.controls = true;
        play.remove();
        media.focus({preventScroll:true});
        media.play().catch(() => { /* Native controls remain available if playback was interrupted. */ });
      };
      stage.append(media, play);
      if (retrying) play.focus({preventScroll:true});
    } else {
      media.alt = label;
      const zoom = link('', url, 'zoom');
      zoom.setAttribute('aria-label', '查看大图');
      zoom.append(media, el('span', '', '放大 ↗'));
      if (!embedded) zoom.onclick = event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const dialog = el('dialog', 'lightbox'), close = el('button', '', '关闭 ×');
        dialog.setAttribute('aria-label', label);
        dialog.append(media.cloneNode(), close);
        group.append(dialog);
        dialog.onclick = () => dialog.close();
        dialog.onclose = () => dialog.remove();
        dialog.showModal();
      };
      stage.append(zoom);
      if (retrying) zoom.focus({preventScroll:true});
    }
    media.src = url;
  }
  select(0);
  return group;
}
function assetSummary(asset) {
  const panel = el('section', 'summary'), facts = el('dl', 'facts');
  addMetadata(facts, '创作者', asset.author);
  addMetadata(facts, '版本', `v${asset.version}`);
  addMetadata(facts, '许可证', asset.license === 'NOASSERTION' ? '未声明' : asset.license);
  const tags = el('div', 'keywords');
  asset.tags.forEach(tag => tags.append(el('span', 'tag', tag)));
  const actions = el('div', 'detail-actions');
  actions.append(link('下载源码 ZIP ↓', pinnedArchive(asset), 'button'));
  if (asset.download) actions.append(link(`下载发布文件 · ${formatSize(asset.download.size)} ↓`, asset.download.url, 'button outline'));
  actions.append(link('查看 GitHub 源码 ↗', pinnedSource(asset), 'button outline'));
  panel.append(el('p', 'description', asset.description), facts, tags, actions);
  if (asset.path !== '.') {
    const note = el('p', 'archive-note', 'ZIP 包含完整仓库，解压后请前往 ');
    note.append(el('code', '', asset.path), '。');
    panel.append(note);
  }
  return panel;
}
function versionInfo(asset) {
  const metadata = el('dl', 'metadata');
  const id = el('div', 'asset-id');
  id.append(el('code', '', asset.id), copyButton('复制资产 ID', asset.id));
  addMetadata(metadata, '资产 ID', id);
  addMetadata(metadata, '版本', asset.version);
  addMetadata(metadata, '来源', sourceLink(asset));
  addMetadata(metadata, '源码提交', link(asset.revision, `${asset.repository}/commit/${asset.revision}`));
  addMetadata(metadata, '来源路径', asset.path);
  if (asset.image) addMetadata(metadata, '镜像', asset.image);
  if (asset.imageRevision) addMetadata(metadata, '镜像源码', link(asset.imageRevision, `${asset.repository}/tree/${asset.imageRevision}`));
  if (asset.download) { addMetadata(metadata, '下载大小', formatSize(asset.download.size)); addMetadata(metadata, 'SHA-256', asset.download.sha256); }
  return metadata;
}
function assetDocs(asset) {
  const docs = el('div', 'docs'), tabs = el('div', 'doc-tabs');
  const sections = [['作品介绍', renderMarkdown(asset)], ['在 Studio 使用', usagePanel(asset)], ['版本与来源', versionInfo(asset)]];
  docs.append(tabs);
  sections.forEach(([label, panel], index) => {
    const button = el('button', '', label);
    panel.hidden = index !== 0;
    panel.id = `section-${index}`;
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-pressed', String(!panel.hidden));
    button.onclick = () => {
      sections.forEach(([, content], i) => {
        content.hidden = i !== index;
        tabs.children[i].setAttribute('aria-pressed', String(i === index));
      });
    };
    tabs.append(button);
    docs.append(panel);
  });
  return docs;
}
function showDetail(asset) {
  const detail = $('#detail'); detail.hidden = false;
  document.title = `${asset.name} · ${catalogTitle}`;
  const back = el('a', 'detail-back', '← 创意工坊'); back.href = '#catalog';
  const breadcrumb = el('div', 'breadcrumb');
  breadcrumb.append(back, ' / ', labels[asset.kind]);
  const heading = el('div', 'detail-heading'), title = el('h1', '', asset.name);
  title.tabIndex = -1;
  const shareURL = new URL(detailHref(asset), location.href);
  shareURL.search = '';
  heading.append(title, favorite(asset), copyButton('复制链接', shareURL.href));
  const content = el('div', 'asset-layout');
  const urls = [...new Set([...(asset.gallery || []), asset.cover].filter(Boolean))];
  if (urls.length) content.append(gallery(asset, urls));
  content.append(assetSummary(asset), assetDocs(asset));
  const others = assets.filter(item => !item.builtin && item.author === asset.author && item.id !== asset.id).slice(0, 3);
  if (others.length && urls.length) {
    const related = el('section', 'related');
    related.append(el('h2', '', '创作者的其他作品'));
    for (const item of others) {
      const entry = el('a'); entry.href = detailHref(item);
      if (item.cover) entry.append(imageNode(item.cover, '', ''));
      const caption = el('div');
      caption.append(el('strong', '', item.name), el('small', '', `${labels[item.kind]} · v${item.version}`));
      entry.append(caption); related.append(entry);
    }
    content.append(related);
  }
  detail.append(breadcrumb, heading, content);
  if (activeAsset !== asset.id) {
    activeAsset = asset.id;
    title.focus({preventScroll:true});
    if (embedded) detail.scrollIntoView({block:'start'});
    else window.scrollTo(0, 0);
  }
}
function render() {
  const requested = new URLSearchParams(location.hash.slice(1)).get('asset');
  document.title = catalogTitle;
  $('main').classList.toggle('is-detail', requested !== null);
  const grid = $('#projects'), detail = $('#detail'), empty = $('#empty');
  detail.querySelector('video')?.pause();
  toast.hidden = true;
  grid.replaceChildren(); detail.hidden = true; detail.replaceChildren(); empty.hidden = true; empty.replaceChildren();
  $('#browse').setAttribute('aria-pressed', String(!savedOnly));
  $('#saved').setAttribute('aria-pressed', String(savedOnly));
  $('#title').textContent = location.hash.startsWith('#asset=') ? '作品详情' : savedOnly ? '我的收藏' : labels[selectedKind] || '全部作品';
  const pool = assets.filter(asset => !savedOnly || favorites.has(asset.id));
  $('#filters').replaceChildren();
  for (const [kind, label] of Object.entries({all:'全部作品', ...labels})) {
    const count = kind === 'all' ? pool.length : pool.filter(asset => asset.kind === kind).length;
    if (!count && kind !== 'all' && kind !== selectedKind) continue;
    const button = el('button','',label);
    button.dataset.kind = kind;
    button.setAttribute('aria-pressed',String(selectedKind === kind));
    button.append(el('span','',count));
    $('#filters').append(button);
  }
  if (requested !== null) { const asset = assets.find(item => item.id === requested && item !== practice); $('#result-label').textContent = sourceLabel; if (asset) showDetail(asset); else if (state === 'loading') { empty.hidden = false; empty.append(el('strong', '', '正在读取目录…')); } else { empty.hidden = false; const back = el('a', 'detail-back', '← 返回资产目录'); back.href = '#catalog'; empty.append(el('strong', '', '未找到这个资产'), el('p', '', '该资产可能已移除，或链接有误。'), back); } return; }
  const query = $('#search').value.trim().toLocaleLowerCase();
  const filtered = pool.filter(asset => (selectedKind === 'all' || asset.kind === selectedKind) && [asset.id, asset.name, asset.description, asset.author, ...asset.tags].some(value => value.toLocaleLowerCase().includes(query)));
  $('#result-label').textContent = `显示 ${filtered.length} / ${pool.length} 件作品 · ${sourceLabel}`;
  if (!filtered.length) { empty.hidden = false; const isEmpty = assets.length === 0; empty.append(el('strong', '', isEmpty ? '工坊正在等待第一件作品' : savedOnly && !pool.length ? '还没有收藏作品' : '没有找到匹配的作品'), el('p', '', isEmpty ? '目录目前还没有资产，欢迎通过 GitHub 提交。' : savedOnly && !pool.length ? '浏览作品，点击 ☆ 收藏到这台设备。' : '试试其他关键词或类型。')); } else filtered.forEach(asset => grid.append(card(asset)));
  const previous = activeAsset;
  activeAsset = undefined;
  if (previous && location.hash === '#catalog' && document.activeElement === document.body) {
    [...grid.querySelectorAll('a')].find(a => a.hash === detailHref({id: previous}))?.focus({preventScroll: true});
  }
}
function validAsset(asset) {
  if (!asset || typeof asset !== 'object') return false;
  if (!['id','name','description','repository','revision','path','license','version','author','details'].every(key => typeof asset[key] === 'string' && asset[key].trim())) return false;
  if (!Object.hasOwn(labels, asset.kind) || !Array.isArray(asset.tags) || !asset.tags.every(tag => typeof tag === 'string')) return false;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(asset.id) || !/^[a-f0-9]{40}$/.test(asset.revision)) return false;
  if (!/^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9_.-]{1,100}$/.test(asset.repository) ||
      /\/\.\.?$|\.git$/i.test(asset.repository)) return false;
  if (asset.path !== '.' && asset.path.split('/').some(part => !/^[A-Za-z0-9_.-]+$/.test(part) ||
      part === '.' || part === '..' || part.toLowerCase() === '.git')) return false;
  if (asset.image !== undefined && (typeof asset.image !== 'string' || !/^ghcr\.io\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/.test(asset.image))) return false;
  if (asset.image && !/^[a-f0-9]{40}$/.test(asset.imageRevision)) return false;
  if (asset.cover !== undefined && (!safeMedia(asset, asset.cover) || isVideo(asset.cover))) return false;
  if (asset.gallery !== undefined && (!Array.isArray(asset.gallery) || asset.gallery.length > 5 ||
      new Set(asset.gallery).size !== asset.gallery.length || !asset.gallery.every(url => safeMedia(asset, url)) ||
      asset.gallery.filter(isVideo).length > 2)) return false;
  if (asset.download !== undefined && (!asset.download || typeof asset.download !== 'object' || typeof asset.download.url !== 'string' || !asset.download.url.startsWith(`${asset.repository}/releases/download/`) || !/^[A-Za-z0-9_+~-][A-Za-z0-9._+~-]*\/[A-Za-z0-9_+~-][A-Za-z0-9._+~-]*$/.test(asset.download.url.slice(`${asset.repository}/releases/download/`.length)) || !/^[a-f0-9]{64}$/.test(asset.download.sha256) || !Number.isSafeInteger(asset.download.size) || asset.download.size <= 0)) return false;
  return true;
}
async function readCatalog(url) { const response = await fetch(url, {signal: AbortSignal.timeout(8000)}); if (!response.ok) throw new Error(`HTTP ${response.status}`); const catalog = await response.json(); if (catalog.version !== 1 || !Array.isArray(catalog.assets) || !catalog.assets.every(validAsset) || new Set(catalog.assets.map(asset => asset.id)).size !== catalog.assets.length) throw new Error('Invalid catalog'); return catalog.assets; }
function list() {
  if (location.hash.startsWith('#asset=')) history.replaceState(null,'','#catalog');
  render();
}
function switchTab(saved) {
  savedOnly = saved;
  selectedKind = 'all';
  $('#search').value = '';
  list();
}
$('#browse').onclick = () => switchTab(false);
$('#saved').onclick = () => switchTab(true);
$('#search').addEventListener('input', list);
$('#filters').onclick = event => {
  const button = event.target.closest('button[data-kind]');
  if (button) { selectedKind = button.dataset.kind; list(); $(`[data-kind="${selectedKind}"]`)?.focus({preventScroll:true}); }
};
window.addEventListener('hashchange', render);
render();
try { assets = [practice, ...(await readCatalog(catalogUrl)).filter(asset => asset.id !== practice.id)]; sourceLabel = '在线目录'; }
catch (error) { console.warn('在线目录不可用，尝试本地快照：', error); try { assets = [practice, ...(await readCatalog('./catalog.json')).filter(asset => asset.id !== practice.id)]; sourceLabel = '本地快照'; usingSnapshot = true; } catch (fallbackError) { console.error('本地快照不可用：', fallbackError); sourceLabel = '社区目录不可用，显示内置练习'; } }
state = 'ready';
render();
