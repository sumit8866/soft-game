import { AbilityId, TerritoryGame, Team } from "./engine";

export const TEAM_COLORS: Record<Team, { tile: string; flash: string; ball: string; glow: string }> = {
  0: { tile: "#f3e4c4", flash: "#fff8e6", ball: "#2b1709", glow: "rgba(43,23,9,0.5)" },
  1: { tile: "#5b2f15", flash: "#8a4a23", ball: "#f0b955", glow: "rgba(240,185,85,0.6)" },
};

export const POWER_COLOR = "#e5684e";

/** draws an ability glyph centred at 0,0 in a box of size `s` */
export function drawAbilityGlyph(c: CanvasRenderingContext2D, id: AbilityId, s: number, color = "#fff") {
  c.save();
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = Math.max(1.2, s * 0.09);
  c.lineCap = "round";
  c.lineJoin = "round";
  const u = s / 2;
  switch (id) {
    case "nitro":
      for (const off of [-0.3, 0.15]) {
        c.beginPath();
        c.moveTo(u * (off - 0.2), -u * 0.45);
        c.lineTo(u * (off + 0.2), 0);
        c.lineTo(u * (off - 0.2), u * 0.45);
        c.stroke();
      }
      break;
    case "triple":
      for (const [x, y] of [
        [0, -0.32],
        [-0.32, 0.25],
        [0.32, 0.25],
      ]) {
        c.beginPath();
        c.arc(x * u, y * u, u * 0.2, 0, Math.PI * 2);
        c.fill();
      }
      break;
    case "wreck":
      c.beginPath();
      c.arc(u * 0.12, u * 0.15, u * 0.38, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.moveTo(-u * 0.55, -u * 0.6);
      c.lineTo(-u * 0.1, -u * 0.15);
      c.stroke();
      break;
    case "bomb":
      c.beginPath();
      c.arc(-u * 0.08, u * 0.12, u * 0.4, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.moveTo(u * 0.18, -u * 0.2);
      c.quadraticCurveTo(u * 0.35, -u * 0.55, u * 0.55, -u * 0.5);
      c.stroke();
      break;
    case "wormhole":
      c.beginPath();
      for (let i = 0; i < 40; i++) {
        const a = i * 0.42;
        const r = (i / 40) * u * 0.62;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
      break;
    case "shield":
      c.beginPath();
      c.moveTo(0, -u * 0.6);
      c.lineTo(u * 0.5, -u * 0.38);
      c.quadraticCurveTo(u * 0.48, u * 0.35, 0, u * 0.62);
      c.quadraticCurveTo(-u * 0.48, u * 0.35, -u * 0.5, -u * 0.38);
      c.closePath();
      c.stroke();
      break;
    case "freeze":
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        c.beginPath();
        c.moveTo(Math.cos(a) * u * 0.6, Math.sin(a) * u * 0.6);
        c.lineTo(-Math.cos(a) * u * 0.6, -Math.sin(a) * u * 0.6);
        c.stroke();
      }
      break;
    case "mega":
      c.beginPath();
      c.arc(0, 0, u * 0.55, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.arc(0, 0, u * 0.2, 0, Math.PI * 2);
      c.fill();
      break;
    case "cross":
      c.beginPath();
      c.moveTo(0, -u * 0.6);
      c.lineTo(0, u * 0.6);
      c.moveTo(-u * 0.6, 0);
      c.lineTo(u * 0.6, 0);
      c.stroke();
      break;
  }
  c.restore();
}

export function renderTerritory(
  ctx: CanvasRenderingContext2D,
  g: TerritoryGame,
  pxW: number,
  pxH: number,
  now: number,
) {
  const cs = pxW / g.cols;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pxW, pxH);

  // exact pixel edges so neighbouring tiles neither overlap nor leave seams
  const edge = (n: number) => Math.round(n * cs);
  const pulse = 0.5 + 0.5 * Math.sin(now / 120);
  const shieldTint = `rgba(120,190,255,${0.1 + pulse * 0.08})`;
  for (let y = 0; y < g.rows; y++) {
    const y0 = edge(y);
    const h = edge(y + 1) - y0;
    for (let x = 0; x < g.cols; x++) {
      const i = y * g.cols + x;
      const team = g.cells[i] as Team;
      const x0 = edge(x);
      const w = edge(x + 1) - x0;
      ctx.fillStyle = g.flash[i] > 0 ? TEAM_COLORS[team].flash : TEAM_COLORS[team].tile;
      ctx.fillRect(x0, y0, w, h);
      if (g.shield[team] > 0) {
        ctx.fillStyle = shieldTint;
        ctx.fillRect(x0, y0, w, h);
      }
    }
  }

  // power-ups
  for (const p of g.powerUps) {
    const x = p.cx * cs;
    const y = p.cy * cs;
    const blink = p.ttl < 3 && Math.floor(now / 150) % 2 === 0;
    ctx.globalAlpha = blink ? 0.35 : 1;
    ctx.fillStyle = POWER_COLOR;
    roundRect(ctx, x + cs * 0.06, y + cs * 0.06, cs * 0.88, cs * 0.88, cs * 0.18);
    ctx.fill();
    ctx.save();
    ctx.translate(x + cs / 2, y + cs / 2);
    drawAbilityGlyph(ctx, p.ability, cs * 0.62);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // balls
  for (const b of g.balls) {
    const col = TEAM_COLORS[b.team];
    const r = (b.mega > 0 ? 0.42 * 2.1 : 0.42) * cs;
    if (b.trail.length > 1) {
      for (let i = 1; i < b.trail.length; i++) {
        const t = i / b.trail.length;
        ctx.strokeStyle = b.wreck > 0 ? `rgba(229,104,78,${t * 0.7})` : col.glow.replace(/[\d.]+\)$/, `${t * 0.6})`);
        ctx.lineWidth = r * 2 * t;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(b.trail[i - 1].x * cs, b.trail[i - 1].y * cs);
        ctx.lineTo(b.trail[i].x * cs, b.trail[i].y * cs);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.shadowColor = col.glow;
    ctx.shadowBlur = r * 1.2;
    ctx.beginPath();
    ctx.arc(b.x * cs, b.y * cs, r, 0, Math.PI * 2);
    ctx.fillStyle = col.ball;
    ctx.fill();
    ctx.restore();
    if (g.frozen[b.team] > 0) {
      ctx.strokeStyle = "rgba(150,210,255,0.9)";
      ctx.lineWidth = Math.max(1.5, cs * 0.08);
      ctx.beginPath();
      ctx.arc(b.x * cs, b.y * cs, r + cs * 0.12, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
