import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { json, readJson } from "@/lib/http";
import { isSalesPaused, setSalesPaused } from "@/lib/sales";

// 特典の新しい販売を止めているか（§4.11）
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  return json({ paused: await isSalesPaused() });
}

// 止める・再開する。本文 { paused: true | false }
export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const body = await readJson(req);
  if (typeof body?.paused !== "boolean")
    return json({ error: "bad_request" }, 400);
  await setSalesPaused(body.paused);
  return json({ paused: await isSalesPaused() });
}
