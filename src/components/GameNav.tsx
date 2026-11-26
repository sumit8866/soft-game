"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const GAMES = [
  { href: "/", label: "RPS Arena" },
  { href: "/latte-roast", label: "Latte vs Roast" },
];

export function GameNav() {
  const path = usePathname();
  return (
    <nav className="games-nav" aria-label="Games">
      {GAMES.map((g) => (
        <Link key={g.href} href={g.href} className={path === g.href ? "on" : ""}>
          {g.label}
        </Link>
      ))}
    </nav>
  );
}
