#!/usr/bin/env python3
"""
Compile FTDNA Discover Mitotree crawl (raw_cache/discover_ireland_mtdna_summary.json)
into public/data/ireland-mtdna-atlas.json for Tier-2 Ireland mtDNA Atlas.

Strictly public aggregate clade statistics & published ancient archaeological samples only —
ZERO living-person PII, ZERO kit IDs, ZERO surnames.

Biological note: Both women and men inherit mtDNA from their mothers, so population-weighted
living carriers in Ireland use FULL population (5.3M), NOT 0.5x.
"""
import collections
import json
import math
import os
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DISC_PATH = os.path.join(ROOT, "raw_cache", "discover_ireland_mtdna_summary.json")
OUT_PATH = os.path.join(ROOT, "public", "data", "ireland-mtdna-atlas.json")

IE_POP_MILLIONS = 5.3

# Mutually exclusive macro buckets for Ireland's maternal composition (order matters: specific first!)
TOP_BUCKETS = [
    ("H", "H — Western European Majority", "#0f766e"),
    ("U5", "U5 — Mesolithic Hunter-Gatherers", "#7c3aed"),
    ("K", "K — Neolithic Farming & Atlantic", "#0284c7"),
    ("J", "J — Near Eastern Neolithic", "#d97706"),
    ("T", "T — Near East, Caucasus & Europe", "#ea580c"),
    ("HV0/V", "HV0 / V — Atlantic & Iberia", "#0891b2"),
    ("I/W/X", "I / W / X — Northern, Steppe & Fringe", "#16a34a"),
    ("U (other)", "U (non-U5/K) — Eurasia & N. Africa", "#4f46e5"),
    ("Other/Global", "Other / Non-European (L, M, D, A, B, C, N1, R0a…)", "#64748b"),
]

BUCKET_COLORS = {k: c for k, _, c in TOP_BUCKETS}

HEATMAP_COUNTRIES = [
    "Ireland", "Northern Ireland", "Scotland", "England", "Wales",
    "Norway", "Sweden", "Denmark", "France", "Spain", "Portugal", "Germany",
]

HEATMAP_CLADE_CANDIDATES = [
    "H", "H1", "H2", "H3", "H4", "H5", "H6", "H7",
    "U5", "U5a", "U5b", "K", "K1a", "K2",
    "J", "J1c", "J2", "T", "T1", "T2b",
    "V", "I", "W", "X",
]

NORTH_ATLANTIC_COUNTRIES = {
    "Ireland", "Northern Ireland", "England", "Scotland", "Wales",
    "United Kingdom", "Great Britain", "Isle of Man",
    "Iceland", "Faroe Islands", "Norway", "Sweden", "Denmark",
    "France", "Spain", "Portugal", "Belgium", "Netherlands", "Germany",
}

COUNTRY_NORMALIZE = {
    "Great Britain": "United Kingdom",
    "Republic of Ireland": "Ireland",
}

# Verified HTTP-200 FTDNA mtDNA group projects (checked 2026-12-25)
ROUTER_PROJECTS = [
    {
        "id": "ireland-mt-dna",
        "name": "Ireland mtDNA",
        "url": "https://www.familytreedna.com/groups/ireland-mt-dna/about",
        "scope": "Regional",
        "clades": ["L"],
        "summary": "Primary regional project for testers with direct maternal ancestry in Ireland or Northern Ireland across all haplogroups.",
    },
    {
        "id": "h-mt-dna-haplogroup",
        "name": "Haplogroup H & HV Project",
        "url": "https://www.familytreedna.com/groups/h-mt-dna-haplogroup/about",
        "scope": "Haplogroup",
        "clades": ["H", "HV"],
        "summary": "Largest public mtDNA project covering H (43% of Ireland) and HV branches including H1, H2, H3, H4, H5, H6, and H7.",
    },
    {
        "id": "mt-dna-hv",
        "name": "HV mtGenome",
        "url": "https://www.familytreedna.com/groups/mt-dna-hv/about",
        "scope": "Haplogroup",
        "clades": ["HV", "HV0"],
        "summary": "Dedicated full-sequence research group for HV and HV0 maternal lineages bridging H and V.",
    },
    {
        "id": "u-5b",
        "name": "U5 mtDNA",
        "url": "https://www.familytreedna.com/groups/u-5b/about",
        "scope": "Haplogroup",
        "clades": ["U5"],
        "summary": "Major community project (5,000+ members) covering U5, U5a, and U5b Mesolithic hunter-gatherer maternal lineages including U5b1d1a5.",
    },
    {
        "id": "u-4mt-dna",
        "name": "mtDNA Haplogroup U4 Project",
        "url": "https://www.familytreedna.com/groups/u-4mt-dna/about",
        "scope": "Haplogroup",
        "clades": ["U4"],
        "summary": "Focused group for U4 maternal lineages connecting Mesolithic Northern Europe, Britain, and Ireland.",
    },
    {
        "id": "mt-dna-k",
        "name": "K mtDNA Haplogroup",
        "url": "https://www.familytreedna.com/groups/mt-dna-k/about",
        "scope": "Haplogroup",
        "clades": ["K"],
        "summary": "Community research group for K, K1a, K1b, K1c, K2a, and K2b lineages (~9.4% of Ireland).",
    },
    {
        "id": "j-mt-dna",
        "name": "J-mtDNA",
        "url": "https://www.familytreedna.com/groups/j-mt-dna/about",
        "scope": "Haplogroup",
        "clades": ["J"],
        "summary": "Haplogroup J community covering J1b, J1c, J2a, and J2b Neolithic and Atlantic maternal lines (~10% of Ireland).",
    },
    {
        "id": "t",
        "name": "T mtDNA (T & Basal)",
        "url": "https://www.familytreedna.com/groups/t/about",
        "scope": "Haplogroup",
        "clades": ["T"],
        "summary": "Hub for basal T maternal lines and cross-clade coordination across T (~9.4% of Ireland).",
    },
    {
        "id": "t1",
        "name": "T1 mtDNA",
        "url": "https://www.familytreedna.com/groups/t1/about",
        "scope": "Subclade",
        "clades": ["T1"],
        "summary": "Dedicated project for T1 and T1a maternal lineages across Europe and the Near East.",
    },
    {
        "id": "t2",
        "name": "T2 mtDNA",
        "url": "https://www.familytreedna.com/groups/t2/about",
        "scope": "Subclade",
        "clades": ["T2"],
        "summary": "Dedicated project for T2, T2a, T2b, T2c, and T2e — the largest branch of T in Ireland.",
    },
    {
        "id": "mtdnahaplogroupv",
        "name": "V mtDNA",
        "url": "https://www.familytreedna.com/groups/mtdnahaplogroupv/about",
        "scope": "Haplogroup",
        "clades": ["V"],
        "summary": "Community group for haplogroup V linking Atlantic Europe, Iberia, Ireland, and northern Scandinavia.",
    },
    {
        "id": "mt-dna-i",
        "name": "I Haplogroup mtDNA",
        "url": "https://www.familytreedna.com/groups/mt-dna-i/about",
        "scope": "Haplogroup",
        "clades": ["I"],
        "summary": "Focused group for haplogroup I and I1–I5 Northern European and Steppe maternal branches.",
    },
    {
        "id": "haplogroup-w",
        "name": "W and N2a Haplogroup",
        "url": "https://www.familytreedna.com/groups/haplogroup-w/about",
        "scope": "Haplogroup",
        "clades": ["W", "N2"],
        "summary": "Dedicated project for W and N2a maternal lineages including Irish Neolithic Primrose Grange (W1).",
    },
    {
        "id": "x",
        "name": "X mtDNA Haplogroup",
        "url": "https://www.familytreedna.com/groups/x/about",
        "scope": "Haplogroup",
        "clades": ["X"],
        "summary": "Community research group for X and X2 lineages across Europe, the Near East, and the Americas.",
    },
]

CLADE_LABELS = {
    "L": "Mitochondrial Eve (L)",
    "H": "H — Europe's Largest Maternal Group",
    "H1": "H1 — Atlantic & Western Europe",
    "H2": "H2 — Includes rCRS Reference (H2a2a1)",
    "H3": "H3 — Strongly Atlantic / Irish-Enriched",
    "H4": "H4 — Irish Neolithic Court Tomb Line",
    "H5": "H5 — Central & Western Europe",
    "H6": "H6 — Steppe & Northern Europe",
    "H7": "H7 — Near East & Western Europe",
    "HV0": "HV0 — Parent of V & Atlantic Fringe",
    "V": "V — Atlantic, Iberia & Irish Neolithic",
    "U5": "U5 — European Mesolithic Hunter-Gatherers",
    "U5a": "U5a — Eastern, Nordic & Steppe",
    "U5b": "U5b — Western & Atlantic Europe",
    "U5b1": "U5b1 — Cheddar Man Line",
    "U5b1d1a": "U5b1d1a — Central European BA Roots",
    "U5b1d1a5": "U5b1d1a5 — Ireland-Enriched Subclade",
    "U5b2a": "U5b2a — Killuragh Cave Mesolithic",
    "U5b1c": "U5b1c — Poulnabrone Portal Tomb",
    "K": "K — Neolithic Farmers & Ötzi (K1f)",
    "K1a": "K1a — Largest K Branch in Ireland",
    "K2a9": "K2a9 — Ashleypark Neolithic Link",
    "J": "J — Near Eastern Neolithic Pioneers",
    "J1c": "J1c — Largest J Branch in Ireland",
    "J2": "J2 — Mediterranean & Atlantic Europe",
    "T": "T — Near East, Caucasus & Europe",
    "T1a": "T1a — Steppe & European Bronze Age",
    "T2b": "T2b — Major Irish & NW European Branch",
    "I": "I — Northern Europe & Steppe",
    "W": "W — Steppe, S. Asia & Primrose Grange",
    "W1": "W1 — Primrose Grange Irish Neolithic",
    "X": "X — Near East, Europe & Americas",
    "X2": "X2 — Primary European X Branch",
    "U4": "U4 — Mesolithic & Northern Europe",
    "U2e": "U2e — Steppe & European Hunter-Gatherers",
    "U3": "U3 — Near East & Eastern Europe",
}


def wilson_ci_pct(k, n, z=1.959964):
    if not n or n <= 0:
        return None, None
    p = k / n
    z2 = z * z
    denom = 1.0 + z2 / n
    center = (p + z2 / (2.0 * n)) / denom
    margin = (z * math.sqrt((p * (1.0 - p) + z2 / (4.0 * n)) / n)) / denom
    return round(max(0.0, center - margin) * 100.0, 4), round(min(1.0, center + margin) * 100.0, 4)


def discover_url(clade: str, tab: str = "story") -> str:
    return f"https://discover.familytreedna.com/mtdna/{urllib.parse.quote(clade, safe='')}/{tab}"


def build_ancestor_map(nodes):
    anc = {}
    for name in nodes:
        chain = []
        cur = name
        seen = set()
        while cur and cur not in seen:
            seen.add(cur)
            chain.append(cur)
            if cur == "L":
                break
            cur = (nodes.get(cur) or {}).get("parent")
        anc[name] = chain  # leaf-first
    return anc


def get_country_count(node, country_name: str) -> int:
    for c in (node.get("countries") or []):
        if c.get("name") == country_name:
            return int(c.get("count") or 0)
    for g in (node.get("geochart_countries") or []):
        if g.get("name") == country_name:
            return int(g.get("count") or 0)
    return 0


def classify_ie_bucket(hg: str, anc_map) -> tuple[str, str]:
    chain = set(anc_map.get(hg, [hg]))
    if "H" in chain:
        return "H", BUCKET_COLORS["H"]
    if "U5" in chain:
        return "U5", BUCKET_COLORS["U5"]
    if "K" in chain:
        return "K", BUCKET_COLORS["K"]
    if "J" in chain:
        return "J", BUCKET_COLORS["J"]
    if "T" in chain:
        return "T", BUCKET_COLORS["T"]
    if "HV0" in chain or "V" in chain:
        return "HV0/V", BUCKET_COLORS["HV0/V"]
    if "I" in chain or "W" in chain or "X" in chain:
        return "I/W/X", BUCKET_COLORS["I/W/X"]
    if "U" in chain:
        return "U (other)", BUCKET_COLORS["U (other)"]
    return "Other/Global", BUCKET_COLORS["Other/Global"]


def classify_ltt_group(hg: str, anc_map) -> str | None:
    chain = set(anc_map.get(hg, [hg]))
    if "H" in chain:
        return "H"
    if "U5" in chain:
        return "U5"
    if "K" in chain:
        return "K"
    if "J" in chain or "T" in chain:
        return "J & T"
    if "HV0" in chain or "V" in chain or "I" in chain or "W" in chain or "X" in chain:
        return "V / I / W / X"
    return None


def match_projects(clade: str, chain_set: set[str]) -> list[dict]:
    out = []
    for p in ROUTER_PROJECTS:
        matched_on = None
        for target in p["clades"]:
            if target == "L":
                matched_on = "Ireland regional"
                break
            if target in chain_set:
                matched_on = target
                break
        if matched_on:
            out.append({
                "name": p["name"],
                "url": p["url"],
                "scope": p["scope"],
                "summary": p["summary"],
                "matched_on": matched_on,
            })
    # Specific subclade/haplogroup projects first, Ireland regional always included right after top matches
    order = {"Subclade": 0, "Haplogroup": 1, "Regional": 2}
    out.sort(key=lambda x: order.get(x["scope"], 9))
    return out


def main():
    with open(DISC_PATH, "r", encoding="utf-8") as f:
        disc = json.load(f)

    nodes = dict(disc["nodes"])
    denominators = disc.get("country_denominators") or {}

    # Prune any disconnected nodes so d3.stratify is 100% connected back to L
    children_idx = collections.defaultdict(list)
    for cname, n in nodes.items():
        par = n.get("parent")
        if par and par in nodes:
            children_idx[par].append(cname)
    connected = {"L"}
    q = collections.deque(["L"])
    while q:
        cur = q.popleft()
        for ch in children_idx.get(cur, []):
            if ch not in connected:
                connected.add(ch)
                q.append(ch)
    orphans = [k for k in nodes if k not in connected]
    if orphans:
        print(f"Note: pruning {len(orphans)} disconnected nodes: {orphans[:10]}")
        for k in orphans:
            del nodes[k]

    anc_map = build_ancestor_map(nodes)
    ie_total = denominators.get("Ireland") or get_country_count(nodes["L"], "Ireland")
    ni_total = denominators.get("Northern Ireland") or get_country_count(nodes["L"], "Northern Ireland")
    global_total = nodes["L"]["testers_total"]
    global_known = nodes["L"]["testers_known_origin"]

    # Mutually exclusive top summary summing EXACTLY to ie_total
    h_ie = get_country_count(nodes["H"], "Ireland")
    u5_ie = get_country_count(nodes["U5"], "Ireland")
    k_ie = get_country_count(nodes["K"], "Ireland")
    j_ie = get_country_count(nodes["J"], "Ireland")
    t_ie = get_country_count(nodes["T"], "Ireland")
    hv0_ie = get_country_count(nodes["HV0"], "Ireland") if "HV0" in nodes else get_country_count(nodes["V"], "Ireland")
    i_ie = get_country_count(nodes["I"], "Ireland") if "I" in nodes else 0
    w_ie = get_country_count(nodes["W"], "Ireland") if "W" in nodes else 0
    x_ie = get_country_count(nodes["X"], "Ireland") if "X" in nodes else 0
    u_ie = get_country_count(nodes["U"], "Ireland") if "U" in nodes else 0
    u_other_ie = max(0, u_ie - u5_ie - k_ie)
    iwx_ie = i_ie + w_ie + x_ie
    named_sum = h_ie + u5_ie + k_ie + j_ie + t_ie + hv0_ie + iwx_ie + u_other_ie
    other_ie = max(0, ie_total - named_sum)

    def make_comp_item(clade_key, label, bucket, color, ie_cnt, node_ref=None):
        g_known = (node_ref.get("testers_known_origin") or 0) if node_ref else 0
        g_tot = (node_ref.get("testers_total") or 0) if node_ref else 0
        ie_pct = (ie_cnt / ie_total * 100.0) if ie_total else 0.0
        g_pct = (g_known / global_known * 100.0) if (global_known and node_ref) else None
        enrich = round(ie_pct / g_pct, 3) if (g_pct and g_pct > 0) else None
        tm = (node_ref.get("tmrca") or {}) if node_ref else {}
        fm = (node_ref.get("formed") or {}) if node_ref else {}
        return {
            "clade": clade_key,
            "label": label,
            "bucket": bucket,
            "color": color,
            "ie_count": int(ie_cnt),
            "ie_share_pct": round(ie_pct, 3),
            "est_living_ie": int(round((ie_pct / 100.0) * IE_POP_MILLIONS * 1_000_000)),
            "global_testers": int(g_tot),
            "global_share_pct": round(g_pct, 3) if g_pct is not None else None,
            "ie_enrichment": enrich,
            "tmrca_mean": tm.get("mean"),
            "formed_mean": fm.get("mean"),
            "discover_url": discover_url(clade_key) if node_ref else None,
        }

    # Combine I/W/X global counts carefully for enrichment display
    iwx_global_known = sum(get_country_count(nodes[c], "Ireland") * 0 + (nodes[c].get("testers_known_origin") or 0) for c in ("I", "W", "X") if c in nodes)
    top_summary = [
        make_comp_item("H", "H (Europe's Largest)", "H", BUCKET_COLORS["H"], h_ie, nodes["H"]),
        make_comp_item("U5", "U5 (Mesolithic HG)", "U5", BUCKET_COLORS["U5"], u5_ie, nodes["U5"]),
        make_comp_item("K", "K (Neolithic)", "K", BUCKET_COLORS["K"], k_ie, nodes["K"]),
        make_comp_item("J", "J (Neolithic)", "J", BUCKET_COLORS["J"], j_ie, nodes["J"]),
        make_comp_item("T", "T (Near East / Europe)", "T", BUCKET_COLORS["T"], t_ie, nodes["T"]),
        make_comp_item("HV0", "HV0 / V (Atlantic)", "HV0/V", BUCKET_COLORS["HV0/V"], hv0_ie, nodes.get("HV0")),
        {
            "clade": "I/W/X",
            "label": "I / W / X (Northern & Steppe)",
            "bucket": "I/W/X",
            "color": BUCKET_COLORS["I/W/X"],
            "ie_count": int(iwx_ie),
            "ie_share_pct": round(iwx_ie / ie_total * 100.0, 3),
            "est_living_ie": int(round((iwx_ie / ie_total) * IE_POP_MILLIONS * 1_000_000)),
            "global_testers": sum((nodes[c].get("testers_total") or 0) for c in ("I", "W", "X") if c in nodes),
            "global_share_pct": round(iwx_global_known / global_known * 100.0, 3) if global_known else None,
            "ie_enrichment": round((iwx_ie / ie_total) / (iwx_global_known / global_known), 3) if (global_known and iwx_global_known) else None,
            "tmrca_mean": None,
            "formed_mean": None,
            "discover_url": discover_url("I"),
        },
        {
            "clade": "U (other)",
            "label": "U (non-U5/K)",
            "bucket": "U (other)",
            "color": BUCKET_COLORS["U (other)"],
            "ie_count": int(u_other_ie),
            "ie_share_pct": round(u_other_ie / ie_total * 100.0, 3),
            "est_living_ie": int(round((u_other_ie / ie_total) * IE_POP_MILLIONS * 1_000_000)),
            "global_testers": 0,
            "global_share_pct": None,
            "ie_enrichment": None,
            "tmrca_mean": None,
            "formed_mean": None,
            "discover_url": discover_url("U"),
        },
        {
            "clade": "Other/Global",
            "label": "Other (L, M, D, A, B, C, N1, R0a…)",
            "bucket": "Other/Global",
            "color": BUCKET_COLORS["Other/Global"],
            "ie_count": int(other_ie),
            "ie_share_pct": round(other_ie / ie_total * 100.0, 3),
            "est_living_ie": int(round((other_ie / ie_total) * IE_POP_MILLIONS * 1_000_000)),
            "global_testers": 0,
            "global_share_pct": None,
            "ie_enrichment": None,
            "tmrca_mean": None,
            "formed_mean": None,
            "discover_url": discover_url("L"),
        },
    ]

    # H subclade breakdown (direct children of H + notable deeper Irish H branches)
    h_candidates = []
    for name, n in nodes.items():
        if name == "H":
            continue
        chain = anc_map.get(name, [])
        if "H" not in chain:
            continue
        ie_n = get_country_count(n, "Ireland")
        if ie_n < 15:
            continue
        # Prefer depth-1 (H1, H2, H3...) and top deeper Irish H branches
        par = n.get("parent")
        if par == "H" or ie_n >= 40:
            h_candidates.append((ie_n, name, n))
    h_candidates.sort(key=lambda x: (-x[0], x[1]))
    h_breakdown = [
        make_comp_item(nm, CLADE_LABELS.get(nm, nm), "H", BUCKET_COLORS["H"], cnt, nd)
        for cnt, nm, nd in h_candidates[:16]
    ]

    # Non-H notable lineages in Ireland
    non_h_targets = [
        "U5a", "U5b", "U5a1", "U5b1", "U5b2", "U5b1d1a5",
        "K1a", "K1b", "K1c", "K2a", "K2b",
        "J1c", "J1b", "J2a", "J2b",
        "T2b", "T1a", "T2e", "T2a",
        "V", "HV0", "I", "I1", "I2", "W", "W1", "X2", "U2e", "U3", "U4",
    ]
    non_h_breakdown = []
    seen_nh = set()
    for nm in non_h_targets:
        if nm in nodes and nm not in seen_nh:
            seen_nh.add(nm)
            cnt = get_country_count(nodes[nm], "Ireland")
            if cnt > 0:
                bk, col = classify_ie_bucket(nm, anc_map)
                non_h_breakdown.append(make_comp_item(nm, CLADE_LABELS.get(nm, nm), bk, col, cnt, nodes[nm]))
    non_h_breakdown.sort(key=lambda x: -x["ie_count"])

    # 12-Nation Heatmap
    hm_clades = [c for c in HEATMAP_CLADE_CANDIDATES if c in nodes][:20]
    hm_cells = []
    for cl in hm_clades:
        nd = nodes[cl]
        ie_cnt = get_country_count(nd, "Ireland")
        ie_prev = (ie_cnt / ie_total * 100.0) if ie_total else 0.0
        for ctry in HEATMAP_COUNTRIES:
            cnt = get_country_count(nd, ctry)
            den = denominators.get(ctry) or 0
            prev = (cnt / den * 100.0) if den else 0.0
            lo, hi = wilson_ci_pct(cnt, den) if den else (None, None)
            ratio = round(prev / ie_prev, 3) if (ie_prev > 0 and den) else None
            hm_cells.append({
                "clade": cl,
                "country": ctry,
                "count": cnt,
                "denominator": den,
                "prevalence_pct": round(prev, 4),
                "ci95_low": lo,
                "ci95_high": hi,
                "ratio_vs_ie": ratio,
            })

    # LTT Waves (-10000 to 1600 CE step 200)
    bins = list(range(-10000, 1800, 200))
    ltt_defs = [
        ("H", "H", BUCKET_COLORS["H"]),
        ("U5", "U5", BUCKET_COLORS["U5"]),
        ("K", "K", BUCKET_COLORS["K"]),
        ("J & T", "J & T", "#d97706"),
        ("V / I / W / X", "V / I / W / X", "#0891b2"),
    ]
    clade_pts = []
    for name, n in nodes.items():
        grp = classify_ltt_group(name, anc_map)
        if not grp:
            continue
        ie_n = get_country_count(n, "Ireland")
        if ie_n < 3:
            continue
        tm = n.get("tmrca") or {}
        mean = tm.get("mean")
        if mean is None or mean < bins[0] or mean > bins[-1]:
            continue
        o68 = tm.get("oldest68") if tm.get("oldest68") is not None else mean - 600
        y68 = tm.get("youngest68") if tm.get("youngest68") is not None else mean + 600
        sigma = max(220.0, (y68 - o68) / 2.0)
        clade_pts.append({"name": name, "grp": grp, "mean": mean, "sigma": sigma, "ie_n": ie_n})

    ltt_series = {}
    for key, label, color in ltt_defs:
        pts = [p for p in clade_pts if p["grp"] == key]
        raw = [0] * len(bins)
        light = [0.0] * len(bins)
        ci = [0.0] * len(bins)
        for p in pts:
            idx = int(round((p["mean"] - bins[0]) / 200.0))
            if 0 <= idx < len(bins):
                raw[idx] += 1
            lw = [math.exp(-0.5 * ((b - p["mean"]) / 280.0) ** 2) for b in bins]
            cw = [math.exp(-0.5 * ((b - p["mean"]) / p["sigma"]) ** 2) for b in bins]
            ls = sum(lw) or 1.0
            cs = sum(cw) or 1.0
            for i in range(len(bins)):
                light[i] += lw[i] / ls
                ci[i] += cw[i] / cs
        ltt_series[key] = {
            "label": label,
            "color": color,
            "clade_count": len(pts),
            "raw": raw,
            "light": [round(x, 3) for x in light],
            "ci": [round(x, 3) for x in ci],
        }

    # Starbursts & Bottlenecks among Irish-present clades
    starbursts = []
    bottlenecks = []
    for name, n in nodes.items():
        if name in ("L", 'L1"7', 'L2"7', "L2'3'4'6", "L3'4'6", "L3'4", "L3", "N", "N+8701", "R"):
            continue
        ie_n = get_country_count(n, "Ireland")
        if ie_n < 5:
            continue
        bk, _ = classify_ie_bucket(name, anc_map)
        tm_m = (n.get("tmrca") or {}).get("mean")
        fm_m = (n.get("formed") or {}).get("mean")
        ch_cnt = len(n.get("children") or [])
        if ch_cnt >= 4 and tm_m is not None:
            starbursts.append({
                "clade": name,
                "label": CLADE_LABELS.get(name, name),
                "group": bk,
                "children_count": ch_cnt,
                "ie_count": ie_n,
                "global_testers": int(n.get("testers_total") or 0),
                "tmrca_mean": tm_m,
                "discover_url": discover_url(name),
            })
        if tm_m is not None and fm_m is not None and (tm_m - fm_m) >= 600:
            bottlenecks.append({
                "clade": name,
                "label": CLADE_LABELS.get(name, name),
                "group": bk,
                "bottleneck_yrs": int(tm_m - fm_m),
                "formed_mean": fm_m,
                "tmrca_mean": tm_m,
                "ie_count": ie_n,
                "global_testers": int(n.get("testers_total") or 0),
                "discover_url": discover_url(name),
            })
    starbursts.sort(key=lambda x: (-x["children_count"], -x["ie_count"]))
    bottlenecks.sort(key=lambda x: (-x["bottleneck_yrs"], -x["ie_count"]))

    # Ancient DNA: North Atlantic & Atlantic-European countries
    anc_geo = []
    anc_pend = []
    ie_anc_cnt = 0
    female_cnt = 0
    male_cnt = 0

    for a in disc["ancient_samples_raw"]:
        raw_ctry = (a.get("country_name") or "").strip()
        ctry = COUNTRY_NORMALIZE.get(raw_ctry, raw_ctry)
        if ctry not in NORTH_ATLANTIC_COUNTRIES:
            continue
        code = a.get("code")
        hg = (a.get("haplogroup_mt") or "").strip()
        mrca_hg = (a.get("haplogroup_mrca") or "").strip()
        if not code or not hg:
            continue
        if hg in anc_map:
            chain = anc_map[hg]
        elif mrca_hg in anc_map:
            chain = [hg] + anc_map[mrca_hg]
        else:
            chain = [hg]

        bk, col = classify_ie_bucket(hg if hg in anc_map else mrca_hg, anc_map)
        sx = (a.get("sex") or "").strip().upper()
        if sx == "F":
            female_cnt += 1
        elif sx == "M":
            male_cnt += 1
        else:
            sx = ""
        if ctry in ("Ireland", "Northern Ireland"):
            ie_anc_cnt += 1

        studies = a.get("studies") or []
        pub = None
        if studies and isinstance(studies[0], dict):
            pub = studies[0].get("name") or studies[0].get("citation") or studies[0].get("title")
        elif studies and isinstance(studies[0], str):
            pub = studies[0]

        lat = a.get("latitude")
        lon = a.get("longitude")
        has_coords = isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and not (lat == 0 and lon == 0)

        rec = {
            "code": code,
            "name": a.get("name") or code,
            "haplogroup": hg,
            "mrca": mrca_hg or hg,
            "group": bk,
            "color": col,
            "year_mean": a.get("age_estimate_mean"),
            "year_upper": a.get("age_estimate_upper"),
            "year_lower": a.get("age_estimate_lower"),
            "country": ctry,
            "site": a.get("site") or "",
            "culture": a.get("culture") or "",
            "time_period": a.get("time_period") or "",
            "lat": round(float(lat), 5) if has_coords else None,
            "lon": round(float(lon), 5) if has_coords else None,
            "sex": sx,
            "haplogroup_y": a.get("haplogroup_y") or None,
            "studies": [st.get("name", "") if isinstance(st, dict) else str(st) for st in studies[:4]],
            "pub": pub,
            "uncertain_placement": bool(a.get("uncertain_placement")),
            "ancestors": list(reversed(chain)),  # root-first
            "discover_url": discover_url(hg if hg in nodes else (mrca_hg or "L"), "ancient"),
        }
        if has_coords:
            anc_geo.append(rec)
        else:
            anc_pend.append(rec)

    anc_geo.sort(key=lambda x: (x["year_mean"] if x["year_mean"] is not None else 99999, x["code"]))
    anc_pend.sort(key=lambda x: (x["year_mean"] if x["year_mean"] is not None else 99999, x["code"]))

    # Lookup index & variant stability aggregates
    lookup = []
    by_region = collections.Counter()
    by_rate = collections.Counter()
    total_own_vars = 0

    for name, n in sorted(nodes.items()):
        chain_lf = anc_map.get(name, [name])
        chain_rf = list(reversed(chain_lf))
        chain_set = set(chain_lf)
        bk, col = classify_ie_bucket(name, anc_map)
        ie_cnt = get_country_count(n, "Ireland")
        tm = n.get("tmrca") or {}
        fm = n.get("formed") or {}
        tm_m = tm.get("mean")
        fm_m = fm.get("mean")
        bneck = int(tm_m - fm_m) if (tm_m is not None and fm_m is not None and tm_m >= fm_m) else None

        # Countries: keep top 15 known + all 12 peer nations with Wilson CI
        c_by_name = {}
        for c in (n.get("countries") or []):
            nm = c.get("name")
            if nm and nm != "Unknown Origin":
                c_by_name[nm] = int(c.get("count") or 0)
        for g in (n.get("geochart_countries") or []):
            nm = g.get("name")
            if nm and nm != "Unknown Origin" and nm not in c_by_name:
                c_by_name[nm] = int(g.get("count") or 0)

        keep_ctries = set(HEATMAP_COUNTRIES)
        for nm, _ in sorted(c_by_name.items(), key=lambda x: -x[1])[:15]:
            keep_ctries.add(nm)
        known_tot = max(1, int(n.get("testers_known_origin") or 1))
        ctry_stats = []
        for nm in keep_ctries:
            cnt = c_by_name.get(nm, 0)
            if cnt <= 0 and nm not in HEATMAP_COUNTRIES:
                continue
            den = denominators.get(nm) or 0
            prev = round(cnt / den * 100.0, 4) if den else None
            lo, hi = wilson_ci_pct(cnt, den) if den else (None, None)
            ctry_stats.append({
                "country": nm,
                "count": cnt,
                "denominator": den if den else None,
                "prevalence_pct": prev,
                "ci95_low": lo,
                "ci95_high": hi,
                "share_of_known_pct": round(cnt / known_tot * 100.0, 2),
            })
        ctry_stats.sort(key=lambda x: (-(x["prevalence_pct"] or 0), -x["count"]))

        own_vars = n.get("own_variants") or []
        for v in own_vars:
            total_own_vars += 1
            by_region[v.get("region") or "Unknown"] += 1
            by_rate[v.get("rate_class") or "Unknown"] += 1

        lookup.append({
            "clade": name,
            "label": CLADE_LABELS.get(name, name),
            "group": bk,
            "color": col,
            "parent": n.get("parent"),
            "ancestors": chain_rf,
            "children_count": len(n.get("children") or []),
            "ie_count": ie_cnt,
            "ie_pct": round(ie_cnt / ie_total * 100.0, 3) if ie_total else 0.0,
            "global_testers": int(n.get("testers_total") or 0),
            "formed_mean": fm_m,
            "tmrca_mean": tm_m,
            "tmrca_oldest": tm.get("oldest68"),
            "tmrca_youngest": tm.get("youngest68"),
            "bottleneck_yrs": bneck,
            "own_variants": own_vars,
            "coding_count": int(n.get("coding_count") or 0),
            "hvr_count": int(n.get("hvr_count") or 0),
            "fast_count": int(n.get("fast_count") or 0),
            "slow_count": int(n.get("slow_count") or 0),
            "countries": ctry_stats[:20],
            "projects": match_projects(name, chain_set),
            "discover_url": discover_url(name),
        })

    out = {
        "meta": {
            "generated_at_utc": disc["fetched_at_utc"],
            "discover_tree_version": disc["tree_version"],
            "tree_name": disc["tree_name"],
            "ie_total_testers": int(ie_total),
            "ni_total_testers": int(ni_total),
            "global_total_testers": int(global_total),
            "global_known_origin_testers": int(global_known),
            "h_ie_testers": int(h_ie),
            "h_ie_pct": round(h_ie / ie_total * 100.0, 2),
            "non_h_ie_testers": int(ie_total - h_ie),
            "non_h_ie_pct": round((ie_total - h_ie) / ie_total * 100.0, 2),
            "u5_ie_testers": int(u5_ie),
            "u5_ie_pct": round(u5_ie / ie_total * 100.0, 2),
            "k_ie_testers": int(k_ie),
            "k_ie_pct": round(k_ie / ie_total * 100.0, 2),
            "jt_ie_testers": int(j_ie + t_ie),
            "jt_ie_pct": round((j_ie + t_ie) / ie_total * 100.0, 2),
            "clades_mapped": len(lookup),
            "ancient_ireland_count": ie_anc_cnt,
            "ancient_total_mapped": len(anc_geo) + len(anc_pend),
            "ancient_geocoded": len(anc_geo),
            "ancient_pending_count": len(anc_pend),
            "ancient_female_count": female_cnt,
            "ancient_male_count": male_cnt,
            "router_project_count": len(ROUTER_PROJECTS),
            "ie_population_millions": IE_POP_MILLIONS,
        },
        "composition": {
            "top_summary": top_summary,
            "h_breakdown": h_breakdown,
            "non_h_breakdown": non_h_breakdown,
        },
        "heatmap": {
            "countries": HEATMAP_COUNTRIES,
            "clades": hm_clades,
            "cells": hm_cells,
        },
        "ltt": {
            "centuries": bins,
            "series": ltt_series,
            "starbursts": starbursts[:25],
            "bottlenecks": bottlenecks[:25],
        },
        "ancient": {
            "geocoded": anc_geo,
            "pending_coords": anc_pend,
        },
        "variant_stats": {
            "total_own_variants": total_own_vars,
            "by_region": dict(by_region.most_common()),
            "by_rate": dict(by_rate.most_common()),
        },
        "router_projects": ROUTER_PROJECTS,
        "lookup": lookup,
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))

    print(
        f"BUILT {OUT_PATH} ({os.path.getsize(OUT_PATH):,} bytes)\n"
        f"  {out['meta']['tree_name']} | IE={ie_total:,} (NI={ni_total:,}) | clades={len(lookup)}\n"
        f"  H={h_ie:,} ({out['meta']['h_ie_pct']}%) | U5={u5_ie:,} ({out['meta']['u5_ie_pct']}%) | "
        f"K={k_ie:,} ({out['meta']['k_ie_pct']}%) | J+T={j_ie+t_ie:,} ({out['meta']['jt_ie_pct']}%)\n"
        f"  top_summary sum={sum(x['ie_count'] for x in top_summary):,} (matches IE={ie_total:,})\n"
        f"  Ancient North Atlantic: {len(anc_geo):,} geocoded + {len(anc_pend):,} pending "
        f"(IE={ie_anc_cnt}, ♀ {female_cnt}, ♂ {male_cnt})\n"
        f"  Heatmap: {len(HEATMAP_COUNTRIES)} x {len(hm_clades)} ({len(hm_cells)} cells)\n"
        f"  Defining variants: {total_own_vars:,} | Projects: {len(ROUTER_PROJECTS)}"
    )


if __name__ == "__main__":
    main()
