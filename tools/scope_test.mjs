// Test the Snap question "can other research test this claim?" with the old and the new definition.
//   node tools/scope_test.mjs --dry            no API call: counts and cost estimate
//   node tools/scope_test.mjs --out FILE       paid: about $0.005
// Labels were written by hand BEFORE the first run. No test claim is an example in a definition.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import {createRequire} from "node:module";
const require = createRequire(import.meta.url);
const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
require(path.join(ROOT, "web/core.js")); const C = globalThis.Contra || require(path.join(ROOT, "web/core.js"));

const NEW_Q = C.SNAP_CLAIM_Q, NEW_PAPER_Q = C.SNAP_CLAIM_Q_PAPER, CITED = NEW_PAPER_Q.scope.criteria.cited;
// The question before 2026-12-14, kept here to compare.
const OLD_Q = {
  scope: {type: "choice",
    instructions: "Can other research test this claim with its own data? Judge the claim as it is written, with its quote and context. Do not make it more general than it is.",
    criteria: {
      general: "The claim says how a method, a model, data, people or the world behave. Another study could test it with its own data, even if the author measured it only on their own system. Examples: 'Batch Normalization lets networks train with much higher learning rates.' 'Larger batch sizes lead to sharper minima and worse generalization.' 'Language models prefer the first option in multiple-choice questions.' 'In our tests, asking the model for a confidence score made its answers less accurate.' 'AI will remove most middle-income jobs.'",
      own_result: "The claim only reports how the author's own system, pipeline, settings or dataset performed. It is true or false only for that system, so no other study could check it. Examples: 'On two weeks of our support tickets, our classifier reached 0.91 F1.' 'Our spam filter blocked 98% of spam in the March pilot.' 'The new prompt raised our alert precision from 0.25 to 0.64.'",
      detail: "A design choice, a setting or a description of what the author built or did. It is not a finding. Examples: 'We poll the feeds every ten minutes.' 'The model runs at temperature 0 through an API.' 'Articles are stored in a SQL database.'"}},
};
const OLD_PAPER_Q = {scope: {...OLD_Q.scope, criteria: {...OLD_Q.scope.criteria, cited: CITED}}};

const g = "general", o = "own_result", d = "detail";
export const CASES = [   // [label, claim, quote]
  // a conclusion about a type of thing, said with "we", "our" or "I"
  [g, "Genetic algorithms do not scale to networks with millions of weights.", "We spent three years on genetic algorithms and they just never scaled to networks with millions of weights."],
  [g, "Contrastive pretraining does not help on small tabular datasets.", "Our results show that contrastive pretraining does not help on small tabular datasets."],
  [g, "Students who take notes by hand remember more.", "In my classes I keep seeing that students who take notes by hand remember more."],
  [g, "Pair programming reduces defects but takes more hours.", "We found that pair programming cuts defects, but you pay for it in hours."],
  [g, "Retrieval does not stop language models from inventing citations.", "We gave them retrieval and they still invent citations, retrieval does not fix that."],
  [g, "Solid-state lithium cells fail early because of dendrites.", "Every solid-state cell we built died early, and it is always the dendrites."],
  [g, "Keyword search is a strong baseline for question answering over documents.", "Honestly keyword search was really hard to beat in everything we tried for document question answering."],
  [g, "Dropout is not useful in very large language models.", "We stopped using dropout because it does nothing for very large language models."],
  // facts, numbers, predictions, history, mathematics
  [g, "Intermittent fasting extends human life.", "fasting like sixteen hours a day will literally make you live longer"],
  [g, "About half of published psychology findings do not replicate.", "something like half of the psychology findings do not replicate"],
  [g, "The human retina sends about ten million bits per second to the brain.", "your retina sends around ten million bits per second to the brain"],
  [g, "Remote work lowers productivity.", "remote work makes people less productive, period"],
  [g, "Printing presses raised city growth in early modern Europe.", "Cities with a printing press grew faster in the fifteen hundreds."],
  [g, "There are infinitely many twin primes.", "There are infinitely many pairs of primes that differ by two."],
  [g, "A minimum wage increase does not reduce employment in fast food restaurants.", "Raising the minimum wage did not reduce employment in fast food."],
  [g, "Quantum computers will break RSA-2048 before 2035.", "I think RSA-2048 falls to a quantum computer before 2035."],
  // an open model or a public benchmark: other people can run it
  [g, "Llama 2 answers fewer harmful requests than earlier open models.", "Llama 2 refuses harmful requests more than the open models before it."],
  [g, "GPT-4 passes the bar exam in the top ten percent.", "GPT-4 scored in the top ten percent on the bar exam."],
  // only about the author's own thing
  [o, "The author's deduplication step removed 31% of the articles in their feed.", "Our deduplication step removed 31% of the incoming articles."],
  [o, "The author's pipeline processed 12,000 articles in four weeks.", "Over four weeks the pipeline processed 12,000 articles."],
  [o, "The author's dashboard cut the team's reporting time by half.", "Since we launched the dashboard, reporting takes our team half the time."],
  [o, "The author's fraud model has 0.88 recall on the company's internal transactions.", "On our internal transactions the fraud model reaches 0.88 recall."],
  [o, "The author slept better after they bought a new mattress.", "honestly I sleep so much better since I got this mattress"],
  [o, "The author's newsletter grew to 40,000 readers in a year.", "we went from zero to forty thousand readers in one year"],
  [o, "The author's chatbot solved 62% of customer questions without a human.", "Our chatbot now closes 62% of customer questions without a human."],
  [o, "Moving to the new cache lowered the author's server costs by 40%.", "Our server bill dropped 40% after we moved to the new cache."],
  [o, "The author's system marked 7 of 10 hand-picked test events correctly.", "The system marked 7 of the 10 events that we picked by hand correctly."],
  [o, "The author's students gave the course 4.8 out of 5.", "My students gave the course 4.8 out of 5 last spring."],
  [o, "The author's cousin got an A after using a chatbot for homework.", "my cousin uses it for his homework and he got an A last week"],
  // not a finding
  [d, "The author's system scores each article from 0 to 10.", "Each article gets a score from 0 to 10."],
  [d, "The encoder has twelve layers and a hidden size of 768.", "The encoder has twelve layers and a hidden size of 768."],
  [d, "The author uses the word hallucination for any statement without a source.", "When I say hallucination I mean any statement that has no source."],
  [d, "The author will release the code next month.", "We are going to release the code next month."],
  [d, "The authors split the data into 80% training and 20% test.", "We split the data into 80% training and 20% test."],
  [d, "The service sends an alert when two sources report the same event.", "If two sources report the same event, the service sends an alert."],
  [d, "The method first crops the image and then predicts the missing part.", "We first crop the image, then we predict the part that is missing."],
];

const c = "cited";
export const PAPER_CASES = [   // --paper: [label, claim, quote with its context]
  [c, "Students in smaller classes get better grades.", "Class size has a long history in this field. Finn and Achilles (1990) reported that students in smaller classes get better grades. In this paper we study class length instead."],
  [c, "Word embeddings contain gender bias.", "Related work. Bolukbasi et al. [4] showed that word embeddings contain gender bias. Later work looked at sentence encoders [9, 12]."],
  [c, "Coral reefs lose most of their algae above 31 degrees.", "It is well established that coral reefs lose most of their algae above 31 degrees [3, 7, 15]. We ask how fishing changes this process."],
  [c, "Larger teams produce less disruptive papers.", "Prior studies find that larger teams produce less disruptive papers (Wu et al., 2019). We use their index without change."],
  [c, "Graph networks lose accuracy when they have many layers.", "As earlier work reports, graph networks lose accuracy when they have many layers [21]. We therefore use two layers."],
  [c, "Statins lower the risk of a second heart attack.", "Background: trials in the 1990s found that statins lower the risk of a second heart attack. Our study is about patient costs."],
  [g, "Smaller classes do not improve grades after the first year.", "Finn and Achilles (1990) reported better grades in smaller classes. In our data from 212 schools, this effect is gone after the first year."],
  [g, "Debiased word embeddings still contain gender bias.", "Bolukbasi et al. [4] proposed a method to remove bias. We show that the bias is still there after their method."],
  [g, "Deep graph networks fail because of bad training, not because of their depth.", "Earlier work blames the number of layers [21]. Our experiments show that bad training is the reason: with a good start, 64 layers work."],
  [g, "Large teams write more disruptive papers when they share data.", "In contrast to Wu et al. (2019), we find that large teams write more disruptive papers when they share data."],
  [g, "Reefs with more fish recover faster after heat.", "We find that reefs with more fish recover faster after heat, in line with earlier reports [3, 7]."],
  [g, "Attention weights do not explain the predictions of a model.", "We argue that attention weights do not explain the predictions of a model: very different weights give the same output."],
  [o, "The authors' deduplication step removed 31% of the articles in their feed.", "Our deduplication step removed 31% of the incoming articles in our feed."],
  [o, "The authors' pipeline processed 12,000 articles in four weeks.", "Over four weeks our pipeline processed 12,000 articles."],
  [d, "The encoder has twelve layers and a hidden size of 768.", "The encoder has twelve layers and a hidden size of 768."],
  [d, "The authors split the data into 80% training and 20% test.", "We split the data into 80% training and 20% test."],
];

const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const saved = [];   // real claims from earlier runs, with the old answer
// --saved RESULT=TEXT,... : the text gives each quote the same context as in the real pipeline
for (const pair of (opt("--saved") || "").split(",").filter(Boolean)) { const [f, tf] = pair.split("="), j = read(f), text = C.cleanTranscript(fs.readFileSync(tf, "utf8"));
  for (const c of [...j.claims, ...(j.claims_skipped || [])]) if (c.scope_probs) saved.push({src: path.basename(f), claim: c.claim, quote: c.quote, old: c.scope, oldP: c.scope_probs, paper: "cited" in c.scope_probs, title: j.title || (j.target || {}).title || "", context: C.context(c.quote, text, 800)}); }
const paperQ = q => q === NEW_Q ? NEW_PAPER_Q : OLD_PAPER_Q;
const st = (claim, quote, context) => ({source: "a text from a user", claim, quote, context: context || quote});
const jobs = [...(args.includes("--paper") ? PAPER_CASES : []).flatMap(([label, cl, x]) => [["old", OLD_PAPER_Q], ["new", NEW_PAPER_Q]].map(([v, q]) => ({label, q, v, s: {...st(cl, x), source: "paper"}}))),
  ...(args.includes("--saved-only") || args.includes("--paper") ? [] : CASES).flatMap(([label, c, q]) => [{label, q: OLD_Q, v: "old", s: st(c, q)}, {label, q: NEW_Q, v: "new", s: st(c, q)}]), ...saved.flatMap(x => [["old", OLD_Q], ["new", NEW_Q]].map(([v, q]) => ({saved: x, v, q: x.paper ? paperQ(q) : q, s: {...st(x.claim, x.quote, x.context), ...(x.paper ? {source: "paper: " + x.title} : {})}})))];
const tok = jobs.reduce((t, j) => t + JSON.stringify({s: j.s, q: j.q}).length / 4, 0);
console.log(`${CASES.length} labelled claims, ${saved.length} saved claims, ${jobs.length} Snap calls, about ${Math.round(tok)} tokens, about $${(tok * .04 / 1e6).toFixed(4)}`);
if (args.includes("--dry") || !opt("--out")) process.exit(0);
const key = (process.env.SUBQ_API_KEY || fs.readFileSync(path.join(ROOT, ".subq_key"), "utf8")).trim();
let next = 0; await Promise.all(Array.from({length: 6}, async () => { while (next < jobs.length) { const j = jobs[next++]; const a = (await C.snap(key, j.s, j.q, console.error)).answers.scope; j.a = a.choice; j.p = a.probabilities; } }));
fs.writeFileSync(opt("--out"), JSON.stringify(jobs.map(({q, ...j}) => j), null, 1));
const line = j => `${j.v} want ${j.label} got ${j.a} (${Object.entries(j.p).map(([k, v]) => k[0] + v.toFixed(2)).join(" ")})  ${j.s.claim}`;
for (const v of ["old", "new"]) { const x = jobs.filter(j => j.v === v && j.label); if (!x.length) continue; console.log(`\n${v}: ${x.filter(j => j.a === j.label).length}/${x.length} exact`); x.filter(j => j.a !== j.label).forEach(j => console.log("  " + line(j))); }
console.log("\nsaved claims: first answer | old definition now | new definition");
const P = p => Object.entries(p).map(([k, v]) => k[0] + v.toFixed(2)).join(" "), sv = jobs.filter(j => j.saved);
for (let i = 0; i < sv.length; i += 2) console.log(`${sv[i].a === sv[i + 1].a ? " " : "*"} ${P(sv[i].saved.oldP)} | ${P(sv[i].p)} | ${P(sv[i + 1].p)}  ${sv[i].s.claim.slice(0, 80)}`);
