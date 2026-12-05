"use client";

import { Boxes, LayoutGrid, RefreshCcw, Zap } from "lucide-react";
import Link from "next/link";
import FeatureCard from "./FeatureCard";
import Wrapper from "../Wrapper";
import AnimatedSection from "../AnimatedSection";

const features = [
  {
    icon: <LayoutGrid size={32} />,
    title: "Browse by category",
    description: (
      <p>
        Filter ready stock by category and subcategory, or search everything at once. Every item
        shows its price in naira, how many are in stock and how many have sold.
      </p>
    ),
  },
  {
    icon: <Boxes size={32} />,
    title: "Many accounts, one order",
    description: (
      <p>
        Choose the quantity you need and pay once from your wallet. The full total, including any
        service fee, is shown before you confirm.
      </p>
    ),
  },
  {
    icon: <Zap size={32} />,
    title: "Instant delivery",
    description: (
      <ul className="list-disc pl-5 space-y-2">
        <li>Logins appear on screen the moment you pay.</li>
        <li>Copy them all at once or download a .txt file.</li>
        <li>Every order is saved in My Bulk Orders.</li>
      </ul>
    ),
  },
  {
    icon: <RefreshCcw size={32} />,
    title: "Automatic refunds",
    description: (
      <p>
        If an order can&apos;t be completed — for example the stock runs out — the full amount goes
        straight back to your wallet. You never pay for accounts you didn&apos;t receive.
      </p>
    ),
  },
];

const delays = [0, 100, 200, 300] as const;

export default function AboutBulkAccounts() {
  return (
    <Wrapper>
      <section className="mb-6 min-w-full rounded-2xl bg-white px-6 py-14 shadow-lg md:min-w-7xl">
        <AnimatedSection animation="fade-down" className="mb-12 text-center">
          <span className="inline-flex items-center rounded-full bg-[#F87D1F] px-3 py-1 text-xs font-bold tracking-wide text-white">
            NEW
          </span>

          <h2 className="mt-4 text-2xl font-bold text-[#F87D1F] md:text-3xl">
            Need accounts in bulk?
          </h2>
          <p className="mt-2 text-xl font-semibold text-teal-800">Get them all in one order.</p>

          <p className="mx-auto mt-4 max-w-3xl text-base leading-relaxed text-gray-700">
            Bulk Accounts lets you buy many accounts of the same type in a single order instead of
            one at a time — ideal for campaigns, client work and growing businesses.
          </p>
        </AnimatedSection>

        <div className="grid gap-6 md:grid-cols-2">
          {features.map((feature, i) => (
            <AnimatedSection key={feature.title} animation="fade-up" delay={delays[i]}>
              <FeatureCard icon={feature.icon} title={feature.title} description={feature.description} />
            </AnimatedSection>
          ))}
        </div>

        <AnimatedSection animation="fade-up" delay={200}>
          <div className="mt-10 flex flex-col items-center gap-4 text-center">
            <p className="max-w-3xl text-sm leading-relaxed text-gray-600">
              Fund your wallet, pick a product, set the quantity and get your logins instantly.
            </p>
            <Link
              href="/bulk-accounts"
              className="inline-flex items-center rounded-full bg-[#194572] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#123a5f]"
            >
              Explore Bulk Accounts
            </Link>
          </div>
        </AnimatedSection>
      </section>
    </Wrapper>
  );
}
