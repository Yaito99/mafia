import { Suspense } from "react";
import { EndScreen } from "@/components/game/end-screen";
import { ScreenLoader } from "@/components/shared/screen-loader";

export default function EndPage() {
  return (
    <Suspense fallback={<ScreenLoader />}>
      <EndScreen />
    </Suspense>
  );
}
