"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Loader2,
  Minus,
  Plus,
  RefreshCcw,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Wallet,
  Zap,
} from "lucide-react";
import toast from "react-hot-toast";
import { notifyFundsChanged } from "@/lib/fundsEvents";
import DescriptionView from "../DescriptionView";
import { AccountsBox, BulkShell, authHeaders, naira, type ListingDetail } from "../shared";

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string; httpStatus?: number }
  | { status: "ready"; listing: ListingDetail; flatFee: number };

type Result = { kind: "delivered"; accounts: string[]; quantity: number } | { kind: "processing"; message: string };

const ORDERS_HREF = "/dashboard/bulk-accounts?tab=orders";
const QUICK_QUANTITIES = [5, 10, 25, 50, 100];

/** Shown at the top of every product page, before the description. */
function Disclaimer() {
  return (
    <div role="note" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
      <div className="min-w-0 text-sm leading-relaxed">
        <p className="font-semibold">Disclaimer: for lawful use only</p>
        <p className="mt-1">
          Accounts purchased on Topnotchlogs must not be used for any illegal activity, including fraud, scams,
          impersonation, harassment or spam. Topnotchlogs will not be held responsible for any illegal use of
          accounts bought on this platform. By purchasing, you accept full responsibility for how you use them.
        </p>
      </div>
    </div>
  );
}

export default function BulkProductPage() {
  const params = useParams<{ slug: string }>();
  const slug = decodeURIComponent(String(params?.slug ?? ""));

  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [reloadTick, setReloadTick] = useState(0);
  const [quantity, setQuantity] = useState("1");
  const [buying, setBuying] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [buyCardVisible, setBuyCardVisible] = useState(false);
  const buyCardRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  /* ---------------- data ---------------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/bulk-accounts/listing?slug=${encodeURIComponent(slug)}`, {
          headers: await authHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.listing) {
          setState({
            status: "error",
            httpStatus: res.status,
            message:
              res.status === 401
                ? "Please log in to view this product."
                : res.status === 404
                  ? "This product isn't available any more."
                  : data.message || "Could not load this product.",
          });
          return;
        }
        setState({ status: "ready", listing: data.listing, flatFee: Number(data.flat_fee_ngn) || 0 });
      } catch {
        if (!cancelled) setState({ status: "error", message: "Network error. Check your connection and try again." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, reloadTick]);

  // Phones: hide the bottom Buy bar while the purchase box itself is on screen.
  const ready = state.status === "ready";
  useEffect(() => {
    const el = buyCardRef.current;
    if (!ready || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setBuyCardVisible(entry.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [ready]);

  const retry = () => {
    setState({ status: "loading" });
    setReloadTick((t) => t + 1);
  };

  /* ---------------- buying ---------------- */

  const listing = state.status === "ready" ? state.listing : null;
  const flatFee = state.status === "ready" ? state.flatFee : 0;
  const stock = listing?.available_stock ?? 0;
  const out = !!listing && stock <= 0;
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const subtotal = listing ? listing.price_ngn * qty : 0;
  const total = subtotal + (qty > 0 ? flatFee : 0);
  const qtyInvalid = !listing || qty < 1 || qty > stock;

  const setQty = (n: number) => setQuantity(String(Math.max(1, Math.min(stock || 1, n))));

  const scrollToBuy = () => buyCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });

  const confirmPurchase = async () => {
    if (!listing || qtyInvalid || buying) return;
    setBuying(true);
    try {
      const res = await fetch("/api/bulk-accounts/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ slug: listing.slug, quantity: qty, expected_total: total }),
      });
      const data = await res.json();
      if (typeof data.new_balance === "number") notifyFundsChanged(data.new_balance);

      if (res.ok && data.success) {
        toast.success("Purchase successful");
        setResult({ kind: "delivered", accounts: data.accounts || [], quantity: qty });
        // Reflect the purchase in the stock shown, then show the accounts at the top.
        setState((s) =>
          s.status === "ready"
            ? {
                ...s,
                listing: {
                  ...s.listing,
                  available_stock: Math.max(0, s.listing.available_stock - qty),
                  sold: s.listing.sold + qty,
                },
              }
            : s,
        );
        setQuantity("1");
        topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (res.status === 202 && data.processing) {
        setResult({ kind: "processing", message: data.message });
        topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (data.code === "price_changed") {
        toast.error(data.message || "The price changed. Please check the new total.", { duration: 6000 });
        setReloadTick((t) => t + 1);
        return;
      }
      if (data.code === "insufficient_funds") {
        toast.error(data.message || "Your wallet balance is too low for this order.", { duration: 6000 });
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

  return (
    <BulkShell mobileTitle="Product details">
      <div ref={topRef} className="scroll-mt-24" />

      <Link
        href="/dashboard/bulk-accounts"
        className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-[#194572] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Bulk Accounts
      </Link>

      <Disclaimer />

      {state.status === "loading" && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white p-12 text-sm text-gray-500 shadow-[0_6px_24px_rgba(0,0,0,0.08)]">
          <Loader2 className="h-5 w-5 animate-spin text-[#F87D1F]" /> Loading product…
        </div>
      )}

      {state.status === "error" && (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-600 shadow-[0_6px_24px_rgba(0,0,0,0.08)]">
          <p>{state.message}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {state.httpStatus === 401 ? (
              <Link href="/login" className="rounded-lg bg-[#F87D1F] px-4 py-2 font-semibold text-white">
                Log in
              </Link>
            ) : state.httpStatus !== 404 ? (
              <button
                type="button"
                onClick={retry}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-4 py-2"
              >
                <RefreshCw className="h-4 w-4" /> Try again
              </button>
            ) : null}
            <Link href="/dashboard/bulk-accounts" className="rounded-lg border border-gray-300 px-4 py-2">
              Browse other products
            </Link>
          </div>
        </div>
      )}

      {listing && (
        <>
          {/* Result of a purchase */}
          {result?.kind === "delivered" && (
            <div className="rounded-xl border border-green-200 bg-white p-4 shadow-[0_6px_24px_rgba(0,0,0,0.08)] sm:p-5">
              <div className="mb-3 flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-green-600" />
                <div className="min-w-0">
                  <h2 className="font-semibold text-gray-900">Your accounts are ready</h2>
                  <p className="text-sm text-gray-500">
                    {result.quantity} × {listing.title}
                  </p>
                </div>
              </div>
              <AccountsBox accounts={result.accounts} name={listing.title} />
              <p className="mt-3 text-xs text-gray-500">
                Save these now. You can also find them any time under My Bulk Orders.
              </p>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <Link
                  href={ORDERS_HREF}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#194572] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#123a5f]"
                >
                  <ClipboardList className="h-4 w-4" /> View My Bulk Orders
                </Link>
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700"
                >
                  Done
                </button>
              </div>
            </div>
          )}

          {result?.kind === "processing" && (
            <div className="flex flex-col gap-3 rounded-xl border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-2.5">
                <Clock className="mt-0.5 h-5 w-5 shrink-0" />
                <p>
                  {result.message ||
                    "Your order is being processed. Your accounts will appear in My Bulk Orders shortly — you won't be charged twice."}
                </p>
              </div>
              <Link
                href={ORDERS_HREF}
                className="inline-flex shrink-0 items-center justify-center rounded-lg bg-yellow-600 px-4 py-2 font-semibold text-white"
              >
                My Bulk Orders
              </Link>
            </div>
          )}

          {/* Product header */}
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-[0_6px_24px_rgba(0,0,0,0.08)] sm:p-6">
            {(listing.category || listing.subcategory) && (
              <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-medium">
                {listing.category && (
                  <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[#F87D1F]">{listing.category.title}</span>
                )}
                {listing.category && listing.subcategory && <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}
                {listing.subcategory && (
                  <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-700">{listing.subcategory.title}</span>
                )}
              </div>
            )}
            <h1 className="text-lg font-semibold leading-snug text-gray-900 sm:text-xl [overflow-wrap:anywhere]">
              {listing.title}
            </h1>
            <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                  out ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${out ? "bg-red-500" : "bg-green-500"}`} />
                {out ? "Out of stock" : `${stock.toLocaleString()} in stock`}
              </span>
              {listing.sold > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-gray-700">
                  <TrendingUp className="h-3.5 w-3.5" /> {listing.sold.toLocaleString()} sold
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[#194572]">
                <Zap className="h-3.5 w-3.5" /> Instant delivery
              </span>
            </div>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
            {/* Description */}
            <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-[0_6px_24px_rgba(0,0,0,0.08)] sm:p-6">
              <h2 className="mb-4 border-b border-gray-100 pb-3 text-base font-semibold text-gray-900">
                Product details
              </h2>
              <DescriptionView blocks={listing.blocks} fallback={listing.description} />
            </section>

            {/* Purchase box */}
            <aside
              ref={buyCardRef}
              className="scroll-mt-24 rounded-xl border border-gray-200 bg-white p-4 shadow-[0_6px_24px_rgba(0,0,0,0.08)] sm:p-5 lg:sticky lg:top-4"
            >
              <div className="text-xs font-medium text-gray-500">Price per account</div>
              <div className="mt-0.5 text-2xl font-bold text-[#194572]">{naira(listing.price_ngn)}</div>

              {out ? (
                <p className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">
                  This product is out of stock right now. Check back later or browse similar products.
                </p>
              ) : (
                <>
                  <label htmlFor="bulk-qty" className="mt-4 block text-sm font-medium text-gray-700">
                    Quantity
                  </label>
                  <div className="mt-1 flex h-12 items-stretch">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      disabled={qty <= 1}
                      onClick={() => setQty(qty - 1)}
                      className="flex w-12 shrink-0 items-center justify-center rounded-l-lg border border-gray-300 bg-gray-50 text-gray-700 hover:bg-gray-100 disabled:text-gray-300"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      id="bulk-qty"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={stock}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="min-w-0 flex-1 border-y border-gray-300 px-3 text-center text-base font-semibold focus:border-[#F87D1F] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      disabled={qty >= stock}
                      onClick={() => setQty(qty + 1)}
                      className="flex w-12 shrink-0 items-center justify-center rounded-r-lg border border-gray-300 bg-gray-50 text-gray-700 hover:bg-gray-100 disabled:text-gray-300"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  {QUICK_QUANTITIES.some((n) => n <= stock) && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {QUICK_QUANTITIES.filter((n) => n <= stock).map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setQty(n)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                            qty === n
                              ? "border-[#F87D1F] bg-orange-50 text-[#F87D1F]"
                              : "border-gray-200 text-gray-600 hover:border-gray-300"
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  )}
                  {qty > stock && (
                    <p className="mt-1.5 text-xs text-red-600">Only {stock.toLocaleString()} available.</p>
                  )}

                  <dl className="mt-4 space-y-1.5 border-t border-gray-100 pt-4 text-sm">
                    <div className="flex justify-between gap-3 text-gray-600">
                      <dt>
                        {qty || 0} × {naira(listing.price_ngn)}
                      </dt>
                      <dd>{naira(subtotal)}</dd>
                    </div>
                    {flatFee > 0 && qty > 0 && (
                      <div className="flex justify-between gap-3 text-gray-600">
                        <dt>Service fee</dt>
                        <dd>{naira(flatFee)}</dd>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between gap-3 pt-1">
                      <dt className="font-semibold text-gray-900">Total</dt>
                      <dd className="text-xl font-bold text-[#194572]">{naira(total)}</dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    disabled={qtyInvalid || buying}
                    onClick={() => void confirmPurchase()}
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#F87D1F] py-3.5 font-semibold text-white hover:bg-[#e06b10] disabled:cursor-not-allowed disabled:bg-gray-300"
                  >
                    {buying ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wallet className="h-5 w-5" />}
                    {buying ? "Processing…" : `Pay ${naira(total)} from wallet`}
                  </button>
                  <p className="mt-2 text-center text-[11px] leading-snug text-gray-500">
                    By paying, you agree to use these accounts lawfully, as set out in the disclaimer above.
                  </p>
                </>
              )}

              <ul className="mt-4 space-y-2 border-t border-gray-100 pt-4 text-xs text-gray-600">
                <li className="flex items-center gap-2">
                  <Zap className="h-4 w-4 shrink-0 text-[#F87D1F]" /> Delivered instantly after payment
                </li>
                <li className="flex items-center gap-2">
                  <ClipboardList className="h-4 w-4 shrink-0 text-[#F87D1F]" /> Saved in My Bulk Orders
                </li>
                <li className="flex items-center gap-2">
                  <RefreshCcw className="h-4 w-4 shrink-0 text-[#F87D1F]" /> Automatic refund if an order can&apos;t be
                  completed
                </li>
              </ul>
            </aside>
          </div>

          {/* Phones: keep the total and a Buy button within reach while reading. */}
          {!out && !buyCardVisible && result?.kind !== "delivered" && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden">
              <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-gray-500">
                    {qty || 0} × {naira(listing.price_ngn)}
                  </div>
                  <div className="text-lg font-bold text-[#194572]">{naira(total)}</div>
                </div>
                <button
                  type="button"
                  onClick={scrollToBuy}
                  className="shrink-0 rounded-lg bg-[#F87D1F] px-6 py-3 text-sm font-semibold text-white hover:bg-[#e06b10]"
                >
                  Buy now
                </button>
              </div>
            </div>
          )}
          <div className="h-20 lg:hidden" aria-hidden />
        </>
      )}
    </BulkShell>
  );
}
