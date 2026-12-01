import type { Metadata } from "next";
import { GroceriesPage } from "./view";

export const metadata: Metadata = { title: "Groceries" };

export default function Page() {
  return <GroceriesPage />;
}
