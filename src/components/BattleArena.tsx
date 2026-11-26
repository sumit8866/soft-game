"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Game, Phase, WORLD_H, WORLD_W } from "@/game/engine";
import { render } from "@/game/render";
import {
  GameEvent,
  GameSettings,
  KIND_COLOR,
  KIND_NAME,
  KINDS,
  Kind,
  PAPER,
  ROCK,
  SCISSORS,
} from "@/game/types";
import { KindIcon } from "./KindIcon";
import { HistoryChart } from "./HistoryChart";
import { SoundControls } from "./SoundControls";
import { sound } from "@/audio/sound";

interface Preset {
  id: string;
  label: string;
  counts: Record<Kind, number>;
}

const PRESETS: Preset[] = [
  { id: "classic", label: "Classic 50·50·50", counts: { 0: 50, 1: 50, 2: 50 } },
  { id: "lone-rock", label: "Lone Rock", counts: { 0: 1, 1: 75, 2: 74 } },
  { id: "lone-paper", label: "Lone Paper", counts: { 0: 74, 1: 1, 2: 75 } },
  { id: "lone-scissors", label: "Lone Scissors", counts: { 0: 75, 1: 74, 2: 1 } },
  { id: "mega", label: "Mega 600", counts: { 0: 200, 1: 200, 2: 200 } },
];

const rand = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

/** a fresh, random matchup: balanced, lone fighter, underdog or landslide */
function randomScenario(): { label: string; counts: Record<Kind, number> } {
  const k = KINDS[rand(0, 2)];
  const others = KINDS.filter((x) => x !== k);
  const counts = { 0: 0, 1: 0, 2: 0 } as Record<Kind, number>;
  const roll = Math.random();
  if (roll < 0.3) {
    counts[k] = 1;
    for (const o of others) counts[o] = rand(40, 110);
    return { label: `Lone ${KIND_NAME[k]}`, counts };
  }
  if (roll < 0.6) {
    counts[k] = rand(3, 15);
    for (const o of others) counts[o] = rand(50, 120);
    return { label: `${KIND_NAME[k]} underdogs`, counts };
  }
  if (roll < 0.8) {
    counts[k] = rand(120, 220);
    for (const o of others) counts[o] = rand(15, 60);
    return { label: `${KIND_NAME[k]} army`, counts };
  }
  for (const x of KINDS) counts[x] = rand(25, 130);
  return { label: "Free for all", counts };
}

const DEFAULT_SETTINGS: GameSettings = {
  counts: { ...PRESETS[1].counts },
  speed: 1,
  bumpers: true,
  closingWalls: true,
  wallsDelay: 15,
  aggression: 1,
};

interface UiState {
  phase: Phase;
  counts: [number, number, number];
  time: number;
  winner: Kind | null;
  wallCountdown: number | null;
  closing: boolean;
  events: GameEvent[];
  version: number;
}

function snapshot(g: Game, version: number): UiState {
  return {
    phase: g.phase,
    counts: [...g.counts],
    time: g.time,
    winner: g.winner,
    wallCountdown: g.wallCountdown(),
    closing: g.wallsClosing(),
    events: [...g.events],
    version,
  };
}

const STATS_KEY = "rps-arena-stats";

export default function BattleArena() {
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [presetId, setPresetId] = useState<string | null>("lone-rock");
  const [paused, setPaused] = useState(false);
  const [pick, setPick] = useState<Kind | null>(null);
  const [round, setRound] = useState(1);
  const [randomLabel, setRandomLabel] = useState<string | null>(null);
  const [autoRandom, setAutoRandom] = useState(true);
  const [stats, setStats] = useState({ called: 0, played: 0 });

  const gameRef = useRef<Game | null>(null);
  if (gameRef.current === null) gameRef.current = new Game(DEFAULT_SETTINGS);
  const [ui, setUi] = useState<UiState>(() => snapshot(gameRef.current!, 0));

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const scaleRef = useRef(1);

  // first round gets a random matchup (done after mount so server and client HTML match)
  useEffect(() => {
    const sc = randomScenario();
    const next = { ...DEFAULT_SETTINGS, counts: sc.counts };
    setPresetId(null);
    setRandomLabel(sc.label);
    setSettings(next);
    gameRef.current!.reset(next);
    setUi(snapshot(gameRef.current!, Math.random()));
  }, []);

  // load prediction stats
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (raw) setStats(JSON.parse(raw));
    } catch {
      /* storage unavailable */
    }
  }, []);

  // keep canvas pixel size matched to its box
  useEffect(() => {
    const wrap = wrapRef.current;
    const cv = canvasRef.current;
    if (!wrap || !cv) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = wrap.clientWidth;
      const h = (w * WORLD_H) / WORLD_W;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      scaleRef.current = (w / WORLD_W) * dpr;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  // background music for this page
  useEffect(() => {
    sound.playMusic("arcade");
    return () => sound.stopMusic();
  }, []);

  // main loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let uiTimer = 0;
    let version = 0;
    let lastWallSecond = -1;
    const loop = (now: number) => {
      const g = gameRef.current!;
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      if (!pausedRef.current) g.step(dt);

      // sounds
      for (const e of g.sfx) {
        if (e.type === "convert") sound.convert(e.kind);
        else if (e.type === "bumper") sound.bumper();
        else if (e.type === "walls") sound.alarm();
        else if (e.type === "eliminated") sound.eliminated();
        else if (e.type === "win") sound.win();
      }
      g.sfx.length = 0;
      if (g.phase === "running") {
        const total = g.entities.length || 1;
        const lead = (Math.max(...g.counts) / total - 1 / 3) / (2 / 3);
        sound.setIntensity(Math.max(lead, g.wallsClosing() ? 0.65 : 0));
        const cd = g.wallCountdown();
        const sec = cd === null ? -1 : Math.ceil(cd);
        if (sec > 0 && sec <= 3 && sec !== lastWallSecond) {
          lastWallSecond = sec;
          sound.tick(true);
        }
      } else {
        sound.setIntensity(0);
        lastWallSecond = -1;
      }
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) render(ctx, g, scaleRef.current, now);
      uiTimer += dt;
      if (uiTimer > 0.1 || g.phase === "finished") {
        uiTimer = 0;
        version++;
        setUi((prev) =>
          prev.phase === "finished" && g.phase === "finished" ? prev : snapshot(g, version),
        );
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // record prediction result once per finished game
  const recordedRef = useRef(false);
  useEffect(() => {
    if (ui.phase !== "finished" || recordedRef.current || pick === null) return;
    recordedRef.current = true;
    setStats((s) => {
      const next = { called: s.called + (ui.winner === pick ? 1 : 0), played: s.played + 1 };
      try {
        localStorage.setItem(STATS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, [ui.phase, ui.winner, pick]);

  const rebuild = useCallback((s: GameSettings) => {
    const g = gameRef.current!;
    g.reset(s);
    recordedRef.current = false;
    setPaused(false);
    setUi(snapshot(g, Math.random()));
  }, []);

  const updateSettings = (patch: Partial<GameSettings>, layoutChange: boolean) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    const g = gameRef.current!;
    if (layoutChange && g.phase === "ready") rebuild(next);
    else g.settings = { ...g.settings, speed: next.speed, aggression: next.aggression };
  };

  const setCount = (k: Kind, v: number) => {
    setPresetId(null);
    setRandomLabel(null);
    updateSettings({ counts: { ...settings.counts, [k]: v } }, true);
  };

  const applyPreset = (p: Preset) => {
    setPresetId(p.id);
    setRandomLabel(null);
    const next = { ...settings, counts: { ...p.counts } };
    setSettings(next);
    rebuild(next);
  };

  const randomize = () => {
    const sc = randomScenario();
    setPresetId(null);
    setRandomLabel(sc.label);
    const next = { ...settings, counts: sc.counts };
    setSettings(next);
    rebuild(next);
  };

  const start = () => {
    sound.unlock();
    sound.start();
    gameRef.current!.start();
    setUi(snapshot(gameRef.current!, Math.random()));
  };

  const reset = () => rebuild(settings);

  const nextRound = () => {
    setRound((r) => r + 1);
    setPick(null);
    if (autoRandom) randomize();
    else reset();
  };

  const total = ui.counts[0] + ui.counts[1] + ui.counts[2] || 1;
  const running = ui.phase === "running";
  const ready = ui.phase === "ready";
  const lastEvent = ui.events[ui.events.length - 1];
  const presetName = PRESETS.find((p) => p.id === presetId)?.label ?? randomLabel ?? "Custom battle";

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icons">
            <KindIcon kind={ROCK} size={26} />
            <KindIcon kind={PAPER} size={26} />
            <KindIcon kind={SCISSORS} size={26} />
          </div>
          <div>
            <h1>RPS Arena</h1>
            <p className="subtitle">
              Round {round} · {presetName}
            </p>
          </div>
        </div>
        <div className="topbar-right">
          <SoundControls />
          <div className="timer">
            <span className="timer-label">Time</span>
            <span className="timer-value">{formatTime(ui.time)}</span>
          </div>
        </div>
      </header>

      <main className="layout">
        <section className="stage">
          <div className="scoreboard">
            {KINDS.map((k) => (
              <div
                key={k}
                className={`team ${ui.counts[k] === 0 && !ready ? "out" : ""} ${ui.winner === k ? "won" : ""}`}
                style={{ "--team": KIND_COLOR[k] } as React.CSSProperties}
              >
                <KindIcon kind={k} size={34} />
                <div className="team-body">
                  <span className="team-name">{KIND_NAME[k]}</span>
                  <span className="team-count">{ui.counts[k]}</span>
                </div>
                <span className="team-share">{Math.round((ui.counts[k] / total) * 100)}%</span>
              </div>
            ))}
          </div>

          <div className="arena-wrap" ref={wrapRef}>
            <canvas ref={canvasRef} className="arena" />

            {ui.wallCountdown !== null && running && (
              <div className="badge">Walls close in {Math.ceil(ui.wallCountdown)}s</div>
            )}
            {ui.closing && running && <div className="badge danger">Walls closing</div>}

            {ready && (
              <div className="overlay soft">
                <div className="overlay-card">
                  <h2>Who wins?</h2>
                  <p>Pick your champion, then start the battle.</p>
                  <div className="pick-row">
                    {KINDS.map((k) => (
                      <button
                        key={k}
                        className={`pick ${pick === k ? "on" : ""}`}
                        style={{ "--team": KIND_COLOR[k] } as React.CSSProperties}
                        onClick={() => setPick(k)}
                      >
                        <KindIcon kind={k} size={40} />
                        <span>{KIND_NAME[k]}</span>
                        <small>{settings.counts[k]}</small>
                      </button>
                    ))}
                  </div>
                  <button className="btn primary big" onClick={start}>
                    Start battle
                  </button>
                </div>
              </div>
            )}

            {paused && running && (
              <div className="overlay soft" onClick={() => setPaused(false)}>
                <div className="overlay-card small">
                  <h2>Paused</h2>
                  <p>Click to resume</p>
                </div>
              </div>
            )}

            {ui.phase === "finished" && (
              <div className="overlay">
                <div
                  className="overlay-card win"
                  style={{ "--team": ui.winner !== null ? KIND_COLOR[ui.winner] : "#fff" } as React.CSSProperties}
                >
                  {ui.winner !== null && <KindIcon kind={ui.winner} size={84} />}
                  <h2>{ui.winner !== null ? `${KIND_NAME[ui.winner]} wins!` : "Draw"}</h2>
                  <p>
                    {total} {ui.winner !== null ? KIND_NAME[ui.winner].toLowerCase() : ""} standing after{" "}
                    {formatTime(ui.time)}
                  </p>
                  {pick !== null && (
                    <p className={`verdict ${pick === ui.winner ? "good" : "bad"}`}>
                      {pick === ui.winner ? "You called it!" : `You picked ${KIND_NAME[pick]}. Better luck next round.`}
                    </p>
                  )}
                  <div className="btn-row">
                    <button className="btn primary big" onClick={nextRound}>
                      Next round
                    </button>
                    <button className="btn big" onClick={reset}>
                      Replay
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="sharebar" aria-label="Population share">
            {KINDS.map((k) => (
              <div
                key={k}
                className="share-seg"
                style={{ width: `${(ui.counts[k] / total) * 100}%`, background: KIND_COLOR[k] }}
              />
            ))}
          </div>

          <div className="ticker">
            {lastEvent ? (
              <span className={`tone-${lastEvent.tone}`}>{lastEvent.text}</span>
            ) : (
              <span className="muted">
                {settings.counts[0]} rock vs {settings.counts[1]} paper vs {settings.counts[2]} scissors. Can the
                underdog survive?
              </span>
            )}
          </div>
        </section>

        <aside className="panel">
          <div className="card">
            <div className="card-head">
              <h3>Controls</h3>
            </div>
            <div className="btn-row">
              {ready && (
                <button className="btn primary" onClick={start}>
                  Start
                </button>
              )}
              {running && (
                <button className="btn" onClick={() => setPaused((p) => !p)}>
                  {paused ? "Resume" : "Pause"}
                </button>
              )}
              <button className="btn" onClick={reset}>
                {ready ? "Reshuffle" : "Restart"}
              </button>
            </div>
            <Slider
              label="Speed"
              value={settings.speed}
              min={0.25}
              max={3}
              step={0.25}
              format={(v) => `${v}×`}
              onChange={(v) => updateSettings({ speed: v }, false)}
            />
            <Slider
              label="Aggression"
              value={settings.aggression}
              min={0}
              max={2}
              step={0.1}
              format={(v) => (v === 0 ? "Off" : v.toFixed(1))}
              onChange={(v) => updateSettings({ aggression: v }, false)}
            />
          </div>

          <div className={`card ${ready ? "" : "locked"}`}>
            <div className="card-head">
              <h3>Battle setup</h3>
              {!ready && <span className="hint">Restart to change</span>}
            </div>
            <div className="chips">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  className={`chip ${presetId === p.id ? "on" : ""}`}
                  disabled={!ready}
                  onClick={() => applyPreset(p)}
                >
                  {p.label}
                </button>
              ))}
              <button className={`chip dice ${randomLabel ? "on" : ""}`} disabled={!ready} onClick={randomize}>
                Random
              </button>
            </div>
            <label className="toggle">
              <input type="checkbox" checked={autoRandom} onChange={(e) => setAutoRandom(e.target.checked)} />
              <span>New random counts every round</span>
            </label>
            {KINDS.map((k) => (
              <Slider
                key={k}
                label={KIND_NAME[k]}
                icon={k}
                value={settings.counts[k]}
                min={0}
                max={300}
                step={1}
                disabled={!ready}
                onChange={(v) => setCount(k, v)}
              />
            ))}
            <label className="toggle">
              <input
                type="checkbox"
                checked={settings.bumpers}
                disabled={!ready}
                onChange={(e) => updateSettings({ bumpers: e.target.checked }, true)}
              />
              <span>Bumpers</span>
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={settings.closingWalls}
                disabled={!ready}
                onChange={(e) => updateSettings({ closingWalls: e.target.checked }, true)}
              />
              <span>Closing walls</span>
            </label>
            {settings.closingWalls && (
              <Slider
                label="Walls close after"
                value={settings.wallsDelay}
                min={0}
                max={60}
                step={5}
                format={(v) => `${v}s`}
                disabled={!ready}
                onChange={(v) => updateSettings({ wallsDelay: v }, true)}
              />
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Population</h3>
            </div>
            <HistoryChart history={gameRef.current!.history} version={ui.version} />
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Battle log</h3>
              <span className="hint">
                Called {stats.called}/{stats.played}
              </span>
            </div>
            <ul className="log">
              {ui.events.length === 0 && <li className="muted">Nothing yet.</li>}
              {[...ui.events].reverse().map((e, i) => (
                <li key={`${e.t}-${i}`} className={`tone-${e.tone}`}>
                  <span className="log-time">{formatTime(e.t)}</span>
                  {e.text}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </main>
    </div>
  );
}

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  icon?: Kind;
  disabled?: boolean;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="slider">
      <span className="slider-label">
        {props.icon !== undefined && <KindIcon kind={props.icon} size={18} />}
        {props.label}
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <span className="slider-value">{props.format ? props.format(props.value) : props.value}</span>
    </label>
  );
}

function formatTime(t: number) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
