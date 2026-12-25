/**
 * Editorial helpers for the mtDNA Atlas Suite: theme toggle (Warm Paper / Soft Dusk),
 * mtDNA aliases, YFull/Discover links, paleoclimate horizons, and country ISO mapping.
 */

export const MTDNA_ALIASES: Record<string, string> = {
  'mt-eve': 'L',
  eve: 'L',
  'mitochondrial eve': 'L',
  'mtdna eve': 'L',
  'cheddar man': 'U5b1',
  otzi: 'K1f',
  'ötzi': 'K1f',
  iceman: 'K1f',
  'louth': 'U5b1d1a5',
  u5b1d1a5: 'U5b1d1a5',
  'killuragh': 'U5b2a',
  'poulnabrone': 'U5b1c',
  'ashleypark': 'K2a9',
  'primrose grange': 'W1',
  'finglas': 'H24a18',
  'ballynahatty': 'H',
  'rathlin': 'U5',
  'newgrange': 'U5b',
  'european hg': 'U5',
  'out of africa': 'L3',
  'hv0': 'HV0',
  crs: 'H2a2a',
  rcrs: 'H2a2a1',
};

export function resolveMtdnaAlias(q: string): string | null {
  const key = q.trim().toLowerCase();
  return MTDNA_ALIASES[key] ?? null;
}

export function yfullMtUrl(clade: string): string {
  return `https://www.yfull.com/mtree/${encodeURIComponent(clade)}/`;
}

export function discoverMtUrl(clade: string, tab: 'story' | 'ancient' | 'scientific' = 'story'): string {
  return `https://discover.familytreedna.com/mtdna/${encodeURIComponent(clade)}/${tab}`;
}

export interface PaleoclimateHorizon {
  label: string;
  start: number;
  end: number;
  color: string;
  note: string;
}

export const MTDNA_CLIMATE_HORIZONS: PaleoclimateHorizon[] = [
  { label: 'LGM', start: -24000, end: -17000, color: '#93c5fd', note: 'Last Glacial Maximum — ice sheets push European lineages into southern refugia (Iberia, Italy, Balkans).' },
  { label: 'Younger Dryas', start: -10900, end: -9700, color: '#60a5fa', note: 'Abrupt 1,200-yr cold snap ending the Paleolithic before Holocene warming.' },
  { label: 'Neolithic Wave', start: -7000, end: -4500, color: '#86efac', note: 'Anatolian farming expansion brings H, J, T, K across Europe alongside resident U5 hunter-gatherers.' },
  { label: '4.2 ka Drought', start: -2200, end: -1900, color: '#fcd34d', note: 'Global aridification event reshaping Near Eastern & Mediterranean populations.' },
  { label: 'Roman Warm', start: -250, end: 400, color: '#fde68a', note: 'Favorable climate & Roman connectivity.' },
];

export const ISO_NUM_TO_COUNTRY: Record<string, string> = {
  '372': 'Ireland', '826': 'United Kingdom', '724': 'Spain', '620': 'Portugal',
  '250': 'France', '056': 'Belgium', '528': 'Netherlands', '276': 'Germany',
  '756': 'Switzerland', '380': 'Italy', '040': 'Austria', '208': 'Denmark',
  '752': 'Sweden', '578': 'Norway', '246': 'Finland', '616': 'Poland',
  '203': 'Czech Republic', '348': 'Hungary', '703': 'Slovakia', '804': 'Ukraine',
  '643': 'Russia', '112': 'Belarus', '440': 'Lithuania', '428': 'Latvia',
  '233': 'Estonia', '300': 'Greece', '191': 'Croatia', '688': 'Serbia',
  '100': 'Bulgaria', '642': 'Romania', '792': 'Turkey', '051': 'Armenia',
  '268': 'Georgia', '364': 'Iran', '368': 'Iraq', '682': 'Saudi Arabia',
  '887': 'Yemen', '760': 'Syria', '422': 'Lebanon', '818': 'Egypt',
  '504': 'Morocco', '566': 'Nigeria', '710': 'South Africa', '231': 'Ethiopia',
  '120': 'Cameroon', '356': 'India', '586': 'Pakistan', '156': 'China',
  '392': 'Japan', '410': 'South Korea', '704': 'Vietnam', '608': 'Philippines',
  '840': 'United States', '124': 'Canada', '484': 'Mexico', '076': 'Brazil',
  '036': 'Australia',
};

export function initThemeToggle(btnId = 'theme-toggle-btn'): void {
  const btn = document.getElementById(btnId);
  const stored = (() => {
    try { return localStorage.getItem('mtdna-atlas-theme'); } catch { return null; }
  })();
  const apply = (theme: 'paper' | 'dusk') => {
    if (theme === 'dusk') {
      document.documentElement.setAttribute('data-theme', 'dusk');
      if (btn) btn.innerHTML = '&#9728; Paper';
    } else {
      document.documentElement.removeAttribute('data-theme');
      if (btn) btn.innerHTML = '&#9680; Dusk';
    }
    try { localStorage.setItem('mtdna-atlas-theme', theme); } catch { /* ignore */ }
  };
  apply(stored === 'dusk' ? 'dusk' : 'paper');
  btn?.addEventListener('click', () => {
    const isDusk = document.documentElement.getAttribute('data-theme') === 'dusk';
    apply(isDusk ? 'paper' : 'dusk');
  });
}

export function getAncientCitation(a: { pub?: string | null; country?: string | null }): {
  citation: string;
  dataset: string;
  doiUrl: string;
} {
  if (a.pub) {
    return {
      citation: a.pub,
      dataset: 'FTDNA Mitotree Ancient DNA',
      doiUrl: `https://scholar.google.com/scholar?q=${encodeURIComponent(a.pub)}`,
    };
  }
  return {
    citation: 'FTDNA Discover Ancient DNA Database (Mitotree)',
    dataset: 'Published ancient genomes',
    doiUrl: 'https://discover.familytreedna.com/mtdna/L/ancient',
  };
}
