import re
from datetime import datetime
from core.schemas import TireSpecs

CURRENT_YEAR = 2026

LOAD_INDEX_KG = {
    60: 250, 62: 265, 65: 290, 68: 315, 70: 335, 71: 345, 72: 355, 73: 365,
    74: 375, 75: 387, 76: 400, 77: 412, 78: 425, 79: 437, 80: 450, 81: 462,
    82: 475, 83: 487, 84: 500, 85: 515, 86: 530, 87: 545, 88: 560, 89: 580,
    90: 600, 91: 615, 92: 630, 93: 650, 94: 670, 95: 690, 96: 710, 97: 730,
    98: 750, 99: 775, 100: 800, 101: 825, 102: 850, 103: 875, 104: 900,
    105: 925, 106: 950, 107: 975, 108: 1000, 109: 1030, 110: 1060, 111: 1090,
    112: 1120, 113: 1150, 114: 1180, 115: 1215, 116: 1250, 118: 1320, 120: 1400,
}

SPEED_RATING_KMH = {
    "J": 100, "K": 110, "L": 120, "M": 130, "N": 140, "P": 150,
    "Q": 160, "R": 170, "S": 180, "T": 190, "U": 200, "H": 210,
    "V": 240, "ZR": 240, "W": 270, "Y": 300,
}

KNOWN_MARKINGS = ["M+S", "3PMSF", "TUBELESS", "RADIAL", "EXTRA LOAD", "XL", "RUNFLAT", "RFT"]


def parse_tire_code(raw_text: str) -> TireSpecs:
    text = raw_text.upper().strip()

    # Busca patrón estándar: 205/55 R16 91V o 205/55ZR16 (91W)
    size_match = re.search(
        r"(\d{3})\s*/\s*(\d{2})\s*(ZR|R|D|-)?\s*(\d{2})\s*\(?(\d{2,3})(?:/\d{2,3})?\s*([A-Z]{1,2})\)?",
        text,
    )

    amplada = perfil = llanta = index_carrega = carrega_kg = vel_kmh = None
    construccio = codi_vel = None

    if size_match:
        amplada = int(size_match.group(1))
        perfil = int(size_match.group(2))
        construccio = size_match.group(3) or "R"
        llanta = int(size_match.group(4))
        index_carrega = int(size_match.group(5))
        codi_vel = size_match.group(6)
        carrega_kg = LOAD_INDEX_KG.get(index_carrega)
        vel_kmh = SPEED_RATING_KMH.get(codi_vel)

    # Busca código DOT (4 últimos dígitos: WWYY, ej. 3423)
    dot_raw = None
    dot_setmana = None
    dot_any = None
    antiguitat = None

    dot_match = re.search(r"DOT\s*(?:[A-Z0-9]{2,8}\s+)*(\d{4})\b", text)
    if not dot_match:
        # Fallback: bloque aislado de 4 dígitos válido como semana (01-53) + año (00-26)
        for m in re.finditer(r"\b(\d{2})(\d{2})\b", text):
            w, y = int(m.group(1)), int(m.group(2))
            if 1 <= w <= 53 and 0 <= y <= (CURRENT_YEAR % 100):
                dot_match = m
                break

    if dot_match:
        digits = dot_match.group(1) if len(dot_match.groups()) == 1 else dot_match.group(1) + dot_match.group(2)
        dot_raw = dot_match.group(0)
        w = int(digits[:2])
        y = 2000 + int(digits[2:])
        if 1 <= w <= 53 and y <= CURRENT_YEAR:
            dot_setmana = w
            dot_any = y
            antiguitat = max(0, CURRENT_YEAR - y)

    marcatges = [m for m in KNOWN_MARKINGS if m in text]

    return TireSpecs(
        codigo_raw=raw_text.strip(),
        amplada_mm=amplada,
        perfil_pct=perfil,
        construccio=construccio,
        llanta_polzades=llanta,
        index_carrega=index_carrega,
        carrega_max_kg=carrega_kg,
        codi_velocitat=codi_vel,
        velocitat_max_kmh=vel_kmh,
        dot_raw=dot_raw,
        dot_setmana=dot_setmana,
        dot_any=dot_any,
        antiguitat_anys=antiguitat,
        avis_envelliment=(antiguitat is not None and antiguitat >= 5),
        marcatges_extra=marcatges,
    )