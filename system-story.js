// Projected anchors come from the same replay rig as the rendered robot.
const host = document.getElementById('system-story');
const parts = [
  ['head', '头部相机', '视觉观测 → 容器'],
  ['torso', '惯性传感器', 'IMU → 容器'],
  ['knee', '关节电机', '容器 → 电机']
];
const ns = 'http://www.w3.org/2000/svg';
const svg = document.createElementNS(ns, 'svg');
svg.setAttribute('aria-hidden', 'true');
host.append(svg);
const labels = parts.map(([key,title,detail]) => {
  const group = document.createElementNS(ns, 'g');
  const path = document.createElementNS(ns, 'path');
  const dot = document.createElementNS(ns, 'circle');
  dot.setAttribute('r','4');
  group.append(path,dot);
  svg.append(group);
  const label = document.createElement('div');
  const primary = document.createElement('strong');
  primary.textContent = title;
  label.append(primary,detail);
  host.append(label);
  label.className = group.dataset.part = key;
  return {key,label,path,dot};
});
let w = 0, h = 0;
new ResizeObserver(([entry]) => {
  w = entry.contentRect.width;
  h = entry.contentRect.height;
}).observe(host);
export function updateSystem(sample) {
  const anchors = sample?.hardware;
  const visible = w && h && labels.every(({key}) => {
    const point = anchors?.[key];
    return point?.length === 2 && point.every(n => n >= 0 && n <= 1);
  });
  host.style.visibility = visible ? 'visible' : 'hidden';
  if (!visible) return;
  const portrait = (w <= 760 || w/h <= .9) && !(h <= 480 && w > h);
  const positions = portrait ? [[.31,.155],[.69,.265],[.31,.395]] : [[.56,.22],[.82,.405],[.56,.64]];
  labels.forEach(({key,label,path,dot},i) => {
    const [u,v] = anchors[key], [x,y] = positions[i];
    label.style.left = `${x*100}%`;
    label.style.top = `${y*100}%`;
    path.setAttribute('d',`M${x*w},${y*h} H${(.62*x+.38*u)*w} L${u*w},${v*h}`);
    dot.setAttribute('cx', u*w);
    dot.setAttribute('cy', v*h);
  });
}
