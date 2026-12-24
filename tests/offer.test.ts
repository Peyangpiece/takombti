// くわしい分析の売り場（仕様書 §4.11）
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
import { isDiverged } from "../src/lib/premium";
import { TERMS_VERSION } from "../src/lib/premiumTerms";
import { cleanupOffers, summarizeOffers } from "../src/lib/offerStats";
import { setSalesPaused } from "../src/lib/sales";
import { handleStripeEvent } from "../src/lib/stripe";
import {
  createSurvey,
  deleteSurvey,
  getHost,
  raiseTarget,
  saveSelf,
  submitResponse,
} from "../src/lib/surveys";
import Legal from "../src/app/legal/page";
import { GET as image } from "../src/app/api/host/image/route";
import { POST as offerRoute } from "../src/app/api/host/offer/route";
import { POST as premium } from "../src/app/api/host/premium/route";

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
beforeEach(async () => {
  openShop();
  sent = [];
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    // 画像を描く部品の読み込みは、そのまま通す
    if (!String(url).startsWith("https://api.stripe.com/"))
      return realFetch(url, init);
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
    "delete from payments; delete from offer_records; delete from surveys;",
  );
});
afterEach(closeShop);
afterAll(async () => {
  await db.close();
});

const all = (v: number) => Array(QUESTIONS.length).fill(v);
async function completed(self: number | null = null, values = [7, 6, 6]) {
  const s = await createSurvey({
    nickname: "はなこ",
    targetCount: values.length,
  });
  if (!s.ok) throw new Error();
  if (self !== null) expect(await saveSelf(s.hostKey, all(self))).toBe("ok");
  for (const [i, v] of values.entries())
    await submitResponse(s.surveyId, { answers: all(v) }, `r${i}`);
  return s;
}
const post = (path: string, hostKey: string, body: unknown) =>
  new NextRequest(`https://takoshin.example/api/host/${path}`, {
    method: "POST",
    headers: {
      "x-host-key": hostKey,
      host: "takoshin.example",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
const event = async (hostKey: string, e: string, value?: string) =>
  (await offerRoute(post("offer", hostKey, { event: e, value }))).status;
const paid = (surveyId: string, id: string, product: string | null) => ({
  type: "checkout.session.completed",
  data: {
    object: {
      id,
      payment_status: "paid",
      amount_total: 500,
      currency: "jpy",
      payment_intent: `pi_${id}`,
      metadata: {
        survey_id: surveyId,
        amount_yen: "500",
        ...(product ? { product } : {}),
      },
    },
  },
});

describe("見方の向きが分かれた質問", () => {
  it("自分と、友達の過半数の向きが反対のときだけ。真ん中・ちょうど半分は入れない", () => {
    const q = (self: number | null, agree: number, disagree: number) =>
      isDiverged({ self, agree, disagree, answered: 4 });
    expect(q(5, 0, 3)).toBe(true);
    expect(q(3, 3, 1)).toBe(true);
    expect(q(7, 2, 2)).toBe(false);
    expect(q(4, 4, 0)).toBe(false);
    expect(q(1, 0, 4)).toBe(false);
    expect(q(null, 4, 0)).toBe(false);
  });

  it("あるかどうかの判定は 1 回だけ残し、答え直しても変えない", async () => {
    const s = await completed(1);
    expect((await getHost(s.hostKey))!.splitMark).toBe(true);
    expect(await saveSelf(s.hostKey, all(7))).toBe("ok");
    expect((await getHost(s.hostKey))!.splitMark).toBe(true);
    // 人数をふやして結果を出し直すときは、判定もやり直す
    expect(await raiseTarget(s.hostKey, 6)).toBe("ok");
    const { rows } = await db.query<{ m: unknown }>(
      `select split_mark as m from surveys where id = $1`,
      [s.surveyId],
    );
    expect(rows[0].m).toBeNull();
    const t = await completed();
    expect((await getHost(t.hostKey))!.splitMark).toBeNull();
    expect(await saveSelf(t.hostKey, all(7))).toBe("ok");
    expect((await getHost(t.hostKey))!.splitMark).toBe(false);
  });

  it("買う前の画面には、どの質問か・いくつあるかを送らない", async () => {
    const s = await completed(1);
    const host = (await getHost(s.hostKey))!;
    expect(host.analysis).toBeNull();
    expect(host.reading).toBeNull();
    expect(JSON.stringify(host)).not.toContain("diverged");
  });

  it("出せる質問が 1 つもない診断では売らない", async () => {
    const s = await completed(null, [6, 0, 0]);
    expect((await getHost(s.hostKey))!.offer).toBeNull();
    const r = await premium(post("premium", s.hostKey, { age: "adult" }));
    expect(r.status).toBe(409);
    expect(sent).toHaveLength(0);
  });
});

describe("申し込み", () => {
  it("年齢の区分を選ばないと進めない。値段は 500 円だけで、Stripe に年齢を渡さない", async () => {
    const s = await completed();
    for (const body of [{}, { age: "child" }, { amount: 300 }])
      expect((await premium(post("premium", s.hostKey, body))).status).toBe(
        400,
      );
    expect(sent).toHaveLength(0);
    const r = await premium(
      post("premium", s.hostKey, { age: "minor", amount: 50 }),
    );
    expect(r.status).toBe(200);
    expect(sent[0].get("line_items[0][price_data][unit_amount]")).toBe("500");
    const body = sent[0].toString();
    expect(decodeURIComponent(body)).not.toMatch(/minor|占い|応援/);
    expect(sent[0].get("custom_text[submit][message]")).toContain(
      "人数はふやせません",
    );
  });

  it("支払いが済むと、年齢の区分・日時・文の版を支払いの記録に残す。占いとシールは付かない", async () => {
    const s = await completed(1);
    await premium(post("premium", s.hostKey, { age: "minor" }));
    expect(await handleStripeEvent(paid(s.surveyId, "cs_1", "analysis"))).toBe(
      "opened",
    );
    const { rows } = await db.query<Record<string, unknown>>(
      `select product, age_group, terms_version, agreed_at is not null as at from payments`,
    );
    expect(rows).toEqual([
      {
        product: "analysis",
        age_group: "minor",
        terms_version: TERMS_VERSION,
        at: true,
      },
    ]);
    const host = (await getHost(s.hostKey))!;
    expect(host.premium).toBe(true);
    expect(host.analysis!.diverged.length).toBeGreaterThan(0);
    expect(host.fortuneCode).toBeNull();
    expect(host.offer).toBeNull();
    const seal = await image(
      new NextRequest(
        "https://takoshin.example/api/host/image?size=wide&special=1&supporter=1",
        { headers: { "x-host-key": s.hostKey } },
      ),
    );
    expect(seal.status).toBe(403);
  });

  it("前の「特典つきの応援」の支払いなら、約束どおり占いの合言葉とシールも使える", async () => {
    const s = await completed();
    expect(await handleStripeEvent(paid(s.surveyId, "cs_old", null))).toBe(
      "opened",
    );
    expect((await getHost(s.hostKey))!.fortuneCode).not.toBeNull();
    const seal = await image(
      new NextRequest(
        "https://takoshin.example/api/host/image?size=wide&special=1&supporter=1",
        { headers: { "x-host-key": s.hostKey } },
      ),
    );
    expect(seal.status).toBe(200);
    expect((await summarizeOffers(null)).sales.count).toBe(0);
  });
});

describe("売り場の集計", () => {
  it("画面に入った・説明を見た・戻った・支払った・感想を、診断ごとに 1 回だけ数える", async () => {
    const a = await completed(1);
    expect(await event(a.hostKey, "viewed")).toBe(200);
    expect(await event(a.hostKey, "viewed")).toBe(200);
    expect(await event(a.hostKey, "detail")).toBe(200);
    // 買う前に感想は送れない
    expect(await event(a.hostKey, "feedback", "good")).toBe(409);
    await premium(post("premium", a.hostKey, { age: "adult" }));
    expect(await event(a.hostKey, "canceled")).toBe(200);
    await handleStripeEvent(paid(a.surveyId, "cs_1", "analysis"));
    expect((await getHost(a.hostKey))!.askFeedback).toBe(true);
    expect(await event(a.hostKey, "feedback", "x")).toBe(400);
    expect(await event(a.hostKey, "feedback", "good")).toBe(200);
    expect(await event(a.hostKey, "feedback", "bad")).toBe(200);
    expect((await getHost(a.hostKey))!.askFeedback).toBe(false);

    const b = await completed(null, [6, 6, 6, 6, 6]);
    expect(await event(b.hostKey, "viewed")).toBe(200);
    expect(await event(b.hostKey, "closed")).toBe(200);
    expect(await event(b.hostKey, "paid")).toBe(400);
    expect(await event("x".repeat(22), "viewed")).toBe(404);

    const s = await summarizeOffers(null);
    expect(s.all).toEqual({
      viewed: 2,
      detail: 1,
      closed: 1,
      checkout: 1,
      canceled: 1,
      paid: 1,
    });
    expect(s.withSelf.viewed).toBe(1);
    expect([s.bands["3-4"].viewed, s.bands["5-9"].viewed]).toEqual([1, 1]);
    expect(s.feedback).toEqual({ good: 1, ok: 0, bad: 0 });
    expect(s.sales).toEqual({ count: 1, total: 500, refunded: 0, minors: 0 });

    // 診断を消しても、数としては残る。返金した支払いは売上から外す
    await handleStripeEvent({
      type: "charge.refunded",
      data: { object: { payment_intent: "pi_cs_1", refunded: true } },
    });
    expect(await deleteSurvey(a.hostKey)).toBe("ok");
    const t = await summarizeOffers(null);
    expect(t.all.viewed).toBe(2);
    expect(t.sales).toMatchObject({ count: 0, total: 0, refunded: 1 });
  });

  it("販売を止めているあいだは、案内の反応を記録しない。400 日で消す", async () => {
    const s = await completed(1);
    await setSalesPaused(true);
    expect(await event(s.hostKey, "viewed")).toBe(409);
    await setSalesPaused(false);
    expect(await event(s.hostKey, "viewed")).toBe(200);
    await db.exec(`update offer_records set day = '2020-01-01'`);
    expect(await cleanupOffers()).toBe(1);
  });
});

describe("特定商取引法に基づく表記", () => {
  it("効力日からは新しい商品と値段。前に申し込んだ方の扱いも書く", async () => {
    const html = renderToStaticMarkup(await Legal());
    expect(html).toContain("500 円（税込）");
    expect(html).not.toContain("1,000 円");
    expect(html).toContain("より前に「特典つきの応援」を申し込んだ方は");
    expect(html).not.toContain("受け付けを止めています");
  });
});
