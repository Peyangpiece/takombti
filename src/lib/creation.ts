// 新しい診断の作成だけを止めるスイッチ（仕様書 §8.4）。大量に作られたときなどに、運営者が /admin で切りかえる。
// 止めているあいだも、すでにある診断への回答・結果の表示は、これまでどおり使える
import { getDb } from "./db";

export async function isCreationPaused(): Promise<boolean> {
  const db = await getDb();
  const { rows } = await db.query(
    `select 1 from schema_meta where id = 1 and create_paused_at is not null`,
  );
  return rows.length > 0;
}

export async function setCreationPaused(
  on: boolean,
  now = new Date(),
): Promise<void> {
  const db = await getDb();
  await db.query(
    on
      ? `update schema_meta set create_paused_at = coalesce(create_paused_at, $1::timestamptz) where id = 1`
      : `update schema_meta set create_paused_at = null where id = 1 and $1::timestamptz is not null`,
    [now],
  );
}
