import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { json, readJson } from "@/lib/http";
import { addAdminSubscription, removeAdminSubscription } from "@/lib/push";

const HTTP = { ok: 200, invalid: 400, full: 409 } as const;

// 運営者の端末を、報告の通知の送り先に登録する・外す（§8.6・§11.10）
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const body = await readJson(req);
  const status = await addAdminSubscription(body?.subscription);
  return json({ status }, HTTP[status]);
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const body = await readJson(req);
  await removeAdminSubscription(body?.endpoint);
  return json({ status: "ok" });
}
