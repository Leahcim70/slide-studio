import { z } from "zod";

// One schema per slide type. The model only supplies content; layout lives in lib/deck/slides.tsx.
export const ILLUSTRATIONS = ["chip", "network", "waves", "orbit", "grid-glow", "bars-abstract", "globe-lines", "flow", "stack", "spark", "rings", "city-data"] as const;

const t = (max: number) => z.string().trim().max(max);
const base = {
  id: t(40).min(1),
  variant: z.enum(["a", "b"]).describe("a = Standard, b = gespiegelt"),
  eyebrow: t(40).describe('Kleine Zeile über dem Titel, z. B. "02 · ENTWICKLUNG"'),
  title: t(90).min(1).describe("Kernaussage als ganzer Satz, kein Thema"),
  source: t(200).describe("Messgröße, Stand und Quelle in einer Zeile"),
  notes: t(1500).describe("Sprechernotizen, 3–5 vortragbare Sätze"),
};
const datum = z.object({label: t(40).min(1), value: z.number(), category: t(40).min(1).describe("Kategoriename, deckweit einheitlich (z. B. USA, China, EU)")});
// Optional parts are nullable instead of optional: simpler grammar for local structured output.
const callout = z.object({value: t(16).min(1), text: t(120)}).nullable();

export const slideSchemas = {
  title: z.object({...base, type: z.literal("title"), subtitle: t(160), pills: z.array(t(28).min(1)).max(3), illustration: z.enum(ILLUSTRATIONS)}),
  donut: z.object({...base, type: z.literal("donut"), unit: t(12), data: z.array(datum).min(2).max(8), center: z.object({value: t(8).min(1), label: t(40)}), highlight: callout}),
  bars: z.object({...base, type: z.literal("bars"), unit: t(12), items: z.array(datum.extend({badge: t(16).nullable()})).min(2).max(7), heroFactor: callout}),
};
export type SlideType = keyof typeof slideSchemas;
export const slideTypes = Object.keys(slideSchemas) as SlideType[];
export const slideSchema = z.discriminatedUnion("type", [slideSchemas.title, slideSchemas.donut, slideSchemas.bars]);
export const deckSchema = z.object({slides: z.array(slideSchema).min(1).max(20)});
export type Slide = z.infer<typeof slideSchema>;
export type SlideOf<T extends SlideType> = Extract<Slide, {type: T}>;
export type Deck = z.infer<typeof deckSchema>;
