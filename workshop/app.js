const $ = selector => document.querySelector(selector);
const labels = { project:'项目', team:'球队', tactic:'战术', skill:'技能', motion:'动作', model:'模型', scenario:'场景', stadium:'球场', robot:'机器人', replay:'回放', dataset:'数据集', tool:'工具', other:'其他' };
const catalogUrl = 'https://raw.githubusercontent.com/Embodied-FC/workshop/main/catalog.json';
let assets = [], selectedKind = 'all', state = 'loading', sourceLabel = '', toastTimer;
function el(tag, className, value) { const node = document.createElement(tag); if (className) node.className = className; if (value !== undefined) node.textContent = value; return node; }
function link(text, url, className = '') { const a = el('a', className, text); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
function showToast(message) { const toast = $('#toast'); toast.textContent = message; toast.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, 2600); }
function addMetadata(list, label, content) { list.append(el('dt', '', label)); const value = el('dd'); if (content instanceof Node) value.append(content); else value.textContent = content; list.append(value); }
function pinnedSource(asset) {
  const path = asset.path === '.' ? '' : '/' + asset.path.split('/').map(encodeURIComponent).join('/');
  return `${asset.repository}/tree/${asset.revision}${path}`;
}
function sourceLink(asset) { return link(asset.repository.replace('https://github.com/', ''), pinnedSource(asset)); }
function copyButton(asset) { const button = el('button', '', '复制资产 ID'); button.type = 'button'; button.addEventListener('click', async () => { try { await navigator.clipboard.writeText(asset.id); showToast(`已复制 ${asset.id}`); } catch { showToast(`复制失败，请手动复制：${asset.id}`); } }); return button; }
function detailHref(asset) { return `#asset=${encodeURIComponent(asset.id)}`; }
function safeImage(asset, url) {
  if (typeof url !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(asset.id)) return false;
  const repo = asset.repository.slice('https://github.com/'.length);
  const prefix = `https://raw.githubusercontent.com/${repo}/${asset.revision}/.efc/workshop/${asset.id}/`;
  return url.startsWith(prefix) && /^[A-Za-z0-9_-][A-Za-z0-9._-]*\.(png|jpg|jpeg|webp)$/i.test(url.slice(prefix.length));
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
    catch { showToast('浏览器未允许存储，收藏仅在当前页面有效'); }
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
  open.href = detailHref(asset);
  const cover = el('div', 'cover');
  if (asset.cover) cover.append(imageNode(asset.cover, '', 'card-cover'));
  cover.append(el('span','kind',labels[asset.kind]));
  open.append(cover, el('h3','',asset.name), el('small','',`${asset.author}  ·  v${asset.version}`), el('p','',asset.description));
  const tags = el('div','tags');
  asset.tags.slice(0,3).forEach(tag => tags.append(el('span','tag',tag)));
  tags.append(favorite(asset));
  item.append(open,tags);
  return item;
}
function formatSize(bytes) { if (bytes < 1024) return `${bytes} B`; if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`; if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`; return `${(bytes / 1073741824).toFixed(2)} GB`; }
function showDetail(asset) {
  const detail = $('#detail'); detail.hidden = false; detail.replaceChildren();
  const back = el('a', 'detail-back', '← 返回资产目录'); back.href = '#catalog';
  detail.append(back, el('div', 'kind', labels[asset.kind]), el('h3', '', asset.name), el('p', 'description', asset.description));
  const metadata = el('dl', 'metadata');
  addMetadata(metadata, '资产 ID', asset.id); addMetadata(metadata, '作者', asset.author); addMetadata(metadata, '版本', asset.version); addMetadata(metadata, '来源', sourceLink(asset)); addMetadata(metadata, '源码提交', asset.revision); addMetadata(metadata, '来源路径', asset.path); addMetadata(metadata, '许可证', asset.license === 'NOASSERTION' ? '未声明' : asset.license); addMetadata(metadata, '镜像', asset.image || '未提供');
  if (asset.imageRevision) addMetadata(metadata, '镜像源码', link(asset.imageRevision, `${asset.repository}/tree/${asset.imageRevision}`));
  if (asset.download) { addMetadata(metadata, '下载大小', formatSize(asset.download.size)); addMetadata(metadata, 'SHA-256', asset.download.sha256); }
  detail.append(metadata, el('h4', 'detail-title', '关于此资产'), ...asset.details.split(/\n\s*\n/).map(text => /^#{1,6} /.test(text) ? el('h4', 'detail-title', text.replace(/^#{1,6} /, '')) : el('p', 'detail-text', text)));
  const images = [asset.cover, ...(asset.gallery || [])].filter((url, index, all) => safeImage(asset, url) && all.indexOf(url) === index);
  if (images.length) { const gallery = el('div', 'gallery'); images.forEach((url, index) => gallery.append(imageNode(url, `${asset.name} 图片 ${index + 1}`, 'gallery-image'))); detail.append(gallery); }
  const guide = asset.kind === 'team' ? '可参考项目文档在 Studio 中开发；提供兼容策略镜像的球队可在 Arena Quick Game 中选择。' : '请参考来源仓库中的说明，确认依赖和适用环境后使用。';
  detail.append(el('h4', 'detail-title', '使用方式'), el('p', 'detail-text', guide));
  const actions = el('div', 'detail-actions'); actions.append(link('查看 GitHub 源码 ↗', pinnedSource(asset), 'button outline'));
  if (asset.download) actions.append(link('下载 Release 文件 ↗', asset.download.url, 'button primary'));
  actions.append(copyButton(asset), favorite(asset));
  detail.insertBefore(actions,metadata);
  if (images.length) actions.after(detail.querySelector('.gallery'));
  $('#catalog').scrollIntoView({block:'start'});
}
function render() {
  const grid = $('#projects'), detail = $('#detail'), empty = $('#empty'); grid.replaceChildren(); detail.hidden = true; detail.replaceChildren(); empty.hidden = true; empty.replaceChildren();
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
  if (state !== 'ready') { $('#result-label').textContent = state === 'loading' ? '正在读取目录…' : '目录暂时不可用'; if (state === 'error') { empty.hidden = false; empty.append(el('strong', '', '暂时无法读取资产目录'), el('p', '', '在线目录和本地快照均不可用，请稍后刷新重试。')); } return; }
  const params = new URLSearchParams(location.hash.slice(1)), requested = params.get('asset');
  if (requested !== null) { const asset = assets.find(item => item.id === requested); $('#result-label').textContent = sourceLabel; if (asset) showDetail(asset); else { empty.hidden = false; const back = el('a', 'detail-back', '← 返回资产目录'); back.href = '#catalog'; empty.append(el('strong', '', '未找到这个资产'), el('p', '', '该资产可能已移除，或链接有误。'), back); } return; }
  const query = $('#search').value.trim().toLocaleLowerCase();
  const filtered = pool.filter(asset => (selectedKind === 'all' || asset.kind === selectedKind) && [asset.id, asset.name, asset.description, asset.author, ...asset.tags].some(value => value.toLocaleLowerCase().includes(query)));
  $('#result-label').textContent = `显示 ${filtered.length} / ${pool.length} 件作品 · ${sourceLabel}`;
  if (!filtered.length) { empty.hidden = false; const isEmpty = assets.length === 0; empty.append(el('strong', '', isEmpty ? '工坊正在等待第一件作品' : savedOnly && !pool.length ? '还没有收藏作品' : '没有找到匹配的作品'), el('p', '', isEmpty ? '目录目前还没有资产，欢迎通过 GitHub 提交。' : savedOnly && !pool.length ? '浏览作品，点击 ☆ 收藏到这台设备。' : '试试其他关键词或类型。')); } else filtered.forEach((asset, index) => grid.append(card(asset, index)));
}
function validAsset(asset) {
  if (!asset || typeof asset !== 'object') return false;
  if (!['id','name','description','repository','revision','path','license','version','author','details'].every(key => typeof asset[key] === 'string' && asset[key].trim())) return false;
  if (!Object.hasOwn(labels, asset.kind) || !Array.isArray(asset.tags) || !asset.tags.every(tag => typeof tag === 'string')) return false;
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(asset.repository) || !/^[a-f0-9]{40}$/.test(asset.revision)) return false;
  if (asset.path !== '.' && (asset.path.startsWith('/') || asset.path.split('/').some(part => !part || part === '.' || part === '..'))) return false;
  if (asset.image !== undefined && (typeof asset.image !== 'string' || !/^ghcr\.io\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/.test(asset.image))) return false;
  if (asset.image && !/^[a-f0-9]{40}$/.test(asset.imageRevision)) return false;
  if (asset.cover !== undefined && !safeImage(asset, asset.cover)) return false;
  if (asset.gallery !== undefined && (!Array.isArray(asset.gallery) || !asset.gallery.every(url => safeImage(asset, url)))) return false;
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
try { assets = await readCatalog(catalogUrl); sourceLabel = '在线目录'; state = 'ready'; }
catch (error) { console.warn('在线目录不可用，尝试本地快照：', error); try { assets = await readCatalog('./catalog.json'); sourceLabel = '本地快照'; state = 'ready'; } catch (fallbackError) { console.error('本地快照不可用：', fallbackError); state = 'error'; } }
render();
