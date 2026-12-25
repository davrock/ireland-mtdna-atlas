/**
 * Suite navigation, universal search, and clade card for the mtDNA Atlas Suite.
 * Cross-links to the sibling Y-DNA Atlas Suite.
 */
import { copyText, showToast, syncUrlState } from './atlasTools';
import { discoverMtUrl, resolveMtdnaAlias, yfullMtUrl } from './editorialAtlas';
import {
  buildQuery,
  cladeSlug,
  looksLikeHaplogroup,
  matchClades,
  matchUniversalSearch,
  type AtlasId,
  type LineageSample,
  type UniversalSearchBurial,
  type UniversalSearchCountry,
} from './lineage';

const ATLASES: { id: AtlasId; slug: string; short: string }[] = [
  { id: 'mtdna-world', slug: 'mtdna-world-atlas', short: 'World mtDNA' },
  { id: 'mtdna-ireland', slug: 'ireland-mtdna-atlas', short: 'Ireland mtDNA' },
  { id: 'mtdna-u5', slug: 'u5-mtdna-atlas', short: 'U5 & U5b1d1a5' },
];

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] || ch);
}

export function year(y: number | null | undefined): string {
  if (y === null || y === undefined) return 'undated';
  return y < 0 ? `${Math.abs(y).toLocaleString()} BCE` : `${y.toLocaleString()} CE`;
}

let navCurrent: AtlasId = 'mtdna-world';

export function setSuiteClade(_clade: string | null, _path: string[] = []): void {
  const box = document.querySelector('.tier-crumbs');
  if (!box) return;
  box.innerHTML =
    '<span class="suite-label">mtDNA Atlas</span>' +
    ATLASES.map((a) =>
      a.id === navCurrent
        ? `<span class="tier-current" aria-current="page">${a.short}</span>`
        : `<a class="tier-link" href="https://davrock.github.io/${a.slug}/">${a.short}</a>`,
    ).join('') +
    '<span class="suite-label" style="margin-left:0.65rem;opacity:0.75;">|</span>' +
    '<a class="tier-link" href="https://davrock.github.io/ydna-world-atlas/" target="_blank" rel="noopener">Y-DNA Suite &nearr;</a>';
}

export function mountSuiteNav(current: AtlasId): void {
  navCurrent = current;
  setSuiteClade(null);
}

export interface CladeCardModel {
  clade: string;
  title?: string;
  region?: string;
  formed: number | null;
  tmrca: number | null;
  ci?: [number, number] | null;
  testers: number;
  testersLabel: string;
  extraStat?: { value: string; label: string };
  path: string[];
  nearest?: { shared: string; samples: LineageSample[]; total: number } | null;
  countries: { of: string; rows: { country: string; pct: number; count: number }[] } | null;
  actions: { label: string; run: () => void }[];
}

function lineageSentence(m: CladeCardModel): string {
  const bits: string[] = [];
  if (m.formed !== null) bits.push(`${m.clade} split from its parent maternal line around ${year(m.formed)}.`);
  if (m.tmrca !== null) bits.push(`All tested carriers in it today descend from one woman who lived around ${year(m.tmrca)}${m.ci ? ` (likely ${year(m.ci[0])} to ${year(m.ci[1])})` : ''}.`);
  if (m.formed !== null && m.tmrca !== null && m.tmrca - m.formed >= 3000) {
    bits.push(`For the ${(m.tmrca - m.formed).toLocaleString()} years between, only one maternal sub-line survived among tested carriers.`);
  }
  return bits.join(' ');
}

function cardHtml(m: CladeCardModel, note: string, hasCompare: boolean): string {
  const tail = m.path.slice(-6);
  const chain = (p: string[]) => p.map((c) => (c === m.clade ? `<b>${esc(c)}</b>` : esc(c))).join(' <i>&rsaquo;</i> ');
  const maxPct = Math.max(...(m.countries?.rows.map((r) => r.pct) ?? []), 0.0001);
  const burials =
    m.nearest === undefined
      ? '<p class="cc-muted">Loading ancient burials&hellip;</p>'
      : m.nearest === null
        ? '<p class="cc-muted">No ancient burial in this atlas shares this maternal lineage.</p>'
        : `<p class="cc-muted">${m.nearest.total.toLocaleString()} ${m.nearest.total === 1 ? 'burial shares' : 'burials share'} <code>${esc(m.nearest.shared)}</code> with this branch${m.nearest.total > m.nearest.samples.length ? `. Oldest ${m.nearest.samples.length}:` : ':'}</p>
           <ul class="cc-list">${m.nearest.samples.map((s) => `<li><b>${esc(s.name)}</b><span>${year(s.year_mean)}${s.country ? `, ${esc(s.country)}` : ''}</span></li>`).join('')}</ul>`;
  return `
    <article class="clade-card" aria-labelledby="cc-title">
      <header class="cc-head">
        <div>
          <h2 id="cc-title" tabindex="-1">${esc(m.title || m.clade)}</h2>
          ${m.region ? `<p class="cc-muted">${esc(m.region)}</p>` : ''}
        </div>
        <button type="button" class="btn-subtle" data-cc="close" aria-label="Close clade card">&times;</button>
      </header>
      ${note ? `<p class="cc-note">${note}</p>` : ''}
      <p class="cc-lead">${esc(lineageSentence(m))}</p>
      <dl class="cc-stats">
        <div><dt>${esc(m.testersLabel)}</dt><dd>${m.testers.toLocaleString()}</dd></div>
        ${m.extraStat ? `<div><dt>${esc(m.extraStat.label)}</dt><dd>${esc(m.extraStat.value)}</dd></div>` : ''}
        <div><dt>Shared ancestor</dt><dd>${year(m.tmrca)}</dd></div>
      </dl>
      ${m.path.length > 1 ? `<div class="cc-path"><span class="cc-muted">Lineage</span> ${m.path.length > 6 ? '&hellip; &rsaquo; ' : ''}${chain(tail)}${m.path.length > 6 ? `<details><summary>Show all ${m.path.length} steps</summary><p>${chain(m.path)}</p></details>` : ''}</div>` : ''}
      <div class="cc-cols">
        <section>
          <h3>Closest ancient burials</h3>
          ${burials}
        </section>
        ${m.countries && m.countries.rows.length ? `<section>
          <h3>Most common in <span class="cc-muted">(${esc(m.countries.of)} tested share)</span></h3>
          <ul class="cc-bars">${m.countries.rows.slice(0, 6).map((r) => `<li><span>${esc(r.country)}</span><span class="cc-bar"><i style="width:${Math.max(2, (r.pct / maxPct) * 100)}%"></i></span><b>${r.pct >= 1 ? r.pct.toFixed(1) : r.pct.toFixed(2)}%</b></li>`).join('')}</ul>
        </section>` : ''}
      </div>
      <footer class="cc-actions">
        <a class="btn-primary" href="./clade/${encodeURIComponent(cladeSlug(m.clade))}/">Open ${esc(m.clade)} page</a>
        ${hasCompare ? '<button type="button" class="btn-secondary" data-cc="compare">Compare MRCA</button>' : ''}
        ${m.actions.map((a, i) => `<button type="button" class="btn-secondary" data-cc="a${i}">${esc(a.label)}</button>`).join('')}
        <button type="button" class="btn-secondary" data-cc="copy">Copy link</button>
        <a class="btn-secondary" href="${esc(discoverMtUrl(m.clade))}" target="_blank" rel="noopener">FTDNA Discover &nearr;</a>
        <a class="btn-secondary" href="${esc(yfullMtUrl(m.clade))}" target="_blank" rel="noopener">YFull MTree &nearr;</a>
      </footer>
    </article>`;
}

export interface CladeSearchOptions<T extends { clade: string }> {
  current: AtlasId;
  clades: T[];
  testersOf: (c: T) => number;
  model: (clade: string) => CladeCardModel | null;
  scope: string;
  examples: string[];
  surprise: string[];
  getBurials?: () => UniversalSearchBurial[];
  getCountries?: () => UniversalSearchCountry[];
  onSelectBurial?: (code: string) => void;
  onSelectCountry?: (country: UniversalSearchCountry) => void;
  onCompare?: (clade: string) => void;
}

export interface CladeSearch {
  open: (clade: string, note?: string, push?: boolean) => boolean;
  openFromUrl: (clade: string, via: string[]) => boolean;
  close: () => void;
}

export function initCladeSearch<T extends { clade: string }>(opts: CladeSearchOptions<T>): CladeSearch {
  const input = document.getElementById('atlas-lookup-input') as HTMLInputElement | null;
  const out = document.getElementById('atlas-lookup-results');
  if (!input || !out) return { open: () => false, openFromUrl: () => false, close: () => {} };

  const hero = input.closest('.suite-hero') as HTMLElement | null;
  let sugg = hero?.querySelector('.usearch-box') as HTMLElement | null;
  if (hero && !sugg) {
    sugg = document.createElement('div');
    sugg.className = 'usearch-box';
    sugg.setAttribute('role', 'listbox');
    sugg.hidden = true;
    input.after(sugg);
  }
  const hasUniversal = Boolean(opts.getBurials || opts.getCountries);
  if (hasUniversal) input.placeholder = 'Search haplogroups (H1, U5b1d1a5, K1a), burials (Killuragh), or countries...';

  let lastFocus: HTMLElement | null = null;
  let currentClade: string | null = null;

  const setExpanded = (v: boolean) => input.setAttribute('aria-expanded', String(v));
  const hideSugg = () => {
    if (sugg) {
      sugg.hidden = true;
      sugg.innerHTML = '';
    }
    setExpanded(false);
  };

  function close() {
    out!.hidden = true;
    out!.innerHTML = '';
    currentClade = null;
    setSuiteClade(null);
    syncUrlState(null, null);
    lastFocus?.focus();
    lastFocus = null;
  }

  function showCard(clade: string, note = '', push = false): boolean {
    const m = opts.model(clade);
    if (!m) return false;
    lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    currentClade = m.clade;
    input!.value = m.clade;
    hideSugg();
    out!.innerHTML = cardHtml(m, note, Boolean(opts.onCompare));
    out!.hidden = false;
    setSuiteClade(m.clade, m.path);
    syncUrlState(null, m.clade);
    out!.querySelector('[data-cc="close"]')?.addEventListener('click', close);
    out!.querySelector('[data-cc="compare"]')?.addEventListener('click', () => opts.onCompare?.(m.clade));
    out!.querySelector('[data-cc="copy"]')?.addEventListener('click', () => {
      const url = `${window.location.origin}${window.location.pathname}${buildQuery(null, m.clade)}`;
      copyText(url, `Copied link to ${m.clade}`).catch(() => showToast('Could not copy link'));
    });
    m.actions.forEach((a, i) => out!.querySelector(`[data-cc="a${i}"]`)?.addEventListener('click', a.run));
    (out!.querySelector('#cc-title') as HTMLElement | null)?.focus({ preventScroll: true });
    return true;
  }

  function open(clade: string, note = '', push = false): boolean {
    return showCard(clade, note, push);
  }

  function openFromUrl(clade: string, via: string[]): boolean {
    if (showCard(clade)) return true;
    for (const v of via) {
      if (showCard(v, `This atlas does not go as deep as <b>${esc(clade)}</b> — showing its nearest mapped ancestor instead.`)) return true;
    }
    return false;
  }

  function renderSuggestions(q: string) {
    if (!sugg) return;
    if (!q.trim()) { hideSugg(); return; }
    const res = matchUniversalSearch(
      q,
      opts.clades,
      opts.getBurials?.() ?? [],
      opts.getCountries?.() ?? [],
      resolveMtdnaAlias,
    );
    const items: string[] = [];
    if (res.clades.length) {
      items.push('<div class="usearch-group">mtDNA Haplogroups</div>');
      for (const c of res.clades) {
        items.push(`<button type="button" class="usearch-item" role="option" data-kind="clade" data-val="${esc(c.clade)}"><span><code>${esc(c.clade)}</code></span><span class="usearch-meta">${opts.testersOf(c).toLocaleString()} testers</span></button>`);
      }
    }
    if (res.burials.length) {
      items.push('<div class="usearch-group">Ancient Burials</div>');
      for (const b of res.burials) {
        const sx = b.sex === 'F' ? '♀ ' : b.sex === 'M' ? '♂ ' : '';
        items.push(`<button type="button" class="usearch-item" role="option" data-kind="burial" data-val="${esc(b.code)}"><span>${sx}<strong>${esc(b.name)}</strong> <code>${esc(b.haplogroup)}</code></span><span class="usearch-meta">${year(b.year_mean)}${b.country ? ` · ${esc(b.country)}` : ''}</span></button>`);
      }
    }
    if (res.countries.length) {
      items.push('<div class="usearch-group">Countries</div>');
      for (const c of res.countries) {
        items.push(`<button type="button" class="usearch-item" role="option" data-kind="country" data-val="${esc(c.country)}"><span><strong>${esc(c.country)}</strong></span><span class="usearch-meta">${c.testers ? `${c.testers.toLocaleString()} kits` : ''}</span></button>`);
      }
    }
    if (!items.length) {
      sugg.innerHTML = `<div class="usearch-empty">No match for "${esc(q)}". ${esc(opts.scope)}</div>`;
    } else {
      sugg.innerHTML = items.join('');
    }
    sugg.hidden = false;
    setExpanded(true);
    sugg.querySelectorAll<HTMLButtonElement>('.usearch-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.kind;
        const val = btn.dataset.val || '';
        hideSugg();
        if (kind === 'clade') showCard(val, '', true);
        else if (kind === 'burial') opts.onSelectBurial?.(val);
        else if (kind === 'country') {
          const hit = (opts.getCountries?.() ?? []).find((x) => x.country === val);
          if (hit) opts.onSelectCountry?.(hit);
        }
      });
    });
  }

  input.addEventListener('input', () => renderSuggestions(input.value));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (sugg && !sugg.hidden) hideSugg();
      else if (currentClade) close();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const first = sugg?.querySelector<HTMLButtonElement>('.usearch-item');
      if (first) { first.click(); return; }
      const raw = input.value.trim();
      if (!raw) return;
      const aliased = resolveMtdnaAlias(raw);
      const hit = matchClades(opts.clades, aliased ?? raw, 1)[0];
      if (hit) showCard(hit.clade, '', true);
      else if (!looksLikeHaplogroup(raw)) {
        out!.innerHTML = `<article class="clade-card"><p class="cc-note">No mtDNA haplogroup found for "${esc(raw)}". ${esc(opts.scope)}</p></article>`;
        out!.hidden = false;
      } else {
        out!.innerHTML = `<article class="clade-card"><p class="cc-note"><b>${esc(raw)}</b> is not in this snapshot. ${esc(opts.scope)}</p></article>`;
        out!.hidden = false;
      }
    }
  });
  document.addEventListener('click', (ev) => {
    if (hero && !hero.contains(ev.target as Node)) hideSugg();
  });
  document.querySelectorAll<HTMLButtonElement>('.example-chip[data-try]').forEach((b) => {
    b.addEventListener('click', () => { if (b.dataset.try) showCard(b.dataset.try, '', true); });
  });
  document.getElementById('surprise-btn')?.addEventListener('click', () => {
    const pool = opts.surprise.filter((x) => x !== currentClade);
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? opts.surprise[0];
    if (pick) showCard(pick, '', true);
  });
  document.addEventListener('keydown', (ev) => {
    if ((ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement?.tagName || ''))) || ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k')) {
      ev.preventDefault();
      input.focus();
      input.select();
    }
  });

  return { open, openFromUrl, close };
}
