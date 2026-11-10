"use client";
import { useEffect, useRef, useState } from "react";
import { checkSlide, colorFor, demoDeck, fmt, slideSchema, slideTypes, typeLabels, type Deck, type Slide, type SlideType, type Source } from "@/lib/schema";

// Chart data is edited as JSON: one generic editor instead of nine type-specific forms.
const dataFields = {unit: true, periods: true, categories: true, hero: true, highlight: true, compare: true, cards: true, timeline: true, bullets: true} as const;
const dataSchema = slideSchema.pick(dataFields);
function DataEditor({slide, onChange}: {slide: Slide; onChange: (patch: Partial<Slide>) => void}) {
  const [text, setText] = useState(() => JSON.stringify(dataSchema.parse(slide), null, 2));
  const [error, setError] = useState("");
  return <>
    <textarea className="mono" rows={14} value={text} onChange={e => setText(e.target.value)} onBlur={() => {
      try { onChange(dataSchema.parse(JSON.parse(text))); setError(""); }
      catch (e) { setError(e instanceof SyntaxError ? `Kein gültiges JSON: ${e.message}` : "Daten passen nicht zum Schema (Feldnamen, Zahlen, Längen prüfen)."); }
    }}/>
    {error && <p className="error">{error}</p>}
  </>;
}
// Schematic preview: the numbers and colours that end up on the slide.
function Preview({slide}: {slide: Slide}) {
  const chips = [
    ...slide.categories.map((c, i) => ({key: `c${i}`, color: colorFor(c.label, i), text: `${c.label} ${c.values.map(fmt).join(" → ")}${slide.unit ? " " + slide.unit : ""}`})),
    ...[slide.hero.value, slide.highlight.value, ...slide.cards.map(c => c.value)].filter(Boolean).map((v, i) => ({key: `v${i}`, color: "3B2FA0", text: v})),
    ...slide.bullets.filter(Boolean).map((b, i) => ({key: `b${i}`, color: "5A6488", text: b})),
  ];
  return <div className="chips">{chips.map(c => <span key={c.key} className="chip" style={{borderColor: `#${c.color}`}}>{c.text}</span>)}</div>;
}

type Status = {online: boolean; models: {name: string; runner: string}[]; defaultModel: string; research: boolean};
export default function Home() {
  const [model, setModel] = useState("llama3.2:3b");
  const [status, setStatus] = useState<Status>();
  const [deck, setDeckState] = useState<Deck | null>(null);
  const [deckVersion, setDeckVersion] = useState(0); // remounts the JSON editors when a new deck arrives
  const setDeck = (next: Deck | null) => { setDeckState(next); setDeckVersion(v => v + 1); };
  const [sources, setSources] = useState<Source[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [steps, setSteps] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [research, setResearch] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [lastSignal, setLastSignal] = useState(0);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now(); setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  async function refresh() {
    try { const r = await fetch("/api/status"); const data = await r.json(); if (!r.ok) throw new Error(data.error); setStatus(data); }
    catch { setError("Serverstatus konnte nicht geladen werden."); }
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => { if (status) setModel(current => status.models.some(m => m.name === current) ? current : status.defaultModel); }, [status]);
  async function generate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setProgress("Briefing und Dateien werden übertragen …"); setLastSignal(Date.now());
    const controller = new AbortController(); activeRequest.current = controller;
    const form = new FormData(event.currentTarget);
    form.set("model", model); form.set("research", String(research));
    files.forEach(file => form.append("files", file));
    try {
      const response = await fetch("/api/generate", {method: "POST", body: form, signal: controller.signal});
      if (!response.ok) throw new Error((await response.json()).error);
      if (!response.body) throw new Error("Keine Antwort vom Server.");
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let pending = ""; let received = false;
      while (true) {
        const {done, value} = await reader.read(); if (done) break;
        pending += decoder.decode(value, {stream: true});
        const lines = pending.split("\n"); pending = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const data = JSON.parse(line); setLastSignal(Date.now());
          if (data.type === "error") throw new Error(data.error);
          if (data.type === "progress") setProgress(data.message);
          if (data.type === "result") {setDeck(data.deck); setSources(data.sources); setWarnings(data.warnings); setSteps(data.steps); received = true; setProgress("Entwurf fertig. Du kannst die Folien jetzt bearbeiten.");}
        }
      }
      if (!received) throw new Error("Verbindung unterbrochen. Bitte erneut versuchen.");
    } catch (e) { if (controller.signal.aborted) setProgress("Erstellung abgebrochen. Dein bisheriger Entwurf bleibt erhalten."); else {setProgress("Erstellung fehlgeschlagen."); setError(e instanceof Error ? e.message : "Erstellung fehlgeschlagen.");} }
    finally {setBusy(false); activeRequest.current = null;}
  }
  function updateSlide(index: number, patch: Partial<Slide>) {
    setDeckState(current => current && ({...current, slides: current.slides.map((slide, i) => i === index ? {...slide, ...patch} : slide)}));
  }
  const updateDeck = (patch: Partial<Deck>) => setDeckState(current => current && ({...current, ...patch}));
  async function download() {
    if (!deck) return;
    setExporting(true); setError("");
    try {
      const response = await fetch("/api/export", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({deck, sources})});
      if (!response.ok) throw new Error((await response.json()).error);
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a"); a.href = url; a.download = "slide-studio.pptx"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {setError(e instanceof Error ? e.message : "Export fehlgeschlagen.");}
    finally {setExporting(false);}
  }
  return <main>
    <header className="topbar"><a className="brand" href="/" aria-label="Slide Studio Startseite"><span className="brand-icon">s.</span> slide studio<span className="tag">LOCAL</span></a><span className="top-note">Deine Ideen. Dein Mac. · <a href="/v2">Neuer Generator (v2)</a></span></header>
    <section className="hero"><p className="eyebrow">VON DER ERSTEN IDEE ZUR LETZTEN FOLIE</p><h1>Gedanken sortieren.<br/><span>Geschichten erzählen.</span></h1><p>Dein lokales Studio für klare Präsentationen.<br/>Briefing rein. Gemeinsam verfeinern. PowerPoint raus.</p></section>
    <div className="workspace">
      <aside className="panel">
        <div className="section-heading"><span className="step">01</span><h2>Das Briefing</h2></div>
        <form onSubmit={generate}>
          <label htmlFor="brief">Was möchtest du erzählen?</label>
          <textarea id="brief" name="brief" required minLength={10} maxLength={12000} rows={6} placeholder="Zum Beispiel: Eine Präsentation für unser Team über den Nutzen lokaler KI. Ziel: drei konkrete Einsatzmöglichkeiten vereinbaren. Sachlich, verständlich, mit einem klaren nächsten Schritt."/>
          <label htmlFor="model">Lokales Modell · Ollama inklusive MLX</label><select id="model" value={model} onChange={e => setModel(e.target.value)} required>{!status?.models.some(m => m.name === model) && <option value={model}>{model}</option>}{status?.models.map(m => <option key={m.name} value={m.name}>{m.name} · {m.runner.toUpperCase()}</option>)}</select>
          <div className="server-state"><span className={`dot ${status?.online ? "online" : ""}`}/>{!status ? "Verbindung wird geprüft …" : status.online ? "Ollama erreichbar" : "Ollama nicht erreichbar"}<button type="button" className="text-button" onClick={refresh}>Prüfen</button></div>
          <label htmlFor="count">Inhaltsfolien</label><input id="count" name="count" type="number" min={3} max={12} defaultValue={5} required/>
          <label htmlFor="files">Material hinzufügen <span className="optional">optional</span></label>
          <div className="upload"><input id="files" type="file" multiple accept=".txt,.md,.csv,.json,.pdf" onChange={e => setFiles(Array.from(e.target.files || []))}/><p>TXT, Markdown, CSV, JSON oder PDF<br/>Bis zu 5 Dateien · je 5 MB · PDF ohne OCR</p></div>
          {files.length > 0 && <p className="hint">{files.map(f => f.name).join(" · ")}</p>}
          <label className="checkbox"><input type="checkbox" checked={research} onChange={e => setResearch(e.target.checked)}/>Webrecherche ergänzen</label>
          {research && <div className="research"><label htmlFor="query">Suchbegriff für Brave Search</label><input id="query" name="query" required maxLength={500} placeholder="z. B. lokale KI Unternehmen Beispiele"/><p className="hint">Nur dieser Suchbegriff wird an Brave gesendet. Dokumente bleiben lokal. {status && !status.research && "API-Schlüssel fehlt: siehe SETUP.md."}</p></div>}
          <button className="primary" disabled={busy || (research && !status?.research)} type="submit">{busy ? "Entwurf wird erstellt …" : "Präsentation entwerfen"}<span aria-hidden="true">↗</span></button>
          <div className="progress-box" aria-live="polite" aria-atomic="true">{progress && <p>{busy && <span className="spinner" aria-hidden="true"/>}{progress}</p>}</div>
          {busy && <div className="progress-controls"><span>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")} vergangen{Date.now() - lastSignal > 20000 ? " · Warte auf Servermeldung" : " · Verbindung aktiv"}</span><button type="button" className="secondary" onClick={() => activeRequest.current?.abort()}>Abbrechen</button></div>}
          <p className="hint">Titel- und Quellenfolien kommen zusätzlich dazu. Je nach Modell kann die Erstellung einige Minuten dauern.</p>
        </form>
      </aside>
      <section className="output" aria-busy={busy}>
        <div className="output-heading"><div className="section-heading"><span className="step">02</span><h2>Dein Entwurf</h2></div><button className="secondary" type="button" onClick={() => {setDeck(structuredClone(demoDeck)); setSources([]); setSteps(["Demobeispiel geladen · kein Modellaufruf"]); setWarnings([]); setError("");}} disabled={busy}>Demo laden</button></div>
        {error && <div className="error" role="alert">{error}</div>}
        {busy && <div className="notice">Der lokale Agent arbeitet. Du kannst den bisherigen Entwurf weiterhin ansehen und exportieren. Der neue Entwurf ersetzt ihn nach Abschluss.</div>}
        {!deck ? <div className="empty"><div className="mock-slide"><span>DEINE NÄCHSTE GUTE IDEE</span><strong>Hier beginnt<br/>deine Geschichte.</strong><div className="mock-line"/><small>01 — Ein klarer Gedanke pro Folie</small></div><h3>Platz für deine Perspektive.</h3><p>Starte mit einem Briefing oder lade die Demo.<br/>Hier kannst du anschließend alle Folientexte bearbeiten.</p></div> : <>
          <div className="deck-cover"><span className="eyebrow">DEIN FOLIENSATZ · {deck.slides.length} INHALTSFOLIEN</span><label htmlFor="deck-title" className="sr-only">Präsentationstitel</label><input id="deck-title" className="deck-title" value={deck.title} maxLength={120} onChange={e => updateDeck({title: e.target.value})}/><label htmlFor="subtitle" className="sr-only">Untertitel</label><textarea id="subtitle" value={deck.subtitle} maxLength={200} rows={2} onChange={e => updateDeck({subtitle: e.target.value})}/>
            <details><summary>Titel- und Quellenfolie</summary>
              <label htmlFor="topics" className="hint">Themen-Pills · durch Komma getrennt</label><input id="topics" value={deck.topics.join(", ")} onChange={e => updateDeck({topics: e.target.value.split(",").map(t => t.trim()).slice(0, 3)})}/>
              <label htmlFor="method" className="hint">Methodik</label><textarea id="method" rows={4} maxLength={800} value={deck.method} onChange={e => updateDeck({method: e.target.value})}/>
              <label htmlFor="references" className="hint">Quellen · eine pro Zeile</label><textarea id="references" rows={5} value={deck.references.join("\n")} onChange={e => updateDeck({references: e.target.value.split("\n").slice(0, 20)})}/>
            </details></div>
          <div className="deck-actions"><p>Texte anklicken und verfeinern.</p><button className="secondary" type="button" disabled={exporting} onClick={download}>{exporting ? "Export läuft …" : "PowerPoint exportieren ↓"}</button></div>
          {warnings.map(w => <p className="notice" key={w}>{w}</p>)}
          <div className="slides">{deck.slides.map((slide, index) => {
            const check = checkSlide(slide, deck.slides[index - 1]);
            return <article className="slide-card" key={`${deckVersion}-${index}`}>
              <div className="slide-topline"><span>FOLIE {String(index + 1).padStart(2, "0")}{slide.sourceIds.length ? ` · ${slide.sourceIds.join(" · ")}` : ""}</span>
                <label className="sr-only" htmlFor={`type-${index}`}>Visualisierung Folie {index + 1}</label><select id={`type-${index}`} className="type-select" value={slide.type} onChange={e => updateSlide(index, {type: e.target.value as SlideType})}>{slideTypes.map(t => <option key={t} value={t}>{typeLabels[t]}</option>)}</select></div>
              <label className="sr-only" htmlFor={`eyebrow-${index}`}>Eyebrow Folie {index + 1}</label><input id={`eyebrow-${index}`} className="slide-eyebrow" maxLength={40} value={slide.eyebrow} onChange={e => updateSlide(index, {eyebrow: e.target.value})}/>
              <label className="sr-only" htmlFor={`title-${index}`}>Titel Folie {index + 1}</label><input id={`title-${index}`} className="slide-title" maxLength={100} value={slide.title} onChange={e => updateSlide(index, {title: e.target.value})}/>
              <Preview slide={slide}/>
              <details><summary>Diagrammdaten (JSON)</summary><DataEditor slide={slide} onChange={patch => updateSlide(index, patch)}/></details>
              <label htmlFor={`source-${index}`} className="hint">Quellenzeile</label><input id={`source-${index}`} maxLength={220} value={slide.sourceLine} onChange={e => updateSlide(index, {sourceLine: e.target.value})}/>
              <details><summary>Sprechernotizen</summary><label htmlFor={`notes-${index}`} className="sr-only">Notizen Folie {index + 1}</label><textarea id={`notes-${index}`} rows={5} maxLength={3000} value={slide.notes} onChange={e => updateSlide(index, {notes: e.target.value})}/></details>
              {[...check.errors.map(e => ({e, bad: true})), ...check.warnings.map(e => ({e, bad: false}))].map(({e, bad}) => <p key={e} className={bad ? "check bad" : "check"}>{bad ? "✕" : "!"} {e}</p>)}
            </article>;
          })}</div>
          {sources.length > 0 && <div className="source-list"><h3>Quellen & Material</h3>{sources.map(s => <p key={s.id}>[{s.id}] {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</p>)}</div>}
          <details className="agent-log"><summary>Arbeitsschritte des Agenten</summary><ol>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol></details>
          <p className="hint">Schematische Vorschau. Inhalte und finales Layout vor dem Präsentieren in PowerPoint prüfen. Entwürfe werden nicht dauerhaft gespeichert.</p>
        </>}
      </section>
    </div>
    <footer>SLIDE STUDIO <span>Lokale Modelle · Editierbare Folien · Deine Kontrolle</span></footer>
  </main>;
}
