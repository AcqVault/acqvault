# Design sweep, 20 Nov 2026

Read-only review of www.acqvault.com (6 reviewers, 2 verifiers). Suggestions only; nothing applied.

## Overall read

AcqVault's content is solid. The regulation text is complete and dated, the citations are honest, and the deviations and changes logs are strong. The styling works against all of that. Three things cause most of the problems. First, every page is a set of frosted glass panels floating over a blurred library photo, which is the most common 2024-26 template look. Second, the same decoration repeats everywhere: gold seals, ring patterns, small all-caps labels above headings, pill badges, two-line slogans and em dashes. Third, small things change from page to page (headers, buttons, footers, how section numbers look), so the site reads as several separate builds rather than one reference publication. A few rendering bugs, such as stray page numbers inside the regulation text and a title you can't read, make it worse.

## Top 10 changes

1. **Replace the glass panels and background photo with solid paper.** Every page. *Why:* this is the biggest AI tell, and it puts regulation text on a 55%-see-through surface whose contrast shifts as you scroll. Small gray and brass text currently fails WCAG AA (3.1-4.4:1). *Fix:* make the existing solid fallback (glass.css:627-634) the default. Remove the photo, set the page background to #F3F1EC, make all panel and card tokens #FFFFFF, set `--sheet-blur:none` and give cards a 1px #E2DDD2 border. Delete every `backdrop-filter`, including on .rz-bar. Also remove the .rz-bar override at glass.css:678-684, which causes the blurred halo around the pinned lesson bar. Re-check /48cons afterwards and leave /slip alone. **M**

2. **Fix the unreadable title on Source Selection documents.** /source-selection modal. *Why:* the title is dark text on a navy bar (1.22:1), so it looks broken. *Fix:* turn the bar into a paper strip (#fbfaf6, 1px #d9d4c7 bottom border) with "Training scenario · fictional record" in 12px #57545c and a navy close button. The one-line fallback is `html .ss-modal-head h3{color:#f4f8fc}`. **S**

3. **Remove the ornaments.** /study, /ssp, /source-selection, /library, the explainer pages and the dashboard. *Why:* the gold coin seal, ring watermarks, gradient cards, shimmer wordmark, pulsing green "live" dot and staggered fade-ins carry no information and are standard template decoration. *Fix:* delete HUB_SEAL, .lib-seal, .st-guilloche, .lib-guilloche and the ring `::after` layers. Make dark cards solid #12294A with a 1px rgba(176,138,62,.35) border and no shadow. Replace the pulsing dot with plain "Source: SAM.gov (FPDS) · pulled [date]". Remove hero-rise and .fade-up so content appears at once; this also fixes home sections printing blank. **S**

4. **Replace slogans and small all-caps labels with plain headings.** Home and every page header. *Why:* a small caps label, then a two-line serif slogan, then a summary, repeated in every section, is the classic AI landing-page pattern. The labels also repeat the breadcrumb ("ACQVAULT · STUDY"). *Fix:* use plain h2s ("Market research", "Contract spend (FPDS)", "Library"…) and remove the ◆ and — labels. Where a label is still useful, use 13px/600 sentence case. On the simulator, use "Phase 1 of 9" and move the task sentence under the h2. **S**

5. **Turn read-only pill badges into plain text.** All page headers, /study, /source-selection. *Why:* facts drawn as capsules look clickable and look like SaaS marketing chips. *Fix:* show them as one 14px muted line separated by ·, for example "50 lessons · 400+ questions · Free, no account · Progress stays on your device · Works offline". Keep pills only for real filters and ratings. Use one radius scale: 4/6/8/12px. Also fix the doubled space at _seo.js:1547. **S**

6. **Use one header on every page.** The home page currently differs from all the others. *Why:* the links, their order and the button label change when you leave the home page, and at 1024px the "Search all sources →" button spills out of its bar. *Fix:* use the same links in the same order everywhere (Library · Study · Source Selection · Deviations · Changes · Market Research | Saved) and one "Search" button. Give the button `flex-shrink:0` and the link group `min-width:0`. Move Feedback to the footer. **M**

7. **Use one primary button style.** Every page and the 404. *Why:* five styles (gold gradient, navy gradient, charcoal, gold pill and more) make the site look built by several people. *Fix:* primary buttons are #1F3A5C with white text, 40px tall, 6px radius, Inter 14/600, no gradient or shadow, and #172E4A on hover. Secondary buttons are white with a 1px #CFC8BA border. Use brass only for accents. **M**

8. **Clean up the extraction errors in the official text.** FAR Companion, FMR Vol 3 and SSP. *Why:* stray page footers ("19 Federal Acquisition Regulation…"), sentences split across paragraphs and literal "o" bullets make the text look scraped. *Fix:* add two render_health checks (a paragraph that starts with a page footer, and a paragraph that starts lowercase after one with no ending punctuation). Then re-extract, and turn the " o " items into nested lists in ingest_ssp.py. **M**

9. **Make part-page headers short and factual.** Every part reader. *Why:* the long summary repeats the hub page, ends with "searchable at AcqVault," and on phones pushes the text below the first screen. *Fix:* keep the h1 to the part label only (serif 30/36). Replace the summary with "Part 215 · 33 sections · Source: DPCAP · Re-indexed [date]". Cut callouts to one sentence ("Guidance; it does not bind…"). Add `align-self:flex-start` to the tag on phones. **S**

10. **Stop the spending summary table from clipping its last column.** Home dashboard. *Why:* at 1440px the "Unfunded balance" column is cut off behind a scrollbar. *Fix:* let headers wrap (`white-space:normal; max-width:11ch`), shorten the header to "Obligated to date¹" with a footnote, and drop min-width on .osr-pf. **M**

## By area

**Site-wide**
- One shared footer with brand, disclaimer, links and last re-indexed date (/study keeps "How it works" above it). All pages. S
- Cut the palette to ink, navy, brass (active state only) and green (status only). Drop the per-source colours and the Tailwind defaults, and use one bar colour in charts. All pages and dashboard. M
- Type scale with a 12px minimum and 14/16/18/22/28 steps. Inter 400-600 only, one mono font for codes only, #6f521a in place of #8a6d2e. All pages. M
- Two shadow levels only, no hover lift, and the dashboard KPI tiles merged into one stat strip. All pages. M
- At most one em dash per paragraph, no trailing → on buttons, SVG icons in place of ✕★✓⚠, one training disclaimer. UI copy only, never regulation text. M
- Redraw the logo so it doesn't look like a rifle sight, and rebuild the social share image on paper with all 8 source names. M
- Build the 404 page through shell() so it gets the standard header, search field and links. S

**Home**
- Simplify the first screen: an h1 in one colour, a two-line lede, "Try:" examples as text links, and the obligations card moved into the Spending section. M

**Library**
- Extend the brass section numbers to FC, PGI and FMR, and remove the trailing period. S
- Set the reading column to about 42rem with the Cite links aligned to it. S
- Make subparts heavier than sections, and stop the Cite link wrapping onto its own line. S
- Restore italic paragraph headings and defined terms, so they keep the deck_health check safe. M
- Align the numbers in the contents list (grid and tabular figures). S
- Keep form-table headers in place when scrolling, and hide empty columns on phones. M

**Study**
- Show the two games as light "Daily drills" cards in a 2-column grid. S
- Hero: h1 "Study", a plain two-sentence summary, one fact line, and a 30px h1 on phones. S
- Board Sim debrief: remove the double arrow, restyle the scenario and script as excerpts on light paper, and use a comma list for frameworks. S
- Remove the tilted "rubber stamp" animation. S

**Source Selection and SSP**
- Make the documents look like real paper: plain CUI marking, a memo header block, real lists, a real date and an upright signature block. M
- Stop SSP hub cards repeating their own title. S
- Use one typeface for offeror names and right-align money columns. S
- Make sections full-width on phones, or show a scroll cue on the offeror table. M

**Dashboard**
- Show the gap caveat once and turn the notes into a short list of definitions. S
- Use sentence case for FPDS text on screen only, and put Obligated right after Vendor. M
- Remove the half-empty chart panels and use the same work-type labels in titles and rows. S
- Fix the KPI tile layout and set numbers at weight 600. S
- Keep Excel as the main export button and make the other formats text links. S
- Add a separator in "FY2026USAspending". S

## Keep

- The Source Serif 4 and Inter pairing, self-hosted.
- The /deviations table, which sets the standard for density and tone.
- 16/26.4 body text, about 75-character lines, indented (a)/(1)/(i) outline, brass section numbers, sticky contents rail.
- Breadcrumbs, the dated /changes log, and the "verify at acquisition.gov" disclaimer.
- The Rule vs Guidance pairing.
- The study lesson and knowledge-check screens, the course outline and the Board Sim step layout.
- The offeror table, the "record" sidebar and the quoted SSP feedback blocks.
- The dashboard order, honest labels ("not outlays") and the warm-paper results table.
- The accessibility groundwork, print styles and no sideways scrolling on phones.
- The flat navy Vol I/II covers, once the rings are gone.
