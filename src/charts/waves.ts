import * as d3 from 'd3';
import type { IrelandMtAtlasData } from '../types';
import { MTDNA_CLIMATE_HORIZONS } from '../utils/editorialAtlas';
import { exportSvgWithCitation } from '../utils/researchExport';
import { escapeHtml, hideTip, showTip, type TipFn } from './composition';

function fmtYear(y: number): string {
  return y < 0 ? `${Math.abs(y).toLocaleString()} BCE` : `${y.toLocaleString()} CE`;
}

export type LttSmooth = 'ci' | 'light' | 'raw';
export type LttMetric = 'share' | 'splits';

interface IrishMtAct {
  id: string;
  num: string;
  title: string;
  rangeLabel: string;
  start: number;
  end: number;
  accent: string;
  headline: string;
  narrative: string;
}

const IRISH_MT_ACTS: IrishMtAct[] = [
  {
    id: 'act1',
    num: 'Act I',
    title: 'Mesolithic Foragers',
    rangeLabel: '10,000–4500 BCE',
    start: -10000,
    end: -4500,
    accent: '#7c3aed',
    headline: 'Hunter-gatherer U5 mothers establish Ireland’s oldest surviving lineages',
    narrative:
      'As Ice Age glaciers retreated, Western Hunter-Gatherers crossed into Ireland carrying <strong>U5</strong> (like Killuragh Cave’s <code>KGH6</code>, <strong>U5b2a</strong>). Remarkably, nearly <strong>10%</strong> of modern Ireland-EKA maternal testers still belong to U5 today.',
  },
  {
    id: 'act2',
    num: 'Act II',
    title: 'Neolithic Megaliths',
    rangeLabel: '4500–2500 BCE',
    start: -4500,
    end: -2500,
    accent: '#0f766e',
    headline: 'Anatolian-derived farming women introduce K, J, T, H, V, and W1',
    narrative:
      'Passage-tomb and court-tomb builders across Ireland (Poulnabrone <strong>V / U5b1c</strong>, Ashleypark <strong>K2a9</strong>, Primrose Grange <strong>W1 / U5b2c4</strong>, Ballynahatty <strong>H</strong>) reshaped the island’s maternal gene pool alongside the earliest farming communities.',
  },
  {
    id: 'act3',
    num: 'Act III',
    title: 'Bronze Age Continuity',
    rangeLabel: '2500–800 BCE',
    start: -2500,
    end: -800,
    accent: '#d97706',
    headline: 'Steppe men arrive, yet maternal lines show deep local continuity',
    narrative:
      'While Bell Beaker arrivals replaced ~90% of Irish <em>paternal</em> lineages with R-L21, maternal lineages integrated both incoming Steppe/Central European branches (<strong>H1, H3, T1a, U5a</strong>) and resident Neolithic/Mesolithic mothers.',
  },
  {
    id: 'act4',
    num: 'Act IV',
    title: 'Iron Age & Atlantic',
    rangeLabel: '800 BCE–400 CE',
    start: -800,
    end: 400,
    accent: '#16a34a',
    headline: 'Regional starbursts across H1, H3, T2b, K1a, and U5',
    narrative:
      'During the Iron Age and Roman Warm Period, Atlantic trade corridors connected Ireland, Britain, Iberia, and Gaul — coinciding with regional expansions across <strong>H1/H3</strong>, <strong>T2b</strong>, <strong>K1a</strong>, and <strong>U5</strong> maternal subclades.',
  },
  {
    id: 'act5',
    num: 'Act V',
    title: 'Medieval & Viking',
    rangeLabel: '400–1600 CE',
    start: 400,
    end: 1600,
    accent: '#2563eb',
    headline: 'Norse, Norman & British maternal exchanges layer onto Ireland',
    narrative:
      'Viking Age burials (such as Finglas woman <code>VK544</code>, <strong>H24a18</strong>), medieval coastal trade, and later settlement added Scandinavian and continental branches to Ireland’s resilient maternal tapestry.',
  },
];

const SERIES_KEYS = ['H', 'U5', 'K', 'J & T', 'V / I / W / X'];

export interface WavesController {
  redraw: () => void;
}

export function initWavesModule(
  data: IrelandMtAtlasData,
  tipShow: TipFn = showTip,
  tipHide: () => void = hideTip,
): WavesController {
  const chartEl = document.getElementById('ltt-chart');
  const cumEl = document.getElementById('ltt-cum-chart');
  const insightsEl = document.getElementById('ltt-insights');
  const pillsEl = document.getElementById('ltt-pills');
  const actStripEl = document.getElementById('story-act-strip');
  const spotlightEl = document.getElementById('story-spotlight');
  const modeBadgeEl = document.getElementById('ltt-mode-badge');
  const chartTitleEl = document.getElementById('ltt-chart-title');
  const clearBtn = document.getElementById('story-clear-btn') as HTMLButtonElement | null;
  const playBtn = document.getElementById('story-play-btn') as HTMLButtonElement | null;
  const prevBtn = document.getElementById('story-prev-btn') as HTMLButtonElement | null;
  const nextBtn = document.getElementById('story-next-btn') as HTMLButtonElement | null;
  const climateChk = document.getElementById('ltt-show-climate') as HTMLInputElement | null;

  let smooth: LttSmooth = 'ci';
  let metric: LttMetric = 'share';
  let showClimate = Boolean(climateChk?.checked ?? true);
  let activeActIdx: number | null = null;
  let storyTimer: number | null = null;
  let mainSvg: SVGSVGElement | null = null;

  const availableKeys = SERIES_KEYS.filter((k) => Boolean(data.ltt.series[k]));
  const visible = new Set<string>(availableKeys);

  function renderPills(): void {
    if (!pillsEl) return;
    pillsEl.innerHTML = availableKeys
      .map((k) => {
        const s = data.ltt.series[k];
        const on = visible.has(k);
        return `<button type="button" class="pill-btn ${on ? 'active' : ''}" data-skey="${escapeHtml(k)}"><span class="swatch" style="background:${escapeHtml(s.color)};"></span>${escapeHtml(s.label)} (${s.clade_count})</button>`;
      })
      .join('');
    pillsEl.querySelectorAll<HTMLButtonElement>('[data-skey]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.skey!;
        if (visible.has(k) && visible.size > 1) visible.delete(k);
        else visible.add(k);
        renderPills();
        redraw();
      };
    });
  }

  function renderActs(): void {
    if (!actStripEl || !spotlightEl) return;
    actStripEl.innerHTML = IRISH_MT_ACTS.map(
      (a, idx) => `<button type="button" class="act-pill ${activeActIdx === idx ? 'active' : ''}" data-act="${idx}" style="--act-accent:${a.accent};">
        <span class="act-num">${a.num}</span>
        <strong>${a.title}</strong>
        <span class="act-range">${a.rangeLabel}</span>
      </button>`,
    ).join('');
    actStripEl.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.onclick = () => {
        const idx = Number(b.dataset.act);
        activeActIdx = activeActIdx === idx ? null : idx;
        renderActs();
        redraw();
      };
    });
    if (activeActIdx !== null) {
      const a = IRISH_MT_ACTS[activeActIdx];
      spotlightEl.innerHTML = `<div class="act-spotlight-card" style="border-left:4px solid ${a.accent};">
        <div class="act-spot-head"><strong>${a.num} · ${a.title} (${a.rangeLabel})</strong></div>
        <div class="act-spot-headline">${a.headline}</div>
        <p>${a.narrative}</p>
      </div>`;
      spotlightEl.hidden = false;
      if (clearBtn) clearBtn.hidden = false;
    } else {
      spotlightEl.innerHTML = '';
      spotlightEl.hidden = true;
      if (clearBtn) clearBtn.hidden = true;
    }
  }

  function seriesVals(k: string): number[] {
    const s = data.ltt.series[k];
    if (!s) return [];
    if (smooth === 'raw') return s.raw;
    if (smooth === 'light') return s.light;
    return s.ci;
  }

  function redraw(): void {
    if (!chartEl) return;
    const bins = data.ltt.centuries;
    const keys = availableKeys.filter((k) => visible.has(k));
    if (modeBadgeEl) modeBadgeEl.textContent = metric === 'share' ? '100% stacked share' : 'Smoothed branch splits / 200 yrs';
    if (chartTitleEl) chartTitleEl.textContent = metric === 'share' ? 'Irish Maternal Branching Share Over Time' : 'Irish Maternal New Branch Splits Over Time';

    // Build rows for d3.stack
    const rows = bins.map((yr, i) => {
      const r: Record<string, number> = { year: yr };
      let sum = 0;
      for (const k of keys) {
        const v = Math.max(0, seriesVals(k)[i] ?? 0);
        r[k] = v;
        sum += v;
      }
      if (metric === 'share' && sum > 0) {
        for (const k of keys) r[k] = (r[k] / sum) * 100;
      }
      return r;
    });

    chartEl.innerHTML = '';
    const W = Math.max(300, chartEl.clientWidth || 880);
    const H = 370;
    const m = { top: 28, right: 20, bottom: 40, left: 52 };
    const x = d3.scaleLinear().domain([bins[0], bins[bins.length - 1]]).range([m.left, W - m.right]);
    const maxY = metric === 'share' ? 100 : (d3.max(rows, (r) => d3.sum(keys, (k) => r[k])) ?? 1) * 1.12;
    const y = d3.scaleLinear().domain([0, maxY]).range([H - m.bottom, m.top]);

    const svg = d3.select(chartEl).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto');
    mainSvg = svg.node();

    // Paleoclimate horizons
    if (showClimate) {
      for (const hz of MTDNA_CLIMATE_HORIZONS) {
        if (hz.end < bins[0] || hz.start > bins[bins.length - 1]) continue;
        const x0 = Math.max(m.left, x(hz.start));
        const x1 = Math.min(W - m.right, x(hz.end));
        if (x1 - x0 < 2) continue;
        svg.append('rect').attr('x', x0).attr('y', m.top).attr('width', x1 - x0).attr('height', H - m.top - m.bottom).attr('fill', hz.color).attr('fill-opacity', 0.16);
        svg.append('text').attr('x', (x0 + x1) / 2).attr('y', m.top - 7).attr('text-anchor', 'middle').style('font-size', '9px').style('font-weight', '600').style('fill', 'var(--ink-muted)').text(hz.label);
      }
    }

    const stacked = d3.stack<Record<string, number>>().keys(keys)(rows);
    const area = d3
      .area<d3.SeriesPoint<Record<string, number>>>()
      .x((d) => x(d.data.year))
      .y0((d) => y(d[0]))
      .y1((d) => y(d[1]))
      .curve(d3.curveMonotoneX);

    svg
      .selectAll('path.wave')
      .data(stacked)
      .join('path')
      .attr('class', 'wave')
      .attr('d', area)
      .attr('fill', (d) => data.ltt.series[d.key].color)
      .attr('fill-opacity', 0.78)
      .attr('stroke', 'var(--surface)')
      .attr('stroke-width', 0.6)
      .on('mousemove', (ev, d) => {
        const s = data.ltt.series[d.key];
        tipShow(ev, `<strong>${escapeHtml(s.label)}</strong><br/>${s.clade_count} dated Irish-present subclades`);
      })
      .on('mouseleave', tipHide);

    // Spotlight active Act
    if (activeActIdx !== null) {
      const a = IRISH_MT_ACTS[activeActIdx];
      const ax0 = Math.max(m.left, x(a.start));
      const ax1 = Math.min(W - m.right, x(a.end));
      svg.append('rect').attr('x', m.left).attr('y', m.top).attr('width', Math.max(0, ax0 - m.left)).attr('height', H - m.top - m.bottom).attr('fill', 'var(--bg)').attr('fill-opacity', 0.52);
      svg.append('rect').attr('x', ax1).attr('y', m.top).attr('width', Math.max(0, W - m.right - ax1)).attr('height', H - m.top - m.bottom).attr('fill', 'var(--bg)').attr('fill-opacity', 0.52);
      svg.append('rect').attr('x', ax0).attr('y', m.top).attr('width', Math.max(2, ax1 - ax0)).attr('height', H - m.top - m.bottom).attr('fill', 'none').attr('stroke', a.accent).attr('stroke-width', 2).attr('stroke-dasharray', '5,3');
    }

    svg.append('g').attr('transform', `translate(0,${H - m.bottom})`).call(d3.axisBottom(x).ticks(8).tickFormat((d) => fmtYear(Number(d)))).selectAll('text').style('fill', 'var(--ink-muted)');
    svg.append('g').attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).ticks(5).tickFormat((d) => (metric === 'share' ? `${d}%` : String(d)))).selectAll('text').style('fill', 'var(--ink-muted)');

    // Cumulative chart
    if (cumEl) {
      cumEl.innerHTML = '';
      const cW = Math.max(260, cumEl.clientWidth || 420);
      const cH = 240;
      const cm = { top: 14, right: 16, bottom: 32, left: 42 };
      const cx = d3.scaleLinear().domain([bins[0], bins[bins.length - 1]]).range([cm.left, cW - cm.right]);
      const cumByKey = new Map<string, number[]>();
      for (const k of keys) {
        let run = 0;
        cumByKey.set(k, data.ltt.series[k].raw.map((v) => (run += v)));
      }
      const cMax = d3.max(keys, (k) => d3.max(cumByKey.get(k) ?? [0]) ?? 0) ?? 1;
      const cy = d3.scaleLinear().domain([0, cMax * 1.1]).nice().range([cH - cm.bottom, cm.top]);
      const cSvg = d3.select(cumEl).append('svg').attr('viewBox', `0 0 ${cW} ${cH}`).style('width', '100%').style('height', 'auto');
      for (const k of keys) {
        const line = d3.line<number>().x((_, i) => cx(bins[i])).y((d) => cy(d)).curve(d3.curveMonotoneX);
        cSvg.append('path').datum(cumByKey.get(k)!).attr('d', line).attr('fill', 'none').attr('stroke', data.ltt.series[k].color).attr('stroke-width', 2);
      }
      cSvg.append('g').attr('transform', `translate(0,${cH - cm.bottom})`).call(d3.axisBottom(cx).ticks(5).tickFormat((d) => fmtYear(Number(d)))).selectAll('text').style('fill', 'var(--ink-muted)').style('font-size', '10px');
      cSvg.append('g').attr('transform', `translate(${cm.left},0)`).call(d3.axisLeft(cy).ticks(4)).selectAll('text').style('fill', 'var(--ink-muted)').style('font-size', '10px');
    }

    if (insightsEl) {
      insightsEl.innerHTML = `
        <li><strong>Mesolithic Anchor (U5):</strong> <strong>${data.meta.u5_ie_pct}%</strong> of Ireland-EKA testers descend from Paleolithic/Mesolithic European hunter-gatherer lines (U5a &amp; U5b).</li>
        <li><strong>Neolithic Farming Wave (K, J, T):</strong> Together <strong>${(data.meta.k_ie_pct + data.meta.jt_ie_pct).toFixed(1)}%</strong> of Irish testers trace to classic Near Eastern/Anatolian Neolithic farming haplogroups.</li>
        <li><strong>Haplogroup H Dominance:</strong> Europe&rsquo;s largest maternal clade accounts for <strong>${data.meta.h_ie_pct}%</strong> of Ireland-EKA testers — peaking in Ireland across Atlantic subclades like H1 and H3.</li>
        <li><strong>Ancient Sex Symmetry:</strong> Across our North Atlantic ancient cohort, <strong>${data.meta.ancient_female_count.toLocaleString()} women</strong> and <strong>${data.meta.ancient_male_count.toLocaleString()} men</strong> preserve paired maternal history.</li>
      `;
    }
  }

  function stopStory(): void {
    if (storyTimer) {
      window.clearInterval(storyTimer);
      storyTimer = null;
    }
    if (playBtn) playBtn.innerHTML = '&#9654; Play 5-Act Story';
  }

  prevBtn?.addEventListener('click', () => {
    stopStory();
    activeActIdx = activeActIdx === null ? IRISH_MT_ACTS.length - 1 : (activeActIdx - 1 + IRISH_MT_ACTS.length) % IRISH_MT_ACTS.length;
    renderActs();
    redraw();
  });
  nextBtn?.addEventListener('click', () => {
    stopStory();
    activeActIdx = activeActIdx === null ? 0 : (activeActIdx + 1) % IRISH_MT_ACTS.length;
    renderActs();
    redraw();
  });
  clearBtn?.addEventListener('click', () => {
    stopStory();
    activeActIdx = null;
    renderActs();
    redraw();
  });
  playBtn?.addEventListener('click', () => {
    if (storyTimer) {
      stopStory();
      return;
    }
    activeActIdx = activeActIdx === null ? 0 : (activeActIdx + 1) % IRISH_MT_ACTS.length;
    renderActs();
    redraw();
    playBtn.innerHTML = '&#10074;&#10074; Pause';
    storyTimer = window.setInterval(() => {
      activeActIdx = ((activeActIdx ?? 0) + 1) % IRISH_MT_ACTS.length;
      renderActs();
      redraw();
    }, 3500);
  });

  document.querySelectorAll<HTMLButtonElement>('#ltt-metric-toggle .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      metric = (btn.dataset.metric as LttMetric) || 'share';
      document.querySelectorAll<HTMLButtonElement>('#ltt-metric-toggle .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      redraw();
    };
  });
  document.querySelectorAll<HTMLButtonElement>('#ltt-smooth-toggle .seg-btn').forEach((btn) => {
    btn.onclick = () => {
      smooth = (btn.dataset.smooth as LttSmooth) || 'ci';
      document.querySelectorAll<HTMLButtonElement>('#ltt-smooth-toggle .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      redraw();
    };
  });
  climateChk?.addEventListener('change', () => {
    showClimate = Boolean(climateChk.checked);
    redraw();
  });
  document.getElementById('export-ltt-png')?.addEventListener('click', () => {
    void exportSvgWithCitation(mainSvg, 'ireland-mtdna-waves', 'png', `Irish Maternal Diversification Waves · ${data.meta.tree_name}`);
  });

  renderPills();
  renderActs();
  redraw();

  return { redraw };
}
