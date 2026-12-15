import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
import type { Deck } from "./deck/schema";
import { grid } from "./deck/theme";

// QA step, deterministic part: the DOM lint runs in Chromium on the rendered slides.
// lint rules, plus the extra types the vision check may report, plus "image" for image generation warnings and "review" for the content review.
export type Rule = "overflow" | "overlap" | "margin" | "words" | "contrast" | "source" | "notes" | "repeat" | "empty" | "crowded" | "unreadable" | "misleading_chart" | "image" | "numbers" | "plan" | "review";
export type Issue = {slideId: string; rule: Rule; element: string; message: string; by?: "lint" | "vision" | "images" | "spec" | "review"};
const limits = {...grid, maxWords: 40};

// Runs inside the page: must be self-contained (no imports, no outer variables).
function domLint(l: typeof limits): Issue[] {
  const issues: Issue[] = [];
  const lum = (c: number[]) => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const rgb = (css: string) => (css.match(/[\d.]+/g) ?? []).map(Number);
  const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  // Background behind an element: nearest declared data-bg (gradients) or opaque background colour.
  const backdrop = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const declared = n.getAttribute("data-bg");
      if (declared) return declared.split(" ").map(hex);
      const c = rgb(getComputedStyle(n).backgroundColor);
      if (c.length >= 3 && (c[3] ?? 1) === 1) return [c.slice(0, 3)];
    }
    return [[255, 255, 255]];
  };
  for (const slide of document.querySelectorAll<HTMLElement>(".slide")) {
    const slideId = slide.dataset.slideId ?? "", origin = slide.getBoundingClientRect();
    const add = (rule: Rule, element: string, message: string) => issues.push({slideId, rule, element, message});
    const items = [...slide.querySelectorAll<HTMLElement | SVGElement>("[data-qa], .chart svg text")].filter(el => el.textContent?.trim()).map(el => {
      const r = el.getBoundingClientRect(), text = el.textContent!.trim();
      return {el, text, name: el.dataset.qa ?? `chart:${text.slice(0, 24)}`, left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top};
    });
    const body = slide.querySelector(".body");
    if (body && (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1)) add("overflow", "body", "Der Folieninhalt ist höher oder breiter als die Inhaltsfläche. Weniger Elemente oder kürzere Texte verwenden.");
    for (const it of items) {
      const {el, name} = it, style = getComputedStyle(el);
      if (el instanceof SVGElement) {
        const box = el.ownerSVGElement!.getBoundingClientRect(), r = el.getBoundingClientRect();
        if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) add("overflow", name, `Diagrammbeschriftung „${it.text}" ragt aus dem Diagramm. Beschriftung kürzen.`);
      // Glyphs of large type reach past a tight line box by a fraction of the font size; a real extra line adds a full line height.
      } else if (el.scrollHeight > el.clientHeight + parseFloat(style.fontSize) * .4 || el.scrollWidth > el.clientWidth + 1) add("overflow", name, `Text passt nicht in sein Feld: „${it.text.slice(0, 60)}". Kürzen.`);
      const floor = name === "source" ? l.height - l.sourceBottom : l.height - l.bottom;
      if (it.left < l.margin - 1 || it.right > l.width - l.margin + 1 || it.top < l.margin - 1 || it.bottom > floor + 1) add("margin", name, "Element liegt außerhalb der Ränder.");
      const size = parseFloat(style.fontSize), color = rgb(el instanceof SVGElement ? style.fill : style.color).slice(0, 3);
      const worst = Math.min(...backdrop(el).map(bg => ratio(color, bg)));
      if (worst < (size >= 40 ? 3 : 4.5)) add("contrast", name, `Kontrast ${worst.toFixed(2)}:1 bei ${size} px (mindestens ${size >= 40 ? "3" : "4,5"}:1).`);
    }
    items.forEach((a, i) => items.slice(i + 1).forEach(b => {
      if (a.el.contains(b.el) || b.el.contains(a.el)) return;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) add("overlap", a.name, `Überlappt mit ${b.name}.`);
    }));
    // The three short actions of a conclusion do not count: its cards are at the word limit without them.
    const words = items.filter(it => it.name !== "eyebrow" && it.name !== "source" && !it.name.endsWith(".action")).flatMap(it => it.text.split(/\s+/)).filter(w => /\p{L}/u.test(w)).length;
    // Tables and the source list are reference slides: bounded by their schema (rows, cells), not by the word limit.
    if (words > l.maxWords && !slide.matches(".t-table, .t-sources")) add("words", "slide", `${words} sichtbare Wörter (höchstens ${l.maxWords}). Text kürzen, Erklärungen in die Notizen.`);
  }
  return issues;
}

/** Checks that need only the spec. */
export function specLint(deck: Deck): Issue[] {
  return deck.slides.flatMap((s, i) => [
    !s.source.trim() && {slideId: s.id, rule: "source" as const, element: "source", message: "Quellenzeile fehlt."},
    !s.notes.trim() && {slideId: s.id, rule: "notes" as const, element: "notes", message: "Sprechernotizen fehlen."},
    deck.slides[i - 1]?.type === s.type && {slideId: s.id, rule: "repeat" as const, element: "slide", message: `Gleicher Folientyp (${s.type}) wie die Vorgängerfolie.`},
  ].filter(x => !!x));
}

/** Opens a rendered deck document in Chromium at 1920×1080 once fonts are loaded. scale 2 gives 2× screenshots. */
export async function withPage<T>(html: string, fn: (page: Page) => Promise<T>, scale = 1): Promise<T> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport: {width: grid.width, height: grid.height}, deviceScaleFactor: scale});
    await page.setContent(html, {waitUntil: "load"});
    // tsx (esbuild keepNames) wraps functions in __name(); the serialised lint function needs it in the page.
    await page.evaluate("globalThis.__name = f => f; document.fonts.ready");
    return await fn(page);
  } finally { await browser.close(); }
}
export const lint = async (page: Page, deck: Deck, maxWords = limits.maxWords): Promise<Issue[]> => [...specLint(deck), ...await page.evaluate(domLint, {...limits, maxWords})];

/** One PNG per slide: <dir>/01.png, 02.png, … */
export async function screenshots(page: Page, dir: string) {
  mkdirSync(dir, {recursive: true});
  const slides = page.locator(".slide"), files: string[] = [];
  for (let i = 0; i < await slides.count(); i++) {
    files.push(path.join(dir, `${String(i + 1).padStart(2, "0")}.png`));
    await slides.nth(i).screenshot({path: files[i]});
  }
  return files;
}

/** One PNG buffer per slide, for exports. */
export async function slidePngs(page: Page) {
  const pngs: Buffer[] = [];
  for (const slide of await page.locator(".slide").all()) pngs.push(await slide.screenshot());
  return pngs;
}
