# Slide Studio

Lokales Präsentationsstudio für macOS: Next.js, React, TypeScript, ein eigener kleiner Agent und PptxGenJS. Ollama ist der gemeinsame Zugang zu lokalen GGUF- und MLX-Modellen. Ein zusätzlicher MLX-Server ist nicht erforderlich.

## Schnellstart

```bash
cd ~/Sources/tests/slide-studio
npm ci
cp -n .env.example .env.local
npm run dev
```

[Studio öffnen](http://127.0.0.1:3000). Vollständige Einrichtung, MLX-Hinweise und Fehlerbehebung: [SETUP.md](SETUP.md).

## Enthalten

- Responsives deutsches Frontend mit live übertragenen Arbeitsschritten, Laufzeit, Verbindungssignal und Abbrechen.
- Auswahl der installierten lokalen Ollama-Textmodelle einschließlich Anzeige des MLX-Runners. Cloud-Aliasse sind gesperrt.
- Eigenständiger Agent: Quellen sammeln → Entwurf → Schema-/Quellenprüfung → maximal eine Korrektur.
- TXT-, Markdown-, CSV-, JSON- und PDF-Uploads, mit transparenten Größen-/Textgrenzen.
- Optionale Brave-Websuche; nur der separat eingegebene Suchbegriff wird extern gesendet.
- Folientexte und Sprechernotizen bearbeiten; Export als editierbare PowerPoint mit Quellenanhang.
- Demo ohne Modellserver zum Prüfen von Oberfläche und Export.

## Aufbau

```text
app/page.tsx                 Oberfläche, Streaming-Fortschritt, Bearbeitung
app/globals.css              Layout für Desktop und schmale Bildschirme
app/api/status/route.ts      Lokale Modelle und Websuche-Verfügbarkeit
app/api/generate/route.ts    Upload + Agent + NDJSON-Ereignisstream
app/api/export/route.ts      PowerPoint-Download
lib/agent.ts                Agent mit begrenzter Korrekturschleife
lib/providers.ts            Lokale Ollama-Schnittstelle, inklusive MLX
lib/uploads.ts              Textextraktion und Dateigrenzen
lib/research.ts             Optionale Brave-Suchauszüge
lib/schema.ts               Eingabe- und Ausgabeverträge
lib/http.ts                 Lokale Zugriffskontrolle und Größenlimit
lib/pptx.ts                 Editierbare 16:9-Folien
 tests/                     Automatisierte Prüfungen
```

## Grenzen

Dies ist ein funktionsfähiger erster Entwicklungsstand. Die Vorschau ist schematisch. Es gibt noch keine freie Layoutgestaltung, Bildgenerierung, OCR, DOCX-/PPTX-Import oder visuelle KI-Abnahme. Die Quellenprüfung validiert IDs, nicht die faktische Wahrheit. Webrecherche nutzt Suchauszüge, keine vollständigen Webseiten. Entwürfe bleiben nur im Arbeitsspeicher des Browsers: vor Neuladen exportieren. Die Anwendung ist für einen Nutzer auf diesem Mac ausgelegt, ohne öffentliche Freigabe oder Anmeldung.

## Herkunft

Neu aufgebaut am 10.11.2026: Das in der früheren ChatGPT-Sitzung genannte `/mnt/data/slide-studio-starter.zip` und dessen Quellordner waren in dieser lokalen Sitzung nicht zugänglich. Es wurde kein ZIP heruntergeladen. Es wurde kein GitHub-Repository angelegt oder veröffentlicht.
