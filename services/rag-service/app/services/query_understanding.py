from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Tuple

from app.core.config import normalize_crop

# Unicode-aware token pattern: keeps Latin, accented characters, digits, and Ethiopic/Amharic scripts.
UNICODE_TOKEN_RE = re.compile(r"[^\W_]{2,}", re.UNICODE)
ETHIOPIC_RE = re.compile(r"[\u1200-\u137f]")

STOPWORDS: Set[str] = {
    "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by", "can", "could",
    "did", "do", "does", "doing", "for", "from", "get", "got", "had", "has", "have", "having",
    "he", "her", "here", "hers", "him", "his", "how", "i", "if", "in", "into", "is", "it", "its",
    "may", "me", "might", "more", "most", "much", "must", "my", "need", "no", "nor", "not", "of",
    "on", "or", "our", "out", "over", "own", "please", "same", "shall", "she", "should", "so",
    "some", "such", "tell", "than", "that", "the", "their", "them", "then", "there", "these",
    "they", "this", "those", "to", "too", "under", "up", "us", "very", "was", "we", "were",
    "what", "when", "where", "which", "while", "who", "whom", "why", "will", "with", "would",
    "you", "your", "about", "also", "any", "because", "both", "each", "few", "give", "good",
    "like", "many", "methods", "method", "used", "using", "way", "ways", "best", "explain",
}

SPELLING_NORMALIZATIONS: Dict[str, str] = {
    "grey": "gray",
    "colour": "color",
    "colours": "colors",
    "favour": "favor",
    "favourable": "favorable",
    "mould": "mold",
    "moulds": "molds",
    "fertiliser": "fertilizer",
    "fertilisers": "fertilizers",
    "analyse": "analyze",
    "controling": "controlling",
    "maiz": "maize",
    "tomatoes": "tomato",
    "potatoes": "potato",
    "peppers": "pepper",
    "apples": "apple",
}

# Controlled agricultural disease ontology:
# canonical_name -> (synonyms/abbreviations/scientific names, typical host crops)
DISEASE_ONTOLOGY: Dict[str, Tuple[Tuple[str, ...], Tuple[str, ...]]] = {
    "late blight": (
        ("late blight", "phytophthora infestans", "p. infestans", "p infestans"),
        ("tomato", "potato"),
    ),
    "early blight": (
        ("early blight", "alternaria solani", "a. solani"),
        ("tomato", "potato"),
    ),
    "turcicum leaf blight": (
        (
            "turcicum leaf blight",
            "tlb",
            "northern corn leaf blight",
            "northern leaf blight",
            "nclb",
            "exserohilum turcicum",
            "e. turcicum",
            "setosphaeria turcica",
            "helminthosporium turcicum",
        ),
        ("maize",),
    ),
    "gray leaf spot": (
        ("gray leaf spot", "grey leaf spot", "gls", "cercospora zeae-maydis", "cercospora zeae maydis", "c. zeae-maydis"),
        ("maize",),
    ),
    "common rust": (
        ("common rust", "puccinia sorghi", "p. sorghi", "corn rust", "maize rust", "leaf rust"),
        ("maize",),
    ),
    "maize lethal necrosis": (
        (
            "maize lethal necrosis",
            "maize lethal necrosis disease",
            "mln",
            "mlnd",
            "mcmv",
            "scmv",
            "maize chlorotic mottle virus",
            "sugarcane mosaic virus",
        ),
        ("maize",),
    ),
    "fall armyworm": (
        ("fall armyworm", "faw", "spodoptera frugiperda"),
        ("maize",),
    ),
    "bacterial wilt": (
        ("bacterial wilt", "ralstonia solanacearum"),
        ("tomato", "potato", "pepper"),
    ),
    "anthracnose": (
        ("anthracnose", "colletotrichum"),
        ("pepper", "tomato", "apple"),
    ),
    "apple scab": (
        ("apple scab", "venturia inaequalis"),
        ("apple",),
    ),
    "powdery mildew": (
        ("powdery mildew", "podosphaera", "oidium"),
        ("apple", "pepper", "tomato"),
    ),
    "fusarium wilt": (
        ("fusarium wilt", "fusarium oxysporum"),
        ("tomato", "potato"),
    ),
}

CROP_SYNONYMS: Dict[str, Tuple[str, ...]] = {
    "maize": ("maize", "corn", "zea mays", "በቆሎ", "boqqolloo"),
    "tomato": ("tomato", "tomatoes", "solanum lycopersicum", "ቲማቲም"),
    "potato": ("potato", "potatoes", "solanum tuberosum", "ድንች"),
    "pepper": ("pepper", "peppers", "chili", "chilli", "capsicum", "capsicum annuum", "ቃሪያ", "በርበሬ"),
    "apple": ("apple", "apples", "malus domestica", "ፖም"),
}

ETHIOPIAN_REGIONS: Tuple[str, ...] = (
    "ethiopia", "ethiopian", "oromia", "amhara", "tigray", "snnpr", "sidama",
    "bako", "melkassa", "holeta", "debre zeit", "jimma", "hawassa", "haramaya",
    "bahir dar", "addis ababa", "west hararghe", "highland", "lowland", "mid-altitude",
)

INTENT_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "dosage": ("dosage", "dose", "rate", "ml/ha", "g/l", "kg/ha", "spray rate", "mixing ratio", "how much", "pre-harvest", "phi"),
    "prevention": ("prevent", "prevention", "protect", "avoid", "prophylactic", "hilling", "rotation", "sanitation"),
    "management": ("manage", "management", "control", "treat", "treatment", "fungicide", "resistant", "cultivar", "integrated", "idm"),
    "symptoms": ("symptom", "symptoms", "sign", "signs", "lesion", "lesions", "spot", "spots", "pustule", "blight", "necrosis", "chlorosis", "identify", "looks like"),
    "identification": ("what is", "diagnose", "diagnosis", "distinguish", "difference between", "cause", "causes", "pathogen"),
}

# Lightweight deterministic stemming for agricultural English terms (avoids extra NLTK dependency)
_SUFFIX_RULES: Tuple[Tuple[str, str], ...] = (
    ("isation", "iz"), ("ization", "iz"), ("ational", "at"), ("ement", ""),
    ("ment", ""), ("ness", ""), ("ities", "ity"), ("ies", "y"),
    ("ing", ""), ("ers", "er"), ("ed", ""), ("es", ""), ("s", ""),
)


def normalize_token(tok: str) -> str:
    low = tok.lower()
    low = SPELLING_NORMALIZATIONS.get(low, low)
    if ETHIOPIC_RE.search(low) or len(low) <= 3:
        return low
    for suffix, repl in _SUFFIX_RULES:
        if low.endswith(suffix) and len(low) - len(suffix) >= 4:
            return low[: -len(suffix)] + repl
    return low


def tokenize_for_search(text: str, *, remove_stopwords: bool = True, stem: bool = True) -> List[str]:
    """Unicode-aware tokenization preserving Ethiopic script and normalizing US/UK spellings."""
    if not text:
        return []
    raw_tokens = UNICODE_TOKEN_RE.findall(text.lower())
    out: List[str] = []
    for tok in raw_tokens:
        mapped = SPELLING_NORMALIZATIONS.get(tok, tok)
        if remove_stopwords and mapped in STOPWORDS:
            continue
        out.append(normalize_token(mapped) if stem else mapped)
    return out


def normalize_text_for_match(text: str) -> str:
    lowered = text.lower()
    for src, dst in SPELLING_NORMALIZATIONS.items():
        if src in lowered:
            lowered = re.sub(rf"\b{re.escape(src)}\b", dst, lowered)
    return re.sub(r"\s+", " ", lowered).strip()


def detect_diseases_in_text(text: str) -> List[str]:
    """Identify canonical diseases mentioned in a chunk or query using the ontology."""
    norm = normalize_text_for_match(text)
    found: List[str] = []
    for canonical, (synonyms, _hosts) in DISEASE_ONTOLOGY.items():
        for syn in synonyms:
            # Word-boundary match prevents short acronyms like 'tlb' matching inside words
            pattern = rf"\b{re.escape(syn)}\b"
            if re.search(pattern, norm):
                found.append(canonical)
                break
    return found


def detect_crops_in_text(text: str) -> List[str]:
    low = text.lower()
    found: List[str] = []
    for canonical, aliases in CROP_SYNONYMS.items():
        for alias in aliases:
            if ETHIOPIC_RE.search(alias):
                if alias in low:
                    found.append(canonical)
                    break
            elif re.search(rf"\b{re.escape(alias)}\b", low):
                found.append(canonical)
                break
    return found


def detect_language(text: str) -> str:
    if not text:
        return "en"
    has_eth = bool(ETHIOPIC_RE.search(text))
    has_lat = bool(re.search(r"[a-zA-Z]", text))
    if has_eth and has_lat:
        return "mixed"
    if has_eth:
        return "am"
    return "en"


@dataclass
class QueryAnalysis:
    original_query: str
    normalized_query: str
    expanded_query: str
    content_terms: List[str] = field(default_factory=list)
    detected_crops: List[str] = field(default_factory=list)
    detected_diseases: List[str] = field(default_factory=list)
    scientific_names: List[str] = field(default_factory=list)
    regions: List[str] = field(default_factory=list)
    intent: str = "general"
    is_dosage_query: bool = False
    language: str = "en"
    crop_filter: Optional[str] = None
    crop_mismatch: bool = False
    mismatch_warning: Optional[str] = None
    suggested_crops: List[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "language": self.language,
            "intent": self.intent,
            "is_dosage_query": self.is_dosage_query,
            "detected_crops": self.detected_crops,
            "detected_diseases": self.detected_diseases,
            "scientific_names": self.scientific_names,
            "regions": self.regions,
            "crop_mismatch": self.crop_mismatch,
            "mismatch_warning": self.mismatch_warning,
            "suggested_crops": self.suggested_crops,
        }


def analyze_query(question: str, crop_filter: Optional[str] = None) -> QueryAnalysis:
    """Analyze an agricultural query for crop, disease, synonyms, intent, language, and filter mismatches."""
    norm_q = normalize_text_for_match(question or "")
    norm_filter = normalize_crop(crop_filter) if crop_filter and crop_filter.strip().lower() != "all" else None

    lang = detect_language(question or "")
    crops = detect_crops_in_text(question or "")
    diseases = detect_diseases_in_text(question or "")
    content_terms = tokenize_for_search(question or "", remove_stopwords=True, stem=True)

    # Detect scientific names & expand synonyms cleanly for lexical/hybrid search
    expanded_parts: List[str] = [norm_q] if norm_q else []
    sci_names: List[str] = []
    implied_crops: Set[str] = set()
    for d in diseases:
        synonyms, hosts = DISEASE_ONTOLOGY[d]
        implied_crops.update(hosts)
        # Add canonical name + primary scientific name / full forms for acronym queries
        for s in synonyms[:4]:
            if s not in norm_q:
                expanded_parts.append(s)
        for s in synonyms:
            if len(s.split()) == 2 and s[0].islower() and any(k in s for k in ("phytophthora", "exserohilum", "cercospora", "puccinia", "alternaria", "ralstonia", "fusarium", "venturia", "spodoptera", "colletotrichum")):
                sci_names.append(s.capitalize())

    regions = [r for r in ETHIOPIAN_REGIONS if re.search(rf"\b{re.escape(r)}\b", norm_q)]

    # Intent detection (dosage checked first for safety!)
    intent = "general"
    is_dosage = False
    for name in ("dosage", "prevention", "management", "symptoms", "identification"):
        if any(kw in norm_q for kw in INTENT_KEYWORDS[name]):
            if name == "dosage":
                is_dosage = True
            if intent == "general":
                intent = name

    # Crop filter mismatch check
    crop_mismatch = False
    mismatch_warning: Optional[str] = None
    suggested_crops: List[str] = sorted(implied_crops | set(crops))

    if norm_filter:
        if crops and norm_filter not in crops:
            crop_mismatch = True
            mismatch_warning = (
                f"Crop filter is set to '{norm_filter}', but the question mentions {', '.join(crops)}."
            )
        elif diseases and implied_crops and norm_filter not in implied_crops:
            crop_mismatch = True
            mismatch_warning = (
                f"Crop filter is set to '{norm_filter}', but {', '.join(diseases)} typically affects "
                f"{', '.join(sorted(implied_crops))} rather than {norm_filter}. "
                f"Try switching the crop filter to 'All Crops' or {sorted(implied_crops)[0]}."
            )

    return QueryAnalysis(
        original_query=question or "",
        normalized_query=norm_q,
        expanded_query=" ".join(expanded_parts).strip(),
        content_terms=content_terms,
        detected_crops=crops,
        detected_diseases=diseases,
        scientific_names=sorted(set(sci_names)),
        regions=regions,
        intent=intent,
        is_dosage_query=is_dosage,
        language=lang,
        crop_filter=norm_filter,
        crop_mismatch=crop_mismatch,
        mismatch_warning=mismatch_warning,
        suggested_crops=suggested_crops,
    )
