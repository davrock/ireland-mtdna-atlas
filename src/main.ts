import { escapeHtml, renderComposition, type CompMode } from './charts/composition';
import { initFamilyTreeModule, type FamilyTreeController } from './charts/familyTree';
import { renderHeatmap } from './charts/heatmap';
import { initWavesModule, type WavesController } from './charts/waves';
import type { IrelandMtAtlasData, LookupClade } from './types';
import {
  enableHistory,
  mountCiteButton,
  readUrlState,
  syncUrlState,
  wireKeyboardShortcuts,
  wireShareButton,
} from './utils/atlasTools';
import { discoverMtUrl, initThemeToggle, yfullMtUrl } from './utils/editorialAtlas';
import {
  buildFullPaths,
  cladeSlug,
  findNearestBurials,
  type UniversalSearchVariant,
  type UrlState,
} from './utils/lineage';
import { initMrcaCalculator, type MrcaCompareController } from './utils/mrcaCompare';
import { downloadCsv, downloadJson, exportSvgWithCitation } from './utils/researchExport';
import { initCladeSearch, mountSuiteNav, setSuiteClade, type CladeSearch } from './utils/suite';

function fmtYear(y: number | null | undefined): string {
  if (y === null || y === undefined) return 'n.d.';
  return y < 0 ? `${Math.abs(Math.round(y)).toLocaleString()} BCE` : `${Math.round(y).toLocaleString()} CE`;
}

function createTooltip() {
  const tip = document.getElementById('tooltip')!;
  function showTip(ev: MouseEvent, html: string) {
    tip.innerHTML = html;
    tip.hidden = false;
    const pad = 14;
    const rect = tip.getBoundingClientRect();
    let x = ev.clientX + pad;
    let y = ev.clientY + pad;
    if (x + rect.width > window.innerWidth - 10) x = ev.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 10) y = ev.clientY - rect.height - pad;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  }
  function showTipAtEl(el: HTMLElement, html: string) {
    tip.innerHTML = html;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(Math.max(8, r.left), window.innerWidth - tr.width - 10)}px`;
    tip.style.top = `${r.bottom + 8 + tr.height < window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - tr.height - 8)}px`;
  }
  function hideTip() {
    tip.hidden = true;
  }
  return { showTip, showTipAtEl, hideTip };
}

let DATA: IrelandMtAtlasData;
let activeTab = 'composition';
let compMode: CompMode = 'pct';
let heatmapMode: 'prevalence' | 'ratio' = 'prevalence';
let selectedClade = 'U5b1d1a5';

const SHOWCASE_CLADES = [
  'H', 'H1', 'H3', 'H5', 'U5', 'U5a', 'U5b', 'U5b1d1a5',
  'K', 'K1a', 'J', 'J1c', 'T', 'T2b', 'HV0', 'V', 'I', 'W', 'X2',
];

const TABS = ['composition', 'router', 'tree', 'heatmap', 'ancient', 'waves', 'compare'];
const TAB_ALIASES: Record<string, string> = { phylo: 'tree' };
let selectedInUrl = false;
let activeSample: string | null = null;
let search: CladeSearch | null = null;
let compareCtrl: MrcaCompareController | null = null;
let restReady = false;
let restLoadedPromise: Promise<void> = Promise.resolve();
let ancientMapPromise: Promise<import('./charts/ancientMap').AncientMapController | null> | null = null;
let mapCtrl: import('./charts/ancientMap').AncientMapController | null = null;
let wavesCtrl: WavesController | null = null;
let treeCtrl: FamilyTreeController | null = null;
let treeClade: string | null = null;
let paths = new Map<string, string[]>();
let tipApi: ReturnType<typeof createTooltip>;

function switchTab(tab: string, push = true): void {
  const mapped = TAB_ALIASES[tab] || tab;
  activeTab = TABS.includes(mapped) ? mapped : 'composition';
  if (activeTab !== 'ancient') activeSample = null;
  document.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((btn) => {
    const on = btn.dataset.panel === `panel-${activeTab}`;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll<HTMLElement>('[role="tabpanel"]').forEach((panel) => {
    panel.hidden = panel.id !== `panel-${activeTab}`;
  });
  tipApi?.hideTip();
  renderActiveTab();
  if (push) {
    if (activeTab === 'compare' && compareCtrl) {
      syncUrlState('compare', urlClade(), compareCtrl.getPair());
    } else if (activeTab === 'ancient' && activeSample) {
      syncUrlState('ancient', urlClade(), { sample: activeSample });
    } else {
      syncUrlState(activeTab, urlClade());
    }
  }
}

function urlClade(): string | null {
  if (activeTab === 'router' && selectedInUrl) return selectedClade;
  if (activeTab === 'tree' && treeClade) return treeClade;
  return search?.getActiveClade() ?? null;
}

function openCladeInRouter(clade: string, push = true): void {
  selectedClade = clade;
  selectedInUrl = true;
  setSuiteClade(clade, paths.get(clade) ?? []);
  switchTab('router', push);
  document.getElementById('panel-router')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openCladeInRouterFromUrl(clade: string, via: string[], push = false): boolean {
  const byLower = new Map(DATA.lookup.map((c) => [c.clade.toLowerCase(), c.clade]));
  const direct = byLower.get(clade.trim().toLowerCase());
  if (direct) {
    openCladeInRouter(direct, push);
    return true;
  }
  for (const v of via) {
    const hit = byLower.get(v.trim().toLowerCase());
    if (hit) {
      openCladeInRouter(hit, push);
      return true;
    }
  }
  return false;
}

function zoomTreeWithFallback(clade: string, via: string[] = []): boolean {
  for (const cand of [clade, ...via]) {
    if (treeCtrl?.zoomToClade(cand)) return true;
  }
  return false;
}

function loadAncientMap(): Promise<import('./charts/ancientMap').AncientMapController | null> {
  if (mapCtrl) {
    mapCtrl.redraw();
    return Promise.resolve(mapCtrl);
  }
  if (!ancientMapPromise) {
    ancientMapPromise = (async () => {
      await restLoadedPromise;
      const mod = await import('./charts/ancientMap');
      const ctrl = await mod.initAncientMapModule(DATA, tipApi.showTip, tipApi.hideTip, {
        onSelectSample: (sampleCode) => {
          activeSample = sampleCode;
          if (activeTab === 'ancient') syncUrlState('ancient', urlClade(), { sample: activeSample });
        },
        onOpenClade: (clade, ancestors = []) => {
          if (!openCladeInRouterFromUrl(clade, [...ancestors].reverse(), true)) {
            openCladeInRouter('H', true);
          }
        },
        onZoomTree: (clade, ancestors = []) => {
          treeClade = null;
          switchTab('tree');
          if (!zoomTreeWithFallback(clade, [...ancestors].reverse())) {
            zoomTreeWithFallback('L');
          }
          document.getElementById('panel-tree')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        onCompare: (clade, ancestors = []) => {
          const byLower = new Set(DATA.lookup.map((c) => c.clade.toLowerCase()));
          const target = [clade, ...[...ancestors].reverse()].find((c) => byLower.has(c.toLowerCase())) || 'H';
          switchTab('compare');
          compareCtrl?.setPair(target, '', true);
          document.getElementById('panel-compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      });
      mapCtrl = ctrl;
      document.body.dataset.ancientReady = 'true';
      return ctrl;
    })().catch((err) => {
      console.error(err);
      ancientMapPromise = null;
      const stage = document.getElementById('ancient-map-chart');
      if (stage) stage.textContent = 'Ancient burials could not be loaded. Please reload the page.';
      return null;
    });
  }
  return ancientMapPromise;
}

function ensureTree(): void {
  if (!treeCtrl) {
    treeCtrl = initFamilyTreeModule(DATA, paths, {
      showTip: tipApi.showTip,
      hideTip: tipApi.hideTip,
      openProfile: openCladeInRouter,
      onCompare: (clade) => {
        switchTab('compare');
        compareCtrl?.setPair(clade, '', true);
        document.getElementById('panel-compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      onSelect: (clade) => {
        treeClade = clade || null;
        if (treeClade) setSuiteClade(treeClade, paths.get(treeClade) ?? []);
        syncUrlState('tree', treeClade);
      },
    });
    if (treeClade) treeCtrl.zoomToClade(treeClade);
  } else {
    treeCtrl.redraw();
  }
}

function ensureWaves(): void {
  if (!wavesCtrl) wavesCtrl = initWavesModule(DATA, tipApi.showTip, tipApi.hideTip);
  else wavesCtrl.redraw();
}

function renderActiveTab(): void {
  if (!DATA) return;
  if (activeTab === 'composition') {
    renderComposition(DATA, compMode, openCladeInRouter, tipApi.showTip, tipApi.hideTip);
    renderCompositionTables();
  } else if (activeTab === 'router') {
    renderRouter();
  } else if (activeTab === 'tree') {
    ensureTree();
  } else if (activeTab === 'heatmap') {
    renderHeatmap(DATA, heatmapMode, openCladeInRouter, tipApi.showTip, tipApi.hideTip, selectedInUrl ? selectedClade : search?.getActiveClade() ?? null);
  } else if (activeTab === 'ancient') {
    void loadAncientMap();
  } else if (activeTab === 'waves') {
    ensureWaves();
    renderWavesTables();
  }
}

function hydrateOverview(): void {
  const total = Math.max(1, DATA.meta.ie_total_testers);
  const barEl = document.getElementById('overview-root-bar');
  if (barEl) {
    barEl.innerHTML = DATA.composition.top_summary
      .map((s) => {
        const pct = (s.ie_count / total) * 100;
        const targetClade = s.clade === 'I/W/X' ? 'I' : s.clade === 'U (other)' ? 'U' : s.clade === 'Other/Global' ? 'L' : s.clade;
        return `<button type="button" class="root-seg" data-ov-clade="${escapeHtml(targetClade)}" style="width:${pct.toFixed(2)}%;background:${escapeHtml(s.color)};" title="${escapeHtml(s.label)}: ${s.ie_count.toLocaleString()} (${pct.toFixed(1)}%)"><span>${pct >= 10 ? escapeHtml(s.clade) : ''}</span><span>${pct >= 8 ? `${pct.toFixed(0)}%` : ''}</span></button>`;
      })
      .join('');
    barEl.querySelectorAll<HTMLButtonElement>('[data-ov-clade]').forEach((b) => {
      b.addEventListener('click', () => openCladeInRouter(b.dataset.ovClade!));
    });
  }

  const gridEl = document.getElementById('overview-branches');
  if (gridEl) {
    const top12 = [
      ...DATA.composition.h_breakdown.slice(0, 4),
      ...DATA.composition.non_h_breakdown.slice(0, 8),
    ].sort((a, b) => b.ie_count - a.ie_count);
    gridEl.innerHTML = top12
      .map(
        (b) => `<button type="button" class="branch-mini-card" data-ov-clade="${escapeHtml(b.clade)}" style="border-top:3px solid ${escapeHtml(b.color)};text-align:left;">
          <div class="branch-mini-top"><span>${escapeHtml(b.clade)}</span><span>${b.ie_share_pct.toFixed(1)}%</span></div>
          <div class="branch-mini-nums">${b.ie_count.toLocaleString()} IE &middot; ${escapeHtml(b.bucket)}</div>
        </button>`,
      )
      .join('');
    gridEl.querySelectorAll<HTMLButtonElement>('[data-ov-clade]').forEach((b) => {
      b.addEventListener('click', () => openCladeInRouter(b.dataset.ovClade!));
    });
  }
}

function hydrateKpiTips(): void {
  document.querySelectorAll<HTMLElement>('.kpi-card.has-tip').forEach((card) => {
    const text = card.dataset.tip;
    if (!text) return;
    card.addEventListener('mousemove', (ev) => tipApi.showTip(ev, text));
    card.addEventListener('mouseleave', tipApi.hideTip);
    card.addEventListener('focus', () => tipApi.showTipAtEl(card, text));
    card.addEventListener('blur', tipApi.hideTip);
  });
}

function renderCompositionTables(): void {
  const hTable = document.getElementById('h-table');
  const nhTable = document.getElementById('non-h-table');
  if (hTable) {
    hTable.innerHTML = `
      <thead><tr><th>Clade</th><th>IE Testers</th><th>% of IE</th><th>IE vs. Global</th><th>TMRCA</th></tr></thead>
      <tbody>
        ${DATA.composition.h_breakdown
          .map(
            (r) => `<tr>
              <td><button type="button" class="clade-link-btn" data-clade="${escapeHtml(r.clade)}">${escapeHtml(r.clade)}</button></td>
              <td>${r.ie_count.toLocaleString()}</td>
              <td>${r.ie_share_pct.toFixed(2)}%</td>
              <td>${r.ie_enrichment !== null ? `${r.ie_enrichment.toFixed(2)}×` : '—'}</td>
              <td>${fmtYear(r.tmrca_mean)}</td>
            </tr>`,
          )
          .join('')}
      </tbody>`;
  }
  if (nhTable) {
    nhTable.innerHTML = `
      <thead><tr><th>Clade</th><th>IE Testers</th><th>% of IE</th><th>IE vs. Global</th><th>TMRCA</th></tr></thead>
      <tbody>
        ${DATA.composition.non_h_breakdown
          .map(
            (r) => `<tr>
              <td><button type="button" class="clade-link-btn" data-clade="${escapeHtml(r.clade)}">${escapeHtml(r.clade)}</button><div class="muted" style="font-size:0.72rem;">${escapeHtml(r.bucket)}</div></td>
              <td>${r.ie_count.toLocaleString()}</td>
              <td>${r.ie_share_pct.toFixed(2)}%</td>
              <td>${r.ie_enrichment !== null ? `${r.ie_enrichment.toFixed(2)}×` : '—'}</td>
              <td>${fmtYear(r.tmrca_mean)}</td>
            </tr>`,
          )
          .join('')}
      </tbody>`;
  }
  bindCladeButtons();
}

function renderRouter(): void {
  const resultEl = document.getElementById('router-result');
  const pillsEl = document.getElementById('router-showcase-pills');
  const dirEl = document.getElementById('router-directory');
  const dirCountEl = document.getElementById('router-dir-count');

  if (pillsEl) {
    pillsEl.innerHTML = SHOWCASE_CLADES.filter((c) => DATA.lookup.some((x) => x.clade === c))
      .map(
        (c) => `<button type="button" class="ie-pill ${c === selectedClade ? 'active' : ''}" data-clade="${escapeHtml(c)}">${escapeHtml(c)}</button>`,
      )
      .join('');
    pillsEl.querySelectorAll<HTMLButtonElement>('button[data-clade]').forEach((b) => {
      b.onclick = () => openCladeInRouter(b.dataset.clade || 'H');
    });
  }

  const item: LookupClade | undefined = DATA.lookup.find((x) => x.clade.toLowerCase() === selectedClade.toLowerCase());
  if (resultEl && !item) {
    resultEl.innerHTML = `<p class="ie-warn-box"><strong>${escapeHtml(selectedClade)}</strong> is not in the Ireland mtDNA index. Pick a branch above or search at the top of the page.</p>`;
  }

  if (resultEl && item) {
    const fullChain = paths.get(item.clade) ?? [item.clade];
    const chain = fullChain.slice(-10);
    const nearest = restReady
      ? findNearestBurials(fullChain, DATA.ancient.geocoded, (k) => paths.get(k), 5)
      : undefined;
    const maxPrev = Math.max(...item.countries.map((c) => c.prevalence_pct ?? 0), 0.001);
    const estLivingIe = Math.round(
      (item.ie_count / Math.max(1, DATA.meta.ie_total_testers)) * DATA.meta.ie_population_millions * 1_000_000,
    );
    const globalSharePct =
      item.global_testers > 0
        ? (item.global_testers / Math.max(1, DATA.meta.global_total_testers)) * 100
        : null;
    const compMatch = [
      ...DATA.composition.top_summary,
      ...DATA.composition.h_breakdown,
      ...DATA.composition.non_h_breakdown,
    ].find((x) => x.clade.toLowerCase() === item.clade.toLowerCase());
    const ieEnrichment =
      compMatch?.ie_enrichment ??
      (globalSharePct && globalSharePct > 0 ? item.ie_pct / globalSharePct : null);
    const totalVars = Math.max(1, item.coding_count + item.hvr_count);
    const codingPct = Math.round((item.coding_count / totalVars) * 100);
    const hasBackMut = item.own_variants.some((v) => v.name.includes('!'));
    const reliabilityLabel =
      item.coding_count >= item.hvr_count && !hasBackMut
        ? 'High — Coding-Anchored'
        : item.coding_count > 0
          ? 'Mixed — Check HVR Traps'
          : 'Caution — HVR-Only / Fast';
    const reliabilityCls =
      item.coding_count >= item.hvr_count && !hasBackMut ? 'badge-neutral' : 'badge-warn';

    const routerBurialsHtml =
      nearest === undefined
        ? '<div style="margin-top:0.75rem;"><h4 style="margin:0 0 0.35rem;font-size:0.9rem;">Closest Ancient Burials</h4><p class="small-note" style="margin:0;">Loading ancient burials&hellip;</p></div>'
        : nearest === null
          ? '<div style="margin-top:0.75rem;"><h4 style="margin:0 0 0.35rem;font-size:0.9rem;">Closest Ancient Burials</h4><p class="small-note" style="margin:0;">No ancient burial in this atlas shares this maternal lineage.</p></div>'
          : `<div style="margin-top:0.75rem;"><h4 style="margin:0 0 0.35rem;font-size:0.9rem;">Closest Ancient Burials (sharing <code>${escapeHtml(nearest.shared)}</code>)</h4><ul class="cc-list">${nearest.samples.map((s) => `<li><b>${escapeHtml(s.name)}</b><span>${fmtYear(s.year_mean)}${s.country ? `, ${escapeHtml(s.country)}` : ''}</span></li>`).join('')}</ul></div>`;

    resultEl.innerHTML = `
      <div class="router-card-head">
        <div>
          <h3 style="margin:0;font-family:var(--font-mono);">${escapeHtml(item.clade)}</h3>
          <p class="muted" style="margin:0.15rem 0 0;font-size:0.84rem;">${escapeHtml(item.label)}</p>
        </div>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          <a class="btn-primary" href="./clade/${encodeURIComponent(cladeSlug(item.clade))}/" style="padding:0.36rem 0.78rem;font-size:0.8rem;">Open Clade Page</a>
          <button type="button" class="btn-secondary" id="rt-tree-btn" style="padding:0.36rem 0.75rem;font-size:0.8rem;">View in Tree</button>
          <button type="button" class="btn-secondary" id="rt-compare-btn" style="padding:0.36rem 0.75rem;font-size:0.8rem;">Compare MRCA</button>
          <a class="btn-ghost" href="${escapeHtml(discoverMtUrl(item.clade))}" target="_blank" rel="noopener" style="padding:0.36rem 0.65rem;font-size:0.8rem;">Discover &nearr;</a>
          <a class="btn-ghost" href="${escapeHtml(yfullMtUrl(item.clade))}" target="_blank" rel="noopener" style="padding:0.36rem 0.65rem;font-size:0.8rem;">YFull &nearr;</a>
        </div>
      </div>

      <div class="lookup-metrics" style="margin:0.8rem 0;">
        <span>Ireland-EKA: <strong>${item.ie_count.toLocaleString()}</strong> (${item.ie_pct.toFixed(2)}%)</span>
        <span title="1.0× full ${DATA.meta.ie_population_millions}M population weighting (both women and men inherit mtDNA)">Est. Living in IE (1.0&times;): <strong>~${estLivingIe.toLocaleString()}</strong></span>
        <span>Global: <strong>${item.global_testers.toLocaleString()}</strong>${globalSharePct !== null ? ` (${globalSharePct.toFixed(2)}%)` : ''}</span>
        ${ieEnrichment !== null ? `<span>IE vs. Global Enrichment: <strong>${ieEnrichment.toFixed(2)}&times;</strong></span>` : ''}
        <span>TMRCA: <strong>${fmtYear(item.tmrca_mean)}</strong></span>
        <span>Formed: <strong>${fmtYear(item.formed_mean)}</strong></span>
        ${item.bottleneck_yrs ? `<span>Bottleneck: <strong>${item.bottleneck_yrs.toLocaleString()} yrs</strong></span>` : ''}
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:0.4rem;align-items:center;margin-bottom:0.85rem;">
        <span class="${reliabilityCls}">Coding vs. HVR Reliability: ${escapeHtml(reliabilityLabel)}</span>
        <span class="badge-neutral">${codingPct}% Coding (${item.coding_count} coding / ${item.hvr_count} HVR · ${item.slow_count} slow / ${item.fast_count} fast)</span>
        ${ieEnrichment !== null ? `<span class="badge-neutral">${ieEnrichment >= 1.2 ? 'Ireland-enriched' : ieEnrichment <= 0.7 ? 'More common outside IE' : 'Near global baseline'} (${ieEnrichment.toFixed(2)}&times;)</span>` : ''}
      </div>

      <div class="lookup-path" style="margin-bottom:0.85rem;">
        <strong>Lineage:</strong> ${chain.map((c) => (c === item.clade ? `<b>${escapeHtml(c)}</b>` : `<button type="button" class="bc-btn" data-clade="${escapeHtml(c)}">${escapeHtml(c)}</button>`)).join(' &rsaquo; ')}
      </div>

      ${item.own_variants.length ? `<div style="margin-bottom:0.85rem;">
        <div class="mini-kicker" style="margin-bottom:0.3rem;">Defining Variants (${item.coding_count} Coding / ${item.hvr_count} HVR across lineage)</div>
        <div style="display:flex;flex-wrap:wrap;gap:0.35rem;">
          ${item.own_variants.map((v) => {
            const isBack = v.name.includes('!');
            const isFast = v.rate_class.toLowerCase() === 'fast' || v.region.toLowerCase().startsWith('hvr') || isBack;
            return `<span class="${isFast ? 'badge-warn' : 'badge-neutral'}" style="font-family:var(--font-mono);font-size:0.72rem;">${escapeHtml(v.name)} · ${escapeHtml(v.region)} (${escapeHtml(v.rate_class)}${isBack ? ', back-mut' : ''})</span>`;
          }).join('')}
        </div>
      </div>` : ''}

      <div class="grid-2" style="margin-top:0.65rem;">
        <div>
          <h4 style="margin:0 0 0.45rem;font-size:0.9rem;">Recommended FTDNA Projects (${item.projects.length})</h4>
          <ul class="insight-list" style="padding-left:1rem;gap:0.45rem;">
            ${item.projects.map((p) => `<li><a href="${escapeHtml(p.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(p.name)} &nearr;</strong></a> <span class="badge-neutral">${escapeHtml(p.scope)}</span><div class="muted" style="font-size:0.76rem;">${escapeHtml(p.summary)}</div></li>`).join('')}
          </ul>
        </div>
        <div>
          <h4 style="margin:0 0 0.45rem;font-size:0.9rem;">Top Country Prevalence (% of Tested)</h4>
          <ul class="cc-bars">
            ${item.countries.slice(0, 7).map((c) => `<li><span>${escapeHtml(c.country)}</span><span class="cc-bar"><i style="width:${Math.max(2, ((c.prevalence_pct ?? 0) / maxPrev) * 100)}%;background:${escapeHtml(item.color)};"></i></span><b>${(c.prevalence_pct ?? 0).toFixed(2)}%</b></li>`).join('')}
          </ul>
          ${routerBurialsHtml}
        </div>
      </div>
    `;
    resultEl.querySelector('#rt-tree-btn')?.addEventListener('click', () => {
      treeClade = item.clade;
      setSuiteClade(item.clade, fullChain);
      switchTab('tree');
      zoomTreeWithFallback(item.clade, [...fullChain].reverse());
      document.getElementById('panel-tree')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    resultEl.querySelector('#rt-compare-btn')?.addEventListener('click', () => {
      switchTab('compare');
      compareCtrl?.setPair(item.clade, '', true);
      document.getElementById('panel-compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    bindCladeButtons();
  }

  if (dirCountEl) dirCountEl.textContent = String(DATA.router_projects.length);
  if (dirEl) {
    dirEl.innerHTML = DATA.router_projects
      .map(
        (p) => `<div class="ie-proj-card">
          <div style="display:flex;justify-content:space-between;gap:0.4rem;align-items:flex-start;">
            <a href="${escapeHtml(p.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(p.name)} &nearr;</strong></a>
            <span class="badge-neutral">${escapeHtml(p.scope)}</span>
          </div>
          <p class="small-note" style="margin:0.35rem 0 0;">${escapeHtml(p.summary)}</p>
        </div>`,
      )
      .join('');
  }
}

function renderWavesTables(): void {
  const sbEl = document.getElementById('starburst-table');
  const bnEl = document.getElementById('bottleneck-table');
  if (sbEl) {
    sbEl.innerHTML = `
      <thead><tr><th>Clade</th><th>Group</th><th>Children</th><th>IE Testers</th><th>TMRCA</th></tr></thead>
      <tbody>
        ${DATA.ltt.starbursts
          .slice(0, 15)
          .map(
            (r) => `<tr>
              <td><button type="button" class="clade-link-btn" data-clade="${escapeHtml(r.clade)}">${escapeHtml(r.clade)}</button></td>
              <td>${escapeHtml(r.group)}</td>
              <td>${r.children_count}</td>
              <td>${r.ie_count.toLocaleString()}</td>
              <td>${fmtYear(r.tmrca_mean)}</td>
            </tr>`,
          )
          .join('')}
      </tbody>`;
  }
  if (bnEl) {
    bnEl.innerHTML = `
      <thead><tr><th>Clade</th><th>Group</th><th>Span</th><th>Formed &rarr; TMRCA</th><th>IE</th></tr></thead>
      <tbody>
        ${DATA.ltt.bottlenecks
          .slice(0, 15)
          .map(
            (r) => `<tr>
              <td><button type="button" class="clade-link-btn" data-clade="${escapeHtml(r.clade)}">${escapeHtml(r.clade)}</button></td>
              <td>${escapeHtml(r.group)}</td>
              <td><strong>${r.bottleneck_yrs.toLocaleString()} yrs</strong></td>
              <td>${fmtYear(r.formed_mean)} &rarr; ${fmtYear(r.tmrca_mean)}</td>
              <td>${r.ie_count.toLocaleString()}</td>
            </tr>`,
          )
          .join('')}
      </tbody>`;
  }
  bindCladeButtons();
}

function bindCladeButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('button[data-clade]').forEach((b) => {
    if (b.dataset.bound === '1') return;
    b.dataset.bound = '1';
    b.addEventListener('click', () => {
      const cl = b.dataset.clade;
      if (cl) openCladeInRouter(cl);
    });
  });
}

function bindTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  tabs.forEach((btn, i) => {
    btn.addEventListener('click', () => {
      const panelId = btn.dataset.panel || 'panel-composition';
      switchTab(panelId.replace('panel-', ''));
    });
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        const next = ev.key === 'ArrowRight' ? (i + 1) % tabs.length : (i - 1 + tabs.length) % tabs.length;
        const target = tabs[next];
        const panelId = target.dataset.panel || 'panel-composition';
        switchTab(panelId.replace('panel-', ''));
        target.focus();
      }
    });
  });
}

async function boot(): Promise<void> {
  tipApi = createTooltip();
  initThemeToggle();
  mountSuiteNav('mtdna-ireland');

  const core = (await fetch('./data/ireland-mtdna-atlas.core.json').then((r) => r.json())) as Omit<IrelandMtAtlasData, 'ancient'>;
  DATA = { ...core, ancient: { geocoded: [], pending_coords: [] } };
  paths = buildFullPaths(DATA.lookup, 'L');

  // Hydrate header, KPIs, footer
  const m = DATA.meta;
  document.getElementById('hdr-ie-testers')!.textContent = m.ie_total_testers.toLocaleString();
  document.getElementById('hdr-tree-ver')!.textContent = m.tree_name;
  document.getElementById('ov-total')!.textContent = m.ie_total_testers.toLocaleString();
  document.getElementById('kpi-ie-total')!.textContent = m.ie_total_testers.toLocaleString();
  document.getElementById('kpi-ie-sub')!.textContent = `Plus ${m.ni_total_testers.toLocaleString()} Northern Ireland`;
  document.getElementById('kpi-h-pct')!.textContent = `${m.h_ie_pct}%`;
  document.getElementById('kpi-h-sub')!.textContent = `${m.h_ie_testers.toLocaleString()} IE testers`;
  document.getElementById('kpi-non-h-pct')!.textContent = `${m.non_h_ie_pct}%`;
  document.getElementById('kpi-non-h-sub')!.textContent = `U5 ${m.u5_ie_pct}% · K ${m.k_ie_pct}% · J+T ${m.jt_ie_pct}%`;
  document.getElementById('kpi-ancient')!.textContent = m.ancient_geocoded.toLocaleString();
  document.getElementById('kpi-ancient-sub')!.textContent = `IE: ${m.ancient_ireland_count} · ♀ ${m.ancient_female_count} / ♂ ${m.ancient_male_count}`;
  document.getElementById('kpi-clades')!.textContent = String(m.clades_mapped);
  document.getElementById('kpi-clades-sub')!.textContent = `${m.router_project_count} verified FTDNA projects`;
  document.getElementById('ftr-ver')!.textContent = m.tree_name;
  document.getElementById('ftr-date')!.textContent = m.generated_at_utc.slice(0, 10);

  hydrateKpiTips();
  hydrateOverview();
  bindTabs();

  // Glossary toggle
  const glPanel = document.getElementById('glossary-panel');
  document.getElementById('glossary-toggle-btn')?.addEventListener('click', () => {
    if (glPanel) glPanel.hidden = !glPanel.hidden;
  });
  document.getElementById('glossary-close-btn')?.addEventListener('click', () => {
    if (glPanel) glPanel.hidden = true;
  });

  // Mode toggles & exports
  document.querySelectorAll<HTMLButtonElement>('#comp-mode-toggle .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      compMode = (btn.dataset.mode as CompMode) || 'pct';
      document.querySelectorAll<HTMLButtonElement>('#comp-mode-toggle .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderComposition(DATA, compMode, openCladeInRouter, tipApi.showTip, tipApi.hideTip);
    };
  });
  document.getElementById('export-comp-png')?.addEventListener('click', () => {
    const svg = document.querySelector<SVGSVGElement>('#comp-chart svg');
    void exportSvgWithCitation(svg, 'ireland-mtdna-composition', 'png', `Ireland mtDNA Composition · ${m.tree_name}`);
  });
  document.getElementById('export-comp-csv')?.addEventListener('click', () => {
    downloadCsv(
      'ireland-mtdna-composition.csv',
      ['Clade', 'Label', 'Bucket', 'IE_Count', 'IE_Share_Pct', 'Est_Living_IE_1x', 'IE_Enrichment_vs_Global', 'TMRCA_Mean'],
      DATA.composition.top_summary.map((r) => [r.clade, r.label, r.bucket, r.ie_count, r.ie_share_pct, r.est_living_ie, r.ie_enrichment ?? '', r.tmrca_mean ?? '']),
    );
  });

  document.querySelectorAll<HTMLButtonElement>('#heatmap-mode-toggle .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      heatmapMode = (btn.dataset.mode as 'prevalence' | 'ratio') || 'prevalence';
      document.querySelectorAll<HTMLButtonElement>('#heatmap-mode-toggle .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderHeatmap(DATA, heatmapMode, openCladeInRouter, tipApi.showTip, tipApi.hideTip, selectedInUrl ? selectedClade : search?.getActiveClade() ?? null);
    };
  });
  document.getElementById('export-hm-csv')?.addEventListener('click', () => {
    downloadCsv(
      'ireland-mtdna-12nation-heatmap.csv',
      ['Clade', 'Country', 'Count', 'Denominator', 'Prevalence_Pct', 'CI95_Low', 'CI95_High', 'Ratio_vs_IE'],
      DATA.heatmap.cells.map((c) => [c.clade, c.country, c.count, c.denominator ?? '', c.prevalence_pct, c.ci95_low ?? '', c.ci95_high ?? '', c.ratio_vs_ie ?? '']),
    );
  });
  document.getElementById('export-hm-json')?.addEventListener('click', () => {
    downloadJson('ireland-mtdna-12nation-heatmap.json', { atlas: 'ireland-mtdna-atlas', source: m.tree_name, generated_at_utc: m.generated_at_utc }, DATA.heatmap);
  });

  document.getElementById('export-sunburst-svg')?.addEventListener('click', () => {
    const svg = document.querySelector<SVGSVGElement>('#tree-sunburst svg');
    void exportSvgWithCitation(svg, 'ireland-mtdna-tree', 'svg', `Ireland mtDNA Tree Sunburst · ${m.tree_name}`);
  });
  document.getElementById('export-sunburst-png')?.addEventListener('click', () => {
    const svg = document.querySelector<SVGSVGElement>('#tree-sunburst svg');
    void exportSvgWithCitation(svg, 'ireland-mtdna-tree', 'png', `Ireland mtDNA Tree Sunburst · ${m.tree_name}`);
  });

  // Load ancient DNA rest chunk asynchronously
  restLoadedPromise = fetch('./data/ireland-mtdna-atlas.rest.json')
    .then((r) => r.json())
    .then((rest: Pick<IrelandMtAtlasData, 'ancient'>) => {
      DATA.ancient = rest.ancient;
      restReady = true;
      search?.refresh();
      compareCtrl?.refresh();
      if (activeTab === 'router') renderRouter();
    })
    .catch((err) => console.error('Failed to load rest chunk:', err));

  const searchVariants: UniversalSearchVariant[] = [];
  for (const c of DATA.lookup) {
    for (const v of c.own_variants) {
      searchVariants.push({
        variant: v.name,
        clade: c.clade,
        region: v.region,
        rate_class: v.rate_class,
        testers: c.ie_count,
      });
    }
  }

  // Universal search
  search = initCladeSearch({
    current: 'mtdna-ireland',
    clades: DATA.lookup,
    testersOf: (c) => c.ie_count,
    scope: `Index holds ${DATA.lookup.length} connected Mitotree clades in Ireland.`,
    examples: ['H1', 'H3', 'U5b1d1a5', 'K1a', 'J1c', 'T2b', 'V'],
    surprise: ['H3', 'U5b1d1a5', 'U5b2a', 'K2a9', 'W1', 'H24a18', 'T2b', 'V', 'J1c'],
    getBurials: () => [...DATA.ancient.geocoded, ...DATA.ancient.pending_coords].map((s) => ({ code: s.code, name: s.name, haplogroup: s.haplogroup, year_mean: s.year_mean, country: s.country, site: s.site, culture: s.culture, sex: s.sex })),
    getCountries: () => DATA.heatmap.countries.map((country) => ({ country })),
    getVariants: () => searchVariants,
    onSelectBurial: (code) => {
      switchTab('ancient');
      void loadAncientMap().then((ctrl) => ctrl?.focusSample(code));
    },
    onSelectCountry: () => switchTab('heatmap'),
    onCompare: (clade) => {
      switchTab('compare');
      compareCtrl?.setPair(clade, '', true);
      document.getElementById('panel-compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    onClose: () => {
      if (activeTab === 'router' && selectedInUrl) {
        setSuiteClade(selectedClade, paths.get(selectedClade) ?? []);
      } else if (activeTab === 'tree' && treeClade) {
        setSuiteClade(treeClade, paths.get(treeClade) ?? []);
      }
    },
    model: (clade) => {
      const c = DATA.lookup.find((x) => x.clade.toLowerCase() === clade.toLowerCase());
      if (!c) return null;
      const p = paths.get(c.clade) ?? [c.clade];
      const allAnc = [...DATA.ancient.geocoded, ...DATA.ancient.pending_coords];
      const nearest = restReady ? findNearestBurials(p, allAnc, (k) => paths.get(k), 4) : undefined;
      const estLivingIe = Math.round(
        (c.ie_count / Math.max(1, DATA.meta.ie_total_testers)) * DATA.meta.ie_population_millions * 1_000_000,
      );
      return {
        clade: c.clade,
        title: c.clade,
        region: c.label,
        formed: c.formed_mean,
        tmrca: c.tmrca_mean,
        ci: c.tmrca_oldest !== null && c.tmrca_youngest !== null ? [c.tmrca_oldest, c.tmrca_youngest] : null,
        testers: c.ie_count,
        testersLabel: 'Ireland-EKA testers',
        extraStat: { value: `${c.ie_pct.toFixed(2)}% (~${estLivingIe.toLocaleString()} living, 1.0×)`, label: 'Share of Ireland' },
        path: p,
        nearest,
        countries: {
          of: 'country',
          rows: c.countries
            .filter((r) => r.prevalence_pct !== null)
            .slice(0, 6)
            .map((r) => ({
              country: r.country,
              pct: r.prevalence_pct!,
              count: r.count,
              living: r.country === 'Ireland' ? estLivingIe : null,
            })),
        },
        actions: [
          { label: 'Open in Router', run: () => openCladeInRouter(c.clade) },
          {
            label: 'View in Tree',
            run: () => {
              treeClade = c.clade;
              setSuiteClade(c.clade, p);
              switchTab('tree');
              zoomTreeWithFallback(c.clade, [...p].reverse());
            },
          },
        ],
      };
    },
  });

  // MRCA Comparator
  compareCtrl = initMrcaCalculator({
    atlasId: 'mtdna-ireland',
    rootClade: 'L',
    testersLabel: 'Ireland-EKA testers',
    defaultA: 'H1',
    defaultB: 'U5b1d1a5',
    presets: [
      { a: 'H1', b: 'U5b1d1a5', label: 'H1 vs. U5b1d1a5' },
      { a: 'H1', b: 'H3', label: 'H1 vs. H3' },
      { a: 'K1a', b: 'J1c', label: 'K1a vs. J1c' },
      { a: 'T2b', b: 'V', label: 'T2b vs. V' },
      { a: 'U5a', b: 'U5b', label: 'U5a vs. U5b' },
    ],
    getClades: () =>
      DATA.lookup.map((c) => ({
        clade: c.clade,
        label: c.label,
        testers: c.ie_count,
        tmrcaMean: c.tmrca_mean,
        formedMean: c.formed_mean,
        color: c.color,
        ancestors: c.ancestors,
        discoverUrl: c.discover_url,
      })),
    getBurials: () =>
      [...DATA.ancient.geocoded, ...DATA.ancient.pending_coords].map((s) => ({
        code: s.code,
        name: s.name,
        haplogroup: s.haplogroup,
        year_mean: s.year_mean,
        country: s.country,
        ancestors: s.ancestors,
        site: s.site,
        culture: s.culture,
        sex: s.sex,
        ydna: s.haplogroup_y,
      })),
    getCountriesForPath: (_path, clade) => {
      const c = DATA.lookup.find((x) => x.clade === clade);
      if (!c) return null;
      return {
        ofClade: c.clade,
        isInherited: false,
        rows: c.countries.map((r) => ({ country: r.country, count: r.count, prevalencePct: r.prevalence_pct })),
      };
    },
    onOpenClade: openCladeInRouter,
    onOpenBurial: (code) => {
      switchTab('ancient');
      void loadAncientMap().then((ctrl) => ctrl?.focusSample(code));
    },
  });

  // Footer citation button, keyboard shortcuts, share & history
  mountCiteButton(
    `Ireland mtDNA Landscape & Subclade Router (FTDNA Discover ${m.tree_name}, snapshot ${m.generated_at_utc.slice(0, 10)}). https://davrock.github.io/ireland-mtdna-atlas/`,
  );
  wireShareButton('share-view-btn');
  wireKeyboardShortcuts();

  const applyState = (st: UrlState) => {
    const mappedTab = st.tab ? TAB_ALIASES[st.tab] || st.tab : null;
    if (mappedTab && TABS.includes(mappedTab)) {
      switchTab(mappedTab, false);
    } else {
      switchTab('composition', false);
    }

    if (mappedTab === 'compare' && (st.a || st.b)) {
      compareCtrl?.setPair(st.a || 'H1', st.b || 'U5b1d1a5', false);
    }
    if (mappedTab === 'ancient' && st.sample) {
      activeSample = st.sample;
      void loadAncientMap().then((ctrl) => ctrl?.focusSample(st.sample!));
    }
    if (st.clade) {
      if (mappedTab === 'router') {
        if (!openCladeInRouterFromUrl(st.clade, st.via, false)) {
          search?.openFromUrl(st.clade, st.via);
        }
      } else if (mappedTab === 'tree') {
        if (!zoomTreeWithFallback(st.clade, st.via)) {
          search?.openFromUrl(st.clade, st.via);
        } else if (treeClade) {
          setSuiteClade(treeClade, paths.get(treeClade) ?? []);
        }
      } else {
        search?.openFromUrl(st.clade, st.via);
      }
    } else if (mappedTab !== 'router' && mappedTab !== 'tree') {
      setSuiteClade(null);
    }
  };

  applyState(readUrlState());
  enableHistory(applyState);

  let resizeTimer: number | null = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => renderActiveTab(), 160);
  });

  document.body.dataset.atlasReady = 'true';
}

void boot();
