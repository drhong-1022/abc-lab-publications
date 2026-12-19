#!/usr/bin/env python3
"""
ABC LAB — Automated Media & Press Feed Sync & Static HTML Generator
Queries Google News RSS for press coverage of Tae Hwa Hong (홍태화, Kyung Hee University),
filters out homonyms, attempts to extract each new article's og:image thumbnail,
merges new articles into data/media.json, and renders docs/media.html in the ABC LAB
monochrome Roboto style for clean embedding in Google Sites.
"""

import email.utils
import html
import json
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MEDIA_PATH = ROOT / "data" / "media.json"
OUT_HTML = ROOT / "docs" / "media.html"

RSS_QUERIES = [
    ('"홍태화" "경희대"', "ko", "KR", "KR:ko"),
    ('"홍태화" "이정태" 배터리', "ko", "KR", "KR:ko"),
    ('"홍태화" "대통령과학장학금"', "ko", "KR", "KR:ko"),
    ('"Tae Hwa Hong" "Kyung Hee"', "en-US", "US", "US:en"),
]

# Require at least one academic/domain anchor in title or description to avoid homonyms
REQUIRED_DOMAIN_TERMS = [
    "경희", "이정태", "유정목", "김두호", "융합바이오", "식물환경신소재",
    "지속가능에너지", "배터리", "이차전지", "리튬", "나트륨", "전고체",
    "칼코젠", "양극", "음극", "전극", "전해질", "대통령과학장학금",
    "연구장려금", "박사과정", "kyung hee", "battery", "chalcogen",
    "lithium", "electrode", "electrolyte", "solid-state",
]

# Explicit homonym & non-press academic publisher exclusions
EXCLUDED_TERMS = [
    "헤럴드경제", "한국수력원자력", "한수원", "홍태화 기자", "홍태화 차장",
    "wiley online library", "sciencedirect", "acs publications", "rsc publishing",
    "springerlink", "iopscience", "ssrn",
]


def normalize_text(s: str) -> str:
    return re.sub(r"[^a-z0-9가-힣]", "", (s or "").lower())


def extract_og_image(article_url: str) -> str:
    """Best-effort og:image extraction for newly discovered articles."""
    try:
        req = urllib.request.Request(
            article_url,
            headers={"User-Agent": "Mozilla/5.0 (compatible; ABCLabMediaSync/1.0)"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            final_url = resp.geturl()
            body = resp.read(250_000).decode("utf-8", errors="ignore")
        m = re.search(
            r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
            body,
            re.IGNORECASE,
        ) or re.search(
            r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']',
            body,
            re.IGNORECASE,
        )
        if m:
            img_url = html.unescape(m.group(1).strip())
            if img_url and not re.search(r"google\.com|gstatic\.com|meta\.png|default", img_url, re.IGNORECASE):
                return urllib.parse.urljoin(final_url, img_url)
    except Exception:
        pass
    return ""


def fetch_rss(query: str, hl: str, gl: str, ceid: str) -> list[dict]:
    url = (
        "https://news.google.com/rss/search?"
        + urllib.parse.urlencode({"q": query, "hl": hl, "gl": gl, "ceid": ceid})
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "ABCLabMediaSync/1.0 (mailto:opqr9681@khu.ac.kr)"
        },
    )
    items = []
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read()
        root = ET.fromstring(raw)
        for item in root.findall("./channel/item"):
            raw_title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            pub_raw = (item.findtext("pubDate") or "").strip()
            desc = (item.findtext("description") or "").strip()
            source_el = item.find("source")
            outlet = (source_el.text or "").strip() if source_el is not None else ""

            if not raw_title or not link:
                continue

            title = raw_title
            if outlet and title.endswith(f" - {outlet}"):
                title = title[: -(len(outlet) + 3)].strip()
            elif " - " in title and not outlet:
                parts = title.rsplit(" - ", 1)
                title, outlet = parts[0].strip(), parts[1].strip()

            combined_lc = f"{raw_title} {desc}".lower()
            if any(bad.lower() in combined_lc for bad in EXCLUDED_TERMS):
                continue
            if not any(term.lower() in combined_lc for term in REQUIRED_DOMAIN_TERMS):
                continue

            dt = None
            if pub_raw:
                try:
                    dt = email.utils.parsedate_to_datetime(pub_raw)
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                except Exception:
                    dt = None
            if dt is None:
                dt = datetime.now(timezone.utc)

            items.append({
                "year": dt.year,
                "date": dt.strftime("%Y-%m-%d"),
                "display_date": dt.strftime("%Y. %m"),
                "title": title,
                "outlet": outlet or "Google News",
                "tag": "",
                "image": "",
                "links": [{"label": outlet or "Article", "url": link}],
            })
    except Exception as exc:
        print(f"Google News RSS warning for query {query!r} (non-fatal): {exc}")
    return items


def is_duplicate(candidate: dict, existing_items: list[dict]) -> bool:
    cand_norm = normalize_text(candidate["title"])
    cand_urls = {lk["url"].strip() for lk in candidate.get("links", []) if lk.get("url")}
    cand_ym = candidate["date"][:7]

    for ex in existing_items:
        ex_norm = normalize_text(ex["title"])
        if cand_norm and ex_norm and (cand_norm == ex_norm or cand_norm in ex_norm or ex_norm in cand_norm):
            return True

        ex_urls = {lk["url"].strip() for lk in ex.get("links", []) if lk.get("url")}
        if cand_urls & ex_urls:
            return True

        if ex.get("date", "")[:7] == cand_ym:
            title_lc = candidate["title"].lower()
            for kw in ex.get("dedup_keywords", []):
                if kw.lower() in title_lc:
                    return True
    return False


def render_html(items: list[dict]) -> str:
    visible_items = [it for it in items if not it.get("hidden")]
    grouped: dict[int, list[dict]] = {}
    for it in visible_items:
        y = int(it.get("year", 2026))
        grouped.setdefault(y, []).append(it)

    years = sorted(grouped.keys(), reverse=True)
    sections = []
    for y in years:
        cards = []
        for it in grouped[y]:
            ddate = html.escape(it.get("display_date") or str(y))
            title = html.escape(it.get("title", ""))
            outlet = html.escape(it.get("outlet", ""))
            tag = (it.get("tag") or "").strip()
            tag_html = f' <span class="badge badge-dark">{html.escape(tag)}</span>' if tag else ""

            link_parts = []
            primary_url = ""
            for lk in it.get("links", []):
                u = (lk.get("url") or "").strip()
                lbl = html.escape((lk.get("label") or "Article").strip())
                if u:
                    if not primary_url:
                        primary_url = u
                    link_parts.append(
                        f'<a class="article-link" href="{html.escape(u)}" target="_blank" rel="noopener">{lbl} ↗</a>'
                    )
            links_html = " &nbsp;·&nbsp; ".join(link_parts)

            img_src = (it.get("image") or "").strip()
            thumb_html = ""
            if img_src:
                img_tag = (
                    f'<img src="{html.escape(img_src)}" alt="{title}" '
                    f'loading="lazy" referrerpolicy="no-referrer" '
                    f'onerror="this.closest(\'.media-thumb\').style.display=\'none\'">'
                )
                if primary_url:
                    thumb_html = (
                        f'<div class="media-thumb">'
                        f'<a href="{html.escape(primary_url)}" target="_blank" rel="noopener">{img_tag}</a>'
                        f'</div>'
                    )
                else:
                    thumb_html = f'<div class="media-thumb">{img_tag}</div>'

            cards.append(
                f'<div class="media-item">'
                f'{thumb_html}'
                f'<div class="media-body">'
                f'<div class="media-meta"><span class="media-date">[{ddate}]</span> <span class="media-outlet">{outlet}</span>{tag_html}</div>'
                f'<div class="media-title">{title}</div>'
                f'<div class="media-links">{links_html}</div>'
                f'</div>'
                f'</div>'
            )
        sections.append(f'<h2 class="year-header">{y}</h2>\n' + "\n".join(cards))

    body_content = "\n".join(sections)
    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ABC LAB — Media</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,700;0,900;1,400;1,700&display=swap" rel="stylesheet">
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      font-family: 'Roboto', -apple-system, BlinkMacSystemFont, 'Malgun Gothic', 'Segoe UI', sans-serif;
      color: #111111;
      background: #ffffff;
      margin: 0;
      padding: 4px 2px 24px 2px;
      line-height: 1.6;
    }}
    .media-note {{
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
    .year-header {{
      font-size: 22px;
      font-weight: 900;
      color: #111111;
      border-bottom: 2px solid #111111;
      padding-bottom: 4px;
      margin: 26px 0 12px 0;
    }}
    .year-header:first-of-type {{
      margin-top: 6px;
    }}
    .media-item {{
      display: flex;
      align-items: flex-start;
      gap: 16px;
      padding: 13px 15px;
      margin-bottom: 12px;
      border-left: 3px solid #d4d4d8;
      background: #fafafa;
      transition: border-color 0.15s ease, background 0.15s ease;
    }}
    .media-item:hover {{
      border-left-color: #111111;
      background: #f4f4f5;
    }}
    .media-thumb {{
      flex: 0 0 220px;
      width: 220px;
      height: 136px;
      overflow: hidden;
      border-radius: 4px;
      border: 1px solid #e4e4e7;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 4px;
    }}
    .media-thumb a {{
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
    }}
    .media-thumb img {{
      max-width: 100%;
      max-height: 100%;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      transition: transform 0.2s ease;
    }}
    .media-item:hover .media-thumb img {{
      transform: scale(1.02);
    }}
    .media-body {{
      flex: 1 1 auto;
      min-width: 0;
    }}
    .media-meta {{
      font-size: 13px;
      color: #52525b;
      margin-bottom: 5px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }}
    .media-date {{
      font-weight: 700;
      color: #111111;
    }}
    .media-outlet {{
      font-weight: 500;
      color: #3f3f46;
    }}
    .badge {{
      display: inline-block;
      font-size: 11.5px;
      font-weight: 700;
      padding: 1px 8px;
      border-radius: 10px;
      background: #f4f4f5;
      color: #18181b;
      border: 1px solid #d4d4d8;
    }}
    .badge-dark {{
      background: #111111;
      color: #ffffff;
      border-color: #111111;
    }}
    .media-title {{
      font-size: 15.5px;
      font-weight: 700;
      color: #111111;
      margin-bottom: 7px;
      line-height: 1.45;
    }}
    .media-links {{
      font-size: 13px;
      color: #27272a;
    }}
    .article-link {{
      font-size: 12.5px;
      font-weight: 700;
      color: #111111;
      text-decoration: underline;
    }}
    @media (max-width: 600px) {{
      .media-item {{
        flex-direction: column;
        gap: 10px;
      }}
      .media-thumb {{
        flex: none;
        width: 100%;
        height: 180px;
      }}
    }}
  </style>
</head>
<body>
<div class="media-note">
  <span>Press coverage &amp; university news featuring ABC LAB — automatically synced daily with Google News.</span>
  <a class="edit-trigger" href="./admin.html#media" target="_blank" rel="noopener" title="Edit Media">✎ Edit</a>
</div>
{body_content}
</body>
</html>
"""


def main():
    items = json.loads(MEDIA_PATH.read_text(encoding="utf-8"))
    added = 0

    for query, hl, gl, ceid in RSS_QUERIES:
        discovered = fetch_rss(query, hl, gl, ceid)
        for cand in discovered:
            if not is_duplicate(cand, items):
                if cand.get("links"):
                    cand["image"] = extract_og_image(cand["links"][0]["url"])
                items.append(cand)
                added += 1

    items.sort(key=lambda x: (int(x.get("year", 0)), str(x.get("date", ""))), reverse=True)
    if added > 0:
        MEDIA_PATH.write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    OUT_HTML.write_text(render_html(items), encoding="utf-8")
    print(f"Rendered {len(items)} media items ({added} new) -> {OUT_HTML}")


if __name__ == "__main__":
    main()
