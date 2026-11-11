import { z } from "zod";

// One schema per slide type. The model only supplies content; layout lives in lib/deck/slides.tsx.
export const ILLUSTRATIONS = ["chip", "network", "waves", "orbit", "grid-glow", "bars-abstract", "globe-lines", "flow", "stack", "spark", "rings", "city-data"] as const;
// Lucide icons copied to assets/icons. The model may only pick from this list.
export const ICONS = ["cpu", "server", "database", "globe", "trending-up", "trending-down", "chart-column", "chart-pie", "chart-line", "banknote", "coins", "wallet", "building-2", "factory", "zap", "rocket", "target", "flag", "calendar", "clock", "users", "user", "brain", "bot", "lightbulb", "shield", "lock", "scale", "layers", "network", "cloud", "leaf", "award", "check", "x", "triangle-alert", "info", "search", "map-pin", "handshake", "gauge", "sparkles"] as const;

const t = (max: number) => z.string().trim().max(max);
const base = {
  id: t(40).min(1),
  variant: z.enum(["a", "b"]).describe("a = Standard, b = Alternative (gespiegelt oder mit Hervorhebung)"),
  eyebrow: t(40).describe('Kleine Zeile über dem Titel, z. B. "02 · ENTWICKLUNG"'),
  title: t(90).min(1).describe("Kernaussage als ganzer Satz, kein Thema"),
  source: t(140).describe("Messgröße, Stand und Quelle in einer Zeile (einzeilig, höchstens 140 Zeichen)"),
  notes: t(1500).describe("Sprechernotizen, 3–5 vortragbare Sätze"),
};
const category = t(40).min(1).describe("Kategoriename, deckweit einheitlich (z. B. USA, China, EU)");
const unit = t(12).describe('Einheit der Zahlen, z. B. "%", "GW", "Mrd. $"');
const datum = z.object({label: t(28).min(1), value: z.number(), category});
const icon = z.enum(ICONS);
// Optional parts are nullable instead of optional: simpler grammar for local structured output.
const callout = z.object({value: t(16).min(1), text: t(120)}).nullable();
const side = z.object({title: t(40).min(1), points: z.array(t(80).min(1)).min(1).max(3)});

export const slideSchemas = {
  title: z.object({...base, type: z.literal("title"), subtitle: t(160), pills: z.array(t(28).min(1)).max(3), illustration: z.enum(ILLUSTRATIONS)}),
  donut: z.object({...base, type: z.literal("donut"), unit, data: z.array(datum).min(2).max(8), center: z.object({value: t(8).min(1), label: t(40)}), highlight: callout}),
  trend: z.object({...base, type: z.literal("trend"), unit,
    series: z.array(z.object({label: t(24).min(1), category, points: z.array(z.object({x: t(16).min(1), y: z.number()})).min(2).max(8)})).min(1).max(4), delta: callout})
    .refine(s => s.series.every(x => x.points.map(p => p.x).join("|") === s.series[0].points.map(p => p.x).join("|")), {message: "Alle Serien brauchen dieselben x-Werte in derselben Reihenfolge."}),
  bars: z.object({...base, type: z.literal("bars"), unit, items: z.array(datum.extend({badge: t(16).nullable()})).min(2).max(7), heroFactor: callout}),
  columns: z.object({...base, type: z.literal("columns"), unit, actualLabel: t(16).describe('Bezeichnung der Ist-Säulen, z. B. "2026"'), forecastLabel: t(16).describe('Bezeichnung der Prognose-Säulen, z. B. "2031"'),
    groups: z.array(z.object({label: t(24).min(1), category, actual: z.number(), forecast: z.number().nullable()})).min(2).max(5), highlight: callout}),
  hero: z.object({...base, type: z.literal("hero"), value: t(8).min(1).describe('Die eine große Zahl, z. B. "23×"'), text: t(120), unit, support: z.array(datum).max(4)}),
  circles: z.object({...base, type: z.literal("circles"), items: z.array(z.object({label: t(40).min(1), value: z.number().positive(), unit, category})).min(2).max(3)}),
  dots: z.object({...base, type: z.literal("dots"), items: z.array(z.object({label: t(40).min(1), count: z.number().int().min(0).max(100), category})).min(1).max(5)})
    .refine(s => s.items.reduce((n, i) => n + i.count, 0) <= 100, {message: "dots zeigt höchstens 100 Punkte insgesamt; für größere Mengen bars verwenden."}),
  kpis: z.object({...base, type: z.literal("kpis"), cards: z.array(z.object({icon, value: t(12).min(1), text: t(80)})).min(3).max(4)}),
  timeline: z.object({...base, type: z.literal("timeline"), steps: z.array(z.object({date: t(20).min(1), text: t(60), done: z.boolean().describe("true = erledigt, false = geplant")})).min(3).max(6)}),
  table: z.object({...base, type: z.literal("table"), columns: z.array(z.object({label: t(30), align: z.enum(["left", "right"])})).min(2).max(5), rows: z.array(z.array(t(40)).min(2).max(5)).min(1).max(8), highlightRow: z.number().int().min(0).max(7).nullable()})
    .refine(s => s.rows.every(r => r.length === s.columns.length), {message: "Jede Zeile braucht genau so viele Zellen wie columns."}),
  compare: z.object({...base, type: z.literal("compare"), left: side, right: side, verdict: t(120)}),
  // 100 % bar for the answers to one survey question (ordered scale); a missing remainder is drawn as "Rest".
  stack: z.object({...base, type: z.literal("stack"), unit, data: z.array(datum).min(2).max(6), highlight: callout}),
  // The same measure for 2–3 groups, each with its own bars on one common scale.
  groups: z.object({...base, type: z.literal("groups"), unit, verdict: t(120),
    groups: z.array(z.object({title: t(40).min(1), category, items: z.array(z.object({label: t(40).min(1), value: z.number()})).min(1).max(4)})).min(2).max(3)}),
  // `action` has a default so decks saved before it existed still load; new slides must fill it (checkSlide).
  conclusion: z.object({...base, type: z.literal("conclusion"), cards: z.array(z.object({icon, title: t(50).min(1), proof: t(90),
    action: t(60).default("").describe("Was daraus folgt, als kurze Handlung")})).length(3)}),
  sources: z.object({...base, type: z.literal("sources"), methodNotes: z.array(t(160).min(1)).max(4), sources: z.array(t(110).min(1)).min(1).max(8)}),
};
export type SlideType = keyof typeof slideSchemas;
export const slideTypes = Object.keys(slideSchemas) as SlideType[];
const s = slideSchemas;
export const slideSchema = z.discriminatedUnion("type", [s.title, s.donut, s.trend, s.bars, s.columns, s.hero, s.circles, s.dots, s.kpis, s.timeline, s.table, s.compare, s.stack, s.groups, s.conclusion, s.sources]);
export const deckSchema = z.object({slides: z.array(slideSchema).min(1).max(20)});
export type Slide = z.infer<typeof slideSchema>;
export type SlideOf<T extends SlideType> = Extract<Slide, {type: T}>;
export type Deck = z.infer<typeof deckSchema>;
