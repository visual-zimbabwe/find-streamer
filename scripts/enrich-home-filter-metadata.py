#!/usr/bin/env python3
"""
Enrich static Home catalogs (awards_catalog.js, tv_awards_catalog.js,
defaultMovieWatchlist.js, defaultWatchlist.js) with TMDB `genreIds` and
(for movies) `runtime` in minutes.

Caches responses in scripts/.tmdb_filter_meta_cache.json so re-runs are instant.
"""

import concurrent.futures
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMDB_API_KEY = os.environ.get("TMDB_API_KEY") or "d90e408fc05fa0c35ebbbc220515d376"
CACHE_PATH = os.path.join(ROOT, "scripts", ".tmdb_filter_meta_cache.json")

AWARDS_JS = os.path.join(ROOT, "src", "data", "awards_catalog.js")
AWARDS_JSON = os.path.join(ROOT, "src", "data", "awards_catalog.json")
TV_AWARDS_JS = os.path.join(ROOT, "src", "data", "tv_awards_catalog.js")
TV_AWARDS_JSON = os.path.join(ROOT, "src", "data", "tv_awards_catalog.json")
DEFAULT_MOVIES_JS = os.path.join(ROOT, "src", "lib", "defaultMovieWatchlist.js")
DEFAULT_TV_JS = os.path.join(ROOT, "src", "lib", "defaultWatchlist.js")


def load_cache():
    if os.path.exists(CACHE_PATH):
        with open(CACHE_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_cache(cache):
    tmp = CACHE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False)
    os.replace(tmp, CACHE_PATH)


def parse_js_export(path, prefix):
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    idx = text.find("{")
    end = text.rfind("}")
    if idx < 0 or end < 0:
        raise RuntimeError(f"Could not find JSON object in {path}")
    return json.loads(text[idx : end + 1]), text[:idx], text[end + 1 :]


def write_js_export(path, data, head, tail):
    body = json.dumps(data, indent=2, ensure_ascii=False)
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + body + tail)


def extract_tmdb_ids_from_default_js(path):
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    return sorted({int(m) for m in re.findall(r"tmdbId:\s*(\d+)", text)})


def fetch_one(media_type, tmdb_id):
    url = f"https://api.themoviedb.org/3/{media_type}/{tmdb_id}?api_key={TMDB_API_KEY}&language=en-US"
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            genre_ids = [
                int(g["id"])
                for g in (payload.get("genres") or [])
                if isinstance(g, dict) and g.get("id") is not None
            ]
            runtime = None
            if media_type == "movie":
                rt = payload.get("runtime")
                if isinstance(rt, (int, float)) and rt > 0:
                    runtime = int(round(rt))
            return {"genreIds": genre_ids, "runtime": runtime}
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {"genreIds": [], "runtime": None}
            if e.code == 429:
                time.sleep(1.0 + attempt * 1.5)
                continue
            time.sleep(0.5 * (attempt + 1))
        except Exception:
            time.sleep(0.5 * (attempt + 1))
    return None


def enrich_awards_data(data, cache, media_type):
    updated = 0
    for ceremony in data.get("ceremonies", []):
        for w in ceremony.get("winners", []):
            tid = w.get("tmdbId") or w.get("id")
            if tid is None:
                continue
            meta = cache.get(f"{media_type}:{tid}")
            if not meta:
                continue
            w["genreIds"] = meta.get("genreIds") or []
            if media_type == "movie" and meta.get("runtime") is not None:
                w["runtime"] = meta["runtime"]
            updated += 1
    for w in data.get("allWinners", []):
        tid = w.get("tmdbId") or w.get("id")
        if tid is None:
            continue
        meta = cache.get(f"{media_type}:{tid}")
        if not meta:
            continue
        w["genreIds"] = meta.get("genreIds") or []
        if media_type == "movie" and meta.get("runtime") is not None:
            w["runtime"] = meta["runtime"]
        updated += 1
    return updated


def enrich_default_js(path, cache, media_type):
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()

    # Replace or insert genreIds (and runtime for movies) right after `tmdbId: N,`
    def repl(match):
        full = match.group(0)
        indent = match.group(1)
        tid = int(match.group(2))
        meta = cache.get(f"{media_type}:{tid}")
        if not meta:
            return full
        genre_ids = meta.get("genreIds") or []
        lines = [full]
        lines.append(f"{indent}genreIds: {json.dumps(genre_ids)},")
        if media_type == "movie" and meta.get("runtime") is not None:
            lines.append(f"{indent}runtime: {int(meta['runtime'])},")
        return "\n".join(lines)

    # First strip any previously injected genreIds/runtime lines to stay idempotent
    text = re.sub(r"\n[ \t]*genreIds:\s*\[[^\]]*\],?", "", text)
    text = re.sub(r"\n[ \t]*runtime:\s*\d+,?", "", text)
    text = re.sub(r"^([ \t]*)tmdbId:\s*(\d+),", repl, text, flags=re.MULTILINE)

    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def main():
    cache = load_cache()

    awards_data, awards_head, awards_tail = parse_js_export(AWARDS_JS, "awardsData")
    tv_awards_data, tv_head, tv_tail = parse_js_export(TV_AWARDS_JS, "tvAwardsData")

    targets = set()
    for c in awards_data.get("ceremonies", []):
        for w in c.get("winners", []):
            tid = w.get("tmdbId") or w.get("id")
            if tid:
                targets.add(("movie", int(tid)))
    for w in awards_data.get("allWinners", []):
        tid = w.get("tmdbId") or w.get("id")
        if tid:
            targets.add(("movie", int(tid)))

    for c in tv_awards_data.get("ceremonies", []):
        for w in c.get("winners", []):
            tid = w.get("tmdbId") or w.get("id")
            if tid:
                targets.add(("tv", int(tid)))
    for w in tv_awards_data.get("allWinners", []):
        tid = w.get("tmdbId") or w.get("id")
        if tid:
            targets.add(("tv", int(tid)))

    for tid in extract_tmdb_ids_from_default_js(DEFAULT_MOVIES_JS):
        targets.add(("movie", tid))
    for tid in extract_tmdb_ids_from_default_js(DEFAULT_TV_JS):
        targets.add(("tv", tid))

    missing = [t for t in sorted(targets) if f"{t[0]}:{t[1]}" not in cache]
    print(f"Total unique titles: {len(targets)}, cached: {len(targets) - len(missing)}, to fetch: {len(missing)}", flush=True)

    if missing:
        fetched = 0
        failed = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as ex:
            future_map = {ex.submit(fetch_one, mt, tid): (mt, tid) for (mt, tid) in missing}
            for fut in concurrent.futures.as_completed(future_map):
                mt, tid = future_map[fut]
                res = fut.result()
                if res is not None:
                    cache[f"{mt}:{tid}"] = res
                    fetched += 1
                else:
                    failed += 1
                if (fetched + failed) % 250 == 0:
                    save_cache(cache)
                    print(f"Progress: {fetched + failed}/{len(missing)} (failed={failed})", flush=True)
        save_cache(cache)
        print(f"Fetch complete: fetched={fetched}, failed={failed}", flush=True)

    m_count = enrich_awards_data(awards_data, cache, "movie")
    t_count = enrich_awards_data(tv_awards_data, cache, "tv")
    write_js_export(AWARDS_JS, awards_data, awards_head, awards_tail)
    write_js_export(TV_AWARDS_JS, tv_awards_data, tv_head, tv_tail)
    with open(AWARDS_JSON, "w", encoding="utf-8") as f:
        json.dump(awards_data, f, indent=2, ensure_ascii=False)
    with open(TV_AWARDS_JSON, "w", encoding="utf-8") as f:
        json.dump(tv_awards_data, f, indent=2, ensure_ascii=False)
    enrich_default_js(DEFAULT_MOVIES_JS, cache, "movie")
    enrich_default_js(DEFAULT_TV_JS, cache, "tv")
    print(f"Enriched awards_catalog.{{js,json}} ({m_count} entries), tv_awards_catalog.{{js,json}} ({t_count} entries), and default watchlists.", flush=True)


if __name__ == "__main__":
    main()
