# Design punch list, 22 Nov 2026

Sources: design critique (apple-design, impeccable, emil-design-eng lenses), site-wide consistency sweep (20 pages measured at 1440 and 375), colour research (ui-ux-pro-max, dataviz, web). Fixes live in `assets/glass.css` ("APPLE LAYER 2" and "punch list" blocks) unless noted.

## Done (local preview)
- Top bar follows page order: Market Research, Spending, Library, Study, Toolkit, then Source Selection, Deviations, Changes (index.html, `NAV` in api/_seo.js, 404.html). Home tiles follow the same order.
- Full-width bands instead of floating cards: home sections, server-page content (`.wrap`), `.lband`, footer. Home alternates white and grey; Study is the one black band.
- One top bar on every page (full-width frosted, 56px); the warm strip behind the old pill bar is gone.
- One content edge (1244px column; 96–98px from the left at 1440 on every page).
- Contrast: accent `#0066cc` (5.1:1 on the grey page; `#0071e3` was 4.31:1). One focus ring.
- Brass retired to the Board Sim case files; legacy navy, warm and yellow tokens remapped.
- Library covers, /48cons cover and the Category Management continuum header use the dark tile colour.
- One button system (pills, neutral rims); warm beige fills moved to the neutral scale.
- Caps labels set in sentence case (contents count, table headers, change kinds, card labels).
- Other official sites: even grid. Sources: one line of links. Market research: plain status, link-style vehicles.
- /changes 112px gaps fixed (home-only rules scoped to the home page).
- Reading pages: the part name is the headline; contents list no longer hyphenates; muted section numbers.
- Spending section: centred heading plus a one-line description.
- Home footer now matches every other page (same links, same disclaimer structure, GitHub added to both).
- 404 page rebuilt in the current look with the same nav order.
- Search highlight is a highlighter again; phone footer links meet 44px tap targets; hover lifts only with a mouse.
- Sentence-case labels: Send feedback, All sources, Browse by source, Full-text PDFs.
- Colour scheme: Apple blue (owner, 22 Nov 2026). Navy + brass and graphite were previewed and dropped; dark-tile and band colours stay as tokens at the top of the colour block.

## Still open
| Item | Effort |
|---|---|
| R-DFARS and SSP part pages emit no `.part-name`, so their titles stay small; normalise the heading scale (h2 28 / 21 / 17) | M |
| Study and Source Selection leftovers: `.st-pick-on`, `.ss-card` warm borders, remaining kicker colours | M |
| Saved button missing from the top bar on server pages (needs saved.js there) | S–M |
| Search mode: "Live sources" appears twice; result dates use short months while pages use long | S |
| Tab titles: one pattern "{Page} · {Source} \| AcqVault" | S |
| " - " to " – " in subpart titles; duplicate h2 on Category Management part 1 | S |
| Favicon, logo, manifest theme colour still navy and brass (depends on the colour scheme choice) | S |
| /48cons has three names for one page | S |
| Phone: Toolkit section is 3,353px tall; collapse the acronym decoder | M |
| Em-dash-heavy copy in a few cards ("Free — always") | S |
| Dark mode (recommended later, built from the dark tile tokens) | L |

## Standing QA step: interaction states
Static screenshots missed the hero "Search" button going white-on-white (it broke only on hover, or when the layout moved after load). Before every ship, with the local server running:

    node scripts/state_contrast.mjs          # add --warn to list sub-4.5:1 small text too

It drives real Chrome at 1440 and 390 wide over the main pages: scrolls each page at rest, hovers every distinct control, and Tabs through focus, checking text against what is actually painted under it. Exit 1 on any text under 3:1.
