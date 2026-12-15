import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import JSZip from "jszip";
import { chromium } from "playwright";
import { deckSchema } from "../lib/deck/schema";
import { renderPlayer } from "../lib/deck/player";
import { exportPdf, exportPptx, exportPptxNative } from "../lib/export";

const example = deckSchema.parse(JSON.parse(readFileSync("tests/fixtures/deck-example.json", "utf8")));
const n = example.slides.length;

test("PDF export: one page per slide", async () => {
  const pdf = await exportPdf(example, "dark-tech");
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  assert.equal(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length, n);
});

test("PPTX export: one screenshot slide and one notes slide per slide", async () => {
  const pptx = await exportPptx(example, "editorial");
  assert.equal(pptx.subarray(0, 2).toString(), "PK");
  const zip = await JSZip.loadAsync(pptx), files = Object.keys(zip.files);
  const count = (pattern: RegExp) => files.filter(f => pattern.test(f)).length;
  assert.equal(count(/^ppt\/slides\/slide\d+\.xml$/), n);
  assert.equal(count(/^ppt\/notesSlides\/notesSlide\d+\.xml$/), n);
  assert.equal(count(/^ppt\/media\/.+\.png$/), n);
  // 2× screenshot: the PNG header carries the pixel width.
  const png = await zip.file(files.find(f => /^ppt\/media\/.+\.png$/.test(f))!)!.async("nodebuffer");
  assert.equal(png.readUInt32BE(16), 3840);
  const notesXml = await zip.file("ppt/notesSlides/notesSlide2.xml")!.async("string");
  assert.ok(notesXml.replace(/<[^>]+>/g, "").includes(example.slides[1].notes.slice(0, 40)), "Notizen der Folie 2 fehlen");
  await assert.rejects(exportPptxNative(example, "editorial", []), /noch nicht implementiert/);
});

test("player: the HTML carries the licence texts of its fonts and icons", () => {
  const html = renderPlayer(example, "dark-tech");
  for (const text of [/The Sora Project Authors/, /The Inter Project Authors/, /SIL OPEN FONT LICENSE/, /Lucide Icons and Contributors/, /Cole Bemis/]) assert.match(html, text);
  assert.ok(html.endsWith("\n--></body></html>"));
});

test("player: navigation, scaling, presenter view in sync, no network", async () => {
  const deck = structuredClone(example);
  deck.slides[1].notes = `</script><script>window.pwned = 1</script> ${deck.slides[1].notes}`;
  const dir = mkdtempSync(path.join(tmpdir(), "player-")), file = path.join(dir, "deck.html");
  writeFileSync(file, renderPlayer(deck, "dark-tech"));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({viewport: {width: 1280, height: 720}}), requests: string[] = [];
    context.on("request", r => requests.push(r.url()));
    const page = await context.newPage();
    await page.goto(pathToFileURL(file).href);
    const state = (p = page) => p.evaluate(() => {
      const on = document.querySelector<HTMLElement>("#deck .slide.on")!, box = on.getBoundingClientRect();
      return {id: on.dataset.slideId, visible: document.querySelectorAll("#deck .slide.on").length, w: on.offsetWidth, h: on.offsetHeight, boxW: Math.round(box.width), boxH: Math.round(box.height),
        transform: getComputedStyle(document.getElementById("deck")!).transform, bar: document.querySelector<HTMLElement>("#bar i")!.style.width, hash: location.hash};
    });
    const first = await state();
    assert.equal(first.id, deck.slides[0].id);
    await page.keyboard.press("ArrowRight");
    const second = await state();
    assert.deepEqual([second.id, second.visible, second.hash], [deck.slides[1].id, 1, "#slide=2"]);
    assert.ok(parseFloat(second.bar) > parseFloat(first.bar), `Fortschritt ${first.bar} → ${second.bar}`);
    // Slide stays 1920×1080 in layout and is only scaled: 1280/1920 = 2/3.
    assert.deepEqual([second.w, second.h, second.boxW, second.boxH], [1920, 1080, 1280, 720]);
    assert.match(second.transform, /^matrix\(0\.6666\d*, 0, 0, 0\.6666/);
    assert.equal(await page.evaluate(() => (window as unknown as {pwned?: number}).pwned), undefined);

    const [presenter] = await Promise.all([page.waitForEvent("popup"), page.keyboard.press("p")]);
    await presenter.waitForSelector("body.presenter");
    const view = () => presenter.evaluate(() => ({notes: document.getElementById("notes")!.textContent, next: document.querySelector<HTMLElement>("#next .slide")?.dataset.slideId}));
    assert.deepEqual(await view(), {notes: deck.slides[1].notes, next: deck.slides[2].id});
    // Both directions: main → presenter, presenter → main.
    await page.keyboard.press("PageDown");
    await presenter.waitForFunction(id => document.querySelector<HTMLElement>("#deck .slide.on")?.dataset.slideId === id, deck.slides[2].id);
    assert.deepEqual(await view(), {notes: deck.slides[2].notes, next: deck.slides[3].id});
    await presenter.keyboard.press("End");
    await page.waitForFunction(hash => location.hash === hash, `#slide=${n}`);
    assert.equal((await view()).next, undefined);
    await page.mouse.click(100, 300); // left third = back
    assert.equal((await state()).hash, `#slide=${n - 1}`);
    // A reloaded main window finds the presenter again (the editor reloads the player on every "Präsentieren").
    await page.reload();
    await page.keyboard.press("Home");
    await presenter.waitForFunction(id => document.querySelector<HTMLElement>("#deck .slide.on")?.dataset.slideId === id, deck.slides[0].id);

    assert.deepEqual(requests.filter(u => /^https?:/.test(u)), []);
    assert.ok(requests.every(u => u.startsWith("file:")), requests.join("\n"));
  } finally { await browser.close(); rmSync(dir, {recursive: true, force: true}); }
});
