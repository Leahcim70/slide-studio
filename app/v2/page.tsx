"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { de } from "zod/locales";
import { slideSchema, type Deck } from "@/lib/deck/schema";
import { themeNames, type ThemeName } from "@/lib/deck/theme";
import type { Issue } from "@/lib/qa";
import "./v2.css";

type Run = {name: string; themes: ThemeName[]; created: number};
type Doc = {run: string; theme: ThemeName; deck: Deck};
type View = {styles: string; slides: string[]};
const byLabel: Record<string, string> = {lint: "Lint", vision: "Sichtprüfung", images: "Bilder", spec: "Spec"};
const zodDe = de().localeError;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init), data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `Der Server meldet HTTP ${response.status}.`);
  return data;
}
const send = <T,>(url: string, body: unknown, method = "POST", signal?: AbortSignal) => api<T>(url, {method, signal, headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});

// Where a finding is drawn: lint names the data-qa element; chart labels mark the chart; everything else the slide.
const markOf = (i: Issue) => i.by !== "lint" || /^(body|slide|notes)$/.test(i.element) ? ".slide" : i.element.startsWith("chart:") ? ".chart" : `[data-qa=${JSON.stringify(i.element)}]`;

/** One slide as live HTML in its own document: always 1920×1080, only scaled. The document is loaded once per theme; slide changes swap the body. */
function Frame({css, html, width, marks = ""}: {css: string; html: string; width: number; marks?: string}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(0);
  const page = useMemo(() => `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>${css}html,body{overflow:hidden;background:#000}.qa-mark{outline:6px solid #ff3d67!important;outline-offset:6px;border-radius:6px}.slide.qa-mark{outline-offset:-6px;border-radius:0}</style></head><body></body></html>`, [css]);
  useEffect(() => {
    const body = ref.current?.contentDocument?.body;
    if (!loaded || !body) return;
    body.innerHTML = html;
    for (const selector of marks ? marks.split("\n") : []) {
      const found = body.querySelectorAll(selector);
      (found.length ? found : body.querySelectorAll(".slide")).forEach(el => el.classList.add("qa-mark"));
    }
  }, [loaded, html, marks]);
  return <div className="frame" style={{width, height: width * 9 / 16}}>
    <iframe ref={ref} srcDoc={page} onLoad={() => setLoaded(n => n + 1)} tabIndex={-1} title="Folie" style={{transform: `scale(${width / 1920})`}}/>
  </div>;
}

export default function Studio() {
  const [runs, setRuns] = useState<Run[]>();
  const [target, setTarget] = useState<{run: string; theme: ThemeName}>();
  const [doc, setDoc] = useState<Doc>();
  const [view, setView] = useState<View>();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState("");
  const [dirty, setDirty] = useState(false);
  const [working, setWorking] = useState("");
  const [note, setNote] = useState<{text: string; bad?: boolean}>();
  const [stageWidth, setStageWidth] = useState(960);
  const stage = useRef<HTMLDivElement>(null);
  // Neue Präsentation
  const dialog = useRef<HTMLDialogElement>(null), request = useRef<AbortController>(null);
  const [input, setInput] = useState("");
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [genTheme, setGenTheme] = useState<"all" | ThemeName>("all");
  const [progress, setProgress] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");

  const fail = (error: unknown) => setNote({text: error instanceof Error ? error.message : "Unbekannter Fehler.", bad: true});
  const show = (deck: Deck, i: number) => { setIndex(i); setText(JSON.stringify(deck.slides[i], null, 2)); setInvalid(""); };
  const pick = (run: Run, theme?: ThemeName) => {
    if (dirty && !confirm("Ungespeicherte Änderungen verwerfen?")) return;
    setTarget({run: run.name, theme: theme && run.themes.includes(theme) ? theme : run.themes[0]});
  };
  async function loadRuns(select?: string) {
    const {runs: found} = await api<{runs: Run[]}>("/api/v2/runs");
    setRuns(found);
    const run = found.find(r => r.name === (select ?? target?.run)) ?? found[0];
    if (run && (select || !target)) setTarget({run: run.name, theme: target && run.themes.includes(target.theme) ? target.theme : run.themes[0]});
  }
  useEffect(() => { loadRuns().catch(fail); }, []);
  useEffect(() => {
    if (!target) return;
    let stale = false;
    api<{deck: Deck; issues: Issue[]}>(`/api/v2/deck?run=${target.run}&theme=${target.theme}`).then(({deck, issues: found}) => {
      if (stale) return;
      setDoc({...target, deck}); setIssues(found); setDirty(false); setNote(undefined);
      show(deck, Math.min(index, deck.slides.length - 1));
    }).catch(fail);
    return () => { stale = true; };
  }, [target]);
  // Re-render: at once after loading, debounced while typing.
  useEffect(() => {
    if (!doc) return;
    const abort = new AbortController();
    const timer = setTimeout(() => send<View>("/api/v2/render", {deck: doc.deck, theme: doc.theme, run: doc.run}, "POST", abort.signal).then(setView).catch(e => abort.signal.aborted || fail(e)), dirty ? 250 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [doc]);
  useEffect(() => {
    if (!stage.current) return;
    const fit = new ResizeObserver(([entry]) => setStageWidth(Math.max(320, Math.floor(Math.min(entry.contentRect.width, entry.contentRect.height * 16 / 9)))));
    fit.observe(stage.current);
    return () => fit.disconnect();
  }, [!view]);

  function edit(value: string) {
    setText(value);
    let json: unknown;
    try { json = JSON.parse(value); } catch (error) { return setInvalid(`Kein gültiges JSON: ${(error as Error).message}`); }
    const parsed = slideSchema.safeParse(json, {error: zodDe});
    if (!parsed.success) return setInvalid(parsed.error.issues.map(i => `${i.path.join(".") || "Folie"}: ${i.message}`).join("\n"));
    setInvalid(""); setDirty(true);
    setDoc(d => d && {...d, deck: {slides: d.deck.slides.map((slide, k) => k === index ? parsed.data : slide)}});
  }
  async function act(label: string, job: () => Promise<void>) {
    setWorking(label); setNote(undefined);
    try { await job(); } catch (error) { fail(error); } finally { setWorking(""); }
  }
  async function save() {
    if (!doc) return;
    await send("/api/v2/deck", doc, "PUT");
    setDirty(false); setNote({text: "Gespeichert."});
  }
  const lint = () => act("lint", async () => {
    if (!doc) return;
    const found = await send<Issue[]>("/api/v2/lint", {deck: doc.deck, theme: doc.theme});
    setIssues(found); setNote({text: found.length ? `Lint: ${found.length} ${found.length === 1 ? "Befund" : "Befunde"}.` : "Lint: keine Befunde."});
  });
  // Player and exports are rendered from the saved deck, so unsaved edits are written first.
  const output = (kind: "player" | "pdf" | "pptx" | "html") => act(kind, async () => {
    if (!doc) return;
    if (dirty) await save();
    const query = `run=${doc.run}&theme=${doc.theme}`;
    if (kind === "player") window.open(`/api/v2/player?${query}`, "_blank");
    else location.href = `/api/v2/export?${query}&format=${kind}`;
  });

  async function generate() {
    const abort = new AbortController(), t0 = Date.now();
    request.current = abort; setGenerating(true); setGenError(""); setProgress([]);
    const say = (line: string) => setProgress(lines => [...lines, `${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s  ${line}`]);
    try {
      const response = await fetch("/api/v2/generate", {method: "POST", signal: abort.signal, headers: {"Content-Type": "application/json"}, body: JSON.stringify({input, theme: genTheme, title, instructions})});
      if (!response.ok || !response.body) throw new Error((await response.json().catch(() => ({}))).error ?? `Der Server meldet HTTP ${response.status}.`);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let run = "";
      for (let pending = ""; ;) {
        const {done, value} = await reader.read();
        const lines = (pending + (value ?? "")).split("\n");
        pending = done ? "" : lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === "progress") say(`${event.step} · ${event.message}`);
          if (event.type === "error") throw new Error(event.error);
          if (event.type === "result") run = event.run;
        }
        if (done) break;
      }
      if (!run) throw new Error("Die Verbindung wurde beendet, bevor ein Ergebnis kam.");
      say(`Fertig: ${run}`); setDirty(false);
      await loadRuns(run);
      dialog.current?.close();
    } catch (error) {
      if (abort.signal.aborted) say("Abgebrochen."); else setGenError(error instanceof Error ? error.message : "Erstellung fehlgeschlagen.");
    } finally { setGenerating(false); }
  }
  async function addFiles(files: FileList | null) {
    const texts = await Promise.all([...files ?? []].map(file => file.text()));
    if (texts.length) setInput(current => [current.trim(), ...texts].filter(Boolean).join("\n\n"));
  }

  const slide = doc?.deck.slides[index], ids = new Set(doc?.deck.slides.map(s => s.id));
  const count = (id: string) => issues.filter(i => i.slideId === id).length;
  // Findings of this slide first, then findings that belong to no slide (planning warnings for the whole deck).
  const listed = issues.filter(i => i.slideId === slide?.id), general = issues.filter(i => !ids.has(i.slideId));
  const run = runs?.find(r => r.name === target?.run);
  return <div className="v2">
    <header className="bar">
      <a className="mark" href="/" title="Zum bisherigen Generator">slide studio <b>v2</b></a>
      {runs?.length ? <>
        <select aria-label="Lauf" value={target?.run ?? ""} onChange={e => pick(runs.find(r => r.name === e.target.value)!, target?.theme)}>
          {runs.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Theme">
          {run?.themes.map(t => <button key={t} aria-pressed={t === target?.theme} onClick={() => t !== target?.theme && pick(run, t)}>{t}</button>)}
        </div>
      </> : null}
      <span className={note?.bad ? "note bad" : "note"} role="status">{note?.text ?? (dirty ? "Ungespeicherte Änderungen" : "")}</span>
      <button className="btn" disabled={!doc || !!working} onClick={lint}>{working === "lint" ? "Prüft …" : "Lint prüfen"}</button>
      <button className="btn" disabled={!doc || !dirty || !!invalid || !!working} onClick={() => act("save", save)}>Speichern</button>
      <i className="rule"/>
      <button className="btn" disabled={!doc || !!working} onClick={() => output("player")} title="Im Player: P öffnet die Referentenansicht, F Vollbild">Präsentieren</button>
      {(["pdf", "pptx", "html"] as const).map(kind => <button key={kind} className="btn" disabled={!doc || !!working} onClick={() => output(kind)}>{working === kind ? "…" : kind.toUpperCase()}</button>)}
      <i className="rule"/>
      <button className="btn accent" onClick={() => dialog.current?.showModal()}>{generating ? "Erstellung läuft …" : "Neue Präsentation"}</button>
    </header>

    {doc && view && slide ? <>
      <nav className="thumbs" aria-label="Folien">
        {doc.deck.slides.map((s, i) => view.slides[i] === undefined ? null : <button key={i} className="thumb" aria-current={i === index} ref={el => { if (el && i === index) el.scrollIntoView({block: "nearest"}); }} onClick={() => show(doc.deck, i)} title={s.title}>
          <span>{i + 1}</span>
          <Frame css={view.styles} html={view.slides[i]} width={164}/>
          {count(s.id) > 0 && <em title={`${count(s.id)} QA-Befunde`}>{count(s.id)}</em>}
        </button>)}
      </nav>
      <section className="stage">
        <div className="fit" ref={stage}><Frame css={view.styles} html={view.slides[index] ?? ""} width={stageWidth} marks={listed.map(markOf).join("\n")}/></div>
        <div className="pager">
          <button className="btn" disabled={index === 0} onClick={() => show(doc.deck, index - 1)} aria-label="Vorherige Folie">‹</button>
          <span>{index + 1} / {doc.deck.slides.length}</span>
          <button className="btn" disabled={index === doc.deck.slides.length - 1} onClick={() => show(doc.deck, index + 1)} aria-label="Nächste Folie">›</button>
          <span className="dim">{slide.id} · {slide.type} · Variante {slide.variant}</span>
        </div>
      </section>
      <aside className="side">
        <h2>QA-Befunde <span className="dim">{issues.length ? `${issues.length} im Deck` : "keine im Deck"}</span></h2>
        <ul className="findings">
          {[...listed, ...general].map((i, k) => <li key={k} className={i.by === "lint" ? "lint" : ""}>
            <p><b>{byLabel[i.by ?? ""] ?? "Hinweis"}</b> {i.rule} · <code>{ids.has(i.slideId) ? i.element : "Deck"}</code></p>
            {i.message}
          </li>)}
          {!listed.length && !general.length && <li className="none">Keine Befunde auf dieser Folie.</li>}
        </ul>
        <h2>Spezifikation <span className="dim">JSON · wird beim Tippen neu gerendert</span></h2>
        <textarea className={invalid ? "spec invalid" : "spec"} spellCheck={false} aria-label="Folien-Spezifikation als JSON" value={text} onChange={e => edit(e.target.value)}/>
        {invalid && <pre className="problem" role="alert">{invalid}{"\n"}Die Vorschau zeigt den letzten gültigen Stand.</pre>}
      </aside>
    </> : <p className="blank">{runs && !runs.length ? "Noch keine Präsentation in output/. Mit „Neue Präsentation“ entsteht die erste." : note?.bad ? "" : "Lädt …"}</p>}

    <dialog ref={dialog} className="create">
      <h2>Neue Präsentation</h2>
      <label htmlFor="v2-title">Titel</label>
      <input id="v2-title" type="text" maxLength={120} value={title} onChange={e => setTitle(e.target.value)} disabled={generating} placeholder="Optional – unter diesem Namen steht die Präsentation in der Liste."/>
      <label htmlFor="v2-instructions">Anweisungen</label>
      <textarea id="v2-instructions" className="brief" maxLength={4000} value={instructions} onChange={e => setInstructions(e.target.value)} disabled={generating} placeholder="Optional – Zielgruppe, Schwerpunkt, Ton, Umfang. Gilt für die ganze Präsentation."/>
      <label htmlFor="v2-input">Rohdaten</label>
      <textarea id="v2-input" value={input} onChange={e => setInput(e.target.value)} disabled={generating} placeholder="Zahlen, Notizen, Quellen – als Text oder Markdown einfügen."/>
      <div className="row">
        <label className="btn file">Dateien hinzufügen (.md, .txt)<input type="file" accept=".md,.txt,text/markdown,text/plain" multiple disabled={generating} onChange={e => { void addFiles(e.target.files); e.target.value = ""; }}/></label>
        <span className="dim grow">{input.length ? `${input.length.toLocaleString("de-DE")} Zeichen` : ""}</span>
        <label htmlFor="v2-theme">Theme</label>
        <select id="v2-theme" value={genTheme} onChange={e => setGenTheme(e.target.value as "all" | ThemeName)} disabled={generating}>
          <option value="all">alle</option>
          {themeNames.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      {progress.length > 0 && <pre className="log" aria-live="polite" ref={el => { if (el) el.scrollTop = el.scrollHeight; }}>{progress.join("\n")}</pre>}
      {genError && <pre className="problem" role="alert">{genError}</pre>}
      <div className="row end">
        <span className="dim">{generating ? "Läuft lokal über Ollama – das dauert einige Minuten." : "Die Daten bleiben auf diesem Rechner."}</span>
        {generating ? <button className="btn" onClick={() => request.current?.abort()}>Abbrechen</button> : <button className="btn" onClick={() => dialog.current?.close()}>Schließen</button>}
        <button className="btn accent" disabled={generating || !input.trim()} onClick={generate}>{generating ? "Erstellt …" : "Erstellen"}</button>
      </div>
    </dialog>
  </div>;
}
