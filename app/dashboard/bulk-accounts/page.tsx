"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Loader2,
  Menu,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import Sidebar from "../Sidebar";
import Navbar1 from "../../components/Navbar1";
import TopBar from "../../components/TopBar";
import Footer from "../../components/Footer";
import supabaseClient from "@/lib/supabaseClient";
import { notifyFundsChanged } from "@/lib/fundsEvents";

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */

type Category = { id: number; title: string; slug: string; image?: string | null };
type Subcategory = { id: number; title: string; slug: string };
type Listing = {
  id: number;
  slug: string;
  title: string;
  price_ngn: number;
  available_stock: number;
  sold: number;
  category: { id: number; title: string } | null;
  subcategory: { id: number; title: string } | null;
};
type ListingDetail = Listing & { description: string };
type BulkOrder = {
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
type Tab = "shop" | "orders";

const naira = (n: number) => `₦${Number(n || 0).toLocaleString()}`;

async function authHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  return session ? { Authorization: `Bearer ${session.access_token}` } : {};
}

function copyText(text: string, label = "Copied") {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(label))
    .catch(() => toast.error("Could not copy"));
}

function downloadAccounts(accounts: string[], name: string) {
  const blob = new Blob([accounts.join("\n") + "\n"], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "accounts"}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function StatusBadge({ status }: { status: BulkOrder["status"] }) {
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

function AccountsBox({ accounts, name }: { accounts: string[]; name: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2">
        <span className="text-xs font-semibold text-gray-600">
          {accounts.length} account{accounts.length === 1 ? "" : "s"}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => copyText(accounts.join("\n"), "All accounts copied")}
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
          >
            <Copy className="h-3.5 w-3.5" /> Copy all
          </button>
          <button
            type="button"
            onClick={() => downloadAccounts(accounts, name)}
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
          >
            <Download className="h-3.5 w-3.5" /> .txt
          </button>
        </div>
      </div>
      <ul className="max-h-72 divide-y divide-gray-200 overflow-y-auto font-mono text-xs">
        {accounts.map((acc, i) => (
          <li key={i} className="flex items-center justify-between gap-2 px-3 py-1.5">
            <span className="break-all text-gray-800">{acc}</span>
            <button
              type="button"
              aria-label="Copy account"
              onClick={() => copyText(acc)}
              className="shrink-0 rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-800"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                                */
/* ------------------------------------------------------------------ */

export default function BulkAccountsPage() {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("shop");

  // catalogue
  const [enabled, setEnabled] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [subcategoryId, setSubcategoryId] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  /** Last listings response, tagged with the query it answers so stale results never show. */
  const [loaded, setLoaded] = useState<{ key: string; listings: Listing[]; error: string | null } | null>(
    null,
  );
  const [reloadTick, setReloadTick] = useState(0);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<"popular" | "price_asc" | "price_desc" | "stock">("popular");
  const [flatFee, setFlatFee] = useState(0);

  // buy modal
  const [selected, setSelected] = useState<ListingDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [buying, setBuying] = useState(false);
  const [delivered, setDelivered] = useState<{ title: string; accounts: string[] } | null>(null);

  // orders
  const [orders, setOrders] = useState<BulkOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [openOrder, setOpenOrder] = useState<number | null>(null);

  const handleSidebarChange = async (key: string) => {
    if (key === "sign-out") {
      await supabaseClient.auth.signOut();
      router.push("/login");
    }
  };

  /* ---------------- data loading ---------------- */

  useEffect(() => {
    (async () => {
      setLoadingCategories(true);
      try {
        const res = await fetch("/api/bulk-accounts/categories", { headers: await authHeaders() });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Failed to load categories");
        setEnabled(data.enabled !== false);
        setCategories(data.categories || []);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to load categories");
      } finally {
        setLoadingCategories(false);
      }
    })();
  }, []);

  // Debounce typed search so each keystroke isn't a catalogue request.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 500);
    return () => clearTimeout(t);
  }, [searchInput]);

  /** Switching category clears the subcategory pick in the same render. */
  const selectCategory = (id: number | null) => {
    setCategoryId(id);
    setSubcategories([]);
    setSubcategoryId(null);
  };

  useEffect(() => {
    if (!categoryId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/bulk-accounts/categories?id=${categoryId}`, {
          headers: await authHeaders(),
        });
        const data = await res.json();
        if (res.ok && !cancelled) setSubcategories(data.subcategories || []);
      } catch {
        /* subcategory chips are optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [categoryId]);

  // A category or a 2+ character search is required before anything is fetched.
  const hasQuery = Boolean(categoryId) || search.length >= 2;
  const listingsKey = hasQuery ? `${categoryId || 0}:${subcategoryId || 0}:${search}` : null;

  useEffect(() => {
    if (!listingsKey) return;
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams();
        if (categoryId) params.set("category_id", String(categoryId));
        if (subcategoryId) params.set("subcategory_id", String(subcategoryId));
        if (search.length >= 2) params.set("search", search);
        const res = await fetch(`/api/bulk-accounts/listings?${params}`, { headers: await authHeaders() });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(data.message || "Failed to load products");
        setEnabled(data.enabled !== false);
        setFlatFee(Number(data.flat_fee_ngn) || 0);
        setLoaded({ key: listingsKey, listings: data.listings || [], error: null });
      } catch (e) {
        if (cancelled) return;
        setLoaded({
          key: listingsKey,
          listings: [],
          error: e instanceof Error ? e.message : "Failed to load products",
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [listingsKey, categoryId, subcategoryId, search, reloadTick]);

  const current = loaded && loaded.key === listingsKey ? loaded : null;
  const listings = useMemo(() => current?.listings ?? [], [current]);
  const listingsError = current?.error ?? null;
  const loadingListings = hasQuery && !current;

  /** Retry after an error: show the spinner again while it reloads. */
  const retryListings = () => {
    setLoaded(null);
    setReloadTick((t) => t + 1);
  };
  /** Refresh stock in the background (e.g. after a purchase) without blanking the list. */
  const refreshListings = () => setReloadTick((t) => t + 1);

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const res = await fetch("/api/bulk-accounts/orders", { headers: await authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to load orders");
      setOrders(data.orders || []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load orders");
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  const openTab = (next: Tab) => {
    setTab(next);
    if (next === "orders") void loadOrders();
  };

  const visibleListings = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = listings.filter((l) => !q || l.title.toLowerCase().includes(q));
    const sorted = [...list];
    if (sort === "price_asc") sorted.sort((a, b) => a.price_ngn - b.price_ngn);
    if (sort === "price_desc") sorted.sort((a, b) => b.price_ngn - a.price_ngn);
    if (sort === "stock") sorted.sort((a, b) => b.available_stock - a.available_stock);
    // Out-of-stock items sink to the bottom whatever the sort.
    sorted.sort((a, b) => Number(b.available_stock > 0) - Number(a.available_stock > 0));
    return sorted;
  }, [listings, filter, sort]);

  /* ---------------- buying ---------------- */

  const openListing = async (l: Listing) => {
    setSelected({ ...l, description: "" });
    setQuantity("1");
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/bulk-accounts/listing?slug=${encodeURIComponent(l.slug)}`, {
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.listing) {
        setSelected(data.listing);
        setFlatFee(Number(data.flat_fee_ngn) || 0);
      }
    } catch {
      /* the list row already has what's needed to buy */
    } finally {
      setLoadingDetail(false);
    }
  };

  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const total = selected ? selected.price_ngn * qty + (qty > 0 ? flatFee : 0) : 0;
  const qtyInvalid = !selected || qty < 1 || qty > selected.available_stock;

  const confirmPurchase = async () => {
    if (!selected || qtyInvalid || buying) return;
    setBuying(true);
    try {
      const res = await fetch("/api/bulk-accounts/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ slug: selected.slug, quantity: qty, expected_total: total }),
      });
      const data = await res.json();
      if (typeof data.new_balance === "number") notifyFundsChanged(data.new_balance);

      if (res.ok && data.success) {
        toast.success("Purchase successful");
        setDelivered({ title: selected.title, accounts: data.accounts || [] });
        setSelected(null);
        refreshListings();
        return;
      }
      if (res.status === 202 && data.processing) {
        toast(data.message, { icon: "⏳", duration: 7000 });
        setSelected(null);
        openTab("orders");
        return;
      }
      if (data.code === "price_changed" && typeof data.total === "number") {
        toast.error(data.message, { duration: 6000 });
        void openListing(selected);
        return;
      }
      if (data.code === "insufficient_funds") {
        toast.error(data.message);
        return;
      }
      toast.error(data.message || "Purchase failed");
    } catch {
      toast.error("Network error. Check My Bulk Orders before trying again.");
    } finally {
      setBuying(false);
    }
  };

  /* ---------------- render ---------------- */

  const selectedCategory = categories.find((c) => c.id === categoryId) || null;

  return (
    <div className="min-h-screen bg-[#e4e9ee] text-foreground">
      <TopBar />
      <Navbar1 />

      {/* Mobile top bar */}
      <div className="md:hidden sticky top-0 z-30 bg-[#e4e9ee]/80 backdrop-blur">
        <div className="max-w-[1200px] mx-auto px-4 py-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="Open menu"
            className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 shadow-sm"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
            Menu
          </button>
          <span className="text-base font-semibold text-gray-900">Bulk Accounts</span>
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

        <div className="flex-1 min-w-0 flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h1 className="text-xl md:text-2xl font-semibold text-gray-900 flex items-center gap-2">
              <Boxes className="h-6 w-6 text-[#F87D1F]" />
              Bulk Accounts
            </h1>
            <div className="inline-flex rounded-lg border border-gray-300 bg-white p-1 text-sm font-medium">
              {(
                [
                  ["shop", "Shop", ShoppingBag],
                  ["orders", "My Bulk Orders", Package],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => openTab(key)}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors",
                    tab === key ? "bg-[#F87D1F] text-white" : "text-gray-700 hover:bg-orange-50",
                  ].join(" ")}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {!enabled && (
            <div className="rounded-xl border border-yellow-300 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
              Bulk accounts are paused right now. Please check back later.
            </div>
          )}

          {tab === "shop" && enabled && (
            <>
              {/* Search */}
              <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-[0_6px_24px_rgba(0,0,0,0.08)]">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search all accounts (e.g. Gmail, Facebook USA, Instagram aged)…"
                    className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-10 text-sm focus:border-[#F87D1F] focus:outline-none"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchInput("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Categories */}
                <div className="mt-4">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Categories
                  </div>
                  {loadingCategories ? (
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading categories…
                    </div>
                  ) : categories.length === 0 ? (
                    <p className="text-sm text-gray-500">No categories available.</p>
                  ) : (
                    <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
                      {categories.map((c) => {
                        const active = c.id === categoryId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => selectCategory(active ? null : c.id)}
                            className={[
                              "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
                              active
                                ? "border-[#F87D1F] bg-[#F87D1F] text-white"
                                : "border-gray-300 bg-white text-gray-700 hover:border-[#F87D1F] hover:text-[#F87D1F]",
                            ].join(" ")}
                          >
                            {c.image && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={c.image} alt="" className="h-4 w-4 rounded-sm object-contain" />
                            )}
                            {c.title}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {subcategories.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSubcategoryId(null)}
                      className={[
                        "rounded-md border px-2.5 py-1 text-xs font-medium",
                        subcategoryId === null
                          ? "border-[#194572] bg-[#194572] text-white"
                          : "border-gray-300 text-gray-700 hover:bg-gray-50",
                      ].join(" ")}
                    >
                      All {selectedCategory?.title}
                    </button>
                    {subcategories.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSubcategoryId(s.id)}
                        className={[
                          "rounded-md border px-2.5 py-1 text-xs font-medium",
                          subcategoryId === s.id
                            ? "border-[#194572] bg-[#194572] text-white"
                            : "border-gray-300 text-gray-700 hover:bg-gray-50",
                        ].join(" ")}
                      >
                        {s.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Listings */}
              <div className="rounded-xl border border-gray-200 bg-white shadow-[0_6px_24px_rgba(0,0,0,0.08)]">
                <div className="flex flex-col gap-2 border-b border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm font-semibold text-gray-800">
                    {categoryId || search.length >= 2
                      ? `${visibleListings.length} product${visibleListings.length === 1 ? "" : "s"}`
                      : "Products"}
                  </div>
                  {listings.length > 0 && (
                    <div className="flex gap-2">
                      <input
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        placeholder="Filter results…"
                        className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm sm:w-48"
                      />
                      <select
                        value={sort}
                        onChange={(e) => setSort(e.target.value as typeof sort)}
                        className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
                      >
                        <option value="popular">Popular</option>
                        <option value="price_asc">Price: low → high</option>
                        <option value="price_desc">Price: high → low</option>
                        <option value="stock">Most stock</option>
                      </select>
                    </div>
                  )}
                </div>

                {loadingListings ? (
                  <div className="flex items-center justify-center gap-2 p-10 text-sm text-gray-500">
                    <Loader2 className="h-5 w-5 animate-spin text-[#F87D1F]" /> Loading products…
                  </div>
                ) : listingsError ? (
                  <div className="flex flex-col items-center gap-3 p-10 text-sm text-gray-600">
                    {listingsError}
                    <button
                      type="button"
                      onClick={retryListings}
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 px-3 py-1.5 text-sm"
                    >
                      <RefreshCw className="h-4 w-4" /> Retry
                    </button>
                  </div>
                ) : !categoryId && search.length < 2 ? (
                  <div className="p-10 text-center text-sm text-gray-500">
                    Pick a category or search to see available accounts.
                  </div>
                ) : visibleListings.length === 0 ? (
                  <div className="p-10 text-center text-sm text-gray-500">No products found.</div>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {visibleListings.map((l) => {
                      const out = l.available_stock <= 0;
                      return (
                        <li
                          key={l.id}
                          className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-gray-900">{l.title}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                              {l.category && <span>{l.category.title}</span>}
                              {l.subcategory && <span>· {l.subcategory.title}</span>}
                              <span className={out ? "font-semibold text-red-600" : "font-semibold text-green-700"}>
                                {out ? "Out of stock" : `${l.available_stock.toLocaleString()} in stock`}
                              </span>
                              {l.sold > 0 && <span>{l.sold.toLocaleString()} sold</span>}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <div className="text-right">
                              <div className="text-base font-semibold text-[#194572]">{naira(l.price_ngn)}</div>
                              <div className="text-[11px] text-gray-500">per account</div>
                            </div>
                            <button
                              type="button"
                              disabled={out}
                              onClick={() => void openListing(l)}
                              className="rounded-lg bg-[#F87D1F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e06b10] disabled:cursor-not-allowed disabled:bg-gray-300"
                            >
                              Buy
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}

          {tab === "orders" && (
            <div className="rounded-xl border border-gray-200 bg-white shadow-[0_6px_24px_rgba(0,0,0,0.08)]">
              <div className="flex items-center justify-between border-b border-gray-200 p-4">
                <span className="text-sm font-semibold text-gray-800">My Bulk Orders</span>
                <button
                  type="button"
                  onClick={() => void loadOrders()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 px-3 py-1.5 text-sm"
                >
                  <RefreshCw className={`h-4 w-4 ${loadingOrders ? "animate-spin" : ""}`} /> Refresh
                </button>
              </div>
              {loadingOrders && orders.length === 0 ? (
                <div className="flex items-center justify-center gap-2 p-10 text-sm text-gray-500">
                  <Loader2 className="h-5 w-5 animate-spin text-[#F87D1F]" /> Loading orders…
                </div>
              ) : orders.length === 0 ? (
                <div className="p-10 text-center text-sm text-gray-500">You have no bulk orders yet.</div>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {orders.map((o) => {
                    const open = openOrder === o.id;
                    const accounts = Array.isArray(o.accounts) ? o.accounts : [];
                    return (
                      <li key={o.id} className="p-4">
                        <button
                          type="button"
                          onClick={() => setOpenOrder(open ? null : o.id)}
                          className="flex w-full items-start justify-between gap-3 text-left"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-gray-900">{o.listing_title}</div>
                            <div className="mt-1 text-xs text-gray-500">
                              #{o.id} · {o.quantity} × · {naira(o.amount_ngn)} ·{" "}
                              {new Date(o.created_at).toLocaleString()}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <StatusBadge status={o.status} />
                            {open ? (
                              <ChevronUp className="h-4 w-4 text-gray-500" />
                            ) : (
                              <ChevronDown className="h-4 w-4 text-gray-500" />
                            )}
                          </div>
                        </button>
                        {open && (
                          <div className="mt-3">
                            {o.status === "completed" && accounts.length > 0 ? (
                              <AccountsBox accounts={accounts} name={o.listing_title} />
                            ) : o.status === "refunded" ? (
                              <p className="text-sm text-blue-700">{o.error_message}</p>
                            ) : (
                              <p className="text-sm text-yellow-700">
                                Still processing — refresh in a minute. You won&apos;t be charged twice.
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Buy modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4">
              <div>
                <h2 className="font-semibold text-gray-900">{selected.title}</h2>
                <p className="mt-0.5 text-xs text-gray-500">
                  {[selected.category?.title, selected.subcategory?.title].filter(Boolean).join(" · ")}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => !buying && setSelected(null)}
                className="rounded-md p-1 text-gray-500 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-4">
              {loadingDetail ? (
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading details…
                </div>
              ) : (
                selected.description && (
                  <div className="max-h-48 overflow-y-auto whitespace-pre-line rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
                    {selected.description}
                  </div>
                )
              )}

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border border-gray-200 p-3">
                  <div className="text-xs text-gray-500">Price per account</div>
                  <div className="font-semibold text-[#194572]">{naira(selected.price_ngn)}</div>
                </div>
                <div className="rounded-lg border border-gray-200 p-3">
                  <div className="text-xs text-gray-500">In stock</div>
                  <div className="font-semibold">{selected.available_stock.toLocaleString()}</div>
                </div>
              </div>

              <label className="block text-sm">
                <span className="font-medium text-gray-700">Quantity</span>
                <input
                  type="number"
                  min={1}
                  max={selected.available_stock}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 focus:border-[#F87D1F] focus:outline-none"
                />
                {qty > selected.available_stock && (
                  <span className="mt-1 block text-xs text-red-600">
                    Only {selected.available_stock} available.
                  </span>
                )}
              </label>

              <div className="rounded-lg bg-[#194572] p-3 text-white">
                <div className="flex justify-between text-sm opacity-90">
                  <span>
                    {qty || 0} × {naira(selected.price_ngn)}
                  </span>
                  <span>{naira(selected.price_ngn * qty)}</span>
                </div>
                {flatFee > 0 && qty > 0 && (
                  <div className="mt-1 flex justify-between text-sm opacity-90">
                    <span>Service fee</span>
                    <span>{naira(flatFee)}</span>
                  </div>
                )}
                <div className="mt-2 flex justify-between border-t border-white/20 pt-2 font-semibold">
                  <span>Total</span>
                  <span>{naira(total)}</span>
                </div>
              </div>

              <p className="text-xs text-gray-500">
                Accounts are delivered instantly after payment and saved under My Bulk Orders.
              </p>

              <button
                type="button"
                disabled={qtyInvalid || buying}
                onClick={() => void confirmPurchase()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#F87D1F] py-3 font-semibold text-white hover:bg-[#e06b10] disabled:cursor-not-allowed disabled:bg-gray-300"
              >
                {buying ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                {buying ? "Processing…" : `Pay ${naira(total)}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delivery modal */}
      {delivered && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-6 w-6 text-green-600" />
                <div>
                  <h2 className="font-semibold text-gray-900">Your accounts are ready</h2>
                  <p className="text-xs text-gray-500">{delivered.title}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDelivered(null)}
                className="rounded-md p-1 text-gray-500 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 p-4">
              <AccountsBox accounts={delivered.accounts} name={delivered.title} />
              <p className="text-xs text-gray-500">
                Save these now. You can also find them anytime under My Bulk Orders.
              </p>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
