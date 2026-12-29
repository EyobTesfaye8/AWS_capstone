"""Map raw PlantDoc / PlantVillage class names into SRS crop labels and categories."""

from typing import Optional, Tuple
from app.schemas.cv_response import DiseaseCategory

# Canonical mapping from dataset class keys -> (crop, clean_label, category)
CLASS_CATALOG: dict[str, Tuple[str, str, DiseaseCategory]] = {
    # Tomato
    "tomato_early_blight": ("tomato", "Early Blight", "fungal"),
    "tomato_late_blight": ("tomato", "Late Blight", "fungal"),
    "tomato_leaf_mold": ("tomato", "Leaf Mold", "fungal"),
    "tomato_septoria_leaf_spot": ("tomato", "Septoria Leaf Spot", "fungal"),
    "tomato_target_spot": ("tomato", "Target Spot", "fungal"),
    "tomato_bacterial_spot": ("tomato", "Bacterial Spot", "bacterial"),
    "tomato_yellow_leaf_curl_virus": ("tomato", "Yellow Leaf Curl Virus", "viral"),
    "tomato_mosaic_virus": ("tomato", "Tomato Mosaic Virus", "viral"),
    "tomato_spider_mites": ("tomato", "Spider Mites", "pest"),
    "tomato_healthy": ("tomato", "Healthy", "healthy"),
    # Maize / Corn
    "corn_blight": ("maize", "Northern Corn Leaf Blight", "fungal"),
    "corn_common_rust": ("maize", "Common Rust", "fungal"),
    "corn_gray_leaf_spot": ("maize", "Gray Leaf Spot", "fungal"),
    "corn_healthy": ("maize", "Healthy", "healthy"),
    # Potato
    "potato_early_blight": ("potato", "Early Blight", "fungal"),
    "potato_late_blight": ("potato", "Late Blight", "fungal"),
    "potato_healthy": ("potato", "Healthy", "healthy"),
    # Bell Pepper
    "pepper_bacterial_spot": ("pepper", "Bacterial Spot", "bacterial"),
    "pepper_healthy": ("pepper", "Healthy", "healthy"),
    # Apple
    "apple_apple_scab": ("apple", "Apple Scab", "fungal"),
    "apple_scab": ("apple", "Apple Scab", "fungal"),
    "apple_cedar_apple_rust": ("apple", "Cedar Apple Rust", "fungal"),
    "apple_rust": ("apple", "Cedar Apple Rust", "fungal"),
    "apple_black_rot": ("apple", "Black Rot", "fungal"),
    "apple_healthy": ("apple", "Healthy", "healthy"),
    # Common Bean (v4)
    "bean_angular_leaf_spot": ("bean", "Angular Leaf Spot", "fungal"),
    "bean_anthracnose": ("bean", "Anthracnose", "fungal"),
    "bean_rust": ("bean", "Bean Rust", "fungal"),
    "bean_healthy": ("bean", "Healthy", "healthy"),
    # Arabica Coffee (v4)
    "coffee_cercospora": ("coffee", "Cercospora Leaf Spot", "fungal"),
    "coffee_cerscospora": ("coffee", "Cercospora Leaf Spot", "fungal"),
    "coffee_leaf_rust": ("coffee", "Coffee Leaf Rust", "fungal"),
    "coffee_miner": ("coffee", "Leaf Miner", "pest"),
    "coffee_phoma": ("coffee", "Phoma Leaf Spot", "fungal"),
    "coffee_healthy": ("coffee", "Healthy", "healthy"),
    # Wheat (v4)
    "wheat_septoria": ("wheat", "Septoria Leaf Blotch", "fungal"),
    "wheat_stripe_rust": ("wheat", "Stripe Rust (Yellow Rust)", "fungal"),
    "wheat_healthy": ("wheat", "Healthy", "healthy"),
}


def _normalize_key(raw_name: str) -> str:
    key = raw_name.strip().lower()
    for ch in ("___", "__", " ", "-", "/"):
        key = key.replace(ch, "_")
    while "__" in key:
        key = key.replace("__", "_")
    key = key.replace("corn_(maize)", "corn").replace("maize", "corn")
    key = key.replace("bell_pepper", "pepper").replace("pepper_bell", "pepper")
    key = key.replace("northern_leaf_blight", "blight")
    key = key.replace("cercospora_leaf_spot_gray_leaf_spot", "gray_leaf_spot")
    key = key.replace("two_spotted_spider_mite", "spider_mites")
    return key.strip("_")


def infer_category(label_lower: str) -> DiseaseCategory:
    """Infer SRS DiseaseCategory when a raw label is not explicitly listed."""
    if "healthy" in label_lower:
        return "healthy"
    if any(k in label_lower for k in ("blight", "rust", "mold", "mildew", "septoria", "scab", "spot", "rot", "anthracnose")):
        if "bacterial" in label_lower:
            return "bacterial"
        return "fungal"
    if "bacterial" in label_lower or "canker" in label_lower:
        return "bacterial"
    if "virus" in label_lower or "mosaic" in label_lower or "curl" in label_lower:
        return "viral"
    if any(k in label_lower for k in ("mite", "aphid", "worm", "pest", "beetle", "thrips")):
        return "pest"
    if any(k in label_lower for k in ("deficiency", "nitrogen", "magnesium", "iron", "chlorosis")):
        return "nutrient_deficiency"
    return "unknown"


def map_raw_label(
    raw_label: str,
    crop_hint: Optional[str] = None,
) -> Tuple[Optional[str], str, DiseaseCategory]:
    """Normalize a raw dataset class string into (crop, clean_label, category)."""
    norm = _normalize_key(raw_label)
    if norm in CLASS_CATALOG:
        return CLASS_CATALOG[norm]

    # Partial match against catalog keys
    for key, entry in CLASS_CATALOG.items():
        if key in norm or norm in key:
            return entry

    # Fallback formatting for unseen or generic labels
    parts = [p for p in norm.split("_") if p]
    crop = crop_hint.lower() if crop_hint else None
    for candidate in ("tomato", "corn", "potato", "pepper", "apple", "bean", "coffee", "wheat", "grape"):
        if candidate in parts:
            crop = "maize" if candidate == "corn" else candidate
            parts = [p for p in parts if p != candidate]
            break

    clean_label = " ".join(w.capitalize() for w in parts) if parts else raw_label.strip()
    category = infer_category(clean_label.lower())
    return crop, clean_label, category

