// Would a search for passages (RAG) find the same quotes? No model call, no key, no cost.
//   node tools/retrieval_test.mjs [--out docs/retrieval_test.json]
// For each confirmed finding of the three saved runs: is its quote (a) in the abstract, (b) in the passages that a keyword
// search (BM25) gives to a model with a context of 128k tokens, (c) the same with 1M tokens, (d) in the best passage of its own paper?
// The settings below were fixed before the first run; only the 1M row and the "neither" row were added after it.
// Limit of this test: it starts from the findings of the full read. A model that reads less can find other papers.
// The papers are downloaded from arXiv into cache/pdf.
import fs from "node:fs"; import path from "node:path"; import {createRequire} from "node:module"; import {fileURLToPath} from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
createRequire(import.meta.url)(path.join(ROOT, "web/core.js")); const C = globalThis.Contra;
const pdfjs = await import(path.join(HERE, "node_modules/pdfjs-dist/legacy/build/pdf.mjs"));
const PASSAGE = 3000, STEP = 2700, TOKENS = 1000, CONTEXT = 128000, LARGE = 1000000;   // about 1,000 tokens in a passage, 10% overlap

async function paperText(id) {
  const file = path.join(ROOT, "cache/pdf", id.replace(/\//g, "_") + ".pdf");
  if (!fs.existsSync(file)) {
    const r = await fetch(`https://arxiv.org/pdf/${id}`); if (!r.ok) return null;
    fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); await new Promise(r => setTimeout(r, 3000));
  }
  const doc = await pdfjs.getDocument({data: new Uint8Array(fs.readFileSync(file)), verbosity: 0}).promise, pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(t => (t.str || "") + (t.hasEOL ? "\n" : "")).join(""));
  await doc.destroy(); return C.cleanText(pages.join("\n"));
}
const STOP = new Set("a an the of in on for to and or is are be by with from that this as at it its into than how what why does do can not we our they their has have was were which such these those also more most".split(" "));
const words = t => C.norm(t).split(" ").filter(w => w.length > 1 && !STOP.has(w)).map(w => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w);   // light stemming
const has = (quote, text) => ["exact", "near"].includes(C.quoteStatus(quote, C.norm(text)));

const result = {settings: {passage_characters: PASSAGE, step: STEP, context_tokens: CONTEXT, search: "BM25, k1 1.5, b 0.75", query: "the claim and its search queries"}, runs: []};
for (const name of ["einstein", "lecun", "cot"]) {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, `web/examples/${name}.json`), "utf8")), P = [];
  for (const p of d.papers) { const text = await paperText(p.arxiv); if (text) for (let i = 0; i === 0 || i + PASSAGE - STEP < text.length; i += STEP) P.push({id: p.arxiv, at: i, text: text.slice(i, i + PASSAGE), full: i ? null : text}); }
  const df = new Map(); let total = 0;
  for (const p of P) { p.tf = new Map(); const w = words(p.text); p.n = w.length; total += w.length; for (const x of w) p.tf.set(x, (p.tf.get(x) || 0) + 1); for (const x of p.tf.keys()) df.set(x, (df.get(x) || 0) + 1); }
  const avg = total / P.length, rank = q => { const Q = [...new Set(words(q))];
    return P.map(p => [p, Q.reduce((s, w) => { const f = p.tf.get(w) || 0; return f ? s + Math.log(1 + (P.length - df.get(w) + .5) / (df.get(w) + .5)) * f * 2.5 / (f + 1.5 * (.25 + .75 * p.n / avg)) : s; }, 0)]).sort((a, b) => b[1] - a[1]).map(x => x[0]); };
  const share = c => Math.floor(c / TOKENS / d.claims.length), each = share(CONTEXT), ranked = new Map(), found = [];
  for (const f of d.findings.filter(f => f.final !== "rejected")) {
    const c = d.claims.find(c => c.id === f.claim_id), q = [f.claim_text, ...((c && c.queries) || [])].join(" ");
    if (!ranked.has(q)) ranked.set(q, rank(q));
    const R = ranked.get(q), full = P.find(p => p.id === f.arxiv && p.full).full, own = R.filter(p => p.id === f.arxiv);
    const intro = full.slice(0, 8000).search(/\n\s*(?:\d+\.?|I\.?)?\s*introduction\b/i), top = full.slice(0, intro > 300 ? intro : 3000);
    const at = R.findIndex(p => p.id === f.arxiv && has(f.other_quote, p.text)), inText = own.find(p => has(f.other_quote, p.text));
    const inAbstract = has(f.other_quote, top), in128 = at >= 0 && at < each;
    found.push({paper: f.arxiv, claim: f.claim_id, relation: f.final, unsure: !!f.unsure, rank: at < 0 ? null : at + 1, in_128k: in128, in_1m: at >= 0 && at < share(LARGE), best_passage_of_paper: own.length > 0 && has(f.other_quote, own[0].text), in_abstract: inAbstract, neither: !inAbstract && !in128, depth: inText ? +(inText.at / full.length).toFixed(2) : null});
  }
  const n = k => found.filter(x => x[k]).length, conflict = found.filter(x => x.relation !== "supports");
  result.runs.push({name, papers: d.papers.length, passages: P.length, passages_per_claim: each, tokens_in_one_request: d.stats.prompt_tokens, findings: found.length, in_abstract: n("in_abstract"), in_128k: n("in_128k"), in_1m: n("in_1m"), neither_abstract_nor_128k: n("neither"), best_passage_of_paper: n("best_passage_of_paper"),
    against: conflict.length, against_in_128k: conflict.filter(x => x.in_128k).length, list: found});
  console.log(name, JSON.stringify({...result.runs.at(-1), list: undefined}));
}
const i = process.argv.indexOf("--out"); if (i > 0) { fs.mkdirSync(path.dirname(process.argv[i + 1]), {recursive: true}); fs.writeFileSync(process.argv[i + 1], JSON.stringify(result, null, 1)); }
const sum = k => result.runs.reduce((t, r) => t + r[k], 0);
console.log(`All ${sum("findings")} confirmed findings. Quote in the abstract: ${sum("in_abstract")}. In 128k tokens of passages: ${sum("in_128k")}. In 1M tokens of passages: ${sum("in_1m")}. In the best passage of its paper: ${sum("best_passage_of_paper")}. Not in the abstract and not in 128k: ${sum("neither_abstract_nor_128k")}.`);
