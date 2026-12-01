import { Suspense } from "react";
import { PlayScreen } from "@/components/game/play-screen";
import { ScreenLoader } from "@/components/shared/screen-loader";

export default function PlayPage() {
  return (
    <Suspense fallback={<ScreenLoader />}>
      <PlayScreen />
    </Suspense>
  );
}
