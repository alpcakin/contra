"""Paper sources: Semantic Scholar search, arXiv PDF download, PDF -> text. All results are cached."""
import hashlib
import html
import json
import threading
import os
import random
import re
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(HERE, "cache")
UA = "contra-research-test/0.1 (python urllib)"
S2 = "https://api.semanticscholar.org/graph/v1"
_last_arxiv = [0.0]


def _get(url, data=None, tries=14, log=print):
    for attempt in range(tries):
        req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code not in (429, 500, 502, 503, 504):
                raise
        except Exception as e:  # network
            log(f"  net error {e}")
        log(f"  retry {attempt + 1}: {url[:80]}")
        time.sleep(min(60, 3 * 2 ** attempt) + random.random() * 3)
    raise RuntimeError(f"failed: {url[:120]}")


def _cached_json(kind, key, fn):
    path = os.path.join(CACHE, kind, hashlib.sha1(key.encode()).hexdigest()[:16] + ".json")
    if os.path.exists(path):
        return json.load(open(path))
    val = fn()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(val, open(path, "w"))
    return val


def s2_search(query, limit=100):
    """Relevance search. Returns [{title, year, citationCount, arxiv}] in rank order."""
    def go():
        q = urllib.parse.urlencode({"query": query, "limit": limit,
                                    "fields": "title,year,citationCount,externalIds"})
        raw = _get(f"{S2}/paper/search?{q}")
        out = []
        for p in json.loads(raw).get("data", []) if raw else []:
            out.append({"title": p.get("title") or "", "year": p.get("year"),
                        "citations": p.get("citationCount") or 0,
                        "arxiv": (p.get("externalIds") or {}).get("ArXiv")})
        return out
    return _cached_json("s2search", query + f"|{limit}", go)


def s2_meta(arxiv_ids):
    def go():
        body = json.dumps({"ids": [f"arXiv:{a}" for a in arxiv_ids]}).encode()
        raw = _get(f"{S2}/paper/batch?fields=title,year,citationCount", data=body)
        res = {}
        for a, p in zip(arxiv_ids, json.loads(raw)):
            if p:
                res[a] = {"title": p.get("title") or "", "year": p.get("year"), "citations": p.get("citationCount") or 0}
        return res
    return _cached_json("s2meta", ",".join(arxiv_ids), go)


_lock = threading.Lock()
ARXIV_API = "https://export.arxiv.org/api/query"
_STOP = set("a an the of for and or in on to with by from is are does do via under than as at its it".split())


def _arxiv_wait():
    """arXiv asks for at most one request every 3 seconds."""
    with _lock:
        wait = 3.0 - (time.time() - _last_arxiv[0])
        if wait > 0:
            time.sleep(wait)
        _last_arxiv[0] = time.time()


def _arxiv_query(params, kind, key):
    def go():
        _arxiv_wait()
        raw = _get(f"{ARXIV_API}?{urllib.parse.urlencode(params)}")
        x = raw.decode("utf-8", "replace") if raw else ""
        out = []
        for e in re.findall(r"<entry>(.*?)</entry>", x, re.S):
            m = re.search(r"<id>https?://arxiv.org/abs/([^<]+)</id>", e)
            if not m:
                continue
            t = re.search(r"<title>(.*?)</title>", e, re.S)
            y = re.search(r"<published>(\d{4})", e)
            out.append({"arxiv": re.sub(r"v\d+$", "", m.group(1)),
                        "title": html.unescape(" ".join(t.group(1).split())) if t else "",
                        "year": int(y.group(1)) if y else None, "citations": None})
        return out
    return _cached_json(kind, key, go)


def arxiv_search(query, max_results=50):
    """Relevance search on arXiv. All words first (AND); if that finds few papers, any word (OR)."""
    words = [w for w in re.findall(r"[A-Za-z0-9]+", query) if w.lower() not in _STOP][:8]
    if not words:
        return []
    res = []
    for op in ("AND", "OR"):
        sq = f" {op} ".join(f"all:{w}" for w in words)
        seen = {r["arxiv"] for r in res}
        res += [r for r in _arxiv_query({"search_query": sq, "max_results": max_results, "sortBy": "relevance"},
                                        "axsearch", sq + f"|{max_results}") if r["arxiv"] not in seen]
        if len(res) >= 20:
            break
    return res


def arxiv_meta(aid):
    r = _arxiv_query({"id_list": aid, "max_results": 1}, "axmeta", aid)
    return r[0] if r else {"arxiv": aid, "title": "", "year": None}


def arxiv_pdf(aid, log=print, polite=True):
    path = os.path.join(CACHE, "pdf", aid.replace("/", "_") + ".pdf")
    if os.path.exists(path):
        return path
    if polite:
        _arxiv_wait()
    raw = _get(f"https://arxiv.org/pdf/{aid}", log=log)
    if not raw or not raw.startswith(b"%PDF"):
        return None
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "wb").write(raw)
    return path


_REF = re.compile(r"^\s*(references|bibliography|literature cited)\s*$", re.I | re.M)
_APP = re.compile(r"^\s*((appendix|appendices|supplementary material)\b.*|[A-Z](\.\d+)?\.?\s+[A-Z][A-Za-z\-]+(\s+[A-Za-z\-]+){1,7})\s*$", re.M)


def strip_references(t):
    """Drop the reference list. Keep an appendix that follows it."""
    m = None
    for m in _REF.finditer(t):
        pass  # take the last 'References' heading
    if not m:
        return t
    tail = t[m.end():]
    a = _APP.search(tail)
    return t[:m.start()] + ("\n" + tail[a.start():] if a else "")


def pdf_text(pdf_path, max_chars=160_000):
    import pymupdf
    tpath = pdf_path.replace("/pdf/", "/txt/").replace(".pdf", ".txt")
    if os.path.exists(tpath):
        return open(tpath).read()
    doc = pymupdf.open(pdf_path)
    t = "\n".join(page.get_text("text") for page in doc)
    t = re.sub(r"(\w)-\n(\w)", r"\1\2", t)       # join words split at line end
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    t = strip_references(t)[:max_chars]
    os.makedirs(os.path.dirname(tpath), exist_ok=True)
    open(tpath, "w").write(t)
    return t
