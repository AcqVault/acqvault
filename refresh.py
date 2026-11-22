#!/usr/bin/env python3
"""
AcqVault corpus refresher — safe, gated, run-anytime.

    python3 refresh.py              fetch → diff → show report → ask before applying/shipping
    python3 refresh.py --dry-run    fetch → diff → report only (never writes anything)
    python3 refresh.py --yes        apply + commit + push without prompting
    python3 refresh.py --check      quick "anything new upstream?" (HEAD probes only, ~5s)

What it does
  RFO      — scrapes the per-part HTML pages on acquisition.gov (the same source the live
             section-level corpus was built from), rebuilds the rfo docs with L-markers,
             preserves every existing doc id via its stable #FAR_x_y anchor, and replaces
             ONLY the rfo docs in output/documents.json. Unchanged sections keep their old
             entry byte-for-byte (indexed_at included) so diffs stay minimal and honest.
  R-DFARS  — HEAD-checks the DoD deviation memos on acquisition.gov's hub (+ looks for new
             ones). If anything changed it downloads via fetch_dod_deviations.py and FLAGS
             the corpus re-extraction for review — it never guesses its way into the
             r-dfars docs. ALSO compares DPCAP's own class-deviation listing (the
             authority) against output/deviations.json: the hub never picked up DPCAP's
             Revision 1/2/3 memos or Part 270, which is how 20 parts went stale unseen.
             Re-ingest flagged parts with scripts/ingest_dpcap_docx.py --revised --apply.
  Others   — far-companion / category-management PDFs get a freshness probe + report only.
             fmr / compass / dafi are never touched.

Safety gates (any failure = nothing is written, site stays as-is)
  * every part page discovered on the hub must fetch and parse
  * new rfo doc count within ±10% of current
  * ≥95% of existing rfo anchors must still be found upstream
  * no parsed section may be suspiciously empty

Shipping (only after you say yes)
  regenerates doc-hashes + corpus-meta, bumps the service-worker cache version, updates the
  hero indexed-count fallback, appends the run to output/changes-log.json (the change-page
  ledger), commits as the AcqVault author and pushes.
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

BASE_DIR = Path(__file__).parent
DOCS_PATH = BASE_DIR / "output" / "documents.json"
CHANGES_LOG = BASE_DIR / "output" / "changes-log.json"
REPORT_PATH = BASE_DIR / "output" / "refresh-report.json"

SITE = "https://www.acquisition.gov"
HUB_URL = SITE + "/far-overhaul/far-part-deviation-guide"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")

RFO_COUNT_TOLERANCE = 0.10   # ±10% doc-count drift allowed
ANCHOR_COVERAGE_MIN = 0.95   # ≥95% of old anchors must still exist
MIN_CONTENT_CHARS = 10   # catches broken parses; legit "[Reserved]" stubs are longer

session = requests.Session()
session.headers["User-Agent"] = UA


def fail(msg):
    print("\n✗ GATE FAILED: " + msg)
    print("  Nothing was written. The site is unchanged.")
    sys.exit(2)


def get(url, tries=3):
    last = None
    for attempt in range(tries):
        try:
            r = session.get(url, timeout=45)
            r.raise_for_status()
            return r
        except Exception as e:  # noqa: BLE001 — retry then surface
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError("fetch failed after {} tries: {} ({})".format(tries, url, last))


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ── RFO: scrape per-part HTML pages ───────────────────────────────────────────

def discover_part_pages():
    """Hub page → sorted list of (part_number, url)."""
    html = get(HUB_URL).text
    slugs = sorted(set(re.findall(r"far-overhaul-part-(\d+)", html)), key=int)
    if not slugs:
        fail("hub page listed zero part pages — layout may have changed: " + HUB_URL)
    return [(int(n), "{}/far-overhaul-part-{}".format(HUB_URL, n)) for n in slugs]


# The RFO parser lives in scripts/parse_rfo_html.py — the same code that built the
# corpus from this HTML on 2026-07-21, tables included. This file used to carry its
# own p/li-only parser; the first refresh after the HTML re-ingest re-parsed 314
# sections without their tables and corpus_health (rightly) refused the ship.
# One parser, imported, so the two can never drift again.
sys.path.insert(0, str(BASE_DIR / "scripts"))
from parse_rfo_html import parse_part as _shared_parse_part  # noqa: E402
from repair_split_citations import repair_content, section_index  # noqa: E402

RFO_HTML_CACHE = BASE_DIR / "_local_archive" / "rfo-html"


def parse_part_page(part_num, url, html):
    """One part page → list of section docs (id-less; ids mapped later)."""
    docs = _shared_parse_part(html, part_num)
    for d in docs:
        num_match = re.match(r"(Subpart\s+[\d.]+|[\d.]+(?:-\d+)*)", d["title"])
        d["filename"] = "RFO " + (num_match.group(1) if num_match else d["anchor"])
        d["url"] = url + "#" + d["anchor"]
    return docs


def refresh_rfo(existing_rfo):
    pages = discover_part_pages()
    print("RFO: {} part pages on the hub (corpus currently covers {} parts)".format(
        len(pages), len({d["part"] for d in existing_rfo})))
    old_by_anchor = {d["anchor"]: d for d in existing_rfo}
    old_parts = {d["part"] for d in existing_rfo}
    new_docs_raw = []
    RFO_HTML_CACHE.mkdir(parents=True, exist_ok=True)
    for i, (part_num, url) in enumerate(pages):
        html = get(url).text
        # keep the cache current so parser iterations never re-fetch
        (RFO_HTML_CACHE / "part-{}.html".format(part_num)).write_text(html, encoding="utf-8")
        parsed = parse_part_page(part_num, url, html)
        if not parsed:
            # reserved/empty parts (e.g. Part 38 "[Reserved]") are fine as long as
            # the corpus never had content for them either
            if str(part_num) in old_parts:
                fail("part page parsed to zero sections (layout change?): " + url)
            print("  part {:>3}: reserved/no content — skipped".format(part_num))
            continue
        new_docs_raw.extend(parsed)
        print("  part {:>3}: {:>3} sections".format(part_num, len(parsed)), end="\r")
        if i < len(pages) - 1:
            time.sleep(0.35)
    print()

    # Upstream line-wrap artifacts split citation numbers ("52.209- 4" appeared
    # in the 2026-08 re-render); rejoin with the proven repair logic BEFORE the
    # old-vs-new compare, or the already-repaired corpus doc would read as
    # "modified" on every future run. Joins across a newline would shift table
    # spans, so those are left alone (repair_split_citations.py handles them).
    _idx = section_index(new_docs_raw)
    for d in new_docs_raw:
        repaired = repair_content(d["content"], _idx, "rfo")
        if repaired != d["content"] and repaired.count("\n") == d["content"].count("\n"):
            d["content"] = repaired

    # gates -------------------------------------------------------------------
    if existing_rfo:
        drift = abs(len(new_docs_raw) - len(existing_rfo)) / float(len(existing_rfo))
        if drift > RFO_COUNT_TOLERANCE:
            fail("rfo doc count moved {} → {} ({:+.0%}) — beyond the ±{:.0%} gate".format(
                len(existing_rfo), len(new_docs_raw), drift, RFO_COUNT_TOLERANCE))
        found = {d["anchor"] for d in new_docs_raw}
        missing = [a for a in old_by_anchor if a not in found]
        coverage = 1.0 - len(missing) / float(len(old_by_anchor))
        if coverage < ANCHOR_COVERAGE_MIN:
            fail("only {:.1%} of existing sections found upstream (gate {:.0%}). First missing: {}".format(
                coverage, ANCHOR_COVERAGE_MIN, ", ".join(missing[:5])))
    thin = [d for d in new_docs_raw
            if len(d["content"]) < MIN_CONTENT_CHARS and d["content"] != d["title"]]
    if thin:
        fail("{} sections parsed nearly empty, e.g. {}".format(len(thin), thin[0]["anchor"]))
    seen, dups = set(), set()
    for d in new_docs_raw:
        if d["anchor"] in seen:
            dups.add(d["anchor"])
        seen.add(d["anchor"])
    if dups:
        fail("duplicate section anchors parsed (would collide ids): " + ", ".join(sorted(dups)[:5]))

    # id preservation + byte-identical reuse of unchanged docs -----------------
    final, added, modified, removed = [], [], [], []
    part_status = {}
    for d in existing_rfo:
        part_status.setdefault(d["part"], d.get("status", "Active deviation"))
    stamp = now_iso()
    for d in new_docs_raw:
        old = old_by_anchor.get(d["anchor"])
        if old is not None and old["content"] == d["content"] and old["title"] == d["title"]:
            final.append(old)                       # untouched → keep byte-for-byte
            continue
        doc = {
            "title": d["title"], "content": d["content"], "part": d["part"],
            "id": old["id"] if old else hashlib.sha1(("rfo|" + d["anchor"]).encode()).hexdigest()[:16],
            "source": "rfo",
            "filename": old["filename"] if old else d["filename"],
            "status": old["status"] if old else part_status.get(d["part"], "Active deviation"),
            "indexed_at": stamp,
            "url": d["url"],
            "date": old.get("date", "") if old else "",
            "anchor": d["anchor"],
        }
        if d.get("tables"):
            doc["tables"] = d["tables"]
        final.append(doc)
        (modified if old else added).append(doc)
    found = {d["anchor"] for d in new_docs_raw}
    removed = [old_by_anchor[a] for a in old_by_anchor if a not in found]
    return final, added, modified, removed


# ── R-DFARS + other PDFs: freshness probes ────────────────────────────────────

def head_info(url):
    try:
        r = session.head(url, timeout=30, allow_redirects=True)
        return r.headers.get("last-modified", ""), int(r.headers.get("content-length") or 0)
    except Exception:
        return "", -1


def check_rdfars():
    """Compare the hub's DoD memo list against local R-DFARS/*.pdf. Returns summary string."""
    html = get(HUB_URL).text
    remote = sorted(set(re.findall(r'href="(/sites/[^"]*DoD[^"]*\.pdf)"', html, re.I)))
    local = {p.name: p.stat().st_size for p in (BASE_DIR / "R-DFARS").glob("*.pdf")}
    new_files, changed = [], []
    for href in remote:
        name = href.rsplit("/", 1)[-1]
        if name not in local:
            new_files.append(name)
            continue
        _, size = head_info(SITE + href)
        if size > 0 and size != local[name]:
            changed.append(name)
    if not new_files and not changed and len(remote) == len(local):
        return "current ({} memos, all sizes match)".format(len(local)), False
    parts = []
    if new_files:
        parts.append("{} NEW memo(s): {}".format(len(new_files), ", ".join(new_files[:4])))
    if changed:
        parts.append("{} changed: {}".format(len(changed), ", ".join(changed[:4])))
    if len(remote) != len(local):
        parts.append("count remote {} vs local {}".format(len(remote), len(local)))
    return "; ".join(parts), True


def check_dpcap():
    """DPCAP's listing is the authority for DoD class deviations; acquisition.gov's hub
    mirrors only the ORIGINAL memos and silently missed every revision. Compare the
    listing's deviation number + revision per part against output/deviations.json."""
    sys.path.insert(0, str(BASE_DIR / "scripts"))
    from ingest_dpcap_docx import LISTING_URL, parse_listing, stale_parts
    try:
        listing = parse_listing(get(LISTING_URL).text)
    except Exception as e:  # noqa: BLE001 — a probe failure is "unknown", not "changed"
        return "probe FAILED ({}) — unknown, not assumed changed".format(e), False
    if len(listing) < 40:     # the page shape changed; say so rather than report "current"
        return "listing parsed only {} parts — parser needs a look".format(len(listing)), True
    devs = json.loads((BASE_DIR / "output" / "deviations.json").read_text(encoding="utf-8"))
    stale = stale_parts(listing, devs)
    if not stale:
        return "current ({} parts match DPCAP's listing)".format(len(listing)), False
    return "{} part(s) newer on DPCAP than deviations.json: {} — run " \
           "python3 scripts/ingest_dpcap_docx.py --revised --apply".format(
               len(stale), ", ".join("{} {} rev{}".format(p, listing[p]["dars"], listing[p]["revision"])
                                     for p in stale)), True


def check_rdfars_coverage():
    """Every R-DFARS/*.pdf memo must actually have docs in the corpus. The
    freshness check above only proves a memo was DOWNLOADED — it can't see a memo
    that was downloaded yet never split into sections (Parts 24/34/35/40/41/50
    sat un-ingested this way, invisible to every corpus-keyed check because a
    part with zero docs has zero fragments to notice). This keys off the source
    PDF inventory instead, so that gap can't hide again."""
    # Memos with only a cover letter and no 2XX.y section text — nothing to
    # ingest. Part 48's memo is 2,479 chars, zero section headings (verified).
    BENIGN_NO_SECTIONS = {"48"}
    docs = json.loads(DOCS_PATH.read_text(encoding="utf-8"))
    have_parts = {str(d["part"]) for d in docs if d and d.get("source") == "r-dfars"}
    missing = []
    for pdf in sorted((BASE_DIR / "R-DFARS").glob("DoD_RFO_Deviation_Part-*.pdf")):
        m = re.search(r"Part-(\d+)\.pdf$", pdf.name)
        if not m:
            continue
        part = str(int(m.group(1)))
        if part in BENIGN_NO_SECTIONS:
            continue
        # A memo with only a cover letter (no 2XX.y section text) legitimately
        # yields no docs; flag only memos whose part is wholly absent from the
        # corpus so a maintainer can confirm it's substantive before ingesting.
        if part not in have_parts:
            missing.append((part, pdf.name))
    # Parts sourced from DPCAP (revisions, Part 270) have no hub PDF to glob; their
    # deviations.json row points at the signed memo on acq.osd.mil instead.
    devs = json.loads((BASE_DIR / "output" / "deviations.json").read_text(encoding="utf-8"))
    for row in devs:
        p = str(row.get("rfo_part"))
        if "acq.osd.mil" in (row.get("pdf_url") or "") and p not in BENIGN_NO_SECTIONS \
                and p not in have_parts and all(p != m[0] for m in missing):
            missing.append((p, row["pdf_url"].rsplit("/", 1)[-1]))
    if missing:
        return "⚠ {} memo(s) DOWNLOADED BUT NOT INGESTED: {}".format(
            len(missing), ", ".join("Part {} ({})".format(p, n) for p, n in missing)), True
    return "coverage OK ({} memos all have corpus docs)".format(
        len(list((BASE_DIR / "R-DFARS").glob("DoD_RFO_Deviation_Part-*.pdf")))), False


def check_static_pdf(label, url, local_glob, download=True):
    """Probe an acquisition.gov PDF; when it changed upstream, pull the new copy
    into the tracked source folder (validated as a real PDF first). The corpus
    re-extraction for these sources is deliberately a supervised session job."""
    lm, size = head_info(url)
    local = sorted(BASE_DIR.glob(local_glob))
    lsize = local[0].stat().st_size if local else 0
    # head_info returns -1 when the probe itself failed (timeout, DNS, 5xx). That
    # is "I could not tell", not "it changed" — reporting a network blip as
    # "CHANGED upstream (remote -1B)" would send someone re-extracting a source
    # that never moved, and would also trigger the download branch below.
    # check_rdfars already guards this with `size > 0`; this call site did not.
    if size < 0:
        return "{}: probe FAILED (no response from acquisition.gov) — " \
               "unknown, not assumed changed".format(label), False
    if size == lsize:
        return "{}: current".format(label), False
    msg = "{}: CHANGED upstream (remote {:,}B vs local {:,}B, last-modified {})".format(
        label, size, lsize, lm or "?")
    if download and local:
        data = get(url).content
        if data[:5] == b"%PDF-" and len(data) > 100000:
            local[0].write_bytes(data)
            msg += " — new PDF downloaded to {}".format(local[0].relative_to(BASE_DIR))
        else:
            msg += " — download did NOT look like a valid PDF ({} bytes), left untouched".format(len(data))
    return msg, True


# ── Threshold watch ───────────────────────────────────────────────────────────

MONEY_RE = re.compile(r"\$[\d][\d,.]*(?:\s?(?:million|billion))?")


def threshold_watch(existing_rfo, final_rfo, modified):
    """Two drift alarms for the Toolkit threshold widget:
    (a) modified sections whose dollar figures changed (a value the widget quotes
        may have moved), and (b) widget citations that no longer resolve to a
        section in the refreshed corpus (the RFO renumbered — fix widgets.js)."""
    old_by_anchor = {d["anchor"]: d for d in existing_rfo}
    dollar_drift = []
    for d in modified:
        o = old_by_anchor.get(d.get("anchor"))
        if not o:
            continue
        om, nm = set(MONEY_RE.findall(o["content"])), set(MONEY_RE.findall(d["content"]))
        if om != nm:
            dollar_drift.append({"title": d["title"], "part": d["part"],
                                 "gone": sorted(om - nm), "new": sorted(nm - om)})
    widget = BASE_DIR / "assets" / "widgets.js"
    cites = re.findall(r"cite:\s*'RFO ([^']+)'", widget.read_text()) if widget.exists() else []
    first_words = {d["title"].split()[0] for d in final_rfo}
    subpart_words = {d["title"].split()[1] for d in final_rfo if d["title"].startswith("Subpart ")}
    broken = [c for c in set(cites) if c not in first_words and c not in subpart_words]
    if dollar_drift or broken:
        print("\n⚠ THRESHOLD WATCH")
        if broken:
            print("  Toolkit citations that no longer resolve in the corpus (fix assets/widgets.js):")
            for c in sorted(broken):
                print("    · RFO " + c)
        if dollar_drift:
            print("  Modified sections with changed dollar figures (check the Toolkit values):")
            for e in dollar_drift[:15]:
                print("    · Part {:>3}  {}  −{} +{}".format(
                    e["part"], e["title"][:58], e["gone"] or "[]", e["new"] or "[]"))
            if len(dollar_drift) > 15:
                print("    · … and {} more (full list in refresh-report.json)".format(len(dollar_drift) - 15))
    return {"dollar_drift": dollar_drift, "broken_widget_cites": sorted(broken)}


def _deck_texts(deck):
    """Yield (kind, id, topic, text) for every human-facing string in the study deck —
    questions, answers, distractors, debriefs, refs, scenario prose, asks, scripts,
    facts, baits, key moves, follow-up hints/debriefs, and coach lines."""
    for pool in ("recall_basic", "recall_advanced", "thresholds"):
        for c in deck.get(pool, []):
            topic = c.get("topic", pool)
            for f in ("q", "a", "x", "ref"):
                if c.get(f):
                    yield pool, c["id"], topic, c[f]
            for opt in c.get("d") or []:
                yield pool, c["id"], topic, opt
    for s in deck.get("scenarios", []):
        topic = "/".join(s.get("topics") or [])
        for f in ("scenario", "ask", "script", "board_answer"):
            if s.get(f):
                yield "scenario", s["id"], topic, s[f]
        for fact in s.get("facts") or []:
            yield "scenario", s["id"], topic, fact.get("fact", "") + " " + fact.get("why", "")
        for fw in s.get("frameworks") or []:
            yield "scenario", s["id"], topic, (fw if isinstance(fw, str) else fw.get("framework", "") + " " + fw.get("why", ""))
        for b in s.get("baits") or []:
            yield "scenario", s["id"], topic, b
        for k in s.get("key_moves") or []:
            yield "scenario", s["id"], topic, k
        for fu in s.get("follow_ups") or []:
            if isinstance(fu, dict):
                yield "scenario", s["id"], topic, " ".join(filter(None, (fu.get("q"), fu.get("h"), fu.get("d"))))
            else:
                yield "scenario", s["id"], topic, fu
        co = s.get("coach") or {}
        yield "scenario", s["id"], topic, " ".join(filter(None, (co.get("qtype"), co.get("rule"), co.get("cite"))))


DECK_PATH = BASE_DIR / "assets" / "study-deck.json"
DECK_CITE_RE = re.compile(r"\b(RFO|R-DFARS)\s+(?:Part\s+(\d+)|(\d+(?:\.[\d]+)*(?:-\d+)?))")


def study_deck_watch(final_rfo, all_docs, modified):
    """Guards the /study question deck (assets/study-deck.json) against corpus drift.
    Runs on every refresh, alongside threshold_watch:
      (a) BROKEN CITES — every 'RFO x.y' / 'RFO Part N' / 'R-DFARS x.y' the deck quotes
          must still resolve to a section in the refreshed corpus (renumbering breaks
          study answers silently);
      (b) CONTENT REVIEW — any deck item whose text cites a section this run MODIFIED
          gets flagged: the rule the question teaches may have changed. Reviewing the
          flagged questions is a supervised job — tell your assistant AcqVault's study
          deck needs a review pass and it will re-verify each one against the new text.
    The deck itself is never auto-edited; this is an alarm, not a mutation."""
    if not DECK_PATH.exists():
        return {"skipped": "no study deck"}
    deck = json.loads(DECK_PATH.read_text())

    # resolution sets from the refreshed corpus
    rfo_sections = {d["title"].split()[0] for d in final_rfo}                       # "6.103", "15.404-1", …
    rfo_subparts = {d["title"].split()[1] for d in final_rfo if d["title"].startswith("Subpart ")}
    rfo_parts = {str(d["part"]) for d in final_rfo}
    rd_docs = [d for d in all_docs if d.get("source") == "r-dfars"]
    rd_tokens = set()
    for d in rd_docs:
        for w in d["title"].replace("—", " ").split():
            if w and w[0].isdigit():
                rd_tokens.add(w.rstrip(".,"))

    def rfo_resolves(sec):
        if sec in rfo_sections or sec in rfo_subparts:
            return True
        base = sec.split("-")[0]                       # 6.103-1 → 6.103
        if base in rfo_sections or base in rfo_subparts:
            return True
        # A bare part number written without the word "Part" ("RFO 14") is a real
        # reference; anything with a dot must name something that exists.
        #
        # This used to fall back to `sec.split(".")[0] in rfo_parts` for EVERY
        # cite, so a section deleted from part 6 still "resolved" because part 6
        # exists. That hid a live one: a scenario cited "RFO 19.8, the 8(a)
        # follow-on trap" — legacy FAR numbering. The RFO restructured part 19
        # into subparts 19.1/19.2/19.3 only; there is no 19.8, and the follow-on
        # rule is at 19.108-11. The blanket fallback reported it green.
        return "." not in sec and sec in rfo_parts

    def rd_resolves(sec):
        if any(t == sec or t.startswith(sec + ".") for t in rd_tokens):
            return True
        return any(t.startswith(sec) for t in rd_tokens)  # "217.74" ← "217.7401" etc.

    modified_secs = {d["title"].split()[0] for d in modified}
    modified_parts = {str(d["part"]) for d in modified}

    broken, review = {}, {}
    for kind, item_id, topic, text in _deck_texts(deck):
        for m in DECK_CITE_RE.finditer(text or ""):
            book, part_no, sec = m.group(1), m.group(2), m.group(3)
            label = "{} {}".format(book, "Part " + part_no if part_no else sec)
            # (a) does the cite still resolve?
            ok = True
            if book == "RFO":
                ok = (part_no in rfo_parts) if part_no else rfo_resolves(sec)
            else:
                ok = rd_resolves(part_no or sec)
            if not ok:
                broken.setdefault(label, set()).add("{}:{}".format(kind, item_id))
            # (b) does the cite touch a section this run modified?
            if book == "RFO" and modified:
                hit = (part_no and part_no in modified_parts) or \
                      (sec and (sec in modified_secs or sec.split("-")[0] in modified_secs))
                if hit:
                    review.setdefault("{}:{}".format(kind, item_id), set()).add(label)

    broken_out = {k: sorted(v) for k, v in sorted(broken.items())}
    review_out = {k: sorted(v) for k, v in sorted(review.items())}
    if broken_out or review_out:
        print("\n⚠ STUDY DECK WATCH (assets/study-deck.json)")
        if broken_out:
            print("  Deck citations that no longer resolve in the corpus (fix the questions):")
            for c, items in list(broken_out.items())[:12]:
                print("    · {}  ({} item{}: {})".format(c, len(items), "s" if len(items) != 1 else "", ", ".join(items[:4])))
        if review_out:
            print("  Deck items citing sections MODIFIED this run — supervised review needed:")
            for item, cites in list(review_out.items())[:15]:
                print("    · {}  cites {}".format(item, ", ".join(cites)))
            if len(review_out) > 15:
                print("    · … and {} more (full list in refresh-report.json)".format(len(review_out) - 15))
        print("  → Reviewing flagged questions is a supervised job — tell your assistant the")
        print("    study deck needs a review pass; it will re-verify each against the new text.")
    else:
        print("\n✓ STUDY DECK WATCH: all deck citations resolve; no flagged questions this run.")
    return {"broken_deck_cites": broken_out, "review_items": review_out}


def grid_watch(all_docs):
    """The Browse tile grid (PARTS_BY_SOURCE in assets/app.js) is hand-maintained
    and can drift from the corpus — that's how RFO Part 35 went missing from
    Browse for weeks while search and the hub served it fine (found 2026-07-16;
    FAR Companion had 16 stranded parts the same day). Diff corpus parts against
    the grid for every source, both directions, and yell about any gap."""
    import re as _re
    app = (BASE_DIR / "assets" / "app.js").read_text()
    i = app.index("PARTS_BY_SOURCE")
    corpus_parts = {}
    for d in all_docs:
        if not d:
            continue
        corpus_parts.setdefault(d["source"], set()).add(str(d.get("part")))
    problems = {}
    for src in ["rfo", "r-dfars", "far-companion", "category-management", "afi-63-138", "fmr"]:
        m = _re.search(r"'%s'\s*:\s*\[(.*?)\n\s*\](?=,|\s*\})" % src, app[i:], _re.S)
        if not m:
            continue
        tiles = {n for n, _ in _re.findall(r"\[\s*'?(\w+)'?\s*,\s*'([^']*)'\]", m.group(1))}
        if src == "r-dfars":  # tiles say 2XX; the corpus stores XX
            tiles = {str(int(n) - 200) if n.isdigit() and len(n) == 3 and n.startswith("2") else n for n in tiles}
        cp = corpus_parts.get(src, set())
        missing, dead = sorted(cp - tiles, key=str), sorted(tiles - cp, key=str)
        if missing or dead:
            problems[src] = {"corpus_parts_without_tile": missing, "tiles_without_corpus_content": dead}
    if problems:
        print("\n⚠ GRID WATCH (assets/app.js PARTS_BY_SOURCE)")
        for src, p in problems.items():
            if p["corpus_parts_without_tile"]:
                print("  · {}: corpus parts with NO Browse tile: {}".format(src, ", ".join(p["corpus_parts_without_tile"])))
            if p["tiles_without_corpus_content"]:
                print("  · {}: DEAD tiles (no corpus content): {}".format(src, ", ".join(p["tiles_without_corpus_content"])))
        print("  → Fix the tile list (labels come from the part's own scope text) — a supervised job.")
    else:
        print("\n✓ GRID WATCH: every Browse tile matches the corpus, both directions.")
    return problems


VEHICLES_PATH = BASE_DIR / "assets" / "vehicles.json"


def prune_expired_vehicles():
    """Owner rule: a vehicle whose ordering window has closed is never listed.

    vehicle_watch only WARNED and left the removal to whoever read the warning, so
    the rule depended on a human being in the loop on the right day. It enforces
    itself now.

    Deleting the entry is not the whole job. widgets.js fetches
    assets/vehicles.json?v=N and /assets/* is served immutable for 30 days, so a
    prune that does not bump that key leaves every returning client pinned to the
    old list — the same cache trap the freshness stamp hit. deck_health enforces
    that a ?v= EXISTS; nothing enforced that it moves.

    ordering_end null (GSA MAS, the ESI agreements) means no published window, not
    a closed one — those are left alone. An unparseable date is a data bug, not a
    closure, so it is reported rather than acted on. Removed entries stay in git.
    """
    import datetime
    if not VEHICLES_PATH.exists():
        return []
    data = json.loads(VEHICLES_PATH.read_text())
    today = datetime.date.today()
    keep, dropped, unparseable = [], [], []
    for v in data.get("vehicles", []):
        end = v.get("ordering_end")
        if not end:
            keep.append(v)
            continue
        try:
            expired = datetime.date.fromisoformat(end) < today
        except (ValueError, TypeError):
            unparseable.append("{} ({!r})".format(v.get("id"), end))
            keep.append(v)
            continue
        (dropped if expired else keep).append(v)
    if unparseable:
        print("\n\u26a0 vehicles.json: unreadable ordering_end, left in place: "
              + ", ".join(unparseable))
    if not dropped:
        return []
    data["vehicles"] = keep
    VEHICLES_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    print("\n\u2702 VEHICLE PRUNE (owner rule: closed vehicles are never listed)")
    for v in dropped:
        print("  removed {} [{}] — ordering ended {}".format(
            v.get("name"), v.get("id"), v.get("ordering_end")))
    wid = BASE_DIR / "assets" / "widgets.js"
    txt = wid.read_text()
    m = re.search(r"vehicles\.json\?v=(\d+)", txt)
    if m:
        nxt = int(m.group(1)) + 1
        wid.write_text(txt.replace(m.group(0), "vehicles.json?v={}".format(nxt), 1))
        print("  assets/vehicles.json ?v={} -> ?v={} (immutable cache)".format(m.group(1), nxt))
    else:
        print("  \u26a0 no vehicles.json ?v= key in widgets.js — bump it by hand or "
              "clients keep the old list for 30 days")
    print("  → check whether a successor vehicle should be added; that is still a "
          "supervised job.")
    return [{"id": v.get("id"), "name": v.get("name"),
             "ordering_end": v.get("ordering_end")} for v in dropped]


def vehicle_watch():
    """Flag curated contract-vehicle entries (assets/vehicles.json) whose ordering
    windows have closed or close soon, and remind the operator to spot-check the
    sponsor pages. The directory is never auto-edited — updating it is a supervised
    job, same as the study deck."""
    import datetime
    path = BASE_DIR / "assets" / "vehicles.json"
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text())
    except Exception as e:
        print("\n⚠ VEHICLE WATCH: assets/vehicles.json failed to parse ({}) — fix it.".format(e))
        return {"parse_error": str(e)}
    today = datetime.date.today()
    expired, closing = [], []
    for v in data.get("vehicles", []):
        if v.get("ordering") == "pending":
            continue  # pre-award; listed under "On the horizon"
        end = v.get("ordering_end")
        if not end:
            continue
        try:
            d = datetime.date.fromisoformat(end)
        except ValueError:
            continue
        days = (d - today).days
        if days < 0:
            expired.append("{} (ordering ended {})".format(v.get("name", v.get("id", "?")), end))
        elif days <= 180:
            closing.append("{} (ordering ends {}, {}d)".format(v.get("name", v.get("id", "?")), end, days))
    verified = data.get("verified_as_of", "")
    stale_dir = False
    try:
        stale_dir = (today - datetime.date.fromisoformat(verified)).days > 120 if verified else True
    except ValueError:
        stale_dir = True
    if expired or closing or stale_dir:
        print("\n⚠ VEHICLE WATCH (assets/vehicles.json)")
        if expired:
            print("  Entries whose ordering window has CLOSED — REMOVE them (owner rule: closed vehicles")
            print("  are never listed) and add the successor vehicle if one exists:")
            for s in expired:
                print("    · " + s)
        if closing:
            print("  Ordering windows closing within 180 days — verify successor/transition guidance:")
            for s in closing:
                print("    · " + s)
        if stale_dir:
            print("  Directory last verified {} — spot-check fees/status against the sponsor pages".format(verified or "(never)"))
            print("  (GSA ITVMO it-vehicles list, sewp.nasa.gov, nitaac.nih.gov, chess.army.mil) and bump verified_as_of.")
        print("  → Updating the directory is a supervised job — tell your assistant the vehicle")
        print("    directory needs a review pass; new vehicles are added by hand, never scraped.")
    else:
        print("\n✓ VEHICLE WATCH: no expired/closing ordering windows; directory verified {}.".format(verified))
    return {"expired": expired, "closing_soon": closing, "verified_as_of": verified, "stale": stale_dir}


# ── documents.json merge + ship ───────────────────────────────────────────────

def load_docs():
    return json.loads(DOCS_PATH.read_text())


def write_docs(all_docs):
    DOCS_PATH.write_text(json.dumps(all_docs, ensure_ascii=False))


def merge_rfo(all_docs, new_rfo):
    """Replace the rfo block in place, preserving overall source order."""
    out, inserted = [], False
    for d in all_docs:
        if d["source"] == "rfo":
            if not inserted:
                out.extend(sorted(new_rfo, key=lambda x: int(x["part"])))
                inserted = True
            continue
        out.append(d)
    if not inserted:
        out = sorted(new_rfo, key=lambda x: int(x["part"])) + out
    return out


def bump_service_worker():
    sw = BASE_DIR / "sw.js"
    text = sw.read_text()
    m = re.search(r"acqvault-v(\d+)", text)
    if not m:
        print("  ⚠ could not find cache version in sw.js — bump it manually")
        return None
    new = "acqvault-v{}".format(int(m.group(1)) + 1)
    sw.write_text(text.replace(m.group(0), new))
    return new


def update_hero_count(total):
    idx = BASE_DIR / "index.html"
    text = idx.read_text()
    new_text = re.sub(r"<strong>[\d,]+</strong> indexed sections",
                      "<strong>{:,}</strong> indexed sections".format(total), text)
    if new_text != text:
        idx.write_text(new_text)


def stamp_checked(run_at):
    """Record that we checked upstream, even on a run where nothing moved.

    corpus-meta.json's generated_at is written by gen_doc_hashes.py inside ship(),
    which the zero-change path never reaches. So a sweep that re-fetched all 51 part
    pages and PROVED the copy current still left the homepage staleness bar counting
    days since the last time the text happened to move — it read "last re-indexed 23
    days ago" the morning after a clean sweep. generated_at stays the last content
    change; checked_at is the freshness clock the bar should actually run on.
    """
    meta_path = BASE_DIR / "output" / "corpus-meta.json"
    if not meta_path.exists():
        print("  \u26a0 corpus-meta.json missing — freshness clock not stamped")
        return
    meta = json.loads(meta_path.read_text())
    meta["checked_at"] = run_at
    meta_path.write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False))


def append_changes_log(entry):
    log = json.loads(CHANGES_LOG.read_text()) if CHANGES_LOG.exists() else []
    log.append(entry)
    CHANGES_LOG.write_text(json.dumps(log, ensure_ascii=False, indent=1))


def run_health_gates(abort_msg="✗ SHIP ABORTED — fix the failing check(s) above, then re-run."):
    """The two read-only gates, so they can run on a no-RFO-diff run too.

    They used to live only inside ship(), which is unreachable when the RFO text
    has not moved — precisely the path taken when another source is re-extracted
    in-session. A run that only touched R-DFARS/PGI/SSP therefore validated
    nothing at all. Returns True when both pass.
    """
    # Stamp before the gates, not after: render_health FAILS on a token that does not
    # match its file, and the fix is mechanical, so do it rather than abort on it.
    print("\nStamping index.html asset tokens…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "stamp_assets.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n" + abort_msg)
        return False
    print("\nCorpus health…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "corpus_health.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n" + abort_msg)
        return False
    print("\nRender health…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "render_health.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n" + abort_msg)
        return False
    # Deck health — the shipped assets/study-deck.json is a committed artefact
    # that nothing here rebuilds or reads, so a corpus edit could silently
    # invalidate a study card's verbatim quote or deep link. Rejoining 113 split
    # citations rewrote text five ladder quotes span; they survived, but only
    # because someone checked by hand.
    print("\nDeck health…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "deck_health.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n" + abort_msg)
        return False
    # Source Selection Simulator citations. assets/source-selection.js says in its
    # own header that these "are gated by scripts/check_sim_citations.py before
    # ship" — which was not true of anything: nothing invoked it. Now it is.
    print("\nSource-selection citations…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "check_sim_citations.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n" + abort_msg)
        return False
    # api/_seo.js calls this "the gate that keeps the outline honest" and nothing ran
    # it. It was failing when I finally did: the outline's threshold section had become
    # seven lessons and the script still expected one. A gate nobody runs is a comment.
    print("\nCourse outline…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "course_outline_health.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n" + abort_msg)
        return False
    return True


def ship_ledger(run_at):
    """Commit the freshness stamp on a run where the corpus text did not move.

    ship() is the wrong tool here — gen_doc_hashes.py would rewrite generated_at and
    claim the text moved. But the stamp still has to reach users: sw.js serves
    /output/ CACHE-FIRST with no ?v key, so a new checked_at stays invisible to every
    returning PWA client until CACHE is bumped — and returning clients are exactly the
    audience the staleness bar is written for.
    """
    new_cache = bump_service_worker()
    if new_cache:
        print("  service worker cache -> " + new_cache)
    files = ["output/corpus-meta.json", "output/changes-log.json",
             "output/refresh-report.json", "sw.js",
             "assets/vehicles.json", "assets/widgets.js"]
    subprocess.run(["git", "add"] + files, cwd=str(BASE_DIR), check=True)
    subprocess.run(["git", "commit",
                    "--author=AcqVault <287015657+AcqVault@users.noreply.github.com>",
                    "-m", "Corpus sweep {}: all sources verified current".format(run_at[:10])],
                   cwd=str(BASE_DIR), check=True)
    subprocess.run(["git", "push"], cwd=str(BASE_DIR), check=True)
    print("  pushed. Vercel will deploy in ~1 minute.")


def ship(summary_line):
    print("\nShipping…")
    # PDF page furniture / mid-sentence splits (idempotent; never touches rfo, so it cannot
    # show up as an RFO diff on /changes). Runs BEFORE gen_doc_hashes so hash-carry.json
    # keeps a pinned clause from flagging "Updated" for a cosmetic cleanup.
    subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "repair_pdf_artifacts.py"), "--apply"],
                   cwd=str(BASE_DIR), check=True)
    subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "gen_doc_hashes.py")],
                   cwd=str(BASE_DIR), check=True)
    stamp_checked(now_iso())
    # Corpus health gate — every check here exists because the problem shipped
    # to production once (tofu glyphs, literal "L1:" markers, page furniture
    # wedged mid-section, swallowed PGI attachments, PDF lines broken
    # mid-sentence, un-ingested memos). A non-zero exit stops the ship and the
    # failing check names the repair script to run.
    # Render health proves the RENDERERS can read what corpus_health says is valid.
    # The DFARS PGI passed every corpus check and shipped with all 427 section
    # numbers unparsed, one citation shared by 27 sections, and no Browse entry
    # point at all. A FAIL there usually means fix a FUNCTION, not the corpus.
    # Derived artefacts the renderers depend on must be regenerated between the
    # two: xref-index.json is what makes in-app cross-references resolve at all
    # (ACQ_INDEX is only populated on the offline fallback path); part-labels.json
    # is what gives the hub pages their part names.
    print("\nCorpus health…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "corpus_health.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n✗ SHIP ABORTED — fix the failing check(s) above, then re-run.")
        sys.exit(1)
    for gen in (("scripts", "gen_xref_index.py"), ("scripts", "gen_part_labels.js")):
        tool = "node" if gen[1].endswith(".js") else sys.executable
        subprocess.run([tool, str(BASE_DIR.joinpath(*gen))], cwd=str(BASE_DIR), check=True)

    print("\nRender health…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "render_health.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n✗ SHIP ABORTED — fix the failing check(s) above, then re-run.")
        sys.exit(1)
    # Deck health — proves the SHIPPED study deck still agrees with the corpus
    # being shipped in the same commit. Nothing else here reads it.
    print("\nDeck health…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "deck_health.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n✗ SHIP ABORTED — the shipped deck disagrees with this corpus. "
              "Rebuild with python3 study-tool/build_deck_v2.py, then re-run.")
        sys.exit(1)
    print("\nSource-selection citations…")
    if subprocess.run([sys.executable, str(BASE_DIR / "scripts" / "check_sim_citations.py")],
                      cwd=str(BASE_DIR)).returncode != 0:
        print("\n✗ SHIP ABORTED — fix the failing citation(s) above, then re-run.")
        sys.exit(1)
    new_cache = bump_service_worker()
    if new_cache:
        print("  service worker cache → " + new_cache)
    # xref-index.json and part-labels.json are REGENERATED above (gen_xref_index.py /
    # gen_part_labels.js) and render_health validates against them — but they were missing
    # from this list, so a refresh shipped the new corpus with the OLD derived files: in-app
    # cross-references and hub part-names would drift out of sync with the corpus beside them.
    files = ["output/documents.json", "output/doc-hashes.json", "output/corpus-meta.json",
             "output/hash-carry.json", "output/changes-log.json", "output/refresh-report.json",
             "output/xref-index.json", "output/part-labels.json", "sw.js", "index.html",
             "assets/vehicles.json", "assets/widgets.js"]
    subprocess.run(["git", "add"] + files, cwd=str(BASE_DIR), check=True)
    subprocess.run(["git", "commit",
                    "--author=AcqVault <287015657+AcqVault@users.noreply.github.com>",
                    "-m", summary_line], cwd=str(BASE_DIR), check=True)
    subprocess.run(["git", "push"], cwd=str(BASE_DIR), check=True)
    print("  pushed. Vercel will deploy in ~1 minute.")


# ── main ──────────────────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser(description="Refresh the AcqVault corpus from acquisition.gov")
    ap.add_argument("--dry-run", action="store_true", help="report only; never write")
    ap.add_argument("--yes", action="store_true", help="apply + commit + push without prompting")
    ap.add_argument("--check", action="store_true", help="fast upstream freshness probe only")
    args = ap.parse_args()

    print("AcqVault refresh — " + datetime.now().strftime("%Y-%m-%d %H:%M"))
    print("=" * 62)

    rd_msg, rd_changed = check_rdfars()
    print("R-DFARS: " + rd_msg)
    dp_msg, dp_changed = check_dpcap()
    print("R-DFARS vs DPCAP: " + dp_msg)
    cov_msg, cov_gap = check_rdfars_coverage()
    print("R-DFARS coverage: " + cov_msg)
    fc_msg, fc_changed = check_static_pdf(
        "FAR Companion", SITE + "/sites/default/files/page_file_uploads/far-companion.pdf",
        "FAR Companion/*.pdf", download=not args.check)
    cm_msg, cm_changed = check_static_pdf(
        "Category Mgmt", SITE + "/sites/default/files/page_file_uploads/category-management-buying-guide.pdf",
        "Category Management/*.pdf", download=not args.check)
    print(fc_msg)
    print(cm_msg)
    if (rd_changed or dp_changed or fc_changed or cm_changed) and not args.check:
        print("  → NOTE: new source PDFs are downloaded locally, but re-extracting them into")
        print("    the searchable corpus is a supervised job — tell your assistant AcqVault")
        print("    needs updating and it will extract, parity-validate, and ship them.")
    if rd_changed and not args.check:
        print("  → pulling the new/changed DoD memos via fetch_dod_deviations.py …")
        try:
            subprocess.run([sys.executable, str(BASE_DIR / "fetch_dod_deviations.py")],
                           cwd=str(BASE_DIR), check=True)
            print("  → memos downloaded into R-DFARS/.")
        except Exception as e:  # noqa: BLE001
            print("  ⚠ memo download failed ({}) — R-DFARS files left untouched".format(e))

    if args.check:
        lm, _ = head_info(SITE + "/sites/default/files/page_file_uploads/RFO.pdf")
        print("RFO upstream PDF last-modified: {} (proxy signal — full diff needs a normal run)".format(lm or "?"))
        return

    all_docs = load_docs()
    existing_rfo = [d for d in all_docs if d["source"] == "rfo"]
    final_rfo, added, modified, removed = refresh_rfo(existing_rfo)

    unchanged = len(final_rfo) - len(added) - len(modified)
    print("\nRFO diff vs current corpus")
    print("  unchanged : {}".format(unchanged))
    print("  modified  : {}".format(len(modified)))
    print("  added     : {}".format(len(added)))
    print("  removed   : {}".format(len(removed)))

    def brief(docs, cap=12):
        for d in docs[:cap]:
            print("    · Part {:>3}  {}".format(d["part"], d["title"][:80]))
        if len(docs) > cap:
            print("    · … and {} more".format(len(docs) - cap))
    if modified:
        print("  Modified sections:")
        brief(modified)
    if added:
        print("  New sections:")
        brief(added)
    if removed:
        print("  Removed sections:")
        brief(removed)

    watch = threshold_watch(existing_rfo, final_rfo, modified)
    deck_watch = study_deck_watch(final_rfo, all_docs, modified)
    # Prune first so the watch reports on the list the site will actually serve.
    veh_pruned = [] if args.dry_run else prune_expired_vehicles()
    veh_watch = vehicle_watch()
    tile_watch = grid_watch(all_docs)

    report = {
        "run_at": now_iso(),
        "threshold_watch": watch,
        "study_deck_watch": deck_watch,
        "vehicle_watch": veh_watch,
        "vehicles_removed": veh_pruned,
        "grid_watch": tile_watch,
        "rfo": {
            "unchanged": unchanged,
            "modified": [{"id": d["id"], "part": d["part"], "title": d["title"]} for d in modified],
            "added": [{"id": d["id"], "part": d["part"], "title": d["title"]} for d in added],
            "removed": [{"id": d["id"], "part": d["part"], "title": d["title"]} for d in removed],
        },
        "r_dfars": rd_msg, "r_dfars_dpcap": dp_msg, "far_companion": fc_msg, "category_management": cm_msg,
    }

    if not (added or modified or removed):
        print("\n✓ RFO corpus is already current — nothing to apply.")
        if not args.dry_run:
            REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=1))
            # Record the run even when the RFO text did not move. The ledger was
            # gated on an RFO diff, so a run that only touched R-DFARS / PGI /
            # SSP left no entry at all and /changes silently fell behind the
            # corpus. renderChangesPage already handles a zero-change run — it
            # prints "No RFO text changes in this re-index."
            append_changes_log(report)
            # Still gate. ship() is unreachable from here, so this path used to
            # validate nothing — while being exactly the path an in-session
            # re-extract of a non-RFO source takes.
            if not run_health_gates("✗ CORPUS IS UNHEALTHY — the RFO did not move, "
                                    "but the checks above failed on what is on disk."):
                sys.exit(1)
            # A verified-current sweep is a real result and has to reach the site,
            # or the homepage keeps counting days since the last text change.
            stamp_checked(report["run_at"])
            if args.yes or input("\nCommit + push the freshness stamp? [y/N] ").strip().lower() == "y":
                ship_ledger(report["run_at"])
            else:
                print("Not shipped — freshness stamp written but uncommitted.")
        return

    if args.dry_run:
        print("\n(dry run — nothing written)")
        return

    if not args.yes:
        answer = input("\nApply to corpus AND commit+push? [y/N] ").strip().lower()
        if answer != "y":
            print("Not applied. Re-run with --yes or answer y when ready.")
            return

    merged = merge_rfo(all_docs, final_rfo)
    write_docs(merged)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=1))
    append_changes_log(report)
    update_hero_count(len(merged) - sum(1 for d in merged if d["source"] == "compass"))
    summary = "Corpus refresh: RFO {} modified / {} added / {} removed".format(
        len(modified), len(added), len(removed))
    ship(summary)
    print("\n✓ Done: " + summary)


if __name__ == "__main__":
    main()
