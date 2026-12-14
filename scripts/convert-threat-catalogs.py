#!/usr/bin/env python3
"""Builds data/threats/{d3fend,atlas,capec,cwe}.json from the publishers' files (a build-time tool; needs PyYAML for ATLAS).

  python3 -I scripts/convert-threat-catalogs.py \\
      --d3fend d3fend.csv --d3fend-map d3fend-full-mappings.csv \\
      --atlas ATLAS-2026.11.yaml --capec capec_latest.xml --cwe cwec_latest.xml.zip --engage engage/Data/json --out data/threats

Sources and licenses (see NOTICE):
  MITRE D3FEND 1.6.0: https://d3fend.mitre.org/ontologies/d3fend/1.6.0/d3fend.csv and d3fend-full-mappings.csv,
    under the D3FEND terms of use, https://d3fend.mitre.org/tou/ (royalty-free license; reproduce MITRE's copyright and the license).
  MITRE ATLAS 2026.11: https://github.com/mitre-atlas/atlas-data dist/v6/ATLAS-2026.11.yaml, Apache License 2.0.
  MITRE CAPEC 3.9: https://capec.mitre.org/data/xml/capec_latest.xml, under the CAPEC terms of use.
  MITRE CWE 5.0: https://cwe.mitre.org/data/xml/cwec_latest.xml.zip, under the CWE terms of use.
  MITRE Engage 1.0: the Data/json folder of https://github.com/mitre/engage (commit 5ae09f6, 2024-04-01), Apache License 2.0.

Kept for each catalog: identifiers, names, a short description (first paragraph, links reduced to their text, cut at a
sentence near 600 characters), the structure (tactics, parents) and the cross-references between catalogs and to ATT&CK:
D3FEND countermeasures per ATT&CK Enterprise technique, ATLAS techniques' ATT&CK counterparts and ATLAS mitigations, CAPEC's ATT&CK
mappings and related CWEs. Case studies, examples, detection text and references are not bundled. The converter stops
when a file is not what it expects.
"""
import argparse, csv, hashlib, io, json, os, re, sys, zipfile
import xml.etree.ElementTree as ET

def stop(msg):
    print(f"Stopped: {msg}", file=sys.stderr)
    sys.exit(1)

def must(cond, msg):
    if not cond:
        stop(msg)

def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()

def summary(text, limit=600):
    s = re.sub(r"(?i)(<br\s*/?>\s*){2,}", "\n\n", str(text or "").strip())
    s = re.split(r"\n\s*\n", s)[0]
    s = re.sub(r"\(Citation:[^)]*\)", "", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+([.,;:])", r"\1", s)
    if len(s) > limit:
        cut = s.rfind(". ", 0, limit)
        s = s[: cut + 1] if cut > 150 else s[:limit].rstrip() + "…"
    return s

def text_of(el):
    """All text inside an XML element, paragraphs kept apart."""
    if el is None:
        return ""
    parts = []
    for node in el.iter():
        if node.text and node.text.strip():
            parts.append(node.text.strip())
        if node.tail and node.tail.strip():
            parts.append(node.tail.strip())
    return "\n\n".join(parts) if len(el) else (el.text or "").strip()

def write(out, name, data):
    path = os.path.join(out, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"{path}: {os.path.getsize(path)} bytes")

# ---------- D3FEND ----------

def d3fend(csv_path, map_path):
    rows = list(csv.DictReader(open(csv_path, encoding="utf-8")))
    must(rows and "D3FEND Tactic" in rows[0], "d3fend.csv has the D3FEND columns")
    tactics, techniques, by_label = [], [], {}
    parent_at = {}
    for r in rows:
        tid = r["ID"].strip()
        must(re.match(r"^D3-[A-Z0-9]+$", tid), f"D3FEND id {tid}")
        tactic = r["D3FEND Tactic"].strip()
        if tactic not in tactics:
            tactics.append(tactic)
        name, level = None, 0
        for i, col in enumerate(["D3FEND Technique", "D3FEND Technique Level 0", "D3FEND Technique Level 1"]):
            if r.get(col, "").strip():
                name, level = r[col].strip(), i
        must(name, f"{tid} has a name")
        parent_at[level] = tid
        parent = parent_at.get(level - 1) if level > 0 else None
        techniques.append({"id": tid, "name": name, "tactic": tactic, "parent": parent, "summary": summary(r.get("Definition", ""))})
        by_label[name] = tid
    must(len(techniques) > 200, f"D3FEND has its techniques (found {len(techniques)})")
    counter = {}
    unknown = set()
    for r in csv.DictReader(open(map_path, encoding="utf-8")):
        off = r["off_tech_id"].strip()
        if not re.match(r"^T1\d{3}(\.\d{3})?$", off):  # Enterprise ids; ICS (T08xx) and others are left out
            continue
        for label in (r["def_tech_label"].strip(), r["query_def_tech_label"].strip()):
            d = by_label.get(label)
            if d:
                counter.setdefault(off, set()).add(d)
            elif label:
                unknown.add(label)
    must(len(counter) > 300, f"the mappings name ATT&CK techniques (found {len(counter)})")
    if unknown:
        print(f"D3FEND labels in the mappings without an id in d3fend.csv, left out: {', '.join(sorted(unknown)[:20])}")
    order = {t["id"]: i for i, t in enumerate(techniques)}
    return {
        "format": "rmf-tracker-d3fend/1", "version": "1.6.0",
        "notice": "MITRE D3FEND™, © 2025 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.",
        "sources": [{"name": "MITRE D3FEND 1.6.0 techniques", "url": "https://d3fend.mitre.org/resources/ontology/", "file": "d3fend.csv", "sha256": sha(csv_path)},
                    {"name": "MITRE D3FEND 1.6.0 inferred ATT&CK mappings", "url": "https://d3fend.mitre.org/resources/ontology/", "file": "d3fend-full-mappings.csv", "sha256": sha(map_path)}],
        "tactics": tactics, "techniques": techniques,
        "countersAttack": {k: sorted(v, key=lambda x: order[x]) for k, v in sorted(counter.items())},
    }

# ---------- ATLAS ----------

def atlas(path):
    try:
        import yaml
    except ImportError:
        stop("PyYAML is needed to read ATLAS (pip install pyyaml)")
    d = yaml.safe_load(open(path, encoding="utf-8"))
    must(str(d.get("format-version", "")).startswith("6."), "ATLAS YAML format 6")
    version = str(d["collection"]["version"])
    rel = d["relationships"]
    seq = sorted(rel["ATLAS-matrix"]["sequences"], key=lambda x: x["position"])
    tactics = []
    for s in seq:
        t = d["tactics"][s["target"]]
        tactics.append({"id": t["id"], "name": t["name"], "summary": summary(t["description"])})
    tactic_ids = {t["id"] for t in tactics}
    techniques = []
    for tid, t in d["techniques"].items():
        r = rel.get(tid, {})
        tac = [x["target"] for x in r.get("achieves", []) if x["target"] in tactic_ids]
        parent = next((x["target"] for x in r.get("specializes", [])), None)
        att = (t.get("attack-reference") or {}).get("id")
        techniques.append({"id": tid, "name": t["name"], "tactics": tac, "parent": parent, "maturity": t.get("maturity", ""), "attack": att, "summary": summary(t["description"])})
    must(len(techniques) > 150, f"ATLAS has its techniques (found {len(techniques)})")
    ids = {t["id"] for t in techniques}
    mitigations = []
    for mid, m in d["mitigations"].items():
        targets = sorted({x["target"] for x in rel.get(mid, {}).get("mitigates", []) if x["target"] in ids})
        mitigations.append({"id": mid, "name": m["name"], "categories": m.get("categories", []), "summary": summary(m["description"]), "mitigates": targets})
    techniques.sort(key=lambda t: t["id"])
    mitigations.sort(key=lambda m: m["id"])
    return {
        "format": "rmf-tracker-atlas/1", "version": version,
        "notice": "MITRE ATLAS™ data, Copyright 2021-2026 MITRE, licensed under the Apache License, Version 2.0. MITRE ATLAS is a trademark of The MITRE Corporation.",
        "sources": [{"name": f"MITRE ATLAS {version}", "url": "https://github.com/mitre-atlas/atlas-data", "file": os.path.basename(path), "sha256": sha(path)}],
        "tactics": tactics, "techniques": techniques, "mitigations": mitigations,
    }

# ---------- CAPEC ----------

def capec(path):
    root = ET.parse(path).getroot()
    ns = {"c": root.tag.split("}")[0][1:]}
    must(root.attrib.get("Name") == "CAPEC", "the CAPEC XML file")
    version = root.attrib["Version"]
    patterns = []
    for a in root.findall(".//c:Attack_Patterns/c:Attack_Pattern", ns):
        if a.attrib.get("Status") in ("Deprecated", "Obsolete"):
            continue
        attack = []
        for m in a.findall("c:Taxonomy_Mappings/c:Taxonomy_Mapping", ns):
            if m.attrib.get("Taxonomy_Name") == "ATTACK":
                e = (m.findtext("c:Entry_ID", "", ns) or "").strip()
                if re.match(r"^\d{4}(\.\d{3})?$", e):
                    attack.append("T" + e)
        cwes = [f"CWE-{w.attrib['CWE_ID']}" for w in a.findall("c:Related_Weaknesses/c:Related_Weakness", ns)]
        parents = [r.attrib["CAPEC_ID"] for r in a.findall("c:Related_Attack_Patterns/c:Related_Attack_Pattern", ns) if r.attrib.get("Nature") == "ChildOf"]
        patterns.append({
            "id": f"CAPEC-{a.attrib['ID']}", "name": a.attrib["Name"], "abstraction": a.attrib.get("Abstraction", ""),
            "likelihood": (a.findtext("c:Likelihood_Of_Attack", "", ns) or "").strip(), "severity": (a.findtext("c:Typical_Severity", "", ns) or "").strip(),
            "parents": [f"CAPEC-{p}" for p in parents], "attack": sorted(set(attack)), "cwe": sorted(set(cwes), key=lambda x: int(x[4:])),
            "summary": summary(text_of(a.find("c:Description", ns))),
        })
    must(len(patterns) > 400, f"CAPEC has its attack patterns (found {len(patterns)})")
    patterns.sort(key=lambda p: int(p["id"][6:]))
    return {
        "format": "rmf-tracker-capec/1", "version": version,
        "notice": "CAPEC™, Copyright © 2007–2026, The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.",
        "sources": [{"name": f"MITRE CAPEC {version}", "url": "https://capec.mitre.org/data/downloads.html", "file": os.path.basename(path), "sha256": sha(path)}],
        "patterns": patterns,
    }

# ---------- CWE ----------

def cwe(path):
    z = zipfile.ZipFile(path)
    names = [n for n in z.namelist() if n.endswith(".xml")]
    must(len(names) == 1, "the CWE zip holds one XML file")
    root = ET.parse(z.open(names[0])).getroot()
    ns = {"w": root.tag.split("}")[0][1:]}
    must(root.attrib.get("Name") == "CWE", "the CWE XML file")
    version = root.attrib["Version"]
    weaknesses = []
    for w in root.findall(".//w:Weaknesses/w:Weakness", ns):
        if w.attrib.get("Status") in ("Deprecated", "Obsolete"):
            continue
        parents = [f"CWE-{r.attrib['CWE_ID']}" for r in w.findall("w:Related_Weaknesses/w:Related_Weakness", ns) if r.attrib.get("Nature") == "ChildOf" and r.attrib.get("Ordinal", "Primary") == "Primary"]
        weaknesses.append({"id": f"CWE-{w.attrib['ID']}", "name": w.attrib["Name"], "abstraction": w.attrib.get("Abstraction", ""),
                           "parents": sorted(set(parents)), "summary": summary(text_of(w.find("w:Description", ns)))})
    must(len(weaknesses) > 800, f"CWE has its weaknesses (found {len(weaknesses)})")
    weaknesses.sort(key=lambda x: int(x["id"][4:]))
    return {
        "format": "rmf-tracker-cwe/1", "version": version,
        "notice": "CWE™, Copyright © 2006–2026, The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.",
        "sources": [{"name": f"MITRE CWE {version}", "url": "https://cwe.mitre.org/data/downloads.html", "file": os.path.basename(path), "sha256": sha(path)}],
        "weaknesses": weaknesses,
    }


# ---------- Engage ----------

def engage(folder, commit):
    j = lambda n: json.load(open(os.path.join(folder, n), encoding="utf-8"))
    goals, approaches, details = j("goal_details.json"), j("approach_details.json"), j("activity_details.json")
    must(isinstance(details, dict) and "EAC0001" in details, "Engage activity_details.json")
    def files():
        return [{"name": f"MITRE Engage 1.0 {n}", "url": "https://github.com/mitre/engage", "file": n, "sha256": sha(os.path.join(folder, n))}
                for n in ("goal_details.json", "approach_details.json", "activity_details.json", "attack_mapping.json")]
    out_goals = [{"id": k, "name": v["name"], "kind": "Strategic" if k.startswith("S") else "Engagement", "summary": summary(v["description"]), "approaches": v["approaches"]} for k, v in goals.items()]
    out_appr = []
    for k, v in approaches.items():
        acts = v.get("activities") or [a for a, d in details.items() if k in d.get("approaches", [])]
        out_appr.append({"id": k, "name": v["name"], "kind": "Strategic" if k.startswith("S") else "Engagement", "summary": summary(v["description"]), "activities": acts})
    acts, vulns, by_attack = [], {}, {}
    for k, v in details.items():
        must(re.match(r"^[ES]AC\d{4}$", k), f"Engage activity id {k}")
        techs = sorted({t["id"] for t in v.get("attack_techniques", []) if re.match(r"^T\d{4}(\.\d{3})?$", t["id"])})
        for x in v.get("vulnerabilities", []):
            vulns[x["id"]] = summary(x["eav"])
        acts.append({"id": k, "name": v["name"], "kind": v["type"], "approaches": v["approaches"], "summary": summary(v["description"]),
                     "detail": summary(v["long_description"], 900), "vulnerabilities": [x["id"] for x in v.get("vulnerabilities", [])], "attack": techs})
    for r in j("attack_mapping.json"):
        t, eac, eav = r["attack_id"], r["eac_id"], r["eav_id"]
        must(eac in details and eav in vulns, f"Engage mapping {t} {eac} {eav}")
        pair = {"activity": eac, "vulnerability": eav}
        if re.match(r"^T\d{4}(\.\d{3})?$", t) and pair not in by_attack.setdefault(t, []):
            by_attack[t].append(pair)
    for t in by_attack.values():
        t.sort(key=lambda x: (x["activity"], x["vulnerability"]))
    must(len(acts) >= 30, f"Engage has its activities (found {len(acts)})")
    return {
        "format": "rmf-tracker-engage/1", "version": "1.0",
        "notice": "MITRE Engage™, (c) 2021 The MITRE Corporation. Approved for Public Release; Distribution Unlimited. Public Release Case Number PR_21-01759-28. Licensed under the Apache License, Version 2.0.",
        "sources": files(), "commit": commit,
        "goals": out_goals, "approaches": out_appr, "activities": acts, "vulnerabilities": dict(sorted(vulns.items())), "byAttack": dict(sorted(by_attack.items())),
    }

def main():
    p = argparse.ArgumentParser()
    for a in ("d3fend", "d3fend-map", "atlas", "capec", "cwe", "engage", "out"):
        p.add_argument(f"--{a}", required=True)
    p.add_argument("--engage-commit", default="5ae09f6")
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    d3 = d3fend(a.d3fend, a.d3fend_map)
    at = atlas(a.atlas)
    ca = capec(a.capec)
    cw = cwe(a.cwe)
    en = engage(a.engage, a.engage_commit)
    known = {w["id"] for w in cw["weaknesses"]}
    missing = sorted({c for p in ca["patterns"] for c in p["cwe"] if c not in known}, key=lambda x: int(x[4:]))
    if missing:
        print(f"CAPEC names CWEs that are deprecated or not weaknesses in CWE {cw['version']}, kept as plain ids: {', '.join(missing[:30])}{' …' if len(missing) > 30 else ''}")
    write(a.out, "d3fend.json", d3)
    write(a.out, "atlas.json", at)
    write(a.out, "capec.json", ca)
    write(a.out, "cwe.json", cw)
    write(a.out, "engage.json", en)
    print(f"D3FEND {len(d3['techniques'])} techniques, {len(d3['countersAttack'])} ATT&CK techniques countered; ATLAS {len(at['techniques'])} techniques, {len(at['mitigations'])} mitigations; CAPEC {len(ca['patterns'])} patterns; CWE {len(cw['weaknesses'])} weaknesses; Engage {len(en['activities'])} activities, {len(en['byAttack'])} ATT&CK techniques.")

if __name__ == "__main__":
    main()
