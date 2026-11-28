from typing import List, Optional
import cv2
from PIL import Image
from pydantic import BaseModel, Field

from core.schemas import TireSpecs
from core.level1 import parse_tire_code, LOAD_INDEX_KG, SPEED_RATING_KMH, CURRENT_YEAR
from core.llm import call_gemini_structured


class SidewallExtraction(BaseModel):
    marca: str = Field("", description="Marca del fabricante en letras grandes, ej. Goodyear, Nexen, Michelin")
    model: str = Field("", description="Modelo comercial del neumático, ej. EfficientGrip, N'Blue HD, Primacy 4")
    amplada_mm: Optional[int] = Field(None, description="Anchura en mm, ej. 205")
    perfil_pct: Optional[int] = Field(None, description="Perfil en % (habitual: 35, 40, 45, 50, 55, 60, 65, 70), ej. 55")
    construccio: str = Field("R", description="Construcción radial, normalmente R")
    llanta_polzades: Optional[int] = Field(None, description="Diámetro de llanta en pulgadas, ej. 16")
    index_carrega: Optional[int] = Field(None, description="Índice de carga numérico, ej. 91 o 94")
    codi_velocitat: str = Field("", description="Letra de código de velocidad, ej. V, W, H, Y")
    dot_completo: str = Field("", description="Texto completo que empieza por DOT, ej. 'DOT 1UA 8KF0FF 1624'")
    dot_4_digitos: str = Field("", description="Exactamente los 4 dígitos dentro del óvalo al final del DOT (WWYY), ej. '1624'. Vacío si no hay óvalo.")
    otros_marcajes: List[str] = Field(default_factory=list, description="Ej. ['M+S', 'TUBELESS', 'RADIAL', 'EXTRA LOAD', 'INSIDE', 'OUTSIDE']")


def _load_images(image_path: str) -> tuple[Image.Image, Image.Image]:
    img = cv2.imread(image_path)
    if img is None:
        raise FileNotFoundError(f"No se pudo abrir la imagen: {image_path}")
    orig_pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))

    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
    l_enhanced = clahe.apply(l)
    enhanced = cv2.cvtColor(cv2.merge((l_enhanced, a, b)), cv2.COLOR_LAB2BGR)
    enh_pil = Image.fromarray(cv2.cvtColor(enhanced, cv2.COLOR_BGR2RGB))
    return orig_pil, enh_pil


def read_tire_sidewall(image_path: str) -> TireSpecs:
    orig_pil, enh_pil = _load_images(image_path)

    prompt = (
        "Eres un técnico especialista en neumáticos de Rodi Motor Services. "
        "Analiza estas dos vistas (original y contraste mejorado) del flanco de un neumático. "
        "IMPORTANTE: El texto sigue la circunferencia de la rueda, así que algunas inscripciones están "
        "inclinadas o boca abajo en la parte inferior. Inspecciona los 360 grados del flanco con lupa:\n"
        "1. MARCA y MODELO: Lee el fabricante (ej. Goodyear, Nexen, Michelin, Pirelli, Continental, Bridgestone) "
        "y el modelo comercial grabado en el flanco.\n"
        "2. MEDIDA E ÍNDICES: Lee con precisión 'AAA/PP RLL CCV' (ej. 205/55 R16 91V o 205/55 R16 94W). "
        "Presta especial atención a distinguir '55' de '65' y '91' de '94'.\n"
        "3. CÓDIGO DOT: Busca la palabra 'DOT' seguida de códigos de fábrica y un ÓVALO grabado con 4 dígitos "
        "(semana WW + año YY, ej. '2125' o '1624'). Si el flanco pone 'INSIDE' y no tiene óvalo de 4 dígitos, "
        "deja dot_4_digitos vacío sin inventar números.\n"
        "4. OTROS MARCAJES: Extrae M+S, 3PMSF, TUBELESS, RADIAL, EXTRA LOAD, XL, RUNFLAT, INSIDE, OUTSIDE."
    )

    ext = call_gemini_structured([prompt, orig_pil, enh_pil], SidewallExtraction)

    size_str = ""
    if ext.amplada_mm and ext.perfil_pct and ext.llanta_polzades:
        idx_str = f" {ext.index_carrega or ''}{ext.codi_velocitat or ''}".rstrip()
        size_str = f"{ext.amplada_mm}/{ext.perfil_pct} {ext.construccio or 'R'}{ext.llanta_polzades}{idx_str}"

    raw_parts = [p for p in [ext.marca, ext.model, size_str, ext.dot_completo, ", ".join(ext.otros_marcajes)] if p]
    combined_raw = " ".join(raw_parts).strip()
    specs = parse_tire_code(combined_raw)

    specs.marca = ext.marca.strip() or None
    specs.model = ext.model.strip() or None
    if ext.amplada_mm:
        specs.amplada_mm = ext.amplada_mm
    if ext.perfil_pct:
        specs.perfil_pct = ext.perfil_pct
    if ext.llanta_polzades:
        specs.llanta_polzades = ext.llanta_polzades
    if ext.index_carrega:
        specs.index_carrega = ext.index_carrega
        specs.carrega_max_kg = LOAD_INDEX_KG.get(ext.index_carrega)
    if ext.codi_velocitat:
        specs.codi_velocitat = ext.codi_velocitat.upper()
        specs.velocitat_max_kmh = SPEED_RATING_KMH.get(specs.codi_velocitat)

    digits = "".join(ch for ch in ext.dot_4_digitos if ch.isdigit())
    if len(digits) == 4:
        w = int(digits[:2])
        y = 2000 + int(digits[2:])
        if 1 <= w <= 53 and 2000 <= y <= CURRENT_YEAR:
            specs.dot_setmana = w
            specs.dot_any = y
            specs.antiguitat_anys = max(0, CURRENT_YEAR - y)
            specs.avis_envelliment = specs.antiguitat_anys >= 5
            specs.dot_raw = ext.dot_completo.strip() or f"DOT {digits}"
    elif ext.dot_completo.strip():
        specs.dot_raw = ext.dot_completo.strip()

    merged_marks = list(dict.fromkeys([*specs.marcatges_extra, *[m.upper().strip() for m in ext.otros_marcajes if m.strip()]]))
    specs.marcatges_extra = merged_marks

    return specs