import type { Metadata } from "next";
import { QuickSplitView } from "@/components/quick-split-view";
export const metadata: Metadata = { title: "Quick split" };
export default function Page() { return <QuickSplitView />; }
