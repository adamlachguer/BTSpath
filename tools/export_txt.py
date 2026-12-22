"""Export a quiz and its terminal (lab) as a readable .txt file in questions/.

Usage: python tools/export_txt.py linux-s3-noyau
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "questions"


def load(kind, short_id):
    path = ROOT / "data" / kind / f"{short_id}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def main(short_id):
    lines = []
    quiz = load("quizzes", short_id)
    if quiz:
        lines += [f"QUIZ — {quiz['title']}", quiz.get("description", ""), ""]
        for n, q in enumerate(quiz["questions"], 1):
            lines.append(f"{n}. {q['question']}")
            for i, c in enumerate(q["choices"]):
                mark = "  <-- bonne réponse" if i == q["answer"] else ""
                lines.append(f"   {'ABCDEFG'[i]}) {c}{mark}")
            if q.get("explanation"):
                lines.append(f"   Explication : {q['explanation']}")
            lines.append("")

    lab = load("labs", short_id)
    if lab:
        lines += ["=" * 60, f"TERMINAL — {lab['title']}", lab.get("intro", ""), ""]
        prompt = lab.get("prompt", "")
        steps = list(lab["steps"])
        if lab.get("challenge"):
            steps.append(dict(lab["challenge"], section="DÉFI — " + lab["challenge"].get("section", "")))
        for n, s in enumerate(steps, 1):
            prompt = s.get("prompt", prompt)
            lines.append(f"Étape {n} — {s.get('section', '')}")
            lines.append(f"   Tâche : {s['task']}")
            if s.get("accept"):
                lines.append(f"   Commande : {prompt} {s['accept'][0]}")
                for alt in s["accept"][1:]:
                    lines.append(f"   (accepté aussi : {alt})")
            for cmds in s.get("accept_sequence", []):
                lines.append(f"   Commande : {prompt} {cmds[0]}")
            if s.get("hint"):
                lines.append(f"   Indice : {s['hint']}")
            if s.get("output"):
                lines.append("   Sortie :")
                lines += ["      " + l for l in s["output"].splitlines()]
            if s.get("note"):
                lines.append(f"   Note : {s['note']}")
            lines.append("")

    if not lines:
        sys.exit(f"No quiz or lab found for {short_id}")
    OUT.mkdir(exist_ok=True)
    (OUT / f"{short_id}.txt").write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote questions/{short_id}.txt")


if __name__ == "__main__":
    main(sys.argv[1])
