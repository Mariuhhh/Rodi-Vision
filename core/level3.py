from typing import List, Literal, Optional
from PIL import Image
from pydantic import BaseModel, Field
from core.llm import call_gemini_structured

LEVEL3_MODELS = [
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
]


class RawTreadEstimate(BaseModel):
    twi_visible: bool = Field(
        description="True si es veu clarament algun testimoni de desgast (TWI / pont de goma d'1.6 mm al fons del solc)."
    )
    twi_height_ratio: Optional[float] = Field(
        default=None,
        description=(
            "Si twi_visible és True, quantes vegades cap l'alçada del pont TWI (1.6 mm) "
            "des del fons del solc fins a la superfície superior del tac. "
            "Exemples: 1.0 = a ras del TWI (1.6 mm), 1.5 = 2.4 mm, 2.0 = 3.2 mm, 3.0 = 4.8 mm, 4.0 = 6.4 mm, 5.0 = 8.0 mm."
        ),
    )
    visual_wear_pattern: Literal[
        "uniforme",
        "desgast_interior",
        "desgast_exterior",
        "desgast_central",
        "desgast_hombros",
    ] = Field(
        description="Patró de desgast observat visualment a través dels canals de la banda de rodadura."
    )
    reasoning: str = Field(
        description="Explicació geomètrica breu (1-2 frases) de com s'ha estimat la profunditat comparant el TWI o les parets del solc."
    )
    interior_mm: float = Field(description="Profunditat estimada del canal interior en mm (entre 0.5 i 9.0).")
    centre_mm: float = Field(description="Profunditat estimada del canal central en mm (entre 0.5 i 9.0).")
    exterior_mm: float = Field(description="Profunditat estimada del canal exterior en mm (entre 0.5 i 9.0).")
    confianca: Literal["Alta", "Media", "Baixa"] = Field(
        description="Alta si es veu el TWI i el fons del solc amb nitidesa; Media si s'estima per proporció de blocs; Baixa si la foto és fosca o massa perpendicular."
    )


def _clamp(val: float, low: float = 0.5, high: float = 9.0) -> float:
    return round(max(low, min(high, float(val))), 1)


def _stabilize_measurements(raw: RawTreadEstimate) -> tuple[float, float, float]:
    i_mm = _clamp(raw.interior_mm)
    c_mm = _clamp(raw.centre_mm)
    e_mm = _clamp(raw.exterior_mm)

    # 1. Ancla geométrica del testigo TWI (1.6 mm exactos por normativa)
    if raw.twi_visible and raw.twi_height_ratio is not None:
        if 0.4 <= raw.twi_height_ratio <= 5.6:
            twi_anchor = _clamp(1.6 * raw.twi_height_ratio)
            # Si el canal central se desvía mucho del propio ratio TWI que vio el modelo, lo re-centramos
            if abs(c_mm - twi_anchor) > 0.6:
                shift = (twi_anchor - c_mm) * 0.75
                i_mm = _clamp(i_mm + shift)
                c_mm = _clamp(c_mm + shift)
                e_mm = _clamp(e_mm + shift)

    # 2. Si el desgaste visual es uniforme, evitamos falsos saltos de >0.6 mm entre canales
    if raw.visual_wear_pattern == "uniforme":
        mean_val = (i_mm + c_mm + e_mm) / 3.0
        i_mm = _clamp(mean_val + max(-0.3, min(0.3, i_mm - mean_val)))
        c_mm = _clamp(mean_val + max(-0.3, min(0.3, c_mm - mean_val)))
        e_mm = _clamp(mean_val + max(-0.3, min(0.3, e_mm - mean_val)))

    return i_mm, c_mm, e_mm


def measure_tread_depth(
    image_paths: List[str],
    width_mm: Optional[int] = None,
    roi_width_ratio: float = 0.72,
) -> dict:
    if not image_paths:
        raise ValueError("No se recibió ninguna imagen para analizar el dibujo.")

    width_hint = (
        f"Amplada real del pneumàtic (llegida al flanc): {width_mm} mm."
        if width_mm
        else "Amplada estàndard aproximada del pneumàtic: 205 mm."
    )

    prompt = f"""Ets un tècnic expert en diagnosi de pneumàtics de taller (Rodi Motor Services).
Has de mesurar la profunditat del dibuix (en mm) a partir de la fotografia de la banda de rodadura.

CONTEXT D'ESCALA:
- {width_hint}
- Un pneumàtic nou de turisme té entre 7.0 i 8.0 mm de profunditat.
- El testimoni de desgast (TWI) —el petit pont de goma transversal al fons del solc principal— mesura EXACTAMENT 1.6 mm d'alçada per normativa legal.

METODOLOGIA OBLIGATÒRIA (segueix aquest ordre exacte):
1. Busca si hi ha un testimoni TWI visible al fons d'algun solc principal.
2. Si el veus, estima el ratio geomètric `twi_height_ratio` = (alçada total de la paret del solc) / (alçada del bloc TWI de 1.6 mm):
   - Si la goma està a ras del TWI -> ratio ≈ 1.0 (1.6 mm).
   - Si la paret del solc és el doble d'alta que el TWI -> ratio ≈ 2.0 (3.2 mm).
   - Si és el triple -> ratio ≈ 3.0 (4.8 mm).
   - Si és 4 vegades el TWI -> ratio ≈ 4.0 (6.4 mm).
   - NO exageris la profunditat: la majoria de pneumàtics usats en circulació estan entre 2.5 mm i 6.0 mm.
3. Avalua si els 3 canals (interior, centre, exterior) presenten desgast uniforme o asimètric.
   - Si NO es veu clarament un desgast diferent entre un costat i l'altre, marca `visual_wear_pattern = "uniforme"` i mantén els tres valors molt propers (diferència ≤ 0.4 mm).
   - Només posa diferències superiors a 1.0 mm entre interior i exterior si realment un lateral es veu clarament més llis o gastat que l'altre.
4. Retorna els valors amb 1 decimal.
"""

    contents = [prompt]
    for path in image_paths:
        contents.append(Image.open(path))

    raw: RawTreadEstimate = call_gemini_structured(
        contents,
        RawTreadEstimate,
        models=LEVEL3_MODELS,
        timeout_ms=28000,
    )

    interior_mm, centre_mm, exterior_mm = _stabilize_measurements(raw)
    mitjana_mm = round((interior_mm + centre_mm + exterior_mm) / 3.0, 2)
    minima_mm = min(interior_mm, centre_mm, exterior_mm)

    if minima_mm < 1.6:
        estat = "illegal"
    elif minima_mm < 3.0:
        estat = "canviar"
    elif minima_mm <= 4.0:
        estat = "planificar"
    else:
        estat = "correcte"

    desgast_desigual = abs(interior_mm - exterior_mm) > 1.0

    return {
        "interior_mm": interior_mm,
        "centre_mm": centre_mm,
        "exterior_mm": exterior_mm,
        "mitjana_mm": mitjana_mm,
        "minima_mm": minima_mm,
        "estat": estat,
        "desgast_desigual": desgast_desigual,
        "confianca": raw.confianca,
    }