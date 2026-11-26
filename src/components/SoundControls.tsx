"use client";

import { useEffect, useState } from "react";
import { sound } from "@/audio/sound";

/** music / effects toggles + volume; works for both games */
export function SoundControls({ className = "" }: { className?: string }) {
  const [prefs, setPrefs] = useState({ volume: 0.7, music: true, sfx: true });

  useEffect(() => {
    setPrefs(sound.getPrefs());
    return sound.subscribe(setPrefs);
  }, []);

  const set = (p: Partial<typeof prefs>) => {
    sound.unlock();
    sound.setPrefs(p);
  };

  return (
    <div className={`sound-ctl ${className}`}>
      <button
        className={prefs.music ? "on" : ""}
        aria-pressed={prefs.music}
        onClick={() => set({ music: !prefs.music })}
        title="Background music"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <path d="M9 18V5l11-2v13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="6" cy="18" r="3" fill="currentColor" />
          <circle cx="17" cy="16" r="3" fill="currentColor" />
        </svg>
        Music
      </button>
      <button
        className={prefs.sfx ? "on" : ""}
        aria-pressed={prefs.sfx}
        onClick={() => set({ sfx: !prefs.sfx })}
        title="Sound effects"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
          {prefs.sfx ? (
            <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          ) : (
            <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          )}
        </svg>
        Effects
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={prefs.volume}
        aria-label="Volume"
        onChange={(e) => set({ volume: Number(e.target.value) })}
      />
    </div>
  );
}
