// Contra page: input, progress, results. The pipeline is in core.js (window.Contra), the flying pages are in paper.js.
import {Sky, Reader, CALM, isShort} from "./paper.js?v=57";

let pdfjs = null;
async function pdfToText(buf) {
  if (!pdfjs) { pdfjs = await import("./vendor/pdf.min.mjs"); pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href; }
  const doc = await pdfjs.getDocument({data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false}).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(tc.items.map(it => (it.str || "") + (it.hasEOL ? "\n" : "")).join(""));
  }
  await doc.destroy();
  return pages.join("\n");
}

const $ = id => document.getElementById(id), C = window.Contra;
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v; else if (k === "style") e.style.cssText = v; else if (k.startsWith("on")) e[k] = v; else e.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const pct = x => `${Math.round(100 * x)}%`, plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const millions = n => `${(n / 1e6).toFixed(2)}M tokens`, wait = ms => new Promise(r => setTimeout(r, ms));
const view = v => { document.body.dataset.view = v; scrollTo(0, 0); };

let sky; try { sky = new Sky($("sky")); } catch (e) { console.warn("No flying pages:", e.message); sky = {send() {}, set() {}, addPaper() {}, repaint() {}}; }
const reader = new Reader($("reader"));
Promise.all(["400 12px", "600 12px"].map(f => document.fonts.load(`${f} "STIX Two Text"`))).then(() => sky.repaint(), () => {});

// ------------------------------------------------------------------ input: a claim, a file, or both
const text = $("text"), key = $("key"), oakey = $("oakey");
let file = null;   // {name, pdf} or {name, text}
// The browser can block its storage (private window, strict settings). The page then works without "Remember".
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ""; v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { console.warn("No storage:", e.message); } return ""; };
key.value = store("contra_key"); oakey.value = store("contra_oakey"); $("remember").checked = !!key.value;
$("remember").onchange = e => { if (!e.target.checked) { store("contra_key", ""); store("contra_oakey", ""); } };   // forget the keys at once
const fail = m => { $("err").textContent = m || ""; };
const EMPTY = [$("fname").textContent, $("fnote").textContent];
function setFile(f) {
  file = f; $("fname").textContent = f ? f.name : EMPTY[0]; $("sheet").classList.toggle("has", !!f); $("detach").hidden = !f;
  $("fnote").textContent = f ? "Contra will find its claims" : EMPTY[1]; text.placeholder = f ? "add your own claims, if you like" : "or write your claims here";
}
async function pick(f) {
  fail();
  try {
    const buf = await f.arrayBuffer();
    setFile(/\.pdf$/i.test(f.name) || f.type === "application/pdf" ? {name: f.name, pdf: buf} : {name: f.name, text: await C.fileToText(f.name, buf)});
  } catch (e) { setFile(null); fail(e.message); }
}
$("attach").onclick = () => $("file").click();
$("detach").onclick = () => setFile(null);
$("file").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) pick(f); };
addEventListener("dragover", e => { if (document.body.dataset.view === "home") { e.preventDefault(); $("sheet").classList.add("over"); } });
addEventListener("dragleave", e => { if (!e.relatedTarget) $("sheet").classList.remove("over"); });
addEventListener("drop", e => { if (document.body.dataset.view !== "home") return; e.preventDefault(); $("sheet").classList.remove("over"); if (e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]); });
text.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $("form").requestSubmit(); };

function input() {
  const claim = text.value.trim();
  if (!file) return claim ? {text: claim} : null;
  if (file.pdf) return {pdf: file.pdf.slice(0), text: claim || null};
  if (C.looksLikePaper(file.text)) return {paperText: file.text, text: claim || null};
  return {text: [claim, C.cleanTranscript(file.text)].filter(Boolean).join("\n\n")};   // a transcript, a post, notes
}

// ------------------------------------------------------------------ progress
const STEPS = [["claims", "Claims"], ["search", "Search"], ["fetch", "Download"], ["savant", "Read"], ["verify", "Check"]];
const STEP_OF = {read: "claims", scope: "claims"};
let current = null, busy = false;
function stage(name, i) {
  const step = STEP_OF[name] || name, at = STEPS.findIndex(s => s[0] === step);
  if (at < 0) return;
  if (step !== current) { current = step; $("steps").replaceChildren(...STEPS.map(([, l], k) => h("li", {class: k < at ? "done" : k === at ? "on" : ""}, l))); $("sub").textContent = ""; }
  if (i.claims) { claimList = i.claims; if (papersSeen || !isShort(reader.docs[0])) showClaims(claimList); }   // a short claim is already on the page
  const set = (a, b) => { if ($("now").textContent !== a) $("now").textContent = a; if (b != null) $("sub").textContent = b; };
  if (name === "read" || name === "claims") set("Finding the claims");
  if (name === "scope") set(i.kept != null ? `Found ${plural(i.kept, "claim")}` : `Checking ${plural(i.total, "claim")}`);
  if (name === "search") set("Searching for related papers", plural(i.queries, "search").replace("searchs", "searches"));
  if (name === "fetch") set(`Downloading ${i.done} of ${i.total} papers`);
  if (name === "savant") set(`Reading ${i.papers} papers in one request`, `${millions(i.tokens)} · ${fmtTime(i.seconds)}`);
  if (name === "verify") set(`Checking ${i.done} of ${i.total} quotes`, "");
}
const log = m => { $("log").textContent += `${new Date().toLocaleTimeString()}  ${m}\n`; if (/rate limit|retrying|trying again/i.test(m)) $("sub").textContent = m.split(". ").slice(0, 2).join(". "); };
// The claims that Contra searches for, one after another, while the user waits.
let claimTimer = 0, claimList = [];
function showClaims(list) {
  clearInterval(claimTimer); const el = $("claim"); let n = 0;
  const next = () => { el.replaceChildren(h("mark", {}, list[n++ % list.length])); };
  el.replaceChildren(); if (list.length) { next(); if (list.length > 1) claimTimer = setInterval(next, 4200); }
}
let papersSeen = 0;
function onPaper(p) {
  sky.addPaper(p); if (current === "fetch") $("sub").textContent = p.title;
  if (!papersSeen++) { reader.show([{...p, kind: 0}]); if (!$("claim").firstChild) showClaims(claimList); } else if (papersSeen < 60) reader.add({...p, kind: 0});
}
async function leave(sheetText, title) {      // the sheet flies into the background, then the reader starts
  busy = true; showClaims([]); claimList = []; papersSeen = 0; current = null; $("log").textContent = ""; $("now").textContent = ""; $("sub").textContent = "";
  sky.send($("sheet").getBoundingClientRect(), sheetText); $("home").classList.add("leaving");
  await wait(CALM ? 0 : 750);
  view("work"); $("home").classList.remove("leaving");
  reader.start(title ? {title, text: "", kind: 0} : {title: "", text: sheetText, kind: 3});
}
// The last result stays in this browser tab, so a reload does not lose a paid run. It goes away with the tab.
const keepTab = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { console.warn("Not kept:", e.message); } };
function home(message) { busy = false; keepTab("contra_last"); keepTab("contra_run"); showClaims([]); reader.stop(); sky.set("idle"); view("home"); fail(message); }
function finish(data, saved) { busy = false; keepTab("contra_run"); if (!saved) keepTab("contra_last", JSON.stringify(data)); showClaims([]); reader.stop(); sky.set("done"); render(data, saved); view("results"); }

$("form").onsubmit = async e => {
  e.preventDefault(); if (busy) return; fail();
  const inp = input();
  if (!inp) { text.focus(); return fail("Add a file or write a claim."); }
  if (inp.text && C.tooShort(inp.text)) { text.focus(); return fail("Write at least one full sentence."); }
  if (!key.value.trim()) { key.focus(); return fail("Add your SubQ API key."); }
  if (!/^[\x21-\x7e]+$/.test(key.value.trim())) { key.focus(); return fail("This is not a SubQ API key. Copy the key again."); }
  const keep = $("remember").checked;
  for (const [n, el] of [["contra_key", key], ["contra_oakey", oakey]]) store(n, keep ? el.value.trim() : "");
  $("skip").hidden = true; $("logbox").hidden = false;
  keepTab("contra_last"); keepTab("contra_run", JSON.stringify({text: text.value, file: file ? file.name : null}));
  let own = !!inp.pdf;   // the first PDF that the pipeline opens is the user's: the reader shows its text
  const toText = async buf => { const mine = own; own = false; const t = await pdfToText(buf); if (mine) reader.show([{title: "", text: t.slice(0, 9000), kind: 3}]); return t; };
  await leave([text.value.trim(), file && (file.text || file.name)].filter(Boolean).join("\n\n").slice(0, 3000), file ? file.name.replace(/\.\w+$/, "") : "");
  try {
    finish(await C.run({...inp, key: key.value.trim(), oaKey: oakey.value.trim(), n: "auto", pdfToText: toText, log, stage, onPaper}), false);
  } catch (err) { console.error(err); home(err.message); }
};
addEventListener("beforeunload", e => { if (busy && $("skip").hidden) { e.preventDefault(); e.returnValue = true; } });
$("again").onclick = () => { text.value = ""; setFile(null); home(); };
$("brand").onclick = e => { e.preventDefault(); if (!busy) home(); };

// A saved run: the same steps in a few seconds, with the numbers of the real run. No API call.
document.querySelectorAll(".ex").forEach(b => b.onclick = async () => {
  if (busy) return; fail(); busy = true;
  let d; try { const r = await fetch(b.dataset.src + "?v=57"); if (!r.ok) throw 0; d = await r.json(); } catch (e) { busy = false; return fail("The example did not load."); }
  let skip = false; const pause = async ms => { for (let t = 0; t < ms && !skip; t += 50) await wait(50); };
  $("skip").hidden = false; $("skip").onclick = () => { skip = true; }; $("logbox").hidden = true;
  await leave(d.target.text || d.claims.map(c => c.quote).join(" "), d.target.text ? "" : d.target.title);
  const st = d.stats, N = d.papers.length;
  stage("claims", {}); await pause(1600); stage("scope", {total: d.claims.length, kept: d.claims.length, claims: d.claims.map(c => c.claim)}); await pause(1700);
  stage("search", {queries: Array.isArray(d.queries) ? d.queries.length : d.queries}); await pause(1000);
  for (let i = 1; i <= N && !skip; i++) { stage("fetch", {done: i, total: N}); if (i % 4 === 1) onPaper(d.papers[i - 1]); await wait(2600 / N); }
  const sec = st.savant_seconds || 0; for (let k = 0; k <= 40 && !skip; k++) { stage("savant", {papers: N, tokens: st.prompt_tokens, seconds: sec * k / 40}); await wait(110); }
  const F = d.findings.length; for (let k = 1; k <= F && !skip; k++) { stage("verify", {done: k, total: F}); await wait(90); }
  finish(d, true);
});

// ------------------------------------------------------------------ results
const EVIDENCE = {data: "from data", review: "from a review of studies", argument: "an argument, no new data", warning: "a warning, not shown"};
// Snap gave less than 60% to its answer: the page says "may", and the percentage is under "Why".
const MAY = {contradicts: "May contradict", qualifies: "May limit", supports: "May support"};
const REL = {contradicts: ["Contradicts", "contradict", "contradicts"], qualifies: ["Limits", "limit it", "limits it"], supports: ["Supports", "support", "supports"]};
const SKIP = {own_result: "only about the author's own system", detail: "a design detail", cited: "cited from other work", limit: "not among the 20 most important"};
const REASON = {not_on_arxiv: "not on arXiv", wrong_id: "wrong arXiv ID", no_text: "no text", not_found: "check that it exists", not_looked_up: "not checked"};
const conf = f => f.snap_conf ?? ((f.snap || {}).probs || {})[f.final] ?? 0;
const isUnsure = f => f.final !== "rejected" && (f.unsure ?? conf(f) < 0.6);
const normT = t => (t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ext = (href, t) => /^https?:\/\//i.test(href) ? h("a", {href, target: "_blank", rel: "noopener noreferrer"}, t) : h("span", {}, t);
const abs = id => `https://arxiv.org/abs/${id}`;
function unreadKnown(d) {
  if (d.known_unread) return d.known_unread;
  const ids = new Set(d.papers.map(p => p.arxiv)), titles = new Set(d.papers.map(p => normT(p.title)));
  return (d.known || []).filter(k => k.title && !ids.has(k.arxiv) && !titles.has(normT(k.title)));
}
function checkText(f) {
  const ok = x => ["exact", "near"].includes(x), s = f.snap;
  if (!f.quotes_ok) return !ok(f.oq) ? "The quote was not found in the other paper." : "The quote was not found in your text.";
  if (!s) return "Both quotes are in the texts, but Snap did not answer. Not checked.";
  if (!f.confirmed) return s.source === "target" ? "The other quote only repeats the claim." : s.source === "rejected" ? "The other paper argues against the quoted view." : `Snap disagrees: ${s.relation}, ${pct(s.probs[s.relation] || 0)}.`;
  return `${f.oq === "exact" && f.tq === "exact" ? "Both quotes match word for word" : "Both quotes are in the texts"}. Snap: ${s.relation}, ${pct(s.probs[s.relation] || 0)}.`;
}
function finding(f, i, whose) {
  const rel = f.final === "rejected" ? "rejected" : f.final, un = isUnsure(f), href = f.arxiv ? abs(f.arxiv) : f.other_doi;
  const note = [EVIDENCE[f.evidence_final], f.abstract_only ? "abstract only" : null].filter(Boolean).join(", ");
  return h("article", {class: `find ${rel}${un ? " unsure" : ""}`, id: `f${i}`, "data-k": un ? "unsure" : rel},
    h("p", {class: "rel"}, h("b", {}, rel === "rejected" ? "Not counted" : un ? MAY[rel] : REL[rel][0]), note ? ` · ${note}` : ""),
    h("blockquote", {}, h("mark", {}, f.other_quote)),
    h("p", {class: "src"}, href ? ext(href, f.other_title || f.arxiv) : f.other_title, h("span", {}, f.other_year ? ` ${f.other_year}` : "")),
    h("details", {open: rel === "rejected"}, h("summary", {}, "Why"),
      f.why ? h("p", {}, f.why) : null,
      f.target_quote ? h("p", {}, whose(f), h("q", {}, f.target_quote)) : null,
      f.cited ? h("p", {class: "fine"}, `This paper reports the result from earlier work${f.cited_from ? `: ${f.cited_from}` : ""}.`) : null,
      h("p", {class: "fine"}, checkText(f))));
}
function render(d, saved) {
  const from = new Map(d.claims.map(c => [c.id, c.from || (d.mode === "text" ? "text" : "paper")]));
  const whose = f => `${saved ? "The" : "Your"} ${from.get(f.claim_id) || (d.mode === "text" ? "text" : "paper")}: `;
  const st = d.stats || {}, F = d.findings.map((f, i) => ({f, i}));
  const EVR = {data: 0, review: 1, argument: 2, warning: 3}, RR = {contradicts: 0, qualifies: 1, supports: 2};
  const shown = F.filter(x => x.f.final !== "rejected").sort((a, b) => isUnsure(a.f) - isUnsure(b.f) || RR[a.f.final] - RR[b.f.final] || (EVR[a.f.evidence_final] ?? 4) - (EVR[b.f.evidence_final] ?? 4) || conf(b.f) - conf(a.f));
  const rejected = F.filter(x => x.f.final === "rejected"), unread = unreadKnown(d), skipped = d.claims_skipped || [];
  const claims = [...d.claims]; for (const {f} of shown) if (!claims.some(c => c.id === f.claim_id)) claims.push({id: f.claim_id, claim: f.claim_text});
  const groups = claims.map(c => ({c, fs: shown.filter(x => x.f.claim_id === c.id)})), empty = groups.filter(g => !g.fs.length);
  const total = st.times ? Math.max(...Object.values(st.times)) : null, byPaper = new Map();
  for (const x of shown) { const k = x.f.arxiv; if (!byPaper.has(k)) byPaper.set(k, x); }
  const go = i => { filter(null); const e = $("f" + i); e.scrollIntoView({behavior: CALM ? "auto" : "smooth", block: "center"}); };
  const count = k => shown.filter(x => (isUnsure(x.f) ? "unsure" : x.f.final) === k).length;
  const buttons = [["contradicts", ...REL.contradicts.slice(1)], ["qualifies", ...REL.qualifies.slice(1)], ["supports", ...REL.supports.slice(1)], ["unsure", "worth a look", "worth a look"]].filter(([k]) => count(k) || k === "contradicts")
    .map(([k, many, one]) => h("button", {class: k === "unsure" ? "unsure-c" : k, "data-k": k, "aria-pressed": "false", onclick: e => filter(e.currentTarget.getAttribute("aria-pressed") === "true" ? null : k)}, h("b", {}, count(k)), count(k) === 1 ? one : many));
  function filter(k) {
    buttons.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.k === k))); root.classList.toggle("filtered", !!k);
    root.querySelectorAll(".claim .find").forEach(e => { e.hidden = !!k && e.dataset.k !== k; });
  }
  const root = $("results"), calm = t => t && t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t || "", // A short text is its own heading. An article or a transcript gets its title.
    asked = d.target.text && (d.target.text.length <= 400 || !d.target.title) ? d.target.text : calm(d.target.title);
  const blob = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], {type: "application/json"}));
  const fold = (label, ...kids) => h("details", {}, h("summary", {}, label), kids);
  root.classList.remove("filtered");
  root.replaceChildren(...[
    h("p", {class: `asked${asked.length > 260 ? " long" : ""}`}, asked),
    h("p", {class: "run"}, [saved ? "Saved run" : null, d.mode === "both" ? calm(d.target.title) : null, plural(d.claims.length, "claim"), `${st.papers} papers read in one request`, millions(st.prompt_tokens || 0), total ? fmtTime(total) : null, `$${(st.cost || 0).toFixed(2)}`].filter(Boolean).join(" · "), d.target.url ? [" · ", ext(d.target.url, "Source")] : null),
    h("div", {class: "strip"}, d.papers.map((p, n) => { const x = byPaper.get(p.arxiv);
      return x ? h("button", {class: isUnsure(x.f) ? "unsure-c" : x.f.final, style: `--i:${n}`, title: p.title, "aria-label": `${isUnsure(x.f) ? MAY[x.f.final] : REL[x.f.final][0]}: ${p.title}`, onclick: () => go(x.i)}) : h("i", {style: `--i:${n}`, title: p.title}); })),
    st.unchecked ? h("p", {class: "run"}, `Snap did not answer for ${plural(st.unchecked, "finding")}. See “Not counted” at the end.`) : null,
    h("div", {class: "counts"}, buttons),
    groups.filter(g => g.fs.length).map(({c, fs}) => { const n = d.papers.filter(p => (p.claims || []).includes(c.id)).length;
      return h("section", {class: "claim"}, h("h2", {}, c.claim, n ? h("small", {}, `${n} papers searched`) : null), h("div", {}, fs.map(x => finding(x.f, x.i, whose)))); }),
    empty.length ? h("section", {class: "quiet"}, h("h2", {}, "Nothing found for"), h("ul", {}, empty.map(g => h("li", {}, g.c.claim)))) : null,
    h("section", {class: "more"},
      unread.length ? fold(`Also look up (${unread.length})`, h("ul", {}, unread.map(k => { const l = k.lookup || {};
        return h("li", {}, ext(l.doi || l.oa_url || (k.arxiv ? abs(k.arxiv) : `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${k.title}"`)}`), l.title || k.title), h("span", {}, ` ${l.year || k.year || ""} · ${l.exists ? "exists, " : ""}${REASON[k.reason] || "not read"}`), k.note ? h("div", {class: "fine"}, `Savant, not checked: ${k.note}`) : null); }))) : null,
      rejected.length ? fold(`Not counted (${rejected.length})`, rejected.map(x => finding(x.f, x.i, whose))) : null,
      skipped.length ? fold(`Claims not searched (${skipped.length})`, h("ul", {}, skipped.map(c => h("li", {}, c.claim, h("span", {}, ` · ${SKIP[c.reason] || c.reason}`))))) : null,
      fold(`All papers (${d.papers.length})`, h("ol", {}, d.papers.map(p => h("li", {}, ext(abs(p.arxiv), p.title), h("span", {}, ` ${p.year || ""}`))))),
      h("p", {class: "fine"}, "A contradiction is not proof. Another run can find other papers. ", h("a", {href: blob, download: "contra-result.json"}, "Download")))
  ].flat(Infinity).filter(Boolean));
  const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("seen"); seen.unobserve(e.target); } }), {threshold: .4});
  root.querySelectorAll(".find").forEach(e => seen.observe(e));
}

// ------------------------------------------------------------------ after a reload: the last result, or a note that the search stopped
try {
  const last = sessionStorage.getItem("contra_last"), run = JSON.parse(sessionStorage.getItem("contra_run") || "null");
  if (last) finish(JSON.parse(last), false);
  else if (run) { home(`The page was reloaded, so the search stopped. ${run.file ? `Add “${run.file}” again and start` : "Start"} a new search.`); text.value = run.text; }
} catch (e) { home(); }
