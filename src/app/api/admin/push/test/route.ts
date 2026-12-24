import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { json } from "@/lib/http";
import { notifyAdmins } from "@/lib/push";

// 登録ずみの運営者の端末に、確かめの通知を送る
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  return json({ sent: await notifyAdmins("test") });
}
