export interface MetaInfo {
  generated_at_utc: string;
  discover_tree_version: string;
  tree_name: string;
  ie_total_testers: number;
  ni_total_testers: number;
  global_total_testers: number;
  global_known_origin_testers: number;
  h_ie_testers: number;
  h_ie_pct: number;
  non_h_ie_testers: number;
  non_h_ie_pct: number;
  u5_ie_testers: number;
  u5_ie_pct: number;
  k_ie_testers: number;
  k_ie_pct: number;
  jt_ie_testers: number;
  jt_ie_pct: number;
  clades_mapped: number;
  ancient_ireland_count: number;
  ancient_total_mapped: number;
  ancient_geocoded: number;
  ancient_pending_count: number;
  ancient_female_count: number;
  ancient_male_count: number;
  router_project_count: number;
  ie_population_millions: number;
}

export interface CompositionItem {
  clade: string;
  label: string;
  bucket: string;
  color: string;
  ie_count: number;
  ie_share_pct: number;
  est_living_ie: number;
  global_testers: number;
  global_share_pct: number | null;
  ie_enrichment: number | null;
  tmrca_mean: number | null;
  formed_mean: number | null;
  discover_url: string | null;
}

export interface HeatmapCell {
  clade: string;
  country: string;
  count: number;
  denominator: number | null;
  prevalence_pct: number;
  ci95_low: number | null;
  ci95_high: number | null;
  ratio_vs_ie: number | null;
}

export interface LttSeries {
  label: string;
  color: string;
  clade_count: number;
  raw: number[];
  light: number[];
  ci: number[];
}

export interface StarburstRow {
  clade: string;
  label: string;
  group: string;
  children_count: number;
  ie_count: number;
  global_testers: number;
  tmrca_mean: number;
  discover_url: string;
}

export interface BottleneckRow {
  clade: string;
  label: string;
  group: string;
  bottleneck_yrs: number;
  formed_mean: number;
  tmrca_mean: number;
  ie_count: number;
  global_testers: number;
  discover_url: string;
}

export interface AncientSample {
  code: string;
  name: string;
  haplogroup: string;
  mrca: string;
  group: string;
  color: string;
  year_mean: number | null;
  year_upper: number | null;
  year_lower: number | null;
  country: string;
  site: string;
  culture: string;
  time_period: string;
  lat: number | null;
  lon: number | null;
  sex: string;
  haplogroup_y: string | null;
  studies: string[];
  pub: string | null;
  uncertain_placement: boolean;
  ancestors: string[];
  discover_url: string;
}

export interface RouterProject {
  id: string;
  name: string;
  url: string;
  scope: string;
  clades: string[];
  summary: string;
}

export interface MatchedProject {
  name: string;
  url: string;
  scope: string;
  summary: string;
  matched_on: string;
}

export interface VariantInfo {
  name: string;
  region: string;
  rate_class: string;
  position: number | null;
  weight?: number | null;
}

export interface CountryStat {
  country: string;
  count: number;
  denominator: number | null;
  prevalence_pct: number | null;
  ci95_low: number | null;
  ci95_high: number | null;
  share_of_known_pct: number;
}

export interface LookupClade {
  clade: string;
  label: string;
  group: string;
  color: string;
  parent: string | null;
  ancestors: string[];
  children_count: number;
  ie_count: number;
  ie_pct: number;
  global_testers: number;
  formed_mean: number | null;
  tmrca_mean: number | null;
  tmrca_oldest: number | null;
  tmrca_youngest: number | null;
  bottleneck_yrs: number | null;
  own_variants: VariantInfo[];
  coding_count: number;
  hvr_count: number;
  fast_count: number;
  slow_count: number;
  countries: CountryStat[];
  projects: MatchedProject[];
  discover_url: string;
}

export interface VariantStats {
  total_own_variants: number;
  by_region: Record<string, number>;
  by_rate: Record<string, number>;
}

export interface IrelandMtAtlasData {
  meta: MetaInfo;
  composition: {
    top_summary: CompositionItem[];
    h_breakdown: CompositionItem[];
    non_h_breakdown: CompositionItem[];
  };
  heatmap: {
    countries: string[];
    clades: string[];
    cells: HeatmapCell[];
  };
  ltt: {
    centuries: number[];
    series: Record<string, LttSeries>;
    starbursts: StarburstRow[];
    bottlenecks: BottleneckRow[];
  };
  ancient: {
    geocoded: AncientSample[];
    pending_coords: AncientSample[];
  };
  variant_stats: VariantStats;
  router_projects: RouterProject[];
  lookup: LookupClade[];
}
