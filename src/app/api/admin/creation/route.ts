import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { isCreationPaused, setCreationPaused } from "@/lib/creation";
import { json, readJson } from "@/lib/http";

// 新しい診断の作成を止めているか（§8.4）
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  return json({ paused: await isCreationPaused() });
}

// 止める・再開する。本文 { paused: true | false }
export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const body = await readJson(req);
  if (typeof body?.paused !== "boolean")
    return json({ error: "bad_request" }, 400);
  await setCreationPaused(body.paused);
  return json({ paused: await isCreationPaused() });
}
