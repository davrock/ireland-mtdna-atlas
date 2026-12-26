/**
 * Generate static SEO-friendly clade pages (`dist/clade/<slug>/index.html`),
 * an interactive searchable/filterable/sortable A–Z directory (`dist/clade/index.html`)
 * with formula-safe CSV export, `dist/clade/clade.css`, and `dist/sitemap.xml`.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { AncientSample, IrelandMtAtlasData, LookupClade } from '../src/types.ts';
import { buildFullPaths, cladeSlug, csvCell, findNearestBurials } from '../src/utils/lineage.ts';

const ROOT = process.cwd();
const DATA_PATH = path.join(ROOT, 'public', 'data', 'ireland-mtdna-atlas.json');
const DIST = path.join(ROOT, 'dist');
const CLADE_DIR = path.join(DIST, 'clade');
const BASE_URL = 'https://davrock.github.io/ireland-mtdna-atlas';

function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] || ch,
  );
}

function fmtYear(y: number | null | undefined): string {
  if (y === null || y === undefined) return 'n.d.';
  return y < 0 ? `${Math.abs(Math.round(y)).toLocaleString()} BCE` : `${Math.round(y).toLocaleString()} CE`;
}

function discoverUrl(clade: string): string {
  return `https://discover.familytreedna.com/mtdna/${encodeURIComponent(clade)}/story`;
}

function yfullUrl(clade: string): string {
  return `https://www.yfull.com/mtree/${encodeURIComponent(clade)}/`;
}

const CLADE_CSS = `:root{--bg:#faf9f6;--surface:#fff;--alt:#f4f3ef;--border:#e2e8f0;--ink:#0f172a;--muted:#475569;--accent:#0f766e;--warn-bg:#fffbeb;--warn-border:#f59e0b;--warn-ink:#92400e;}
html[data-theme="dusk"]{--bg:#131720;--surface:#1b212d;--alt:#232b3a;--border:#334155;--ink:#e2e8f0;--muted:#94a3b8;--accent:#2dd4bf;--warn-bg:#3b2f13;--warn-border:#78561e;--warn-ink:#fde68a;}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.5}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.top{background:#0f172a;color:#e2e8f0;padding:.55rem 1.25rem;font-size:.82rem;display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap}
.top a{color:#99f6e4;margin-right:.75rem;display:inline-block}.btn-theme{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:6px;padding:.25rem .65rem;cursor:pointer;font-size:.78rem;white-space:nowrap}
.wrap{max-width:1040px;margin:0 auto;padding:1.5rem 1.25rem 3rem}
.card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:1.25rem;margin-bottom:1.15rem}
h1{margin:0;font-family:Georgia,serif;font-size:1.9rem}h2{margin:0 0 .65rem;font-size:1.1rem}
.muted{color:var(--muted);font-size:.9rem}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:.75rem;margin:1rem 0}
.kpi{background:var(--alt);border:1px solid var(--border);border-radius:8px;padding:.7rem .85rem}.kpi span{display:block;font-size:.72rem;text-transform:uppercase;color:var(--muted);font-weight:700}.kpi strong{font-size:1.2rem}
.chips{display:flex;flex-wrap:wrap;gap:.4rem;margin:.5rem 0}.chip{font-family:monospace;font-size:.76rem;background:var(--alt);border:1px solid var(--border);border-radius:999px;padding:.22rem .58rem;display:inline-block}.chip-warn{background:var(--warn-bg);border-color:var(--warn-border);color:var(--warn-ink)}
.pill{display:inline-block;padding:.22rem .58rem;border:1px solid var(--border);border-radius:999px;font-size:.8rem;margin:.18rem;background:var(--alt);color:var(--ink)}.pill:hover{border-color:var(--accent);color:var(--accent);text-decoration:none}
.actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.8rem}.btn{display:inline-block;padding:.45rem .85rem;border-radius:7px;font-size:.82rem;font-weight:700;border:1px solid var(--border);background:var(--alt);color:var(--ink);cursor:pointer}.btn-p{background:var(--accent);color:#fff;border-color:var(--accent)}
html[data-theme="dusk"] .btn-p{background:#0f766e;color:#f8fafc}
.table-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%}
table{width:100%;border-collapse:collapse;font-size:.86rem}th,td{padding:.48rem .6rem;border-bottom:1px solid var(--border);text-align:left}th{background:var(--alt);font-size:.75rem;text-transform:uppercase;color:var(--muted)}
.controls{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin-bottom:.85rem}
input,select{border:1px solid var(--border);border-radius:7px;padding:.42rem .65rem;background:var(--surface);color:var(--ink);font-size:.86rem;max-width:100%}
footer{margin-top:2rem;padding-top:1rem;border-top:1px solid var(--border);font-size:.8rem;color:var(--muted);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.75rem}
@media (max-width: 600px){.wrap{padding:1rem .85rem 2rem}.card{padding:1rem}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}`;

const FAVICON_LINK = `<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%230f172a'/%3E%3Ccircle cx='16' cy='16' r='9' fill='none' stroke='%2310b981' stroke-width='3'/%3E%3Ccircle cx='16' cy='7' r='2.8' fill='%23a78bfa'/%3E%3C/svg%3E"/>`;

const THEME_SCRIPT = `<script>(function(){var b=document.getElementById('theme-btn'),k='mtdna-atlas-theme';function ap(t){if(t==='dusk'){document.documentElement.setAttribute('data-theme','dusk');if(b)b.textContent='☀ Paper';}else{document.documentElement.removeAttribute('data-theme');if(b)b.textContent='◐ Dusk';}try{localStorage.setItem(k,t);}catch(e){}}var s=null;try{s=localStorage.getItem(k);}catch(e){}ap(s==='dusk'?'dusk':'paper');if(b)b.onclick=function(){ap(document.documentElement.getAttribute('data-theme')==='dusk'?'paper':'dusk');};})();</script>`;

const HITS_BADGE = `<a href="https://hits.sh/davrock.github.io/ireland-mtdna-atlas/" target="_blank" rel="noopener"><img src="https://hits.sh/davrock.github.io/ireland-mtdna-atlas.svg?style=flat-square&amp;label=Visits&amp;color=0f766e&amp;labelColor=0f172a" alt="Page visits counter" height="20"/></a>`;

function renderCladePage(
  c: LookupClade,
  data: IrelandMtAtlasData,
  fullPaths: Map<string, string[]>,
  allBurials: AncientSample[],
  childrenByParent: Map<string, LookupClade[]>,
): string {
  const slug = cladeSlug(c.clade);
  const canon = `${BASE_URL}/clade/${encodeURIComponent(slug)}/`;
  const chain = fullPaths.get(c.clade) ?? c.ancestors;
  const estLivingIe = Math.round(
    (c.ie_count / Math.max(1, data.meta.ie_total_testers)) * data.meta.ie_population_millions * 1_000_000,
  );
  const nearest = findNearestBurials(chain, allBurials, (k) => fullPaths.get(k), 6);
  const children = (childrenByParent.get(c.clade) ?? []).slice(0, 40);

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    name: `mtDNA Haplogroup ${c.clade}`,
    description: `Irish maternal lineage ${c.clade}: ${c.ie_count.toLocaleString()} Ireland-EKA testers (${c.ie_pct.toFixed(2)}%, ~${estLivingIe.toLocaleString()} est. living Irish carriers at 1.0x full population), TMRCA ${fmtYear(c.tmrca_mean)}`,
    url: canon,
  }).replace(/</g, '\\u003c');

  const pathHtml = chain
    .map((a) => (a === c.clade ? `<strong>${esc(a)}</strong>` : `<a href="../${encodeURIComponent(cladeSlug(a))}/">${esc(a)}</a>`))
    .join(' &rsaquo; ');

  const varsHtml = c.own_variants.length
    ? `<div class="chips">${c.own_variants
        .map((v) => {
          const isBack = v.name.includes('!');
          const warn = v.rate_class.toLowerCase() === 'fast' || v.region.toLowerCase().startsWith('hvr') || isBack;
          return `<span class="chip${warn ? ' chip-warn' : ''}">${esc(v.name)} · ${esc(v.region)} (${esc(v.rate_class)}${isBack ? ', back-mutation' : ''})</span>`;
        })
        .join('')}</div>`
    : '<p class="muted">No clade-specific defining mutations listed in this cached Mitotree snapshot.</p>';

  const ctryRows = c.countries
    .slice(0, 10)
    .map((r) => `<tr><td>${esc(r.country)}</td><td>${r.count.toLocaleString()}</td><td>${r.prevalence_pct !== null ? `${r.prevalence_pct.toFixed(2)}%` : '—'}</td></tr>`)
    .join('');

  const burialsHtml = nearest
    ? `<div class="card"><h2>Closest Ancient Burials (sharing <code>${esc(nearest.shared)}</code>)</h2><div class="table-scroll"><table><thead><tr><th>Burial</th><th>Sex</th><th>Date</th><th>mtDNA</th><th>Paired Y-DNA</th><th>Location</th></tr></thead><tbody>${nearest.samples
        .map(
          (b) =>
            `<tr><td><strong>${esc(b.name)}</strong></td><td>${b.sex === 'F' ? '♀' : b.sex === 'M' ? '♂' : '—'}</td><td>${esc(fmtYear(b.year_mean))}</td><td><code>${esc(b.haplogroup)}</code></td><td><code>${esc(b.haplogroup_y || '—')}</code></td><td>${esc(b.site ? `${b.site}, ${b.country}` : b.country || '—')}</td></tr>`,
        )
        .join('')}</tbody></table></div></div>`
    : '';

  const childrenHtml = children.length
    ? `<div class="card"><h2>Child Subclades (${children.length}${c.children_count > children.length ? ` of ${c.children_count}` : ''})</h2><div class="chips">${children
        .map(
          (ch) =>
            `<a class="pill" href="../${encodeURIComponent(cladeSlug(ch.clade))}/">${esc(ch.clade)} (${ch.ie_count.toLocaleString()} IE)</a>`,
        )
        .join('')}</div></div>`
    : '';

  const projHtml = c.projects
    .map((p) => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener"><strong>${esc(p.name)} &nearr;</strong></a> (${esc(p.scope)}) &mdash; ${esc(p.summary)}</li>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(c.clade)} — Ireland mtDNA Atlas</title>
${FAVICON_LINK}
<meta name="description" content="Ireland mtDNA profile for ${esc(c.clade)}: ${c.ie_count.toLocaleString()} Ireland-EKA testers (${c.ie_pct.toFixed(2)}%, ~${estLivingIe.toLocaleString()} living carriers at 1.0x), TMRCA ${esc(fmtYear(c.tmrca_mean))}, defining variants, closest ancient burials, and verified FTDNA projects."/>
<link rel="canonical" href="${esc(canon)}"/>
<link rel="stylesheet" href="../clade.css"/>
<script type="application/ld+json">${jsonLd}</script>
</head>
<body>
<nav class="top">
  <div><a href="../../">← Ireland mtDNA Atlas</a><a href="../">A–Z Directory</a><a href="https://davrock.github.io/mtdna-world-atlas/">World mtDNA</a><a href="https://davrock.github.io/u5-mtdna-atlas/">U5 &amp; U5b1d1a5</a><a href="https://davrock.github.io/ireland-ydna-atlas/">Ireland Y-DNA</a><a href="https://davrock.github.io/ydna-world-atlas/" target="_blank" rel="noopener">Y-DNA Suite &nearr;</a></div>
  <button type="button" class="btn-theme" id="theme-btn">◐ Dusk</button>
</nav>
<main class="wrap">
  <div class="card">
    <p class="muted" style="margin:0 0 .35rem">${esc(c.group)} &middot; ${esc(data.meta.tree_name)}</p>
    <h1>${esc(c.clade)}</h1>
    <p class="muted" style="margin:.25rem 0 0">${esc(c.label)}</p>
    <div class="kpis">
      <div class="kpi"><span>Ireland-EKA</span><strong>${c.ie_count.toLocaleString()} (${c.ie_pct.toFixed(2)}%)</strong></div>
      <div class="kpi"><span>Est. Living IE (1.0&times; pop.)</span><strong>~${estLivingIe.toLocaleString()}</strong></div>
      <div class="kpi"><span>Global Testers</span><strong>${c.global_testers.toLocaleString()}</strong></div>
      <div class="kpi"><span>TMRCA</span><strong>${esc(fmtYear(c.tmrca_mean))}</strong></div>
      <div class="kpi"><span>Formed</span><strong>${esc(fmtYear(c.formed_mean))}</strong></div>
    </div>
    <p style="font-size:.86rem"><strong>Lineage:</strong> ${pathHtml}</p>
    <div class="actions">
      <a class="btn btn-p" href="../../?tab=router&amp;clade=${encodeURIComponent(c.clade)}">Open in Router</a>
      <a class="btn" href="../../?tab=tree&amp;clade=${encodeURIComponent(c.clade)}">View in Tree</a>
      <a class="btn" href="../../?tab=compare&amp;a=${encodeURIComponent(c.clade)}&amp;b=H1">Compare MRCA</a>
      <a class="btn" href="${esc(discoverUrl(c.clade))}" target="_blank" rel="noopener">FTDNA Discover &nearr;</a>
      <a class="btn" href="${esc(yfullUrl(c.clade))}" target="_blank" rel="noopener">YFull MTree &nearr;</a>
    </div>
  </div>
  <div class="card"><h2>Defining Variants (${c.coding_count} Coding / ${c.hvr_count} HVR across lineage)</h2>${varsHtml}</div>
  <div class="card"><h2>Country Prevalence (% of Country Tested)</h2><div class="table-scroll"><table><thead><tr><th>Country</th><th>Count</th><th>Prevalence</th></tr></thead><tbody>${ctryRows}</tbody></table></div></div>
  ${burialsHtml}
  ${childrenHtml}
  <div class="card"><h2>Verified FTDNA Projects</h2><ul style="padding-left:1.1rem;font-size:.9rem">${projHtml}</ul></div>
  <footer><span>Aggregate public Mitotree data only &mdash; zero PII (EU GDPR-clean). Living carrier estimates use 1.0&times; full ${data.meta.ie_population_millions}M population.</span>${HITS_BADGE}</footer>
</main>
${THEME_SCRIPT}
</body>
</html>`;
}

function renderDirectory(data: IrelandMtAtlasData): string {
  const groups = Array.from(new Set(data.lookup.map((c) => c.group))).sort();
  const rowsJson = JSON.stringify(
    data.lookup.map((c) => ({
      c: c.clade,
      s: cladeSlug(c.clade),
      g: c.group,
      ie: c.ie_count,
      p: c.ie_pct,
      lv: Math.round((c.ie_count / Math.max(1, data.meta.ie_total_testers)) * data.meta.ie_population_millions * 1_000_000),
      gl: c.global_testers,
      t: c.tmrca_mean,
      v: c.own_variants.length,
    })),
  ).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>A–Z Clade Directory — Ireland mtDNA Atlas</title>
${FAVICON_LINK}
<meta name="description" content="Searchable, sortable A–Z directory of all ${data.lookup.length} mtDNA clades indexed in the Ireland mtDNA Atlas."/>
<link rel="canonical" href="${BASE_URL}/clade/"/>
<link rel="stylesheet" href="./clade.css"/>
</head>
<body>
<nav class="top">
  <div><a href="../">← Ireland mtDNA Atlas</a><a href="https://davrock.github.io/mtdna-world-atlas/">World mtDNA</a><a href="https://davrock.github.io/u5-mtdna-atlas/">U5 &amp; U5b1d1a5</a><a href="https://davrock.github.io/ireland-ydna-atlas/">Ireland Y-DNA</a><a href="https://davrock.github.io/ydna-world-atlas/" target="_blank" rel="noopener">Y-DNA Suite &nearr;</a></div>
  <button type="button" class="btn-theme" id="theme-btn">◐ Dusk</button>
</nav>
<main class="wrap">
  <div class="card">
    <h1>Ireland mtDNA Clade Directory (${data.lookup.length} Clades)</h1>
    <p class="muted">Filter by macro-haplogroup, search by name, sort by Ireland testers or TMRCA, or export the filtered table as formula-safe CSV. Living carrier estimates use 1.0&times; full ${data.meta.ie_population_millions}M Irish population.</p>
    <div class="controls">
      <input type="search" id="q" placeholder="Filter clade (e.g. H1, U5b, T2b)..." style="flex:1 1 220px"/>
      <select id="grp"><option value="">All Macro Groups</option>${groups.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}</select>
      <select id="sort"><option value="ie">Sort: Ireland Testers ↓</option><option value="az">Sort: A–Z</option><option value="old">Sort: Oldest TMRCA</option><option value="gl">Sort: Global Testers ↓</option></select>
      <button type="button" class="btn" id="csv">Export CSV</button>
    </div>
    <p class="muted" id="cnt" style="margin:.2rem 0 .6rem"></p>
    <div class="table-scroll">
      <table><thead><tr><th>Clade</th><th>Group</th><th>Ireland-EKA</th><th>% IE</th><th>Est. Living (1.0&times;)</th><th>Global</th><th>TMRCA</th><th>Own Vars</th><th>Links</th></tr></thead><tbody id="tb"></tbody></table>
    </div>
  </div>
  <footer><span>Aggregate public Mitotree data only &mdash; zero PII (EU GDPR-clean).</span>${HITS_BADGE}</footer>
</main>
${THEME_SCRIPT}
<script>
const ROWS=${rowsJson};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtY=y=>y===null||y===undefined?'n.d.':(y<0?Math.abs(Math.round(y)).toLocaleString()+' BCE':Math.round(y).toLocaleString()+' CE');
const csvC=v=>{let s=v===null||v===undefined?'':String(v);if(/^[=+\\-@\\t\\r]/.test(s))s="'"+s;return /[",\\r\\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
function filtered(){
  const q=document.getElementById('q').value.trim().toLowerCase();
  const g=document.getElementById('grp').value;
  const so=document.getElementById('sort').value;
  let list=ROWS.filter(r=>(!g||r.g===g)&&(!q||r.c.toLowerCase().includes(q)));
  if(so==='az')list.sort((a,b)=>a.c.localeCompare(b.c));
  else if(so==='old')list.sort((a,b)=>(a.t??99999)-(b.t??99999));
  else if(so==='gl')list.sort((a,b)=>b.gl-a.gl);
  else list.sort((a,b)=>b.ie-a.ie||a.c.localeCompare(b.c));
  return list;
}
function draw(){
  const list=filtered();
  document.getElementById('cnt').textContent='Showing '+list.length+' of '+ROWS.length+' clades';
  document.getElementById('tb').innerHTML=list.map(r=>'<tr><td><a href="./'+encodeURIComponent(r.s)+'/"><strong>'+esc(r.c)+'</strong></a></td><td>'+esc(r.g)+'</td><td>'+r.ie.toLocaleString()+'</td><td>'+r.p.toFixed(2)+'%</td><td>~'+r.lv.toLocaleString()+'</td><td>'+r.gl.toLocaleString()+'</td><td>'+fmtY(r.t)+'</td><td>'+r.v+'</td><td><a href="../?tab=compare&amp;a='+encodeURIComponent(r.c)+'">Compare MRCA</a></td></tr>').join('');
}
document.getElementById('q').addEventListener('input',draw);
document.getElementById('grp').addEventListener('change',draw);
document.getElementById('sort').addEventListener('change',draw);
document.getElementById('csv').addEventListener('click',()=>{
  const list=filtered();
  const lines=[['Clade','Group','IE_Count','IE_Pct','Est_Living_IE_1x','Global','TMRCA','Own_Variants'].map(csvC).join(',')];
  list.forEach(r=>lines.push([r.c,r.g,r.ie,r.p,r.lv,r.gl,r.t??'',r.v].map(csvC).join(',')));
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([lines.join('\\r\\n')],{type:'text/csv;charset=utf-8'}));
  a.download='ireland-mtdna-clade-directory.csv';
  a.click();
});
draw();
</script>
</body>
</html>`;
}

function main(): void {
  const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8')) as IrelandMtAtlasData;
  const fullPaths = buildFullPaths(data.lookup, 'L');
  const allBurials = [...data.ancient.geocoded, ...data.ancient.pending_coords];
  const childrenByParent = new Map<string, LookupClade[]>();
  for (const c of data.lookup) {
    if (c.parent) {
      const list = childrenByParent.get(c.parent);
      if (list) list.push(c);
      else childrenByParent.set(c.parent, [c]);
    }
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => b.ie_count - a.ie_count || a.clade.localeCompare(b.clade));
  }

  fs.mkdirSync(CLADE_DIR, { recursive: true });
  fs.writeFileSync(path.join(CLADE_DIR, 'clade.css'), CLADE_CSS, 'utf-8');

  const urls = [`${BASE_URL}/`, `${BASE_URL}/poster.html`, `${BASE_URL}/clade/`];
  for (const c of data.lookup) {
    const slug = cladeSlug(c.clade);
    const dir = path.join(CLADE_DIR, slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      renderCladePage(c, data, fullPaths, allBurials, childrenByParent),
      'utf-8',
    );
    urls.push(`${BASE_URL}/clade/${encodeURIComponent(slug)}/`);
  }
  fs.writeFileSync(path.join(CLADE_DIR, 'index.html'), renderDirectory(data), 'utf-8');

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(u)}</loc></url>`)
    .join('\n')}\n</urlset>\n`;
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemap, 'utf-8');
  void csvCell;
  process.stdout.write(`Wrote ${data.lookup.length} Ireland mtDNA clade pages, interactive A-Z directory, clade.css, and sitemap.xml (${urls.length} URLs)\n`);
}

main();
