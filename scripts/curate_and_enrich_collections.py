#!/usr/bin/env python3
"""
Trova Franchises Curation & Enrichment Pipeline

Builds a verified, adult-free, non-franchise-free, metadata-enriched
`collection_movies.json` from TMDB collection and movie metadata.

Key guarantees:
1. ZERO pornographic / XXX / softcore / sexploitation / hentai entries.
2. Rigorous franchise vs non-franchise filtering:
   - Removes dissolved/404 TMDB collections.
   - Cleans member movies (drops video=True DVD compilations, unreleased/TBA
     placeholders, making-of/recap extras, adult/softcore parts) and requires
     >= 2 valid released feature films.
   - Removes short-film collections (< 45m runtime), TV specials, OVAs,
     anime recap compilations, stand-up/concert/stage/fashion/stunt DVDs,
     and non-franchise documentary/archival/propaganda compilations.
3. Classifies every kept franchise into one of 6 canonical types:
   - franchise, saga, trilogy, series, anthology, duology
4. Tags every kept franchise with its geographic region (including Nordic,
   North America, UK & Ireland, Western Europe, Eastern Europe, East Asia,
   South Asia, Southeast Asia, Latin America, Oceania, Middle East & Africa,
   International) using TMDB origin_country / production_countries / language.
5. Enriches each movie & collection with additive, backward-compatible fields:
   - movie: genre_ids, original_language
   - collection: franchise_type, region, popularity_score, origin_countries,
     avg_runtime
6. Outputs a detailed JSON & console audit report.

Usage:
  python3 scripts/curate_and_enrich_collections.py
  python3 scripts/curate_and_enrich_collections.py --refresh-collections
  python3 scripts/curate_and_enrich_collections.py --refresh-movie-meta
"""

import argparse
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed

TMDB_API_KEY = "d90e408fc05fa0c35ebbbc220515d376"
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_PATH = os.path.join(BASE_DIR, "collection_movies.json")
COL_CACHE_PATH = os.path.join(BASE_DIR, "scripts", ".tmdb_collection_cache.json")
META_CACHE_PATH = os.path.join(BASE_DIR, "scripts", ".tmdb_movie_meta_cache.json")
REPORT_PATH = os.path.join(BASE_DIR, "scripts", "curation_audit_report.json")

# Release cutoff: movies released after this with < 10 votes are treated as unreleased TBA
RELEASE_CUTOFF_DATE = "2026-12-31"
RECENT_RELEASE_THRESHOLD = "2026-04-01"

# ─── Flagship / Iconic Global Franchises ─────────────────────────────────────

POPULAR_FRANCHISE_KEYWORDS = [
    "star wars", "the lord of the rings", "lord of the rings", "harry potter",
    "the godfather", "godfather", "the dark knight", "dark knight",
    "indiana jones", "james bond", "mission: impossible", "mission impossible",
    "pirates of the caribbean", "toy story", "jurassic park", "alien",
    "the matrix", "matrix", "back to the future", "fast & furious",
    "fast and the furious", "john wick", "spider-man", "the avengers",
    "avengers", "dune", "batman", "shrek", "despicable me", "the hunger games",
    "hunger games", "blade runner", "planet of the apes", "rocky", "creed",
    "bourne", "transformers", "mad max", "scream", "halloween", "die hard",
    "avatar", "twilight", "ice age", "how to train your dragon", "kung fu panda",
    "the incredibles", "incredibles", "cars", "knives out", "deadpool",
    "guardians of the galaxy", "thor", "captain america", "iron man", "x-men",
    "terminator", "predator", "ghostbusters", "jumanji", "rambo", "ocean's",
    "the conjuring", "conjuring", "saw", "evil dead", "a quiet place",
    "godzilla", "monsterverse", "top gun", "bad boys", "lethal weapon",
    "beverly hills cop", "men in black", "monsters, inc.", "finding nemo",
    "paddington", "kingsman", "wolverine", "spider-verse", "middle earth",
    "dc extended universe", "national treasure", "percy jackson", "maze runner",
    "divergent", "the chronicles of narnia", "blade", "robocop", "austin powers",
    "the hangover", "final destination", "insidious", "the purge",
    "paranormal activity", "rush hour", "the hobbit", "frozen", "the lion king",
    "sonic the hedgehog", "venom", "ant-man", "doctor strange", "black panther",
    "the mummy", "resident evil", "underworld", "friday the 13th",
    "a nightmare on elm street", "child's play", "the expendables", "taken",
    "the equalizer", "pitch perfect", "bridget jones", "the pink panther",
    "star trek", "karate kid", "ghost in the shell", "evangelion", "ip man",
]

# ─── Adult / XXX / Pornographic / Softcore / Sexploitation / Hentai Gates ────

# Hard TMDB keywords that unequivocally indicate pornographic / softcore / hentai / sexploitation
HARD_ADULT_TMDB_KEYWORDS = {
    "softcore", "hardcore", "hentai", "sexploitation", "pink film", "pinku eiga",
    "roman porno", "unsimulated sex", "adult film", "x-rated", "nunsploitation",
    "nazisploitation", "nudie cutie", "roughie", "pornographic video",
    "porn", "pornographic", "erotica", "sex fantasy",
}

# "pornography" keyword appears on a few mainstream thrillers/horrors about the industry
PORNOGRAPHY_KW_ALLOWLIST_IDS = {
    387618,   # 8MM Collection (Nicolas Cage thriller)
    950289,   # X Collection (Ti West A24 horror trilogy: X, Pearl, MaXXXine)
    703277,   # Unna Collection (German crime-comedy trilogy: Bang Boom Bang)
    838244,   # Greetings Collection (Brian De Palma comedies)
}

# Hard collection name / overview regex for porn / XXX / softcore / sexploitation
HARD_ADULT_NAME_RE = re.compile(
    r"\b("
    r"porn|porno|pornograph\w*|xxx|hentai|softcore|hardcore|erotica|"
    r"sexploitation|nazisploitation|nunsploitation|pink film|pinku|roman porno|"
    r"emmanuelle|emanuelle|story of o|bilitis|caligula|lady chatterley|"
    r"urotsukid\w*|x-rated|rape zombie|raped by an angel|joys of torture|"
    r"schoolgirl report|ilsa|she wolf of the ss|tensión sexual|tension sexual|"
    r"sex and zen|eleven days, eleven nights|my cousin the sexologist|"
    r"bullets, bombs, and babes|sex files|femalien|poscoito|kamasutra|"
    r"kama sutra|deep throat|debbie does|red shoe diaries|playboy|penthouse|"
    r"hustler|nymphomaniac|365 days|gabriel's inferno|malizia|zero woman|"
    r"the cheerleaders|big bad mama|9½ weeks|9 1/2 weeks|nine 1/2 weeks"
    r")\b",
    re.I,
)

# Explicit verified adult / softcore / sexploitation collection IDs
ADULT_BLOCKLIST_IDS = {
    113592,   # Urotsukidōji Collection (hentai)
    119240,   # The Joys of Torture Collection (Japanese pink/eroguro)
    121195,   # 9½ Weeks Collection (erotic softcore)
    123249,   # Ilsa, She Wolf of the SS Collection (Nazisploitation)
    221910,   # Raped by an Angel Collection (HK Category III sexploitation)
    227140,   # Black Emanuelle Collection (softcore sexploitation)
    256374,   # Zero Woman Collection (Japanese softcore exploitation)
    258664,   # Nymphomaniac Collection (explicit unsimulated sex)
    304809,   # Schoolgirl Report Collection (German sexploitation)
    308153,   # The Cheerleaders Collection (1970s sexploitation)
    363386,   # Rape Zombie Series (Japanese hardcore exploitation)
    395591,   # Sex And Zen Collection (HK Category III softcore)
    661152,   # Emmanuelle Collection (softcore erotic)
    720067,   # Eleven Days, Eleven Nights Collection (Joe D'Amato softcore)
    725980,   # Malizia Collection (Italian erotic)
    729322,   # Gabriel's Inferno Collection (erotic softcore)
    736172,   # Bullets, Bombs, and Babes Collection (softcore B-movies)
    777106,   # X-Rated Collection (pornography)
    829561,   # 365 Days Collection (erotic BDSM softcore)
    908211,   # Tensión sexual - Colección (erotic softcore)
    929008,   # Flesh Collection (sexploitation)
    993037,   # Big Bad Mama Collection (sexploitation)
    1110078,  # The Story of O Collection (BDSM softcore)
    1309436,  # My Cousin the Sexologist – Collection (Italian softcore)
}

# ─── Non-Franchise Detection Gates ───────────────────────────────────────────

# Collection names that clearly denote non-franchise bundles/compilations/shorts/specials
NON_FRANCHISE_NAME_RE = re.compile(
    r"\b("
    r"short film|shorts|tv specials?|ovas? & specials?|ova collection|"
    r"oav collection|box ?set|making of|behind the scenes|100 years of olympic|"
    r"savage x fenty|exhibition on screen|reel rock|nitro circus|"
    r"trapped in the closet|les enfoirés|les duos impossibles|franck dubosc|"
    r"everyone loves mickey|new zealand - home of middle-earth|"
    r"histoire\(s\) du cinéma|why we fight|magick lantern cycle|"
    r"cremaster cycle|my hand outstretched|persian series|the hire|"
    r"robot chicken|our gang: the mgm|cky collection|the bodin’s|the bodin's|"
    r"true justice|rebel highway|they love each other|24 hour television|"
    r"garfield tv specials|pixar short|oats studios|dogville shorts|"
    r"team thor|i am groot|marcel the shell|don't hug me i'm scared|"
    r"the chubbchubbs|prep & landing|thumbs! collection|the adventures of tintin"
    r")\b",
    re.I,
)

# "(Compilation)" in name or explicit compilation collections (excluding Åsa-Nisse 1059770)
COMPILATION_NAME_RE = re.compile(r"\(compilation\)|\bcompilation\b|\brecap\b", re.I)
COMPILATION_ALLOWLIST_IDS = {
    1059770,  # Åsa-Nisse Compilation (actually 23 Swedish feature comedy films, ~89m each)
}

# Verified non-franchise collection IDs (anime recap compilations, clip shows, stand-up, etc.)
NON_FRANCHISE_BLOCKLIST_IDS = {
    19262,    # Trapped in the Closet (music video chapters)
    44937,    # The Bodin's Collection (stage comedy recordings)
    53043,    # The Magick Lantern Cycle (experimental shorts)
    93671,    # CKY Collection (skate/stunt tapes)
    93788,    # Prep & Landing Collection (22m TV shorts)
    95051,    # The Up Collection (TV documentary series)
    100415,   # Thumbs! Collection (29m spoof shorts)
    109701,   # Histoire(s) du Cinéma (video essays)
    113589,   # The Hire (9m BMW commercials)
    126678,   # The Atomic Bomb Collection (dissolved non-franchise)
    141748,   # Robot Chicken: Star Wars Collection (TV specials)
    142717,   # The Cremaster Cycle (avant-garde art films)
    158365,   # Why We Fight (WWII propaganda documentaries)
    208602,   # That's Entertainment Collection (MGM clip compilations)
    284151,   # Battlestar Galactica (Original) Collection (TV episode compilation cuts)
    302331,   # LEGO Star Wars Collection (22m TV specials)
    305576,   # Robot Chicken DC Comics Collection (TV specials)
    383987,   # Attack on Titan Collection (anime TV recap compilations)
    412482,   # My Hand Outstretched... (18 experimental shorts)
    444485,   # Death Note Relight Collection (anime TV recap compilations)
    540583,   # Haikyu!! Collection (anime TV recap compilations)
    563999,   # Our Gang: The MGM talkies (58 short reels)
    737558,   # Everyone Loves Mickey, Donald, Goofy (DVD cartoon compilations)
    873202,   # 24 Hour Television Specials (TV specials)
    873383,   # Doraemon Short Film Collection (short films)
    958273,   # Persian Series (2m experimental shorts)
    973563,   # Nitro Circus Collection (stunt DVDs)
    1035073,  # Exhibition on Screen Collection (museum art exhibition docs)
    1036047,  # Les duos impossibles de Jérémy Ferrari (comedy galas)
    1059888,  # Savage X Fenty Collection (fashion shows)
    1085468,  # They Love Each Other collection (video compilations)
    1170580,  # New Zealand - Home of Middle-earth (tourism promo videos)
    1214258,  # Digimon Adventure (Short Film) Collection (short films)
    1346407,  # Garfield TV Specials Collection (TV specials)
    1373903,  # Oats Studios Shorts Collection (short films)
    1380450,  # Dogville Shorts Collection (short films)
    1404869,  # True Justice (TV episodes repackaged as DVDs)
    1405790,  # Rebel Highway Series (TV movie anthology showcase)
    1418563,  # 100 Years of Olympic Films (archival Olympic documentaries)
    1443836,  # Naruto OVA Collection (OVAs)
    1472561,  # Les enfoirés (charity concerts)
    1488518,  # Urusei Yatsura OVAs & Specials Collection (OVAs & specials)
    1509904,  # Reel Rock (climbing festival tour DVDs)
    1544712,  # Chainsaw Man Collection (anime TV recap compilations)
    1565118,  # Demon Slayer: Kimetsu no Yaiba (Compilation) Collection (recaps)
    1661679,  # The Adventures of Tintin (24m TV episodes)
    1681043,  # Pixar Short Film Collection (DVD short compilations)
    1687362,  # Franck Dubosc (stand-up comedy specials)
}

# TMDB keywords on representative movie that denote non-franchise formats
NON_FRANCHISE_TMDB_KEYWORDS = {
    "stand-up comedy", "comedy special", "concert film", "video essay",
    "recorded live",
}

# Movie-level title regex for bonus/compilation/making-of entries inside a real franchise
IN_COLLECTION_JUNK_MOVIE_RE = re.compile(
    r"\b("
    r"making of|behind the scenes|box ?set|complete collection|trilogy pack|"
    r"double feature|triple feature|featurette|recap|compilation|"
    r"special edition .* arc part|bonus disc|deleted scenes"
    r")\b",
    re.I,
)

# ─── Franchise Type Classification ───────────────────────────────────────────

# Known cinematic anthologies (standalone stories linked by theme/creator/world)
ANTHOLOGY_KEYWORDS_RE = re.compile(
    r"\b("
    r"anthology|three colours|three colors|cornetto|vengeance trilogy|"
    r"dollars trilogy|man with no name|v/h/s|cloverfield|tales from the crypt|"
    r"creepshow|abcs of death|trilogy of terror|depression trilogy|koker|"
    r"three mothers|eastrail 177|twilight zone|monty python|"
    r"national lampoon|thematic trilogy|loosely connected|"
    r"standalone stories|unrelated stories|spiritual successor|"
    r"oslo trilogy|apocalypse trilogy|faith trilogy|silence of god|"
    r"red riding|small axe|fear street|all hallows' eve|southbound|"
    r"masters of horror|hammer house|carry on"
    r")\b",
    re.I,
)

# Curated anthology collection IDs verified directly against TMDB collection cache
ANTHOLOGY_COLLECTION_IDS = {
    131,      # Three Colors Collection
    115142,   # Tales from the Crypt Collection
    188458,   # Trilogy of Terror Collection
    960149,   # Karnstein (Hammer) Collection
}

SAGA_GENRE_IDS = {14, 878, 12, 36, 10752, 28, 18}  # Fantasy, Sci-Fi, Adventure, History, War, Action, Drama
EPISODIC_SERIES_GENRE_IDS = {35, 80, 9648, 27, 10751, 16}  # Comedy, Crime, Mystery, Horror, Family, Animation

# ─── Region Mapping ──────────────────────────────────────────────────────────

COUNTRY_TO_REGION = {
    # Nordic
    "DK": "Nordic", "FI": "Nordic", "IS": "Nordic", "NO": "Nordic", "SE": "Nordic",
    # North America
    "US": "North America", "CA": "North America",
    # UK & Ireland
    "GB": "UK & Ireland", "IE": "UK & Ireland",
    # Western Europe
    "FR": "Western Europe", "DE": "Western Europe", "IT": "Western Europe",
    "ES": "Western Europe", "NL": "Western Europe", "BE": "Western Europe",
    "AT": "Western Europe", "CH": "Western Europe", "PT": "Western Europe",
    "LU": "Western Europe", "MC": "Western Europe", "LI": "Western Europe",
    "AD": "Western Europe", "MT": "Western Europe", "GR": "Western Europe",
    "CY": "Western Europe",
    # Eastern Europe
    "RU": "Eastern Europe", "PL": "Eastern Europe", "CZ": "Eastern Europe",
    "SK": "Eastern Europe", "HU": "Eastern Europe", "RO": "Eastern Europe",
    "BG": "Eastern Europe", "UA": "Eastern Europe", "BY": "Eastern Europe",
    "RS": "Eastern Europe", "HR": "Eastern Europe", "SI": "Eastern Europe",
    "BA": "Eastern Europe", "ME": "Eastern Europe", "MK": "Eastern Europe",
    "AL": "Eastern Europe", "EE": "Eastern Europe", "LV": "Eastern Europe",
    "LT": "Eastern Europe", "MD": "Eastern Europe", "GE": "Eastern Europe",
    "AM": "Eastern Europe", "AZ": "Eastern Europe", "SU": "Eastern Europe",
    "XC": "Eastern Europe", "YU": "Eastern Europe", "XG": "Eastern Europe",
    "KZ": "Eastern Europe", "UZ": "Eastern Europe",
    # East Asia
    "JP": "East Asia", "KR": "East Asia", "CN": "East Asia", "HK": "East Asia",
    "TW": "East Asia", "MO": "East Asia", "MN": "East Asia", "KP": "East Asia",
    # South Asia
    "IN": "South Asia", "PK": "South Asia", "BD": "South Asia", "LK": "South Asia",
    "NP": "South Asia", "BT": "South Asia", "AF": "South Asia", "MV": "South Asia",
    # Southeast Asia
    "TH": "Southeast Asia", "ID": "Southeast Asia", "VN": "Southeast Asia",
    "PH": "Southeast Asia", "MY": "Southeast Asia", "SG": "Southeast Asia",
    "KH": "Southeast Asia", "LA": "Southeast Asia", "MM": "Southeast Asia",
    "BN": "Southeast Asia",
    # Latin America
    "MX": "Latin America", "BR": "Latin America", "AR": "Latin America",
    "CO": "Latin America", "CL": "Latin America", "PE": "Latin America",
    "VE": "Latin America", "EC": "Latin America", "UY": "Latin America",
    "PY": "Latin America", "BO": "Latin America", "CU": "Latin America",
    "DO": "Latin America", "PR": "Latin America", "GT": "Latin America",
    "CR": "Latin America", "PA": "Latin America", "HN": "Latin America",
    "SV": "Latin America", "NI": "Latin America", "JM": "Latin America",
    "TT": "Latin America", "HT": "Latin America", "BZ": "Latin America",
    # Oceania
    "AU": "Oceania", "NZ": "Oceania", "FJ": "Oceania", "PG": "Oceania",
    # Middle East & Africa
    "TR": "Middle East & Africa", "IL": "Middle East & Africa",
    "IR": "Middle East & Africa", "EG": "Middle East & Africa",
    "SA": "Middle East & Africa", "AE": "Middle East & Africa",
    "LB": "Middle East & Africa", "JO": "Middle East & Africa",
    "SY": "Middle East & Africa", "IQ": "Middle East & Africa",
    "MA": "Middle East & Africa", "TN": "Middle East & Africa",
    "DZ": "Middle East & Africa", "ZA": "Middle East & Africa",
    "NG": "Middle East & Africa", "KE": "Middle East & Africa",
    "GH": "Middle East & Africa", "SN": "Middle East & Africa",
    "ET": "Middle East & Africa", "CM": "Middle East & Africa",
    "CI": "Middle East & Africa", "TZ": "Middle East & Africa",
    "UG": "Middle East & Africa", "ZW": "Middle East & Africa",
    "PS": "Middle East & Africa", "KW": "Middle East & Africa",
    "QA": "Middle East & Africa", "BH": "Middle East & Africa",
    "OM": "Middle East & Africa", "YE": "Middle East & Africa",
    "LY": "Middle East & Africa", "SD": "Middle East & Africa",
}

LANGUAGE_TO_REGION_FALLBACK = {
    "sv": "Nordic", "da": "Nordic", "no": "Nordic", "nb": "Nordic",
    "nn": "Nordic", "fi": "Nordic", "is": "Nordic",
    "ja": "East Asia", "ko": "East Asia", "zh": "East Asia", "cn": "East Asia",
    "hi": "South Asia", "ta": "South Asia", "te": "South Asia", "ml": "South Asia",
    "kn": "South Asia", "bn": "South Asia", "mr": "South Asia", "pa": "South Asia",
    "ur": "South Asia",
    "th": "Southeast Asia", "id": "Southeast Asia", "vi": "Southeast Asia",
    "tl": "Southeast Asia", "ms": "Southeast Asia",
    "fr": "Western Europe", "de": "Western Europe", "it": "Western Europe",
    "nl": "Western Europe", "el": "Western Europe", "ca": "Western Europe",
    "ru": "Eastern Europe", "pl": "Eastern Europe", "cs": "Eastern Europe",
    "sk": "Eastern Europe", "hu": "Eastern Europe", "ro": "Eastern Europe",
    "uk": "Eastern Europe", "sr": "Eastern Europe", "hr": "Eastern Europe",
    "bg": "Eastern Europe", "et": "Eastern Europe", "lv": "Eastern Europe",
    "lt": "Eastern Europe", "ka": "Eastern Europe",
    "tr": "Middle East & Africa", "ar": "Middle East & Africa",
    "fa": "Middle East & Africa", "he": "Middle East & Africa",
    "pt": "Latin America", "es": "Latin America",
    "en": "North America",
}


# ─── Network & Cache Helpers ─────────────────────────────────────────────────

def load_json_cache(path):
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            print(f"Warning: Failed to load {path} ({e}), starting fresh.")
    return {}


def save_json_cache(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f)


def fetch_collection(cid):
    url = f"https://api.themoviedb.org/3/collection/{cid}?api_key={TMDB_API_KEY}"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "TrovaCurator/2.0"})
            with urllib.request.urlopen(req, timeout=8) as res:
                return json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {"_error": 404}
            if e.code == 429:
                time.sleep(1.0 + attempt)
                continue
            time.sleep(0.4)
        except Exception:
            time.sleep(0.4)
    return {"_error": "timeout"}


def fetch_movie_meta(mid):
    url = (
        f"https://api.themoviedb.org/3/movie/{mid}"
        f"?api_key={TMDB_API_KEY}&append_to_response=keywords"
    )
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "TrovaCurator/2.0"})
            with urllib.request.urlopen(req, timeout=8) as res:
                d = json.loads(res.read().decode("utf-8"))
                return {
                    "id": d.get("id"),
                    "title": d.get("title"),
                    "adult": bool(d.get("adult", False)),
                    "video": bool(d.get("video", False)),
                    "status": d.get("status"),
                    "runtime": d.get("runtime"),
                    "original_language": d.get("original_language"),
                    "origin_country": d.get("origin_country") or [],
                    "production_countries": [
                        c.get("iso_3166_1")
                        for c in (d.get("production_countries") or [])
                        if c.get("iso_3166_1")
                    ],
                    "genres": [
                        g.get("id") for g in (d.get("genres") or []) if g.get("id")
                    ],
                    "belongs_to_collection": (
                        (d.get("belongs_to_collection") or {}).get("id")
                    ),
                    "keywords": [
                        k.get("name", "").lower()
                        for k in (d.get("keywords", {}).get("keywords") or [])
                        if k.get("name")
                    ],
                    "vote_count": d.get("vote_count", 0),
                    "vote_average": d.get("vote_average", 0.0),
                    "popularity": d.get("popularity", 0.0),
                }
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {"_error": 404}
            if e.code == 429:
                time.sleep(1.0 + attempt)
                continue
            time.sleep(0.4)
        except Exception:
            time.sleep(0.4)
    return {"_error": "timeout"}


# ─── Classification & Scoring Helpers ────────────────────────────────────────

def is_flagship_franchise(name_lower):
    return any(kw in name_lower for kw in POPULAR_FRANCHISE_KEYWORDS)


def resolve_region(origin_countries, production_countries, primary_lang):
    for code in origin_countries or []:
        region = COUNTRY_TO_REGION.get(code)
        if region:
            return region
    for code in production_countries or []:
        region = COUNTRY_TO_REGION.get(code)
        if region:
            return region
    if primary_lang and primary_lang in LANGUAGE_TO_REGION_FALLBACK:
        return LANGUAGE_TO_REGION_FALLBACK[primary_lang]
    return "International"


def classify_franchise_type(cid, name, overview, parts, genre_ids, total_votes, max_votes, rep_keywords):
    """
    Classify a verified franchise into one of 6 canonical types:
    - anthology: Standalone stories sharing a theme, creator, or universe
    - duology: Exactly 2 released films forming a 2-part story
    - trilogy: Exactly 3 released films forming a 3-part arc
    - franchise: Expansive multi-era blockbuster IP (4+ films, flagship or high global votes)
    - saga: Multi-chapter epic serialized arc (4+ films, epic/saga/chronicles continuity)
    - series: Ongoing episodic films (4+ films, procedural/comedy/episodic installments)
    """
    n = len(parts)
    name_lower = name.lower()
    ov_lower = (overview or "").lower()
    kws = set(rep_keywords or [])

    # 1. Explicit anthology detection (curated IDs, explicit anthology name/overview)
    flagship = is_flagship_franchise(name_lower)
    if (
        cid in ANTHOLOGY_COLLECTION_IDS
        or "anthology" in name_lower
        or ANTHOLOGY_KEYWORDS_RE.search(name_lower)
        or (
            not flagship
            and (
                "anthology" in ov_lower
                or "loosely connected" in ov_lower
                or "unrelated stories" in ov_lower
                or "standalone stories" in ov_lower
                or "thematic trilogy" in ov_lower
            )
        )
    ):
        return "anthology"

    # 2. Exact 2-part or 3-part stories
    if n == 2:
        return "duology"
    if n == 3:
        return "trilogy"

    # 3. 4+ films: distinguish franchise vs saga vs series

    # Expansive multi-era blockbuster IP
    if (
        "universe" in name_lower
        or "franchise" in name_lower
        or flagship
        or total_votes >= 12000
        or max_votes >= 5000
    ):
        return "franchise"

    # Multi-chapter epic / continuous narrative saga
    gset = set(genre_ids or [])
    if (
        "saga" in name_lower
        or "chronicles" in name_lower
        or (4 <= n <= 8 and bool(gset & SAGA_GENRE_IDS) and not (gset <= EPISODIC_SERIES_GENRE_IDS))
    ):
        return "saga"

    # Ongoing episodic film series
    return "series"


def compute_popularity_score(name, parts, total_votes, max_votes, max_pop, avg_rating):
    """
    Deterministic composite score (0-3000+) for fast 'Popular' ranking in UI.
    Combines flagship recognition, global vote volume, TMDB popularity, and rating.
    """
    name_lower = name.lower()
    flagship_bonus = 0.0
    for idx, kw in enumerate(POPULAR_FRANCHISE_KEYWORDS):
        if kw in name_lower:
            flagship_bonus = max(200.0, 1200.0 - idx * 8.0)
            break

    vote_score = math.log10(max(total_votes, 1)) * 180.0 + math.log10(max(max_votes, 1)) * 90.0
    pop_score = min(max_pop, 250.0) * 1.5
    rating_score = (avg_rating or 0.0) * 25.0
    count_score = min(len(parts), 12) * 8.0

    return round(flagship_bonus + vote_score + pop_score + rating_score + count_score, 1)


def is_released_feature_part(part):
    """Verify an individual movie part inside a collection is a valid released film."""
    if part.get("adult") is True or part.get("softcore") is True:
        return False, "adult_part"
    if part.get("video") is True:
        return False, "video_compilation_part"

    title = part.get("title") or part.get("original_title") or ""
    if IN_COLLECTION_JUNK_MOVIE_RE.search(title):
        return False, "junk_title_part"

    rd = (part.get("release_date") or "").strip()
    vc = int(part.get("vote_count") or 0)
    if not rd:
        return False, "unreleased_no_date"
    if rd > RELEASE_CUTOFF_DATE:
        return False, "unreleased_future_date"
    if rd > RECENT_RELEASE_THRESHOLD and vc < 5:
        return False, "unreleased_unverified_recent"
    return True, None


def check_adult_collection(cid, name, overview, parts, rep_meta):
    """Returns (is_adult: bool, reason: str | None)."""
    if cid in ADULT_BLOCKLIST_IDS:
        return True, "adult_blocklist"
    if any(p.get("adult") is True or p.get("softcore") is True for p in parts):
        return True, "adult_tmdb_flag"
    if rep_meta.get("adult") is True:
        return True, "adult_live_movie_flag"

    kws = set(rep_meta.get("keywords") or [])
    if kws & HARD_ADULT_TMDB_KEYWORDS:
        return True, "adult_tmdb_keyword"
    if "pornography" in kws and cid not in PORNOGRAPHY_KW_ALLOWLIST_IDS:
        return True, "adult_pornography_keyword"

    if HARD_ADULT_NAME_RE.search(name or ""):
        return True, "adult_name_match"
    if HARD_ADULT_NAME_RE.search(overview or ""):
        # Double-check overview match isn't a false positive on mainstream non-adult titles
        ov_matches = set(m.lower() for m in HARD_ADULT_NAME_RE.findall(overview or ""))
        hard_ov = ov_matches - {"playboy", "penthouse", "hardcore"}
        if hard_ov:
            return True, "adult_overview_match"

    return False, None


def check_non_franchise_collection(cid, name, overview, raw_parts, clean_parts, rep_meta):
    """Returns (is_non_franchise: bool, reason: str | None)."""
    if cid in NON_FRANCHISE_BLOCKLIST_IDS:
        return True, "non_franchise_blocklist"

    if NON_FRANCHISE_NAME_RE.search(name or ""):
        return True, "non_franchise_name_pattern"

    if cid not in COMPILATION_ALLOWLIST_IDS and COMPILATION_NAME_RE.search(name or ""):
        return True, "non_franchise_compilation_name"

    # Majority of raw parts are video=True (DVD compilations / stage / box sets)
    if raw_parts:
        video_count = sum(1 for p in raw_parts if p.get("video") is True)
        if video_count / len(raw_parts) >= 0.5:
            return True, "non_franchise_video_compilation"

    # Short films / TV specials / OVAs (< 45 minutes representative runtime)
    rt = rep_meta.get("runtime")
    if isinstance(rt, (int, float)) and 0 < rt < 45:
        return True, "non_franchise_short_runtime"

    # Non-franchise TMDB keywords (stand-up, concerts, fashion shows, music videos)
    kws = set(rep_meta.get("keywords") or [])
    if kws & NON_FRANCHISE_TMDB_KEYWORDS:
        return True, "non_franchise_tmdb_keyword"
    if "short film" in kws and (not rt or rt < 60):
        return True, "non_franchise_short_keyword"
    if "compilation" in kws and not is_flagship_franchise((name or "").lower()):
        return True, "non_franchise_compilation_keyword"

    # Pure Documentary-only collections (not narrative movie franchises)
    all_part_genres = set()
    for p in clean_parts:
        for g in (p.get("genre_ids") or []):
            all_part_genres.add(g)
    if all_part_genres and all_part_genres <= {99, 10770, 10402, 36, 10752} and 99 in all_part_genres:
        # Keep iconic acclaimed documentary trilogies? No — user wants real movie franchises,
        # not documentary compilations/series.
        return True, "non_franchise_documentary_series"

    # Pure TV-Movie-only collections with low credibility (TV episode packs / telefilm anthologies)
    tv_movie_parts = sum(1 for p in clean_parts if 10770 in (p.get("genre_ids") or []))
    if tv_movie_parts == len(clean_parts) and len(clean_parts) >= 4:
        max_v = max((int(p.get("vote_count") or 0) for p in clean_parts), default=0)
        if max_v < 200:
            return True, "non_franchise_tv_movie_pack"

    return False, None


# ─── Main Pipeline ───────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Curate and enrich Trova franchises dataset.")
    parser.add_argument("--refresh-collections", action="store_true", help="Refresh all collections from live TMDB API")
    parser.add_argument("--refresh-movie-meta", action="store_true", help="Refresh representative movie metadata from live TMDB API")
    parser.add_argument("--dry-run", action="store_true", help="Run audit without writing collection_movies.json")
    args = parser.parse_args()

    print("=" * 68)
    print("Trova Franchises: Rigorous Curation, Verification & Enrichment")
    print("=" * 68)

    with open(JSON_PATH, "r", encoding="utf-8") as f:
        raw_movies = json.load(f)

    cols_by_id = defaultdict(list)
    for m in raw_movies:
        c = m.get("collection")
        if c and c.get("id"):
            cols_by_id[c["id"]].append(m)

    initial_movie_count = len(raw_movies)
    initial_col_count = len(cols_by_id)
    print(f"Loaded {initial_movie_count:,} movies across {initial_col_count:,} unique collections.")

    # 1. Load / refresh TMDB collection cache
    col_cache = load_json_cache(COL_CACHE_PATH)
    cids = sorted(cols_by_id.keys())
    to_fetch_cols = cids if args.refresh_collections else [cid for cid in cids if str(cid) not in col_cache]

    if to_fetch_cols:
        print(f"Fetching {len(to_fetch_cols):,} collections from live TMDB API...")
        t0 = time.time()
        done = 0
        with ThreadPoolExecutor(max_workers=25) as ex:
            futs = {ex.submit(fetch_collection, cid): cid for cid in to_fetch_cols}
            for fut in as_completed(futs):
                cid = futs[fut]
                col_cache[str(cid)] = fut.result()
                done += 1
                if done % 300 == 0 or done == len(to_fetch_cols):
                    save_json_cache(COL_CACHE_PATH, col_cache)
                    print(f"  Collections fetched: {done}/{len(to_fetch_cols)} ({time.time() - t0:.1f}s)", flush=True)
        print("Collection cache updated.")

    # 2. Load / refresh representative movie metadata cache (for origin_country, runtime, keywords)
    meta_cache = load_json_cache(META_CACHE_PATH)
    rep_ids = {}
    for cid in cids:
        cdata = col_cache.get(str(cid), {})
        parts = cdata.get("parts") or cols_by_id[cid]
        if parts:
            best = max(parts, key=lambda x: (int(x.get("vote_count") or 0), float(x.get("popularity") or 0)))
            rep_ids[cid] = best["id"]

    to_fetch_meta = (
        list(set(rep_ids.values()))
        if args.refresh_movie_meta
        else [mid for mid in set(rep_ids.values()) if str(mid) not in meta_cache]
    )
    if to_fetch_meta:
        print(f"Fetching {len(to_fetch_meta):,} representative movies from live TMDB API...")
        t0 = time.time()
        done = 0
        with ThreadPoolExecutor(max_workers=25) as ex:
            futs = {ex.submit(fetch_movie_meta, mid): mid for mid in to_fetch_meta}
            for fut in as_completed(futs):
                mid = futs[fut]
                meta_cache[str(mid)] = fut.result()
                done += 1
                if done % 300 == 0 or done == len(to_fetch_meta):
                    save_json_cache(META_CACHE_PATH, meta_cache)
                    print(f"  Movies fetched: {done}/{len(to_fetch_meta)} ({time.time() - t0:.1f}s)", flush=True)
        print("Movie metadata cache updated.")

    # 3. Apply curation gates
    discard_counts = Counter()
    discard_samples = defaultdict(list)
    part_removal_counts = Counter()
    kept_collections = []

    for cid in cids:
        cdata = col_cache.get(str(cid))
        fallback_name = cols_by_id[cid][0]["collection"]["name"]

        if not cdata or cdata.get("_error"):
            reason = "dissolved_on_tmdb"
            discard_counts[reason] += 1
            if len(discard_samples[reason]) < 15:
                discard_samples[reason].append({"id": cid, "name": fallback_name})
            continue

        c_name = (cdata.get("name") or fallback_name).strip()
        c_overview = cdata.get("overview") or ""
        raw_parts = cdata.get("parts") or []
        rep_meta = meta_cache.get(str(rep_ids.get(cid, "")), {})
        if rep_meta.get("_error"):
            rep_meta = {}

        # Gate A: Zero-tolerance Adult / XXX / Softcore / Hentai / Sexploitation
        is_adult, adult_reason = check_adult_collection(cid, c_name, c_overview, raw_parts, rep_meta)
        if is_adult:
            discard_counts[adult_reason] += 1
            if len(discard_samples[adult_reason]) < 15:
                discard_samples[adult_reason].append({"id": cid, "name": c_name})
            continue

        # Gate B: Clean member movies inside the collection
        clean_parts = []
        seen_part_ids = set()
        for p in raw_parts:
            pid = p.get("id")
            if not pid or pid in seen_part_ids:
                continue
            ok, part_reason = is_released_feature_part(p)
            if not ok:
                part_removal_counts[part_reason] += 1
                continue
            seen_part_ids.add(pid)
            clean_parts.append(p)

        if len(clean_parts) < 2:
            reason = "single_film_or_unreleased"
            discard_counts[reason] += 1
            if len(discard_samples[reason]) < 15:
                discard_samples[reason].append({"id": cid, "name": c_name, "raw_parts": len(raw_parts), "clean_parts": len(clean_parts)})
            continue

        # Gate C: Rigorous Franchise vs Non-Franchise filter
        is_non_f, non_f_reason = check_non_franchise_collection(cid, c_name, c_overview, raw_parts, clean_parts, rep_meta)
        if is_non_f:
            discard_counts[non_f_reason] += 1
            if len(discard_samples[non_f_reason]) < 15:
                discard_samples[non_f_reason].append({"id": cid, "name": c_name, "parts": len(clean_parts)})
            continue

        # Gate D: Artwork & quality credibility
        has_col_art = bool(cdata.get("poster_path") or cdata.get("backdrop_path"))
        has_part_art = any(bool(p.get("poster_path")) for p in clean_parts)
        if not (has_col_art and has_part_art):
            reason = "missing_artwork"
            discard_counts[reason] += 1
            if len(discard_samples[reason]) < 15:
                discard_samples[reason].append({"id": cid, "name": c_name})
            continue

        # Normalize display name for Åsa-Nisse (avoid "Compilation" in UI title)
        if cid == 1059770 and "Compilation" in c_name:
            c_name = "Åsa-Nisse Collection"

        # Aggregate metadata across clean parts
        vote_counts = [int(p.get("vote_count") or 0) for p in clean_parts]
        ratings = [float(p.get("vote_average") or 0.0) for p in clean_parts if float(p.get("vote_average") or 0.0) > 0]
        total_votes = sum(vote_counts)
        max_votes = max(vote_counts) if vote_counts else 0
        avg_rating = (sum(ratings) / len(ratings)) if ratings else 0.0
        max_pop = max((float(p.get("popularity") or 0.0) for p in clean_parts), default=0.0)

        # Require at least 2 movies with votes (or >= 50 total votes) so 1-real-film + 1-obscure-stub drops
        rated_movies = sum(1 for v in vote_counts if v >= 3)
        if rated_movies < 2 and total_votes < 50 and not is_flagship_franchise(c_name.lower()):
            reason = "insufficient_sequel_credibility"
            discard_counts[reason] += 1
            if len(discard_samples[reason]) < 15:
                discard_samples[reason].append({"id": cid, "name": c_name, "votes": vote_counts})
            continue

        # Genre IDs (ordered by frequency across member movies)
        genre_counter = Counter()
        lang_counter = Counter()
        for p in clean_parts:
            for g in (p.get("genre_ids") or []):
                if isinstance(g, int):
                    genre_counter[g] += 1
            lang = p.get("original_language")
            if isinstance(lang, str) and lang:
                lang_counter[lang] += 1

        genre_ids = [g for g, _ in genre_counter.most_common()]
        primary_lang = lang_counter.most_common(1)[0][0] if lang_counter else (rep_meta.get("original_language") or "")

        origin_countries = rep_meta.get("origin_country") or []
        prod_countries = rep_meta.get("production_countries") or []
        region = resolve_region(origin_countries, prod_countries, primary_lang)

        avg_runtime = rep_meta.get("runtime")
        if not isinstance(avg_runtime, (int, float)) or avg_runtime <= 0:
            avg_runtime = None
        else:
            avg_runtime = int(round(avg_runtime))

        franchise_type = classify_franchise_type(
            cid, c_name, c_overview, clean_parts, genre_ids,
            total_votes, max_votes, rep_meta.get("keywords") or []
        )

        popularity_score = compute_popularity_score(
            c_name, clean_parts, total_votes, max_votes, max_pop, avg_rating
        )

        kept_collections.append({
            "id": cid,
            "name": c_name,
            "poster_path": cdata.get("poster_path"),
            "backdrop_path": cdata.get("backdrop_path"),
            "franchise_type": franchise_type,
            "region": region,
            "popularity_score": popularity_score,
            "origin_countries": origin_countries or prod_countries[:2],
            "avg_runtime": avg_runtime,
            "parts": clean_parts,
            "total_votes": total_votes,
            "avg_rating": avg_rating,
        })

    # 4. Deduplicate movie IDs across kept collections (higher popularity_score wins)
    kept_collections.sort(key=lambda c: c["popularity_score"], reverse=True)
    global_seen_movie_ids = set()
    final_collections = []
    cross_col_dupes = 0

    for col in kept_collections:
        unique_parts = []
        for p in col["parts"]:
            mid = p["id"]
            if mid in global_seen_movie_ids:
                cross_col_dupes += 1
                continue
            unique_parts.append(p)
        if len(unique_parts) < 2:
            discard_counts["duplicate_movies_across_collections"] += 1
            discard_samples["duplicate_movies_across_collections"].append({"id": col["id"], "name": col["name"]})
            continue
        for p in unique_parts:
            global_seen_movie_ids.add(p["id"])
        col["parts"] = unique_parts
        # Re-check duology/trilogy if part count changed after dedupe
        if col["franchise_type"] not in ("anthology",) and len(unique_parts) in (2, 3):
            col["franchise_type"] = "duology" if len(unique_parts) == 2 else "trilogy"
        final_collections.append(col)

    # 5. Assemble backward-compatible + enriched movie list
    curated_movies = []
    for col in final_collections:
        c_info = {
            "id": col["id"],
            "name": col["name"],
            "poster_path": col["poster_path"],
            "backdrop_path": col["backdrop_path"],
            "franchise_type": col["franchise_type"],
            "region": col["region"],
            "popularity_score": col["popularity_score"],
            "origin_countries": col["origin_countries"],
            "avg_runtime": col["avg_runtime"],
        }
        # Sort parts chronologically
        sorted_parts = sorted(col["parts"], key=lambda x: x.get("release_date") or "9999")
        for p in sorted_parts:
            curated_movies.append({
                "id": p["id"],
                "title": p.get("title") or p.get("original_title") or "Untitled",
                "collection": c_info,
                "poster_path": p.get("poster_path"),
                "release_date": p.get("release_date") or "",
                "vote_average": round(float(p.get("vote_average") or 0.0), 3),
                "vote_count": int(p.get("vote_count") or 0),
                "popularity": round(float(p.get("popularity") or 0.0), 2),
                "genre_ids": [g for g in (p.get("genre_ids") or []) if isinstance(g, int)],
                "original_language": p.get("original_language") or "",
            })

    # 6. Compute audit stats
    type_dist = Counter(c["franchise_type"] for c in final_collections)
    region_dist = Counter(c["region"] for c in final_collections)

    report = {
        "before": {
            "collections": initial_col_count,
            "movies": initial_movie_count,
        },
        "after": {
            "collections": len(final_collections),
            "movies": len(curated_movies),
        },
        "collections_removed_total": initial_col_count - len(final_collections),
        "collections_removed_by_reason": dict(discard_counts.most_common()),
        "in_collection_parts_removed_by_reason": dict(part_removal_counts.most_common()),
        "cross_collection_duplicate_movies_removed": cross_col_dupes,
        "type_distribution": dict(type_dist.most_common()),
        "region_distribution": dict(region_dist.most_common()),
        "top_25_popular": [
            {
                "id": c["id"],
                "name": c["name"],
                "type": c["franchise_type"],
                "region": c["region"],
                "movies": len(c["parts"]),
                "popularity_score": c["popularity_score"],
                "total_votes": c["total_votes"],
            }
            for c in final_collections[:25]
        ],
        "removed_samples_by_reason": dict(discard_samples),
    }

    print("\n" + "=" * 68)
    print(f"BEFORE: {initial_col_count:,} collections | {initial_movie_count:,} movies")
    print(f"AFTER:  {len(final_collections):,} franchises  | {len(curated_movies):,} movies")
    print(f"REMOVED COLLECTIONS: {initial_col_count - len(final_collections):,}")
    for reason, cnt in discard_counts.most_common():
        print(f"  - {reason:38}: {cnt:4}")
    print(f"\nIN-COLLECTION PARTS CLEANED: {sum(part_removal_counts.values()):,} (cross-col dupes: {cross_col_dupes})")
    for reason, cnt in part_removal_counts.most_common():
        print(f"  - {reason:38}: {cnt:4}")

    print("\nFRANCHISE TYPE DISTRIBUTION:")
    for t, cnt in type_dist.most_common():
        print(f"  - {t:15}: {cnt:4}")

    print("\nREGION DISTRIBUTION:")
    for r, cnt in region_dist.most_common():
        print(f"  - {r:22}: {cnt:4}")

    print("\nTOP 20 POPULAR FRANCHISES:")
    for i, c in enumerate(final_collections[:20], 1):
        print(f"  {i:2}. {c['name']:36} | {c['franchise_type']:9} | {c['region']:14} | {len(c['parts']):2} films | score={c['popularity_score']}")

    if not args.dry_run:
        with open(JSON_PATH, "w", encoding="utf-8") as f:
            json.dump(curated_movies, f, separators=(",", ":"), ensure_ascii=False)
        size_mb = os.path.getsize(JSON_PATH) / (1024 * 1024)
        report["after"]["file_size_mb"] = round(size_mb, 2)
        with open(REPORT_PATH, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
        print(f"\nWrote {JSON_PATH} ({size_mb:.2f} MB) and {REPORT_PATH}")
    else:
        print("\n[dry-run] No files written.")
    print("=" * 68)


if __name__ == "__main__":
    main()
