import type { Metadata } from "next";
import LatteRoast from "@/components/LatteRoast";
import "./latte.css";

export const metadata: Metadata = {
  title: "Latte vs Roast",
  description: "Territory war: two sides bounce balls to paint the board, with power-up abilities.",
};

export default function LatteRoastPage() {
  return <LatteRoast />;
}
