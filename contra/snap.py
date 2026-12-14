"""Minimal SubQ Snap (Decisions API) client. Standard library only."""
import json
import os
import random
import time
import urllib.error
import urllib.request

URL = os.environ.get("SNAP_URL", "https://api.subq.ai/v1/systemone")
MODEL = os.environ.get("SNAP_MODEL", "subq-snap-latest")
PRICE_IN = 0.04  # USD per 1M input tokens; output is free


def decide(key, state, questions, tries=6, log=print):
    """state: str or JSON value. questions: {name: {type, instructions, criteria}}. Returns the full response."""
    body = json.dumps({"model": MODEL, "state": state, "questions": questions}).encode()
    for attempt in range(tries):
        req = urllib.request.Request(URL, data=body, headers={
            "Authorization": "Bearer " + key, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:400]
            log(f"  Snap HTTP {e.code}: {detail}")
            if e.code < 500 and e.code != 429:
                raise RuntimeError(f"Snap rejected: HTTP {e.code} {detail}")
        except Exception as e:  # network, timeout
            log(f"  Snap network error: {e}")
        time.sleep(min(60, 4 * 2 ** attempt) + random.random() * 2)
    raise RuntimeError("Snap failed after retries")
