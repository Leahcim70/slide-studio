import path from "node:path";
import type { Evidence } from "./schema";
import { HttpError } from "./http";

export async function readUploads(files: File[], progress: (message: string) => void = () => {}): Promise<{evidence: Evidence[]; warnings: string[]}> {
  if (files.length > 5) throw new HttpError("Maximal fünf Dateien sind erlaubt.");
  const evidence: Evidence[] = []; const warnings: string[] = [];
  for (const [index, file] of files.entries()) {
    progress(`Datei ${index + 1} von ${files.length} wird gelesen: ${file.name}`);
    if (file.size > 5 * 1024 * 1024) throw new HttpError(`${file.name}: maximal 5 MB pro Datei.`, 413);
    const ext = path.extname(file.name).toLowerCase();
    if (![".txt", ".md", ".csv", ".json", ".pdf"].includes(ext)) throw new HttpError(`${file.name}: erlaubt sind TXT, MD, CSV, JSON und PDF.`);
    const buffer = Buffer.from(await file.arrayBuffer());
    let text: string;
    if (ext === ".pdf") {
      if (buffer.subarray(0, 5).toString() !== "%PDF-") throw new HttpError(`${file.name}: keine gültige PDF-Datei.`);
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({data: buffer});
      try {
        const result = await parser.getText({first: 30});
        text = result.text;
        if (result.total > 30) warnings.push(`${file.name}: nur die ersten 30 Seiten berücksichtigt.`);
      } catch { throw new HttpError(`${file.name}: PDF konnte nicht gelesen werden (beschädigt oder verschlüsselt).`); }
      finally { await parser.destroy(); }
    } else {
      try { text = new TextDecoder("utf-8", {fatal: true}).decode(buffer); }
      catch { throw new HttpError(`${file.name}: bitte als UTF-8 speichern.`); }
    }
    text = text.replace(/\u0000/g, "").trim();
    if (text.length < 10) throw new HttpError(`${file.name}: zu wenig Text. Gescannte PDFs benötigen vorher OCR.`);
    if (text.length > 6000) warnings.push(`${file.name}: auf 6.000 Zeichen gekürzt.`);
    evidence.push({id: `D${index + 1}`, title: file.name.slice(0, 300), text: text.slice(0, 6000)});
  }
  return {evidence, warnings};
}
