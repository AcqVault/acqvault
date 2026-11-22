#!/usr/bin/env python3
"""Remove PDF-extraction artifacts that make official text read as scraped.

Three defects, all found live on 2026-11-20 and all invisible to the existing gates:

  1. Running footers merged INTO a paragraph. The FAR Companion prints
     "<page> Federal Acquisition Regulation (FAR) Companion" at the foot of every page;
     extraction glued it onto whatever line came next, so FC 8.104 read
     "19 Federal Acquisition Regulation (FAR) Companion If there is not…" (114 places,
     67 at a paragraph start and 47 mid-line). Category Management's bare page folios
     (3…41, one per page) render as one-number paragraphs on the server pages.
  2. A sentence split across two stored lines, i.e. two rendered paragraphs:
     "…separate from “best-in-class”" / "(BICs) contracts…" (FC 8.104),
     "…The OUSW(C)" / "P/B is responsible…" (FMR Vol 3, 2.1.2),
     "…ensure appropriate" / "Government personnel attend…" (SSP A.5.1).
     Most fall at a page break, where the blank line the extractor left made the
     reflow start a new paragraph.
  3. SSP sub-bullets flattened inline as a literal "o": "• Addition of Appendices:
     o Appendix D … and o Appendix E …". Each becomes its own "○ " line, the sub-bullet
     glyph the FAR Companion already uses and the in-app reader draws as a bullet.

The WORDS never change: the script asserts, per document, that the whitespace- and
marker-stripped text is identical before and after except for the removed footer/folio
text and the "o" -> "○" bullet glyph. Lines inside a recovered-table span are never
touched and every span is remapped and re-asserted (LAYOUT_CONTRACT rule 1b).

Not applied to:
  * rfo — rebuilt from acquisition.gov HTML by refresh.py, which diffs against the stored
    text: a local edit there would surface on /changes as a regulation change.
  * afi-63-138 / category-management (except CM folios) / compass — bespoke line
    renderers key off the physical line (LAYOUT_CONTRACT rule 1a).

Pinned clauses: doc-hashes.json drives the "Updated" flag on a user's saved clauses, so a
cleanup must not move a hash. --apply records {id: {from, to}} in output/hash-carry.json;
scripts/gen_doc_hashes.py publishes the pre-cleanup hash while the content still equals
the cleaned text, and the real hash as soon as the text genuinely changes.

Gate: corpus_health.py "no page furniture merged into paragraphs" and "no paragraph
split mid-sentence" use footer_hits() / split_pairs() from this file, so the check and
the repair cannot drift apart.

    python3 scripts/repair_pdf_artifacts.py            # dry run: what would change
    python3 scripts/repair_pdf_artifacts.py --apply    # write documents.json + hash-carry
"""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DOCS = REPO / "output" / "documents.json"
HASHES = REPO / "output" / "doc-hashes.json"
CARRY = REPO / "output" / "hash-carry.json"

LMARK = re.compile(r"^L\d+:")
# Running titles printed beside a page number. Only the FC one occurs in the corpus today;
# the others are the running titles of the other PDF sources, listed so the GATE fails if
# a re-extract ever merges one in. The repair strips only the FC title (verified case).
RUNNING_TITLES = (r"Federal Acquisition Regulation \(FAR\) Companion", r"Do[DW] 7000\.14-R",
                  r"DAFI ?63-138", r"Category Management Buying Guide")
FOLIO_TITLE_START = re.compile(r"^\d{1,3}\s+(?:%s)" % "|".join(RUNNING_TITLES))
FC_FOOTER = re.compile(r"(?<![\d,.$])\b\d{1,3} Federal Acquisition Regulation \(FAR\) Companion\b")
BARE_FOLIO = re.compile(r"^\d{1,3}$")
# FMR Vol 15: a hidden PDF layer prints "24T" beside every TOC row and twice mid-text
# ("…the size of the" / "24T 24T" / "fund includes…"); it is not a word of the text.
FMR_GLYPH = re.compile(r"^24T(?:\s+24T)*$")

NO_JOIN = {"rfo", "afi-63-138", "category-management", "compass"}
PHYSICAL = {"afi-63-138", "category-management", "compass"}   # gate skips: rule 1a

TERM = re.compile(r"[.:;?!][\"”’)\]]*$")
LEADIN = re.compile(r"[—–]$|\s-$")                     # "…as used in this clause—"
LIST_SEP = re.compile(r";\s*(?:and|or)$")              # "…requirements; and" ends a list item
TOKEN = re.compile(r"^\((?:[a-z]{1,4}|[A-Z]{1,2}|\d{1,3})\)")
# a real enumerated paragraph: token(s), then a capital, quote, bracket, figure, or nothing
STRUCT = re.compile(r"^(?:\((?:[a-z]{1,4}|[A-Z]{1,2}|\d{1,3})\))+\s*(?:[A-Z“\"‘'(\[$□\d]|$)")
PAREN_LINE = re.compile(r"^(?:\([^()]*(?:\([^()]*\)[^()]*)*\)[\s,]*)+$")   # "(SEP 2011)", "(month) (day), (year)"
# words that cannot end a finished sentence or a heading
CLOSED = re.compile(r"\b(?:the|a|an|of|to|in|at|by|for|and|or|nor|see|from|with|under|between|is|"
                    r"are|be|as|that|which|on|into|than|its|their|this|these|such|any|each|per|"
                    r"via|whether|if|when|where)$")
SUB_BULLET = re.compile(r"\s+o\s+(?=[A-Z])")


def bare(line):
    return LMARK.sub("", line).strip()


def layout(line):
    """A column-aligned table row or literal held block: its breaks are structure."""
    t = LMARK.sub("", line)
    return bool(re.match(r"\s{2,}", t)) or "  " in t.strip() or t.count(" — ") >= 2


def is_split(a_raw, b_raw, source):
    """True when stored line b continues the sentence left open on line a."""
    a, b = bare(a_raw), bare(b_raw)
    if len(a) <= 3 or not b or layout(a_raw) or layout(b_raw):
        return False
    if TERM.search(a) or LEADIN.search(a) or LIST_SEP.search(a):
        return False
    if re.match(r"^(?:Table|Figure|Exhibit)\s+[\w.-]+\.\s", a) or re.search(r"(?:^|\s)[$\d][\d,.]*$", a):
        return False                                      # a caption, or a table row ending in a figure
    if re.search(r"[_\]]$", a):
        return False                                      # a form blank: "(Name) ____" / "(Address) ____"
    if re.match(r"^[a-z]\.\s|^[a-z]+[A-Z]", b):
        return False                                      # "a. Applies to…" list item; "askDFAS", "eSRS"
    if re.match(r"^(?:https?://|www\.)", b):
        return bool(CLOSED.search(a))                     # "…homepage at" / URL, not a link list
    if b[0].islower():
        return True
    if b[0] == "(":
        if STRUCT.match(b) or PAREN_LINE.match(b) or not re.search(r"[a-z]", a):
            return False
        if TOKEN.match(b) and re.search(r"(?:\band|\bor|,|-)$", a):   # "…; and" / "the later of-" + "(A) one year"
            return False
        return True
    if b[0].isupper() and len(a) >= 40 and not re.match(r"(?i)^note\b", b):
        if CLOSED.search(a):
            return True
        # prose (has a sentence boundary) left hanging on a capitalised token: "…. The OUSW(C)"
        if re.search(r"[a-z)]{2}\. [A-Z]", a) and re.search(r"\b[A-Z][\w/&().-]*$", a):
            return True
        if source == "ssp" and re.search(r"\b[a-z]+$", a):        # SSP prose always ends punctuated
            return True
    return False


def _norm_title(s):
    return re.sub(r"[.\s]+$", "", re.sub(r"\s+", " ", bare(s))).lower()


def title_echo(lines, title):
    """Leading lines that only repeat the title. MIRRORS titleEchoLines() in api/_seo.js:
    the renderers drop them, so a wrapped heading there is never shown as a split."""
    want, acc = _norm_title(title), ""
    if not want:
        return 0
    for i, line in enumerate(lines[:4]):
        s = _norm_title(line)
        if not s:
            return 0
        acc = acc + " " + s if acc else s
        if acc == want:
            return i + 1
        if not want.startswith(acc + " "):
            return 0
    return 0


def _in_tables(doc):
    covered = set()
    for t in doc.get("tables") or []:
        covered.update(range(t["start"], t["end"] + 1))
    return covered


def split_pairs(doc):
    """(i, j) index pairs of consecutive RENDERED paragraphs (blank lines are not
    rendered) where j continues i's sentence. Used by the gate and the repair."""
    if doc.get("source") in PHYSICAL:
        return []
    lines = (doc.get("content") or "").split("\n")
    covered = _in_tables(doc)
    start = title_echo(lines, doc.get("title"))
    idx = [i for i in range(start, len(lines)) if lines[i].strip()]
    return [(i, j) for i, j in zip(idx, idx[1:])
            if not covered.intersection(range(i, j + 1)) and is_split(lines[i], lines[j], doc["source"])]


def footer_hits(doc):
    """Lines carrying a page number + running title (paragraph start, or the FC title anywhere)."""
    covered = _in_tables(doc)
    return [i for i, l in enumerate((doc.get("content") or "").split("\n"))
            if i not in covered and (FOLIO_TITLE_START.match(bare(l)) or FC_FOOTER.search(l))]


def nows(text):
    return re.sub(r"\s+", "", "".join(LMARK.sub("", l) for l in text.split("\n")))


def clean(doc):
    """Return (new_content, new_tables, counts) — content unchanged when nothing applies."""
    src = doc["source"]
    lines = doc["content"].split("\n")
    covered = _in_tables(doc)
    counts = Counter()
    out = []                                        # (old_index | None, text)

    # 1. page furniture
    folios = [int(bare(l)) for i, l in enumerate(lines) if src == "category-management"
              and i not in covered and BARE_FOLIO.match(bare(l))]
    assert folios == sorted(folios), f"{doc['id']}: CM numbers are not a page sequence {folios}"
    for i, line in enumerate(lines):
        if i in covered:
            out.append((i, line))
            continue
        if (src == "category-management" and BARE_FOLIO.match(bare(line))) or \
                (src == "fmr" and FMR_GLYPH.match(bare(line))):
            counts["folio"] += 1
            continue
        if src != "rfo" and FC_FOOTER.search(line):
            m = LMARK.match(line)
            mark = m.group(0) if m else ""
            body = LMARK.sub("", line)
            counts["footer"] += len(FC_FOOTER.findall(body))
            body = re.sub(r"\s{2,}", " ", FC_FOOTER.sub(" ", body)).strip()
            if not body:
                continue                            # the line was nothing but the footer
            line = mark + body
        out.append((i, line))

    base = "\n".join(t for _, t in out)

    # 2. SSP inline sub-bullets -> one "○ " line each
    if src == "ssp":
        nxt = []
        for oi, line in out:
            if oi not in covered and re.match(r"^•\s", line) and SUB_BULLET.search(line):
                parts = SUB_BULLET.split(line)
                counts["sub-bullet"] += len(parts) - 1
                nxt.append((oi, parts[0]))
                for p in parts[1:]:
                    nxt += [(None, ""), (None, "○ " + p)]
            else:
                nxt.append((oi, line))
        out = nxt

    # 3. rejoin sentences split across stored lines (and the blank lines between them)
    if src not in NO_JOIN:
        texts = [t for _, t in out]
        olds = [o for o, _ in out]
        tmp = dict(doc, content="\n".join(texts),
                   tables=[dict(t, start=olds.index(t["start"]), end=olds.index(t["end"]))
                           for t in doc.get("tables") or []])
        pairs = split_pairs(tmp)
        drop = set()
        target = {}
        for i, j in pairs:
            i = target.get(i, i)                    # chain: a line already merged upward
            a = texts[i]
            sep = "" if re.search(r"[A-Za-z]-$", a) and not a.endswith(" -") else " "
            texts[i] = a.rstrip() + sep + bare(texts[j])
            drop.update(range(i + 1, j + 1))
            target[j] = i
            counts["join"] += 1
        out = [(o, t) for k, (o, t) in enumerate(zip(olds, texts)) if k not in drop]

    new = "\n".join(t for _, t in out)
    if new == doc["content"]:
        return doc["content"], doc.get("tables"), counts

    # ── assertions: nothing but furniture removed, nothing reordered ──
    want = nows("\n".join(FC_FOOTER.sub("", l) if src != "rfo" and i not in covered else l
                          for i, l in enumerate(lines)
                          if not (i not in covered and (
                              (src == "category-management" and BARE_FOLIO.match(bare(l)))
                              or (src == "fmr" and FMR_GLYPH.match(bare(l)))))))
    assert nows(base) == want, f"{doc['id']}: furniture strip removed more than furniture"
    got = nows(new)
    if src == "ssp":
        got, want = got.replace("○", "o"), want.replace("○", "o")
    assert got == want, f"{doc['id']}: text changed beyond furniture/whitespace"
    assert all(bool(LMARK.match(t)) == bool(LMARK.match(lines[o])) for o, t in out if o is not None), \
        f"{doc['id']}: marker style changed"
    new_tables = None
    if doc.get("tables"):
        pos = {o: k for k, (o, _) in enumerate(out) if o is not None}
        new_tables = [dict(t, start=pos[t["start"]], end=pos[t["end"]]) for t in doc["tables"]]
        new_lines = new.split("\n")
        for t, nt in zip(doc["tables"], new_tables):
            assert lines[t["start"]:t["end"] + 1] == new_lines[nt["start"]:nt["end"] + 1], \
                f"{doc['id']}: a table span moved off its text"
    return new, new_tables, counts


def content_hash(content):   # MUST match scripts/gen_doc_hashes.py
    return hashlib.sha1((content or "").encode("utf-8")).hexdigest()[:12]


def _selftest():
    s = lambda a, b, src="far-companion": is_split(a, b, src)
    assert s("…will be separate from “best-in-class”", "(BICs) contracts, which are designated")
    assert s("…to the Military Services and Defense Agencies for execution. The OUSW(C)", "P/B is responsible", "fmr")
    assert s("Government attendees. It is extremely important to ensure appropriate", "Government personnel", "ssp")
    assert not s("L1:(4) Deviations from FAR requirements; and", "L1:(5) Policies and procedures", "r-dfars")
    assert not s("As used in this clause—", "(a) Definitions.", "r-dfars")
    assert not s("REQUIREMENTS RELATING TO COMPENSATION OF FORMER DOD OFFICIALS", "(SEP 2011)", "r-dfars")
    assert not s("Table 5-4. Medical Corps IP and RB (Continued)", "f. Pediatric Surgery", "fmr")
    assert FC_FOOTER.sub("", "19 Federal Acquisition Regulation (FAR) Companion If") == " If"
    assert not FC_FOOTER.search("Version 2.0 October 30, 2025 Federal Acquisition Regulation (FAR) Companion")


def main():
    _selftest()
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    docs = json.loads(DOCS.read_text(encoding="utf-8"))
    published = json.loads(HASHES.read_text(encoding="utf-8")) if HASHES.exists() else {}
    carry = json.loads(CARRY.read_text(encoding="utf-8")) if CARRY.exists() else {}
    per_src, changed = Counter(), []
    for d in docs:
        if not d or not d.get("content"):
            continue
        new, tables, counts = clean(d)
        if new == d["content"]:
            continue
        for k, v in counts.items():
            per_src[(d["source"], k)] += v
        changed.append(d["id"])
        if args.apply:
            old_h = content_hash(d["content"])
            prev = carry.get(d["id"])
            # keep the ORIGINAL published hash across repeated cleanups of the same text
            frm = prev["from"] if prev and prev.get("to") == old_h else published.get(d["id"], old_h)
            carry[d["id"]] = {"from": frm, "to": content_hash(new)}
            d["content"] = new
            if tables is not None:
                d["tables"] = tables

    for (s, k), v in sorted(per_src.items()):
        print(f"  {s:20s} {k:11s} {v:5d}")
    print(f"{len(changed)} doc(s) to change")
    if not args.apply:
        print("(dry run — pass --apply to write)")
        return
    if changed:
        DOCS.write_text(json.dumps(docs, ensure_ascii=False), encoding="utf-8")
        CARRY.write_text(json.dumps(carry, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print("WROTE documents.json + hash-carry.json — now run scripts/gen_doc_hashes.py")


if __name__ == "__main__":
    main()
