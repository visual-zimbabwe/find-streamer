#!/usr/bin/env python3
"""
Scheduled & Manual Sync Script for Trova Awards Catalog (Movies & TV Shows).

Queries Wikidata SPARQL for newly awarded festival & academy winners across
Global Cinema Honors (56 verified film ceremonies) and Global Television Honors
(26 verified TV ceremonies), resolves new entries via TMDb (direct TMDb ID or
IMDb ID /find fallback), populates Home filter metadata (`genreIds`, `runtime`),
sorts winners by awardYear descending, and writes both `.json` and `.js` in sync:
  - src/data/awards_catalog.json & .js (Global Cinema Honors)
  - src/data/tv_awards_catalog.json & .js (Global Television Honors)
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_PATH = os.path.join(BASE_DIR, "src", "data", "awards_catalog.json")
JS_PATH = os.path.join(BASE_DIR, "src", "data", "awards_catalog.js")
TV_JSON_PATH = os.path.join(BASE_DIR, "src", "data", "tv_awards_catalog.json")
TV_JS_PATH = os.path.join(BASE_DIR, "src", "data", "tv_awards_catalog.js")

TMDB_API_KEY = os.environ.get("TMDB_API_KEY") or "d90e408fc05fa0c35ebbbc220515d376"
WIKIDATA_USER_AGENT = "Trova/1.0 (https://github.com/visual-zimbabwe/find-streamer; juwimana.database@gmail.com)"

# Verified Wikidata award-category QIDs mapped to movie ceremony IDs in Trova
# (56 of 63 Global Cinema Honors ceremonies with verified P166 award entities).
WIKIDATA_MOVIE_CEREMONY_MAP = {
    # Premier Festivals & Academy Awards
    "cannes": "Q179808",                  # Palme d'Or
    "oscars_picture": "Q102427",          # Academy Award for Best Picture
    "oscars_international": "Q105304",    # Academy Award for Best International Feature Film
    "oscars_animated": "Q106800",         # Academy Award for Best Animated Feature
    "oscars_documentary": "Q111332",      # Academy Award for Best Documentary Feature Film
    "golden_globe_drama": "Q1011509",     # Golden Globe Award for Best Motion Picture – Drama
    "golden_globe_comedy": "Q670282",     # Golden Globe Award for Best Motion Picture – Musical or Comedy
    "bafta_film": "Q139184",              # BAFTA Award for Best Film
    "bafta_british": "Q2663714",          # BAFTA Award for Outstanding British Film
    "critics_choice_movie": "Q922299",    # Critics' Choice Movie Award for Best Picture
    "sag_cast": "Q518675",                # SAG Award for Outstanding Performance by a Cast
    "pga_film": "Q5569374",               # PGA Award for Best Theatrical Motion Picture
    "dga_film": "Q5280675",               # DGA Award for Outstanding Directing – Feature Film
    "venice": "Q209459",                  # Golden Lion
    "berlin": "Q2512671",                 # Golden Bear
    "tiff": "Q39087364",                  # TIFF People's Choice Award
    "sundance": "Q3774974",               # Sundance Grand Jury Prize Dramatic
    # European & Critics Honors
    "cesar": "Q645595",                   # César Award for Best Film
    "goya": "Q1467554",                   # Goya Award for Best Film
    "efa": "Q777921",                     # European Film Award for Best Film
    "bifa_film": "Q4835650",              # BIFA for Best British Independent Film
    "nyfcc": "Q1983066",                  # NYFCC Award for Best Film
    "lafca": "Q952914",                   # LAFCA Award for Best Film
    "nsfc": "Q1720784",                   # NSFC Award for Best Film
    "nbr": "Q1789102",                    # NBR Award for Best Film
    "lfcc_film": "Q1388076",              # London Film Critics' Circle Award for Film of the Year
    "kinema_junpo": "Q18388323",          # Kinema Junpo Award for Best Film of the Year
    "spirit_awards": "Q2544844",          # Independent Spirit Award for Best Film
    "gotham_awards": "Q1538768",          # Gotham Independent Film Award for Best Feature
    "david_di_donatello": "Q768476",      # David di Donatello for Best Film
    "deutscher_filmpreis": "Q1204831",    # German Film Award for Best Feature Film
    "guldbagge": "Q382371",               # Guldbagge Award for Best Film
    "bodil": "Q889845",                   # Bodil Award for Best Danish Film
    # Asia, Africa, Americas & Oceania
    "asian_film_awards": "Q4806632",      # Asian Film Award for Best Film
    "japan_academy": "Q378567",           # Japan Academy Film Prize for Picture of the Year
    "blue_dragon": "Q28758354",           # Blue Dragon Film Award for Best Film
    "baeksang_film": "Q65121855",         # Baeksang Arts Award for Best Film
    "golden_horse": "Q5579574",           # Golden Horse Award for Best Feature Film
    "hong_kong_awards": "Q4722629",       # Hong Kong Film Award for Best Film
    "national_film_awards_india": "Q1435633",  # National Film Award for Best Feature Film
    "platino_film": "Q26183882",          # Platino Award for Best Ibero-American Film
    "ariel": "Q2108656",                  # Ariel Award for Best Picture
    "fespaco": "Q3591629",                # Étalon d'Or de Yennenga
    "aacta": "Q3600406",                  # AACTA Award for Best Film
    "aacta_international": "Q4649838",    # AACTA International Award for Best Film
    # International Festivals
    "locarno": "Q1700510",                # Golden Leopard
    "san_sebastian": "Q775086",           # Golden Shell
    "karlovy_vary": "Q2565389",           # Crystal Globe
    "rotterdam": "Q2777961",              # Tiger Award
    "goteborg": "Q124399472",             # Dragon Award Best Nordic Film
    "annecy_animation": "Q30327044",      # Annecy Cristal for a Feature Film
    "tokyo": "Q136471547",                # Tokyo Grand Prix
    "busan_new_currents": "Q109300200",   # New Currents Award
    "mar_del_plata": "Q16529484",         # Astor de Oro for Best Film
    "shanghai": "Q5579507",               # Golden Goblet Award for Best Feature Film
    "sydney_film_fest": "Q137216460",     # Sydney Film Prize
}

# Verified Wikidata award-category QIDs mapped to TV ceremony IDs in Trova
# (26 of 40 Global Television Honors ceremonies with verified P166 award entities).
WIKIDATA_TV_CEREMONY_MAP = {
    "emmy_drama": "Q989438",
    "emmy_comedy": "Q2110156",
    "emmy_limited": "Q20714679",
    "emmy_animation": "Q337926",
    "gg_tv_drama": "Q1255198",
    "gg_tv_comedy": "Q596294",
    "gg_tv_limited": "Q265435",
    "peabody_tv": "Q838121",
    "intl_emmy_drama": "Q16146879",
    "intl_emmy_comedy": "Q10354949",
    "bafta_tv_drama": "Q2925698",
    "bafta_tv_miniseries": "Q96373984",
    "bafta_tv_international": "Q16985329",
    "rts_drama": "Q112762807",
    "aacta_tv_drama": "Q4649829",
    "grimme_preis": "Q472379",
    "deutscher_fernsehpreis": "Q678413",
    "premios_feroz_tv": "Q110413284",
    "premios_ondas_tv": "Q786357",
    "premios_platino_tv": "Q97579368",
    "golden_bell_tv": "Q4896818",
    "critics_choice_tv": "Q3002949",
    "tca_program_of_year": "Q7669624",
    "sag_tv_drama": "Q2530270",
    "wga_pga_tv_drama": "Q17010358",
    "annecy_annie_tv_animation": "Q4769230",
}


def _http_get_json(url, headers, timeout=20, retries=3):
    for attempt in range(retries):
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (429, 502, 503, 504) and attempt < retries - 1:
                time.sleep(1.5 * (attempt + 1))
                continue
            if e.code == 404:
                return None
            print(f"  HTTP {e.code} for {url[:80]}...: {e}", flush=True)
            return None
        except Exception as e:
            if attempt < retries - 1:
                time.sleep(1.0 * (attempt + 1))
                continue
            print(f"  Request error for {url[:80]}...: {e}", flush=True)
            return None
    return None


def query_wikidata_movie_winners(award_qid):
    sparql = f"""
    SELECT DISTINCT ?item ?itemLabel ?date ?tmdbId ?imdbId WHERE {{
      ?item p:P166 ?statement .
      ?statement ps:P166 wd:{award_qid} .
      OPTIONAL {{ ?statement pq:P585 ?date . }}
      OPTIONAL {{ ?item wdt:P4947 ?tmdbId . }}
      OPTIONAL {{ ?item wdt:P345 ?imdbId . }}
      FILTER(BOUND(?tmdbId) || BOUND(?imdbId))
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
    }}
    ORDER BY DESC(?date)
    LIMIT 25
    """
    url = f"https://query.wikidata.org/sparql?query={urllib.parse.quote(sparql)}&format=json"
    data = _http_get_json(
        url,
        headers={
            "User-Agent": WIKIDATA_USER_AGENT,
            "Accept": "application/sparql-results+json",
        },
        timeout=25,
    )
    if not data:
        return []
    return data.get("results", {}).get("bindings", [])


def query_wikidata_tv_winners(award_qid):
    """
    Queries Wikidata SPARQL for TV series winning `award_qid`, handling both:
    - Direct P166 on the TV series
    - P166 on a season/episode rolled up to the parent series via wdt:P179
    """
    sparql = f"""
    SELECT DISTINCT ?series ?seriesLabel ?date ?tmdbId ?imdbId WHERE {{
      {{
        ?series p:P166 ?stmt .
        ?stmt ps:P166 wd:{award_qid} .
        OPTIONAL {{ ?stmt pq:P585 ?date . }}
      }} UNION {{
        ?sub p:P166 ?stmt .
        ?stmt ps:P166 wd:{award_qid} .
        ?sub wdt:P179 ?series .
        OPTIONAL {{ ?stmt pq:P585 ?date . }}
      }}
      ?series wdt:P31/wdt:P279* wd:Q5398426 .
      OPTIONAL {{ ?series wdt:P4983 ?tmdbId . }}
      OPTIONAL {{ ?series wdt:P345 ?imdbId . }}
      FILTER(BOUND(?tmdbId) || BOUND(?imdbId))
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
    }}
    ORDER BY DESC(?date)
    LIMIT 25
    """
    url = f"https://query.wikidata.org/sparql?query={urllib.parse.quote(sparql)}&format=json"
    data = _http_get_json(
        url,
        headers={
            "User-Agent": WIKIDATA_USER_AGENT,
            "Accept": "application/sparql-results+json",
        },
        timeout=25,
    )
    if not data:
        return []
    return data.get("results", {}).get("bindings", [])


def fetch_tmdb_movie(tmdb_id):
    url = f"https://api.themoviedb.org/3/movie/{tmdb_id}?api_key={TMDB_API_KEY}&language=en-US"
    return _http_get_json(url, headers={"User-Agent": "Trova/1.0", "Accept": "application/json"}, timeout=15)


def find_tmdb_movie_by_imdb(imdb_id):
    url = f"https://api.themoviedb.org/3/find/{imdb_id}?api_key={TMDB_API_KEY}&external_source=imdb_id"
    data = _http_get_json(url, headers={"User-Agent": "Trova/1.0", "Accept": "application/json"}, timeout=15)
    if not data:
        return None
    movie_results = data.get("movie_results") or []
    if movie_results and movie_results[0].get("id"):
        return fetch_tmdb_movie(int(movie_results[0]["id"]))
    return None


def fetch_tmdb_tv(tmdb_id):
    url = f"https://api.themoviedb.org/3/tv/{tmdb_id}?api_key={TMDB_API_KEY}&language=en-US"
    return _http_get_json(url, headers={"User-Agent": "Trova/1.0", "Accept": "application/json"}, timeout=15)


def find_tmdb_tv_by_imdb(imdb_id):
    url = f"https://api.themoviedb.org/3/find/{imdb_id}?api_key={TMDB_API_KEY}&external_source=imdb_id"
    data = _http_get_json(url, headers={"User-Agent": "Trova/1.0", "Accept": "application/json"}, timeout=15)
    if not data:
        return None
    tv_results = data.get("tv_results") or []
    if tv_results and tv_results[0].get("id"):
        return fetch_tmdb_tv(int(tv_results[0]["id"]))
    for ep in data.get("tv_episode_results") or []:
        show_id = ep.get("show_id")
        if show_id:
            return fetch_tmdb_tv(int(show_id))
    return None


def _extract_genre_ids(tmdb_obj):
    if isinstance(tmdb_obj.get("genres"), list):
        return [int(g["id"]) for g in tmdb_obj["genres"] if isinstance(g, dict) and g.get("id") is not None]
    if isinstance(tmdb_obj.get("genre_ids"), list):
        return [int(g) for g in tmdb_obj["genre_ids"] if isinstance(g, int)]
    return []


def _extract_runtime(tmdb_obj):
    rt = tmdb_obj.get("runtime")
    if isinstance(rt, (int, float)) and rt > 0:
        return int(round(rt))
    return None


def _parse_year_int(val):
    s = str(val or "").strip()
    if len(s) >= 4 and s[:4].isdigit():
        return int(s[:4])
    return 0


def _load_catalog_preserving_js_metadata(json_path, js_path):
    """
    Loads catalog from json_path and merges any existing `genreIds`/`runtime`
    metadata from js_path (if present) so Home filter metadata is never wiped.
    """
    with open(json_path, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    if os.path.exists(js_path):
        with open(js_path, "r", encoding="utf-8") as f:
            text = f.read()
        idx = text.find("{")
        end = text.rfind("}")
        if idx >= 0 and end > idx:
            js_data = json.loads(text[idx : end + 1])
            meta_by_id = {}
            for w in js_data.get("allWinners", []):
                tid = w.get("tmdbId") or w.get("id")
                if tid is None:
                    continue
                entry = {}
                if isinstance(w.get("genreIds"), list):
                    entry["genreIds"] = w["genreIds"]
                if isinstance(w.get("runtime"), (int, float)) and w["runtime"] > 0:
                    entry["runtime"] = int(round(w["runtime"]))
                if entry:
                    meta_by_id[int(tid)] = entry

            if meta_by_id:
                for c in catalog.get("ceremonies", []):
                    for w in c.get("winners", []):
                        tid = w.get("tmdbId") or w.get("id")
                        if tid is not None and int(tid) in meta_by_id:
                            m = meta_by_id[int(tid)]
                            if "genreIds" not in w and "genreIds" in m:
                                w["genreIds"] = m["genreIds"]
                            if "runtime" not in w and "runtime" in m:
                                w["runtime"] = m["runtime"]
                for w in catalog.get("allWinners", []):
                    tid = w.get("tmdbId") or w.get("id")
                    if tid is not None and int(tid) in meta_by_id:
                        m = meta_by_id[int(tid)]
                        if "genreIds" not in w and "genreIds" in m:
                            w["genreIds"] = m["genreIds"]
                        if "runtime" not in w and "runtime" in m:
                            w["runtime"] = m["runtime"]

    return catalog


def _sort_ceremony_winners(winners):
    winners.sort(
        key=lambda w: (
            -_parse_year_int(w.get("awardYear") or w.get("year")),
            int(w.get("position") or 99),
            -float(w.get("ratingValue") or 0),
        )
    )


def _sort_all_winners(all_winners):
    all_winners.sort(
        key=lambda w: (
            -len(w.get("awards") or []),
            -float(w.get("ratingValue") or 0),
            -_parse_year_int(w.get("year") or w.get("awardYear")),
        )
    )


def sync_movie_catalog(dry_run=False):
    if not os.path.exists(JSON_PATH):
        print(f"Movie awards catalog file not found: {JSON_PATH}")
        return 0

    catalog = _load_catalog_preserving_js_metadata(JSON_PATH, JS_PATH)
    ceremonies_map = {c["id"]: c for c in catalog.get("ceremonies", [])}
    all_winners_map = {int(w["id"]): w for w in catalog.get("allWinners", []) if w.get("id") is not None}

    current_year = time.gmtime().tm_year
    new_winners_added = 0

    for ceremony_id, award_qid in WIKIDATA_MOVIE_CEREMONY_MAP.items():
        ceremony = ceremonies_map.get(ceremony_id)
        if not ceremony:
            continue

        existing_film_ids = {int(w["id"]) for w in ceremony.get("winners", []) if w.get("id") is not None}
        award_name = ceremony.get("awardName") or ceremony["name"]
        print(f"[Movies] Checking {ceremony['name']} (Wikidata {award_qid})...", flush=True)

        bindings = query_wikidata_movie_winners(award_qid)
        time.sleep(0.35)

        ceremony_added = 0
        for b in bindings:
            tmdb_id_str = (b.get("tmdbId", {}).get("value") or "").strip()
            imdb_id_str = (b.get("imdbId", {}).get("value") or "").strip()

            movie_data = None
            if tmdb_id_str.isdigit():
                if int(tmdb_id_str) in existing_film_ids:
                    continue
                movie_data = fetch_tmdb_movie(int(tmdb_id_str))
            elif imdb_id_str.startswith("tt"):
                movie_data = find_tmdb_movie_by_imdb(imdb_id_str)

            if not movie_data or not movie_data.get("id"):
                continue

            tmdb_id = int(movie_data["id"])
            if tmdb_id in existing_film_ids:
                continue

            poster_path = movie_data.get("poster_path")
            if not poster_path:
                continue

            rel_date = movie_data.get("release_date") or ""
            rel_year = _parse_year_int(rel_date)
            date_str = (b.get("date", {}).get("value") or "").strip()
            award_year_int = _parse_year_int(date_str) or rel_year

            # Reject invalid/impossible award years (e.g. bad Wikidata qualifier)
            if award_year_int < 1920 or award_year_int > current_year + 1:
                continue
            if rel_year > 0 and award_year_int < rel_year - 1:
                continue

            award_year = str(award_year_int)
            backdrop_path = movie_data.get("backdrop_path")
            vote_avg = round(float(movie_data.get("vote_average") or 0), 2)
            orig_lang = (movie_data.get("original_language") or "").lower().strip()
            genre_ids = _extract_genre_ids(movie_data)
            runtime = _extract_runtime(movie_data)

            winner_record = {
                "id": tmdb_id,
                "tmdbId": tmdb_id,
                "mediaType": "movie",
                "title": movie_data.get("title") or "",
                "originalTitle": movie_data.get("original_title") or "",
                "year": rel_date[:4] if len(rel_date) >= 4 else award_year,
                "originalLanguage": orig_lang,
                "originalLanguageCode": orig_lang,
                "posterUrl": f"https://image.tmdb.org/t/p/w500{poster_path}",
                "backdropUrl": f"https://image.tmdb.org/t/p/original{backdrop_path}" if backdrop_path else None,
                "rating": f"{round(vote_avg, 1)}/10" if vote_avg > 0 else "NR",
                "ratingValue": vote_avg,
                "voteCount": movie_data.get("vote_count") or 0,
                "overview": movie_data.get("overview") or "",
                "releaseDate": rel_date,
                "awardYear": award_year,
                "award": award_name,
                "position": 1,
                "ceremonyId": ceremony_id,
                "ceremonyName": ceremony["name"],
                "director": "",
                "genreIds": genre_ids,
            }
            if runtime is not None:
                winner_record["runtime"] = runtime

            ceremony["winners"].append(winner_record)
            existing_film_ids.add(tmdb_id)
            ceremony_added += 1

            if tmdb_id not in all_winners_map:
                all_winners_map[tmdb_id] = {
                    **winner_record,
                    "awards": [],
                }
            else:
                # Ensure existing entry retains/gains genreIds & runtime
                if "genreIds" not in all_winners_map[tmdb_id] and genre_ids:
                    all_winners_map[tmdb_id]["genreIds"] = genre_ids
                if "runtime" not in all_winners_map[tmdb_id] and runtime is not None:
                    all_winners_map[tmdb_id]["runtime"] = runtime

            existing_ceremony_awards = {
                (a.get("ceremonyId"), str(a.get("year") or ""))
                for a in all_winners_map[tmdb_id].get("awards", [])
            }
            if (ceremony_id, award_year) not in existing_ceremony_awards:
                all_winners_map[tmdb_id]["awards"].append({
                    "ceremonyId": ceremony_id,
                    "ceremonyName": ceremony["name"],
                    "award": award_name,
                    "year": award_year,
                    "position": 1,
                })

            new_winners_added += 1
            print(f"  + Added movie winner: {winner_record['title']} ({award_year})", flush=True)

        if ceremony_added > 0:
            _sort_ceremony_winners(ceremony["winners"])
            ceremony["winnersCount"] = len(ceremony["winners"])

    if new_winners_added > 0:
        if dry_run:
            print(f"[DRY RUN] Movie sync found {new_winners_added} new winners (no files written).", flush=True)
            return new_winners_added

        all_winners_list = list(all_winners_map.values())
        _sort_all_winners(all_winners_list)

        catalog["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        catalog["totalUniqueWinners"] = len(all_winners_list)
        catalog["allWinners"] = all_winners_list

        with open(JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(catalog, f, indent=2, ensure_ascii=False)

        with open(JS_PATH, "w", encoding="utf-8") as f:
            f.write(
                "export const awardsData = "
                + json.dumps(catalog, indent=2, ensure_ascii=False)
                + ";\nexport default awardsData;\n"
            )

        print(f"Movie sync complete: {new_winners_added} new winners added.", flush=True)
    else:
        print("Movie sync complete: Catalog is already up to date.", flush=True)

    return new_winners_added


def sync_tv_catalog(dry_run=False):
    if not os.path.exists(TV_JSON_PATH):
        print(f"TV awards catalog file not found: {TV_JSON_PATH}")
        return 0

    catalog = _load_catalog_preserving_js_metadata(TV_JSON_PATH, TV_JS_PATH)
    ceremonies_map = {c["id"]: c for c in catalog.get("ceremonies", [])}
    all_winners_map = {int(w["id"]): w for w in catalog.get("allWinners", []) if w.get("id") is not None}

    current_year = time.gmtime().tm_year
    new_winners_added = 0

    for ceremony_id, award_qid in WIKIDATA_TV_CEREMONY_MAP.items():
        ceremony = ceremonies_map.get(ceremony_id)
        if not ceremony:
            continue

        existing_tv_ids = {int(w["id"]) for w in ceremony.get("winners", []) if w.get("id") is not None}
        print(f"[TV] Checking {ceremony['name']} (Wikidata {award_qid})...", flush=True)

        bindings = query_wikidata_tv_winners(award_qid)
        time.sleep(0.35)

        ceremony_added = 0
        for b in bindings:
            tmdb_id_str = (b.get("tmdbId", {}).get("value") or "").strip()
            imdb_id_str = (b.get("imdbId", {}).get("value") or "").strip()

            tv_data = None
            if tmdb_id_str.isdigit():
                if int(tmdb_id_str) in existing_tv_ids:
                    continue
                tv_data = fetch_tmdb_tv(int(tmdb_id_str))
            elif imdb_id_str.startswith("tt"):
                tv_data = find_tmdb_tv_by_imdb(imdb_id_str)

            if not tv_data or not tv_data.get("id"):
                continue

            tmdb_id = int(tv_data["id"])
            if tmdb_id in existing_tv_ids:
                continue

            poster_path = tv_data.get("poster_path")
            if not poster_path:
                continue

            rel_date = tv_data.get("first_air_date") or tv_data.get("release_date") or ""
            rel_year = _parse_year_int(rel_date)
            date_str = (b.get("date", {}).get("value") or "").strip()
            award_year_int = _parse_year_int(date_str) or rel_year

            if award_year_int < 1945 or award_year_int > current_year + 1:
                continue
            if rel_year > 0 and award_year_int < rel_year - 1:
                continue

            award_year = str(award_year_int)
            backdrop_path = tv_data.get("backdrop_path")
            vote_avg = round(float(tv_data.get("vote_average") or 0), 2)
            orig_lang = (tv_data.get("original_language") or "").lower().strip()
            genre_ids = _extract_genre_ids(tv_data)

            winner_record = {
                "id": tmdb_id,
                "tmdbId": tmdb_id,
                "mediaType": "tv",
                "title": tv_data.get("name") or tv_data.get("title") or "",
                "originalTitle": tv_data.get("original_name") or tv_data.get("original_title") or "",
                "year": rel_date[:4] if len(rel_date) >= 4 else award_year,
                "originalLanguage": orig_lang,
                "originalLanguageCode": orig_lang,
                "posterUrl": f"https://image.tmdb.org/t/p/w500{poster_path}",
                "backdropUrl": f"https://image.tmdb.org/t/p/original{backdrop_path}" if backdrop_path else None,
                "rating": f"{round(vote_avg, 1)}/10" if vote_avg > 0 else "NR",
                "ratingValue": vote_avg,
                "voteCount": tv_data.get("vote_count") or 0,
                "overview": tv_data.get("overview") or "",
                "releaseDate": rel_date,
                "awardYear": award_year,
                "award": ceremony.get("awardName", ""),
                "position": 1,
                "ceremonyId": ceremony_id,
                "ceremonyName": ceremony["name"],
                "genreIds": genre_ids,
            }

            ceremony["winners"].append(winner_record)
            existing_tv_ids.add(tmdb_id)
            ceremony_added += 1

            if tmdb_id not in all_winners_map:
                all_winners_map[tmdb_id] = {
                    **winner_record,
                    "awards": [],
                }
            else:
                if "genreIds" not in all_winners_map[tmdb_id] and genre_ids:
                    all_winners_map[tmdb_id]["genreIds"] = genre_ids

            existing_ceremony_awards = {
                (a.get("ceremonyId"), str(a.get("year") or ""))
                for a in all_winners_map[tmdb_id].get("awards", [])
            }
            if (ceremony_id, award_year) not in existing_ceremony_awards:
                all_winners_map[tmdb_id]["awards"].append({
                    "ceremonyId": ceremony_id,
                    "ceremonyName": ceremony["name"],
                    "award": ceremony.get("awardName", ""),
                    "year": award_year,
                    "position": 1,
                })

            new_winners_added += 1
            print(f"  + Added TV winner: {winner_record['title']} ({award_year})", flush=True)

        if ceremony_added > 0:
            _sort_ceremony_winners(ceremony["winners"])
            ceremony["winnersCount"] = len(ceremony["winners"])

    if new_winners_added > 0:
        if dry_run:
            print(f"[DRY RUN] TV sync found {new_winners_added} new winners (no files written).", flush=True)
            return new_winners_added

        all_winners_list = list(all_winners_map.values())
        _sort_all_winners(all_winners_list)

        catalog["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        catalog["totalUniqueWinners"] = len(all_winners_list)
        catalog["allWinners"] = all_winners_list

        with open(TV_JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(catalog, f, indent=2, ensure_ascii=False)

        with open(TV_JS_PATH, "w", encoding="utf-8") as f:
            f.write(
                "export const tvAwardsData = "
                + json.dumps(catalog, indent=2, ensure_ascii=False)
                + ";\nexport default tvAwardsData;\n"
            )

        print(f"TV sync complete: {new_winners_added} new winners added.", flush=True)
    else:
        print("TV sync complete: Catalog is already up to date.", flush=True)

    return new_winners_added


def main():
    parser = argparse.ArgumentParser(description="Sync Trova Global Cinema & TV Honors from Wikidata + TMDb.")
    parser.add_argument("--dry-run", action="store_true", help="Query and print new winners without modifying files.")
    parser.add_argument("--movies-only", action="store_true", help="Only sync Global Cinema Honors (movies).")
    parser.add_argument("--tv-only", action="store_true", help="Only sync Global Television Honors (TV).")
    args = parser.parse_args()

    if not args.tv_only:
        sync_movie_catalog(dry_run=args.dry_run)
    if not args.movies_only:
        sync_tv_catalog(dry_run=args.dry_run)


if __name__ == "__main__":
    main()
