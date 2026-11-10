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

// One colour per category for the whole deck: first four categories in order of appearance, the rest neutral.
export function categoryColors(deck: Deck, name: ThemeName): (category: string) => string {
  const t = getTheme(name), map = new Map<string, string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
      if (k === "category" && typeof x === "string" && !map.has(x)) {
        const used = [...map.values()].filter(c => c !== t.neutral).length;
        map.set(x, /rest|sonstig|andere|übrig/i.test(x) || used >= t.cat.length ? t.neutral : t.cat[used]);
      } else walk(x);
    }
  };
  walk(deck.slides);
  return category => map.get(category) ?? t.neutral;
}
