const paths = document.getElementById('paths');
const links = [...paths.querySelectorAll('a')];
let selected;

function select(link) {
  if (!links.includes(link) || link === selected) return;
  selected?.removeAttribute('data-selected');
  selected = link;
  selected.setAttribute('data-selected', '');
}

function fromHash() {
  const target = document.getElementById(location.hash.slice(1));
  select(links.includes(target) ? target : links[0]);
}
fromHash();
window.addEventListener('hashchange', fromHash);
for (const link of links) {
  link.addEventListener('focus', () => select(link));
  link.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse' && !paths.matches(':has(:focus-visible)')) select(link);
  });
}
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target !== document.body && !paths.contains(event.target)) return;
  if (event.key === 'Enter' && event.target === document.body) {
    if (!event.repeat) selected.click();
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const step = event.key === 'ArrowDown' ? 1 : -1;
  links[(links.indexOf(selected) + step + links.length) % links.length].focus();
});
