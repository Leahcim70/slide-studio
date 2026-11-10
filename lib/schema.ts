import { z } from "zod";

// Visualisation catalogue (letters refer to the design brief): the model picks one type per content slide.
// A (title) and J (sources/method) are generated from deck-level fields.
export const slideTypes = ["anteile", "entwicklung", "prognose", "groessen", "faktor", "mengen", "massnahmen", "fazit", "text"] as const;
export type SlideType = typeof slideTypes[number];
export const typeLabels: Record<SlideType, string> = {
  anteile: "B · Anteile (Donut)", entwicklung: "C · Entwicklung (Linien)", prognose: "D · Heute vs. Prognose (Säulen)",
  groessen: "E · Größenverhältnis (Kreise)", faktor: "F · Dominanter Faktor (Hero-Zahl)", mengen: "G · Mengen (Punkte)",
  massnahmen: "H · Maßnahmen + Zeitplan", fazit: "I · Fazit (3 Karten)", text: "Text (Ausnahme)",
};

// Same colour for the same category across the whole deck (shared by export and browser preview).
const palette = ["8B7CFF", "F2C14E", "E36D9B", "7FD1F7"];
export function colorFor(label: string, index = 0) {
  if (/\bUSA?\b|vereinigte staaten|amerika/i.test(label)) return "5B8CFF";
  if (/china/i.test(label)) return "FF8A4C";
  if (/\bEU\b|europ|deutschland/i.test(label)) return "3DD6B5";
  if (/rest|sonstig|übrig|andere/i.test(label)) return "5A6488";
  return palette[index % palette.length];
}
export const fmt = (v: number) => new Intl.NumberFormat("de-DE", {maximumFractionDigits: 1}).format(v);

const text = (max: number) => z.string().trim().max(max);
// Every field is required (empty when unused): simpler grammar for local structured output.
export const slideSchema = z.object({
  type: z.enum(slideTypes),
  eyebrow: text(40).describe('Kleine Zeile über dem Titel, z. B. "02 · ENTWICKLUNG"'),
  title: z.string().trim().min(1).max(100).describe("Kernaussage als Satz, nicht Thema"),
  unit: text(20).describe('Einheit der Werte in categories, z. B. "%", "GW", "Mrd. $"'),
  periods: z.array(text(24)).max(6).describe("entwicklung: Zeitpunkte; prognose: genau 2 (Ist, Prognose)"),
  categories: z.array(z.object({label: text(40), values: z.array(z.number()).max(6)})).max(8)
    .describe("Datenreihen; Länder als USA, China, EU oder Europa, Rest benennen"),
  hero: z.object({value: text(16), label: text(80)}).describe("Große Zahl: Donut-Mitte, Faktor (23×) oder Gesamtzahl"),
  highlight: z.object({value: text(16), text: text(160)}).describe("Highlight-Karte: Zusatzaussage, Delta oder Multiplikator"),
  compare: z.object({title: text(60), unit: text(20), items: z.array(z.object({label: text(40), value: z.number()})).max(4)})
    .describe("groessen: zweiter Vergleich als Balken"),
  cards: z.array(z.object({value: text(16), title: text(80), text: text(160)})).max(4).describe("massnahmen: KPI-Kacheln; fazit: 3 Karten"),
  timeline: z.array(z.object({date: text(24), text: text(60)})).max(6).describe("massnahmen: Zeitstrahl"),
  bullets: z.array(text(220)).max(5).describe("nur Typ text"),
  sourceLine: text(220).describe("Messgröße, Stand und Quelle"),
  notes: z.string().max(3000).describe("Sprechernotizen, 3–5 ganze Sätze"),
  sourceIds: z.array(z.string().max(20)).max(10),
});
export const deckSchema = z.object({
  title: z.string().trim().min(1).max(120),
  subtitle: text(200),
  topics: z.array(text(30)).max(3).describe("3 kurze Themen-Pills für die Titelfolie"),
  slides: z.array(slideSchema).min(1).max(15),
  method: text(800).describe("Methodik-Hinweise für die Quellenfolie"),
  references: z.array(text(300)).max(20).describe("Im Briefing genannte Quellen als Titel – URL"),
});
export const sourceSchema = z.object({
  id: z.string().max(20), title: z.string().max(300),
  url: z.string().url().refine(v => /^https?:\/\//.test(v)).optional(),
});
export const exportSchema = z.object({deck: deckSchema, sources: z.array(sourceSchema).max(20)});
export const briefingSchema = z.object({
  brief: z.string().trim().min(10, "Bitte beschreibe dein Thema in mindestens 10 Zeichen.").max(12000),
  model: z.string().trim().min(1).max(200),
  count: z.coerce.number().int().min(3).max(12),
  research: z.boolean(),
  query: z.string().trim().max(500),
}).refine(v => !v.research || v.query.length > 0, {message: "Bitte einen Suchbegriff eingeben."});
export type Deck = z.infer<typeof deckSchema>;
export type Slide = z.infer<typeof slideSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Briefing = z.infer<typeof briefingSchema>;
export type Evidence = Source & {text: string};

export function parseDeck(raw: string): Deck {
  const clean = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim()
    .replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
  return deckSchema.parse(JSON.parse(clean));
}

// errors: the slide cannot be drawn as its type (worth a repair pass).
// warnings: checklist violations the user can fix in the editor.
export function checkSlide(slide: Slide, previous?: Slide) {
  const errors: string[] = [], warnings: string[] = [];
  const cats = slide.categories, n = (k: number) => cats.every(c => c.values.length === k);
  switch (slide.type) {
    case "anteile": if (cats.length < 2 || !n(1)) errors.push("anteile braucht mindestens 2 categories mit je genau 1 Wert"); break;
    case "entwicklung": if (slide.periods.length < 2 || !cats.length || !n(slide.periods.length)) errors.push("entwicklung braucht mindestens 2 periods und je category so viele values wie periods"); break;
    case "prognose": if (slide.periods.length !== 2 || !cats.length || !n(2)) errors.push("prognose braucht genau 2 periods (Ist, Prognose) und je category 2 values"); break;
    case "groessen": if (cats.length !== 2 || !n(1) || cats.some(c => c.values[0] <= 0)) errors.push("groessen braucht genau 2 categories mit je 1 positiven Wert"); break;
    case "faktor": if (!slide.hero.value || !cats.length || !n(1)) errors.push("faktor braucht hero.value (z. B. 23×) und categories mit je 1 Wert"); break;
    case "mengen": if (!cats.length || !n(1) || cats.some(c => !Number.isInteger(c.values[0]) || c.values[0] < 0) || cats.reduce((s, c) => s + c.values[0], 0) > 150) errors.push("mengen braucht categories mit je 1 ganzzahligen Wert, Summe höchstens 150 (sonst Typ faktor)"); break;
    case "massnahmen": if (slide.cards.length < 2 || slide.timeline.length < 2) errors.push("massnahmen braucht 2–4 cards und mindestens 2 timeline-Punkte"); break;
    case "fazit": if (slide.cards.length < 2) errors.push("fazit braucht 2–4 cards"); break;
    case "text": if (!slide.bullets.some(b => b.trim())) errors.push("text braucht mindestens 1 Stichpunkt"); break;
  }
  const visible = [slide.title, slide.hero.label, slide.highlight.text, slide.compare.title, ...slide.cards.flatMap(c => [c.title, c.text]), ...slide.timeline.map(t => t.text), ...slide.bullets];
  const words = visible.join(" ").split(/\s+/).filter(w => /\p{L}/u.test(w)).length;
  if (words > 40) warnings.push(`${words} Wörter sichtbar (max. 40)`);
  if (previous && previous.type === slide.type) warnings.push("gleicher Typ wie die vorige Folie");
  if (slide.type !== "text" && slide.type !== "fazit" && !slide.sourceLine) warnings.push("Quellenzeile fehlt");
  if ((slide.notes.match(/[.!?](\s|$)/g) ?? []).length < 3) warnings.push("Sprechernotizen kürzer als 3 Sätze");
  if (JSON.stringify(slide).includes("[__]")) warnings.push("enthält Platzhalter [__]");
  return {errors, warnings};
}

const blank = {unit: "", periods: [], categories: [], hero: {value: "", label: ""}, highlight: {value: "", text: ""}, compare: {title: "", unit: "", items: []}, cards: [], timeline: [], bullets: [], sourceLine: "", sourceIds: []};
export const emptySlide = (type: SlideType = "text"): Slide => ({...structuredClone(blank), type, eyebrow: "", title: "Neue Aussage", notes: ""});

// Demo = the compute/capital/model comparison (figures as supplied in the user's briefing, Stand Herbst 2026).
export const demoDeck: Deck = {
  title: "Die KI-Schere öffnet sich",
  subtitle: "Rechenleistung, Kapital und Modelle: USA, China und Europa im Vergleich · Stand Herbst 2026",
  topics: ["Rechenleistung", "Kapital", "Modelle"],
  slides: [
    {...blank, type: "anteile", eyebrow: "01 · RECHENLEISTUNG", title: "Fast drei Viertel der KI-Rechenleistung stehen in den USA", unit: "%",
      categories: [{label: "USA", values: [72.2]}, {label: "China", values: [9.6]}, {label: "EU", values: [5.1]}, {label: "Rest der Welt", values: [13.1]}],
      hero: {value: "72 %", label: "in den USA"}, highlight: {value: "78 %", text: "der im 1. Halbjahr 2026 neu gelieferten Rechenleistung gingen in die USA."},
      sourceLine: "Anteil an der seit 2022 gelieferten KI-Chip-Leistung (H100-Äquivalente), Stand Mitte 2026 · Quelle: Epoch AI",
      notes: "Gemessen wird, wohin KI-Chips seit 2022 geliefert wurden, umgerechnet in H100-Äquivalente auf Basis von Zollstatistiken. Die USA vereinen 72,2 Prozent dieser Rechenleistung, China 9,6 und die EU 5,1 Prozent. Unter Rest der Welt fallen unter anderem Malaysia mit 2,4 sowie Indien und Japan mit je 1,6 Prozent. Bei den Neulieferungen im ersten Halbjahr 2026 lag der US-Anteil sogar bei 78 Prozent."},
    {...blank, type: "entwicklung", eyebrow: "02 · ENTWICKLUNG", title: "Der Abstand wächst, statt zu schrumpfen", unit: "%", periods: ["[__]", "Mitte 2026"],
      categories: [{label: "USA", values: [57.5, 72.2]}, {label: "China", values: [16.1, 9.6]}],
      highlight: {value: "+14,7 PP", text: "Zuwachs beim US-Anteil; China verliert 6,5 Prozentpunkte."},
      sourceLine: "Anteil an gelieferter KI-Chip-Leistung (H100-Äquivalente) · Quelle: Epoch AI",
      notes: "Der US-Anteil an der gelieferten KI-Rechenleistung ist von 57,5 auf 72,2 Prozent gestiegen. Chinas Anteil ist im selben Zeitraum von 16,1 auf 9,6 Prozent gefallen. Exportkontrollen dürften dazu beitragen, Eigenentwicklungen wie Huawei Ascend sind darin aber nur unvollständig erfasst. Das Startjahr der Reihe muss noch aus der Quelle ergänzt werden."},
    {...blank, type: "mengen", eyebrow: "03 · KAPAZITÄT", title: "35 zu 5 zu 2 Gigawatt", unit: "GW",
      categories: [{label: "USA", values: [35]}, {label: "China", values: [5]}, {label: "EU", values: [2]}],
      hero: {value: "42 GW", label: "betriebene KI-Rechenkapazität 2026"},
      sourceLine: "Betriebene KI-Rechenzentrumskapazität 2026 · 1 Punkt = 1 GW · Quelle: Local AI Report #5",
      notes: "Gemessen an der betriebenen Rechenzentrumsleistung für KI liegen die USA mit 35 Gigawatt weit vorn. China kommt auf 5, die EU auf 2 Gigawatt. Bis 2031 soll der EU-Anteil nur von 5 auf 5,6 Prozent steigen, China auf etwa 15 Prozent, während die USA mit rund 68 Prozent dominant bleiben. Diese Werte messen Strom, nicht Chips, und sind deshalb nicht direkt mit Folie 1 vergleichbar."},
    {...blank, type: "groessen", eyebrow: "04 · STANDORTE", title: "Der größte US-Standort ist 15-mal so groß wie der europäische", unit: "MW",
      categories: [{label: "USA", values: [1250]}, {label: "Europa", values: [83]}],
      compare: {title: "Bauzeit bis Netzanschluss", unit: "Monate", items: [{label: "USA", value: 24}, {label: "Deutschland", value: 42}]},
      sourceLine: "Größter Einzelstandort in MW; Bauzeit ab vollständiger Genehmigung · Quelle: Local AI Report #5",
      notes: "Der größte KI-Rechenzentrumsstandort der USA hat 1.250 Megawatt, der größte in Europa 83 Megawatt. Die Kreisflächen bilden dieses Verhältnis maßstabsgetreu ab. Hinzu kommt die Geschwindigkeit: Ein vollständig genehmigtes Rechenzentrum geht in den USA im Schnitt nach 24 Monaten ans Netz, in Deutschland erst nach 42 Monaten."},
    {...blank, type: "faktor", eyebrow: "05 · PRIVATES KAPITAL", title: "23-mal mehr privates KI-Kapital als in China", unit: "Mrd. $",
      categories: [{label: "USA", values: [285.88]}, {label: "Europa", values: [20.92]}, {label: "China", values: [12.41]}],
      hero: {value: "23×", label: "USA gegenüber China"},
      sourceLine: "Private KI-Investitionen 2025 in Mrd. US-Dollar · Quelle: Stanford AI Index 2026",
      notes: "Private Investoren haben 2025 in den USA 285,88 Milliarden Dollar in KI gesteckt, in Europa 20,92 und in China 12,41 Milliarden. Allein Kalifornien kommt auf 218 Milliarden, mehr als drei Viertel der US-Summe. Seit 2024 wuchsen die Investitionen in den USA um 160,2 Prozent, in China um 32,2 und in Europa um 7,2 Prozent. Wichtig für China: Staatliche Lenkungsfonds haben zwischen 2000 und 2023 schätzungsweise 184 Milliarden Dollar investiert, die hier nicht enthalten sind."},
    {...blank, type: "groessen", eyebrow: "06 · KONZERNINVESTITIONEN", title: "Vier US-Konzerne investieren 2026 über 25-mal so viel wie ByteDance", unit: "Mrd. $",
      categories: [{label: "USA: Amazon, Alphabet, Microsoft, Meta", values: [720]}, {label: "China: ByteDance", values: [28]}],
      highlight: {value: "15–20 %", text: "So hoch sind Chinas gesamte KI-Infrastruktur-Investitionen im Vergleich zu den USA."},
      sourceLine: "Geplante Investitionen 2026 in Mrd. US-Dollar (US-Konzerne: Untergrenze von 720–745) · Quellen: datacentres.com, StockHub, Futurum",
      notes: "Amazon, Alphabet, Microsoft und Meta planen für 2026 zusammen rund 720 bis 745 Milliarden Dollar an Investitionen, überwiegend für KI-Infrastruktur. Chinas größter Einzelinvestor ByteDance hat sein Budget auf 200 Milliarden Yuan angehoben, rund 28 Milliarden Dollar. Chinas gesamte KI-Infrastruktur-Investitionen von über 932 Milliarden Yuan entsprechen nur 15 bis 20 Prozent der US-Werte. Europa hat keinen Konzern dieser Größenordnung; die europäischen Ausgaben für KI-Server werden 2026 auf 47 Milliarden Dollar geschätzt."},
    {...blank, type: "mengen", eyebrow: "07 · MODELLE", title: "Bei bedeutenden Modellen liegt Europa fast bei null", unit: "Modelle",
      categories: [{label: "USA", values: [50]}, {label: "China", values: [30]}, {label: "Europa", values: [2]}],
      hero: {value: "82", label: "bedeutende KI-Modelle 2025"},
      sourceLine: "Bedeutende KI-Modelle 2025 nach Herkunft · 1 Punkt = 1 Modell · Quelle: Stanford AI Index 2026",
      notes: "Der Stanford AI Index zählt für 2025 50 bedeutende KI-Modelle aus den USA, 30 aus China und 2 aus Europa. Jeder Punkt steht für ein Modell. Europa ist bei der Entwicklung großer Modelle damit kaum sichtbar, trotz eines höheren privaten Investitionsvolumens als China."},
    {...blank, type: "entwicklung", eyebrow: "08 · LEISTUNG", title: "Chinas Rückstand bei der Modellqualität ist fast verschwunden", unit: "PP", periods: ["Mai 2023", "2026"],
      categories: [{label: "Rückstand China", values: [31.6, 2.7]}],
      highlight: {value: "−28,9 PP", text: "Mai 2023 lag der Abstand je nach Benchmark bei 17,5 bis 31,6 Punkten."},
      sourceLine: "Abstand zwischen bestem US- und bestem chinesischen Modell · Quelle: Stanford AI Index 2026",
      notes: "Mai 2023 lag das beste chinesische Modell je nach Benchmark 17,5 bis 31,6 Prozentpunkte hinter dem besten US-Modell. Heute beträgt der Abstand nur noch 2,7 Prozent. China holt also mit einem Bruchteil des Geldes und der Chips fast auf: Effizienz statt Masse. Die Quelle nennt den heutigen Wert in Prozent, den früheren in Prozentpunkten; das ist vor der Verwendung zu prüfen."},
    {...blank, type: "massnahmen", eyebrow: "09 · EUROPAS ANTWORT", title: "Europa mobilisiert 200 Mrd. € – Wirkung frühestens ab 2027",
      cards: [{value: "200 Mrd. €", title: "InvestAI", text: "mobilisierte Investitionen"}, {value: "20 Mrd. €", title: "Fonds", text: "für KI-Gigafactories"}, {value: "5", title: "Gigafactories", text: "mit je ca. 100.000 Chips"}, {value: "13", title: "AI Factories", text: "in 17 Mitgliedstaaten"}],
      timeline: [{date: "Feb. 2025", text: "InvestAI angekündigt"}, {date: "bis heute", text: "13 AI Factories umgesetzt"}, {date: "Anfang 2027", text: "Vergabeentscheidungen"}, {date: "ab 2027", text: "erste Gigafactories"}],
      sourceLine: "Quellen: OECD.AI (InvestAI), HPCwire, The Good Lobby",
      notes: "Mit InvestAI will die EU seit Februar 2025 insgesamt 200 Milliarden Euro für KI mobilisieren. Darin enthalten ist ein neuer Fonds über 20 Milliarden Euro für bis zu fünf KI-Gigafactories mit jeweils rund 100.000 Chips der neuesten Generation. Die Vergabeentscheidungen fallen Anfang 2027, erste Gigafactories sollen ab 2027 in Betrieb gehen. Bereits umgesetzt sind 13 AI Factories in 17 Mitgliedstaaten."},
    {...blank, type: "fazit", eyebrow: "10 · FAZIT", title: "Rechenleistung entscheidet – aber nicht allein",
      cards: [{value: "1", title: "USA dominieren die Infrastruktur", text: "72,2 % der Chips, 35 GW Rechenzentren."}, {value: "2", title: "China setzt auf Effizienz", text: "2,7 % Rückstand trotz 9,6 % der Chips."}, {value: "3", title: "Europa fehlt die Größe", text: "US-Konzerne investieren 2026 über dreimal mehr."}],
      notes: "Erstens konzentriert sich die KI-Infrastruktur immer stärker in den USA, bei Chips wie bei Rechenzentren. Zweitens zeigt China, dass Modellqualität nicht allein vom Kapital abhängt. Drittens sind Europas 200 Milliarden Euro über mehrere Jahre gestreckt und großteils privat, während die vier US-Konzerne allein 2026 mehr als das Dreifache investieren."},
  ],
  method: "Die Werte beruhen auf unterschiedlichen Messgrößen: gelieferte KI-Chips in H100-Äquivalenten, betriebene Rechenzentrumsleistung in Gigawatt, private Investitionen und Konzerninvestitionen. Sie sind deshalb nicht direkt vergleichbar. Chinas Kapazitäten und staatliche Mittel werden in westlichen Statistiken tendenziell unterschätzt. Zahlen vor der Verwendung an den Originalquellen prüfen. Offen: Startjahr der Zeitreihe auf Folie 2; Einheit des heutigen Modellabstands auf Folie 8.",
  references: [
    "Epoch AI via FourWeekMBA – US Holds 72% of the World's AI Chip Compute",
    "OfficeChai – US share of new compute 78% in H1 2026",
    "Crypto Briefing – Epoch AI data",
    "Local AI Report #5 – Europe's AI Compute Gap (llmconfigurator.com)",
    "Implicator – Europe 2031 scenario",
    "Stanford HAI – 2026 AI Index Report",
    "The Next Web – Stanford AI Index 2026",
    "datacentres.com – Hyperscaler capex trends",
    "StockHub – China's AI Capex 2026",
    "Futurum – AI Capex 2026",
    "OECD.AI – InvestAI",
    "HPCwire – EC and EIB MoU on AI Gigafactories",
    "The Good Lobby – Gigafactories timeline",
  ],
};
