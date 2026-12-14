# Contra

**Papers for and against your claims.**

**Open it: [contra.alpcakin.com](https://contra.alpcakin.com)**

Give Contra a paper, an article or the transcript of a podcast. You can also write a claim yourself.
Contra finds the claims, looks for related arXiv papers, and **SubQ Savant reads up to 160 full papers in one request**.
You get the papers that contradict, limit or support each claim, with the exact quote.

Contra does not say who is right. It shows you what to read.

## How it works

```
paper / article / transcript / claim
   │
   ▼
Savant    finds the claims and writes the search queries
Snap      keeps the claims that other research can test
   │
   ▼
OpenAlex  finds related arXiv papers (20 per claim, 80 to 160 in total)
arXiv     gives the full texts, pdf.js reads them in the browser
   │
   ▼
Savant    reads ALL papers and the user's text in ONE request (1.5 to 2.5 million tokens)
   │
   ▼
Code      is each quote really in that paper?
Snap      does the quote really contradict, limit or support the claim?
   │
   ▼
result    grouped by claim
```

Two checks come after Savant, because a model can invent a quote or read it wrongly:

1. **Code** compares each quote with the text of the paper. If the quote is not there, the finding does not count.
2. **SubQ Snap** reads the claim, the quote and the text around it. If Snap disagrees with Savant, the finding does not count.
   If Snap gives less than 60% to its answer, the page says "may contradict" and puts the finding under "worth a look".

## Why one large request

A contradiction is often in a detail: the dataset, the setting, the exact words of the claim.
An abstract or a short extract does not show it. Savant has a context of 4 million tokens, so Contra does not
cut the papers into pieces and does not guess which part is important.

## Examples

The page has three saved runs. They open without a key.

| Input | Claims | Papers read | Tokens in one request | Contradict / limit / support | Time | Cost |
|---|---|---|---|---|---|---|
| A paper: Einstein 1905, "Does the inertia of a body depend upon its energy-content?" | 7 | 140 | 2.09M | 5 / 2 / 5 | 7:26 | $0.23 |
| A podcast: Yann LeCun on the Lex Fridman Podcast #416, first hour | 8 | 159 | 2.53M | 9 / 7 / 6 | 6:48 | $0.27 |
| A claim about chain-of-thought prompting | 2 | 80 | 1.52M | 17 / 8 / 3 | 3:45 | $0.16 |

The counts include the findings under "worth a look" (2, 10 and 5).

We also tested three papers with a known, published contradiction. Contra found all three:
Santurkar et al. 2018 for Batch Normalization, Dinh et al. 2017 for sharp minima, and Liu et al. 2019 for the Lottery Ticket Hypothesis.
These papers are famous, so Savant possibly knew them from its training. The quotes are still checked against the papers.

## Use it

Open [contra.alpcakin.com](https://contra.alpcakin.com), add a file or write a claim, and paste your own [SubQ](https://subq.ai) API key.

- **Files:** PDF, Word (.docx), text, Markdown, and subtitles (.srt, .vtt). You can also paste a YouTube transcript. Contra removes the timestamps.
- **Cost:** about $0.15 to $0.30 for one run, at SubQ list prices.
- **Time:** about 4 to 8 minutes.
- **OpenAlex key (optional):** without a key, OpenAlex gives $0.10 of free searches per day for each IP address.
  A free key gives $1 per day. If the budget is empty, Contra uses Semantic Scholar, which is slower.

**Your data:** Contra has no server. Your key and your text go from your browser to `api.subq.ai` only.
The search queries go to OpenAlex (or Semantic Scholar), and the papers come from arXiv.
Contra keeps your keys in your browser only if you select "Remember".
The last result stays in the browser tab until you start a new search or close the tab.
The file `web/_headers` tells the browser to block requests to all other sites (Cloudflare reads this file).

## Run it on your computer

```
cd web && python3 -m http.server 8765
```

Then open `http://localhost:8765`. There is no build step.

The same pipeline runs in Node, for tests:

```
cd tools && npm install && cd ..
export SUBQ_API_KEY=...
node tools/run_node.mjs --text "your claim" --out result.json
node tools/run_node.mjs --pdf paper.pdf --out result.json
node tools/run_node.mjs --arxiv 1502.03167 --out result.json
```

| Path | What it is |
|---|---|
| `web/core.js` | the pipeline: claims, search, the large request, the checks |
| `web/app.js`, `web/paper.js` | the page and its flying papers (WebGL, no library) |
| `web/examples/` | the three saved runs |
| `tools/scope_test.mjs` | the test of the question "can other research test this claim?" |
| `contra/` | the first Python prototype, with the test on known contradictions |

## Limits

- **Only arXiv.** Contra works best for computer science, physics and mathematics. It is weak for health and economics.
- **It does not find everything.** Two runs with the same input share only about 40% of their papers. In a one-hour podcast it missed some claims.
- **A contradiction is not proof.** The other paper can be wrong, or can use a different setting. Read it.
- **Latin letters only.** The quote check uses the letters a to z and digits, so it does not work for text in other alphabets.
- **No video links.** Paste the transcript.

## Credits

Built with SubQ Savant and SubQ Snap for the Subquadratic Contextmaxxing contest. #BuiltWithSavant

Thank you to [arXiv](https://arxiv.org) for use of its open access interoperability.
Search: [OpenAlex](https://openalex.org) and [Semantic Scholar](https://www.semanticscholar.org).
PDF reading: [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0).
Fonts: Instrument Sans and STIX Two Text (SIL Open Font License 1.1).
The question that selects testable claims uses ideas from [Nosek and Errington 2020](https://doi.org/10.1371/journal.pbio.3000691)
and [Diao et al. 2026](https://aclanthology.org/2026.emnlp-main.2459/).

The examples contain short quotes with links to the sources. They do not contain the papers or the transcript.

Code: [MIT license](LICENSE).
