import * as d3 from 'd3';
import { feature } from 'topojson-client';
import countriesAtlas from 'world-atlas/countries-110m.json';
import type { AncientSample, IrelandMtAtlasData } from '../types';
import { copyText } from '../utils/atlasTools';
import { discoverMtUrl, getAncientCitation, ISO_NUM_TO_COUNTRY, yfullMtUrl } from '../utils/editorialAtlas';
import { downloadCsv, exportSvgWithCitation } from '../utils/researchExport';
import { escapeHtml, type TipFn } from './composition';

export interface AncientMapController {
  redraw: () => void;
  focusSample: (code: string) => void;
}

export interface AncientMapCallbacks {
  onSelectSample?: (code: string) => void;
  onOpenClade?: (clade: string, ancestors?: string[]) => void;
  onZoomTree?: (clade: string, ancestors?: string[]) => void;
  onCompare?: (clade: string, ancestors?: string[]) => void;
}

const VIEW_PRESETS: Record<string, { center: [number, number]; scale: number }> = {
  'north-atlantic': { center: [2, 54], scale: 820 },
  'britain-ireland': { center: [-4.5, 54.4], scale: 2150 },
  ireland: { center: [-7.9, 53.3], scale: 4500 },
};

const ERAS: { id: string; label: string; cutoff: number; min: number; max: number }[] = [
  { id: 'meso', label: 'Mesolithic', cutoff: -4000, min: -99999, max: -4000 },
  { id: 'neo', label: 'Neolithic', cutoff: -2500, min: -4000, max: -2500 },
  { id: 'bb', label: 'Bell Beaker / EBA', cutoff: -1500, min: -2500, max: -1500 },
  { id: 'ba', label: 'Bronze Age', cutoff: -800, min: -1500, max: -800 },
  { id: 'ia', label: 'Iron Age', cutoff: 400, min: -800, max: 400 },
  { id: 'med', label: 'Viking & Medieval', cutoff: 1600, min: 400, max: 1600 },
];

const CULTURE_HORIZONS: { key: string; label: string; match: RegExp; era: string }[] = [
  { key: 'mesolithic', label: 'Mesolithic Hunters', match: /mesolithic|hunter|gatherer/i, era: '8000–4000 BCE' },
  { key: 'neolithic', label: 'Neolithic Megaliths', match: /neolithic|megalith|passage|portal|court/i, era: '4000–2500 BCE' },
  { key: 'beaker', label: 'Bell Beaker', match: /beaker|copper|chalcolithic/i, era: '2500–2000 BCE' },
  { key: 'bronze', label: 'Bronze Age', match: /bronze/i, era: '2000–800 BCE' },
  { key: 'iron', label: 'Iron Age & Celtic', match: /iron|la t[eè]ne|hallstatt/i, era: '800 BCE–400 CE' },
  { key: 'viking', label: 'Viking & Norse', match: /viking|norse|early medieval/i, era: '750–1100 CE' },
  { key: 'medieval', label: 'Medieval', match: /medieval|anglo-saxon|norman/i, era: '400–1600 CE' },
];

function fmtYear(y: number | null | undefined): string {
  if (y === null || y === undefined) return 'n.d.';
  return y < 0 ? `${Math.abs(Math.round(y)).toLocaleString()} BCE` : `${Math.round(y).toLocaleString()} CE`;
}

function goldenJitter(idx: number, radiusDeg = 0.14): [number, number] {
  const angle = idx * 2.399963229728653;
  const r = Math.sqrt(idx + 1) * radiusDeg * 0.25;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
}

export async function initAncientMapModule(
  data: IrelandMtAtlasData,
  showTip: TipFn,
  hideTip: () => void,
  cbOrFn?: ((code: string) => void) | AncientMapCallbacks,
): Promise<AncientMapController> {
  const callbacks: AncientMapCallbacks =
    typeof cbOrFn === 'function' ? { onSelectSample: cbOrFn } : (cbOrFn ?? {});
  const onSelectSample = callbacks.onSelectSample;
  const stage = document.getElementById('ancient-map-chart');
  const detailEl = document.getElementById('anc-detail');
  const tableEl = document.getElementById('anc-table');
  const tableNote = document.getElementById('anc-table-note');
  const pendTableEl = document.getElementById('anc-pend-table');
  const slider = document.getElementById('anc-year-slider') as HTMLInputElement | null;
  const yearLabel = document.getElementById('anc-year-label');
  const countLabel = document.getElementById('anc-count-label');
  const playBtn = document.getElementById('anc-play-btn') as HTMLButtonElement | null;
  const ieOnlyChk = document.getElementById('anc-ie-only') as HTMLInputElement | null;
  const modernChk = document.getElementById('anc-show-modern') as HTMLInputElement | null;
  const sexSel = document.getElementById('anc-filter-sex') as HTMLSelectElement | null;
  const ydnaSel = document.getElementById('anc-filter-ydna') as HTMLSelectElement | null;
  const resetBtn = document.getElementById('anc-filter-reset') as HTMLButtonElement | null;
  const searchInput = document.getElementById('anc-search-input') as HTMLInputElement | null;
  const pillsEl = document.getElementById('anc-filter-pills');
  const eraStripEl = document.getElementById('anc-era-strip');
  const cultureGridEl = document.getElementById('anc-culture-grid');
  const sitesEl = document.getElementById('anc-sites-strip');

  if (!stage) return { redraw: () => {}, focusSample: () => {} };

  const allGeo = data.ancient.geocoded;
  const allPend = data.ancient.pending_coords;

  document.getElementById('anc-summary')!.textContent = `${data.meta.ancient_geocoded.toLocaleString()} geocoded burials (+${data.meta.ancient_pending_count.toLocaleString()} awaiting coords; Ireland: ${data.meta.ancient_ireland_count}, ♀ ${data.meta.ancient_female_count.toLocaleString()} / ♂ ${data.meta.ancient_male_count.toLocaleString()})`;
  document.getElementById('anc-geo-count')!.textContent = allGeo.length.toLocaleString();
  document.getElementById('anc-pend-count')!.textContent = allPend.length.toLocaleString();

  // Build modern country hotspot lookup from lookup['H'] (or selected group)
  const groupGroups = ['ALL', 'H', 'U5', 'K', 'J', 'T', 'HV0/V', 'I/W/X'];
  const lookupByClade = new Map(data.lookup.map((c) => [c.clade, c]));

  let selectedGroup = 'ALL';
  let selectedCulture: string | null = null;
  let searchText = '';
  let activePreset = 'north-atlantic';
  let pinnedCode: string | null = null;
  let playTimer: number | null = null;
  let currentSvg: SVGSVGElement | null = null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const world = feature(countriesAtlas as any, (countriesAtlas as any).objects.countries) as any;

  function matchesYdna(s: AncientSample, f: string): boolean {
    if (f === 'all') return true;
    const y = (s.haplogroup_y || '').toUpperCase();
    if (f === 'has') return Boolean(y);
    if (f === 'I2') return y.startsWith('I');
    if (f === 'R-L21') return /L21|DF13|M222|L226|DF21|CTS4466/.test(y);
    if (f === 'R1b') return y.startsWith('R-');
    return true;
  }

  function filteredGeo(): AncientSample[] {
    const cutoff = slider ? Number(slider.value) : 1600;
    const ieOnly = Boolean(ieOnlyChk?.checked);
    const sx = sexSel?.value || 'all';
    const yd = ydnaSel?.value || 'all';
    const q = searchText.trim().toLowerCase();
    const cultDef = CULTURE_HORIZONS.find((c) => c.key === selectedCulture);

    return allGeo.filter((s) => {
      if (s.year_mean !== null && s.year_mean > cutoff) return false;
      if (ieOnly && s.country !== 'Ireland' && s.country !== 'Northern Ireland') return false;
      if (selectedGroup !== 'ALL' && s.group !== selectedGroup) return false;
      if (sx !== 'all' && s.sex !== sx) return false;
      if (!matchesYdna(s, yd)) return false;
      if (cultDef && !cultDef.match.test(`${s.culture} ${s.time_period} ${s.site}`)) return false;
      if (q) {
        const hay = `${s.code} ${s.name} ${s.haplogroup} ${s.site} ${s.country} ${s.culture} ${s.haplogroup_y || ''} ${s.pub || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function updateResetVisibility(): void {
    if (!resetBtn) return;
    const dirty =
      selectedGroup !== 'ALL' ||
      selectedCulture !== null ||
      (sexSel?.value || 'all') !== 'all' ||
      (ydnaSel?.value || 'all') !== 'all' ||
      Boolean(ieOnlyChk?.checked) ||
      Boolean(searchText.trim());
    resetBtn.hidden = !dirty;
  }

  function renderPills(): void {
    if (!pillsEl) return;
    pillsEl.innerHTML = groupGroups
      .map((g) => `<button type="button" class="legend-btn ${selectedGroup === g ? 'active' : ''}" data-grp="${escapeHtml(g)}">${g === 'ALL' ? 'All Groups' : escapeHtml(g)}</button>`)
      .join('');
    pillsEl.querySelectorAll<HTMLButtonElement>('[data-grp]').forEach((b) => {
      b.onclick = () => {
        selectedGroup = b.dataset.grp || 'ALL';
        renderPills();
        redraw();
      };
    });
  }

  function renderEraStrip(): void {
    if (!eraStripEl) return;
    eraStripEl.innerHTML = ERAS.map((e) => {
      const cnt = allGeo.filter((s) => s.year_mean !== null && s.year_mean > e.min && s.year_mean <= e.max).length;
      return `<button type="button" class="era-chip" data-cutoff="${e.cutoff}"><strong>${e.label}</strong> <span>${cnt}</span></button>`;
    }).join('');
    eraStripEl.querySelectorAll<HTMLButtonElement>('[data-cutoff]').forEach((b) => {
      b.onclick = () => {
        if (slider) slider.value = b.dataset.cutoff!;
        redraw();
      };
    });
  }

  function renderCultureGrid(): void {
    if (!cultureGridEl) return;
    cultureGridEl.innerHTML = CULTURE_HORIZONS.map((c) => {
      const cnt = allGeo.filter((s) => c.match.test(`${s.culture} ${s.time_period} ${s.site}`)).length;
      const active = selectedCulture === c.key;
      return `<button type="button" class="culture-card ${active ? 'active' : ''}" data-cult="${c.key}">
        <strong>${escapeHtml(c.label)}</strong>
        <span>${escapeHtml(c.era)} &middot; ${cnt} burials</span>
      </button>`;
    }).join('');
    cultureGridEl.querySelectorAll<HTMLButtonElement>('[data-cult]').forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.cult!;
        selectedCulture = selectedCulture === key ? null : key;
        renderCultureGrid();
        redraw();
      };
    });
  }

  function renderSitesStrip(): void {
    if (!sitesEl) return;
    const bySite = new Map<string, { count: number; clades: Set<string>; country: string }>();
    for (const s of allGeo) {
      if (!s.site || s.site.length < 3) continue;
      const entry = bySite.get(s.site) ?? { count: 0, clades: new Set<string>(), country: s.country };
      entry.count += 1;
      entry.clades.add(s.group);
      bySite.set(s.site, entry);
    }
    const top = [...bySite.entries()]
      .filter(([, v]) => v.clades.size >= 3 || v.country === 'Ireland')
      .sort((a, b) => (b[1].country === 'Ireland' ? 1 : 0) - (a[1].country === 'Ireland' ? 1 : 0) || b[1].count - a[1].count)
      .slice(0, 8);
    sitesEl.innerHTML = top
      .map(([site, v]) => `<button type="button" class="site-chip" data-site="${escapeHtml(site)}"><strong>${escapeHtml(site)}</strong> <span>${v.count} &middot; ${escapeHtml(v.country)}</span></button>`)
      .join('');
    sitesEl.querySelectorAll<HTMLButtonElement>('[data-site]').forEach((b) => {
      b.onclick = () => {
        searchText = b.dataset.site || '';
        if (searchInput) searchInput.value = searchText;
        redraw();
      };
    });
  }

  const allBurials = [...allGeo, ...allPend];
  const lookupSet = new Set(data.lookup.map((c) => c.clade));

  function nearestMappedClade(s: AncientSample): string {
    if (lookupSet.has(s.haplogroup)) return s.haplogroup;
    if (s.mrca && lookupSet.has(s.mrca)) return s.mrca;
    for (let i = s.ancestors.length - 1; i >= 0; i--) {
      if (lookupSet.has(s.ancestors[i])) return s.ancestors[i];
    }
    return s.mrca || s.group || 'L';
  }

  function renderDetail(s: AncientSample | null): void {
    if (!detailEl) return;
    if (!s) {
      const sampleIe = allGeo.find((x) => x.country === 'Ireland');
      if (sampleIe) return renderDetail(sampleIe);
      detailEl.innerHTML = '<p class="small-note" style="margin:0;">Click any burial dot on the map to inspect its mtDNA call, paired Y-DNA, radiocarbon date, and study citation.</p>';
      return;
    }
    const cit = getAncientCitation(s);
    const sexBadge =
      s.sex === 'F'
        ? '<span class="badge-neutral sex-badge-f">♀ Female</span>'
        : s.sex === 'M'
          ? '<span class="badge-neutral sex-badge-m">♂ Male</span>'
          : '<span class="badge-neutral">Sex unknown</span>';
    const targetClade = nearestMappedClade(s);
    const sameSite = s.site
      ? allBurials.filter((x) => x.code !== s.code && x.site && x.site.toLowerCase() === s.site.toLowerCase())
      : [];
    const coburialScope = sameSite.length
      ? `Other burials at ${s.site}`
      : s.country
        ? `Other burials in ${s.country}`
        : '';
    const coburials = (sameSite.length
      ? sameSite
      : s.country
        ? allBurials.filter((x) => x.code !== s.code && x.country === s.country)
        : []
    ).slice(0, 6);

    const coburialHtml = coburials.length
      ? `<div class="anc-coburials">
          <div class="mini-kicker" style="margin-bottom:0.35rem;">${escapeHtml(coburialScope)} (${coburials.length})</div>
          <div class="anc-coburial-list">
            ${coburials
              .map((b) => {
                const sx = b.sex === 'F' ? '♀ ' : b.sex === 'M' ? '♂ ' : '';
                return `<button type="button" class="anc-coburial-chip" data-coburial="${escapeHtml(b.code)}"><i style="background:${escapeHtml(b.color)}"></i>${sx}${escapeHtml(b.name)} <span>${escapeHtml(b.haplogroup)}</span></button>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

    detailEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
        <div>
          <h3 style="margin:0;">${escapeHtml(s.name)}</h3>
          <div class="muted" style="font-size:0.78rem;"><code>${escapeHtml(s.code)}</code> &middot; ${escapeHtml(s.site || 'Site n.s.')}, ${escapeHtml(s.country)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;justify-content:flex-end;">
          ${sexBadge}
          <button type="button" class="btn-secondary anc-copy-link" id="anc-copy-btn">Copy link</button>
        </div>
      </div>
      <div class="lookup-metrics" style="margin:0.65rem 0;">
        <span>mtDNA: <strong style="font-family:var(--font-mono);color:${escapeHtml(s.color)};">${escapeHtml(s.haplogroup)}</strong></span>
        ${s.haplogroup_y ? `<span>Y-DNA: <strong style="font-family:var(--font-mono);">${escapeHtml(s.haplogroup_y)}</strong></span>` : ''}
        <span>Date: <strong>${fmtYear(s.year_mean)}</strong></span>
      </div>
      ${s.culture || s.time_period ? `<p class="small-note" style="margin:0 0 0.5rem;"><strong>Context:</strong> ${escapeHtml([s.culture, s.time_period].filter(Boolean).join(' · '))}</p>` : ''}
      <p class="small-note" style="margin:0 0 0.65rem;"><strong>Source:</strong> <a href="${escapeHtml(cit.doiUrl)}" target="_blank" rel="noopener">${escapeHtml(cit.citation)} &nearr;</a></p>
      <div class="anc-deep-links">
        <div class="anc-deep-actions">
          ${callbacks.onOpenClade ? `<button type="button" class="btn-secondary" data-anc-action="router">Open in Router</button>` : ''}
          ${callbacks.onZoomTree ? `<button type="button" class="btn-secondary" data-anc-action="tree">View in Tree</button>` : ''}
          ${callbacks.onCompare ? `<button type="button" class="btn-secondary" data-anc-action="compare">Compare MRCA</button>` : ''}
          <a class="btn-secondary" href="${escapeHtml(discoverMtUrl(s.mrca || s.haplogroup, 'ancient'))}" target="_blank" rel="noopener">Discover &nearr;</a>
          <a class="btn-ghost" href="${escapeHtml(yfullMtUrl(s.mrca || s.haplogroup))}" target="_blank" rel="noopener">YFull &nearr;</a>
        </div>
        ${coburialHtml}
      </div>
    `;
    const copyLink = () => {
      const url = `${window.location.origin}${window.location.pathname}?tab=ancient&sample=${encodeURIComponent(s.code)}`;
      copyText(url, `Copied link to ${s.name}`).catch(() => {});
    };
    document.getElementById('anc-copy-btn')?.addEventListener('click', copyLink);
    detailEl.querySelector('[data-anc-action="router"]')?.addEventListener('click', () => {
      callbacks.onOpenClade?.(targetClade, s.ancestors);
    });
    detailEl.querySelector('[data-anc-action="tree"]')?.addEventListener('click', () => {
      callbacks.onZoomTree?.(targetClade, s.ancestors);
    });
    detailEl.querySelector('[data-anc-action="compare"]')?.addEventListener('click', () => {
      callbacks.onCompare?.(targetClade, s.ancestors);
    });
    detailEl.querySelectorAll<HTMLButtonElement>('[data-coburial]').forEach((btn) => {
      btn.addEventListener('click', () => focusSample(btn.dataset.coburial!));
    });
  }

  function renderTables(rows: AncientSample[]): void {
    if (tableEl) {
      const shown = rows.slice(0, 120);
      tableEl.innerHTML = `
        <thead><tr><th>Sample</th><th>Sex</th><th>mtDNA</th><th>Y-DNA</th><th>Date</th><th>Location</th></tr></thead>
        <tbody>
          ${shown
            .map(
              (s) => `<tr data-sample="${escapeHtml(s.code)}" style="cursor:pointer;">
                <td><strong>${escapeHtml(s.name)}</strong><div class="muted" style="font-size:0.7rem;"><code>${escapeHtml(s.code)}</code></div></td>
                <td>${s.sex === 'F' ? '♀' : s.sex === 'M' ? '♂' : '—'}</td>
                <td><code style="color:${escapeHtml(s.color)};font-weight:700;">${escapeHtml(s.haplogroup)}</code></td>
                <td><code>${escapeHtml(s.haplogroup_y || '—')}</code></td>
                <td>${fmtYear(s.year_mean)}</td>
                <td>${escapeHtml(s.site ? `${s.site}, ${s.country}` : s.country)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>`;
      tableEl.querySelectorAll<HTMLTableRowElement>('tr[data-sample]').forEach((tr) => {
        tr.onclick = () => focusSample(tr.dataset.sample!);
      });
    }
    if (tableNote) {
      tableNote.textContent = rows.length > 120 ? `Showing first 120 of ${rows.length.toLocaleString()} matching geocoded burials.` : `${rows.length.toLocaleString()} matching geocoded burials.`;
    }
    if (pendTableEl) {
      const pendShown = allPend.slice(0, 80);
      pendTableEl.innerHTML = `
        <thead><tr><th>Sample</th><th>mtDNA</th><th>Y-DNA</th><th>Date</th><th>Country</th></tr></thead>
        <tbody>
          ${pendShown
            .map(
              (s) => `<tr data-psample="${escapeHtml(s.code)}" style="cursor:pointer;">
                <td><strong>${escapeHtml(s.name)}</strong></td>
                <td><code>${escapeHtml(s.haplogroup)}</code></td>
                <td><code>${escapeHtml(s.haplogroup_y || '—')}</code></td>
                <td>${fmtYear(s.year_mean)}</td>
                <td>${escapeHtml(s.country)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>`;
      pendTableEl.querySelectorAll<HTMLTableRowElement>('tr[data-psample]').forEach((tr) => {
        tr.onclick = () => {
          const hit = allPend.find((x) => x.code === tr.dataset.psample);
          if (hit) renderDetail(hit);
        };
      });
    }
  }

  function redraw(): void {
    updateResetVisibility();
    const rows = filteredGeo();
    const cutoff = slider ? Number(slider.value) : 1600;
    if (yearLabel) yearLabel.textContent = fmtYear(cutoff);
    if (countLabel) countLabel.textContent = `${rows.length.toLocaleString()} shown`;

    stage!.innerHTML = '';
    const W = Math.max(300, stage!.clientWidth || 720);
    const H = Math.round(Math.min(500, Math.max(340, W * 0.62)));
    const preset = VIEW_PRESETS[activePreset] || VIEW_PRESETS['north-atlantic'];
    const proj = d3.geoMercator().center(preset.center).scale(preset.scale * (W / 720)).translate([W / 2, H / 2]);
    const pathGen = d3.geoPath(proj);

    const svgSel = d3.select(stage!).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto').style('border-radius', '8px');
    currentSvg = svgSel.node();
    svgSel.append('rect').attr('width', W).attr('height', H).attr('class', 'map-ocean');

    const g = svgSel.append('g');
    // Modern hotspot fill if enabled
    const overlayOn = Boolean(modernChk?.checked);
    const hotspotClade = selectedGroup === 'ALL' ? 'H' : selectedGroup === 'HV0/V' ? 'V' : selectedGroup === 'I/W/X' ? 'I' : selectedGroup;
    const hotspotMap = new Map<string, number>();
    const node = lookupByClade.get(hotspotClade);
    if (overlayOn && node) {
      for (const c of node.countries) {
        if (c.prevalence_pct !== null) hotspotMap.set(c.country, c.prevalence_pct);
      }
    }
    const maxPrev = d3.max([...hotspotMap.values()]) || 1;

    g.selectAll('path.land')
      .data(world.features)
      .join('path')
      .attr('class', 'land')
      .attr('d', pathGen as never)
      .attr('fill', (d: unknown) => {
        if (!overlayOn) return '';
        const idStr = String((d as { id?: string | number }).id ?? '').padStart(3, '0');
        const ctry = ISO_NUM_TO_COUNTRY[idStr];
        const prev = ctry ? hotspotMap.get(ctry) : undefined;
        if (!prev) return '';
        return `rgba(15, 118, 110, ${(0.08 + (prev / maxPrev) * 0.42).toFixed(3)})`;
      });

    // Jitter overlapping site coordinates slightly
    const siteCounts = new Map<string, number>();
    const pts = rows.map((s) => {
      const key = `${(s.lat ?? 0).toFixed(2)}_${(s.lon ?? 0).toFixed(2)}`;
      const idx = siteCounts.get(key) ?? 0;
      siteCounts.set(key, idx + 1);
      const [dx, dy] = idx === 0 ? [0, 0] : goldenJitter(idx, activePreset === 'ireland' ? 0.08 : 0.16);
      const xy = proj([(s.lon ?? 0) + dx, (s.lat ?? 0) + dy]) || [-99, -99];
      return { s, x: xy[0], y: xy[1] };
    });

    g.selectAll('circle.pin')
      .data(pts)
      .join('circle')
      .attr('class', 'pin')
      .attr('cx', (d) => d.x)
      .attr('cy', (d) => d.y)
      .attr('r', (d) => (d.s.code === pinnedCode ? 7 : d.s.country === 'Ireland' ? 5.2 : 3.8))
      .attr('fill', (d) => d.s.color)
      .attr('fill-opacity', (d) => (d.s.code === pinnedCode ? 1 : 0.8))
      .attr('stroke', (d) => (d.s.code === pinnedCode ? 'var(--ink)' : '#fff'))
      .attr('stroke-width', (d) => (d.s.code === pinnedCode ? 2 : 0.8))
      .style('cursor', 'pointer')
      .on('mousemove', (ev, d) => {
        const s = d.s;
        const sx = s.sex === 'F' ? '♀ ' : s.sex === 'M' ? '♂ ' : '';
        showTip(
          ev,
          `<strong>${sx}${escapeHtml(s.name)}</strong><br/>` +
            `mtDNA: <b>${escapeHtml(s.haplogroup)}</b>${s.haplogroup_y ? ` · Y: <b>${escapeHtml(s.haplogroup_y)}</b>` : ''}<br/>` +
            `${fmtYear(s.year_mean)} · ${escapeHtml(s.site ? `${s.site}, ${s.country}` : s.country)}`,
        );
      })
      .on('mouseleave', hideTip)
      .on('click', (_ev, d) => focusSample(d.s.code));

    const zoom = d3.zoom<SVGSVGElement, unknown>().scaleExtent([0.8, 16]).on('zoom', (ev) => g.attr('transform', ev.transform));
    svgSel.call(zoom);

    const ctrlBar = document.createElement('div');
    ctrlBar.className = 'map-zoom-controls';
    ctrlBar.innerHTML = `<button type="button" data-z="in" title="Zoom in">+</button><button type="button" data-z="out" title="Zoom out">&minus;</button><button type="button" data-z="reset" title="Reset view">&#8634;</button>`;
    stage!.appendChild(ctrlBar);
    ctrlBar.querySelector('[data-z="in"]')?.addEventListener('click', () => svgSel.transition().duration(250).call(zoom.scaleBy, 1.45));
    ctrlBar.querySelector('[data-z="out"]')?.addEventListener('click', () => svgSel.transition().duration(250).call(zoom.scaleBy, 1 / 1.45));
    ctrlBar.querySelector('[data-z="reset"]')?.addEventListener('click', () => svgSel.transition().duration(250).call(zoom.transform, d3.zoomIdentity));

    renderTables(rows);
    if (pinnedCode) {
      const hit = [...allGeo, ...allPend].find((x) => x.code === pinnedCode) ?? null;
      renderDetail(hit);
    } else {
      renderDetail(rows.find((x) => x.country === 'Ireland') ?? rows[0] ?? null);
    }
  }

  function focusSample(code: string): void {
    const hit = [...allGeo, ...allPend].find((x) => x.code.toLowerCase() === code.toLowerCase());
    if (!hit) return;
    if (slider && hit.year_mean !== null && hit.year_mean > Number(slider.value)) {
      slider.value = String(Math.max(1600, Math.ceil(hit.year_mean / 200) * 200));
    }
    if (ieOnlyChk?.checked && hit.country !== 'Ireland' && hit.country !== 'Northern Ireland') {
      ieOnlyChk.checked = false;
    }
    if (selectedGroup !== 'ALL' && hit.group !== selectedGroup) {
      selectedGroup = 'ALL';
      renderPills();
    }
    if (selectedCulture !== null) {
      selectedCulture = null;
      renderCultureGrid();
    }
    if (sexSel && sexSel.value !== 'all' && hit.sex !== sexSel.value) {
      sexSel.value = 'all';
    }
    if (ydnaSel && ydnaSel.value !== 'all' && !matchesYdna(hit, ydnaSel.value)) {
      ydnaSel.value = 'all';
    }
    if (searchText.trim()) {
      searchText = '';
      if (searchInput) searchInput.value = '';
    }
    pinnedCode = hit.code;
    onSelectSample?.(hit.code);
    renderDetail(hit);
    redraw();
  }

  // Wire controls
  slider?.addEventListener('input', redraw);
  ieOnlyChk?.addEventListener('change', () => {
    if (ieOnlyChk.checked) activePreset = 'ireland';
    redraw();
  });
  modernChk?.addEventListener('change', redraw);
  sexSel?.addEventListener('change', redraw);
  ydnaSel?.addEventListener('change', redraw);
  searchInput?.addEventListener('input', () => {
    searchText = searchInput.value;
    redraw();
  });
  resetBtn?.addEventListener('click', () => {
    selectedGroup = 'ALL';
    selectedCulture = null;
    searchText = '';
    if (searchInput) searchInput.value = '';
    if (ieOnlyChk) ieOnlyChk.checked = false;
    if (sexSel) sexSel.value = 'all';
    if (ydnaSel) ydnaSel.value = 'all';
    renderPills();
    renderCultureGrid();
    redraw();
  });
  document.querySelectorAll<HTMLButtonElement>('[data-map-view]').forEach((btn) => {
    btn.onclick = () => {
      activePreset = btn.dataset.mapView || 'north-atlantic';
      document.querySelectorAll<HTMLButtonElement>('[data-map-view]').forEach((b) => b.classList.toggle('active', b === btn));
      redraw();
    };
  });
  playBtn?.addEventListener('click', () => {
    if (!slider) return;
    if (playTimer) {
      window.clearInterval(playTimer);
      playTimer = null;
      playBtn.innerHTML = '&#9654; Play Timeline';
      return;
    }
    if (Number(slider.value) >= 1600) slider.value = '-8000';
    playBtn.innerHTML = '&#10074;&#10074; Pause';
    playTimer = window.setInterval(() => {
      const next = Number(slider.value) + 400;
      if (next > 1600) {
        slider.value = '1600';
        window.clearInterval(playTimer!);
        playTimer = null;
        playBtn.innerHTML = '&#9654; Play Timeline';
      } else {
        slider.value = String(next);
      }
      redraw();
    }, 650);
  });

  document.getElementById('export-anc-svg')?.addEventListener('click', () => {
    void exportSvgWithCitation(currentSvg, 'ireland-mtdna-ancient-map', 'svg', `Ireland & North Atlantic Ancient mtDNA Map · ${data.meta.tree_name}`);
  });
  document.getElementById('export-anc-png')?.addEventListener('click', () => {
    void exportSvgWithCitation(currentSvg, 'ireland-mtdna-ancient-map', 'png', `Ireland & North Atlantic Ancient mtDNA Map · ${data.meta.tree_name}`);
  });
  document.getElementById('export-anc-csv')?.addEventListener('click', () => {
    const rows = filteredGeo();
    downloadCsv(
      'ireland-mtdna-ancient-burials.csv',
      ['SampleCode', 'Name', 'Sex', 'mtDNA', 'PairedYDNA', 'YearMean', 'Country', 'Site', 'Culture', 'Lat', 'Lon', 'Publication'],
      rows.map((r) => [r.code, r.name, r.sex, r.haplogroup, r.haplogroup_y || '', r.year_mean, r.country, r.site, r.culture, r.lat, r.lon, r.pub || '']),
    );
  });

  renderPills();
  renderEraStrip();
  renderCultureGrid();
  renderSitesStrip();
  redraw();

  return { redraw, focusSample };
}
