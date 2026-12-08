"use client";

import { Fragment } from "react";
import { Check, ExternalLink, Info, KeyRound } from "lucide-react";
import type { DescBlock, Inline } from "@/lib/descriptionBlocks";

/** Inline runs → text with bold and safe external links; "\n" becomes a line break. */
function Runs({ runs, strongCls = "font-semibold text-gray-900" }: { runs: Inline[]; strongCls?: string }) {
  return (
    <>
      {runs.map((r, i) => {
        const lines = r.text.split("\n");
        const content = lines.map((line, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {line}
          </Fragment>
        ));
        let node = r.bold ? <strong className={strongCls}>{content}</strong> : <>{content}</>;
        if (r.href) {
          node = (
            <a
              href={r.href}
              target="_blank"
              rel="nofollow noopener noreferrer"
              className="inline-flex items-baseline gap-0.5 font-medium text-[#194572] underline decoration-[#194572]/30 underline-offset-2 hover:decoration-[#194572] [overflow-wrap:anywhere]"
            >
              {node}
              <ExternalLink className="h-3 w-3 shrink-0 self-center" aria-hidden />
            </a>
          );
        }
        return <Fragment key={i}>{node}</Fragment>;
      })}
    </>
  );
}

/** A list whose items mostly start with "Label:" in bold reads better as a spec sheet. */
function asSpecs(items: Inline[][]) {
  const rows = items.map((runs) => {
    const first = runs[0];
    const label = first?.bold ? first.text.trim() : "";
    if (!label.endsWith(":") || label.length > 48) return null;
    return { label: label.slice(0, -1).trim(), value: runs.slice(1) };
  });
  const hits = rows.filter(Boolean).length;
  return hits >= 2 && hits / items.length >= 0.6 ? rows : null;
}

function Block({ b }: { b: DescBlock }) {
  switch (b.type) {
    case "heading":
      return b.level === 2 ? (
        <h3 className="flex items-start gap-2.5 pt-2 text-base font-semibold text-[#194572] sm:text-lg">
          <span className="mt-1.5 h-4 w-1 shrink-0 rounded-full bg-[#F87D1F]" aria-hidden />
          <span className="[overflow-wrap:anywhere]">
            <Runs runs={b.text} strongCls="" />
          </span>
        </h3>
      ) : (
        <h4 className="pt-1 text-[15px] font-semibold text-gray-900 [overflow-wrap:anywhere]">
          <Runs runs={b.text} strongCls="" />
        </h4>
      );

    case "paragraph":
      return (
        <p className="text-sm leading-relaxed text-gray-700 [overflow-wrap:anywhere]">
          <Runs runs={b.text} />
        </p>
      );

    case "list": {
      const specs = !b.ordered ? asSpecs(b.items) : null;
      if (specs) {
        return (
          <dl className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-gray-50/60">
            {specs.map((row, i) =>
              row ? (
                <div key={i} className="grid gap-0.5 px-3 py-2.5 text-sm sm:grid-cols-[minmax(120px,30%)_1fr] sm:gap-4">
                  <dt className="font-medium text-gray-500">{row.label}</dt>
                  <dd className="text-gray-800 [overflow-wrap:anywhere]">
                    <Runs runs={row.value} />
                  </dd>
                </div>
              ) : (
                <div key={i} className="px-3 py-2.5 text-sm text-gray-800 [overflow-wrap:anywhere]">
                  <Runs runs={b.items[i]} />
                </div>
              ),
            )}
          </dl>
        );
      }
      return b.ordered ? (
        <ol className="space-y-2">
          {b.items.map((runs, i) => (
            <li key={i} className="flex gap-3 text-sm leading-relaxed text-gray-700">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#194572] text-[11px] font-semibold text-white">
                {i + 1}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <Runs runs={runs} />
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <ul className="space-y-2">
          {b.items.map((runs, i) => (
            <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-gray-700">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-50 text-[#F87D1F]">
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <Runs runs={runs} />
              </span>
            </li>
          ))}
        </ul>
      );
    }

    case "note":
      return (
        <div className="flex gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-3 text-sm leading-relaxed text-blue-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="min-w-0 [overflow-wrap:anywhere]">
            <Runs runs={b.text} strongCls="font-semibold" />
          </p>
        </div>
      );

    case "format":
      return (
        <div className="rounded-lg border border-[#194572]/15 bg-[#194572]/[0.04] p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#194572]">
            <KeyRound className="h-3.5 w-3.5" />
            {b.label ? "Account format" : "You'll receive each account as"}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {b.parts.map((part, i) => (
              // Keep each field and the ":" after it together, so a wrapped line never starts with ":".
              <span key={i} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                <span className="min-w-0 rounded-md border border-gray-200 bg-white px-2 py-1 font-mono text-xs text-gray-800 [overflow-wrap:anywhere]">
                  {part}
                </span>
                {i < b.parts.length - 1 && <span className="font-mono text-xs text-gray-400">:</span>}
              </span>
            ))}
          </div>
        </div>
      );

    case "or":
      return (
        <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-gray-400">
          <span className="h-px flex-1 bg-gray-200" /> or <span className="h-px flex-1 bg-gray-200" />
        </div>
      );

    case "divider":
      return <hr className="border-gray-100" />;
  }
}

export default function DescriptionView({ blocks, fallback }: { blocks?: DescBlock[]; fallback?: string }) {
  if (blocks && blocks.length > 0) {
    return (
      <div className="space-y-4">
        {blocks.map((b, i) => (
          <Block key={i} b={b} />
        ))}
      </div>
    );
  }
  if (fallback?.trim()) {
    return (
      <p className="whitespace-pre-line text-sm leading-relaxed text-gray-700 [overflow-wrap:anywhere]">{fallback}</p>
    );
  }
  return <p className="text-sm text-gray-500">The seller hasn&apos;t added a description for this product.</p>;
}
