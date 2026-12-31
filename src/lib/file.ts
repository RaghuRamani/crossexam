/* Files in and out. Everything happens in the browser; a spec is only sent once it is saved. */

const BIGGEST = 15e6;

/** The text of a spec, from a PDF, Markdown or text file. */
export async function readSpec(file: File): Promise<string> {
  if (file.size > BIGGEST) throw new Error("That file is over 15 MB.");
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const text = isPdf ? await readPdf(await file.arrayBuffer()) : await file.text();
  if (!isPdf && text.includes("\0")) throw new Error("Use a PDF, Markdown or text file.");
  if (!text.trim()) throw new Error(isPdf ? "It holds no text. A scanned PDF is only pictures of text." : "It is empty.");
  return text.trim();
}

/* The PDF reader is large, so it is only fetched when someone brings a PDF. The legacy one also runs in older browsers. */
async function readPdf(data: ArrayBuffer) {
  const [pdf, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ data });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    pages.push(items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join(""));
  }
  await task.destroy();
  return pages.join("\n\n");
}

export function download(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
