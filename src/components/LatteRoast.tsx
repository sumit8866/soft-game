"use client";

import { useEffect, useRef, useState } from "react";
import {
  ABILITIES,
  AbilityId,
  Banner,
  LATTE,
  Phase,
  ROAST,
  Team,
  TEAM_NAME,
  TerritoryGame,
  TerritorySettings,
} from "@/territory/engine";
import { drawAbilityGlyph, POWER_COLOR, renderTerritory, TEAM_COLORS } from "@/territory/render";
import { sound } from "@/audio/sound";
import { SoundControls } from "./SoundControls";

const ALL_ABILITIES = ABILITIES.map((a) => a.id);

const DEFAULTS: TerritorySettings = {
  balls: [1, 1],
  split: 0.5,
  speed: 1,
  cols: 28,
  powerInterval: 3,
  abilities: ALL_ABILITIES,
  winShare: 0.85,
  timeLimit: 90,
};

const PRESETS: { id: string; label: string; patch: Partial<TerritorySettings> }[] = [
  { id: "1v1", label: "1 v 1", patch: { balls: [1, 1], split: 0.5 } },
  { id: "1v3", label: "1 v 3 underdog", patch: { balls: [1, 3], split: 0.5 } },
  { id: "3v3", label: "3 v 3", patch: { balls: [3, 3], split: 0.5 } },
  { id: "corner", label: "Last stand (15%)", patch: { balls: [2, 1], split: 0.15 } },
  { id: "swarm", label: "Swarm 8 v 8", patch: { balls: [8, 8], split: 0.5, cols: 40 } },
];

const POWER_RATES = [
  { label: "Off", value: 0 },
  { label: "Low", value: 6 },
  { label: "Normal", value: 3 },
  { label: "High", value: 1.6 },
  { label: "Chaos", value: 0.6 },
];

const BOARD_SIZES = [
  { label: "Small", value: 20 },
  { label: "Medium", value: 28 },
  { label: "Large", value: 40 },
];

const TIME_LIMITS = [
  { label: "1 min", value: 60 },
  { label: "90 s", value: 90 },
  { label: "2 min", value: 120 },
  { label: "3 min", value: 180 },
  { label: "None", value: 0 },
];

interface TeamUi {
  share: number;
  tiles: number;
  balls: number;
  uses: number;
  effects: string[];
}

interface Ui {
  phase: Phase;
  time: number;
  winner: Team | null;
  winReason: string;
  teams: [TeamUi, TeamUi];
  banners: Banner[];
  history: { t: number; share: number }[];
}

function snap(g: TerritoryGame): Ui {
  const team = (t: Team): TeamUi => {
    const mine = g.balls.filter((b) => b.team === t);
    const effects: string[] = [];
    const n = (k: "nitro" | "wreck" | "mega") => mine.filter((b) => b[k] > 0).length;
    if (n("nitro")) effects.push("Nitro");
    if (n("wreck")) effects.push("Wrecking");
    if (n("mega")) effects.push("Mega");
    if (g.shield[t] > 0) effects.push(`Shield ${Math.ceil(g.shield[t])}s`);
    if (g.frozen[t] > 0) effects.push(`Frozen ${Math.ceil(g.frozen[t])}s`);
    return { share: g.share(t), tiles: g.counts[t], balls: mine.length, uses: g.abilityUses[t], effects };
  };
  return {
    phase: g.phase,
    time: g.time,
    winner: g.winner,
    winReason: g.winReason,
    teams: [team(LATTE), team(ROAST)],
    banners: [...g.banners],
    history: g.history,
  };
}

export default function LatteRoast() {
  const [settings, setSettings] = useState<TerritorySettings>(DEFAULTS);
  const [presetId, setPresetId] = useState<string | null>("1v1");
  const [paused, setPaused] = useState(false);

  const gameRef = useRef<TerritoryGame | null>(null);
  if (!gameRef.current) gameRef.current = new TerritoryGame(DEFAULTS);
  const [ui, setUi] = useState<Ui>(() => snap(gameRef.current!));

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const sizeRef = useRef({ w: 1, h: 1 });

  // fit canvas to its box
  useEffect(() => {
    const wrap = wrapRef.current;
    const cv = canvasRef.current;
    if (!wrap || !cv) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(wrap.clientWidth * dpr);
      cv.height = Math.round(wrap.clientHeight * dpr);
      sizeRef.current = { w: cv.width, h: cv.height };
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  // background music for this page
  useEffect(() => {
    sound.playMusic("coffee");
    return () => sound.stopMusic();
  }, []);

  // game loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastSecond = -1;
    const loop = (now: number) => {
      const g = gameRef.current!;
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      if (!pausedRef.current) g.step(dt);

      // sounds
      for (const e of g.sfx) {
        if (e.type === "bounce") sound.bounce(e.team);
        else if (e.type === "ability") sound.ability(e.id);
        else if (e.type === "spawn") sound.powerSpawn();
        else if (e.type === "win") sound.win();
      }
      g.sfx.length = 0;
      if (g.phase === "running") {
        const s = g.settings;
        const lead = (Math.max(g.share(0), g.share(1)) - 0.5) / Math.max(0.01, s.winShare - 0.5);
        const late = s.timeLimit > 0 ? Math.pow(g.time / s.timeLimit, 2) : 0;
        sound.setIntensity(Math.max(lead, late));
        if (s.timeLimit > 0) {
          const left = Math.ceil(s.timeLimit - g.time);
          if (left <= 5 && left > 0 && left !== lastSecond) {
            lastSecond = left;
            sound.tick(left <= 3);
          }
        }
      } else {
        sound.setIntensity(0);
        lastSecond = -1;
      }
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) renderTerritory(ctx, g, sizeRef.current.w, sizeRef.current.h, now);
      acc += dt;
      if (acc > 0.1) {
        acc = 0;
        setUi(snap(g));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const rebuild = (s: TerritorySettings) => {
    gameRef.current!.reset(s);
    setPaused(false);
    setUi(snap(gameRef.current!));
  };

  const ready = ui.phase === "ready";
  const running = ui.phase === "running";

  /** live settings apply right away; layout settings rebuild the board (only before the match) */
  const update = (patch: Partial<TerritorySettings>, clearPreset = true) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (clearPreset) setPresetId(null);
    const g = gameRef.current!;
    if (g.phase === "ready") rebuild(next);
    else g.settings = { ...g.settings, speed: next.speed, powerInterval: next.powerInterval, abilities: next.abilities };
  };

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setPresetId(p.id);
    update(p.patch, false);
  };

  const setBalls = (t: Team, v: number) => {
    const balls: [number, number] = [...settings.balls];
    balls[t] = v;
    update({ balls });
  };

  const toggleAbility = (id: AbilityId) => {
    const on = settings.abilities.includes(id);
    update({ abilities: on ? settings.abilities.filter((a) => a !== id) : [...settings.abilities, id] }, false);
  };

  const start = () => {
    sound.unlock();
    sound.start();
    gameRef.current!.start();
    setUi(snap(gameRef.current!));
  };
  const restart = () => {
    sound.unlock();
    rebuild(settings);
  };

  const latteShare = ui.teams[0].share;
  const timeLeft = settings.timeLimit > 0 ? Math.max(0, settings.timeLimit - ui.time) : null;
  const aspect = `${settings.cols} / ${Math.round(settings.cols * 0.62)}`;

  return (
    <div className="lr">
      <header className="lr-top">
        <h1>
          <span className="lr-latte">Latte</span> <span className="lr-vs">vs</span>{" "}
          <span className="lr-roast">Roast</span>
        </h1>
        <div className="lr-top-right">
          <SoundControls className="lr-sound" />
          <div className="lr-clock">
            <span>{timeLeft !== null ? "Time left" : "Time"}</span>
            <strong>{fmt(timeLeft ?? ui.time)}</strong>
          </div>
        </div>
      </header>

      <div className="lr-main">
        <TeamCard team={LATTE} data={ui.teams[0]} winner={ui.winner} />

        <div className="lr-center">
          <div className="lr-board" ref={wrapRef} style={{ aspectRatio: aspect }}>
            <canvas ref={canvasRef} />

            <div className="lr-banners">
              {ui.banners.map((b) => (
                <div key={b.id} className={`lr-banner team-${b.team}`}>
                  {TEAM_NAME[b.team]} · {b.text}
                </div>
              ))}
            </div>

            {ready && (
              <div className="lr-overlay soft">
                <div className="lr-card-pop">
                  <p className="lr-matchup">
                    <span className="lr-latte">{settings.balls[0]}</span> ball{settings.balls[0] > 1 ? "s" : ""} vs{" "}
                    <span className="lr-roast">{settings.balls[1]}</span> ball{settings.balls[1] > 1 ? "s" : ""}
                  </p>
                  <p className="lr-sub">
                    Win by holding {Math.round(settings.winShare * 100)}% of the board
                    {settings.timeLimit ? ` or the most when ${fmt(settings.timeLimit)} runs out` : ""}.
                  </p>
                  <button className="lr-btn primary" onClick={start}>
                    Start match
                  </button>
                </div>
              </div>
            )}

            {paused && running && (
              <div className="lr-overlay soft" onClick={() => setPaused(false)}>
                <div className="lr-card-pop">
                  <p className="lr-matchup">Paused</p>
                  <p className="lr-sub">Click to resume</p>
                </div>
              </div>
            )}

            {ui.phase === "finished" && ui.winner !== null && (
              <div className="lr-overlay">
                <div className={`lr-card-pop win team-${ui.winner}`}>
                  <div className="lr-crown">♛</div>
                  <p className="lr-matchup">
                    {TEAM_NAME[ui.winner]} {ui.winReason}!
                  </p>
                  <p className="lr-sub">
                    {Math.round(ui.teams[ui.winner].share * 100)}% of the board after {fmtLong(ui.time)}
                  </p>
                  <button className="lr-btn primary" onClick={restart}>
                    Rematch
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lr-tug" aria-label="Territory split">
            <div className="lr-tug-latte" style={{ width: `${latteShare * 100}%` }}>
              {Math.round(latteShare * 100)}%
            </div>
            <div className="lr-tug-roast">{Math.round((1 - latteShare) * 100)}%</div>
            <div className="lr-tug-mid" />
          </div>
          {settings.timeLimit > 0 && (
            <div className="lr-timebar">
              <div style={{ width: `${Math.min(1, ui.time / settings.timeLimit) * 100}%` }} />
            </div>
          )}
          <ShareChart history={ui.history} />

          <div className="lr-actions">
            {ready && (
              <button className="lr-btn primary" onClick={start}>
                Start
              </button>
            )}
            {running && (
              <button className="lr-btn" onClick={() => setPaused((p) => !p)}>
                {paused ? "Resume" : "Pause"}
              </button>
            )}
            <button className="lr-btn" onClick={restart}>
              {ready ? "Reshuffle" : "Restart"}
            </button>
          </div>
        </div>

        <TeamCard team={ROAST} data={ui.teams[1]} winner={ui.winner} />
      </div>

      <section className="lr-setup">
        <div className={`lr-panel ${ready ? "" : "locked"}`}>
          <h3>
            Match setup {!ready && <small>Restart to change</small>}
          </h3>
          <div className="lr-chips">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                className={`lr-chip ${presetId === p.id ? "on" : ""}`}
                disabled={!ready}
                onClick={() => applyPreset(p)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Stepper
            label="Latte balls"
            team={LATTE}
            value={settings.balls[0]}
            min={1}
            max={12}
            disabled={!ready}
            onChange={(v) => setBalls(LATTE, v)}
          />
          <Stepper
            label="Roast balls"
            team={ROAST}
            value={settings.balls[1]}
            min={1}
            max={12}
            disabled={!ready}
            onChange={(v) => setBalls(ROAST, v)}
          />
          <label className="lr-range">
            <span>Starting land</span>
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={settings.split}
              disabled={!ready}
              onChange={(e) => update({ split: Number(e.target.value) })}
            />
            <span className="lr-val">
              {Math.round(settings.split * 100)} / {Math.round((1 - settings.split) * 100)}
            </span>
          </label>
        </div>

        <div className="lr-panel">
          <h3>Rules</h3>
          <label className="lr-range">
            <span>Ball speed</span>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.25}
              value={settings.speed}
              onChange={(e) => update({ speed: Number(e.target.value) }, false)}
            />
            <span className="lr-val">{settings.speed}×</span>
          </label>
          <Segmented
            label="Power-ups"
            options={POWER_RATES}
            value={settings.powerInterval}
            onChange={(v) => update({ powerInterval: v }, false)}
          />
          <Segmented
            label="Board"
            options={BOARD_SIZES}
            value={settings.cols}
            disabled={!ready}
            onChange={(v) => update({ cols: v }, false)}
          />
          <Segmented
            label="Time limit"
            options={TIME_LIMITS}
            value={settings.timeLimit}
            disabled={!ready}
            onChange={(v) => update({ timeLimit: v }, false)}
          />
          <label className="lr-range">
            <span>Win at</span>
            <input
              type="range"
              min={0.6}
              max={1}
              step={0.05}
              value={settings.winShare}
              disabled={!ready}
              onChange={(e) => update({ winShare: Number(e.target.value) }, false)}
            />
            <span className="lr-val">{Math.round(settings.winShare * 100)}%</span>
          </label>
        </div>

        <div className="lr-panel wide">
          <h3>
            Abilities <small>{settings.abilities.length} of {ABILITIES.length} on</small>
          </h3>
          <div className="lr-abilities">
            {ABILITIES.map((a) => {
              const on = settings.abilities.includes(a.id);
              return (
                <div key={a.id} className={`lr-ability ${on ? "on" : ""}`}>
                  <button className="lr-ability-toggle" aria-pressed={on} onClick={() => toggleAbility(a.id)}>
                    <AbilityIcon id={a.id} size={30} />
                    <span>
                      <strong>{a.name}</strong>
                      <small>{a.desc}</small>
                    </span>
                  </button>
                  <button
                    className="lr-preview"
                    title={`Play ${a.name} sound`}
                    aria-label={`Play ${a.name} sound`}
                    onClick={() => {
                      sound.unlock();
                      sound.ability(a.id);
                    }}
                  >
                    ▶
                  </button>
                </div>
              );
            })}
          </div>
          <div className="lr-chips">
            <button className="lr-chip" onClick={() => update({ abilities: ALL_ABILITIES }, false)}>
              All on
            </button>
            <button className="lr-chip" onClick={() => update({ abilities: [] }, false)}>
              All off
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function TeamCard({ team, data, winner }: { team: Team; data: TeamUi; winner: Team | null }) {
  return (
    <aside className={`lr-team team-${team} ${winner === team ? "won" : ""} ${winner !== null && winner !== team ? "lost" : ""}`}>
      <div className="lr-team-ball" style={{ background: TEAM_COLORS[team].ball }} />
      <h2>{TEAM_NAME[team]}</h2>
      <div className="lr-team-share">{Math.round(data.share * 100)}%</div>
      <dl>
        <dt>Tiles</dt>
        <dd>{data.tiles}</dd>
        <dt>Balls</dt>
        <dd>{data.balls}</dd>
        <dt>Power-ups</dt>
        <dd>{data.uses}</dd>
      </dl>
      <div className="lr-effects">
        {data.effects.length === 0 ? <span className="dim">No active effects</span> : null}
        {data.effects.map((e) => (
          <span key={e} className="lr-effect">
            {e}
          </span>
        ))}
      </div>
    </aside>
  );
}

function AbilityIcon({ id, size }: { id: AbilityId; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = cv.height = Math.round(size * dpr);
    const c = cv.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = POWER_COLOR;
    c.beginPath();
    c.roundRect(0, 0, size, size, size * 0.22);
    c.fill();
    c.translate(size / 2, size / 2);
    drawAbilityGlyph(c, id, size * 0.62);
  }, [id, size]);
  return <canvas ref={ref} style={{ width: size, height: size, flex: "none" }} aria-hidden />;
}

function ShareChart({ history }: { history: { t: number; share: number }[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const c = cv.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = TEAM_COLORS[1].tile;
    c.fillRect(0, 0, w, h);
    if (history.length < 2) {
      c.fillStyle = TEAM_COLORS[0].tile;
      c.fillRect(0, 0, w, h / 2);
      return;
    }
    const n = history.length;
    c.beginPath();
    c.moveTo(0, 0);
    for (let i = 0; i < n; i++) c.lineTo((i / (n - 1)) * w, history[i].share * h);
    c.lineTo(w, 0);
    c.closePath();
    c.fillStyle = TEAM_COLORS[0].tile;
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.25)";
    c.setLineDash([4, 4]);
    c.beginPath();
    c.moveTo(0, h / 2);
    c.lineTo(w, h / 2);
    c.stroke();
  }, [history, history.length]);
  return <canvas ref={ref} className="lr-chart" aria-label="Territory share over time" />;
}

function Stepper(props: {
  label: string;
  team: Team;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="lr-stepper">
      <span className="lr-dot" style={{ background: TEAM_COLORS[props.team].ball, borderColor: TEAM_COLORS[props.team].tile }} />
      <span className="lr-step-label">{props.label}</span>
      <button disabled={props.disabled || props.value <= props.min} onClick={() => props.onChange(props.value - 1)}>
        −
      </button>
      <strong>{props.value}</strong>
      <button disabled={props.disabled || props.value >= props.max} onClick={() => props.onChange(props.value + 1)}>
        +
      </button>
    </div>
  );
}

function Segmented(props: {
  label: string;
  options: { label: string; value: number }[];
  value: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="lr-seg-row">
      <span>{props.label}</span>
      <div className="lr-seg">
        {props.options.map((o) => (
          <button
            key={o.label}
            className={o.value === props.value ? "on" : ""}
            disabled={props.disabled}
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function fmt(t: number) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function fmtLong(t: number) {
  const m = Math.floor(t / 60);
  const s = Math.round(t % 60);
  return m ? `${m} min ${s} s` : `${s} s`;
}
