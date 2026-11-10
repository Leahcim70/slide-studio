import tokens from "../../themes.json";
import type { Deck } from "./schema";

export type ThemeName = keyof typeof tokens.themes;
export type Theme = (typeof tokens.themes)["editorial"] & {glow?: string};
export const themeNames = Object.keys(tokens.themes) as ThemeName[];
export const { scale, grid } = tokens;
export const getTheme = (name: ThemeName): Theme => tokens.themes[name];

// Numbers are formatted here, never by the model.
export const fmt = (v: number) => new Intl.NumberFormat("de-DE", {maximumFractionDigits: 1}).format(v);
export const withUnit = (v: number, unit: string) => unit ? `${fmt(v)} ${unit}` : fmt(v);

export function themeCss(name: ThemeName) {
  const t = getTheme(name);
  const glow = (corner: string, base: string) => t.glow ? `radial-gradient(circle at ${corner}, ${t.glow}, ${base} 62%)` : base;
  const vars: Record<string, string> = {
    bg: t.bg, bg2: t.bg2, card: t.card, "card-border": t.cardBorder, text: t.text, muted: t.muted, source: t.source, accent: t.accent,
    "hl-from": t.highlightFrom, "hl-to": t.highlightTo, neutral: t.neutral,
    "bg-a": glow("100% 0%", t.bg), "bg-b": glow("0% 100%", t.bg2),
    head: `"${t.head}"`, body: `"${t.body}"`,
    ...Object.fromEntries(t.cat.map((c, i) => [`cat${i}`, c])),
    ...Object.fromEntries(Object.entries(scale).map(([k, v]) => [`fs-${k}`, `${v}px`])),
  };
  return `:root{${Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(";")}}`;
}
// Colours the lint must assume behind text on each background class (gradients cannot be read from the DOM).
export const backdrop = (name: ThemeName) => {
  const t = getTheme(name), g = t.glow ? [t.glow] : [];
  return {a: [t.bg, ...g], b: [t.bg2, ...g], hl: [t.highlightFrom, t.highlightTo]};
};

// One colour per category for the whole deck: the four most frequent categories get a colour (ties: first appearance),
// the rest and anything named like "Rest" are neutral. So a one-off donut segment does not use up a colour.
export function categoryColors(deck: Deck, name: ThemeName): (category: string) => string {
  const t = getTheme(name), count = new Map<string, number>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
      if (k === "category" && typeof x === "string") count.set(x, (count.get(x) ?? 0) + 1);
      else walk(x);
    }
  };
  walk(deck.slides);
  // Pick by frequency (stable sort: ties stay in order of first appearance), then hand out colours in order of first appearance.
  const named = [...count].filter(([c]) => !/rest|sonstig|andere|übrig/i.test(c));
  const top = new Set([...named].sort((a, b) => b[1] - a[1]).slice(0, t.cat.length).map(([c]) => c));
  const coloured = named.map(([c]) => c).filter(c => top.has(c));
  return category => { const i = coloured.indexOf(category); return i >= 0 ? t.cat[i] : t.neutral; };
}
