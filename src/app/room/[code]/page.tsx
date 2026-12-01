import { Suspense } from "react";
import { LobbyScreen } from "@/components/lobby/lobby-screen";
import { ScreenLoader } from "@/components/shared/screen-loader";

/**
 * Thin server wrapper. The screen itself is a client component that resolves
 * the room code from the URL at runtime, so it has to stream in behind a
 * prerendered shell.
 */
export default function LobbyPage() {
  return (
    <Suspense fallback={<ScreenLoader />}>
      <LobbyScreen />
    </Suspense>
  );
}
