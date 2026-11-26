"use client";

import { useEffect, useRef } from "react";
import { KIND_COLOR, KINDS, Snapshot } from "@/game/types";

/** stacked share-of-population chart over time */
export function HistoryChart({ history, version }: { history: Snapshot[]; version: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const c = cv.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    if (history.length < 2) {
      c.fillStyle = "rgba(255,255,255,0.06)";
      c.fillRect(0, 0, w, h);
      return;
    }
    const n = history.length;
    const x = (i: number) => (i / (n - 1)) * w;
    // draw bands bottom-up: rock, paper, scissors
    const cum = history.map(() => 0);
    for (const k of KINDS) {
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const tot = history[i].counts[0] + history[i].counts[1] + history[i].counts[2] || 1;
        const y = h - (cum[i] / tot) * h;
        if (i === 0) c.moveTo(x(i), y);
        else c.lineTo(x(i), y);
      }
      for (let i = n - 1; i >= 0; i--) {
        const tot = history[i].counts[0] + history[i].counts[1] + history[i].counts[2] || 1;
        const y = h - ((cum[i] + history[i].counts[k]) / tot) * h;
        c.lineTo(x(i), y);
      }
      c.closePath();
      c.fillStyle = KIND_COLOR[k];
      c.globalAlpha = 0.85;
      c.fill();
      c.globalAlpha = 1;
      for (let i = 0; i < n; i++) cum[i] += history[i].counts[k];
    }
  }, [history, version]);

  return <canvas ref={ref} className="chart" aria-label="Population share over time" />;
}
