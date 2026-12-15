import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { Deck } from "./schema";
import { SlideView } from "./slides";
import { backdrop, getTheme, slideColors, themeCss, type ThemeName } from "./theme";

// RENDER step: spec JSON → HTML, no model involved. Everything is inlined so the result works offline.
const root = process.cwd();
const cache = new Map<string, string>();
const asset = (file: string, encoding: BufferEncoding) => {
  const key = `${encoding}:${file}`, full = path.join(root, file);
  if (!cache.has(key)) cache.set(key, existsSync(full) ? readFileSync(full).toString(encoding) : "");
  return cache.get(key)!;
};
const fontFace = (family: string) => `@font-face{font-family:"${family}";font-weight:100 900;font-display:block;src:url(data:font/woff2;base64,${asset(`assets/fonts/${family.toLowerCase().replace(/ /g, "-")}.woff2`, "base64")}) format("woff2")}`;

/** One HTML fragment per slide (a 1920×1080 <section class="slide">). images: slide id → data URI. */
export function renderSlides(deck: Deck, themeName: ThemeName, images: Record<string, string> = {}): string[] {
  const theme = getTheme(themeName), colors = slideColors(deck, themeName), drops = backdrop(themeName);
  return deck.slides.map((slide, index) => {
    const bgClass = slide.type === "conclusion" ? "hl" : index % 2 ? "b" : "a";
    return renderToStaticMarkup(<SlideView slide={slide} ctx={{
      theme, color: colors(slide), bgClass, backdrop: drops[bgClass], bg: bgClass === "b" ? theme.bg2 : theme.bg,
      illustration: name => asset(`assets/illustrations/${name}.svg`, "utf8"), icon: name => asset(`assets/icons/${name}.svg`, "utf8"), image: images[slide.id],
    }}/>);
  });
}

/** Fonts, theme variables and slide CSS for a document that shows slides of this theme. */
export function styles(themeName: ThemeName) {
  const t = getTheme(themeName);
  return [...new Set([t.head, t.body])].map(fontFace).join("") + themeCss(themeName) + asset("lib/deck/slide.css", "utf8");
}

/** Licence texts of the embedded fonts and icons as an HTML comment: OFL and ISC/MIT want them in every copy that is passed on. */
export function notices(themeName: ThemeName) {
  const t = getTheme(themeName), files = [...new Set([t.head, t.body])].map(f => `assets/fonts/${f.toLowerCase().replace(/ /g, "-")}-LICENSE.txt`);
  return `<!--\n${[...files, "assets/icons/LICENSE.txt"].map(f => asset(f, "utf8").trim()).join("\n\n==========\n\n")}\n-->`;
}

/** Complete document with all slides stacked, one per PDF page. Used for lint, screenshots and PDF. */
export function renderDocument(deck: Deck, themeName: ThemeName, images: Record<string, string> = {}) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${deck.slides[0].title.replace(/[<&]/g, "")}</title><style>${styles(themeName)}@page{size:1920px 1080px;margin:0}body{background:#000}</style></head><body>${renderSlides(deck, themeName, images).join("")}</body></html>`;
}
