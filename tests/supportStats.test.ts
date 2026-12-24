// 前の「応援のお願い」の記録の集計（仕様書 §4.11）。新しくは記録しないので、残っている記録を直接入れて確かめる
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPgliteDb, migrate, setDbForTest, type Db } from "../src/lib/db";
import { cleanupSupport, summarizeSupport } from "../src/lib/supportStats";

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
  await db.exec("delete from payments; delete from support_records;");
});
afterAll(async () => {
  await db.close();
});

describe("前の応援のお願いの集計", () => {
  it("応援するを押したか × 支払ったか の 4 通りと、閉じた・支払いのページだけ開いた、を数える", async () => {
    await db.exec(`insert into support_records (id, day, gift_at, closed_at, checkout_at, paid_at) values
      ('a', current_date, now(), null, now(), now()),
      ('b', current_date, now(), null, now(), null),
      ('c', current_date, null, now(), null, null),
      ('d', current_date, null, null, null, null)`);
    expect(await summarizeSupport(null)).toMatchObject({
      seen: 4,
      giftPaid: 1,
      giftUnpaid: 1,
      noGiftPaid: 0,
      noGiftUnpaid: 2,
      closed: 1,
      checkoutUnpaid: 1,
    });
  });

  it("金額ごとの件数と合計には、返金した支払いと、新しい商品の支払いを入れない", async () => {
    await db.exec(`insert into payments (session_id, amount, refunded_at, product) values
      ('p1', 300, null, null), ('p2', 500, null, null), ('p3', 500, null, null),
      ('p4', 1000, now(), null), ('p5', 500, null, 'analysis')`);
    const s = await summarizeSupport(null);
    expect(s.amounts).toEqual([
      { amount: 300, count: 1 },
      { amount: 500, count: 2 },
    ]);
    expect(s.total).toBe(1300);
  });

  it("400 日より前の記録は消す", async () => {
    await db.exec(
      `insert into support_records (id, day) values ('old', '2020-01-01'), ('new', current_date)`,
    );
    expect(await cleanupSupport()).toBe(1);
    expect((await summarizeSupport(null)).seen).toBe(1);
  });
});
