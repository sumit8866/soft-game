import {
  beats,
  Bounds,
  Bumper,
  Entity,
  GameEvent,
  GameEventTone,
  GameSettings,
  KIND_NAME,
  KIND_PLURAL,
  KINDS,
  Kind,
  predatorOf,
  preyOf,
  Snapshot,
} from "./types";

export const WORLD_W = 1000;
export const WORLD_H = 640;
export const RADIUS = 9;

const SIGHT = 170;
const BASE_SPEED = 72;
const MIN_WALL_FRACTION = 0.38;
const WALL_CLOSE_SECONDS = 28;
const CELL = 40;

export type Phase = "ready" | "running" | "finished";

export type RpsSfx =
  | { type: "convert"; kind: Kind }
  | { type: "bumper" }
  | { type: "walls" }
  | { type: "eliminated" }
  | { type: "win" };

export class Game {
  entities: Entity[] = [];
  bumpers: Bumper[] = [];
  bounds: Bounds = { left: 0, top: 0, right: WORLD_W, bottom: WORLD_H };
  settings: GameSettings;
  phase: Phase = "ready";
  time = 0;
  winner: Kind | null = null;
  events: GameEvent[] = [];
  history: Snapshot[] = [];
  counts: [number, number, number] = [0, 0, 0];
  /** sound events since the UI last drained them */
  sfx: RpsSfx[] = [];

  private nextId = 1;
  private leader: Kind | null = null;
  private lowWater: [number, number, number] = [Infinity, Infinity, Infinity];
  private lastCounts: [number, number, number] = [0, 0, 0];
  private wallsAnnounced = false;
  private historyTimer = 0;
  private grid = new Map<number, Entity[]>();

  constructor(settings: GameSettings) {
    this.settings = settings;
    this.reset(settings);
  }

  reset(settings: GameSettings) {
    this.settings = settings;
    this.entities = [];
    this.events = [];
    this.sfx = [];
    this.history = [];
    this.time = 0;
    this.phase = "ready";
    this.winner = null;
    this.leader = null;
    this.wallsAnnounced = false;
    this.historyTimer = 0;
    this.bounds = { left: 0, top: 0, right: WORLD_W, bottom: WORLD_H };
    this.bumpers = settings.bumpers ? makeBumpers() : [];

    // each team starts in its own camp, a lone fighter (<= 3) is dropped in the open
    const camps: Record<Kind, { x: number; y: number }> = {
      0: { x: WORLD_W * 0.2, y: WORLD_H * 0.5 },
      1: { x: WORLD_W * 0.72, y: WORLD_H * 0.25 },
      2: { x: WORLD_W * 0.72, y: WORLD_H * 0.75 },
    };
    for (const k of KINDS) {
      const n = settings.counts[k];
      const lone = n <= 3;
      const spread = Math.min(170, 30 + Math.sqrt(n) * 14);
      for (let i = 0; i < n; i++) {
        let x = 0;
        let y = 0;
        for (let tries = 0; tries < 40; tries++) {
          if (lone) {
            x = WORLD_W * (0.35 + Math.random() * 0.3);
            y = WORLD_H * (0.3 + Math.random() * 0.4);
          } else {
            const a = Math.random() * Math.PI * 2;
            const d = Math.sqrt(Math.random()) * spread;
            x = camps[k].x + Math.cos(a) * d;
            y = camps[k].y + Math.sin(a) * d * 0.8;
          }
          x = clamp(x, RADIUS + 2, WORLD_W - RADIUS - 2);
          y = clamp(y, RADIUS + 2, WORLD_H - RADIUS - 2);
          if (!this.bumpers.some((b) => dist2(b.x, b.y, x, y) < (b.r + RADIUS + 4) ** 2)) break;
        }
        const a = Math.random() * Math.PI * 2;
        this.entities.push({
          id: this.nextId++,
          kind: k,
          x,
          y,
          vx: Math.cos(a) * 20,
          vy: Math.sin(a) * 20,
          flash: 0,
          wander: Math.random() * Math.PI * 2,
        });
      }
    }
    this.recount();
    this.lastCounts = [...this.counts];
    this.lowWater = [...this.counts];
    this.history.push({ t: 0, counts: [...this.counts] });
    this.leader = this.currentLeader();
  }

  start() {
    if (this.phase !== "ready") return;
    this.phase = "running";
    const [r, p, s] = this.counts;
    this.emit(`Fight! ${r} rock${r === 1 ? "" : "s"} vs ${p} paper vs ${s} scissors`, "info");
    this.checkWinner();
  }

  /** seconds until walls start closing, or null if they won't / already are */
  wallCountdown(): number | null {
    if (!this.settings.closingWalls) return null;
    const left = this.settings.wallsDelay - this.time;
    return left > 0 ? left : null;
  }

  wallsClosing(): boolean {
    return this.settings.closingWalls && this.time >= this.settings.wallsDelay;
  }

  step(dt: number) {
    if (this.phase !== "running") return;
    const sub = 2;
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.substep(h);

    this.historyTimer += dt;
    if (this.historyTimer >= 0.25) {
      this.historyTimer = 0;
      this.history.push({ t: this.time, counts: [...this.counts] });
      if (this.history.length > 2000) this.history.splice(0, this.history.length - 2000);
    }
    this.detectEvents();
    this.checkWinner();
  }

  private substep(dt: number) {
    this.time += dt;
    this.updateWalls(dt);
    this.buildGrid();

    const s = this.settings;
    const maxSpeed = BASE_SPEED * s.speed;
    const chase = 260 * s.aggression * s.speed;
    const flee = 330 * s.aggression * s.speed;

    // centroid of each kind: a long-range target when nothing is in sight
    const cx = [0, 0, 0];
    const cy = [0, 0, 0];
    for (const e of this.entities) {
      cx[e.kind] += e.x;
      cy[e.kind] += e.y;
    }
    for (const k of KINDS) {
      if (this.counts[k] > 0) {
        cx[k] /= this.counts[k];
        cy[k] /= this.counts[k];
      }
    }

    for (const e of this.entities) {
      const prey = preyOf(e.kind);
      const pred = predatorOf(e.kind);
      let preyD = SIGHT * SIGHT;
      let preyE: Entity | null = null;
      let predD = SIGHT * SIGHT;
      let predE: Entity | null = null;

      this.forNear(e.x, e.y, SIGHT, (o) => {
        if (o.kind === prey) {
          const d = dist2(e.x, e.y, o.x, o.y);
          if (d < preyD) {
            preyD = d;
            preyE = o;
          }
        } else if (o.kind === pred) {
          const d = dist2(e.x, e.y, o.x, o.y);
          if (d < predD) {
            predD = d;
            predE = o;
          }
        }
      });

      let ax = 0;
      let ay = 0;
      const pe = preyE as Entity | null;
      const pr = predE as Entity | null;
      if (pe) {
        const d = Math.sqrt(preyD) || 1;
        ax += ((pe.x - e.x) / d) * chase;
        ay += ((pe.y - e.y) / d) * chase;
      } else if (this.counts[prey] > 0) {
        const dx = cx[prey] - e.x;
        const dy = cy[prey] - e.y;
        const d = Math.hypot(dx, dy) || 1;
        ax += (dx / d) * chase * 0.35;
        ay += (dy / d) * chase * 0.35;
      }
      if (pr) {
        const d = Math.sqrt(predD) || 1;
        const urgency = 1 - d / SIGHT;
        ax -= ((pr.x - e.x) / d) * flee * (0.4 + urgency);
        ay -= ((pr.y - e.y) / d) * flee * (0.4 + urgency);
      }

      // wander
      e.wander += (Math.random() - 0.5) * 4 * dt;
      ax += Math.cos(e.wander) * 60;
      ay += Math.sin(e.wander) * 60;

      // keep away from walls a little
      const b = this.bounds;
      const margin = 30;
      if (e.x - b.left < margin) ax += 200;
      if (b.right - e.x < margin) ax -= 200;
      if (e.y - b.top < margin) ay += 200;
      if (b.bottom - e.y < margin) ay -= 200;

      e.vx += ax * dt;
      e.vy += ay * dt;
      const sp = Math.hypot(e.vx, e.vy);
      if (sp > maxSpeed) {
        e.vx = (e.vx / sp) * maxSpeed;
        e.vy = (e.vy / sp) * maxSpeed;
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.flash > 0) e.flash -= dt;
    }

    this.collide();
    this.bumperCollide(dt);
    this.wallCollide();
  }

  private collide() {
    this.buildGrid();
    const minD = RADIUS * 2;
    const minD2 = minD * minD;
    for (const e of this.entities) {
      this.forNear(e.x, e.y, minD, (o) => {
        if (o.id <= e.id) return;
        const dx = o.x - e.x;
        const dy = o.y - e.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD2 || d2 === 0) return;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const overlap = (minD - d) / 2;
        e.x -= nx * overlap;
        e.y -= ny * overlap;
        o.x += nx * overlap;
        o.y += ny * overlap;

        // swap normal velocity (equal-mass bounce)
        const rel = (o.vx - e.vx) * nx + (o.vy - e.vy) * ny;
        if (rel < 0) {
          e.vx += rel * nx;
          e.vy += rel * ny;
          o.vx -= rel * nx;
          o.vy -= rel * ny;
        }

        if (e.kind !== o.kind) {
          if (beats(e.kind, o.kind)) this.convert(o, e.kind);
          else this.convert(e, o.kind);
        }
      });
    }
  }

  private convert(target: Entity, to: Kind) {
    this.counts[target.kind]--;
    this.counts[to]++;
    target.kind = to;
    target.flash = 0.35;
    this.emitSfx({ type: "convert", kind: to });
  }

  private emitSfx(e: RpsSfx) {
    if (this.sfx.length < 256) this.sfx.push(e);
  }

  private bumperCollide(dt: number) {
    for (const b of this.bumpers) {
      if (b.pulse > 0) b.pulse -= dt;
      for (const e of this.entities) {
        const dx = e.x - b.x;
        const dy = e.y - b.y;
        const minD = b.r + RADIUS;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2) || 1;
        const nx = dx / d;
        const ny = dy / d;
        e.x = b.x + nx * minD;
        e.y = b.y + ny * minD;
        const vn = e.vx * nx + e.vy * ny;
        if (vn < 0) {
          // bouncy bumper: reflect and add a kick
          e.vx -= 2 * vn * nx;
          e.vy -= 2 * vn * ny;
          e.vx += nx * 40;
          e.vy += ny * 40;
          b.pulse = 0.25;
          this.emitSfx({ type: "bumper" });
        }
      }
    }
  }

  private wallCollide() {
    const b = this.bounds;
    for (const e of this.entities) {
      if (e.x < b.left + RADIUS) {
        e.x = b.left + RADIUS;
        e.vx = Math.abs(e.vx);
      } else if (e.x > b.right - RADIUS) {
        e.x = b.right - RADIUS;
        e.vx = -Math.abs(e.vx);
      }
      if (e.y < b.top + RADIUS) {
        e.y = b.top + RADIUS;
        e.vy = Math.abs(e.vy);
      } else if (e.y > b.bottom - RADIUS) {
        e.y = b.bottom - RADIUS;
        e.vy = -Math.abs(e.vy);
      }
    }
  }

  private updateWalls(dt: number) {
    if (!this.wallsClosing()) return;
    const minW = WORLD_W * MIN_WALL_FRACTION;
    const minH = WORLD_H * MIN_WALL_FRACTION;
    const rateX = (WORLD_W - minW) / 2 / WALL_CLOSE_SECONDS;
    const rateY = (WORLD_H - minH) / 2 / WALL_CLOSE_SECONDS;
    const b = this.bounds;
    if (b.right - b.left > minW) {
      b.left += rateX * dt;
      b.right -= rateX * dt;
    }
    if (b.bottom - b.top > minH) {
      b.top += rateY * dt;
      b.bottom -= rateY * dt;
    }
  }

  private buildGrid() {
    this.grid.clear();
    for (const e of this.entities) {
      const key = cellKey(Math.floor(e.x / CELL), Math.floor(e.y / CELL));
      const list = this.grid.get(key);
      if (list) list.push(e);
      else this.grid.set(key, [e]);
    }
  }

  private forNear(x: number, y: number, r: number, fn: (e: Entity) => void) {
    const x0 = Math.floor((x - r) / CELL);
    const x1 = Math.floor((x + r) / CELL);
    const y0 = Math.floor((y - r) / CELL);
    const y1 = Math.floor((y + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.grid.get(cellKey(cx, cy));
        if (list) for (const e of list) fn(e);
      }
    }
  }

  private recount() {
    this.counts = [0, 0, 0];
    for (const e of this.entities) this.counts[e.kind]++;
  }

  private currentLeader(): Kind | null {
    const sorted = [...KINDS].sort((a, b) => this.counts[b] - this.counts[a]);
    return this.counts[sorted[0]] > this.counts[sorted[1]] ? sorted[0] : null;
  }

  private emit(text: string, tone: GameEventTone, kind?: Kind) {
    this.events.push({ t: this.time, text, tone, kind });
    if (this.events.length > 60) this.events.shift();
  }

  private detectEvents() {
    const total = this.entities.length;
    for (const k of KINDS) {
      const now = this.counts[k];
      const before = this.lastCounts[k];
      if (now === before) continue;
      if (now === 0 && before > 0) {
        this.emit(`${KIND_NAME[k]} wiped out!`, "warn", k);
        this.emitSfx({ type: "eliminated" });
      } else if (now > 0 && now <= 3 && now < before) {
        this.emit(`${KIND_NAME[k]}: only ${now} left`, "warn", k);
      }
      this.lowWater[k] = Math.min(this.lowWater[k], now);
    }

    const lead = this.currentLeader();
    if (lead !== null && lead !== this.leader) {
      const others = KINDS.filter((k) => k !== lead);
      const margin = this.counts[lead] - Math.max(...others.map((k) => this.counts[k]));
      if (margin >= 3 || this.leader === null) {
        if (this.lowWater[lead] <= Math.max(2, total * 0.05)) {
          this.emit(`The ${KIND_PLURAL[lead]} strike back!`, "lead", lead);
          this.lowWater[lead] = Infinity;
        } else {
          this.emit(`${KIND_NAME[lead]} takes the lead`, "lead", lead);
        }
        this.leader = lead;
      }
    }

    if (this.wallsClosing() && !this.wallsAnnounced) {
      this.wallsAnnounced = true;
      this.emit("The walls are closing in", "warn");
      this.emitSfx({ type: "walls" });
    }
    this.lastCounts = [...this.counts];
  }

  private checkWinner() {
    const alive = KINDS.filter((k) => this.counts[k] > 0);
    if (alive.length <= 1 && this.phase === "running") {
      this.phase = "finished";
      this.winner = alive[0] ?? null;
      this.history.push({ t: this.time, counts: [...this.counts] });
      if (this.winner !== null) this.emit(`${KIND_NAME[this.winner]} wins!`, "win", this.winner);
      this.emitSfx({ type: "win" });
    }
  }
}

function makeBumpers(): Bumper[] {
  // a diamond of bumpers around the middle, plus two side posts
  const cx = WORLD_W / 2;
  const cy = WORLD_H / 2;
  const pts: [number, number, number][] = [
    [cx, cy, 22],
    [cx - 140, cy, 14],
    [cx + 140, cy, 14],
    [cx, cy - 130, 14],
    [cx, cy + 130, 14],
    [cx - 70, cy - 65, 10],
    [cx + 70, cy - 65, 10],
    [cx - 70, cy + 65, 10],
    [cx + 70, cy + 65, 10],
    [WORLD_W * 0.12, WORLD_H * 0.15, 12],
    [WORLD_W * 0.88, WORLD_H * 0.85, 12],
    [WORLD_W * 0.12, WORLD_H * 0.85, 12],
    [WORLD_W * 0.88, WORLD_H * 0.15, 12],
  ];
  return pts.map(([x, y, r]) => ({ x, y, r, pulse: 0 }));
}

function cellKey(cx: number, cy: number) {
  return (cx + 1000) * 4096 + (cy + 1000);
}

function dist2(ax: number, ay: number, bx: number, by: number) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}
