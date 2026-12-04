#!/usr/bin/env python3
"""
Trova Global Cinema Honors Expansion (47 -> 63 Film Ceremonies)
Adds 16 prestigious global film ceremonies with full historical winner runs
sourced from English Wikipedia (with local HTML cache) and enriched via TMDB:
- Awards Season & Oscars: Golden Globe (Drama), Golden Globe (Musical or Comedy),
  Oscars Best Animated Feature, Oscars Best Documentary Feature,
  Critics' Choice Movie Awards (Best Picture)
- Hollywood Guilds: SAG Outstanding Cast, PGA Best Picture, DGA Outstanding Directing
- UK & Critics: BIFA Best British Independent Film, London Film Critics' Circle (LFCC),
  Cahiers du Cinéma (#1 Film of the Year)
- Asia, Africa & Ibero-America: Asian Film Awards, Baeksang Arts Awards (Film),
  Kinema Junpo Awards (Best Film), FESPACO (Étalon de Yennenga),
  Premios Platino (Best Ibero-American Film)
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMDB_CACHE_FILE = os.path.join(BASE_DIR, "scripts", ".tmdb_awards_cache.json")
WIKI_CACHE_FILE = os.path.join(BASE_DIR, "scripts", ".wiki_cinema_honors_cache.json")
OUTPUT_JSON = os.path.join(BASE_DIR, "src", "data", "awards_catalog.json")
OUTPUT_JS = os.path.join(BASE_DIR, "src", "data", "awards_catalog.js")

TMDB_API_KEY = "d90e408fc05fa0c35ebbbc220515d376"
WIKI_USER_AGENT = "TrovaCinemaHonorsBot/1.0 (https://github.com/visual-zimbabwe/find-streamer)"

NEW_CEREMONY_META = {
    "oscars_animated": {
        "id": "oscars_animated",
        "name": "Academy Awards – Best Animated Feature",
        "shortName": "Oscars Animated",
        "awardName": "Academy Award for Best Animated Feature",
        "wikidataId": "Q106800",
        "country": "United States",
        "city": "Los Angeles",
        "founded": 2001,
        "icon": "trophy-outline",
        "badgeColor": "#EAB308",
        "description": "The Academy's premier honor for feature-length animation, celebrating artistic excellence from global studios.",
        "wikiPage": "Academy Award for Best Animated Feature",
        "parser": "highlighted",
    },
    "oscars_documentary": {
        "id": "oscars_documentary",
        "name": "Academy Awards – Best Documentary Feature",
        "shortName": "Oscars Documentary",
        "awardName": "Academy Award for Best Documentary Feature Film",
        "wikidataId": "Q111332",
        "country": "United States",
        "city": "Los Angeles",
        "founded": 1942,
        "icon": "trophy-outline",
        "badgeColor": "#D97706",
        "description": "Honoring the finest non-fiction cinema from around the world at the Academy Awards.",
        "wikiPage": "Academy Award for Best Documentary Feature Film",
        "parser": "highlighted",
    },
    "golden_globe_drama": {
        "id": "golden_globe_drama",
        "name": "Golden Globe Awards – Best Motion Picture (Drama)",
        "shortName": "Golden Globes Drama",
        "awardName": "Golden Globe for Best Motion Picture – Drama",
        "wikidataId": "Q1011509",
        "country": "United States",
        "city": "Beverly Hills",
        "founded": 1943,
        "icon": "trophy-outline",
        "badgeColor": "#D4AF37",
        "description": "Hollywood's signature international press honor for the year's most acclaimed dramatic motion picture.",
        "wikiPage": "Golden Globe Award for Best Motion Picture – Drama",
        "parser": "highlighted",
    },
    "golden_globe_comedy": {
        "id": "golden_globe_comedy",
        "name": "Golden Globe Awards – Best Motion Picture (Musical or Comedy)",
        "shortName": "Golden Globes Comedy",
        "awardName": "Golden Globe for Best Motion Picture – Musical or Comedy",
        "wikidataId": "Q670282",
        "country": "United States",
        "city": "Beverly Hills",
        "founded": 1951,
        "icon": "trophy-outline",
        "badgeColor": "#F59E0B",
        "description": "Celebrating the year's standout musical and comedic motion pictures at the Golden Globe Awards.",
        "wikiPage": "Golden Globe Award for Best Motion Picture – Musical or Comedy",
        "parser": "golden_globe_comedy",
    },
    "critics_choice_movie": {
        "id": "critics_choice_movie",
        "name": "Critics' Choice Movie Awards – Best Picture",
        "shortName": "Critics' Choice",
        "awardName": "Critics' Choice Movie Award for Best Picture",
        "wikidataId": "Q922299",
        "country": "United States",
        "city": "Los Angeles",
        "founded": 1995,
        "icon": "star-outline",
        "badgeColor": "#38BDF8",
        "description": "Voted by the Critics Choice Association, the largest film critics organization in North America.",
        "wikiPage": "Critics' Choice Movie Award for Best Picture",
        "parser": "highlighted",
    },
    "sag_cast": {
        "id": "sag_cast",
        "name": "Screen Actors Guild (SAG) Awards – Outstanding Cast",
        "shortName": "SAG Cast",
        "awardName": "Outstanding Performance by a Cast in a Motion Picture",
        "wikidataId": "Q518675",
        "country": "United States",
        "city": "Los Angeles",
        "founded": 1995,
        "icon": "people-outline",
        "badgeColor": "#A855F7",
        "description": "Voted exclusively by fellow actors to honor the finest ensemble cast performance in a motion picture.",
        "wikiPage": "Actor Award for Outstanding Performance by a Cast in a Motion Picture",
        "parser": "highlighted",
    },
    "pga_film": {
        "id": "pga_film",
        "name": "Producers Guild of America (PGA) Awards – Best Picture",
        "shortName": "PGA Awards",
        "awardName": "Darryl F. Zanuck Award for Outstanding Producer of Theatrical Motion Pictures",
        "wikidataId": "Q5569374",
        "country": "United States",
        "city": "Los Angeles",
        "founded": 1989,
        "icon": "film-outline",
        "badgeColor": "#10B981",
        "description": "The Producers Guild of America's highest honor and historically the strongest bellwether for Best Picture.",
        "wikiPage": "Producers Guild of America Award for Best Theatrical Motion Picture",
        "parser": "highlighted",
    },
    "dga_film": {
        "id": "dga_film",
        "name": "Directors Guild of America (DGA) Awards – Outstanding Directing",
        "shortName": "DGA Awards",
        "awardName": "Outstanding Directorial Achievement in Theatrical Feature Film",
        "wikidataId": "Q5280675",
        "country": "United States",
        "city": "Los Angeles",
        "founded": 1948,
        "icon": "videocam-outline",
        "badgeColor": "#6366F1",
        "description": "Chosen by working filmmakers of the Directors Guild of America for the year's supreme directorial achievement.",
        "wikiPage": "Directors Guild of America Award for Outstanding Directorial Achievement in Theatrical Feature Film",
        "parser": "highlighted",
    },
    "bifa_film": {
        "id": "bifa_film",
        "name": "British Independent Film Awards (BIFA)",
        "shortName": "BIFA",
        "awardName": "Best British Independent Film",
        "wikidataId": "Q4835650",
        "country": "United Kingdom",
        "city": "London",
        "founded": 1998,
        "icon": "ribbon-outline",
        "badgeColor": "#EC4899",
        "description": "Championing bold, independent British cinema and launching generations of acclaimed UK auteurs.",
        "wikiPage": "British Independent Film Award for Best British Independent Film",
        "parser": "highlighted",
    },
    "lfcc_film": {
        "id": "lfcc_film",
        "name": "London Film Critics' Circle (LFCC) – Film of the Year",
        "shortName": "London Critics",
        "awardName": "London Film Critics' Circle Award for Film of the Year",
        "wikidataId": "Q1388076",
        "country": "United Kingdom",
        "city": "London",
        "founded": 1980,
        "icon": "star-outline",
        "badgeColor": "#14B8A6",
        "description": "Selected by the Film Section of the UK's Critics' Circle, spotlighting the best international cinema released in Britain.",
        "wikiPage": "London Film Critics' Circle Award for Film of the Year",
        "parser": "lfcc",
    },
    "cahiers_du_cinema": {
        "id": "cahiers_du_cinema",
        "name": "Cahiers du Cinéma – #1 Film of the Year",
        "shortName": "Cahiers du Cinéma",
        "awardName": "Cahiers du Cinéma #1 Film of the Year",
        "wikidataId": "Q20724369",
        "country": "France",
        "city": "Paris",
        "founded": 1951,
        "icon": "star-outline",
        "badgeColor": "#EF4444",
        "description": "The iconic top selection from Cahiers du Cinéma's annual Top 10 list, shaping global cinephile canon since 1951.",
        "wikiPage": "Cahiers du Cinéma's Annual Top 10 Lists",
        "parser": "cahiers",
    },
    "kinema_junpo": {
        "id": "kinema_junpo",
        "name": "Kinema Junpo Awards – Best Film of the Year",
        "shortName": "Kinema Junpo",
        "awardName": "Kinema Junpo Award for Best Film of the Year",
        "wikidataId": "Q18388323",
        "country": "Japan",
        "city": "Tokyo",
        "founded": 1924,
        "icon": "star-outline",
        "badgeColor": "#F43F5E",
        "description": "Japan's oldest and most revered film critics prize, honoring the pinnacle of Japanese cinema since the 1920s.",
        "wikiPage": "Kinema Junpo Award for Best Film of the Year",
        "parser": "kinema_junpo",
    },
    "asian_film_awards": {
        "id": "asian_film_awards",
        "name": "Asian Film Awards – Best Film",
        "shortName": "Asian Film Awards",
        "awardName": "Asian Film Award for Best Film",
        "wikidataId": "Q4806632",
        "country": "Hong Kong",
        "city": "Hong Kong",
        "founded": 2007,
        "icon": "globe-outline",
        "badgeColor": "#F97316",
        "description": "The pan-Asian equivalent of the European Film Awards, uniting and celebrating excellence across Asian cinema.",
        "wikiPage": "Asian Film Award for Best Film",
        "parser": "highlighted",
    },
    "baeksang_film": {
        "id": "baeksang_film",
        "name": "Baeksang Arts Awards – Best Film",
        "shortName": "Baeksang Film",
        "awardName": "Baeksang Arts Award for Best Film",
        "wikidataId": "Q65121855",
        "country": "South Korea",
        "city": "Seoul",
        "founded": 1965,
        "icon": "trophy-outline",
        "badgeColor": "#06B6D4",
        "description": "South Korea's premier multi-arts awards ceremony, honoring the defining Korean motion picture of each year.",
        "wikiPage": "Baeksang Arts Award for Best Film",
        "parser": "highlighted",
    },
    "platino_film": {
        "id": "platino_film",
        "name": "Premios Platino – Best Ibero-American Film",
        "shortName": "Premios Platino",
        "awardName": "Platino Award for Best Ibero-American Film",
        "wikidataId": "Q26183882",
        "country": "Spain & Latin America",
        "city": "Madrid",
        "founded": 2014,
        "icon": "globe-outline",
        "badgeColor": "#8B5CF6",
        "description": "The premier pan-Ibero-American cinema award celebrating the finest Spanish- and Portuguese-language films.",
        "wikiPage": "Platino Award for Best Ibero-American Film",
        "parser": "highlighted",
    },
    "fespaco": {
        "id": "fespaco",
        "name": "FESPACO – Étalon de Yennenga",
        "shortName": "FESPACO",
        "awardName": "Étalon d'Or de Yennenga",
        "wikidataId": "Q3591629",
        "country": "Burkina Faso",
        "city": "Ouagadougou",
        "founded": 1969,
        "icon": "ribbon-outline",
        "badgeColor": "#D97706",
        "description": "Africa's largest and most prestigious film festival, awarding the Golden Stallion of Yennenga to landmark African cinema.",
        "wikiPage": "Étalon de Yennenga",
        "parser": "fespaco",
    },
}

# Desired prestige & peer-group interleaved ordering for all 63 film ceremonies
CEREMONY_ORDER = [
    "cannes",
    "oscars_picture",
    "oscars_international",
    "oscars_animated",
    "oscars_documentary",
    "golden_globe_drama",
    "golden_globe_comedy",
    "bafta_film",
    "bafta_british",
    "critics_choice_movie",
    "sag_cast",
    "pga_film",
    "dga_film",
    "venice",
    "berlin",
    "tiff",
    "sundance",
    "cesar",
    "goya",
    "efa",
    "bifa_film",
    "nyfcc",
    "lafca",
    "nsfc",
    "nbr",
    "lfcc_film",
    "cahiers_du_cinema",
    "kinema_junpo",
    "spirit_awards",
    "gotham_awards",
    "david_di_donatello",
    "deutscher_filmpreis",
    "guldbagge",
    "bodil",
    "asian_film_awards",
    "japan_academy",
    "blue_dragon",
    "baeksang_film",
    "golden_horse",
    "hong_kong_awards",
    "national_film_awards_india",
    "platino_film",
    "ariel",
    "brazilian_cinema",
    "fespaco",
    "canadian_screen_awards",
    "aacta",
    "aacta_international",
    "locarno",
    "san_sebastian",
    "karlovy_vary",
    "rotterdam",
    "filmfest_munchen",
    "london_film_fest",
    "goteborg",
    "sitges",
    "annecy_animation",
    "tokyo",
    "busan_new_currents",
    "mar_del_plata",
    "iffi",
    "shanghai",
    "sydney_film_fest",
]


class TableExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables = []
        self._depth = 0
        self._cur_table = None
        self._cur_row = None
        self._cur_cell = None
        self._in_b = 0
        self._in_i = 0
        self._in_sup = 0
        self._in_style = 0

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "style":
            self._in_style += 1
            return
        if tag == "table":
            cls = d.get("class", "")
            if self._depth == 0 and "wikitable" in cls:
                self._depth = 1
                self._cur_table = []
            elif self._depth > 0:
                self._depth += 1
        elif self._depth == 1:
            if tag == "tr":
                self._cur_row = {"style": d.get("style", ""), "cells": []}
            elif tag in ("td", "th") and self._cur_row is not None:
                self._cur_cell = {
                    "tag": tag,
                    "style": d.get("style", ""),
                    "rowspan": int(re.sub(r"\D", "", d.get("rowspan", "1")) or "1"),
                    "colspan": int(re.sub(r"\D", "", d.get("colspan", "1")) or "1"),
                    "text": [],
                    "bold_text": [],
                    "italic_text": [],
                    "has_b": False,
                }
            elif tag == "b" and self._cur_cell is not None:
                self._in_b += 1
                self._cur_cell["has_b"] = True
            elif tag == "i" and self._cur_cell is not None:
                self._in_i += 1
            elif tag == "sup":
                self._in_sup += 1
            elif tag == "br" and self._cur_cell is not None:
                self._cur_cell["text"].append(" / ")

    def handle_endtag(self, tag):
        if tag == "style" and self._in_style > 0:
            self._in_style -= 1
            return
        if tag == "table" and self._depth > 0:
            self._depth -= 1
            if self._depth == 0 and self._cur_table is not None:
                self.tables.append(self._cur_table)
                self._cur_table = None
        elif self._depth == 1:
            if tag == "sup" and self._in_sup > 0:
                self._in_sup -= 1
            elif tag == "b" and self._in_b > 0:
                self._in_b -= 1
            elif tag == "i" and self._in_i > 0:
                self._in_i -= 1
            elif tag in ("td", "th") and self._cur_cell is not None:
                self._cur_cell["text"] = " ".join("".join(self._cur_cell["text"]).split())
                self._cur_cell["bold_text"] = " ".join("".join(self._cur_cell["bold_text"]).split())
                self._cur_cell["italic_text"] = " ".join("".join(self._cur_cell["italic_text"]).split())
                self._cur_row["cells"].append(self._cur_cell)
                self._cur_cell = None
            elif tag == "tr" and self._cur_row is not None:
                if self._cur_row["cells"]:
                    self._cur_table.append(self._cur_row)
                self._cur_row = None

    def handle_data(self, data):
        if self._in_style > 0:
            return
        if self._depth == 1 and self._cur_cell is not None and self._in_sup == 0:
            self._cur_cell["text"].append(data)
            if self._in_b > 0:
                self._cur_cell["bold_text"].append(data)
            if self._in_i > 0:
                self._cur_cell["italic_text"].append(data)


def load_json_cache(path):
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}
    return {}


def save_json_cache(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)


def fetch_wiki_html(page_title, wiki_cache):
    if page_title in wiki_cache:
        return wiki_cache[page_title]
    url = (
        "https://en.wikipedia.org/w/api.php?action=parse&prop=text&format=json&redirects=1&page="
        + urllib.parse.quote(page_title)
    )
    for attempt in range(5):
        req = urllib.request.Request(url, headers={"User-Agent": WIKI_USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                html = data["parse"]["text"]["*"]
                wiki_cache[page_title] = html
                save_json_cache(WIKI_CACHE_FILE, wiki_cache)
                time.sleep(1.2)
                return html
        except urllib.error.HTTPError as e:
            if e.code == 429:
                wait = 3 * (attempt + 1)
                print(f"  [429] Wikipedia rate limit on '{page_title}', sleeping {wait}s...")
                time.sleep(wait)
            else:
                raise
    raise RuntimeError(f"Failed to fetch Wikipedia page: {page_title}")


def expand_table_grid(table):
    """Expand rowspan/colspan into a clean 2D matrix of cell dicts."""
    grid = []
    spans = {}  # (row_idx, col_idx) -> cell
    for r_idx, row in enumerate(table):
        row_cells = []
        c_idx = 0
        for cell in row["cells"]:
            while (r_idx, c_idx) in spans:
                row_cells.append(spans.pop((r_idx, c_idx)))
                c_idx += 1
            rs = max(1, min(cell["rowspan"], 50))
            cs = max(1, min(cell["colspan"], 12))
            cell_with_row_style = {**cell, "row_style": row.get("style", "")}
            for dc in range(cs):
                row_cells.append(cell_with_row_style)
                for dr in range(1, rs):
                    spans[(r_idx + dr, c_idx + dc)] = {**cell_with_row_style, "_spanned": True}
            c_idx += cs
        while (r_idx, c_idx) in spans:
            row_cells.append(spans.pop((r_idx, c_idx)))
            c_idx += 1
        grid.append(row_cells)
    return grid


def extract_year(text):
    m = re.search(r"(?<!\d)(?:00)?(19\d{2}|20\d{2})(?!\d)", str(text or ""))
    return m.group(1) if m else None


def clean_film_title(text):
    t = str(text or "")
    # Remove award footnote symbols like ‡, †, *, §, (TIE), [a]
    t = re.sub(r"\[[^\]]*\]", "", t)
    t = re.sub(r"[‡†§★☆*]+", "", t)
    t = re.sub(r"\(\s*(?:tie|tied|ex aequo)\s*\)", "", t, flags=re.I)
    t = re.sub(r"\s+", " ", t).strip(" /,-–—;:")
    return t.strip()


def clean_person(text):
    t = str(text or "")
    t = re.sub(r"\[[^\]]*\]", "", t)
    t = re.sub(r"[‡†§★☆*]+", "", t)
    t = re.sub(r"\s+", " ", t).strip(" /,-–—;:")
    return t.strip()


def is_winner_cell(cell):
    style = (cell.get("style", "") + " " + cell.get("row_style", "")).lower()
    has_bg = "background" in style and any(
        color in style for color in ("#faeb86", "#b0c4de", "#ffff", "#ffeb", "#ffd", "#cde", "#e6e", "#f9", "#bfb", "#cfc", "gold", "yellow", "lightsteelblue", "palegoldenrod", "lightblue", "gainsboro", "ccffcc", "f0e68c", "dfe", "b0e0")
    )
    # Also accept generic non-white background if bold
    has_any_bg = "background" in style and "transparent" not in style and "#fff;" not in style and "white" not in style
    if has_bg:
        return True
    if cell.get("has_b") and (has_any_bg or cell.get("tag") == "td"):
        return True
    return False


def parse_highlighted_tables(tables, ceremony_id):
    results = []
    for table in tables:
        if len(table) < 2:
            continue
        grid = expand_table_grid(table)
        headers = [c["text"].lower() for c in grid[0]]

        # Find column indices
        year_col = next((i for i, h in enumerate(headers) if "year" in h or "ceremony" in h or "edition" in h), None)
        film_col = next(
            (i for i, h in enumerate(headers) if any(k in h for k in ("english title", "film", "movie")) and "original" not in h and "japanese" not in h),
            None,
        )
        if film_col is None:
            film_col = next(
                (i for i, h in enumerate(headers) if any(k in h for k in ("title", "winner")) and "original" not in h and "japanese" not in h),
                None,
            )
        orig_col = next((i for i, h in enumerate(headers) if "original title" in h or "native" in h), None)
        dir_col = next((i for i, h in enumerate(headers) if "director" in h or "winners and nominees" in h), None)

        if year_col is None or film_col is None:
            continue

        # Check if this table uses winner highlighting or if every row is a winner
        body_rows = grid[1:]
        highlighted_count = sum(
            1 for r in body_rows
            if film_col < len(r) and not r[film_col].get("_spanned") and is_winner_cell(r[film_col])
        )
        # If very few rows and none highlighted, skip legend/summary tables
        if highlighted_count == 0 and len(body_rows) > 3:
            continue

        last_year = None
        for r in body_rows:
            if len(r) <= max(year_col, film_col):
                continue
            y = extract_year(r[year_col]["text"]) or last_year
            if y:
                last_year = y
            if not y:
                continue

            film_cell = r[film_col]
            if film_cell.get("_spanned"):
                continue

            # For highlighted tables, only take winner rows
            if highlighted_count > 0 and not is_winner_cell(film_cell):
                continue

            raw_title = film_cell["italic_text"] or film_cell["bold_text"] or film_cell["text"]
            title = clean_film_title(raw_title)
            if not title or title.lower() in ("no award", "not awarded", "cancelled", "none", "n/a", "film"):
                continue
            # Avoid grabbing a header repeat row
            if title.lower() in ("film", "english title", "winner", "title"):
                continue

            orig = ""
            if orig_col is not None and orig_col < len(r):
                orig = clean_film_title(r[orig_col]["text"])
                if orig.lower() == title.lower():
                    orig = ""

            director = ""
            if dir_col is not None and dir_col < len(r) and dir_col != film_col:
                director = clean_person(r[dir_col]["text"])
                # Remove "(co-director)" or country notes
                director = re.sub(r"\([^)]*\)", "", director).strip()

            results.append((y, title, orig, director))
    return results


def parse_golden_globe_comedy(tables):
    """Handles both standard tables and the 1958-1962 dual Comedy + Musical columns."""
    results = []
    for table in tables:
        if len(table) < 2:
            continue
        grid = expand_table_grid(table)
        headers = [c["text"].lower() for c in grid[0]]

        # Special 1958-1962 table: Year | Comedy | Director | Producer | Musical | Director | Producer
        if "comedy" in headers and "musical" in headers:
            year_col = 0
            comedy_col = headers.index("comedy")
            musical_col = headers.index("musical")
            last_year = None
            for r in grid[1:]:
                y = extract_year(r[year_col]["text"]) if year_col < len(r) else last_year
                if y:
                    last_year = y
                if not y:
                    continue
                for col in (comedy_col, musical_col):
                    if col < len(r) and not r[col].get("_spanned") and is_winner_cell(r[col]):
                        title = clean_film_title(r[col]["italic_text"] or r[col]["text"])
                        director = clean_person(r[col + 1]["text"]) if col + 1 < len(r) else ""
                        if title and title.lower() not in ("no award", "none", "n/a"):
                            results.append((y, title, "", director))
        else:
            results.extend(parse_highlighted_tables([table], "golden_globe_comedy"))
    return results


def parse_lfcc(tables):
    results = []
    for table in tables:
        if len(table) < 2:
            continue
        grid = expand_table_grid(table)
        headers = [c["text"].lower() for c in grid[0]]
        if not any("film" in h for h in headers):
            continue
        film_col = next((i for i, h in enumerate(headers) if "film" in h), 1)
        dir_col = next((i for i, h in enumerate(headers) if "director" in h), None)
        last_year = None
        for r in grid[1:]:
            if len(r) == 1:
                y = extract_year(r[0]["text"])
                if y:
                    last_year = y
                continue
            y = extract_year(r[0]["text"]) or last_year
            if y:
                last_year = y
            if not y or film_col >= len(r):
                continue
            cell = r[film_col]
            if cell.get("_spanned"):
                continue
            # LFCC tables list only winners or highlight winners if nominees exist
            style = (cell.get("style", "") + " " + cell.get("row_style", "")).lower()
            # Check if table has nominees (multiple rows per year)
            title = clean_film_title(cell["italic_text"] or cell["text"])
            if not title or title.lower() in ("film", "no award", "none"):
                continue
            director = clean_person(r[dir_col]["text"]) if (dir_col is not None and dir_col < len(r)) else ""
            # Only keep if winner-highlighted OR first row of the year
            if is_winner_cell(cell) or not any(x[0] == y for x in results):
                results.append((y, title, "", director))
    return results


def parse_fespaco(tables):
    results = []
    for table in tables:
        if len(table) < 5:
            continue
        grid = expand_table_grid(table)
        for r in grid[1:]:
            if len(r) < 2:
                continue
            y = extract_year(r[0]["text"])
            if not y:
                continue
            winner_cell = r[1]
            text = winner_cell["text"]
            italic = winner_cell["italic_text"]
            # Format: "Le Wazzou Polygame by Oumarou Ganda (Niger)"
            if italic:
                title = clean_film_title(italic)
                rest = text.replace(italic, "", 1)
                m = re.search(r"\bby\s+([^(,]+)", rest, re.I)
                director = clean_person(m.group(1)) if m else ""
            else:
                parts = re.split(r"\s+by\s+", text, maxsplit=1, flags=re.I)
                title = clean_film_title(parts[0])
                director = clean_person(re.sub(r"\([^)]*\)", "", parts[1])) if len(parts) > 1 else ""
            if title and title.lower() not in ("no award", "none", "winner"):
                results.append((y, title, "", director))
    return results


def parse_kinema_junpo(tables):
    results = []
    for table in tables:
        if len(table) < 10:
            continue
        grid = expand_table_grid(table)
        headers = [c["text"].lower() for c in grid[0]]
        film_col = next((i for i, h in enumerate(headers) if "film" in h), 1)
        orig_col = next((i for i, h in enumerate(headers) if "japanese" in h or "original" in h), 2)
        dir_col = next((i for i, h in enumerate(headers) if "director" in h), 3)
        last_year = None
        for r in grid[1:]:
            if len(r) <= film_col:
                continue
            y = extract_year(r[0]["text"]) or last_year
            if y:
                last_year = y
            if not y:
                continue
            raw_title = r[film_col]["italic_text"] or r[film_col]["text"]
            title = clean_film_title(raw_title)
            if not title or title.lower() in ("no award", "none", "film", "cancelled"):
                continue
            orig = clean_film_title(r[orig_col]["text"]) if orig_col < len(r) else ""
            director = clean_person(r[dir_col]["text"]) if dir_col < len(r) else ""
            results.append((y, title, orig, director))
    return results


def parse_cahiers(tables):
    results = []
    for table in tables:
        if len(table) < 5:
            continue
        grid = expand_table_grid(table)
        headers = [c["text"].lower() for c in grid[0]]
        if not any("english title" in h or "title" in h for h in headers):
            continue
        rank_col = 0
        eng_col = next((i for i, h in enumerate(headers) if "english" in h), 1)
        orig_col = next((i for i, h in enumerate(headers) if "original" in h), 2)
        dir_col = next((i for i, h in enumerate(headers) if "director" in h), 3)
        cur_year = None
        for r in grid[1:]:
            # Year banner rows span the full table (all cells identical year text)
            first_txt = r[0]["text"].strip()
            if re.fullmatch(r"(19\d{2}|20\d{2})(?:\s*\([^)]*\))?", first_txt) and (
                len(r) == 1 or r[0]["text"] == r[1]["text"]
            ):
                cur_year = extract_year(first_txt)
                continue
            if not cur_year:
                continue
            rank_txt = r[rank_col]["text"].strip()
            if re.fullmatch(r"1\.?(?:\s*\(tie\))?", rank_txt, re.I):
                if eng_col >= len(r):
                    continue
                title = clean_film_title(r[eng_col]["italic_text"] or r[eng_col]["text"])
                orig = clean_film_title(r[orig_col]["text"]) if orig_col < len(r) else ""
                if orig.lower() == title.lower():
                    orig = ""
                director = clean_person(r[dir_col]["text"]) if dir_col < len(r) else ""
                if title:
                    results.append((cur_year, title, orig, director))
    return results


def parse_ceremony_winners(ceremony_id, meta, wiki_cache):
    html = fetch_wiki_html(meta["wikiPage"], wiki_cache)
    extractor = TableExtractor()
    extractor.feed(html)
    parser_kind = meta["parser"]
    if parser_kind == "golden_globe_comedy":
        rows = parse_golden_globe_comedy(extractor.tables)
    elif parser_kind == "lfcc":
        rows = parse_lfcc(extractor.tables)
    elif parser_kind == "fespaco":
        rows = parse_fespaco(extractor.tables)
    elif parser_kind == "kinema_junpo":
        rows = parse_kinema_junpo(extractor.tables)
    elif parser_kind == "cahiers":
        rows = parse_cahiers(extractor.tables)
    else:
        rows = parse_highlighted_tables(extractor.tables, ceremony_id)

    # Deduplicate (year, normalized_title)
    seen = set()
    deduped = []
    for yr, title, orig, director in rows:
        k = (yr, normalize_title(title))
        if k in seen:
            continue
        seen.add(k)
        deduped.append((yr, title, orig, director))
    return deduped


def normalize_title(title):
    t = re.sub(r"[*_]", "", str(title or "")).strip()
    t = re.sub(r"^(The|A|An)\s+", "", t, flags=re.I)
    t = re.sub(r"[^\w\s]", "", t)
    return " ".join(t.lower().split())


def search_tmdb(query, year=None):
    if not query:
        return []
    clean_q = urllib.parse.quote(query)
    url = f"https://api.themoviedb.org/3/search/movie?api_key={TMDB_API_KEY}&query={clean_q}"
    if year:
        url += f"&year={year}"
    for attempt in range(3):
        req = urllib.request.Request(url, headers={"User-Agent": "Trova/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data.get("results", [])
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(1.5 * (attempt + 1))
            else:
                return []
        except Exception:
            time.sleep(0.5)
    return []


def resolve_tmdb_item(title, orig_title, year, director, cache, existing_by_title):
    cache_key = f"{title.lower()}::{orig_title.lower()}::{year}::{director.lower()}"
    if cache_key in cache and cache[cache_key]:
        item = cache[cache_key]
        # Ensure originalLanguageCode is present
        if "originalLanguageCode" not in item:
            lang = item.get("originalLanguage") or ""
            item["originalLanguageCode"] = lang
        return item

    # Fast local lookup from existing catalog winners (exact normalized title + close year)
    norm_t = normalize_title(title)
    year_int = int(year) if year and str(year).isdigit() else None
    if norm_t in existing_by_title and year_int:
        for cand in existing_by_title[norm_t]:
            cy = int(cand["year"]) if str(cand.get("year", "")).isdigit() else None
            if cy and abs(cy - year_int) <= 2:
                cache[cache_key] = cand
                return cand

    candidates = []
    if year_int:
        candidates = search_tmdb(title, year_int)
        if not candidates:
            candidates = search_tmdb(title, year_int - 1)
        if not candidates:
            candidates = search_tmdb(title, year_int + 1)

    if not candidates and orig_title:
        if year_int:
            candidates = search_tmdb(orig_title, year_int)
            if not candidates:
                candidates = search_tmdb(orig_title, year_int - 1)
        if not candidates:
            candidates = search_tmdb(orig_title)

    if not candidates:
        candidates = search_tmdb(title)

    if not candidates:
        return None

    norm_orig = normalize_title(orig_title) if orig_title else ""
    best = None
    best_score = -1

    for c in candidates[:8]:
        score = 0
        c_norm_title = normalize_title(c.get("title", ""))
        c_norm_orig = normalize_title(c.get("original_title", ""))

        if c_norm_title == norm_t or (norm_orig and c_norm_orig == norm_orig) or c_norm_orig == norm_t:
            score += 50
        elif norm_t and (norm_t in c_norm_title or c_norm_title in norm_t):
            score += 20

        rel_date = c.get("release_date", "")
        c_year = int(rel_date[:4]) if len(rel_date) >= 4 and rel_date[:4].isdigit() else None
        if year_int and c_year:
            diff = abs(c_year - year_int)
            if diff == 0:
                score += 35
            elif diff == 1:
                score += 25
            elif diff == 2:
                score += 12
            elif diff > 5:
                score -= 25

        if c.get("poster_path"):
            score += 10
        score += min((c.get("vote_count") or 0) / 100.0, 15)

        if score > best_score:
            best_score = score
            best = c

    if not best:
        return None

    rel_date = best.get("release_date") or ""
    rel_year = rel_date[:4] if len(rel_date) >= 4 else str(year or "")
    vote_avg = round(float(best.get("vote_average") or 0), 1)
    lang = best.get("original_language") or ""
    item = {
        "id": best["id"],
        "tmdbId": best["id"],
        "mediaType": "movie",
        "title": best.get("title") or title,
        "originalTitle": best.get("original_title") or orig_title or title,
        "year": rel_year,
        "posterUrl": f"https://image.tmdb.org/t/p/w500{best['poster_path']}" if best.get("poster_path") else None,
        "backdropUrl": f"https://image.tmdb.org/t/p/original{best['backdrop_path']}" if best.get("backdrop_path") else None,
        "rating": f"{vote_avg}/10" if vote_avg > 0 else None,
        "ratingValue": vote_avg,
        "voteCount": int(best.get("vote_count") or 0),
        "overview": best.get("overview") or "",
        "releaseDate": rel_date,
        "originalLanguage": lang,
        "originalLanguageCode": lang,
    }
    cache[cache_key] = item
    return item


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="Parse Wikipedia only and print counts/samples")
    args = ap.parse_args()

    wiki_cache = load_json_cache(WIKI_CACHE_FILE)
    parsed_by_ceremony = {}

    for c_id, meta in NEW_CEREMONY_META.items():
        rows = parse_ceremony_winners(c_id, meta, wiki_cache)
        parsed_by_ceremony[c_id] = rows
        years = sorted({r[0] for r in rows})
        span = f"{years[0]}-{years[-1]}" if years else "EMPTY"
        sample_newest = rows[-1] if rows else None
        sample_oldest = rows[0] if rows else None
        print(f"  {c_id:22} | {len(rows):3} winners | {span:9} | first={sample_oldest[:2] if sample_oldest else None} | last={sample_newest[:2] if sample_newest else None}")

    if args.dry_run:
        return

    with open(OUTPUT_JSON, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    tmdb_cache = load_json_cache(TMDB_CACHE_FILE)
    print(f"\nLoaded {len(tmdb_cache)} cached TMDB items.")

    # Build fast lookup from existing allWinners to minimize redundant TMDB calls
    existing_by_title = {}
    all_winners_map = {}
    for w in catalog.get("allWinners", []):
        all_winners_map[w["id"]] = w
        clean_base = {k: v for k, v in w.items() if k != "awards"}
        nt = normalize_title(w.get("title", ""))
        if nt:
            existing_by_title.setdefault(nt, []).append(clean_base)

    existing_ceremonies_by_id = {
        c["id"]: c for c in catalog.get("ceremonies", []) if c["id"] not in NEW_CEREMONY_META
    }

    # Remove any old award entries for our 16 ceremony IDs (idempotent re-runs)
    new_ids = set(NEW_CEREMONY_META.keys())
    for w in all_winners_map.values():
        if "awards" in w:
            w["awards"] = [a for a in w["awards"] if a.get("ceremonyId") not in new_ids]

    new_ceremonies_by_id = {}
    total_new_unique = 0
    total_misses = 0

    for c_id, meta in NEW_CEREMONY_META.items():
        rows = parsed_by_ceremony[c_id]
        print(f"Enriching {meta['name']} ({len(rows)} rows)...")

        # Resolve sequentially/threaded safely with cache
        resolved_pairs = []
        with ThreadPoolExecutor(max_workers=6) as ex:
            future_map = {
                ex.submit(resolve_tmdb_item, title, orig, yr, director, tmdb_cache, existing_by_title): (yr, title, orig, director)
                for (yr, title, orig, director) in rows
            }
            for fut in as_completed(future_map):
                yr, title, orig, director = future_map[fut]
                tmdb_item = fut.result()
                resolved_pairs.append((yr, title, orig, director, tmdb_item))

        winners_list = []
        seen_key = set()
        for yr, title, orig, director, tmdb_item in resolved_pairs:
            if not tmdb_item:
                total_misses += 1
                print(f"  [MISS] {c_id}: {title} ({yr})")
                continue

            movie_id = tmdb_item["id"]
            ck = f"{movie_id}:{yr}"
            if ck in seen_key:
                continue
            seen_key.add(ck)

            winner_record = {
                **tmdb_item,
                "awardYear": str(yr),
                "award": meta["awardName"],
                "position": 1,
                "ceremonyId": c_id,
                "ceremonyName": meta["name"],
                "director": director or tmdb_item.get("director", ""),
            }
            winners_list.append(winner_record)

            if movie_id not in all_winners_map:
                all_winners_map[movie_id] = {
                    **tmdb_item,
                    "awards": [],
                }
                total_new_unique += 1

            has_award = any(
                a.get("ceremonyId") == c_id and str(a.get("year")) == str(yr)
                for a in all_winners_map[movie_id]["awards"]
            )
            if not has_award:
                all_winners_map[movie_id]["awards"].append({
                    "ceremonyId": c_id,
                    "ceremonyName": meta["name"],
                    "award": meta["awardName"],
                    "year": str(yr),
                    "position": 1,
                })

        winners_list.sort(key=lambda x: str(x.get("awardYear", "")), reverse=True)
        ceremony_obj = {
            "id": meta["id"],
            "name": meta["name"],
            "shortName": meta["shortName"],
            "awardName": meta["awardName"],
            "wikidataId": meta["wikidataId"],
            "country": meta["country"],
            "city": meta["city"],
            "founded": meta["founded"],
            "icon": meta["icon"],
            "badgeColor": meta["badgeColor"],
            "description": meta["description"],
            "winnersCount": len(winners_list),
            "winners": winners_list,
        }
        new_ceremonies_by_id[c_id] = ceremony_obj
        print(f"  -> {meta['shortName']}: {len(winners_list)}/{len(rows)} resolved.")

    save_json_cache(TMDB_CACHE_FILE, tmdb_cache)

    all_ceremonies_by_id = {**existing_ceremonies_by_id, **new_ceremonies_by_id}
    ordered_ceremonies = []
    for cid in CEREMONY_ORDER:
        if cid in all_ceremonies_by_id:
            ordered_ceremonies.append(all_ceremonies_by_id.pop(cid))
    # Preserve any unexpected existing ceremonies at the end
    ordered_ceremonies.extend(all_ceremonies_by_id.values())

    combined_all_winners = list(all_winners_map.values())
    combined_all_winners.sort(key=lambda x: (len(x.get("awards", [])), x.get("ratingValue", 0)), reverse=True)

    updated_catalog = {
        "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalCeremonies": len(ordered_ceremonies),
        "totalUniqueWinners": len(combined_all_winners),
        "ceremonies": ordered_ceremonies,
        "allWinners": combined_all_winners,
    }

    with open(OUTPUT_JSON, "w", encoding="utf-8") as f:
        json.dump(updated_catalog, f, indent=2, ensure_ascii=False)

    with open(OUTPUT_JS, "w", encoding="utf-8") as f:
        f.write("export const awardsData = " + json.dumps(updated_catalog, indent=2, ensure_ascii=False) + ";\nexport default awardsData;\n")

    print("\n==========================================")
    print(f"Total ceremonies: {len(ordered_ceremonies)}")
    print(f"Total unique winning films: {len(combined_all_winners)}")
    print(f"New unique films added: {total_new_unique}")
    print(f"Total TMDB misses: {total_misses}")
    print("==========================================")


if __name__ == "__main__":
    main()
