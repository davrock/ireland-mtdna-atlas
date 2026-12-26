import * as d3 from 'd3';
import type { IrelandMtAtlasData } from '../types';
import { escapeHtml, hideTip, showTip, type TipFn } from './composition';

export function renderHeatmap(
  data: IrelandMtAtlasData,
  mode: 'prevalence' | 'ratio',
  onSelectClade: (clade: string) => void,
  tipShow: TipFn = showTip,
  tipHide: () => void = hideTip,
  activeClade: string | null = null,
): void {
  const container = document.getElementById('heatmap-chart');
  const badgeEl = document.getElementById('heatmap-mode-badge');
  if (!container) return;

  if (badgeEl) {
    badgeEl.textContent =
      mode === 'prevalence'
        ? 'Each row shaded to its own peak · Click any clade to route'
        : 'Blue = higher than Ireland · Red = lower than Ireland · Click to route';
  }

  const countries = data.heatmap.countries;
  const clades = data.heatmap.clades;
  const cellMap = new Map(data.heatmap.cells.map((c) => [`${c.clade}__${c.country}`, c]));

  const rowMax = new Map<string, number>();
  for (const cl of clades) {
    const vals = countries.map((ct) => cellMap.get(`${cl}__${ct}`)?.prevalence_pct ?? 0);
    rowMax.set(cl, d3.max(vals) || 1);
  }

  const headCells = countries
    .map((ctry) => `<th scope="col" class="${ctry === 'Ireland' ? 'is-ireland-col' : ''}">${escapeHtml(ctry)}</th>`)
    .join('');

  const bodyRows = clades
    .map((cl) => {
      const maxP = rowMax.get(cl) || 1;
      const isRowActive = activeClade !== null && cl.toLowerCase() === activeClade.toLowerCase();
      const tds = countries
        .map((ctry) => {
          const cell = cellMap.get(`${cl}__${ctry}`);
          if (!cell) return '<td>—</td>';

          let bg = 'transparent';
          let fw = 500;
          let label = '—';

          if (mode === 'prevalence') {
            const ratio = Math.min(1, cell.prevalence_pct / maxP);
            const alpha = ratio > 0 ? 0.06 + ratio * 0.36 : 0;
            bg = ratio > 0 ? `rgba(15, 118, 110, ${alpha.toFixed(3)})` : 'transparent';
            fw = ratio > 0.45 ? 700 : 500;
            label = cell.prevalence_pct >= 1 ? `${cell.prevalence_pct.toFixed(1)}%` : `${cell.prevalence_pct.toFixed(2)}%`;
          } else {
            const r = cell.ratio_vs_ie ?? 0;
            if (ctry === 'Ireland') {
              bg = 'rgba(148, 163, 184, 0.16)';
              fw = 700;
              label = '1.0×';
            } else if (r >= 1) {
              const t = Math.min(1, (r - 1) / 2);
              bg = `rgba(37, 99, 235, ${(0.08 + t * 0.34).toFixed(3)})`;
              fw = r >= 1.5 ? 700 : 500;
              label = `${r.toFixed(2)}×`;
            } else {
              const t = Math.min(1, 1 - r);
              bg = `rgba(220, 38, 38, ${(0.06 + t * 0.30).toFixed(3)})`;
              fw = r <= 0.45 ? 700 : 500;
              label = `${r.toFixed(2)}×`;
            }
          }

          const ieCls = ctry === 'Ireland' ? ' class="ie-heatmap-ie-col"' : '';
          const titleTxt = `${cl} in ${ctry}: ${cell.prevalence_pct.toFixed(2)}% (${cell.count.toLocaleString()}/${(cell.denominator ?? 0).toLocaleString()})${cell.ratio_vs_ie !== null ? ` · ${cell.ratio_vs_ie.toFixed(2)}× IE` : ''}`;
          return `<td${ieCls} tabindex="0" role="button" title="${escapeHtml(titleTxt)}" aria-label="${escapeHtml(titleTxt)}" data-clade="${escapeHtml(cl)}" data-country="${escapeHtml(ctry)}" style="background:${bg};color:var(--ink);font-weight:${fw};cursor:pointer;">${label}</td>`;
        })
        .join('');

      return `<tr class="${isRowActive ? 'heatmap-row-active' : ''}" data-row-clade="${escapeHtml(cl)}"><th scope="row" tabindex="0" role="button" data-clade="${escapeHtml(cl)}" style="cursor:pointer;font-family:var(--font-mono);" title="Open ${escapeHtml(cl)} in Subclade Router">${escapeHtml(cl)}</th>${tds}</tr>`;
    })
    .join('');

  container.innerHTML = `<table class="heatmap-table"><thead><tr><th scope="col">Clade</th>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;

  container.querySelectorAll<HTMLElement>('[data-clade]').forEach((el) => {
    const cl = el.dataset.clade!;
    el.addEventListener('click', () => onSelectClade(cl));
    el.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        onSelectClade(cl);
      }
    });
  });

  container.querySelectorAll<HTMLTableCellElement>('td[data-clade][data-country]').forEach((td) => {
    const cell = cellMap.get(`${td.dataset.clade}__${td.dataset.country}`);
    if (!cell) return;
    const html =
      `<strong>${escapeHtml(cell.clade)} &middot; ${escapeHtml(cell.country)}</strong><br/>` +
      `Testers: <b>${cell.count.toLocaleString()}</b> / ${(cell.denominator ?? 0).toLocaleString()}<br/>` +
      `Prevalence: <b>${cell.prevalence_pct.toFixed(3)}%</b><br/>` +
      `95% CI: ${cell.ci95_low ?? '—'}% – ${cell.ci95_high ?? '—'}%<br/>` +
      `Ratio vs. Ireland: <b>${cell.ratio_vs_ie !== null ? `${cell.ratio_vs_ie.toFixed(2)}×` : '—'}</b>`;
    td.addEventListener('mousemove', (evt) => tipShow(evt, html));
    td.addEventListener('mouseleave', tipHide);
    td.addEventListener('focus', () => {
      const r = td.getBoundingClientRect();
      tipShow({ clientX: r.right, clientY: r.top } as MouseEvent, html);
    });
    td.addEventListener('blur', tipHide);
  });
}
