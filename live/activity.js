// Match the 5v5 export format: rows start at world +Y, columns at -X.
export function activityGrid(frames, {field: {length, width}, teams}) {
  const cols = 44, rows = 28;
  const blue = Array(cols * rows).fill(0), red = Array(cols * rows).fill(0);
  for (const {poses} of frames) {
    for (const [seat, pose] of Object.entries(poses)) {
      const x = pose?.[0], y = pose?.[1];
      const counts = teams[seat] === 1 ? blue : teams[seat] === 2 ? red : null;
      if (!counts || !Number.isFinite(x) || !Number.isFinite(y) ||
          Math.abs(x) > length / 2 || Math.abs(y) > width / 2) continue;
      const col = Math.min(cols - 1, Math.floor((x / length + .5) * cols));
      const row = rows - 1 - Math.min(rows - 1, Math.floor((y / width + .5) * rows));
      counts[row * cols + col]++;
    }
  }
  return {cols, rows, blue, red};
}
