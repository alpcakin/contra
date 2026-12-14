"""Contradiction finder go/no-go test.

Steps (run in order):  claims  pool  fetch  find  verify  score
Run:  .venv/bin/python -m contra.run <step> [--only bn,adam] --key-file PATH
"""
import argparse
import concurrent.futures as cf
import json
import os
import random
import re
import unicodedata

from . import savant as S
from . import snap as SN
from . import sources as SRC

RUNS = os.path.join(SRC.HERE, "runs")

# Known, published contradictions (ground truth). All full texts are on arXiv.
TARGETS = {
    "bn":      {"arxiv": "1502.03167", "known": "1805.11604", "issue": "BN helps because it reduces internal covariate shift"},
    "sharp":   {"arxiv": "1609.04836", "known": "1703.04933", "issue": "sharp minima generalize worse"},
    "adam":    {"arxiv": "1412.6980",  "known": "1904.09237", "issue": "Adam's convergence guarantee"},
    "lottery": {"arxiv": "1803.03635", "known": "1810.05270", "issue": "a winning ticket needs its original initialization"},
    "attn":    {"arxiv": "1902.10186", "known": "1908.04626", "issue": "attention weights are not explanations"},
    "ls":      {"arxiv": "2003.02819", "known": "2106.04149", "issue": "label smoothing helps under label noise"},
}

CLAIMS_TASK = """Read the PAPER above. List its 6 to 8 main claims: findings, explanations or guarantees that other research could test, confirm or dispute. If the authors explain WHY their method works, that explanation is a claim.

For each claim give:
- id: C1, C2, ...
- claim: one plain sentence.
- quote: one exact sentence from the paper that states the claim. Copy it character by character. Max 40 words.
- queries: 2 short search queries (3 to 7 words) that would find other papers which test, extend or dispute this claim. Use words those papers would use in their titles or abstracts.

Return JSON only: {"title": "...", "claims": [{"id": "C1", "claim": "...", "quote": "...", "queries": ["...", "..."]}]}"""

FIND_TASK = """You got one TARGET paper and {n} OTHER papers (P1 to P{n}), all as full text. The TARGET's main claims are listed above.

Task: for each TARGET claim, find the OTHER papers that contradict it, qualify it, or support it.
- contradicts: the other paper gives evidence or an argument that the claim is false, or that the TARGET's explanation is wrong.
- qualifies: the other paper shows the claim fails or changes under other settings (data, scale, model, assumptions), but does not reject it in general.
- supports: the other paper confirms the claim with its own evidence.

Contradictions are the most important output. Read every OTHER paper and find every real contradiction and qualification. A paper that only uses the TARGET's method, or works on a different question, is not a finding.
You may add TARGET claims that are not in the list (ids N1, N2, ...) when an OTHER paper disputes them. Then give the new claim in "claim".

Quote rules:
- Copy quotes character by character from the paper text. Do not paraphrase or join two places. 10 to 50 words.
- target_quote comes from the TARGET. other_quote comes from the OTHER paper you name, and states that paper's OWN result or position (not its summary of the TARGET).
- Do not quote reference lists, tables or equations.

Give all contradictions and qualifications. Give at most 3 supports per claim.
Return JSON only:
{{"findings": [{{"claim_id": "C1", "claim": "(only for new claims)", "paper": "P7", "relation": "contradicts|qualifies|supports", "target_quote": "...", "other_quote": "...", "why": "one or two sentences", "conditions": "settings that differ, or empty", "strength": 1}}]}}
strength: 3 = direct and strong evidence, 2 = clear but partial, 1 = weak or indirect."""


FIND_TASK_FAST = """You got one TARGET paper and {n} OTHER papers (P1 to P{n}), all as full text. The TARGET's main claims are listed above.

Task: find the OTHER papers that contradict a TARGET claim.
- contradicts: the other paper gives evidence or an argument that the claim is false, or that the TARGET's explanation is wrong.
- qualifies: the other paper shows that the claim itself fails under other settings. A general limitation of the method (for example, it works less well with small batches) is NOT a qualification unless it directly breaks the claim.

Read every OTHER paper. Give every contradiction. Give at most 5 qualifications in total, the strongest ones. Do not list supporting papers.
You may add TARGET claims that are not in the list (ids N1, N2, ...) when an OTHER paper disputes them. Then give the new claim in "claim".

Quote rules:
- Copy quotes character by character from the paper text. Do not paraphrase or join two places. 10 to 50 words.
- target_quote comes from the TARGET. other_quote comes from the OTHER paper you name, and states that paper's OWN result or position (not its summary of the TARGET).
- Do not quote reference lists, tables or equations.

Order the list from strongest to weakest finding. Keep "why" under 25 words.
Return JSON only:
{{"findings": [{{"claim_id": "C1", "claim": "(only for new claims)", "paper": "P7", "relation": "contradicts|qualifies", "target_quote": "...", "other_quote": "...", "why": "...", "strength": 3}}]}}
strength: 3 = direct and strong evidence, 2 = clear but partial, 1 = weak or indirect."""

VARIANTS = {"full": (FIND_TASK, "high", 32000), "fast": (FIND_TASK_FAST, "high", 12000),
            "fastmed": (FIND_TASK_FAST, "medium", 12000)}


def sfx(variant):
    return "" if variant == "full" else "_" + variant


def log(*a):
    print(*a, flush=True)


def tdir(tid):
    d = os.path.join(RUNS, tid)
    os.makedirs(d, exist_ok=True)
    return d


def jload(tid, name):
    return json.load(open(os.path.join(RUNS, tid, name)))


def jsave(tid, name, obj):
    json.dump(obj, open(os.path.join(tdir(tid), name), "w"), indent=1, ensure_ascii=False)


def text_of(aid):
    p = SRC.arxiv_pdf(aid, log=log)
    return SRC.pdf_text(p) if p else None


# ---------- step 1: claims ----------
def step_claims(key, tid):
    t = TARGETS[tid]
    text = text_of(t["arxiv"])
    msgs = [{"role": "user", "content": f"=== PAPER ===\n{text}\n\n=== TASK ===\n{CLAIMS_TASK}"}]
    r = S.chat(key, msgs, max_tokens=8000, effort="medium", log=log)
    data = S.parse_json(S.text_of(r))
    data["usage"], data["cost"] = r["usage"], S.cost(r["usage"])
    jsave(tid, "claims.json", data)
    log(f"{tid}: {len(data['claims'])} claims, ${data['cost']:.3f}")


# ---------- step 2: candidate pool ----------
def step_pool(tid, n):
    t, cl = TARGETS[tid], jload(tid, "claims.json")
    queries = [q for c in cl["claims"] for q in c.get("queries", [])]
    cand = {}
    for q in queries:
        res = SRC.arxiv_search(q, max_results=50)
        for rank, p in enumerate(res):
            a = p["arxiv"]
            if not a or a == t["arxiv"]:
                continue
            c = cand.setdefault(a, dict(p, score=0.0, hits=0))
            c["score"] += 1 - rank / 50
            c["hits"] += 1
    ranked = sorted(cand.values(), key=lambda c: -c["score"])
    known_rank = next((i + 1 for i, c in enumerate(ranked) if c["arxiv"] == t["known"]), None)
    pool = ranked[:n]
    injected = False
    if t["known"] not in {c["arxiv"] for c in pool}:
        pool.append(dict(SRC.arxiv_meta(t["known"]), score=0, hits=0, injected=True))
        injected = True
    jsave(tid, "pool.json", {"queries": queries, "n_candidates": len(ranked), "known_rank": known_rank,
                             "injected": injected, "pool": pool})
    log(f"{tid}: {len(queries)} queries, {len(ranked)} arXiv candidates, known paper rank={known_rank}, "
        f"injected={injected}")


# ---------- step 3: fetch full texts ----------
def step_fetch(tids):
    ids = []
    for tid in tids:
        ids.append(TARGETS[tid]["arxiv"])
        ids += [p["arxiv"] for p in jload(tid, "pool.json")["pool"]]
    ids = list(dict.fromkeys(ids))

    def one(a):
        try:
            p = SRC.arxiv_pdf(a, log=log, polite=False)
            return SRC.pdf_text(p) is not None if p else False
        except Exception as e:
            log(f"  {a}: {e}")
            return False
    with cf.ThreadPoolExecutor(4) as ex:  # 4 parallel: 80 PDFs in ~27 s, no 429 seen
        ok = sum(ex.map(one, ids))
    log(f"fetched {ok}/{len(ids)} texts")


# ---------- step 4: one Savant request ----------
def build_context(tid, task=FIND_TASK):
    t, cl = TARGETS[tid], jload(tid, "claims.json")
    pool = [p for p in jload(tid, "pool.json")["pool"]]
    random.Random(tid).shuffle(pool)  # no rank order, so the known paper is not first
    papers, parts = [], []
    tt = text_of(t["arxiv"])
    parts.append(f"=== TARGET: {cl.get('title', '')} (arXiv {t['arxiv']}) ===\n{tt}\n")
    for p in pool:
        txt = text_of(p["arxiv"])
        if not txt or len(txt) < 3000:
            continue
        label = f"P{len(papers) + 1}"
        papers.append(dict(p, label=label))
        parts.append(f"=== {label}: {p.get('title', '')} ({p.get('year')}, arXiv {p['arxiv']}) ===\n{txt}\n")
    claims = "\n".join(f"{c['id']}: {c['claim']}" for c in cl["claims"])
    parts.append(f"=== TARGET CLAIMS ===\n{claims}\n\n=== TASK ===\n{task.format(n=len(papers))}")
    return "\n".join(parts), papers


def step_find(key, tid, variant="full"):
    task, effort, max_tokens = VARIANTS[variant]
    content, papers = build_context(tid, task)
    known = TARGETS[tid]["known"]
    kpos = next((p["label"] for p in papers if p["arxiv"] == known), None)
    log(f"{tid}/{variant}: {len(papers)} papers, ~{len(content) // 4:,} tokens, known paper at {kpos}, effort {effort}")
    r = S.chat(key, [{"role": "user", "content": content}], max_tokens=max_tokens, effort=effort, log=log)
    raw = S.text_of(r)
    open(os.path.join(tdir(tid), f"find_raw{sfx(variant)}.txt"), "w").write(raw)
    data = S.parse_json(raw)
    jsave(tid, f"find{sfx(variant)}.json", {
        "papers": papers, "known_label": kpos, "findings": data.get("findings", []), "variant": variant,
        "effort": effort, "usage": r["usage"], "cost": S.cost(r["usage"]), "seconds": r.get("_seconds"),
        "first": r.get("_first"), "chars": len(content)})
    log(f"{tid}/{variant}: {len(data.get('findings', []))} findings in {r.get('_seconds')}s "
        f"(first reasoning/answer token at {r.get('_first')}), ${S.cost(r['usage']):.3f}, usage {r['usage']}")


# ---------- step 5: code quote check + Snap ----------
_TR = str.maketrans({"’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-"})


def norm(s):
    s = unicodedata.normalize("NFKC", s or "").translate(_TR).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def quote_status(quote, text_n):
    q = norm(quote)
    if len(q.split()) < 5:
        return "short"
    if q in text_n:
        return "exact"
    w = q.split()
    sh = [" ".join(w[i:i + 5]) for i in range(len(w) - 4)]
    hit = sum(1 for s in sh if s in text_n) / len(sh)
    return "near" if hit >= 0.8 else "missing"


def context(quote, text, width=1500):
    w = norm(quote).split()[:8]
    m = re.search(r"\W+".join(map(re.escape, w)), text, re.I) if w else None
    if not m:
        return ""
    return text[max(0, m.start() - width):m.end() + width]


SNAP_Q = {
    "relation": {"type": "choice",
                 "instructions": "How does the OTHER paper's own result relate to the TARGET claim? Judge only from the quotes and contexts.",
                 "criteria": {
                     "contradicts": "The OTHER paper gives evidence or an argument that the TARGET claim is false or its explanation is wrong.",
                     "qualifies": "The OTHER paper shows the TARGET claim fails or changes under other settings, but does not reject it in general.",
                     "supports": "The OTHER paper confirms the TARGET claim with its own evidence.",
                     "unrelated": "The OTHER paper does not speak to this claim."}},
    "own_view": {"type": "noul",
                 "instructions": "Does other_quote state the OTHER paper's own result or position?",
                 "criteria": {"true": "It is the other paper's own finding, argument or conclusion.",
                              "false": "It only restates the TARGET paper or prior work, or states a view the other paper then rejects."}},
}


def step_verify(key, tid, variant="full"):
    t, cl, fd = TARGETS[tid], jload(tid, "claims.json"), jload(tid, f"find{sfx(variant)}.json")
    claims = {c["id"]: c["claim"] for c in cl["claims"]}
    by_label = {p["label"]: p for p in fd["papers"]}
    tt = text_of(t["arxiv"])
    tn = norm(tt)
    texts = {p["label"]: text_of(p["arxiv"]) for p in fd["papers"]}
    norms = {k: norm(v) for k, v in texts.items()}
    rows = []
    for f in fd["findings"]:
        p = by_label.get(f.get("paper"))
        row = dict(f, arxiv=p["arxiv"] if p else None, other_title=p.get("title") if p else None,
                   claim_text=f.get("claim") or claims.get(f.get("claim_id"), ""))
        row["tq"] = quote_status(f.get("target_quote", ""), tn)
        row["oq"] = quote_status(f.get("other_quote", ""), norms[p["label"]]) if p else "bad_paper"
        if row["oq"] == "missing":  # quote exists, but in another paper?
            for k, n in norms.items():
                if quote_status(f.get("other_quote", ""), n) in ("exact", "near"):
                    row["oq"] = f"wrong_paper:{k}"
                    break
        rows.append(row)

    def snap_one(row):
        if row["tq"] not in ("exact", "near") or row["oq"] not in ("exact", "near"):
            return row
        state = {"target_paper": jload(tid, "claims.json").get("title", ""),
                 "target_claim": row["claim_text"],
                 "target_quote": row["target_quote"], "target_context": context(row["target_quote"], tt),
                 "other_paper": row["other_title"], "other_quote": row["other_quote"],
                 "other_context": context(row["other_quote"], texts[row["paper"]])}
        r = SN.decide(key, state, SNAP_Q, log=log)
        a = r["answers"]
        row["snap"] = {"relation": a["relation"]["choice"], "probs": a["relation"]["probabilities"],
                       "own_view": a["own_view"]["noul"], "tokens": r["usage"]["input_tokens"]}
        return row

    with cf.ThreadPoolExecutor(6) as ex:
        rows = list(ex.map(snap_one, rows))
    for r in rows:
        s = r.get("snap")
        conflict = {"contradicts", "qualifies"}
        r["quotes_ok"] = r["tq"] in ("exact", "near") and r["oq"] in ("exact", "near")
        r["snap_agrees"] = bool(s) and s["own_view"] >= 0.5 and (
            s["relation"] == r["relation"] or (s["relation"] in conflict and r["relation"] in conflict))
        r["confirmed"] = r["quotes_ok"] and r["snap_agrees"]
    jsave(tid, f"verified{sfx(variant)}.json", rows)
    log(f"{tid}: {len(rows)} findings, quotes ok {sum(r['quotes_ok'] for r in rows)}, "
        f"confirmed {sum(r['confirmed'] for r in rows)}")


# ---------- step 6: score + report ----------
def step_score(tids, variant="full"):
    lines = [f"# Contra go/no-go test ({variant})", "",
             "| Target | Pool | Known paper: search rank | In Savant output | Quotes OK | Snap agrees | Findings (c/q/s) | Confirmed conflicts | Tokens | Cost |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    detail = []
    for tid in tids:
        t, pl, fd, rows = TARGETS[tid], jload(tid, "pool.json"), jload(tid, f"find{sfx(variant)}.json"), jload(tid, f"verified{sfx(variant)}.json")
        kr = [r for r in rows if r.get("arxiv") == t["known"] and r.get("relation") in ("contradicts", "qualifies")]
        rel = {k: sum(r.get("relation") == k for r in rows) for k in ("contradicts", "qualifies", "supports")}
        conf = [r for r in rows if r["confirmed"] and r.get("relation") in ("contradicts", "qualifies")]
        snap_cost = sum((r.get("snap") or {}).get("tokens", 0) for r in rows) * SN.PRICE_IN / 1e6
        lines.append(f"| {tid} | {len(fd['papers'])} | {pl['known_rank'] or '-'}{' (injected)' if pl['injected'] else ''} "
                     f"| {'yes' if kr else 'NO'} | {'yes' if any(r['quotes_ok'] for r in kr) else '-'} "
                     f"| {'yes' if any(r['snap_agrees'] for r in kr) else '-'} "
                     f"| {rel['contradicts']}/{rel['qualifies']}/{rel['supports']} | {len(conf)} "
                     f"| {fd['usage'].get('prompt_tokens', 0):,} | ${fd['cost'] + snap_cost:.2f} |")
        detail += ["", f"## {tid}: {t['issue']}", ""]
        for r in sorted(rows, key=lambda r: (r.get("relation") != "contradicts", r.get("relation") != "qualifies")):
            s = r.get("snap") or {}
            mark = "KNOWN " if r.get("arxiv") == t["known"] else ""
            detail.append(f"- {mark}**{r.get('relation')}** [{r.get('claim_id')}] {r['claim_text'][:140]}  \n"
                          f"  other: {r.get('other_title')} (arXiv {r.get('arxiv')})  \n"
                          f"  quotes: target={r['tq']} other={r['oq']} | Snap: {s.get('relation', '-')} "
                          f"own_view={s.get('own_view', 0):.2f} | confirmed={r['confirmed']}  \n"
                          f"  > {r.get('other_quote', '')[:400]}")
    open(os.path.join(RUNS, f"REPORT{sfx(variant)}.md"), "w").write("\n".join(lines + detail) + "\n")
    print("\n".join(lines))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("step")
    ap.add_argument("--only", default="")
    ap.add_argument("--key-file", default=os.path.join(SRC.HERE, ".subq_key"))
    ap.add_argument("--n", type=int, default=80)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--variants", default="full", help="comma list of: " + ",".join(VARIANTS))
    a = ap.parse_args()
    tids = a.only.split(",") if a.only else list(TARGETS)
    key = S.get_key(a.key_file) if a.step in ("claims", "find", "verify") else None
    if a.step == "fetch":
        return step_fetch(tids)
    if a.step == "score":
        return step_score(tids, a.variants.split(",")[0])
    jobs = [(t, v) for t in tids for v in a.variants.split(",")]
    fn = {"claims": lambda t, v: step_claims(key, t), "pool": lambda t, v: step_pool(t, a.n),
          "find": lambda t, v: step_find(key, t, v), "verify": lambda t, v: step_verify(key, t, v)}[a.step]
    workers = 1 if a.step == "pool" else a.workers
    with cf.ThreadPoolExecutor(workers) as ex:
        for (tid, v), fut in [(j, ex.submit(fn, *j)) for j in jobs]:
            try:
                fut.result()
            except Exception as e:
                log(f"{tid}: FAILED {e}")


if __name__ == "__main__":
    main()
