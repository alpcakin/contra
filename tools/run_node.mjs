// Run the browser pipeline (web/core.js) in Node, for tests.
//   node tools/run_node.mjs (--arxiv ID | --text "..." | --pdf FILE) --out out.json [--effort medium] [--n 80]
// The SubQ key comes from SUBQ_API_KEY or the file .subq_key in the project folder (never printed).
// GET requests to OpenAlex, Semantic Scholar and arXiv are cached on disk, so re-runs cost no search budget.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const require = createRequire(import.meta.url);
require(path.join(ROOT, "web/core.js"));
const pdfjs = await import(path.join(HERE, "node_modules/pdfjs-dist/legacy/build/pdf.mjs"));

async function pdfToText(buf) {
  const doc = await pdfjs.getDocument({data: new Uint8Array(buf), verbosity: 0}).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(tc.items.map(it => (it.str || "") + (it.hasEOL ? "\n" : "")).join(""));
  }
  await doc.destroy();
  return pages.join("\n");
}

// --- disk cache for GET requests (search + PDFs)
const realFetch = globalThis.fetch;
const CACHE = path.join(ROOT, "cache", "web");
fs.mkdirSync(CACHE, {recursive: true});
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if ((init && init.method && init.method !== "GET") || !/openalex|semanticscholar|arxiv\.org/.test(u)) return realFetch(url, init);
  const pdf = u.match(/arxiv\.org\/pdf\/(.+)$/);
  const file = pdf ? path.join(ROOT, "cache", "pdf", pdf[1].replace(/\//g, "_") + ".pdf")
    : path.join(CACHE, crypto.createHash("sha1").update(u.replace(/&api_key=[^&]*/, "")).digest("hex").slice(0, 16));
  if (fs.existsSync(file)) return new Response(fs.readFileSync(file), {status: 200});
  const r = await realFetch(url, init);
  if (!r.ok) return r;
  const b = Buffer.from(await r.arrayBuffer());
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, b);
  return new Response(b, {status: 200});
};

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const key = (process.env.SUBQ_API_KEY || fs.readFileSync(path.join(ROOT, ".subq_key"), "utf8")).trim();
const t0 = Date.now();
const ts = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s`;
let lastStage = "";
const pdfPath = opt("--pdf", null);
// OpenAlex key (optional): OPENALEX_KEY or the file .openalex_key in the project folder (never printed).
const oaFile = path.join(ROOT, ".openalex_key");
const oaKey = (process.env.OPENALEX_KEY || (fs.existsSync(oaFile) ? fs.readFileSync(oaFile, "utf8") : "")).trim() || null;

// --search arxiv: use the arXiv API (Node only, no CORS) and keep the OpenAlex budget for the browser.
const STOP = new Set("a an the of in on for to and or is are be by with from that this as at it its will into than how what why does do can".split(" "));
let arxivNext = 0;
async function arxivSearch(q, per = 50) {
  const words = q.toLowerCase().replace(/[^a-z0-9\- ]/g, " ").split(/\s+/).filter(w => w && !STOP.has(w)).slice(0, 8);
  const get = async query => {
    const url = `http://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}&start=0&max_results=${per}`;
    for (let a = 0; a < 8; a++) {
      const wait = arxivNext - Date.now(); arxivNext = Math.max(Date.now(), arxivNext) + 3100;
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      const r = await fetch(url);
      if (r.ok) return [...(await r.text()).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m => {
        const id = (m[1].match(/<id>https?:\/\/arxiv\.org\/abs\/(.+?)(v\d+)?<\/id>/) || [])[1];
        const title = ((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").replace(/\s+/g, " ").trim();
        const year = +(((m[1].match(/<published>(\d{4})/) || [])[1]) || 0) || null;
        return id && {arxiv: id, title, year};
      }).filter(Boolean);
      await new Promise(r => setTimeout(r, Math.min(60000, 3000 * 2 ** a)));
    }
    throw new Error("arXiv search failed: " + q);
  };
  let res = await get(words.map(w => `all:${w}`).join(" AND "));
  if (res.length < 20) {
    const seen = new Set(res.map(x => x.arxiv));
    for (const x of await get(words.map(w => `all:${w}`).join(" OR "))) if (!seen.has(x.arxiv)) res.push(x);
  }
  return res.slice(0, per);
}
const searchOpt = opt("--search", "openalex") === "arxiv" ? {search: arxivSearch, searchName: "arXiv search"} : {};
const data = await globalThis.Contra.run({
  arxiv: opt("--arxiv", null), text: opt("--text", null), paperText: opt("--file", null) ? await globalThis.Contra.fileToText(opt("--file", null), fs.readFileSync(opt("--file", null))) : null,pdf: pdfPath ? fs.readFileSync(pdfPath).buffer : null, key, oaKey, ...searchOpt,n: opt("--n", "auto") === "auto" ? "auto" : +opt("--n", 80), effort: opt("--effort", "medium"), pdfToText, claimsOnly: process.argv.includes("--claims-only"), claimsFrom: opt("--claims-from", null) ? JSON.parse(fs.readFileSync(opt("--claims-from", null), "utf8")) : null, maxInputChars: opt("--max-chars", null) ? +opt("--max-chars", null) : undefined,
  log: m => console.log(ts(), m),
  stage: (s, info) => {
    const line = `${s} ${JSON.stringify(info)}`;
    if (s !== lastStage || (s === "fetch" && info.done % 20 === 0)) console.log(ts(), "stage", line);
    lastStage = s;
  },
});
const out = opt("--out", "out.json");
fs.writeFileSync(out, JSON.stringify(data, null, 1));
if (data.findings === undefined) { console.log(ts(), "saved", out, "(claims only)"); process.exit(0); }
const by = {};
for (const f of data.findings) by[f.final] = (by[f.final] || 0) + 1;
console.log(ts(), "saved", out, JSON.stringify({final: by, stats: data.stats}));
