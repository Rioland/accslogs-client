"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Boxes,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Download,
  LayoutGrid,
  RefreshCcw,
  Search,
  Users,
  Wallet,
  Zap,
} from "lucide-react";

import Wrapper from "../components/Wrapper";
import AnimatedSection from "../components/AnimatedSection";

const BUY_HREF = "/dashboard/bulk-accounts";

const offerings = [
  {
    title: "Browse by category",
    description:
      "Narrow down by category and subcategory, or search everything at once. Every item shows live stock and how many have sold.",
    points: ["Categories and subcategories", "Search across all stock", "Live stock on every item"],
    icon: LayoutGrid,
  },
  {
    title: "Choose your quantity",
    description:
      "Buy a single account or a whole batch in one order. The full naira total is shown before you pay — no surprises.",
    points: ["One order, many accounts", "Price per account in naira", "Total shown before you pay"],
    icon: Boxes,
  },
  {
    title: "Instant delivery",
    description:
      "Your logins appear on screen the moment payment goes through, ready to copy or download as a .txt file.",
    points: ["Delivered in seconds", "Copy all with one click", "Download as a .txt file"],
    icon: Zap,
  },
];

const steps = [
  {
    step: "01",
    title: "Fund your wallet",
    description: "Top up your Topnotchlogs wallet once and use the same balance across every product.",
  },
  {
    step: "02",
    title: "Pick a product",
    description: "Browse categories or search, then compare price, stock and sales at a glance.",
  },
  {
    step: "03",
    title: "Set the quantity",
    description: "Choose how many you need. You see the full total before you confirm the order.",
  },
  {
    step: "04",
    title: "Get your logins",
    description: "Accounts are delivered instantly and saved in My Bulk Orders for whenever you need them.",
  },
];

const benefits = [
  {
    title: "Built for volume",
    description:
      "Stock up for campaigns, client work or your own business without buying one account at a time.",
    icon: Users,
  },
  {
    title: "Pay in naira",
    description:
      "No dollar cards or foreign payments. Every price is in naira and paid from your Topnotchlogs wallet.",
    icon: Wallet,
  },
  {
    title: "Refunds are automatic",
    description:
      "If an order can't be completed — for example the stock runs out — the full amount goes straight back to your wallet.",
    icon: RefreshCcw,
  },
  {
    title: "Your orders, always there",
    description:
      "Every purchase is kept in My Bulk Orders, so you can copy or download your logins again any time.",
    icon: ClipboardList,
  },
];

const faqs = [
  {
    question: "What is Bulk Accounts?",
    answer:
      "A way to buy many accounts of the same type in a single order instead of one at a time. Pick a product, choose the quantity, and pay once from your wallet.",
  },
  {
    question: "How fast is delivery?",
    answer:
      "Instant in most cases — your logins appear on screen as soon as payment goes through. Occasionally an order takes a few minutes to confirm; it then shows as processing in My Bulk Orders and is completed or refunded automatically.",
  },
  {
    question: "What happens if an order fails?",
    answer:
      "You are refunded in full to your wallet automatically. You are never charged for accounts you didn't receive.",
  },
  {
    question: "How much does it cost?",
    answer:
      "Every item shows its price per account in naira. When you choose a quantity, the total — including any service fee — is shown before you pay.",
  },
  {
    question: "Where do I find my accounts later?",
    answer:
      "In your dashboard under Bulk Accounts → My Bulk Orders. You can copy them or download them as a .txt file whenever you need them.",
  },
];

const delays = [0, 100, 200, 300] as const;

/** Illustrative only — shows the shape of a delivered order, not real data. */
const sampleLogins = ["j••••••@gmail.com : ••••••••", "a••••••@gmail.com : ••••••••", "k••••••@gmail.com : ••••••••"];

function FaqItem({
  question,
  answer,
  isOpen,
  onToggle,
}: {
  question: string;
  answer: string;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="border-b border-gray-200 last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-4 py-5 text-left"
      >
        <span className="text-base font-semibold text-teal-800 sm:text-lg">{question}</span>
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-[#F87D1F] transition-transform ${isOpen ? "rotate-180" : ""}`}
        />
      </button>
      {isOpen && (
        <p className="pb-5 pr-10 text-sm leading-relaxed text-gray-600 sm:text-base">{answer}</p>
      )}
    </div>
  );
}

export default function BulkAccountsLanding() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-linear-to-br from-[#0f2f4f] via-[#194572] to-[#1b4d80] px-4 py-16 sm:px-6 sm:py-20 md:px-12 lg:px-20">
        <div className="mx-auto grid max-w-7xl items-center gap-12 md:grid-cols-2">
          <AnimatedSection animation="fade-left" threshold={0.1}>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white ring-1 ring-white/20">
              <span className="rounded-full bg-[#F87D1F] px-2 py-0.5 text-white">New</span>
              Bulk Accounts
            </span>

            <h1 className="mt-6 text-3xl font-bold leading-tight text-white sm:text-4xl md:text-5xl lg:text-6xl">
              Need accounts in bulk?
              <span className="mt-2 block text-[#F87D1F]">Get them all in one order.</span>
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
              Browse ready stock across categories, pick the quantity you need, and pay once from
              your Topnotchlogs wallet. Your logins are delivered the moment you pay.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-4">
              <Link
                href={BUY_HREF}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#F87D1F] px-7 py-3.5 font-semibold text-white shadow-lg transition hover:bg-[#e06b10] sm:w-auto"
              >
                Browse bulk accounts
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="#how-it-works"
                className="w-full rounded-full border border-white/40 px-7 py-3.5 text-center font-semibold text-white transition hover:bg-white hover:text-[#194572] sm:w-auto"
              >
                How it works
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/70">
              <span className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-[#F87D1F]" />
                Instant delivery
              </span>
              <span className="flex items-center gap-2">
                <RefreshCcw className="h-4 w-4 text-[#F87D1F]" />
                Auto-refund if an order fails
              </span>
            </div>
          </AnimatedSection>

          <AnimatedSection animation="fade-right" delay={200} threshold={0.1} className="relative">
            <div className="mx-auto w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-teal-800">Bulk order</p>
                <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">
                  Delivered
                </span>
              </div>

              <div className="mt-5 space-y-3">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-gray-500">Product</p>
                    <p className="truncate text-sm font-semibold text-gray-900">Gmail accounts</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-[#F87D1F]">
                    Email
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-gray-200 px-3 py-2.5">
                    <p className="text-xs font-medium text-gray-500">Quantity</p>
                    <p className="text-sm font-semibold text-gray-900">25 accounts</p>
                  </div>
                  <div className="rounded-lg border border-gray-200 px-3 py-2.5">
                    <p className="text-xs font-medium text-gray-500">Paid with</p>
                    <p className="text-sm font-semibold text-gray-900">Wallet</p>
                  </div>
                </div>

                <div className="rounded-xl border border-green-200 bg-green-50">
                  <div className="flex items-center justify-between border-b border-green-200 px-3 py-2">
                    <p className="text-xs font-semibold text-green-800">Your logins</p>
                    <div className="flex gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 ring-1 ring-green-200">
                        <Copy className="h-3 w-3" /> Copy all
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 ring-1 ring-green-200">
                        <Download className="h-3 w-3" /> .txt
                      </span>
                    </div>
                  </div>
                  <ul className="space-y-1 px-3 py-2.5 font-mono text-xs text-green-900">
                    {sampleLogins.map((line) => (
                      <li key={line} className="truncate">
                        {line}
                      </li>
                    ))}
                    <li className="font-sans text-green-700">+ 22 more</li>
                  </ul>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-center gap-2 text-xs text-gray-500">
                <ClipboardList className="h-3.5 w-3.5 text-[#F87D1F]" />
                Saved in My Bulk Orders
              </div>
            </div>
          </AnimatedSection>
        </div>
      </section>

      {/* What you get */}
      <section className="w-full bg-white px-4 py-14 sm:px-6 sm:py-16 md:px-12 lg:px-20">
        <div className="mx-auto max-w-7xl">
          <AnimatedSection animation="fade-down" className="mb-10 text-center">
            <h2 className="text-2xl font-bold text-teal-800 sm:text-3xl md:text-4xl">What you get</h2>
            <p className="mx-auto mt-3 max-w-2xl text-base text-gray-600 sm:text-lg">
              Everything you need to buy accounts at volume — without placing order after order.
            </p>
          </AnimatedSection>

          <div className="grid gap-6 md:grid-cols-3">
            {offerings.map(({ title, description, points, icon: Icon }, i) => (
              <AnimatedSection key={title} animation="fade-up" delay={delays[i]} className="h-full">
                <div className="h-full rounded-3xl border border-gray-100 bg-[#f3f1ef] p-8">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[#F87D1F] shadow-sm">
                    <Icon className="h-7 w-7" />
                  </span>
                  <h3 className="mt-5 text-2xl font-bold text-teal-800">{title}</h3>
                  <p className="mt-3 text-base leading-relaxed text-gray-600">{description}</p>
                  <ul className="mt-5 space-y-2">
                    {points.map((item) => (
                      <li key={item} className="flex items-start gap-2 text-sm text-gray-700">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#F87D1F]" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </AnimatedSection>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="w-full scroll-mt-20 bg-[#eef2f3] px-4 py-14 sm:px-6 sm:py-20 md:px-12 lg:px-20"
      >
        <div className="mx-auto max-w-7xl">
          <AnimatedSection animation="fade-down" className="mb-12 text-center">
            <h2 className="text-2xl font-bold text-teal-800 sm:text-3xl md:text-4xl">How it works</h2>
            <p className="mx-auto mt-3 max-w-2xl text-base text-gray-600 sm:text-lg">
              From your wallet to a full batch of logins in four steps.
            </p>
          </AnimatedSection>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((item, i) => (
              <AnimatedSection key={item.step} animation="fade-up" delay={delays[i]} className="h-full">
                <div className="flex h-full flex-col rounded-2xl border border-gray-100 bg-white p-6">
                  <span className="text-2xl font-bold text-[#F87D1F]/35">{item.step}</span>
                  <h3 className="mt-3 text-lg font-semibold text-teal-800">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">{item.description}</p>
                </div>
              </AnimatedSection>
            ))}
          </div>

          <AnimatedSection animation="fade-up" delay={200}>
            <div className="mt-10 flex justify-center">
              <Link
                href={BUY_HREF}
                className="inline-flex items-center gap-2 rounded-full bg-[#194572] px-6 py-3 font-medium text-white transition hover:bg-[#123a5f]"
              >
                <Search className="h-4 w-4" />
                Start browsing
              </Link>
            </div>
          </AnimatedSection>
        </div>
      </section>

      {/* Why */}
      <section className="w-full bg-white px-4 py-14 sm:px-6 sm:py-20 md:px-12 lg:px-20">
        <div className="mx-auto max-w-7xl">
          <AnimatedSection animation="fade-down" className="mb-12 text-center">
            <h2 className="text-2xl font-bold text-teal-800 sm:text-3xl md:text-4xl">
              Why buy in bulk with us
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-base text-gray-600 sm:text-lg">
              Fast, paid in naira, and protected by automatic refunds.
            </p>
          </AnimatedSection>

          <div className="grid gap-6 sm:grid-cols-2">
            {benefits.map(({ title, description, icon: Icon }, i) => (
              <AnimatedSection key={title} animation="fade-up" delay={delays[i]} className="h-full">
                <div className="flex h-full gap-4 rounded-2xl border border-gray-100 bg-[#f3f1ef] p-6">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-[#F87D1F]">
                    <Icon className="h-6 w-6" />
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold text-teal-800">{title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-gray-600">{description}</p>
                  </div>
                </div>
              </AnimatedSection>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="w-full bg-[#eef2f3] px-4 py-14 sm:px-6 sm:py-20 md:px-12 lg:px-20">
        <Wrapper>
          <div className="grid gap-10 md:grid-cols-3 md:gap-14">
            <AnimatedSection animation="fade-right">
              <h2 className="text-2xl font-bold text-teal-800 sm:text-3xl">Questions, answered</h2>
              <p className="mt-3 text-base text-gray-600">
                Need help with a bulk order? Our support team is ready every day.
              </p>
              <Link
                href="/contact"
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#F87D1F] hover:underline"
              >
                Talk to support
                <ArrowRight className="h-4 w-4" />
              </Link>
            </AnimatedSection>

            <AnimatedSection animation="fade-up" delay={100} className="md:col-span-2">
              <div className="rounded-2xl border border-gray-200 bg-white px-6">
                {faqs.map((faq, i) => (
                  <FaqItem
                    key={faq.question}
                    question={faq.question}
                    answer={faq.answer}
                    isOpen={openFaq === i}
                    onToggle={() => setOpenFaq(openFaq === i ? null : i)}
                  />
                ))}
              </div>
            </AnimatedSection>
          </div>
        </Wrapper>
      </section>

      {/* CTA */}
      <section className="w-full bg-white px-4 py-16 sm:px-6 md:px-12 lg:px-20">
        <Wrapper>
          <AnimatedSection animation="zoom-in">
            <div className="overflow-hidden rounded-3xl bg-linear-to-r from-[#194572] to-[#1f5a92] px-6 py-12 text-center sm:px-12 sm:py-16">
              <h2 className="text-2xl font-bold text-white sm:text-3xl md:text-4xl">
                Stock up in one order
              </h2>
              <p className="mx-auto mt-4 max-w-2xl text-base text-white/80 sm:text-lg">
                Browse ready stock, choose your quantity and get your logins instantly — all from
                the same wallet you already use.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
                <Link
                  href={BUY_HREF}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#F87D1F] px-7 py-3.5 font-semibold text-white shadow-lg transition hover:bg-[#e06b10] sm:w-auto"
                >
                  Open Bulk Accounts
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/signup"
                  className="w-full rounded-full border border-white/40 px-7 py-3.5 text-center font-semibold text-white transition hover:bg-white hover:text-[#194572] sm:w-auto"
                >
                  Create a free account
                </Link>
              </div>
            </div>
          </AnimatedSection>
        </Wrapper>
      </section>
    </>
  );
}
