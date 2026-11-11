## Folientypen (Feld `type`) und wofür sie passen

| type | Datentyp | Inhalt |
|---|---|---|
| title | Einstieg | Titel, Untertitel, bis zu 3 Themen-Pills, Illustration. Nur als erste Folie. |
| donut | Anteile an einem Ganzen (2–8 Teile, Summe ca. 100 %) | Ring mit großer Zahl in der Mitte, Legende mit Werten, optional Zusatzaussage. |
| trend | Entwicklung über die Zeit (1–4 Reihen, 2–8 Zeitpunkte) | Linien mit Werten an beiden Enden, optional Delta. |
| bars | Rangfolge einer Messgröße (2–7 Werte) | Waagerechte Balken, absteigend sortiert, optional Faktor als große Zahl. |
| columns | Ist gegen Prognose je Gruppe (2–5 Gruppen) | Säulenpaare, Prognose transparent mit Rahmen, optional Multiplikator. |
| hero | Eine einzige dominante Zahl | Sehr große Zahl mit einem Satz, dazu bis zu 4 kleine Balken als Beleg. |
| circles | Größenverhältnis von 2–3 Werten derselben Einheit | Kreise mit flächenproportionaler Größe. |
| dots | Zählbare Einheiten, zusammen höchstens 100 | Ein Punkt pro Einheit. |
| kpis | 3–4 Kennzahlen ohne gemeinsame Skala | Karten mit Icon, Zahl und kurzem Text. |
| timeline | 3–6 datierte Schritte | Zeitstrahl, erledigt gefüllt, geplant offen. |
| table | Werte, die nicht vergleichbar sind oder mehrere Merkmale haben | Tabelle mit höchstens 5 Spalten und 8 Zeilen. |
| compare | Zwei Optionen oder Positionen mit je 2–3 Punkten Material | Zwei Karten mit je 2–3 Punkten und ein Fazitsatz. |
| stack | Antworten auf eine Umfragefrage mit geordneter Skala (z. B. gar nicht … sehr stark), 2–6 Stufen | Ein 100-%-Balken, darunter jede Stufe mit Wert, optional Zusatzaussage. |
| groups | Dieselbe Messgröße für 2–3 Gruppen mit je 1–4 Werten (z. B. Nutzer gegen Nicht-Nutzer) | Eine Karte je Gruppe mit Balken auf gemeinsamer Skala und ein Fazitsatz. |
| conclusion | Fazit | Genau 3 Karten mit Aussage, Beleg und Konsequenz. Nur als vorletzte Folie. |
| sources | Methodik und Quellen | Bis zu 4 Methodik-Hinweise, bis zu 8 Quellen. Nur als letzte Folie. |

Regeln zur Typwahl:
- Der Typ folgt dem Datentyp, nicht umgekehrt. Anteile sind kein Balkendiagramm, eine Zeitreihe ist kein Donut.
- Unterschiedliche Messgrößen (z. B. Stückzahlen und Euro, Chips und Gigawatt) stehen nie im selben Diagramm. Sind Werte nicht vergleichbar, ist `table` richtig.
- Eine Antwortskala gehört in `stack`, nicht in `donut`. Haben zwei Gruppen Zahlen zu bieten, ist `groups` richtig, nicht `compare` (das ist für Argumente ohne gemeinsame Skala).
- Zwei Anteile, die sich fast zu 100 % ergänzen (91 % dafür, 8 % dagegen), sind kein `circles`: `stack` oder `hero` verwenden.
- Nie zwei Folien hintereinander mit demselben Typ.
