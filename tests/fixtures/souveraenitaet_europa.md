# Wie souverän können wir KI heute einsetzen?

10 Folien · 15 Minuten

## 1. Was bedeutet digitale Souveränität bei KI? (1:30 Min.)

Ein Unternehmen kann selbst entscheiden, welches Modell es nutzt, wo die Daten verarbeitet werden und wann es den Anbieter wechselt. Ein chinesisches Modell kann zum Beispiel auf einem eigenen Server in Aachen laufen.

## 2. Wo steht Europa im Vergleich zu den USA und China? (2 Min.)

**Europas bestes Modell liegt 39 Punkte hinter der US-Spitze und 21 Punkte hinter der chinesischen Spitze.**

| Herkunft des Anbieters | Spitzenmodell | Indexpunkte |
|---|---|---:|
| USA | Claude Fable 5.2 (Max, Default Fallback) | 65 |
| China | MiniMax-M4 (Max) und Kimi K3.1 Pro | je 47 |
| Europa (Frankreich) | Mistral Large 4 (High) | 26 |

[Artificial Analysis Intelligence Index](https://artificialanalysis.ai/leaderboards/models) · Stand 12. Dezember 2026 · Jeweils höchster angezeigter Wert pro Region, auf ganze Punkte gerundet.

## 3. Meine These – KI wird sich selbst demokratisieren (1 Min.)

Wenn KI dabei hilft, kleinere Modelle zu verbessern, können künftig auch Unternehmen ohne eigenes KI-Forschungsteam Modelle an ihre Aufgaben anpassen.

## 4. KI verbessert KI (2 Min.)

In einem Experiment am MIT änderte GPT-6 Astra nur 0,016 % der Gewichte von Qwen3.5-0.8B. Das kleine Modell geriet seltener in Wiederholungsschleifen. Im Mathetest MATH-500 stieg der Anteil richtiger Antworten von **7,9 % auf 48,1 %**. [MIT CSAIL, Experiment 8, 2. November 2026](https://rikiyat.github.io/blog/weight-space-programming/)

## 5. KI wird auch klassische Software demokratisieren (1:30 Min.)

Stellen wir uns vor, eine Spedition beschreibt in eigenen Worten, wann sie einen Auftrag freigibt. Die KI baut daraus die passende Funktion für ihr ERP-System. Damit könnten die Fachleute, die den Ablauf kennen, ihre Software selbst mitgestalten.

## 6. Wie lange hält sich Closed Source? (1:30 Min.)

Meine Vermutung ist, dass proprietäre Anwendungssoftware schon bald stark an Bedeutung verliert. Pro Anwendungsbereich könnten sich wenige Open-Source-Standardpakete durchsetzen. KI entwickelt diese Pakete weiter und passt sie an die Anforderungen der einzelnen Nutzer an.

## 7. Was tun wir, solange die EU bei den Spitzenmodellen zurückliegt? (1 Min.)

Wie können wir mit den vorhandenen Mitteln professionelle Lösungen schaffen? Nehmen wir diesen Vortrag als Beispiel. Aus ein paar Notizen sollen zehn verständliche Folien werden. Welche Arbeit übernimmt das Sprachmodell, welche die Anwendung?

## 8. Warum sind Harness, Skills und Tools so wichtig? (2 Min.)

Für klar umrissene Aufgaben sind diese drei Bausteine aus meiner Sicht mindestens so wichtig wie das Sprachmodell (LLM) selbst.

- **Harness** – Die Ablaufsteuerung legt fest, welcher Schritt wann ansteht.
- **Skills** – Anleitungen beschreiben, wie eine Aufgabe gelöst werden soll, etwa wie man aus einem Absatz eine Kernaussage ableitet.
- **Tools** – Werkzeuge führen konkrete Aktionen aus, etwa eine Folie in einer Präsentationsdatei anzulegen.

## 9. Slide-Studio – ein Durchlauf pro Präsentation (2 Min.)

Für Slide-Studio habe ich eine Pipeline gebaut. Pro Präsentation durchläuft sie den vorgegebenen Ablauf einmal. Bei jedem Schritt bekommt das Modell die passenden Anleitungen und Werkzeuge für die Folienerstellung.

## 10. Und das Ergebnis? (0:30 Min.)

**Slide-Studio hat die Präsentation erstellt, die Sie gerade gesehen haben.**

Auch diese Folie.
