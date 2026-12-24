import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { json } from "@/lib/http";
import { summarizeOffers } from "@/lib/offerStats";
import { summarizeSupport } from "@/lib/supportStats";

// くわしい分析の売り場（offers）と、前の応援のお願いの集計（最近 7 日・30 日・すべて）
export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const [week, month, all, oWeek, oMonth, oAll] = await Promise.all([
    summarizeSupport(7),
    summarizeSupport(30),
    summarizeSupport(null),
    summarizeOffers(7),
    summarizeOffers(30),
    summarizeOffers(null),
  ]);
  return json({
    week,
    month,
    all,
    offers: { week: oWeek, month: oMonth, all: oAll },
  });
}
