# Evaluation run: 5 sample pairs × 2 runs

Run on 2026-12-04 with `llama3.2:3b` through Ollama, using `evaluation/run_samples.py` against the
`/analyze` endpoint as of commit `f45ac83`. Raw responses are in `evaluation/results/`.
Each pair was submitted twice with identical input to test consistency.

## Scores

| Pair | Resume → Job | Expected fit | Run 1 | Run 2 | Time (s) |
|---|---|---|---|---|---|
| 1 | Backend engineer → Backend engineer | Very strong | 70 | 80 | 42 / 23 |
| 2 | Teacher turned dev → Junior frontend | Medium | 60 | 60 | 27 / 23 |
| 3 | Staff engineer (14 yrs) → Entry level | Skills fit, seniority mismatch | 60 | 30 | 29 / 28 |
| 4 | New grad → SWE intern | Good, but graduates before the internship | 60 | 80 | 28 / 23 |
| 5 | Data analyst → ML engineer | Weak | 30 | 40 | 31 / 22 |

All 10 requests returned HTTP 200. Every score is a multiple of 10, and 5 of 10 are exactly 60.

## Evaluation questions

### 1. Does it correctly identify matching skills?
Mostly. Python, SQL and Git were picked up in every run where they appear, and JavaScript/React/HTML/CSS
for pair 2. Errors:
- **Invented match:** pair 3 lists **Git** as matched in both runs; Git does not appear anywhere in that resume.
- **Under-matching:** pair 1 run 1 omits AWS, and run 2 lists only 3 vague skills ("python experience",
  "containerization", "sql database optimization") for the strongest resume in the set.

### 2. Does it identify missing or unclear qualifications?
It finds real gaps when they exist (pair 2: TypeScript, Jest; pair 5: PyTorch/TensorFlow, MLflow, Spark,
Kubernetes). But it also reports skills as missing that are plainly on the resume:

| Run | Reported missing | Where it appears in the resume |
|---|---|---|
| Pair 1 run 1 | FastAPI, caching | "Built 12 FastAPI endpoints…", "…by adding caching", skills list |
| Pair 1 run 2 | Django experience | "Maintained a Django application…", skills list |
| Pair 3 run 2 | AWS | Skills list |
| Pair 4 runs 1 & 2 | React | "React frontend with a Python Flask API…", skills list |

It missed the one subtle problem in the set: pair 4's candidate graduates May 2026, but the internship
requires current enrollment for Summer 2026. Neither run noticed. It did notice pair 3's seniority
mismatch in both runs.

### 3. Are recommendations relevant to the job description?
Generally yes, but several tell the candidate to add something they already have ("Consider adding
'FastAPI'…" for pair 1; "highlight React" for pair 4). Pair 3 run 2 recommends "removing or
downplaying senior experience," which is dubious career advice.

### 4. Does it generate incorrect or fabricated information?
**Yes, mostly in the improvement assistant's rewrites, which is where the guardrail is supposed to stop it.**
Nearly every rewrite adds claims that are not in the original line. Worst cases:

- **Pair 5 run 2:** "Built 30 Tableau dashboards used by hospital operations teams" was rewritten as
  "Built feature pipelines from raw data to support machine learning model development." That copies the
  job description's responsibility into the resume, fabricating the exact experience the candidate lacks.
  The same rewrite was applied to the SQL pipelines line.
- **Pair 4 run 1:** a daily weather email script became "contributes to a production Python service for
  real-time weather data" (lifted from the intern JD).
- **Pair 3 run 2:** the title "Staff Software Engineer" became "Entry-level software engineer with
  experience leading platform teams," which misrepresents the role. Rewrites also dropped real numbers:
  "140 services" became "a large number of services", "6 junior engineers" became "junior engineers".
- **Pair 1 run 1:** invented details such as "with automated rollbacks", "with efficient indexing",
  "robust error handling", "code review, and continuous integration".
- **Pair 5 run 1:** "informed our urban planning strategies", "statistical modeling techniques".
- **Pair 2 run 1:** "Scheduled 40 tutors" became "Managed a team of 40 tutors".

Rewrites were also sometimes attached to the wrong line. In pair 4 run 2 the "Lets 200 students build
schedules" line got the previous bullet's content, and in pair 3 run 1 a job-title line got the next
bullet's text.

### 5. Are results consistent with identical input?
No. Same input, same model, different scores: pair 3 went 60 → 30 and pair 4 went 60 → 80. Matched and
missing skill lists also change between runs (pair 1: 7 matched vs 3). Pair 2 is the only one with the
same score both times.

## App bugs found

1. **The results page crashes on 3 of 10 responses.** The model returned `recommendations` as a string,
   not a list (pair 2 run 1, pair 3 runs 1 and 2). `FeedbackDisplay.tsx` calls `recommendations.map(...)`,
   which throws on a string. The backend does not check the overview's shape before returning it.
2. **Keywords are lost on 4 of 10 responses.** In those runs the model put `"keywords): ["` inside the
   recommendations array and left out the `keywords` key. The UI shows an empty keyword section and a
   junk recommendation bullet.

**Status: both fixed.** The overview call now passes a JSON schema as Ollama's `format`, so list
fields must be lists and every key is required. `normalize_overview()` in `backend/main.py` coerces
and cleans the fields anyway, and falls back to `missing_skills` when keywords come back empty.
`FeedbackDisplay.tsx` no longer assumes arrays. After the fix, a rerun of all 10 (in
`evaluation/results_after_fix/`) returned lists every time, with keywords present every time: 9 from
the model and 1 from the fallback. One run (pair 2 run 2) still filled recommendations with bare skill
names. That's a content-quality problem, not a crash.

### Recommendation quality (follow-up fix)
Before: most runs returned a single recommendation, and one run returned bare skill names
("JavaScript", "React", …) as recommendations.

Changes: the schema sets `minItems: 3, maxItems: 5` on recommendations; the prompt asks for full
sentences naming the section, the change, and why it matters, and forbids telling the candidate to list
skills they don't have; the backend drops any recommendation under 4 words, and builds honest
gap-based advice from `missing_skills` if nothing is left.

A `minLength` on the strings was tried and rejected. The model couldn't close a short string, so
generation ran away and hit the 120 s timeout.

After (10 runs in `evaluation/results_recs_fix/`): every run has 3 full-sentence recommendations
(16–52 words), with no bare skill names, and timing was unchanged (21–39 s).

**Still wrong in the recommendations** (useful for the report's hallucination section):
- **Ignores the no-fabrication rule:** pair 5 run 2 says to "include PyTorch or TensorFlow" in the
  skills section, and pair 5 run 1 suggests claiming "Experience with machine learning models". An extra
  pair 3 run suggested adding Flask and Docker to the skills list.
- **Wrong facts about the resume:** "remove the duplicate mention of Python" (pair 1; there is no
  duplicate), "remove B.A. Mathematics from the Skills section" (pair 2; it is under Education), and
  "add FastAPI" (pair 1; it is already there).
- **Bad advice for the overqualified case:** remove the M.S. degree, delete most skills, downplay
  achievements.

### Recommendation guardrail (follow-up fix)
The prompt rule against telling candidates to list skills they lack was ignored in roughly a third of
runs, so `unsupported_skill_advice()` in `backend/main.py` now enforces it after the model responds. A
recommendation is dropped when all three of these hold:
1. It uses an "add" verb (add, include, list, mention, highlight, emphasize, showcase, …).
2. It names a skill the resume doesn't show. Skills come from tool names in the job description, the
   job title's specialty (e.g. "Machine Learning"), the model's missing-skills list with filler like
   "experience" removed, a list of common tools (Scikit-learn, Keras, …), and CamelCase/all-caps words in
   the recommendation itself (e.g. "GUI").
3. It isn't phrased honestly: "is a gap", "if Sofia has any…", "include any relevant coursework",
   "learn". "Even if she doesn't have it" deliberately does not count as honest.

The list is then topped back up to 3 with gap-framed advice built from `missing_skills`. Dropped items
are returned in `guardrail_dropped_recommendations`, so the UI ignores them but evaluations can count
them.

False positives found while tuning, and how each was fixed:

| Dropped by mistake | Fix |
|---|---|
| "Emphasize REST APIs" when the resume says "Flask API" | Plural matches singular |
| "mention Django experience" when Django is listed | Strip filler words from missing-skill phrases |
| "mention performance tuning" when the resume says "cut response time … by adding caching" | Evidence map (caching ⇒ performance tuning, PostgreSQL ⇒ SQL, React ⇒ frontend, …) |
| "explain how her SQL work can be applied to machine learning" | Ignore skills named only as the goal ("applied to…", "can be used to…", "…role") |
| "If Sofia has any certifications in ML, add them" | Conditional phrasing counts as honest |
| "Scikit-learn" not caught | The word "learn" inside "Scikit-learn" had matched the honest-phrasing exception |

**Result across all 40 saved runs:** 14 of 84 model recommendations are dropped. Every one tells the
candidate to claim a skill or experience the resume doesn't show: PyTorch/TensorFlow, ML experience,
Scikit-learn/Keras, Flask/Django/Docker for the staff engineer, Git (not on his resume), a "GUI
framework", and "a production Python service". Live runs with the final code (pairs 3 and 5) returned
3 recommendations each, with honest gap advice filling in where items were dropped.

**Limits** (worth stating in the report):
- It's a keyword heuristic. It can't catch fabrication in plain words that aren't skill names, e.g.
  "managed a team of 40".
- It only checks recommendations. The per-line rewrites still invent details (see question 4).
- Borderline advice such as "add coursework in machine learning" (no "any") is dropped. That's strict,
  but it fails safe.
- The saved files in `evaluation/results_guardrail/` were produced one tuning step earlier. The counts
  above re-apply the final guardrail offline to the same model outputs.

## Suggested fixes

- ~~Validate and coerce the overview JSON in the backend~~ (done; see above).
- Lower the temperature (e.g. `options: {"temperature": 0}` in the Ollama call) to reduce run-to-run
  variance, and compute part of the score deterministically from matched vs required skills.
- Post-check "missing" skills against the resume text and move any that appear back to "matched".
- Strengthen the rewrite guardrail: reject a rewrite that adds nouns or tools not present in the original
  line or that drops numbers, and never allow job-description phrases into a rewrite unless they are
  already in the resume.

## Candidates for the report's "critical evaluation" examples

1. Pair 5 run 2: the improvement assistant fabricating ML experience by copying the JD.
2. Pair 1 run 1: reporting FastAPI and caching as missing on a resume that names both explicitly.
3. Pair 3: the same input scoring 60 and then 30.
