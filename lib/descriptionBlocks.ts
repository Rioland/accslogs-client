/**
 * Turn a supplier's HTML product description into a small, safe set of
 * structured blocks that our own components render (no third-party HTML ever
 * reaches the page). Handles the markup AccsZone descriptions actually use:
 * headings, paragraphs, bullet/number lists, bold (tags or inline styles),
 * links, <hr>, <blockquote>, <br> — and plain-text descriptions too.
 */

export type Inline = { text: string; bold?: boolean; href?: string };

export type DescBlock =
  | { type: "heading"; level: 2 | 3; text: Inline[] }
  | { type: "paragraph"; text: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "note"; text: Inline[] }
  | { type: "format"; label?: string; parts: string[] }
  /** The "or" between two alternative account formats. */
  | { type: "or" }
  | { type: "divider" };

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—",
  hellip: "…", bull: "•", middot: "·", rarr: "→", larr: "←", times: "×", copy: "©", reg: "®", trade: "™",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

const BULLET_RE = /^\s*(?:[-*•▪◦●○►▶➤➔→✓✔✅☑️]|\d{1,2}[.)])\s+/u;

/** Plain-text descriptions: lines → paragraphs, bullet-looking lines → list items. */
function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const out: string[] = [];
  let inList = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      if (inList) { out.push("</ul>"); inList = false; }
      continue;
    }
    if (BULLET_RE.test(line)) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${esc(line.replace(BULLET_RE, ""))}</li>`);
    } else {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<p>${esc(line)}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  return out.join("");
}

function isBoldStyle(attrs: string) {
  const m = /style\s*=\s*["']([^"']*)["']/i.exec(attrs);
  return !!m && /font-weight\s*:\s*(bold|bolder|[6-9]00)/i.test(m[1]);
}

function safeHref(attrs: string): string | undefined {
  const m = /href\s*=\s*["']([^"']+)["']/i.exec(attrs);
  if (!m) return undefined;
  const href = decodeEntities(m[1]).trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(href) ? href : undefined;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const plain = (runs: Inline[]) => runs.map((r) => r.text).join("");

/** Merge neighbouring runs with the same formatting and tidy whitespace. */
function tidy(runs: Inline[]): Inline[] {
  const merged: Inline[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = merged[merged.length - 1];
    if (last && !!last.bold === !!r.bold && last.href === r.href) last.text += r.text;
    else merged.push({ ...r });
  }
  // collapse spaces, trim around line breaks and at the ends
  for (const r of merged) r.text = r.text.replace(/[ \t\f\v ]+/g, " ").replace(/ ?\n ?/g, "\n");
  if (merged.length) {
    merged[0].text = merged[0].text.replace(/^[\s]+/, "");
    const last = merged[merged.length - 1];
    last.text = last.text.replace(/[\s]+$/, "");
  }
  const out = merged.filter((r) => r.text.length > 0).map((r) => {
    const o: Inline = { text: r.text };
    if (r.bold && r.text.trim()) o.bold = true;
    if (r.href) o.href = r.href;
    return o;
  });
  return out;
}

const MAX_BLOCKS = 150;
const MAX_INPUT = 60_000;

export function htmlToBlocks(input: string | null | undefined, opts: { title?: string } = {}): DescBlock[] {
  if (!input) return [];
  let html = String(input).slice(0, MAX_INPUT);
  if (!/<[a-z][^>]*>/i.test(html)) html = textToHtml(decodeEntities(html));
  html = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|iframe|object|svg)[\s\S]*?<\/\1>/gi, "");

  const blocks: DescBlock[] = [];
  type Cur = { kind: "p" | "h"; level: number; runs: Inline[] };
  let cur: Cur | null = null;
  const lists: { ordered: boolean; items: Inline[][] }[] = [];
  let li: Inline[] | null = null;
  let quote = 0;
  let boldDepth = 0;
  const spanStack: boolean[] = [];
  const hrefStack: (string | undefined)[] = [];

  const href = () => {
    for (let i = hrefStack.length - 1; i >= 0; i--) if (hrefStack[i]) return hrefStack[i];
    return undefined;
  };
  const push = (text: string) => {
    const run: Inline = { text, bold: boldDepth > 0 || undefined, href: href() };
    if (li) li.push(run);
    else {
      if (!cur) cur = { kind: "p", level: 0, runs: [] };
      cur.runs.push(run);
    }
  };
  const flush = () => {
    if (!cur) return;
    const runs = tidy(cur.runs);
    const c = cur;
    cur = null;
    if (!runs.length || !plain(runs).trim()) return;
    if (c.kind === "h") blocks.push({ type: "heading", level: c.level <= 3 ? 2 : 3, text: runs });
    else if (quote > 0) blocks.push({ type: "note", text: runs });
    else blocks.push({ type: "paragraph", text: runs });
  };
  const endItem = () => {
    if (!li) return;
    const runs = tidy(li);
    li = null;
    if (runs.length && plain(runs).trim() && lists.length) lists[lists.length - 1].items.push(runs);
  };

  const tokenRe = /<\s*(\/)?\s*([a-z][a-z0-9]*)([^>]*)>|([^<]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) && blocks.length < MAX_BLOCKS) {
    const [, closing, rawTag, attrs = "", text] = m;
    if (text !== undefined) {
      const t = decodeEntities(text).replace(/\s+/g, " ");
      if (t.trim() || (li ?? cur?.runs)?.length) push(t);
      continue;
    }
    const tag = rawTag.toLowerCase();
    const open = !closing;
    switch (tag) {
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
        if (li) { if (open) push(" "); break; }
        flush();
        if (open) cur = { kind: "h", level: Number(tag[1]), runs: [] };
        break;
      case "p": case "div": case "section": case "article": case "tr": case "table":
        if (li) { if (!open) push("\n"); break; }          // paragraphs inside a list item are just lines
        flush();
        break;
      case "td": case "th":
        if (!open) push("  ");
        break;
      case "br":
        push("\n");
        break;
      case "hr":
        if (li) break;
        flush();
        if (blocks.length && blocks[blocks.length - 1].type !== "divider") blocks.push({ type: "divider" });
        break;
      case "ul": case "ol":
        if (open) {
          if (li) { endItem(); }                             // nested list: flatten into the parent
          else flush();
          if (lists.length === 0) lists.push({ ordered: tag === "ol", items: [] });
          else lists.push({ ordered: tag === "ol", items: [] });
        } else {
          endItem();
          const done = lists.pop();
          if (done && done.items.length) {
            if (lists.length) lists[lists.length - 1].items.push(...done.items);
            else blocks.push({ type: "list", ordered: done.ordered, items: done.items });
          }
        }
        break;
      case "li":
        if (open) {
          endItem();
          flush();
          if (!lists.length) lists.push({ ordered: false, items: [] });
          li = [];
        } else endItem();
        break;
      case "blockquote":
        flush();
        quote += open ? 1 : quote > 0 ? -1 : 0;
        break;
      case "strong": case "b":
        boldDepth = Math.max(0, boldDepth + (open ? 1 : -1));
        break;
      case "span": case "font":
        if (open) {
          const bold = isBoldStyle(attrs);
          spanStack.push(bold);
          if (bold) boldDepth++;
        } else if (spanStack.length) {
          if (spanStack.pop()) boldDepth = Math.max(0, boldDepth - 1);
        }
        break;
      case "a":
        if (open) hrefStack.push(safeHref(attrs));
        else hrefStack.pop();
        break;
      default:
        break; // em, i, u, img, etc.: keep the text, drop the tag
    }
  }
  endItem();
  flush();
  while (lists.length) {
    const done = lists.pop()!;
    if (done.items.length) blocks.push({ type: "list", ordered: done.ordered, items: done.items });
  }

  return polish(blocks, opts.title);
}

/** Readability passes over the raw blocks. */
function polish(input: DescBlock[], title?: string): DescBlock[] {
  let blocks = [...input];

  // 1) A short paragraph that is entirely bold reads as a sub-heading ("Step 1: Access the App"),
  //    and a paragraph that opens with a bold line splits into sub-heading + text.
  //    Lines with 2+ colons are left alone: they're account formats ("User : Pass : 2FA").
  const looksLikeFormat = (s: string) => (s.match(/:/g) || []).length >= 2;
  blocks = blocks.flatMap((b): DescBlock[] => {
    if (b.type !== "paragraph") return [b];
    const text = plain(b.text).trim();
    const allBold = b.text.every((r) => r.bold || !r.text.trim());
    if (allBold && text.length <= 90 && !text.includes("\n") && !looksLikeFormat(text)) {
      return [{ type: "heading", level: 3, text: [{ text }] }];
    }
    // First line (up to the first line break, across runs) entirely bold?
    let line = "";
    let lineBold = true;
    for (let i = 0; i < b.text.length; i++) {
      const r = b.text[i];
      const nl = r.text.indexOf("\n");
      const part = nl >= 0 ? r.text.slice(0, nl) : r.text;
      if (part.trim() && !r.bold) lineBold = false;
      line += part;
      if (nl >= 0) {
        const head = line.trim();
        if (lineBold && head && head.length <= 90 && !looksLikeFormat(head)) {
          const rest = tidy([{ ...r, text: r.text.slice(nl + 1) }, ...b.text.slice(i + 1)]);
          return [
            { type: "heading", level: 3, text: [{ text: head }] },
            ...(rest.length ? [{ type: "paragraph", text: rest } as DescBlock] : []),
          ];
        }
        break;
      }
    }
    return [b];
  });

  // 2) Drop a leading heading that just repeats the product title.
  if (title) {
    const first = blocks.findIndex((b) => b.type !== "divider");
    const b = blocks[first];
    if (b && b.type === "heading") {
      const h = norm(plain(b.text));
      const t = norm(title);
      if (h && (h === t || (h.length > 20 && (t.includes(h) || h.includes(t))))) blocks.splice(first, 1);
    }
  }

  // 3) Account format: the paragraph(s) after a "...format..." heading, or "Format: a:b:c".
  const out: DescBlock[] = [];
  let afterFormatHeading = false;
  for (const b of blocks) {
    if (b.type === "heading" || b.type === "paragraph") {
      // "Or" on its own line between two formats: keep the format section going.
      if (afterFormatHeading && /^or$/i.test(plain(b.text).trim())) {
        out.push({ type: "or" });
        continue;
      }
    }
    if (b.type === "heading") {
      afterFormatHeading = /format/i.test(plain(b.text));
      out.push(b);
      continue;
    }
    if (b.type === "divider") afterFormatHeading = false;
    if (b.type === "paragraph") {
      const text = plain(b.text).trim();
      const inline = /^(?:account\s+|delivery\s+|login\s+)?format\s*[:\-–]\s*(.+)$/i.exec(text);
      const candidate = inline ? inline[1] : afterFormatHeading ? text : null;
      if (candidate && /:/.test(candidate) && candidate.length <= 240 && !candidate.includes("\n")) {
        const parts = candidate.split(/\s*[:|]\s*/).map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2 && parts.every((p) => p.length <= 40)) {
          out.push({ type: "format", parts, ...(inline ? { label: "Format" } : {}) });
          continue;
        }
      }
      // "Or" between two formats stays as small connecting text.
    }
    out.push(b);
  }

  // 4) No dividers at the ends or doubled up.
  const cleaned = out.filter((b, i, arr) => b.type !== "divider" || (i > 0 && arr[i - 1].type !== "divider"));
  while (cleaned.length && cleaned[0].type === "divider") cleaned.shift();
  while (cleaned.length && cleaned[cleaned.length - 1].type === "divider") cleaned.pop();
  return cleaned;
}
