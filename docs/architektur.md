# Slide Studio – Architektur

Stand: 11.12.2026

## Überblick

Slide Studio macht aus Rohdaten (Markdown oder Text) eine Präsentation. Lokale Sprachmodelle entscheiden nur über Inhalt und Folientyp, gezeichnet wird ausschließlich von deterministischem Code. Masterformat ist HTML auf einer Leinwand von 1920×1080 px; daraus entstehen Vorschau, Präsentationsmodus, PDF und PPTX.

Harness, Skills und Tools sind keine Namen aus dem Code, sondern eine Sicht auf ihn. Sie teilen das Programm in drei Schichten:

| Schicht | Was sie hier ist | Wo sie liegt |
| --- | --- | --- |
| Harness | Der Code, der den Ablauf steuert: Er ruft die Modelle auf, prüft jede Antwort, wiederholt bei Fehlern und speichert jeden Zwischenstand. | `lib/pipeline/run.ts`, `lib/pipeline/llm.ts`, `app/api/` |
| Skills | Das Können je Schritt: System-Prompt, Musterbeispiele, Antwortschema und Prüfregeln. | `prompts/`, `lib/pipeline/steps.ts`, `lib/pipeline/plan.ts`, `lib/deck/schema.ts` |
| Tools | Deterministische Werkzeuge ohne Modell: Renderer, Diagramme, DOM-Lint, Screenshots, Export, Bilderzeugung. | `lib/deck/`, `lib/qa.ts`, `lib/export.ts`, `lib/images.ts` |

Das Programm ist eine feste Pipeline, kein Agent: Kein Modell ruft selbst ein Tool auf. Die Reihenfolge der Schritte steht im Code, und das Modell liefert in jedem Schritt nur JSON zurück.

## Harness

Das Harness ist der gesamte Code um die Modelle herum: Es bestimmt, welcher Schritt wann läuft, und übernimmt keine Modellantwort ungeprüft.

| Teil | Aufgabe | Datei |
| --- | --- | --- |
| Einstieg | Nimmt Rohdaten, Anweisungen und Theme entgegen, über die Oberfläche (`/api/generate`) oder die CLI (`npm run generate`). Beide rufen dieselbe Funktion `runPipeline`. | `app/api/shared.ts`, `scripts/generate.ts` |
| Ablaufsteuerung | Führt die feste Schrittfolge aus und schreibt jedes Ergebnis ins Laufverzeichnis `output/<lauf>/`. Mit `--from` rechnet ein Lauf ab einem Schritt neu und liest die früheren Ergebnisse von dort. | `lib/pipeline/run.ts` |
| Modellanbindung | Ein gestreamter Aufruf je Schritt an den lokalen llama-server (llama.cpp). Ein Server, der nicht auf diesem Rechner läuft, wird abgelehnt: Rohdaten verlassen den Rechner nicht. | `lib/pipeline/llm.ts` (`llmChat`) |
| Strukturierte Antwort | Schickt das JSON-Schema mit, prüft die Antwort erneut gegen Schema und Zusatzregeln und gibt die Fehler ans Modell zurück, bis zu `retries` Versuche. | `lib/pipeline/llm.ts` (`structured`) |
| Konfiguration | Temperatur, Thinking, Timeout, Wiederholungen und Tokenbudget je Schritt aus `config.yaml`. Server und Modell je Schritt kommen aus der Umgebung (`.env.local`). | `lib/config.ts` |
| Protokoll | Schreibt jeden Modellaufruf mit vollständiger Antwort nach `pipeline.log`. | `app/api/shared.ts`, `scripts/generate.ts` |

Vier Schutzmechanismen fangen die typischen Ausfälle lokaler Modelle ab:

- **Leerlauf-Timeout.** Abgebrochen wird erst, wenn `timeout_s` lang kein Token kommt. Hat die Antwort begonnen, gelten 60 s Stille als Hänger; die Teilantwort zählt dann als Fehlversuch.
- **Budget beim Nachdenken verbraucht.** Endet eine Antwort am Tokenbudget, wiederholt das Harness den Aufruf einmal ohne Thinking.
- **Verbindungsabbruch.** Ein abgebrochener Aufruf wird einmal wiederholt.
- **Ein Auftrag zur Zeit.** Solange in der Oberfläche ein Modellauftrag läuft, wird ein zweiter mit HTTP 429 abgelehnt. Vor jeder Arbeit in Chromium entlädt das Harness die Modelle aus dem Speicher.

## Skills

Ein Skill ist hier das Paket, das einen Modellschritt zu seiner Aufgabe befähigt: System-Prompt, Musterbeispiele, Antwortschema und Prüfregeln. Es gibt keinen Skill-Ordner und keine Auswahl zur Laufzeit; das Harness setzt das Paket für jeden Aufruf fest zusammen (`lib/pipeline/steps.ts`).

| Skill | Aufgabe | Prompt | Was der Code danach prüft |
| --- | --- | --- | --- |
| CLARIFY | Stellt vor dem Lauf höchstens drei Rückfragen zu unklaren Anweisungen. | `clarify.md` | Fragen zur Folienzahl stellt der Code selbst, ohne Modell. |
| STORYLINE | Macht aus den Rohdaten 3–5 Kernbotschaften und eine Planungstabelle mit einer Zeile je Folie. | `storyline.md`, zwei Beispielpläne | Folienzahl, Titel zuerst, Fazit und Quellen am Ende, kein Folientyp zweimal hintereinander, keine Kennzahl auf zwei Folien, ein Wendepunkt. |
| ART DIRECTOR | Prüft den Plan, überarbeitet ihn und begründet jede Änderung. | `art-director.md`, Entwurf und Überarbeitung als Beispiel | Dieselben Planregeln wie bei STORYLINE. |
| SPEC | Schreibt je Folie eine JSON-Spezifikation, ein Aufruf pro Folie mit dem Schema genau dieses Folientyps. | `spec.md`, `slide-types.md`, Beispiele des Typs | Jede Zahl muss wörtlich in den Rohdaten stehen; Texte sind deutsch; der Titel ist eine Aussage. |
| REVIEW | Liest das fertige Deck einmal gegen die Rohdaten und nennt bis zu 12 Befunde. | `review.md` | Folien mit Befunden werden neu geschrieben. Eine unsaubere Überarbeitung wird verworfen, die alte Folie bleibt. |
| VISION QA | Sieht einen Screenshot je Aufruf an und meldet sichtbare Fehler. | `vision-qa.md` | Ein gemeldeter Überlauf, den der DOM-Lint nicht gemessen hat, wird verworfen. |
| FIX | Schreibt nur Folien mit Befunden neu. Hilft das nicht, wählt es in der nächsten Runde einen anderen Folientyp. | `fix.md`, `fix-type.md`, Korrekturbeispiele | Zahlenwerte dürfen sich nicht ändern; sonst bleibt die alte Folie. |
| CHAT | Schreibt eine Folie nach einem Wunsch des Nutzers um, nach dem Lauf im Editor. | `chat.md` plus das SPEC-Paket | Zahlen dürfen aus Rohdaten, alter Folie oder dem Wunsch stammen. |

Alle Prompts liegen als Markdown in `prompts/`, die Musterbeispiele in `prompts/examples/`. Beim Laden ersetzt der Code drei Platzhalter: die Liste der 16 Folientypen (`slide-types.md`), die erlaubten Icons und die erlaubten Illustrationen.

Das Antwortschema ist Teil des Skills. Es liegt als zod-Schema in `lib/deck/schema.ts` (Folien) und `lib/pipeline/plan.ts` (Plan) und dient doppelt: als Formatvorgabe an den Server und als Prüfung der Antwort.

## Tools

Tools sind die deterministischen Werkzeuge: Sie arbeiten ohne Modell und liefern bei gleicher Eingabe dasselbe Ergebnis. Aufgerufen werden sie vom Harness, nie vom Modell; ihre Eingabe ist die JSON-Spezifikation, die die Skills erzeugt haben.

| Tool | Was es tut | Datei |
| --- | --- | --- |
| Renderer | Macht aus der Spezifikation HTML: ein Template je Folientyp, Schriften und CSS eingebettet, ohne externe Requests. | `lib/deck/render.tsx`, `lib/deck/slides.tsx`, `lib/deck/slide.css` |
| Themes | Übersetzt die Design-Tokens aus `themes.json` in CSS-Variablen und ordnet Kategorien Farben zu. Drei Themes: dark-tech, editorial, corporate. | `lib/deck/theme.ts` |
| Diagramme | Zeichnet Donut, Balken, Trend und Säulen mit ECharts als statisches SVG. | `lib/deck/charts.ts` |
| DOM-Lint | Misst die gerenderten Folien in Chromium: Textüberlauf, Überlappung, Ränder, mehr als 40 sichtbare Wörter, Kontrast, fehlende Quelle oder Notizen, gleicher Folientyp wie die Vorgängerfolie. | `lib/qa.ts` |
| Screenshots | Erzeugt ein PNG je Folie für Vorschau, Sichtprüfung und PPTX. | `lib/qa.ts` |
| Export | Schreibt PDF (eine Seite je Folie), PPTX (Bild je Folie plus Notizen, nicht editierbar) und `deck.html` als eigenständige Präsentation mit Presenter-View. | `lib/export.ts`, `lib/deck/player.ts` |
| Bilderzeugung | Erzeugt mit mflux ein Bild für die Titelfolie. Standardmäßig aus; schlägt sie fehl, bleibt die SVG-Illustration. | `lib/images.ts` |

Der DOM-Lint ist das Tool, das die Modelle korrigiert: Seine Befunde gehen als Text an den Skill FIX, und er entscheidet, ob ein vom Vision-Modell gemeldeter Überlauf echt ist.

## Zusammenspiel

Alles läuft über das Harness: Skills, Modell und Tools kennen einander nicht.

![Architektur: Harness in der Mitte, Skills, Modell und Tools darunter](architektur-zusammenspiel.png)

Ein Modellschritt läuft immer gleich ab:

1. Das Harness holt das Paket des Skills: System-Prompt, Musterbeispiele und Antwortschema.
2. Es schickt Prompt, Aufgabe und Schema an das lokale Modell.
3. Das Modell antwortet mit JSON.
4. Das Harness prüft das JSON gegen Schema und Prüfregeln. Bei Fehlern geht die Antwort mit der Fehlerliste zurück ans Modell.
5. Das geprüfte JSON landet im Laufverzeichnis und geht an den nächsten Schritt oder an ein Tool.

Tools arbeiten in der Gegenrichtung für die Skills: Der DOM-Lint und die Screenshots liefern die Befunde und Bilder, mit denen VISION QA und FIX arbeiten.

## So entsteht eine Präsentation

Eine Präsentation entsteht in zwei Phasen: Vier Modellschritte legen den Inhalt einmal fest, danach rendert, prüft und korrigiert die Pipeline ihn je Theme.

![Ablauf eines Laufs: 9 Schritte, 1 Entscheidung, 1 Schleife](architektur-ablauf.png)

Die Schleife über FIX endet, sobald keine behebbaren Befunde mehr da sind, spätestens nach zwei Korrekturrunden (`qa.fix_rounds`). Nach einer Korrektur sieht VISION QA nur die geänderten Folien erneut an. Hilft die erste Korrektur einer Folie nicht, darf FIX in der zweiten Runde ihren Folientyp wechseln.

Zwei Schritte fehlen im Bild, weil sie nicht immer laufen. In der Oberfläche prüft der erste Klick auf „Erstellen“ die Anweisungen und stellt Rückfragen (CLARIFY); die CLI stellt keine. Ist die Bilderzeugung eingeschaltet, entsteht das Titelbild je Theme vor dem ersten Rendern.

## Laufverzeichnis

Jeder Schritt hinterlässt sein Ergebnis als Datei in `output/<lauf>/`. Daran lässt sich ablesen, welcher Schritt eine Folie geprägt hat, und von dort setzt `--from` einen Lauf fort.

| Datei | Geschrieben von | Inhalt |
| --- | --- | --- |
| `00-input.md`, `00-instructions.md` | Harness | Rohdaten und Anweisungen des Laufs |
| `01-storyline.json` | STORYLINE | Kernbotschaften und Planungstabelle |
| `02-art-director.json` | ART DIRECTOR | Überarbeiteter Plan mit Begründungen |
| `03-spec.json` | SPEC | JSON-Spezifikation aller Folien |
| `03-review.json` | REVIEW | Befunde, überarbeitete Folien, Deck danach |
| `<theme>/04-render.html` | Renderer | Gerenderte Folien der letzten Runde |
| `<theme>/05-qa-roundN.json` | DOM-Lint, VISION QA | Befunde je Runde |
| `<theme>/06-fix-roundN.json` | FIX | Korrigiertes Deck je Runde |
| `<theme>/preview/NN.png` | Screenshots | Ein Bild je Folie |
| `<theme>/deck.json`, `qa-report.json` | Harness | Endgültige Spezifikation und alle Befunde |
| `<theme>/deck.html`, `deck.pdf`, `deck.pptx` | Export | Fertige Präsentation |
| `pipeline.log` | Harness | Jeder Modellaufruf mit vollständiger Antwort |
