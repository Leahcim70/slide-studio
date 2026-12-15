# Slide Studio

> Dieser Proof of Concept (PoC) wurde für das Fokusgruppentreffen am 14.12.2026 im Digital Hub Aachen gebaut.

Lokales Präsentationsstudio für macOS. Lokale Modelle (llama.cpp) entscheiden nur über Inhalt und Folientyp; gezeichnet wird ausschließlich von deterministischem Code. Masterformat ist HTML auf einer festen Leinwand von 1920×1080 px. Daraus entstehen Vorschau, Präsentationsmodus, PDF und PPTX.

```text
Rohdaten → STORYLINE → ART DIRECTOR → SPEC (JSON je Folie) → REVIEW → RENDER (HTML) → QA → FIX
                LLM          LLM            LLM                  Code       Code + Vision-LLM   LLM
```

## Einrichtung

```bash
npm ci
npx playwright install chromium     # einmalig, ca. 150 MB
```

Voraussetzungen: Node ≥ 22.13 und ein laufender `llama-server` (llama.cpp). Server und Modelle stehen in `.env.local`: `LLM_BASE_URL` (Vorgabe `http://127.0.0.1:8080`), `LLM_MODEL` für alle Schritte (Vorgabe `qwen4`) und bei Bedarf `LLM_MODEL_<SCHRITT>` für einen einzelnen (`STORYLINE`, `ART_DIRECTOR`, `SPEC`, `FIX`, `VISION_QA`, `CLARIFY`, `REVIEW`). Die Modellnamen sind die aus dem Models-Preset des Servers; `VISION_QA` braucht ein Modell mit Bildeingabe. Alles läuft offline; beim Rendern gibt es keine externen Requests.

## Aufruf

```bash
# Rohdaten → Präsentation (alle Schritte, ohne manuellen Eingriff)
npm run generate -- tests/fixtures/ki-rechenmacht-rohdaten.md --theme all --out output/mein-lauf

# Fertige Spezifikation ohne Modell rendern (Lint, Screenshots, Exporte)
npm run render -- tests/fixtures/deck-example.json --theme editorial --out output/demo

# Vorschau, Editor und Präsentationsmodus
npm run dev            # http://127.0.0.1:3000
```

In der Oberfläche legt „Neue Präsentation" einen Lauf aus eingefügten Rohdaten an. Der optionale Titel dient nur der eigenen Ordnung: Er benennt das Laufverzeichnis (`output/<titel>`, sonst ein Zeitstempel) und damit den Eintrag in der Laufliste. An das Modell geht er nicht. Unter „Anweisungen" stehen allgemeine Vorgaben für die ganze Präsentation (Zielgruppe, Schwerpunkt, Ton); sie gehen an die Schritte STORYLINE, ART DIRECTOR und SPEC. Zahlen kommen weiter nur aus den Rohdaten. Eine Folienzahl („4-5 Slides“, „6 bis 8 Folien“, „höchstens 8 Folien“) liest der Code aus den Anweisungen, ersatzweise aus den Rohdaten, und prüft den Plan dagegen; sie zählt Titel, Fazit und Quellen mit (4 bis 16 Folien). Ohne Angabe bleibt es bei 10–14.

**Rückfragen.** Der erste Klick auf „Erstellen" prüft die Anweisungen (`/api/clarify`). Die Folienzahl klärt der Code ohne Modell: Nennen die Anweisungen eine Zahl, fragt er, ob Titel, Fazit und Quellen mitzählen; nennen nur die Rohdaten eine, ob sie gelten soll. Alles andere Unklare fragt das Modell (`prompts/clarify.md`, Schritt `clarify` in `config.yaml`, höchstens drei Fragen, nur wenn Anweisungen vorhanden sind). Beantwortete Fragen stehen als „Rückfrage/Antwort" vor den Anweisungen und damit in `00-instructions.md`; offen gelassene Fragen ändern nichts. Der zweite Klick startet den Lauf. Die CLI stellt keine Rückfragen.

**Korrektur per Chat.** Unter der Spezifikation nimmt ein Eingabefeld einen Wunsch für die gezeigte Folie entgegen („Titel kürzen", „der Wert ist 36 %", „Befunde beheben"). Das Modell des Schritts `fix` schreibt die Folie neu (`prompts/chat.md`, `/api/chat`); es bekommt die Rohdaten des Laufs (`00-input.md`, falls vorhanden), die Folie und ihre QA-Befunde. Zahlen dürfen aus den Rohdaten, der bisherigen Folie oder dem Wunsch stammen; was die Prüfungen danach noch beanstanden, steht als Hinweis im Chat. „Typ stack" im Wunsch wechselt den Folientyp (nicht bei Titel, Fazit, Quellen). Das Ergebnis landet ungespeichert im Editor, „Rückgängig" stellt die Folie wieder her. Der Chat ändert immer nur eine Folie; Folien löschen, teilen oder umsortieren kann er nicht. Erstellung, Rückfragen und Chat laufen nacheinander: Solange ein Modellauftrag läuft, wird ein zweiter abgelehnt.

Optionen von `generate`:

| Option | Bedeutung |
|---|---|
| `--theme dark-tech\|editorial\|corporate\|all` | Theme, Standard aus `config.yaml` |
| `--out output/<lauf>` | Laufverzeichnis, Standard ist ein Zeitstempel |
| `--from storyline\|art_director\|spec\|review\|render` | Ab diesem Schritt neu rechnen; frühere Schritte werden aus dem Laufverzeichnis gelesen |
| `--no-vision` | Sichtprüfung auslassen (der DOM-Lint läuft immer) |
| `--no-export` | Kein HTML/PDF/PPTX schreiben |
| `--instructions "<text>"` | Allgemeine Vorgaben für die Präsentation (Zielgruppe, Schwerpunkt, Ton) |
| `--images` | Bilderzeugung für diesen Lauf einschalten (sonst `images.enabled` in `config.yaml`) |

### Ergebnis eines Laufs

```text
output/<lauf>/00-input.md             Rohdaten des Laufs
output/<lauf>/00-instructions.md      Anweisungen des Laufs (gelten auch bei --from, wenn keine neuen angegeben sind)
output/<lauf>/01-storyline.json       Kernbotschaften und Planungstabelle
output/<lauf>/02-art-director.json    überarbeitete Planung mit Begründungen
output/<lauf>/03-spec.json            JSON-Spezifikation aller Folien
output/<lauf>/03-review.json          Inhaltsprüfung: Befunde, überarbeitete Folien, Deck danach
output/<lauf>/pipeline.log            jeder Modellaufruf mit vollständiger Antwort
output/<lauf>/<theme>/04-render.html  gerenderte Folien (letzte Runde)
output/<lauf>/<theme>/05-qa-roundN.json, 06-fix-roundN.json
output/<lauf>/<theme>/preview/NN.png  Screenshot jeder Folie
output/<lauf>/<theme>/deck.json       endgültige Spezifikation
output/<lauf>/<theme>/qa-report.json  alle Befunde
output/<lauf>/<theme>/deck.html       eigenständige Präsentation (offline, eine Datei)
output/<lauf>/<theme>/deck.pdf, deck.pptx
```

Die Spezifikation hat kein Theme: die Schritte 1–3 laufen einmal, Rendern, QA und FIX je Theme.

### Präsentieren

`deck.html` öffnen (oder in der Oberfläche „Präsentieren"). Pfeiltasten, Leertaste oder Klick blättern, `F` schaltet Vollbild, `P` öffnet die Presenter-View in einem zweiten Fenster (aktuelle Folie, nächste Folie, Notizen, Uhr).

In der Oberfläche startet „Präsentieren" direkt im Vollbild; `Esc` beendet die Präsentation und führt zurück in den Editor. Der Browser verlässt das Vollbild, sobald `P` das zweite Fenster öffnet. Mit Presenter-View deshalb: „Präsentieren", `P`, Fenster auf den eigenen Bildschirm schieben, dann noch einmal „Präsentieren". Die Presenter-View verbindet sich innerhalb einer Sekunde wieder.

## Konfiguration (`config.yaml`)

- `models`: Modell je Schritt (`storyline`, `art_director`, `spec`, `fix`, `vision_qa`).
- `steps.<schritt>`: `temperature`, `think`, `timeout_s` (Abbruch, wenn so lange kein Token kommt), `retries` (Versuche bei ungültiger Antwort), `keep_alive`, `num_ctx`, `max_tokens`.
- `qa`: `review` (Inhaltsprüfung an/aus), `vision` (Sichtprüfung an/aus), `fix_rounds`, `max_words`. Die Inhaltsprüfung liest das fertige Deck einmal gegen die Rohdaten (falsch beschriftete Zahlen, Hervorhebung neben dem Titel, Tippfehler, fehlende Themen) und lässt Folien mit Befunden neu schreiben; Zahlen kommen dabei weiter nur aus den Rohdaten. Befunde, die sich so nicht beheben lassen, stehen im `qa-report`. Gemessen am Beispieldeck: `qwen4` als eigener Prüfer fand die zwei wichtigsten Fehler in knapp 5 Minuten, `gemma4-12b` keinen.
- `images`: generierte Bilder für Titelfolien, standardmäßig aus (siehe unten).

Die 16 Folientypen stehen mit ihrem Datentyp in `prompts/slide-types.md`. Für Umfragedaten gibt es `stack` (100-%-Balken für eine Antwortskala) und `groups` (dieselbe Messgröße für 2–3 Gruppen auf gemeinsamer Skala); ihr Beispiel für den SPEC-Prompt liegt in `prompts/examples/slides.json`. Der Plan wird zusätzlich darauf geprüft, dass keine zwei Inhaltsfolien dieselbe Kennzahl in der Aussage tragen. Jede Fazit-Karte hat neben Aussage und Beleg eine Konsequenz (`action`).

Die Pipeline bündelt Aufrufe je Modell: erst alle Sichtprüfungen einer Runde, dann alle Korrekturen. Nach einer Korrektur werden nur die geänderten Folien erneut angesehen.

## Qualitätsprüfung

1. **DOM-Lint** (immer, in Chromium auf den gerenderten Folien): Textüberlauf, Überlappung von Texten, Elemente außerhalb der Ränder, mehr als 40 sichtbare Wörter, fehlende Quelle oder Notizen, gleicher Folientyp wie die Vorgängerfolie, Kontrast unter 4,5:1 (unter 40 px) bzw. 3:1 (ab 40 px). `table` und `sources` sind vom Wortlimit ausgenommen; sie sind durch ihr Schema begrenzt.
2. **Sichtprüfung** (Vision-Modell, ein Screenshot je Aufruf): meldet nur echte Fehler als JSON. Einen Überlauf, den der DOM-Lint nicht gemessen hat, verwirft die Pipeline.
3. **Inhaltsprüfung im SPEC-Schritt**: Zahlen müssen wörtlich in den Rohdaten stehen, Texte nutzen das deutsche Zahlenformat, Titel sind Aussagen.

FIX korrigiert nur betroffene Folien und darf keine Zahlen ändern; eine Korrektur, die Zahlen ändert, wird verworfen. Hat eine Folie nach der Inhaltskorrektur weiter Befunde, darf FIX in der nächsten Runde ihren Typ wechseln: Das Modell wählt einen erlaubten Typ (`prompts/fix-type.md`; nicht der bisherige, nicht der einer Nachbarfolie, nie `title`, `conclusion`, `sources`), dann wird die Folie mit dem Schema dieses Typs neu geschrieben. Titel, Quelle und Notizen bleiben, alle Zahlen müssen schon auf der alten Folie stehen; sonst bleibt die alte Folie. Eine Folie teilen kann FIX nicht.

## Generierte Bilder (optional)

```bash
npm run images:setup -- --check   # Status: venv, mflux, Modelle, Gewichte
npm run images:setup              # lädt die Gewichte des konfigurierten Modells (flux2-klein-4b: ca. 16 GB)
```

Danach `images.enabled: true` in `config.yaml` oder `--images` beim Aufruf. Der Prompt enthält nur die Substantive des Titels und die Theme-Farben als Farbwörter: Ganze Sätze und Hex-Codes zeichnet das Bildmodell als verstümmelte Schrift ins Bild. Bilder gibt es nur für Titelfolien, sie werden nach den LLM-Schritten erzeugt (die Sprachmodelle werden vorher entladen) und unter `.cache/images/` nach Prompt, Modell, Seed und Größe abgelegt, sodass Korrekturläufe nichts neu erzeugen. Fehlt der Provider, fehlen die Gewichte oder läuft die Erzeugung in den Timeout, bleibt die SVG-Illustration und der `qa-report` bekommt eine Warnung. Der Provider `ollama` ist nur ein Platzhalter, bis Ollama Bildmodelle über die API anbietet.

## Aufbau

```text
themes.json                 Design-Tokens: drei Themes, Typo-Skala, Raster
config.yaml                 Modelle, Schritte, QA, Bilder
prompts/*.md                System-Prompt je Schritt; prompts/examples/ enthält die Musterbeispiele
assets/fonts|icons|illustrations   lokale Schriften (woff2), Lucide-Icons, 12 SVG-Illustrationen
lib/deck/schema.ts          zod-Schema je Folientyp, Icon- und Illustrations-Whitelist
lib/deck/slides.tsx         ein Template je Folientyp
lib/deck/charts.ts          ECharts als statisches SVG
lib/deck/slide.css          Leinwand, Raster, Typo-Skala
lib/deck/theme.ts           Tokens → CSS-Variablen, Zahlenformat, Kategorie → Farbe
lib/deck/render.tsx         Spezifikation → HTML
lib/deck/player.ts          Präsentationsmodus und eigenständiger HTML-Export
lib/qa.ts                   DOM-Lint, Screenshots
lib/export.ts               PDF, PPTX (Stufe 1: Bild je Folie plus Notizen); Schnittstelle für Stufe 2
lib/images.ts               Bild-Provider
lib/pipeline/               llm.ts (llama-server), plan.ts (Planungstabelle), steps.ts (LLM-Schritte), run.ts (Ablauf)
scripts/                    generate.ts, render.ts, illustrations.ts, images-setup.ts
app/page.tsx, app/api       Vorschau, Editor, Exporte
```

## Neuen Folientyp hinzufügen

1. `lib/deck/schema.ts`: Schema in `slideSchemas` ergänzen (gemeinsame Felder über `...base`, optionale Teile als `nullable`) und in die `discriminatedUnion` aufnehmen.
2. `lib/deck/slides.tsx`: Template in `templates` ergänzen. Layout nur mit Flexbox/Grid, jedes Textelement bekommt `data-qa="<feldname>"`, nur die fünf Schriftgrößen der Skala.
3. `lib/deck/slide.css`: Stile für `.t-<typ>`, Variante `b` über `.v-b`.
4. `tests/fixtures/deck-example.json`: eine Beispielfolie. Die Tests verlangen ein Beispiel je Typ und prüfen es in allen Themes mit dem Lint.
5. `prompts/slide-types.md`: eine Zeile, wofür der Typ passt; dazu ein Beispiel in `prompts/examples/a/deck.json`.

## Neues Theme hinzufügen

1. `themes.json`: Eintrag unter `themes` mit denselben Schlüsseln wie die vorhandenen (`glow` ist optional und erzeugt den radialen Verlauf).
2. Schrift als `assets/fonts/<name-in-kleinbuchstaben-mit-bindestrich>.woff2` ablegen, falls sie neu ist.
3. `npm test`: der Lint prüft die Beispielfolien auch im neuen Theme, unter anderem den Kontrast aller Textfarben.

Die vier häufigsten Kategorien eines Decks behalten deckweit ihre Farbe. Wären auf einer Folie alle Kategorien grau (Umfragedaten: jede Antwort kommt nur einmal vor), bekommt die Folie die Palette für sich. Ein Donut mit Prozentwerten unter 100 % erhält ein graues Segment „Rest“. Kategoriefarben (`cat`) und `neutral` werden nur für Flächen verwendet; Beschriftungen stehen immer in Textfarbe.

## Tests

```bash
npm test          # Schemas, Templates (Render + Lint je Typ und Theme), Pipeline mit nachgebildetem Modell, Exporte, Bilder
npm run check     # Typecheck, Tests, Build
```

## Grenzen

- PPTX ist Stufe 1: optisch identisch, aber nicht editierbar. Die Schnittstelle für den hybriden Export (Stufe 2) ist in `lib/export.ts` vorbereitet, nicht gebaut.
- Diagrammtexte werden beim Rendern ohne Browser gesetzt; ihre Breite wird geschätzt. Der DOM-Lint misst das Ergebnis im Browser und meldet Abweichungen.
- Die neue Pipeline nutzt keine Websuche und liest Rohdaten als Text (Markdown, TXT).
- Die Anwendung ist für einen Nutzer auf diesem Rechner gedacht, ohne Anmeldung.

## Lizenz

Du möchtest meine Arbeit verwenden oder weiterführen? Das freut mich! Bitte informiere mich vorher kurz über ein [Issue](https://github.com/Leahcim70/slide-studio/issues), dann stimmen wir uns ab.

© 2026 Michael Lantzen. Alle Rechte vorbehalten, Details stehen in [LICENSE](LICENSE).

Ausgenommen sind Bestandteile Dritter, für sie gelten deren eigene Lizenzen:

- **Schriften** in `assets/fonts/` (DM Sans, Inter, Sora, Space Grotesk): SIL Open Font License 1.1, Text je Schrift daneben.
- **Icons** in `assets/icons/` (Lucide): ISC, teilweise MIT, siehe `assets/icons/LICENSE.txt`.
- **npm-Pakete, Chromium, mflux und Modellgewichte** liegen nicht im Repository. Sie werden bei der Einrichtung geladen und stehen unter ihren eigenen Lizenzen.

Der HTML-Export (`deck.html`) bettet Schriften und Icons ein und enthält deshalb deren Lizenztexte als Kommentar am Dateiende. Der Kommentar muss bei der Weitergabe erhalten bleiben.

**Daten.** Die Zahlen in `tests/fixtures/` stammen aus den dort genannten Quellen (unter anderem Bitkom, Destatis, Epoch AI, Stanford HAI, Artificial Analysis); die Rechte daran liegen bei den Herausgebern. Die Musterbeispiele in `prompts/examples/` zeigen den Modellen nur das Format. Ihre Zahlen und Quellenangaben sind ungeprüft und nicht zum Zitieren geeignet.

Genannte Produkt- und Firmennamen gehören ihren Inhabern. Eine Verbindung zu ihnen besteht nicht.
