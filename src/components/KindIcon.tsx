"use client";

import { useEffect, useRef } from "react";
import { drawIcon } from "@/game/render";
import { Kind } from "@/game/types";

export function KindIcon({ kind, size = 24 }: { kind: Kind; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawIcon(ref.current, kind, size);
  }, [kind, size]);
  return <canvas ref={ref} style={{ width: size, height: size, display: "block" }} aria-hidden />;
}
