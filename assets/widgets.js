/* ═══════════════════════════════════════════════════════════════
   ACQVAULT — WIDGETS ADD-ON  (self-contained, no deps)
   1) Threshold quick-reference   2) Acronym decoder
   3) What's new since last visit 4) DAF spending dashboard
   Injects the Spending + Toolkit sections into the page flow and wires behaviour.
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ---------- tiny helpers ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtUSD = (n) => {
    n = Number(n) || 0;
    if (n < 0) return '-' + fmtUSD(-n);   // was "$-5242642" for a negative
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9)  return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6)  return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3)  return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n).toLocaleString();
  };
  const fmtExact = (n) => '$' + Math.round(Number(n) || 0).toLocaleString();
  // Accounting convention for the spend tool: a negative (deobligation) reads ($1,234) in red.
  const osrNeg = (n, f) => { n = Number(n) || 0; return n < 0 ? '<span class="osr-neg">(' + (f || fmtExact)(-n) + ')</span>' : (f || fmtExact)(n); };

  /* ════════════════════════════════════════════════════════════
     DATA
     ════════════════════════════════════════════════════════════ */

  // Thresholds — two scopes. Values reflect FAR 2.101 et al.; verify against current FAR.
  // Values reflect FAR Case 2024-001 / FAC 2025-06 (effective Oct 1, 2025) as carried
  // into the RFO. Citations point to the RFO (the overhauled FAR indexed on this site).
  // TINA: $10M since 30 Jun 2026 (NDAA FY2026 sec. 1804(c)). Pre-cutover awards and
  // their mods keep $2.5M — that nuance lives in the acronym glossary, not the row.
  const TINA_VALUE = 10000000;
  // Citations verified against the live corpus 2026-07-02 (post-July RFO refresh);
  // refresh.py cite-watch flags any of these that stop resolving after a corpus update.
  // Three groups in the order a CO thinks: the two anchors first, then the
  // floors that carve them up, then the approval/data tiers — ascending within each.
  const G1 = 'Core thresholds';
  const G2 = 'Labor & construction floors';
  const G3 = 'Approvals, plans & data';
  const THRESHOLDS = [
    { group: G1, abbr: 'MPT', name: 'Micro-Purchase Threshold', cite: 'RFO 2.101',
      std: 15000, con: 25000, conNote: '$40K outside U.S.' },
    { group: G1, abbr: 'SAT', name: 'Simplified Acquisition Threshold', cite: 'RFO 2.101',
      std: 350000, con: 1000000, conNote: '$2M outside U.S.' },
    { group: G2, abbr: 'DBA', name: 'Davis-Bacon wage rules — construction', cite: 'RFO 22.402-1',
      std: 2000, con: 2000, fixed: true, note: 'Sets the construction micro-purchase ceiling' },
    { group: G2, abbr: 'SCA', name: 'Service Contract Labor Standards', cite: 'RFO 22.1002-2',
      std: 2500, con: 2500, fixed: true, note: 'Sets the services micro-purchase ceiling' },
    { group: G2, abbr: '', name: 'Walsh-Healey — supply contracts', cite: 'RFO 22.601-1',
      std: 20000, con: 20000, fixed: true },
    { group: G2, abbr: '', name: 'Performance & payment bonds — construction', cite: 'RFO 28.102-1',
      std: 150000, con: 150000, fixed: true },
    { group: G3, abbr: '', name: 'Trafficking compliance plan', cite: 'RFO 22.1703-1',
      std: 700000, con: 700000, fixed: true, note: 'Work performed outside the U.S.' },
    { group: G3, abbr: '', name: 'Subcontracting plan', cite: 'RFO 19.109',
      std: 900000, con: 900000, fixed: true, note: '$2M for construction of a public facility' },
    { group: G3, abbr: 'J&A', name: 'Other than full & open — first tier', cite: 'RFO 6.104-2',
      std: 900000, con: 900000, fixed: true },
    { group: G3, abbr: '', name: 'Construction past-performance eval (CPARS)', cite: 'RFO 42.1102',
      std: 900000, con: 900000, fixed: true, note: 'Above the SAT for most other contracts' },
    { group: G3, abbr: 'SAP', name: 'Commercial simplified procedures', cite: 'RFO 12.201-1',
      std: 9000000, con: 15000000 },
    { group: G3, abbr: 'TINA', name: 'Certified cost or pricing data', cite: 'RFO 15.403-3',
      std: TINA_VALUE, con: TINA_VALUE, fixed: true },
    { group: G3, abbr: '', name: '8(a) sole source — justification', cite: 'RFO 6.103-5',
      std: 30000000, con: 30000000, fixed: true },
    { group: G3, abbr: '', name: 'Non-fixed-price contract justification — DoD', cite: 'RFO 16.104',
      std: 100000000, con: 100000000, fixed: true,
      note: 'E.O. 14402 · other agencies $10M (DHS $25M, NASA $35M)' }
  ];

  // Acronym glossary: TERM -> [expansion, optional note]
  const ACRONYMS = {
    FAR: ['Legacy Federal Acquisition Regulation', 'Use the RFO for current AcqVault research'],
    DFARS: ['Legacy Defense acquisition supplement', 'Use R-DFARS for current AcqVault research'],
    'R-DFARS': ['R-DFARS', 'DoD deviation set replacing legacy DFARS material'],
    PGI: ['Procedures, Guidance, and Information', 'R-DFARS PGI — procedural guidance issued with the DoD class deviations; does not bind'],
    DAF: ['Department of the Air Force'],
    Compass: ['DAF Contracting Compass', 'The DAF contracting knowledge center on SharePoint — CAC required'],
    DoD: ['Department of Defense'],
    RFO: ['Revolutionary FAR Overhaul', 'The overhauled FAR — EO 14275'],
    SAT: ['Simplified Acquisition Threshold', '$350,000 since Oct 2025 (RFO 2.101)'],
    MPT: ['Micro-Purchase Threshold', '$15,000 since Oct 2025 (RFO 2.101)'],
    SAP: ['Simplified Acquisition Procedures', 'RFO Part 13'],
    TINA: ['Truth in Negotiations Act', 'Certified cost/pricing data — $10M since 30 Jun 2026 (NDAA FY26); pre-cutover awards and their mods stay $2.5M'],
    CAS: ['Cost Accounting Standards', '48 CFR 9903 (CAS Board)'],
    IDIQ: ['Indefinite-Delivery, Indefinite-Quantity', 'RFO 16.504'],
    IDV: ['Indefinite-Delivery Vehicle'],
    BPA: ['Blanket Purchase Agreement', 'RFO 13.2 / 8.4'],
    GWAC: ['Government-Wide Acquisition Contract'],
    MAC: ['Multiple-Award Contract'],
    FFP: ['Firm-Fixed-Price', 'RFO 16.202'],
    FPIF: ['Fixed-Price Incentive (Firm Target)', 'RFO 16.404-1'],
    CPFF: ['Cost-Plus-Fixed-Fee', 'RFO 16.304'],
    CPIF: ['Cost-Plus-Incentive-Fee', 'RFO 16.405'],
    CPAF: ['Cost-Plus-Award-Fee', 'RFO 16.402-4'],
    'T&M': ['Time-and-Materials', 'RFO 16.601'],
    LPTA: ['Lowest Price Technically Acceptable', 'RFO 15.103-2'],
    LH: ['Labor-Hour contract', 'RFO 16.602'],
    PWS: ['Performance Work Statement'],
    SOW: ['Statement of Work'],
    SOO: ['Statement of Objectives'],
    QASP: ['Quality Assurance Surveillance Plan'],
    QAPC: ['Quality Assurance Program Coordinator', 'DAFI 63-138'],
    COR: ['Contracting Officer\u2019s Representative'],
    'C-COR': ['Chief Contracting Officer\u2019s Representative', 'DAFI 63-138'],
    CO: ['Contracting Officer'],
    CORT: ['Contracting Officer\u2019s Representative Tracking'],
    CPAR: ['Contract Performance Assessment Report'],
    PCO: ['Procuring Contracting Officer'],
    ACO: ['Administrative Contracting Officer'],
    TCO: ['Termination Contracting Officer'],
    PALT: ['Procurement Administrative Lead Time'],
    RFP: ['Request for Proposals', 'RFO 15.102'],
    RFQ: ['Request for Quotations', 'RFO 13.201'],
    RFI: ['Request for Information', 'RFO 15.101'],
    IFB: ['Invitation for Bids', 'Sealed bidding — RFO Part 14'],
    SSEB: ['Source Selection Evaluation Board'],
    SSA: ['Source Selection Authority'],
    SSAC: ['Source Selection Advisory Council'],
    PNM: ['Price Negotiation Memorandum'],
    'J&A': ['Justification and Approval', 'Other than full & open — RFO 6.104-2'],
    SCA: ['Service Contract Act', 'Now “Service Contract Labor Standards” — applies above $2,500 (RFO 22.1002-2)'],
    'EO 14402': ['Promoting Efficiency, Accountability, and Performance in Federal Contracting', 'Apr 2026 E.O. — head-of-agency justification to award other than firm-fixed-price: $100M DoD, $35M NASA, $25M DHS, $10M all others (RFO 16.104)'],
    DBA: ['Davis-Bacon Act', 'Construction wage rates — applies above $2,000 (RFO 22.402-1)'],
    'D&F': ['Determination and Findings', 'RFO 1.5'],
    BAA: ['Broad Agency Announcement', 'RFO 35.102'],
    OTA: ['Other Transaction Authority', '10 U.S.C. 4021/4022'],
    CLIN: ['Contract Line Item Number', 'RFO 4.202-2'],
    SLIN: ['Subline Item Number'],
    ACRN: ['Accounting Classification Reference Number'],
    UCA: ['Undefinitized Contract Action', 'R-DFARS / legacy DFARS coverage'],
    ECP: ['Engineering Change Proposal'],
    EVM: ['Earned Value Management', 'RFO 34.2'],
    EVMS: ['Earned Value Management System'],
    WBS: ['Work Breakdown Structure'],
    IMS: ['Integrated Master Schedule'],
    IMP: ['Integrated Master Plan'],
    CDRL: ['Contract Data Requirements List', 'DD Form 1423'],
    DID: ['Data Item Description'],
    GFE: ['Government-Furnished Equipment'],
    GFP: ['Government-Furnished Property', 'RFO Part 45'],
    GFI: ['Government-Furnished Information'],
    CPARS: ['Contractor Performance Assessment Reporting System'],
    SAM: ['System for Award Management', 'SAM.gov'],
    FPDS: ['Federal Procurement Data System'],
    WAWF: ['Wide Area Workflow', 'Invoicing & receiving in PIEE'],
    PIEE: ['Procurement Integrated Enterprise Environment'],
    EDA: ['Electronic Document Access'],
    OCI: ['Organizational Conflict of Interest', 'RFO 9.5'],
    DCAA: ['Defense Contract Audit Agency'],
    DCMA: ['Defense Contract Management Agency'],
    DAFFARS: ['Department of the Air Force Federal Acquisition Regulation Supplement'],
    DAFI: ['Department of the Air Force Instruction'],
    DAWIA: ['Defense Acquisition Workforce Improvement Act'],
    DLA: ['Defense Logistics Agency'],
    DAU: ['Defense Acquisition University'],
    DoDI: ['Department of Defense Instruction'],
    DRU: ['Direct Reporting Unit'],
    DS: ['Director of Staff'],
    ESIS: ['Early Strategy and Issues Session'],
    FFRDC: ['Federally Funded Research and Development Center'],
    FLDCOM: ['Field Command'],
    FM: ['Financial Management'],
    FOA: ['Field Operating Agency'],
    FS: ['Fiscal Service'],
    FSM: ['Functional Services Manager'],
    'GO/SES': ['General Officer / Senior Executive Service'],
    HAF: ['Headquarters Air Force', 'Secretariat, Air Staff, and Space Staff'],
    GAO: ['Government Accountability Office', 'Bid protest forum'],
    ODC: ['Other Direct Costs'],
    'G&A': ['General and Administrative expense'],
    FMS: ['Foreign Military Sales'],
    FMR: ['Financial Management Regulation', 'DoW 7000.14-R'],
    NDAA: ['National Defense Authorization Act'],
    USC: ['United States Code'],
    CFR: ['Code of Federal Regulations'],
    NAICS: ['North American Industry Classification System'],
    PSC: ['Product or Service Code'],
    UEI: ['Unique Entity Identifier', 'Replaced DUNS in SAM.gov'],
    CAGE: ['Commercial and Government Entity code'],
    DPAS: ['Defense Priorities and Allocations System', 'RFO 11.5'],
    EPA: ['Economic Price Adjustment', 'RFO 16.203 (price clause)'],
    ROM: ['Rough Order of Magnitude'],
    IGCE: ['Independent Government Cost Estimate'],
    BOE: ['Basis of Estimate'],
    CICA: ['Competition in Contracting Act'],
    FASA: ['Federal Acquisition Streamlining Act'],
    COTS: ['Commercial Off-The-Shelf'],
    NDI: ['Non-Developmental Item'],
    'RDT&E': ['Research, Development, Test & Evaluation', 'Appropriation'],
    'O&M': ['Operations and Maintenance', 'Appropriation'],
    MILCON: ['Military Construction'],
    ACAT: ['Acquisition Category'],
    MDAP: ['Major Defense Acquisition Program'],
    KPP: ['Key Performance Parameter'],
    TRL: ['Technology Readiness Level'],
    MRL: ['Manufacturing Readiness Level'],
    EMD: ['Engineering and Manufacturing Development', 'Acquisition phase'],
    LRIP: ['Low-Rate Initial Production'],
    FRP: ['Full-Rate Production'],
    AoA: ['Analysis of Alternatives'],
    AER: ['Annual Execution Review', 'DAFI 63-138'],
    AFI: ['Air Force Instruction'],
    AFIMSC: ['Air Force Installation and Mission Support Center'],
    AFPD: ['Air Force Policy Directive'],
    ANG: ['Air National Guard'],
    AP: ['Acquisition Plan'],
    ASP: ['Acquisition Strategy Panel'],
    PEO: ['Program Executive Officer'],
    MDA: ['Milestone Decision Authority'],
    MFT: ['Multi-Functional Team', 'DAFI 63-138'],
    MIPR: ['Military Interdepartmental Purchase Request'],
    ML: ['Materiel Leader'],
    MOA: ['Memorandum of Agreement'],
    MP: ['Mandatory Procedure'],
    OAC: ['Operating Agency Codes'],
    OCSO: ['Office of the Chief of Space Operations'],
    OSD: ['Office of the Secretary of Defense'],
    RAA: ['Requirements Approval Authority', 'DAFI 63-138'],
    RAD: ['Requirements Approval Document', 'DAFI 63-138'],
    SA: ['Services Advocate', 'DAFI 63-138'],
    SADA: ['Services Acquisition Decision Authority', 'DAFI 63-138'],
    SAE: ['Service Acquisition Executive', 'DAFI 63-138'],
    SAL: ['Services Acquisition Lead', 'DAFI 63-138'],
    SAW: ['Services Acquisition Workshop'],
    SB: ['Small Business'],
    'S-CAT': ['Services Category', 'DAFI 63-138'],
    SDO: ['Services Designated Official', 'Former term for SADA'],
    SMA: ['Services Management Agreement', 'DAFI 63-138'],
    SME: ['Subject Matter Expert'],
    SML: ['Senior Materiel Leader'],
    SMT: ['Strategic Management Tool'],
    'S-PEO': ['Systems Program Executive Officer', 'DAFI 63-138'],
    SPM: ['Surveillance and Performance Monitoring Module', 'PIEE module'],
    SRR: ['Services Requirements Review'],
    SRRB: ['Services Requirements Review Board'],
    SS: ['Services Summary'],
    SSM: ['Senior Services Manager'],
    TEO: ['Technology Executive Officer'],
    USecAF: ['Under Secretary of the Air Force'],
    USSF: ['United States Space Force'],
    VCSAF: ['Vice Chief of Staff of the Air Force'],
    VCSO: ['Vice Chief of Space Operations'],
    'SAF/AQ': ['Asst. Secretary of the AF for Acquisition, Technology & Logistics'],
    'SAF/AA': ['Administrative Assistant to the Secretary of the Air Force'],
    'SAF/MG': ['Deputy Under Secretary of the Air Force (Management)'],
    'SAF/SQ': ['Assistant Secretary of the Air Force (Space Acquisition and Integration)'],
    'SF/DS': ['Space Force Director of Staff'],
    AFMC: ['Air Force Materiel Command'],
    AFLCMC: ['Air Force Life Cycle Management Center'],
    AFICC: ['Air Force Installation Contracting Center'],
    SSC: ['Space Systems Command'],
    'USD(A&S)': ['Under Secretary of Defense for Acquisition & Sustainment']
  };
  // ambiguous / too-short tokens: keep in lookup, skip auto-decoration
  const NO_AUTODECORATE = new Set(['LH', 'EPA', 'USC', 'CFR', 'SOW', 'BOE', 'ROM', 'NDI', 'AoA', 'DBA', 'DID', 'PSC']);

  // Single source of truth for dollar thresholds: derive the MPT/SAT acronym notes
  // from THRESHOLDS so the value can never drift between the two dicts (a prior agent
  // once tried to "correct" MPT to $10k — keep it computed, never hand-typed twice).
  ['MPT', 'SAT'].forEach((ab) => {
    const t = THRESHOLDS.find((x) => x.abbr === ab);
    if (t && ACRONYMS[ab]) ACRONYMS[ab][1] = fmtExact(t.std) + ' since Oct 2025 (' + t.cite + ')';
  });

  /* ════════════════════════════════════════════════════════════
     INJECT MARKUP
     ════════════════════════════════════════════════════════════ */
  function injectSections() {
    // Both injected bands seat themselves next to a band that is already in the HTML,
    // so page order lives in index.html and this file only says "after which one".
    if (!$('#market-research') && !$('#study')) return;

    const toolkit = document.createElement('section');
    toolkit.className = 'sec sec-off';
    toolkit.id = 'toolkit';
    toolkit.innerHTML = `
      <div class="sec-inner">
        <h2 class="sec-head">Thresholds and acronyms</h2>
        <p class="sec-sub sec-sub-dark">Dollar thresholds and acronyms, without leaving the page.</p>
        <div class="tk-grid">
          <div class="tk-col">
            <div class="tk-card" id="thr-card">
              <div class="tk-card-head">
                <div class="tk-card-icon">\u25B0</div>
                <div class="tk-card-titles">
                  <div class="tk-card-title">Threshold quick-reference</div>
                  <div class="tk-card-sub">RFO &amp; R-DFARS · current thresholds</div>
                </div>
              </div>
              <div class="thr-scope" id="thr-scope" role="group" aria-label="Threshold set">
                <button type="button" class="active" data-scope="std" aria-pressed="true">Standard</button>
                <button type="button" data-scope="con" aria-pressed="false">Contingency / Emergency</button>
              </div>
              <div class="thr-scope-note" id="thr-scope-note"></div>
              <div class="thr-calc">
                <label class="thr-calc-label" for="thr-amount">Check an amount — or search by term</label>
                <div class="thr-calc-field">
                  <span class="thr-calc-cur">$</span>
                  <input type="text" id="thr-amount" autocomplete="off" spellcheck="false" placeholder="e.g. 250,000  —  or “commercial”, “bonds”, “TINA”" aria-label="Dollar amount or threshold term" />
                  <button type="button" class="thr-calc-clear" id="thr-amount-clear" aria-label="Clear amount" hidden><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
                </div>
                <div class="thr-calc-out" id="thr-calc-out" role="status" aria-live="polite"></div>
              </div>
              <div class="thr-list-label">Reference table</div>
              <div class="thr-list" id="thr-list" tabindex="0" role="region" aria-label="Threshold reference table (scrolls)"></div>
              <div class="thr-foot">Per the FY2025 inflation adjustment effective Oct. 1, 2025 and carried into the RFO; DoD deviations live in the R-DFARS. Always verify against the live regulation &amp; any class deviations before acting. The RFO may revise these.</div>
            </div>
          </div>
          <div class="tk-col">
            <div class="tk-card" id="cra-card">
              <div class="tk-card-head">
                <div class="tk-card-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" aria-hidden="true"><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7l-4-4Z"/><path d="M14 3v4h4"/><path d="m9 14.5 2 2 4-4.5"/></svg></div>
                <div class="tk-card-titles">
                  <div class="tk-card-title">CASPER review tiers</div>
                  <div class="tk-card-sub">Contract Acquisition Strategy, Pricing &amp; Execution Review</div>
                </div>
              </div>
              <div class="cra-intro">Every CASPER gets an independent review. Find your portfolio column — the row your dollar value lands in is your Contract Review Authority (CRA).</div>
              <div class="cra-wrap" tabindex="0" role="region" aria-label="CASPER review tiers (scrolls sideways)">
                <table class="cra-table">
                  <thead><tr><th scope="col">CRA</th><th scope="col">Operational</th><th scope="col">Enterprise</th><th scope="col">PEO</th><th scope="col">PAE</th></tr></thead>
                  <tbody>
                    <tr><td>COCO / designee</td><td>≥$5M – ≤$10M</td><td>≥$10M – ≤$50M</td><td>≥$10M – ≤$100M</td><td>≥$10M</td></tr>
                    <tr><td>SCO / designee¹</td><td>&gt;$10M – &lt;$1B</td><td>&gt;$50M – &lt;$1B</td><td>&gt;$100M – &lt;$1B</td><td>Special interest²</td></tr>
                    <tr><td>HCA / designee</td><td colspan="4">Special interest² or ≥$1B — all portfolio types</td></tr>
                  </tbody>
                </table>
              </div>
              <div class="thr-foot">¹ The SCO also serves as CRA for IDIQs ≥$1B that don't establish pricing in the basic contract. ² Special interest may be designated by the SAE for any action regardless of value; designees must be at least one level above the CO. From the AcqVault <a class="cra-dl" href="/pdfs/casper-mfr-template.pdf" download="AcqVault-CASPER-MFR-Template.pdf">CASPER MFR template ↓</a></div>
            </div>
            <div class="tk-card" id="acro-card">
              <div class="tk-card-head">
                <div class="tk-card-icon">A\u02B7</div>
                <div class="tk-card-titles">
                  <div class="tk-card-title">Acronym decoder</div>
                  <div class="tk-card-sub">${Object.keys(ACRONYMS).length}+ terms \u00B7 type to filter</div>
                </div>
              </div>
              <div class="acro-search">
                <span class="acro-search-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" width="13" height="13" style="display:block;"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg></span>
                <input type="text" id="acro-input" placeholder="e.g. IDIQ, J&amp;A, LPTA\u2026" autocomplete="off" spellcheck="false" aria-label="Search acronyms" />
                <span class="acro-count" id="acro-count"></span>
              </div>
              <div class="acro-results" id="acro-results" tabindex="0" role="region" aria-label="Acronym search results"></div>
              <div class="acro-foot"><b>Tip:</b> acronyms in document text are underlined \u2014 hover any one to see what it means.</div>
            </div>
          </div>
        </div>
      </div>`;

    const dash = document.createElement('section');
    dash.className = 'sec sec-dark';
    dash.id = 'spending-dashboard';
    dash.innerHTML = `
      <div class="sec-inner">
        <div class="dash-head-row">
          <div>
            <h2 class="sec-head">Contract spend (FPDS)</h2>
            <p class="sec-sub sec-sub-dark">Pull every contract action for one or more contracting offices from FPDS, the federal record of contract awards, and export it to Excel.</p>
          </div>
        </div>
        <div class="osr-search">
          <div class="osr-fields">
            <div class="osr-field osr-field-office">
              <label class="osr-label" for="osr-office">Contracting office</label>
              <div class="osr-tokens" id="osr-tokens" role="list" aria-label="Selected contracting offices" hidden></div>
              <div class="osr-combo">
                <input id="osr-office" class="osr-input" type="text" autocomplete="off" spellcheck="false"
                  role="combobox" aria-expanded="false" aria-controls="osr-suggest" aria-autocomplete="list"
                  placeholder="Code or name \u2014 FA8501, 45 CONS, NAVAIR\u2026" aria-label="Contracting office \u2014 type a DoDAAC or a name">
                <button type="button" class="osr-combo-btn" id="osr-browse" aria-label="Browse every contracting office" aria-expanded="false" aria-controls="osr-suggest">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" width="13" height="13" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </button>
                <div class="search-suggest osr-suggest" id="osr-suggest" role="listbox" aria-label="Contracting offices" hidden></div>
              </div>
              <div class="osr-examples" aria-label="Example offices">
                <span class="osr-ex-lbl">Try:</span>
                <button type="button" class="osr-chip" data-office="FA8501">FA8501</button>
                <button type="button" class="osr-chip" data-office="FA8750">FA8750</button>
                <button type="button" class="osr-chip" data-office="N00019">N00019</button>
              </div>
              <p class="osr-tokens-hint" id="osr-tokens-hint" hidden></p>
            </div>
            <div class="osr-field">
              <span class="osr-label" id="osr-fy-label">Period</span>
              <div class="osr-fy" role="group" aria-labelledby="osr-fy-label" id="osr-fy"></div>
              <div class="osr-range" id="osr-range" hidden>
                <label class="osr-range-lbl">From <input type="date" id="osr-from" class="osr-date" aria-label="Signed on or after"></label>
                <label class="osr-range-lbl">To <input type="date" id="osr-to" class="osr-date" aria-label="Signed on or before"></label>
              </div>
            </div>
          </div>
          <div class="osr-actions">
            <button type="button" class="osr-fieldsbtn" id="osr-cols-btn" aria-expanded="false" aria-controls="osr-cols-panel">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="13" height="13" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
              Choose fields<span class="osr-fieldsbtn-n" id="osr-cols-count"></span>
            </button>
            <button id="osr-go" class="osr-go" type="button">Build table</button>
          </div>
          <div id="osr-cols-host"></div>
        </div>
        <p class="osr-sr" id="osr-status" role="status" aria-live="polite"></p>
        <div id="osr-results" class="osr-results" hidden></div>
        <p class="dash-foot">Source: SAM.gov Contract Awards (FPDS), the federal contract-award record since FPDS.gov retired<span id="osr-src-when"></span> \u00B7 <a href="https://sam.gov/fpds" target="_blank" rel="noopener">verify at SAM.gov</a></p>
      </div>`;

    // Page flow: Market Research, Spending, Library, Study, Toolkit, Quick Links, Coverage.
    const marketResearch = $('#market-research');
    const study = $('#study');
    (marketResearch || study).insertAdjacentElement('afterend', dash);
    (study || dash).insertAdjacentElement('afterend', toolkit);

    // Nav links for the two injected bands, anchored on the same two links the DOM
    // moves used, so nav order can never drift from scroll order.
    const navCenter = $('nav .nav-center');
    if (navCenter) {
      const after = (sel, href, text) => {
        const a = document.createElement('a');
        a.href = href; a.textContent = text;
        const ref = navCenter.querySelector(sel);
        if (ref) ref.insertAdjacentElement('afterend', a); else navCenter.appendChild(a);
        return a;
      };
      after('a[href="#market-research"]', '#spending-dashboard', 'Spending');
      after('a[href="/study"]', '#toolkit', 'Toolkit');
    }
    initHomeNavPolish();
  }

  // Resolve a nav link to the on-page section it should track: a #hash link maps to
  // that element; a bare page link (/library, /study) maps to an on-page section that
  // shares its slug, so those links join the scrollspy instead of being skipped.
  function navSectionId(a) {
    const href = a.getAttribute('href') || '';
    if (href.charAt(0) === '#') { const el = href.length > 1 ? document.querySelector(href) : null; return el ? el.id : null; }
    const m = href.match(/^\/([a-z0-9-]+)\/?$/i);
    const el = m ? document.getElementById(m[1]) : null;
    return el ? el.id : null;
  }
  function initHomeNavPolish() {
    const pairs = Array.from(document.querySelectorAll('nav .nav-center a'))
      .map(a => ({ a, id: navSectionId(a) })).filter(p => p.id);
    if (!pairs.length) return;
    function setActive(id) {
      pairs.forEach(p => p.a.classList.toggle('active', p.id === id));
    }
    pairs.forEach(({ a, id }) => {
      a.addEventListener('click', (event) => {
        // Page links (e.g. /library, /study) navigate normally; only in-page hashes smooth-scroll.
        if ((a.getAttribute('href') || '').charAt(0) !== '#') return;
        const target = document.getElementById(id);
        if (!target) return;
        event.preventDefault();
        const y = target.getBoundingClientRect().top + window.scrollY - getStickyOffset() - 26;
        window.scrollTo({ top: Math.max(0, y), behavior: (window.AV_SCROLL || 'smooth') });
        history.replaceState(null, '', '#' + id);
        setActive(id);
      });
    });
    const observed = pairs.map(p => document.getElementById(p.id)).filter(Boolean);
    const io = new IntersectionObserver((entries) => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible?.target?.id) setActive(visible.target.id);
    }, { rootMargin: '-38% 0px -52% 0px', threshold: [0.01, 0.18, 0.35] });
    observed.forEach(section => io.observe(section));
    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) setTimeout(() => {
        const y = target.getBoundingClientRect().top + window.scrollY - getStickyOffset() - 26;
        window.scrollTo({ top: Math.max(0, y), behavior: 'auto' });
        setActive(target.id);
      }, 80);
    }
  }

  /* ════════════════════════════════════════════════════════════
     1) THRESHOLDS
     ════════════════════════════════════════════════════════════ */
  let thrScope = 'std';
  function renderThresholds(changed) {
    const list = $('#thr-list'); if (!list) return;
    list.innerHTML = THRESHOLDS.map((t, i) => {
      const val = thrScope === 'con' ? t.con : t.std;
      const uplift = thrScope === 'con' && !t.fixed && t.con !== t.std;
      const note = thrScope === 'con' && t.conNote ? `<span class="thr-up">${esc(t.conNote)}</span>` : '';
      const nm = t.abbr
        ? `<span class="thr-row-abbr">${esc(t.abbr)}</span> \u00B7 ${esc(t.name)}`
        : esc(t.name);
      const head = t.group && (i === 0 || THRESHOLDS[i - 1].group !== t.group)
        ? `<div class="thr-group">${esc(t.group)}</div>` : '';
      return `${head}<div class="thr-row${changed && uplift ? ' changed' : ''}" tabindex="0" role="button" aria-haspopup="dialog">
        <div class="thr-row-main">
          <div class="thr-row-name">${nm}</div>
          <div class="thr-row-cite">${esc(t.cite)}</div>${t.note ? `<div class="thr-row-note">${esc(t.note)}</div>` : ''}
        </div>
        <div class="thr-row-val">${fmtExact(val)}${note}</div>
      </div>`;
    }).join('');
    const noteEl = $('#thr-scope-note');
    if (noteEl) noteEl.textContent = thrScope === 'con'
      ? 'Higher ceilings for contingency, humanitarian, peacekeeping or CBRN operations. Inside-U.S. figures shown; outside-U.S. noted per row.'
      : 'Standard thresholds for routine acquisitions inside the United States.';
  }
  /* ── Threshold Decision Helper (deterministic: pure comparison to the cited THRESHOLDS) ── */
  window.THRESHOLDS = THRESHOLDS; // single source of truth (mirrors window.ACRONYMS pattern)
  let thrLast = null; // last computed {amt, scope, band, triggers} for the "Copy as file note" action
  const thrScopeVal = (t) => (thrScope === 'con' ? t.con : t.std);
  const thrFind = (pred) => THRESHOLDS.find(pred);
  function parseAmount(raw) {
    const digits = String(raw == null ? '' : raw).replace(/[^0-9]/g, '');
    return digits ? parseInt(digits, 10) : null;
  }
  /* selftest:thr-hash — pure; features/widgets-selftest.mjs extracts and asserts this block */
  // The hash is '&'-joined segments. We own only thr= and scope=; every other segment is kept verbatim.
  function thrHashParse(hash) {
    const out = { amt: null, scope: null };
    String(hash || '').replace(/^#/, '').split('&').forEach((seg) => {
      const m = /^(thr|scope)=(.*)$/.exec(seg); if (!m) return;
      if (m[1] === 'thr' && /^\d{1,13}$/.test(m[2]) && +m[2] > 0) out.amt = +m[2];
      if (m[1] === 'scope' && (m[2] === 'contingency' || m[2] === 'standard')) out.scope = m[2] === 'contingency' ? 'con' : 'std';
    });
    return out;
  }
  function thrHashSerialize(hash, amt, scope) {
    const keep = String(hash || '').replace(/^#/, '').split('&').filter((s) => s && !/^(thr|scope)=/.test(s));
    if (amt != null && amt > 0) { keep.push('thr=' + amt); if (scope === 'con') keep.push('scope=contingency'); }
    return keep.length ? '#' + keep.join('&') : '';
  }
  /* /selftest:thr-hash */
  function thrSyncHash(amt) {
    const next = thrHashSerialize(location.hash, amt, thrScope);
    if (next === location.hash) return;
    try { history.replaceState(history.state, '', location.pathname + location.search + next); } catch (e) {}
  }
  function fmtAmountInput(raw) {
    const digits = String(raw == null ? '' : raw).replace(/[^0-9]/g, '');
    return digits ? parseInt(digits, 10).toLocaleString() : '';
  }
  // open the cited clause in the existing reader/drawer, falling back to a search
  function thrJumpToCite(cite) {
    const q = String(cite || '').trim();
    if (!q) return;
    if (typeof window.runExampleQuery === 'function') { window.runExampleQuery(q); return; }
    if (typeof window.runSearch === 'function') {
      const input = $('#search-input'); if (input) input.value = q;
      if (typeof window.setMode === 'function') window.setMode('search');
      window.runSearch(q);
      window.scrollTo({ top: 0, behavior: (window.AV_SCROLL || 'smooth') });
    }
  }
  // Extra search terms so a plain-language word finds the right row even when it
  // isn't in the name (keyed by abbr, or by name for the abbr-less rows).
  const THR_KW = {
    'MPT': 'micropurchase micro purchase small buy convenience check card',
    'SAT': 'simplified acquisition small business set aside reserve',
    'SAP': 'commercial simplified acquisition procedures products services',
    'TINA': 'truth in negotiations certified cost or pricing data truthful sweep',
    'DBA': 'construction prevailing wage davis bacon labor site',
    'SCA': 'service contract labor standards scls services wage employees',
    'J&A': 'justification and approval sole source other than full open competition',
    'Performance & payment bonds — construction': 'surety miller act payment performance guarantee',
    'Walsh-Healey — supply contracts': 'supplies manufacturer dealer wages',
    'Trafficking compliance plan': 'human trafficking persons compliance overseas',
    'Subcontracting plan': 'small business subcontracting goals plan',
  };
  const thrSearchStr = (t) =>
    `${t.abbr} ${t.name} ${t.note || ''} ${t.cite} ${THR_KW[t.abbr] || ''} ${THR_KW[t.name] || ''}`.toLowerCase();

  function renderThrSearch(raw) {
    const out = $('#thr-calc-out'), clr = $('#thr-amount-clear'), field = $('.thr-calc-field');
    if (!out) return;
    if (clr) clr.hidden = !raw;
    if (field) field.classList.add('thr-searching');   // hide the $ affordance
    thrSyncHash(null); // term lookups aren't shareable amounts
    const q = raw.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const matches = q ? THRESHOLDS.filter((t) => { const s = thrSearchStr(t); return words.every((w) => s.includes(w)); }) : [];
    out.classList.add('on');
    if (!matches.length) {
      out.innerHTML = `<div class="thr-calc-hint">No threshold matches &ldquo;${esc(raw.trim())}&rdquo;. Try a dollar amount, or a term like <b>commercial</b>, <b>bonds</b>, <b>micro-purchase</b>, or <b>TINA</b>.</div>`;
      return;
    }
    const rows = matches.map((t) => {
      const val = thrScope === 'con' ? t.con : t.std;
      const up = thrScope === 'con' && t.conNote ? `<span class="thr-up">${esc(t.conNote)}</span>` : '';
      const nm = t.abbr ? `<span class="thr-row-abbr">${esc(t.abbr)}</span> · ${esc(t.name)}` : esc(t.name);
      return `<div class="thr-sr">
          <div class="thr-sr-main">
            <div class="thr-sr-name">${nm}</div>
            ${t.note ? `<div class="thr-sr-note">${esc(t.note)}</div>` : ''}
            <button type="button" class="thr-trig-cite" data-cite="${esc(t.cite)}">${esc(t.cite)}</button>
          </div>
          <div class="thr-sr-val">${fmtExact(val)}${up}</div>
        </div>`;
    }).join('');
    out.innerHTML = `<div class="thr-trig-head">${matches.length} threshold${matches.length !== 1 ? 's' : ''} matching &ldquo;${esc(raw.trim())}&rdquo;${thrScope === 'con' ? ' (contingency ceilings)' : ''}:</div>
      <div class="thr-sr-list">${rows}</div>
      <div class="thr-calc-foot-row"><span class="thr-calc-verify">Values are the current thresholds below — always verify against the live RFO and any class deviations before acting.</span></div>`;
  }

  function renderThrCalc() {
    const out = $('#thr-calc-out'), input = $('#thr-amount'), clr = $('#thr-amount-clear'), field = $('.thr-calc-field');
    if (!out || !input) return;
    if (field) field.classList.remove('thr-searching');
    const amt = parseAmount(input.value);
    if (clr) clr.hidden = !input.value;
    thrSyncHash(amt);
    if (amt == null) {
      out.classList.remove('on');
      out.innerHTML = `<div class="thr-calc-hint">Type a <b>dollar amount</b> to see which regime applies and which thresholds it crosses — or a <b>term</b> like &ldquo;commercial&rdquo; or &ldquo;bonds&rdquo; to look one up. Each links to its RFO citation.</div>`;
      return;
    }
    const mpt = thrFind((t) => t.abbr === 'MPT'), sat = thrFind((t) => t.abbr === 'SAT'), sapC = thrFind((t) => t.abbr === 'SAP');
    const mptV = thrScopeVal(mpt), satV = thrScopeVal(sat), sapV = thrScopeVal(sapC);
    let band;
    if (amt <= mptV) {
      band = { cls: 'mp', tag: 'Micro-purchase', cite: mpt.cite,
        desc: `At or below the Micro-Purchase Threshold (${fmtExact(mptV)}). Micro-purchase procedures generally apply (RFO 13.2) — competitive quotes are not required and purchases should be distributed equitably among qualified suppliers.` };
    } else if (amt <= satV) {
      band = { cls: 'sap', tag: 'Simplified acquisition', cite: sat.cite,
        desc: `Above the Micro-Purchase Threshold and at or below the Simplified Acquisition Threshold (${fmtExact(satV)}). Simplified Acquisition Procedures are available (RFO Part 13); acquisitions in this range are generally reserved for small business.` };
    } else {
      band = { cls: 'open', tag: 'Above the SAT', cite: sat.cite,
        desc: `Above the Simplified Acquisition Threshold (${fmtExact(satV)}). Full and open competition generally applies (RFO Part 6), using negotiated procedures (RFO Part 15) unless a documented exception applies. Commercial products and services may still use simplified procedures up to ${fmtExact(sapV)} (RFO 12.201-1).` };
    }
    const triggerDefs = [
      { row: thrFind((t) => t.abbr === 'DBA'), label: 'Construction wage rates (Davis-Bacon)', cond: 'for construction at a specific site — also caps the construction micro-purchase threshold' },
      { row: thrFind((t) => t.abbr === 'SCA'), label: 'Service Contract Labor Standards (SCA)', cond: 'for service contracts principally using service employees — also caps the services micro-purchase threshold' },
      { row: thrFind((t) => /payment bonds/i.test(t.name)), label: 'Performance & payment bonds', cond: 'for construction contracts (Bonds statute)' },
      { row: thrFind((t) => /Subcontracting/i.test(t.name)), label: 'Subcontracting plan', cond: 'for other-than-small businesses when subcontracting opportunities exist' },
      { row: thrFind((t) => t.abbr === 'J&A'), label: 'J&A — first approval tier', cond: 'only when awarding other than full and open competition' },
      { row: thrFind((t) => t.abbr === 'TINA'), label: 'Certified cost or pricing data (TINA)', cond: 'unless an exception applies — e.g., adequate price competition or commercial products/services' }
    ];
    const triggers = triggerDefs.filter((d) => d.row).map((d) => {
      const v = thrScopeVal(d.row);
      return { label: d.label, cite: d.row.cite, on: amt > v, value: v, cond: d.cond };
    });
    thrLast = { amt: amt, scope: thrScope, band: band, triggers: triggers };
    // Keyed, persistent rows: build the skeleton once, then only toggle state classes and
    // text so a threshold crossing reads as a calm 150ms color/opacity change, not a re-layout.
    out.classList.add('on');
    if (!out.querySelector('.thr-trig-list')) {
      out.innerHTML = `
      <div class="thr-band">
        <div class="thr-band-top"><span class="thr-band-amt"></span><span class="thr-band-tag"></span></div>
        <div class="thr-band-desc"></div>
        <button type="button" class="thr-band-cite"></button>
      </div>
      <div class="thr-trig-head"></div>
      <div class="thr-trig-list">${triggers.map((t) => `<div class="thr-trig">
        <span class="thr-trig-mark" aria-hidden="true"><span class="thr-m-on">●</span><span class="thr-m-off">○</span></span>
        <span class="thr-trig-body">
          <span class="thr-trig-label">${esc(t.label)} <button type="button" class="thr-trig-cite"></button></span>
          <span class="thr-trig-detail"></span>
        </span>
      </div>`).join('')}</div>
      <div class="thr-calc-foot-row">
        <span class="thr-calc-verify">A mechanical comparison to the cited thresholds below — always verify against the live RFO and any class deviations before acting.</span>
        <button type="button" class="thr-note-btn">⧉ Copy as file note</button>
      </div>`;
    }
    const bandEl = out.querySelector('.thr-band');
    bandEl.className = 'thr-band thr-band-' + band.cls;
    bandEl.querySelector('.thr-band-amt').textContent = fmtExact(amt);
    bandEl.querySelector('.thr-band-tag').textContent = band.tag;
    bandEl.querySelector('.thr-band-desc').textContent = band.desc;
    const bandCite = bandEl.querySelector('.thr-band-cite');
    bandCite.dataset.cite = band.cite; bandCite.textContent = `Read ${band.cite} →`;
    out.querySelector('.thr-trig-head').textContent = `At ${fmtExact(amt)}, these thresholds are crossed${thrScope === 'con' ? ' (contingency ceilings)' : ''}:`;
    out.querySelectorAll('.thr-trig').forEach((row, i) => {
      const t = triggers[i]; if (!t) return;
      row.classList.toggle('on', t.on); row.classList.toggle('off', !t.on);
      const cite = row.querySelector('.thr-trig-cite');
      cite.dataset.cite = t.cite; cite.textContent = t.cite;
      row.querySelector('.thr-trig-detail').textContent = `${t.on ? 'Generally required above' : 'Not required at or below'} ${fmtExact(t.value)}${t.on ? ` — ${t.cond}` : ''}.`;
    });
  }
  function buildThrNote(t) {
    if (!t) return '';
    const lines = [];
    lines.push(`Threshold check — ${fmtExact(t.amt)}${t.scope === 'con' ? ' (contingency / emergency ceilings)' : ' (standard)'}`);
    lines.push('');
    lines.push(`Regime: ${t.band.tag}. ${t.band.desc}`);
    lines.push('');
    lines.push(`Thresholds at ${fmtExact(t.amt)}:`);
    t.triggers.forEach((tr) => {
      lines.push(`  - ${tr.label} — ${tr.on ? 'generally required above' : 'not required at or below'} ${fmtExact(tr.value)} (${tr.cite})${tr.on ? ` — ${tr.cond}` : ''}.`);
    });
    lines.push('');
    lines.push('Mechanical comparison to current thresholds — verify against the live RFO and any class deviations before acting. (via AcqVault)');
    return lines.join('\n');
  }
  function copyThrNote(btn) {
    const text = buildThrNote(thrLast);
    if (!text) return;
    if (typeof window.copyTextTo === 'function') window.copyTextTo(text, btn, '⧉ Copy as file note');
    else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
  }
  function initThresholds() {
    const scope = $('#thr-scope'); if (!scope) return;
    function setThrScopeButtons(sc) {
      thrScope = sc;
      scope.querySelectorAll('button[data-scope]').forEach((x) => {
        const on = x.dataset.scope === sc; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on);
      });
    }
    // Shared link (#thr=250000&scope=contingency): restore before the first render, which re-syncs the hash.
    const shared = thrHashParse(location.hash);
    if (shared.amt) {
      if (shared.scope) setThrScopeButtons(shared.scope);
      const inp = $('#thr-amount'); if (inp) inp.value = fmtAmountInput(String(shared.amt));
      setTimeout(() => {
        const card = $('#thr-card'); if (!card) return;
        const off = typeof getStickyOffset === 'function' ? getStickyOffset() : 70;
        window.scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + window.scrollY - off - 26), behavior: 'auto' });
      }, 120);
    }
    scope.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-scope]'); if (!b) return;
      setThrScopeButtons(b.dataset.scope);
      renderThresholds(true);
      const cur = $('#thr-amount');
      if (cur && /[a-z]/i.test(cur.value)) renderThrSearch(cur.value); else renderThrCalc();
    });
    renderThresholds(false);
    const amt = $('#thr-amount'), clr = $('#thr-amount-clear'), out = $('#thr-calc-out');
    if (amt) {
      amt.addEventListener('input', () => {
        if (/[a-z]/i.test(amt.value)) {           // any letter → look up by term
          renderThrSearch(amt.value);
        } else {                                   // digits only → check an amount
          amt.value = fmtAmountInput(amt.value);
          renderThrCalc();
        }
      });
      amt.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
    }
    if (clr) clr.addEventListener('click', () => { amt.value = ''; amt.focus(); renderThrCalc(); });
    if (out) out.addEventListener('click', (e) => {
      const note = e.target.closest('.thr-note-btn'); if (note) { copyThrNote(note); return; }
      const b = e.target.closest('[data-cite]'); if (b) thrJumpToCite(b.dataset.cite);
    });
    renderThrCalc();
  }

  /* ════════════════════════════════════════════════════════════
     2) ACRONYM DECODER  (lookup + auto-tooltip)
     ════════════════════════════════════════════════════════════ */
  window.ACRONYMS = ACRONYMS; // expose for the search acronym-assist in app.js (read-only)
  const ACRO_ENTRIES = Object.keys(ACRONYMS).map((k) => ({ term: k, exp: ACRONYMS[k][0], note: ACRONYMS[k][1] || '' }))
    .sort((a, b) => a.term.localeCompare(b.term));

  function renderAcroResults(q) {
    const box = $('#acro-results'); const count = $('#acro-count'); if (!box) return;
    const qq = q.trim().toLowerCase();
    let rows = ACRO_ENTRIES;
    if (qq) {
      rows = ACRO_ENTRIES.filter((e) =>
        e.term.toLowerCase().includes(qq) || e.exp.toLowerCase().includes(qq));
      // term-prefix matches first
      rows.sort((a, b) => {
        const ap = a.term.toLowerCase().startsWith(qq) ? 0 : 1;
        const bp = b.term.toLowerCase().startsWith(qq) ? 0 : 1;
        return ap - bp || a.term.localeCompare(b.term);
      });
    }
    if (count) count.textContent = rows.length ? rows.length + (qq ? ' match' + (rows.length > 1 ? 'es' : '') : ' terms') : '';
    if (!rows.length) { box.innerHTML = `<div class="acro-empty">No acronym matches \u201C${esc(q)}\u201D</div>`; return; }
    const hl = (txt) => {
      if (!qq) return esc(txt);
      const i = txt.toLowerCase().indexOf(qq);
      if (i < 0) return esc(txt);
      return esc(txt.slice(0, i)) + '<mark>' + esc(txt.slice(i, i + qq.length)) + '</mark>' + esc(txt.slice(i + qq.length));
    };
    box.innerHTML = rows.slice(0, 60).map((e) =>
      `<div class="acro-item"><div class="acro-term">${hl(e.term)}</div><div class="acro-exp">${hl(e.exp)}${e.note ? `<small>${esc(e.note)}</small>` : ''}</div></div>`
    ).join('');
  }
  function initAcroLookup() {
    const input = $('#acro-input'); if (!input) return;
    input.addEventListener('input', () => renderAcroResults(input.value));
    renderAcroResults('');
  }

  // ----- auto-decoration in reader/drawer -----
  let acroRegex = null;
  function buildAcroRegex() {
    const terms = Object.keys(ACRONYMS)
      .filter((t) => t.length >= 3 && !NO_AUTODECORATE.has(t))
      .sort((a, b) => b.length - a.length)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&'));
    acroRegex = new RegExp('(?<![A-Za-z0-9/&])(' + terms.join('|') + ')(?![A-Za-z0-9])', 'g');
  }
  function decorate(root) {
    if (!root || !acroRegex) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || node.nodeValue.length < 3) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName;
        if (tag === 'ABBR' || tag === 'MARK' || tag === 'A' || tag === 'BUTTON' || tag === 'SCRIPT' || tag === 'STYLE') return NodeFilter.FILTER_REJECT;
        if (p.closest('abbr.acq-acro')) return NodeFilter.FILTER_REJECT;
        acroRegex.lastIndex = 0;
        return acroRegex.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    const targets = [];
    let n; while ((n = walker.nextNode())) targets.push(n);
    targets.forEach((node) => {
      acroRegex.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0, m;
      const text = node.nodeValue;
      while ((m = acroRegex.exec(text))) {
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const ab = document.createElement('abbr');
        ab.className = 'acq-acro';
        ab.dataset.acro = m[1];
        ab.textContent = m[1];
        frag.appendChild(ab);
        last = m.index + m[1].length;
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    });
  }
  function initAcroTooltips() {
    buildAcroRegex();
    let tip = $('#acro-tip');
    if (!tip) { tip = document.createElement('div'); tip.id = 'acro-tip'; document.body.appendChild(tip); }
    const show = (ab) => {
      const key = ab.dataset.acro; const d = ACRONYMS[key]; if (!d) return;
      tip.innerHTML = `<span class="at-term">${esc(key)}</span>${esc(d[0])}${d[1] ? ` \u2014 ${esc(d[1])}` : ''}`;
      const r = ab.getBoundingClientRect();
      tip.style.left = Math.max(10, Math.min(r.left, window.innerWidth - 272)) + 'px';
      tip.style.top = (r.bottom + 8) + 'px';
      tip.classList.add('show');
    };
    const hide = () => tip.classList.remove('show');
    document.addEventListener('mouseover', (e) => { const ab = e.target.closest && e.target.closest('abbr.acq-acro'); if (ab) show(ab); });
    document.addEventListener('mouseout', (e) => { if (e.target.closest && e.target.closest('abbr.acq-acro')) hide(); });
    document.addEventListener('focusin', (e) => { const ab = e.target.closest && e.target.closest('abbr.acq-acro'); if (ab) show(ab); });
    document.addEventListener('scroll', hide, true);

    // watch reader + drawer content for new text, decorate it
    let scheduled = false;
    const queue = new Set();
    const observers = new Map();
    // decorate() wraps matches in <abbr>, i.e. it mutates the very subtree we're observing,
    // which re-armed the observer and made it walk the whole reader a SECOND time for every
    // render. Detach around our own mutations and drain any records they queued.
    const flush = () => {
      scheduled = false;
      queue.forEach((el) => {
        const mo = observers.get(el);
        if (mo) mo.disconnect();
        decorate(el);
        if (mo) { mo.takeRecords(); mo.observe(el, { childList: true, subtree: true }); }
      });
      queue.clear();
    };
    ['#drawer-content', '#reader-content'].forEach((sel) => {
      const el = $(sel); if (!el) return;
      const mo = new MutationObserver(() => {
        queue.add(el);
        if (!scheduled) { scheduled = true; setTimeout(flush, 120); }
      });
      observers.set(el, mo);
      mo.observe(el, { childList: true, subtree: true });
      if (el.children.length) decorate(el);
    });
  }


  /* ════════════════════════════════════════════════════════════
     4) CONTRACT SPEND RESEARCH (SAM.gov Contract Awards / FPDS)
     ════════════════════════════════════════════════════════════ */


  // ── Contract spend research (SAM.gov Contract Awards / FPDS) ────────────────
  // A DoDAAC + one or more fiscal years → the award records, previewed and
  // exportable to CSV (opens in Excel). One /api/market-research?mode=award-rows
  // call per FY (each edge-cached, so multi-year combos reuse cached single years);
  // rows are concatenated and the table/CSV are built client-side.
  const OSR_COLS = [
    ['office', 'Office'], ['officeName', 'Office Name'], ['fiscalYear', 'FY'],
    ['piid', 'Contract (PIID)'], ['mod', 'Mod'], ['awardOrIdv', 'Award/IDV'], ['awardType', 'Award Type'],
    ['category', 'Work Type'], ['pscCode', 'PSC'], ['pscName', 'PSC Name'],
    ['naicsCode', 'NAICS'], ['naicsName', 'NAICS Name'], ['description', 'Description'],
    ['vendor', 'Vendor'], ['vendorUEI', 'Vendor UEI'], ['smallBusiness', 'Small Business'],
    ['obligated', 'Obligated (Action)'], ['awardAmount', 'Value Change (This Action)'], ['ceiling', 'Options Value Change (This Action)'], ['pricingType', 'Pricing Type'],
    ['contractStatus', 'Contract Status'], ['totalObligated', 'Obligated to Date (Contract; not outlays)'], ['currentValue', 'Current Value (Base + Exercised)'], ['faceValue', 'Face Value (Potential: Base + All Options)'],
    ['popStart', 'PoP Start'], ['popEnd', 'PoP End (Current)'], ['popUltimate', 'PoP End (All Options)'], ['lastDateToOrder', 'Last Date to Order (Vehicle)'], ['parentIdv', 'Parent Vehicle (IDV)'],
    ['fundingSubtier', 'Funding Agency (FPDS)'], ['fundingOffice', 'Funding Office (FPDS)'],
    ['fundSource', 'Funding Source'], ['appropriation', 'Account(s) on Contract (USAspending)'], ['colorOfMoney', 'Color of Money'], ['objectClass', 'Object Class'],
    ['setAside', 'Set-Aside'], ['extentCompeted', 'Extent Competed'],
    ['popState', 'PoP State'], ['dateSigned', 'Date Signed']
  ];
  const OSR_NUM = { obligated: 1, awardAmount: 1, ceiling: 1, totalObligated: 1, currentValue: 1, faceValue: 1 };
  // Column groups drive the picker's layout only — OSR_COLS stays the single source
  // of column order for the table, the CSV and the workbook.
  const OSR_GROUPS = [
    ['Identity', ['office', 'officeName', 'fiscalYear', 'piid', 'mod', 'dateSigned']],
    ['Money (this action)', ['obligated', 'awardAmount', 'ceiling', 'pricingType']],
    ['Contract value & status', ['contractStatus', 'totalObligated', 'currentValue', 'faceValue', 'popStart', 'popEnd', 'popUltimate', 'lastDateToOrder', 'parentIdv']],
    ['What was bought', ['category', 'pscCode', 'pscName', 'naicsCode', 'naicsName', 'description']],
    ['Who got it', ['vendor', 'vendorUEI', 'smallBusiness', 'popState']],
    ['How it was bought', ['awardOrIdv', 'awardType', 'setAside', 'extentCompeted']],
    ['Who paid (FPDS)', ['fundingSubtier', 'fundingOffice']],
    ['Funding (USAspending)', ['fundSource', 'appropriation', 'colorOfMoney', 'objectClass']]
  ];
  const OSR_COLS_KEY = 'acqvault-osr-cols-v2';   // v2: contract value & status columns join the defaults once
  // Every report is one office, so Office and Office Name hold the same value on every
  // row — they are in the heading and the filename already. Off by default, one click
  // to add back for anyone stacking several offices into one sheet.
  // The funding columns cost one USAspending lookup per contract, so they are opt-in.
  const OSR_COLS_OFF = { office: 1, officeName: 1, popStart: 1, popUltimate: 1, lastDateToOrder: 1, parentIdv: 1, awardAmount: 1, ceiling: 1, fundSource: 1, appropriation: 1, colorOfMoney: 1, objectClass: 1 };
  function osrDefaultCols() {
    const d = {}; OSR_COLS.forEach((c) => { if (!OSR_COLS_OFF[c[0]]) d[c[0]] = 1; });
    return d;
  }
  let osrOn = (function () {
    try {
      const saved = JSON.parse(localStorage.getItem(OSR_COLS_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        const out = {};
        OSR_COLS.forEach((c) => { if (saved[c[0]]) out[c[0]] = 1; });
        if (Object.keys(out).length) return out;   // never restore an empty report
      }
    } catch (e) { /* private mode */ }
    return osrDefaultCols();
  })();
  function osrSaveCols() { try { localStorage.setItem(OSR_COLS_KEY, JSON.stringify(osrOn)); } catch (e) { /* private mode */ } }
  // With more than one office in the report, Office stops being the redundant column
  // it is for a single-office pull. Forced on for the duration, never written to the
  // saved preference, so dropping back to one office restores the user's own layout.
  function osrPickedCols() { return OSR_COLS.filter((c) => osrOn[c[0]] || (osrMulti && c[0] === 'office')); }
  function osrColsPanelHtml() {
    return '<div class="osr-cols-panel" id="osr-cols-panel" role="group" aria-label="What this report includes" hidden>'
      + '<div class="osr-cols-head"><span>What this report includes</span>'
        + '<span class="osr-cols-acts"><button type="button" class="osr-cols-act" data-cols="all">All</button>'
        + '<button type="button" class="osr-cols-act" data-cols="default">Reset</button>'
        + '<button type="button" class="osr-cols-act" data-cols="none">None</button></span></div>'
      + '<div class="osr-cols-grid">'
      + OSR_GROUPS.map((g) => '<div class="osr-cols-group"><div class="osr-cols-gname">' + esc(g[0]) + '</div>'
          + g[1].map((k) => {
              const c = OSR_COLS.find((x) => x[0] === k); if (!c) return '';
              return '<label class="osr-cols-opt' + (osrOn[k] ? ' on' : '') + '"><input type="checkbox" value="' + k + '"' + (osrOn[k] ? ' checked' : '') + '>' + esc(c[1]) + '</label>';
            }).join('')
          + '</div>').join('')
      + '</div>'
      + '<div class="osr-cols-foot" id="osr-cols-foot">Applies to the table on this page, the CSV and the JSON. The Excel Data tab always carries every field.</div>'
      + '</div>';
  }

  // ── contracting-office picker ───────────────────────────────────────────
  // A DoDAAC is six characters nobody remembers, so the field takes a name too and
  // opening it with an empty box lists every office. The list is a shipped static
  // asset, not a lookup call: it changes about twice a year, it has to work on a
  // network that blocks everything external, and filtering 1,485 rows locally is
  // instant. Regenerate with scripts/fetch_offices.py.
  // ponytail: static file + substring match. If it ever needs to be live, USASpending's
  // /api/v2/autocomplete/awarding_agency_office/ is the endpoint (proxied, never direct).
  const OSR_SUG_MAX = 50;
  let osrOffices = null, osrOfficeReq = null, osrOfficeErr = false;
  function osrLoadOffices() {
    if (osrOffices) return Promise.resolve(osrOffices);
    if (!osrOfficeReq) {
      osrOfficeReq = fetch('/assets/offices.json?v=1', { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d || !d.groups) { osrOfficeErr = true; return null; }
          const flat = [];
          d.groups.forEach((g) => g.o.forEach((o) => flat.push([o[0], o[1], g.a])));
          d.flat = flat; osrOffices = d; return d;
        })
        .catch(() => { osrOfficeErr = true; return null; });
    }
    return osrOfficeReq;
  }
  function osrMatch(q) {
    const rows = (osrOffices && osrOffices.flat) || [];
    let s = String(q || '').trim().toLowerCase();
    if (!s) return rows.slice(0, OSR_SUG_MAX);
    // "96CONS" is how people type "96 CONS". Without this it matched nothing, looked
    // like an unknown six-character DoDAAC, and got sent to SAM as one.
    const squash = (t) => t.replace(/[^a-z0-9]/g, '');
    const sq = squash(s);
    // Code-prefix hits first — someone typing "FA85" wants FA8501, not a squadron
    // whose name happens to contain it.
    const pre = [], rest = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r[0].toLowerCase().indexOf(s) === 0) pre.push(r);
      else if (r[1].toLowerCase().indexOf(s) >= 0 || r[0].toLowerCase().indexOf(s) >= 0) rest.push(r);
      else if (sq.length > 3 && squash(r[1].toLowerCase()).indexOf(sq) >= 0) rest.push(r);
      if (pre.length + rest.length >= 400) break;
    }
    return pre.concat(rest).slice(0, OSR_SUG_MAX);
  }
  let osrSug = [], osrSugAt = -1, osrSugOpen = false, osrSugTimer = null;
  // Selected offices, in pick order: [{code, name}]. One office is the common case
  // and behaves exactly as it always did; the cap is about upstream cost, not taste.
  // Each (office, period) is its own request against a shared 20/min bucket that the
  // site's other searches also draw on, so 4 offices x 6 years would lock the visitor
  // out of Market Research. OSR_MAX_SLOTS leaves headroom for that.
  const OSR_MAX_OFFICES = 4, OSR_MAX_SLOTS = 12;
  let osrPicked = [];
  function osrPickedCodes() { return osrPicked.map((o) => o.code); }
  function osrOfficeName(code) {
    const hit = ((osrOffices && osrOffices.flat) || []).find((r) => r[0] === code);
    return hit ? hit[1] : '';
  }
  function osrRenderTokens() {
    const host = $('#osr-tokens'); if (!host) return;
    host.innerHTML = osrPicked.map((o, i) =>
      '<span class="osr-token" role="listitem"' + (o.missing ? ' data-missing="1"' : '') + '><b>' + esc(o.code) + '</b>'
      + (o.name ? '<span>' + esc(o.name) + '</span>' : '')
      + '<button type="button" class="osr-token-x" data-i="' + i + '" aria-label="Remove ' + esc(o.code) + (o.name ? ' ' + esc(o.name) : '') + '">&times;</button></span>').join('');
    host.hidden = !osrPicked.length;
    const hint = $('#osr-tokens-hint');
    if (hint) {
      hint.hidden = osrPicked.length < 2;
      hint.textContent = osrPicked.length >= OSR_MAX_OFFICES
        ? (OSR_MAX_OFFICES + ' of ' + OSR_MAX_OFFICES + ' offices \u2014 remove one to add another')
        : (osrPicked.length + ' offices \u2014 add up to ' + OSR_MAX_OFFICES);
    }
  }
  function osrAddOffice(code) {
    code = String(code || '').toUpperCase();
    if (!code) return false;
    if (osrPickedCodes().indexOf(code) >= 0) return true;      // already picked, no-op
    if (osrPicked.length >= OSR_MAX_OFFICES) return false;
    osrPicked.push({ code: code, name: osrOfficeName(code) });
    osrRenderTokens();
    return true;
  }
  function osrRemoveOffice(i) { osrPicked.splice(i, 1); osrRenderTokens(); }

  function osrSugEls() { return { box: $('#osr-suggest'), inp: $('#osr-office'), btn: $('#osr-browse') }; }
  function osrSugClose() {
    // Kill any pending render first. Without this a debounce armed just before the
    // user pressed Enter fired ~90ms later, re-opened the panel over the results AND
    // reset osrSugAt \u2014 so a highlighted office resolved to whatever raw text was in
    // the box. Every commit path routes through here.
    clearTimeout(osrSugTimer); osrSugTimer = null;
    const e = osrSugEls(); if (!e.box) return;
    osrSugOpen = false; osrSugAt = -1; e.box.hidden = true;
    if (e.inp) { e.inp.setAttribute('aria-expanded', 'false'); e.inp.removeAttribute('aria-activedescendant'); }
    if (e.btn) e.btn.setAttribute('aria-expanded', 'false');
  }
  function osrSugActive(i) {
    const e = osrSugEls(); if (!e.box) return;
    const items = e.box.querySelectorAll('.ss-item');
    if (!items.length) return;
    osrSugAt = Math.max(0, Math.min(i, items.length - 1));
    items.forEach((el, n) => {
      const on = n === osrSugAt;
      el.classList.toggle('active', on);
      el.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) { e.inp.setAttribute('aria-activedescendant', el.id); el.scrollIntoView({ block: 'nearest' }); }
    });
  }
  function osrSugRender(q) {
    const e = osrSugEls(); if (!e.box) return;
    // the option this pointed at is about to stop existing
    if (e.inp) e.inp.removeAttribute('aria-activedescendant');
    if (osrOfficeErr) {
      e.box.innerHTML = '<div class="ss-empty">The office directory didn\u2019t load — type the six-character code instead.</div>';
      e.box.hidden = false; osrSugOpen = true; osrSug = []; osrSugAt = -1;
      if (e.inp) e.inp.setAttribute('aria-expanded', 'true');
      return;
    }
    osrSug = osrMatch(q); osrSugAt = -1;
    const total = (osrOffices && osrOffices.count) || 0;
    if (!osrSug.length) {
      e.box.innerHTML = '<div class="ss-empty">No office matches “' + esc(q) + '”. Any six-character code still works — type it and build.</div>';
    } else {
      e.box.innerHTML = osrSug.map((r, i) =>
        '<div class="ss-item" id="osr-opt-' + i + '" role="option" aria-selected="false" data-code="' + esc(r[0]) + '">'
        + '<span class="osr-opt-code">' + esc(r[0]) + '</span>'
        + '<span class="ss-main"><span class="ss-title">' + esc(r[1]) + '</span>'
        + '<span class="ss-sub">' + esc(r[2]) + '</span></span></div>').join('')
        + '<div class="ss-foot" aria-hidden="true"><span>' + (q ? osrSug.length + ' of ' + total : total + ' contracting offices') + '</span>'
        + '<span><kbd>\u2191</kbd><kbd>\u2193</kbd> move <kbd>\u21b5</kbd> pick <kbd>esc</kbd> close</span></div>';
    }
    e.box.hidden = false; osrSugOpen = true;
    if (e.inp) e.inp.setAttribute('aria-expanded', 'true');
    if (e.btn) e.btn.setAttribute('aria-expanded', 'true');
  }
  function osrSugOpenList(q) { osrLoadOffices().then(() => osrSugRender(q == null ? ($('#osr-office') || {}).value : q)); }
  function osrSugPick(code) {
    const inp = $('#osr-office'); if (!inp) return;
    osrSugClose();
    if (!osrAddOffice(code)) {
      inp.value = '';
      const hint = $('#osr-tokens-hint');
      if (hint) { hint.hidden = false; hint.textContent = 'That is ' + OSR_MAX_OFFICES + ' offices \u2014 remove one to add another.'; }
      return;
    }
    inp.value = '';               // the token carries it now, so the box is free again
    osrBuild();
  }
  // Resolve whatever is in the box to a real office code: a six-character code as
  // typed, otherwise the one office that matches the text. Anything else is a
  // question we refuse to answer by guessing.
  function osrResolve(raw) {
    const t = String(raw || '').trim();
    if (!t) return '';
    const code = t.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const m = osrMatch(t);
    // An exact code always wins, then a single match, then a single exact-code match.
    if (m.some((r) => r[0] === code)) return code;
    if (m.length === 1) return m[0][0];
    const exact = m.filter((r) => r[0].toLowerCase() === t.toLowerCase());
    if (exact.length === 1) return exact[0][0];
    // Only fall back to raw six characters when the directory knows nothing about the
    // text \u2014 otherwise a NAME that happens to be six letters ('NAVAIR', 'AFLCMC') was
    // being sent to SAM as a DoDAAC and came back as a bogus empty result.
    if (/^[A-Z0-9]{6}$/.test(code) && !/\s/.test(t) && !m.length) return code;
    return '';
  }

  function osrCurFy() { const n = new Date(); return n.getUTCFullYear() + (n.getUTCMonth() >= 9 ? 1 : 0); } // FY starts 1 Oct
  function osrFyChoices() {
    const cur = osrCurFy(), out = [];
    for (let y = cur; y >= cur - 5; y--) out.push(y); // current + 5 prior
    return out;
  }
  let osrFysBeforeCustom = [];
  function osrDefaultFys() {
    const cur = osrCurFy(), out = [];
    for (let y = cur - 3; y < cur; y++) out.push(String(y));
    return out;
  }
  function osrRenderFyPicker() {
    const host = $('#osr-fy'); if (!host) return;
    const cur = osrCurFy();
    host.innerHTML = osrFyChoices().map((y) => {
      const on = y >= cur - 3 && y < cur; // default: the 3 most recent COMPLETE FYs
      return '<label class="osr-fy-opt' + (on ? ' on' : '') + '"><input type="checkbox" value="' + y + '"' + (on ? ' checked' : '') + '>FY ' + y + (y === cur ? ' (partial)' : '') + '</label>';
    }).join('')
    // A custom window is one more period choice, not a second mode with a toggle.
    + '<label class="osr-fy-opt osr-fy-custom"><input type="checkbox" id="osr-custom">Custom dates</label>';
    host.addEventListener('change', (e) => {
      const l = e.target.closest('.osr-fy-opt'); if (l) l.classList.toggle('on', e.target.checked);
      const custom = $('#osr-custom'), range = $('#osr-range');
      if (e.target.id === 'osr-custom') {
        if (e.target.checked) {   // the two are alternatives; picking one clears the other
          osrFysBeforeCustom = osrSelectedFys();
          host.querySelectorAll('input[type=checkbox]:not(#osr-custom)').forEach((c) => {
            c.checked = false; const lb = c.closest('.osr-fy-opt'); if (lb) lb.classList.remove('on');
          });
          osrRangeDefaults();
        } else if (!osrSelectedFys().length) {
          // Put back the years that were on before the custom window took them, not the
          // defaults — backing out of a custom window must not quietly change which
          // years you asked for.
          const back = osrFysBeforeCustom.length ? osrFysBeforeCustom : osrDefaultFys();
          host.querySelectorAll('input[type=checkbox]:not(#osr-custom)').forEach((c) => {
            const on = back.indexOf(c.value) >= 0;
            c.checked = on; const lb = c.closest('.osr-fy-opt'); if (lb) lb.classList.toggle('on', on);
          });
        }
      } else if (e.target.checked && custom && custom.checked) {
        custom.checked = false; const lb = custom.closest('.osr-fy-opt'); if (lb) lb.classList.remove('on');
      }
      if (range) range.hidden = !(custom && custom.checked);
    });
  }
  // Seed the empty date fields with the last complete fiscal year so the first
  // build after ticking "Custom dates" returns something rather than an error.
  function osrRangeDefaults() {
    const f = $('#osr-from'), t = $('#osr-to'); if (!f || !t) return;
    const cur = osrCurFy();
    if (!f.value) f.value = (cur - 2) + '-10-01';
    if (!t.value) t.value = (cur - 1) + '-09-30';
  }
  function osrCustomRange() {
    const c = $('#osr-custom'), f = $('#osr-from'), t = $('#osr-to');
    if (!c || !c.checked || !f || !t || !f.value || !t.value) return null;
    return f.value <= t.value ? { from: f.value, to: t.value } : { from: t.value, to: f.value };
  }
  function osrSelectedFys() { return [...document.querySelectorAll('#osr-fy input[type=checkbox]:checked')].filter((c) => c.id !== 'osr-custom').map((c) => c.value).sort(); }
  // `s` is a response-schema version — bump it when caRow's columns change so the
  // CDN serves fresh rows instead of a cached shape missing the new fields.
  async function osrFetch(qs, retry) {
    const r = await fetch('/api/market-research?mode=award-rows&s=3&' + qs + (retry ? '&r=1' : ''), { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  // The current portfolio: every contract SAM.gov shows running on or after `asof`, signed
  // in any year (api/market-research.js activeContractRows).
  function osrFetchActive(office, asof, retry) { return osrFetch('office=' + encodeURIComponent(office) + '&active=1&asof=' + asof, retry); }
  function osrFetchFy(office, fy, retry) { return osrFetch('office=' + encodeURIComponent(office) + '&fy=' + fy, retry); }
  // A date window is filtered by SAM, not here: an office like N00019 truncates at the
  // page cap and the rows it returns are in no order, so slicing a truncated year on
  // this side would hand back a fraction of the window that looks like all of it.
  function osrFetchRange(office, r, retry) { return osrFetch('office=' + encodeURIComponent(office) + '&from=' + r.from + '&to=' + r.to, retry); }
  function osrCsvCell(v) {
    const s = String(v == null ? '' : v);
    if (/^\d+E\d+$/i.test(s)) return '"=""' + s + '"""';   // Excel reads 7E20 (a PSC) as 7E+20; ="7E20" keeps it text
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function osrBuildCsv(rows) {
    const cols = osrPickedCols();
    const head = cols.map((c) => osrCsvCell(c[1])).join(',');
    const body = rows.map((r) => cols.map((c) => osrCsvCell(r[c[0]])).join(',')).join('\r\n');
    return head + '\r\n' + body;
  }
  function osrDownload(data, filename, mime) {
    try {
      const blob = new Blob([data], { type: mime || 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
      return true;
    } catch (e) { return false; }
  }
  function osrCatMix(rows) {
    const c = { Service: 0, Product: 0, 'R&D': 0 };
    rows.forEach((r) => { if (c[r.category] != null) c[r.category] += r.obligated; });
    const tot = c.Service + c.Product + c['R&D'] || 1;
    return ['Service', 'Product', 'R&D'].filter((k) => c[k] > 0).map((k) => k + ' ' + Math.round((c[k] / tot) * 100) + '%').join(' · ');
  }
  // ── on-page dashboard: obligations by FY, by work type, by vendor ───────────
  function osrSumBy(rows, keyFn) {
    const m = {};
    rows.forEach((r) => { const k = keyFn(r) || '—'; m[k] = (m[k] || 0) + r.obligated; });
    return Object.keys(m).map((k) => ({ label: k, value: m[k] })).sort((a, b) => b.value - a.value);
  }
  // `total` (optional) adds each bar's share of it beside the dollars.
  function osrBarsHtml(items, max, total) {
    return items.map((it) => '<div class="dash-bar osr-bar">'
      + '<div class="dash-bar-top"><div class="dash-bar-name">' + esc(it.label) + '</div><div class="dash-bar-val">' + osrNeg(it.value, fmtUSD)
        + (total > 0 && it.value > 0 ? ' <span class="osr-bar-share">· ' + osrPct(it.value, total) + '</span>' : '') + '</div></div>'
      + '<div class="dash-bar-track" aria-hidden="true"><div class="dash-bar-fill" data-pct="' + (it.value > 0 ? Math.max(1, (it.value / (max || 1)) * 100) : 0).toFixed(1) + '"></div></div></div>').join('');
  }
  function osrPaint(host) {
    if (!host) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fills = host.querySelectorAll('.dash-bar-fill[data-pct]');
    void host.offsetWidth; // commit width:0 so the fill transition plays (rAF-independent)
    fills.forEach((f, i) => { if (!reduce) f.style.transitionDelay = (i * 45) + 'ms'; f.style.width = f.getAttribute('data-pct') + '%'; });
  }
  // Merge FPDS vendor-name variants for the chart only ("SEMPER TEK INC" ==
  // "SEMPER TEK, INC."); the CSV keeps every name verbatim from the source.
  function osrVendorClean(v) {
    const s = String(v || '').replace(/[.,]/g, ' ')
      .replace(/\b(INC|INCORPORATED|LLC|CORP|CORPORATION|COMPANY|LTD|PLLC|JV)\b/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    return s || String(v || '').trim() || '—';
  }
  function osrDashHtml(rows, fys, byOffice) {
    // Three panels, always. With several offices the by-office split replaces the FY
    // one — summing the very things the user asked to see apart is the least useful
    // panel of the three, and the FY breakdown survives in the column and the workbook.
    const byFy = byOffice && byOffice.length
      ? byOffice
      : fys.map((fy) => ({ label: 'FY ' + fy, value: rows.filter((r) => String(r.fiscalYear) === String(fy)).reduce((s, r) => s + r.obligated, 0) }));
    const byCat = osrSumBy(rows, (r) => r.category);
    const byVen = osrSumBy(rows, (r) => osrVendorClean(r.vendor)).slice(0, 6);
    const mx = (a) => Math.max.apply(null, a.map((x) => x.value).concat([1]));
    const tot = rows.reduce((s, r) => s + Math.max(0, r.obligated), 0);
    // One bar is no comparison: a single-FY pull drops that panel and the other two widen.
    return osrKpiHtml(rows) + '<div class="osr-dash">'
      + (byFy.length > 1 ? '<div class="dash-panel"><div class="dash-panel-title">' + (byOffice && byOffice.length ? 'Obligations by contracting office' : 'Obligations by fiscal year') + '</div><div class="osr-chart" id="osr-c-fy">' + osrBarsHtml(byFy, mx(byFy), tot) + '</div></div>' : '')
      + '<div class="dash-panel"><div class="dash-panel-title">Work type</div><div class="osr-chart" id="osr-c-cat">' + osrBarsHtml(byCat, mx(byCat), tot) + '</div></div>'
      + '<div class="dash-panel"><div class="dash-panel-title">Top vendors</div><div class="osr-chart" id="osr-c-ven">' + osrBarsHtml(byVen, mx(byVen), tot) + '</div></div>'
      + '</div><div id="osr-fundpanel"></div>';
  }
  // ── headline tiles: shares are of DOLLARS, the way spend reviews read them ──
  function osrPct(part, whole) { return whole > 0 ? Math.round((part / whole) * 100) + '%' : '\u2014'; }
  function osrKpis(rows) {
    const isV = (r) => /idv/i.test(String(r.awardOrIdv || ''));
    const keyOf = osrKeyer(rows);
    const contracts = new Set(rows.filter((r) => !isV(r)).map(keyOf)).size, vehicles = new Set(rows.filter(isV).map(keyOf)).size;
    const vendors = new Set(rows.map((r) => osrVendorClean(r.vendor))).size;
    const pos = (r) => Math.max(0, Number(r.obligated) || 0);   // de-obligations would skew a share
    const all = rows.reduce((a, r) => a + pos(r), 0);
    const sb = rows.filter((r) => /^y/i.test(String(r.smallBusiness || ''))).reduce((a, r) => a + pos(r), 0);
    const labeled = rows.filter((r) => String(r.extentCompeted || '').trim());
    const lab$ = labeled.reduce((a, r) => a + pos(r), 0);
    const comp$ = labeled.filter((r) => !/NOT COMPETED|NOT AVAILABLE|NON-COMPETITIVE/i.test(r.extentCompeted)).reduce((a, r) => a + pos(r), 0);
    const frac = (p, w) => (w > 0 ? Math.round((p / w) * 1000) / 1000 : null);
    return { contracts, vehicles, actions: rows.length, vendors, small: osrPct(sb, all), competed: osrPct(comp$, lab$), smallShare: frac(sb, all), competedShare: frac(comp$, lab$) };
  }
  function osrKpiHtml(rows) {
    const k = osrKpis(rows), p = osrPortfolio(rows);
    const money = (v) => (v == null ? '\u2014' : osrNeg(v, fmtUSD));
    const tile = (label, num, foot) => '<div class="dash-stat"><div class="dash-stat-label">' + label + '</div><div class="dash-stat-num">' + num + '</div><div class="dash-stat-foot">' + foot + '</div></div>';
    const period = rows.reduce((a, r) => a + (Number(r.obligated) || 0), 0);
    // On screen only: the footnoted header; the downloads keep their own labels.
    const H = ['Contracts', 'Obligated, period', 'Obligated to date\u00b9', 'Current value', 'Face value', 'Remaining options', 'Unfunded balance'];
    const td = (i, v) => '<td class="osr-num" data-label="' + H[i] + '">' + v + '</td>';
    const row = (name, b, activeCols) => '<tr><th scope="row">' + name + '</th>' + td(0, b.n.toLocaleString()) + td(1, money(b.period)) + td(2, money(b.toDate)) + td(3, money(b.current)) + td(4, money(b.face))
      + td(5, activeCols ? money(b.remaining) : '\u2014') + td(6, activeCols ? money(b.unfunded) : '\u2014') + '</tr>';
    const defs = osrStatusDefs(rows, true);
    return '<div class="osr-kpis">'
      + tile('Contracts &amp; orders', p.all.n.toLocaleString(), rows.length.toLocaleString() + ' award actions \u00b7 ' + k.vendors.toLocaleString() + ' vendors')
      + tile('Obligated', money(period), 'FPDS actions in the selected period')
      + tile('Current value', money(p.all.current), 'whole contracts, base + exercised options')
      + tile('Face value', money(p.all.face), 'potential: base + all options' + (p.all.reported < p.all.n ? ' \u00b7 reported for ' + p.all.reported + ' of ' + p.all.n : '') + (p.vehicles.n ? ' \u00b7 vehicles not included' : ''))
      + (osrAsOf
        ? tile('Active today', p.active.n.toLocaleString(), 'current portfolio \u00b7 ' + (p.active.outside ? p.active.outside + ' with no action in the period \u00b7 ' : '') + money(p.active.unfunded) + ' unfunded \u00b7 ' + p.active.soon + ' ending within 6 months')
        : tile('Active', p.active.n.toLocaleString(), 'of ' + p.all.n.toLocaleString() + ' \u00b7 ' + money(p.active.unfunded) + ' unfunded \u00b7 ' + p.active.soon + ' ending within 6 months'))
      + tile('Ended', p.ended.n.toLocaleString(), 'period of performance passed' + (p.ended.lapsed ? ' \u00b7 ' + p.ended.lapsed + ' with options unexercised' : '') + (p.unknown.n ? ' \u00b7 ' + p.unknown.n + ' with no end date' : ''))
      + tile('Small business', osrPct(k.smallShare == null ? 0 : k.smallShare, k.smallShare == null ? 0 : 1), 'of obligated dollars (positive only)')
      + tile('Competed', osrPct(k.competedShare == null ? 0 : k.competedShare, k.competedShare == null ? 0 : 1), 'of dollars with a competition label (positive only)')
      + '</div>'
      + '<div class="dash-panel osr-portfolio"><div class="dash-panel-title">Portfolio by status</div>'
      + '<div class="osr-tablewrap osr-pf-wrap"><table class="osr-table osr-pf"><thead><tr><th scope="col">Status</th>' + H.map((h) => '<th scope="col" class="osr-num">' + h + '</th>').join('') + '</tr></thead><tbody>'
      + row(osrAsOf ? 'Active today <span class="osr-pf-sub">current portfolio, any year signed</span>' : 'Active', p.active, true) + row('Ended <span class="osr-pf-sub">selected period</span>', p.ended)
      + (p.unknown.n ? row('No end date reported', p.unknown) : '') + row('<b>All contracts &amp; orders</b> <span class="osr-pf-sub">selected period</span>', p.all, true)
      + '</tbody></table></div>'
      + '<div class="osr-pf-note"><p class="osr-pf-fn">\u00b9 Not outlays.</p>'
        // Phones get the definitions folded; wider screens open them (summary hidden in CSS).
        + '<details class="osr-defs"' + (window.matchMedia && window.matchMedia('(max-width: 620px)').matches ? '' : ' open') + '><summary>Definitions</summary><dl>'
        + defs.map((d) => '<dt>' + esc(d[0]) + '</dt><dd>' + esc(d[1]) + '</dd>').join('') + '</dl></details>'
      + '</div></div>'
      + (osrMulti ? osrOfficeTableHtml(rows) : '');
  }
  function osrOfficeTableHtml(rows) {
    const R = osrOfficeRollup(rows), money = (v) => (v == null ? '\u2014' : osrNeg(v, fmtUSD)), pct = (v) => (v == null ? '\u2014' : Math.round(v * 100) + '%');
    const cols = [['contracts', 'Contracts'], ['obligated', 'Obligated'], ['services', 'Services'], ['products', 'Products'], ['rnd', 'R&amp;D'], ['current', 'Current value'], ['face', 'Face value'],
      ['active', 'Active'], ['activeFace', 'Active face'], ['unfunded', 'Unfunded'], ['ended', 'Ended'], ['small', 'Small bus.'], ['competed', 'Competed']];
    const cellOf = (r, k) => /^(contracts|active|ended)$/.test(k) ? (r[k] || 0).toLocaleString() : /^(small|competed)$/.test(k) ? pct(r[k]) : money(r[k]);
    return '<div class="dash-panel osr-portfolio"><div class="dash-panel-title">Portfolio by office \u00b7 total counts each contract once</div>'
      + '<div class="osr-tablewrap osr-pf-wrap"><table class="osr-table osr-pf osr-pf-office"><thead><tr><th scope="col">Office</th>'
      + cols.map((c) => '<th scope="col" class="osr-num">' + c[1] + '</th>').join('') + '</tr></thead><tbody>'
      + R.map((r) => '<tr' + (r._total ? ' class="osr-pf-total"' : '') + '><th scope="row">' + (r._total ? '<b>All selected offices</b>' : esc(r.office) + (r.officeName ? ' <span class="osr-pf-sub">' + esc(r.officeName) + '</span>' : '')) + '</th>'
        + cols.map((c) => '<td class="osr-num" data-label="' + c[1] + '">' + cellOf(r, c[0]) + '</td>').join('') + '</tr>').join('')
      + '</tbody></table></div></div>';
  }
  // ── funding panel: fills in once the USAspending lookups finish ──────────
  function osrFundStats(rows) {
    const cs = osrContracts(rows);
    const rep = cs.filter((c) => c.appropriation && !/^(Not reported|Contract number not unique|Lookup failed)/.test(c.appropriation));
    const tot = cs.reduce((a, c) => a + Math.max(0, c.obligated), 0);
    const rep$ = rep.reduce((a, c) => a + Math.max(0, c.obligated), 0);
    return { contracts: cs.length, reported: rep.length, pct: osrPct(rep$, tot),
      line: 'Funding reported for ' + rep.length.toLocaleString() + ' of ' + cs.length.toLocaleString() + ' contracts (' + osrPct(rep$, tot) + ' of dollars)'
        + ((function (n) { return n ? '; ' + n.toLocaleString() + ' could not be looked up (USAspending did not answer)' : ''; })(cs.filter((c) => c.appropriation === 'Lookup failed').length)) };
  }
  function osrRenderFundPanel() {
    const host = $('#osr-fundpanel'); if (!host) return;
    if (!osrRows.length) { host.innerHTML = ''; return; }
    if (!osrFundOn()) {
      host.innerHTML = '<div class="osr-fundcta"><div><b>Color of money</b> \u2014 see which appropriations (057 Air Force, 097 Defense-Wide, O&amp;M, RDT&amp;E\u2026) paid for these contracts.</div>'
        + '<button type="button" class="osr-copy" id="osr-fund-on">Add funding fields</button></div>';
      const b = $('#osr-fund-on'); if (b) b.addEventListener('click', () => {
        OSR_FUND_COLS.forEach((k) => { osrOn[k] = 1; });
        document.querySelectorAll('#osr-cols-panel input[type=checkbox]').forEach((cb) => { if (osrOn[cb.value]) { cb.checked = true; const lb = cb.closest('.osr-cols-opt'); if (lb) lb.classList.add('on'); } });
        osrSaveCols(); osrSyncCols(); osrRenderTable(); osrEnsureFunding(); osrRenderFundPanel();
        osrSay('Adding funding fields from USAspending.');
        const pg = $('#osr-fundprog'); if (pg) { pg.tabIndex = -1; pg.focus(); }
      });
      return;
    }
    if (osrFundProg) { host.innerHTML = '<div class="osr-fundcta"><div id="osr-fundprog">' + esc(osrFundNoteText()) + '</div></div>'; return; }
    const st = osrFundStats(osrRows);
    // Top six plus one remainder bar, so the bars always add to the FPDS total.
    const top = (a) => a.length <= 7 ? a : a.slice(0, 6).concat([{ label: 'All other (' + (a.length - 6) + ' groups, incl. de-obligations)', value: a.slice(6).reduce((x, y) => x + y.value, 0) }]);
    const bySrc = top(osrSumBy(osrRows, (r) => r.fundSource));
    const byCol = top(osrSumBy(osrRows, (r) => r.colorOfMoney));
    const mx = (a) => Math.max.apply(null, a.map((x) => x.value).concat([1]));
    host.innerHTML = '<div class="osr-dash osr-dash-fund">'
      + '<div class="dash-panel"><div class="dash-panel-title">Funding source (Treasury account where reported, otherwise FPDS funding agency)</div><div class="osr-chart" id="osr-c-src">' + osrBarsHtml(bySrc, mx(bySrc)) + '</div></div>'
      + '<div class="dash-panel"><div class="dash-panel-title">Color of money</div><div class="osr-chart" id="osr-c-col">' + osrBarsHtml(byCol, mx(byCol)) + '</div></div>'
      + '<div class="dash-panel osr-cov"><div class="dash-panel-title">Coverage</div><div class="dash-stat-num">' + esc(st.pct) + '</div>'
        + '<div class="dash-stat-foot">' + esc(st.line) + '. A contract counts as reported if USAspending shows any account for it, at its full FPDS dollars. Dollars are FPDS action obligations; each contract\u2019s dollars sit under the account(s) USAspending reports for it. USAspending often covers only part of a contract, so the split is a label, not an exact breakdown. \u201cNot reported\u201d is common for DoD and is not zero.</div></div>'
      + '</div>';
    osrPaint($('#osr-c-src')); osrPaint($('#osr-c-col'));
  }
  // ── one row per contract (office + PIID) ─────────────────────────────────
  // One key per contract everywhere: FPDS makes an order's PIID unique only within its
  // parent vehicle, while a definitive PIID (DoDAAC-prefixed) is unique on its own — so a
  // contract recorded under two offices is still one contract.
  function osrCKey(r) { return (r.parentIdv ? r.parentIdv + '/' : '') + (r.piid || ''); }
  // A mod that omits the parent vehicle borrows it from the order's other mods (when they
  // agree on one), so an order never splits into two contracts.
  // A mod missing its parent borrows it from the order's other mods, if they agree. The
  // period rows decide first: a current-portfolio row (_live) naming a second vehicle with
  // the same order number must not split an order the period rows already resolve.
  function osrKeyer(rows) {
    const map = (list) => { const par = new Map(); list.forEach((r) => { if (r.parentIdv && r.piid) (par.get(r.piid) || par.set(r.piid, new Set()).get(r.piid)).add(r.parentIdv); }); return par; };
    const own = map(rows.filter((r) => !r._live)), all = map(rows);
    return (r) => { const s = !r.parentIdv && (own.get(r.piid) || all.get(r.piid)); return osrCKey(s && s.size === 1 ? { piid: r.piid, parentIdv: [...s][0] } : r); };
  }
  // Later action: date first, then mod number compared numerically (P00010 after P00009).
  function osrLater(a, b) { return !b || a.d > b.d || (a.d === b.d && a.m.localeCompare(b.m, undefined, { numeric: true }) >= 0); }
  function osrContracts(rows) {
    const m = new Map(), keyOf = osrKeyer(rows);
    rows.forEach((r) => {
      const k = keyOf(r);
      let c = m.get(k);
      if (!c) { c = { office: r.office, piid: r.piid, vendor: r.vendor, awardType: r.awardType, category: r.category, pscCode: r.pscCode, description: r.description, actions: 0, obligated: 0, first: '', last: '', _lk: {}, _lastKey: null, fundingSubtier: r.fundingSubtier, fundingOffice: r.fundingOffice, awardOrIdv: r.awardOrIdv }; m.set(k, c); }
      c.actions++; c.obligated += Number(r.obligated) || 0;
      if (r.office && (' + ' + c.office + ' + ').indexOf(' + ' + r.office + ' + ') < 0) c.office = c.office ? c.office + ' + ' + r.office : r.office;
      c._key = k;
      const d = String(r.dateSigned || ''), key = { d, m: String(r.mod || '') };
      if (d && (!c.first || d < c.first)) c.first = d;
      if (d && osrLater(key, c._lastKey)) { c._lastKey = key; c.last = d; if (r.description) c.description = r.description; if (r.vendor) c.vendor = r.vendor; }
      // Each whole-contract field comes from the latest action that REPORTS it, so the
      // result never depends on row order or on a later action with blank totals.
      if (d) OSR_LIFE.forEach((f) => { if (r[f] != null && r[f] !== '' && osrLater(key, c._lk[f])) { c[f] = r[f]; c._lk[f] = key; } });
      OSR_FUND_COLS.forEach((f) => { if (r[f] != null) c[f] = r[f]; });
    });
    return [...m.values()].map((c) => Object.assign(c, { obligated: Math.round(c.obligated * 100) / 100 }, osrStatus(c))).sort((a, b) => b.obligated - a.obligated);
  }
  // Whole-contract FPDS fields, read from a contract's latest action in the pull.
  const OSR_LIFE = ['totalObligated', 'currentValue', 'faceValue', 'popStart', 'popEnd', 'popUltimate', 'lastDateToOrder', 'parentIdv', 'awardOrIdv'];
  // Active = period of performance runs past today (a vehicle: still open for orders).
  // Vehicles (IDVs) are kept apart: a multiple-award ceiling would swamp face value
  // and double-count the orders placed under it.
  function osrStatus(c) {
    // The viewer's local date (UTC flipped a contract ending today to Ended after 7 pm Eastern).
    const today = new Date().toLocaleDateString('en-CA'), soon = new Date(Date.now() + 183 * 864e5).toLocaleDateString('en-CA');
    const idv = /idv/i.test(String(c.awardOrIdv || ''));
    const end = idv ? (c.lastDateToOrder || c.popEnd || '') : (c.popEnd || '');
    // Ended = period of performance passed (FPDS has no closeout status). If the
    // all-options end is still ahead, the options went unexercised.
    const status = !end ? 'Unknown (no end date)' : end >= today ? 'Active'
      : (!idv && c.popUltimate && c.popUltimate >= today ? 'Ended (options unexercised)' : 'Ended');
    const val = (x) => (x == null || x === '' ? null : Number(x));
    const cur = val(c.currentValue), face = val(c.faceValue), toDate = val(c.totalObligated);
    const active = status === 'Active';
    // Remaining options and unfunded balance mean something only while a contract is
    // active. A negative difference is FPDS totals not updated by a mod: shown as $0 and counted.
    const diff = (a, b) => (a != null && b != null ? Math.round((a - b) * 100) / 100 : null);
    const rem = active ? diff(face, cur) : null, unf = active ? diff(cur, toDate) : null;
    return {
      _idv: idv, kind: idv ? 'Vehicle (IDV)' : 'Contract / order', status,
      endsSoon: active ? (end <= soon ? 'Yes' : 'No') : '\u2014',
      remaining: rem == null ? null : Math.max(0, rem),
      unobligated: unf == null ? null : Math.max(0, unf),
      _fpdsGap: (rem != null && rem < 0) || (unf != null && unf < 0)
    };
  }
  // Every row carries its contract's status, so the table, CSV and Data tab can filter on it.
  // base: the period rows the status is judged against (defaults to `rows`).
  function osrStampStatus(rows, base) {
    const U = osrUnion(base || rows), keyOf = osrKeyer(U), st = new Map(osrContracts(U).map((c) => [c._key, c.status]));
    rows.forEach((r) => { r.contractStatus = st.get(keyOf(r)) || ''; });
  }
  // By Contract: every contract with an action in the period, plus every contract active
  // today. Actions, obligated and first-signed are the period's; status and whole-contract
  // values come from the latest action SAM.gov shows.
  function osrContractList(rows) {
    const U = osrUnion(rows), keyOf = osrKeyer(U), per = new Map(), live = new Set(osrActive.map(keyOf));
    rows.forEach((r) => {
      const k = keyOf(r), p = per.get(k) || { n: 0, o: 0, f: '' }, d = String(r.dateSigned || '');
      p.n++; p.o += Number(r.obligated) || 0; if (d && (!p.f || d < p.f)) p.f = d; per.set(k, p);
    });
    return osrContracts(U).filter((c) => per.has(c._key) || (live.has(c._key) && c.status === 'Active')).map((c) => {
      const p = per.get(c._key) || { n: 0, o: 0, f: '' };
      return Object.assign(c, { actions: p.n, obligated: Math.round(p.o * 100) / 100, first: p.f, inPeriod: per.has(c._key) ? 'Yes' : 'No (active today)' });
    }).sort((a, b) => b.obligated - a.obligated || (Number(b.faceValue) || 0) - (Number(a.faceValue) || 0));
  }
  // The headline tiles, in reading order (four per row in Excel and on the page).
  function osrTiles(rows) {
    const k = osrKpis(rows), p = osrPortfolio(rows), dash = (v) => (v == null ? '\u2014' : v);
    return [
      { label: 'Award actions', value: rows.length, kind: 'n' },
      { label: 'Contracts & orders', value: p.all.n, kind: 'n' },
      { label: 'Vendors', value: k.vendors, kind: 'n' },
      { label: 'Obligated, selected period', value: Math.round(rows.reduce((a, r) => a + (Number(r.obligated) || 0), 0) * 100) / 100, kind: '$' },
      { label: 'Obligated to date (whole contracts; not outlays)', value: dash(p.all.toDate), kind: '$' },
      { label: 'Current value (base + exercised)', value: dash(p.all.current), kind: '$' },
      { label: 'Face value (potential: base + all options)', value: dash(p.all.face), kind: '$' },
      { label: 'Remaining options (active contracts)', value: dash(p.active.remaining), kind: '$' },
      osrAsOf ? { label: 'Active contracts today (current portfolio)', value: p.active.n, kind: 'n' } : { label: 'Active contracts', value: p.active.n + ' of ' + p.all.n, kind: 't' },
      { label: 'Active face value', value: dash(p.active.face), kind: '$' },
      { label: 'Active unfunded balance (current \u2212 obligated)', value: dash(p.active.unfunded), kind: '$' },
      { label: 'Active, ending within 6 months', value: p.active.soon, kind: 'n' },
      { label: 'Ended contracts', value: p.ended.n, kind: 'n' },
      { label: 'Ended with options unexercised', value: p.ended.lapsed, kind: 'n' },
      { label: 'Small business share of $', value: k.smallShare == null ? '\u2014' : k.smallShare, kind: '%' },
      { label: 'Competed share of $', value: k.competedShare == null ? '\u2014' : k.competedShare, kind: '%' }
    ];
  }
  // Active contracts the early-end check could not reach back to: Active may be too HIGH.
  function osrGapLine() {
    return osrActiveGap.map((g) => g.office + ': ' + g.n + ' active contract' + (g.n === 1 ? '\u2019s' : 's\u2019') + ' latest action predates '
      + (g.from ? osrDay(g.from) : 'the early-end check, which did not finish')).join('; ') + ' \u2014 a mod that ended ' + (osrActiveGap.reduce((a, g) => a + g.n, 0) === 1 ? 'it' : 'them')
      + ' early before then was not checked, so Active may include contracts that have already ended.';
  }
  // [term, text] pairs: a definitions list on the page, one paragraph in the downloads.
  // `page` drops the early-end gap caveat, which the page already shows as a warning banner.
  function osrStatusDefs(rows, page) {
    const last = rows.reduce((a, r) => (String(r.dateSigned || '') > a ? String(r.dateSigned) : a), '');
    const p = osrPortfolio(rows), miss = p.all.n - p.all.reported, out = [];
    if (osrAsOf) out.push(['Active today', 'Every contract SAM.gov (FPDS) shows running on or after ' + osrDay(osrAsOf) + ', whatever year it was signed'
        + (p.active.outside ? ' (' + p.active.outside + ' had no action in the selected period)' : '') + '. A later mod that moved a contract\u2019s end date into the past (a termination, for example) ends it.'
        + (osrActiveMiss.length ? ' The current-portfolio pull did not come back for ' + osrList(osrActiveMiss) + '; Active there covers only contracts with actions in the selected period.' : '')
        + (osrActiveTrunc.length ? ' The current-portfolio pull for ' + osrList(osrActiveTrunc) + ' was larger than one pull can carry, so its Active counts and dollars are incomplete.' : '')
        + (osrActiveGap.length && !page ? ' ' + osrGapLine() : '')]);
    else out.push(['Status', 'As of each contract\u2019s latest action in this pull' + (last ? ' (latest action ' + last + ')' : '') + '; later modifications are not included.']);
    out.push(['Ended', 'The period of performance has passed \u2014 not a closeout status.' + (osrAsOf ? ' Ended, All and vehicles cover the selected period.' : '')]);
    const vals = (osrAsOf ? 'Status and whole-contract values come from each contract\u2019s latest SAM.gov action.' : '')
      + (miss > 0 ? ' Whole-contract values were reported for ' + p.all.reported + ' of ' + p.all.n + ' contracts; totals cover those only.' : '')
      + (p.active.fpdsGaps ? ' ' + p.active.fpdsGaps + ' active contract' + (p.active.fpdsGaps === 1 ? '' : 's') + ' had FPDS totals that don\u2019t reconcile (a mod didn\u2019t update them); counted as $0 in remaining options and unfunded balance.' : '');
    if (vals) out.push(['Values', vals.trim()]);
    const veh = (p.vehicles.n ? p.vehicles.n + (p.vehicles.n === 1 ? ' vehicle (IDV)' : ' vehicles (IDVs)') + ' awarded, ' + p.vehicles.open + ' open for orders; ceilings are shared across awardees and not added to these totals.' : '')
      + (p.vehicles.period ? ' Obligations recorded on vehicle records (' + fmtExact(p.vehicles.period) + ') are in the Obligated total but not in the status rows.' : '');
    if (veh) out.push(['Vehicles', veh.trim()]);
    return out;
  }
  function osrStatusNote(rows) { return osrStatusDefs(rows).map((d) => d[0] + ': ' + d[1]).join(' '); }
  function osrPortfolioTables(rows) {
    const p = osrPortfolio(rows), d = (v) => (v == null ? '\u2014' : v);
    const base = (b) => [
      { label: 'Contracts & orders', value: b.n, kind: 'n' },
      { label: 'Obligated, selected period', value: d(b.period) },
      { label: 'Obligated to date (not outlays)', value: d(b.toDate) },
      { label: 'Current value (base + exercised)', value: d(b.current) },
      { label: 'Face value (potential: base + all options)', value: d(b.face) }
    ];
    const out = [
      { title: osrAsOf ? 'Active contracts today (current portfolio)' : 'Active contracts', items: base(p.active).concat(osrAsOf ? [{ label: 'With no action in the selected period', value: p.active.outside, kind: 'n' }] : []).concat([
        { label: 'Remaining options', value: d(p.active.remaining) },
        { label: 'Unfunded balance (current \u2212 obligated)', value: d(p.active.unfunded) },
        { label: 'Ending within 6 months', value: p.active.soon, kind: 'n' }]) },
      { title: 'Ended contracts (selected period)', items: base(p.ended).concat([{ label: 'Ended with options unexercised', value: p.ended.lapsed, kind: 'n' }]) },
      { title: 'All contracts & orders (selected period)', items: base(p.all) }
    ];
    if (p.unknown.n) out.push({ title: 'No end date reported', items: base(p.unknown) });
    if (p.vehicles.n) out.push({ title: 'Vehicles (IDVs), not in the totals', items: [
      { label: 'Vehicles awarded', value: p.vehicles.n, kind: 'n' },
      { label: 'Open for orders', value: p.vehicles.open, kind: 'n' },
      { label: 'Largest single ceiling', value: d(p.vehicles.maxFace) },
      { label: 'Ceilings are shared across awardees \u2014 not added', value: '', kind: 't' }
    ] });
    return out;
  }
  // Portfolio by office: the leadership view across the selected offices. The total row is
  // computed from every row together, so a contract shared by two offices counts once.
  const OSR_OFFICE_COLS = [['office', 'Office'], ['officeName', 'Office Name'], ['actions', 'Award Actions'], ['contracts', 'Contracts & Orders'], ['vendors', 'Vendors'],
    ['obligated', 'Obligated, Selected Period'], ['services', 'Services'], ['products', 'Products'], ['rnd', 'R&D'],
    ['toDate', 'Obligated to Date (not outlays)'], ['current', 'Current Value (base + exercised)'], ['face', 'Face Value (potential: all options)'],
    ['active', 'Active Contracts (today)'], ['activeFace', 'Active Face Value'], ['unfunded', 'Active Unfunded Balance'], ['remaining', 'Remaining Options (active)'], ['soon', 'Active, Ending \u2264 6 Months'],
    ['ended', 'Ended Contracts'], ['small', 'Small Business Share of $'], ['competed', 'Competed Share of $'], ['vehicles', 'Vehicles (IDVs)']];
  // Whole dollars ('$') on the leadership tab; cents stay on Data / By Contract.
  const OSR_OFFICE_NUMS = { actions: 'n', contracts: 'n', vendors: 'n', obligated: '$', services: '$', products: '$', rnd: '$', toDate: '$', current: '$', face: '$',
    active: 'n', activeFace: '$', unfunded: '$', remaining: '$', soon: 'n', ended: 'n', small: 'p', competed: 'p', vehicles: 'n' };
  function osrOfficeRollup(rows) {
    const c2 = (x) => Math.round(x * 100) / 100;
    const line = (office, officeName, rs, all, only) => {
      const p = osrPortfolio(rs, all, only), k = osrKpis(rs);
      const cat = (c) => c2(rs.filter((r) => r.category === c).reduce((a, r) => a + (Number(r.obligated) || 0), 0));
      return { office, officeName, actions: rs.length, contracts: p.all.n, vendors: k.vendors,
        obligated: c2(rs.reduce((a, r) => a + (Number(r.obligated) || 0), 0)), services: cat('Service'), products: cat('Product'), rnd: cat('R&D'),
        toDate: p.all.toDate, current: p.all.current, face: p.all.face, active: p.active.n, activeFace: p.active.face, unfunded: p.active.unfunded,
        remaining: p.active.remaining, soon: p.active.soon, ended: p.ended.n, small: k.smallShare, competed: k.competedShare, vehicles: p.vehicles.n };
    };
    const offices = [...new Set(rows.concat(osrActive).map((r) => r.office).filter(Boolean))];
    const nameOf = (o) => osrOfficeName(o) || String((rows.find((r) => r.office === o) || osrActive.find((r) => r.office === o) || {}).officeName || '').replace(new RegExp('^\\s*' + o + '\\b[\\s-]*', 'i'), '').trim();
    return offices.map((o) => line(o, nameOf(o), rows.filter((r) => r.office === o), rows, o)).sort((a, b) => b.obligated - a.obligated)
      .concat([Object.assign(line('All selected offices', 'Portfolio total (each contract counted once)', rows), { _total: true })]);
  }
  // Portfolio by status: whole-contract FPDS values, vehicles kept separate.
  // This pull plus the current-portfolio (active today) pull, each FPDS action once.
  function osrUnion(rows) { return osrActive.length ? rows.concat(osrActiveOnly(rows).map((r) => { r._live = true; return r; })) : rows; }
  // rows: the period's actions (all offices, or one office's). all: every period row, so a
  // contract keeps its whole-contract values when another office filed its latest mod.
  // office: limit the active-today contracts to that office (the office rows).
  // Period dollars come only from `rows`. Status and whole-contract values come from each
  // contract's latest action across this pull and the active-today pull, and Active counts
  // every contract running today, including ones with no action in the period.
  function osrPortfolio(rows, all, office) {
    const U = osrUnion(all || rows), keyOf = osrKeyer(U), per = new Map(), live = new Set();
    rows.forEach((r) => { const k = keyOf(r); per.set(k, (per.get(k) || 0) + (Number(r.obligated) || 0)); });
    osrActive.forEach((r) => { if (!office || r.office === office) live.add(keyOf(r)); });
    const cs = osrContracts(U).filter((c) => per.has(c._key) || live.has(c._key))
      .map((c) => Object.assign({}, c, { obligated: Math.round((per.get(c._key) || 0) * 100) / 100, _inPeriod: per.has(c._key) }));
    const inP = cs.filter((c) => c._inPeriod), deals = inP.filter((c) => !c._idv), vehicles = inP.filter((c) => c._idv);
    const sum = (list, f) => { const xs = list.map((c) => c[f]).filter((x) => x != null && x !== ''); return xs.length ? Math.round(xs.reduce((a, x) => a + Number(x), 0) * 100) / 100 : null; };
    const block = (list) => ({ n: list.length, period: sum(list, 'obligated'), toDate: sum(list, 'totalObligated'), current: sum(list, 'currentValue'), face: sum(list, 'faceValue'),
      remaining: sum(list, 'remaining'), unfunded: sum(list, 'unobligated'), soon: list.filter((c) => c.endsSoon === 'Yes').length,
      lapsed: list.filter((c) => c.status === 'Ended (options unexercised)').length, fpdsGaps: list.filter((c) => c._fpdsGap).length,
      reported: list.filter((c) => c.faceValue != null && c.faceValue !== '').length });
    const act = cs.filter((c) => !c._idv && c.status === 'Active'), end = deals.filter((c) => /^Ended/.test(c.status)), unk = deals.filter((c) => /^Unknown/.test(c.status));
    const faces = vehicles.map((c) => c.faceValue).filter((x) => x != null && x !== '').map(Number);
    return { all: block(deals), active: Object.assign(block(act), { outside: act.filter((c) => !c._inPeriod).length }), ended: block(end), unknown: block(unk),
      vehicles: { n: vehicles.length, open: vehicles.filter((c) => c.status === 'Active').length, maxFace: faces.length ? Math.max.apply(null, faces) : null, period: sum(vehicles, 'obligated') } };
  }
  function osrContractCols() {
    return (osrMulti ? [['office', 'Office']] : []).concat([
      ['piid', 'Contract (PIID)'], ['vendor', 'Vendor'], ['awardType', 'Award Type'], ['category', 'Work Type'], ['pscCode', 'PSC'],
      ['description', 'Description (latest action)'], ['actions', 'Actions'], ['first', 'First Signed'], ['last', 'Last Signed'],
      ['obligated', 'Obligated (selected period)'], ['inPeriod', 'Action in Selected Period'], ['status', 'Status'], ['endsSoon', 'Ends Within 6 Months'], ['kind', 'Type'],
      ['totalObligated', 'Obligated to Date (whole contract; not outlays)'], ['currentValue', 'Current Value (base + exercised)'], ['faceValue', 'Face Value (potential: base + all options)'],
      ['remaining', 'Remaining Options (active only)'], ['unobligated', 'Unfunded Balance, Active (current \u2212 obligated)'], ['popEnd', 'PoP End (Current)'], ['popUltimate', 'PoP End (All Options)'],
      ['parentIdv', 'Parent Vehicle (IDV)'], ['fundingSubtier', 'Funding Agency (FPDS)'], ['fundingOffice', 'Funding Office (FPDS)']
    ]).concat(osrFundOn() ? OSR_COLS.filter((c) => OSR_FUND_COLS.indexOf(c[0]) >= 0) : []);
  }
  // Per-contract appropriation drill-down (color of money via USASpending File C).
  // This is click-to-open per contract, deliberately: FPDS carries no appropriation,
  // and the File C linkage that does is missing for most DoD actions (3% of FA8501's
  // FY24 rows, 30% of N00019's — including all three of its billion-dollar awards).
  // A column of that would be blank far more often than not, and where it did fill it
  // would state a whole contract's lifetime funding beside a single action's dollars.
  const osrFundCache = {};
  // Plain-English key to a Treasury account code. Titles checked against
  // USAspending's federal_accounts API 2026-11-20.
  const OSR_ACCT_HELP = '<details class="osr-acct-help"><summary>How to read these account codes</summary>'
    + '<p>An account code like <b>057-3400</b> has two parts: <b>057</b> is the department that owns the account, and <b>3400</b> is which appropriation (the color of money).</p>'
    + '<dl>'
    + '<dt>057</dt><dd>Department of the Air Force (Air Force and Space Force).</dd>'
    + '<dt>097</dt><dd>Defense-Wide: money given to DoD as a whole, not to one Service. OSD, the defense agencies (DLA, DISA, DHA, MDA and others) and U.S. Special Operations Command all spend from these accounts, so 097 alone does not say which one. For a special operations unit such as AFSOC, SOCOM-provided money usually shows up here and Air Force-provided money as 057.</dd>'
    + '<dt>021 · 017</dt><dd>Army · Navy and Marine Corps.</dd>'
    + '</dl>'
    + '<table><tbody>'
    + '<tr><th>O&amp;M</th><td>3400 Air Force · 3740 AF Reserve · 3840 Air National Guard · 3410 Space Force · 0100 Defense-Wide</td></tr>'
    + '<tr><th>RDT&amp;E</th><td>3600 Air Force · 3620 Space Force · 0400 Defense-Wide</td></tr>'
    + '<tr><th>Procurement</th><td>3010 Aircraft · 3020 Missile · 3011 Ammunition · 3080 Other (all Air Force) · 3022 Space Force · 0300 Defense-Wide</td></tr>'
    + '<tr><th>MILCON</th><td>3300 Air Force · 0500 Defense-Wide</td></tr>'
    + '<tr><th>MILPERS</th><td>3500 Air Force</td></tr>'
    + '</tbody></table>'
    + '<p><b>Mixed</b> (for example \u201cMixed: Air Force (057) + Defense-Wide (097)\u201d) means USAspending shows more than one account paying for the same contract \u2014 common for special operations units, where SOCOM Defense-Wide money and Air Force money fund one contract. FPDS does not record which action used which account, so the contract\u2019s dollars are not split between them.</p>'
    + '<p><b>Which number wins:</b> FPDS (SAM.gov) is the system of record for every dollar on this page. USAspending\u2019s account data comes from DoD\u2019s accounting reports; it labels which appropriation paid, and where its amounts differ from FPDS, FPDS stands.</p>'
    + '<p><b>Object class</b> is the government-wide category of what the money bought: 25.x contractual services (25.3 means bought from another federal agency), 26.0 supplies, 31.0 equipment.</p>'
    + '<p><b>Fund years:</b> open a contract and press <b>Show fund years</b>. The full code, e.g. <b>097-2019/2019-0100-000</b>, means funds available in FY2019 only (one-year money) from 097-0100; a code like 097-2025/2027-0400-000 is three-year money.</p>'
    + '<p><b>File C</b> is the account data agencies report to Treasury, shown on USAspending. <b>Outlays</b> are money actually paid out, as opposed to obligated.</p>'
    + '<p><b>Not published in federal data:</b> the Major Force Program (MFP-11 and the rest), program element, EEIC and fund code. Those are kept in DoD\u2019s internal accounting systems.</p>'
    + '<p><b>\u201cNot reported\u201d</b> means USAspending shows no account for this contract (File C). It does not mean zero, and it is common for DoD. USAspending also runs about four months behind SAM.gov, so a contract whose actions were all signed in the last four months shows \u201cNot reported yet\u201d. In both cases Funding Source shows the funding agency FPDS records on the action, when FPDS has one.</p>'
    + '</details>';
  const OSR_FUND_COLS = ['fundSource', 'appropriation', 'colorOfMoney', 'objectClass'];
  const OSR_FUND_V = 6; // bump when the award-funding response shape changes (busts the CDN copy)
  function osrFundOn() { return OSR_FUND_COLS.some((k) => osrOn[k]); }
  const osrUniq = (a) => [...new Set(a.filter(Boolean))];
  const osrMixed = (a) => { const u = osrUniq(a).sort(); return u.length > 1 ? 'Mixed: ' + u.join(' + ') : (u[0] || ''); };
  // One lookup answer → the four flat column values for every row of that contract.
  function osrFundCells(d) {
    if (!d || d.failed) return { fundSource: 'Lookup failed', appropriation: 'Lookup failed', colorOfMoney: 'Lookup failed', objectClass: 'Lookup failed' };
    if (d.ambiguous) { const t = 'Contract number not unique'; return { fundSource: t, appropriation: t, colorOfMoney: t, objectClass: t }; }
    if (!d.found || !(d.accounts && d.accounts.length)) return { fundSource: 'Not reported', appropriation: 'Not reported', colorOfMoney: 'Not reported', objectClass: 'Not reported' };
    return {
      // One contract paid from more than one account reads "Mixed: A + B" — FPDS doesn't
      // say which action used which account, so the contract's dollars are not split.
      fundSource: osrMixed(d.accounts.map((a) => a.source)),
      appropriation: d.accounts.map((a) => a.code + ' ' + a.title).join('; '),
      colorOfMoney: osrMixed(d.accounts.map((a) => a.type)),
      objectClass: (d.objectClasses || []).map((o) => o.code + ' ' + o.name).join('; ')
    };
  }
  // USAspending runs behind SAM/FPDS: measured 2026-11-20 on AFSOC offices, nothing
  // signed after 24 Jul 2026 had posted (~119 days). A recent action with no account
  // is usually just not in yet — say so instead of a flat "Not reported".
  const OSR_LAG_DAYS = 120;
  function osrRecent(r) { const d = String(r.dateSigned || ''); return d.length >= 10 && (Date.now() - Date.parse(d)) < OSR_LAG_DAYS * 864e5; }
  // Decided once per CONTRACT (File C is per contract): "yet" only when every action
  // pulled for it is recent, so one contract never lands in two buckets. When no account
  // is reported, Funding Source falls back to what FPDS itself records — the funding
  // agency on the action (owner: SAM/FPDS is the system of record).
  function osrFundAssign(rows, d) {
    const c = osrFundCells(d);
    if (c.appropriation === 'Not reported') {
      const t = rows.every(osrRecent) && !(d && d.fpdsTotal) ? 'Not reported yet (signed in last 4 months)' : 'Not reported';
      OSR_FUND_COLS.forEach((k) => { c[k] = t; });
    }
    rows.forEach((r) => {
      Object.assign(r, c);
      if (c.fundSource === 'Lookup failed') r.fundSource = 'Lookup failed' + (r.fundingSubtier ? ' (FPDS funding agency: ' + r.fundingSubtier + ')' : '');
      else if (/^(Not reported|Contract number not unique)/.test(c.fundSource) && r.fundingSubtier) r.fundSource = 'FPDS funding agency: ' + r.fundingSubtier;
    });
  }
  let osrFundJob = null, osrFundProg = null;
  const osrFundPart = {};   // partial answers (labels, no award detail): shown, retried, never cached
  // Update the preview table's funding cells in place: a rebuild would close an open
  // detail row and lose scroll/focus.
  function osrPatchFundCells() {
    const ths = [...document.querySelectorAll('#osr-table .osr-table th')].map((t) => t.textContent);
    const idx = OSR_COLS.filter((c) => OSR_FUND_COLS.indexOf(c[0]) >= 0).map((c) => [c[0], ths.indexOf(c[1])]).filter((x) => x[1] >= 0);
    if (!idx.length) return;
    const trs = document.querySelectorAll('#osr-table tr.osr-clk');
    trs.forEach((tr, i) => { const r = osrPreview[i]; if (!r) return; idx.forEach(([k, j]) => { const td = tr.children[j]; if (td && r[k] != null) td.textContent = r[k]; }); });
  }
  // Fill the funding columns for EVERY row: one lookup per distinct contract, ten to a
  // request, three requests at a time. The 25 preview contracts go first so the table
  // on screen completes early. Returns the same promise until the rows change.
  // retry: only an export asks to re-run failed lookups; column toggles reuse the job.
  function osrEnsureFunding(retry) {
    if (!osrFundOn() || !osrRows.length) return Promise.resolve();
    if (osrFundJob && osrFundJob.rows === osrRows && !(retry && osrFundJob.done && osrFundJob.failed)) return osrFundJob.p;
    const rows = osrRows, token = osrToken;
    const byPiid = {};
    rows.forEach((r) => { if (r.piid) (byPiid[r.piid] = byPiid[r.piid] || []).push(r); });
    const apply = (piid) => { osrFundAssign(byPiid[piid], osrFundCache[piid]); };
    const first = osrUniq(osrPreview.map((r) => r.piid));
    const order = osrUniq(first.concat(Object.keys(byPiid)));
    order.filter((p) => osrFundCache[p]).forEach(apply);
    const todo = order.filter((p) => !osrFundCache[p]);
    const batches = [];
    for (let i = 0; i < todo.length; i += 10) batches.push(todo.slice(i, i + 10));
    osrFundProg = { done: order.length - todo.length, total: order.length, start: Date.now(), start0: order.length - todo.length };
    const live = () => token === osrToken && rows === osrRows;
    const job = { rows, failed: 0, done: false, p: null };
    const p = (async () => {
      let bi = 0, pausedUntil = 0;
      const tries = new Map(), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
      async function worker() {
        while (bi < batches.length && live()) {
          const b = batches[bi++];
          const wait = pausedUntil - Date.now(); if (wait > 0) { await sleep(wait); if (!live()) return; }
          let got = {};
          try {
            const r = await fetch('/api/market-research?mode=award-funding&v=' + OSR_FUND_V + '&piids=' + b.map(encodeURIComponent).join(','), { headers: { Accept: 'application/json' } });
            // Rate-limited: pause everyone and requeue the batch (up to 3 times), don't fail it.
            if (r.status === 429 && (tries.get(b) || 0) < 3) {
              tries.set(b, (tries.get(b) || 0) + 1);
              pausedUntil = Math.max(pausedUntil, Date.now() + Math.min(60, Number(r.headers.get('Retry-After')) || 15) * 1000);
              batches.push(b); continue;
            }
            got = r.ok ? ((await r.json()).results || {}) : {};
          } catch (e) { /* counted as failed below */ }
          if (!live()) return;
          b.forEach((pid) => {
            const d = got[pid];
            // Only cache a full ANSWER. A partial one (labels, no award detail) is shown and
            // retried; if that retry fails, the partial labels stay rather than "Lookup failed".
            if (d && !d.failed) { if (d.partial) osrFundPart[pid] = d; else { osrFundCache[pid] = d; delete osrFundPart[pid]; } }
            if (!d || d.failed || d.partial) job.failed++;
            osrFundAssign(byPiid[pid], d && !d.failed ? d : (osrFundPart[pid] || { failed: true }));
          });
          osrFundProg.done += b.length;
          if (b.some((pid) => first.indexOf(pid) >= 0)) osrPatchFundCells();
          osrFundNote();
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()]);
      job.done = true;
      if (live()) { osrFundProg = null; osrFundNote(); osrRenderFundPanel(); osrSay('Funding loaded. ' + osrFundStats(osrRows).line + '.'); }
    })();
    osrFundJob = job; job.p = p;
    osrRenderTable(); osrRenderFundPanel();   // shows cached answers now; batches redraw as they land
    return p;
  }
  // Before writing a file: finish the job, then retry any lookups that failed once.
  async function osrFundReady() {
    await osrEnsureFunding();
    if (osrFundJob && osrFundJob.done && osrFundJob.failed) await osrEnsureFunding(true);
  }
  function osrFundPct() { return osrFundProg && osrFundProg.total ? Math.floor((osrFundProg.done / osrFundProg.total) * 100) : 100; }
  // Time left from the pace so far (only once there's enough to measure).
  function osrFundEta() {
    const p = osrFundProg; if (!p) return '';
    const did = p.done - p.start0, secs = (Date.now() - p.start) / 1000;
    if (did < 20 || secs < 5) return '';
    const left = Math.round(((p.total - p.done) * secs) / did);
    return left < 60 ? ' \u00b7 under a minute left' : ' \u00b7 about ' + Math.ceil(left / 60) + ' min left';
  }
  // Export buttons say what they're waiting on, live, instead of a static label.
  async function osrWaitFunding(btn, label) {
    btn.disabled = true;
    const tick = () => { btn.textContent = osrFundProg ? 'Filling funding ' + osrFundPct() + '%' + osrFundEta() : 'Preparing\u2026'; };
    tick(); const t = setInterval(tick, 700);
    try { await osrFundReady(); } finally { clearInterval(t); btn.disabled = false; btn.textContent = label; }
  }
  function osrFundNoteText() {
    if (!osrFundOn()) return '';
    return osrFundProg
      ? 'Filling funding columns from USAspending \u2014 ' + osrFundProg.done.toLocaleString() + ' of ' + osrFundProg.total.toLocaleString() + ' contracts (' + osrFundPct() + '%)' + osrFundEta() + '\u2026'
      : 'Funding columns come from USAspending (File C, the account data agencies report to Treasury), one lookup per contract, and describe the whole contract. Dollar columns are FPDS obligations in the selected period. \u201cNot reported\u201d means USAspending shows no account for that contract \u2014 common for DoD, and not zero.';
  }
  function osrFundNote() {
    const n = $('#osr-fund-note'); if (n) n.textContent = osrFundNoteText();
    const p = $('#osr-fundprog'); if (p && osrFundProg && osrFundOn()) p.textContent = osrFundNoteText();
  }
  function osrFundHtml(d) {
    if (!d || !d.found || !(d.accounts && d.accounts.length)) {
      const mine = d && d.source && !d.ambiguous ? osrRows.filter((r) => r.piid && r.piid === d.piid) : [];
      const msg = mine.length && mine.every(osrRecent) && !(d && d.fpdsTotal)
        ? 'Not reported yet. USAspending runs about four months behind SAM.gov, so a contract signed in the last four months may not have account data posted. Try again later.'
        : ((d && d.note) || 'No appropriation reported for this contract.');
      return '<div class="osr-fund-box osr-fund-none">' + esc(msg) + (d ? osrReconHtml(d) : '') + OSR_ACCT_HELP + '</div>';
    }
    const max = Math.max.apply(null, d.accounts.map((a) => Math.abs(a.amount)).concat([1]));
    const period = d.fyFrom ? (d.fyFrom === d.fyTo ? 'FY' + d.fyFrom : 'FY' + d.fyFrom + '\u2013FY' + d.fyTo) : '';
    return '<div class="osr-fund-box">'
      + '<div class="osr-fund-h">Appropriation &middot; color of money'
        + (period ? ' \u00b7 <b class="osr-fund-per">account data covers ' + esc(period) + '</b>' : '')
        + ' \u00b7 <span>USAspending File C</span></div>'
      + d.accounts.map((a) => '<div class="osr-fund-row">'
          + '<span class="osr-tag osr-tag-' + esc(a.type.toLowerCase().replace(/[^a-z]/g, '')) + '">' + esc(a.type) + '</span>'
          + '<span class="osr-fund-title">' + esc(a.title) + (a.code ? ' <em>' + esc(a.code) + '</em>' : '') + '</span>'
          + '<span class="osr-fund-amt' + (a.amount < 0 ? ' osr-fund-neg' : '') + '">' + osrNeg(a.amount) + '</span>'
          + '<span class="osr-fund-track"><span class="osr-fund-fill" style="width:' + Math.max(3, (Math.abs(a.amount) / max) * 100).toFixed(1) + '%"></span></span>'
        + '</div>').join('')
      + '<div class="osr-fy-wrap"><button type="button" class="osr-fy-btn" data-piid="' + esc(d.piid || '') + '">Show fund years</button>'
        + '<span class="osr-fy-hint">Full Treasury code with the year of the money \u2014 USAspending builds it on request, usually under a minute.</span><div class="osr-fy-out" role="status" aria-live="polite" tabindex="-1"></div></div>'
      + osrReconHtml(d)
      + '<div class="osr-fund-foot">Amount USAspending links to accounts (not an FPDS figure): <b>' + osrNeg(d.total) + '</b>'
        + (d.outlays != null ? ' \u00b7 USAspending: paid out to date (outlays): <b>' + osrNeg(d.outlays) + '</b>' : '') + '</div>'
      + (d.byFy && d.byFy.length > 1 ? '<div class="osr-fund-foot">USAspending (File C) amounts by fiscal year reported, not FPDS: ' + d.byFy.map((y) => 'FY' + y.fy + ' <b>' + osrNeg(y.amount) + '</b>').join(' \u00b7 ') + '</div>' : '')
      + (d.objectClasses && d.objectClasses.length ? '<div class="osr-fund-foot">Object class (USAspending File C amounts): ' + d.objectClasses.map((o) => esc(o.code + ' ' + o.name) + ' <b>' + osrNeg(o.amount) + '</b>').join(' \u00b7 ') + '</div>' : '')
      // Said plainly because it will not tie, and a KO who spots that unprompted is
      // right to stop trusting the number: File C covers the contract's whole life in
      // the submitting agency's fiscal periods, while the row above is one action.
      + '<div class="osr-fund-cav">Covers the whole contract' + (period ? ' across ' + esc(period) : '')
        + ', not the single action in the row above. Every dollar in the table, charts and downloads is FPDS; USAspending only tells you which account paid. De-obligations report as negatives.</div>'
      + OSR_ACCT_HELP
      + '</div>';
  }
  // FPDS (via SAM.gov) is the system of record for what was obligated. File C is the
  // agency's accounting report of which account paid; it often covers only part of
  // the FPDS total, so state the gap rather than let the two read as competing facts.
  function osrReconHtml(d) {
    // 1) The SAM.gov figure from THIS pull leads: it is the system of record.
    let mine = osrRows.filter((r) => r.piid && r.piid === d.piid);
    // Same order number under different parent vehicles: never blend two orders' dollars.
    const split = mine.length && (d.ambiguous || osrContracts(mine).length > 1);
    if (split) mine = [];
    const sam = mine.reduce((a, r) => a + (Number(r.obligated) || 0), 0);
    const fys = [...new Set(mine.map((r) => String(r.fiscalYear || '')).filter(Boolean))].sort();
    const parts = split ? ['This order number appears under more than one parent vehicle in this pull; see the By Contract view for each order\u2019s SAM.gov figures.'] : [];
    if (mine.length) parts.push('<b>SAM.gov (FPDS, system of record), this pull: ' + osrNeg(sam) + '</b> across ' + mine.length + ' action' + (mine.length === 1 ? '' : 's')
      + (fys.length ? ' in ' + esc(fys.map((y) => 'FY' + y).join(', ')) : '') + '.');
    // 2) The whole-contract FPDS figure straight from SAM.gov (latest action in the pull).
    const life = mine.length ? osrContracts(mine)[0] : null;
    if (life && life.totalObligated != null && life.totalObligated !== '') parts.push('<b>Obligated to date, whole contract (SAM.gov FPDS, as of ' + esc(life.last || '') + '): ' + osrNeg(life.totalObligated) + '.</b>');
    // 3) USAspending's copy of FPDS for the whole contract, flagged when it trails SAM.
    if (d.fpdsTotal != null) {
      parts.push('USAspending\u2019s copy of that figure: ' + osrNeg(d.fpdsTotal) + '.');
      if (mine.length && sam > d.fpdsTotal + 1) parts.push(mine.some(osrRecent)
        ? '<b>USAspending is behind SAM.gov for this contract</b> (it runs about four months late) \u2014 rely on the SAM.gov figure.'
        : 'The all-time total is lower than this pull because of actions signed outside the selected period (for example later de-obligations).');
    }
    // 4) How much of it the agency's accounting reports (File C) tie to an account.
    if (d.fpdsTotal) {
      const pct = Math.round(((d.total || 0) / d.fpdsTotal) * 100);
      const gap = d.fpdsTotal - (d.total || 0);
      parts.push(Math.abs(gap) < 1 ? 'All of that total has an account reported (File C).'
        : pct < 0 || (d.total || 0) > d.fpdsTotal ? 'The account data (File C) does not line up with FPDS for this contract (' + pct + '%). Use the FPDS amount; treat the accounts only as labels.'
        : pct + '% of USAspending\u2019s total has an account reported (File C); the other ' + fmtExact(gap) + ' has none.');
    }
    return parts.length ? '<div class="osr-recon">' + parts.join(' ') + '</div>' : '';
  }
  const osrFyCache = {};
  function osrFyHtml(d) {
    if (!d || !d.years || !d.years.length) return '<div class="osr-fund-foot">' + esc((d && d.note) || 'No fund-year detail reported for this contract.') + '</div>';
    return '<table class="osr-fy-t"><thead><tr><th>Treasury account symbol</th><th>Money from</th><th>Account</th><th class="osr-num">Obligated (USAspending)</th></tr></thead><tbody>'
      + d.years.map((y) => '<tr><td><code>' + esc(y.tas) + '</code></td><td>' + esc(y.years) + '</td><td>' + esc(y.title || y.account) + '</td><td class="osr-num' + (y.amount < 0 ? ' osr-fund-neg' : '') + '">' + osrNeg(y.amount) + '</td></tr>').join('')
      + '</tbody></table><div class="osr-fund-foot">Read <code>097-2019/2019-0100-000</code> as agency 097 \u00b7 begins FY2019 / ends FY2019, so funds available in FY2019 only (one-year money) \u00b7 account 0100 \u00b7 sub-account 000. Whole contract life; de-obligations are negative.</div>';
  }
  // ~40s on USAspending's side, so: start, then poll every 4s. Keeps polling if a redraw
  // removes the panel (the answer is cached for reopening); one lookup per PIID at a time.
  // One in-flight lookup per PIID: a second click (or a reopened panel) joins it.
  const osrFyPending = {};
  function osrFyFetch(piid) {
    if (osrFyPending[piid]) return osrFyPending[piid];
    const base = '/api/market-research?mode=award-fundyear&';
    const p = (async () => {
      let d = await fetch(base + 'piid=' + encodeURIComponent(piid)).then((r) => r.json());
      if (!d.file && !d.done) throw new Error(d.error || 'start failed');   // e.g. rate-limited
      if (d.file) {
        const file = d.file, t0 = Date.now(); d = null;
        while (Date.now() - t0 < 150000) {
          await new Promise((res) => setTimeout(res, 4000));
          const r = await fetch(base + 'file=' + encodeURIComponent(file)).then((x) => x.json()).catch(() => ({}));
          if (r.done) { d = r; break; }
          document.querySelectorAll('.osr-fy-btn[data-piid="' + piid + '"]').forEach((b) => { b.textContent = 'USAspending is building the file — ' + Math.round((Date.now() - t0) / 1000) + 's…'; });
        }
        if (!d) d = { years: [], failed: true, note: 'USAspending is taking longer than usual — close and reopen this contract to try again.' };
      }
      if (d.done && !d.failed) osrFyCache[piid] = d;
      return d;
    })();
    osrFyPending[piid] = p;
    p.then(() => { delete osrFyPending[piid]; }, () => { delete osrFyPending[piid]; });
    return p;
  }
  async function osrFundYears(btn) {
    const piid = btn.dataset.piid || '';
    const out = btn.parentNode.querySelector('.osr-fy-out');
    const hint = btn.parentNode.querySelector('.osr-fy-hint');
    const done = (d) => {
      if (d && d.failed) { btn.disabled = false; btn.textContent = 'Try fund years again'; if (out) out.innerHTML = osrFyHtml(d); return; }
      btn.remove(); if (hint) hint.remove(); if (out) { out.innerHTML = osrFyHtml(d); out.focus(); }
    };
    if (osrFyCache[piid]) return done(osrFyCache[piid]);
    btn.disabled = true; btn.textContent = 'Asking USAspending\u2026';
    if (out) out.textContent = 'Asking USAspending for fund years \u2014 this usually takes under a minute.';
    try {
      const d = await osrFyFetch(piid);
      if (btn.isConnected) done(d);
    } catch (e) { if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Fund-year lookup failed \u2014 try again'; if (out) out.textContent = 'Fund-year lookup failed. Try again.'; } }
  }
  async function osrToggleFunding(tr) {
    const next = tr.nextElementSibling;
    if (next && next.classList.contains('osr-fund')) { next.remove(); tr.setAttribute('aria-expanded', 'false'); return; }
    // collapse any other open detail first
    const open = tr.parentNode.querySelector('tr.osr-fund');
    if (open) { const p = open.previousElementSibling; if (p) p.setAttribute('aria-expanded', 'false'); open.remove(); }
    const piid = tr.getAttribute('data-piid') || '';
    tr.setAttribute('aria-expanded', 'true');
    // The detail spans every column, so its content lives at the far left of a table
    // that may be scrolled well to the right — opening it would look like nothing
    // happened. Bring the table back to the panel.
    const wrap = tr.closest('.osr-tablewrap');
    if (wrap) wrap.scrollLeft = 0;
    const det = document.createElement('tr');
    det.className = 'osr-fund';
    det.innerHTML = '<td colspan="' + Math.max(1, osrPickedCols().length) + '"><div class="osr-fund-box osr-fund-load">Looking up appropriation for ' + esc(piid) + '&hellip;</div></td>';
    tr.parentNode.insertBefore(det, tr.nextSibling);
    try {
      let d = osrFundCache[piid];
      if (!d) {
        const r = await fetch('/api/market-research?mode=award-funding&v=' + OSR_FUND_V + '&piid=' + encodeURIComponent(piid), { headers: { Accept: 'application/json' } });
        d = r.ok ? await r.json() : { found: false, note: 'Appropriation lookup failed.' };
        // Only cache an ANSWER. The handler returns 200 even when USASpending timed
        // out, so caching that pinned "try again shortly" to the row for the life of
        // the page and trying again did nothing. `source` marks a real lookup.
        if (d && !d.partial && (d.source || d.found === true || d.ambiguous)) osrFundCache[piid] = d;
      }
      if (det.parentNode) det.querySelector('td').innerHTML = osrFundHtml(d);
    } catch (e) {
      if (det.parentNode) det.querySelector('td').innerHTML = '<div class="osr-fund-box osr-fund-none">Appropriation lookup is unavailable right now.</div>';
    }
  }
  let osrToken = 0, osrRows = [], osrPreview = [];
  // The current-portfolio pull: its rows, its as-of day ('' when no office's pull came back),
  // and the offices whose pull failed or hit the page cap.
  let osrActive = [], osrAsOf = '', osrActiveMiss = [], osrActiveTrunc = [], osrActiveGap = [];
  // Preview table + its note, rebuilt on its own whenever the column picker changes
  // so re-picking columns never re-fetches (or re-pages) anything.
  // FPDS records these in ALL CAPS; the screen reads them in sentence case, the
  // downloads keep them verbatim. Vendor names and codes are never touched.
  const OSR_SENTENCE = { awardOrIdv: 1, awardType: 1, description: 1, pscName: 1, naicsName: 1, pricingType: 1, setAside: 1, extentCompeted: 1, contractStatus: 1 };
  // shortcut: a short acronym list (IT, IDV, R&D...); a description that means the word "it" gets "IT".
  function osrSentence(v) {
    const s = String(v == null ? '' : v);
    if (/[a-z]/.test(s)) return s;   // already mixed case: leave it
    const t = s.toLowerCase().replace(/\b(?:[a-z]*\d[a-z\d]*|it|idv|bpa|gwac|fss|r&d|dod|usaf|us|hvac|gsa|afsoc|socom|cots|ii|iii|iv)\b/g, (w) => w.toUpperCase());
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function osrTableHtml(preview, rows) {
    const cols = osrPickedCols();
    if (!cols.length) return '<div class="osr-empty">No fields selected \u2014 pick at least one in <b>Choose fields</b>.</div>';
    return '<div class="osr-tablewrap"><table class="osr-table"><thead><tr>'
      + cols.map((c) => '<th' + (OSR_NUM[c[0]] ? ' class="osr-num"' : c[0] === 'piid' ? ' class="osr-pin"' : '') + '>' + esc(c[1]) + '</th>').join('')
      + '</tr></thead><tbody>'
      + preview.map((r) => '<tr class="osr-clk" data-piid="' + esc(String(r.piid || '')) + '" tabindex="0" aria-expanded="false" title="Show appropriation (color of money)">'
          + cols.map((c) => OSR_NUM[c[0]]
              ? '<td class="osr-num">' + osrNeg(r[c[0]]) + '</td>'
              : '<td' + (c[0] === 'description' ? ' class="osr-desc"' : c[0] === 'piid' ? ' class="osr-pin"' : '') + '>' + (r[c[0]] == null && OSR_FUND_COLS.indexOf(c[0]) >= 0 ? '<span class="osr-fund-wait">\u2026</span>'
                : esc(OSR_SENTENCE[c[0]] ? osrSentence(r[c[0]]) : String(r[c[0]] == null ? '' : r[c[0]]))) + '</td>').join('')
        + '</tr>').join('')
      + '</tbody></table></div>'
      + '<div class="osr-tnote">Top <b>' + preview.length + '</b> of ' + Number(rows.length).toLocaleString()
        + ' awards by obligation' + (osrMulti ? ' across every office \u2014 one office can fill this list; the per-office split is in the panel above' : '')
        + ' \u00b7 click any row for its appropriation (color of money) \u00b7 the CSV and workbook carry all '
        + Number(rows.length).toLocaleString() + ' rows across the ' + cols.length + ' column' + (cols.length === 1 ? '' : 's') + ' you picked</div>'
      + (osrFundOn() ? '<div class="osr-tnote" id="osr-fund-note">' + esc(osrFundNoteText()) + '</div>' + OSR_ACCT_HELP : '');
  }
  function osrBindRows() {
    const tbody = document.querySelector('#osr-table .osr-table tbody'); if (!tbody) return;
    tbody.addEventListener('click', (e) => {
      const fy = e.target.closest('.osr-fy-btn'); if (fy) { if (!fy.disabled) osrFundYears(fy); return; }
      const tr = e.target.closest('tr.osr-clk'); if (tr) osrToggleFunding(tr);
    });
    tbody.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { const tr = e.target.closest('tr.osr-clk'); if (tr) { e.preventDefault(); osrToggleFunding(tr); } } });
  }
  // Re-picking fields re-renders the table from rows already in hand — it must never
  // refetch, and it must never page SAM again.
  function osrRenderTable() {
    const host = $('#osr-table'); if (!host) return;
    host.innerHTML = osrTableHtml(osrPreview, osrRows);
    osrBindRows();
  }
  function osrSyncCols() {
    const n = osrPickedCols().length;
    const badge = $('#osr-cols-count'); if (badge) badge.textContent = n === OSR_COLS.length ? '' : (' · ' + n);
    const foot = $('#osr-cols-foot');
    if (foot) foot.textContent = n + ' of ' + OSR_COLS.length + ' fields \u00b7 applies to the table on this page, the CSV and the JSON. The Excel Data tab always carries every field.';
    // an export of nothing is not a file anybody wants to open
    ['#osr-xlsx', '#osr-dl', '#osr-copy', '#osr-json'].forEach((sel) => { const b = $(sel); if (b) b.disabled = !n; });
  }
  function initColsPicker() {
    const host = $('#osr-cols-host'), btn = $('#osr-cols-btn');
    if (!host || !btn) return;
    host.innerHTML = osrColsPanelHtml();
    const panel = $('#osr-cols-panel');
    osrSyncCols();
    btn.addEventListener('click', () => {
      const open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.classList.toggle('on', open);
    });
    panel.addEventListener('change', (e) => {
      const cb = e.target.closest('input[type=checkbox]'); if (!cb) return;
      if (cb.checked) osrOn[cb.value] = 1; else delete osrOn[cb.value];
      const lb = cb.closest('.osr-cols-opt'); if (lb) lb.classList.toggle('on', cb.checked);
      osrSaveCols(); osrSyncCols(); osrRenderTable(); osrEnsureFunding(); osrRenderFundPanel();
    });
    panel.addEventListener('click', (e) => {
      const act = e.target.closest('.osr-cols-act'); if (!act) return;
      const mode = act.dataset.cols;
      osrOn = mode === 'all' ? (function () { const a = {}; OSR_COLS.forEach((c) => { a[c[0]] = 1; }); return a; })()
        : mode === 'default' ? osrDefaultCols() : {};
      panel.querySelectorAll('input[type=checkbox]').forEach((cb) => {
        const on = !!osrOn[cb.value];
        cb.checked = on; const lb = cb.closest('.osr-cols-opt'); if (lb) lb.classList.toggle('on', on);
      });
      osrSaveCols(); osrSyncCols(); osrRenderTable(); osrEnsureFunding(); osrRenderFundPanel();
    });
  }

  // 'FY2023-FY2025' only when the years are actually contiguous: picking 2021 and
  // 2023 must not claim 2022. This string is also the export filename and the workbook
  // heading, which outlive the chart that would have shown the gap.
  function osrFyLabel(fys) {
    if (fys.length === 1) return 'FY' + fys[0];
    const first = Number(fys[0]), last = Number(fys[fys.length - 1]);
    return (last - first === fys.length - 1)
      ? 'FY' + fys[0] + '\u2013FY' + fys[fys.length - 1]
      : fys.map((y) => 'FY' + y).join(', ');
  }
  // One request = one office for one period. SAM's `~` OR operator does NOT work on
  // contractingOfficeCode (measured: FA8501~FA8750 returned FA8501 alone, FA8750~FA8501
  // returned nothing, neither errored), and one merged call would truncate at 2,000
  // rows ACROSS all offices instead of 2,000 each. So: fan out, and let each
  // (office, period) URL keep its own edge-cache entry.
  function osrSlots(offices, fys, range) {
    const out = [];
    offices.forEach((code) => {
      if (range) out.push({ office: code, period: osrDay(range.from) + ' \u2013 ' + osrDay(range.to), get: (retry) => osrFetchRange(code, range, retry) });
      else fys.forEach((fy) => out.push({ office: code, period: 'FY' + fy, fy: fy, get: (retry) => osrFetchFy(code, fy, retry) }));
    });
    return out;
  }
  // A slot FAILED when the server could not answer it. That is not the same as an
  // answer of zero: a rate-limited year, a rejected request and the date-range cap all
  // come back HTTP 200 with an empty rows array, and only the last two carry a note.
  // A genuinely empty period has rows:[] and NO note, and must not be called a failure.
  function osrSlotFailed(d) { return !d || !!d.limited || (Array.isArray(d.rows) && !d.rows.length && !!d.note); }
  async function osrRun(slots, onDone) {
    const out = new Array(slots.length);
    let i = 0;
    async function worker() {
      while (i < slots.length) {
        const n = i++;
        try { out[n] = await slots[n].get(); } catch (e) { out[n] = null; }
        // One automatic retry for a transient miss (timeout, rate limit, SAM hiccup);
        // the daily-quota answer is final, so it isn't retried.
        if (osrSlotFailed(out[n]) && !(out[n] && (out[n].status === 429 || out[n].final))) {
          await new Promise((ok) => setTimeout(ok, 4000));
          try { out[n] = await slots[n].get(true); } catch (e) { out[n] = null; }
        }
        if (onDone) onDone();
      }
    }
    // 4 at a time: matches the old single-office worst case and stays well inside the
    // 20/min bucket this shares with the site's other searches.
    await Promise.all(Array.from({ length: Math.min(4, slots.length) }, () => worker()));
    return out;
  }
  const osrList = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  function osrSay(t) { const n = $('#osr-status'); if (n) n.textContent = t; }
  function osrShow(box, html) {
    box.hidden = false; box.innerHTML = '<div class="osr-empty">' + html + '</div>';
    osrSay(box.textContent.trim()); void box.offsetWidth; box.classList.add('is-in');
  }
  let osrMulti = false;
  async function osrBuild() {
    const box = $('#osr-results'); if (!box) return;
    // A name typed before the directory landed resolved against an empty list.
    await osrLoadOffices();
    const inp = $('#osr-office');
    // Anything still sitting in the box counts as a pick, so Build works without
    // having to press Enter first.
    if (inp && inp.value.trim()) {
      const typed = osrResolve(inp.value);
      if (!typed) return osrShow(box, 'Pick a contracting office from the list, or type its six-character code \u2014 e.g. <b>FA8501</b>.');
      if (osrAddOffice(typed)) inp.value = '';
    }
    const offices = osrPickedCodes();
    const fys = osrSelectedFys();
    const range = osrCustomRange();
    if (!offices.length) return osrShow(box, 'Pick a contracting office from the list, or type its six-character code \u2014 e.g. <b>FA8501</b>.');
    if ($('#osr-custom') && $('#osr-custom').checked && !range) return osrShow(box, 'Set both a <b>From</b> and a <b>To</b> date for a custom window.');
    if (!range && !fys.length) return osrShow(box, 'Pick at least one fiscal year, or tick <b>Custom dates</b> and set a window.');

    const slots = osrSlots(offices, fys, range);
    if (slots.length > OSR_MAX_SLOTS) {
      return osrShow(box, 'That is <b>' + slots.length + '</b> separate lookups (' + offices.length + ' offices × ' + (slots.length / offices.length)
        + ' periods) and the shared SAM.gov allowance only stretches to ' + OSR_MAX_SLOTS
        + '. Drop an office or a period.');
    }
    const token = ++osrToken;
    const asof = new Date().toLocaleDateString('en-CA');
    const live = offices.map((code) => ({ office: code, period: 'current portfolio', get: (retry) => osrFetchActive(code, asof, retry) }));
    const label = range ? (osrDay(range.from) + ' \u2013 ' + osrDay(range.to)) : osrFyLabel(fys);
    const officeLabel = offices.length === 1 ? offices[0] : offices.length + ' offices';
    box.hidden = false; box.classList.remove('is-in');
    let done = 0;
    const tick = () => {
      const n = box.firstElementChild;
      const all = slots.length + live.length;
      if (n) n.textContent = 'Pulling ' + all + ' lookups from SAM.gov (FPDS), including the current portfolio \u2014 ' + done + ' of ' + all + ' back\u2026';
    };
    box.innerHTML = '<div class="dash-loading dash-skeleton">Pulling ' + esc(officeLabel) + ' awards for ' + esc(label) + ' from SAM.gov (FPDS)\u2026</div>';
    osrSay('Pulling ' + officeLabel + ' awards for ' + label + '.');
    try {
      const both = await osrRun(slots.concat(live), () => { done++; tick(); });
      if (token !== osrToken) return;
      const results = both.slice(0, slots.length), liveRes = both.slice(slots.length);

      const failed = [], okSlots = [];
      slots.forEach((sl, i) => { (osrSlotFailed(results[i]) ? failed : okSlots).push({ sl: sl, d: results[i] }); });
      const rows = okSlots.reduce((acc, x) => acc.concat(x.d.rows), []);

      // Which offices and periods actually came back — everything downstream, including
      // the filename and the workbook heading, is built from THESE, never from what was
      // asked for.
      const gotOffices = offices.filter((o) => okSlots.some((x) => x.sl.office === o));
      const lostOffices = offices.filter((o) => !slots.some((sl, i) => sl.office === o && !osrSlotFailed(results[i])));
      const gotFys = range ? [] : fys.filter((fy) => okSlots.some((x) => x.sl.fy === fy));
      // The current portfolio only for offices whose period data came back: an office that
      // "did not come back" must not reappear in the Active figures.
      const liveOk = live.map((sl, i) => ({ sl: sl, d: liveRes[i] })).filter((x) => gotOffices.indexOf(x.sl.office) >= 0);
      osrActive = liveOk.filter((x) => !osrSlotFailed(x.d)).reduce((acc, x) => acc.concat(x.d.rows), []);
      osrAsOf = liveOk.some((x) => !osrSlotFailed(x.d)) ? (liveOk.find((x) => !osrSlotFailed(x.d)).d.asof || asof) : '';
      osrActiveMiss = liveOk.filter((x) => osrSlotFailed(x.d)).map((x) => x.sl.office);
      osrActiveTrunc = liveOk.filter((x) => !osrSlotFailed(x.d) && x.d.truncated).map((x) => x.sl.office);
      osrActiveGap = liveOk.filter((x) => !osrSlotFailed(x.d) && x.d.endUnchecked > 0).map((x) => ({ office: x.sl.office, n: x.d.endUnchecked, from: x.d.endCheckedFrom || '' }));
      osrStampStatus(rows);
      osrStampStatus(osrActive, rows);
      osrRows = rows;
      // The note is a sentence, so it ends with a full stop before "Nothing below…".
      const failNote = failed.map((x) => x.d && x.d.note).find(Boolean) || 'the lookup was rate-limited or unavailable';
      const failLine = failed.length
        ? ('<span class="osr-fail"><b>' + esc(osrList([...new Set(failed.map((x) => (offices.length > 1 ? x.sl.office + ' \u00b7 ' : '') + x.sl.period))])) + '</b> did not come back'
            + ' \u2014 ' + esc(/[.!?]$/.test(failNote) ? failNote : failNote + '.') + ' Nothing below includes '
            + (failed.length > 1 ? 'them' : 'it') + '.</span>')
        : '';

      if (!okSlots.length) {
        // With a single lookup there is nothing to disambiguate, so the server's own
        // sentence stands on its own rather than being wrapped in "X did not come back".
        const only = slots.length === 1 && failed[0] && failed[0].d && failed[0].d.note;
        return osrShow(box, esc(only || '') || failLine || 'The spend lookup is unavailable right now \u2014 try again shortly.');
      }
      if (!rows.length) {
        // A failure must never be reported as "no awards found" — that sends the user
        // to re-check an office code that was never the problem.
        return osrShow(box, failed.length
          ? failLine + ' The periods that did answer held no awards.'
          : ('No contract awards found for <b>' + esc(osrList(offices)) + '</b> in ' + esc(label) + '.'));
      }

      const byOffice = osrSumBy(rows, (r) => r.office);
      const nameOf = (code) => {
        const picked = osrPicked.find((o) => o.code === code);
        if (picked && picked.name) return picked.name;
        const fromRow = (rows.find((r) => r.office === code) || {}).officeName || '';
        // SAM prefixes the office name with its own code ("FA8501  OPL CONTRACTING…").
        return String(fromRow).replace(new RegExp('^\\s*' + code + '\\b[\\s-]*', 'i'), '').replace(/\s{2,}/g, ' ').trim();
      };
      const total = rows.reduce((s, r) => s + r.obligated, 0);
      const truncSlots = okSlots.filter((x) => x.d.truncated);
      const atLeast = truncSlots.length ? 'at least ' : '';
      const chartFys = range ? [...new Set(rows.map((r) => String(r.fiscalYear)).filter(Boolean))].sort() : gotFys;
      const preview = rows.slice().sort((a, b) => b.obligated - a.obligated).slice(0, 25);
      osrPreview = preview;
      const multi = gotOffices.length > 1;
      osrMulti = multi;
      const head = multi
        ? gotOffices.map((c) => esc(c)).join(' \u00b7 ')
        : esc(gotOffices[0]) + (nameOf(gotOffices[0]) ? ' <span>' + esc(nameOf(gotOffices[0])) + '</span>' : '');

      box.innerHTML =
        '<div class="osr-summary">'
          + '<div class="osr-sum-l">'
            + '<div class="osr-head-code">' + head + '</div>'
            + '<div class="osr-sum-stats">' + atLeast + '<b>' + Number(rows.length).toLocaleString() + '</b> awards \u00b7 ' + atLeast + '<b>' + osrNeg(total, fmtUSD) + '</b> obligated \u00b7 ' + esc(label)
              + (lostOffices.length ? ' \u00b7 ' + gotOffices.length + ' of ' + offices.length + ' offices' : '')
              + '<span class="osr-catmix">' + esc(osrCatMix(rows)) + '</span></div>'
          + '</div>'
          + '<div class="osr-export">'
            + '<button type="button" class="osr-dl" id="osr-xlsx">Download Excel</button>'
            + '<span class="osr-export-more">'
            + '<button type="button" class="osr-copy" id="osr-dl">CSV</button><span aria-hidden="true">\u00b7</span>'
            + '<button type="button" class="osr-copy" id="osr-sum" title="Dashboard tables and POM views (obligations by fiscal year) in one CSV">Summary CSV</button><span aria-hidden="true">\u00b7</span>'
            + '<button type="button" class="osr-copy" id="osr-json" title="Machine-readable: rows, per-contract rollup, column definitions and caveats">JSON</button><span aria-hidden="true">\u00b7</span>'
            + '<button type="button" class="osr-copy" id="osr-copy">Copy</button>'
            + '</span>'
          + '</div>'
        + '</div>'
        + (failed.length ? '<div class="osr-warn">' + failLine + ' They are not zeros.</div>' : '')
        + (osrActiveMiss.length ? '<div class="osr-warn"><b>Current portfolio for ' + esc(osrList(osrActiveMiss)) + '</b> did not come back, so Active there covers only contracts with actions in the selected period.</div>' : '')
        + (osrActiveTrunc.length ? '<div class="osr-warn"><b>Current portfolio for ' + esc(osrList(osrActiveTrunc)) + '</b> was larger than one pull can carry, so its Active counts and dollars are incomplete.</div>' : '')
        + (osrActiveGap.length ? '<div class="osr-warn">' + esc(osrGapLine()) + '</div>' : '')
        + (truncSlots.length
            ? '<div class="osr-warn"><b>' + esc(osrList(truncSlots.map((x) => (multi ? x.sl.office + ' \u00b7 ' : '') + x.sl.period)))
              + '</b> returned more awards than one pull can carry, and the ones it carries are not the largest or the most recent \u2014 just the ones SAM handed back first. '
              + 'Every figure' + (truncSlots.length < okSlots.length ? ' touching ' + (truncSlots.length > 1 ? 'those' : 'that') + ' period' : '')
              + ' is a floor. Narrow the window with <b>Custom dates</b> for the full set.</div>'
            : '')
        + osrDashHtml(rows, chartFys, multi ? byOffice.map((b) => ({ label: b.label + (nameOf(b.label) ? ' ' + nameOf(b.label) : ''), value: b.value })) : null)
        + '<div id="osr-table">' + osrTableHtml(preview, rows) + '</div>';
      void box.offsetWidth; box.classList.add('is-in');
      osrSay(Number(rows.length).toLocaleString() + ' awards, ' + fmtUSD(total) + ' obligated, ' + label
        + (multi ? ', across ' + gotOffices.length + ' offices' : '') + '. Table updated'
        + (failed.length ? '. ' + failed.length + ' lookup' + (failed.length > 1 ? 's' : '') + ' could not be retrieved' : '')
        + (truncSlots.length ? '. Totals are a floor \u2014 more awards exist than one pull can carry' : '') + '.');
      osrPaint($('#osr-c-fy')); osrPaint($('#osr-c-cat')); osrPaint($('#osr-c-ven'));
      // The CDN can serve a pull up to a day old, so the honest freshness stamp is the newest action in it.
      const newest = rows.reduce((a, r) => (String(r.dateSigned || '') > a ? String(r.dateSigned) : a), '');
      const when = $('#osr-src-when'); if (when) when.textContent = /^\d{4}-\d{2}-\d{2}/.test(newest) ? ' \u00b7 newest action in this pull ' + osrDay(newest) : '';
      // Built from what came back, and from the periods themselves rather than the
      // display label: stripping punctuation out of "FY2021, FY2023" and "FY2021-FY2023"
      // produced the same filename for two different datasets.
      const base = gotOffices.join('-') + '_'
        + (range ? range.from + '_' + range.to
                 : (gotFys.length > 1 && Number(gotFys[gotFys.length - 1]) - Number(gotFys[0]) === gotFys.length - 1
                      ? 'FY' + gotFys[0] + '-FY' + gotFys[gotFys.length - 1]
                      : gotFys.map((y) => 'FY' + y).join('_')))
        + (failed.length ? '_partial' : '') + '_contract-awards';

      osrSyncCols();

      const wbArgs = () => ({
        offices: gotOffices, nameOf: nameOf, label: label, chartFys: chartFys, rows: rows, pomFys: range ? null : gotFys, pomRange: range || null,
        byOffice: multi ? byOffice.map((b) => ({ label: b.label + (nameOf(b.label) ? ' ' + nameOf(b.label) : ''), value: b.value })) : [],
        caveat: [failLine, truncSlots.length ? 'Some periods hit the pull cap, so these totals are a floor.' : '',
          osrFundOn() ? 'Dollars are FPDS obligations in the selected period; funding labels come from USAspending and describe the whole contract. See the POM - Read Me tab and the explainer on acqvault.com.' : '']
          .filter(Boolean).join(' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      });
      const xl = $('#osr-xlsx'); if (xl) xl.addEventListener('click', async () => {
        // xlsxgen.js is 32KB and was deferred into every home page view for a button
        // most visitors never press. Fetched on the first press instead; the URL comes
        // from body[data-xlsx] so it stays in the HTML for verify_deploy to hash.
        if (typeof window.acqBuildXlsx !== 'function') {
          const src = document.body.getAttribute('data-xlsx');
          if (!src) { xl.textContent = 'Use CSV \u2192'; return; }
          const before = xl.textContent;
          xl.disabled = true; xl.textContent = 'Preparing\u2026';
          try {
            await (window.__acqXlsxLoad || (window.__acqXlsxLoad = new Promise((res, rej) => {
              const t = document.createElement('script');
              t.src = src; t.onload = res; t.onerror = rej;
              document.head.appendChild(t);
            })));
          } catch (e) { xl.disabled = false; xl.textContent = 'Use CSV \u2192'; return; }
          xl.disabled = false; xl.textContent = before;
          if (typeof window.acqBuildXlsx !== 'function') { xl.textContent = 'Use CSV \u2192'; return; }
        }
        if (osrFundOn()) await osrWaitFunding(xl, xl.textContent);
        if (token !== osrToken) return;   // a rebuild started meanwhile: never write a half-filled file
        try {
          const wd = osrWorkbookData(wbArgs());
          const u8 = window.acqBuildXlsxCompressed ? await window.acqBuildXlsxCompressed(wd) : window.acqBuildXlsx(wd);
          if (token !== osrToken) return;
          if (!osrDownload(u8, base + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) xl.textContent = 'Use CSV \u2192';
        } catch (e) { xl.textContent = 'Use CSV \u2192'; }
      });
      const dl = $('#osr-dl'); if (dl) dl.addEventListener('click', async () => {
        if (osrFundOn()) await osrWaitFunding(dl, 'CSV');
        if (token !== osrToken) return;   // a rebuild started meanwhile: never write a half-filled file
        if (!osrDownload('\uFEFF' + osrBuildCsv(rows), base + '.csv')) dl.textContent = 'Use Copy \u2192';   // BOM: Excel reads UTF-8
      });
      const cp = $('#osr-copy'); if (cp) cp.addEventListener('click', () => {
        // The clipboard needs this click's user activation, which a long wait loses.
        if (osrFundOn() && osrFundProg) { cp.textContent = 'Funding loading \u2014 copy again shortly'; osrEnsureFunding(); setTimeout(() => { cp.textContent = 'Copy'; }, 2600); return; }
        const csv = osrBuildCsv(osrRows);
        const back = () => setTimeout(() => { cp.textContent = 'Copy'; }, 1900);
        const ok = () => { cp.textContent = 'Copied'; back(); };
        // This is the fallback for machines where downloads are blocked, so it must not
        // claim success it did not have.
        const bad = () => { cp.textContent = 'Copy failed'; back(); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(csv).then(ok, bad); else bad();
      });
      const sm = $('#osr-sum'); if (sm) sm.addEventListener('click', async () => {
        if (osrFundOn()) await osrWaitFunding(sm, 'Summary CSV');
        if (token !== osrToken) return;   // a rebuild started meanwhile: never write a half-filled file
        if (!osrDownload('\uFEFF' + osrSummaryCsv(osrWorkbookData(wbArgs())), base + '_summary.csv')) sm.textContent = 'Use JSON \u2192';
      });
      const js = $('#osr-json'); if (js) js.addEventListener('click', async () => {
        if (osrFundOn()) await osrWaitFunding(js, 'JSON');
        if (token !== osrToken) return;   // a rebuild started meanwhile: never write a half-filled file
        const cols = osrPickedCols(), ccols = osrContractCols();
        const pick = (r, cs) => { const o = {}; cs.forEach((c) => { o[c[0]] = r[c[0]] == null ? null : r[c[0]]; }); return o; };
        const doc = {
          source: 'SAM.gov Contract Awards API (FPDS)' + (osrFundOn() ? '; funding fields from USAspending.gov account funding (File C)' : ''),
          generated: new Date().toISOString(), generator: 'AcqVault (acqvault.com)',
          offices: gotOffices, period: label, totalObligated: Math.round(total * 100) / 100, awardActions: rows.length,
          caveats: [failLine.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"), truncSlots.length ? 'Some periods hit the pull cap; totals are a floor.' : '',
            'Dollars are the obligation on each FPDS action; de-obligations are negative.',
            osrFundOn() ? 'Dollar fields are FPDS obligations in the selected period; funding fields (USAspending File C, the account data agencies report to Treasury) describe the whole contract. \u201cNot reported\u201d means USAspending shows no account for that contract \u2014 common for DoD, and not zero; fundSource then shows the FPDS funding agency. Treasury agency 057 = Air Force, 097 = Defense-Wide, 021 = Army, 017 = Navy/Marine Corps; the last four digits are the appropriation. MFP, program element and fund code are not published in federal data.' : ''].filter(Boolean),
          columns: cols.map((c) => ({ key: c[0], label: c[1] })),
          rows: rows.map((r) => pick(r, cols)),
          contracts: osrContractList(rows).map((c) => pick(c, ccols)),
          currentPortfolio: osrAsOf ? { asOf: osrAsOf, note: 'Every FPDS action with a current completion date on or after asOf (any year signed), plus termination mods of those contracts. Used for status and the Active figures only; period dollars come from rows.', officesMissing: osrActiveMiss, officesIncomplete: osrActiveTrunc, earlyEndUnchecked: osrActiveGap, rows: osrActiveOnly(rows).map((r) => pick(r, OSR_COLS)) } : null
        };
        const wd = osrWorkbookData(wbArgs());
        const cents = (a) => (a || []).map((d) => ({ label: d.label, value: Math.round((Number(d.value) || 0) * 100) / 100 }));
        doc.dashboard = { portfolioByOffice: wd.officeSheet ? wd.officeSheet.rows.map((r) => { const o = {}; OSR_OFFICE_COLS.forEach((c) => { o[c[0]] = r[c[0]] == null ? null : r[c[0]]; }); o.isTotal = !!r._total; return o; }) : null, tiles: wd.tiles.map((t) => Object.assign({}, t, { value: t.value === '\u2014' ? null : t.value })), portfolio: osrPortfolio(rows), kpis: Object.assign(osrKpis(rows), { fundCoverage: wd.fundCoverage || null }), byOffice: cents(wd.byOffice), byFiscalYear: cents(wd.byFy), byWorkType: cents(wd.byCat),
          topVendors: cents(wd.byVen), bySetAside: cents(wd.bySet), byMonth: cents(wd.byMonth), byFundingSource: cents(wd.byFund), byColorOfMoney: cents(wd.byColor) };
        doc.pom = wd.extraSheets.filter((sh) => /^POM/.test(sh.name)).map((sh) => ({ view: sh.name, note: 'FPDS obligations (actuals) by fiscal year, not budget authority', columns: sh.columns.map((c) => ({ key: c[0], label: c[1] })), rows: sh.rows.filter((r) => !r._total).map((r) => pick(r, sh.columns)) }));
        if (!osrDownload(JSON.stringify(doc, null, 1), base + '.json', 'application/json')) js.textContent = 'Use CSV \u2192';
      });
      osrRenderTable();
      osrRenderFundPanel();
      osrEnsureFunding();
    } catch (e) {
      if (token !== osrToken) return;
      box.innerHTML = '<div class="dash-loading dash-skeleton">Spend lookup is briefly unavailable \u2014 try again shortly.</div>';
      osrSay('Spend lookup is briefly unavailable. Try again shortly.');
    }
  }
  const OSR_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function osrDay(iso) { return Number(iso.slice(8, 10)) + ' ' + OSR_MON[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4); }
  // Everything the workbook needs, derived once. Kept here rather than in xlsxgen.js
  // so the generator stays a pure formatter with no knowledge of contract data.
  // ── POM view: FPDS obligations (actuals) pivoted by fiscal year ──────────
  // What a POM builder needs from contract actuals: what was spent, on what, in which
  // year, and whether it recurs. These are obligations, not budget authority.
  // avgFys: the complete fiscal years (not in progress, not clipped by custom dates) that
  // the average, active-year count and pattern are measured over.
  function osrPivot(rows, keyFn, fys, extra, avgFys) {
    const base = avgFys || fys;
    const m = new Map();
    rows.forEach((r) => {
      const k = keyFn(r) || '—';
      let g = m.get(k);
      if (!g) { g = { group: k, total: 0, deob: 0 }; fys.forEach((y) => { g['fy' + y] = 0; }); if (extra) Object.assign(g, extra(r)); m.set(k, g); }
      else if (extra) { const e = extra(r); Object.keys(e).forEach((f) => { if (g[f] !== e[f] && g[f] !== 'Varies') g[f] = 'Varies'; }); }
      const v = Number(r.obligated) || 0, fy = String(r.fiscalYear || '');
      if (('fy' + fy) in g) g['fy' + fy] += v;
      g.total += v;
      if (v < 0) g.deob += v;
    });
    const c2 = (x) => Math.round(x * 100) / 100;
    return [...m.values()].map((g) => {
      fys.forEach((y) => { g['fy' + y] = c2(g['fy' + y]); });
      g.active = base.filter((y) => g['fy' + y] >= 1).length;   // a year with only deobligations isn't a year of spend
      g.total = c2(g.total); g.deob = c2(g.deob);
      g.avg = base.length ? c2(base.reduce((a, y) => a + g['fy' + y], 0) / base.length) : null;
      g.pattern = base.length < 2 ? '' : g.active === base.length ? 'Every year' : g.active >= 2 ? 'Recurring' : 'One year only';
      return g;
    }).sort((a, b) => b.total - a.total);
  }
  // POM views of FPDS actuals, kept to what helps oversight and planning (owner,
  // 2026-11-20): obligations by appropriation and by work type per FY, and phasing.
  // Basis: POM/FYDP are laid out by appropriation and FY (CRS R47178); the 20%
  // last-two-months rule (CRS IF10365).
  // fysIn: the fiscal years that were pulled AND answered (a failed or unpicked year must
  // never appear as $0). Custom date ranges pass nothing: every FY first..last then counts.
  function osrPomSheets(rows, fysIn, range) {
    const seen = rows.map((r) => Number(r.fiscalYear)).filter((y) => y > 1990);
    let fys = (fysIn || []).map(String).filter(Boolean).sort();
    if (!fys.length && seen.length) for (let y = Math.min.apply(null, seen); y <= Math.max.apply(null, seen); y++) fys.push(String(y));
    const now = new Date(), curFy = now.getUTCFullYear() + (now.getUTCMonth() >= 9 ? 1 : 0);
    // A custom date window can clip the first/last FY; the current FY is still in progress.
    const clipped = (y) => !!range && (range.from > (Number(y) - 1) + '-10-01' || range.to < y + '-09-30');
    const full = fys.filter((y) => !clipped(y) && Number(y) < curFy);
    const multi = full.length > 1;
    const fyCols = fys.map((y) => ['fy' + y, 'FY' + y + ' Obligated, by date signed' + (clipped(y) ? ', partial year' : Number(y) >= curFy ? ', in progress' : '') + ' (TY$)']);
    // Multi-year columns only when there are two or more complete years to compare.
    const tail = [['total', 'Total (TY$)'], ['deob', 'Deobligations (TY$)']].concat(multi
      ? [['avg', 'Avg per Complete FY, ' + full.length + ' yrs (TY$)'], ['pattern', 'Pattern']] : []);
    const nums = { total: 1, avg: 1, deob: 1, active: 'n' }; fys.forEach((y) => { nums['fy' + y] = 1; });
    const out = [];
    out.push({ name: 'POM - Read Me', tab: 'FF0F2540', nums: { note: 'w', topic: 'w' }, columns: [['topic', 'Topic'], ['note', 'Note']], rows: [
      { topic: 'What these tabs are', note: 'Contract OBLIGATIONS from FPDS (SAM.gov), the system of record, pivoted by fiscal year for oversight and planning. Then-year dollars (TY$); no inflation applied — convert with the OSD Green Book indices for constant dollars.' },
      { topic: 'What they are not', note: 'Not budget authority, TOA or programmed amounts. No program element, budget line, MFP or EEIC — those are not in federal contract data.' },
      { topic: 'Fiscal Year columns', note: 'The FY the action was SIGNED, not the year the money was appropriated: an FY2026 action can spend FY2025 RDT&E (2-year money) or FY2024 Procurement (3-year money). Deobligations land in the FY of the mod, often returning expired prior-year money, so they add no buying power in that year.' },
      { topic: 'Which office', note: 'Filtered by CONTRACTING office (who awarded it), not by funding office. The Funding Agency/Office (FPDS) columns on the Data and By Contract tabs show who paid.' },
      { topic: 'Not included', note: 'Civilian pay, MIPRs and reimbursables awarded by another office, GPC buys under the micro-purchase threshold, classified actions, grants and cooperative agreements. Other transactions appear only where reported to FPDS. Foreign Military Sales and other foreign-funded actions are not separated out and can inflate totals.' },
      { topic: 'Source data', note: 'Every FPDS action behind these tabs, with every field, is on the Data tab.' },
      { topic: 'Timing', note: 'DoD actions reach public data on a delay; the latest quarter is likely incomplete. USAspending (account labels) ran ~4 months behind SAM.gov when measured 2026-11-20.' }
    ].concat(osrFundOn() ? [
      { topic: 'Account labels', note: 'From USAspending (File C, the account data agencies report to Treasury). Labels apply to the whole contract: a contract paid from several accounts appears once under its combined label (Color of Money and Funding Source read \u201cMixed: \u2026\u201d), with ALL its FPDS dollars on that row \u2014 FPDS does not record which action used which account, so dollars are not split by account. A Treasury account (e.g. 057-3400) is not a budget line.' }
    ] : []).concat(multi ? [
      { topic: 'Avg per FY and Pattern', note: 'Straight-line over the COMPLETE fiscal years pulled (a year still in progress, or clipped by custom dates, is shown but left out of the average); a starting point for a requirement, not a requirement. Severable services funded for 12 months across FYs (10 USC 3133) and incrementally funded contracts make one FY’s obligations differ from the annual cost. “One year only” can still be a multi-year need funded up front.' }
    ] : []).concat([
      { topic: 'Quarterly Phasing', note: 'FPDS obligations by fiscal quarter of the date signed; shares are of positive obligations. Q4, Aug–Sep and September shares show year-end surge. An indicator only: the 20% last-two-months limit (a DoD appropriations act general provision) applies to one-year appropriations such as O&M, in aggregate \u2014 not to multi-year Procurement or RDT&E and not to one office\u2019s contracts. These shares mix all colors of money, so this is not a compliance test.' }
    ]) });
    if (osrFundOn()) out.push({ name: 'POM - Oblig by Appropriation', nums,
      columns: [['group', 'Account(s) on Contract (USAspending)'], ['color', 'Color of Money'], ['source', 'Funding Source']].concat(fyCols, tail),
      rows: osrPivot(rows, (r) => r.appropriation, fys, (r) => ({ color: r.colorOfMoney, source: r.fundSource }), full) });
    out.push({ name: 'POM - Oblig by Work Type', nums, columns: [['group', 'Work Type (PSC)']].concat(fyCols, tail), rows: osrPivot(rows, (r) => r.category, fys, null, full) });
    // A bold Total row on each pivot ties it to the grand FPDS total at a glance.
    out.forEach((sh) => {
      if (!sh.columns.some((c) => c[0] === 'total')) return;
      const t = { group: 'Total', _total: true };
      sh.columns.forEach((c) => { if (sh.nums && sh.nums[c[0]] === 1) t[c[0]] = Math.round(sh.rows.reduce((a, r) => a + (Number(r[c[0]]) || 0), 0) * 100) / 100; });
      // The Total row's average comes from its own complete-FY columns, not a sum of rounded averages.
      if ('avg' in t && full.length) t.avg = Math.round((full.reduce((a, y) => a + (t['fy' + y] || 0), 0) / full.length) * 100) / 100;
      sh.rows = sh.rows.concat([t]); sh.tab = 'FF0F2540';
    });
    // A Deobligations column that is $0 on every row says nothing: leave it out.
    out.forEach((sh) => { if (sh.columns.some((c) => c[0] === 'deob') && sh.rows.every((r) => !r.deob)) sh.columns = sh.columns.filter((c) => c[0] !== 'deob'); });
    // Quarterly phasing by FY (fiscal quarters of the date signed).
    const ph = fys.map((y) => {
      const q = [0, 0, 0, 0], pq = [0, 0, 0, 0]; let sep = 0, augsep = 0;
      rows.filter((r) => String(r.fiscalYear) === y).forEach((r) => {
        const m = Number(String(r.dateSigned || '').slice(5, 7)); if (!m) return;
        const v = Number(r.obligated) || 0, p = Math.max(0, v), i = m >= 10 ? 0 : m <= 3 ? 1 : m <= 6 ? 2 : 3;
        q[i] += v; pq[i] += p; if (m === 9) sep += p; if (m >= 8 && m <= 9) augsep += p;
      });
      const tot = q[0] + q[1] + q[2] + q[3], ptot = pq[0] + pq[1] + pq[2] + pq[3], c2 = (x) => Math.round(x * 100) / 100;
      const pct = (x) => ptot > 0 ? Math.round((x / ptot) * 1000) / 1000 : null;
      return { fy: 'FY' + y + (clipped(y) ? ' (partial year)' : Number(y) >= curFy ? ' (in progress)' : ''), q1: c2(q[0]), q2: c2(q[1]), q3: c2(q[2]), q4: c2(q[3]), total: c2(tot), q4share: pct(pq[3]), augsep: pct(augsep), sepshare: pct(sep) };
    });
    out.push({ name: 'POM - Quarterly Phasing', tab: 'FF0F2540', nums: { q1: 1, q2: 1, q3: 1, q4: 1, total: 1, q4share: 'p', augsep: 'p', sepshare: 'p' },
      columns: [['fy', 'Fiscal Year'], ['q1', 'Q1 Oct–Dec (TY$)'], ['q2', 'Q2 Jan–Mar (TY$)'], ['q3', 'Q3 Apr–Jun (TY$)'], ['q4', 'Q4 Jul–Sep (TY$)'], ['total', 'Total (TY$)'], ['q4share', 'Q4 Share (positive $)'], ['augsep', 'Aug–Sep Share (positive $)'], ['sepshare', 'September Share (positive $)']],
      rows: ph });
    return out;
  }
  // Every dashboard table + the POM tables as one sectioned CSV (the main CSV stays one
  // clean row per action so it filters and imports).
  function osrSummaryCsv(wd) {
    const L = [], line = (a) => L.push(a.map(osrCsvCell).join(','));
    const money = (v) => Math.round((Number(v) || 0) * 100) / 100;
    line(['Contract Awards summary', wd.office, wd.officeName, wd.fyLabel]);
    line(['Source: SAM.gov Contract Awards API (FPDS). Dollars are FPDS obligations (actuals), not budget authority. Generated by AcqVault']);
    if (wd.caveat) line([wd.caveat]);
    L.push(''); line(['AT A GLANCE']);
    wd.tiles.forEach((t) => line([t.label, typeof t.value !== 'number' ? t.value : t.kind === '%' ? (Math.round(t.value * 1000) / 10) + '%' : t.kind === '$' ? money(t.value) : t.value]));
    if (wd.fundCoverage) line([wd.fundCoverage]);
    if (wd.officeSheet) {
      L.push(''); line(['PORTFOLIO BY OFFICE (the total counts each contract once)']);
      line(wd.officeSheet.columns.map((c) => c[1]));
      wd.officeSheet.rows.forEach((r) => line(wd.officeSheet.columns.map((c) => { const v = r[c[0]]; return v == null ? '' : OSR_OFFICE_NUMS[c[0]] === 'p' ? (Math.round(v * 1000) / 10) + '%' : OSR_OFFICE_NUMS[c[0]] === '$' ? money(v) : v; })));
    }
    L.push(''); line(['PORTFOLIO BY STATUS']); line([wd.statusNote]);
    wd.portfolio.forEach((b) => { line([b.title]); b.items.forEach((it) => line([it.label, typeof it.value === 'number' && it.kind !== 'n' ? money(it.value) : it.value])); });
    [['Obligations by contracting office', wd.byOffice], ['Obligations by fiscal year', wd.byFy], ['Work type (PSC)', wd.byCat],
     ['Top vendors', wd.byVen], ['Set-aside', wd.bySet], ['Obligations by month signed', wd.byMonth],
     ['Funding source: Treasury account where reported, else FPDS funding agency (FPDS dollars)', wd.byFund], ['Color of money (USAspending label, FPDS net obligations)', wd.byColor]]
      .filter((t) => t[1] && t[1].length).forEach((t) => { L.push(''); line([t[0].toUpperCase()]); line(['Item', 'Obligated']); t[1].forEach((d) => line([d.label, money(d.value)])); });
    wd.extraSheets.filter((sh) => /^POM/.test(sh.name)).forEach((sh) => {
      const cols = sh.columns.filter((c) => sh.rows.some((r) => r[c[0]] != null && r[c[0]] !== ''));   // no all-blank columns
      L.push(''); line([sh.name.toUpperCase() + (/Read Me/.test(sh.name) ? '' : ' (FPDS obligations by fiscal year)')]); line(cols.map((c) => c[1])); sh.rows.forEach((r) => line(cols.map((c) => r[c[0]])));
    });
    return L.join('\r\n');
  }
  // Current-portfolio rows that are not already in the period rows.
  function osrActiveOnly(rows) { const id = (r) => [r.office, r.piid, r.parentIdv, r.mod, r.dateSigned, r.obligated].join('|'), seen = new Set(rows.map(id)); return osrActive.filter((r) => !seen.has(id(r))); }
  function osrWorkbookData(o) {
    const rows = o.rows, chartFys = o.chartFys;
    const byFy = chartFys.map((fy) => ({ label: 'FY ' + fy, value: rows.filter((r) => String(r.fiscalYear) === String(fy)).reduce((s, r) => s + (Number(r.obligated) || 0), 0) }));
    const byMon = {};
    rows.forEach((r) => { const d = String(r.dateSigned || ''); if (d.length >= 7) byMon[d.slice(0, 7)] = (byMon[d.slice(0, 7)] || 0) + (Number(r.obligated) || 0); });
    const byMonth = Object.keys(byMon).sort().map((k) => ({ label: OSR_MON[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(2, 4), value: byMon[k] }));
    return {
      office: o.offices.length === 1 ? o.offices[0] : o.offices.length + ' offices',
      officeName: o.offices.length === 1 ? o.nameOf(o.offices[0]) : o.offices.join(' \u00b7 '),
      fyLabel: o.label,
      caveat: o.caveat || '',
      // The workbook's Data tab carries EVERY field (it is the source behind every other tab);
      // the picker shapes the on-page table, the CSV and the JSON. Blank columns drop out.
      columns: OSR_COLS.filter((c) => osrFundOn() || OSR_FUND_COLS.indexOf(c[0]) < 0), rows,
      byOffice: o.byOffice || [],
      byFy,
      byCat: osrSumBy(rows, (r) => r.category),
      byVen: osrSumBy(rows, (r) => osrVendorClean(r.vendor)).slice(0, 8),
      bySet: osrSumBy(rows, (r) => !String(r.setAside || '').trim() ? 'Not recorded on action (orders/calls inherit the vehicle\u2019s)' : /^no set.?aside/i.test(r.setAside) ? 'No set-aside' : r.setAside).slice(0, 6),
      byMonth: byMonth.length > 1 ? byMonth : [],
      byColor: osrFundOn() ? osrSumBy(rows, (r) => r.colorOfMoney) : [],
      byFund: osrFundOn() ? osrSumBy(rows, (r) => r.fundSource) : [],
      fundCoverage: osrFundOn() ? osrFundStats(rows).line : '',
      contracts: { columns: osrContractCols(), rows: osrContractList(rows) },
      vendorCount: osrKpis(rows).vendors,
      tiles: osrTiles(rows),
      portfolio: osrPortfolioTables(rows),
      statusNote: osrStatusNote(rows),
      officeSheet: osrMulti ? { name: 'Portfolio by Office', tab: 'FF87651C', columns: OSR_OFFICE_COLS, nums: OSR_OFFICE_NUMS, rows: osrOfficeRollup(rows).map((r) => Object.assign({}, r, { small: r.small == null ? '\u2014' : r.small, competed: r.competed == null ? '\u2014' : r.competed })) } : null,
      kpis: (function (k) { return [{ label: 'Small business share of $', value: k.smallShare == null ? '\u2014' : k.smallShare }, { label: 'Competed share of $', value: k.competedShare == null ? '\u2014' : k.competedShare }]; })(osrKpis(rows)),
      // The raw rows behind Active today that are not already on the Data tab.
      extraSheets: (osrAsOf ? [{ name: 'Data - Active Today', tab: 'FF5B7F95', columns: OSR_COLS.filter((c) => OSR_FUND_COLS.indexOf(c[0]) < 0), rows: osrActiveOnly(rows) }] : []).concat(osrPomSheets(rows, o.pomFys, o.pomRange)),
      awards: rows.length,
      total: rows.reduce((s, r) => s + (Number(r.obligated) || 0), 0)
    };
  }
  function initDashboard() {
    const inp = $('#osr-office'); const go = $('#osr-go');
    if (!inp || !go) return;
    osrRenderFyPicker();
    initColsPicker();
    const run = () => { osrSugClose(); osrBuild(); };
    go.addEventListener('click', run);

    // ── office combobox ──
    // The field still takes a raw six-character code and Enter, exactly as before;
    // the list is an accelerator on top of that and must never become a gate.
    inp.addEventListener('focus', () => { if (!osrSugOpen) osrSugOpenList(inp.value); });
    inp.addEventListener('input', () => {
      clearTimeout(osrSugTimer);
      osrSugTimer = setTimeout(() => osrSugOpenList(inp.value), 90);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!osrSugOpen) return osrSugOpenList(inp.value);
        osrSugActive(osrSugAt + (e.key === 'ArrowDown' ? 1 : -1));
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (osrSugOpen && osrSugAt >= 0 && osrSug[osrSugAt]) return osrSugPick(osrSug[osrSugAt][0]);
        return run();
      }
      if (e.key === 'Escape' && (osrSugOpen || osrSugTimer)) osrSugClose();
      if (e.key === 'Backspace' && !inp.value && osrPicked.length) { osrRemoveOffice(osrPicked.length - 1); osrBuild(); }
    });
    // mousedown, not click — blur would close the panel before a click landed
    const box = $('#osr-suggest');
    if (box) box.addEventListener('mousedown', (e) => {
      const it = e.target.closest('.ss-item'); if (!it) return;
      e.preventDefault(); osrSugPick(it.dataset.code);
    });
    // Only close if focus really left — a blur/refocus round trip used to fire this
    // 150ms later and cancel the keystroke the user had just typed.
    inp.addEventListener('blur', () => setTimeout(() => {
      if (document.activeElement !== inp && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('.osr-combo'))) osrSugClose();
    }, 150));
    const browse = $('#osr-browse');
    const toggleBrowse = () => {
      if (osrSugOpen) { osrSugClose(); return; }
      inp.focus(); osrSugOpenList('');   // empty query lists every office
    };
    if (browse) {
      browse.addEventListener('mousedown', (e) => { e.preventDefault(); toggleBrowse(); });
      // mousedown alone left this focusable, aria-expanded control inert to the keyboard
      browse.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleBrowse(); }
      });
    }

    const tokens = $('#osr-tokens');
    if (tokens) tokens.addEventListener('click', (e) => {
      const x = e.target.closest('.osr-token-x'); if (!x) return;
      osrRemoveOffice(Number(x.dataset.i)); inp.focus(); osrBuild();
    });
    const sec = $('#spending-dashboard');
    if (sec) sec.addEventListener('click', (e) => { const c = e.target.closest('.osr-chip'); if (!c) return; osrSugClose(); osrSugPick(c.dataset.office); });
    if (sec) {
      // Only an explicit deep link pre-picks: ?office=FA8750 or ?office=FA8501,FA8750.
      // No demo office (owner, 2026-11-20): a pre-picked FA8501 stayed in the box and
      // got pulled alongside the visitor's own office by accident.
      // Comma, not `~` — the server refuses a separator-bearing office outright.
      let deep = [];
      try {
        deep = (new URLSearchParams(location.search).get('office') || '').toUpperCase()
          .split(/[,\s]+/).map((c) => c.replace(/[^A-Z0-9]/g, ''))
          .filter((c) => c.length >= 4 && c.length <= 6);
        deep = deep.filter((c, i) => deep.indexOf(c) === i).slice(0, OSR_MAX_OFFICES);
      } catch (_) {}
      if (deep.length) {
        const io = new IntersectionObserver((ents) => { ents.forEach((e) => { if (e.isIntersecting) {
          deep.forEach(osrAddOffice);
          osrBuild(); io.disconnect();
        } }); }, { rootMargin: '200px' });
        io.observe(sec);
      }
    }
  }

  function initMarketResearch() {
    const section = $('#market-research'); if (!section) return;
    const query = $('#market-query-input');
    const btn = $('#market-snapshot-btn');
    const list = $('#market-results-list');
    const count = $('#market-results-count');
    const sub = $('#market-results-sub');
    const noticeWrap = $('#market-notice-types');
    const escAttr = (s) => esc(s).replace(/'/g, '&#39;');
    const filtersEl = $('#market-active-filters');
    const SETASIDE_LABELS = { SBA: 'Small business', '8A': '8(a)', HZC: 'HUBZone', SDVOSBC: 'SDVOSB', WOSB: 'WOSB', EDWOSB: 'EDWOSB' };
    const WINDOW_LABELS = { '90': 'Last 90 days', '365': 'Last 12 months', '730': 'Last 2 years', '1095': 'Last 3 years' };
    const EXAMPLES = [
      { label: 'Base operations support', query: 'base operations support' },
      { label: 'Aircraft parts · PSC 1560', query: '', psc: '1560' },
      { label: 'IT services · NAICS 541512', query: '', naics: '541512' },
      { label: 'Janitorial · NAICS 561720', query: '', naics: '561720' }
    ];
    // High-confidence keyword → code nudges. SAM's keyword only matches notice TITLES,
    // so a bare "iPad" misses most of the market. When a typed term maps to a code we're
    // sure of, we offer a one-click scan by that code (adding it KEEPS the keyword, which
    // then only ranks the pool — see the server's broaden mode). Only rock-solid codes
    // live here; anything unmatched falls back to generic "add a NAICS/PSC" guidance.
    const CODE_HINTS = [
      { re: /\b(ipad|ipads|tablet|tablets|laptop|laptops|desktop|desktops|computer|computers|workstation|workstations|notebook)\b/i, naics: '334111', psc: '7021', label: 'Computers & tablets' },
      { re: /\b(monitor|monitors|printer|printers|scanner|scanners|peripheral|peripherals)\b/i, naics: '334118', psc: '7025', label: 'Computer peripherals' },
      { re: /\b(software|saas|licen[sc]e|licen[sc]es|licen[sc]ing)\b/i, naics: '513210', label: 'Software' },
      { re: /\b(it services|help ?desk|network|networking|cyber|cybersecurity|information technology)\b/i, naics: '541512', label: 'IT services' },
      { re: /\b(janitorial|custodial|cleaning)\b/i, naics: '561720', label: 'Janitorial' },
      { re: /\b(guard|guards|security services)\b/i, naics: '561612', label: 'Security guards' },
      { re: /\b(base operations|base operating|\bbos\b|facilities support)\b/i, naics: '561210', label: 'Base operations support' },
      { re: /\b(grounds|landscaping|mowing|lawn)\b/i, naics: '561730', label: 'Grounds maintenance' },
      { re: /\b(aircraft parts?|aircraft components?)\b/i, psc: '1560', label: 'Aircraft parts' },
      { re: /\b(construction|renovation)\b/i, naics: '236220', label: 'Commercial construction' },
      { re: /\b(motor vehicles?|trucks?|automobiles?|passenger vehicles?)\b/i, naics: '336110', label: 'Motor vehicles' }
    ];
    function codeHintFor(q) { const s = String(q || ''); return CODE_HINTS.find(h => h.re.test(s)) || null; }
    // Chip buttons that add the code and re-run (data-suggest-* is wired in the list handler).
    function suggestionChips(h) {
      if (!h) return '';
      const chips = [];
      if (h.naics) chips.push(`<button type="button" class="market-example" data-suggest-naics="${escAttr(h.naics)}">NAICS ${esc(h.naics)} · ${esc(h.label)}</button>`);
      if (h.psc) chips.push(`<button type="button" class="market-example" data-suggest-psc="${escAttr(h.psc)}">PSC ${esc(h.psc)} · ${esc(h.label)}</button>`);
      return `<div class="market-examples">${chips.join('')}</div>`;
    }
    // The in-results note shown after a title-scoped (keyword, no code) search.
    function titleNoteHTML(q) {
      const h = codeHintFor(q);
      const tail = h
        ? ' Most awards and closed notices are titled differently. Scan the full market by code:'
        : ' Add a NAICS or PSC code for a full scan across awards and closed notices.';
      return `<div class="market-note"><span>Keyword matched notice <strong>titles</strong> only.${tail}</span>${suggestionChips(h)}</div>`;
    }
    // The in-results note shown after a broaden search (code defines the set, keyword
    // ranks it). keywordHits distinguishes "N ranked first" from "none matched — by
    // date", so we never claim relevance ranking the pool didn't actually produce.
    function broadenNoteHTML(q, data) {
      const hits = Number(data && data.keywordHits);
      if (q && Number.isFinite(hits) && hits === 0) {
        return `<div class="market-note market-note-soft">No notice in this code's pool matched <strong>“${esc(q)}”</strong>, so results are ordered by date. Clear the keyword or refine it to rank by relevance.</div>`;
      }
      const ranked = (q && Number.isFinite(hits) && hits > 0)
        ? `, with ${hits.toLocaleString()} keyword-relevant ${hits === 1 ? 'notice' : 'notices'} ranked first`
        : '';
      return `<div class="market-note market-note-soft">Showing the full market for this code${ranked}, including awards and closed notices.</div>`;
    }

    /* ── PIN-TO-BOARD ──────────────────────────────────────────────
       A persistent working set of opportunities in localStorage (no
       account, nothing leaves the browser — same model as saved.js).
       This is the spine: pattern summary + FAR Part 10 MR note hang
       off the pinned set in later phases. ───────────────────────── */
    const PIN_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false"><path d="M6.5 3.25h11a1 1 0 0 1 1 1V21l-6.5-3.9L5.5 21V4.25a1 1 0 0 1 1-1Z"/></svg>';
    const BOARD_KEY = 'acqvault_market_board_v1';
    const PIN_FIELDS = ['id', 'title', 'type', 'organization', 'postedDate', 'naicsCode', 'classificationCode', 'setAside', 'awardAmount', 'awardee', 'responseDeadline', 'uiLink', 'solicitationNumber', 'attachments'];
    const boardLoad = () => { try { const a = JSON.parse(localStorage.getItem(BOARD_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
    const boardSave = () => { try { localStorage.setItem(BOARD_KEY, JSON.stringify(board)); } catch (e) { /* private mode / quota: degrade */ } };
    const oppKey = (o) => String((o && (o.id || o.uiLink || o.solicitationNumber || o.title)) || '');
    const isPinned = (k) => board.some(o => oppKey(o) === k);
    const compactForBoard = (o) => { const c = {}; PIN_FIELDS.forEach(f => { if (o[f] != null) c[f] = o[f]; }); return c; };
    let board = boardLoad();
    let lastOppByKey = {};
    let boardBtn = null;
    let trayOpen = false;

    // board tray (slide-in) + backdrop — created once, appended to body
    const boardTray = document.createElement('div');
    boardTray.className = 'market-board-tray';
    boardTray.id = 'market-board-tray';
    boardTray.setAttribute('role', 'dialog');
    boardTray.setAttribute('aria-label', 'Pinned opportunities board');
    boardTray.hidden = true;
    const boardBackdrop = document.createElement('div');
    boardBackdrop.className = 'market-board-backdrop';
    boardBackdrop.hidden = true;
    document.body.appendChild(boardBackdrop);
    document.body.appendChild(boardTray);

    function updateBoardBtn() {
      if (!boardBtn) return;
      const n = board.length;
      boardBtn.innerHTML = `${PIN_SVG}<span>Board</span><span class="market-board-badge">${n}</span>`;
      boardBtn.classList.toggle('has-items', n > 0);
      boardBtn.setAttribute('aria-label', `Open board — ${n} pinned opportunit${n === 1 ? 'y' : 'ies'}`);
    }
    // reflect pinned state on any currently-rendered result cards
    function syncPinUI() {
      list?.querySelectorAll('.market-opp-pin').forEach(b => {
        const on = isPinned(b.dataset.pin);
        b.classList.toggle('pinned', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.setAttribute('aria-label', on ? 'Remove from board' : 'Pin to board');
        b.setAttribute('title', on ? 'Pinned to your board' : 'Pin to your board');
      });
    }
    function togglePin(key) {
      const i = board.findIndex(o => oppKey(o) === key);
      if (i >= 0) board.splice(i, 1);
      else { const item = lastOppByKey[key]; if (!item) return; board.push(compactForBoard(item)); }
      boardSave(); syncPinUI(); updateBoardBtn();
      if (trayOpen) renderBoardTray();
    }
    function removeFromBoard(key) {
      const i = board.findIndex(o => oppKey(o) === key);
      if (i >= 0) { board.splice(i, 1); boardSave(); syncPinUI(); updateBoardBtn(); renderBoardTray(); }
    }
    function clearBoard() { board = []; boardSave(); syncPinUI(); updateBoardBtn(); renderBoardTray(); }
    // Pattern summary over the pinned set — pure client-side counting, no charts.
    // NAICS/PSC chips refine the live search; the rest is read-only.
    function tally(getter) {
      const m = new Map();
      board.forEach(o => { const v = getter(o); if (v) m.set(v, (m.get(v) || 0) + 1); });
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    }
    function patternRow(label, entries, refineKey) {
      if (!entries.length) return '';
      const chips = entries.slice(0, 4).map(([val, ct]) => {
        if (refineKey) return `<button type="button" class="market-pat-chip refine" data-refine="${refineKey}" data-val="${escAttr(val)}" title="Refine search to ${escAttr(val)}">${esc(val)}<span class="market-pat-ct">${ct}</span></button>`;
        return `<span class="market-pat-chip">${esc(val)}<span class="market-pat-ct">${ct}</span></span>`;
      }).join('');
      return `<div class="market-pat-row"><span class="market-pat-label">${esc(label)}</span><span class="market-pat-vals">${chips}</span></div>`;
    }
    function patternsHTML() {
      if (board.length < 2) return '';
      const dates = board.map(o => o.postedDate).filter(Boolean).sort();
      const rows = [
        patternRow('Notice type', tally(o => o.type)),
        patternRow('Top offices', tally(o => o.organization)),
        patternRow('NAICS', tally(o => o.naicsCode), 'naics'),
        patternRow('PSC', tally(o => o.classificationCode), 'psc'),
        patternRow('Set-aside', tally(o => o.setAside))
      ].filter(Boolean);
      if (dates.length) {
        const span = dates.length > 1 ? `${dates[0]} → ${dates[dates.length - 1]}` : dates[0];
        rows.push(`<div class="market-pat-row"><span class="market-pat-label">Posted</span><span class="market-pat-span">${esc(span)}</span></div>`);
      }
      if (!rows.length) return '';
      return `<div class="market-patterns"><div class="market-pat-head">Patterns across ${board.length} pinned</div>${rows.join('')}</div>`;
    }
    // ── USASpending.gov: comparable awards + incumbents for the pinned market ──
    // (authoritative award $ + incumbent — SAM notices are a weaker signal). Fetched
    // via our server-side /api/usaspending proxy (CORS + CAC block direct calls).
    let usaData = null;
    let usaState = 'idle'; // idle | loading | ready | empty | error
    let usaSig = '';
    const usaCodes = () => ({ naics: mrDistinct(o => o.naicsCode), psc: mrDistinct(o => o.classificationCode) });
    const usaFmt = (v) => { const n = Number(v); return isFinite(n) ? '$' + Math.round(n).toLocaleString() : '—'; };
    const boardSig = () => { const c = usaCodes(); return c.naics.slice().sort().join(',') + '|' + c.psc.slice().sort().join(','); };
    function paintUsa() { const el = document.getElementById('market-usa'); if (el) el.innerHTML = usaInnerHTML(); }
    async function loadUsa() {
      const c = usaCodes();
      if (!c.naics.length && !c.psc.length) { usaState = 'idle'; paintUsa(); return; }
      const sig = boardSig();
      if (sig === usaSig && (usaState === 'ready' || usaState === 'empty')) { paintUsa(); return; }
      usaSig = sig; usaState = 'loading'; paintUsa();
      try {
        const r = await fetch('/api/usaspending', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ naics: c.naics, psc: c.psc, years: 3 }) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'USASpending request failed');
        usaData = data;
        usaState = (data.awards && data.awards.length) ? 'ready' : 'empty';
      } catch (e) { usaState = 'error'; }
      paintUsa();
    }
    function usaInnerHTML() {
      const head = `<div class="market-usa-head">Incumbents &amp; recent awards <span class="market-usa-src">USASpending.gov</span></div>`;
      if (usaState === 'loading') return head + '<div class="market-usa-msg">Loading award history…</div>';
      if (usaState === 'error') return head + '<div class="market-usa-msg">Award history unavailable right now.</div>';
      if (usaState === 'empty') return head + '<div class="market-usa-msg">No contract awards found for these NAICS/PSC in the last 3 FY.</div>';
      if (usaState !== 'ready' || !usaData) return '';
      const recips = (usaData.recipients || []).map(r => `<div class="market-usa-recip"><span class="market-usa-name">${esc(r.name)}</span><span class="market-usa-amt">${usaFmt(r.total)}${r.count ? ` <span class="market-usa-ct">${r.count} award${r.count === 1 ? '' : 's'}</span>` : ''}</span></div>`).join('');
      const awards = (usaData.awards || []).slice(0, 5).map(a => `<a class="market-usa-award" href="${escAttr(a.link)}" target="_blank" rel="noopener"><span class="market-usa-aw-top"><span class="market-usa-name">${esc(a.recipient || '—')}</span><span class="market-usa-amt">${usaFmt(a.amount)}</span></span><span class="market-usa-aw-sub">${esc(a.agency || '')}${a.start ? ' · ' + esc(a.start) : ''}</span></a>`).join('');
      const recLbl = usaData.recipientsScope === 'market' ? 'Top recipients in this market (by total obligated $)' : 'Top recipients by obligated $';
      return `<div class="market-usa-head">Incumbents &amp; recent awards <span class="market-usa-src">USASpending · last ${usaData.years} FY</span></div>`
        + `<div class="market-usa-lbl">${recLbl}</div>${recips}`
        + `<div class="market-usa-lbl">Largest recent awards</div>${awards}`;
    }
    // MR note section — historical awards + incumbents (only when data loaded)
    function usaNoteHTML() {
      if (usaState !== 'ready' || !usaData || !(usaData.awards || []).length) return '';
      const recips = (usaData.recipients || []).map(r => `<span class="chip">${esc(r.name)} <b>${esc(usaFmt(r.total))}</b></span>`).join('');
      const rows = (usaData.awards || []).slice(0, 8).map(a => `<tr><td><div class="t-title">${esc(a.recipient || '—')}</div><div class="t-org">${esc(a.agency || '')}${a.subAgency ? ' · ' + esc(a.subAgency) : ''}</div></td><td class="t-mono">${esc(a.start || '')}</td><td class="t-award">${esc(usaFmt(a.amount))}</td><td class="t-mono">${esc(a.type || '')}</td></tr>`).join('');
      return `<div class="sec"><div class="sec-eyebrow"><span class="sec-title">Incumbents &amp; historical awards</span></div>
        <div class="pat"><div class="pat-row"><div class="pat-k">Top recipients</div><div class="pat-v">${recips}</div></div></div>
        <table style="margin-top:10px"><thead><tr><th style="width:44%">Recipient / awarding agency</th><th style="width:16%">Start</th><th style="width:20%">Obligated</th><th style="width:20%">Type</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="foot" style="margin-top:8px;border:none;padding:0;">Source: USASpending.gov (FPDS) — top contract awards by obligated amount, last ${usaData.years} FY. Authoritative for award $ and incumbent; SAM notices above are a weaker signal for award value.</div></div>`;
    }
    // ── CONTRACT VEHICLES — "what can I already order against?" ─────────────
    // Two lanes: (1) live IDV discovery via /api/vehicles (USASpending child-order
    // grouping — ranks vehicles by actual recent ordering; agency count shows
    // multi-agency use in practice), and (2) the curated named-vehicle directory
    // (assets/vehicles.json — ordering model, DPA, access fee, sunset dates, all
    // from official sponsor pages; facts we could not verify are omitted).
    let vehData = null, vehState = 'idle', vehSig = '';
    let vehDir = null, vehDirPromise = null;
    let vehShowAll = false, vehFilter = ''; // "Browse all vehicles" mode inside the tray
    // Codes: what the user SEARCHED wins; fall back to the pinned board's codes.
    function vehCodes() {
      const f = currentFilters();
      const naics = f.naics ? [f.naics] : mrDistinct(o => o.naicsCode);
      const psc = f.psc ? [f.psc] : mrDistinct(o => o.classificationCode);
      return { naics, psc };
    }
    function loadVehDir() {
      if (vehDir) return Promise.resolve(vehDir);
      if (!vehDirPromise) {
        vehDirPromise = fetch('/assets/vehicles.json?v=7').then(r => r.ok ? r.json() : null)
          .then(d => {
            // Owner rule: a closed vehicle is never listed. refresh.py prunes the file, but
            // only when it runs; this enforces the rule on the day the window closes. A
            // 'pending' vehicle with an ordering_start opens itself the same way.
            const today = new Date().toLocaleDateString('en-CA');
            if (d && Array.isArray(d.vehicles)) {
              d.vehicles = d.vehicles.filter(v => !v.ordering_end || v.ordering_end >= today);
              for (const v of d.vehicles) if (v.ordering === 'pending' && v.ordering_start && v.ordering_start <= today) v.ordering = 'direct';
            }
            vehDir = d; return d;
          }).catch(() => null);
      }
      return vehDirPromise;
    }
    // Match directory entries to the market: NAICS/PSC prefix tags + query keywords.
    function vehDirMatches(codes) {
      if (!vehDir || !Array.isArray(vehDir.vehicles)) return { matched: [], always: [] };
      const q = ((query?.value || '') + '').toLowerCase();
      const score = (v) => {
        const t = v.tags || {};
        let s = 0;
        (t.naics || []).forEach(p => codes.naics.forEach(c => { if (c.startsWith(p) || p.startsWith(c)) s += Math.min(p.length, c.length); }));
        (t.psc || []).forEach(p => codes.psc.forEach(c => { if (c.startsWith(p) || p.startsWith(c)) s += Math.min(p.length, c.length) * 2; }));
        (t.kw || []).forEach(k => { if (q && q.includes(k)) s += 3; });
        return s;
      };
      const scored = vehDir.vehicles.filter(v => !(v.tags && v.tags.always))
        .map(v => ({ v, s: score(v) })).filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s).slice(0, 6).map(x => x.v);
      const always = vehDir.vehicles.filter(v => v.tags && v.tags.always);
      return { matched: scored, always };
    }
    const VEH_MODEL = {
      'direct': ['Direct ordering', 'veh-direct'],
      'direct-dpa': ['Direct · DPA required', 'veh-dpa'],
      'assisted': ['Assisted — sponsor places the order', 'veh-assisted'],
      'restricted': ['Restricted community', 'veh-restricted'],
      'pending': ['Not yet open', 'veh-pending'],
      'closed': ['Ordering closed', 'veh-closed']
    };
    function vehSunset(iso) {
      if (!iso) return null;
      const days = Math.floor((new Date(iso) - Date.now()) / 86400000);
      if (days < 0) return { cls: 'veh-closed', txt: 'ordering closed ' + iso };
      if (days <= 180) return { cls: 'veh-sunsetting', txt: 'ordering ends ' + iso };
      return { cls: '', txt: 'ordering to ' + iso };
    }
    /* selftest:veh-closing — pure; features/widgets-selftest.mjs extracts and asserts this block */
    // Whole calendar days from the viewer's local today to an ISO ordering_end (YYYY-MM-DD).
    // Both sides become UTC midnights of their calendar dates, so DST and timezone never shift the count.
    // The end date is inclusive (orderable that day): today → 0, tomorrow → 1, yesterday → -1.
    function vehDaysLeft(iso, now) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
      if (!m) return null;
      const d = now || new Date();
      return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    }
    // 90 days ≈ one quarter: about the lead time to compete and award an order under
    // fair opportunity (RFO 16.505) before the window shuts. Beyond that the existing
    // "ordering ends" date badge (≤180 days) already carries the signal.
    const VEH_CLOSING_DAYS = 90;
    function vehClosingSoon(iso, now) {
      const n = vehDaysLeft(iso, now);
      return n != null && n >= 0 && n <= VEH_CLOSING_DAYS ? n : null;
    }
    // Comparator: closing-soon first (soonest first); 0 otherwise, so a stable sort keeps the existing order.
    function vehClosingCmp(a, b, now) {
      const x = vehClosingSoon(a.ordering_end, now), y = vehClosingSoon(b.ordering_end, now);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return x - y;
    }
    /* /selftest:veh-closing */
    function vehDirBadge(v) {
      const n = vehClosingSoon(v.ordering_end);
      if (n != null) return `<span class="veh-badge veh-closing" title="Ordering ends ${escAttr(v.ordering_end)}">${n === 0 ? 'Closes today' : `Closing in ${n} day${n === 1 ? '' : 's'}`}</span>`;
      const sun = vehSunset(v.ordering_end);
      return sun && sun.cls ? `<span class="veh-badge ${sun.cls}">${esc(sun.txt)}</span>` : '';
    }
    function paintVeh() { const el = document.getElementById('market-veh'); if (el) el.innerHTML = vehInnerHTML(); }
    async function loadVeh() {
      const c = vehCodes();
      loadVehDir().then(paintVeh); // directory renders as soon as it arrives (browse-all needs it even with no codes)
      if (!c.naics.length && !c.psc.length) { vehState = 'idle'; paintVeh(); return; }
      const sig = c.naics.slice().sort().join(',') + '|' + c.psc.slice().sort().join(',');
      if (sig === vehSig && (vehState === 'ready' || vehState === 'empty')) { paintVeh(); return; }
      vehSig = sig; vehState = 'loading'; paintVeh();
      try {
        const r = await fetch('/api/usaspending', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'vehicles', naics: c.naics, psc: c.psc }) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Vehicle discovery failed');
        vehData = data;
        vehState = (data.vehicles && data.vehicles.length) ? 'ready' : 'empty';
      } catch (e) { vehState = 'error'; }
      paintVeh();
    }
    function vehLiveRow(v) {
      const name = (v.desc || '').replace(/^IGF::[A-Z]+::IGF\s*/i, '').trim() || v.piid || 'Vehicle';
      const sun = vehSunset(v.lastOrder);
      const badges = [
        v.typeLabel ? `<span class="veh-badge">${esc(v.typeLabel)}</span>` : '',
        v.orderingAgencies > 1 ? `<span class="veh-badge veh-multi">${v.orderingAgencies} agencies ordering</span>` : '',
        sun ? `<span class="veh-badge ${sun.cls}">${esc(sun.txt)}</span>` : ''
      ].filter(Boolean).join('');
      const sub = [v.piid, v.agency, v.recipient].filter(Boolean).join(' · ');
      const act = v.recentOrders ? `${v.recentOrders} order${v.recentOrders === 1 ? '' : 's'} · ${usaFmt(v.recentObligated)} (2 yrs)` : 'No recent orders sampled';
      return `<a class="veh-row" href="${escAttr(v.link)}" target="_blank" rel="noopener">
        <span class="veh-row-top"><span class="veh-name">${esc(name.length > 90 ? name.slice(0, 88) + '…' : name)}</span></span>
        <span class="veh-row-sub">${esc(sub)}</span>
        <span class="veh-row-foot">${badges}<span class="veh-act">${esc(act)}</span></span></a>`;
    }
    function vehDirRow(v) {
      const model = VEH_MODEL[v.ordering] || ['', ''];
      return `<a class="veh-row veh-dirrow" href="${escAttr(v.url)}" target="_blank" rel="noopener">
        <span class="veh-row-top"><span class="veh-name">${esc(v.name)}</span>${v.bic === true ? '<span class="veh-badge veh-bic">BIC</span>' : ''}</span>
        <span class="veh-row-sub">${esc(v.sponsor)} · ${esc(v.type)}${v.fee ? ' · ' + esc(v.fee) : ''}</span>
        <span class="veh-row-foot"><span class="veh-badge ${model[1]}">${esc(model[0])}</span>${vehDirBadge(v)}</span></a>`;
    }
    // Full-detail row for the browse-all view: adds the scope + status lines.
    function vehDirRowFull(v) {
      const model = VEH_MODEL[v.ordering] || ['', ''];
      return `<a class="veh-row veh-dirrow" href="${escAttr(v.url)}" target="_blank" rel="noopener">
        <span class="veh-row-top"><span class="veh-name">${esc(v.name)}</span>${v.bic === true ? '<span class="veh-badge veh-bic">BIC</span>' : ''}</span>
        <span class="veh-row-sub">${esc(v.sponsor)} · ${esc(v.type)}${v.fee ? ' · ' + esc(v.fee) : ''}</span>
        <span class="veh-row-scope">${esc(v.scope || '')}</span>
        ${v.status ? `<span class="veh-row-scope veh-row-status">${esc(v.status)}</span>` : ''}
        <span class="veh-row-foot"><span class="veh-badge ${model[1]}">${esc(model[0])}</span>${vehDirBadge(v)}</span></a>`;
    }
    // "Browse all vehicles" — the whole directory, in the tray, grouped and filterable.
    function vehAllListHTML() {
      const all = (vehDir && vehDir.vehicles) || [];
      const q = vehFilter.trim().toLowerCase();
      const hit = (v) => !q || [v.name, v.sponsor, v.type, v.scope, v.status, (v.tags && (v.tags.kw || []).join(' '))].join(' ').toLowerCase().includes(q);
      // Closed vehicles are never listed (owner rule) — the directory carries only
      // orderable vehicles plus pre-award successors a CO should plan around.
      const open = (v) => v.ordering !== 'closed' && v.ordering !== 'pending';
      const groups = [
        ['Government-wide', all.filter(v => v.audience === 'gov-wide' && open(v) && hit(v))],
        ['DoD & service-specific', all.filter(v => v.audience !== 'gov-wide' && open(v) && hit(v))],
        ['On the horizon (pre-award)', all.filter(v => v.ordering === 'pending' && hit(v))]
      ];
      const blocks = groups.filter(([, list]) => list.length).map(([label, list]) =>
        `<div class="market-usa-lbl">${esc(label)} (${list.length})</div>` +
        list.slice().sort((a, b) => vehClosingCmp(a, b) || a.name.localeCompare(b.name)).map(vehDirRowFull).join('')
      ).join('');
      return blocks || '<div class="market-usa-msg">No vehicles match that filter.</div>';
    }
    function vehAllHTML() {
      const n = (vehDir && vehDir.vehicles || []).length;
      return `<div class="market-usa-head">All contract vehicles <span class="market-usa-src">${n} tracked · verified ${esc((vehDir && vehDir.verified_as_of) || '')}</span></div>
        <button type="button" class="veh-all-back" data-veh-back>← Back to this market</button>
        <input type="text" class="veh-all-filter" id="veh-all-filter" placeholder="Filter — name, sponsor, scope (e.g. cloud, 8(a), medical)…" value="${escAttr(vehFilter)}" aria-label="Filter vehicles">
        <div id="veh-all-list">${vehAllListHTML()}</div>
        <div class="veh-note">Ordering rules and fees from official sponsor pages — confirm against the linked ordering guide before relying on them. See RFO Part 8 for required sources and RFO 16.505 for fair opportunity on orders.</div>`;
    }
    function vehInnerHTML() {
      if (vehShowAll && vehDir) return vehAllHTML();
      const c = vehCodes();
      const head = `<div class="market-usa-head">Existing contract vehicles <span class="market-usa-src">USASpending · sponsor pages</span></div>`;
      const allLink = vehDir ? `<button type="button" class="veh-all-link" data-veh-all>Browse all ${(vehDir.vehicles || []).length} contract vehicles →</button>` : '';
      if (!c.naics.length && !c.psc.length) {
        return head + '<div class="market-usa-msg">Search with a NAICS or PSC — or pin notices that carry them — and this panel shows the GWACs, IDIQs, BPAs, and schedules already covering that market: who sponsors them, the access fee, and whether your office can order directly.</div>' + allLink;
      }
      let live = '';
      if (vehState === 'loading') live = '<div class="market-usa-msg">Scanning recent ordering activity…</div>';
      else if (vehState === 'error') live = '<div class="market-usa-msg">Vehicle discovery unavailable right now.</div>';
      else if (vehState === 'empty') live = '<div class="market-usa-msg">No vehicles with recent ordering found for these codes.</div>';
      else if (vehState === 'ready' && vehData) {
        live = `<div class="market-usa-lbl">Where orders are flowing (last 2 yrs)</div>` + (vehData.vehicles || []).slice(0, 6).map(vehLiveRow).join('');
      }
      let dir = '';
      if (vehDir) {
        const m = vehDirMatches(c);
        // Relevance picks the top matches; within them, closing-soon floats up (stable sort keeps rank otherwise).
        const rows = m.matched.slice().sort((a, b) => vehClosingCmp(a, b)).map(vehDirRow).join('');
        const always = m.always.slice().sort((a, b) => vehClosingCmp(a, b)).map(vehDirRow).join('');
        if (rows || always) {
          dir = `<div class="market-usa-lbl">Named vehicles that may fit</div>${rows}${always ? `<div class="market-usa-lbl">Always available</div>${always}` : ''}${allLink}
            <div class="veh-note">Ordering rules and fees from official sponsor pages, verified ${esc(vehDir.verified_as_of || '')} — confirm against the linked ordering guide before relying on them. See RFO Part 8 for required sources and RFO 16.505 for fair opportunity on orders.</div>`;
        } else {
          dir = allLink;
        }
      }
      return head + live + dir;
    }

    // ── COMPETITION PROFILE — "how this market buys" (extent competed + set-asides) ──
    let compData = null, compState = 'idle', compSig = '';
    function paintComp() { const el = document.getElementById('market-comp'); if (el) el.innerHTML = compInnerHTML(); }
    async function loadComp() {
      const c = vehCodes();
      if (!c.naics.length && !c.psc.length) { compState = 'idle'; paintComp(); return; }
      const sig = c.naics.slice().sort().join(',') + '|' + c.psc.slice().sort().join(',');
      if (sig === compSig && (compState === 'ready' || compState === 'empty')) { paintComp(); return; }
      compSig = sig; compState = 'loading'; paintComp();
      try {
        const r = await fetch('/api/usaspending', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'competition', naics: c.naics, psc: c.psc }) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Competition profile failed');
        compData = data;
        compState = (data.totalDollars > 0) ? 'ready' : 'empty';
      } catch (e) { compState = 'error'; }
      paintComp();
    }
    const compFmtB = (v) => {
      const n = Number(v) || 0;
      if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
      if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
      return '$' + Math.round(n).toLocaleString();
    };
    function compInnerHTML() {
      const head = `<div class="market-usa-head">How this market buys <span class="market-usa-src">USASpending · last 3 FY</span></div>`;
      if (compState === 'idle') return '';
      if (compState === 'loading') return head + '<div class="market-usa-msg">Profiling competition in this market…</div>';
      if (compState === 'error') return head + '<div class="market-usa-msg">Competition profile unavailable right now.</div>';
      if (compState === 'empty' || !compData) return head + '<div class="market-usa-msg">No obligations found for these codes in the last 3 FY.</div>';
      const d = compData;
      const cPct = d.competed.sharePct, ncPct = d.notCompeted.sharePct;
      const bar = (cPct != null) ? `
        <div class="comp-bar" role="img" aria-label="${cPct}% of labeled dollars competed, ${ncPct}% not competed">
          <span class="comp-bar-c" style="width:${Math.max(2, Math.min(98, cPct))}%"></span>
        </div>
        <div class="comp-bar-legend"><span><i class="comp-dot comp-dot-c"></i>Competed ${cPct}% of $</span><span><i class="comp-dot comp-dot-nc"></i>Not competed ${ncPct}%</span></div>` : '';
      const stats = `<div class="comp-stats">
        <span class="comp-stat"><b>${compFmtB(d.totalDollars)}</b> obligated</span>
        <span class="comp-stat"><b>${(d.totalActions || 0).toLocaleString()}</b> contract actions</span>
        ${d.competed.actionSharePct != null ? `<span class="comp-stat"><b>${d.competed.actionSharePct}%</b> of actions competed</span>` : ''}
      </div>`;
      const sa = (d.setAsides || []).length
        ? `<div class="market-usa-lbl">Set-aside share of dollars</div><div class="comp-sa">${d.setAsides.map(s => `<span class="comp-sa-chip">${esc(s.label)} <b>${s.sharePct}%</b></span>`).join('')}</div>`
        : '';
      return head + stats + bar + sa + `<div class="veh-note">Shares of obligated dollars over the last 3 fiscal years (competed shares are of extent-labeled dollars). Feeds the competition and set-aside picture for RFO Part 10 research and the Part 19 determination.</div>`;
    }

    // ── RULE-OF-TWO SIGNAL — capable-sources counts from SAM entity registrations ──
    let r2Data = null, r2State = 'idle', r2Sig = '';
    const r2Naics = () => (vehCodes().naics.find(n => String(n).replace(/[^0-9]/g, '').length === 6) || '');
    function paintR2() { const el = document.getElementById('market-r2'); if (el) el.innerHTML = r2InnerHTML(); }
    async function loadR2() {
      const naics = r2Naics();
      if (!naics) { r2State = 'idle'; paintR2(); return; }
      if (naics === r2Sig && (r2State === 'ready' || r2State === 'limited')) { paintR2(); return; }
      r2Sig = naics; r2State = 'loading'; paintR2();
      try {
        // GET so the edge cache holds the result (POST is never edge-cached)
        const r = await fetch('/api/market-research?mode=sources&naics=' + encodeURIComponent(naics));
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'lookup failed');
        r2Data = data;
        r2State = data.limited || data.configured === false ? 'limited' : (data.smallUnderNaics != null ? 'ready' : 'limited');
      } catch (e) { r2State = 'error'; }
      paintR2();
    }
    function r2InnerHTML() {
      const naics = r2Naics();
      const head = `<div class="market-usa-head">Capable sources — Rule of Two signal <span class="market-usa-src">SAM.gov registrations</span></div>`;
      if (r2State === 'idle') return '';
      if (r2State === 'loading') return head + '<div class="market-usa-msg">Counting registered sources…</div>';
      if (r2State === 'error') return head + `<div class="market-usa-msg">Source lookup unavailable — <a class="r2-link" href="https://dsbs.sba.gov/search/dsp_dsbs.cfm" target="_blank" rel="noopener">search DSBS directly</a>.</div>`;
      if (r2State === 'limited') return head + `<div class="market-usa-msg">${esc((r2Data && r2Data.note) || 'Lookup limited right now.')} <a class="r2-link" href="https://dsbs.sba.gov/search/dsp_dsbs.cfm" target="_blank" rel="noopener">Search DSBS →</a></div>`;
      const d = r2Data;
      const certs = (d.certs || []).filter(c => c.count > 0);
      return head + `
        <div class="r2-head"><span class="r2-num">${Number(d.smallUnderNaics).toLocaleString()}</span>
        <span class="r2-lede">active SAM registrants certify as <b>small</b> under NAICS ${esc(naics)}${d.totalRegistrants != null ? ` (of ${Number(d.totalRegistrants).toLocaleString()} listing this NAICS)` : ''}</span></div>
        ${certs.length ? `<div class="market-usa-lbl">Socioeconomic representations among them</div><div class="comp-sa">${certs.map(c => `<span class="comp-sa-chip">${esc(c.label)} <b>${Number(c.count).toLocaleString()}</b></span>`).join('')}</div>` : ''}
        <div class="veh-note">Registration signals — but does not prove — capability. Confirm through sources sought, <a class="r2-link" href="https://dsbs.sba.gov/search/dsp_dsbs.cfm" target="_blank" rel="noopener">DSBS</a>, and market outreach before the RFO Part 19 set-aside determination.</div>`;
    }
    // ── FAR/RFO Part 10 market research note (client-side print-to-PDF, CAC-safe) ──
    const mrDistinct = (getter) => [...new Set(board.map(getter).filter(Boolean))];
    const mrSpan = () => { const d = board.map(o => o.postedDate).filter(Boolean).sort(); return d.length ? (d.length > 1 ? `${d[0]} → ${d[d.length - 1]}` : d[0]) : '—'; };
    const mrAwardText = (o) => { const amt = fmtAmount(o.awardAmount); const head = amt || (o.awardAmount ? 'Awarded' : ''); return [head, o.awardee || ''].filter(Boolean).join(' · '); };
    const MRCSS = `
      @font-face{font-family:'Source Serif 4';src:url('/assets/fonts/source-serif4-latin.woff2') format('woff2');font-weight:400 900;font-display:swap;}
      @font-face{font-family:'Inter';src:url('/assets/fonts/inter-latin.woff2') format('woff2');font-weight:400 800;font-display:swap;}
      @font-face{font-family:'IBM Plex Mono';src:url('/assets/fonts/ibm-plex-mono-latin.woff2') format('woff2');font-weight:400;font-display:swap;}
      @font-face{font-family:'IBM Plex Mono';src:url('/assets/fonts/ibm-plex-mono-sb-latin.woff2') format('woff2');font-weight:600;font-display:swap;}
      :root{--brass:#87651c;--brass-ink:#5e4715;--brass-bg:#fbf6e8;--brass-line:rgba(154,115,32,.40);--navy:#0f2540;--ink:#13151b;--ink2:#262a31;--muted:#5e5d66;--muted2:#6f6c74;--off:#f7f6f2;--line:#d9d4c7;--line2:#e8e5de;--ink3:#474c55;}
      @page{size:Letter;margin:0.7in 0.72in;}
      *{box-sizing:border-box;} html,body{margin:0;padding:0;}
      body{font-family:'Inter',system-ui,sans-serif;color:var(--ink2);font-size:10.5px;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact;background:#fff;}
      .toolbar{position:sticky;top:0;display:flex;align-items:center;gap:12px;background:var(--navy);color:#fff;padding:10px 16px;font-size:12px;}
      .toolbar button{background:var(--brass);color:#fff;border:none;border-radius:8px;padding:8px 14px;font-weight:700;font-size:12px;cursor:pointer;}
      .toolbar span{color:rgba(255,255,255,.75);}
      .wrap{max-width:7.2in;margin:0 auto;padding:26px 6px;}
      .mast{display:flex;align-items:center;justify-content:space-between;padding-bottom:11px;border-bottom:2px solid var(--brass);}
      .mast-left{display:flex;align-items:center;gap:9px;} .mast-mark{width:30px;height:30px;display:block;flex-shrink:0;}
      .mast-name{font-weight:800;font-size:15px;letter-spacing:-0.03em;color:var(--ink);} .mast-name span{color:var(--brass-ink);}
      .mast-right{text-align:right;font-size:8px;font-weight:800;letter-spacing:0.16em;text-transform:uppercase;color:var(--muted2);line-height:1.5;}
      .doc-title{font-family:'Source Serif 4',serif;font-weight:800;font-size:27px;line-height:1.08;letter-spacing:-0.015em;color:var(--ink);margin:18px 0 3px;}
      .doc-sub{font-size:11px;color:var(--muted);font-weight:600;} .doc-sub b{color:var(--brass-ink);font-weight:700;}
      .meta{display:grid;grid-template-columns:1fr 1fr;gap:0 26px;margin:16px 0 4px;border:1px solid var(--line2);border-radius:9px;overflow:hidden;}
      .meta-cell{padding:8px 13px;border-top:1px solid var(--line2);} .meta-cell:nth-child(1),.meta-cell:nth-child(2){border-top:none;}
      .meta-k{font-size:7.5px;font-weight:800;letter-spacing:0.13em;text-transform:uppercase;color:var(--muted2);margin-bottom:2px;}
      .meta-v{font-size:11px;color:var(--ink);font-weight:600;} .meta-v.mono{font-family:'IBM Plex Mono',monospace;font-weight:400;font-size:10px;letter-spacing:-0.01em;}
      .sec{margin-top:20px;break-inside:avoid;}
      .sec-eyebrow{display:flex;align-items:center;gap:8px;margin-bottom:9px;}
      .sec-num{font-family:'IBM Plex Mono',monospace;font-weight:600;font-size:9px;color:#fff;background:var(--navy);border-radius:5px;padding:2px 6px;}
      .sec-title{font-family:'Source Serif 4',serif;font-weight:700;font-size:15px;color:var(--ink);letter-spacing:-0.01em;}
      .pat{border:1px solid var(--brass-line);border-radius:9px;overflow:hidden;}
      .pat-row{display:flex;gap:12px;align-items:baseline;padding:8px 14px;border-top:1px solid rgba(135,101,28,.14);} .pat-row:first-child{border-top:none;}
      .pat-k{flex:0 0 118px;font-size:8px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:var(--muted2);}
      .pat-v{flex:1;display:flex;flex-wrap:wrap;gap:6px;}
      .chip{display:inline-flex;align-items:baseline;gap:5px;font-size:9.5px;font-weight:600;color:var(--ink2);background:#fff;border:1px solid var(--line);border-radius:20px;padding:2px 9px;}
      .chip b{font-family:'IBM Plex Mono',monospace;font-weight:600;color:var(--brass-ink);font-size:8.5px;}
      .pat-span{font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--ink2);}
      table{width:100%;border-collapse:collapse;margin-top:2px;font-size:9.5px;}
      thead th{text-align:left;font-size:7.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--muted2);padding:0 8px 6px;border-bottom:1.5px solid var(--brass-line);}
      tbody td{padding:8px;border-bottom:1px solid var(--line2);vertical-align:top;} tbody tr{break-inside:avoid;}
      .t-type{font-size:7.5px;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;color:var(--brass-ink);white-space:nowrap;}
      .t-title{font-weight:700;color:var(--ink);line-height:1.3;} .t-org{color:var(--muted);font-size:9px;margin-top:1px;}
      .t-mono{font-family:'IBM Plex Mono',monospace;font-size:8.5px;color:var(--ink2);white-space:nowrap;}
      .t-award{font-family:'IBM Plex Mono',monospace;font-weight:600;color:var(--brass-ink);font-size:9px;margin-top:2px;} .t-muted{color:var(--muted2);}
      .narr{border:1px solid var(--brass-line);border-left:3px solid var(--brass-ink);border-radius:9px;padding:12px 15px;background:#fff;}
      .narr p{font-size:10.5px;line-height:1.66;color:var(--ink2);margin:0 0 8px;} .narr p:last-child{margin-bottom:0;}
      .narr-hint{font-size:8.5px;font-style:italic;color:var(--muted2);margin-top:5px;}
      .prompt{font-size:9.5px;color:var(--muted);font-style:italic;margin-bottom:9px;}
      .rl{border-bottom:1px solid var(--line);height:22px;}
      .signoff{display:flex;gap:34px;margin-top:16px;break-inside:avoid;}
      .so-cell{flex:1;} .so-k{font-size:7.5px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted2);margin-bottom:16px;} .so-line{border-bottom:1px solid var(--ink3);}
      .guide{margin-top:20px;background:var(--brass-bg);border:1px solid var(--brass-line);border-radius:9px;padding:11px 14px;break-inside:avoid;}
      .guide-k{font-size:8px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:var(--brass-ink);margin-bottom:4px;}
      .guide-t{font-size:10px;color:var(--ink2);line-height:1.55;} .guide-t a{color:var(--brass-ink);text-decoration:none;font-weight:700;font-family:'IBM Plex Mono',monospace;font-size:9px;}
      .foot{margin-top:22px;padding-top:10px;border-top:1px solid var(--line2);font-size:8px;color:var(--muted2);line-height:1.55;} .foot b{color:var(--muted);}
      @media print{.no-print{display:none!important;} .wrap{padding:0;max-width:none;}}
    `;
    const MRMARK = '<svg class="mast-mark" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect x="3" y="3" width="94" height="94" rx="20" fill="#0f2540"/><rect x="11" y="11" width="78" height="78" rx="14" fill="none" stroke="#87651c" stroke-width="2"/><circle cx="50" cy="50" r="24" fill="none" stroke="#e4c477" stroke-width="3.5"/><g stroke="#e4c477" stroke-width="4" stroke-linecap="round"><line x1="50" y1="29" x2="50" y2="39"/><line x1="50" y1="71" x2="50" y2="61"/><line x1="29" y1="50" x2="39" y2="50"/><line x1="71" y1="50" x2="61" y2="50"/></g><circle cx="50" cy="50" r="6" fill="#e4c477"/></svg>';
    // ── Narrative summary — deterministic sentences computed from the pinned
    // set + loaded award data (no AI, no paraphrase of reg text). Written to be
    // lifted straight into the "results of market research" section of an MR
    // report: factual counts first, one measured reading of the competitive
    // signal, and a verify-before-filing close.
    function mrNarrative() {
      const n = board.length;
      if (!n) return [];
      const q = (query?.value || '').trim();
      const today = new Date().toISOString().slice(0, 10);
      const winSel = $('#market-window-select');
      const winTxt = winSel && winSel.options[winSel.selectedIndex] ? winSel.options[winSel.selectedIndex].text.toLowerCase() : '';
      const listTop = (entries, k) => entries.slice(0, k).map(([v, c]) => `${v} (${c})`).join(', ');
      const noun = (c, s, p) => `${c} ${c === 1 ? s : p}`;
      const paras = [];
      const types = tally(o => o.type), offices = tally(o => o.organization);
      const naics = mrDistinct(o => o.naicsCode), pscs = mrDistinct(o => o.classificationCode);
      // 1 — scope & method
      let p1 = `Market research was conducted on ${today} using SAM.gov opportunity data${winTxt ? `, covering the ${winTxt}` : ''}${q ? `, for “${q}”` : ''}. `;
      p1 += `${noun(n, 'comparable notice was', 'comparable notices were')} reviewed in detail${mrSpan() !== '—' ? ` (postings ${mrSpan()})` : ''}`;
      const scope = [];
      if (naics.length) scope.push(`NAICS ${naics.slice(0, 4).join(', ')}`);
      if (pscs.length) scope.push(`PSC ${pscs.slice(0, 4).join(', ')}`);
      p1 += scope.length ? `, concentrated in ${scope.join(' and ')}.` : '.';
      paras.push(p1);
      // 2 — who is buying, and how
      const bits = [];
      if (types.length) bits.push(`Notice activity comprises ${listTop(types, 5)}${types.length > 5 ? ', among others' : ''}`);
      if (offices.length) bits.push(offices.length === 1
        ? `all issued by ${offices[0][0]}`
        : `issued by ${offices.length} buying offices, led by ${offices[0][0]} (${offices[0][1]} of ${n})`);
      if (bits.length) paras.push(bits.join(', ') + '.');
      // 3 — competitive / set-aside signal
      const saEntries = tally(o => o.setAside);
      const saCount = board.filter(o => (o.setAside || '').trim()).length;
      if (saCount) {
        const pct = Math.round(100 * saCount / n);
        paras.push(`${noun(saCount, 'notice', 'notices')} of the ${n} reviewed (${pct}%) carried a set-aside designation — ${listTop(saEntries, 3)} — indicating established small-business participation in this market. See RFO Part 19 for the set-aside determination.`);
      } else {
        paras.push(`None of the reviewed notices carried a set-aside designation; the set-aside determination under RFO Part 19 should rest on capable-source research beyond these postings.`);
      }
      // 4 — incumbency, when the award data is on screen
      if (usaState === 'ready' && usaData && (usaData.recipients || []).length) {
        const recs = usaData.recipients || [];
        const total = recs.reduce((s, r) => s + (Number(r.total) || 0), 0);
        const cnt = recs.reduce((s, r) => s + (Number(r.count) || 0), 0);
        const top = recs[0];
        const share = total > 0 ? Math.round(100 * (Number(top.total) || 0) / total) : 0;
        paras.push(`Historical award data (USASpending.gov, last ${usaData.years} fiscal years) shows ${cnt ? noun(cnt, 'award', 'awards') + ' across ' : ''}the top ${noun(recs.length, 'recipient', 'recipients')} totaling ${usaFmt(total)}; ${top.name} leads at ${usaFmt(top.total)}${share ? ` (${share}% of that total)` : ''}. Award history is the stronger incumbency signal; the notices above are the demand signal.`);
      }
      // 4b — how the market buys, when the competition profile is on screen
      if (compState === 'ready' && compData && compData.competed.sharePct != null) {
        const cd = compData;
        const saTxt = (cd.setAsides || []).slice(0, 3).map(s => `${s.label} ${s.sharePct}%`).join(', ');
        paras.push(`Competition profile (USASpending.gov/FPDS, last 3 FY): of ${compFmtB(cd.totalDollars)} obligated across ${(cd.totalActions || 0).toLocaleString()} contract actions in this market, ${cd.competed.sharePct}% of extent-labeled dollars were competitively awarded${cd.competed.actionSharePct != null ? ` (${cd.competed.actionSharePct}% of actions)` : ''}.${saTxt ? ` Set-aside share of dollars: ${saTxt}.` : ''}`);
      }
      // 4c — capable-sources signal, when the Rule-of-Two lookup succeeded
      if (r2State === 'ready' && r2Data && r2Data.smallUnderNaics != null) {
        const certTxt = (r2Data.certs || []).filter(c => c.count > 0).map(c => `${c.label} ${Number(c.count).toLocaleString()}`).join(', ');
        paras.push(`Capable-sources signal (SAM.gov registrations): ${Number(r2Data.smallUnderNaics).toLocaleString()} active registrants certify as small under NAICS ${r2Data.naics}${certTxt ? `, including ${certTxt}` : ''}. Registration signals capability but does not establish it — the RFO Part 19 determination should rest on sources-sought responses and market outreach.`);
      }
      // 5 — existing vehicles, when discovery has run
      if (vehState === 'ready' && vehData && (vehData.vehicles || []).length) {
        const vs = vehData.vehicles || [];
        const active = vs.filter(v => v.orderingAgencies > 1).length;
        const top = vs[0];
        const topName = (top.desc || top.piid || 'the leading vehicle').replace(/^IGF::[A-Z]+::IGF\s*/i, '').slice(0, 70);
        paras.push(`Existing contract vehicles were considered (RFO Part 8; fair opportunity per RFO 16.505): ${vs.length} vehicle${vs.length === 1 ? '' : 's'} show recent ordering in this market${active ? `, ${active} with multi-agency ordering in practice` : ''}, led by ${topName} (${top.recentOrders} order${top.recentOrders === 1 ? '' : 's'}, ${usaFmt(top.recentObligated)} over the last 2 years). Vehicle access rules and fees should be confirmed with the sponsor before selecting an ordering vehicle.`);
      }
      paras.push('These observations are drawn mechanically from the records itemized below — verify each against the source notice or award record before relying on it in the file.');
      return paras;
    }
    // Competition-profile section for the printable note
    function compNoteHTML() {
      if (compState !== 'ready' || !compData || compData.competed.sharePct == null) return '';
      const d = compData;
      const chips = [
        `<span class="chip">Obligated <b>${esc(compFmtB(d.totalDollars))}</b></span>`,
        `<span class="chip">Actions <b>${(d.totalActions || 0).toLocaleString()}</b></span>`,
        `<span class="chip">Competed $ <b>${d.competed.sharePct}%</b></span>`,
        d.competed.actionSharePct != null ? `<span class="chip">Competed actions <b>${d.competed.actionSharePct}%</b></span>` : ''
      ].filter(Boolean).join('');
      const sa = (d.setAsides || []).map(s => `<span class="chip">${esc(s.label)} <b>${s.sharePct}%</b></span>`).join('');
      return `<div class="sec"><div class="sec-eyebrow"><span class="sec-title">Competition profile</span></div>
        <div class="pat"><div class="pat-row"><div class="pat-k">Market, last 3 FY</div><div class="pat-v">${chips}</div></div>
        ${sa ? `<div class="pat-row"><div class="pat-k">Set-aside $ share</div><div class="pat-v">${sa}</div></div>` : ''}</div>
        <div class="foot" style="margin-top:8px;border:none;padding:0;">Source: USASpending.gov (FPDS) — shares of obligated dollars, last 3 fiscal years; competed shares are of extent-labeled dollars. Supports the competition approach and the RFO Part 19 set-aside determination.</div></div>`;
    }
    // Capable-sources section for the printable note
    function r2NoteHTML() {
      if (r2State !== 'ready' || !r2Data || r2Data.smallUnderNaics == null) return '';
      const certs = (r2Data.certs || []).filter(c => c.count > 0).map(c => `<span class="chip">${esc(c.label)} <b>${Number(c.count).toLocaleString()}</b></span>`).join('');
      return `<div class="sec"><div class="sec-eyebrow"><span class="sec-title">Capable sources — Rule of Two signal</span></div>
        <div class="pat"><div class="pat-row"><div class="pat-k">NAICS ${esc(r2Data.naics)}</div><div class="pat-v"><span class="chip">Small registrants <b>${Number(r2Data.smallUnderNaics).toLocaleString()}</b></span>${r2Data.totalRegistrants != null ? `<span class="chip">All registrants listing this NAICS <b>${Number(r2Data.totalRegistrants).toLocaleString()}</b></span>` : ''}</div></div>
        ${certs ? `<div class="pat-row"><div class="pat-k">Representations</div><div class="pat-v">${certs}</div></div>` : ''}</div>
        <div class="foot" style="margin-top:8px;border:none;padding:0;">Source: SAM.gov Entity Management — active registrations certifying small under this NAICS. Registration signals capability but does not establish it; confirm via sources sought, DSBS, and outreach before the RFO Part 19 determination.</div></div>`;
    }
    // Existing-vehicles section for the printable note
    function vehNoteHTML() {
      const c = vehCodes();
      const hasLive = vehState === 'ready' && vehData && (vehData.vehicles || []).length;
      const m = vehDir ? vehDirMatches(c) : { matched: [], always: [] };
      if (!hasLive && !m.matched.length) return '';
      let rows = '';
      if (hasLive) {
        rows = (vehData.vehicles || []).slice(0, 6).map(v => {
          const name = (v.desc || '').replace(/^IGF::[A-Z]+::IGF\s*/i, '').trim() || v.piid || 'Vehicle';
          const sun = vehSunset(v.lastOrder);
          return `<tr><td><div class="t-title">${esc(name.slice(0, 80))}</div><div class="t-org">${esc([v.piid, v.agency].filter(Boolean).join(' · '))}</div></td><td class="t-mono">${esc(v.typeLabel || '—')}</td><td class="t-mono">${v.recentOrders} · ${esc(usaFmt(v.recentObligated))}</td><td class="t-mono">${v.orderingAgencies > 1 ? v.orderingAgencies + ' agencies' : 'sponsor only'}</td><td class="t-mono">${esc(sun ? sun.txt.replace(/^ordering /, '') : '—')}</td></tr>`;
        }).join('');
      }
      const named = m.matched.slice(0, 5).map(v => {
        const model = (VEH_MODEL[v.ordering] || [''])[0];
        return `<span class="chip">${esc(v.name)} <b>${esc(model)}${v.fee ? ' · ' + esc(v.fee) : ''}</b></span>`;
      }).join('');
      return `<div class="sec"><div class="sec-eyebrow"><span class="sec-title">Existing contract vehicles considered</span></div>
        ${named ? `<div class="pat"><div class="pat-row"><div class="pat-k">Named vehicles</div><div class="pat-v">${named}</div></div></div>` : ''}
        ${rows ? `<table style="margin-top:10px"><thead><tr><th style="width:38%">Vehicle</th><th style="width:12%">Type</th><th style="width:18%">Orders · $ (2 yrs)</th><th style="width:16%">Ordering agencies</th><th style="width:16%">Ordering window</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
        <div class="foot" style="margin-top:8px;border:none;padding:0;">Live vehicle data: USASpending.gov (FPDS) order activity grouped by parent vehicle. Named-vehicle rules from official sponsor pages${vehDir && vehDir.verified_as_of ? `, verified ${esc(vehDir.verified_as_of)}` : ''} — confirm fees, DPA requirements, and ordering eligibility with the sponsor. See RFO Part 8 (required sources) and RFO 16.505 (fair opportunity).</div></div>`;
    }
    function mrHTML() {
      const base = location.origin;
      const q = (query?.value || '').trim();
      const today = new Date().toISOString().slice(0, 10);
      const chipRow = (label, entries) => entries.length ? `<div class="pat-row"><div class="pat-k">${esc(label)}</div><div class="pat-v">${entries.slice(0, 6).map(([v, c]) => `<span class="chip">${esc(v)} <b>${c}</b></span>`).join('')}</div></div>` : '';
      const pats = [chipRow('Notice types', tally(o => o.type)), chipRow('Buying offices', tally(o => o.organization)), chipRow('NAICS observed', tally(o => o.naicsCode)), chipRow('PSC observed', tally(o => o.classificationCode)), chipRow('Set-aside signals', tally(o => o.setAside))].filter(Boolean).join('') + `<div class="pat-row"><div class="pat-k">Posting window</div><div class="pat-v"><span class="pat-span">${esc(mrSpan())}</span></div></div>`;
      const rows = board.map(o => {
        const np = [o.naicsCode || '', o.classificationCode || ''].filter(Boolean).join(' · ') || '—';
        const award = o.awardAmount ? `<div class="t-award">${esc(mrAwardText(o))}</div>` : '';
        return `<tr><td><div class="t-type">${esc(o.type || 'Opportunity')}</div><div class="t-mono t-muted">${esc(o.postedDate || '')}</div></td><td><div class="t-title">${esc(o.title || 'Untitled')}</div><div class="t-org">${esc(o.organization || '')}</div>${award}</td><td class="t-mono">${esc(np)}</td><td>${esc(o.setAside || '—')}</td><td class="t-mono">${esc(o.solicitationNumber || '—')}</td></tr>`;
      }).join('');
      const usaSec = usaNoteHTML();  // present only when award data loaded
      const compSec = compNoteHTML();
      const r2Sec = r2NoteHTML();
      const vehSec = vehNoteHTML();  // present only when vehicle data/matches exist
      const narr = mrNarrative();
      const narrSec = narr.length ? `<div class="sec"><div class="sec-eyebrow"><span class="sec-title">Narrative summary</span></div><div class="narr">${narr.map(p => `<p>${esc(p)}</p>`).join('')}</div><div class="narr-hint no-print">Drafted from the records below — select, copy, and edit to fit the market research report.</div></div>` : '';
      return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><base href="${base}/"><title>AcqVault — Market Research Summary</title><style>${MRCSS}</style></head><body>
        <div class="toolbar no-print"><button data-action="print">⤓ Save as PDF</button><span>Opens your browser's print dialog — choose “Save as PDF.”</span></div>
        <div class="wrap">
          <div class="mast"><div class="mast-left">${MRMARK}<div class="mast-name">Acq<span>Vault</span></div></div><div class="mast-right">Market Research Summary<br>Working file · not an official record</div></div>
          <h1 class="doc-title">Market Research Summary</h1>
          <div class="doc-sub">Prepared in support of <b>RFO Part 10</b> (Market Research) · legacy FAR Part 10</div>
          <div class="meta">
            <div class="meta-cell"><div class="meta-k">Market / requirement</div><div class="meta-v">${esc(q || '—')}</div></div>
            <div class="meta-cell"><div class="meta-k">Prepared</div><div class="meta-v mono">${esc(today)}</div></div>
            <div class="meta-cell"><div class="meta-k">NAICS in scope</div><div class="meta-v mono">${esc(mrDistinct(o => o.naicsCode).join(' · ') || '—')}</div></div>
            <div class="meta-cell"><div class="meta-k">PSC in scope</div><div class="meta-v mono">${esc(mrDistinct(o => o.classificationCode).join(' · ') || '—')}</div></div>
            <div class="meta-cell"><div class="meta-k">Posting window reviewed</div><div class="meta-v mono">${esc(mrSpan())}</div></div>
            <div class="meta-cell"><div class="meta-k">Notices reviewed</div><div class="meta-v">${board.length} pinned</div></div>
          </div>
          ${narrSec}
          <div class="sec"><div class="sec-eyebrow"><span class="sec-title">Market landscape</span></div><div class="pat">${pats}</div></div>
          <div class="sec"><div class="sec-eyebrow"><span class="sec-title">Comparable notices reviewed</span></div>
            <table><thead><tr><th style="width:15%">Type / posted</th><th style="width:34%">Notice</th><th style="width:16%">NAICS · PSC</th><th style="width:20%">Set-aside</th><th style="width:15%">Notice #</th></tr></thead><tbody>${rows}</tbody></table>
            <div class="foot" style="margin-top:8px;border:none;padding:0;">Source records retrieved from SAM.gov via AcqVault. Open each notice at <b>sam.gov</b> using its notice number for the authoritative file, attachments, and full description.</div>
          </div>
          ${usaSec}
          ${compSec}
          ${r2Sec}
          ${vehSec}
          <div class="guide"><div class="guide-k">Governing guidance</div><div class="guide-t">This market research supports <a href="/rfo/part-10">RFO Part 10</a> (Market Research). Small-business set-asides recur in this market — see <a href="/rfo/part-19">RFO Part 19</a> for the set-aside determination. For commercial-item treatment by PSC, see <a href="/rfo/part-12">RFO Part 12</a>. Existing vehicles: <a href="/rfo/part-8">RFO Part 8</a> and <a href="/?q=16.505">RFO 16.505</a>.</div></div>
          <div class="foot"><b>Generated by AcqVault</b> (acqvault.com) on ${esc(today)} from SAM.gov opportunity data. AcqVault is an <b>unofficial research aid</b> — not legal advice and not an official source. Verify every notice and citation against the official record at sam.gov and the Revolutionary FAR Overhaul before relying on this summary in a contract file.</div>
        </div>
      </body></html>`;
    }
    function mrText() {
      const q = (query?.value || '').trim();
      const patLine = (label, entries) => entries.length ? `  ${label}: ${entries.slice(0, 6).map(([v, c]) => `${v} (${c})`).join(', ')}` : '';
      const L = ['MARKET RESEARCH SUMMARY', 'Prepared in support of RFO Part 10 (Market Research) — working file, not an official record', ''];
      L.push(`Market / requirement: ${q || '—'}`);
      L.push(`NAICS in scope: ${mrDistinct(o => o.naicsCode).join(' · ') || '—'}`);
      L.push(`PSC in scope: ${mrDistinct(o => o.classificationCode).join(' · ') || '—'}`);
      L.push(`Posting window reviewed: ${mrSpan()}`);
      L.push(`Notices reviewed: ${board.length} pinned`);
      L.push(`Prepared: ${new Date().toISOString().slice(0, 10)}`);
      const narr = mrNarrative();
      if (narr.length) { L.push('', 'NARRATIVE SUMMARY'); narr.forEach(p => L.push('  ' + p)); }
      L.push('', 'MARKET LANDSCAPE');
      [['Notice types', tally(o => o.type)], ['Buying offices', tally(o => o.organization)], ['NAICS observed', tally(o => o.naicsCode)], ['PSC observed', tally(o => o.classificationCode)], ['Set-aside signals', tally(o => o.setAside)]].forEach(([l, e]) => { const s = patLine(l, e); if (s) L.push(s); });
      L.push(`  Posting window: ${mrSpan()}`, '', 'COMPARABLE NOTICES REVIEWED');
      board.forEach(o => {
        L.push(`- [${o.type || 'Opportunity'} · ${o.postedDate || ''}] ${o.title || 'Untitled'} — ${o.organization || ''}`);
        const bits = [o.naicsCode && `NAICS ${o.naicsCode}`, o.classificationCode && `PSC ${o.classificationCode}`, o.setAside, o.solicitationNumber && `Notice ${o.solicitationNumber}`].filter(Boolean);
        if (bits.length) L.push('    ' + bits.join(' · '));
        if (o.awardAmount) L.push('    ' + mrAwardText(o));
        if (o.uiLink) L.push('    ' + o.uiLink);
      });
      if (usaState === 'ready' && usaData && (usaData.awards || []).length) {
        L.push('', `INCUMBENTS & HISTORICAL AWARDS (USASpending.gov, last ${usaData.years} FY)`, '  Top recipients by obligated $:');
        (usaData.recipients || []).forEach(r => L.push(`    ${r.name} — ${usaFmt(r.total)}${r.count ? ` (${r.count} award${r.count === 1 ? '' : 's'})` : ''}`));
        L.push('  Largest recent awards:');
        (usaData.awards || []).slice(0, 8).forEach(a => { L.push(`    ${a.recipient || '—'} — ${usaFmt(a.amount)} · ${a.agency || ''} · ${a.start || ''} · ${a.type || ''}`); if (a.link) L.push(`      ${a.link}`); });
        L.push('  Source: USASpending.gov (FPDS) — authoritative for award $ and incumbent; SAM notices are a weaker signal.');
      }
      if (compState === 'ready' && compData && compData.competed.sharePct != null) {
        const cd = compData;
        L.push('', 'COMPETITION PROFILE (USASpending.gov/FPDS, last 3 FY)');
        L.push(`    Obligated: ${compFmtB(cd.totalDollars)} across ${(cd.totalActions || 0).toLocaleString()} contract actions`);
        L.push(`    Competed: ${cd.competed.sharePct}% of extent-labeled dollars${cd.competed.actionSharePct != null ? ` · ${cd.competed.actionSharePct}% of actions` : ''}`);
        (cd.setAsides || []).forEach(s => L.push(`    Set-aside — ${s.label}: ${s.sharePct}% of dollars`));
      }
      if (r2State === 'ready' && r2Data && r2Data.smallUnderNaics != null) {
        L.push('', `CAPABLE SOURCES — RULE OF TWO SIGNAL (SAM.gov, NAICS ${r2Data.naics})`);
        L.push(`    ${Number(r2Data.smallUnderNaics).toLocaleString()} active registrants certify as small under this NAICS${r2Data.totalRegistrants != null ? ` (${Number(r2Data.totalRegistrants).toLocaleString()} total registrants listing this NAICS)` : ''}`);
        (r2Data.certs || []).filter(c => c.count > 0).forEach(c => L.push(`    ${c.label}: ${Number(c.count).toLocaleString()}`));
        L.push('    Registration signals capability but does not establish it — confirm via sources sought/DSBS before the Part 19 determination.');
      }
      if (vehState === 'ready' && vehData && (vehData.vehicles || []).length) {
        L.push('', 'EXISTING CONTRACT VEHICLES CONSIDERED (USASpending.gov order activity, last 2 yrs)');
        (vehData.vehicles || []).slice(0, 6).forEach(v => {
          const name = (v.desc || '').replace(/^IGF::[A-Z]+::IGF\s*/i, '').trim() || v.piid || 'Vehicle';
          const sun = vehSunset(v.lastOrder);
          L.push(`    ${name.slice(0, 80)} — ${v.piid || ''} · ${v.typeLabel || ''} · ${v.recentOrders} orders / ${usaFmt(v.recentObligated)} · ${v.orderingAgencies > 1 ? v.orderingAgencies + ' agencies ordering' : 'sponsor-only ordering'}${sun ? ' · ' + sun.txt : ''}`);
          if (v.link) L.push(`      ${v.link}`);
        });
        const m = vehDir ? vehDirMatches(vehCodes()) : { matched: [] };
        if (m.matched.length) {
          L.push('  Named vehicles that may fit (confirm with sponsor):');
          m.matched.slice(0, 5).forEach(v => L.push(`    ${v.name} — ${(VEH_MODEL[v.ordering] || [''])[0]}${v.fee ? ' · ' + v.fee : ''} · ${v.url}`));
        }
        L.push('  See RFO Part 8 (required sources) and RFO 16.505 (fair opportunity on orders).');
      }
      L.push('', 'GOVERNING GUIDANCE: RFO Part 10 (Market Research); RFO Part 19 (set-asides); RFO Part 12 (commercial by PSC); RFO Part 8 / 16.505 (existing vehicles).', '', `Generated by AcqVault (acqvault.com) on ${new Date().toISOString().slice(0, 10)} from SAM.gov data. Unofficial research aid — verify against the official record before filing.`);
      return L.join('\n');
    }
    function generateMrNote() {
      if (!board.length) return;
      const w = window.open('', '_blank');
      if (!w) { srAnnounceMR('Allow pop-ups to open the report, or use Copy snapshot.'); return; }
      w.document.open(); w.document.write(mrHTML()); w.document.close();
      // The report window doesn't load app.js, so wire its print button from here
      // (keeps the exported doc free of inline handlers for the strict CSP).
      const printBtn = w.document.querySelector('[data-action="print"]');
      if (printBtn) printBtn.addEventListener('click', () => w.print());
    }
    function copyMrNote(btn) {
      const text = mrText();
      const say = (label, msg) => { if (btn) { const o = btn.textContent; btn.textContent = label; setTimeout(() => { btn.textContent = o; }, 1600); } srAnnounceMR(msg); };
      const done = () => say('Copied ✓', 'Snapshot copied'), fail = () => say('Copy failed', 'Copy failed. Select the text and copy it manually.');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fail);
      else { try { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); ok ? done() : fail(); } catch (e) { fail(); } }
    }
    const srAnnounceMR = (msg) => { if (typeof window.srAnnounce === 'function') window.srAnnounce(msg); };
    function boardItemHTML(o) {
      const key = oppKey(o);
      const meta = [o.solicitationNumber, o.naicsCode ? `NAICS ${o.naicsCode}` : '', o.classificationCode ? `PSC ${o.classificationCode}` : '', o.setAside].filter(Boolean);
      return `<div class="market-board-item">
        <button type="button" class="market-board-remove" data-unpin="${escAttr(key)}" aria-label="Remove from board" title="Remove">×</button>
        <div class="market-board-item-type">${esc(o.type || 'Opportunity')}${o.postedDate ? ` · ${esc(o.postedDate)}` : ''}</div>
        <a class="market-board-item-title" href="${escAttr(o.uiLink || 'https://sam.gov/search/?index=opp')}" target="_blank" rel="noopener">${esc(o.title || 'Untitled opportunity')}</a>
        <div class="market-board-item-org">${esc(o.organization || '')}</div>
        ${meta.length ? `<div class="market-opp-meta">${meta.map(v => `<span>${esc(v)}</span>`).join('')}</div>` : ''}
        ${awardLine(o)}
      </div>`;
    }
    function renderBoardTray() {
      const n = board.length;
      boardTray.innerHTML = `
        <div class="market-board-head">
          <div class="market-board-title">Your board <span class="market-board-count">${n}</span></div>
          <button type="button" class="market-board-close" aria-label="Close board" title="Close">×</button>
        </div>
        <div class="market-board-intro">Your working set for a market research note. Pinned opportunities stay on this device.</div>
        <div class="market-board-body">${n ? patternsHTML() + ((usaCodes().naics.length || usaCodes().psc.length) ? '<div class="market-usa" id="market-usa"></div>' : '') + ((vehCodes().naics.length || vehCodes().psc.length) ? '<div class="market-usa market-comp" id="market-comp"></div>' : '') + (r2Naics() ? '<div class="market-usa market-r2" id="market-r2"></div>' : '') + '<div class="market-usa market-veh" id="market-veh"></div>' + board.map(boardItemHTML).join('') : '<div class="market-board-empty"><strong>No pinned opportunities yet.</strong>Use the pin on any result card to start building your working set.</div>' + ((vehCodes().naics.length || vehCodes().psc.length) ? '<div class="market-usa market-comp" id="market-comp"></div>' : '') + (r2Naics() ? '<div class="market-usa market-r2" id="market-r2"></div>' : '') + '<div class="market-usa market-veh" id="market-veh"></div>'}</div>
        ${n ? '<div class="market-board-foot"><div class="market-board-foot-actions"><button type="button" class="market-board-gen" data-mr-note="1">Generate report</button><button type="button" class="market-board-copy" data-mr-copy="1">Copy snapshot</button></div><button type="button" class="market-board-clear" data-board-clear="1">Clear board</button></div>' : ''}`;
      if (n) loadUsa();
      loadVeh(); // works off searched codes even with an empty board
      loadComp();
      loadR2();
    }
    function openTray() {
      renderBoardTray();
      boardBackdrop.hidden = false; boardTray.hidden = false;
      // force a reflow so the slide-in transition plays, then add the open
      // classes synchronously (rAF can be throttled in some render contexts)
      void boardTray.offsetWidth;
      boardBackdrop.classList.add('show'); boardTray.classList.add('open');
      trayOpen = true;
      boardTray.setAttribute('aria-modal', 'true');
      // trap first so the opener (not Close) is the element focus returns to
      if (typeof window.trapFocus === 'function') { try { window.trapFocus(boardTray); } catch (e) {} }
      boardTray.querySelector('.market-board-close')?.focus();
    }
    function closeTray() {
      boardTray.classList.remove('open'); boardBackdrop.classList.remove('show');
      trayOpen = false;
      setTimeout(() => { if (!trayOpen) { boardTray.hidden = true; boardBackdrop.hidden = true; } }, 300);
      if (typeof window.releaseFocus === 'function') { try { window.releaseFocus(); } catch (e) {} }
    }
    boardTray.addEventListener('click', (e) => {
      if (e.target.closest('.market-board-close')) { closeTray(); return; }
      const refine = e.target.closest('[data-refine]');
      if (refine) {
        const k = refine.dataset.refine, v = refine.dataset.val;
        if (k === 'naics') { const el = $('#market-naics-input'); if (el) el.value = v; }
        else if (k === 'psc') { const el = $('#market-psc-input'); if (el) el.value = v; }
        closeTray(); runMarketSearch(); return;
      }
      const unpin = e.target.closest('[data-unpin]'); if (unpin) { removeFromBoard(unpin.dataset.unpin); return; }
      if (e.target.closest('[data-mr-note]')) { generateMrNote(); return; }
      const cp = e.target.closest('[data-mr-copy]'); if (cp) { copyMrNote(cp); return; }
      if (e.target.closest('[data-veh-all]')) {
        vehShowAll = true; paintVeh();
        boardTray.querySelector('#market-veh')?.scrollIntoView({ behavior: (window.AV_SCROLL || 'smooth'), block: 'start' });
        return;
      }
      if (e.target.closest('[data-veh-back]')) { vehShowAll = false; vehFilter = ''; paintVeh(); return; }
      if (e.target.closest('[data-board-clear]')) { if (confirm('Clear every pinned item from the board? This cannot be undone.')) clearBoard(); }
    });
    // Browse-all filter: update only the list so the input keeps focus while typing.
    boardTray.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'veh-all-filter') {
        vehFilter = e.target.value;
        const list = boardTray.querySelector('#veh-all-list');
        if (list) list.innerHTML = vehAllListHTML();
      }
    });
    boardBackdrop.addEventListener('click', closeTray);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && trayOpen) closeTray(); });
    function selectedTypes() {
      const active = Array.from(noticeWrap?.querySelectorAll('.market-pill.active') || []).map(btn => btn.dataset.type);
      return active.length ? active : ['all'];
    }
    function resetNoticeTypes() {
      noticeWrap?.querySelectorAll('.market-pill').forEach(item => {
        const isAll = item.dataset.type === 'all';
        item.classList.toggle('active', isAll);
        item.setAttribute('aria-pressed', isAll ? 'true' : 'false');
      });
    }
    function currentFilters() {
      return {
        query: (query?.value || '').trim(),
        naics: ($('#market-naics-input')?.value || '').trim(),
        psc: ($('#market-psc-input')?.value || '').trim().toUpperCase(),
        agency: $('#market-agency-input')?.value || '',
        windowDays: $('#market-window-select')?.value || '365',
        setAside: $('#market-setaside-select')?.value || '',
        limit: $('#market-limit-select')?.value || '12'
      };
    }
    // Chips reflect the filters of the LAST RUN search (applied state), not
    // in-progress edits — rendered on search, cleared filters re-run the search.
    function renderActiveFilters() {
      if (!filtersEl) return;
      const f = currentFilters();
      const types = selectedTypes();
      const chips = [];
      if (f.query) chips.push(['query', `“${f.query}”`]);
      if (f.naics) chips.push(['naics', `NAICS ${f.naics}`]);
      if (f.psc) chips.push(['psc', `PSC ${f.psc}`]);
      if (f.agency) chips.push(['agency', f.agency]);
      if (f.setAside) chips.push(['setAside', SETASIDE_LABELS[f.setAside] || f.setAside]);
      if (f.windowDays && f.windowDays !== '365') chips.push(['windowDays', WINDOW_LABELS[f.windowDays] || `${f.windowDays} days`]);
      if (types.length && !types.includes('all')) chips.push(['types', `${types.length} notice type${types.length === 1 ? '' : 's'}`]);
      if (!chips.length) { filtersEl.innerHTML = ''; filtersEl.hidden = true; return; }
      filtersEl.hidden = false;
      filtersEl.innerHTML = '<span class="market-af-label">Filters</span>' +
        chips.map(([key, text]) => `<button type="button" class="market-af-chip" data-clear="${escAttr(key)}">${esc(text)}<span aria-hidden="true">×</span></button>`).join('') +
        '<button type="button" class="market-af-clear" data-clear="__all">Clear all</button>';
    }
    function clearFilter(key) {
      const set = (sel, val) => { const el = $(sel); if (el) el.value = val; };
      if (key === '__all') {
        set('#market-query-input', ''); set('#market-naics-input', ''); set('#market-psc-input', '');
        set('#market-agency-input', ''); set('#market-window-select', '365'); set('#market-setaside-select', '');
        resetNoticeTypes();
      } else if (key === 'query') set('#market-query-input', '');
      else if (key === 'naics') set('#market-naics-input', '');
      else if (key === 'psc') set('#market-psc-input', '');
      else if (key === 'agency') set('#market-agency-input', '');
      else if (key === 'setAside') set('#market-setaside-select', '');
      else if (key === 'windowDays') set('#market-window-select', '365');
      else if (key === 'types') resetNoticeTypes();
      runMarketSearch();
    }
    function fmtAmount(v) {
      if (!v && v !== 0) return '';
      const n = Number(String(v).replace(/[^0-9.]/g, ''));
      if (isFinite(n) && n > 0) return '$' + Math.round(n).toLocaleString();
      return esc(String(v));
    }
    function awardLine(item) {
      const amt = fmtAmount(item.awardAmount);
      const head = amt ? `Award ${amt}` : (item.awardAmount ? 'Awarded' : '');
      const parts = [head, item.awardee ? esc(String(item.awardee)) : ''].filter(Boolean).join(' · ');
      return parts ? `<div class="market-opp-award">${parts}</div>` : '';
    }
    function deadlineFlag(item) {
      const raw = item.responseDeadline;
      if (!raw) return '';
      const d = new Date(raw);
      if (isNaN(d.getTime())) return '';
      const days = Math.ceil((d.getTime() - Date.now()) / 86400000);
      if (days < 0) return '<span class="market-opp-flag closed">Response closed</span>';
      if (days === 0) return '<span class="market-opp-flag soon">Closes today</span>';
      const cls = days <= 7 ? 'soon' : 'open';
      return `<span class="market-opp-flag ${cls}">Closes in ${days} day${days === 1 ? '' : 's'}</span>`;
    }
    function examplesHTML() {
      return `<div class="market-examples">${EXAMPLES.map((ex, i) => `<button type="button" class="market-example" data-ex="${i}">${esc(ex.label)}</button>`).join('')}</div>`;
    }
    function renderEmptyState(label, message, opts) {
      opts = opts || {};
      if (count) count.textContent = opts.count || label;
      if (list) list.innerHTML = `<div class="market-empty"><strong>${esc(label)}</strong>${esc(message)}${opts.examples ? examplesHTML() : ''}</div>`;
    }
    function renderLoading() {
      if (count) count.textContent = 'Searching…';
      if (sub) sub.textContent = 'Searching SAM.gov through AcqVault…';
      if (list) list.innerHTML = Array.from({ length: 4 }).map(() =>
        '<div class="market-skel"><div class="market-skel-line w40"></div><div class="market-skel-line w90"></div><div class="market-skel-line w70"></div><div class="market-skel-chips"><span></span><span></span></div></div>'
      ).join('');
    }
    function renderError(message) {
      if (count) count.textContent = 'Try again';
      if (sub) sub.textContent = 'The in-site market research service did not respond cleanly.';
      if (list) list.innerHTML = `<div class="market-empty market-error"><strong>Search paused.</strong>${esc(message)}<div class="market-examples"><button type="button" class="market-retry" data-retry="1">Retry search</button><a class="market-example" href="https://sam.gov/search/" target="_blank" rel="noopener">Open in SAM.gov</a></div></div>`;
    }
    function renderOpportunities(data) {
      renderActiveFilters();
      if (data && data.configured === false) {
        if (count) count.textContent = 'Setup needed';
        if (sub) sub.textContent = 'In-site SAM.gov results are ready once the server-side SAM_API_KEY is configured.';
        if (list) list.innerHTML = `<div class="market-empty"><strong>SAM.gov connection pending.</strong>${esc(data.message || 'Set SAM_API_KEY in Vercel to enable official opportunity results inside AcqVault. The external source links remain available above.')}</div>`;
        return;
      }
      const opps = data.opportunities || [];
      const matched = Number(data.totalRecords) || 0;
      if (count) count.textContent = opps.length ? `${opps.length} shown` : 'No matches';
      if (sub) {
        if (!matched) sub.textContent = 'No SAM.gov opportunities matched the current filters.';
        else sub.textContent = `${matched.toLocaleString()}${data.capped ? '+' : ''} matching ${matched === 1 ? 'opportunity' : 'opportunities'} in the selected window${opps.length < matched ? ` · showing the top ${opps.length}` : ''}.`;
      }
      const q = (data.query || query?.value || '').trim();
      if (!opps.length) {
        if (data.titleScoped) {
          if (count) count.textContent = 'No matches';
          list.innerHTML = `<div class="market-empty"><strong>No title matches for “${esc(q)}”.</strong>The keyword only searches notice titles, so most of this market won't show here. Scan by NAICS or PSC code instead:${suggestionChips(codeHintFor(q)) || examplesHTML()}</div>`;
          return;
        }
        renderEmptyState('No matches', 'Nothing came back for these filters. Try removing NAICS/PSC, widening the window, or keeping Notice type on All — or start from a common market:', { examples: true, count: 'No matches' });
        return;
      }
      // Honest coverage note: title-scoped searches see only titles; a code scan sees all.
      const note = data.titleScoped ? titleNoteHTML(q)
        : (data.broadened ? broadenNoteHTML(q, data) : '');
      lastOppByKey = {};
      list.innerHTML = note + opps.map(item => {
        const key = oppKey(item); lastOppByKey[key] = item;
        const pinned = isPinned(key);
        const meta = [item.solicitationNumber, item.naicsCode ? `NAICS ${item.naicsCode}` : '', item.classificationCode ? `PSC ${item.classificationCode}` : '', item.setAside].filter(Boolean);
        const foot = [deadlineFlag(item), item.attachments ? `<span class="market-opp-attach">${item.attachments} attachment${item.attachments === 1 ? '' : 's'}</span>` : ''].filter(Boolean).join('');
        return `<div class="market-opp-card">
          <div class="market-opp-top"><span class="market-opp-type">${esc(item.type || 'Opportunity')}</span><span class="market-opp-top-right"><span class="market-opp-date">${esc(item.postedDate || '')}</span><button type="button" class="market-opp-pin${pinned ? ' pinned' : ''}" data-pin="${escAttr(key)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Remove from board' : 'Pin to board'}" title="${pinned ? 'Pinned to your board' : 'Pin to your board'}">${PIN_SVG}</button></span></div>
          <div class="market-opp-title"><a class="market-opp-title-link" href="${escAttr(item.uiLink || 'https://sam.gov/search/?index=opp')}" target="_blank" rel="noopener">${esc(item.title)}</a></div>
          <div class="market-opp-org">${esc(item.organization || 'SAM.gov opportunity')}</div>
          <div class="market-opp-meta">${meta.map(value => `<span>${esc(value)}</span>`).join('')}</div>
          ${awardLine(item)}
          ${foot ? `<div class="market-opp-foot">${foot}</div>` : ''}
        </div>`;
      }).join('');
      updateBoardBtn();
    }
    // Race guard, same shape as dashReqToken above: the suggestion chips and the Enter key
    // bypass the button-disable, so without a token a slower earlier request repaints over
    // the newer results the user is already looking at.
    let marketReqToken = 0;
    async function runMarketSearch() {
      if (!list) return;
      renderActiveFilters();
      renderLoading();
      btn?.setAttribute('disabled', 'disabled');
      const token = ++marketReqToken;
      try {
        const response = await fetch('/api/market-research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...currentFilters(), noticeTypes: selectedTypes() })
        });
        const data = await response.json().catch(() => ({}));
        if (token !== marketReqToken) return;   // superseded by a newer search
        if (!response.ok) throw new Error(data.detail || data.error || 'Market research search failed.');
        renderOpportunities(data);
      } catch (error) {
        if (token !== marketReqToken) return;
        renderError(error.message || 'The market research service could not be reached.');
      } finally {
        if (token === marketReqToken) btn?.removeAttribute('disabled');
      }
    }
    // Delegated: example chips (empty state) prefill + run; retry re-runs; filter chips clear.
    list?.addEventListener('click', (event) => {
      const pin = event.target.closest('[data-pin]');
      if (pin) { event.preventDefault(); event.stopPropagation(); togglePin(pin.dataset.pin); return; }
      const ex = event.target.closest('[data-ex]');
      if (ex) {
        event.preventDefault();
        const spec = EXAMPLES[Number(ex.dataset.ex)] || {};
        if (query) query.value = spec.query || '';
        const n = $('#market-naics-input'); if (n) n.value = spec.naics || '';
        const p = $('#market-psc-input'); if (p) p.value = spec.psc || '';
        runMarketSearch();
        return;
      }
      const sg = event.target.closest('[data-suggest-naics],[data-suggest-psc]');
      if (sg) {
        // Keep whatever keyword is typed; adding the code flips the server into broaden
        // mode (keyword ranks the code pool instead of hard-filtering by title).
        event.preventDefault();
        if (sg.dataset.suggestNaics) { const n = $('#market-naics-input'); if (n) n.value = sg.dataset.suggestNaics; }
        if (sg.dataset.suggestPsc) { const p = $('#market-psc-input'); if (p) p.value = sg.dataset.suggestPsc; }
        // Re-rendering the list destroys this button, so keyboard focus would land on
        // <body>. Move it onto the refreshed results region instead.
        Promise.resolve(runMarketSearch()).then(() => {
          if (!list) return;
          list.setAttribute('tabindex', '-1');
          try { list.focus({ preventScroll: true }); } catch (e) { list.focus(); }
        });
        return;
      }
      const retry = event.target.closest('[data-retry]');
      if (retry) { event.preventDefault(); runMarketSearch(); }
    });
    filtersEl?.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-clear]');
      if (chip) clearFilter(chip.dataset.clear);
    });
    noticeWrap?.addEventListener('click', (event) => {
      const pill = event.target.closest('.market-pill');
      if (!pill) return;
      const all = noticeWrap.querySelector('[data-type="all"]');
      if (pill.dataset.type === 'all') {
        noticeWrap.querySelectorAll('.market-pill').forEach(item => {
          const active = item === pill;
          item.classList.toggle('active', active);
          item.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        return;
      }
      pill.classList.toggle('active');
      pill.setAttribute('aria-pressed', pill.classList.contains('active') ? 'true' : 'false');
      all?.classList.remove('active');
      all?.setAttribute('aria-pressed', 'false');
      if (!noticeWrap.querySelector('.market-pill.active')) {
        all?.classList.add('active');
        all?.setAttribute('aria-pressed', 'true');
      }
    });
    btn?.addEventListener('click', runMarketSearch);
    query?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') runMarketSearch();
    });
    // Board button in the results head — grouped with the count on the right.
    const resultsHead = section.querySelector('.market-results-head');
    if (resultsHead && count) {
      const right = document.createElement('div');
      right.className = 'market-head-right';
      boardBtn = document.createElement('button');
      boardBtn.type = 'button';
      boardBtn.className = 'market-board-btn';
      boardBtn.setAttribute('aria-haspopup', 'dialog');
      // Vehicles — the discovery affordance for "what can I already order against?"
      // Opens the tray and lands on the vehicles panel (which self-explains when
      // there's no NAICS/PSC context yet).
      const vehBtn = document.createElement('button');
      vehBtn.type = 'button';
      vehBtn.className = 'market-board-btn market-veh-btn';
      vehBtn.setAttribute('aria-haspopup', 'dialog');
      vehBtn.setAttribute('aria-label', 'Existing contract vehicles for this market');
      vehBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="13" height="9" rx="1.5"/><path d="M16 11h3.2L21 14v3h-2"/><circle cx="7.5" cy="17" r="1.6"/><circle cx="17" cy="17" r="1.6"/></svg><span>Vehicles</span>';
      resultsHead.appendChild(right);
      right.appendChild(count);
      right.appendChild(vehBtn);
      right.appendChild(boardBtn);
      boardBtn.addEventListener('click', () => {
        if (trayOpen) { closeTray(); return; }
        vehShowAll = false; // Board opens on the pins, not mid-directory
        openTray();
      });
      // One click to the vehicles: with a market context, land on the matches;
      // without one, go straight to the full browsable directory (no extra hop).
      function openVehicles() {
        const c = vehCodes();
        vehShowAll = !(c.naics.length || c.psc.length);
        if (!trayOpen) openTray(); else paintVeh();
        setTimeout(() => { boardTray.querySelector('#market-veh')?.scrollIntoView({ behavior: (window.AV_SCROLL || 'smooth'), block: 'start' }); }, 120);
      }
      vehBtn.addEventListener('click', openVehicles);
      document.getElementById('market-veh-chip')?.addEventListener('click', openVehicles);
    }
    updateBoardBtn();
    // First-run state: no default query — invite a search or a common market.
    renderEmptyState('Ready for market research', 'Search a requirement above, or start from a common market:', { examples: true, count: 'Ready' });
  }

  /* ════════════════════════════════════════════════════════════
     BOOT
     ════════════════════════════════════════════════════════════ */
  function boot() {
    injectSections();
    initThresholds();
    initAcroLookup();
    initAcroTooltips();
    initMarketResearch();
    initDashboard();
    initMobileNav();
    // Deep-link restore (?q=, ?src=, ?doc=) is owned by app.js restoreFromUrl().
  }

  /* ════════════════════════════════════════════════════════════
     MOBILE NAV — hamburger + slide-down sheet (≤768px)
     ════════════════════════════════════════════════════════════ */
  function initMobileNav() {
    const btn = $('#nav-hamburger'), menu = $('#mobile-menu'),
          backdrop = $('#mobile-menu-backdrop'), list = $('#mobile-menu-list');
    if (!btn || !menu || !backdrop || !list) return;
    let isOpen = false;
    function buildList() {
      // Home leads the menu — it lives beside the logo on desktop (not in nav-center),
      // so it must be added here explicitly. /?home=1 beats the per-tab view restore.
      let html = `<a class="mm-link" href="/?home=1">Home<span class="mm-arrow" aria-hidden="true">→</span></a>`;
      document.querySelectorAll('nav .nav-center a').forEach((a) => {
        html += `<a class="mm-link" href="${esc(a.getAttribute('href') || '#')}">${esc(a.textContent.trim())}<span class="mm-arrow" aria-hidden="true">→</span></a>`;
      });
      html += `<button type="button" class="mm-link mm-action" data-mm="saved">★ Saved<span class="mm-arrow" aria-hidden="true">→</span></button>`;
      html += `<button type="button" class="mm-link mm-action" data-mm="feedback">Feedback<span class="mm-arrow" aria-hidden="true">→</span></button>`;
      list.innerHTML = html;
    }
    function open() {
      buildList();
      const nav = document.getElementById('main-nav');
      const bottom = nav ? nav.getBoundingClientRect().bottom : 90;
      menu.style.top = Math.max(56, Math.round(bottom + 6)) + 'px';
      menu.hidden = false; backdrop.hidden = false;
      void menu.offsetHeight; // force reflow so the open transition runs reliably
      menu.classList.add('open'); backdrop.classList.add('open');
      btn.setAttribute('aria-expanded', 'true'); btn.classList.add('open');
      document.body.style.overflow = 'hidden';
      isOpen = true;
      if (typeof window.trapFocus === 'function') { try { window.trapFocus(menu); } catch (e) {} }
      const first = list.querySelector('.mm-link'); if (first) first.focus();
    }
    menu.querySelector('.mm-close')?.addEventListener('click', () => close());
    function close() {
      if (!isOpen) return;
      isOpen = false;
      menu.classList.remove('open'); backdrop.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('open');
      document.body.style.overflow = '';
      if (typeof window.releaseFocus === 'function') { try { window.releaseFocus(); } catch (e) {} }
      btn.focus();
      setTimeout(() => { if (!isOpen) { menu.hidden = true; backdrop.hidden = true; } }, 280);
    }
    btn.addEventListener('click', () => isOpen ? close() : open());
    backdrop.addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) close(); });
    list.addEventListener('click', (e) => {
      const el = e.target.closest('.mm-link'); if (!el) return;
      const action = el.dataset.mm;
      if (action === 'saved') { close(); const sv = $('#nav-saved'); if (sv) setTimeout(() => sv.click(), 60); return; }
      if (action === 'feedback') { close(); if (typeof openFeedback === 'function') setTimeout(openFeedback, 60); return; }
      const href = el.getAttribute('href');
      if (href && href.charAt(0) === '#') {
        e.preventDefault();
        // In work-mode the landing sections are hidden — restore them before scrolling
        if (document.body.classList.contains('work-mode') && typeof window.acqExitToLanding === 'function') window.acqExitToLanding();
        const target = document.getElementById(href.slice(1));
        close();
        if (target) setTimeout(() => {
          const off = (typeof getStickyOffset === 'function' ? getStickyOffset() : 70) + 26;
          window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - off), behavior: (window.AV_SCROLL || 'smooth') });
        }, 80);
      } else { close(); /* route link (e.g. /deviations) navigates normally */ }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();


/* ── THE COMBINATION: home-strip board loader ─────────────────────────────── */
(function () {
  var strip = document.getElementById('daily-strip');
  if (!strip) return;
  fetch('/api/feedback?board=1').then(function (r) { return r.json(); }).then(function (b) {
    if (!b.configured || !b.top || !b.top.length) return; // strip stays CTA-only
    var list = document.getElementById('daily-board-list');
    var count = document.getElementById('daily-board-count');
    var board = document.getElementById('daily-board');
    if (!list || !board) return;
    list.innerHTML = b.top.slice(0, 3).map(function (e, i) {
      var name = String(e.n || 'Anonymous').replace(/[<>&"]/g, '');
      return '<li><b>' + (i + 1) + '</b>' + name + '<span>' + (e.g === 'X' ? '—' : e.g + '/6') + '</span></li>';
    }).join('');
    if (count) count.textContent = b.count + ' on today\u2019s board';
    board.hidden = false;
  }).catch(function () {});
})();
