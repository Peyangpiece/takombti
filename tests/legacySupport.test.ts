// 規約の改定の効力日より前に売る「特典つきの応援」（仕様書 §4.11）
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
import { closeShop, openShop } from "./openShop";
import { createPgliteDb, migrate, setDbForTest, type Db } from "../src/lib/db";
import { QUESTIONS } from "../src/data/questions";
import { REVISION_AT } from "../src/lib/revision";
import { setSalesPaused } from "../src/lib/sales";
import { handleStripeEvent } from "../src/lib/stripe";
import { summarizeSupport } from "../src/lib/supportStats";
import { createSurvey, getHost, submitResponse } from "../src/lib/surveys";
import Legal from "../src/app/legal/page";
import { POST as premium } from "../src/app/api/host/premium/route";
import { POST as support } from "../src/app/api/host/support/route";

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
let sent: URLSearchParams[] = [];
const REVISION = new Date(REVISION_AT).getTime();
beforeEach(async () => {
  openShop();
  vi.setSystemTime(REVISION - 24 * 60 * 60 * 1000);
  sent = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/expire")) return new Response("{}");
    sent.push(new URLSearchParams(String(init.body)));
    return new Response(
      JSON.stringify({
        url: "https://checkout.stripe.com/c/x",
        id: `cs_${sent.length}`,
      }),
    );
  });
  await setSalesPaused(false);
  await db.exec(
    "delete from payments; delete from support_records; delete from offer_records; delete from surveys;",
  );
});
afterEach(closeShop);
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
const post = (
  route: typeof premium,
  hostKey: string,
  body: Record<string, unknown>,
) =>
  route(
    new NextRequest("https://takoshin.example/api/host/x", {
      method: "POST",
      headers: {
        "x-host-key": hostKey,
        "content-type": "application/json",
        host: "takoshin.example",
      },
      body: JSON.stringify(body),
    }),
  );
const paid = (surveyId: string, amount: number) =>
  handleStripeEvent({
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_1",
        payment_status: "paid",
        amount_total: amount,
        currency: "jpy",
        metadata: { survey_id: surveyId, amount_yen: String(amount) },
      },
    },
  });

describe("特典つきの応援（効力日より前）", () => {
  it("効力日の 0 時を境に、前の商品と新しい商品が入れかわる。両方は売らない", async () => {
    const s = await completed();
    vi.setSystemTime(REVISION - 1);
    let host = (await getHost(s.hostKey))!;
    expect([host.support, host.offer]).toEqual([[300, 500, 1000], null]);
    vi.setSystemTime(REVISION);
    host = (await getHost(s.hostKey))!;
    expect([host.support, host.offer]).toEqual([null, { price: 500 }]);
  });

  it("選んだ金額で支払いのページを作り、支払いが済むと、約束した特典を開く", async () => {
    const s = await completed();
    for (const event of ["seen", "gift"])
      expect((await post(support, s.hostKey, { event })).status).toBe(200);
    const r = await post(premium, s.hostKey, { amount: 1000 });
    expect(r.status).toBe(200);
    expect(sent[0].get("line_items[0][price_data][unit_amount]")).toBe("1000");
    expect(sent[0].get("line_items[0][price_data][product_data][name]")).toBe(
      "たこ診 特典つきの応援（くわしい分析・タコ占いの合言葉）",
    );
    // 商品の印がないので、知らせを受けたとき前の商品として扱う
    expect(sent[0].get("metadata[product]")).toBeNull();
    expect(await paid(s.surveyId, 1000)).toBe("opened");
    const host = (await getHost(s.hostKey))!;
    expect(host.premium).toBe(true);
    expect(host.analysis).not.toBeNull();
    expect(host.fortuneCode).toMatch(/^TAKO-/);
    expect(host.support).toBeNull();
    expect(await summarizeSupport(null)).toMatchObject({
      seen: 1,
      giftPaid: 1,
      amounts: [{ amount: 1000, count: 1 }],
      total: 1000,
    });
    // いまのプライバシーポリシーにない情報（年齢の区分・新しい売り場の記録）は残さない
    const { rows } = await db.query(
      `select product, age_group, agreed_at, terms_version from payments`,
    );
    expect(rows).toEqual([
      { product: null, age_group: null, agreed_at: null, terms_version: null },
    ]);
    expect((await db.query(`select 1 from offer_records`)).rows).toEqual([]);
  });

  it("選べない金額では、支払いのページを作らない", async () => {
    const s = await completed();
    for (const amount of [undefined, 0, 499, "500", 10000])
      expect((await post(premium, s.hostKey, { amount })).status).toBe(400);
    expect(sent).toEqual([]);
  });

  it("販売を止めると、案内・支払いのページ・記録が止まり、/legal にも出る", async () => {
    const s = await completed();
    expect(renderToStaticMarkup(await Legal())).not.toContain(
      "受け付けを止めています",
    );
    await setSalesPaused(true);
    expect((await getHost(s.hostKey))!.support).toBeNull();
    expect((await post(premium, s.hostKey, { amount: 500 })).status).toBe(409);
    expect((await post(support, s.hostKey, { event: "seen" })).status).toBe(
      409,
    );
    expect(sent).toEqual([]);
    expect(renderToStaticMarkup(await Legal())).toContain(
      "受け付けを止めています",
    );
  });

  it("効力日をまたいで古い画面から申し込んでも、前の商品は売らない。前に開いたページの支払いは受け付ける", async () => {
    const s = await completed();
    expect((await post(premium, s.hostKey, { amount: 300 })).status).toBe(200);
    vi.setSystemTime(REVISION);
    expect((await post(premium, s.hostKey, { amount: 300 })).status).toBe(400);
    expect(sent).toHaveLength(1);
    expect(await paid(s.surveyId, 300)).toBe("opened");
    expect((await getHost(s.hostKey))!.fortuneCode).toMatch(/^TAKO-/);
  });
});
