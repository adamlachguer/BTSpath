"""
BTSPath — national exam list builder.

Scans resources/<LINUX|NETWORK|SEP>-EXAM NATIONAL/{Enonces,Corriges}/ and resources/MATH-EXAM/, and writes data/exams.json.
It only looks at file names and sizes: it never opens the PDFs.

File names must look like:  Linux_2024_Enonce.pdf   Linux_2024_Corrige.pdf
Math: the name starts with the year (2024  DSI-SRI-MCW.pdf). There are no solutions.

Run it again every time you add an exam:

    python tools/build_exams.py
"""

import json
import os
import re
from datetime import date
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESOURCES = os.path.join(ROOT, "resources")
OUTPUT = os.path.join(ROOT, "data", "exams.json")

SUBJECTS = ["NETWORK", "LINUX", "SEP", "MATH"]
KINDS = ["enonce", "corrige"]  # enonce = the exam, corrige = the solution


def folders(subject):
    """[(kind, folder inside resources/, pattern of the file names)]. The year is the group of the pattern."""
    if subject == "MATH":
        return [("enonce", "MATH-EXAM", r"(\d{4})\b.*\.pdf")]
    return [(kind, f"{subject}-EXAM NATIONAL/{name}", rf"\w+_(\d{{4}})_{kind}\.pdf")
            for kind, name in (("enonce", "Enonces"), ("corrige", "Corriges"))]


def scan(subject):
    """Return {year: {"enonce": file or None, "corrige": file or None}} for one subject."""
    years = {}
    for kind, rel_dir, pattern in folders(subject):
        full_dir = os.path.join(RESOURCES, *rel_dir.split("/"))
        if not os.path.isdir(full_dir):
            continue
        for filename in sorted(os.listdir(full_dir)):
            m = re.fullmatch(pattern, filename, re.IGNORECASE)
            if not m:
                print(f"  ignored (name not understood): {rel_dir}/{filename}")
                continue
            year = int(m.group(1))
            years.setdefault(year, {"enonce": None, "corrige": None})[kind] = {
                "path": "resources/" + quote(f"{rel_dir}/{filename}"),  # spaces become %20
                "sizeBytes": os.path.getsize(os.path.join(full_dir, filename)),
            }
    return years


def build():
    exams = []
    for subject in SUBJECTS:
        years = scan(subject)
        for year in sorted(years):
            exams.append({"id": f"{subject.lower()}-{year}", "subject": subject, "year": year, **years[year]})
        files = sum(bool(y["enonce"]) + bool(y["corrige"]) for y in years.values())
        print(f"  {subject:8} {len(years)} years, {files} files")
        for year, y in sorted(years.items()):
            for kind in KINDS:
                if not y[kind]:
                    print(f"           missing: {year} {kind}")

    with open(OUTPUT, "w", encoding="utf-8") as f:
        json.dump({"generated": date.today().isoformat(), "exams": exams}, f, ensure_ascii=False, indent=2)
    print(f"Wrote {os.path.relpath(OUTPUT, ROOT)}: {len(exams)} exams")


if __name__ == "__main__":
    build()
