"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Boxes, LayoutGrid, RefreshCcw, Wallet, Zap } from "lucide-react";
import AnimatedSection from "./AnimatedSection";

const highlights = [
  {
    title: "Browse by category",
    description: "Filter by category or search everything, with live stock on every item.",
    icon: LayoutGrid,
  },
  {
    title: "Buy in one order",
    description: "Choose the quantity you need and see the naira total before you pay.",
    icon: Boxes,
  },
  {
    title: "Instant delivery",
    description: "Logins appear the moment you pay — copy them or download a .txt file.",
    icon: Zap,
  },
  {
    title: "Auto-refunds",
    description: "If an order can't be completed, the full amount returns to your wallet.",
    icon: RefreshCcw,
  },
];

const delays = [0, 100, 200, 300] as const;

const BulkAccountsSection: React.FC = () => {
  return (
    <section className="w-full bg-white px-4 py-12 sm:px-6 sm:py-16 md:px-12 lg:px-20">
      <div className="mx-auto max-w-7xl">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
          {/* Text sits on the right on large screens, mirroring the SMS Verify section above. */}
          <AnimatedSection animation="fade-right" threshold={0.1} className="lg:order-2">
            <span className="inline-flex items-center rounded-full bg-[#F87D1F] px-3 py-1 text-xs font-bold tracking-wide text-white">
              NEW FEATURE
            </span>

            <h2 className="mt-4 text-2xl font-bold text-teal-800 sm:text-3xl md:text-4xl">
              Need accounts in bulk?
              <span className="mt-2 block text-[#F87D1F]">Get them all in one order.</span>
            </h2>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-gray-600 sm:text-lg">
              Browse ready stock across categories, pick the quantity you need, and pay once from
              your wallet. No more buying one account at a time.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                href="/bulk-accounts"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#194572] px-6 py-3 font-medium text-white transition hover:bg-[#123a5f] sm:w-auto"
              >
                See how it works
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/dashboard/bulk-accounts"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#194572]/30 bg-white px-6 py-3 font-medium text-[#194572] transition hover:border-[#F87D1F] sm:w-auto"
              >
                Browse bulk accounts
              </Link>
            </div>
          </AnimatedSection>

          <div className="grid gap-4 sm:grid-cols-2 lg:order-1">
            {highlights.map(({ title, description, icon: Icon }, i) => (
              <AnimatedSection key={title} animation="fade-up" delay={delays[i]}>
                <div className="flex h-full flex-col rounded-2xl border border-gray-200 bg-[#f3f1ef] p-6 transition hover:border-[#F87D1F]/40">
                  <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#F87D1F]">
                    <Icon className="h-6 w-6" />
                  </span>
                  <h3 className="text-lg font-semibold text-teal-800">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">{description}</p>
                </div>
              </AnimatedSection>
            ))}
          </div>
        </div>

        <AnimatedSection animation="fade-up" delay={200} className="mt-10">
          <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#194572]/15 bg-[#f3f1ef] px-6 py-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-[#F87D1F]" />
              <p className="text-sm leading-relaxed text-gray-600">
                Same wallet, more products — every bulk order is paid in naira and saved in My Bulk
                Orders for later.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
              <Zap className="h-3.5 w-3.5 text-[#F87D1F]" />
              Delivered instantly
            </div>
          </div>
        </AnimatedSection>
      </div>
    </section>
  );
};

export default BulkAccountsSection;
