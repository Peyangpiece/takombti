// 「コピー」のボタンの文字。押すと、しるしと「コピーした！」に入れかわる（§10.3）。
// 2 つの文字を同じ場所に重ねて置くので、入れかわってもボタンの大きさが変わらない
export function CopyLabel({
  copied,
  children,
}: {
  copied: boolean;
  children: string;
}) {
  return (
    <span className="swap" data-on={copied || undefined}>
      <span aria-hidden={copied || undefined}>{children}</span>
      <span aria-hidden={!copied || undefined}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 8.5 6.5 12 13 4.5" pathLength="1" />
        </svg>
        コピーした！
      </span>
    </span>
  );
}
