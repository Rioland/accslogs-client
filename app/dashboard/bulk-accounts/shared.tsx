"use client";

/* Shared by the Bulk Accounts shop (page.tsx) and product page ([slug]/page.tsx). */

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Copy, Download, Menu, X } from "lucide-react";
import toast from "react-hot-toast";
import Sidebar from "../Sidebar";
import Navbar1 from "../../components/Navbar1";
import TopBar from "../../components/TopBar";
import Footer from "../../components/Footer";
import supabaseClient from "@/lib/supabaseClient";
import type { DescBlock } from "@/lib/descriptionBlocks";

/* ---------------- types ---------------- */

export type Category = { id: number; title: string; slug: string; image?: string | null };
export type Subcategory = { id: number; title: string; slug: string };
export type Listing = {
  id: number;
  slug: string;
  title: string;
  price_ngn: number;
  available_stock: number;
  sold: number;
  category: { id: number; title: string } | null;
  subcategory: { id: number; title: string } | null;
};
export type ListingDetail = Listing & { description: string; blocks?: DescBlock[] };
export type BulkOrder = {
  id: number;
  listing_title: string;
  category_title: string | null;
  subcategory_title: string | null;
  quantity: number;
  amount_ngn: number;
  status: "pending" | "processing" | "completed" | "refunded";
  accounts: string[] | null;
  error_message: string | null;
  created_at: string;
};

/* ---------------- helpers ---------------- */

export const naira = (n: number) => `₦${Number(n || 0).toLocaleString()}`;
/** "Dec 4, 2026, 9:14 PM" — shorter than the default and fits on one line on phones. */
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export const productHref = (slug: string) => `/dashboard/bulk-accounts/${encodeURIComponent(slug)}`;

export async function authHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  return session ? { Authorization: `Bearer ${session.access_token}` } : {};
}

export function copyText(text: string, label = "Copied") {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(label))
    .catch(() => toast.error("Could not copy"));
}

export function downloadAccounts(accounts: string[], name: string) {
  const blob = new Blob([accounts.join("\n") + "\n"], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "accounts"}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------------- small components ---------------- */

export function StatusBadge({ status }: { status: BulkOrder["status"] }) {
  const map: Record<BulkOrder["status"], string> = {
    completed: "bg-green-100 text-green-700 border-green-300",
    pending: "bg-yellow-100 text-yellow-700 border-yellow-300",
    processing: "bg-yellow-100 text-yellow-700 border-yellow-300",
    refunded: "bg-blue-100 text-blue-700 border-blue-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${map[status]}`}
    >
      {status === "pending" ? "processing" : status}
    </span>
  );
}

export function AccountsBox({ accounts, name }: { accounts: string[]; name: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2">
        <span className="text-xs font-semibold text-gray-600">
          {accounts.length} account{accounts.length === 1 ? "" : "s"}
        </span>
        <div className="flex gap-2">
          {/* Larger on phones so they're easy to tap. */}
          <button
            type="button"
            onClick={() => copyText(accounts.join("\n"), "All accounts copied")}
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 sm:px-2 sm:py-1"
          >
            <Copy className="h-3.5 w-3.5" /> Copy all
          </button>
          <button
            type="button"
            onClick={() => downloadAccounts(accounts, name)}
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 sm:px-2 sm:py-1"
          >
            <Download className="h-3.5 w-3.5" /> .txt
          </button>
        </div>
      </div>
      <ul className="max-h-72 divide-y divide-gray-200 overflow-y-auto overscroll-contain font-mono text-xs">
        {accounts.map((acc, i) => (
          <li key={i} className="flex items-center justify-between gap-2 py-1 pl-3 pr-1.5 sm:py-1.5 sm:pr-3">
            <span className="min-w-0 break-all text-gray-800">{acc}</span>
            <button
              type="button"
              aria-label="Copy account"
              onClick={() => copyText(acc)}
              className="shrink-0 rounded p-2.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800 sm:p-1"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- page shell ---------------- */

/** Dashboard chrome for Bulk Accounts pages: top bars, sidebar, phone menu, footer. */
export function BulkShell({ children, mobileTitle = "Bulk Accounts" }: { children: ReactNode; mobileTitle?: string }) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSidebarChange = async (key: string) => {
    if (key === "sign-out") {
      await supabaseClient.auth.signOut();
      router.push("/login");
    }
  };

  return (
    <div className="min-h-screen bg-[#e4e9ee] text-foreground">
      <TopBar />
      <Navbar1 />

      {/* Mobile top bar */}
      <div className="md:hidden sticky top-0 z-30 bg-[#e4e9ee]/80 backdrop-blur">
        <div className="max-w-[1200px] mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            aria-label="Open menu"
            className="inline-flex shrink-0 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 shadow-sm"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
            Menu
          </button>
          <span className="truncate text-base font-semibold text-gray-900">{mobileTitle}</span>
        </div>
      </div>

      <div className="max-w-[1200px] w-full mx-auto flex gap-6 py-4 md:py-6 px-4 md:px-6">
        <div className="hidden md:block md:shrink-0">
          <Sidebar activeKey="bulk-accounts" onChange={handleSidebarChange} />
        </div>

        {mobileOpen && (
          <div className="md:hidden">
            <div className="fixed inset-0 z-40 bg-black/40" aria-hidden onClick={() => setMobileOpen(false)} />
            <div className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85%] p-2">
              <div className="rounded-xl bg-white shadow-2xl ring-1 ring-black/10 h-full overflow-y-auto">
                <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
                  <span className="text-base font-semibold text-gray-900">Menu</span>
                  <button
                    type="button"
                    aria-label="Close menu"
                    className="inline-flex items-center rounded-md border border-gray-300 bg-white p-2 text-gray-700"
                    onClick={() => setMobileOpen(false)}
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="p-2">
                  <Sidebar
                    activeKey="bulk-accounts"
                    onChange={(key) => {
                      void handleSidebarChange(key);
                      setMobileOpen(false);
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 min-w-0 flex flex-col gap-4">{children}</div>
      </div>

      <Footer />
    </div>
  );
}
