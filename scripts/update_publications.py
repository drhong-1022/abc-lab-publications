#!/usr/bin/env python3
"""
ABC LAB — Automated Publication Sync & Static HTML Generator
Fetches new publications from OpenAlex API (pinned to Tae Hwa Hong's OpenAlex ID
and ORCID, no IP blocking), merges with data/publications.json, attaches IF & JCR
rankings from data/journal_metrics.json, and renders docs/index.html for clean
embedding in Google Sites.
"""

import html
import json
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBS_PATH = ROOT / "data" / "publications.json"
METRICS_PATH = ROOT / "data" / "journal_metrics.json"
OUT_HTML = ROOT / "docs" / "index.html"

# Verified OpenAlex Author ID & ORCID for Tae Hwa Hong (Kyung Hee University)
OPENALEX_AUTHOR_ID = "A5000722816"
AUTHOR_ORCID = "0000-0002-3291-4013"


def normalize_title(t: str) -> str:
    s = (t or "").lower().strip()
    s = re.sub(r"^(communication|corrigendum|erratum)[\s—–\-:]+", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


def normalize_doi(d: str) -> str:
    return (d or "").lower().strip().replace("https://doi.org/", "").replace("http://doi.org/", "")


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "ABCLabPubSync/1.0 (mailto:opqr9681@khu.ac.kr)"
        },
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def format_author_name(full_name: str) -> str:
    parts = full_name.strip().split()
    if len(parts) >= 2:
        initials = "".join(p[0].upper() for p in parts[:-1] if p)
        return f"{initials} {parts[-1]}"
    return full_name


def find_author_works(canonical_journals: dict[str, str]) -> list[dict]:
    """Fetch Tae Hwa Hong's works via verified OpenAlex Author ID and ORCID."""
    new_works = []
    queries = [
        f"https://api.openalex.org/works?filter=authorships.author.id:{OPENALEX_AUTHOR_ID}&per-page=100&sort=publication_date:desc&select=id,title,publication_year,publication_date,doi,primary_location,biblio,authorships",
        f"https://api.openalex.org/works?filter=authorships.author.orcid:{AUTHOR_ORCID}&per-page=100&sort=publication_date:desc&select=id,title,publication_year,publication_date,doi,primary_location,biblio,authorships",
    ]
    seen_ids = set()
    for works_url in queries:
        try:
            wdata = fetch_json(works_url)
            for w in wdata.get("results", []):
                wid = w.get("id") or ""
                if wid in seen_ids:
                    continue
                seen_ids.add(wid)

                title = (w.get("title") or "").strip()
                year = w.get("publication_year")
                if not title or not year:
                    continue

                # Skip corrigenda / errata
                if re.match(r"^(corrigendum|erratum)\b", title.lower()):
                    continue

                authorships = w.get("authorships", [])
                author_tokens = []
                for au in authorships:
                    dname = ((au.get("author") or {}).get("display_name") or "").strip()
                    if not dname:
                        continue
                    short = format_author_name(dname)
                    if au.get("is_corresponding"):
                        short += "*"
                    author_tokens.append(short)
                authors_str = ", ".join(author_tokens)
                loc = w.get("primary_location") or {}
                src = loc.get("source") or {}
                raw_journal = (src.get("display_name") or "").strip()
                if raw_journal.lower() == "ssrn electronic journal":
                    journal = "SSRN Preprint"
                else:
                    journal = canonical_journals.get(raw_journal.lower(), raw_journal or "Preprint")

                bib = w.get("biblio") or {}
                vol = bib.get("volume") or ""
                iss = bib.get("issue") or ""
                fp = bib.get("first_page") or ""
                lp = bib.get("last_page") or ""
                vp_parts = []
                if vol:
                    vp_parts.append(f"{vol} ({iss})" if iss else str(vol))
                if fp:
                    vp_parts.append(f"{fp}–{lp}" if lp and lp != fp else str(fp))
                doi = normalize_doi(w.get("doi") or "")

                new_works.append({
                    "year": int(year),
                    "date": (w.get("publication_date") or f"{int(year)}-01-01").strip(),
                    "title": title,
                    "authors": authors_str,
                    "journal": journal,
                    "volume_pages": ", ".join(vp_parts),
                    "doi": doi,
                })
        except Exception as exc:
            print(f"OpenAlex sync warning (non-fatal): {exc}")
    return new_works


def bold_pi(authors_html: str) -> str:
    s = re.sub(r"\b(TH Hong|T Hong|Tae Hwa Hong)\b", r"<strong>\1</strong>", authors_html)
    s = s.replace("†", '<sup class="author-mark">†</sup>').replace("‡", '<sup class="author-mark">†</sup>')
    s = s.replace("*", '<sup class="author-mark">*</sup>')
    return s


def render_html(pubs: list[dict], metrics: dict[str, dict]) -> str:
    visible_pubs = [p for p in pubs if not p.get("hidden")]
    metrics_lc = {k.lower(): v for k, v in metrics.items()}
    grouped: dict[int, list[dict]] = {}
    for p in visible_pubs:
        y = int(p.get("year", 2026))
        grouped.setdefault(y, []).append(p)

    years = sorted(grouped.keys(), reverse=True)
    sections = []
    idx = len(visible_pubs)
    for y in years:
        items_html = []
        for p in grouped[y]:
            jname = p.get("journal", "").strip()
            m = metrics_lc.get(jname.lower(), {})
            if_val = m.get("if", "")
            jcr_val = m.get("jcr", "")
            badge = ""
            if if_val or jcr_val:
                parts = []
                if if_val:
                    parts.append(f"IF: {html.escape(if_val)}")
                if jcr_val:
                    parts.append(html.escape(jcr_val))
                badge_cls = "badge badge-q1" if "Q1" in jcr_val else "badge"
                badge = f' <span class="{badge_cls}">{" | ".join(parts)}</span>'

            vp = f", {html.escape(p['volume_pages'])}" if p.get("volume_pages") else ""
            doi_link = ""
            if p.get("doi"):
                doi_url = f"https://doi.org/{html.escape(normalize_doi(p['doi']))}"
                doi_link = f' <a class="doi-link" href="{doi_url}" target="_blank" rel="noopener">DOI ↗</a>'

            authors_fmt = bold_pi(html.escape(p.get("authors", "")))
            items_html.append(
                f'<div class="pub-item">'
                f'<div class="pub-title">[{idx}] {html.escape(p["title"])}</div>'
                f'<div class="pub-authors">{authors_fmt}</div>'
                f'<div class="pub-venue"><strong><em>{html.escape(jname)}</em></strong>{vp} ({y}){badge}{doi_link}</div>'
                f'</div>'
            )
            idx -= 1
        sections.append(f'<h2 class="year-header">{y}</h2>\n' + "\n".join(items_html))

    body_content = "\n".join(sections)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ABC LAB — Publications</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,700;0,900;1,400;1,700&display=swap" rel="stylesheet">
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      font-family: 'Roboto', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #111111;
      background: #ffffff;
      margin: 0;
      padding: 4px 2px 24px 2px;
      line-height: 1.6;
    }}
    .year-header {{
      font-size: 22px;
      font-weight: 900;
      color: #111111;
      border-bottom: 2px solid #111111;
      padding-bottom: 4px;
      margin: 26px 0 12px 0;
    }}
    .pub-legend {{
      font-size: 13px;
      color: #3f3f46;
      background: #f4f4f5;
      border-left: 3px solid #111111;
      padding: 7px 12px;
      margin: 4px 0 18px 0;
      font-weight: 500;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }}
    .edit-trigger {{
      font-size: 12px;
      font-weight: 700;
      color: #71717a;
      background: transparent;
      border: 1px solid #d4d4d8;
      border-radius: 4px;
      padding: 2px 8px;
      cursor: pointer;
      white-space: nowrap;
      text-decoration: none;
    }}
    .edit-trigger:hover {{
      color: #111111;
      border-color: #111111;
      background: #ffffff;
    }}
    .author-mark {{
      font-size: 0.78em;
      font-weight: 700;
      line-height: 0;
      margin-left: 1px;
    }}
    .year-header:first-child {{
      margin-top: 4px;
    }}
    .pub-item {{
      padding: 10px 14px;
      margin-bottom: 10px;
      border-left: 3px solid #d4d4d8;
      background: #fafafa;
      transition: border-color 0.15s ease, background 0.15s ease;
    }}
    .pub-item:hover {{
      border-left-color: #111111;
      background: #f4f4f5;
    }}
    .pub-title {{
      font-size: 15px;
      font-weight: 700;
      color: #111111;
      margin-bottom: 3px;
    }}
    .pub-authors {{
      font-size: 13.5px;
      color: #3f3f46;
      margin-bottom: 3px;
    }}
    .pub-venue {{
      font-size: 13.5px;
      color: #27272a;
    }}
    .badge {{
      display: inline-block;
      font-size: 11.5px;
      font-weight: 700;
      padding: 1px 8px;
      border-radius: 10px;
      margin-left: 6px;
      background: #f4f4f5;
      color: #18181b;
      border: 1px solid #d4d4d8;
    }}
    .badge-q1 {{
      background: #111111;
      color: #ffffff;
      border-color: #111111;
    }}
    .doi-link {{
      font-size: 12px;
      font-weight: 700;
      color: #111111;
      text-decoration: underline;
      margin-left: 8px;
    }}
  </style>
</head>
<body>
<div class="pub-legend">
  <span><sup class="author-mark">†</sup> These authors contributed equally &nbsp;&nbsp;|&nbsp;&nbsp; <sup class="author-mark">*</sup> Corresponding author</span>
  <a class="edit-trigger" href="./admin.html#pubs" target="_blank" rel="noopener" title="Edit Publications">✎ Edit</a>
</div>
{body_content}
</body>
</html>
"""


def main():
    pubs = json.loads(PUBS_PATH.read_text(encoding="utf-8"))
    metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    canonical_journals = {k.lower(): k for k in metrics.keys()}

    seen_titles = {normalize_title(p["title"]) for p in pubs}
    seen_dois = {normalize_doi(p.get("doi", "")) for p in pubs if p.get("doi")}

    discovered = find_author_works(canonical_journals)
    added = 0
    updated_doi = 0

    for w in discovered:
        nt = normalize_title(w["title"])
        nd = normalize_doi(w.get("doi", ""))
        if (nd and nd in seen_dois) or (nt and nt in seen_titles):
            # Backfill missing DOI if needed
            if nd:
                for existing in pubs:
                    if normalize_title(existing["title"]) == nt and not existing.get("doi"):
                        existing["doi"] = nd
                        seen_dois.add(nd)
                        updated_doi += 1
            continue
        if nt:
            pubs.append(w)
            seen_titles.add(nt)
            if nd:
                seen_dois.add(nd)
            added += 1

    # Sort descending by (year, date) so newest appears at top and oldest is [1]
    pubs.sort(key=lambda x: (int(x.get("year", 0)), str(x.get("date", ""))), reverse=True)
    if added > 0 or updated_doi > 0:
        PUBS_PATH.write_text(json.dumps(pubs, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    OUT_HTML.write_text(render_html(pubs, metrics), encoding="utf-8")
    print(f"Rendered {len(pubs)} publications ({added} new, {updated_doi} DOIs updated) -> {OUT_HTML}")


if __name__ == "__main__":
    main()
