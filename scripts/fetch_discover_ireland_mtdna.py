#!/usr/bin/env python3
"""
Polite, Ireland-focused Mitotree fetcher for FTDNA Discover:
  https://discover.familytreedna.com/resources/mtdna/<CLADE>.json

Design:
- Reuses all 325+ cached JSONs seeded from mtdna-world-atlas at zero network cost.
- Expands deeper into Ireland's top maternal clades (H, H1–H7, HV0, V, U5, U5a/b, U2e, U3, U4,
  K, K1/K2, J, J1/J2, T, T1/T2, I, W, X2, plus complete U5b1d1a5 chain and Irish ancient burial clades).
- Expansion policy: expand children of clades with Ireland count >= 40 (or >= 15 for U5b1d*),
  prioritizing highest-Ireland-count parents first, capped at MAX_NEW_NETWORK_FETCHES = 140.
- Automatically closes parent chains back to root L so d3.stratify has 100% connected topology.
- Polite 1.1s pacing between network requests with 30/60/90s backoff on 429; aborts after 4 consec 429s.
- Harvests all unique non-archaic ancient genomes across EVERY cached file into
  raw_cache/discover_ireland_mtdna_summary.json.
"""
import hashlib
import heapq
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.join(ROOT_DIR, "raw_cache", "discover")
OUT_PATH = os.path.join(ROOT_DIR, "raw_cache", "discover_ireland_mtdna_summary.json")
os.makedirs(CACHE_DIR, exist_ok=True)

CTX = ssl.create_default_context()
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Ireland-MTDNA-Atlas/1.0"}
DELAY_SEC = 1.1
MAX_NEW_NETWORK_FETCHES = 140

SEED_TARGETS = [
    # Core backbone + major global clades already cached
    "L", "L0", "L1\"7", "L1", "L2\"7", "L2'3'4'6", "L2", "L3'4'6", "L3'4", "L3",
    "M", "N", "N+8701", "N1'5", "N1", "N1a", "N1a1'2'4'5'6", "N1a1", "N2",
    "R", "R0", "R2'JT", "HV", "HV0", "V", "V1", "V2", "V3", "V7",
    "H", "H1", "H1a", "H1b", "H1c", "H1e", "H1n",
    "H2", "H2a", "H2a1", "H2a2", "H2a2a", "H2a2a1",
    "H3", "H3a", "H3b", "H3c", "H4", "H4a", "H4a1", "H4a1a", "H4a1a1",
    "H5", "H5a", "H6", "H6a", "H7", "H8", "H10", "H11", "H13", "H14", "H15", "H16", "H17", "H20", "H24", "H24a18", "H27",
    "U", "U1", "U1a", "U2'3'4'7'8'9", "U2", "U2e", "U3", "U3a", "U3b",
    "U4'9", "U4", "U4a", "U4b", "U4c",
    "U5", "U5a'b", "U5a", "U5a1", "U5a1a", "U5a1b", "U5a2",
    "U5b", "U5b1", "U5b1b", "U5b1c", "U5b1c1", "U5b1c1a", "U5b1c1a2",
    "U5b1d", "U5b1d1", "U5b1d1a'f", "U5b1d1a", "U5b1d1a2", "U5b1d1a3", "U5b1d1a4", "U5b1d1a5",
    "U5b2", "U5b2a", "U5b2b", "U5b2c", "U5b2c4",
    "U6", "U7", "U8", "U8b'c", "U8b",
    "K", "K1", "K1a", "K1a1", "K1a4", "K1b", "K1c", "K1f", "K2", "K2a", "K2a9", "K2b",
    "JT", "J", "J1", "J1b", "J1c", "J1c1", "J1c2", "J1c3", "J2", "J2a", "J2b",
    "T", "T1", "T1a", "T2", "T2+11812", "T2a", "T2b^", "T2b", "T2c", "T2e",
    "I", "I1", "I2", "I3", "I4", "I5",
    "W", "W1", "W3", "W5", "W6",
    "X", "X2", "X2a", "X2b", "X2c",
    "D", "A", "B", "C", "F", "G", "Z",
]

EXPAND_ROOTS = {
    "H", "H1", "H2", "H3", "H4", "H5", "H6", "H7", "HV0", "V",
    "U5", "U5a", "U5a1", "U5a2", "U5b", "U5b1", "U5b1d", "U5b2",
    "U2e", "U3", "U4",
    "K", "K1a", "K1b", "K1c", "K2a", "K2b",
    "J", "J1b", "J1c", "J2a", "J2b",
    "T", "T1a", "T2a", "T2b", "T2c", "T2e",
    "I", "W", "X2",
}


def safe_filename(clade: str) -> str:
    s = clade.replace("/", "_sl_").replace('"', "_dq_").replace("'", "_sq_")
    s = s.replace("*", "_st_").replace("?", "_qm_").replace("+", "_pl_").replace("^", "_ct_")
    s = re.sub(r"[^A-Za-z0-9_.-]", "_", s)
    return s or hashlib.sha1(clade.encode("utf-8")).hexdigest()[:12]


def is_archaic_outgroup(sample: dict) -> bool:
    root_mt = (sample.get("root_mt") or "").strip().upper()
    name = (sample.get("name") or "").lower()
    hg = (sample.get("haplogroup_mt") or "").lower()
    if root_mt in ("AA", "AB"):
        return True
    for tok in ("neanderthal", "denisova", "vindija", "altai", "chagyrskaya"):
        if tok in name or tok in hg:
            return True
    return False


def ireland_count(d: dict) -> int:
    for c in (d.get("countries") or []):
        if c.get("name") == "Ireland":
            return int(c.get("count") or 0)
    for g in (d.get("geochart_countries") or []):
        if g.get("name") == "Ireland":
            return int(g.get("count") or 0)
    return 0


def fetch_clade(clade: str, consec_429: list[int], network_budget_left: list[int]):
    cpath = os.path.join(CACHE_DIR, f"{safe_filename(clade)}.json")
    if os.path.exists(cpath) and os.path.getsize(cpath) > 20:
        with open(cpath, "r", encoding="utf-8") as f:
            return clade, json.load(f), True

    if network_budget_left[0] <= 0:
        return clade, None, False

    url = f"https://discover.familytreedna.com/resources/mtdna/{urllib.parse.quote(clade, safe='')}.json"
    backoffs = [30, 60, 90]
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=15, context=CTX) as r:
                raw = r.read().decode("utf-8")
            data = json.loads(raw)
            with open(cpath, "w", encoding="utf-8") as f:
                f.write(raw)
            consec_429[0] = 0
            network_budget_left[0] -= 1
            time.sleep(DELAY_SEC)
            return clade, data, False
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                network_budget_left[0] -= 1
                return clade, None, False
            if e.code == 429:
                consec_429[0] += 1
                wait_s = backoffs[min(attempt, len(backoffs) - 1)]
                print(f"  [429 on {clade} (#{consec_429[0]})] backing off {wait_s}s...", flush=True)
                if consec_429[0] >= 4:
                    raise RuntimeError(f"Aborting: {consec_429[0]} consecutive 429s at {clade}")
                time.sleep(wait_s)
            else:
                time.sleep(3 * (attempt + 1))
        except Exception as e:
            print(f"  [err on {clade}: {e}] retry {attempt + 1}...", flush=True)
            time.sleep(3 * (attempt + 1))
    return clade, None, False


def record_ancient(ancient_map: dict, samples: list):
    for a in samples:
        code = a.get("code")
        if not code or is_archaic_outgroup(a):
            continue
        prev = ancient_map.get(code)
        if prev is None or (len(a.get("haplogroup_mt") or "") > len(prev.get("haplogroup_mt") or "")):
            ancient_map[code] = {
                "code": code,
                "name": a.get("name") or code,
                "haplogroup_mt": a.get("haplogroup_mt"),
                "haplogroup_mrca": a.get("haplogroup_mrca"),
                "root_mt": a.get("root_mt"),
                "haplogroup_y": a.get("haplogroup_y"),
                "sex": a.get("sex"),
                "latitude": a.get("latitude"),
                "longitude": a.get("longitude"),
                "site": a.get("site") or a.get("geography"),
                "country_name": a.get("country_name"),
                "age_estimate_mean": a.get("age_estimate_mean"),
                "age_estimate_upper": a.get("age_estimate_upper"),
                "age_estimate_lower": a.get("age_estimate_lower"),
                "culture": a.get("culture"),
                "time_period": a.get("time_period"),
                "studies": a.get("studies") or [],
                "uncertain_placement": bool(a.get("uncertain_placement")),
            }


def is_irish_branch(name: str) -> bool:
    return any(name == r or name.startswith(r) for r in ("H", "HV0", "V", "U5", "U2e", "U3", "U4", "K", "J", "T", "I", "W", "X2"))


def main():
    t0 = time.time()
    seen = set()
    heap: list[tuple[int, int, str]] = []
    seq = 0

    def enqueue(clade: str, priority: int):
        nonlocal seq
        if clade and clade not in seen:
            seen.add(clade)
            seq += 1
            heapq.heappush(heap, (-priority, seq, clade))

    # Seeds get high priority so they load first (mostly cached)
    for c in SEED_TARGETS:
        enqueue(c, 100000)

    # Also load every already-cached file whose name matches an Irish-relevant branch?
    # Better: process seeds first, then expand highest-IE-count parents.
    clades = {}
    missing = []
    cached_cnt = 0
    fetched_cnt = 0
    consec_429 = [0]
    budget = [MAX_NEW_NETWORK_FETCHES]

    # Step A: Process seeds and close parent chains
    while heap:
        _, _, clade = heapq.heappop(heap)
        cpath = os.path.join(CACHE_DIR, f"{safe_filename(clade)}.json")
        is_cached = os.path.exists(cpath) and os.path.getsize(cpath) > 20
        if not is_cached and budget[0] <= 0:
            continue
        clade_name, data, was_cached = fetch_clade(clade, consec_429, budget)
        if was_cached:
            cached_cnt += 1
        elif data is not None or budget[0] >= 0:
            fetched_cnt += 1
        if data is None:
            missing.append(clade_name)
            continue
        clades[clade_name] = data

        # Parent-chain closure back to L (highest priority)
        parent = (data.get("haplogroup") or {}).get("parent_name")
        if parent and parent not in seen:
            enqueue(parent, 200000)

        # Priority expansion of children for Ireland-rich branches
        ie_n = ireland_count(data)
        children = (data.get("descendants") or {}).get("children") or []
        should_expand = (
            clade_name in EXPAND_ROOTS
            or (ie_n >= 40 and is_irish_branch(clade_name))
            or (ie_n >= 15 and clade_name.startswith("U5b1d"))
        )
        if should_expand and len(children) <= 60:
            # Prefer children already cached or parents with highest IE count
            for ch in children:
                if ch not in seen:
                    ch_cached = os.path.exists(os.path.join(CACHE_DIR, f"{safe_filename(ch)}.json"))
                    if ch_cached:
                        enqueue(ch, 50000 + ie_n)
                    elif budget[0] > 0:
                        enqueue(ch, ie_n)

        if not was_cached and (fetched_cnt % 20 == 0):
            print(
                f"  progress: {len(clades)} loaded ({fetched_cnt} net, {cached_cnt} cached), "
                f"budget left={budget[0]}, queue={len(heap)} ({time.time() - t0:.1f}s)",
                flush=True,
            )

    root_data = clades["L"]
    tree_ver = root_data.get("tree") or {}
    version_str = f"{tree_ver.get('version_major')}.{tree_ver.get('version_minor')}.{tree_ver.get('version_micro')}"
    tree_name = tree_ver.get("name") or f"Mitotree {version_str}"

    denominators = {}
    for c in (root_data.get("countries") or []):
        nm, tot = c.get("name"), c.get("total")
        if nm and nm != "Unknown Origin" and tot:
            denominators[nm] = int(tot)
    for g in (root_data.get("geochart_countries") or []):
        nm, tot = g.get("name"), g.get("total")
        if nm and nm != "Unknown Origin" and tot and nm not in denominators:
            denominators[nm] = int(tot)

    # Ensure every single cached JSON contributes to ancient_map
    ancient_map = {}
    for fn in sorted(os.listdir(CACHE_DIR)):
        if not fn.endswith(".json"):
            continue
        try:
            with open(os.path.join(CACHE_DIR, fn), "r", encoding="utf-8") as f:
                cd = json.load(f)
            record_ancient(ancient_map, cd.get("ancient") or [])
        except Exception:
            pass

    # Also verify parent chain closure if any parent missed due to budget
    for name in list(clades.keys()):
        cur = (clades[name].get("haplogroup") or {}).get("parent_name")
        while cur and cur not in clades:
            cpath = os.path.join(CACHE_DIR, f"{safe_filename(cur)}.json")
            if os.path.exists(cpath) and os.path.getsize(cpath) > 20:
                with open(cpath, "r", encoding="utf-8") as f:
                    pd = json.load(f)
                clades[cur] = pd
                cur = (pd.get("haplogroup") or {}).get("parent_name")
            else:
                break

    nodes = {}
    for name, d in clades.items():
        hg = d.get("haplogroup") or {}
        tm = d.get("time") or {}
        countries = d.get("countries") or []
        geo = d.get("geochart_countries") or []
        tot_t = sum(c.get("count", 0) for c in countries)
        known_t = sum(c.get("count", 0) for c in countries if c.get("name") != "Unknown Origin")

        all_vars = d.get("variants") or []
        own_vars = []
        coding_cnt = hvr_cnt = fast_cnt = slow_cnt = 0
        for v in all_vars:
            reg = (v.get("region") or "").strip()
            rc = (v.get("rate_class") or "").strip()
            if reg.lower() == "coding":
                coding_cnt += 1
            elif reg.lower().startswith("hvr"):
                hvr_cnt += 1
            if rc.lower() == "fast":
                fast_cnt += 1
            elif rc.lower() == "slow":
                slow_cnt += 1
            if v.get("haplogroup") == name:
                own_vars.append({
                    "name": v.get("name"),
                    "region": reg or "Unknown",
                    "rate_class": rc or "Unknown",
                    "position": v.get("position"),
                    "weight": v.get("weight"),
                })

        children = (d.get("descendants") or {}).get("children") or []
        nodes[name] = {
            "name": name,
            "parent": hg.get("parent_name"),
            "root": hg.get("root") or "",
            "color": hg.get("color") or "",
            "formed": tm.get("formed"),
            "tmrca": tm.get("tmrca"),
            "children": children,
            "expanded": any(ch in clades for ch in children),
            "testers_total": tot_t,
            "testers_known_origin": known_t,
            "countries": [
                {"name": c.get("name"), "code": c.get("code"), "count": c.get("count", 0), "total": c.get("total")}
                for c in countries
            ],
            "geochart_countries": [
                {"name": g.get("name"), "count": g.get("count", 0), "total": g.get("total"), "frequency": g.get("frequency")}
                for g in geo
            ],
            "variants_count": len(all_vars),
            "own_variants": own_vars[:10],
            "coding_count": coding_cnt,
            "hvr_count": hvr_cnt,
            "fast_count": fast_cnt,
            "slow_count": slow_cnt,
        }
        record_ancient(ancient_map, d.get("ancient") or [])

    summary = {
        "fetched_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "tree_version": version_str,
        "tree_name": tree_name,
        "clade_count": len(nodes),
        "expanded_count": sum(1 for n in nodes.values() if n["expanded"]),
        "missing_count": len(missing),
        "missing_sample": missing[:30],
        "country_denominators": denominators,
        "nodes": nodes,
        "ancient_samples_raw": list(ancient_map.values()),
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(summary, f, separators=(",", ":"))

    print(
        f"\nDONE in {time.time() - t0:.1f}s!\n"
        f"  Tree: {tree_name} (v{version_str})\n"
        f"  Connected clades: {len(nodes)} ({summary['expanded_count']} with children loaded, {len(missing)} 404/skipped)\n"
        f"  Network fetched: {fetched_cnt}, cached: {cached_cnt}, budget remaining: {budget[0]}\n"
        f"  Unique ancient samples (incl. cache): {len(ancient_map)}\n"
        f"  Output: {OUT_PATH} ({os.path.getsize(OUT_PATH):,} bytes)",
        flush=True,
    )


if __name__ == "__main__":
    main()
