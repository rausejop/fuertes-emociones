// Display LED de 7 segmentos en rojo para los BPM (estilo metrónomo clásico).
// Trazabilidad: REQ-F-10 (BPM visible y editable).

//                a  b  c  d  e  f  g
const DIGIT_SEGMENTS = {
  0: [1, 1, 1, 1, 1, 1, 0],
  1: [0, 1, 1, 0, 0, 0, 0],
  2: [1, 1, 0, 1, 1, 0, 1],
  3: [1, 1, 1, 1, 0, 0, 1],
  4: [0, 1, 1, 0, 0, 1, 1],
  5: [1, 0, 1, 1, 0, 1, 1],
  6: [1, 0, 1, 1, 1, 1, 1],
  7: [1, 1, 1, 0, 0, 0, 0],
  8: [1, 1, 1, 1, 1, 1, 1],
  9: [1, 1, 1, 1, 0, 1, 1],
};

function drawSegment(ctx, x, y, w, h, horizontal, lit) {
  ctx.fillStyle = lit ? "#ff2424" : "rgba(120, 30, 30, 0.18)";
  ctx.shadowColor = "#ff2424";
  ctx.shadowBlur = lit ? 7 : 0;
  ctx.beginPath();
  if (horizontal) {
    ctx.moveTo(x + 1.5, y);
    ctx.lineTo(x + w - 1.5, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - 1.5, y + h);
    ctx.lineTo(x + 1.5, y + h);
    ctx.lineTo(x, y + h / 2);
  } else {
    ctx.moveTo(x, y + 1.5);
    ctx.lineTo(x + w / 2, y);
    ctx.lineTo(x + w, y + 1.5);
    ctx.lineTo(x + w, y + h - 1.5);
    ctx.lineTo(x + w / 2, y + h);
    ctx.lineTo(x, y + h - 1.5);
  }
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
}

function drawDigit(ctx, digit, x, y, w, h) {
  const seg = DIGIT_SEGMENTS[digit] ?? [0, 0, 0, 0, 0, 0, 0];
  const t = 3.2; // grosor del segmento
  const half = (h - 3 * t) / 2;
  drawSegment(ctx, x + t, y, w - 2 * t, t, true, seg[0]); // a
  drawSegment(ctx, x + w - t, y + t, t, half, false, seg[1]); // b
  drawSegment(ctx, x + w - t, y + 2 * t + half, t, half, false, seg[2]); // c
  drawSegment(ctx, x + t, y + h - t, w - 2 * t, t, true, seg[3]); // d
  drawSegment(ctx, x, y + 2 * t + half, t, half, false, seg[4]); // e
  drawSegment(ctx, x, y + t, t, half, false, seg[5]); // f
  drawSegment(ctx, x + t, y + t + half, w - 2 * t, t, true, seg[6]); // g
}

export function drawBpmLed(canvas, bpm) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(16, 6, 6, 0.85)";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 6);
  ctx.fill();

  const text = String(Math.max(0, Math.min(999, Math.round(bpm)))).padStart(3, " ");
  const digitWidth = 14;
  const digitHeight = height - 10;
  let x = 6;
  for (const ch of text) {
    if (ch !== " ") drawDigit(ctx, Number(ch), x, 5, digitWidth, digitHeight);
    x += digitWidth + 5;
  }
  ctx.fillStyle = "#ff2424";
  ctx.shadowColor = "#ff2424";
  ctx.shadowBlur = 4;
  ctx.font = "bold 9px 'Segoe UI', sans-serif";
  ctx.fillText("BPM", x + 2, height - 8);
  ctx.shadowBlur = 0;
}
