import { createRoot } from "react-dom/client";
import { BaseStats } from "./BaseStats";
import { Hud } from "./Hud";

export function mountHud(container: HTMLElement): void {
  createRoot(container).render(
    <>
      <Hud />
      <BaseStats />
    </>,
  );
}
