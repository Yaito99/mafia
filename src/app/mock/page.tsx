import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Gallery } from "@/components/mock/gallery";

/**
 * Design review surface: every screen and every state, side by side, with no
 * backend.
 *
 * Excluded from production builds. It renders fixtures through the real view
 * components, and MockForceReveal can turn every secret face-up — neither
 * belongs on a deployed game.
 */
export const metadata: Metadata = {
  title: "Mafia — mock",
  robots: { index: false, follow: false },
};

export default function MockPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Gallery />;
}
