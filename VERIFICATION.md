# Lokaler Prüfstand

Geprüft am 10. November 2026 auf diesem Mac mit Node.js 26.8.1 und npm 11.19.0.

- `npm ci`: erfolgreich nach Erstellung von `package-lock.json`.
- `npm run check`: Typprüfung, alle acht Tests und Produktionsbuild erfolgreich.
- `npm run dev`: Server unter `http://127.0.0.1:3000` gestartet; Startseite antwortet mit HTTP 200.
- `/api/status`: Ollama erreichbar; acht lokale Modelle, darunter zwei mit MLX. Brave-Websuche nicht konfiguriert.
- Demo-Export über `/api/export`: HTTP 200, vier Folien, gültiges ZIP und XML.
- Echte Generierung über `/api/generate` mit `qwen3.8:27b-mlx`: drei Inhaltsfolien, im ersten Versuch gültig. Fortschrittsmeldungen und Verbindungssignale empfangen.
- Export dieses generierten Entwurfs: HTTP 200, drei Inhaltsfolien plus Titelfolie, editierbare Texte, deutsche Sprachkennzeichnung und Sprechernotizen. ZIP-Integrität und XML geprüft.

Beispieldateien liegen im ignorierten Ordner `outputs/`: `demo.pptx`, `lokale-ki-beispiel.pptx`, `lokale-ki-beispiel.json` und die NDJSON-Protokolle der Generierungsversuche.

## Beobachtungen und offene Prüfungen

- `llama3.2:3b` lieferte beim selben Briefing auch nach einem Korrekturversuch keinen gültigen Foliensatz. Die App gab die vorgesehene Fehlermeldung aus. Für den hier geprüften Ablauf `qwen3.8:27b-mlx` auswählen; das konfigurierte Standardmodell bleibt unverändert.
- Browsersteuerung war nicht verfügbar. Klickabläufe, Darstellung auf verschiedenen Bildschirmgrößen und das finale Layout in PowerPoint/Keynote sind nicht visuell geprüft.
- Echte Uploads und Brave-Websuche wurden in diesem Durchlauf nicht geprüft.
- npm meldet Installationsskripte von `esbuild` und `fsevents`, die noch nicht durch `allowScripts` abgedeckt sind. Installation und Projektprüfungen waren erfolgreich; keine Freigabeeinstellungen geändert.
