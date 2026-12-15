"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { de } from "zod/locales";
import { slideSchema, type Deck, type Slide } from "@/lib/deck/schema";
import { themeNames, type ThemeName } from "@/lib/deck/theme";
import type { Question } from "@/lib/pipeline/plan";
import type { Issue } from "@/lib/qa";
import "./studio.css";

type Run = {name: string; themes: ThemeName[]; created: number};
type Doc = {run: string; theme: ThemeName; deck: Deck};
type View = {styles: string; slides: string[]};
const byLabel: Record<string, string> = {lint: "Lint", vision: "Sichtprüfung", images: "Bilder", spec: "Spec", review: "Inhaltsprüfung"};
const zodDe = de().localeError;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? `Der Server meldet HTTP ${response.status}.`);
  // A request aborted while its answer arrives fails here. Turning that into {} made the preview crash (view.slides undefined).
  return response.json();
}
const send = <T,>(url: string, body: unknown, method = "POST", signal?: AbortSignal) => api<T>(url, {method, signal, headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});

/** Model jobs take minutes and answer as NDJSON: progress lines, heartbeats against timeouts, then the result or an error. */
async function job<T>(url: string, body: unknown, signal?: AbortSignal, onProgress?: (event: {step: string; message: string}) => void): Promise<T> {
  const response = await fetch(url, {method: "POST", signal, headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  if (!response.ok || !response.body) throw new Error((await response.json().catch(() => ({}))).error ?? `Der Server meldet HTTP ${response.status}.`);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let pending = ""; ;) {
    const {done, value} = await reader.read();
    const lines = (pending + (value ?? "")).split("\n");
    pending = done ? "" : lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event.type === "progress") onProgress?.(event);
      if (event.type === "error") throw new Error(event.error);
      if (event.type === "result") return event;
    }
    if (done) throw new Error("Die Verbindung wurde beendet, bevor ein Ergebnis kam.");
  }
}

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
  const dialog = useRef<HTMLDialogElement>(null), request = useRef<AbortController>(null), player = useRef<HTMLIFrameElement>(null);
  const [input, setInput] = useState("");
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [genTheme, setGenTheme] = useState<"all" | ThemeName>("all");
  const [progress, setProgress] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");
  // Rückfragen vor dem Lauf: undefined = noch nicht gefragt.
  const [questions, setQuestions] = useState<Question[]>();
  const [answers, setAnswers] = useState<string[]>([]);
  // Korrektur-Chat
  const [chat, setChat] = useState<{mine?: boolean; text: string; undo?: {i: number; slide: Slide}}[]>([]);
  const [wish, setWish] = useState("");

  const fail = (error: unknown) => setNote({text: error instanceof Error ? error.message : "Unbekannter Fehler.", bad: true});
  const show = (deck: Deck, i: number) => { setIndex(i); setText(JSON.stringify(deck.slides[i], null, 2)); setInvalid(""); };
  const pick = (run: Run, theme?: ThemeName) => {
    if (dirty && !confirm("Ungespeicherte Änderungen verwerfen?")) return;
    setTarget({run: run.name, theme: theme && run.themes.includes(theme) ? theme : run.themes[0]});
  };
  async function loadRuns(select?: string) {
    const {runs: found} = await api<{runs: Run[]}>("/api/runs");
    setRuns(found);
    const run = found.find(r => r.name === (select ?? target?.run)) ?? found[0];
    if (run && (select || !target)) setTarget({run: run.name, theme: target && run.themes.includes(target.theme) ? target.theme : run.themes[0]});
  }
  useEffect(() => { loadRuns().catch(fail); }, []);
  useEffect(() => {
    if (!target) return;
    let stale = false;
    api<{deck: Deck; issues: Issue[]}>(`/api/deck?run=${target.run}&theme=${target.theme}`).then(({deck, issues: found}) => {
      if (stale) return;
      setDoc({...target, deck}); setIssues(found); setDirty(false); setNote(undefined);
      show(deck, Math.min(index, deck.slides.length - 1));
    }).catch(error => { if (!stale) { setDoc(undefined); fail(error); } }); // not the previous run under the new name; the message takes its place
    return () => { stale = true; };
  }, [target]);
  // Re-render: at once after loading, debounced while typing.
  useEffect(() => {
    if (!doc) return;
    const abort = new AbortController();
    const timer = setTimeout(() => send<View>("/api/render", {deck: doc.deck, theme: doc.theme, run: doc.run}, "POST", abort.signal).then(setView).catch(e => abort.signal.aborted || fail(e)), dirty ? 250 : 0);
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
    await send("/api/deck", doc, "PUT");
    setDirty(false); setNote({text: "Gespeichert."});
  }
  const lint = () => act("lint", async () => {
    if (!doc) return;
    const found = await send<Issue[]>("/api/lint", {deck: doc.deck, theme: doc.theme});
    setIssues(found); setNote({text: found.length ? `Lint: ${found.length} ${found.length === 1 ? "Befund" : "Befunde"}.` : "Lint: keine Befunde."});
  });
  // Player and exports are rendered from the saved deck, so unsaved edits are written first.
  const output = (kind: "player" | "pdf" | "pptx" | "html") => act(kind, async () => {
    if (!doc) return;
    const query = `run=${doc.run}&theme=${doc.theme}`;
    // The routes below answer in the page itself (download, fullscreen frame): a deck.json broken on disk is reported here first.
    if (dirty) await save(); else await api(`/api/deck?${query}`);
    if (kind === "player") {
      // The player runs in an iframe that is only visible in fullscreen (.player in studio.css), so Esc ends the presentation.
      const frame = player.current!;
      frame.src = `/api/player?${query}`;
      await frame.requestFullscreen();
      frame.contentWindow?.focus();
      // Back in the editor the hidden player must not keep the keyboard.
      document.addEventListener("fullscreenchange", function end() {
        if (document.fullscreenElement) return;
        document.removeEventListener("fullscreenchange", end);
        frame.blur();
      });
    } else location.href = `/api/export?${query}&format=${kind}`;
  });

  // Changing the material makes the questions stale.
  const material = (set: (value: string) => void) => (value: string) => { set(value); setQuestions(undefined); };
  const answer = (i: number, value: string) => setAnswers(all => { const next = [...all]; next[i] = value; return next; });
  // First click: ask what is unclear. With open questions the run waits for a second click; without, it starts at once.
  async function generate() {
    const abort = new AbortController(), t0 = Date.now();
    request.current = abort; setGenerating(true); setGenError("");
    if (!questions?.length) setProgress([]);
    const say = (line: string) => setProgress(lines => [...lines, `${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s  ${line}`]);
    try {
      if (!questions) {
        say("Anweisungen werden geprüft …");
        const {questions: found} = await job<{questions: Question[]}>("/api/clarify", {input, instructions}, abort.signal);
        setQuestions(found); setAnswers([]);
        if (found.length) return say(`${found.length === 1 ? "Eine Rückfrage" : `${found.length} Rückfragen`}: beantworten oder offen lassen, dann „Weiter“.`);
      }
      // Answered questions lead the instructions, so the answer wins over the unclear wording.
      const asked = (questions ?? []).flatMap((q, i) => answers[i]?.trim() ? [`Rückfrage: ${q.question}\nAntwort: ${answers[i].trim()}`] : []);
      const {run} = await job<{run: string}>("/api/generate", {input, theme: genTheme, title, instructions: [...asked, instructions].filter(Boolean).join("\n\n")}, abort.signal, e => say(`${e.step} · ${e.message}`));
      say(`Fertig: ${run}`); setDirty(false); setQuestions(undefined);
      await loadRuns(run);
      dialog.current?.close();
    } catch (error) {
      if (abort.signal.aborted) say("Abgebrochen."); else setGenError(error instanceof Error ? error.message : "Erstellung fehlgeschlagen.");
    } finally { setGenerating(false); }
  }
  async function addFiles(files: FileList | null) {
    const texts = await Promise.all([...files ?? []].map(file => file.text()));
    if (texts.length) { setInput(current => [current.trim(), ...texts].filter(Boolean).join("\n\n")); setQuestions(undefined); }
  }

  const apply = (i: number, next: Slide) => {
    setDoc(d => d && {...d, deck: {slides: d.deck.slides.map((s, k) => k === i ? next : s)}});
    setIndex(i); setText(JSON.stringify(next, null, 2)); setInvalid(""); setDirty(true);
  };
  // The model rewrites the current slide; the result lands in the editor like a typed change (unsaved, with undo).
  const revise = () => act("chat", async () => {
    if (!doc || !slide) return;
    const i = index, before = slide, message = wish.trim(), say = (text: string, undo?: {i: number; slide: Slide}) => setChat(all => [...all, {text, undo}]);
    setChat(all => [...all, {mine: true, text: message}]); setWish("");
    try {
      const {slide: next, warnings} = await job<{slide: Slide; warnings: string[]}>("/api/chat", {run: doc.run, theme: doc.theme, slide: before, message, issues: listed.map(f => ({rule: f.rule, element: f.element, message: f.message}))});
      const was: Record<string, unknown> = before, now: Record<string, unknown> = next;
      const fields = Object.keys({...was, ...now}).filter(k => JSON.stringify(was[k]) !== JSON.stringify(now[k]));
      if (fields.length) apply(i, next);
      say([fields.length ? `Folie ${i + 1} geändert: ${fields.join(", ")}. Noch nicht gespeichert.` : "Das Modell hat nichts geändert.", ...warnings.map(w => `Hinweis: ${w}`)].join("\n"), fields.length ? {i, slide: before} : undefined);
    } catch (error) { say(error instanceof Error ? error.message : "Die Korrektur ist fehlgeschlagen."); }
  });

  const slide = doc?.deck.slides[index], ids = new Set(doc?.deck.slides.map(s => s.id));
  const count = (id: string) => issues.filter(i => i.slideId === id).length;
  // Findings of this slide first, then findings that belong to no slide (planning warnings for the whole deck).
  const listed = issues.filter(i => i.slideId === slide?.id), general = issues.filter(i => !ids.has(i.slideId));
  const run = runs?.find(r => r.name === target?.run);
  return <div className="v2">
    <header className="bar">
      <span className="mark">slide studio</span>
      {runs?.length ? <>
        <select aria-label="Lauf" value={target?.run ?? ""} onChange={e => pick(runs.find(r => r.name === e.target.value)!, target?.theme)}>
          {runs.map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Theme">
          {run?.themes.map(t => <button key={t} aria-pressed={t === target?.theme} onClick={() => t !== target?.theme && pick(run, t)}>{t}</button>)}
        </div>
      </> : null}
      <span className={note?.bad ? "note bad" : "note"} role="status" title={note?.text}>{note?.text ?? (dirty ? "Ungespeicherte Änderungen" : "")}</span>
      <button className="btn" disabled={!doc || !!working} onClick={lint}>{working === "lint" ? "Prüft …" : "Lint prüfen"}</button>
      <button className="btn" disabled={!doc || !dirty || !!invalid || !!working} onClick={() => act("save", save)}>Speichern</button>
      <i className="rule"/>
      <button className="btn" disabled={!doc || !!working} onClick={() => output("player")} title="Startet im Vollbild. Esc beendet, P öffnet die Referentenansicht">Präsentieren</button>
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
        <h2>Korrektur per Chat <span className="dim">ändert diese Folie</span></h2>
        {chat.length > 0 && <ul className="chat" aria-live="polite" ref={el => { if (el) el.scrollTop = el.scrollHeight; }}>
          {chat.map((m, k) => <li key={k} className={m.mine ? "mine" : ""}>{m.text}
            {m.undo && k === chat.length - 1 && <button className="btn" disabled={!!working} onClick={() => { apply(m.undo!.i, m.undo!.slide); setChat(all => [...all, {text: "Rückgängig gemacht."}]); }}>Rückgängig</button>}
          </li>)}
        </ul>}
        <form className="row" onSubmit={e => { e.preventDefault(); if (wish.trim() && !working && !invalid) revise(); }}>
          <input type="text" className="grow" aria-label="Korrekturwunsch für diese Folie" maxLength={2000} value={wish} onChange={e => setWish(e.target.value)} disabled={working === "chat"} placeholder="z. B. Titel kürzen · Typ stack" title="Das lokale Modell schreibt diese Folie neu; das dauert einige Minuten. „Typ stack“ wechselt den Folientyp."/>
          <button className="btn" disabled={!wish.trim() || !!working || !!invalid}>{working === "chat" ? "Arbeitet …" : "Senden"}</button>
        </form>
      </aside>
    </> : <p className="blank">{runs && !runs.length ? "Noch keine Präsentation in output/. Mit „Neue Präsentation“ entsteht die erste." : note?.bad ? note.text : "Lädt …"}</p>}

    <iframe ref={player} className="player" title="Präsentation" allow="fullscreen" onLoad={e => document.fullscreenElement === e.currentTarget && e.currentTarget.contentWindow?.focus()}/>

    <dialog ref={dialog} className="create">
      <h2>Neue Präsentation</h2>
      <label htmlFor="new-title">Titel</label>
      <input id="new-title" type="text" maxLength={120} value={title} onChange={e => setTitle(e.target.value)} disabled={generating} placeholder="Optional – unter diesem Namen steht die Präsentation in der Liste."/>
      <label htmlFor="new-instructions">Anweisungen</label>
      <textarea id="new-instructions" className="brief" maxLength={4000} value={instructions} onChange={e => material(setInstructions)(e.target.value)} disabled={generating} placeholder="Optional – Zielgruppe, Schwerpunkt, Ton, Umfang. Gilt für die ganze Präsentation."/>
      <label htmlFor="new-input">Rohdaten</label>
      <textarea id="new-input" value={input} onChange={e => material(setInput)(e.target.value)} disabled={generating} placeholder="Zahlen, Notizen, Quellen – als Text oder Markdown einfügen."/>
      <div className="row">
        <label className="btn file">Dateien hinzufügen (.md, .txt)<input type="file" accept=".md,.txt,text/markdown,text/plain" multiple disabled={generating} onChange={e => { void addFiles(e.target.files); e.target.value = ""; }}/></label>
        <span className="dim grow">{input.length ? `${input.length.toLocaleString("de-DE")} Zeichen` : ""}</span>
        <label htmlFor="new-theme">Theme</label>
        <select id="new-theme" value={genTheme} onChange={e => setGenTheme(e.target.value as "all" | ThemeName)} disabled={generating}>
          <option value="all">alle</option>
          {themeNames.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      {!generating && questions?.map((q, i) => <fieldset key={i} className="ask">
        <legend>{q.question}</legend>
        {q.options.map(o => <label key={o}><input type="radio" name={`ask-${i}`} checked={answers[i] === o} onChange={() => answer(i, o)}/>{o}</label>)}
        <input type="text" aria-label="Eigene Antwort" placeholder="Eigene Antwort" maxLength={300} value={q.options.includes(answers[i] ?? "") ? "" : answers[i] ?? ""} onChange={e => answer(i, e.target.value)}/>
      </fieldset>)}
      {!!questions?.length && !generating && <div className="row end"><span className="dim">Offen gelassene Fragen ändern nichts.</span><button className="btn accent" onClick={generate}>Weiter</button></div>}
      {progress.length > 0 && <pre className="log" aria-live="polite" ref={el => { if (el) el.scrollTop = el.scrollHeight; }}>{progress.join("\n")}</pre>}
      {genError && <pre className="problem" role="alert">{genError}</pre>}
      <div className="row end">
        <span className="dim">{generating ? "Läuft lokal über llama.cpp – das dauert einige Minuten." : "Die Daten bleiben auf diesem Rechner."}</span>
        {generating ? <button className="btn" onClick={() => request.current?.abort()}>Abbrechen</button> : <button className="btn" onClick={() => dialog.current?.close()}>Schließen</button>}
        {(generating || !questions?.length) && <button className="btn accent" disabled={generating || !input.trim()} onClick={generate}>{generating ? "Erstellt …" : "Erstellen"}</button>}
      </div>
    </dialog>
  </div>;
}
