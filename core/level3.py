from typing import List, Union
import cv2
from PIL import Image
from pydantic import BaseModel, Field

from core.schemas import TreadMeasurement
from core.llm import call_gemini_structured


class RawTreadEstimate(BaseModel):
    interior_mm: float = Field(..., ge=0.0, le=10.0, description="Profundidad en mm zona interior")
    centre_mm: float = Field(..., ge=0.0, le=10.0, description="Profundidad en mm zona central")
    exterior_mm: float = Field(..., ge=0.0, le=10.0, description="Profundidad en mm zona exterior")
    referencia_detectada: str = Field(..., description="Ej: testigo TWI 1.6mm, moneda 1 euro 3.5mm, sin referencia")
    confianca: str = Field(..., description="Alta, Media o Baja")


def _prepare_tread_image(image_path: str) -> Image.Image:
    img = cv2.imread(image_path)
    if img is None:
        raise FileNotFoundError(f"No se pudo abrir la imagen: {image_path}")
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=3.5, tileGridSize=(8, 8))
    l_eq = clahe.apply(l)
    enhanced = cv2.cvtColor(cv2.merge((l_eq, a, b)), cv2.COLOR_LAB2BGR)
    return Image.fromarray(cv2.cvtColor(enhanced, cv2.COLOR_BGR2RGB))


def _classify_tread(min_mm: float) -> str:
    if min_mm < 1.6:
        return "illegal"
    if min_mm < 3.0:
        return "canviar"
    if min_mm <= 4.0:
        return "planificar"
    return "correcte"


def measure_tread_depth(image_paths: Union[str, List[str]]) -> TreadMeasurement:
    paths = [image_paths] if isinstance(image_paths, str) else image_paths

    contents = [
        (
            "Eres un técnico especialista en neumáticos de Rodi Motor Services. "
            "Mide con precisión milimétrica la profundidad del dibujo (banda de rodadura) en tres zonas: "
            "interior, centro y exterior.\n"
            "Referencias métricas clave para calibrar tu medición:\n"
            "- Un neumático nuevo tiene ~8.0 mm.\n"
            "- Los testigos de desgaste (TWI, pequeños tacos dentro de los surcos principales) miden exactamente 1.6 mm.\n"
            "- Si hay una moneda de 1 euro insertada en el surco, su borde dorado exterior mide 3.5 mm.\n"
            "Devuelve las profundidades en milímetros (con 1 decimal) para interior_mm, centre_mm y exterior_mm."
        )
    ]

    for p in paths:
        contents.append(Image.open(p))
        contents.append(_prepare_tread_image(p))

    raw = call_gemini_structured(contents, RawTreadEstimate)
    interior = round(raw.interior_mm, 2)
    centre = round(raw.centre_mm, 2)
    exterior = round(raw.exterior_mm, 2)
    mitjana = round((interior + centre + exterior) / 3.0, 2)
    minima = round(min(interior, centre, exterior), 2)
    conf = raw.confianca if raw.confianca in {"Alta", "Media", "Baja"} else "Media"

    return TreadMeasurement(
        interior_mm=interior,
        centre_mm=centre,
        exterior_mm=exterior,
        mitjana_mm=mitjana,
        minima_mm=minima,
        estat=_classify_tread(minima),
        desgast_desigual=(abs(interior - exterior) > 1.0),
        confianca=conf,
    )