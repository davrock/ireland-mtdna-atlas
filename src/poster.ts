import * as d3 from 'd3';
import { feature } from 'topojson-client';
import countriesAtlas from 'world-atlas/countries-110m.json';
import type { IrelandMtAtlasData } from './types';

function fmtYear(y: number): string {
  return y < 0 ? `${Math.abs(y).toLocaleString()} BCE` : `${y.toLocaleString()} CE`;
}

async function renderPoster() {
  const core = (await fetch('./data/ireland-mtdna-atlas.core.json').then((r) => r.json())) as Omit<IrelandMtAtlasData, 'ancient'>;
  const rest = (await fetch('./data/ireland-mtdna-atlas.rest.json').then((r) => r.json())) as Pick<IrelandMtAtlasData, 'ancient'>;
  const data: IrelandMtAtlasData = { ...core, ...rest };
  const m = data.meta;

  document.getElementById('p-sub')!.textContent = `Aggregate synthesis of ${m.ie_total_testers.toLocaleString()} Ireland-EKA testers (+${m.ni_total_testers.toLocaleString()} NI) on ${m.tree_name}.`;
  document.getElementById('pk-ie')!.textContent = m.ie_total_testers.toLocaleString();
  document.getElementById('pk-h')!.textContent = `${m.h_ie_pct}% / ${m.non_h_ie_pct}%`;
  document.getElementById('pk-anc')!.textContent = `${m.ancient_geocoded} (IE ${m.ancient_ireland_count})`;
  document.getElementById('pk-cl')!.textContent = `${m.clades_mapped} / ${m.router_project_count}`;
  document.getElementById('p-anc-badge')!.textContent = `♀ ${m.ancient_female_count} · ♂ ${m.ancient_male_count}`;
  document.getElementById('p-map-note')!.textContent = `Plotted: ${m.ancient_geocoded} geocoded North Atlantic burials (+${m.ancient_pending_count} awaiting coordinates).`;
  document.getElementById('p-foot-l')!.textContent = `Ireland mtDNA Atlas · ${m.tree_name} (${m.generated_at_utc.slice(0, 10)}) · Aggregate public data only — zero PII (EU GDPR-clean).`;

  // Panel A: LTT Waves
  const lttEl = document.getElementById('p-ltt')!;
  const W = 720, H = 310, mg = { top: 18, right: 16, bottom: 32, left: 42 };
  const bins = data.ltt.centuries;
  const keys = ['H', 'U5', 'K', 'J & T', 'V / I / W / X'].filter((k) => data.ltt.series[k]);
  document.getElementById('p-ltt-lg')!.innerHTML = keys.map((k) => `<span><i class="lg-dot" style="background:${data.ltt.series[k].color}"></i>${data.ltt.series[k].label}</span>`).join('');
  const maxY = d3.max(keys, (k) => d3.max(data.ltt.series[k].ci) ?? 0) ?? 1;
  const x = d3.scaleLinear().domain([bins[0], bins[bins.length - 1]]).range([mg.left, W - mg.right]);
  const y = d3.scaleLinear().domain([0, maxY * 1.12]).nice().range([H - mg.bottom, mg.top]);
  const svgA = d3.select(lttEl).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', '100%');
  for (const k of keys) {
    const line = d3.line<number>().x((_, i) => x(bins[i])).y((d) => y(d)).curve(d3.curveMonotoneX);
    svgA.append('path').datum(data.ltt.series[k].ci).attr('d', line).attr('fill', 'none').attr('stroke', data.ltt.series[k].color).attr('stroke-width', 2.2);
  }
  svgA.append('g').attr('transform', `translate(0,${H - mg.bottom})`).call(d3.axisBottom(x).ticks(7).tickFormat((d) => fmtYear(Number(d))));
  svgA.append('g').attr('transform', `translate(${mg.left},0)`).call(d3.axisLeft(y).ticks(5));

  // Panel B: North Atlantic Ancient Map
  const mapEl = document.getElementById('p-map')!;
  const mW = 720, mH = 310;
  const proj = d3.geoMercator().center([1, 54]).scale(780).translate([mW / 2, mH / 2]);
  const pg = d3.geoPath(proj);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const world = feature(countriesAtlas as any, (countriesAtlas as any).objects.countries) as any;
  const svgB = d3.select(mapEl).append('svg').attr('viewBox', `0 0 ${mW} ${mH}`).style('width', '100%').style('height', '100%');
  svgB.append('rect').attr('width', mW).attr('height', mH).attr('fill', '#e0f2fe');
  svgB.selectAll('path.land').data(world.features).join('path').attr('d', pg as never).attr('fill', '#f1f5f9').attr('stroke', '#cbd5e1').attr('stroke-width', 0.6);
  const topGroups = [['H', '#0f766e'], ['U5', '#7c3aed'], ['K', '#0284c7'], ['J', '#d97706'], ['T', '#ea580c'], ['HV0/V', '#0891b2'], ['I/W/X', '#16a34a']];
  document.getElementById('p-map-lg')!.innerHTML = topGroups.map(([k, c]) => `<span><i class="lg-dot" style="background:${c}"></i>${k}</span>`).join('');
  svgB.selectAll('circle.pin')
    .data(data.ancient.geocoded)
    .join('circle')
    .attr('cx', (d) => (proj([d.lon!, d.lat!]) || [0, 0])[0])
    .attr('cy', (d) => (proj([d.lon!, d.lat!]) || [0, 0])[1])
    .attr('r', (d) => (d.country === 'Ireland' ? 4.8 : 3.2))
    .attr('fill', (d) => d.color)
    .attr('fill-opacity', 0.78)
    .attr('stroke', '#fff')
    .attr('stroke-width', 0.5);

  // Panel C: Composition bars
  const fmtLiving = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : `${Math.round(n / 1_000).toLocaleString()}k`);
  const maxPct = d3.max(data.composition.top_summary, (c) => c.ie_share_pct) || 1;
  document.getElementById('p-clades')!.innerHTML = data.composition.top_summary
    .map(
      (c) => `<div class="bar-row"><span class="bar-lbl">${c.clade}</span><span class="bar-track"><div class="bar-fill" style="width:${Math.max(2, (c.ie_share_pct / maxPct) * 100)}%;background:${c.color};"></div></span><span class="bar-val">${c.ie_share_pct.toFixed(1)}% · ~${fmtLiving(c.est_living_ie)}</span></div>`,
    )
    .join('');

  // Panel D: Variant Stability
  const vs = data.variant_stats;
  const totV = Math.max(1, vs.total_own_variants);
  const colors: Record<string, string> = { Coding: '#0f766e', HVR1: '#dc2626', HVR2: '#d97706', HVR3: '#7c3aed', Slow: '#166534', Medium: '#b45309', Fast: '#b91c1c' };
  const renderBars = (title: string, rows: [string, number][]) =>
    `<div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#475569;margin:8px 0 5px;">${title}</div>` +
    rows.map(([k, v]) => `<div class="bar-row"><span class="bar-lbl">${k}</span><span class="bar-track"><div class="bar-fill" style="width:${Math.max(2, (v / totV) * 100)}%;background:${colors[k] || '#64748b'};"></div></span><span class="bar-val">${((v / totV) * 100).toFixed(1)}%</span></div>`).join('');
  document.getElementById('p-vars')!.innerHTML =
    renderBars(`By Region (${totV.toLocaleString()} defining variants)`, Object.entries(vs.by_region)) +
    renderBars('By Mutation Rate Class', Object.entries(vs.by_rate));

  document.body.dataset.posterReady = 'true';
}

void renderPoster();
