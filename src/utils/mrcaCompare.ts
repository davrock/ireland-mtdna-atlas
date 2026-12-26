/**
 * Interactive Two-Clade MRCA & Divergence Calculator for the mtDNA Atlas Suite.
 * Computes deepest shared maternal ancestor, divergence age (~25 yrs/gen), parallel paths,
 * shared ancient burials, and side-by-side country prevalence.
 */
import { copyText, showToast, syncUrlState } from './atlasTools';
import { discoverMtUrl, resolveMtdnaAlias, yfullMtUrl } from './editorialAtlas';
import {
  cladeSlug,
  matchClades,
  orientRootFirst,
  selectDefaultPartner,
  type AtlasId,
  type LineageSample,
} from './lineage';
import { downloadJson } from './researchExport';
import { esc, year } from './suite';

const ATLAS_REPO_SLUG: Record<AtlasId, string> = {
  'mtdna-world': 'mtdna-world-atlas',
  'mtdna-ireland': 'ireland-mtdna-atlas',
  'mtdna-u5': 'u5-mtdna-atlas',
};

export interface MrcaCladeEntry {
  clade: string;
  label?: string;
  testers: number;
  tmrcaMean: number | null;
  formedMean: number | null;
  color?: string;
  ancestors: string[];
  discoverUrl?: string;
}

export interface MrcaCountryRow {
  country: string;
  count: number;
  prevalencePct: number | null;
  isDiaspora?: boolean;
}

export interface MrcaBurial extends LineageSample {
  site?: string | null;
  culture?: string | null;
  sex?: string | null;
  ydna?: string | null;
}

export interface MrcaPreset {
  a: string;
  b: string;
  label: string;
}

export interface MrcaCompareConfig {
  atlasId: AtlasId;
  rootClade: string;
  testersLabel: string;
  defaultA: string;
  defaultB: string;
  presets: MrcaPreset[];
  refYear?: number;
  getClades: () => MrcaCladeEntry[];
  getBurials: () => MrcaBurial[];
  getCountriesForPath: (
    path: string[],
    clade: string,
  ) => { ofClade: string; isInherited: boolean; rows: MrcaCountryRow[] } | null;
  onOpenClade?: (clade: string) => void;
  onOpenBurial?: (sampleCode: string) => void;
}

export interface MrcaCompareController {
  setPair: (a: string, b: string, pushUrl?: boolean) => void;
  getPair: () => { a: string; b: string };
  refresh: () => void;
}

function buildPaths(entries: MrcaCladeEntry[], rootMarker: string): Map<string, string[]> {
  const byClade = new Map(entries.map((e) => [e.clade, e]));
  const rawMap = new Map<string, string[]>();
  for (const e of entries) {
    const raw = e.ancestors.length ? orientRootFirst(e.ancestors, e.clade) : [e.clade];
    rawMap.set(e.clade, raw.at(-1) === e.clade ? raw : [...raw, e.clade]);
  }
  const out = new Map<string, string[]>();
  for (const e of entries) {
    let chain = [...(rawMap.get(e.clade) ?? [e.clade])];
    for (let g = 0; g < 20; g++) {
      const seen = new Set(chain);
      const above = (rawMap.get(chain[0]) ?? []).filter((x) => !seen.has(x) && byClade.has(x));
      if (!above.length) break;
      chain = [...above, ...chain];
    }
    const rIdx = chain.indexOf(rootMarker);
    out.set(e.clade, rIdx > 0 ? chain.slice(rIdx) : chain);
  }
  return out;
}

export function computeMrca(
  pathA: string[],
  pathB: string[],
  entryA: MrcaCladeEntry,
  entryB: MrcaCladeEntry,
  byClade: Map<string, MrcaCladeEntry>,
  refYear = 2026,
) {
  let lcaIdx = -1;
  const max = Math.min(pathA.length, pathB.length);
  for (let i = 0; i < max; i++) {
    if (pathA[i] === pathB[i]) lcaIdx = i;
    else break;
  }
  const mrca = lcaIdx >= 0 ? pathA[lcaIdx] : pathA[0];
  const mrcaEntry = byClade.get(mrca) ?? null;
  const mrcaYear = mrcaEntry?.tmrcaMean ?? mrcaEntry?.formedMean ?? null;
  const yearsAgo = mrcaYear !== null ? Math.max(0, refYear - mrcaYear) : null;
  const generations = yearsAgo !== null ? Math.round(yearsAgo / 25) : null;
  const relation =
    entryA.clade === entryB.clade
      ? 'identical'
      : mrca === entryA.clade
        ? 'ancestor-of-b'
        : mrca === entryB.clade
          ? 'descendant-of-b'
          : 'parallel';

  return {
    mrca,
    mrcaEntry,
    mrcaYear,
    yearsAgo,
    generations,
    relation,
    sharedPath: lcaIdx >= 0 ? pathA.slice(0, lcaIdx + 1) : [mrca],
    branchA: lcaIdx >= 0 ? pathA.slice(lcaIdx + 1) : pathA,
    branchB: lcaIdx >= 0 ? pathB.slice(lcaIdx + 1) : pathB,
  };
}

export function initMrcaCalculator(cfg: MrcaCompareConfig): MrcaCompareController {
  const rootEl = document.getElementById('mrca-root');
  if (!rootEl) {
    return { setPair: () => {}, getPair: () => ({ a: cfg.defaultA, b: cfg.defaultB }), refresh: () => {} };
  }

  let valA = cfg.defaultA;
  let valB = cfg.defaultB;

  rootEl.innerHTML = `
    <div class="card mrca-controls">
      <div class="suite-tries" style="margin:0 0 0.75rem 0;">
        <span>Presets:</span>
        ${cfg.presets.map((p) => `<button type="button" class="example-chip mrca-preset" data-a="${esc(p.a)}" data-b="${esc(p.b)}">${esc(p.label)}</button>`).join('')}
      </div>
      <div class="mrca-inputs-row">
        <label class="mrca-field">
          <span>Haplogroup A</span>
          <input type="search" id="mrca-input-a" autocomplete="off" spellcheck="false" value="${esc(valA)}" list="mrca-datalist" />
        </label>
        <button type="button" id="mrca-swap-btn" class="btn-secondary mrca-swap-btn" title="Swap A and B" aria-label="Swap haplogroups">&#8644;</button>
        <label class="mrca-field">
          <span>Haplogroup B</span>
          <input type="search" id="mrca-input-b" autocomplete="off" spellcheck="false" value="${esc(valB)}" list="mrca-datalist" />
        </label>
        <div class="mrca-action-btns">
          <button type="button" id="mrca-copy-link" class="btn-secondary">Copy Link</button>
          <button type="button" id="mrca-copy-summary" class="btn-secondary">Copy Summary</button>
          <button type="button" id="mrca-export-json" class="btn-secondary">Export JSON</button>
        </div>
      </div>
      <datalist id="mrca-datalist"></datalist>
    </div>
    <div id="mrca-output" style="margin-top:1rem;"></div>
  `;

  const inputA = document.getElementById('mrca-input-a') as HTMLInputElement;
  const inputB = document.getElementById('mrca-input-b') as HTMLInputElement;
  const outEl = document.getElementById('mrca-output')!;
  const dl = document.getElementById('mrca-datalist')!;

  const refreshDatalist = (entries: MrcaCladeEntry[]) => {
    dl.innerHTML = entries.map((e) => `<option value="${esc(e.clade)}"></option>`).join('');
  };
  refreshDatalist(cfg.getClades());

  function resolve(raw: string, entries: MrcaCladeEntry[], byLower: Map<string, MrcaCladeEntry>): MrcaCladeEntry | null {
    const clean = raw.trim();
    if (!clean) return null;
    const aliased = resolveMtdnaAlias(clean);
    if (aliased && byLower.has(aliased.toLowerCase())) return byLower.get(aliased.toLowerCase())!;
    if (byLower.has(clean.toLowerCase())) return byLower.get(clean.toLowerCase())!;
    return matchClades(entries, aliased ?? clean, 1)[0] ?? null;
  }

  let lastSummaryText = '';
  let lastPayload: Record<string, unknown> = {};

  function render(pushUrl = false) {
    const entries = cfg.getClades();
    const byClade = new Map(entries.map((e) => [e.clade, e]));
    const byLower = new Map(entries.map((e) => [e.clade.toLowerCase(), e]));
    const fullPaths = buildPaths(entries, cfg.rootClade);

    const eA = resolve(valA, entries, byLower);
    const eB = resolve(valB, entries, byLower);
    if (!eA || !eB) {
      lastSummaryText = '';
      lastPayload = {};
      outEl.innerHTML = `<div class="card"><p class="small-note">Enter two valid mtDNA haplogroups in this atlas (e.g. <code>H</code> and <code>U5</code>, or <code>U5b1d1a5</code> and <code>K</code>).</p></div>`;
      return;
    }
    const pA = fullPaths.get(eA.clade) ?? [eA.clade];
    const pB = fullPaths.get(eB.clade) ?? [eB.clade];
    const res = computeMrca(pA, pB, eA, eB, byClade, cfg.refYear ?? 2026);
    if (pushUrl) syncUrlState('compare', null, { a: eA.clade, b: eB.clade });

    const relLabel =
      res.relation === 'identical'
        ? 'Identical haplogroup'
        : res.relation === 'ancestor-of-b'
          ? `${eA.clade} is ancestral to ${eB.clade}`
          : res.relation === 'descendant-of-b'
            ? `${eB.clade} is ancestral to ${eA.clade}`
            : 'Parallel maternal branches';

    const cA = cfg.getCountriesForPath(pA, eA.clade);
    const cB = cfg.getCountriesForPath(pB, eB.clade);
    const sharedBurials = cfg.getBurials().filter((b) => {
      const bp = fullPaths.get(b.haplogroup) ?? orientRootFirst(b.ancestors, b.haplogroup);
      return bp.includes(res.mrca);
    }).slice(0, 6);

    lastSummaryText = `${eA.clade} vs ${eB.clade} — MRCA: ${res.mrca} (~${year(res.mrcaYear)}, ~${res.yearsAgo?.toLocaleString() ?? '?'} yrs ago, ~${res.generations?.toLocaleString() ?? '?'} maternal generations at 25 yrs/gen). ${relLabel}.`;
    lastPayload = {
      clade_a: eA.clade,
      clade_b: eB.clade,
      mrca: res.mrca,
      mrca_tmrca_mean: res.mrcaYear,
      years_ago: res.yearsAgo,
      maternal_generations_25y: res.generations,
      relationship: relLabel,
      shared_path: res.sharedPath,
      unique_branch_a: res.branchA,
      unique_branch_b: res.branchB,
    };

    const stepBtn = (c: string, accent?: string) =>
      cfg.onOpenClade
        ? `<button type="button" class="clade-link-btn mrca-step-btn" data-open-clade="${esc(c)}"${accent ? ` style="border-left:3px solid ${esc(accent)};padding-left:0.35rem;"` : ''}>${esc(c)}</button>`
        : `<code${accent ? ` style="border-left:3px solid ${esc(accent)};padding-left:0.3rem;"` : ''}>${esc(c)}</code>`;

    const renderChain = (list: string[], accent: string) =>
      list.length
        ? list.map((c) => stepBtn(c, accent)).join(' &rsaquo; ')
        : '<span class="muted">(none — direct ancestor)</span>';

    const sharedSteps = res.sharedPath.length;
    const stepsA = res.branchA.length;
    const stepsB = res.branchB.length;
    const maxTotal = Math.max(1, sharedSteps + Math.max(stepsA, stepsB));
    const sharedPct = Math.round((sharedSteps / maxTotal) * 100);
    const divAPct = Math.round((stepsA / maxTotal) * 100);
    const divBPct = Math.round((stepsB / maxTotal) * 100);
    const ageA = eA.tmrcaMean ?? eA.formedMean;
    const ageB = eB.tmrcaMean ?? eB.formedMean;
    const spanA = res.mrcaYear !== null && ageA !== null ? Math.max(0, ageA - res.mrcaYear) : null;
    const spanB = res.mrcaYear !== null && ageB !== null ? Math.max(0, ageB - res.mrcaYear) : null;
    const colA = eA.color || '#2563eb';
    const colB = eB.color || '#7c3aed';

    const countryList = (c: typeof cA) =>
      c && c.rows.length
        ? `<ul class="cc-bars">${c.rows.slice(0, 5).map((r) => `<li><span>${esc(r.country)}</span><b>${r.prevalencePct !== null ? `${r.prevalencePct.toFixed(2)}%` : '—'}</b></li>`).join('')}</ul>${c.isInherited ? `<p class="footnote">Showing parent clade <code>${esc(c.ofClade)}</code></p>` : ''}`
        : '<p class="small-note">No country prevalence table available.</p>';

    outEl.innerHTML = `
      <div class="card mrca-hero-card">
        <div class="card-head-row">
          <div>
            <span class="mini-kicker">Deepest Shared Maternal Ancestor (MRCA)</span>
            <h3 style="font-size:1.85rem;margin:0.15rem 0;">${cfg.onOpenClade ? `<button type="button" class="clade-link-btn" data-open-clade="${esc(res.mrca)}">${esc(res.mrca)}</button>` : esc(res.mrca)}</h3>
          </div>
          <span class="badge-neutral">${esc(relLabel)}</span>
        </div>
        <div class="mrca-stat-row">
          <div><span class="kpi-label">Estimated Split</span><strong>${year(res.mrcaYear)}</strong></div>
          <div><span class="kpi-label">Years Ago</span><strong>${res.yearsAgo !== null ? `~${res.yearsAgo.toLocaleString()} yrs` : '—'}</strong></div>
          <div><span class="kpi-label">Maternal Gens (~25y)</span><strong>${res.generations !== null ? `~${res.generations.toLocaleString()}` : '—'}</strong></div>
          <div><span class="kpi-label">${esc(cfg.testersLabel)}</span><strong>${eA.testers.toLocaleString()} vs ${eB.testers.toLocaleString()}</strong></div>
        </div>
        <div class="mrca-timeline" aria-label="Divergence depth meter">
          <div class="mrca-tl-head">
            <span class="mini-kicker">Divergence Depth Meter</span>
            <span class="cc-muted">${sharedSteps} shared ${sharedSteps === 1 ? 'step' : 'steps'} to <code>${esc(res.mrca)}</code> (${year(res.mrcaYear)})</span>
          </div>
          <div class="mrca-tl-row">
            <span class="mrca-tl-lbl"><code>${esc(eA.clade)}</code></span>
            <span class="mrca-tl-track">
              <i class="mrca-tl-shared" style="width:${Math.max(8, sharedPct)}%;" title="${sharedSteps} shared steps"></i>
              ${stepsA > 0 ? `<i class="mrca-tl-branch" style="width:${Math.max(6, divAPct)}%;background:${esc(colA)};" title="+${stepsA} unique steps"></i>` : ''}
            </span>
            <span class="mrca-tl-meta">+${stepsA} ${stepsA === 1 ? 'step' : 'steps'}${spanA !== null ? ` · +${spanA.toLocaleString()}y` : ''}</span>
          </div>
          <div class="mrca-tl-row">
            <span class="mrca-tl-lbl"><code>${esc(eB.clade)}</code></span>
            <span class="mrca-tl-track">
              <i class="mrca-tl-shared" style="width:${Math.max(8, sharedPct)}%;" title="${sharedSteps} shared steps"></i>
              ${stepsB > 0 ? `<i class="mrca-tl-branch" style="width:${Math.max(6, divBPct)}%;background:${esc(colB)};" title="+${stepsB} unique steps"></i>` : ''}
            </span>
            <span class="mrca-tl-meta">+${stepsB} ${stepsB === 1 ? 'step' : 'steps'}${spanB !== null ? ` · +${spanB.toLocaleString()}y` : ''}</span>
          </div>
        </div>
        <div class="mrca-paths" style="margin-top:0.85rem;">
          <div><span class="mini-kicker">Shared Backbone</span><div class="mrca-chain">${res.sharedPath.slice(-8).map((c) => stepBtn(c)).join(' &rsaquo; ')}</div></div>
          <div class="grid-2" style="margin-top:0.65rem;">
            <div><span class="mini-kicker">${esc(eA.clade)} unique descent</span><div class="mrca-chain">${renderChain(res.branchA, colA)}</div></div>
            <div><span class="mini-kicker">${esc(eB.clade)} unique descent</span><div class="mrca-chain">${renderChain(res.branchB, colB)}</div></div>
          </div>
        </div>
        <div class="mrca-links">
          <a class="btn-secondary" href="./clade/${encodeURIComponent(cladeSlug(res.mrca))}/">Clade Page</a>
          <a class="btn-secondary" href="${esc(discoverMtUrl(res.mrca))}" target="_blank" rel="noopener">MRCA on Discover &nearr;</a>
          <a class="btn-secondary" href="${esc(yfullMtUrl(res.mrca))}" target="_blank" rel="noopener">MRCA on YFull MTree &nearr;</a>
        </div>
      </div>

      <div class="grid-2" style="margin-top:1rem;">
        <div class="card"><h3>${esc(eA.clade)} Top Homelands</h3>${countryList(cA)}</div>
        <div class="card"><h3>${esc(eB.clade)} Top Homelands</h3>${countryList(cB)}</div>
      </div>

      <div class="card" style="margin-top:1rem;">
        <h3>Ancient Burials Sharing <code>${esc(res.mrca)}</code> (${sharedBurials.length}${sharedBurials.length === 6 ? '+' : ''})</h3>
        ${
          sharedBurials.length
            ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Burial</th><th>Sex</th><th>Date</th><th>mtDNA</th><th>Location</th></tr></thead><tbody>${sharedBurials
                .map(
                  (b) => `<tr class="clickable" data-burial="${esc(b.code)}"><td><strong>${esc(b.name)}</strong><br/><code class="muted">${esc(b.code)}</code></td><td>${b.sex === 'F' ? '♀' : b.sex === 'M' ? '♂' : '—'}</td><td>${year(b.year_mean)}</td><td><code>${esc(b.haplogroup)}</code></td><td>${esc(b.site || '—')}${b.country ? `, ${esc(b.country)}` : ''}</td></tr>`,
                )
                .join('')}</tbody></table></div>`
            : '<p class="small-note">No ancient burials in this snapshot sit below the shared ancestor.</p>'
        }
      </div>
    `;

    outEl.querySelectorAll<HTMLButtonElement>('[data-open-clade]').forEach((btn) => {
      btn.addEventListener('click', () => cfg.onOpenClade?.(btn.dataset.openClade!));
    });
    outEl.querySelectorAll<HTMLTableRowElement>('tr[data-burial]').forEach((tr) => {
      tr.addEventListener('click', () => cfg.onOpenBurial?.(tr.dataset.burial!));
    });
  }

  rootEl.querySelectorAll<HTMLButtonElement>('.mrca-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      valA = btn.dataset.a!;
      valB = btn.dataset.b!;
      inputA.value = valA;
      inputB.value = valB;
      render(true);
    });
  });

  document.getElementById('mrca-swap-btn')?.addEventListener('click', () => {
    [valA, valB] = [valB, valA];
    inputA.value = valA;
    inputB.value = valB;
    render(true);
  });

  const handleInput = () => {
    valA = inputA.value;
    valB = inputB.value;
    render(true);
  };
  inputA.addEventListener('change', handleInput);
  inputB.addEventListener('change', handleInput);

  document.getElementById('mrca-copy-link')?.addEventListener('click', () => {
    const url = `${window.location.origin}${window.location.pathname}?tab=compare&a=${encodeURIComponent(valA)}&b=${encodeURIComponent(valB)}`;
    copyText(url, 'Copied comparison link').catch(() => showToast('Copy failed'));
  });
  document.getElementById('mrca-copy-summary')?.addEventListener('click', () => {
    if (!lastSummaryText) { showToast('Enter two valid haplogroups first'); return; }
    copyText(lastSummaryText, 'Copied MRCA summary').catch(() => showToast('Copy failed'));
  });
  document.getElementById('mrca-export-json')?.addEventListener('click', () => {
    if (!lastSummaryText) { showToast('Enter two valid haplogroups first'); return; }
    downloadJson(
      `mtdna-mrca-${valA}-vs-${valB}.json`.replace(/[^A-Za-z0-9_.-]/g, '_'),
      { atlas: ATLAS_REPO_SLUG[cfg.atlasId], source: 'FTDNA Discover Mitotree', privacy: 'aggregate-zero-pii' },
      lastPayload,
    );
  });

  render(false);

  return {
    setPair(a: string, b: string, pushUrl = false) {
      valA = a || cfg.defaultA;
      valB = b || selectDefaultPartner(valA, cfg.defaultA, cfg.defaultB);
      inputA.value = valA;
      inputB.value = valB;
      render(pushUrl);
    },
    getPair: () => ({ a: valA, b: valB }),
    refresh: () => {
      refreshDatalist(cfg.getClades());
      render(false);
    },
  };
}
