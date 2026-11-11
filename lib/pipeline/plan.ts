import { z } from "zod";
import { slideTypes, type SlideType } from "../deck/schema";

// The planning table produced by STORYLINE and revised by ART DIRECTOR: one row per slide.
export const roles = ["Einstieg", "Lage", "Ursachen", "Wendepunkt", "Fazit", "Anhang"] as const;
export const chartTypes: SlideType[] = ["donut", "trend", "bars", "columns", "circles", "dots"];

const row = z.object({
  nr: z.number().int().min(1),
  role: z.enum(roles).describe("Platz im Spannungsbogen"),
  statement: z.string().trim().min(10).max(90).describe("Die eine Aussage der Folie als ganzer Satz; wird zum Folientitel"),
  type: z.enum(slideTypes as [SlideType, ...SlideType[]]).describe("Folientyp passend zum Datentyp"),
  data: z.string().trim().max(900).describe("Alle Zahlen und Fakten für diese Folie, wörtlich aus den Rohdaten, mit Einheit; fehlende Werte als [__]"),
  source: z.string().trim().max(140).describe("Messgröße, Stand und Quelle"),
});
export const planSchema = z.object({
  keyMessages: z.array(z.string().trim().min(10).max(200)).min(3).max(5).describe("3–5 Kernbotschaften"),
  slides: z.array(row).min(4).max(16),
});

/** The slide count the user asked for ("4-5 Slides", "6 bis 8 Folien", "höchstens 8 Folien", "5 Folien"). The first text that names one wins. */
// ponytail: regex over free text; number words ("fünf Folien") are missed, and a raw-data sentence like "Bericht mit 12 Folien" is taken for a wish. Add a number field in the dialog if that bites.
export function slideCount(...texts: string[]): [number, number] | undefined {
  const clamp = (n: number) => Math.min(16, Math.max(4, n));
  for (const text of texts) {
    const m = /(?:(\d+)\s*(?:-|–|bis)\s*|(höchstens|maximal|max\.?|bis zu)\s*|(mindestens|min\.?|ab)\s*)?(\d+)\s*(?:Folien|Slides)\b/i.exec(text);
    if (m) return [m[2] ? 4 : clamp(+(m[1] ?? m[4])), m[3] ? 16 : clamp(+m[4])];
  }
}
export const reviewSchema = planSchema.extend({
  changes: z.array(z.object({nr: z.number().int().min(1), reason: z.string().trim().min(5).max(300)})).max(20).describe("Begründung je geänderter Folie"),
});
export type Plan = z.infer<typeof planSchema>;
export type Review = z.infer<typeof reviewSchema>;

export const countText = ([lo, hi]: [number, number]) => lo === hi ? `genau ${lo}` : `${lo} bis ${hi}`;

/** Fixed criteria every plan must meet. The messages go back to the model, so they say what to change. */
export function checkPlan(plan: Plan, count?: [number, number]): string[] {
  const errors: string[] = [], s = plan.slides, types = s.map(r => r.type);
  if (count && (s.length < count[0] || s.length > count[1]))
    errors.push(`Der Plan hat ${s.length} Folien, verlangt sind ${countText(count)} einschließlich Titel, Fazit und Quellen. ${s.length > count[1] ? "Die schwächsten Aussagen streichen oder zusammenfassen" : "Weitere Aussagen aus den Rohdaten ergänzen"}.`);
  if (types[0] !== "title") errors.push('Die erste Folie muss den Typ "title" haben.');
  if (types.at(-1) !== "sources") errors.push('Die letzte Folie muss den Typ "sources" haben (Methodik und Quellen).');
  if (types.at(-2) !== "conclusion") errors.push('Die vorletzte Folie muss den Typ "conclusion" haben (Fazit).');
  for (const once of ["title", "conclusion", "sources"] as const) if (types.filter(t => t === once).length > 1) errors.push(`Der Typ "${once}" darf nur einmal vorkommen.`);
  s.forEach((r, i) => {
    if (i && r.type === s[i - 1].type) errors.push(`Folie ${r.nr}: gleicher Typ (${r.type}) wie die Folie davor. Anderen Typ wählen oder Reihenfolge ändern.`);
    if (r.statement.split(/\s+/).length < 4) errors.push(`Folie ${r.nr}: "${r.statement}" ist ein Thema, keine Aussage. Als ganzen Satz formulieren.`);
  });
  if (!s.some(r => r.role === "Wendepunkt")) errors.push('Es fehlt ein Wendepunkt: mindestens eine Folie braucht die Rolle "Wendepunkt".');
  if (s.length >= 10) {
    const distinct = new Set(types).size, charts = types.filter(t => chartTypes.includes(t)).length;
    if (distinct < 8) errors.push(`Nur ${distinct} verschiedene Folientypen; mindestens 8 verwenden.`);
    if (charts < 4) errors.push(`Nur ${charts} Diagrammfolien (${chartTypes.join(", ")}); mindestens 4 verwenden.`);
  }
  return errors;
}
