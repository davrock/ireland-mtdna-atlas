import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build as esbuild } from 'esbuild';
import {
  buildFullPaths,
  buildQuery,
  cladeSlug,
  isSafeSlug,
  matchUniversalSearch,
  MAX_VIA,
  normalizeVariantToken,
  orientRootFirst,
  parseUrlState,
  type UniversalSearchVariant,
} from '../src/utils/lineage.ts';
import { resolveMtdnaAlias } from '../src/utils/editorialAtlas.ts';

interface CompositionRow {
  clade: string;
  ie_count: number;
  est_living_ie: number;
}

interface IrelandAtlasJson {
  meta: {
    ie_total_testers: number;
    ie_population_millions: number;
    clades_mapped: number;
  };
  composition: {
    top_summary: CompositionRow[];
    h_breakdown: CompositionRow[];
    non_h_breakdown: CompositionRow[];
  };
  lookup: {
    clade: string;
    parent: string | null;
    ancestors: string[];
    ie_count: number;
    global_testers: number;
    formed_mean: number | null;
    tmrca_mean: number | null;
    own_variants: { name: string; region: string; rate_class: string }[];
  }[];
}

const rawJson = readFileSync('public/data/ireland-mtdna-atlas.json', 'utf8');
const atlasData = JSON.parse(rawJson) as IrelandAtlasJson;

async function loadMrcaCompare() {
  const res = await esbuild({
    entryPoints: ['src/utils/mrcaCompare.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  });
  const code = res.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<{
    computeMrca: typeof import('../src/utils/mrcaCompare.ts').computeMrca;
  }>;
}

test('normalizeVariantToken and matchUniversalSearch handle Ireland lookup variants, dedup, ranking, cap, and omission', () => {
  const tokenCases: [string, string][] = [
    ['T742C!', 't742c'],
    ['C16311T!!', 'c16311t'],
    ['(C12123T)', 'c12123t'],
    ['  (T152C!)  ', 't152c'],
  ];
  for (const [input, expected] of tokenCases) {
    assert.equal(normalizeVariantToken(input), expected, `token ${input}`);
  }

  const realVariants: UniversalSearchVariant[] = [];
  for (const c of atlasData.lookup) {
    for (const v of c.own_variants) {
      realVariants.push({
        variant: v.name,
        clade: c.clade,
        region: v.region,
        rate_class: v.rate_class,
        testers: c.ie_count || c.global_testers,
      });
    }
  }

  // Omission backward compatibility
  const omitted = matchUniversalSearch('U5b1d1a5', atlasData.lookup, [], [], resolveMtdnaAlias);
  assert.deepEqual(omitted.variants, []);
  assert.equal(omitted.clades[0]?.clade, 'U5b1d1a5');

  // Real Tier 2 variant hits: T742C! -> U5b1d1a, C12123T -> U5b1d1a5
  const t742Hit = matchUniversalSearch('T742C!', atlasData.lookup, [], [], resolveMtdnaAlias, realVariants);
  assert.ok(t742Hit.variants.some((v) => v.clade === 'U5b1d1a' && v.variant === 'T742C'), 'T742C! -> U5b1d1a');

  const c12123Hit = matchUniversalSearch('C12123T', atlasData.lookup, [], [], resolveMtdnaAlias, realVariants);
  assert.ok(c12123Hit.variants.some((v) => v.clade === 'U5b1d1a5' && v.variant === 'C12123T'), 'C12123T -> U5b1d1a5');

  // Deduplication by (variant, clade), exact-match priority + descending testers, max-5 cap
  const synthetic: UniversalSearchVariant[] = [
    { variant: 'T742C!', clade: 'U5b1d1a', region: 'Coding', rate_class: 'Slow', testers: 12 },
    { variant: 't742c!', clade: 'U5b1d1a', region: 'Coding', rate_class: 'Slow', testers: 12 }, // duplicate
    { variant: '(T742C)', clade: 'H99', region: 'Coding', rate_class: 'Slow', testers: 800 }, // exact, higher testers
    { variant: 'T742C1', clade: 'H1', region: 'HVR1', rate_class: 'Fast', testers: 5000 }, // prefix
    { variant: 'T742C2', clade: 'H3', region: 'HVR1', rate_class: 'Fast', testers: 4000 },
    { variant: 'T742C3', clade: 'J1c', region: 'HVR1', rate_class: 'Fast', testers: 3000 },
    { variant: 'T742C4', clade: 'K1', region: 'HVR1', rate_class: 'Fast', testers: 2000 },
    { variant: 'XT742C', clade: 'U5a', region: 'HVR1', rate_class: 'Fast', testers: 9000 }, // substring
  ];
  const ranked = matchUniversalSearch('T742C!!', atlasData.lookup, [], [], resolveMtdnaAlias, synthetic);
  assert.equal(ranked.variants.length, 5);
  assert.deepEqual(
    ranked.variants.map((v) => v.clade),
    ['H99', 'U5b1d1a', 'H1', 'H3', 'J1c'],
  );
});

test('nearest-ancestor-first via query round-trips, MAX_VIA=25 cap, and cladeSlug uniqueness across all 328 Ireland clades', () => {
  assert.equal(atlasData.lookup.length, 328);
  const seen = new Map<string, string>();
  for (const c of atlasData.lookup) {
    const slug = cladeSlug(c.clade);
    assert.equal(isSafeSlug(slug), true, `unsafe slug ${slug}`);
    assert.equal(seen.get(slug), undefined, `slug collision on ${c.clade} -> ${slug}`);
    seen.set(slug, c.clade);
  }
  assert.equal(seen.size, 328);

  const u5b1d1a5 = atlasData.lookup.find((c) => c.clade === 'U5b1d1a5');
  assert.ok(u5b1d1a5);
  const rootFirst = orientRootFirst(u5b1d1a5.ancestors, u5b1d1a5.clade);
  const nearestVia = [...rootFirst].filter((p) => p !== u5b1d1a5.clade).reverse().slice(0, MAX_VIA);
  assert.equal(nearestVia[0], 'U5b1d1a');
  assert.equal(nearestVia.at(-1), 'L');

  const qs = buildQuery(null, u5b1d1a5.clade, nearestVia);
  const parsed = parseUrlState(qs);
  assert.equal(parsed.clade, 'U5b1d1a5');
  assert.deepEqual(parsed.via, nearestVia);

  // MAX_VIA=25 cap
  const longVia = Array.from({ length: 30 }, (_, i) => `IE_step_${29 - i}`);
  const capped = parseUrlState(buildQuery('router', 'IE_leaf', longVia));
  assert.equal(capped.tab, 'router');
  assert.equal(capped.via.length, MAX_VIA);
  assert.equal(capped.via[0], 'IE_step_29');
  assert.equal(capped.via[24], 'IE_step_5');

  // Special-character query sanitization
  for (const special of ['L1"7', "L2'3'4'6", 'N+8701', "U5b1d1a'f"]) {
    assert.equal(parseUrlState(buildQuery(null, special, ['L'])).clade, special);
  }
  assert.equal(isSafeSlug('../bad'), false);
});

test('computeMrca resolves real Tier 2 clades and unknown clade edge cases', async () => {
  const { computeMrca } = await loadMrcaCompare();
  const fullPaths = buildFullPaths(atlasData.lookup, 'L');
  const byClade = new Map(
    atlasData.lookup.map((c) => [
      c.clade,
      {
        clade: c.clade,
        testers: c.ie_count,
        tmrcaMean: c.tmrca_mean,
        formedMean: c.formed_mean,
        ancestors: c.ancestors,
      },
    ]),
  );

  const h1VsH3 = computeMrca(
    fullPaths.get('H1')!,
    fullPaths.get('H3')!,
    byClade.get('H1')!,
    byClade.get('H3')!,
    byClade,
    2026,
  );
  assert.equal(h1VsH3.mrca, 'H');
  assert.equal(h1VsH3.relation, 'parallel');
  assert.deepEqual(h1VsH3.branchA, ['H1']);
  assert.deepEqual(h1VsH3.branchB, ['H3']);

  const parentVsChild = computeMrca(
    fullPaths.get('U5b1d1a')!,
    fullPaths.get('U5b1d1a5')!,
    byClade.get('U5b1d1a')!,
    byClade.get('U5b1d1a5')!,
    byClade,
    2026,
  );
  assert.equal(parentVsChild.mrca, 'U5b1d1a');
  assert.equal(parentVsChild.relation, 'ancestor-of-b');
  assert.deepEqual(parentVsChild.branchA, []);
  assert.deepEqual(parentVsChild.branchB, ['U5b1d1a5']);

  const hVsU5 = computeMrca(
    fullPaths.get('H')!,
    fullPaths.get('U5')!,
    byClade.get('H')!,
    byClade.get('U5')!,
    byClade,
    2026,
  );
  assert.equal(hVsU5.mrca, 'R');
  assert.equal(hVsU5.relation, 'parallel');

  // Unknown clade edge case returns null metadata
  const unknownEntry = { clade: 'UNKNOWN_IE', testers: 0, tmrcaMean: null, formedMean: null, ancestors: [] };
  const unknownRes = computeMrca(
    ['UNKNOWN_IE'],
    fullPaths.get('H')!,
    unknownEntry,
    byClade.get('H')!,
    byClade,
    2026,
  );
  assert.equal(unknownRes.mrcaEntry, null);
  assert.equal(unknownRes.mrcaYear, null);
  assert.equal(unknownRes.yearsAgo, null);
  assert.equal(unknownRes.generations, null);
});

test('Tier 2 dataset upholds EU GDPR zero-PII and 1.0x full-population living Irish carrier invariants', () => {
  assert.equal(rawJson.includes('"surname"'), false, 'forbidden surname key');
  assert.equal(rawJson.includes('"kit"'), false, 'forbidden kit key');
  assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(rawJson), false, 'forbidden email pattern');
  assert.equal(rawJson.toLowerCase().includes('genealogy.db'), false, 'forbidden genealogy.db ref');
  assert.equal(rawJson.toLowerCase().includes('gmail.com'), false, 'forbidden gmail.com ref');

  const { ie_total_testers, ie_population_millions } = atlasData.meta;
  assert.equal(ie_total_testers, 10202);
  assert.equal(ie_population_millions, 5.3);

  const expectedLiving = (ieCount: number) =>
    Math.round((ieCount / ie_total_testers) * ie_population_millions * 1_000_000);

  // Verify composition.est_living_ie aligns strictly with 1.0x (never 0.5x)
  const compRows = [
    ...atlasData.composition.top_summary,
    ...atlasData.composition.h_breakdown,
    ...atlasData.composition.non_h_breakdown,
  ];
  assert.ok(compRows.length >= 50);
  for (const row of compRows) {
    const exp = expectedLiving(row.ie_count);
    assert.ok(
      Math.abs(row.est_living_ie - exp) <= 2,
      `composition ${row.clade}: est_living_ie=${row.est_living_ie} vs 1.0x expected=${exp}`,
    );
  }

  // Spot-check H (4395 kits -> ~2,283,229, not ~1,141,615) and U5b1d1a5 (9 kits -> ~4,676)
  const hComp = atlasData.composition.top_summary.find((r) => r.clade === 'H');
  assert.ok(hComp);
  assert.equal(hComp.est_living_ie, expectedLiving(hComp.ie_count));
  assert.ok(hComp.est_living_ie > 2_000_000);

  const u5b1d1a5 = atlasData.lookup.find((c) => c.clade === 'U5b1d1a5');
  assert.ok(u5b1d1a5);
  assert.equal(expectedLiving(u5b1d1a5.ie_count), Math.round((9 / 10202) * 5_300_000));
});
