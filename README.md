<h1 align="center">Contra</h1>

<p align="center"><b>Papers for and against your claims.</b></p>

<p align="center">
  <a href="https://contra.alpcakin.com"><b>Open the page</b></a> ·
  <a href="#what-you-get">Example</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#why-one-large-request">Why one large request</a> ·
  <a href="#how-contra-uses-subq-savant">How it uses Savant</a> ·
  <a href="#limits">Limits</a>
</p>

<p align="center"><a href="https://contra.alpcakin.com"><img src="docs/img/film.webp" width="880" alt="A saved run in Contra: the page finds 8 claims in a podcast transcript, reads 159 papers in one request and shows the quotes that contradict, limit or support each claim"></a></p>

Give Contra a paper, an article or the transcript of a podcast. You can also write a claim.
Contra finds the claims, finds the related arXiv papers, and **SubQ Savant reads up to 160 full papers in one request**.
You get the papers that contradict, limit or support each claim, with a checked quote from each paper.

Contra does not say who is right. It shows you what to read.

**Try it without a key:** open [contra.alpcakin.com](https://contra.alpcakin.com) and select *a paper by Einstein*, *a podcast with LeCun* or *a claim about AI*. These are saved runs.

## What you get

We gave Contra the first hour of a podcast with Yann LeCun. It found 8 claims and read 159 papers. Each box below is one paper.

<img src="docs/img/overview.webp" width="820" alt="159 boxes, one for each paper. 6 findings contradict, 1 limits, 5 support, 10 are worth a look">

In the podcast he says that learning from the reconstruction of images and video was "essentially a complete failure".
Contra shows papers that report the opposite. Under **Why** you see the reason, both quotes and the result of the checks.

<img src="docs/img/result.webp" width="820" alt="One claim on the left, and on the right two papers about masked autoencoders that contradict it, with their quotes">

| Saved run | Claims | Papers | Tokens in one request | Contradict / limit / support | Time | Cost |
|---|---:|---:|---:|---:|---:|---:|
| **A paper:** Einstein 1905, "Does the inertia of a body depend upon its energy-content?" | 7 | 140 | 2.09M | 5 / 2 / 5 | 7:26 | $0.23 |
| **A podcast:** Yann LeCun, Lex Fridman Podcast #416, first hour | 8 | 159 | 2.53M | 9 / 7 / 6 | 6:47 | $0.27 |
| **A claim** about chain-of-thought prompting | 2 | 80 | 1.52M | 17 / 8 / 3 | 3:45 | $0.16 |

The counts include the findings under "worth a look" (2, 10 and 5).

## Who it is for

- **You write a paper.** Find the work that a reviewer can use against you, before the reviewer does.
- **You read a paper or an article.** See which of its claims other papers dispute.
- **You listen to a podcast or watch a talk.** Paste the transcript and see what research says about it.

## How it works

```mermaid
flowchart TD
    IN["Your paper, article, transcript or claim"] --> C["<b>Savant</b><br/>lists the claims and writes the search queries"]
    C --> S["<b>Snap</b><br/>keeps the claims that other research can test"]
    S --> O["<b>OpenAlex</b><br/>finds arXiv papers for each claim"]
    O --> A["<b>arXiv</b><br/>gives 80 to 160 full papers"]
    A --> R["<b>Savant reads ALL papers and your text in ONE request</b><br/>1.5 to 2.5 million tokens"]
    IN -.->|full text| R
    R --> Q{"<b>Code</b><br/>Is the quote really<br/>in that paper?"}
    Q -->|yes| V{"<b>Snap</b><br/>Does the quote really<br/>say this about the claim?"}
    Q -->|no| N["Not counted"]
    V -->|no| N
    V -->|"yes, 60% or more"| OK["Contradicts, limits or supports"]
    V -->|"yes, less than 60%"| W["Worth a look"]

    classDef big fill:#f6dc8a,stroke:#8a5a00,color:#23211d,stroke-width:2px
    classDef check fill:#dfe9e4,stroke:#1f6b4f,color:#23211d
    classDef out fill:#f4c6c0,stroke:#a3262a,color:#23211d
    class R big
    class Q,V check
    class OK out
```

There is no server. All steps run in your browser, with your own key.

### The checks

A model can invent a quote, or read it wrongly. So two checks come after Savant, and neither of them is Savant.

1. **Code** compares each quote with the text of the paper. Small differences are allowed, because PDF text is not perfect. If the quote is not there, the finding does not count.
2. **SubQ Snap** gets the claim, both quotes and the text around them. If Snap does not agree with Savant, the finding does not count.

In the three saved runs Savant gave 68 findings. In the papers, 64 of the quotes were word for word, and 4 had small differences. Snap did not agree with 6 of them.
Of the other 62, Snap was less than 60% sure for 17. The page puts these under "worth a look" and says "may contradict".
Nothing is hidden: the findings that do not count stay at the end of the page, with the reason.

## Why one large request

The search in Contra selects **papers**. It never selects **passages**. Savant gets the full text of each paper, without the reference list.
(10 of the 379 papers were longer than the limit of 160,000 characters, so Contra cut their end.)
All three saved runs are larger than a context of 1 million tokens.

**Could a search for passages find the same quotes?** We tested it. We took the 62 confirmed findings of the saved runs.
Then we looked for their quotes in the text that a smaller method gives to the model:

| What the model gets | Quotes that are in it, of 62 |
|---|---:|
| The best passage of each paper | 13 |
| The best passages, 128,000 tokens in total | 21 |
| The abstract of each paper | 37 |
| The abstracts, plus 128,000 tokens of the best passages | 42 |
| The best passages, 1 million tokens in total | 46 |
| **Contra: all papers, complete** | **62** |

The podcast example shows the reason. For the claim about reconstruction, Contra found six papers.
A keyword search puts their six quotes at places 19, 35, 47, 69, 330 and 433 in a list of 3,579 passages.
With a context of 128,000 tokens, each claim gets 16 passages. **None of the six quotes is there.**

> **What this test does not show.** It starts from the findings of the full read, so the last row is always 62.
> A model that reads less can find other papers. Also, 37 quotes are in the abstract: for many findings, the abstract is enough.
> You do not know before the read which ones.
> "Abstract" means the text before the introduction.
> The search is BM25 with the claim and its search queries. The test has no model call and costs nothing:
> [`tools/retrieval_test.mjs`](tools/retrieval_test.mjs), [all results](docs/retrieval_test.json).

### Why not another way?

| Other way | Why Contra does not do it |
|---|---|
| **Search for passages (RAG)** | It ranks passages by similar words. In the test above, 41 of the 62 quotes are not in the 128,000 tokens that it selects. |
| **Read only the abstracts** | It is cheap, but 25 of the 62 quotes are not in an abstract. |
| **One request for each paper** | Each request needs your full text again: about 2 million more tokens for the podcast. Also, no request sees all papers, so no request can select the strongest ones. |
| **Ask a chatbot** | It answers from memory, and it can invent a paper or a quote. Contra also asks Savant which papers it knows. But it downloads them, and it reads and checks them like all others. |
| **Let the model decide who is right** | One paper does not prove that a claim is false. You decide. |

## How Contra uses SubQ Savant

| Request | What Savant reads | What it gives |
|---|---|---|
| 1. Claims | Your full text | The claims, word for word, and 2 to 4 search queries for each. Also papers that it knows against them |
| 2. **The large read** | **Your text and all 80 to 160 papers, complete** | The findings: the paper, both quotes, the reason and the kind of evidence |

The second request is the core of Contra. The answer needs all texts at the same time:
Savant must compare each claim with each paper, give every contradiction, and keep only the strongest papers that limit or support a claim.

- The model is `subq-savant-1.4`. The page calls the SubQ API directly and reads the answer as a stream.
- The request has a limit of 9.6 million characters, so it stays in the context of 4 million tokens. If the papers are longer, the papers with the lowest search place are left out.
- **SubQ Snap** (`subq-snap-latest`) makes the small decisions: can research test this claim, and does this quote say what Savant says?
- The prompts are in [`web/core.js`](web/core.js).

### What we tested

**Number of papers.** In the Einstein example, with the same claims and searches, 80 papers gave 7 confirmed papers, 140 gave 8 and 220 gave 8.
So Contra reads 20 papers for each claim, 80 to 160 in total.

**Known contradictions.** We tested an early version (its code is not in this repository) on three famous papers that other papers dispute:

| Paper | The paper against it | Found by the search? | Found by Savant? |
|---|---|---|---|
| Batch Normalization | Santurkar et al. 2018 | yes | yes |
| The Lottery Ticket Hypothesis | Liu et al. 2019 | yes | yes |
| Sharp minima (Keskar et al. 2017) | Dinh et al. 2017 | **no**, we added it by hand | yes |

These papers are famous, so Savant possibly knew them from its training.

## Use it

Open [contra.alpcakin.com](https://contra.alpcakin.com), add a file or write a claim, and paste your own [SubQ](https://subq.ai) API key.

<img src="docs/img/home.webp" width="820" alt="The first page of Contra: one sheet for a file or a claim, and two fields for the keys">

- **Files:** PDF, Word (.docx), text, Markdown, and subtitles (.srt, .vtt). You can also paste a YouTube transcript. Contra removes the timestamps.
- **Cost:** about $0.15 to $0.30 for one run, at SubQ list prices.
- **Time:** about 4 to 8 minutes.
- **OpenAlex key (optional):** without a key, OpenAlex gives $0.10 of free searches per day for each IP address.
  A free key gives $1 per day. If the budget is empty, Contra uses Semantic Scholar, which is slower.

## Your data

Contra has no server that receives your key or your text. Your browser sends them directly to these services:

| What | Where it goes |
|---|---|
| SubQ key | `api.subq.ai` only |
| OpenAlex key | `api.openalex.org` only |
| Your text or paper | `api.subq.ai` only |
| Search queries, made from your claims | OpenAlex, or Semantic Scholar |
| The IDs of the papers to download | arXiv |

- **SubQ keeps the text for a time.** Its [terms](https://subq.ai/terms) (16 November 2026) say: no more than 60 days, not used for training.
  SubQ can keep flagged text longer, and a person can read it.
- **The search queries can show your idea.** If your claim is secret, do not use Contra for it.
- **Keys:** Contra keeps them in your browser, not encrypted, only if you select "Remember". Remove the selection to delete them.
  Do not select it on a shared computer.

<details>
<summary>More about your data</summary>

- **Result:** the last result stays in the browser tab until you start a new search or close the tab.
  The downloaded file has your claims, quotes and the first 5,000 characters of text that you wrote. It never has your keys.
- **Protection:** the file [`web/_headers`](web/_headers) tells the browser to block requests to all other sites.
- **Hosting:** Cloudflare delivers the page. Like every web host, it sees the visit (for example the IP address), but not your text or your keys.

</details>

## Limits

- **Only arXiv.** Contra works best for computer science, physics and mathematics. It is weak for health and economics.
- **It does not find everything.** One run is not a full review of the research, and Contra can miss a claim in a long text.
- **A contradiction is not proof.** The other paper can be wrong, or can use a different setting. Read it.
- **Other languages:** your text can use any alphabet, but the papers are in English. Contra is tested with English text only.
- **Long texts:** Contra reads the first 400,000 characters of your text, and the first 160,000 of each other paper.
- **No video links.** Paste the transcript.

## Run it on your computer

There is no build step.

```sh
git clone https://github.com/alpcakin/contra.git
cd contra/web && python3 -m http.server 8765 --bind 127.0.0.1
```

Then open `http://localhost:8765`.

<details>
<summary>Run the same pipeline in Node</summary>

Use Node 22 or later. The key comes from the environment and is never printed.

```sh
cd tools && npm install && cd ..
export SUBQ_API_KEY=...
node tools/run_node.mjs --text "your claim" --out result.json
node tools/run_node.mjs --pdf paper.pdf --out result.json
node tools/run_node.mjs --arxiv 1502.03167 --out result.json
```

The test of the search for passages needs no key. It downloads the papers of the saved runs from arXiv:

```sh
node tools/retrieval_test.mjs
```

</details>

<details>
<summary>What is in this repository</summary>

| Path | What it is |
|---|---|
| [`web/core.js`](web/core.js) | the pipeline: claims, search, the large request, the checks |
| [`web/app.js`](web/app.js), [`web/paper.js`](web/paper.js) | the page and its flying papers (WebGL, no library) |
| [`web/examples/`](web/examples) | the three saved runs |
| [`tools/run_node.mjs`](tools/run_node.mjs) | the same pipeline in Node |
| [`tools/retrieval_test.mjs`](tools/retrieval_test.mjs) | the test "could a search for passages find the same quotes?" |
| [`tools/scope_test.mjs`](tools/scope_test.mjs) | the test of the question "can other research test this claim?" |

</details>

## Credits

Built with SubQ Savant and SubQ Snap for the Subquadratic [Contextmaxxing Competition](https://subq.ai/contextmax). #BuiltWithSavant

Thank you to [arXiv](https://arxiv.org) for use of its open access interoperability.
Search: [OpenAlex](https://openalex.org) and [Semantic Scholar](https://www.semanticscholar.org).
PDF reading: [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0).
Fonts: Instrument Sans and STIX Two Text (SIL Open Font License 1.1).
The question that selects testable claims uses ideas from [Nosek and Errington 2020](https://doi.org/10.1371/journal.pbio.3000691)
and [Diao et al. 2026](https://aclanthology.org/2026.emnlp-main.2459/).

The examples contain short quotes with links to the sources. They do not contain the papers or the transcript.

Code: [MIT license](LICENSE).
