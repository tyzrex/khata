import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicSplitView } from "@/components/public-split-view";
export const metadata: Metadata = { title: "Shared bill", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense fallback={<main className="mx-auto max-w-2xl px-4 py-8">Loading bill…</main>}><Bill params={params} /></Suspense>;
}
async function Bill({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicSplitView token={token} />;
}
