#!/usr/bin/env python3
"""Corpus health check — every regression class we've actually been bitten by.

Run this after ANY corpus change (re-ingest, re-extract, repair, new source).
refresh.py calls it automatically; run it standalone with:

    python3 scripts/corpus_health.py

Each failing check names the script that fixes it. Exit code 1 on any FAIL so a
pipeline can gate on it. Every check here exists because the problem shipped to
production at least once:

  tofu glyphs ......... 109 private-use chars rendered as boxes (2026-07-17)
  inline L-markers .... 45 docs showed literal "L1:" to readers (2026-07-18)
  page furniture ...... 563 docs had running headers wedged mid-section
  PGI attachments ..... 40 docs swallowed the whole PGI attachment (843K chars)
  PDF line breaks ..... r-dfars 43% / FC 57% of breaks fell mid-sentence
  memo coverage ....... 6 R-DFARS parts were downloaded but never ingested
  [Reserved] swallow .. 45 Part 52 group headers held a child's clause (2026-07-19)
  merged footers ...... 113 FC paragraphs opened "19 Federal Acquisition Regulation…" (2026-11-20)
  split sentences ..... 463 paragraphs continued the previous one's sentence (2026-11-20)
"""
import json
import re
from collections import Counter
import sys
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DOCS = REPO / "output" / "documents.json"

LMARK = re.compile(r"^L\d+:")
# a clause-group container: bare section number, no -N child suffix
RESERVED_GROUP = re.compile(r"^(\d+\.\d+) \[Reserved\]$")
# leading section/subpart number of any RFO title
SECTION_NUM = re.compile(r"^(Subpart\s+[\d.]+|[\d.]+(?:-\d+)*)")
# ⚠ This once required an EM-DASH after the number, because that is how the 2026-07
# sample happened to be punctuated. Four R-DFARS documents used a plain heading
# ("PGI 209.105-1 Obtaining information.") and the check reported PASS on 16,665 chars
# of guidance sitting inside RULE documents — with no Guidance badge and no clay colour
# on an R-DFARS page, it reads as regulation. Match the heading SHAPE, not the sample's
# punctuation: a PGI part banner, or a PGI section number followed by a title word.
# ⚠ TWO traps here, both of which produced a wrong answer at some point:
# (1) it once required an EM-DASH after the number, because that is how the 2026-07
#     sample was punctuated — four docs used a plain heading and the gate passed on
#     16,665 chars of guidance sitting inside RULE documents; and
# (2) the trailing class must be [ \t], NOT \s. With \s the match runs across the
#     newline and hits the NEXT line's "L1:" marker, so an ordinary inline reference
#     that merely wraps at end-of-line ("…following the procedures at\nL0:PGI 217.7405.")
#     reads as a heading. Match a heading's SHAPE, on ONE line.
PGI_HEAD = re.compile(r"(?m)^(?:L\d+:)?PGI[ \t]+(?:PART\b|\d{3}\.\d[\d.\-]*(?:[ \t]*[—–]|[ \t]+[A-Z]))")
FURNITURE = re.compile(
    r"^(Attachment [A-Z]\d?"
    r"|DARS Tracking Number:.*"
    r"|Revolutionary Federal Acquisition Regulation \(FAR\) Overhaul Part \d+"
    r"|Defense FAR Supplement \(DFARS\) Part \d+"
    r"|Page \d+ of \d+)$"
)
# sources whose text is prose extracted from PDFs and must read as paragraphs.
# FMR is excluded on purpose: 303 of its 304 docs are tabular, so its line
# breaks are table structure, not wrapped prose.
# SSP is excluded for a different reason than FMR: its ingest emits one paragraph per
# block separated by a blank line, so consecutive non-empty lines never occur and the
# line-pair heuristic below would score a vacuous 0.0%. Its reflow is guarded instead by
# scripts/ingest_ssp.py, which asserts the whitespace-normalized word sequence is
# identical to the source PDF.
PROSE_SOURCES = {"r-dfars", "far-companion"}
MIDSENT_LIMIT = 5.0          # percent of line breaks that may fall mid-sentence
# expected marker style per source: True = every line carries an L-marker
# Measured, not assumed: r-dfars 100.0% marked; far-companion / fmr / ssp /
# afi-63-138 / category-management / compass all 0.0%. rfo (89.3%) and pgi (93.5%)
# are genuinely mixed — the RFO's own HTML marks most but not all lines — so a
# boolean cannot describe them and they stay out, which is what the `want is None`
# skip below is for. The three added here were simply never listed; they are as
# uniform as the ones that were, and unlisted means unprotected against a script
# blindly emitting L0: on a source that has none (invariant 3).
MARKER_STYLE = {"r-dfars": True, "far-companion": False, "fmr": False, "ssp": False,
                "afi-63-138": False, "category-management": False, "compass": False}

results = []


def check(name, ok, detail, fix=None):
    results.append((name, ok, detail, fix))


def lines_of(d):
    return [l for l in (d.get("content") or "").split("\n") if l.strip()]


def body_of(d):
    """The doc's content with its leading title line removed."""
    content = d.get("content") or ""
    title = d.get("title") or ""
    if content.startswith(title):
        content = content[len(title):]
    return content.strip()


def is_descendant(child_num, parent_num):
    """True when child_num sits strictly under parent_num in FAR numbering.

    Must match scripts/repair_rfo_container_inheritance.py exactly. A plain
    string prefix is wrong: "52.204-10" prefixes "52.204-1" but is its sibling,
    and 2.101 belongs to Subpart 2.1 rather than Subpart 2.10 because FAR
    numbers a section as its subpart digits plus two more.
    """
    if not child_num or not parent_num or child_num == parent_num:
        return False
    kid = child_num.replace("Subpart ", "")
    if parent_num.startswith("Subpart "):
        m = re.match(r"^(\d+)\.(\d+)", kid)
        if not m or len(m.group(2)) <= 2:
            return False
        return "{}.{}".format(m.group(1), m.group(2)[:-2]) == parent_num[len("Subpart "):]
    return kid.startswith(parent_num + "-")


def main():
    docs = [d for d in json.loads(DOCS.read_text(encoding="utf-8")) if d]
    live = [d for d in docs if d.get("source") != "compass"]

    # ── structural ────────────────────────────────────────────────────────────
    ids = [d["id"] for d in docs]
    dups = len(ids) - len(set(ids))
    check("unique ids", dups == 0, f"{dups} duplicate id(s)")

    # LAYOUT CONTRACT rule 7 — a corpus write may ADD tables, never silently drop them.
    # The span checks below validate the tables that are present and say nothing about
    # tables that vanished, so when extract_tables.py cleared the DAFI's 5 hand-built
    # tables at 1aac202 every check still passed and Part 2 went back to drawing table
    # captions with nothing underneath. Raise a floor here when a source legitimately
    # gains tables; never lower one to make a run go green.
    # r-dfars is 10, not 11: one table on 252.225-7964 spanned lines inside a swallowed
    # PGI attachment, so when strip_pgi_tails.py cut that guidance out the table's rows
    # described text the document no longer holds. It left with its text — the honest
    # follow-up is recovering it onto PGI 225.070, not keeping an orphan here.
    # 2026-10-19: pgi 9 -> 34 and r-dfars 10 -> 11 when 21 parts were rebuilt from DPCAP's
    # docx attachments, which carry real Word tables (scripts/ingest_dpcap_docx.py).
    # 2026-10-19: fmr 130 -> 415 on the re-ingest from the Sept 2026 combined policy PDF
    # (scripts/attach_fmr_tables.py; 411 of them in Vols 7A/7B — the restructured volumes
    # moved nearly all their tables into the separate Supplemental documents).
    TABLE_FLOOR = {'afi-63-138': 5, 'far-companion': 7, 'fmr': 415, 'pgi': 34, 'r-dfars': 11, 'rfo': 56}
    have = {}
    for d in docs:
        if d.get("tables"):
            have[d["source"]] = have.get(d["source"], 0) + len(d["tables"])
    lost = [f"{s}: {have.get(s, 0)} < {n}" for s, n in TABLE_FLOOR.items() if have.get(s, 0) < n]
    check("no source lost tables", not lost,
          f"table count fell below the recorded floor — {'; '.join(lost)}",
          "a table-attaching pass cleared tables it did not write; check HAND_ATTACHED in scripts/extract_tables.py")

    # LAYOUT CONTRACT rule 3 — the title is copied VERBATIM into the citation a
    # contracting officer pastes into a contract file, so page whitespace must not
    # ride along. 20 titles carried a double space straight from the source PDF.
    ws_bad = [d["id"] for d in docs if "  " in (d.get("title") or "").strip()
              or (d.get("title") or "") != (d.get("title") or "").strip()]
    check("titles carry no stray whitespace", not ws_bad,
          f"{len(ws_bad)} title(s) with doubled or edge whitespace: {ws_bad[:3]}",
          "python3 - <<'X'\nimport json,re;p='output/documents.json';d=json.load(open(p))\nfor x in d: x['title']=re.sub(r'[ \\t]{2,}',' ',x['title']).strip()\nopen(p,'w').write(json.dumps(d,ensure_ascii=False))\nX")

    # LAYOUT CONTRACT rule 1 — one logical paragraph per stored line. A source whose
    # long lines end mid-sentence far above the ~26% baseline was extracted straight
    # from PDF physical lines and never rewrapped: every sentence renders as several
    # paragraphs, and its continuations sit at the wrong indent level. The PGI shipped
    # at 78% and read that way live. Sources with a bespoke line renderer are exempt
    # (rewrapping them would break the renderer) — see LAYOUT_CONTRACT.md rule 1a.
    REWRAP_EXEMPT = {"afi-63-138", "category-management", "fmr", "compass"}
    wrap_bad = []
    for src in sorted({d.get("source") for d in docs} - REWRAP_EXEMPT):
        tot = mid = 0
        for d in docs:
            if d.get("source") != src:
                continue
            for line in (d.get("content") or "").split("\n"):
                t = re.sub(r"^L\d+:", "", line).strip()
                if len(t) > 40:
                    tot += 1
                    if not re.search(r"[.:;)\]\"”]$", t):
                        mid += 1
        pct = (100 * mid // tot) if tot else 0
        if pct > 45:
            wrap_bad.append(f"{src} {pct}%")
    check("prose is rewrapped into paragraphs", not wrap_bad,
          f"{', '.join(wrap_bad)} of long lines end mid-sentence (baseline ~26%)",
          "python3 scripts/rewrap_pdf_lines.py --apply  (REWRAP BEFORE ATTACHING TABLES)")

    # Stray space at a formatting-run boundary: "(a) General . Exchanges", "e.g. ,".
    # Every ingest path flattened italic/link runs with a space; 1,126 docs read that
    # way live until 2026-10-27. parse_rfo_html.py and ingest_fmr.py tidy at parse time.
    sys.path.insert(0, str(REPO / "scripts"))
    from repair_punct_spacing import found as punct_found
    punct = [(d["id"], punct_found(d.get("content") or "")[0])
             for d in docs if punct_found(d.get("content") or "")]
    check("no space before punctuation", not punct,
          f"{len(punct)} doc(s), e.g. {punct[:3]}",
          "python3 scripts/repair_punct_spacing.py --apply")

    # LAYOUT CONTRACT rule 1, for the FMR (exempt from the ratio above): a sentence left
    # open on one stored line and finished on the next ("…categorized in" / "Table 1-2
    # before…", "…authorized under" / "10 U.S.C. § 2353.") renders as two paragraphs.
    # The FMR reflow broke at every line opening with Table/Section or an all-caps
    # token; 78 such splits shipped. A caption ("Table 1-2. Title") is a real break.
    FMR_TAIL = re.compile(r"^(?:(?:Table|Section|Figure|Exhibit)\b(?!\s+[\w.-]+\s*[.:–—])"
                          r"|\d+ (?:U\.S\.C\.|CFR)\b|[A-Z][A-Z&.()\-]+[.;]$)", re.I)
    split = [d["id"] for d in docs if d.get("source") == "fmr"
             for a, b in zip(d["content"].split("\n"), d["content"].split("\n")[1:])
             if len(a) >= 60 and "  " not in a.strip() and re.search(r"\b[a-z]+$", a)
             and FMR_TAIL.match(b.strip())]
    check("fmr sentences are not split across lines", not split,
          f"{len(split)} split(s), e.g. in {split[:3]}",
          "reflow() in scripts/ingest_fmr.py, then re-run it with --write")

    empty = [d["id"] for d in docs if not (d.get("content") or "").strip()]
    check("no empty docs", not empty, f"{len(empty)} empty: {empty[:3]}")

    # ── tofu / private-use glyphs ─────────────────────────────────────────────
    # Recovered tables carry their own copy of the cell text, so this has to look
    # there too — a glyph scrubbed from `content` alone still renders as a box.
    def _pua_chars(d):
        yield from (d.get("content") or "")
        for tbl in d.get("tables") or []:
            for row in tbl.get("rows") or []:
                for cell in row:
                    yield from str(cell or "")

    pua = sum(1 for d in docs for ch in _pua_chars(d)
              if 0xE000 <= ord(ch) <= 0xF8FF)
    check("no tofu glyphs", pua == 0, f"{pua} private-use char(s) would render as boxes",
          "scripts/scrub_pua_glyphs.py")

    # ── recovered tables: spans must be in range, and must not hide text ──────
    # The renderers draw a table INSTEAD of the lines it spans, so a span that
    # covers text the table does not reproduce deletes that text from the page.
    # This is the rule scripts/extract_tables.py enforces when matching; checking it
    # here stops a later pass from quietly relaxing it.
    span_bad, hide_bad = [], []
    _fur = re.compile(r"^(revolutionary|defense|attachment|dars|page|\d{1,3})$", re.I)
    for d in docs:
        lines = (d.get("content") or "").split("\n")
        for t in d.get("tables") or []:
            start, end = t.get("start"), t.get("end")
            if not isinstance(start, int) or not isinstance(end, int) \
                    or not (0 <= start <= end < len(lines)):
                span_bad.append(d.get("id"))
                continue
            if d.get("source") == "afi-63-138":
                continue          # hand-rebuilt tables deliberately cover flattened cells
            span_words = re.findall(r"[a-z0-9]+",
                                    " ".join(LMARK.sub("", l) for l in lines[start:end + 1]).lower())
            have = Counter(re.findall(r"[a-z0-9]+",
                                      " ".join(c for r in t.get("rows") or [] for c in r).lower()))
            for w in span_words:
                if _fur.match(w):
                    continue
                if have[w] <= 0:
                    hide_bad.append(d.get("id"))
                    break
                have[w] -= 1
    check("table spans in range", not span_bad,
          f"{len(span_bad)} doc(s) have a table span outside the content: {span_bad[:3]}")
    check("tables hide no text", not hide_bad,
          f"{len(hide_bad)} doc(s) have a table that would hide text it does not show: {hide_bad[:3]}",
          "scripts/extract_tables.py")

    # ── level markers leaking into visible text ───────────────────────────────
    inline = [d["id"] for d in docs
              if any(re.search(r"L\d+:", LMARK.sub("", l)) for l in lines_of(d))]
    check("no inline L-markers", not inline,
          f"{len(inline)} doc(s) would show literal 'L1:' to readers: {inline[:3]}",
          "scripts/fix_inline_lmarkers.py")

    # ── marker style consistent per source ────────────────────────────────────
    style_bad = []
    for d in docs:
        want = MARKER_STYLE.get(d.get("source"))
        if want is None:
            continue
        ls = lines_of(d)
        if want and any(not LMARK.match(l) for l in ls):
            style_bad.append(d["id"])
        if not want and any(LMARK.match(l) for l in ls):
            style_bad.append(d["id"])
    check("marker style consistent", not style_bad,
          f"{len(style_bad)} doc(s) mix marker styles: {style_bad[:3]}")

    # ── memo page furniture wedged into the text ──────────────────────────────
    furn = [d["id"] for d in docs
            if any(FURNITURE.match(LMARK.sub("", l).strip()) for l in lines_of(d))]
    check("no page furniture", not furn,
          f"{len(furn)} doc(s) contain running headers/page numbers: {furn[:3]}",
          "scripts/strip_page_furniture.py")

    # ── page number + running title merged INTO a paragraph ───────────────────
    # The exact-line check above never saw these: the footer was glued onto real text.
    # FC 8.104 read "19 Federal Acquisition Regulation (FAR) Companion If there is not…"
    # live; 113 FC footers sat inside paragraphs (2026-11-20).
    from repair_pdf_artifacts import footer_hits, split_pairs, bare
    merged = [d["id"] for d in docs for _ in footer_hits(d)]
    check("no page furniture merged into paragraphs", not merged,
          f"{len(merged)} paragraph(s) carry a page number + running title, e.g. in {merged[:3]}",
          "scripts/repair_pdf_artifacts.py --apply")

    # ── a sentence split across two rendered paragraphs ───────────────────────
    # "…separate from “best-in-class”" / "(BICs) contracts" (FC 8.104), "…The OUSW(C)" /
    # "P/B is responsible" (FMR 3, 2.1.2), "…ensure appropriate" / "Government personnel"
    # (SSP A.5.1): 463 such breaks shipped across FC/FMR/SSP/R-DFARS/PGI. Blank lines are
    # not rendered, so the pair spans them. AFI/CM/compass are exempt (LAYOUT_CONTRACT 1a).
    # SPLIT_OK: (doc id, start of the second paragraph) for breaks the SOURCE makes — these
    # three are separate <p class="ListL3"> elements in acquisition.gov's RFO HTML.
    SPLIT_OK = {("386efbc24b27ec1d", "(i) the published prime rate"),
                ("f329c58a5a69e2ac", "(i) the Contracting Officer and"),
                ("f329c58a5a69e2ac", "(i) within 20 working days")}
    splits = []
    for d in live:
        lines = (d.get("content") or "").split("\n")
        splits += [(d["id"], bare(lines[j])[:60]) for _i, j in split_pairs(d)
                   if not any(d["id"] == k and bare(lines[j]).startswith(p) for k, p in SPLIT_OK)]
    check("no paragraph split mid-sentence", not splits,
          f"{len(splits)} paragraph(s) continue the previous one's sentence, e.g. {splits[:3]}",
          "scripts/repair_pdf_artifacts.py --apply  (rfo: fix parse_rfo_html.py, or add to SPLIT_OK if upstream splits it)")

    # ── swallowed PGI attachments ─────────────────────────────────────────────
    # The PGI is a source in its own right now, so its own headings are expected in
    # its own documents. What must never happen again is a REGULATION doc absorbing
    # one, which is the bug strip_pgi_attachments.py exists to undo.
    pgi = [d["id"] for d in docs
           if d.get("source") != "pgi" and PGI_HEAD.search(d.get("content") or "")]
    check("no PGI in regulation docs", not pgi,
          f"{len(pgi)} regulation doc(s) swallowed a PGI attachment: {pgi[:3]}",
          "scripts/strip_pgi_attachments.py")

    # ── [Reserved] headers that swallowed a child clause ──────────────────────
    # A container titled "52.233 [Reserved]" that carries the full Disputes
    # clause is lying twice: it says reserved while holding text, and it
    # duplicates 52.233-1. The tell is structural — the body is byte-identical
    # to one of its own numbered children, which is what inheritance produces.
    # Genuine reserved leaves are untouched by this: they have no children, so
    # sharing a stock "(Deviation Date)" line with a peer never trips it.
    bodies = defaultdict(list)
    for d in live:
        bodies[body_of(d)].append(d)
    swallow = []
    for d in live:
        m = RESERVED_GROUP.match(d.get("title") or "")
        body = body_of(d)
        if not m or not body:
            continue
        if any(o is not d and (o.get("title") or "").startswith(m.group(1) + "-")
               for o in bodies[body]):
            swallow.append(d["id"])
    check("no [Reserved] header swallowed a clause", not swallow,
          f"{len(swallow)} [Reserved] header(s) hold a child's clause text: {swallow[:3]}",
          "scripts/repair_rfo_reserved_swallow.py")

    # ── containers holding a verbatim copy of a child ─────────────────────────
    # The general form of the same inheritance bug, where the title MATCHES the
    # body so the duplication reads as plausible ("Subpart 2.1 Definitions" ≡
    # "2.101 Definitions", 98K). Detect by body identity with a numbered
    # DESCENDANT only — never by size or title. Six containers legitimately own
    # prose ahead of their first child and must keep it; body identity is what
    # separates them. See docs/CORPUS_INVARIANTS.md.
    inherited = []
    for d in live:
        if d.get("source") != "rfo":
            continue
        num = SECTION_NUM.match(d.get("title") or "")
        body = body_of(d)
        if not num or not body or RESERVED_GROUP.match(d.get("title") or ""):
            continue                      # [Reserved] groups: previous check owns them
        for o in bodies[body]:
            if o is d:
                continue
            onum = SECTION_NUM.match(o.get("title") or "")
            if onum and is_descendant(onum.group(1), num.group(1)):
                inherited.append(d["id"])
                break
    check("no container inherited a child's text", not inherited,
          f"{len(inherited)} container(s) hold a verbatim copy of a child: {inherited[:3]}",
          "scripts/repair_rfo_container_inheritance.py")

    # ── largest docs, informational ───────────────────────────────────────────
    # Deliberately NOT a failure: size alone can't tell a swallow from a
    # legitimately huge unit. 252.225-7036 is 160K because it carries 15
    # Alternates; FMR stores one doc per CHAPTER (Housing Allowances is 257K);
    # RFO "Subpart 2.1 Definitions" is 98K of real definitions. The precise
    # swallow detector is the PGI-attachment check above. This just surfaces
    # drift for a human to eyeball.
    biggest = {}
    for d in docs:
        s = d.get("source")
        if len(d.get("content") or "") > biggest.get(s, ("", 0))[1]:
            biggest[s] = (d["id"], len(d["content"]))

    # ── PDF prose reads as paragraphs, not physical page lines ────────────────
    for src in sorted(PROSE_SOURCES):
        mid = tot = 0
        for d in (x for x in docs if x.get("source") == src):
            ls = [LMARK.sub("", l).strip() for l in lines_of(d)]
            for a, b in zip(ls, ls[1:]):
                if not a or not b:
                    continue
                tot += 1
                if not re.search(r"[.;:—)]$", a) and re.match(r"^[a-z]", b):
                    mid += 1
        pct = (mid / tot * 100) if tot else 0.0
        check(f"{src} reads as paragraphs", pct <= MIDSENT_LIMIT,
              f"{pct:.1f}% of line breaks fall mid-sentence (limit {MIDSENT_LIMIT}%)",
              "scripts/rewrap_pdf_lines.py")

    # ── every downloaded memo actually made it into the corpus ────────────────
    BENIGN_NO_SECTIONS = {"48"}   # cover-letter-only memo, no section text
    have = {str(d["part"]) for d in docs if d.get("source") == "r-dfars"}
    missing = []
    for pdf in sorted((REPO / "R-DFARS").glob("DoD_RFO_Deviation_Part-*.pdf")):
        m = re.search(r"Part-(\d+)\.pdf$", pdf.name)
        if not m:
            continue
        part = str(int(m.group(1)))
        if part not in BENIGN_NO_SECTIONS and part not in have:
            missing.append(part)
    check("all memos ingested", not missing,
          f"parts downloaded but NOT in the corpus: {missing}",
          "scripts/ingest_rdfars_missing.py")

    # ── retired ids still resolve ─────────────────────────────────────────────
    # Shared links, pins and #anchors carrying a retired id resolve through
    # output/id-aliases.json. A target that no longer exists is a dead end again, and an
    # alias whose key is live would shadow the real doc.
    aliases_path = REPO / "output" / "id-aliases.json"
    aliases = json.loads(aliases_path.read_text(encoding="utf-8")) if aliases_path.exists() else {}
    idset = set(ids)
    dead = sorted(k for k, v in aliases.items() if v not in idset)
    shadow = sorted(k for k in aliases if k in idset)
    check("id aliases resolve", not dead and not shadow,
          f"{len(dead)} alias target(s) missing (e.g. {dead[:3]}), "
          f"{len(shadow)} alias key(s) are live ids (e.g. {shadow[:3]})",
          "scripts/build_id_aliases.py <old documents.json>")

    # ── report ────────────────────────────────────────────────────────────────
    by_src = defaultdict(int)
    for d in live:
        by_src[d.get("source")] += 1
    print(f"corpus: {len(live):,} searchable docs  ({dict(by_src)})")
    print("largest doc per source (informational): "
          + ", ".join(f"{s} {n:,}" for s, (_i, n) in sorted(biggest.items())) + "\n")
    failed = 0
    for name, ok, detail, fix in results:
        if ok:
            print(f"  PASS  {name}")
        else:
            failed += 1
            print(f"  FAIL  {name} — {detail}")
            if fix:
                print(f"        fix: python3 {fix}")
    print()
    if failed:
        print(f"{failed} check(s) FAILED — corpus is not ship-ready.")
        return 1
    print("All corpus health checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
