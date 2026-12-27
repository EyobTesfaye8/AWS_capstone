from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Tuple

from app.core.config import normalize_crop

# Unicode-aware token pattern: keeps Latin, accented characters, digits, and Ethiopic/Amharic scripts.
UNICODE_TOKEN_RE = re.compile(r"[^\W_]{2,}", re.UNICODE)
ETHIOPIC_RE = re.compile(r"[\u1200-\u137f]")
LATIN_LETTER_RE = re.compile(r"[A-Za-z]")
OTHER_NON_LATIN_RE = re.compile(r"[\u0400-\u04ff\u0590-\u06ff\u0900-\u097f\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]")

# High-precision Afan Oromo (Qubee) lexical markers — chosen to avoid collisions with English words.
OROMO_STRONG_MARKERS: Set[str] = {
    "boqqolloo", "boqolloo", "dhukkuba", "dhukkubni", "dhukkuboota", "dhukkubaa",
    "mallattoo", "mallattoon", "mallattoolee", "baala", "baalota", "midhaan",
    "oomisha", "oomishni", "sanyii", "biqiloota", "biqila", "qoricha", "qorichi",
    "ittisa", "ittisuu", "furmaata", "toannoo", "qonnaan", "bultoota", "bultootaaf",
    "akkamitti", "maaliif", "maal", "maali", "eessa", "yoom", "eenyu", "raammoo",
    "ilbiisa", "jijjiirraa", "dinnicha", "timaatimii", "timaatim", "mixmixa",
    "keessatti", "irratti", "waliin", "yookaan", "danda", "qaba", "qaban", "miti",
    "keenya", "keessan", "isaanii", "akkam", "bal'ina", "balfama", "gubaa",
}
OROMO_SHORT_MARKERS: Set[str] = {
    "fi", "kan", "hin", "ykn", "kun", "sun", "irra", "itti", "gara", "jira", "jiru", "isaa",
}
# Extra English-only markers for detecting mixed Oromo+English queries safely.
ENGLISH_STRONG_STOPWORDS: Set[str] = {
    "what", "how", "when", "where", "which", "why", "who", "are", "is", "the",
    "and", "for", "with", "from", "should", "can", "does", "symptoms", "manage",
    "management", "control", "treatment", "prevent", "prevention", "diseases",
    "disease", "causes", "caused", "reduce", "crop", "maize", "tomato", "potato",
}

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
    "maize": ("maize", "corn", "zea mays", "በቆሎ", "boqqolloo", "boqolloo"),
    "tomato": ("tomato", "tomatoes", "solanum lycopersicum", "ቲማቲም", "timaatimii", "timaatim", "timaatima"),
    "potato": ("potato", "potatoes", "solanum tuberosum", "ድንች", "dinnicha", "dinnichaa", "dinnichi"),
    "pepper": ("pepper", "peppers", "chili", "chilli", "capsicum", "capsicum annuum", "ቃሪያ", "በርበሬ", "mixmixa", "barbaree"),
    "apple": ("apple", "apples", "malus domestica", "ፖም", "appilii", "poomii"),
}

# Multilingual agricultural domain terms (used to verify domain relevance for non-English queries
# without polluting English lexical query expansion).
MULTILINGUAL_AG_TERMS: Set[str] = {
    # Amharic agricultural/disease/management terms
    "በቆሎ", "ቲማቲም", "ድንች", "ቃሪያ", "በርበሬ", "ፖም", "በሽታ", "በሽታን", "ምልክቶች", "ምልክት",
    "ቅጠል", "ዝገት", "ነጠብጣብ", "ኔክሮሲስ", "ቱርሲከም", "ቁጥጥር", "መከላከል", "አያያዝ", "ሰብል",
    "ማፈራረቅ", "ተባይ", "ፈንገስ", "እርሻ", "ምርት", "ዘር", "ተክል", "አረም", "ግራጫ", "ገዳይ",
    # Afan Oromo agricultural/disease/management terms
    "boqqolloo", "boqolloo", "timaatimii", "timaatim", "timaatima", "dinnicha", "dinnichaa",
    "mixmixa", "appilii", "dhukkuba", "dhukkubni", "dhukkubaa", "dhukkuboota", "mallattoo",
    "mallattoon", "mallattoolee", "baala", "baalota", "midhaan", "oomisha", "oomishni",
    "sanyii", "biqiloota", "biqila", "ittisa", "ittisuu", "toannoo", "to'annoo", "to'atama",
    "furmaata", "qonnaan", "bultoota", "raammoo", "ilbiisa", "jijjiirraa", "qoricha",
}

# Non-English prescriptive chemical dosage / spray-rate safety keywords.
# Checked independently of retrieval similarity scores so unsafe dosage questions are always refused
# when retrieved documents lack verified dosage instructions.
MULTILINGUAL_DOSAGE_KEYWORDS: Tuple[str, ...] = (
    # Amharic
    "ስንት ሚሊ", "ሚሊ ሊትር", "ሚሊሊትር", "በሄክታር", "ሊትር", "ግራም", "ኪሎ", "መጠን",
    "ፀረ-ፈንገስ", "ፀረ ፈንገስ", "ፀረ-ተባይ", "ፀረ ተባይ", "ልርጭ", "መርጨት", "የሚረጭ",
    # Afan Oromo
    "hammam", "hamma", "litira", "miililiitira", "heektaara", "giraama", "kiiloo",
    "safartuu", "biifama", "biifuu", "qoricha hammam",
)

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
    """
    Deterministic script- and vocabulary-based language detector for FarmPlant queries.
    Returns one of: 'en', 'am', 'om', 'mixed', 'unknown'.
    Conservative by design: avoids misclassifying Amharic, Oromo, mixed, or non-English
    queries as 'en' so English-only rerankers cannot silently damage multilingual retrieval.
    """
    cleaned = (text or "").strip()
    if not cleaned:
        return "unknown"

    has_eth = bool(ETHIOPIC_RE.search(cleaned))
    has_lat = bool(LATIN_LETTER_RE.search(cleaned))
    has_other_script = bool(OTHER_NON_LATIN_RE.search(cleaned))

    if not (has_eth or has_lat or has_other_script):
        return "unknown"
    if has_other_script:
        return "mixed" if (has_eth or has_lat) else "unknown"
    if has_eth and has_lat:
        return "mixed"
    if has_eth:
        return "am"

    # Latin-only text: distinguish Afan Oromo ('om'), mixed Oromo+English ('mixed'), and English ('en').
    tokens = [t.replace("’", "'") for t in re.findall(r"[a-zA-Z'’-]+", cleaned.lower())]
    token_set = set(tokens)
    has_om_strong = bool(token_set & OROMO_STRONG_MARKERS) or ("to'annoo" in cleaned.lower()) or ("to’annoo" in cleaned.lower())
    om_short_hits = len(token_set & OROMO_SHORT_MARKERS)
    is_om = has_om_strong or om_short_hits >= 2

    if is_om:
        en_hits = len(token_set & ENGLISH_STRONG_STOPWORDS)
        if en_hits >= 2:
            return "mixed"
        return "om"

    # Reject Latin words carrying clear non-English diacritics as 'unknown' for safety.
    if re.search(r"[àáâãäåçèéêëìíîïñòóôõöøùúûüýÿß]", cleaned.lower()):
        return "unknown"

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
    has_agricultural_signal: bool = True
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

    # Multilingual agricultural domain signal & safe keyword matching helper
    def _kw_match(text_norm: str, kw: str) -> bool:
        if ETHIOPIC_RE.search(kw) or "/" in kw or "-" in kw:
            return kw in text_norm
        return bool(re.search(rf"\b{re.escape(kw)}\b", text_norm))

    # Detect multilingual agricultural intent/domain anchors (prevents OOS non-English queries from passing)
    has_ag_anchor = bool(crops or diseases or sci_names)
    if not has_ag_anchor:
        raw_low = (question or "").lower().replace("’", "'")
        tok_set = set(re.findall(r"[^\W_]+", raw_low, re.UNICODE))
        if tok_set & MULTILINGUAL_AG_TERMS or any(t in raw_low for t in ("to'annoo", "to'atama")):
            has_ag_anchor = True

    # Intent detection (dosage checked first for safety, using word boundaries to avoid false hits like 'phi' in 'Itoophiyaatti'!)
    intent = "general"
    is_dosage = False
    raw_low_q = (question or "").lower()
    if any(_kw_match(norm_q, kw) for kw in INTENT_KEYWORDS["dosage"]) or any(
        _kw_match(raw_low_q, kw) for kw in MULTILINGUAL_DOSAGE_KEYWORDS
    ):
        # Avoid flagging pure yield-loss questions in Oromo ('oomisha hammam hir'isa?') unless paired with chemical/rate cue
        if "oomisha" in raw_low_q and "hammam" in raw_low_q and not any(
            c in raw_low_q for c in ("qoricha", "litira", "heektaara", "miililiitira", "giraama", "kiiloo", "ml/", "g/l", "kg/ha", "biif")
        ):
            is_dosage = False
        else:
            is_dosage = True
            intent = "dosage"

    for name in ("prevention", "management", "symptoms", "identification"):
        if any(_kw_match(norm_q, kw) for kw in INTENT_KEYWORDS[name]):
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
        has_agricultural_signal=has_ag_anchor,
        language=lang,
        crop_filter=norm_filter,
        crop_mismatch=crop_mismatch,
        mismatch_warning=mismatch_warning,
        suggested_crops=suggested_crops,
    )
