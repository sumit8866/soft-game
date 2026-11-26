import { Game, RADIUS, WORLD_H, WORLD_W } from "./engine";
import { KIND_COLOR, Kind, PAPER, ROCK, SCISSORS } from "./types";

type Sprites = Record<Kind, HTMLCanvasElement>;

const SPRITE_PX = 32; // sprite canvas size in CSS px at 1x
let cached: { scale: number; sprites: Sprites } | null = null;

function getSprites(scale: number): Sprites {
  if (cached && cached.scale === scale) return cached.sprites;
  const make = (draw: (c: CanvasRenderingContext2D) => void) => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = Math.ceil(SPRITE_PX * scale);
    const c = cv.getContext("2d")!;
    c.scale(scale, scale);
    c.translate(SPRITE_PX / 2, SPRITE_PX / 2);
    // sprites are drawn for a radius of 10 then scaled to RADIUS
    const k = RADIUS / 10;
    c.scale(k * 1.15, k * 1.15);
    draw(c);
    return cv;
  };
  const sprites: Sprites = {
    [ROCK]: make(drawRock),
    [PAPER]: make(drawPaper),
    [SCISSORS]: make(drawScissors),
  };
  cached = { scale, sprites };
  return sprites;
}

function drawRock(c: CanvasRenderingContext2D) {
  c.beginPath();
  // slightly lumpy pebble
  const pts = 9;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const r = 10 * (0.9 + 0.1 * Math.sin(i * 2.7));
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.closePath();
  const g = c.createRadialGradient(-3, -4, 1, 0, 0, 11);
  g.addColorStop(0, "#e3e6ee");
  g.addColorStop(0.55, "#9298a8");
  g.addColorStop(1, "#4b5060");
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = "rgba(0,0,0,0.45)";
  c.lineWidth = 1;
  c.stroke();
  c.fillStyle = "rgba(40,44,56,0.5)";
  for (const [x, y, r] of [
    [3, 2, 1.4],
    [-2, 4, 1],
    [4, -3, 0.9],
  ]) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
}

function drawPaper(c: CanvasRenderingContext2D) {
  const s = 9;
  const fold = 4;
  c.beginPath();
  c.moveTo(-s, -s);
  c.lineTo(s - fold, -s);
  c.lineTo(s, -s + fold);
  c.lineTo(s, s);
  c.lineTo(-s, s);
  c.closePath();
  c.fillStyle = "#fbfaf5";
  c.shadowColor = "rgba(0,0,0,0.35)";
  c.shadowBlur = 3;
  c.shadowOffsetY = 1;
  c.fill();
  c.shadowColor = "transparent";
  c.strokeStyle = "#b9b4a6";
  c.lineWidth = 0.8;
  c.stroke();
  // folded corner
  c.beginPath();
  c.moveTo(s - fold, -s);
  c.lineTo(s - fold, -s + fold);
  c.lineTo(s, -s + fold);
  c.fillStyle = "#d9d4c5";
  c.fill();
  // ruled lines
  c.strokeStyle = "#8fb0d9";
  c.lineWidth = 0.9;
  for (let y = -3; y <= 5; y += 4) {
    c.beginPath();
    c.moveTo(-6, y);
    c.lineTo(6, y);
    c.stroke();
  }
}

function drawScissors(c: CanvasRenderingContext2D) {
  // pointing right (+x); rotated at draw time to face its direction of travel
  c.lineCap = "round";
  // blades
  c.strokeStyle = "#e6e9f0";
  c.lineWidth = 2.6;
  c.beginPath();
  c.moveTo(-2, 3);
  c.lineTo(10, -3.5);
  c.moveTo(-2, -3);
  c.lineTo(10, 3.5);
  c.stroke();
  c.strokeStyle = "#7d8494";
  c.lineWidth = 0.8;
  c.stroke();
  // handles
  c.strokeStyle = KIND_COLOR[SCISSORS];
  c.lineWidth = 2.6;
  for (const y of [-4.2, 4.2]) {
    c.beginPath();
    c.ellipse(-6, y, 3.6, 2.9, 0, 0, Math.PI * 2);
    c.stroke();
  }
  // pivot
  c.fillStyle = "#2b2f3a";
  c.beginPath();
  c.arc(1.5, 0, 1.3, 0, Math.PI * 2);
  c.fill();
}

export function render(ctx: CanvasRenderingContext2D, game: Game, scale: number, now: number) {
  const sprites = getSprites(scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  // floor
  ctx.fillStyle = "#0e1424";
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  ctx.fillStyle = "rgba(120,150,255,0.10)";
  for (let x = 20; x < WORLD_W; x += 40) {
    for (let y = 20; y < WORLD_H; y += 40) {
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  const b = game.bounds;
  const closing = game.wallsClosing();

  // zone outside the walls
  if (closing) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.rect(b.left, b.top, b.right - b.left, b.bottom - b.top);
    ctx.clip("evenodd");
    ctx.fillStyle = "rgba(6,8,16,0.85)";
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.strokeStyle = "rgba(255,70,110,0.12)";
    ctx.lineWidth = 8;
    const off = (now / 40) % 28;
    for (let i = -WORLD_H; i < WORLD_W + WORLD_H; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i + off, 0);
      ctx.lineTo(i + off - WORLD_H, WORLD_H);
      ctx.stroke();
    }
    ctx.restore();
  }

  // bumpers
  for (const bp of game.bumpers) {
    const p = Math.max(0, bp.pulse) / 0.25;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.r + p * 5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(110,140,255,${0.12 + p * 0.25})`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(150,175,255,${0.55 + p * 0.45})`;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, bp.r * 0.45, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(150,175,255,0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // walls
  ctx.save();
  ctx.shadowBlur = 14;
  ctx.shadowColor = closing ? "#ff4d74" : "#6f8cff";
  ctx.strokeStyle = closing ? "#ff5c80" : "#7f9bff";
  ctx.lineWidth = 3;
  ctx.strokeRect(b.left + 1.5, b.top + 1.5, b.right - b.left - 3, b.bottom - b.top - 3);
  ctx.restore();

  // entities
  const half = SPRITE_PX / 2;
  for (const e of game.entities) {
    if (e.flash > 0) {
      const t = e.flash / 0.35;
      ctx.beginPath();
      ctx.arc(e.x, e.y, RADIUS + (1 - t) * 10, 0, Math.PI * 2);
      ctx.strokeStyle = hexA(KIND_COLOR[e.kind], t * 0.9);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const sprite = sprites[e.kind];
    ctx.save();
    ctx.translate(e.x, e.y);
    if (e.kind === SCISSORS) ctx.rotate(Math.atan2(e.vy, e.vx));
    else if (e.kind === PAPER) ctx.rotate(((e.id % 7) - 3) * 0.12);
    ctx.drawImage(sprite, -half, -half, SPRITE_PX, SPRITE_PX);
    ctx.restore();
  }
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** draw one kind's icon into a small canvas (used by the UI) */
export function drawIcon(canvas: HTMLCanvasElement, kind: Kind, size: number) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.height = Math.round(size * dpr);
  const c = canvas.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.translate(size / 2, size / 2);
  const k = size / 24;
  c.scale(k, k);
  if (kind === ROCK) drawRock(c);
  else if (kind === PAPER) drawPaper(c);
  else {
    c.rotate(-Math.PI / 4);
    drawScissors(c);
  }
}
