// 特典の新しい販売を止めるスイッチと、規約・プライバシーポリシーの改定の予告（仕様書 §4.11）
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { createPgliteDb, migrate, setDbForTest, type Db } from "../src/lib/db";
import { closeShop, openShop } from "./openShop";
import { QUESTIONS } from "../src/data/questions";
import {
  REVISION_AT,
  REVISION_DAY,
  revisionInForce,
} from "../src/lib/revision";
import { isSalesPaused, setSalesPaused } from "../src/lib/sales";
import { handleStripeEvent } from "../src/lib/stripe";
import {
  createSurvey,
  getHost,
  saveSelf,
  submitResponse,
} from "../src/lib/surveys";
import Terms from "../src/app/terms/page";
import Privacy from "../src/app/privacy/page";
import Legal from "../src/app/legal/page";
import { POST as offerRoute } from "../src/app/api/host/offer/route";
import { POST as premium } from "../src/app/api/host/premium/route";
import { GET, PATCH } from "../src/app/api/admin/sales/route";

let db: Db;
beforeAll(async () => {
  if (process.env.DATABASE_URL) {
    const { getDb } = await import("../src/lib/db");
    db = await getDb();
  } else {
    db = await createPgliteDb();
    await migrate(db);
    setDbForTest(db);
  }
});
beforeEach(async () => {
  openShop();
  await setSalesPaused(false);
  await db.exec("delete from payments; delete from surveys;");
});
afterEach(async () => {
  closeShop();
  await setSalesPaused(false);
});
afterAll(async () => {
  await db.close();
});

async function completed() {
  const s = await createSurvey({ nickname: "はなこ", targetCount: 3 });
  if (!s.ok) throw new Error();
  for (const [i, v] of [7, 6, 2].entries())
    await submitResponse(
      s.surveyId,
      { answers: Array(QUESTIONS.length).fill(v) },
      `r${i}`,
    );
  return s;
}

describe("販売を止めるスイッチ", () => {
  it("止めると、売り物を返さず、支払いのページも作らない。再開すると戻る", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const s = await completed();
    expect((await getHost(s.hostKey))!.offer).not.toBeNull();

    await setSalesPaused(true);
    const host = (await getHost(s.hostKey))!;
    expect(host.offer).toBeNull();
    const r = await premium(
      new NextRequest("https://takoshin.example/api/host/premium", {
        method: "POST",
        headers: { "x-host-key": s.hostKey, host: "takoshin.example" },
      }),
    );
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ status: "unavailable" });
    expect(fetched).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(await Legal())).toContain(
      "新しい申し込みの受け付けを止めています",
    );

    await setSalesPaused(false);
    expect((await getHost(s.hostKey))!.offer).not.toBeNull();
    expect(renderToStaticMarkup(await Legal())).not.toContain(
      "受け付けを止めています",
    );
  });

  it("止める前に開いたページで払われたら、特典を開き、そのまま見られる", async () => {
    const s = await completed();
    await setSalesPaused(true);
    expect(
      await handleStripeEvent({
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_before",
            payment_status: "paid",
            amount_total: 500,
            currency: "jpy",
            metadata: { survey_id: s.surveyId, amount_yen: "500" },
          },
        },
      }),
    ).toBe("opened");
    const host = (await getHost(s.hostKey))!;
    expect(host.premium).toBe(true);
    expect(host.analysis).not.toBeNull();
    expect(host.fortuneCode).not.toBeNull();
  });

  it("運営者でなければ、見ることも切りかえることもできない", async () => {
    const url = "https://takoshin.example/api/admin/sales";
    expect((await GET(new NextRequest(url))).status).not.toBe(200);
    const r = await PATCH(
      new NextRequest(url, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paused: true }),
      }),
    );
    expect(r.status).not.toBe(200);
    expect(await isSalesPaused()).toBe(false);
  });
});

describe("効力日より前", () => {
  it("スイッチを入れていても、新しい商品は売らない・記録しない・判定を残さない", async () => {
    vi.setSystemTime(new Date(REVISION_AT).getTime() - 1);
    const s = await completed();
    expect(await saveSelf(s.hostKey, Array(QUESTIONS.length).fill(1))).toBe(
      "ok",
    );
    const host = (await getHost(s.hostKey))!;
    expect([host.offer, host.splitMark, host.askFeedback]).toEqual([
      null,
      null,
      false,
    ]);
    for (const event of ["viewed", "canceled"]) {
      const r = await offerRoute(
        new NextRequest("https://takoshin.example/api/host/offer", {
          method: "POST",
          headers: {
            "x-host-key": s.hostKey,
            "content-type": "application/json",
          },
          body: JSON.stringify({ event }),
        }),
      );
      expect(r.status).toBe(409);
    }
    const { rows } = await db.query<{ m: unknown; o: unknown }>(
      `select split_mark as m, offer_record_id as o from surveys where id = $1`,
      [s.surveyId],
    );
    expect(rows[0]).toEqual({ m: null, o: null });
    const legal = renderToStaticMarkup(await Legal());
    expect(legal).toContain("300 円・500 円・1,000 円");
    expect(legal).not.toContain("受け付けを止めています");
  });
});

describe("改定の予告と切りかえ", () => {
  it("日本時間の効力日の 0 時から切りかわり、日付の書き方と合っている", () => {
    const t = new Date(REVISION_AT).getTime();
    expect(revisionInForce(new Date(t - 1))).toBe(false);
    expect(revisionInForce(new Date(t))).toBe(true);
    const [y, m, d] = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    })
      .formatToParts(new Date(t))
      .filter((p) => p.type !== "literal")
      .sort((a, b) => "ymd".indexOf(a.type[0]) - "ymd".indexOf(b.type[0]))
      .map((p) => p.value);
    expect(REVISION_DAY).toBe(`${y}年${m}月${d}日`);
  });

  it("効力日までは予告と今の本文、効力日からは改定後の本文だけを出す", () => {
    const at = (d: number) =>
      vi.setSystemTime(new Date(REVISION_AT).getTime() + d);
    at(-1);
    let terms = renderToStaticMarkup(Terms());
    expect(terms).toContain("改定のお知らせ");
    expect(terms).toContain("第4条の2（特典つきの応援）");
    expect(terms).toContain("第4条の2（くわしい分析の購入）");
    let privacy = renderToStaticMarkup(Privacy());
    expect(privacy).toContain("改定のお知らせ");
    expect(privacy).toContain("<td>応援のお願いへの反応</td>");
    expect(privacy).not.toContain("<td>見方のちがいの有無</td>");
    at(0);
    terms = renderToStaticMarkup(Terms());
    expect(terms).not.toContain("改定のお知らせ");
    expect(terms).not.toContain("第4条の2（特典つきの応援）");
    expect(terms).toContain("第4条の2（くわしい分析の購入）");
    // すでに申し込んだ人の特典は、改定後も守る
    expect(terms).toContain("これまでどおり使えます");
    privacy = renderToStaticMarkup(Privacy());
    expect(privacy).not.toContain("改定のお知らせ");
    expect(privacy).not.toContain("<td>応援のお願いへの反応</td>");
    expect(privacy).toContain("<td>見方のちがいの有無</td>");
  });
});
