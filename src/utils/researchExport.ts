/**
 * SHARED ACROSS ALL FOUR ATLASES. Canonical copy: ydna-world-atlas. Run scripts/sync_suite.sh after editing.
 * Reproducibility & data-export helpers: aggregate CSV/JSON downloads with zero-PII provenance,
 * theme-aware SVG/PNG chart exports with citation bars, and idempotent export toolbars.
 */
import { showToast } from './atlasTools';
import { buildAggregateJson, buildCsv, type AggregateJsonMeta } from './lineage';

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
  label?: string,
): void {
  const csv = buildCsv(headers, rows);
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename);
  showToast(label ?? `Downloaded ${filename}`);
}

export function downloadJson(
  filename: string,
  meta: AggregateJsonMeta,
  data: unknown,
  label?: string,
): void {
  const payload = buildAggregateJson(meta, data);
  const json = JSON.stringify(payload, null, 2);
  triggerDownload(new Blob([json], { type: 'application/json;charset=utf-8;' }), filename);
  showToast(label ?? `Downloaded ${filename}`);
}

const TOKEN_NAMES = ['--surface', '--bg', '--ink', '--ink-muted', '--ink-faint', '--border', '--border-strong', '--accent', '--accent-soft'] as const;

/**
 * Exports an inline D3/SVG chart as standalone SVG or 2x-DPI PNG with resolved Light/Soft Dusk
 * theme colors and a bottom citation bar.
 */
export async function exportSvgWithCitation(
  svgEl: SVGSVGElement | null,
  filenameBase: string,
  format: 'svg' | 'png',
  captionText: string,
): Promise<void> {
  if (!svgEl) {
    showToast('Open or render the chart first to export it.');
    return;
  }
  const vb = svgEl.viewBox?.baseVal;
  const rect = svgEl.getBoundingClientRect();
  const baseW = Math.max(240, Math.round((vb && vb.width > 0 ? vb.width : rect.width) || 960));
  const baseH = Math.max(120, Math.round((vb && vb.height > 0 ? vb.height : rect.height) || 480));
  const footerH = 30;
  const outH = baseH + footerH;

  const cs = getComputedStyle(document.documentElement);
  const tok: Record<string, string> = {};
  for (const name of TOKEN_NAMES) tok[name] = cs.getPropertyValue(name).trim();
  const bg = tok['--surface'] || '#ffffff';
  const border = tok['--border'] || '#cbd5e1';
  const muted = tok['--ink-muted'] || '#475569';

  const ns = 'http://www.w3.org/2000/svg';
  const wrapper = document.createElementNS(ns, 'svg');
  wrapper.setAttribute('xmlns', ns);
  wrapper.setAttribute('viewBox', `0 0 ${baseW} ${outH}`);
  wrapper.setAttribute('width', String(baseW));
  wrapper.setAttribute('height', String(outH));
  wrapper.setAttribute(
    'style',
    `${TOKEN_NAMES.map((n) => (tok[n] ? `${n}:${tok[n]}` : '')).filter(Boolean).join(';')};font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;`,
  );

  const bgRect = document.createElementNS(ns, 'rect');
  bgRect.setAttribute('x', '0');
  bgRect.setAttribute('y', '0');
  bgRect.setAttribute('width', String(baseW));
  bgRect.setAttribute('height', String(outH));
  bgRect.setAttribute('fill', bg);
  wrapper.appendChild(bgRect);

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('x', '0');
  clone.setAttribute('y', '0');
  clone.setAttribute('width', String(baseW));
  clone.setAttribute('height', String(baseH));
  if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${baseW} ${baseH}`);
  wrapper.appendChild(clone);

  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', '14');
  line.setAttribute('y1', String(baseH + 4));
  line.setAttribute('x2', String(baseW - 14));
  line.setAttribute('y2', String(baseH + 4));
  line.setAttribute('stroke', border);
  line.setAttribute('stroke-width', '1');
  wrapper.appendChild(line);

  const cap = document.createElementNS(ns, 'text');
  cap.setAttribute('x', '14');
  cap.setAttribute('y', String(baseH + 21));
  cap.setAttribute('fill', muted);
  cap.setAttribute('font-size', '11');
  cap.setAttribute('font-family', 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif');
  cap.textContent = captionText;
  wrapper.appendChild(cap);

  const svgMarkup = new XMLSerializer().serializeToString(wrapper);
  if (format === 'svg') {
    triggerDownload(new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8;' }), `${filenameBase}.svg`);
    showToast('SVG chart downloaded');
    return;
  }

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8;' });
  const imgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not rasterize SVG'));
      el.src = imgUrl;
    });
    const scale = 2;
    const cv = document.createElement('canvas');
    cv.width = baseW * scale;
    cv.height = outH * scale;
    const ctx = cv.getContext('2d');
    if (!ctx) {
      showToast('Canvas export is unavailable in this browser.');
      return;
    }
    ctx.scale(scale, scale);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, baseW, outH);
    ctx.drawImage(img, 0, 0, baseW, outH);
    const pngBlob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, 'image/png'));
    if (!pngBlob) {
      showToast('Could not generate PNG image.');
      return;
    }
    triggerDownload(pngBlob, `${filenameBase}.png`);
    showToast('PNG chart downloaded');
  } catch {
    showToast('PNG export failed — try SVG export instead.');
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export interface ExportBarAction {
  label: string;
  title?: string;
  run: () => void | Promise<void>;
}

/** Idempotently appends a compact export toolbar below a chart or data table container. */
export function mountResearchExportBar(
  afterEl: HTMLElement | null,
  id: string,
  actions: ExportBarAction[],
): void {
  if (!afterEl || !afterEl.parentElement || document.getElementById(id)) return;
  const bar = document.createElement('div');
  bar.id = id;
  bar.className = 'research-export-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Export data and charts');

  const lbl = document.createElement('span');
  lbl.className = 'research-export-label';
  lbl.textContent = 'Export:';
  bar.appendChild(lbl);

  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'export-btn';
    btn.textContent = act.label;
    if (act.title) btn.title = act.title;
    btn.addEventListener('click', () => {
      void act.run();
    });
    bar.appendChild(btn);
  }

  const anchor = afterEl.parentElement.classList.contains('table-scroll') ? afterEl.parentElement : afterEl;
  anchor.insertAdjacentElement('afterend', bar);
}
