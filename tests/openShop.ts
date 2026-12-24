// 売り場を開ける日（規約の改定の効力日より後）として動かす（仕様書 §4.11）。Date だけを差し替える
import { vi } from "vitest";
import { REVISION_AT } from "../src/lib/revision";

export function openShop(): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(
    Math.max(new Date(REVISION_AT).getTime() + 24 * 60 * 60 * 1000, Date.now()),
  );
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_x");
}

export function closeShop(): void {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
}
