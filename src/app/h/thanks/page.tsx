import type { Metadata } from "next";
import { ThanksPage } from "./ThanksPage";

export const metadata: Metadata = {
  title: "支払いの確認",
  robots: { index: false },
};

export default function Page() {
  return <ThanksPage />;
}
