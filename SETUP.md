# Slide Studio auf macOS einrichten

Stand: 10. November 2026. Projektordner: `~/Sources/tests/slide-studio`.

## 1. Voraussetzungen

- macOS und ein Browser; Apple Silicon für MLX.
- Node.js 22.13 oder neuer; für eine neue Installation eignet sich Node.js 24 LTS. Node.js 26 ist ebenfalls zulässig und wurde auf diesem Mac zum Prüfen verwendet.
- npm (mit Node.js geliefert).
- Ollama mit mindestens einem lokalen Textmodell. Der Demomodus und der PowerPoint-Export funktionieren ohne Modellserver.
- Für die optionale Websuche: ein Brave Search API-Schlüssel. Ohne Websuche ist kein API-Schlüssel nötig.

Auf diesem Mac sind Node.js, npm, Homebrew und Ollama bereits vorhanden. Installierte lokale MLX-Modelle wurden in Ollama erkannt. Vorhandene Installationen nicht doppelt einrichten.

Prüfen:

```bash
uname -m
node --version
npm --version
ollama --version
ollama list
```

Apple Silicon meldet `arm64`. Falls Node fehlt und Homebrew vorhanden ist:

```bash
brew install node@24
export PATH="$(brew --prefix node@24)/bin:$PATH"
```

Bei Bedarf diese PATH-Zeile in `~/.zshrc` übernehmen. Homebrew selbst nur von [brew.sh](https://brew.sh) installieren. Alternativ Node über [nodejs.org](https://nodejs.org) installieren.

## 2. Abhängigkeiten und Konfiguration

```bash
cd ~/Sources/tests/slide-studio
npm ci
cp -n .env.example .env.local
```

`npm ci` verwendet die geprüften Versionen aus `package-lock.json`. Falls die Abhängigkeiten bereits mitgeliefert wurden, ist dieser Schritt beim ersten Start nicht erneut nötig. `cp -n` überschreibt keine bestehende Konfiguration.

In `.env.local`:

```dotenv
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=llama3.2:3b
BRAVE_SEARCH_API_KEY=
```

`.env.local` und Modell-/Dokumentdaten gehören nicht ins Git-Repository. Nach Änderungen an der Umgebung den Next.js-Prozess neu starten. Die Modelladresse muss auf diesen Mac zeigen; externe Hosts werden abgewiesen.

## 3. Ollama starten

Falls Ollama fehlt, die macOS-App von [ollama.com/download](https://ollama.com/download) installieren. Falls bereits installiert, einfach öffnen:

```bash
open -a Ollama
```

Alternativ als Terminalprozess:

```bash
ollama serve
```

Nur eine Variante verwenden. Ein bereits belegter Port 11434 bedeutet häufig, dass die App schon läuft.

```bash
curl http://127.0.0.1:11434/api/tags
```

Ein kleines lokales Einstiegsmodell, falls noch keines vorhanden ist:

```bash
ollama pull llama3.2:3b
```

Der Download benötigt Internet und Speicherplatz; anschließend erfolgt die Inferenz lokal. Für anspruchsvollere Folien kann ein größeres, bereits installiertes Modell bessere Ergebnisse liefern. Die passende Größe hängt vom freien gemeinsamen Speicher ab. Im Studio zeigt die Modellauswahl alle erkannten lokalen Textmodelle. Cloud-Aliasse und reine Bildmodelle werden ausgefiltert.

## 4. MLX direkt in Ollama verwenden

**Kein separater Python-/MLX-Server und keine virtuelle Python-Umgebung erforderlich.** Ollama verwendet für unterstützte Modelle auf Apple Silicon sein MLX-Backend. Slide Studio spricht in beiden Fällen dieselbe lokale Ollama-API an. Der Runner wird durch Ollama und das jeweilige Modell bestimmt, nicht durch einen zusätzlichen Server-Schalter in der Anwendung.

Auf diesem Mac hat Ollama unter anderem diese lokal installierten Modelle mit `details.runner: "mlx"` gemeldet:

- `qwen3.8:27b-mlx`
- `nemotron-3.5-lightning:30b-mlx`

Du kannst sie im Studio direkt auswählen. Falls eines davon dein Standard werden soll, zum Beispiel:

```dotenv
OLLAMA_MODEL=qwen3.8:27b-mlx
```

Diese Namen beziehen sich auf die vorhandene Installation; sie sind keine Zusage, dass alle Tags öffentlich herunterladbar sind. Einen beliebigen Hugging-Face-MLX-Pfad nicht als Modellnamen eintragen. In Slide Studio werden ausschließlich bereits in Ollama registrierte lokale Textmodelle verwendet.

Runner ansehen:

```bash
curl -s http://127.0.0.1:11434/api/tags | python3 -c 'import json,sys; d=json.load(sys.stdin); [print(m["name"], m.get("details",{}).get("runner","unbekannt")) for m in d.get("models",[])]'
```

Bei Problemen Ollama aktualisieren und erneut starten. Unterstützung hängt von Modellarchitektur, Ollama-Version und Hardware ab. Quellen: [Ollama MLX](https://ollama.com/blog/mlx), [Ollama MLX-Performance](https://ollama.com/blog/mlx-performance).

## 5. Studio starten und benutzen

```bash
cd ~/Sources/tests/slide-studio
npm run dev
```

[http://127.0.0.1:3000](http://127.0.0.1:3000) öffnen. Die Anwendung bindet nur an die lokale Adresse. Für einen anderen Port:

```bash
npm run dev -- --port 3001
```

1. Zum Ausprobieren „Demo laden“ (Vergleich USA/China/Europa mit allen Visualisierungstypen) und „PowerPoint exportieren“ wählen.
2. Für einen eigenen Entwurf Thema, Publikum, Ziel und vor allem die Daten mit Quellen ins Briefing schreiben (bis 12.000 Zeichen). Design-Regeln sind eingebaut und müssen nicht mitgeschickt werden.
3. Ein installiertes Modell auswählen, 3–12 Inhaltsfolien festlegen.
4. Bei Bedarf Quelldateien hinzufügen und Websuche aktivieren.
5. „Präsentation entwerfen“ starten. Die Oberfläche zeigt die aktuelle Phase, verstrichene Zeit und die Verbindung zum Server. Während der Inferenz bleibt sie bedienbar.
6. „Abbrechen“ beendet die Clientanfrage und bricht die laufende Modellanfrage ab. Je nach Ollama-Runner kann dessen Ressourcenfreigabe verzögert erfolgen. Ein vorhandener Entwurf bleibt erhalten.
7. Pro Folie Visualisierungstyp, Eyebrow, Titel (Aussage), Quellenzeile und Notizen bearbeiten; Diagrammwerte unter „Diagrammdaten (JSON)“. Hinweise unter jeder Folie zeigen die Checkliste (über 40 Wörter, gleicher Typ wie vorher, Platzhalter `[__]`, **Werte, die nicht im Briefing stehen**). Rote Hinweise verhindern den Export.
8. Die PowerPoint-Datei in PowerPoint oder Keynote öffnen und Inhalte sowie Layout kontrollieren.

Titel- und Quellenfolien kommen zur gewählten Anzahl Inhaltsfolien hinzu. Die Ausgabe nutzt ein dunkles Design-System mit festen Länderfarben (USA blau, China orange, EU/Europa türkis), echte bearbeitbare Diagramme und Sprechernotizen. Der Browserentwurf ist keine pixelgenaue Vorschau. Schriften Sora und Inter einmalig installieren, sonst ersetzt PowerPoint sie: `brew install --cask font-sora font-inter`.

**Speicherung:** Es gibt keine Datenbank. Uploads werden im Server-Arbeitsspeicher verarbeitet und nicht als Dateien abgelegt. Entwürfe liegen im Browser-Arbeitsspeicher und gehen bei Neuladen verloren. Exportiere vor dem Schließen. Dateinamen erscheinen als Quellenbezeichnungen in der exportierten Datei.

## 6. Uploads und Grenzen

Unterstützt: UTF-8-TXT, Markdown, CSV, JSON und textbasierte PDF. Bis zu fünf Dateien mit jeweils maximal 5 MB. Pro Datei werden bis zu 6.000 Zeichen berücksichtigt; PDFs werden auf die ersten 30 Seiten begrenzt. Kürzungen erscheinen als Hinweis. Der gesamte Upload inklusive Formular ist auf 26 MB begrenzt.

Scans benötigen vorher OCR. Verschlüsselte oder beschädigte PDFs werden mit einer Fehlermeldung abgewiesen. DOCX, PPTX, Bilder und Layoutübernahme sind in diesem Stand nicht enthalten. Für Tabellen werden Textinhalte übernommen, keine Formeln berechnet.

## 7. Optionale Webrecherche

Einen Schlüssel über das [Brave Search API Dashboard](https://api-dashboard.search.brave.com) einrichten und in `.env.local` eintragen:

```dotenv
BRAVE_SEARCH_API_KEY=dein_schluessel
```

App neu starten. Im Studio „Webrecherche ergänzen“ aktivieren und einen separaten Suchbegriff eingeben. **Nur dieser Suchbegriff wird an Brave gesendet**, weder Briefing noch Dokumenttext. Anbieterbedingungen und eventuelle Kosten gelten. Der Schlüssel bleibt serverseitig.

Es werden bis zu fünf Suchtreffer mit Auszügen und URLs verwendet. Die Originalseiten werden nicht nachgeladen. Quellen-IDs erscheinen auf Folien und in den Notizen; alle gesammelten Quellen werden im Anhang aufgeführt. Inhalte können veraltet oder unvollständig sein: vor Verwendung die Originalquellen prüfen. Ohne gesetzten Haken findet keine externe Recherche statt.

## 8. Prüfungen und Produktionsmodus

```bash
npm run typecheck
npm test
npm run build
npm start
```

Oder alle Prüfungen mit `npm run check`. Zum Start des Produktionsmodus muss vorher der Build vorliegen; Entwicklungs- und Produktionsserver nicht gleichzeitig auf Port 3000 betreiben. Beenden mit Ctrl+C.

Tests prüfen unter anderem Modellantworten, begrenzte Reparatur, erfundene Quellen-IDs, Uploadgrenzen, Herkunftsschutz und editierbare PowerPoint-Strukturen. Der dokumentierte lokale Prüfstand steht in `VERIFICATION.md`.

## 9. Fehlerbehebung

| Symptom | Prüfung / Abhilfe |
| --- | --- |
| Ollama nicht erreichbar | App öffnen; `curl http://127.0.0.1:11434/api/tags`; im Studio „Prüfen“. |
| Modell nicht verfügbar | `ollama list`; installiertes Textmodell wählen. Cloud-Modelle sind absichtlich nicht zugelassen. |
| MLX startet nicht | Ollama aktualisieren; genug freien Speicher sicherstellen; alternativ kleineres lokales Modell auswählen. |
| Anfrage dauert lange | Status und Laufzeit ansehen. Große Modelle benötigen Ladezeit; lokal sind 10 Minuten und mehr für 12 Folien normal. Der Fortschritt zeigt die erzeugten Tokens. Kein festes Gesamtlimit: Abbruch erst, wenn Ollama 3 Minuten lang kein Token liefert. Die Ausgabelänge inklusive Denkphase ist je nach Folienzahl begrenzt (8.000 + 1.000 Tokens pro Folie), maximal ein Korrekturversuch. |
| Ungültiger Foliensatz | Weniger Folien, kürzeres Material oder leistungsfähigeres Modell. Details in `outputs/logs/generation.log` (`attempt.invalid`, `ollama.truncated`). |
| „Entwurf wird bereits erstellt“ | Vorherige Anfrage beenden oder deren Abschluss abwarten. Es läuft maximal eine Generierung pro App-Prozess. |
| Websuche funktioniert nicht | Schlüssel setzen, App neu starten, Brave-Kontingent prüfen. Ohne Websuche weiterarbeiten. |
| PDF ohne Text | Vorher OCR durchführen; alternativ als UTF-8-Text exportieren. |
| Export meldet ungültige Eingaben | Rote Hinweise an den Folien beheben: Jeder Typ braucht seine Daten (z. B. Donut mindestens 2 Kategorien). |
| Port 3000 belegt | Anderen Port nutzen: `npm run dev -- --port 3001`. |
| Installation scheitert | Unterstützte Node-Version, Netzwerk und freien Speicher prüfen; erneut `npm ci`. |
| `npm ci` meldet eine fehlende Lockdatei | Einmal `npm install` ausführen, um `package-lock.json` zu erzeugen. Die Datei mit dem Projekt aufbewahren und versionieren; danach funktioniert `npm ci`. |
| Verbindung unterbrochen | Erneut versuchen. Bestehender Entwurf bleibt stehen. Serverterminal auf Fehlermeldungen prüfen. |

## 10. Lokal bleiben und später privat versionieren

Der lokale Entwicklungsstand wird nicht automatisch veröffentlicht. Für einen eigenen Git-Start:

```bash
git init -b main
git add .
git commit -m "Initial local Slide Studio"
```

Optional später, ausdrücklich von dir gestartet, mit installierter GitHub CLI:

```bash
gh auth login
gh repo create Leahcim70/slide-studio --private --source=. --remote=origin --push
```

Vorher prüfen, dass dieser Repositoryname noch frei ist und keine privaten Dokumente hinzugefügt wurden. Für eine öffentliche oder mehrbenutzerfähige Bereitstellung sind Anmeldung, persistente Aufgabenverwaltung und weitere Betriebsmaßnahmen erforderlich; dieser Stand ist bewusst lokal.

## Technische Quellen

- [Next.js Installation](https://nextjs.org/docs/app/getting-started/installation)
- [Ollama Structured Outputs](https://docs.ollama.com/capabilities/structured-outputs)
- [Ollama MLX](https://ollama.com/blog/mlx)
- [PptxGenJS](https://gitbrent.github.io/PptxGenJS/docs/usage-saving/)
- [Brave Search API](https://api-dashboard.search.brave.com/documentation/guides/authentication)
