"""
BTSPath — database of the "Database workshop" (page #/databases).

Reads the private file extracted/db/base_bts.sql (MySQL, 90 invented students) and writes, for SQLite:
  data/db/base_bts.sql    the 4 tables and their data
  data/db/td_exemple.sql  the small example of the TD (4 students): it replaces the students and the registrations
The site checks each SQL answer on both, because the 90 students have only "validée" registrations.

Then it checks data/db/workshop.json: every answer runs, and gives the results written in the owner's files.

    python tools/build_db.py
"""

import json
import os
import re
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "extracted", "db", "base_bts.sql")
OUT = os.path.join(ROOT, "data", "db")

# "Données de travail" of TD_BTS_Inscriptions, page 1 (no phone and no email in the TD)
TD = """-- Exemple du TD "Gestion des inscriptions BTS" : 4 étudiants, 5 inscriptions
DELETE FROM inscription;
DELETE FROM etudiant;
INSERT INTO etudiant (numEtudiant, nom, prenom, dateNaissance, adresse) VALUES
  (1, 'Alaoui', 'Youssef', '2007-03-14', 'Rabat'),
  (2, 'Bennani', 'Salma', '2006-11-02', 'Salé'),
  (3, 'El Idrissi', 'Omar', '2007-05-21', 'Témara'),
  (4, 'Tazi', 'Imane', '2006-09-08', 'Kénitra');
INSERT INTO inscription (numEtudiant, codeFiliere, codeAnnee, dateInscription, niveau, statut, fraisInscription) VALUES
  (1, 'SRI', 'A2526', '2025-07-10', '1ère année', 'validée', 500),
  (1, 'SRI', 'A2627', '2026-07-08', '2ème année', 'validée', 500),
  (2, 'CG', 'A2627', '2026-07-12', '1ère année', 'validée', 500),
  (3, 'ELT', 'A2627', '2026-07-15', '1ère année', 'en attente', 500),
  (4, 'SRI', 'A2627', '2026-07-20', '1ère année', 'refusée', 500);
"""

# Results written in requetes_td_tp.sql: question -> number of rows, or the exact rows
EXPECTED = {
    "q13": 90, "q14": 30, "q15": 90, "q16": 90,
    "q17": [("CG", 30), ("ELT", 30), ("SRI", 30)],
    "q18": [(45000,)], "q19": 0,
    "q20": [("CG", 30), ("ELT", 30), ("SRI", 30)],
    "q21": [("CG", 0), ("ELT", 0), ("SRI", 0)],
    # number of tuples written in Cours_Algebre_relationnelle
    "a1": 15, "a2": 14, "a3": 3, "a4": 8, "a5": 4, "a6": [("A2526",)], "a7": 3, "a8": 5, "a9": 6, "a10": 6,
}


def to_sqlite(sql):
    sql = re.sub(r"CREATE DATABASE.*?;\n|USE \w+;\n|DROP TABLE.*?;\n", "", sql)
    sql = re.sub(r"^-- Import this file.*\n", "-- Adapté à SQLite par tools/build_db.py. Les étudiants sont inventés.\n", sql, flags=re.M)
    # MySQL compares text without looking at capital letters: NOCASE does the same in SQLite
    sql = re.sub(r"VARCHAR\(\d+\)", r"\g<0> COLLATE NOCASE", sql)
    # questions 10 and 11 of the TD
    sql = sql.replace("  PRIMARY KEY (numEtudiant, codeFiliere, codeAnnee),", """  CONSTRAINT chk_statut CHECK (statut IN ('en attente', 'validée', 'refusée')),
  CONSTRAINT chk_niveau CHECK (niveau IN ('1ère année', '2ème année')),
  PRIMARY KEY (numEtudiant, codeFiliere, codeAnnee),""")
    return "PRAGMA foreign_keys = ON;\n" + re.sub(r"\n{3,}", "\n\n", sql)


def check(base):
    with open(os.path.join(OUT, "workshop.json"), encoding="utf-8") as f:
        steps = json.load(f)
    db = sqlite3.connect(":memory:")
    db.executescript(base)
    bad = 0
    for step, tasks in steps.items():
        ids = [t["id"] for t in tasks]
        assert len(ids) == len(set(ids)), step
        for t in tasks:
            if t["type"] == "pick":
                assert set(t["answer"]) < set(t["options"]), t["id"]
            elif t["type"] == "match":
                assert all(r["answer"] in (r.get("options") or t["options"]) for r in t["rows"]), t["id"]
            else:
                if t["type"] == "algebra":
                    assert 0 <= t["answer"] < len(t["choices"]) == len(set(t["choices"])), t["id"]
                rows = db.execute(t["sql"]).fetchall()
                want = EXPECTED.get(t["id"])
                ok = want is None or (len(rows) == want if isinstance(want, int) else sorted(rows) == want)
                bad += not ok
                print(f"  {t['id']:4} {len(rows):3} rows {'' if want is None else 'OK' if ok else 'DIFFERENT FROM THE COURSE'}")
        print(f"  {step}: {len(tasks)} tasks")
    print("Totals in STEPS (assets/js/workshop.js) must be:", {k: len(v) for k, v in steps.items()})
    if bad:
        sys.exit(f"{bad} results are different from the course")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    with open(SOURCE, encoding="utf-8") as f:
        base = to_sqlite(f.read())
    for name, text in (("base_bts.sql", base), ("td_exemple.sql", TD)):
        with open(os.path.join(OUT, name), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    check(base)
