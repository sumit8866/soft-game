/**
 * Territory war: each side's balls roam freely through their own colour and
 * bounce off enemy tiles, flipping every tile they hit. Power-up boxes give
 * temporary abilities.
 */

export type Team = 0 | 1;
export const LATTE: Team = 0;
export const ROAST: Team = 1;
export const TEAM_NAME: Record<Team, string> = { 0: "Latte", 1: "Roast" };

export type AbilityId =
  | "nitro"
  | "triple"
  | "wreck"
  | "bomb"
  | "wormhole"
  | "shield"
  | "freeze"
  | "mega"
  | "cross";

export interface AbilityInfo {
  id: AbilityId;
  name: string;
  desc: string;
}

export const ABILITIES: AbilityInfo[] = [
  { id: "nitro", name: "Nitro", desc: "Ball moves 1.8× faster for 6s" },
  { id: "triple", name: "Triple Shot", desc: "Splits into 3 balls (max 12 per side)" },
  { id: "wreck", name: "Wrecking Ball", desc: "Plows straight through enemy tiles for 3s" },
  { id: "bomb", name: "Coffee Bomb", desc: "Blasts a circle of enemy tiles" },
  { id: "wormhole", name: "Wormhole", desc: "Teleports to the enemy front line" },
  { id: "shield", name: "Shield", desc: "Your tiles can't be captured for 6s" },
  { id: "freeze", name: "Freeze", desc: "Enemy balls slow to 40% for 5s" },
  { id: "mega", name: "Mega Bean", desc: "Ball doubles in size for 7s" },
  { id: "cross", name: "Cross Strike", desc: "Captures a + of tiles through the ball" },
];

export const ABILITY_BY_ID = Object.fromEntries(ABILITIES.map((a) => [a.id, a])) as Record<
  AbilityId,
  AbilityInfo
>;

export interface TerritorySettings {
  balls: [number, number];
  /** fraction of the board latte starts with (0..1) */
  split: number;
  speed: number;
  cols: number;
  /** seconds between power-up spawns, 0 = off */
  powerInterval: number;
  abilities: AbilityId[];
  /** share needed to win (0.5..1) */
  winShare: number;
  /** seconds, 0 = no limit */
  timeLimit: number;
}

export interface Ball {
  id: number;
  team: Team;
  x: number;
  y: number;
  vx: number;
  vy: number;
  nitro: number;
  wreck: number;
  mega: number;
  /** seconds to live for temporary (split) balls, Infinity otherwise */
  life: number;
  trail: { x: number; y: number }[];
}

export interface PowerUp {
  id: number;
  ability: AbilityId;
  cx: number;
  cy: number;
  ttl: number;
}

export interface Banner {
  id: number;
  t: number;
  team: Team;
  text: string;
}

export type Phase = "ready" | "running" | "finished";

export type SfxEvent =
  | { type: "bounce"; team: Team }
  | { type: "ability"; id: AbilityId; team: Team }
  | { type: "spawn" }
  | { type: "win"; team: Team };

const BASE_SPEED = 9; // cells / second
const RADIUS = 0.42; // in cells
const MAX_BALLS = 12;

export class TerritoryGame {
  settings: TerritorySettings;
  cols = 0;
  rows = 0;
  cells = new Uint8Array(0);
  flash = new Float32Array(0);
  balls: Ball[] = [];
  powerUps: PowerUp[] = [];
  banners: Banner[] = [];
  phase: Phase = "ready";
  time = 0;
  winner: Team | null = null;
  winReason = "";
  counts: [number, number] = [0, 0];
  shield: [number, number] = [0, 0];
  frozen: [number, number] = [0, 0];
  abilityUses: [number, number] = [0, 0];
  history: { t: number; share: number }[] = [];
  /** sound events since the UI last drained them */
  sfx: SfxEvent[] = [];

  private nextId = 1;
  private spawnTimer = 0;
  private historyTimer = 0;

  constructor(settings: TerritorySettings) {
    this.settings = settings;
    this.reset(settings);
  }

  reset(s: TerritorySettings) {
    this.settings = s;
    this.cols = s.cols;
    this.rows = Math.round(s.cols * 0.62);
    const n = this.cols * this.rows;
    this.cells = new Uint8Array(n);
    this.flash = new Float32Array(n);
    const splitCol = Math.round(this.cols * s.split);
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        this.cells[y * this.cols + x] = x < splitCol ? LATTE : ROAST;
      }
    }
    this.counts = [splitCol * this.rows, (this.cols - splitCol) * this.rows];
    this.balls = [];
    this.powerUps = [];
    this.banners = [];
    this.phase = "ready";
    this.time = 0;
    this.winner = null;
    this.winReason = "";
    this.shield = [0, 0];
    this.frozen = [0, 0];
    this.abilityUses = [0, 0];
    this.spawnTimer = s.powerInterval * 0.6;
    this.historyTimer = 0;
    this.history = [{ t: 0, share: this.share(LATTE) }];
    this.sfx = [];

    for (const team of [LATTE, ROAST] as Team[]) {
      for (let i = 0; i < s.balls[team]; i++) {
        const spot = this.randomCellOf(team, 1);
        if (!spot) continue;
        this.addBall(team, spot.x + 0.5, spot.y + 0.5, randomAngle(), Infinity);
      }
    }
  }

  start() {
    if (this.phase !== "ready") return;
    this.phase = "running";
  }

  share(team: Team) {
    const total = this.counts[0] + this.counts[1];
    return total ? this.counts[team] / total : 0.5;
  }

  step(dt: number) {
    if (this.phase !== "running") return;
    this.time += dt;

    for (const t of [0, 1] as Team[]) {
      this.shield[t] = Math.max(0, this.shield[t] - dt);
      this.frozen[t] = Math.max(0, this.frozen[t] - dt);
    }
    for (let i = 0; i < this.flash.length; i++) if (this.flash[i] > 0) this.flash[i] -= dt;

    // move balls in small substeps so they never skip a tile
    const maxSpeed = BASE_SPEED * this.settings.speed * 2;
    const subs = Math.max(1, Math.ceil((maxSpeed * dt) / 0.2));
    const h = dt / subs;
    for (let i = 0; i < subs; i++) {
      for (const b of this.balls) this.moveBall(b, h);
    }

    for (const b of this.balls) {
      b.nitro = Math.max(0, b.nitro - dt);
      b.wreck = Math.max(0, b.wreck - dt);
      b.mega = Math.max(0, b.mega - dt);
      b.life -= dt;
      if (b.nitro > 0 || b.wreck > 0) {
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 14) b.trail.shift();
      } else if (b.trail.length) b.trail.shift();
    }
    this.balls = this.balls.filter((b) => b.life > 0);

    this.updatePowerUps(dt);

    this.historyTimer += dt;
    if (this.historyTimer > 0.5) {
      this.historyTimer = 0;
      this.history.push({ t: this.time, share: this.share(LATTE) });
    }
    this.banners = this.banners.filter((bn) => this.time - bn.t < 3.2);

    this.checkWin();
  }

  private speedOf(b: Ball) {
    let s = BASE_SPEED * this.settings.speed;
    if (b.nitro > 0) s *= 1.8;
    if (this.frozen[b.team] > 0) s *= 0.4;
    return s;
  }

  private radiusOf(b: Ball) {
    return b.mega > 0 ? RADIUS * 2.1 : RADIUS;
  }

  private moveBall(b: Ball, dt: number) {
    // keep a constant speed
    const sp = this.speedOf(b);
    const cur = Math.hypot(b.vx, b.vy) || 1;
    b.vx = (b.vx / cur) * sp;
    b.vy = (b.vy / cur) * sp;

    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const r = this.radiusOf(b);

    // walls
    if (b.x < r) {
      b.x = r;
      b.vx = Math.abs(b.vx);
    } else if (b.x > this.cols - r) {
      b.x = this.cols - r;
      b.vx = -Math.abs(b.vx);
    }
    if (b.y < r) {
      b.y = r;
      b.vy = Math.abs(b.vy);
    } else if (b.y > this.rows - r) {
      b.y = this.rows - r;
      b.vy = -Math.abs(b.vy);
    }

    // tiles: probe points around the rim
    let flipX = false;
    let flipY = false;
    const enemy = (1 - b.team) as Team;
    const probes = b.mega > 0 ? 16 : 8;
    for (let k = 0; k < probes; k++) {
      const a = (k / probes) * Math.PI * 2;
      const px = b.x + Math.cos(a) * r;
      const py = b.y + Math.sin(a) * r;
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) continue;
      const idx = cy * this.cols + cx;
      if (this.cells[idx] === b.team) continue;
      const shielded = this.shield[enemy] > 0;
      if (!shielded) this.capture(idx, b.team);
      this.emitSfx({ type: "bounce", team: b.team });
      if (b.wreck > 0 && !shielded) continue; // plow through
      // bounce away from the side that was hit
      if (Math.abs(Math.cos(a)) > Math.abs(Math.sin(a))) {
        if (!flipX) b.vx = -Math.sign(Math.cos(a)) * Math.abs(b.vx);
        flipX = true;
      } else {
        if (!flipY) b.vy = -Math.sign(Math.sin(a)) * Math.abs(b.vy);
        flipY = true;
      }
    }
    if (flipX || flipY) nudge(b);

    // pick up power-ups
    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const p = this.powerUps[i];
      if (Math.abs(b.x - (p.cx + 0.5)) < r + 0.5 && Math.abs(b.y - (p.cy + 0.5)) < r + 0.5) {
        this.powerUps.splice(i, 1);
        this.activate(b, p.ability);
      }
    }
  }

  private emitSfx(e: SfxEvent) {
    if (this.sfx.length < 256) this.sfx.push(e);
  }

  private capture(idx: number, team: Team) {
    if (this.cells[idx] === team) return;
    this.counts[this.cells[idx] as Team]--;
    this.counts[team]++;
    this.cells[idx] = team;
    this.flash[idx] = 0.4;
  }

  private captureCircle(cx: number, cy: number, radius: number, team: Team) {
    const enemy = (1 - team) as Team;
    if (this.shield[enemy] > 0) return;
    for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
      for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
        if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) continue;
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= radius * radius) this.capture(y * this.cols + x, team);
      }
    }
  }

  private activate(b: Ball, ability: AbilityId) {
    const team = b.team;
    const enemy = (1 - team) as Team;
    this.abilityUses[team]++;
    this.emitSfx({ type: "ability", id: ability, team });
    let text = ABILITY_BY_ID[ability].name;
    switch (ability) {
      case "nitro":
        b.nitro = 6;
        break;
      case "triple": {
        const ang = Math.atan2(b.vy, b.vx);
        const have = this.balls.filter((o) => o.team === team).length;
        if (have < MAX_BALLS) this.addBall(team, b.x, b.y, ang + 0.5, Infinity);
        if (have + 1 < MAX_BALLS) this.addBall(team, b.x, b.y, ang - 0.5, Infinity);
        break;
      }
      case "wreck":
        b.wreck = 3;
        break;
      case "bomb":
        this.captureCircle(b.x, b.y, 3.6, team);
        break;
      case "wormhole": {
        // jump to an own tile that borders the enemy
        const spot = this.frontCell(team);
        if (spot) {
          b.x = spot.x + 0.5;
          b.y = spot.y + 0.5;
          b.trail = [];
        }
        break;
      }
      case "shield":
        this.shield[team] = 6;
        text += " · 6s";
        break;
      case "freeze":
        this.frozen[enemy] = 5;
        text += ` · ${TEAM_NAME[enemy]} slowed`;
        break;
      case "mega":
        b.mega = 7;
        break;
      case "cross": {
        if (this.shield[enemy] > 0) break;
        const bx = Math.floor(b.x);
        const by = Math.floor(b.y);
        for (let d = -7; d <= 7; d++) {
          if (bx + d >= 0 && bx + d < this.cols) this.capture(by * this.cols + bx + d, team);
          if (by + d >= 0 && by + d < this.rows) this.capture((by + d) * this.cols + bx, team);
        }
        break;
      }
    }
    this.banners.push({ id: this.nextId++, t: this.time, team, text: text.toUpperCase() });
    if (this.banners.length > 4) this.banners.shift();
  }

  private updatePowerUps(dt: number) {
    for (const p of this.powerUps) p.ttl -= dt;
    this.powerUps = this.powerUps.filter((p) => p.ttl > 0);
    const s = this.settings;
    if (s.powerInterval <= 0 || s.abilities.length === 0) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = s.powerInterval * (0.7 + Math.random() * 0.6);
    if (this.powerUps.length >= 6) return;
    for (let tries = 0; tries < 20; tries++) {
      const cx = Math.floor(Math.random() * this.cols);
      const cy = Math.floor(Math.random() * this.rows);
      if (this.powerUps.some((p) => p.cx === cx && p.cy === cy)) continue;
      if (this.balls.some((b) => Math.hypot(b.x - cx - 0.5, b.y - cy - 0.5) < 2)) continue;
      const ability = s.abilities[Math.floor(Math.random() * s.abilities.length)];
      this.powerUps.push({ id: this.nextId++, ability, cx, cy, ttl: 16 });
      this.emitSfx({ type: "spawn" });
      break;
    }
  }

  private checkWin() {
    const s = this.settings;
    for (const t of [0, 1] as Team[]) {
      if (this.share(t) >= s.winShare) {
        this.finish(t, "dominates");
        return;
      }
    }
    if (s.timeLimit > 0 && this.time >= s.timeLimit) {
      const t: Team = this.counts[0] >= this.counts[1] ? LATTE : ROAST;
      this.finish(t, "wins on time");
    }
  }

  private finish(team: Team, reason: string) {
    this.phase = "finished";
    this.winner = team;
    this.winReason = reason;
    this.emitSfx({ type: "win", team });
    this.history.push({ t: this.time, share: this.share(LATTE) });
  }

  private addBall(team: Team, x: number, y: number, angle: number, life: number) {
    const sp = BASE_SPEED * this.settings.speed;
    const b: Ball = {
      id: this.nextId++,
      team,
      x,
      y,
      vx: Math.cos(angle) * sp,
      vy: Math.sin(angle) * sp,
      nitro: 0,
      wreck: 0,
      mega: 0,
      life,
      trail: [],
    };
    nudge(b);
    this.balls.push(b);
  }

  /** random cell of a team, at least `margin` cells from the board edge and enemy tiles */
  private randomCellOf(team: Team, margin: number) {
    for (let tries = 0; tries < 400; tries++) {
      const x = margin + Math.floor(Math.random() * (this.cols - margin * 2));
      const y = margin + Math.floor(Math.random() * (this.rows - margin * 2));
      let ok = true;
      for (let dy = -1; dy <= 1 && ok; dy++)
        for (let dx = -1; dx <= 1 && ok; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < this.cols && yy < this.rows && this.cells[yy * this.cols + xx] !== team)
            ok = false;
        }
      if (ok) return { x, y };
    }
    // fall back to any tile of this team
    for (let i = 0; i < this.cells.length; i++)
      if (this.cells[i] === team) return { x: i % this.cols, y: Math.floor(i / this.cols) };
    return null;
  }

  private frontCell(team: Team) {
    const options: { x: number; y: number }[] = [];
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (this.cells[y * this.cols + x] !== team) continue;
        const n = [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ];
        if (n.some(([a, c]) => a >= 0 && c >= 0 && a < this.cols && c < this.rows && this.cells[c * this.cols + a] !== team))
          options.push({ x, y });
      }
    }
    return options.length ? options[Math.floor(Math.random() * options.length)] : null;
  }
}

function randomAngle() {
  // avoid near-horizontal / near-vertical launches
  const q = Math.floor(Math.random() * 4);
  return q * (Math.PI / 2) + Math.PI / 8 + Math.random() * (Math.PI / 4);
}

/** small random turn so balls don't lock into a loop, and never travel near-axis-aligned */
function nudge(b: Ball) {
  const sp = Math.hypot(b.vx, b.vy);
  let a = Math.atan2(b.vy, b.vx) + (Math.random() - 0.5) * 0.12;
  const minOff = 0.22;
  const quarter = Math.PI / 2;
  const off = ((a % quarter) + quarter) % quarter;
  if (off < minOff) a += minOff - off;
  else if (off > quarter - minOff) a -= off - (quarter - minOff);
  b.vx = Math.cos(a) * sp;
  b.vy = Math.sin(a) * sp;
}
