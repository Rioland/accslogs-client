"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Boxes, ChevronDown, ChevronUp, Loader2, Package, RefreshCw, Search, ShoppingBag, X } from "lucide-react";
import toast from "react-hot-toast";
import {
  AccountsBox,
  BulkShell,
  StatusBadge,
  authHeaders,
  naira,
  productHref,
  shortDate,
  type BulkOrder,
  type Category,
  type Listing,
  type Subcategory,
} from "./shared";

type Tab = "shop" | "orders";

/** Horizontal, swipeable chip row on phones; wraps normally from `sm` up. */
const chipRowMobile =
  "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:px-0";

async function fetchOrders(): Promise<BulkOrder[]> {
  const res = await fetch("/api/bulk-accounts/orders", { headers: await authHeaders() });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to load orders");
  return data.orders || [];
}

/* ------------------------------------------------------------------ */
/*  Page                                                                */
/* ------------------------------------------------------------------ */

// useSearchParams needs a Suspense boundary for Next to prerender the page.
export default function BulkAccountsPage() {
  return (
    <Suspense>
      <BulkAccountsShop />
    </Suspense>
  );
}

function BulkAccountsShop() {
  // ?tab=orders (linked from the product page after a purchase) opens My Bulk Orders.
  const openOrdersFirst = useSearchParams().get("tab") === "orders";
  const [tab, setTab] = useState<Tab>(openOrdersFirst ? "orders" : "shop");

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

  // orders
  const [orders, setOrders] = useState<BulkOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(openOrdersFirst);
  const [openOrder, setOpenOrder] = useState<number | null>(null);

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

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      setOrders(await fetchOrders());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load orders");
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  // Opened with ?tab=orders: load them once (state is only set after the request returns).
  useEffect(() => {
    if (!openOrdersFirst) return;
    let cancelled = false;
    fetchOrders()
      .then((list) => !cancelled && setOrders(list))
      .catch((e) => !cancelled && toast.error(e instanceof Error ? e.message : "Failed to load orders"))
      .finally(() => !cancelled && setLoadingOrders(false));
    return () => {
      cancelled = true;
    };
  }, [openOrdersFirst]);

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

  /* ---------------- render ---------------- */

  const selectedCategory = categories.find((c) => c.id === categoryId) || null;

  return (
    <BulkShell>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {/* On phones the sticky bar above already shows the page title. */}
            <h1 className="hidden md:flex text-xl md:text-2xl font-semibold text-gray-900 items-center gap-2">
              <Boxes className="h-6 w-6 text-[#F87D1F]" />
              Bulk Accounts
            </h1>
            <div className="grid w-full grid-cols-2 rounded-lg border border-gray-300 bg-white p-1 text-sm font-medium sm:inline-flex sm:w-auto">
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
                    "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 transition-colors sm:py-1.5",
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
                  {/* 16px text on phones: iOS zooms the page into any smaller input on focus. */}
                  <input
                    type="search"
                    enterKeyHint="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search all accounts…"
                    className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-10 text-base focus:border-[#F87D1F] focus:outline-none sm:text-sm [&::-webkit-search-cancel-button]:hidden"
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
                    <div className={`${chipRowMobile} sm:max-h-48 sm:overflow-y-auto`}>
                      {categories.map((c) => {
                        const active = c.id === categoryId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => selectCategory(active ? null : c.id)}
                            className={[
                              "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 py-2 text-sm transition-colors sm:py-1.5",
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
                  <div className={`mt-3 ${chipRowMobile}`}>
                    <button
                      type="button"
                      onClick={() => setSubcategoryId(null)}
                      className={[
                        "shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium sm:px-2.5 sm:py-1",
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
                          "shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium sm:px-2.5 sm:py-1",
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
                    <div className="grid grid-cols-2 gap-2 sm:flex">
                      {/* Even halves on phones so neither control gets squeezed. */}
                      <input
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        placeholder="Filter results…"
                        className="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-base sm:w-48 sm:py-1.5 sm:text-sm"
                      />
                      <select
                        value={sort}
                        onChange={(e) => setSort(e.target.value as typeof sort)}
                        className="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2 py-2 text-base sm:w-auto sm:py-1.5 sm:text-sm"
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
                            <Link
                              href={productHref(l.slug)}
                              className="font-medium text-gray-900 hover:text-[#194572] hover:underline [overflow-wrap:anywhere]"
                            >
                              {l.title}
                            </Link>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                              {(l.category || l.subcategory) && (
                                <span>
                                  {[l.category?.title, l.subcategory?.title].filter(Boolean).join(" · ")}
                                </span>
                              )}
                              <span className={out ? "font-semibold text-red-600" : "font-semibold text-green-700"}>
                                {out ? "Out of stock" : `${l.available_stock.toLocaleString()} in stock`}
                              </span>
                              {l.sold > 0 && <span>{l.sold.toLocaleString()} sold</span>}
                            </div>
                          </div>
                          {/* Phones: price left, Buy right, full row. Desktop: grouped on the right. */}
                          <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                            <div className="sm:text-right">
                              <div className="text-base font-semibold text-[#194572]">{naira(l.price_ngn)}</div>
                              <div className="text-[11px] text-gray-500">per account</div>
                            </div>
                            {out ? (
                              <span className="min-w-[96px] cursor-not-allowed rounded-lg bg-gray-300 px-5 py-2.5 text-center text-sm font-semibold text-white sm:min-w-0 sm:px-4 sm:py-2">
                                Buy
                              </span>
                            ) : (
                              <Link
                                href={productHref(l.slug)}
                                className="min-w-[96px] rounded-lg bg-[#F87D1F] px-5 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#e06b10] sm:min-w-0 sm:px-4 sm:py-2"
                              >
                                Buy
                              </Link>
                            )}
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
                          aria-expanded={open}
                          onClick={() => setOpenOrder(open ? null : o.id)}
                          className="flex w-full items-start justify-between gap-3 text-left"
                        >
                          {/* Title takes the full width; status sits with the details below it,
                              so long product names don't get squeezed on phones. */}
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-gray-900 [overflow-wrap:anywhere]">{o.listing_title}</div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
                              <StatusBadge status={o.status} />
                              <span>
                                {o.quantity} × · <span className="font-semibold text-gray-700">{naira(o.amount_ngn)}</span>
                              </span>
                              <span>
                                #{o.id} · {shortDate(o.created_at)}
                              </span>
                            </div>
                          </div>
                          <span className="mt-0.5 shrink-0 rounded-md p-1 text-gray-500">
                            {open ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                          </span>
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
    </BulkShell>
  );
}
