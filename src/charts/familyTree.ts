import * as d3 from 'd3';
import type { IrelandMtAtlasData, LookupClade } from '../types';
import { discoverMtUrl, yfullMtUrl } from '../utils/editorialAtlas';
import { cladeSlug, normalizeVariantToken } from '../utils/lineage';
import { escapeHtml, type TipFn } from './composition';

type ColorMode = 'branch' | 'era' | 'bottleneck';

export interface FamilyTreeController {
  zoomToClade: (clade: string) => boolean;
  redraw: () => void;
}

export interface FamilyTreeOptions {
  showTip: TipFn;
  hideTip: () => void;
  openProfile: (clade: string) => void;
  onCompare?: (clade: string) => void;
  onSelect?: (clade: string) => void;
}

const QUICK_ZOOM = [
  'L', 'R', 'H', 'H1', 'H3', 'H5', 'U5', 'U5a', 'U5a1', 'U5b', 'U5b1',
  'K', 'K1a', 'J', 'J1c', 'T', 'T2b', 'V', 'I', 'W', 'X',
];

const ERA_BINS: [number, string, string][] = [
  [-20000, '#57534e', 'Paleolithic (>20,000 BCE)'],
  [-10000, '#7c2d12', 'Late Ice Age (20k–10k BCE)'],
  [-4500, '#7c3aed', 'Mesolithic (10k–4500 BCE)'],
  [-2500, '#0f766e', 'Neolithic (4500–2500 BCE)'],
  [-800, '#d97706', 'Bronze Age (2500–800 BCE)'],
  [400, '#16a34a', 'Iron Age & Roman (800 BCE–400 CE)'],
  [Infinity, '#2563eb', 'Medieval & later (>400 CE)'],
];

const GAP_BINS: [number, string, string][] = [
  [10000, '#991b1b', '10,000+ years'],
  [5000, '#dc2626', '5,000–9,999 yrs'],
  [2500, '#ea580c', '2,500–4,999 yrs'],
  [1000, '#f59e0b', '1,000–2,499 yrs'],
  [0, '#94a3b8', 'Under 1,000 yrs'],
];

function fmtYear(y: number | null | undefined): string {
  if (y === null || y === undefined) return 'n.d.';
  return y < 0 ? `${Math.abs(Math.round(y)).toLocaleString()} BCE` : `${Math.round(y).toLocaleString()} CE`;
}

function eraColor(y: number | null): string {
  if (y === null) return '#cbd5e1';
  return (ERA_BINS.find(([max]) => y <= max) ?? ERA_BINS[ERA_BINS.length - 1])[1];
}

function gapColor(yrs: number | null): string {
  if (yrs === null) return '#cbd5e1';
  return (GAP_BINS.find(([min]) => yrs >= min) ?? GAP_BINS[GAP_BINS.length - 1])[1];
}

interface TreeNode {
  clade: string;
  data: LookupClade;
  children: TreeNode[];
  ownWeight: number;
}

type Wedge = d3.HierarchyRectangularNode<TreeNode>;

export function initFamilyTreeModule(
  data: IrelandMtAtlasData,
  paths: Map<string, string[]>,
  opts: FamilyTreeOptions,
): FamilyTreeController {
  const sunburstEl = document.getElementById('tree-sunburst');
  const breadcrumbEl = document.getElementById('tree-breadcrumb');
  const legendEl = document.getElementById('tree-legend');
  const detailEl = document.getElementById('tree-detail');
  const scatterEl = document.getElementById('tree-scatter');
  const quickZoomEl = document.getElementById('tree-quick-zoom');
  if (!sunburstEl || !breadcrumbEl || !detailEl) return { zoomToClade: () => false, redraw: () => {} };

  const byClade = new Map(data.lookup.map((c) => [c.clade, c]));
  const totalIe = Math.max(1, data.meta.ie_total_testers);

  // Build connected tree rooted at L, sized by ie_count
  const childrenMap = new Map<string, LookupClade[]>();
  for (const c of data.lookup) {
    if (c.parent && byClade.has(c.parent) && c.ie_count > 0) {
      const arr = childrenMap.get(c.parent);
      if (arr) arr.push(c);
      else childrenMap.set(c.parent, [c]);
    }
  }

  function makeNode(clade: string): TreeNode {
    const info = byClade.get(clade)!;
    const chList = (childrenMap.get(clade) ?? []).sort((a, b) => b.ie_count - a.ie_count);
    const chNodes = chList.map((ch) => makeNode(ch.clade));
    const childSum = d3.sum(chNodes, (n) => n.data.ie_count);
    return {
      clade,
      data: info,
      children: chNodes,
      ownWeight: Math.max(chNodes.length === 0 ? Math.max(1, info.ie_count) : 0, info.ie_count - childSum),
    };
  }

  const rootData = byClade.has('L') ? makeNode('L') : makeNode(data.lookup[0].clade);
  const fullHier = d3
    .hierarchy<TreeNode>(rootData, (d) => d.children)
    .sum((d) => Math.max(0, d.ownWeight))
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

  let colorMode: ColorMode = 'branch';
  let focusClade = byClade.has('R') ? 'R' : rootData.clade;

  function fillOf(w: Wedge): string {
    if (colorMode === 'era') return eraColor(w.data.data.tmrca_mean);
    if (colorMode === 'bottleneck') return gapColor(w.data.data.bottleneck_yrs);
    return w.data.data.color || '#64748b';
  }

  function renderLegend(): void {
    if (!legendEl) return;
    if (colorMode === 'branch') {
      legendEl.innerHTML = [
        ['H', '#0f766e'], ['U5', '#7c3aed'], ['K', '#0284c7'], ['J', '#d97706'],
        ['T', '#ea580c'], ['HV0/V', '#0891b2'], ['I/W/X', '#16a34a'], ['Other', '#64748b'],
      ]
        .map(([lbl, col]) => `<span class="legend-item"><span class="ie-swatch" style="background:${col};"></span>${lbl}</span>`)
        .join('');
    } else if (colorMode === 'era') {
      legendEl.innerHTML = ERA_BINS.map(([, col, lbl]) => `<span class="legend-item"><span class="ie-swatch" style="background:${col};"></span>${lbl}</span>`).join('');
    } else {
      legendEl.innerHTML = GAP_BINS.map(([, col, lbl]) => `<span class="legend-item"><span class="ie-swatch" style="background:${col};"></span>${lbl}</span>`).join('');
    }
  }

  function renderQuickZoom(): void {
    if (!quickZoomEl) return;
    quickZoomEl.innerHTML = QUICK_ZOOM.filter((c) => byClade.has(c))
      .map(
        (c) => `<button type="button" class="ie-pill ${c === focusClade ? 'active' : ''}" data-qz="${escapeHtml(c)}">${escapeHtml(c)}</button>`,
      )
      .join('');
    quickZoomEl.querySelectorAll<HTMLButtonElement>('[data-qz]').forEach((b) => {
      b.onclick = () => zoomToClade(b.dataset.qz!);
    });
  }

  function renderBreadcrumb(): void {
    const chain = paths.get(focusClade) ?? [focusClade];
    breadcrumbEl!.innerHTML = chain
      .filter((c) => byClade.has(c))
      .map((c, idx, arr) =>
        idx === arr.length - 1
          ? `<strong>${escapeHtml(c)}</strong>`
          : `<button type="button" class="bc-btn" data-bc="${escapeHtml(c)}">${escapeHtml(c)}</button>`,
      )
      .join(' <span class="muted">&rsaquo;</span> ');
    breadcrumbEl!.querySelectorAll<HTMLButtonElement>('[data-bc]').forEach((b) => {
      b.onclick = () => zoomToClade(b.dataset.bc!);
    });
  }

  function renderDetail(clade: string): void {
    const c = byClade.get(clade);
    if (!c) return;
    const vars = c.own_variants.slice(0, 6);
    detailEl!.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
        <div>
          <h3 style="margin:0;font-family:var(--font-mono);">${escapeHtml(c.clade)}</h3>
          <div class="muted" style="font-size:0.8rem;">${escapeHtml(c.label)}</div>
        </div>
        <span class="badge-neutral">${escapeHtml(c.group)}</span>
      </div>
      <div class="lookup-metrics" style="margin:0.65rem 0;">
        <span><strong>${c.ie_count.toLocaleString()}</strong> IE testers (${c.ie_pct.toFixed(2)}%)</span>
        <span>TMRCA: <strong>${fmtYear(c.tmrca_mean)}</strong></span>
        <span>Formed: <strong>${fmtYear(c.formed_mean)}</strong></span>
        ${c.bottleneck_yrs ? `<span>Bottleneck: <strong>${c.bottleneck_yrs.toLocaleString()} yrs</strong></span>` : ''}
      </div>
      <div class="muted" style="font-size:0.78rem;margin-bottom:0.55rem;">
        Defining variants: <strong>${c.own_variants.length}</strong> own &middot; ${c.coding_count} coding / ${c.hvr_count} HVR across lineage &middot; ${c.slow_count} slow / ${c.fast_count} fast
      </div>
      ${vars.length ? `<div style="display:flex;flex-wrap:wrap;gap:0.35rem;margin-bottom:0.65rem;">${vars
        .map((v) => {
          const isFast = v.rate_class.toLowerCase() === 'fast' || v.region.toLowerCase().startsWith('hvr');
          return `<span class="${isFast ? 'badge-warn' : 'badge-neutral'}" style="font-family:var(--font-mono);font-size:0.7rem;" title="${escapeHtml(v.region)} · ${escapeHtml(v.rate_class)}">${escapeHtml(v.name)} (${escapeHtml(v.region)})</span>`;
        })
        .join('')}</div>` : ''}
      <div style="display:flex;flex-wrap:wrap;gap:0.45rem;">
        <button type="button" class="btn-primary" id="td-open-router" style="padding:0.35rem 0.75rem;font-size:0.78rem;">Open in Router</button>
        <a class="btn-secondary" href="./clade/${encodeURIComponent(cladeSlug(c.clade))}/" style="padding:0.35rem 0.75rem;font-size:0.78rem;">Clade Page</a>
        ${opts.onCompare ? `<button type="button" class="btn-secondary" id="td-compare" style="padding:0.35rem 0.75rem;font-size:0.78rem;">Compare</button>` : ''}
        <a class="btn-ghost" href="${escapeHtml(discoverMtUrl(c.clade))}" target="_blank" rel="noopener" style="padding:0.35rem 0.65rem;font-size:0.78rem;">Discover &nearr;</a>
        <a class="btn-ghost" href="${escapeHtml(yfullMtUrl(c.clade))}" target="_blank" rel="noopener" style="padding:0.35rem 0.65rem;font-size:0.78rem;">YFull &nearr;</a>
      </div>
    `;
    detailEl!.querySelector('#td-open-router')?.addEventListener('click', () => opts.openProfile(c.clade));
    detailEl!.querySelector('#td-compare')?.addEventListener('click', () => opts.onCompare?.(c.clade));
  }

  function renderSunburst(): void {
    sunburstEl!.innerHTML = '';
    const subNode = byClade.has(focusClade) ? makeNode(focusClade) : rootData;
    const subHier = d3
      .hierarchy<TreeNode>(subNode, (d) => d.children)
      .sum((d) => Math.max(0, d.ownWeight))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    const maxDepth = Math.min(5, Math.max(1, subHier.height));
    const size = Math.min(560, Math.max(280, sunburstEl!.clientWidth || 500));
    const radius = size / 2 - 12;

    const partition = d3.partition<TreeNode>().size([2 * Math.PI, maxDepth + 1]);
    const root = partition(subHier) as Wedge;
    const arc = d3
      .arc<Wedge>()
      .startAngle((d) => d.x0)
      .endAngle((d) => d.x1)
      .padAngle((d) => Math.min((d.x1 - d.x0) / 2, 0.008))
      .padRadius(radius / 2)
      .innerRadius((d) => Math.max(0, (d.y0 / (maxDepth + 1)) * radius))
      .outerRadius((d) => Math.max(0, ((Math.min(d.y1, maxDepth + 1) - 0.04) / (maxDepth + 1)) * radius));

    const svg = d3
      .select(sunburstEl!)
      .append('svg')
      .attr('viewBox', `${-size / 2} ${-size / 2} ${size} ${size}`)
      .style('width', '100%')
      .style('max-width', `${size}px`)
      .style('height', 'auto')
      .style('display', 'block')
      .style('margin', '0 auto');

    const visible = root.descendants().filter((d) => d.depth > 0 && d.depth <= maxDepth && d.x1 - d.x0 > 0.012);

    svg
      .selectAll('path.wedge')
      .data(visible)
      .join('path')
      .attr('class', 'wedge')
      .attr('d', (d) => arc(d) ?? '')
      .attr('fill', (d) => fillOf(d))
      .attr('fill-opacity', (d) => Math.max(0.45, 0.92 - d.depth * 0.09))
      .attr('stroke', 'var(--surface)')
      .attr('stroke-width', 1)
      .style('cursor', 'pointer')
      .on('mousemove', (ev, d) => {
        const c = d.data.data;
        opts.showTip(
          ev,
          `<strong>${escapeHtml(c.clade)}</strong> (${escapeHtml(c.group)})<br/>` +
            `Ireland-EKA: <b>${c.ie_count.toLocaleString()}</b> (${((c.ie_count / totalIe) * 100).toFixed(2)}%)<br/>` +
            `TMRCA: <b>${fmtYear(c.tmrca_mean)}</b><br/>` +
            `Variants: ${c.coding_count} coding / ${c.hvr_count} HVR<br/>` +
            `<em>Click to zoom in</em>`,
        );
      })
      .on('mouseleave', opts.hideTip)
      .on('click', (_ev, d) => zoomToClade(d.data.clade));

    // Arc labels for wider wedges
    svg
      .selectAll('text.wedge-lbl')
      .data(visible.filter((d) => (d.x1 - d.x0) * (d.y0 + 1) > 0.36 && d.depth <= 3))
      .join('text')
      .attr('transform', (d) => {
        const x = (((d.x0 + d.x1) / 2) * 180) / Math.PI;
        const y = (((d.y0 + d.y1) / 2) / (maxDepth + 1)) * radius;
        return `rotate(${x - 90}) translate(${y},0) rotate(${x < 180 ? 0 : 180})`;
      })
      .attr('dy', '0.35em')
      .attr('text-anchor', 'middle')
      .style('font-size', '10px')
      .style('font-weight', '700')
      .style('fill', '#fff')
      .style('pointer-events', 'none')
      .text((d) => (d.data.clade.length > 9 ? `${d.data.clade.slice(0, 8)}…` : d.data.clade));

    // Centre button zooms out one step
    const parentName = byClade.get(focusClade)?.parent;
    const center = svg.append('g').style('cursor', parentName ? 'pointer' : 'default');
    center
      .append('circle')
      .attr('r', Math.max(28, radius / (maxDepth + 1) - 2))
      .attr('fill', 'var(--surface-alt)')
      .attr('stroke', 'var(--border-strong)');
    center
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', parentName ? '-0.1em' : '0.35em')
      .style('font-size', '12px')
      .style('font-weight', '800')
      .style('font-family', 'var(--font-mono)')
      .style('fill', 'var(--ink)')
      .text(focusClade);
    if (parentName && byClade.has(parentName)) {
      center
        .append('text')
        .attr('text-anchor', 'middle')
        .attr('dy', '1.15em')
        .style('font-size', '9px')
        .style('fill', 'var(--ink-muted)')
        .text(`↑ ${parentName}`);
      center.on('click', () => zoomToClade(parentName));
    }

    renderBreadcrumb();
    renderQuickZoom();
    renderLegend();
    renderDetail(focusClade);
    void fullHier;
  }

  function renderScatter(): void {
    if (!scatterEl) return;
    scatterEl.innerHTML = '';
    const pts = data.lookup.filter(
      (c) => c.clade !== 'L' && c.ie_count >= 5 && c.bottleneck_yrs !== null && c.bottleneck_yrs >= 200,
    );
    const width = Math.max(260, scatterEl.clientWidth || 380);
    const height = 240;
    const m = { top: 14, right: 16, bottom: 34, left: 46 };
    const x = d3
      .scaleLog()
      .domain([Math.max(150, (d3.min(pts, (d) => d.bottleneck_yrs!) ?? 200) * 0.8), (d3.max(pts, (d) => d.bottleneck_yrs!) ?? 15000) * 1.15])
      .range([m.left, width - m.right]);
    const y = d3
      .scaleLog()
      .domain([Math.max(1, (d3.min(pts, (d) => d.ie_count) ?? 5) * 0.6), (d3.max(pts, (d) => d.ie_count) ?? 5000) * 1.35])
      .range([height - m.bottom, m.top]);

    const svg = d3.select(scatterEl).append('svg').attr('viewBox', `0 0 ${width} ${height}`).style('width', '100%').style('height', 'auto');
    svg
      .append('g')
      .attr('transform', `translate(0,${height - m.bottom})`)
      .call(d3.axisBottom(x).ticks(4, '~s'))
      .selectAll('text')
      .style('fill', 'var(--ink-muted)')
      .style('font-size', '10px');
    svg
      .append('g')
      .attr('transform', `translate(${m.left},0)`)
      .call(d3.axisLeft(y).ticks(4, '~s'))
      .selectAll('text')
      .style('fill', 'var(--ink-muted)')
      .style('font-size', '10px');
    svg
      .append('text')
      .attr('x', (m.left + width - m.right) / 2)
      .attr('y', height - 5)
      .attr('text-anchor', 'middle')
      .style('font-size', '10px')
      .style('fill', 'var(--ink-muted)')
      .text('Bottleneck Span (years, log)');

    svg
      .selectAll('circle.dot')
      .data(pts)
      .join('circle')
      .attr('cx', (d) => x(d.bottleneck_yrs!))
      .attr('cy', (d) => y(d.ie_count))
      .attr('r', (d) => (d.clade === focusClade ? 6.5 : 4.2))
      .attr('fill', (d) => d.color)
      .attr('fill-opacity', (d) => (d.clade === focusClade ? 1 : 0.72))
      .attr('stroke', (d) => (d.clade === focusClade ? 'var(--ink)' : 'var(--surface)'))
      .attr('stroke-width', (d) => (d.clade === focusClade ? 1.8 : 0.8))
      .style('cursor', 'pointer')
      .on('mousemove', (ev, d) => {
        opts.showTip(
          ev,
          `<strong>${escapeHtml(d.clade)}</strong><br/>` +
            `Ireland-EKA: <b>${d.ie_count.toLocaleString()}</b><br/>` +
            `Bottleneck: <b>${d.bottleneck_yrs!.toLocaleString()} yrs</b><br/>` +
            `TMRCA: ${fmtYear(d.tmrca_mean)}`,
        );
      })
      .on('mouseleave', opts.hideTip)
      .on('click', (_ev, d) => zoomToClade(d.clade));

    const labelSet = new Set(['H', 'U5', 'K', 'J', 'T', 'V', 'H1', 'H3', 'U5a1', 'U5b1']);
    svg
      .selectAll('text.slbl')
      .data(pts.filter((d) => labelSet.has(d.clade)))
      .join('text')
      .attr('x', (d) => x(d.bottleneck_yrs!) + 6)
      .attr('y', (d) => y(d.ie_count) + 3)
      .style('font-size', '9.5px')
      .style('font-weight', '700')
      .style('font-family', 'var(--font-mono)')
      .style('fill', 'var(--ink)')
      .style('pointer-events', 'none')
      .text((d) => d.clade);
  }

  function initVariantChecker(): void {
    const input = document.getElementById('variant-search-input') as HTMLInputElement | null;
    const out = document.getElementById('variant-search-results');
    if (!input || !out) return;

    function runLookup(raw: string): void {
      const qRaw = raw.trim().toUpperCase();
      const qNorm = normalizeVariantToken(raw);
      if (!qRaw && !qNorm) {
        out!.innerHTML = '<p class="small-note" style="margin:0;">Enter a mutation above or click a quick chip to check coding stability, fast HVR1/HVR2 recurrence, and back-mutations (<code>!</code>/<code>!!</code>) across all indexed Irish Mitotree clades.</p>';
        return;
      }
      const hits: { clade: string; ie_count: number; v: LookupClade['own_variants'][number]; exact: boolean }[] = [];
      for (const c of data.lookup) {
        for (const v of c.own_variants) {
          const vn = normalizeVariantToken(v.name);
          if ((qNorm && vn.includes(qNorm)) || v.name.toUpperCase().includes(qRaw)) {
            hits.push({ clade: c.clade, ie_count: c.ie_count, v, exact: vn === qNorm });
          }
        }
      }
      hits.sort((a, b) => (a.exact === b.exact ? 0 : a.exact ? -1 : 1) || b.ie_count - a.ie_count);
      if (!hits.length) {
        out!.innerHTML = `<p class="small-note" style="margin:0;">No defining mutation matching <code>${escapeHtml(qRaw)}</code> found in the loaded Irish clade set. Try <code>C16270T</code>, <code>A12308G</code>, <code>G16129A</code>, or <code>T16311C</code>.</p>`;
        return;
      }
      out!.innerHTML = hits
        .slice(0, 12)
        .map((h) => {
          const isBack = h.v.name.includes('!');
          const isDoubleBack = h.v.name.includes('!!');
          const isFast = h.v.rate_class.toLowerCase() === 'fast' || h.v.region.toLowerCase().startsWith('hvr') || isBack;
          const warnLabel = isDoubleBack ? '⚠ Double back-mutation !!' : isBack ? '⚠ Back-mutation !' : '⚠ Fast / recurrent trap!';
          return `<div class="var-hit-row">
            <div>
              <code style="font-weight:700;">${escapeHtml(h.v.name)}</code>
              &rarr; <button type="button" class="clade-link-btn" data-vz="${escapeHtml(h.clade)}">${escapeHtml(h.clade)}</button>
              <span class="muted" style="font-size:0.76rem;">(${h.ie_count.toLocaleString()} IE)</span>
            </div>
            <div style="display:flex;gap:0.35rem;flex-wrap:wrap;align-items:center;">
              <span class="badge-neutral">${escapeHtml(h.v.region)}</span>
              <span class="${isFast ? 'badge-warn' : 'badge-neutral'}">${isFast ? warnLabel : `✓ ${escapeHtml(h.v.rate_class)}`}</span>
              <a class="btn-ghost" style="padding:0.12rem 0.45rem;font-size:0.72rem;" href="./clade/${encodeURIComponent(cladeSlug(h.clade))}/">Clade page</a>
              ${opts.onCompare ? `<button type="button" class="btn-ghost" style="padding:0.12rem 0.45rem;font-size:0.72rem;" data-vcmp="${escapeHtml(h.clade)}">Compare MRCA</button>` : ''}
            </div>
          </div>`;
        })
        .join('');
      out!.querySelectorAll<HTMLButtonElement>('[data-vz]').forEach((b) => {
        b.onclick = () => zoomToClade(b.dataset.vz!);
      });
      out!.querySelectorAll<HTMLButtonElement>('[data-vcmp]').forEach((b) => {
        b.onclick = () => opts.onCompare?.(b.dataset.vcmp!);
      });
    }

    input.addEventListener('input', () => runLookup(input.value));
    document.querySelectorAll<HTMLButtonElement>('.var-chip').forEach((chip) => {
      chip.onclick = () => {
        input.value = chip.dataset.var || '';
        runLookup(input.value);
      };
    });
    runLookup('');
  }

  function zoomToClade(clade: string): boolean {
    if (!byClade.has(clade)) return false;
    focusClade = clade;
    opts.onSelect?.(clade);
    renderSunburst();
    renderScatter();
    return true;
  }

  document.querySelectorAll<HTMLButtonElement>('[data-tree-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      colorMode = (btn.dataset.treeColor as ColorMode) || 'branch';
      document.querySelectorAll<HTMLButtonElement>('[data-tree-color]').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderSunburst();
    });
  });

  renderSunburst();
  renderScatter();
  initVariantChecker();

  return {
    zoomToClade,
    redraw: () => {
      renderSunburst();
      renderScatter();
    },
  };
}
