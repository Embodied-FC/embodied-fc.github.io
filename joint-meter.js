const knees = [
  ['left_knee_pitch', '左膝'],
  ['right_knee_pitch', '右膝']
];

let meter;
let gauges = [];

export function updateKnees(player) {
  const root = document.getElementById('joint-meter');
  if (!root) return;
  if (root !== meter) {
    meter = root;
    root.innerHTML = `<div class="jm-caption">回放关节角 <span>· PITCH</span></div>
      <div class="jm-gauges">${knees.map(([, label]) => `
        <div class="jm-gauge">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <circle class="jm-track" cx="18" cy="18" r="13"/>
            <path class="jm-neutral" d="M18 18v13"/>
            <path class="jm-sweep"/>
            <path class="jm-needle" d="M18 18v13"/>
            <circle class="jm-pivot" cx="18" cy="18" r="2"/>
          </svg>
          <span>${label} <b>—</b></span>
        </div>`).join('')}</div>`;
    gauges = [...root.querySelectorAll('.jm-gauge')].map(node => ({
      node,
      reading: node.querySelector('b'),
      sweep: node.querySelector('.jm-sweep'),
      needle: node.querySelector('.jm-needle'),
      previous: null
    }));
  }

  gauges.forEach(({node, reading, sweep, needle}, i) => {
    const value = player?.joints?.[knees[i][0]];
    const angle = Number.isFinite(value) ? value : null;
    if (gauges[i].previous === angle) return;
    gauges[i].previous = angle;
    node.classList.toggle('jm-measured', angle !== null);
    if (angle === null) {
      reading.textContent = '—';
      reading.removeAttribute('title');
      return;
    }
    const degrees = angle * (180 / Math.PI);
    const tenths = Math.round(degrees * 10) / 10;
    reading.textContent = `${tenths.toFixed(1)}°`;
    reading.title = `${angle.toFixed(3)} rad`;

    // A full revolution points in the same direction; keep the numeric reading unwrapped.
    const turn = angle % (2 * Math.PI);
    const x = 18 - 13 * Math.sin(turn);
    const y = 18 + 13 * Math.cos(turn);
    sweep.setAttribute('d', `M18 31 A13 13 0 ${Math.abs(turn) > Math.PI ? 1 : 0} ${turn >= 0 ? 1 : 0} ${x} ${y}`);
    needle.setAttribute('transform', `rotate(${turn * 180 / Math.PI} 18 18)`);
  });
}
