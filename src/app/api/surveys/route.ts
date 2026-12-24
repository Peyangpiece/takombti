import type { NextRequest } from "next/server";
import { createSurvey } from "@/lib/surveys";
import { isCampaign, isEntry, isOrigin } from "@/data/funnel";
import { isCreationPaused } from "@/lib/creation";
import {
  allowCreate,
  clientIp,
  hostCookie,
  setSurveyCookie,
  json,
  readJson,
} from "@/lib/http";

export async function POST(req: NextRequest) {
  const body = await readJson(req);
  if (!body) return json({ error: "bad_request" }, 400);
  // 同じ回線から作れる診断の数の制限（機械で大量に作られるのを防ぐ。§8.4）
  const allowed = await allowCreate(clientIp(req));
  if (allowed !== "ok") return json({ error: allowed }, 429);
  // 運営者が新しい作成だけを止めているとき（回答・結果は、これまでどおり使える）
  if (await isCreationPaused()) return json({ error: "paused" }, 503);
  // 計測のための入口・流入元（§11.11）。決まった値だけを受け付ける
  const r = await createSurvey(
    { nickname: body.nickname, targetCount: body.targetCount },
    new Date(),
    {
      origin: isOrigin(body.origin) ? body.origin : "none",
      campaign: isCampaign(body.campaign) ? body.campaign : null,
      entry: isEntry(body.entry) ? body.entry : "none",
      test: body.test === true,
    },
  );
  if (!r.ok) return json({ error: r.error }, 400);
  const res = json({ surveyId: r.surveyId, hostKey: r.hostKey }, 201);
  // この端末がホストであることだけを覚えておく（自分の診断に答えられないようにするため）
  setSurveyCookie(res, hostCookie(r.surveyId), "1", r.surveyId);
  return res;
}
