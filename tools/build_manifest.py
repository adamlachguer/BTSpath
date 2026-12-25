"""
BTSPath — resource manifest builder.

Scans resources/<SUBJECT>/<SEMESTER>/ and writes data/manifest.json.
It only looks at folder names, file names, extensions and sizes:
it never opens or reads the content of your course files.

Run it again every time you add, move or remove a file:

    python tools/build_manifest.py
"""

import hashlib
import json
import os
import re
import unicodedata
from datetime import date
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESOURCES = os.path.join(ROOT, "resources")
PDF_COPIES = os.path.join(ROOT, "pdf")  # made by tools/make_pdfs.ps1, one <id>.pdf per PowerPoint course
OUTPUT = os.path.join(ROOT, "data", "manifest.json")

# "name" and "full" are only what students see (English). Never change the keys: saved progress uses them.
SUBJECTS = {
    "NETWORK": {"name": "Networking", "full": "Computer networks, Cisco"},
    "LINUX": {"name": "Linux", "full": "Linux administration"},
    "SEP": {"name": "Windows (SEP)", "full": "Proprietary operating systems"},
    "DATABASES": {"name": "Databases", "full": "MCD, MLD, SQL and Access"},
}

ALLOWED_EXT = {".pdf", ".pptx", ".ppt", ".docx", ".doc", ".xlsx", ".zip", ".txt"}

# Manual label fixes for file names that are not clear enough on their own.
# Key = path relative to resources/ (with forward slashes).
LABEL_OVERRIDES = {
    # these files have no title in their name: titles come from the first page of each course
    "NETWORK/S1/Chapitre 1.pdf": "Chapitre 1 · Mise en réseau aujourd'hui",
    "NETWORK/S1/chapitre 2.pdf": "Chapitre 2 · Configuration des paramètres de base de commutateur et de périphérique final",
    "NETWORK/S1/Chapitre 3.pdf": "Chapitre 3 · Protocoles et Modèles",
    "NETWORK/S1/chapitre 4.pdf": "Chapitre 4 · Couche physique",
    "NETWORK/S1/Chapitre 5.pdf": "Chapitre 5 · Couche liaison de données",
    "NETWORK/S1/chapitre 6.pdf": "Chapitre 6 · Commutation Ethernet",
    "NETWORK/S1/CHapitre 7.pdf": "Chapitre 7 · Couche réseau",  # its first page says "Chapitre 6"
    "LINUX/S3/archivage2.pdf": "Archivage",
    "LINUX/S3/chapitre sauvegardevd.pdf": "Sauvegarde",
    "NETWORK/S2/Ch2_Routage_Staique_CDP.pdf": "Chapitre 2 · Routage statique et CDP",
    # typo "contôles" in the file names (never rename the files), and (1)/(2) are two different chapters
    "NETWORK/S4/S35_Ch4_Listes de contôles d'accès (1).pptx": "Chapitre 4 · Listes de contrôle d'accès (1)",
    "NETWORK/S4/S35_Ch5_Listes de contôles d'accès (2).pptx": "Chapitre 5 · Listes de contrôle d'accès (2)",
    # Databases: the files have no chapter number. They are shown in the order of these lines.
    "DATABASES/Cours/INTRODUCTION AUX SYSTEMES D’INFORMATION.pdf": "Introduction aux systèmes d'information",
    "DATABASES/Cours/Dictionnaire-des-donnees.pdf": "Dictionnaire des données",
    "DATABASES/Cours/Analyse informatique_Merise_bts_sri.pdf": "Merise : MCD et schéma relationnel",
    "DATABASES/Cours/Cours_Algebre_relationnelle_BTS_SRI.pdf": "Algèbre relationnelle",
    "DATABASES/Cours/Aide memoire algebre relationnelle BTS SRI.pdf": "Algèbre relationnelle : aide-mémoire",
    "DATABASES/Cours/SQL.pdf": "SQL",
    "DATABASES/Cours/Cours complet SGBDR SRI.pdf": "Cours complet SGBDR",
    "DATABASES/Cours/Access_2016_cours.pdf": "Access 2016",
}

# Words that appear in some file names but are not part of the chapter title.
NOISE = re.compile(r"\(\d+\)|\bcontrole\b", re.IGNORECASE)


def nfc(text):
    return unicodedata.normalize("NFC", text)


def tidy(text):
    """Turn a raw file-name fragment into a readable title."""
    text = NOISE.sub(" ", text)
    text = text.replace("_", " ").replace("+", " ")
    text = re.sub(r"\s+", " ", text).strip(" -.")
    return text[:1].upper() + text[1:] if text else text


def parse_chapter(subject, semester, stem):
    """Return (number, title) following the BTSPath labelling rules.

    NETWORK     : number + name when both exist, otherwise whichever exists
    LINUX S1-S2 : number + name
    LINUX S3    : name only
    SEP         : number only
    """
    stem = re.sub(r"^S\d{2}_", "", stem)  # NETWORK/S3-S4 prefixes "S33_", "S34_"…

    if subject == "SEP":
        m = re.search(r"chap\.?\s*(\d+)", stem, re.IGNORECASE)
        return (int(m.group(1)) if m else None), None

    # "CHP9_x", "Ch11_x", "Chap 7 x", "Chap. 2 - x", "Chap1-x", "Chapitre 3"
    m = re.match(r"^(?:chapitre|chap|chp|ch)\.?\s*(\d+)\s*[-_ ]*(.*)$", stem, re.IGNORECASE)
    number, title = (int(m.group(1)), tidy(m.group(2))) if m else (None, tidy(stem))
    if not m:
        title = re.sub(r"^chapitre\s+", "", title, flags=re.IGNORECASE)
        title = tidy(title)

    if subject == "LINUX" and semester == "S3":
        return None, title or None
    return number, title or None


def make_label(number, title):
    if number is not None and title:
        return f"Chapitre {number} · {title}"
    if number is not None:
        return f"Chapitre {number}"
    return title


def slug(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def build():
    resources, unclassified, seen_hashes = [], [], {}

    for subject in SUBJECTS:
        subject_dir = os.path.join(RESOURCES, subject)
        if not os.path.isdir(subject_dir):
            continue
        for semester in sorted(os.listdir(subject_dir)):
            sem_dir = os.path.join(subject_dir, semester)
            if not os.path.isdir(sem_dir):
                continue
            for filename in sorted(os.listdir(sem_dir)):
                full = os.path.join(sem_dir, filename)
                stem, ext = os.path.splitext(filename)
                rel = f"{subject}/{semester}/{filename}"
                if not os.path.isfile(full) or ext.lower() not in ALLOWED_EXT:
                    continue

                number, title = parse_chapter(subject, semester, nfc(stem))
                label = LABEL_OVERRIDES.get(nfc(rel)) or make_label(number, title)
                if not label:
                    unclassified.append(rel)
                    continue

                digest = sha256(full)  # fingerprint only, used to spot duplicates
                entry = {
                    "id": f"{subject.lower()}-{slug(semester)}-{slug(stem)}",
                    "subject": subject,
                    "semester": semester,
                    "chapterNumber": number,
                    "label": label,
                    "filename": nfc(filename),
                    "type": ext.lower().lstrip("."),
                    "sizeBytes": os.path.getsize(full),
                    "path": "resources/" + quote(rel),
                }
                pdf_copy = os.path.join(PDF_COPIES, entry["id"] + ".pdf")
                if entry["type"] in ("ppt", "pptx") and os.path.isfile(pdf_copy):
                    entry["pdf"] = {"path": f"pdf/{entry['id']}.pdf", "sizeBytes": os.path.getsize(pdf_copy)}
                if digest in seen_hashes:
                    entry["duplicateOf"] = seen_hashes[digest]
                else:
                    seen_hashes[digest] = entry["id"]
                resources.append(entry)

    # Files that are not inside a known SUBJECT/SEMESTER folder.
    todo_dir = os.path.join(RESOURCES, "To-Organize")
    if os.path.isdir(todo_dir):
        for dirpath, _, files in os.walk(todo_dir):
            for f in files:
                unclassified.append(os.path.relpath(os.path.join(dirpath, f), RESOURCES).replace("\\", "/"))

    databases = [label for path, label in LABEL_OVERRIDES.items() if path.startswith("DATABASES/")]

    def sort_key(r):
        # numbered chapters first (in order), then name-only chapters A→Z
        n = r["chapterNumber"]
        place = databases.index(r["label"]) if r["label"] in databases else 0
        return (r["subject"], r["semester"], n is None, n or 0, place, r["label"].lower())

    resources.sort(key=sort_key)

    manifest = {
        "generated": date.today().isoformat(),
        "subjects": [
            {"id": key, **info,
             "semesters": sorted({r["semester"] for r in resources if r["subject"] == key})}
            for key, info in SUBJECTS.items()
        ],
        "resources": resources,
        "unclassified": [nfc(u) for u in unclassified],
    }

    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    with open(OUTPUT, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"Wrote {os.path.relpath(OUTPUT, ROOT)}: {len(resources)} resources")
    for s in SUBJECTS:
        print(f"  {s:8} {sum(r['subject'] == s for r in resources)}")
    for r in resources:
        if "duplicateOf" in r:
            print(f"  duplicate: {r['path']} == {r['duplicateOf']}")
    if unclassified:
        print("Not classified (check these by hand):")
        for u in unclassified:
            print("  " + u)


if __name__ == "__main__":
    build()
