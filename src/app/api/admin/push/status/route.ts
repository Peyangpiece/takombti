import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { json, readJson } from "@/lib/http";
import { hasAdminSubscription } from "@/lib/push";

// この端末が、報告の通知の送り先に登録されているか
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const body = await readJson(req);
  return json({ registered: await hasAdminSubscription(body?.endpoint) });
}
