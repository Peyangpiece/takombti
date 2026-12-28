// お祝いの紙吹雪（かざり。読み上げない）。1 回だけはじけて消える（§4.11・§10.3）。
// 位置は決まった計算で出す（サーバーと端末で同じ絵になるように、乱数は使わない）
const COLORS = ["#4c6fff", "#ff5fa2", "#1fb57a", "#ff8a1f", "#ffd257"];
const COUNT = 26;

const PIECES = Array.from({ length: COUNT }, (_, i) => {
  // 黄金角でちらし、近くと遠くをまぜる
  const angle = i * 2.39996;
  const far = 0.55 + ((i * 7) % 10) / 22;
  return {
    ["--x" as string]: (Math.cos(angle) * 40 * far).toFixed(1),
    ["--y" as string]: (Math.sin(angle) * 34 * far - 12).toFixed(1),
    ["--r" as string]: `${(i % 2 ? 1 : -1) * (180 + ((i * 53) % 240))}deg`,
    ["--c" as string]: COLORS[i % COLORS.length],
    ["--d" as string]: `${(i % 5) * 18}ms`,
  };
});

export function Confetti() {
  return (
    <span className="confetti-burst" aria-hidden="true">
      {PIECES.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </span>
  );
}
