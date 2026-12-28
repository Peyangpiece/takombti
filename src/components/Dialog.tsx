"use client";
// 確かめの小窓（仕様書 §10.3）。下から上がって出て、閉じるときは短く消える。
// フォーカスの囲い込みと Esc は useDialogFocus が受け持つ
import { useEffect, useState } from "react";
import { useDialogFocus } from "../lib/client";

// globals.css の .dialog-backdrop.leaving の長さと合わせる
const LEAVE_MS = 160;

export function Dialog({
  open,
  onClose,
  labelledBy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: React.ReactNode;
}) {
  const ref = useDialogFocus<HTMLDivElement>(open, onClose);
  // 閉じたあとも、消える動きが終わるまでのあいだだけ描いておく
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const leaving = shown && !open;
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setShown(false), LEAVE_MS);
    return () => clearTimeout(t);
  }, [leaving]);

  if (!open && !shown) return null;
  return (
    <div
      className={`dialog-backdrop${leaving ? " leaving" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      inert={leaving}
      ref={ref}
    >
      <div className="dialog stack">{children}</div>
    </div>
  );
}
