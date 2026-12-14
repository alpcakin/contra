// Contra core: paper -> claims -> related papers -> one Savant request -> quote check -> Snap check.
// Runs in the browser and in Node (tools/run_node.js). No server: all calls go from the client.
(function (G) {
  "use strict";
  const SUBQ = "https://api.subq.ai/v1";
  const SAVANT = "subq-savant-1.4", SNAP = "subq-snap-latest";
  // Output limit for every Savant request. It is only a ceiling: SubQ charges the tokens used, and a
  // high ceiling does not make Savant think longer. A low one cut answers off (160 papers, 16k).
  const MAX_OUT = 100000;
  const PRICE = {in: 0.10, cached: 0.01, out: 0.50, snap: 0.04};   // USD per 1M tokens (list price)
  const OPENALEX = "https://api.openalex.org/works";
  const ARXIV_SOURCE = "S4306400194";                                  // OpenAlex source id of arXiv
  const S2 = "https://api.semanticscholar.org/graph/v1/paper/search";

  // ------------------------------------------------------------------ prompts
  const KNOWN_TASK = `Also give "known": up to 8 research papers that you know (from memory) and that dispute, refute or seriously qualify any of these claims. For each give title, year, arXiv ID ("" if you do not know it), claim_id (the claim it disputes) and note (what the paper found against the claim, under 20 words). List only papers you are sure exist. If you know none, give [].`;

  const CLAIMS_TASK = `Read the PAPER above. List every claim OF THIS PAPER that other research could test, confirm or dispute, from the most important to the least important: its findings, explanations or guarantees. Do not stop early.
List only the paper's OWN claims: what its authors found, showed, propose or argue. Do not list results that the paper cites from other work (background, related work), even when the paper repeats them. If the authors explain WHY their method works, that explanation is a claim.
State each claim as the paper states it. Do not make it more general and do not add your own conclusions. A later check removes the claims that only describe the authors' own system.

For each claim give:
- id: C1, C2, ...
- claim: one plain sentence.
- quote: one exact sentence from the paper that states the claim. Copy it character by character. Max 40 words.
- queries: 2 short search queries (3 to 7 words) that would find other papers which test, extend or dispute this claim. Use words those papers would use in their titles or abstracts.

Also give "title": the paper's title.
${KNOWN_TASK}
Return JSON only: {"title": "...", "claims": [{"id": "C1", "claim": "...", "quote": "...", "queries": ["...", "..."]}], "known": [{"title": "...", "year": 2018, "arxiv": "1805.11604", "claim_id": "C1", "note": "..."}]}`;

  const TEXT_CLAIMS_TASK = `A user gave the TEXT above. It can be one claim, a social media post, a blog post, an article, or the transcript of a video or a podcast.
List EVERY claim in it that research papers could support or contradict, from the most important to the least important. Skip opinions, jokes and claims about the author. If the TEXT is one claim, list only that claim.
State each claim as the TEXT states it. Do not make it more general and do not add your own conclusions.

For each claim give:
- id: C1, C2, ...
- claim: one plain, precise sentence.
- quote: the exact words in the TEXT that state the claim. Copy them character by character.
- reading: if a word in the claim can mean different things (for example "diversity"), one sentence that says which meaning you used and why. Choose the meaning the author most likely had in mind. Else "".
- queries: short search queries (3 to 7 words) that would find research papers which test or dispute this claim. Use words those papers would use in their titles or abstracts. Give 4 queries per claim if there are 1 or 2 claims, else 2.

Also give "title": a short title for the TEXT (at most 8 words).
${KNOWN_TASK}
If the TEXT has no claim that research can check, give "claims": [].
Return JSON only: {"title": "...", "claims": [{"id": "C1", "claim": "...", "quote": "...", "reading": "...", "queries": ["...", "..."]}], "known": [{"title": "...", "year": 2018, "arxiv": "1805.11604", "claim_id": "C1", "note": "..."}]}`;

  const FIND_TASK = (n, mode) => (mode === "text"
    ? `You got one TARGET text from a user and ${n} OTHER papers (P1 to P${n}), all as full text. The claims in the TARGET are listed above.`
    : mode === "both" ? `You got a TARGET (a text from a user, then the user's paper) and ${n} OTHER papers (P1 to P${n}), all as full text. The claims in the TARGET are listed above.`
    : `You got one TARGET paper and ${n} OTHER papers (P1 to P${n}), all as full text. The TARGET's main claims are listed above.`) + `

Task: find the OTHER papers that contradict a TARGET claim, and the strongest ones that support it.
- contradicts: the other paper gives evidence or a direct argument that the claim is false in general, or that the TARGET's explanation is wrong.
- qualifies: the other paper shows that the claim fails only in some settings, designs or groups; or it only warns that the claim MAY be false (a risk: "if ..., we risk ...", "could lead to"). A general limitation of the method (for example, it works less well with small batches) is NOT a qualification unless it directly breaks the claim.

Read every OTHER paper. Give every contradiction. Give at most 5 qualifications in total, the strongest ones.
- supports: for each claim, also give at most 2 OTHER papers whose OWN results confirm the claim most directly. Skip a claim if no paper really confirms it.
You may add TARGET claims that are not in the list (ids N1, N2, ...) when an OTHER paper disputes them. Then give the new claim in "claim".

Quote rules:
- Copy quotes character by character from the paper text. Do not paraphrase or join two places. 10 to 50 words.
- target_quote comes from the TARGET text itself (you may use the TARGET text given under the claim), never from the claims list. other_quote comes from the OTHER paper you name, and states that paper's OWN result or position (not its summary of the TARGET).
- If the TARGET is a short text from a user, target_quote can be shorter than 10 words: copy the exact words that state the claim.
- Do not quote reference lists, tables or equations.

"cited_from": if other_quote reports a result of an earlier work that the OTHER paper cites (not the TARGET), that work as "Author (year)". Else "".
"why": one sentence that links the two quotes: what the claim says, and what this paper found or argues for or against it. Example: "The claim says AI adds diversity; this experiment found AI-assisted stories were more similar to each other." Under 35 words.
"evidence": the kind of support in other_quote:
- data: the other paper's own experiment, measurement, data analysis or proof.
- review: a summary of many other studies.
- argument: reasoning or a position, without new data.
- warning: it says a problem may happen, but does not show that it happens.
Order the list from strongest to weakest finding: data first, then review, argument, warning.
Return JSON only:
{"findings": [{"claim_id": "C1", "claim": "(only for new claims)", "paper": "P7", "relation": "contradicts|qualifies|supports", "target_quote": "...", "other_quote": "...", "cited_from": "", "why": "...", "evidence": "data|review|argument|warning", "strength": 3}]}
strength: 3 = direct and strong evidence, 2 = clear but partial, 1 = weak or indirect.`;

  const SNAP_Q = {
    relation: {type: "choice",
      instructions: "How does the OTHER paper's own result relate to the TARGET claim? Judge only from the quotes and contexts.",
      criteria: {
        contradicts: "The OTHER paper gives evidence or a direct argument that the TARGET claim is false in general, or that its explanation is wrong.",
        qualifies: "The OTHER paper shows the TARGET claim fails only in some settings, designs or groups, or it only warns that the claim may be false (a possible risk), but does not reject it in general.",
        supports: "The OTHER paper confirms the TARGET claim with its own evidence.",
        unrelated: "The OTHER paper does not speak to this claim."}},
    evidence: {type: "choice",
      instructions: "What kind of support does other_quote, read with its context, give?",
      criteria: {
        data: "The OTHER paper's own experiment, measurement, data analysis or proof.",
        review: "A summary of many other studies.",
        argument: "Reasoning or a position, without new data.",
        warning: "It says a problem may happen, but does not show that it happens."}},
    source: {type: "choice",
      instructions: "Whose result or position does other_quote state? Read it with its context.",
      criteria: {
        own: "The OTHER paper's own finding, argument or conclusion.",
        cited: "A result of an earlier work, not the TARGET paper, that the OTHER paper reports and accepts. For example a known theorem or a published measurement.",
        target: "It only restates the TARGET paper or its claim.",
        rejected: "A view that the OTHER paper describes and then argues against."}},
  };

  // Snap: can other research test this claim? (the claim is judged as written, never made more general)
  // Upper limits that only protect the system. Savant never sees these numbers, so it does not try to fill them.
  const MAX_CANDIDATES = 40, MAX_CLAIMS = 20;
  // Based on Nosek & Errington 2020 (a study tests a claim if its result can raise or lower confidence in it)
  // and Diao et al. 2026 (words like 'we found' are a frame, separate from how general the claim is). Test: tools/scope_test.mjs
  const SNAP_CLAIM_Q = {scope: {type: "choice",
    instructions: "Could work by other people make this claim more believable or less believable? Such work can be an experiment, a data analysis, an observation or a proof. Judge what the claim is ABOUT, not how it is said. Words such as 'we tried', 'we found' or 'our results show' only say where the claim comes from: ignore them and judge what is left. Use the quote and its context to understand the claim, but do not make the claim more general than it is.",
    criteria: {
      general: "The claim is about something that other people can also study: a type of method, model, material or treatment; a system or dataset that is open to others; people, nature or society; a number or an event in the world; or a mathematical statement. If other people found the opposite, the claim would be less believable. This is also true when the author learned it from their own work or their own failed attempts, and when the claim has limits ('often', 'in small samples'). Examples: 'Batch Normalization lets networks train with much higher learning rates.' 'We tried rule-based parsers for years, and they never worked on informal text.' 'In our tests, asking the model for a confidence score made its answers less accurate.' 'People who sleep less than six hours catch colds more often.' 'The virus has a reproduction number of about 2.5.' 'Every bounded monotone sequence converges.' 'AI will remove most middle-income jobs.'",
      own_result: "The claim is only about one thing that the author has and other people do not have: their own system, product, project, private data or personal experience. If other people found something different, the claim would stay as believable as before, because their result would be about another thing. Examples: 'On two weeks of our support tickets, our classifier reached 0.91 F1.' 'Our spam filter blocked 98% of spam in the March pilot.' 'The new prompt raised our alert precision from 0.25 to 0.64.' 'My headaches stopped after I changed my diet.'",
      detail: "The claim is not a finding. It says what the author chose, built, plans or means: a setting, a step, a part of a design or a definition. Examples: 'We poll the feeds every ten minutes.' 'The model runs at temperature 0 through an API.' 'Articles are stored in a SQL database.' 'By drift we mean a change in the input data over time.'"}}};
  // For a paper, a claim can also be a result the paper only cites from other work. (A user's text may cite studies: those claims stay.)
  const SNAP_CLAIM_Q_PAPER = {scope: Object.assign({}, SNAP_CLAIM_Q.scope, {
    instructions: SNAP_CLAIM_Q.scope.instructions + " One exception: if the paper only repeats a result of OTHER work and does not test or argue for it itself, choose 'cited'.",
    criteria: Object.assign({}, SNAP_CLAIM_Q.scope.criteria, {
    cited: "The claim reports a result of OTHER work that the paper cites (background or related work). It is not a finding or argument of this paper. Examples: 'Vaswani et al. (2017) showed that attention alone is enough for translation.' 'Earlier work found that BERT models are not sensitive to word order [12].' 'As prior studies report, larger models memorize more of their training data.'"})})};

  // Second reading: one reading misses findings, whatever the number of papers. It is sent as the next turn of the same
  // conversation (papers + task, first answer, this text). SubQ then reads the papers from its cache, at 1/10 of the price.
  // Text added to the end of the first message missed the cache most of the time.
  // ------------------------------------------------------------------ text
  const REF = /^\s*(?:#{1,6}\s*)?(references|bibliography|literature cited)\s*$/gim;
  const APP = /^\s*(([Aa]ppendix|[Aa]ppendices|APPENDIX|[Ss]upplementary [Mm]aterial)\b.*|[A-Z](\.\d+)?\.?\s+[A-Z][A-Za-z\-]+(\s+[A-Za-z\-]+){1,7})\s*$/m;

  function stripReferences(t) {
    let m, last = null;
    REF.lastIndex = 0;
    while ((m = REF.exec(t))) last = {start: m.index, end: m.index + m[0].length};
    if (!last) return t;
    const tail = t.slice(last.end), a = tail.match(APP);
    return t.slice(0, last.start) + (a ? "\n" + tail.slice(a.index) : "");
  }
  // Drop HTML comments (notes for the author, not part of the text).
  const cleanComments = t => (t || "").replace(/<!--[\s\S]*?-->/g, "").replace(/[ \t]+\n/g, "\n");
  // Markdown file: keep the words, drop the rest. A link address in the middle of a sentence breaks the word-for-word
  // quote check, and one image inside the file can be longer than the text. Bold, lists, tables and formulas stay.
  const MD_ENT = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”"};
  function markdownToText(t) {
    t = cleanComments(t.replace(/^﻿/, "").replace(/\r\n?/g, "\n")).replace(/data:[\w.+\/-]+;base64,[A-Za-z0-9+\/=]+/g, "");
    const head = t.match(/^---\n([\s\S]*?)\n(?:---|\.\.\.)(?:\n|$)/);   // settings at the top of the file: keep only the title
    if (head && head[1].split("\n").every(l => /^(?:[\w-]+:|\s|-|#|$)/.test(l))) {
      const title = ((head[1].match(/^title:[ \t]*(.+)$/m) || [])[1] || "").replace(/^(["'])(.*)\1$/, "$2"), body = t.slice(head[0].length);
      t = title && !body.includes(title) ? `# ${title}\n\n${body}` : body;
    }
    const ids = new Set(), word = (all, i) => i > 0 && /[\w\\]/.test(all[i - 1]);   // E[X](t) in a formula is not a link
    const label = x => /^[\d,\s–-]+$/.test(x) ? `[${x}]` : x;                       // [12](#ref-12) stays [12]
    t = t.replace(/^ {0,3}\[([^\]^\n][^\]\n]*)\]:[ \t]*(?:<[^>\n]*>|(?:https?:|mailto:|www\.|[#\/.])\S*)[^\n]*$/gm, (_, id) => { ids.add(id.toLowerCase()); return ""; });
    for (const bang of ["!", ""]) {                                                  // images first: an image can be inside a link
      t = t.replace(new RegExp(`${bang}\\[([^\\[\\]]*)\\]\\([ \\t]*(?:<[^>\\n]*>|(?:[^()\\s]|\\([^()\\s]*\\))*)(?:\\s+(?:"[^"\\n]*"|'[^'\\n]*'))?[ \\t]*\\)`, "g"),
          (m, x, i, all) => !bang && word(all, i) ? m : label(x))
        .replace(new RegExp(`${bang}\\[([^\\[\\]]*)\\]\\[([^\\[\\]]*)\\]`, "g"), (m, x, id) => ids.has((id || x).toLowerCase()) ? label(x) : m);
    }
    return t.replace(/!?\[\[([^\[\]|\n]*\|)?([^\[\]\n]*)\]\]/g, (m, _, x) => m[0] === "!" ? "" : x)     // [[Page|words]] in note apps
      .replace(/\[\^[^\]\s]+\](?!:)/g, "")                                           // footnote numbers in the text
      .replace(/<sup>/gi, "^").replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(?:a|abbr|b|blockquote|center|code|details|div|em|figcaption|figure|font|h[1-6]|hr|i|img|kbd|li|mark|ol|p|picture|s|small|source|span|strong|sub|summary|sup|table|tbody|td|th|thead|tr|u|ul)(?:\s[^<>]*=[^<>]*)?\s?\/?>/gi, "")
      .replace(/&(?:#x([0-9a-f]{1,5})|#(\d{1,6})|(\w+));/gi, (m, x, d, n) => n ? (Object.hasOwn(MD_ENT, n.toLowerCase()) ? MD_ENT[n.toLowerCase()] : m) : String.fromCodePoint(x ? parseInt(x, 16) : +d))
      .replace(/^(?:#{1,6}[ \t]*)?(?:\*\*|__)?(?:\d+\.?[ \t]+)?(?:\*\*|__)?(references|bibliography|literature cited)[ \t]*:?(?:\*\*|__)?[ \t]*#*$/gim, "## $1")
      .replace(/\n{3,}/g, "\n\n").trim();
  }
  // Video and podcast transcripts (copied from YouTube, .srt, .vtt): remove the timestamps. A timestamp in the middle of a
  // sentence breaks the word-for-word quote check. Other text stays as it is.
  const TS = "(?:\\d{1,2}:)?\\d{1,2}:\\d{2}(?:[.,]\\d{1,3})?";
  const TS_START = new RegExp(`^\\s*[\\[(]?${TS}[\\])]?(?=\\s|$)`), TS_CUE = new RegExp(`^\\s*${TS}\\s*-->\\s*${TS}`);
  function cleanTranscript(t) {
    const lines = (t || "").replace(/^\uFEFF/, "").split(/\r?\n/), full = lines.filter(l => l.trim());
    const timed = full.filter(l => TS_START.test(l)).length;
    if (timed < 4 || timed < full.length * 0.2) return t;
    const out = [];
    lines.forEach((l, i) => {
      if (TS_CUE.test(l) || /^(WEBVTT|Kind:|Language:)/.test(l)) return;
      if (/^\s*\d+\s*$/.test(l) && TS_CUE.test(lines[i + 1] || "")) return;   // cue number in .srt
      l = l.replace(TS_START, "").replace(/<[^>]*>/g, "").replace(/\[(music|laughter|applause)\]/gi, "").trim();
      if (l && l !== out[out.length - 1]) out.push(l);   // automatic .vtt files repeat each line
    });
    return out.join("\n");
  }
  // Word file (.docx): a zip with word/document.xml inside. The browser can unzip it, so no library is necessary.
  async function docxToText(buf) {
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength), bad = () => new Fatal("Could not read this Word file. Save it as .docx or PDF and try again.");
    let e = b.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw bad();
    let xml = null;
    for (let i = 0, p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); i < n; i++) {
      if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw bad();
      const size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
      if (new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen)) === "word/document.xml") {
        const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = b.slice(from, from + size);
        xml = v.getUint16(p + 10, true) === 0 ? new TextDecoder().decode(data)
          : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
        break;
      }
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    if (!xml) throw bad();
    const ENT = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'"};
    return xml.replace(/<mc:Fallback[\s>][\s\S]*?<\/mc:Fallback>/g, "")        // second copy of text boxes
      .replace(/<w:p(?: [^>]*)?\/>/g, "\n").replace(/<\/w:p>/g, "\n").replace(/<w:(?:br|cr)(?: [^>]*)?\/>/g, "\n").replace(/<w:tab(?: [^>]*)?\/>/g, "\t")
      .replace(/<w:(delText|instrText)(?: [^>]*)?>[\s\S]*?<\/w:\1>/g, "")      // deleted text and field codes
      .replace(/<[^>]+>/g, "")
      .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, x, d, n) => n ? ENT[n.toLowerCase()] : String.fromCodePoint(x ? parseInt(x, 16) : +d))
      .replace(/\n{3,}/g, "\n\n").trim();
  }
  const looksLikePaper = t => t.length >= 3000 && [/\babstract\b/i, /\bintroduction\b/i, /\b(references|bibliography|works cited)\b/i,
    /\b(conclusions?|discussion)\b/i, /\b(methods?|methodology|related work)\b/i].filter(r => r.test(t)).length >= 3;
  // Any text file to plain text. PDF files go through opts.pdfToText.
  async function fileToText(name, buf) {
    if (/\.docx$/i.test(name)) return docxToText(buf);
    if (/\.(doc|rtf|odt|pages)$/i.test(name)) throw new Fatal("Contra cannot read this file type. Save it as .docx, .txt or PDF.");
    const b = new Uint8Array(buf);
    if (!b.length) throw new Fatal("This file is empty.");
    if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder("utf-16be").decode(b);
    if (b.subarray(0, 8000).includes(0)) throw new Fatal("Contra cannot read this file type. Use PDF, .docx or a text file.");   // a picture, a zip: never send it to SubQ
    let t;
    try { t = new TextDecoder("utf-8", {fatal: true}).decode(b); } catch (e) { t = new TextDecoder("windows-1252").decode(b); }
    return /\.(md|markdown)$/i.test(name) ? markdownToText(t) : t;
  }
  // Chinese and Japanese text has no spaces between the words.
  const tooShort = t => t.trim().split(/\s+/).length < 4 && !/[\u3040-\u30ff\u3400-\u9fff]{6}/.test(t);
  function cleanText(t, maxChars = 160000) {
    t = t.replace(/(\w)-\n(\w)/g, "$1$2").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
    return stripReferences(t).slice(0, maxChars);
  }
  function norm(s) {
    return String(s ?? "").normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  // For the user's own text: the letters of all alphabets.
  const letters = s => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  // Compare letters and digits only, without spaces. A PDF splits words at the end of a line: "pre-" + "training" becomes
  // "pretraining" in our text, but Savant correctly copies "pre-training".
  const squash = s => s.replace(/ /g, "");
  let squashed = {from: null, to: ""};   // the last text, because many quotes are checked against the same text
  function quoteStatus(quote, textN) {
    const w = norm(quote).split(" ");
    if (w.length < 5) return "short";
    if (squashed.from !== textN) squashed = {from: textN, to: squash(textN)};
    const text = squashed.to;
    if (text.includes(w.join(""))) return "exact";
    let hit = 0;
    for (let i = 0; i + 5 <= w.length; i++) if (text.includes(w.slice(i, i + 5).join(""))) hit++;
    return hit / (w.length - 4) >= 0.8 ? "near" : "missing";
  }
  function context(quote, text, width = 1500) {
    const w = norm(quote).split(" ").slice(0, 8).filter(Boolean);
    if (!w.length) return "";
    const re = new RegExp(w.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\W*"), "i");
    const m = text.match(re);
    return m ? text.slice(Math.max(0, m.index - width), m.index + m[0].length + width) : "";
  }

  // ------------------------------------------------------------------ JSON from a model answer
  function parseJSON(t) {
    t = (t || "").trim();
    const f = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (f) t = f[1];
    const s = Math.min(...[t.indexOf("{"), t.indexOf("[")].filter(i => i >= 0));
    const e = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
    if (!isFinite(s) || e < s) throw new Error("SubQ's answer could not be read. Try again.");
    try { return JSON.parse(t.slice(s, e + 1)); }
    catch (err) {
      const items = completeObjects(t, "findings");
      if (items) return {findings: items, partial: true};
      const claims = completeObjects(t, "claims");
      if (claims) return {title: (t.match(/"title"\s*:\s*"([^"\\]*)"/) || [])[1], claims, known: completeObjects(t, "known") || [], partial: true};
      throw new Error("SubQ's answer could not be read. Try again.");
    }
  }
  const listOf = x => (Array.isArray(x) ? x : []).filter(y => y && typeof y === "object");
  const findingsOf = j => listOf(Array.isArray(j) ? j : j.findings);
  // For an answer that was cut off: every complete {...} object inside the array "key".
  function completeObjects(t, key) {
    const k = t.indexOf(`"${key}"`);
    if (k < 0) return null;
    const a = t.indexOf("[", k);
    if (a < 0) return null;
    const out = [];
    let depth = 0, start = -1, inStr = false, esc = false;
    for (let i = a + 1; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") { if (depth++ === 0) start = i; }
      else if (c === "}" && depth > 0 && --depth === 0) { try { out.push(JSON.parse(t.slice(start, i + 1))); } catch (e) { /* skip a broken item */ } }
      else if (c === "]" && depth === 0) break;
    }
    return out.length ? out : null;
  }

  // ------------------------------------------------------------------ helpers
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function pmap(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({length: Math.min(limit, items.length)}, async () => {
      while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
    }));
    return out;
  }
  function savantCost(u) {
    const pt = u.prompt_tokens || 0, ct = ((u.prompt_tokens_details || {}).cached_tokens) || 0, ot = u.completion_tokens || 0;
    return ((pt - ct) * PRICE.in + ct * PRICE.cached + ot * PRICE.out) / 1e6;
  }
  class Fatal extends Error {}
  const get = (url, seconds = 60) => fetch(url, {signal: AbortSignal.timeout(seconds * 1000)});   // a dead connection must not stop the run for ever
  const within = (p, ms) => { let t; return Promise.race([p, new Promise(r => { t = setTimeout(r, ms, null); })]).finally(() => clearTimeout(t)); };
  const quiet = fn => (...a) => { try { if (fn) fn(...a); } catch (e) { console.warn("Page:", e.message); } };   // an error in the page never stops a paid run

  // ------------------------------------------------------------------ SubQ
  // If SubQ refuses a key, its answer has no CORS header, so the browser only says "Failed to fetch". The list of models is
  // open to everyone: if it loads, the network is fine, and SubQ refused the request.
  let accepted = null;   // the last key that worked
  const REFUSED = "SubQ refused the request. Check your API key and your credit at subq.ai.";
  const subqIsUp = () => get(`${SUBQ}/models`, 15).then(r => r.ok, () => false);
  const hide = (s, key) => String(s).split(key).join("…");   // an error text never shows the key
  const errorText = (s, key) => {   // {"error": {"message": "…"}} -> the message
    try { const j = JSON.parse(s), e = j.error || j.detail || j; s = e.message || s; } catch (e) { /* not JSON */ }
    return hide(s, key).slice(0, 300);
  };
  const SILENCE = 10 * 60000;   // no data for this time: the connection is dead

  async function savant(key, content, {maxTokens, effort, log, tick, tries = 6, cacheKey}) {
    let broken = 0;
    for (let a = 0; a < tries; a++) {
      const stop = new AbortController(); let alarm = 0, started = false;
      const alive = () => { clearTimeout(alarm); alarm = setTimeout(() => stop.abort(new Error("no data for 10 minutes")), SILENCE); };
      alive();
      const t0 = Date.now();
      let wait = 10000 * 2 ** a;
      let timer = tick && setInterval(() => tick((Date.now() - t0) / 1000), 1000);
      try {
        const r = await fetch(`${SUBQ}/chat/completions`, {method: "POST", signal: stop.signal,
          headers: {"Authorization": "Bearer " + key, "Content-Type": "application/json"},
          body: JSON.stringify({model: SAVANT, messages: [{role: "user", content}], max_tokens: maxTokens,
            ...(cacheKey ? {prompt_cache_key: cacheKey} : {}),
            reasoning_effort: effort, stream: true, stream_options: {include_usage: true}})});
        if (r.ok) {
          started = true; accepted = key;
          const rd = r.body.getReader(), dec = new TextDecoder();
          let buf = "", text = "", usage = {}, finish = null, sErr = null;
          for (;;) {
            const {value, done} = await rd.read();
            if (done) break;
            alive();
            buf += dec.decode(value, {stream: true});
            let i;
            while ((i = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
              if (!line.startsWith("data:")) continue;
              const d = line.slice(5).trim();
              if (d === "[DONE]") continue;
              let ev;
              try { ev = JSON.parse(d); } catch (e) { continue; }
              if (ev.error) sErr = ev.error.message || JSON.stringify(ev.error).slice(0, 300);
              if (ev.usage) usage = ev.usage;
              for (const ch of ev.choices || []) {
                if (ch.delta && ch.delta.content) text += ch.delta.content;
                if (ch.finish_reason) finish = ch.finish_reason;
              }
            }
          }
          if (!text) throw new Error(`empty answer after ${Math.round((Date.now() - t0) / 1000)}s` +
            ` (finish: ${finish}, error: ${sErr || "none"}, usage: ${JSON.stringify(usage)})`);
          if (sErr) log("SubQ stopped the answer early: " + hide(sErr, key));
          return {text, usage, finish, seconds: (Date.now() - t0) / 1000};
        }
        const det = errorText(await r.text(), key);
        if (r.status === 401 || r.status === 403) throw new Fatal(`SubQ refused the key (HTTP ${r.status}). Check the key at subq.ai. ${det}`);
        if (r.status < 500 && r.status !== 429) throw new Fatal(`SubQ error HTTP ${r.status}: ${det}`);
        if (r.status === 429) {   // rate limit: wait longer (30 s, 1, 2, 4, 8 min), so a long run is not lost
          const ra = parseFloat(r.headers.get("retry-after"));
          wait = Math.max(ra > 0 ? ra * 1000 : 0, 30000 * 2 ** a);
          log(`SubQ rate limit (HTTP 429). Waiting ${Math.round(wait / 1000)} s, then trying again. ${det.slice(0, 200)}`);
        } else log(`SubQ HTTP ${r.status}, retrying… ${det.slice(0, 200)}`);
      } catch (e) {
        if (e instanceof Fatal) throw e;
        const why = hide(e.message, key);
        // SubQ can charge for an answer that did not arrive. So Contra sends the same request only one more time.
        if (started && ++broken >= 2) throw new Fatal(`The answer from SubQ did not arrive, two times (${why}). Contra stopped, because each try can cost money.`);
        if (!started && accepted !== key && await subqIsUp()) { if (a) throw new Fatal(REFUSED); wait = 2000; }
        log("Savant network error, retrying… " + why);
      } finally { clearTimeout(alarm); if (timer) clearInterval(timer); }
      if (a < tries - 1) await sleep(wait);
    }
    throw new Error(await subqIsUp() ? REFUSED : "SubQ does not answer. Check your connection and try again later.");
  }

  async function snap(key, state, questions, log) {
    for (let a = 0; a < 5; a++) {
      try {
        const r = await fetch(`${SUBQ}/systemone`, {method: "POST", signal: AbortSignal.timeout(120000),
          headers: {"Authorization": "Bearer " + key, "Content-Type": "application/json"},
          body: JSON.stringify({model: SNAP, state, questions})});
        if (r.ok) return await r.json();
        const det = errorText(await r.text(), key);
        if (r.status < 500 && r.status !== 429) throw new Fatal(`Snap error HTTP ${r.status}: ${det}`);
      } catch (e) { if (e instanceof Fatal) throw e; log("Snap network error, retrying…"); }
      if (a < 4) await sleep(3000 * 2 ** a);
    }
    throw new Error("Snap failed after retries");
  }

  // ------------------------------------------------------------------ search and full text
  const plainQuery = q => q.replace(/[*?]/g, " ").replace(/\s+/g, " ").trim();   // OpenAlex refuses a search with * or ? in a word
  async function openAlexSearch(q, oaKey, perPage = 50) {
    const url = `${OPENALEX}?search=${encodeURIComponent(plainQuery(q))}&filter=locations.source.id:${ARXIV_SOURCE}` +
      `&per_page=${perPage}&select=id,display_name,publication_year,ids${oaKey ? "&api_key=" + encodeURIComponent(oaKey) : ""}`;
    for (let a = 0; a < 4; a++) {
      const r = await get(url).catch(() => null);
      if (!r) { await sleep(2000 * 2 ** a); continue; }
      if (r.ok) {
        const d = await r.json();
        return (d.results || []).map(w => {
          const m = ((w.ids || {}).arxiv || "").match(/arxiv\.org\/abs\/(.+?)(v\d+)?$/);
          return m && {arxiv: m[1], title: w.display_name || "", year: w.publication_year};
        }).filter(Boolean);
      }
      if (r.status === 429) {
        const body = await r.text();
        if (/budget|credit|USD|key/i.test(body)) throw new Fatal("OPENALEX_BUDGET");
      } else if (oaKey && (r.status === 401 || r.status === 403)) throw new Fatal("OPENALEX_KEY");
      else if (r.status < 500) break;   // the same search gives the same error
      await sleep(2000 * 2 ** a);
    }
    throw new Error("OpenAlex search failed");
  }
  async function s2Search(q) {
    const url = `${S2}?query=${encodeURIComponent(q)}&limit=100&fields=title,year,externalIds`;
    for (let a = 0; a < 6; a++) {
      const r = await get(url).catch(() => null);   // a busy answer (429) has no CORS header, so the browser throws
      if (r && r.ok) return ((await r.json()).data || []).map(p => (p.externalIds || {}).ArXiv &&
        {arxiv: p.externalIds.ArXiv, title: p.title || "", year: p.year}).filter(Boolean);
      await sleep(2000 * 2 ** a);
    }
    throw new Error("Semantic Scholar search failed");
  }
  async function arxivPdf(id) {
    for (let a = 0; a < 3; a++) {
      const r = await get(`https://arxiv.org/pdf/${id}`, 120).catch(() => null);
      if (!r) { if (a) return null; await sleep(2000); continue; }   // a wrong ID also looks like this: arXiv's 404 has no CORS header
      if (r.ok) return await r.arrayBuffer();
      if (r.status === 404) return null;
      await sleep(2000 * 2 ** a);
    }
    return null;
  }
  // Title words (4+ letters) of a paper Savant named, found on the first page of the downloaded PDF?
  function titleOnPage(title, text) {
    const w = norm(title).split(" ").filter(x => x.length >= 4);
    if (!w.length) return false;
    const head = norm(text.slice(0, 4000));
    return w.filter(x => head.includes(x)).length / w.length >= 0.6;
  }
  function titleSim(a, b) {
    const A = new Set(norm(a).split(" ")), B = new Set(norm(b).split(" "));
    const inter = [...A].filter(x => B.has(x)).length;
    return inter / Math.max(1, Math.max(A.size, B.size));
  }
  // Papers Savant named from memory -> arXiv IDs. IDs it gave are checked later against the PDF's first page.
  function invertAbstract(inv) {
    if (!inv) return null;
    const words = [];
    for (const [w, pos] of Object.entries(inv)) for (const i of pos) words[i] = w;
    return words.filter(Boolean).join(" ") || null;
  }
  async function openAlexLookup(title, oaKey) {
    const url = `${OPENALEX}?search=${encodeURIComponent(plainQuery(title))}&per_page=5` +
      `&select=id,display_name,publication_year,ids,doi,open_access,abstract_inverted_index,primary_location` +
      (oaKey ? "&api_key=" + encodeURIComponent(oaKey) : "");
    const r = await get(url);
    if (!r.ok) throw new Error("OpenAlex " + r.status);
    const hits = ((await r.json()).results || []).filter(w => titleSim(w.display_name || "", title) >= 0.8);
    if (!hits.length) return {exists: false};
    const ax = w => (((w.ids || {}).arxiv || "").match(/arxiv\.org\/abs\/(.+?)(v\d+)?$/) || [])[1] || null;
    const w = hits.find(ax) || hits.find(w => w.abstract_inverted_index) || hits[0];
    return {exists: true, openalex: w.id, title: w.display_name, year: w.publication_year, doi: w.doi || null,
      oa_url: (w.open_access || {}).oa_url || null, venue: ((w.primary_location || {}).source || {}).display_name || null,
      arxiv: ax(w), abstract: invertAbstract(w.abstract_inverted_index)};
  }
  // Papers Savant named from memory. A given arXiv ID is checked later against the PDF's first page.
  // Without an ID, OpenAlex says if the paper exists, and gives its arXiv ID, DOI and abstract.
  async function resolveKnown(known, oaKey, log) {
    const list = (known || []).filter(k => k && k.title).slice(0, 8);
    const looked = await pmap(list, 4, async k => {
      const info = {title: k.title, year: k.year, claim_id: k.claim_id, note: k.note};
      const id = arxivIdFrom(k.arxiv || "");
      if (id) return Object.assign({arxiv: id, source: "savant"}, info);
      let lk = null;
      try { lk = await openAlexLookup(k.title, oaKey); } catch (e) { log(`Could not look up “${k.title}”: ${e.message}`); }
      if (lk && lk.arxiv) return Object.assign({arxiv: lk.arxiv, source: "savant", lookup: lk}, info);
      return Object.assign({arxiv: null, reason: !lk ? "not_looked_up" : lk.exists ? "not_on_arxiv" : "not_found", lookup: lk}, info);
    });
    const out = [], missing = [], seen = new Set();
    for (const x of looked) {
      if (!x.arxiv) missing.push(x);
      else if (!seen.has(x.arxiv)) { seen.add(x.arxiv); out.push(x); }
    }
    return {found: out, missing};
  }

  function arxivIdFrom(s) {
    const m = String(s ?? "").trim().match(/(\d{4}\.\d{4,5})(v\d+)?|([a-z\-]+(\.[A-Z]{2})?\/\d{7})/i);
    return m ? (m[1] || m[3]) : null;
  }

  // ------------------------------------------------------------------ pipeline
  // opts: {arxiv | pdf(ArrayBuffer) | text, key, oaKey, n, effort, pdfToText(buf)->string, log, stage(name, info)}
  async function run(opts) {
    const log = quiet(opts.log), stage = quiet(opts.stage), onPaper = quiet(opts.onPaper);
    const nOpt = opts.n || "auto", effort = opts.effort || "medium", key = opts.key;
    const T = {}, t0 = Date.now(), lap = k => { T[k] = (Date.now() - t0) / 1000; };
    const toText = async (buf, max) => cleanText(await opts.pdfToText(buf), max), OWN = 400000;   // OWN: limit for the user's own text, in characters
    // "both": the user gives a paper and also writes a claim. The user's claims come first.
    const hasText = !!(opts.text && opts.text.trim()), hasPaper = !!(opts.arxiv || opts.pdf || opts.paperText);
    const mode = hasText ? (hasPaper ? "both" : "text") : "paper";

    // 1. target: a paper (arXiv or PDF) or a text from the user
    stage("read", {});
    const targetId = mode !== "text" && opts.arxiv ? arxivIdFrom(opts.arxiv) : null;
    let targetText, userText = "";
    if (hasText) {
      targetText = userText = cleanTranscript(opts.text).trim().slice(0, OWN);
      if (tooShort(userText)) throw new Fatal("Write at least one full sentence.");
    }
    const sources = hasText ? [{kind: "text", body: userText}] : [];
    if (mode !== "text") {
      let buf = opts.pdf;
      if (opts.paperText) targetText = cleanText(cleanComments(opts.paperText), OWN);
      else if (!buf) {
        if (!targetId) throw new Fatal("Give an arXiv ID, a PDF or a text.");
        buf = await arxivPdf(targetId);
        if (!buf) throw new Fatal(`Could not download arXiv ${targetId}.`);
      }
      if (!opts.paperText) targetText = await toText(buf, OWN);
      if (targetText.length < 3000) throw new Fatal(opts.paperText ? "The file is too short for a paper. Use the text mode." : "Could not read text from this PDF (is it a scan?).");
      sources.push({kind: "paper", body: targetText});
      if (targetText.length >= OWN) log("Your paper is very long. Contra reads only the first 400,000 characters.");
      if (hasText) targetText = `${userText}\n\n=== THE USER'S PAPER ===\n${targetText}`;
    }
    if (userText.length >= OWN) log("Your text is very long. Contra reads only the first 400,000 characters.");
    lap("read");

    // 2. claims: found now (Savant, then Snap), or reused from an earlier run (for tests with the same claims and searches)
    const findClaims = async () => {
      // 2. claims (+ papers Savant already knows that dispute them)
      stage("claims", {});
      const parts = await Promise.all(sources.map(async ({kind, body}) => {
        const c = kind === "text"
          ? await savant(key, `=== TEXT ===\n${body}\n\n=== TASK ===\n${TEXT_CLAIMS_TASK}`, {maxTokens: MAX_OUT, effort: "medium", log})
          : await savant(key, `=== PAPER ===\n${body}\n\n=== TASK ===\n${CLAIMS_TASK}`, {maxTokens: MAX_OUT, effort: "medium", log});
        const j = parseJSON(c.text), tag = id => id && sources.length > 1 ? `${kind}-${id}` : id;   // both lists start at C1
        return {kind, title: j.title, usage: c.usage || {},
          claims: listOf(Array.isArray(j) ? j : j.claims).filter(x => x.claim).map(x => Object.assign(x, {id: tag(x.id), from: kind})),
          known: listOf(j.known).filter(k => k.title).map(k => Object.assign(k, {title: String(k.title), claim_id: tag(k.claim_id)}))};
      }));
      const sum = f => parts.reduce((t, p) => t + (f(p.usage) || 0), 0);
      const usage = {prompt_tokens: sum(u => u.prompt_tokens), completion_tokens: sum(u => u.completion_tokens),
        prompt_tokens_details: {cached_tokens: sum(u => (u.prompt_tokens_details || {}).cached_tokens)}};
      const cl = {known: parts.flatMap(p => p.known)};
      const cands = parts.flatMap(p => p.claims).slice(0, MAX_CANDIDATES);   // Savant lists the most important first
      const title = parts[parts.length - 1].title || (mode === "text" ? "Your text" : "");
      if (!cands.length) throw new Fatal("Savant found no claim that research papers can check in this text.");
      lap("claims");

      // 2b. Snap keeps the claims that other studies can test
      stage("scope", {total: cands.length});
      let failed = 0;
      await pmap(cands, 6, async x => {
        try {
          if (failed >= 6) throw new Error("Snap does not answer");
          const res = await snap(key, {source: x.from === "text" ? "a text from a user" : "paper: " + title, claim: x.claim,
            quote: x.quote || "", context: x.quote ? context(x.quote, targetText, 800) : ""}, x.from === "text" ? SNAP_CLAIM_Q : SNAP_CLAIM_Q_PAPER, log);
          const a = res.answers.scope;
          x.scope = a.choice; x.scope_probs = a.probabilities;
        } catch (e) { if (e instanceof Fatal) throw e; failed++; x.scope = "general"; x.scope_error = true; }
      });
      if (failed) log(`Snap did not check ${failed} of ${cands.length} claims. Contra keeps them.`);
      let kept = cands.filter(x => x.scope === "general");
      if (!kept.length) {   // never stop with nothing: keep the two claims that are most likely general
        kept = [...cands].sort((a, b) => ((b.scope_probs || {}).general || 0) - ((a.scope_probs || {}).general || 0)).slice(0, 2);
        kept.forEach(x => x.scope_fallback = true);
        log("Snap found no claim that other studies can test. Contra checks the two most likely claims.");
      }
      if (kept.length > MAX_CLAIMS) log(`Snap kept ${kept.length} claims. Contra checks the ${MAX_CLAIMS} most important ones.`);
      kept = kept.slice(0, MAX_CLAIMS);
      const idMap = new Map();
      kept.forEach((x, i) => { idMap.set(x.id, `C${i + 1}`); x.orig_id = x.id; x.id = `C${i + 1}`; });
      const claims = kept;
      const claimsSkipped = cands.filter(x => !kept.includes(x)).map(x => ({claim: x.claim, quote: x.quote, scope: x.scope,
        scope_probs: x.scope_probs, reason: x.scope === "general" ? "limit" : x.scope}));
      cl.known = (cl.known || []).filter(k => !k.claim_id || idMap.has(k.claim_id))
        .map(k => Object.assign(k, {claim_id: k.claim_id ? idMap.get(k.claim_id) : k.claim_id}));
      stage("scope", {total: cands.length, kept: claims.length, claims: claims.map(c => c.claim)});
      log(`Savant found ${cands.length} candidate claim${cands.length > 1 ? "s" : ""} in “${title}”. Snap kept ${claims.length} that other studies can test. Savant also named ${cl.known.length} papers it knows.`);
      lap("scope");
      return {cl, title, claims, claimsSkipped, claimsUsage: usage};
    };
    const reuseClaims = cf => {
      const claims = cf.claims.map(x => Object.assign({}, x));
      log(`Reusing ${claims.length} claims and their search queries from an earlier run.`);
      return {cl: {known: (cf.known || []).map(k => ({title: k.title, year: k.year, arxiv: k.arxiv, claim_id: k.claim_id, note: k.note}))},
        title: (cf.target && cf.target.title) || cf.title || "", claims, claimsSkipped: cf.claims_skipped || [], claimsUsage: {}};
    };
    const {cl, title, claims, claimsSkipped, claimsUsage} = opts.claimsFrom ? reuseClaims(opts.claimsFrom) : await findClaims();
    if (opts.claimsOnly) return {mode, title, claims, claims_skipped: claimsSkipped, known: cl.known};

    // 3. search + known papers
    const qList = claims.flatMap(x => [].concat(x.queries || []).filter(q => typeof q === "string" && q.trim()).map(q => ({q, cid: x.id})));
    const queries = qList.map(x => x.q);
    stage("search", {queries: queries.length});
    let engine = opts.searchName || "OpenAlex", results;
    let oaKey = opts.oaKey || null;
    const oaSearch = (q, per) => openAlexSearch(q, oaKey, per).catch(e => {
      if (e.message !== "OPENALEX_KEY") throw e;
      if (oaKey) log("OpenAlex refused your OpenAlex key. Contra searches without it.");
      oaKey = null; return openAlexSearch(q, null, per);
    });
    let search = opts.search || oaSearch;
    // One search that fails does not stop the run.
    const missed = (q, e) => { log(`The search “${q}” failed and is left out. ${e.message}`); return []; };
    try {
      results = await pmap(queries, 4, q => search(q).catch(e => { if (e.message === "OPENALEX_BUDGET") throw e; return missed(q, e); }));
    } catch (e) {
      if (e.message !== "OPENALEX_BUDGET") throw e;
      log("OpenAlex daily free budget is used up. Using Semantic Scholar instead (slower). Add a free OpenAlex key to avoid this.");
      engine = "Semantic Scholar";
      results = [];
      let bad = 0;
      for (const q of queries) {
        if (bad < 2) try { results.push(await s2Search(q)); bad = 0; continue; } catch (err) { bad++; missed(q, err); }
        results.push([]);
      }
      if (results.every(r => !r.length)) throw new Fatal("The free OpenAlex budget for today is empty, and Semantic Scholar does not answer. Add a free OpenAlex key, or try again later.");
      search = (q, per) => s2Search(q).then(r => r.slice(0, per || 50));
    }
    if (results.every(r => !r.length)) throw new Fatal("The search found no arXiv papers for these claims. Write the claim in other words, or try again later.");
    const {found: known, missing: knownMissing} = await resolveKnown(cl.known, oaKey, log);
    const tnorm = norm(title);
    const isTarget = p => p.arxiv === targetId || (mode !== "text" && tnorm && norm(p.title) === tnorm);
    const cand = new Map(), perClaim = new Map(claims.map(c => [c.id, new Map()]));
    results.forEach((res, qi) => res.forEach((p, rank) => {
      if (isTarget(p)) return;
      const cid = qList[qi].cid, sc = 1 - rank / res.length;
      const x = cand.get(p.arxiv) || Object.assign({score: 0, hits: 0, source: "search", claims: []}, p);
      x.score += sc; x.hits++;
      if (!x.claims.includes(cid)) x.claims.push(cid);
      cand.set(p.arxiv, x);
      perClaim.get(cid).set(p.arxiv, (perClaim.get(cid).get(p.arxiv) || 0) + sc);
    }));
    const n = nOpt === "auto" ? Math.min(160, Math.max(80, 20 * claims.length)) : +nOpt;
    const pool = [], inPool = new Set();
    for (const k of known) if (!isTarget(k) && !inPool.has(k.arxiv)) {
      const s = cand.get(k.arxiv);
      const x = s ? Object.assign(s, {source: "both"}) : Object.assign(k, {claims: k.claim_id ? [k.claim_id] : []});
      pool.push(x); inPool.add(k.arxiv);
    }
    // Round robin: each claim takes its next best paper in turn, so no claim is left with few papers.
    const lists = [...perClaim.values()].map(m => [...m.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]));
    const ptr = lists.map(() => 0);
    for (let added = true; added && pool.length < n;) {
      added = false;
      for (let i = 0; i < lists.length && pool.length < n; i++) {
        while (ptr[i] < lists[i].length && inPool.has(lists[i][ptr[i]])) ptr[i]++;
        if (ptr[i] < lists[i].length) { const id = lists[i][ptr[i]++]; pool.push(cand.get(id)); inPool.add(id); added = true; }
      }
    }
    log(`${engine}: ${queries.length} searches, ${cand.size} arXiv candidates. ${known.length} papers named by Savant. Reading ${pool.length} (about ${Math.round(pool.length / Math.max(1, claims.length))} per claim).`);
    lap("search");

    // 4. full texts (a paper Savant named must show its title on page 1, else its ID was wrong)
    let done = 0;
    stage("fetch", {done, total: pool.length});
    const texts = await pmap(pool, 4, async p => {
      let t = null;
      try { const b = await arxivPdf(p.arxiv); t = b ? await within(toText(b), 90000) : null; } catch (e) { t = null; }
      if (t && p.source === "savant" && !titleOnPage(p.title, t)) { log(`Savant's ID ${p.arxiv} is not “${p.title}”. Dropped.`); t = null; p.fail = "wrong_id"; }
      stage("fetch", {done: ++done, total: pool.length});
      if (t) onPaper({title: p.title, year: p.year, text: t.slice(0, 6000)});   // for the page animation
      return t;
    });
    const papers = [];
    pool.forEach((p, i) => { if (texts[i] && texts[i].length >= 3000) papers.push(Object.assign({label: `P${papers.length + 1}`, text: texts[i]}, p)); });
    if (!papers.length) throw new Error("No related paper could be read.");
    // Savant takes at most 3.87M input tokens (4M with the answer). chars/4 was up to 1.5x too low for math text,
    // so the request stays under 9.6M characters: drop papers from the end of the order (the lowest search ranks).
    const MAX_INPUT_CHARS = opts.maxInputChars || 9600000;
    let chars = targetText.length + papers.reduce((t, p) => t + p.text.length, 0), dropped = 0;
    while (chars > MAX_INPUT_CHARS && papers.length > 20) { chars -= papers.pop().text.length; dropped++; }
    if (dropped) log(`The papers are too long for one Savant request. Contra left out the last ${dropped} in the search order.`);
    // Papers Savant named that Contra could not read: shown to the user as "look these up", not checked.
    const knownUnread = knownMissing.slice();
    pool.forEach((p, i) => {
      if (p.source !== "savant" || (texts[i] && texts[i].length >= 3000)) return;
      const wrong = p.fail === "wrong_id";
      knownUnread.push({title: p.title, year: p.year, claim_id: p.claim_id, note: p.note,
        arxiv: wrong ? null : p.arxiv, reason: wrong ? "wrong_id" : "no_text", lookup: p.lookup || null});
    });
    await pmap(knownUnread.filter(k => k.reason === "wrong_id" && !k.lookup), 4, async k => {
      try { k.lookup = await openAlexLookup(k.title, oaKey); } catch (e) { k.lookup = null; }
      if (k.lookup && !k.lookup.exists) k.reason = "not_found";
    });
    const abstracts = [];
    for (const k of knownUnread) {
      const lk = k.lookup;
      if (!lk || !lk.exists || !lk.abstract || lk.abstract.length < 300) continue;
      k.abstract_label = `A${abstracts.length + 1}`;
      abstracts.push({label: k.abstract_label, title: lk.title || k.title, year: lk.year || k.year, text: lk.abstract,
        arxiv: lk.arxiv || null, doi: lk.doi, venue: lk.venue, source: "savant", abstract_only: true});
    }
    if (abstracts.length) log(`${abstracts.length} papers named by Savant are not on arXiv; Savant also gets their abstracts.`);
    lap("fetch");

    // 5. one Savant request with every paper
    const parts = [`=== TARGET ${mode === "text" ? "TEXT (from a user)" : mode === "both" ? "TEXT (from a user) AND PAPER" : "PAPER"}: ${title} ===\n${targetText}\n`];
    for (const p of papers) parts.push(`=== ${p.label}: ${p.title} (${p.year || "?"}, arXiv ${p.arxiv}) ===\n${p.text}\n`);
    for (const a of abstracts) parts.push(`=== ${a.label}: ${a.title} (${a.year || "?"}${a.venue ? ", " + a.venue : ""}) — ABSTRACT ONLY ===\n${a.text}\n`);
    const absNote = abstracts.length ? `\n\nAlso given: ${abstracts.length} papers as ABSTRACT ONLY (A1 to A${abstracts.length}), because their full text is not available. Use them like the other papers ("paper": "A1"), but quote only from the abstract. Use an abstract only if it states the result clearly.` : "";
    parts.push(`=== TARGET CLAIMS ===\n${claims.map(x => `${x.id}: ${x.claim}${x.quote ? `\n    TARGET text: "${x.quote}"` : ""}`).join("\n")}\n\n=== TASK ===\n${FIND_TASK(papers.length, mode)}${absNote}`);
    const content = parts.join("\n");
    const estTokens = Math.round(content.length / 4);
    const cacheKey = "contra-" + Math.random().toString(36).slice(2);   // a retry of this run can use the SubQ cache
    const tick = s => stage("savant", {papers: papers.length, tokens: estTokens, seconds: s});
    tick(0);
    const f = await savant(key, content, {maxTokens: MAX_OUT, effort, log, tick, cacheKey});
    const fj = parseJSON(f.text), raw = findingsOf(fj);
    if (fj.partial || f.finish === "length") log(`Savant's answer was cut off (token limit). Contra kept the ${raw.length} complete findings.`);
    lap("savant");

    // 6. code quote check, then Snap
    const allP = papers.concat(abstracts);
    const byLabel = Object.fromEntries(allP.map(p => [p.label, p]));
    const claimById = Object.fromEntries(claims.map(x => [x.id, x]));
    const targetN = norm(targetText), targetL = mode === "paper" ? "" : letters(targetText);
    const normCache = {};
    const pn = p => normCache[p.label] || (normCache[p.label] = norm(p.text));
    const rows = raw.map(x => {
      const p = byLabel[x.paper], cc = claimById[x.claim_id];
      const r = Object.assign({}, x, {claim_text: x.claim || (cc && cc.claim) || "",
        arxiv: p && p.arxiv, other_title: p && p.title, other_year: p && p.year, other_source: p && p.source,
        other_doi: p && p.doi, abstract_only: !!(p && p.abstract_only)});
      // A short user text: the claim's words must be in the text; length rules do not apply.
      const inText = q => mode !== "paper" && letters(q) && targetL.includes(letters(q)) ? "exact" : quoteStatus(q, targetN);
      r.tq = inText(x.target_quote);
      // If Savant's target quote is not in the target, use the claim's own quote from step 2, checked the same way.
      if (!["exact", "near"].includes(r.tq) && cc && cc.quote && ["exact", "near"].includes(inText(cc.quote))) {
        r.target_quote = cc.quote; r.tq = inText(cc.quote); r.tq_from_claim = true;
      }
      r.oq = p ? quoteStatus(x.other_quote, pn(p)) : "bad_paper";
      if (r.oq === "missing") {
        const q = allP.find(o => ["exact", "near"].includes(quoteStatus(x.other_quote, pn(o))));
        if (q) r.oq = "wrong_paper:" + q.label;
      }
      r.quotes_ok = ["exact", "near"].includes(r.tq) && ["exact", "near"].includes(r.oq);
      return r;
    });
    let checked = 0;
    const toCheck = rows.filter(r => r.quotes_ok);
    stage("verify", {done: 0, total: toCheck.length});
    let snapTokens = 0, unchecked = 0;
    // The large request is already paid. If Snap fails here, the finding is "not checked", and the other findings stay.
    await pmap(toCheck, 6, async r => { try {
      if (unchecked >= 6) throw new Error("Snap does not answer");
      const p = byLabel[r.paper];
      const res = await snap(key, {target: mode === "text" ? "a text from a user" : mode === "both" ? "a text from a user and the paper: " + title : "paper: " + title, target_claim: r.claim_text,
        target_quote: r.target_quote, target_context: context(r.target_quote, targetText),
        other_paper: r.other_title, other_quote: r.other_quote, other_context: context(r.other_quote, p.text)}, SNAP_Q, log);
      const a = res.answers;
      r.snap = {relation: a.relation.choice, probs: a.relation.probabilities, source: a.source.choice,
        source_probs: a.source.probabilities, evidence: a.evidence && a.evidence.choice};
      snapTokens += (res.usage || {}).input_tokens || 0;
      } catch (e) { if (!unchecked++) log("Snap could not check a finding. " + e.message); r.snap = undefined; }
      stage("verify", {done: ++checked, total: toCheck.length});
    });
    if (unchecked) log(`Snap did not check ${unchecked} of ${toCheck.length} findings. They are under “Not counted”.`);
    const conflict = new Set(["contradicts", "qualifies"]);
    for (const r of rows) {
      const s = r.snap;
      const usable = !!s && (s.source ? ["own", "cited"].includes(s.source) : s.own_view >= 0.5);
      r.snap_agrees = usable && (s.relation === r.relation || (conflict.has(s.relation) && conflict.has(r.relation)));
      r.cited = !!s && s.source === "cited";
      r.confirmed = r.quotes_ok && r.snap_agrees;
      r.final = r.confirmed ? s.relation : "rejected";   // the checker's label wins
      r.evidence_final = (s && s.evidence) || r.evidence || null;
      r.snap_conf = s ? ((s.probs || {})[s.relation] || 0) : null;
      r.unsure = r.confirmed && r.snap_conf < 0.6;
    }
    const EV = {data: 0, review: 1, argument: 2, warning: 3};
    const ev = r => EV[r.evidence_final] ?? 4, pr = r => ((r.snap || {}).probs || {})[r.final] || 0;
    rows.sort((a, b) => ev(a) - ev(b) || pr(b) - pr(a));
    lap("verify");
    stage("done", {});

    const cost = savantCost(claimsUsage) + savantCost(f.usage) + snapTokens * PRICE.snap / 1e6;
    return {
      version: 5, created: new Date().toISOString(), mode,
      target: {title, arxiv: targetId, chars: targetText.length, text: hasText ? userText.slice(0, 5000) : undefined},
      claims, claims_skipped: claimsSkipped, known: cl.known || [], known_unread: knownUnread, engine, queries,
      papers: papers.map(({text, ...p}) => p),
      abstracts: abstracts.map(({text, ...a}) => a),
      findings: rows,
      stats: {unchecked, papers: papers.length, candidates: cand.size, known_named: (cl.known || []).length,
        known_read: papers.filter(p => p.source !== "search").length, abstracts: abstracts.length, prompt_tokens: f.usage.prompt_tokens, output_tokens: f.usage.completion_tokens || 0, reasoning_tokens: ((f.usage.completion_tokens_details || {}).reasoning_tokens) || 0,
        cached_tokens: ((f.usage.prompt_tokens_details || {}).cached_tokens) || 0,
        savant_seconds: f.seconds, times: T, cost, effort},
    };
  }

  G.Contra = {run, arxivIdFrom, fileToText, tooShort, looksLikePaper, cleanTranscript, cleanText, norm, quoteStatus, parseJSON, Fatal, snap, SNAP_Q, SNAP_CLAIM_Q, SNAP_CLAIM_Q_PAPER, context};
})(typeof window !== "undefined" ? window : globalThis);
