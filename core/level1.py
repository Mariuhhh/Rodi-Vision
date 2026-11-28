import re
import json
from datetime import date
from typing import Dict, Any, List

# Taula oficial d'índex de càrrega (kg) - turismes, SUVs i furgonetes (60 a 125)
LOAD_INDEX_KG = {
    60: 250, 61: 257, 62: 265, 63: 272, 64: 280, 65: 290, 66: 300, 67: 307, 68: 315, 69: 325,
    70: 335, 71: 345, 72: 355, 73: 365, 74: 375, 75: 387, 76: 400, 77: 412, 78: 425, 79: 437,
    80: 450, 81: 462, 82: 475, 83: 487, 84: 500, 85: 515, 86: 530, 87: 545, 88: 560, 89: 580,
    90: 600, 91: 615, 92: 630, 93: 650, 94: 670, 95: 690, 96: 710, 97: 730, 98: 750, 99: 775,
    100: 800, 101: 825, 102: 850, 103: 875, 104: 900, 105: 925, 106: 950, 107: 975, 108: 1000,
    109: 1030, 110: 1060, 111: 1090, 112: 1120, 113: 1150, 114: 1180, 115: 1215, 116: 1250,
    117: 1285, 118: 1320, 119: 1360, 120: 1400, 121: 1450, 122: 1500, 123: 1550, 124: 1600, 125: 1650
}

# Taula oficial de codis de velocitat (km/h)
SPEED_RATING_KMH = {
    "J": 100, "K": 110, "L": 120, "M": 130, "N": 140, "P": 150, "Q": 160,
    "R": 170, "S": 180, "T": 190, "U": 200, "H": 210, "V": 240, "W": 270,
    "Y": 300, "ZR": 240
}

CONSTRUCTION_MAP = {
    "R": "Radial",
    "ZR": "Radial (>240 km/h)",
    "D": "Diagonal",
    "B": "Bias Belted"
}

SPECIAL_MARKINGS = [
    "M+S", "M&S", "3PMSF", "XL", "EXTRA LOAD", "RFT", "RUNFLAT",
    "SSR", "ZP", "TUBELESS", "RADIAL", "MO", "AO", "N0", "N1"
]


def parse_tire_code(raw_text: str) -> Dict[str, Any]:
    text = raw_text.upper().strip()

    result: Dict[str, Any] = {
        "raw_input": raw_text,
        "width_mm": None,
        "aspect_ratio_pct": None,
        "construction": None,
        "rim_diameter_in": None,
        "load_index": None,
        "max_load_kg": None,
        "speed_rating": None,
        "max_speed_kmh": None,
        "dot_code": None,
        "manufacture_week": None,
        "manufacture_year": None,
        "age_years": None,
        "special_markings": [],
        "valid": False
    }

    # 1. Mida principal: ex. 205/55 R16 91V, 225/45ZR17 94W, 195/65 R15 91H
    size_pattern = re.compile(
        r"(?P<width>\d{3})\s*/\s*(?P<aspect>\d{2})\s*(?P<construction>ZR|R|D|B)\s*(?P<rim>\d{2})"
        r"(?:\s+(?P<load>\d{2,3})(?:/\d{2,3})?\s*(?P<speed>[A-Z]{1,2}))?"
    )
    match = size_pattern.search(text)

    if match:
        result["width_mm"] = int(match.group("width"))
        result["aspect_ratio_pct"] = int(match.group("aspect"))
        cons = match.group("construction")
        result["construction"] = CONSTRUCTION_MAP.get(cons, cons)
        result["rim_diameter_in"] = int(match.group("rim"))

        if match.group("load"):
            load_idx = int(match.group("load"))
            result["load_index"] = load_idx
            result["max_load_kg"] = LOAD_INDEX_KG.get(load_idx)

        if match.group("speed"):
            spd = match.group("speed")
            result["speed_rating"] = spd
            result["max_speed_kmh"] = SPEED_RATING_KMH.get(spd)

        result["valid"] = True

    # 2. Codi DOT (4 dígits WWYY, ex: DOT 4B2X 3423 o simplement 3423)
    dot_match = re.search(
        r"(?:DOT\s+[A-Z0-9\s]{0,12}?)?\b(?P<week>0[1-9]|[1-4][0-9]|5[0-3])(?P<year>[0-2][0-9])\b",
        text
    )
    if dot_match:
        week = int(dot_match.group("week"))
        year = 2000 + int(dot_match.group("year"))
        today = date.today()
        if 2000 <= year <= today.year:
            result["dot_code"] = f"{dot_match.group('week')}{dot_match.group('year')}"
            result["manufacture_week"] = week
            result["manufacture_year"] = year
            mfg_date = date.fromisocalendar(year, min(week, 52), 1)
            age = round((today - mfg_date).days / 365.25, 1)
            result["age_years"] = max(0.0, age)

    # 3. Marcatges especials
    found_markings: List[str] = [
        m for m in SPECIAL_MARKINGS
        if re.search(rf"(?<!\w){re.escape(m)}(?!\w)", text)
    ]
    result["special_markings"] = found_markings

    return result


if __name__ == "__main__":
    # Prova amb l'exemple oficial de la presentació de Rodi
    exemple = "205/55 R16 91V M+S RADIAL TUBELESS DOT 4B2X 3423"
    resultat = parse_tire_code(exemple)
    print(json.dumps(resultat, indent=2, ensure_ascii=False))
