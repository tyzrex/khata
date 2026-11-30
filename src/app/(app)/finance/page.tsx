import type { Metadata } from "next";
import { FinanceView } from "@/components/finance-view";
export const metadata: Metadata = { title: "Planning and reconciliation" };
export default function Page() {
  return <FinanceView />;
}
