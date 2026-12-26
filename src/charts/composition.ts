import * as d3 from 'd3';
import type { CompositionItem, IrelandMtAtlasData } from '../types';

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] || ch,
  );
}

export type TipFn = (evt: MouseEvent, html: string) => void;
export type CompMode = 'pct' | 'enrichment' | 'living';

export function showTip(evt: MouseEvent, html: string): void {
  const tip = document.getElementById('tooltip');
  if (!tip) return;
  tip.innerHTML = html;
  tip.hidden = false;
  const pad = 14;
  const rect = tip.getBoundingClientRect();
  let x = evt.clientX + pad;
  let y = evt.clientY + pad;
  if (x + rect.width > window.innerWidth - 10) x = evt.clientX - rect.width - pad;
  if (y + rect.height > window.innerHeight - 10) y = evt.clientY - rect.height - pad;
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${Math.max(8, y)}px`;
}

export function hideTip(): void {
  const tip = document.getElementById('tooltip');
  if (tip) tip.hidden = true;
}

function fmtLiving(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000).toLocaleString()}k`;
  return n.toLocaleString();
}

export function renderComposition(
  data: IrelandMtAtlasData,
  mode: CompMode,
  onSelectClade: (clade: string) => void,
  tipShow: TipFn = showTip,
  tipHide: () => void = hideTip,
): void {
  const stackedEl = document.getElementById('comp-stacked-bar');
  const chartEl = document.getElementById('comp-chart');
  const subEl = document.getElementById('comp-subtitle');
  const badgeEl = document.getElementById('comp-mode-badge');
  if (!stackedEl || !chartEl) return;

  const topItems = data.composition.top_summary;
  if (badgeEl) {
    badgeEl.textContent =
      mode === 'living'
        ? `Estimated living carriers (1.0× of ${data.meta.ie_population_millions}M)`
        : mode === 'enrichment'
          ? 'Irish share vs. global FTDNA'
          : 'All Ireland-EKA (%)';
  }
  if (subEl) {
    if (mode === 'pct') {
      subEl.textContent = `All ${data.meta.ie_total_testers.toLocaleString()} Ireland-EKA Mitotree testers partitioned into mutually exclusive maternal macro-groups summing exactly to 100%.`;
    } else if (mode === 'enrichment') {
      subEl.textContent = `Irish share divided by global FTDNA known-origin share (>1.0× = enriched in Ireland; <1.0× = more common outside Ireland).`;
    } else {
      subEl.textContent = `Both women and men inherit mtDNA from their mothers, so living carrier estimates multiply Irish prevalence by Ireland's FULL ${data.meta.ie_population_millions}M population (1.0×).`;
    }
  }

  const totalStack = d3.sum(topItems, (d) => d.ie_count) || 1;
  stackedEl.innerHTML = `
    <div class="ie-stack-bar">
      ${topItems
        .map((d) => {
          const pct = (100 * d.ie_count) / totalStack;
          const lbl = pct >= 8.5 ? `${pct.toFixed(1)}%` : '';
          return `<button type="button" class="ie-stack-seg" data-clade="${escapeHtml(d.clade)}" style="width:${pct.toFixed(2)}%;background:${escapeHtml(d.color)};border:0;color:#fff;cursor:pointer;" title="${escapeHtml(d.label)}: ${d.ie_count.toLocaleString()} (${pct.toFixed(2)}%)">${lbl}</button>`;
        })
        .join('')}
    </div>
    <div class="ie-stack-legend">
      ${topItems
        .map((d) => {
          const pct = (100 * d.ie_count) / totalStack;
          return `<span><span class="ie-swatch" style="background:${escapeHtml(d.color)};"></span><strong>${escapeHtml(d.clade)}:</strong> ${d.ie_count.toLocaleString()} (${pct.toFixed(1)}%)</span>`;
        })
        .join('')}
    </div>
  `;
  stackedEl.querySelectorAll<HTMLButtonElement>('button[data-clade]').forEach((b) => {
    const cl = b.dataset.clade!;
    const target = cl === 'I/W/X' ? 'I' : cl === 'HV0' ? 'HV0' : cl === 'U (other)' ? 'U' : cl === 'Other/Global' ? 'L' : cl;
    b.addEventListener('click', () => onSelectClade(target));
  });

  // Combine top H subclades and top non-H lineages for the comparative horizontal bar chart
  const pool: CompositionItem[] = [
    ...data.composition.h_breakdown.slice(0, 6),
    ...data.composition.non_h_breakdown.slice(0, 12),
  ]
    .filter((d) => (mode === 'enrichment' ? d.ie_enrichment !== null : d.ie_count > 0))
    .sort((a, b) => {
      if (mode === 'enrichment') return (b.ie_enrichment ?? 0) - (a.ie_enrichment ?? 0);
      return b.ie_count - a.ie_count;
    })
    .slice(0, 16);

  chartEl.innerHTML = '';
  const width = Math.max(280, chartEl.clientWidth || 860);
  const narrow = width < 560;
  const margin = { top: 28, right: narrow ? 92 : 124, bottom: 38, left: narrow ? 74 : 260 };
  const rowH = 26;
  const height = margin.top + margin.bottom + pool.length * rowH;

  const valOf = (d: CompositionItem): number => {
    if (mode === 'enrichment') return d.ie_enrichment ?? 0;
    if (mode === 'living') return d.est_living_ie;
    return d.ie_share_pct;
  };
  const maxVal = d3.max(pool, valOf) || 1;
  const x = d3.scaleLinear().domain([0, maxVal * 1.18]).range([margin.left, width - margin.right]);
  const y = d3.scaleBand().domain(pool.map((d) => d.clade)).range([margin.top, height - margin.bottom]).padding(0.22);

  const svg = d3.select(chartEl).append('svg').attr('viewBox', `0 0 ${width} ${height}`).style('width', '100%').style('height', 'auto').style('display', 'block');

  svg
    .append('text')
    .attr('x', narrow ? 4 : margin.left)
    .attr('y', 16)
    .style('font-size', narrow ? '11px' : '12px')
    .style('font-weight', '700')
    .style('fill', 'var(--ink-muted)')
    .text(
      mode === 'enrichment'
        ? narrow
          ? 'IE enrichment vs. global (1.0× dashed)'
          : 'Leading Irish Subclades — Enrichment vs. Global FTDNA (1.0× dashed line)'
        : mode === 'living'
          ? narrow
            ? 'Est. living carriers (1.0× of 5.3M)'
            : 'Estimated Living Carriers in Ireland (Full 5.3M Population, 1.0×)'
          : narrow
            ? 'Leading subclades (% of IE testers)'
            : 'Leading Irish Maternal Subclades — % of All Ireland-EKA Testers',
    );

  if (mode === 'enrichment' && x.domain()[1] >= 1) {
    svg
      .append('line')
      .attr('x1', x(1))
      .attr('x2', x(1))
      .attr('y1', margin.top)
      .attr('y2', height - margin.bottom)
      .attr('stroke', '#dc2626')
      .attr('stroke-dasharray', '4,4')
      .attr('stroke-width', 1.5);
  }

  svg
    .append('g')
    .attr('transform', `translate(0,${height - margin.bottom})`)
    .call(
      d3
        .axisBottom(x)
        .ticks(narrow ? 3 : 6)
        .tickFormat((v) =>
          mode === 'enrichment' ? `${v}×` : mode === 'living' ? fmtLiving(Number(v)) : `${v}%`,
        ),
    )
    .selectAll('text')
    .style('fill', 'var(--ink-muted)');

  svg
    .append('g')
    .attr('transform', `translate(${margin.left},0)`)
    .call(
      d3.axisLeft(y).tickFormat((cl) => {
        const hit = pool.find((r) => r.clade === cl);
        if (!hit) return cl;
        if (narrow) return cl.length > 9 ? `${cl.slice(0, 8)}…` : cl;
        return hit.label.length > 34 ? `${hit.label.slice(0, 33)}…` : hit.label;
      }),
    )
    .selectAll('text')
    .style('fill', 'var(--ink)')
    .style('font-size', narrow ? '10px' : '11px');

  const barTipHtml = (d: CompositionItem) =>
    `<strong>${escapeHtml(d.label)}</strong><br/>` +
    `Ireland-EKA: <b>${d.ie_count.toLocaleString()}</b> (${d.ie_share_pct.toFixed(2)}%)<br/>` +
    `Est. living in IE (1.0×): <b>~${fmtLiving(d.est_living_ie)}</b><br/>` +
    `IE vs Global: <b>${d.ie_enrichment !== null ? `${d.ie_enrichment.toFixed(2)}×` : '—'}</b><br/>` +
    `<em>Click to open router card</em>`;

  const bars = svg
    .selectAll('rect.bar')
    .data(pool)
    .join('rect')
    .attr('class', 'bar')
    .attr('tabindex', 0)
    .attr('role', 'button')
    .attr('aria-label', (d) => `${d.label}: ${d.ie_count.toLocaleString()} Ireland-EKA (${d.ie_share_pct.toFixed(2)}%), ~${fmtLiving(d.est_living_ie)} est. living carriers (1.0×)`)
    .attr('x', margin.left)
    .attr('y', (d) => y(d.clade) ?? 0)
    .attr('width', (d) => Math.max(2, x(valOf(d)) - margin.left))
    .attr('height', y.bandwidth())
    .attr('rx', 4)
    .attr('fill', (d) => d.color)
    .style('cursor', 'pointer')
    .on('mousemove', (evt, d) => tipShow(evt, barTipHtml(d)))
    .on('mouseleave', tipHide)
    .on('focus', function (_evt, d) {
      const r = (this as SVGRectElement).getBoundingClientRect();
      tipShow({ clientX: r.right, clientY: r.top } as MouseEvent, barTipHtml(d));
    })
    .on('blur', tipHide)
    .on('keydown', (evt: KeyboardEvent, d) => {
      if (evt.key === 'Enter' || evt.key === ' ') {
        evt.preventDefault();
        onSelectClade(d.clade);
      }
    })
    .on('click', (_evt, d) => onSelectClade(d.clade));

  bars.append('title').text((d) => `${d.label}: ${d.ie_count.toLocaleString()} IE (${d.ie_share_pct.toFixed(2)}%), ~${fmtLiving(d.est_living_ie)} living (1.0×)`);

  svg
    .selectAll('text.val')
    .data(pool)
    .join('text')
    .attr('class', 'val')
    .attr('x', (d) => x(valOf(d)) + 6)
    .attr('y', (d) => (y(d.clade) ?? 0) + y.bandwidth() / 2 + 4)
    .style('font-size', narrow ? '10px' : '11px')
    .style('font-weight', '600')
    .style('fill', 'var(--ink-muted)')
    .text((d) =>
      mode === 'enrichment'
        ? `${(d.ie_enrichment ?? 0).toFixed(2)}×`
        : mode === 'living'
          ? `~${fmtLiving(d.est_living_ie)}`
          : narrow
            ? `${d.ie_share_pct.toFixed(1)}% (${d.ie_count.toLocaleString()})`
            : `${d.ie_share_pct.toFixed(2)}% (${d.ie_count.toLocaleString()})`,
    );
}
