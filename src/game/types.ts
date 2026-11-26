export const ROCK = 0;
export const PAPER = 1;
export const SCISSORS = 2;
export type Kind = typeof ROCK | typeof PAPER | typeof SCISSORS;

export const KINDS: readonly Kind[] = [ROCK, PAPER, SCISSORS];

export const KIND_NAME: Record<Kind, string> = {
  [ROCK]: "Rock",
  [PAPER]: "Paper",
  [SCISSORS]: "Scissors",
};

export const KIND_PLURAL: Record<Kind, string> = {
  [ROCK]: "rocks",
  [PAPER]: "papers",
  [SCISSORS]: "scissors",
};

export const KIND_COLOR: Record<Kind, string> = {
  [ROCK]: "#a3a8b8",
  [PAPER]: "#f4f1e8",
  [SCISSORS]: "#ff8a3d",
};

/** a beats b: paper > rock, scissors > paper, rock > scissors */
export function beats(a: Kind, b: Kind): boolean {
  return (a - b + 3) % 3 === 1;
}

/** the kind that beats k */
export function predatorOf(k: Kind): Kind {
  return ((k + 1) % 3) as Kind;
}

/** the kind that k beats */
export function preyOf(k: Kind): Kind {
  return ((k + 2) % 3) as Kind;
}

export interface Entity {
  id: number;
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** seconds left on the "just converted" flash */
  flash: number;
  /** per-entity wander angle */
  wander: number;
}

export interface Bumper {
  x: number;
  y: number;
  r: number;
  /** seconds left on the hit pulse */
  pulse: number;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface GameSettings {
  counts: Record<Kind, number>;
  /** multiplier on movement speed */
  speed: number;
  bumpers: boolean;
  closingWalls: boolean;
  /** seconds before the walls start closing */
  wallsDelay: number;
  /** how strongly items chase prey / flee predators (0..2) */
  aggression: number;
}

export type GameEventTone = "info" | "lead" | "warn" | "win";

export interface GameEvent {
  t: number;
  text: string;
  tone: GameEventTone;
  kind?: Kind;
}

export interface Snapshot {
  t: number;
  counts: [number, number, number];
}
