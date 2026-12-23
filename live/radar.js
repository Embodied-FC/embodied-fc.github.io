// The caller controls visibility and schedules updates alongside the 3D view.
export function drawRadar(canvas, frame, field) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const length = Number(field?.length), pitchWidth = Number(field?.width);
  if (!(length > 0 && pitchWidth > 0 && Number.isFinite(length) && Number.isFinite(pitchWidth))) return;

  // Leave room around the field for the goal outlines and markers.
  const pad = Math.max(9, Math.min(width, height) * .085);
  const scale = Math.min((width - 2 * pad) / length, (height - 2 * pad) / pitchWidth);
  if (!(scale > 0)) return;
  const w = length * scale, h = pitchWidth * scale;
  const left = (width - w) / 2, top = (height - h) / 2;
  const x = value => left + w / 2 + value * scale;
  const y = value => top + h / 2 - value * scale;

  ctx.fillStyle = "rgba(8, 20, 25, .78)";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(31, 79, 67, .38)";
  ctx.fillRect(left, top, w, h);
  ctx.strokeStyle = "rgba(211, 242, 222, .57)";
  ctx.lineWidth = 1;
  ctx.strokeRect(left, top, w, h);
  ctx.beginPath();
  ctx.moveTo(width / 2, top); ctx.lineTo(width / 2, top + h);
  ctx.moveTo(width / 2 + Math.min(w, h) * .13, height / 2);
  ctx.arc(width / 2, height / 2, Math.min(w, h) * .13, 0, Math.PI * 2);
  ctx.stroke();
  // Proportional markings keep the visual useful for both small and full pitches.
  const boxW = w * .13, boxH = h * .48;
  ctx.strokeRect(left, height / 2 - boxH / 2, boxW, boxH);
  ctx.strokeRect(left + w - boxW, height / 2 - boxH / 2, boxW, boxH);
  const goalW = Math.min(pad * .45, w * .025), goalH = h * .2;
  ctx.strokeRect(left - goalW, height / 2 - goalH / 2, goalW, goalH);
  ctx.strokeRect(left + w, height / 2 - goalH / 2, goalW, goalH);

  const radius = Math.max(3, Math.min(6, Math.min(w, h) * .035));
  for (const player of Object.values(frame?.robots || {})) {
    if (!Number.isFinite(player?.x) || !Number.isFinite(player?.y)) continue;
    const px = x(player.x), py = y(player.y);
    ctx.fillStyle = player.team_color === "blue" ? "#65bdff" : "#ff7183";
    ctx.strokeStyle = "rgba(5, 16, 22, .9)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (Number.isFinite(player.yaw)) {
      ctx.strokeStyle = "rgba(255, 255, 255, .9)";
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(player.yaw) * radius * 1.7, py - Math.sin(player.yaw) * radius * 1.7);
      ctx.stroke();
    }
  }
  const ball = frame?.ball;
  if (Number.isFinite(ball?.x) && Number.isFinite(ball?.y)) {
    ctx.fillStyle = "#fff9db"; ctx.strokeStyle = "rgba(5, 16, 22, .9)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x(ball.x), y(ball.y), Math.max(2, radius * .55), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
}
