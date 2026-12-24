import type { NextRequest } from "next/server";
import { getHost } from "@/lib/surveys";
import { hostKeyOf, json, readJson } from "@/lib/http";
import { relyingPartyOf } from "@/lib/passkeys";
import { startCheckout, type CheckoutStart } from "@/lib/stripe";
import { currentOffer } from "@/lib/sales";
import { isAgeGroup, premiumSellable } from "@/lib/premiumTerms";
import { getDb } from "@/lib/db";
import { recordOffer } from "@/lib/offerStats";

// くわしい分析の購入：Stripe の支払いのページを作って、そのアドレスを返す（仕様書 §4.11）
export async function POST(req: NextRequest) {
  const key = hostKeyOf(req);
  const host = key ? await getHost(key) : null;
  if (!host) return json({ status: "not_found" }, 404);
  if (!(await currentOffer())) return json({ status: "unavailable" }, 409);
  if (host.status !== "completed" || host.suspended)
    return json({ status: "not_open" }, 409);
  if (host.premium) return json({ status: "already" }, 409);
  // 保存期限まで 7 日に満たない診断では売らない（支払ってすぐ見られなくなるため）
  if (!premiumSellable(host.daysLeft)) return json({ status: "too_late" }, 409);
  // 出せる問いが 1 つもない診断（getHost が offer を null にする）
  const offer = host.offer;
  if (!offer) return json({ status: "unavailable" }, 409);
  // 18 歳以上か、18 歳未満で保護者の同意があるかを選んでいること
  const age = (await readJson(req))?.age;
  if (!isAgeGroup(age)) return json({ status: "invalid" }, 400);
  const origin = relyingPartyOf(req.headers.get("host"))?.origin;
  if (!origin) return json({ status: "invalid" }, 400);
  let started: CheckoutStart;
  try {
    started = await startCheckout(host.surveyId, origin, offer.price, age);
  } catch {
    // データベースや Stripe が応えないとき
    return json({ status: "stripe_error" }, 502);
  }
  // 前に開いた支払いのページで、もう払われている（知らせが届くのを待つ）
  if (started && "processing" in started)
    return json({ status: "processing" }, 409);
  if (!started) return json({ status: "stripe_error" }, 502);
  await recordOffer(await getDb(), host.surveyId, "checkout").catch(() => null);
  return json({ url: started.url });
}
