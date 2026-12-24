import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { getHost } from "@/lib/surveys";
import { hostKeyOf, json, readJson } from "@/lib/http";
import {
  FEEDBACKS,
  recordFeedback,
  recordOffer,
  type Feedback,
} from "@/lib/offerStats";
import { currentOffer } from "@/lib/sales";
import { revisionInForce } from "@/lib/revision";

// くわしい分析の案内への反応を記録する（/admin の集計に使う。仕様書 §4.11）。
// viewed：案内が画面に入った／detail：中身の説明を見た／closed：「今回は閉じる」／canceled：支払わずに戻った／
// feedback：読んだあとの感想
export async function POST(req: NextRequest) {
  const key = hostKeyOf(req);
  const host = key ? await getHost(key) : null;
  if (!host) return json({ status: "not_found" }, 404);
  const body = await readJson(req);
  const event = body?.event;
  const db = await getDb();
  if (event === "feedback") {
    const value = body?.value;
    if (!FEEDBACKS.includes(value as Feedback))
      return json({ status: "invalid" }, 400);
    if (!host.premium) return json({ status: "not_open" }, 409);
    await recordFeedback(db, host.surveyId, value as Feedback);
    return json({ status: "ok" });
  }
  if (
    event !== "viewed" &&
    event !== "detail" &&
    event !== "closed" &&
    event !== "canceled"
  )
    return json({ status: "invalid" }, 400);
  // 売っていない・改定の効力日より前は記録しない。支払わずに戻ったことだけは、そのあいだに販売を止めても数える
  const open =
    host.status === "completed" &&
    (event === "canceled"
      ? revisionInForce()
      : (await currentOffer()) !== null);
  if (!open) return json({ status: "not_open" }, 409);
  await recordOffer(db, host.surveyId, event);
  return json({ status: "ok" });
}
