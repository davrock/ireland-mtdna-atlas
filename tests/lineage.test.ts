import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildFullPaths,
  cladeSlug,
  csvCell,
  findNearestBurials,
  isSafeSlug,
  matchClades,
  orientRootFirst,
  parseUrlState,
} from '../src/utils/lineage.ts';
import { resolveMtdnaAlias } from '../src/utils/editorialAtlas.ts';

test('cladeSlug creates safe, reversible-looking unique slugs for Mitotree special characters', () => {
  assert.equal(cladeSlug('U5b1d1a5'), 'U5b1d1a5');
  assert.equal(cladeSlug('L1"7'), 'L1_to_7');
  assert.equal(cladeSlug("L2'3'4'6"), 'L2_3_4_6');
  assert.equal(cladeSlug("U5a'b"), 'U5a_b');
  assert.equal(cladeSlug('N+8701'), 'N_p8701');
  for (const s of ['U5b1d1a5', 'L1"7', "L2'3'4'6", "U5a'b", 'N+8701', 'H', 'L0']) {
    assert.equal(isSafeSlug(cladeSlug(s)), true, `unsafe slug for ${s}`);
  }
});

test('cladeSlug produces zero collisions across all loaded Mitotree clades', () => {
  const data = JSON.parse(readFileSync('public/data/ireland-mtdna-atlas.json', 'utf8')) as {
    lookup: { clade: string }[];
  };
  const seen = new Map<string, string>();
  for (const c of data.lookup) {
    const slug = cladeSlug(c.clade);
    assert.equal(isSafeSlug(slug), true, `unsafe slug: ${slug}`);
    const prev = seen.get(slug);
    assert.equal(prev, undefined, `collision: ${prev} vs ${c.clade} -> ${slug}`);
    seen.set(slug, c.clade);
  }
  assert.ok(seen.size >= 300, `expected >= 300 clades, got ${seen.size}`);
});

test('matchClades and resolveMtdnaAlias work for mtDNA queries', () => {
  const sample = [{ clade: 'L' }, { clade: 'U5' }, { clade: 'U5b1' }, { clade: 'U5b1d1a5' }, { clade: 'H' }];
  assert.equal(matchClades(sample, 'u5b1d1a5')[0].clade, 'U5b1d1a5');
  assert.equal(resolveMtdnaAlias('mt-eve'), 'L');
  assert.equal(resolveMtdnaAlias('Cheddar Man'), 'U5b1');
  assert.equal(resolveMtdnaAlias('Ötzi'), 'K1f');
});

test('orientRootFirst, buildFullPaths, and findNearestBurials handle Mitotree root L', () => {
  assert.deepEqual(orientRootFirst(['U5b1d1a5', 'U5b1d1a', 'U5', 'L'], 'U5b1d1a5'), ['L', 'U5', 'U5b1d1a', 'U5b1d1a5']);
  const paths = buildFullPaths([
    { clade: 'L', parent: null },
    { clade: 'U5', parent: 'L' },
    { clade: 'U5b1', parent: 'U5' },
  ]);
  assert.deepEqual(paths.get('U5b1'), ['L', 'U5', 'U5b1']);
  const nearest = findNearestBurials(
    ['L', 'U5', 'U5b1'],
    [{ code: 'CHED', name: 'Cheddar Man', haplogroup: 'U5b1', year_mean: -8330, country: 'UK', ancestors: ['U5b1', 'U5', 'L'] }],
    (k) => paths.get(k),
  );
  assert.equal(nearest?.shared, 'U5b1');
  assert.equal(nearest?.total, 1);
});

test('csvCell neutralizes spreadsheet formulas and parseUrlState parses compare/sample params', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('U5b1d1a5'), 'U5b1d1a5');
  const st = parseUrlState('?tab=compare&a=H&b=U5&sample=I123');
  assert.equal(st.tab, 'compare');
  assert.equal(st.a, 'H');
  assert.equal(st.b, 'U5');
  assert.equal(st.sample, 'I123');
});
