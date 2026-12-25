/**
 * SHARED ACROSS ALL FOUR ATLASES. Canonical copy: ydna-world-atlas. Run scripts/sync_suite.sh after editing.
 * Serves <name>.core.json and <name>.rest.json next to the full data file, so the first chart does not wait
 * for thousands of ancient burials. The full file is untouched and stays the single source of truth.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

export function splitData(name: string, deferred: string[]): Plugin {
  const src = resolve(process.cwd(), `public/data/${name}.json`);
  const parts = (): Record<string, string> => {
    const all = JSON.parse(readFileSync(src, 'utf8')) as Record<string, unknown>;
    for (const k of deferred) if (!(k in all)) throw new Error(`splitData: "${k}" is missing from ${name}.json`);
    const pick = (keep: boolean) => JSON.stringify(Object.fromEntries(Object.entries(all).filter(([k]) => deferred.includes(k) !== keep)));
    return { [`${name}.core.json`]: pick(true), [`${name}.rest.json`]: pick(false) };
  };
  let outDir = 'dist';
  return {
    name: 'split-atlas-data',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/data\/([^/?]+\.(?:core|rest)\.json)/.exec(req.url || '');
        const body = m && parts()[m[1]];
        if (!body) return next();
        res.setHeader('Content-Type', 'application/json');
        res.end(body);
      });
    },
    closeBundle() {
      mkdirSync(join(outDir, 'data'), { recursive: true });
      for (const [f, body] of Object.entries(parts())) writeFileSync(join(outDir, 'data', f), body);
    },
  };
}
