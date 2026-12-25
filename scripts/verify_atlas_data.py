#!/usr/bin/env python3
"""Automated integrity & EU GDPR zero-PII verification gate for public/data/ireland-mtdna-atlas.json."""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ATLAS_PATH = os.path.join(ROOT, "public", "data", "ireland-mtdna-atlas.json")


def clade_slug(clade: str) -> str:
    return (
        clade.replace('"', "_to_")
        .replace("'", "_")
        .replace("+", "_p")
        .replace("^", "_c")
        .replace("*", "_s")
        .replace("/", "_")
    )


def main():
    with open(ATLAS_PATH, "r", encoding="utf-8") as f:
        raw = f.read()
    d = json.loads(raw)
    meta = d["meta"]

    assert "Mitotree" in meta.get("tree_name", ""), f"Bad tree_name: {meta.get('tree_name')}"
    assert meta["ie_total_testers"] >= 9000, f"Unexpectedly low IE testers: {meta['ie_total_testers']}"
    assert meta["h_ie_pct"] > 35, f"Expected H > 35%, got {meta['h_ie_pct']}"
    assert meta["u5_ie_pct"] > 7, f"Expected U5 > 7%, got {meta['u5_ie_pct']}"
    assert meta["k_ie_pct"] > 7, f"Expected K > 7%, got {meta['k_ie_pct']}"
    assert meta["jt_ie_pct"] > 14, f"Expected J+T > 14%, got {meta['jt_ie_pct']}"

    # Mutually exclusive composition partition must sum cleanly to ie_total_testers
    top_sum = sum(x["ie_count"] for x in d["composition"]["top_summary"])
    assert top_sum == meta["ie_total_testers"], f"top_summary sum {top_sum} != {meta['ie_total_testers']}"

    # Verify full-population 1.0x carriers formula (Ireland H ~43% of 5.3M -> ~2.28M)
    h_row = next(x for x in d["composition"]["top_summary"] if x["clade"] == "H")
    assert 1_800_000 < h_row["est_living_ie"] < 2_900_000, f"Bad living IE H estimate: {h_row['est_living_ie']}"

    # Slug collision gate
    slugs = [clade_slug(c["clade"]) for c in d["lookup"]]
    assert len(slugs) == len(set(slugs)), "Slug collision detected among Mitotree clades!"
    assert len(d["lookup"]) == meta["clades_mapped"]

    # Ancient DNA checks
    all_anc = d["ancient"]["geocoded"] + d["ancient"]["pending_coords"]
    codes = [a["code"] for a in all_anc]
    assert len(codes) == len(set(codes)), "Duplicate ancient sample codes!"
    assert meta["ancient_ireland_count"] >= 12, f"Expected >=12 Ireland ancient samples, got {meta['ancient_ireland_count']}"
    assert len(d["ancient"]["geocoded"]) >= 300, f"Too few geocoded North Atlantic burials: {len(d['ancient']['geocoded'])}"
    assert meta["ancient_female_count"] > 50, f"Too few ancient females: {meta['ancient_female_count']}"
    assert meta["ancient_male_count"] > 50, f"Too few ancient males: {meta['ancient_male_count']}"

    # Heatmap completeness
    hm = d["heatmap"]
    assert len(hm["cells"]) == len(hm["countries"]) * len(hm["clades"]), "Incomplete heatmap matrix!"
    assert len(hm["countries"]) == 12

    # EU GDPR Zero-PII gate
    assert '"surname"' not in raw, "GDPR VIOLATION: surname key!"
    assert '"kit"' not in raw, "GDPR VIOLATION: kit key!"
    emails = re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", raw)
    assert not emails, f"PRIVACY VIOLATION: emails found: {emails[:5]}"
    for forbidden in ["genealogy.db", "gmail.com"]:
        assert forbidden.lower() not in raw.lower(), f"PRIVACY VIOLATION: forbidden token '{forbidden}'"

    # Verify verified router projects
    assert len(d["router_projects"]) >= 12
    for p in d["router_projects"]:
        assert p["url"].startswith("https://www.familytreedna.com/groups/"), f"Bad project URL: {p['url']}"

    print(
        f"PASS: All Ireland mtDNA integrity & EU GDPR zero-PII checks passed!\n"
        f"  {meta['tree_name']}: {meta['ie_total_testers']:,} IE testers (NI {meta['ni_total_testers']:,}), {meta['clades_mapped']} clades\n"
        f"  Composition sum verified: {top_sum:,} == {meta['ie_total_testers']:,}\n"
        f"  H={meta['h_ie_pct']}% | U5={meta['u5_ie_pct']}% | K={meta['k_ie_pct']}% | J+T={meta['jt_ie_pct']}%\n"
        f"  Ancient North Atlantic: {meta['ancient_geocoded']:,} geocoded + {meta['ancient_pending_count']:,} pending "
        f"(Ireland={meta['ancient_ireland_count']}, ♀ {meta['ancient_female_count']:,} / ♂ {meta['ancient_male_count']:,})\n"
        f"  Heatmap: {len(hm['countries'])} x {len(hm['clades'])} | Projects: {len(d['router_projects'])}"
    )


if __name__ == "__main__":
    main()
