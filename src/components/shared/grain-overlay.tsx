/**
 * Fixed film-grain wash over the whole app.
 *
 * Large flat fields of near-black read as dead on an OLED phone; a couple of
 * percent of noise gives them some tooth. Inline SVG turbulence rather than an
 * image so it costs nothing to load and scales to any viewport.
 */
export function GrainOverlay() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-50 opacity-[0.035] mix-blend-overlay"
      style={{
        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E")`,
      }}
    />
  );
}
