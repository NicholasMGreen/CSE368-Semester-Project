import requests
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional
import json
import io
import re
import html
import PyPDF2
import docx
from pdf2image import convert_from_bytes
import pytesseract
from PIL import Image

app = FastAPI()

# Enable CORS for frontend communication
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

OLLAMA_URL = "http://127.0.0.1:11434/api/generate"
MODEL_NAME = "llama3.2:3b"
REQUEST_TIMEOUT = 300

class AnalysisRequest(BaseModel):
    resume_text: str
    job_description: str

class Annotation(BaseModel):
    line_id: int
    feedback: str
    type: str            # "match", "improvement", or "missing"
    improved_text: str = ""  # only filled in for "improvement"

class AnalysisResponse(BaseModel):
    overall_assessment: str
    match_score: int
    matched_skills: List[str]
    missing_skills: List[str]
    experience_feedback: str
    recommendations: List[str]
    keywords: List[str]
    annotations: List[Annotation]
    resume_lines: List[dict] = []
    extracted_resume_text: Optional[str] = None

MAX_RESUME_LINES = 60

# Small models lose track of line ids past roughly ten at a time, so the review
# step runs over batches instead of asking for every line in one pass.
LINES_PER_BATCH = 8

def html_to_text(text: str) -> str:
    """Convert Quill/markup HTML into plain text so the model sees real lines.

    The editor submits HTML (<p>, <li>, <br>). Feeding that to the LLM makes every
    quoted fragment miss, which is the bug behind the missing highlights.
    """
    if not text:
        return ""
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</(p|li|div|h[1-6]|tr)>", "\n", text)
    text = re.sub(r"(?s)<[^>]+>", "", text)
    text = html.unescape(text)
    return text.replace("\xa0", " ")

def is_reviewable(line: dict) -> bool:
    """Decide whether a line is worth sending to the model.

    Section headings, the candidate's name, and contact details aren't content the
    reviewer can meaningfully improve. Asking about them produced nonsense like
    rewriting "EXPERIENCE" into a sentence about REST APIs.
    """
    text = line["text"]

    # The name is always the first line of a resume.
    if line["id"] == 0:
        return False

    # "SUMMARY", "WORK EXPERIENCE" - headings are written in caps.
    if text.isupper() and len(text.split()) <= 3:
        return False

    # Contact details.
    if "@" in text or re.search(r"\(\d{3}\)\s*\d{3}-\d{4}", text):
        return False

    # Too short to say anything useful about.
    if len(text.split()) < 3:
        return False

    return True

def split_resume_lines(text: str) -> List[dict]:
    """Split resume text into numbered lines.

    The LLM only ever references these ids, so it never has to echo resume text
    back verbatim and cannot corrupt it with small rewrites.
    """
    lines = []
    for raw in html_to_text(text).splitlines():
        clean = " ".join(raw.split()).lstrip("\u2022\u25cf\u25aa-*").strip()
        if not clean:
            continue
        lines.append({"id": len(lines), "text": clean})
        if len(lines) >= MAX_RESUME_LINES:
            break
    return lines

def create_overview_prompt(resume_lines, job_desc):
    """Prompt for the whole-resume judgement: score, skills, recommendations.

    This is a separate call from the per-line review because these questions are
    about the resume as a whole, not about any single line.
    """
    resume_text = "\n".join(line["text"] for line in resume_lines)
    return f"""
    You are an expert HR recruiter and career coach.
    Analyze the following resume against the job description provided.

    RESUME:
    {resume_text}

    JOB DESCRIPTION:
    {job_desc}

    Return STRICTLY a JSON object with this structure:
    {{
        "overall_assessment": "Two or three sentences on the candidate's fit.",
        "match_score": 0-100 integer,
        "matched_skills": ["skills the resume shows that the job asks for"],
        "missing_skills": ["skills the job asks for that the resume does not show"],
        "experience_feedback": "How well the work experience and projects line up with the job.",
        "recommendations": [
            "3 to 5 full sentences of advice, each naming a resume section or line and what to change"
        ],
        "keywords": ["keywords from the job description worth adding"]
    }}

    RULES:
    - The match_score is a rough similarity estimate, not a hiring prediction.
    - Each recommendation is one or two complete sentences that name the resume
      section or job it is about, the specific change to make, and why that change
      matters for this job. Never a bare skill name.
    - Recommendations improve how real experience is presented. Never tell the
      candidate to list a skill, tool, or job the resume does not show. For a missing
      skill, say it is a gap and suggest showing related experience they do have.
    - Judge skills by meaning, not exact wording. "Built FastAPI endpoints" counts
      as REST API experience. "Containerized services with Docker" counts as
      containerization.
    - Base every statement on the resume text. Do not invent qualifications.
    Do not include any text before or after the JSON object.
    """

def create_review_prompt(batch_lines, job_desc, focus_sections=""):
    """Prompt for reviewing one small batch of resume lines.

    Batching keeps the model accurate: with ids spread across a whole resume it
    starts attaching feedback to the wrong lines.
    """
    numbered = "\n".join(f"[{line['id']}] {line['text']}" for line in batch_lines)
    valid_ids = ", ".join(str(line["id"]) for line in batch_lines)

    # The user chooses which sections are worth rewriting. Without a choice we
    # review everything.
    if focus_sections:
        focus_rule = f"- Focus rewrites on these sections: {focus_sections}."
    else:
        focus_rule = "- Suggest rewrites for any line that could be stronger."

    return f"""
    You are an expert HR recruiter reviewing individual lines of a resume.

    JOB DESCRIPTION:
    {job_desc}

    RESUME LINES TO REVIEW:
    {numbered}

    Return STRICTLY a JSON object with this structure:
    {{
        "annotations": [
            {{
                "line_id": 0,
                "type": "improvement",
                "feedback": "Why this line is good, weak, or missing something",
                "improved_text": "A stronger version of this exact line"
            }}
        ]
    }}

    RULES:
    - "line_id" MUST be one of: {valid_ids}. Use each id at most once.
    - "type" MUST be exactly one of:
        "match"       - the line already supports the job description
        "improvement" - the line could be rewritten to be stronger
        "missing"     - the line is unclear or leaves out something the job wants
    - Give a verdict for EVERY line listed above, even if it is already strong.
    - "improved_text" is REQUIRED when type is "improvement". It must be a rewrite
      of that one line only, in the same voice and about the same work.
    - "improved_text" MUST be empty for "match" and "missing".
    - NEVER invent employers, dates, tools, technologies, job titles, or numbers.
      If the original line has no metric, the rewrite has no metric. Keep every
      number that appears in the original and add no new ones.
    - Keep "improved_text" a similar length to the original line.
    {focus_rule}
    Do not include any text before or after the JSON object.
    """

# Ollama constrains generation to this schema, so the model can't return a string
# where a list belongs or leave a key out. With plain "json" mode it did both: it
# sent recommendations as a bare string (which crashed the results page) and wrote
# "keywords" as an item inside the recommendations list instead of as its own key.
STRING_LIST = {"type": "array", "items": {"type": "string"}}
OVERVIEW_SCHEMA = {
    "type": "object",
    "properties": {
        "overall_assessment": {"type": "string"},
        "match_score": {"type": "integer"},
        "matched_skills": STRING_LIST,
        "missing_skills": STRING_LIST,
        "experience_feedback": {"type": "string"},
        # Without a minimum the model usually stopped after one recommendation.
        # Only the count is enforced: a minLength on the strings made generation run
        # away (the model can't close a short string, so it never finishes).
        "recommendations": {**STRING_LIST, "minItems": 3, "maxItems": 5},
        "keywords": STRING_LIST,
    },
    "required": [
        "overall_assessment", "match_score", "matched_skills", "missing_skills",
        "experience_feedback", "recommendations", "keywords",
    ],
}

def call_ollama(prompt: str, schema: Optional[dict] = None) -> dict:
    """Send one prompt to Ollama and return the parsed JSON object.

    With a schema, Ollama enforces that exact structure; without one it only
    guarantees some valid JSON.
    """
    response = requests.post(
        OLLAMA_URL,
        json={
            "model": MODEL_NAME,
            "prompt": prompt,
            "stream": False,
            "format": schema or "json",
        },
        timeout=REQUEST_TIMEOUT,
    )
    response.raise_for_status()
    raw = response.json().get("response", "{}")
    return json.loads(raw)

# Field names the model sometimes leaks into a list as if they were items,
# e.g. "keywords): [" at the end of the recommendations list.
FIELD_NAMES = {key.lower() for key in OVERVIEW_SCHEMA["properties"]}
MIN_RECOMMENDATION_WORDS = 4
MIN_RECOMMENDATIONS = 3  # matches minItems in OVERVIEW_SCHEMA

def as_string_list(value) -> List[str]:
    """Coerce a model field into a clean list of strings.

    Accepts a list, a single string, or nothing. Drops empty entries, leaked field
    names, and duplicates, so whatever reaches the UI is always a list it can render.
    """
    if value is None:
        items = []
    elif isinstance(value, str):
        items = [value]
    elif isinstance(value, list):
        items = value
    else:
        items = [value]

    clean, seen = [], set()
    for item in items:
        if not isinstance(item, (str, int, float)):
            continue
        text = str(item).strip()
        bare = re.sub(r"[^a-z_]", "", text.lower())
        if not bare or bare in FIELD_NAMES:
            continue
        if text.lower() in seen:
            continue
        seen.add(text.lower())
        clean.append(text)
    return clean

# Capitalised words in a job description that are ordinary English or job-title
# words, not skills or tools.
NON_SKILL_WORDS = {
    "a", "an", "the", "we", "our", "you", "your", "they", "this", "join", "help",
    "responsibilities", "requirements", "preferred", "experience", "knowledge",
    "familiarity", "understanding", "strong", "solid", "working", "basic", "currently",
    "bachelor", "bachelors", "degree", "computer", "science", "engineering", "engineer",
    "developer", "intern", "internship", "software", "junior", "senior", "entry", "level",
    "summer", "team", "teams",
}

# Resume section names. Recommendations refer to these ("in the SKILLS section"),
# and suggesting a new section is not claiming a skill.
SECTION_WORDS = {
    "summary", "objective", "profile", "skills", "projects", "education",
    "certifications", "awards", "publications", "resume", "cv",
}

# Common tools the model suggests that a job description may not mention. The
# job-description terms alone missed "add Scikit-learn or Keras" for a data
# analyst who has used neither.
KNOWN_TOOLS = [
    "Scikit-learn", "sklearn", "Keras", "PyTorch", "TensorFlow", "pandas", "NumPy",
    "MLflow", "Airflow", "Spark", "Hadoop", "Kafka", "Kubernetes", "Docker",
    "Terraform", "Jenkins", "AWS", "GCP", "Azure", "Redis", "MongoDB", "PostgreSQL",
    "MySQL", "GraphQL", "TypeScript", "JavaScript", "Angular", "Vue", "Node.js",
    "Jest", "Cypress", "Selenium", "React", "Flask", "Django", "FastAPI", "Java",
    "C++", "C#", "Go", "Rust", "Tableau", "Power BI", "Excel", "Linux", "Git",
]

# Verbs that tell the candidate to put something on the resume.
ADD_VERBS = re.compile(
    r"\b(add|adding|include|including|list|listing|mention|mentioning|highlight|"
    r"highlighting|emphasi[sz]e|emphasi[sz]ing|showcase|showcasing|claim|insert|put)\b",
    re.IGNORECASE,
)

# Advice that treats a missing skill as a gap to be honest about, not something
# to claim. "even if she doesn't have it" is deliberately NOT here: that phrasing
# came with the model telling a data analyst to list ML experience anyway.
# "include any relevant coursework" and "highlight any experience you have" are
# conditional too: they only ask for what exists.
GAP_FRAMING = re.compile(
    r"\bgap\b"
    # "if you have used it", "If Sofia has any certifications" (a name, not just pronouns)
    r"|\bif\s+\w+\s+(have|has)\b"
    # (?<![-\w]) so the "learn" in "Scikit-learn" doesn't count as advice to learn it.
    r"|(?<![-\w])learn\b"
    r"|\bany relevant\b"
    r"|\bany\b[^.]{0,40}\b(you|they|he|she) (have|has)\b",
    re.IGNORECASE,
)

# Words the model wraps around a skill name in its missing-skills list
# ("Django experience", "Knowledge of Docker"). Stripped before matching.
SKILL_FILLER = {
    "experience", "knowledge", "familiarity", "understanding", "skills", "skill",
    "proficiency", "with", "of", "in", "a", "an", "the", "such", "as", "strong",
}

# Resume wording that already shows a skill without naming it. Without this the
# check flagged good advice, e.g. "mention your performance tuning" for a
# candidate who "cut response time from 800ms to 190ms by adding caching".
SKILL_EVIDENCE = {
    "performance tuning": ["caching", "response time", "optimiz", "latency"],
    "caching": ["cache", "redis", "memcached"],
    "rest": ["api", "endpoint"],
    "sql": ["postgresql", "mysql", "sqlite", "sql server"],
    "containerization": ["docker", "container"],
    "cloud deployment": ["aws", "gcp", "azure", "deployed"],
    # Job-title specialties (see skill_terms).
    "frontend": ["react", "html", "css", "javascript", "angular", "vue"],
    "backend": ["api", "server", "django", "flask", "fastapi", "database"],
    "machine learning": ["scikit", "pytorch", "tensorflow", "keras", "trained a model",
                         "classification", "regression model", "neural"],
}

def mentions(text: str, term: str) -> bool:
    """Case-insensitive whole-word search, so 'Java' doesn't match 'JavaScript'.

    A plural term also matches its singular ('APIs' matches 'Flask API').
    """
    forms = {term}
    if len(term) > 3 and term.lower().endswith("s"):
        forms.add(term[:-1])
    return any(
        re.search(rf"(?<![\w+#]){re.escape(form)}(?![\w+#])", text, re.IGNORECASE)
        for form in forms
    )

def core_skill(phrase: str) -> str:
    """'Machine learning experience' -> 'Machine learning'."""
    words = [w for w in re.findall(r"[\w+#.\-]+", phrase) if w.lower() not in SKILL_FILLER]
    return " ".join(words)

def resume_shows(resume_text: str, skill: str) -> bool:
    """Whether the resume names the skill or describes doing it."""
    if mentions(resume_text, skill):
        return True
    lowered = resume_text.lower()
    return any(evidence in lowered for evidence in SKILL_EVIDENCE.get(skill.lower(), []))

def skill_terms(job_desc: str) -> set:
    """Pull tool and skill names out of a job description.

    Picks words that look like proper names of technologies: CamelCase
    (PyTorch, FastAPI), all caps (SQL, AWS), or capitalised mid-sentence
    (Docker, Kubernetes). The first line is the job title and is skipped, as is
    the first word of each sentence, which is capitalised anyway.
    """
    terms = set()
    lines = job_desc.strip().splitlines()
    if not lines:
        return terms

    # The title's specialty ("Machine Learning" in "Machine Learning Engineer")
    # is a skill too. Without this, "add the keyword 'machine learning' despite
    # her lack of experience" got through for a data analyst.
    title_words = [
        word for word in re.findall(r"[A-Za-z][A-Za-z0-9+#]*", lines[0])
        if word.lower() not in NON_SKILL_WORDS
    ]
    if title_words:
        terms.add(" ".join(title_words))

    for line in lines[1:]:
        line = line.strip().lstrip("-*• ").strip()
        for sentence in re.split(r"(?<=[.!?])\s+", line):
            words = re.findall(r"[A-Za-z][A-Za-z0-9+#]*(?:\.[A-Za-z0-9]+)*", sentence)
            for position, word in enumerate(words):
                if word.lower() in NON_SKILL_WORDS:
                    continue
                camel_or_caps = (len(word) > 1 and word.isupper()) or any(c.isupper() for c in word[1:])
                if camel_or_caps or (position > 0 and word[0].isupper()):
                    terms.add(word)
    return terms

# Phrases that name a skill as the goal, not as experience: "explain how her SQL
# work can be applied to machine learning", "for the Machine Learning Engineer
# role". Masked out before checking, so honest bridging advice isn't dropped.
TARGET_CONTEXT = re.compile(
    # Greedy up to four words, stopping at punctuation: "applied to machine learning,"
    r"\b(?:applied|apply|applicable|transferable|relevant|related|transition\w*|moving|move)"
    r"\s+(?:to|into|in)\s+(?:[\w+#'-]+\s+){0,3}[\w+#'-]+"
    r"|\b(?:can|could|would)\s+be\s+used\s+(?:to|for)\s+(?:[\w+#'-]+\s+){0,3}[\w+#'-]+"
    r"|(?:[\w+#'-]+\s+){1,3}(?:role|position|job|field)\b",
    re.IGNORECASE,
)

def recommendation_tools(rec: str) -> set:
    """Tool names in a recommendation itself, whether or not the job mentions them.

    Known tools, plus words shaped like tech names: CamelCase (PyTorch) or all
    caps (GUI, GCP). Plain capitalised words are skipped here, because
    recommendations quote example bullets ("'Designed a schema...'") whose
    first words are capitalised but aren't skills.
    """
    found = {tool for tool in KNOWN_TOOLS if mentions(rec, tool)}
    for word in re.findall(r"[A-Za-z][A-Za-z0-9+#]*", rec):
        lowered = word.lower()
        if lowered in NON_SKILL_WORDS or lowered in SECTION_WORDS:
            continue
        if (len(word) > 1 and word.isupper()) or any(c.isupper() for c in word[1:]):
            found.add(word)
    return found

def unsupported_skill_advice(recommendations, resume_text, job_desc, missing_skills):
    """Split recommendations into kept and dropped.

    A recommendation is dropped when it tells the candidate to add, list, or
    highlight a skill from the job description that appears nowhere in the
    resume, which would mean claiming experience they don't have. Short
    missing-skill phrases from the model ("Model evaluation") count as skills too.
    """
    candidates = skill_terms(job_desc)
    for skill in missing_skills:
        core = core_skill(skill)
        if core and len(core.split()) <= 3:
            candidates.add(core)
    unsupported = {term for term in candidates if not resume_shows(resume_text, term)}

    kept, dropped = [], []
    for rec in recommendations:
        claims = TARGET_CONTEXT.sub(" ", rec)
        named = {term for term in unsupported if mentions(claims, term)}
        named |= {
            term for term in recommendation_tools(claims)
            if not resume_shows(resume_text, term)
        }
        named = sorted({term.lower(): term for term in sorted(named)}.values())
        if named and ADD_VERBS.search(rec) and not GAP_FRAMING.search(rec):
            dropped.append({"recommendation": rec, "unsupported_terms": named})
        else:
            kept.append(rec)
    return kept, dropped

def normalize_overview(raw, resume_text: str = "", job_desc: str = "") -> dict:
    """Make the overview safe to return whatever shape the model produced.

    With the resume and job description it also enforces the no-fabrication
    guardrail on recommendations (see unsupported_skill_advice).
    """
    if not isinstance(raw, dict):
        raw = {}

    try:
        score = int(round(float(raw.get("match_score", 0))))
    except (TypeError, ValueError):
        score = 0

    overview = {
        "overall_assessment": str(raw.get("overall_assessment") or "").strip(),
        "match_score": max(0, min(100, score)),
        "matched_skills": as_string_list(raw.get("matched_skills")),
        "missing_skills": as_string_list(raw.get("missing_skills")),
        "experience_feedback": str(raw.get("experience_feedback") or "").strip(),
        "recommendations": as_string_list(raw.get("recommendations")),
        "keywords": as_string_list(raw.get("keywords")),
    }

    # A recommendation is advice, not a tag. The model sometimes filled the list
    # with bare skill names ("React", "Git"), so anything under four words is
    # dropped. Those terms are still shown in the skills and keywords sections.
    overview["recommendations"] = [
        rec for rec in overview["recommendations"] if len(rec.split()) >= MIN_RECOMMENDATION_WORDS
    ]

    # The prompt forbids telling the candidate to list skills they lack, but the
    # 3B model ignored that in about a third of runs, so it is enforced here.
    # Dropped advice is returned too, so the evaluation can count how often the
    # guardrail fires.
    overview["guardrail_dropped_recommendations"] = []
    if resume_text and job_desc:
        overview["recommendations"], overview["guardrail_dropped_recommendations"] = (
            unsupported_skill_advice(
                overview["recommendations"], resume_text, job_desc, overview["missing_skills"]
            )
        )

    # Top the list back up to the minimum with honest advice about real gaps,
    # skipping skills the remaining advice already covers.
    for skill in overview["missing_skills"]:
        if len(overview["recommendations"]) >= MIN_RECOMMENDATIONS:
            break
        if any(mentions(rec, skill) for rec in overview["recommendations"]):
            continue
        overview["recommendations"].append(
            f"The job asks for {skill}. If you have used it, add a bullet showing where; "
            f"if not, treat it as a gap and highlight the closest related experience you do have."
        )
    if not overview["recommendations"]:
        overview["recommendations"] = [
            "Tie each experience bullet to a requirement in the job description, "
            "using the job's own wording where it truthfully describes your work."
        ]

    # Keywords are job-description terms the resume should mention. If the model
    # gave none, the missing skills are exactly that list.
    if not overview["keywords"]:
        overview["keywords"] = list(overview["missing_skills"])
    return overview

def numbers_in(text: str) -> set:
    """Every number in a line, so we can catch invented metrics."""
    return set(re.findall(r"\d+(?:\.\d+)?", text))

def clean_annotations(raw_annotations, batch_lines):
    """Keep only trustworthy annotations from one batch.

    Anything that cites a line that wasn't in the batch, or that invents a number
    in its rewrite, is dropped. An invented metric is worse than no suggestion.
    """
    lines_by_id = {line["id"]: line for line in batch_lines}
    cleaned = []

    for anno in raw_annotations:
        if not isinstance(anno, dict):
            continue
        try:
            line_id = int(anno.get("line_id"))
        except (TypeError, ValueError):
            continue
        if line_id not in lines_by_id:
            continue

        anno_type = str(anno.get("type", "")).strip().lower()
        if anno_type not in ("match", "improvement", "missing"):
            anno_type = "improvement"

        improved_text = str(anno.get("improved_text") or "").strip()
        # Only improvement annotations carry a rewrite.
        if anno_type != "improvement":
            improved_text = ""

        original = lines_by_id[line_id]["text"]
        if improved_text:
            # A rewrite may reuse numbers from the original but never add new ones.
            if not numbers_in(improved_text) <= numbers_in(original):
                print(f"Dropped invented number in rewrite for line {line_id}: {improved_text}")
                improved_text = ""
            # An identical rewrite tells the user nothing.
            if improved_text.lower() == original.lower():
                improved_text = ""

        cleaned.append({
            "line_id": line_id,
            "feedback": str(anno.get("feedback", "")),
            "type": anno_type,
            "improved_text": improved_text,
        })

    return cleaned

def extract_text_from_pdf_with_ocr(content: bytes) -> str:
    """Extract text from PDF using OCR (for image-based PDFs)."""
    try:
        # Convert PDF pages to images
        images = convert_from_bytes(content)
        text = ""
        for image in images:
            # Use pytesseract to extract text from each page image
            page_text = pytesseract.image_to_string(image)
            text += page_text + "\n"
        return text
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"OCR extraction failed: {str(e)}")

async def extract_text_from_file(file: UploadFile) -> str:
    content = await file.read()
    filename = file.filename.lower()

    if filename.endswith('.txt'):
        return content.decode('utf-8')
    elif filename.endswith('.pdf'):
        try:
            # First, try standard PDF text extraction
            pdf_reader = PyPDF2.PdfReader(io.BytesIO(content))
            text = ""
            for page in pdf_reader.pages:
                text += page.extract_text() + "\n"

            # Check if we got meaningful text (at least 50 non-whitespace characters)
            if len(text.strip()) < 50:
                print("Standard PDF extraction yielded minimal text, trying OCR...")
                text = extract_text_from_pdf_with_ocr(content)

            if len(text.strip()) < 50:
                raise HTTPException(
                    status_code=400,
                    detail="Could not extract sufficient text from PDF. The PDF may be empty, corrupted, or contain only images without readable text."
                )

            return text
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Could not extract text from PDF: {str(e)}")
    elif filename.endswith('.docx'):
        try:
            doc = docx.Document(io.BytesIO(content))
            text = ""
            for para in doc.paragraphs:
                text += para.text + "\n"
            return text
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Could not extract text from DOCX: {str(e)}")
    else:
        # Fallback for other files if needed, or error
        return content.decode('utf-8', errors='ignore')

@app.get("/health")
def health():
    """Report whether a review can run, for the status pill in the app header.

    "ok" needs Ollama reachable and the model pulled; anything else says which
    setup step is missing (same checks as verify_env.py).
    """
    try:
        response = requests.get(OLLAMA_URL.replace("/api/generate", "/api/tags"), timeout=3)
        response.raise_for_status()
        installed = {m.get("name", "") for m in response.json().get("models", [])}
    except requests.exceptions.RequestException:
        return {"status": "ollama_down", "model": MODEL_NAME}
    if MODEL_NAME not in installed:
        return {"status": "model_missing", "model": MODEL_NAME}
    return {"status": "ok", "model": MODEL_NAME}

@app.post("/analyze")
async def analyze_resume(
    resume_text: str = Form(None),
    job_description: str = Form(None),
    resume_file: Optional[UploadFile] = File(None),
    job_description_file: Optional[UploadFile] = File(None),
    focus_sections: str = Form(""),
):
    # Process Resume
    final_resume_text = resume_text
    if resume_file:
        final_resume_text = await extract_text_from_file(resume_file)
    
    if not final_resume_text:
        raise HTTPException(status_code=400, detail="No resume content provided")

    # Process Job Description
    final_job_description = job_description
    if job_description_file:
        final_job_description = await extract_text_from_file(job_description_file)
        
    if not final_job_description:
        raise HTTPException(status_code=400, detail="No job description provided")

    resume_lines = split_resume_lines(final_resume_text)
    if not resume_lines:
        raise HTTPException(status_code=400, detail="No usable resume lines found")

    try:
        # First call judges the resume as a whole.
        overview = normalize_overview(
            call_ollama(
                create_overview_prompt(resume_lines, final_job_description),
                schema=OVERVIEW_SCHEMA,
            ),
            resume_text="\n".join(line["text"] for line in resume_lines),
            job_desc=final_job_description,
        )

        # Then the lines are reviewed in small batches, which keeps the small model
        # from losing track of which id belongs to which line. Only content lines are
        # reviewed; headings and contact details are still displayed, just not scored.
        reviewable = [line for line in resume_lines if is_reviewable(line)]
        annotations = []
        for start in range(0, len(reviewable), LINES_PER_BATCH):
            batch = reviewable[start:start + LINES_PER_BATCH]
            try:
                review = call_ollama(
                    create_review_prompt(batch, final_job_description, focus_sections)
                )
            except Exception as error:
                # One bad batch shouldn't lose the rest of the review.
                print(f"Batch starting at line {start} failed: {error}")
                continue
            annotations.extend(clean_annotations(review.get("annotations", []), batch))

        overview["annotations"] = annotations
        overview["resume_lines"] = resume_lines
        overview["extracted_resume_text"] = final_resume_text
        overview["focus_sections"] = focus_sections
        # The results page names the model when it explains where the score came from.
        overview["model"] = MODEL_NAME
        return overview
    except requests.exceptions.ConnectionError:
        # The most common setup problem, so say what to do instead of failing silently.
        message = (
            "Could not reach Ollama on http://127.0.0.1:11434. "
            "Make sure the Ollama app is running, then try again."
        )
        print(f"Error in analyze_resume: {message}")
        raise HTTPException(status_code=503, detail=message)
    except Exception as e:
        print(f"Error in analyze_resume: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
