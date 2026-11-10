// Generates the 12 abstract illustrations in assets/illustrations (run once: npx tsx scripts/illustrations.ts).
// Colours are CSS variables in style attributes, so every theme recolours them. Edit the SVGs by hand if you like;
// this script only exists so the set stays consistent.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const rng = (seed: number) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const n = (v: number) => Math.round(v * 10) / 10;
const cats = ["cat0", "cat1", "cat2", "cat3"];
const stroke = (color: string, width = 3, opacity = 1) => `style="fill:none;stroke:var(--${color});stroke-width:${width};stroke-linecap:round;stroke-linejoin:round;opacity:${opacity}"`;
const fill = (color: string, opacity = 1) => `style="fill:var(--${color});opacity:${opacity}"`;
const circle = (x: number, y: number, r: number, style: string) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${style}/>`;
const C = 320;

const art: Record<string, () => string> = {
  chip() {
    let out = `<rect x="210" y="210" width="220" height="220" rx="30" style="fill:var(--card);stroke:var(--accent);stroke-width:5"/><rect x="265" y="265" width="110" height="110" rx="14" ${fill("accent")}/>`;
    for (let side = 0; side < 4; side++) for (let i = 0; i < 5; i++) {
      const o = 240 + i * 40, bend = (i - 2) * 34, color = cats[(i + side) % 4];
      const pts = [[o, side % 2 ? 430 : 210], [o, side % 2 ? 500 : 140], [o + bend, side % 2 ? 560 : 80]].map(([a, b]) => side < 2 ? [a, b] : [b, a]);
      out += `<polyline points="${pts.map(p => p.join(",")).join(" ")}" ${stroke(color, 4)}/>` + circle(pts[2][0], pts[2][1], 8, fill(color));
    }
    return out;
  },
  network() {
    const r = rng(7), nodes = Array.from({length: 18}, (_, i) => ({x: 80 + r() * 480, y: 80 + r() * 480, s: 7 + r() * 12, c: cats[i % 4]}));
    let out = "";
    nodes.forEach((a, i) => nodes.slice(i + 1).forEach(b => { if (Math.hypot(a.x - b.x, a.y - b.y) < 190) out += `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" ${stroke("neutral", 2, .7)}/>`; }));
    nodes.forEach(p => { out += circle(p.x, p.y, p.s, fill(p.c)); });
    return out + circle(nodes[0].x, nodes[0].y, 34, stroke("accent", 4));
  },
  waves() {
    let out = "";
    for (let k = 0; k < 9; k++) {
      const pts = Array.from({length: 41}, (_, i) => `${40 + i * 14},${n(130 + k * 48 + (16 + k * 4) * Math.sin(i / 5.5 + k * .7))}`);
      out += `<polyline points="${pts.join(" ")}" ${stroke(k % 3 === 0 ? "accent" : cats[k % 4], 4, .35 + k * .07)}/>`;
    }
    return out;
  },
  orbit() {
    let out = circle(C, C, 48, fill("accent"));
    [110, 170, 230, 285].forEach((rx, i) => {
      const a = -24 + i * 9, t = 1 + i * 1.7, ry = rx * .42;
      out += `<g transform="rotate(${a} ${C} ${C})"><ellipse cx="${C}" cy="${C}" rx="${rx}" ry="${n(ry)}" ${stroke("neutral", 3, .8)}/>${circle(C + rx * Math.cos(t), C + ry * Math.sin(t), 14 - i * 2, fill(cats[i]))}</g>`;
    });
    return out;
  },
  "grid-glow"() {
    let out = `<defs><radialGradient id="il-glow"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.5"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></radialGradient></defs><circle cx="${C}" cy="${C}" r="280" fill="url(#il-glow)"/>`;
    for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
      const px = 56 + x * 44, py = 56 + y * 44, k = Math.max(0, 1 - Math.hypot(px - C, py - C) / 300);
      out += circle(px, py, 2.5 + 8 * k * k, fill(k > .55 ? "accent" : "neutral", .45 + .55 * k));
    }
    return out;
  },
  "bars-abstract"() {
    const r = rng(3), tops: number[][] = [];
    let out = "";
    for (let i = 0; i < 9; i++) {
      const h = 90 + i * 36 + r() * 70, x = 62 + i * 58;
      tops.push([x + 20, 540 - h - 44]);
      out += `<rect x="${x}" y="${n(540 - h)}" width="40" height="${n(h)}" rx="12" ${fill(cats[i % 4], .9)}/>`;
    }
    return out + `<polyline points="${tops.map(p => p.map(n).join(",")).join(" ")}" ${stroke("accent", 4)}/>` + tops.map(p => circle(p[0], p[1], 7, fill("accent"))).join("") + `<line x1="50" y1="556" x2="590" y2="556" ${stroke("neutral", 3)}/>`;
  },
  "globe-lines"() {
    const R = 240;
    let out = circle(C, C, R, stroke("accent", 5)) + `<line x1="${C}" y1="${C - R}" x2="${C}" y2="${C + R}" ${stroke("cat0", 2.5, .7)}/>`;
    [92, 170, 222].forEach(rx => { out += `<ellipse cx="${C}" cy="${C}" rx="${rx}" ry="${R}" ${stroke("cat0", 2.5, .7)}/>`; });
    [-160, -80, 0, 80, 160].forEach(dy => { const w = Math.sqrt(R * R - dy * dy); out += `<path d="M${n(C - w)} ${C + dy} Q${C} ${n(C + dy * 1.22)} ${n(C + w)} ${C + dy}" ${stroke("neutral", 2.5, .9)}/>`; });
    const cities = [[230, 250], [400, 215], [450, 370], [270, 410]];
    cities.forEach(([x, y], i) => { const [x2, y2] = cities[(i + 1) % 4]; out += `<path d="M${x} ${y} Q${(x + x2) / 2} ${(y + y2) / 2 - 70} ${x2} ${y2}" ${stroke("cat1", 3)}/>` + circle(x, y, 9, fill("cat1")); });
    return out;
  },
  flow() {
    const cols = [[120, 285, 450], [200, 370], [285]], xs = [60, 255, 450];
    let lines = "", boxes = "";
    cols.forEach((ys, c) => ys.forEach((y, i) => {
      boxes += `<rect x="${xs[c]}" y="${y}" width="130" height="70" rx="18" ${fill(c === 2 ? "accent" : cats[(i + c * 2) % 4])}/>`;
      (cols[c + 1] ?? []).forEach(y2 => { lines += `<path d="M${xs[c] + 130} ${y + 35} C${xs[c] + 170} ${y + 35} ${xs[c + 1] - 40} ${y2 + 35} ${xs[c + 1]} ${y2 + 35}" ${stroke("neutral", 3, .9)}/>`; });
    }));
    return lines + boxes;
  },
  stack() {
    let out = "";
    [450, 365, 280, 195].forEach((y, i) => { out += `<polygon points="${C},${y - 92} ${C + 230},${y} ${C},${y + 92} ${C - 230},${y}" style="fill:var(--${cats[3 - i]});stroke:var(--card);stroke-width:6;stroke-linejoin:round"/>`; });
    return out + [[-70, 0], [0, -28], [70, 0], [0, 28]].map(([dx, dy]) => circle(C + dx, 195 + dy, 9, fill("card"))).join("");
  },
  spark() {
    const r = rng(11);
    let out = "";
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12, len = 150 + r() * 130, color = i % 3 === 0 ? "accent" : cats[i % 4];
      out += `<line x1="${n(C + 78 * Math.cos(a))}" y1="${n(C + 78 * Math.sin(a))}" x2="${n(C + len * Math.cos(a))}" y2="${n(C + len * Math.sin(a))}" ${stroke(color, 4, .9)}/>`;
      if (i % 2 === 0) out += circle(C + (len + 16) * Math.cos(a), C + (len + 16) * Math.sin(a), 6, fill(color));
    }
    const star = Array.from({length: 8}, (_, i) => { const a = i * Math.PI / 4 - Math.PI / 2, rad = i % 2 ? 20 : 62; return `${n(C + rad * Math.cos(a))},${n(C + rad * Math.sin(a))}`; });
    return out + `<polygon points="${star.join(" ")}" ${fill("accent")}/>`;
  },
  rings() {
    let out = circle(C, C, 22, fill("accent"));
    for (let k = 0; k < 6; k++) {
      const rad = 62 + k * 42, c = 2 * Math.PI * rad, dash = c * (.28 + k * .09);
      out += circle(C, C, rad, stroke("neutral", 2, .5)) + `<circle cx="${C}" cy="${C}" r="${rad}" transform="rotate(${k * 67 - 90} ${C} ${C})" stroke-dasharray="${n(dash)} ${n(c - dash)}" ${stroke(cats[k % 4], 9)}/>`;
    }
    return out;
  },
  "city-data"() {
    const r = rng(5), tops: number[][] = [];
    let out = "", x = 56;
    for (let i = 0; i < 8; i++) {
      const w = 42 + r() * 22, h = 110 + r() * 250, lit = i % 3 === 1;
      out += `<rect x="${n(x)}" y="${n(540 - h)}" width="${n(w)}" height="${n(h)}" rx="6" ${fill(lit ? "cat0" : "neutral", lit ? .9 : .55)}/>`;
      for (let wy = 540 - h + 18; wy < 520; wy += 26) for (let wx = x + 10; wx < x + w - 12; wx += 16) if (r() > .45) out += `<rect x="${n(wx)}" y="${n(wy)}" width="7" height="11" rx="2" ${fill(lit ? "card" : "accent", .9)}/>`;
      tops.push([x + w / 2, 540 - h - 56 - r() * 30]);
      x += w + 14;
    }
    return out + `<polyline points="${tops.map(p => p.map(n).join(",")).join(" ")}" ${stroke("accent", 4)}/>` + tops.map(p => circle(p[0], p[1], 7, fill("accent"))).join("") + `<line x1="40" y1="552" x2="600" y2="552" ${stroke("neutral", 3)}/>`;
  },
};

const dir = path.join(process.cwd(), "assets", "illustrations");
mkdirSync(dir, {recursive: true});
for (const [name, draw] of Object.entries(art)) {
  writeFileSync(path.join(dir, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="none"><rect class="il-bg" x="1" y="1" width="638" height="638" rx="32" style="fill:var(--card);stroke:var(--card-border);stroke-width:2"/>${draw()}</svg>\n`);
}
console.log(`${Object.keys(art).length} Illustrationen nach ${dir} geschrieben.`);
