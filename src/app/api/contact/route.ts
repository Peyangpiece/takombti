import type { NextRequest } from "next/server";
import { createInquiry } from "@/lib/inquiries";
import { isAdminNotice, notifyAdmins } from "@/lib/push";
import { afterResponse } from "@/lib/after";
import { allowResponse, clientIp, json, readJson } from "@/lib/http";

export async function POST(req: NextRequest) {
  const body = await readJson(req);
  if (!body) return json({ error: "bad_request" }, 400);
  // 人には見えない欄に何か入っていたら、機械による送信とみなし、受け付けたふりをして捨てる
  if (typeof body.website === "string" && body.website !== "")
    return json({ ok: true }, 201);
  if (!(await allowResponse(clientIp(req), "contact")))
    return json({ error: "rate_limited" }, 429);
  const r = await createInquiry({
    kind: body.kind,
    body: body.body,
    replyTo: body.replyTo,
    surveyRef: body.surveyRef,
  });
  if (!r.ok) return json({ error: r.error }, 400);
  // いじめ・嫌がらせの報告と、削除などの依頼は、運営者にすぐ知らせる（中身は送らない。§8.6）
  if (isAdminNotice(r.kind))
    await afterResponse(notifyAdmins(r.kind), "運営者への通知");
  return json({ ok: true }, 201);
}
