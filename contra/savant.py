"""Minimal SubQ Savant client. Standard library only."""
import json
import os
import random
import time
import urllib.error
import urllib.request

URL = os.environ.get("SUBQ_URL", "https://api.subq.ai/v1/chat/completions")
MODEL = os.environ.get("SUBQ_MODEL", "subq-savant-1.4")

# USD per 1M tokens (published prices after the free period).
PRICE_IN, PRICE_CACHED, PRICE_OUT = 0.10, 0.01, 0.50


def get_key(key_file=None):
    if os.environ.get("SUBQ_API_KEY"):
        return os.environ["SUBQ_API_KEY"].strip()
    if key_file:
        with open(os.path.expanduser(key_file)) as f:
            return f.read().strip()
    raise SystemExit("No API key. Set SUBQ_API_KEY or pass --key-file.")


def cost(usage):
    """Cost in USD from a usage block. Cached tokens are counted at the cached price."""
    pt = usage.get("prompt_tokens", 0)
    ct = (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0) or 0
    ot = usage.get("completion_tokens", 0)
    return ((pt - ct) * PRICE_IN + ct * PRICE_CACHED + ot * PRICE_OUT) / 1e6


def _read_stream(r, t0=None):
    """Collect an SSE stream into the shape of a normal (non-stream) response."""
    content, reasoning_chars, usage, finish = [], 0, {}, None
    t0 = t0 or time.time()
    first = {}
    for raw in r:
        line = raw.decode("utf-8", "replace").strip()
        if not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            break
        ev = json.loads(data)
        if ev.get("usage"):
            usage = ev["usage"]
        for ch in ev.get("choices") or []:
            d = ch.get("delta") or {}
            if d.get("content"):
                first.setdefault("content", round(time.time() - t0, 1))
                content.append(d["content"])
            if d.get("reasoning"):
                first.setdefault("reasoning", round(time.time() - t0, 1))
                reasoning_chars += len(d["reasoning"])
            finish = ch.get("finish_reason") or finish
    return {"choices": [{"message": {"role": "assistant", "content": "".join(content)}, "finish_reason": finish}],
            "usage": usage, "_reasoning_chars": reasoning_chars, "_first": first}


def chat(key, messages, max_tokens=32000, effort="high", log=print, tries=5):
    """Streams the answer, so long requests keep the connection busy."""
    body = json.dumps({"model": MODEL, "messages": messages, "max_tokens": max_tokens,
                       "reasoning_effort": effort, "stream": True,
                       "stream_options": {"include_usage": True}}).encode()
    for attempt in range(tries):
        req = urllib.request.Request(URL, data=body, headers={
            "Authorization": "Bearer " + key, "Content-Type": "application/json"})
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=900) as r:
                out = _read_stream(r, t0)
            if not out["usage"] and not out["choices"][0]["message"]["content"]:
                raise RuntimeError("empty stream")
            out["_seconds"] = round(time.time() - t0, 1)
            return out
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:600]
            log(f"  HTTP {e.code}: {detail}")
            if e.code < 500 and e.code != 429:
                raise RuntimeError(f"Request rejected: HTTP {e.code} {detail}")
        except Exception as e:  # network, timeout
            log(f"  network error: {e}")
        wait = min(240, 15 * 2 ** attempt) + random.random() * 5
        log(f"  retry in {wait:.0f}s")
        time.sleep(wait)
    raise RuntimeError("API failed after retries")


def text_of(resp):
    return resp["choices"][0]["message"].get("content") or ""


def parse_json(text):
    """Take the first JSON object or array in the text (tolerates ``` fences)."""
    t = text.strip()
    if "```" in t:
        import re
        m = re.search(r"```(?:json)?\s*(.*?)```", t, re.S)
        if m:
            t = m.group(1)
    starts = [i for i in (t.find("{"), t.find("[")) if i >= 0]
    if not starts:
        raise ValueError("no JSON in answer")
    s = min(starts)
    end = max(t.rfind("}"), t.rfind("]"))
    try:
        return json.loads(t[s:end + 1])
    except json.JSONDecodeError:
        pass
    try:
        return json.loads(repair(t[s:end + 1]))
    except json.JSONDecodeError:
        return salvage(t[s:])


def repair(t):
    """Fix wrong closing brackets (a common model slip in long JSON): close what is open, drop extras."""
    out, stack, ins, esc = [], [], False, False
    pair = {"{": "}", "[": "]"}
    for ch in t:
        if ins:
            out.append(ch)
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                ins = False
            continue
        if ch == '"':
            ins = True
        elif ch in pair:
            stack.append(pair[ch])
        elif ch in "]}":
            if ch not in stack:
                continue  # an extra closer: drop it
            while stack and stack[-1] != ch:
                out.append(stack.pop())  # close what the model forgot
            stack.pop()
        out.append(ch)
    out.extend(reversed(stack))
    return "".join(out)


def salvage(t):
    """Recover a cut-off answer: keep top-level string fields and every complete item of each list."""
    import re
    dec = json.JSONDecoder()
    out = {}
    for m in re.finditer(r'"(\w+)"\s*:\s*', t):
        k, pos = m.group(1), m.end()
        if k in out:
            continue
        if t[pos:pos + 1] == "[":
            items, p = [], pos + 1
            while True:
                while p < len(t) and t[p] in " \n\r\t,":
                    p += 1
                if p >= len(t) or t[p] == "]":
                    break
                try:
                    obj, p = dec.raw_decode(t, p)
                except json.JSONDecodeError:
                    break
                items.append(obj)
            if items:
                out[k] = items
                out["_salvaged"] = True
        elif t[pos:pos + 1] == '"' and m.start() < 400:
            try:
                out[k], _ = dec.raw_decode(t, pos)
            except json.JSONDecodeError:
                pass
    if not out:
        raise ValueError("no JSON in answer")
    return out


def ask_json(key, messages, max_tokens=100000, effort="high", log=print, tries=3):
    """chat() + parse_json(), with a retry when the reasoning used the whole output budget."""
    for attempt in range(tries):
        r = chat(key, messages, max_tokens=max_tokens, effort=effort, log=log)
        try:
            d = parse_json(text_of(r))
            d["_usage"] = r.get("usage")
            return d
        except ValueError as e:
            log(f"  no usable JSON ({e}); finish={r['choices'][0].get('finish_reason')}; retrying")
            max_tokens = min(int(max_tokens * 1.3), 128000)
    raise RuntimeError("no usable answer after retries")
