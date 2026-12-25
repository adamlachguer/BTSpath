"""
BTSPath — "What comes up?" builder.

Reads the text of the national exams and their solutions (2016-2025), looks for the keywords of each topic,
and writes data/topics.json (page #/topics).

    python tools/build_topics.py

It also prints a report: topic, year, and the sentence where the topic was found. The same report is saved in
extracted/topics-report.txt (private folder). Lines marked CHECK have only one mention in the whole exam:
read them first, because the word may be there without a real question about it.

A keyword search is simple: it finds words, it does not understand the question. If the report shows a mistake,
change the keywords in TOPICS below and run the script again.

Needs: pip install pypdf
"""

import json
import logging
import os
import re
import sys
import unicodedata
from bisect import bisect_right
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from urllib.parse import unquote

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_manifest import ROOT  # noqa: E402
from extract_text import clean, pdf_pages  # noqa: E402

FIRST, LAST = 2016, 2025
OUTPUT = os.path.join(ROOT, "data", "topics.json")
CACHE = os.path.join(ROOT, "extracted", "exams")
REPORT = os.path.join(ROOT, "extracted", "topics-report.txt")

# (id, French name shown on the page, keywords, chapters of the library on this topic)
# - Keywords are regular expressions, written in small letters and WITHOUT accents (the text is changed the same way).
# - Chapters: ids from data/manifest.json. The page shows their quizzes and terminals. [] = no chapter on this topic.
TOPICS = {
    "NETWORK": [
        ("adressage", "Plan d'adressage (VLSM)", r"\bvlsm\b|plan d'adressage",
         ["network-s1-vlsm", "network-s1-adressage-ipv4", "network-s2-ch6-vlsm-et-cidr"]),
        ("modeles", "Modèles OSI et TCP/IP, ports", r"modele (osi|tcp)|pile tcp/ip|couches? du modele(?! hierarchique)|couches? (application|transport|reseau|liaison|acces ?-?reseau)\b|unite de donnees",
         ["network-s1-chapitre-3", "network-s1-couche-transport", "network-s1-couche-application"]),
        ("trame", "Trame Ethernet et ARP", r"trame ethernet|capture de trame|deux trames|\bfcs\b|(?<!inverse[- ])\barp\b(?! inverse)",
         ["network-s1-chapitre-5", "network-s1-chapitre-6"]),
        ("supports", "Supports physiques (cuivre, fibre)", r"fibre optique|support physique|paires? torsadee",
         ["network-s1-chapitre-4"]),
        ("wifi", "Réseau sans fil (Wi-Fi)", r"sans fils?\b|\bssid\b|\bwi-?fi\b",
         ["network-s3-s33-ch7-concepts-et-configuration-de-base-d-un-reseau-sans-fil"]),
        ("vlan", "VLAN", r"\bvlans?\b",
         ["network-s3-s33-ch3-reseaux-locaux-virtuels-vlan"]),
        ("gestion", "Gestion du commutateur (VLAN de gestion, passerelle)",
         r"interface de gestion|vlan de gestion|ip default-gateway",
         ["network-s3-s33-ch2-concepts-et-configuration-de-base-de-la-commutation"]),
        ("vtp", "Protocole VTP", r"\bvtp\b", ["network-s3-s33-ch4-protocole-vtp"]),
        ("stp", "Protocole STP (pont racine)", r"spanning|\bp?r?stp\b|pont racine|arbre recouvrant", ["network-s3-s33-ch5-protocole-stp"]),
        ("inter-vlan", "Routage inter-VLAN", r"inter-? ?vlan|encapsulation dot1q|router-on",
         ["network-s3-s33-ch6-routage-inter-vlan"]),
        ("securite-ports", "Sécurité des ports", r"port-security|port security|securite des ports",
         ["network-s3-s33-ch2-concepts-et-configuration-de-base-de-la-commutation"]),
        ("statique", "Routage statique", r"routage statique|routes? statique|\bip route\b|route par defaut",
         ["network-s2-ch2-routage-staique-cdp"]),
        ("resume", "Résumé de routes", r"(?<!desactivation du )resumes? (des|de) routes?|calculer les resumes|route resumee",
         ["network-s2-ch6-vlsm-et-cidr"]),
        ("rip", "Protocole RIP", r"\bripv?[12]?\b",
         ["network-s2-ch5-protocole-rip-version-1", "network-s2-ch7-protocole-rip-version2"]),
        ("ospf", "Protocole OSPF", r"\bospf\b", ["network-s2-ch11-protocole-ospf", "network-s2-ch10-protocoles-de-routage-a-etat-de-liens"]),
        ("eigrp", "Protocole EIGRP", r"\beigrp\b", ["network-s1-ch9-le-protocole-eigrp"]),
        ("ppp", "Liaisons PPP et HDLC", r"\bppp\b|\bc?hdlc\b|\bchap\b", ["network-s4-s34-ch2-protocole-ppp"]),
        ("frame-relay", "Frame Relay", r"frame[- ]?relay|\bdlci\b", ["network-s4-s34-ch3-frame-relay"]),
        ("nat", "NAT et PAT", r"\bnat\b|\bpat\b|translation d'adresse", ["network-s4-s34-ch7-services-d-adressage-ip"]),
        ("acl", "Listes de contrôle d'accès (ACL)", r"\bacls?\b|access-list|listes? de controle d'acces",
         ["network-s4-s35-ch4-listes-de-contoles-d-acces-1", "network-s4-s35-ch5-listes-de-contoles-d-acces-2"]),
        ("snmp", "Supervision (SNMP)", r"\bsnmp\b|\bmib\b", []),
    ],
    "LINUX": [
        ("noyau", "Noyau et modules",
         r"\blsmod|\bmodprobe?\b|\binsmod|\brmmod|make menuconfig|compil\w* (le |du |d'un )?(nouveau )?noyau|\buname\b",
         ["linux-s3-chap1-noyau-1", "linux-s1-s2-chp17-mise-a-jour-du-noyau-linux"]),
        ("demarrage", "Démarrage et niveaux d'exécution", r"inittab|\brunlevel|niveaux? d'execution|update-rc\.d|\binit [0-6]\b",
         ["linux-s3-chap-2-demarrage-du-systeme-controle", "linux-s1-s2-chp16-demarrage-linux"]),
        ("raid", "RAID", r"\braid[- ]?\d?\b|\bmdadm\b", ["linux-s3-chap-7-raid"]),
        ("lvm", "LVM", r"\blvm2?\b|\b(pv|vg|lv)create\b|groupe de volumes?|volumes? logiques?", ["linux-s3-chap-8-lvm"]),
        ("fs", "Systèmes de fichiers et montage", r"\bmkfs|\bmke2fs|/etc/fstab|systemes? de fichiers? (ext|xfs)|\ben ext[234]",
         ["linux-s3-chap-4-systemes-de-fichier-linux-controle-1"]),
        ("cron", "Tâches planifiées (cron)", r"\bcron|crontab", ["linux-s3-planification-des-taches-avec-cron", "linux-s1-s2-chp15-planification-des-taches-avec-cron"]),
        ("sauvegarde", "Sauvegarde et archivage", r"\bsauvegard|\brsync\b|\btar\b",
         ["linux-s3-chapitre-sauvegardevd", "linux-s3-archivage2", "linux-s1-s2-chp13-archiver-et-compresser"]),
        ("script", "Script bash", r"script bash|#! ?/bin/(ba)?sh|scripts? \S*\.sh|\S+\.sh\b", ["linux-s3-scripts-en-linux"]),
        ("reseau", "Configuration des interfaces réseau", r"/etc/network/interfaces|\bifconfig\b|\bip addr|iface eth", ["linux-s1-s2-chp18-configurer-les-cartes-reseaux"]),
        ("dhcp", "Serveur DHCP", r"\bdhcp", []),
        ("dns", "Serveur DNS (bind9)", r"\bbind9?\b|serveurs? dns|named\.conf|fichiers? de zone", []),
        ("nfs", "Partage NFS", r"\bnfs\b|/etc/exports", ["linux-s3-chap-9-quotas"]),
        ("samba", "Partage Samba", r"\bsamba\b|\bsmb", ["linux-s3-chap-9-quotas"]),
        ("apache", "Serveur web Apache", r"\bapache2?\b|virtualhost", []),
        ("mail", "Messagerie (Postfix)", r"\bpostfix\b", []),
        ("annuaire", "Annuaires LDAP et NIS", r"\bldap|\bslapd\b|\bnis\b|\bldif\b", []),
        ("ssh", "Accès distant SSH", r"\bsshd?\b|\bscp\b|sshd_config|ssh-keygen", []),
        ("iptables", "Pare-feu et NAT (iptables)", r"\biptables?\b", []),
        ("proxy", "Proxy Squid", r"\bsquid", []),
    ],
    "SEP": [
        ("dhcp", "DHCP", r"\bdhcp", ["sep-s3-s43-chap2", "sep-s3-s43-chap3"]),
        ("dns", "DNS", r"\bdns\b", ["sep-s3-s43-chap5", "sep-s3-s43-chap6"]),
        ("wins", "WINS et NetBIOS", r"\bwins\b|\bnetbios\b", ["sep-s3-s43-chap7", "sep-s3-s43-chap4"]),
        ("routage", "Routage sous Windows Server",
         r"\broute (print|add)|table de routage|routage logiciel|serveur de routage|protocole de routage|solution de routage|itineraires? statique",
         ["sep-s3-s43-chap1"]),
        ("vpn", "VPN et accès distant", r"\bvpn\b|\bl2tp\b|\bpptp\b|\bsstp\b|acces distant", ["sep-s3-s43-chap9", "sep-s3-s43-chap10"]),
        ("ipsec", "IPSec", r"\bipsec\b", ["sep-s3-s43-chap8"]),
        ("ad", "Active Directory : forêt et domaines", r"\bforets?\b|\barborescence(?! des (unites|ou))|niveau fonctionnel|\bdcpromo\b",
         ["sep-s4-s44-chap1", "sep-s4-s44-chap2"]),
        ("sites", "Sites et réplication AD", # not the word "replication" alone: WINS servers also use replication
         r"liens? de sites?|tete de pont|\bkcc\b|conflits? de replication|replication (ad|active|inter-?sites?|intra-?sites?)\b"
         r"|replication.{0,60}(controleurs? de domaine|\bdcs?\b)|(controleurs? de domaine|\bdcs?\b).{0,60}\breplication",
         ["sep-s4-s44-chap7", "sep-s4-s44-chap8"]),
        ("approbation", "Relations d'approbation", r"approbations?\b", ["sep-s4-s44-chap2"]),
        ("fsmo", "Maîtres d'opérations (FSMO)", r"maitres? d'operations?|\bfsmo\b|emulateur (de )?(pdc|cpd)|maitre (rid|d'infrastructure|de schema|d'attribution)",
         ["sep-s4-s44-chap9"]),
        ("gpo", "Stratégies de groupe (GPO)", r"\bgpos?\b|strategies? de groupe",
         ["sep-s2-s42-chap6", "sep-s2-s42-chap7", "sep-s4-s44-chap5"]),
        ("logiciels", "Déploiement de logiciels par GPO",
         r"\.msi\b|\bdeplo(yer|iement|ye)\w* .{0,40}(logiciel|application|office|package)|(logiciel|application|package).{0,40}\b(publie|attribue|deploye)",
         ["sep-s4-s44-chap6"]),
        ("comptes", "Utilisateurs, groupes et OU",
         r"unites? d'organisation|\bous?\b(?= [a-z]*[\"«(])|comptes? d'?e?s? ?utilisateur|groupes? (locaux|local|globa\w+|universel\w*)|csvde|ldifde|dsadd",
         ["sep-s2-s42-chap2", "sep-s2-s42-chap5", "sep-s4-s44-chap4"]),
        ("ntfs", "Autorisations NTFS et partages", r"\bntfs\b|autorisations? (effective|de partage|ntfs)|dossiers? partages?",
         ["sep-s2-s42-chap3", "sep-s1-s41-chap5"]),
        ("impression", "Impression", r"\bimprimantes?\b|\bimpression\b", ["sep-s2-s42-chap4"]),
        ("disques", "Disques, volumes et RAID", r"\braid[- ]?\d?\b|disques? dynamique|volumes? (simple|fractionne|agrege|en miroir|miroir)",
         ["sep-s2-s42-chap12", "sep-s1-s41-chap4"]),
        ("quotas", "Quotas de disque", r"quotas?\b", ["sep-s2-s42-chap13"]),
        ("audit", "Audit", r"\baudit", ["sep-s2-s42-chap8"]),
    ],
    # No solutions and no chapters in the library for Math. The formulas of these PDFs are cut in pieces when they are read
    # as text, so the keywords use the words around them (A^n is read as "nA").
    "MATH": [
        ("diagonalisation", "Valeurs propres et diagonalisation", r"valeurs? propres?|polynome caracteristique", []),
        ("series", "Séries numériques", r"\bseries?\b(?! statistique)", []),
        ("integrales", "Intégrales généralisées", r"integrales? generalisees?|convergence des integrales", []),
        ("parties", "Intégration par parties", r"integrations? par parties", []),
        ("limites", "Développements limités", r"developpements? limites?", []),
        ("tangente", "Tangente, asymptote et position de la courbe", r"\btangente|\basymptote", []),
        ("equadiff", "Équations différentielles", r"equations? differentielles?", []),
        ("sysdiff", "Systèmes différentiels", r"systemes? differentiels?", []),
        ("puissance", "Puissance n-ième d'une matrice", r"\bna (en fonction|pour tout)", []),
        ("endomorphisme", "Endomorphismes et changement de base", r"\bendomorphisme|matrice de passage", []),
        ("poisson", "Probabilités : loi de Poisson", r"\bpoisson\b", []),
        ("statistiques", "Statistiques à deux variables (corrélation, régression)", r"regression lineaire|correlation", []),
        ("suites", "Suites et récurrence", r"suites numeriques|par recurrence", []),
    ],
}


# Exams with missing pages: "not found" proves nothing there, so the page shows these boxes in another way.
INCOMPLETE = {
    ("LINUX", 2019): "the exam stops before the questions of the last part (13 points), and the solution too",
}

# Boxes removed by hand after reading the report: the word is in the exam, but no question is about the topic.
NOT_ASKED = {
    ("LINUX", 2017, "mail"): "Postfix is only a label in the table of the servers",
    ("LINUX", 2019, "apache"): "only a label in the table of the servers (and pages are missing)",
    ("LINUX", 2019, "mail"): "only a label in the table of the servers (and pages are missing)",
    ("LINUX", 2019, "nfs"): "only a label in the table of the servers (and pages are missing)",
    ("LINUX", 2018, "raid"): "a RAID volume is used for LVM, but there is no question on RAID",
    ("LINUX", 2024, "mail"): "S20postfix is an example in a question on the start-up scripts",
    ("SEP", 2016, "logiciels"): "only named in the introduction of the GPO exercise",
}


def simple(s):
    """Small letters, no accents, one kind of apostrophe: the keywords are written the same way.
    The result keeps the same length, so a position found here is also right in the original line."""
    out = []
    for c in s.replace("’", "'").replace("‘", "'").replace("\u00a0", " "):
        base = unicodedata.normalize("NFD", c)[0].lower()
        out.append(base if len(base) == 1 else c)
    return "".join(out)


def pages_of(path):
    """Text of each page. Reading a PDF is slow, so the text is kept in extracted/exams/ and used again
    as long as the PDF is the same (same size and same date)."""
    info = os.stat(path)
    stamp = [info.st_size, info.st_mtime_ns]
    copy = os.path.join(CACHE, os.path.basename(path) + ".json")
    try:
        with open(copy, encoding="utf-8") as f:
            saved = json.load(f)
        if saved["stamp"] == stamp:
            return saved["pages"]
    except (OSError, ValueError, KeyError):
        pass  # no copy yet, or a broken one: read the PDF
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    pages = pdf_pages(path)
    with open(copy, "w", encoding="utf-8") as f:
        json.dump({"stamp": stamp, "pages": pages}, f, ensure_ascii=False)
    return pages


def read_lines(path):
    """Text of one PDF, as a list of clean lines."""
    lines = []
    for page in clean(pages_of(path)):
        for line in page.splitlines():
            line = re.sub(r"([.…_\-]\s?){4,}", " … ", line)  # dotted lines where the student writes
            line = re.sub(r"\s+", " ", line).strip()
            if re.search(r"\w", line):
                lines.append(line)
    return lines


def sentence(lines, i, pattern):
    """The line found, joined to the one before and after when the sentence is cut."""
    text = lines[i]
    if i > 0 and text[0].islower() and not re.search(r"[.?!:;\]]$", lines[i - 1]):
        text = lines[i - 1] + " " + text
    if i + 1 < len(lines) and lines[i + 1][0].islower() and not re.search(r"[.?!:;\])]$", lines[i]):
        text += " " + lines[i + 1]
    if len(text) > 220:
        hit = re.search(pattern, simple(text))
        at = hit.start() if hit else 0
        start = max(0, at - 100)
        text = ("…" if start else "") + text[start:start + 200] + "…"
    return text


# A line that asks something is a better proof than a line that only names the topic.
ASKS = re.compile(r"\?|\bpts?\b|\b(donner|donnez|configurer|completer|creer|citer|ecrire|installer|expliquer|determiner|indiquer)\b")


def prepare(lines):
    """Joins the lines, because words are often cut at the end of a line ("acces / distant").
    starts = the position of each line in the joined text."""
    simple_lines = [simple(l) for l in lines]
    starts, at = [], 0
    for l in simple_lines:
        starts.append(at)
        at += len(l) + 1
    return lines, simple_lines, " ".join(simple_lines), starts


def find(files, pattern):
    """files = [("exam", prepared text), ("solution", prepared text)]. Returns (mentions, proof, where) or None."""
    total, best, plain = 0, None, None
    for where, (lines, simple_lines, text, starts) in files:
        for m in re.finditer(pattern, text):
            i = bisect_right(starts, m.start()) - 1  # the line where this word starts
            total += 1
            plain = plain or (where, i, lines)
            if not best and ASKS.search(simple_lines[i]):
                best = (where, i, lines)
    if not total:
        return None
    where, i, lines = best or plain
    return total, sentence(lines, i, pattern), where


def load(name):
    with open(os.path.join(ROOT, "data", name), encoding="utf-8") as f:
        return json.load(f)


def build():
    chapters = {r["id"] for r in load("manifest.json")["resources"]}
    unknown = [c for topics in TOPICS.values() for t in topics for c in t[3] if c not in chapters]
    if unknown:
        sys.exit(f"Chapter ids not in data/manifest.json: {unknown}")

    exams = [x for x in load("exams.json")["exams"] if FIRST <= x["year"] <= LAST]
    kinds = {"enonce": "exam", "corrige": "solution"}
    jobs = [(x["subject"], x["year"], kinds[k], x[k]["path"]) for x in exams for k in kinds if x[k]]
    os.makedirs(CACHE, exist_ok=True)
    with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:  # several PDFs at the same time
        texts = list(pool.map(read_lines, [os.path.join(ROOT, *unquote(j[3]).split("/")) for j in jobs]))

    report = [f"What comes up? {FIRST}-{LAST}. CHECK = only one mention, read it first.", ""]
    files = {}
    for (subject, year, where, path), lines in zip(jobs, texts):
        if sum(len(l.split()) for l in lines) < 100:
            report.append(f"NO TEXT (scanned pictures?): {unquote(path)}")
            continue
        files.setdefault((subject, year), []).append((where, prepare(lines)))

    years = list(range(FIRST, LAST + 1))
    subjects = {}
    for subject, topics in TOPICS.items():
        read = [y for y in years if (subject, y) in files]  # years with at least one readable file
        rows = []
        for tid, name, pattern, chaps in topics:
            found = {y: hit for y in read if (hit := find(files[subject, y], pattern))}
            for y in read:
                if (subject, y, tid) in NOT_ASKED:
                    found.pop(y, None)
            rows.append((tid, name, chaps, found))
        rows.sort(key=lambda r: (-len(r[3]), -max(r[3], default=0), simple(r[1])))  # most frequent first, then most recent
        subjects[subject] = {
            "years": read,
            "incomplete": [y for y in read if (subject, y) in INCOMPLETE],
            "topics": [{"id": t, "name": n, "years": sorted(f), "chapters": c} for t, n, c, f in rows if f],
        }
        report += ["", f"===== {subject} ====="]
        for y in years:
            have = [w for w, _ in files.get((subject, y), [])]
            if len(have) < 2:
                report.append(f"{y}: read only: {', '.join(have) or 'nothing'}")
            if (subject, y) in INCOMPLETE:
                report.append(f"{y}: INCOMPLETE: {INCOMPLETE[subject, y]}")
        for tid, name, chaps, found in rows:
            report += ["", f"{name}: {len(found)}/{len(read)}"]
            if len(found) < len(read):
                report.append("  not found: " + ", ".join(str(y) for y in read if y not in found))
            for (s, y, t), why in NOT_ASKED.items():
                if (s, t) == (subject, tid):
                    report.append(f"  {y} removed by hand: {why}")
            for y, (n, proof, where) in sorted(found.items()):
                report.append(f"  {y} {'CHECK' if n == 1 else '     '} [{where}, {n}x] {proof}")

    with open(OUTPUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"generated": date.today().isoformat(), "from": FIRST, "to": LAST, "subjects": subjects}, f, ensure_ascii=False, indent=1)
    text = "\n".join(report)
    with open(REPORT, "w", encoding="utf-8", newline="\n") as f:
        f.write(text + "\n")
    print(text)
    print(f"\nWrote {os.path.relpath(OUTPUT, ROOT)} and {os.path.relpath(REPORT, ROOT)}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    build()
