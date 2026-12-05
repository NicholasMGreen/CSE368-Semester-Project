"""Run every sample resume/job-description pair through the backend and save the results.

Usage (backend must be running on localhost:8000):
    ../.venv/bin/python run_samples.py [--runs N] [--out FOLDER]

Each pair is analysed N times (default 2) so results can be compared for consistency.
Raw responses go to evaluation/<out>/<pair>_run<k>.json (default out: results) and a
summary to evaluation/<out>/summary.json.
"""
import argparse
import json
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "samples"
HERE = Path(__file__).resolve().parent
URL = "http://localhost:8000/analyze"


def pairs():
    for resume in sorted((SAMPLES / "resumes").glob("*.pdf")):
        number = resume.name.split("_", 1)[0]
        jd = next((SAMPLES / "job_descriptions").glob(f"{number}_*.txt"))
        yield resume.stem, resume, jd


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=2)
    parser.add_argument("--out", default="results", help="folder under evaluation/ for the output")
    args = parser.parse_args()
    OUT = HERE / args.out
    OUT.mkdir(exist_ok=True)

    summary = []
    for run in range(1, args.runs + 1):
        for name, resume, jd in pairs():
            started = time.time()
            with resume.open("rb") as resume_file:
                response = requests.post(
                    URL,
                    files={"resume_file": (resume.name, resume_file, "application/pdf")},
                    data={"job_description": jd.read_text()},
                    timeout=1800,
                )
            seconds = round(time.time() - started, 1)
            row = {"pair": name, "job": jd.stem, "run": run, "status": response.status_code, "seconds": seconds}
            if response.ok:
                data = response.json()
                (OUT / f"{name}_run{run}.json").write_text(json.dumps(data, indent=2))
                row.update(
                    match_score=data.get("match_score"),
                    recs_type=type(data.get("recommendations")).__name__,
                    keywords=len(data.get("keywords") or []),
                    matched=len(data.get("matched_skills", [])),
                    missing=len(data.get("missing_skills", [])),
                    annotations=len(data.get("annotations", [])),
                )
            else:
                row["error"] = response.text[:300]
            summary.append(row)
            print(json.dumps(row), flush=True)

    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
