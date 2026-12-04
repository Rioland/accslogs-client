"use client";

import { useMemo, useState, useEffect } from "react";
import Link from "next/link";
import {
  Home,
  PlusCircle,
  Wallet,
  Receipt,
  ShoppingCart,
  Ticket,
  RotateCcw,
  Smartphone,
  Boxes,
  User,
  LogOut,
  LucideIcon,
} from "lucide-react";
import supabaseClient from "@/lib/supabaseClient";
import { onFundsChanged } from "@/lib/fundsEvents";
import { useRouter } from "next/navigation";

interface SidebarItem {
  key: string;
  label: string;
  icon: LucideIcon;
  path?: string;
  badge?: string;
}

interface SidebarProps {
  activeKey: string;
  onChange?: (key: string) => void;
  items?: SidebarItem[];
}

export default function Sidebar({ activeKey, onChange, items }: SidebarProps) {
  const [funds, setFunds] = useState<number>(0);
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    const fetchFunds = async () => {
      const {
        data: { session },
      } = await supabaseClient.auth.getSession();
      if (!session) return;

      const { data: profile } = await supabaseClient
        .from("profiles")
        .select("funds")
        .eq("id", session.user.id)
        .single();

      if (profile && !cancelled) setFunds(profile.funds || 0);
    };

    void fetchFunds();

    // A purchase or refund happens on another page, so re-read on notification.
    // The event carries the new balance when the API returned one, which lets
    // the figure update immediately; the refetch then confirms it.
    const unsubscribe = onFundsChanged((balance) => {
      if (typeof balance === "number" && !cancelled) setFunds(balance);
      void fetchFunds();
    });

    // Catches anything that changed while the tab was in the background —
    // a webhook-driven deposit, or a purchase made in another tab.
    const onVisible = () => {
      if (document.visibilityState === "visible") void fetchFunds();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const defaultItems: SidebarItem[] = useMemo(
    () => [
      { key: "home", label: "Home", icon: Home, path: "/dashboard" },
      {
        key: "add-funds",
        label: "Add Funds",
        icon: Wallet,
        path: "/dashboard/add-funds",
      },
      {
        key: "pay-bills",
        label: "Pay Bills",
        icon: Receipt,
        path: "/dashboard/pay-bills",
      },
      {
        key: "text-verify",
        label: "SMS Verify",
        icon: Smartphone,
        path: "/dashboard/text-verify",
        badge: "NEW",
      },
      {
        key: "bulk-accounts",
        label: "Bulk Accounts",
        icon: Boxes,
        path: "/dashboard/bulk-accounts",
        badge: "NEW",
      },
      {
        key: "my-orders",
        label: "My Orders",
        icon: ShoppingCart,
        path: "/dashboard/my-orders",
      },
      {
        key: "tickets",
        label: "Tickets",
        icon: Ticket,
        path: "/dashboard/tickets",
      },
      {
        key: "transaction-history",
        label: "Transactions History",
        icon: RotateCcw,
        path: "/dashboard/transaction-history",
      },
      // { key: "balance-history", label: "Balance History", icon: FileText, path: "/dashboard/balance-history" },
      // { key: "payouts", label: "Payouts", icon: DollarSign, path: "/dashboard/payouts" },
      // { key: "manual-transactions", label: "Manual Transactions", icon: SlidersHorizontal, path: "/dashboard/manual-transactions" },
      {
        key: "profile",
        label: "Profile",
        icon: User,
        path: "/dashboard/profile",
      },
      { key: "sign-out", label: "Sign out", icon: LogOut },
    ],
    [],
  );

  const sidebarItems = items || defaultItems;

  return (
    <aside className="w-full md:w-[320px] md:shrink-0 p-2 md:p-4 md:sticky md:top-24 md:max-h-[calc(100vh-6rem)] md:overflow-y-auto">
      {/* Funds header */}
      <div className="rounded-xl bg-[#194572] text-white shadow-md">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="text-sm opacity-85">Total Funds:</div>
          <div className="text-sm font-semibold">
            ₦ {funds.toLocaleString()}
          </div>
          <button
            type="button"
            className="inline-flex items-center justify-center h-8 w-8 rounded-full bg-[#F87D1F] hover:bg-[#e06b10] transition-colors"
            aria-label="Add funds"
            onClick={() => router.push("/dashboard/add-funds")}
          >
            <PlusCircle className="h-4 w-4 text-white" />
          </button>
        </div>
      </div>

      {/* Menu */}
      <div className="mt-2 rounded-xl bg-white border border-gray-200 shadow-[0_6px_24px_rgba(0,0,0,0.08)] overflow-hidden">
        <nav className="py-1">
          {sidebarItems.map((item) => {
            const { key, label, icon: Icon, path, badge } = item;
            const isActive = key === activeKey;
            if (path) {
              return (
                <Link
                  key={key}
                  href={path}
                  className={[
                    "flex items-center gap-3 px-4 py-3 text-sm md:text-base font-medium transition-colors",
                    isActive
                      ? "bg-[#F87D1F] text-white"
                      : "text-gray-700 hover:bg-orange-50 hover:text-[#F87D1F]",
                  ].join(" ")}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon className={"h-5 w-5"} />
                  <span>{label}</span>
                  {badge && (
                    <span
                      className={[
                        "ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide",
                        isActive
                          ? "bg-white text-[#F87D1F]"
                          : "bg-[#F87D1F] text-white",
                      ].join(" ")}
                    >
                      {badge}
                    </span>
                  )}
                </Link>
              );
            } else {
              return (
                <a
                  key={key}
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    onChange?.(key);
                  }}
                  className={[
                    "flex items-center gap-3 px-4 py-3 text-sm md:text-base font-medium transition-colors",
                    isActive
                      ? "bg-[#F87D1F] text-white"
                      : "text-gray-700 hover:bg-orange-50 hover:text-[#F87D1F]",
                  ].join(" ")}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon className={"h-5 w-5"} />
                  <span>{label}</span>
                </a>
              );
            }
          })}
        </nav>
      </div>
    </aside>
  );
}
