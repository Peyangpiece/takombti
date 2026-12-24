// 返事を返したあとに済ませる仕事（通知を送るなど）。失敗しても、返事には響かせない。
// Cloudflare では返事を返したあとに動かし、利用者を待たせない。ほかの環境では済むまで待つ
import { isCloudflareWorkers } from "./db";

export async function afterResponse(
  task: Promise<unknown>,
  label: string,
): Promise<void> {
  const safe = task.catch((e) => {
    console.error(`${label} に失敗しました`, e);
  });
  if (isCloudflareWorkers()) {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    getCloudflareContext().ctx.waitUntil(safe);
    return;
  }
  await safe;
}
