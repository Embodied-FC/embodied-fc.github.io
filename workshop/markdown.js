import MarkdownIt from '../vendor/markdown-it/markdown-it.esm.min.mjs';

const md = new MarkdownIt({html: false, linkify: false});
const unsafeUrlChar = /[\\\x00-\x20\x7f]/;

function assetFolder(asset) {
  return ['.efc', 'workshop', asset.id];
}

function readmeLink(asset, href) {
  if (unsafeUrlChar.test(href) || href.startsWith('//')) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    if (!/^https:\/\//i.test(href)) return '';
    try {
      const url = new URL(href);
      return url.hostname && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }

  const cutoff = href.search(/[?#]/);
  const path = cutoff < 0 ? href : href.slice(0, cutoff);
  const suffix = cutoff < 0 ? '' : href.slice(cutoff);
  const parts = path.startsWith('/') ? [] : assetFolder(asset);
  let directory = false;
  if (!path) parts.push('README.md');
  else {
    for (const segment of path.split('/')) {
      let decoded;
      try { decoded = decodeURIComponent(segment); } catch { return ''; }
      directory = !decoded || decoded === '.' || decoded === '..';
      if (!decoded || decoded === '.') continue;
      if (decoded === '..') {
        if (!parts.length) return '';
        parts.pop();
      } else {
        // A path segment must stay one segment through URL and server decoding.
        if (/[/\\%\x00-\x1f\x7f]/.test(decoded) || decoded.toLowerCase() === '.git') return '';
        parts.push(decoded);
      }
    }
  }
  const resolved = parts.map(encodeURIComponent).join('/');
  const fileType = directory ? 'tree' : 'blob';
  return `${asset.repository}/${fileType}/${asset.revision}${resolved ? '/' + resolved : ''}${suffix}`;
}

function declaredImage(asset, src) {
  const match = /^(?:\.\/)*([a-z0-9][a-z0-9_.-]{0,95}\.(?:png|jpe?g|webp|gif))$/i.exec(src);
  if (!match) return '';
  const repo = asset.repository.slice('https://github.com/'.length);
  const url = `https://raw.githubusercontent.com/${repo}/${asset.revision}/${assetFolder(asset).join('/')}/${match[1]}`;
  return asset.cover === url || asset.gallery?.includes(url) ? url : '';
}

md.renderer.rules.link_open = (tokens, i, options, {asset}, renderer) => {
  const token = tokens[i], raw = token.attrGet('href'), href = readmeLink(asset, raw);
  if (href) {
    if (raw.startsWith('#')) token.attrSet('data-section', raw.slice(1));
    token.attrSet('href', href);
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  } else {
    token.tag = 'span';
    token.attrs = null;
    // Markdown-it links do not nest and the matching end is in the same inline run.
    for (let next = i + 1; next < tokens.length; next++) {
      if (tokens[next].type === 'link_close') {
        tokens[next].tag = 'span';
        break;
      }
    }
  }
  return renderer.renderToken(tokens, i, options);
};

// Keep the asset in the URL. Unmatched fragments still open the original README.
function linkSections(content) {
  const sections = new Map();
  for (const heading of content.querySelectorAll('h2,h3,h4,h5,h6')) {
    const slug = heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replaceAll(' ', '-');
    let key = slug;
    for (let n = 1; sections.has(key); n++) key = `${slug}-${n}`;
    sections.set(key, heading);
  }
  for (const link of content.querySelectorAll('a[data-section]')) {
    let heading;
    try { heading = sections.get(decodeURIComponent(link.dataset.section)); } catch { continue; }
    if (!heading) continue;
    link.onclick = event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'start'});
    };
  }
}

const renderImage = md.renderer.rules.image;
md.renderer.rules.image = (tokens, i, options, env, renderer) => {
  const {asset} = env;
  const token = tokens[i], src = declaredImage(asset, token.attrGet('src'));
  if (!src) return md.utils.escapeHtml(renderer.renderInlineAsText(token.children, options, env));
  token.attrSet('src', src);
  token.attrSet('loading', 'lazy');
  token.attrSet('referrerpolicy', 'no-referrer');
  return renderImage(tokens, i, options, env, renderer);
};

for (const type of ['heading_open', 'heading_close']) {
  md.renderer.rules[type] = (tokens, i, options, _, renderer) => {
    const token = tokens[i];
    token.tag = `h${Math.min(6, Number(token.tag[1]) + 1)}`;
    return renderer.renderToken(tokens, i, options);
  };
}

function wrap(node, className) {
  const container = document.createElement('div');
  container.className = className;
  node.before(container);
  container.append(node);
  return container;
}

function decorateCode(code) {
  const block = wrap(code.parentElement, 'markdown-code');
  const toolbar = document.createElement('div');
  toolbar.className = 'markdown-code-toolbar';
  const language = [...code.classList].find(name => name.startsWith('language-'))?.slice(9);
  if (language) {
    const label = document.createElement('span');
    label.className = 'markdown-code-language';
    label.textContent = language;
    toolbar.append(label);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'markdown-copy';
  button.textContent = '复制代码';
  const status = document.createElement('span');
  status.className = 'markdown-copy-status';
  status.setAttribute('role', 'status');
  toolbar.append(button, status);
  block.prepend(toolbar);
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      status.textContent = '已复制';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(code);
      selection?.removeAllRanges();
      selection?.addRange(range);
      status.textContent = '请手动复制';
    }
  };
}

export function renderMarkdown(asset) {
  const content = document.createElement('div');
  content.className = 'markdown';
  // Only parser output reaches the DOM. Markdown HTML is disabled and URL rules are above.
  content.innerHTML = md.render(asset.details, {asset});
  linkSections(content);
  content.querySelectorAll('table').forEach(table => wrap(table, 'markdown-table'));
  content.querySelectorAll('pre > code').forEach(decorateCode);
  content.querySelectorAll('img').forEach(image => {
    image.addEventListener('error', () => image.replaceWith(image.alt));
  });
  return content;
}
