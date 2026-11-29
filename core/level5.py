from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import json
from pathlib import Path
import re
import sys
from typing import List, Literal, Optional
import cv2
import numpy as np
from PIL import Image
from pydantic import BaseModel, Field
from fpdf import FPDF

from core.schemas import Vehicle360Report, VehicleDamage
from core.llm import call_gemini_structured

LEVEL5_MODELS = [
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
]


class RawDamageItem(BaseModel):
    zona: str = Field(
        ...,
        description=(
            "Ubicación exacta en español, ej: 'Paragolpes trasero, esquina derecha', "
            "'Puerta delantera izquierda, junto a la aleta', 'Techo', 'Rueda delantera izquierda', "
            "'Faros delanteros', 'Retrovisores exteriores', 'Llanta delantera derecha', "
            "'Aleta trasera derecha, boca de combustible'."
        ),
    )
    descripcio: str = Field(
        ...,
        description="Descripción pericial breve y precisa del daño o anomalía (1-2 frases en español).",
    )
    confianca: Literal["Alta", "Media", "Baja"] = Field(
        ...,
        description=(
            "'Alta' (Confirmado) si el daño es claro e inequívoco. "
            "'Media' o 'Baja' (Pendiente de verificar) si es leve, pequeño o dudoso por reflejo/humedad."
        ),
    )
    frame_idx: int = Field(..., description="Índice global exacto del Frame donde mejor se ve el daño")
    bbox_norm: List[int] = Field(
        ...,
        description="[ymin, xmin, ymax, xmax] normalizado de 0 a 1000, ceñido al daño",
    )


class BatchInspectionResult(BaseModel):
    matricula: Optional[str] = Field(default=None, description="Matrícula exacta si es legible en estos frames, o null")
    vehicle: Optional[str] = Field(default=None, description="Marca, modelo y versión si se identifican, o null")
    color: Optional[str] = Field(default=None, description="Color de la carrocería, o null")
    hero_frame_idx: Optional[int] = Field(
        default=None,
        description="Índice del frame de este lote donde mejor se ve el coche con matrícula legible, o null",
    )
    vehiculo_mojado: bool = Field(default=False, description="True si la carrocería está mojada o en lavadero")
    desperfectes: List[RawDamageItem] = Field(default_factory=list)
    zones_netes: List[str] = Field(
        default_factory=list,
        description="Zonas claramente visibles y sin daños en estos frames (ej. 'capó', 'lunas', 'techo')",
    )


class Raw360Analysis(BaseModel):
    matricula: str = Field(..., description="Matrícula exacta detectada o 'No visible'")
    vehicle: str = Field(..., description="Marca, modelo y versión estimada")
    color: str = Field(..., description="Color de la carrocería en español")
    hero_frame_idx: int = Field(default=0, description="Mejor índice de frame global para la foto de portada")
    vehiculo_mojado: bool = Field(default=False)
    resum_detall: str = Field(
        ...,
        description=(
            "1-2 frases en español describiendo los daños destacados (ej. si varios puntos corresponden "
            "al mismo golpe o el tipo de desperfectos predominantes). NO escribas el número total de daños."
        ),
    )
    desperfectes: List[RawDamageItem] = Field(default_factory=list)
    zones_sense_danys: List[str] = Field(default_factory=list)


def _normalize_plate(plate: str) -> str:
    if not plate:
        return "No visible"
    clean = " ".join(plate.strip().upper().split())
    # Formato español moderno: 1234ABC -> 1234 ABC
    m = re.fullmatch(r"(\d{4})\s*([A-Z]{3})", clean)
    if m:
        return f"{m.group(1)} {m.group(2)}"
    # Formato provincial antiguo: B7348TD -> B 7348 TD
    m_old = re.fullmatch(r"([A-Z]{1,2})\s*(\d{4})\s*([A-Z]{1,2})", clean)
    if m_old:
        return f"{m_old.group(1)} {m_old.group(2)} {m_old.group(3)}"
    return clean

def _norm_txt(text: str) -> str:
    import unicodedata
    s = unicodedata.normalize("NFD", (text or "").lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn").strip()


def _filter_clean_zones(raw_clean: List[str], damages: List[VehicleDamage]) -> List[str]:
    """Elimina cualquier zona de 'Sin daños apreciables' que ya tenga un desperfecto reportado."""
    damage_norms = [_norm_txt(d.zona) for d in damages]
    filtered = []
    seen = set()

    for zone in raw_clean:
        z_clean = zone.strip().strip(".")
        z_norm = _norm_txt(z_clean)
        if not z_norm or z_norm in seen:
            continue

        # Si coincide exactamente o es parte/superconjunto de una zona dañada, se descarta
        conflict = False
        for d_norm in damage_norms:
            if z_norm in d_norm or d_norm in z_norm:
                conflict = True
                break
            # Evita contradicciones tipo 'llantas' vs 'llanta trasera derecha'
            z_root = z_norm.split(",")[0].rstrip("s")
            if len(z_root) >= 4 and z_root in d_norm:
                conflict = True
                break

        if not conflict:
            seen.add(z_norm)
            filtered.append(z_clean.lower())

    return filtered[:10]

def _build_deterministic_summary(
    raw: Raw360Analysis,
    damages: List[VehicleDamage],
) -> str:
    total = len(damages)
    confirmed = sum(1 for d in damages if d.estat == "Confirmado")
    pending = total - confirmed

    if total == 0:
        parts = ["No se han detectado golpes ni desperfectos visibles en el exterior del vehículo."]
    elif confirmed == 0:
        parts = [
            f"No se han detectado golpes graves ni piezas rotas. Se han anotado {total} punto(s) "
            f"menor(es) pendientes de verificar."
        ]
    else:
        parts = [f"Se han revisado {total} puntos en el exterior del vehículo ({confirmed} confirmado(s) y {pending} pendiente(s))."]

    if raw.resum_detall and raw.resum_detall.strip():
        parts.append(raw.resum_detall.strip())

    if pending > 0:
        if raw.vehiculo_mojado:
            parts.append("Los puntos marcados como pendiente de verificar se revisarán junto al cliente, con el vehículo seco, antes de firmar.")
        else:
            parts.append("Los puntos marcados como pendiente de verificar se revisarán junto al cliente antes de firmar.")

    if raw.vehiculo_mojado and "mojado" not in " ".join(parts).lower():
        parts.append("Inspección realizada con el vehículo mojado.")

    return " ".join(parts)


def _pdf_safe(text: str) -> str:
    if text is None:
        return ""
    replacements = {
        "·": ".",
        "—": "-",
        "–": "-",
        "’": "'",
        "‘": "'",
        "“": '"',
        "”": '"',
        "€": "EUR",
        "…": "...",
        "\u00a0": " ",
    }
    clean = str(text)
    for k, v in replacements.items():
        clean = clean.replace(k, v)
    return clean.encode("latin-1", "replace").decode("latin-1")


def _extract_sharp_frames(video_path: str) -> List[dict]:
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise FileNotFoundError(f"No se pudo abrir el vídeo: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = total_frames / fps if total_frames > 0 else 30.0

    # 16-20 frames en vídeos cortos (25-35s), hasta 28 en vídeos largos (60-75s)
    target_frames = int(np.clip(round(duration / 2.8), 12, 20))
    step = max(1, int(fps * 0.25))

    candidates = []
    idx = 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        if idx % step == 0:
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
            contrast = float(gray.std())
            score = sharpness * (1.0 if contrast > 20.0 else 0.15)
            candidates.append(
                {
                    "timestamp": round(idx / fps, 1),
                    "score": score,
                    "bgr": frame,
                }
            )
        idx += 1
    cap.release()

    if not candidates:
        raise ValueError("El vídeo no contiene fotogramas legibles.")

    chunks = np.array_split(candidates, min(target_frames, len(candidates)))
    return [max(chunk, key=lambda x: x["score"]) for chunk in chunks]


def _inspect_batch(batch_items: List[tuple[int, dict]]) -> BatchInspectionResult:
    start_idx = batch_items[0][0]
    end_idx = batch_items[-1][0]

    prompt = (
        "Eres un perito recepcionista de Rodi Motor Services inspeccionando este bloque de "
        f"{len(batch_items)} fotogramas (índices {start_idx} a {end_idx}) de un vídeo 360°.\n\n"
        "Inspecciona cada panel visible y anota todos los desperfectos reales o posibles:\n"
        "- Golpes, abolladuras, pliegues, grietas o roturas en paragolpes, aletas, puertas, capó o portón.\n"
        "- Rayadas (evidentes o finas), rozaduras, picotazos de pintura o impactos de piedra.\n"
        "- Pintura/barniz quemado o desconchado (ej. techo), faros amarillentos/opacos, retrovisores descoloridos.\n"
        "- Piezas faltantes (falta de tapacubos dejando llanta de acero negra a la vista, falta de tapa de combustible) o rascadas claras en llantas.\n"
        "- Reflejos ondulados en puertas/capó por posible abolladura leve, o marcas en coche oscuro/mojado.\n\n"
        "Reglas:\n"
        "- `confianca='Alta'` (Confirmado): daños claros e inequívocos.\n"
        "- `confianca='Media'` o `'Baja'` (Pendiente de verificar): picotazos, rayadas finas, rozaduras leves, reflejos ondulados o marcas en coche mojado.\n"
        "- 'izquierda' = lado del conductor; 'derecha' = lado del acompañante.\n"
        f"- Indica `frame_idx` exacto (entre {start_idx} y {end_idx}) y `bbox_norm` [ymin, xmin, ymax, xmax] (0-1000) ceñido al daño."
    )

    contents = [prompt]
    for g_idx, item in batch_items:
        rgb = cv2.cvtColor(item["bgr"], cv2.COLOR_BGR2RGB)
        contents.append(f"Frame {g_idx} (t={item['timestamp']}s):")
        contents.append(Image.fromarray(rgb))

    res: BatchInspectionResult = call_gemini_structured(
        contents,
        BatchInspectionResult,
        models=LEVEL5_MODELS,
        timeout_ms=55000,
        max_image_size=1280,
        jpeg_quality=85,
    )

    for d in res.desperfectes:
        if not (start_idx <= d.frame_idx <= end_idx):
            if 0 <= d.frame_idx < len(batch_items):
                d.frame_idx = batch_items[d.frame_idx][0]
            else:
                d.frame_idx = max(start_idx, min(end_idx, d.frame_idx))

    if res.hero_frame_idx is not None and not (start_idx <= res.hero_frame_idx <= end_idx):
        if 0 <= res.hero_frame_idx < len(batch_items):
            res.hero_frame_idx = batch_items[res.hero_frame_idx][0]
        else:
            res.hero_frame_idx = start_idx

    return res


def _consolidate_batches(batch_results: List[BatchInspectionResult], total_frames: int) -> Raw360Analysis:
    payload = [b.model_dump() for b in batch_results]
    prompt = (
        "Eres el jefe de peritos de Rodi Motor Services consolidando los resultados de varios bloques "
        f"de inspección de un mismo vídeo 360° ({total_frames} frames en total).\n\n"
        "INSTRUCCIONES DE CONSOLIDACIÓN:\n"
        "1. Elige la matrícula exacta más completa y fiable, la marca/modelo/versión más precisa, el color y el mejor `hero_frame_idx`.\n"
        "2. FUSIONA ÚNICAMENTE DUPLICADOS REALES: si exactamente el mismo defecto en la misma zona se detectó en "
        "dos bloques consecutivos, quédate con UNA sola entrada conservando el `frame_idx` y `bbox_norm` más precisos.\n"
        "3. CONSERVA LOS PUNTOS MENORES (`Media`/`Baja`): no descartes picotazos, rayadas finas, reflejos ondulados ni "
        "marcas en coche mojado; mantenlos como `Media` (Pendiente de verificar).\n"
        "4. Si un golpe grande afecta a zonas diferenciadas (ej. esquina del paragolpes, borde inferior roto y aleta trasera), "
        "mantenlos separados y menciona en `resum_detall` que corresponden a un mismo golpe.\n"
        "5. Ordena `desperfectes` poniendo primero los de `confianca='Alta'` y después los de `'Media'`/`'Baja'`.\n"
        "6. Construye `zones_sense_danys` solo con zonas sin ningún desperfecto reportado.\n"
        "7. En `resum_detall` escribe solo 1-2 frases con lo más destacable SIN poner el recuento total de puntos.\n\n"
        f"HALLAZGOS POR BLOQUE (JSON):\n{json.dumps(payload, ensure_ascii=False)}"
    )

    return call_gemini_structured(
        [prompt],
        Raw360Analysis,
        models=LEVEL5_MODELS,
        timeout_ms=45000,
    )


def _draw_oval_and_badge(img: np.ndarray, x1: int, y1: int, x2: int, y2: int, damage_num: int):
    h, w, _ = img.shape
    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
    ax = max(20, int((x2 - x1) * 0.58))
    ay = max(16, int((y2 - y1) * 0.58))

    thickness = max(2, int(min(w, h) / 260))
    cv2.ellipse(img, (cx, cy), (ax, ay), 0, 0, 360, (35, 35, 210), thickness)

    badge_r = max(13, int(min(w, h) / 42))
    bx = int(np.clip(cx + ax * 0.72, badge_r + 2, w - badge_r - 2))
    by = int(np.clip(cy - ay * 0.72, badge_r + 2, h - badge_r - 2))
    cv2.circle(img, (bx, by), badge_r + 2, (255, 255, 255), -1)
    cv2.circle(img, (bx, by), badge_r, (35, 35, 210), -1)

    label = str(damage_num)
    font_scale = max(0.45, badge_r / 24.0)
    (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, 2)
    cv2.putText(
        img,
        label,
        (bx - tw // 2, by + th // 2),
        cv2.FONT_HERSHEY_SIMPLEX,
        font_scale,
        (255, 255, 255),
        2,
        cv2.LINE_AA,
    )


def _draw_annotated_crops(
    frame_bgr: np.ndarray,
    bbox_norm: List[int],
    damage_num: int,
    out_dir: Path,
    base_name: str,
):
    h, w, _ = frame_bgr.shape
    if len(bbox_norm) != 4:
        bbox_norm = [350, 350, 650, 650]

    ymin = max(0, min(h - 2, int(bbox_norm[0] * h / 1000)))
    xmin = max(0, min(w - 2, int(bbox_norm[1] * w / 1000)))
    ymax = max(ymin + 12, min(h, int(bbox_norm[2] * h / 1000)))
    xmax = max(xmin + 12, min(w, int(bbox_norm[3] * w / 1000)))

    general_img = frame_bgr.copy()
    _draw_oval_and_badge(general_img, xmin, ymin, xmax, ymax, damage_num)
    gen_path = out_dir / f"{base_name}_d{damage_num}_gen.jpg"
    cv2.imwrite(str(gen_path), general_img, [cv2.IMWRITE_JPEG_QUALITY, 90])

    bw, bh = xmax - xmin, ymax - ymin
    pad_x = max(int(w * 0.14), int(bw * 0.9))
    pad_y = max(int(h * 0.10), int(bh * 0.9))
    cx1, cy1 = max(0, xmin - pad_x), max(0, ymin - pad_y)
    cx2, cy2 = min(w, xmax + pad_x), min(h, ymax + pad_y)

    zoom_img = frame_bgr[cy1:cy2, cx1:cx2].copy()
    _draw_oval_and_badge(zoom_img, xmin - cx1, ymin - cy1, xmax - cx1, ymax - cy1, damage_num)
    zoom_path = out_dir / f"{base_name}_d{damage_num}_zoom.jpg"
    cv2.imwrite(str(zoom_path), zoom_img, [cv2.IMWRITE_JPEG_QUALITY, 90])

    return str(gen_path), str(zoom_path)


def _place_image_fit(pdf: FPDF, img_path: str, box_x: float, box_y: float, box_w: float, box_h: float):
    with Image.open(img_path) as im:
        iw, ih = im.size
    if iw <= 0 or ih <= 0:
        return
    scale = min(box_w / iw, box_h / ih)
    draw_w = iw * scale
    draw_h = ih * scale
    x = box_x + (box_w - draw_w) / 2.0
    y = box_y + (box_h - draw_h) / 2.0
    pdf.image(img_path, x=x, y=y, w=draw_w, h=draw_h)


def analyze_360_video(video_path: str, output_dir: str = "data/outputs") -> Vehicle360Report:
    frames = _extract_sharp_frames(video_path)
    indexed = list(enumerate(frames))

    batch_size = 5
    batches = [indexed[i : i + batch_size] for i in range(0, len(indexed), batch_size)]
    print(
        f"[Nivel 5] Analizando {len(frames)} frames en {len(batches)} lotes de {batch_size}...",
        file=sys.stderr,
        flush=True,
    )

    with ThreadPoolExecutor(max_workers=2) as pool:
        batch_results = list(pool.map(_inspect_batch, batches))

    raw = _consolidate_batches(batch_results, len(frames))
    matricula_clean = _normalize_plate(raw.matricula)

    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)
    stem = Path(video_path).stem

    hero_idx = max(0, min(len(frames) - 1, raw.hero_frame_idx))
    hero_path = out_path / f"{stem}_hero.jpg"
    cv2.imwrite(str(hero_path), frames[hero_idx]["bgr"], [cv2.IMWRITE_JPEG_QUALITY, 88])

    priority = {"Alta": 0, "Media": 1, "Baja": 2}
    sorted_items = sorted(raw.desperfectes, key=lambda d: priority.get(d.confianca, 1))

    damages: List[VehicleDamage] = []
    for idx, d in enumerate(sorted_items, start=1):
        f_idx = max(0, min(len(frames) - 1, d.frame_idx))
        conf = d.confianca if d.confianca in {"Alta", "Media", "Baja"} else "Media"
        estat = "Confirmado" if conf == "Alta" else "Pendiente de verificar"
        gen_img, zoom_img = _draw_annotated_crops(
            frames[f_idx]["bgr"], d.bbox_norm, idx, out_path, stem
        )

        damages.append(
            VehicleDamage(
                id=idx,
                zona=d.zona,
                descripcio=d.descripcio,
                confianca=conf,
                estat=estat,
                timestamp_seg=frames[f_idx]["timestamp"],
                bbox_norm=d.bbox_norm,
                img_general_path=gen_img,
                img_zoom_path=zoom_img,
            )
        )

    raw.zones_sense_danys = _filter_clean_zones(raw.zones_sense_danys, damages)
    resum_final = _build_deterministic_summary(raw, damages)
    pdf_file = out_path / f"informe_360_{stem}.pdf"
    _render_360_pdf(str(pdf_file), raw, matricula_clean, resum_final, damages, str(hero_path))

    return Vehicle360Report(
        matricula=matricula_clean,
        vehicle=raw.vehicle,
        color=raw.color,
        resum=resum_final,
        desperfectes=damages,
        zones_sense_danys=raw.zones_sense_danys,
        pdf_path=str(pdf_file),
    )


def _render_360_pdf(
    pdf_path: str,
    raw: Raw360Analysis,
    matricula_clean: str,
    resum_text: str,
    damages: List[VehicleDamage],
    hero_path: str,
) -> None:
    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    pdf.set_fill_color(0, 59, 113)
    pdf.rect(0, 0, 210, 26, style="F")
    pdf.set_fill_color(255, 209, 0)
    pdf.rect(0, 26, 210, 2.5, style="F")

    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 14)
    pdf.set_xy(12, 6.5)
    pdf.cell(0, 7, _pdf_safe("RODI MOTOR SERVICES · INFORME DE ESTADO DEL VEHÍCULO"), ln=True)
    pdf.set_font("Helvetica", "", 9)
    pdf.set_x(12)
    pdf.cell(
        0,
        6,
        _pdf_safe(
            f"Revisión exterior a la entrada en taller   |   Fecha: {datetime.now().strftime('%d/%m/%Y')}"
        ),
        ln=True,
    )

    pdf.set_text_color(20, 20, 20)
    y_top = 34
    pdf.set_xy(12, y_top)
    rows = [
        ("Matrícula", matricula_clean),
        ("Vehículo", raw.vehicle),
        ("Color", raw.color),
        ("Fecha informe", datetime.now().strftime("%d/%m/%Y")),
        ("Estado", "Vehículo mojado" if raw.vehiculo_mojado else "Inspección estándar"),
    ]
    for k, v in rows:
        pdf.set_x(12)
        pdf.set_fill_color(241, 245, 249)
        pdf.set_font("Helvetica", "B", 8.5)
        pdf.cell(32, 7, _pdf_safe(k), border=1, fill=True)
        pdf.set_font("Helvetica", "", 8.5)
        pdf.cell(102, 7, _pdf_safe(v[:58]), border=1, ln=True)

    if hero_path and Path(hero_path).exists():
        pdf.set_draw_color(203, 213, 225)
        pdf.rect(150, y_top, 48, 35)
        _place_image_fit(pdf, hero_path, 150.5, y_top + 0.5, 47, 34)

    pdf.set_y(y_top + 41)

    pdf.set_text_color(0, 59, 113)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, _pdf_safe("Resumen"), ln=True)
    pdf.set_text_color(20, 20, 20)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.multi_cell(0, 5.2, _pdf_safe(resum_text))
    pdf.ln(3)

    pdf.set_fill_color(0, 59, 113)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 9)
    pdf.cell(12, 7, "N.", border=1, fill=True, align="C")
    pdf.cell(128, 7, "Zona", border=1, fill=True)
    pdf.cell(46, 7, "Estado", border=1, fill=True, align="C", ln=True)

    pdf.set_text_color(20, 20, 20)
    pdf.set_font("Helvetica", "", 8.8)
    if not damages:
        pdf.cell(186, 7, _pdf_safe("No se han detectado desperfectos visibles."), border=1, ln=True)
    else:
        for d in damages:
            pdf.cell(12, 7, str(d.id), border=1, align="C")
            pdf.cell(128, 7, _pdf_safe(d.zona[:68]), border=1)
            if d.estat == "Confirmado":
                pdf.set_fill_color(254, 226, 226)
                pdf.set_text_color(185, 28, 28)
            else:
                pdf.set_fill_color(254, 249, 195)
                pdf.set_text_color(133, 77, 14)
            pdf.set_font("Helvetica", "B", 8.5)
            pdf.cell(46, 7, _pdf_safe(d.estat), border=1, fill=True, align="C", ln=True)
            pdf.set_text_color(20, 20, 20)
            pdf.set_font("Helvetica", "", 8.8)

    if raw.zones_sense_danys:
        pdf.ln(3)
        pdf.set_font("Helvetica", "I", 8.8)
        pdf.multi_cell(
            0,
            5,
            _pdf_safe("Sin daños apreciables en: " + ", ".join(raw.zones_sense_danys) + "."),
        )

    if damages:
        pdf.add_page()
        pdf.set_text_color(0, 59, 113)
        pdf.set_font("Helvetica", "B", 13)
        pdf.cell(0, 8, _pdf_safe("Detalle de los desperfectos"), ln=True)
        pdf.set_text_color(20, 20, 20)
        pdf.ln(2)

        for d in damages:
            if pdf.get_y() > 210:
                pdf.add_page()
            pdf.set_font("Helvetica", "B", 10)
            pdf.cell(0, 6, _pdf_safe(f"{d.id}. {d.zona}   [{d.estat}]"), ln=True)
            pdf.set_font("Helvetica", "", 9)
            pdf.multi_cell(0, 4.8, _pdf_safe(d.descripcio))
            y_img = pdf.get_y() + 2

            pdf.set_draw_color(226, 232, 240)
            pdf.rect(12, y_img, 62, 54)
            pdf.rect(78, y_img, 62, 54)
            if d.img_general_path and Path(d.img_general_path).exists():
                _place_image_fit(pdf, d.img_general_path, 12.5, y_img + 0.5, 61, 53)
            if d.img_zoom_path and Path(d.img_zoom_path).exists():
                _place_image_fit(pdf, d.img_zoom_path, 78.5, y_img + 0.5, 61, 53)

            pdf.set_xy(12, y_img + 55)
            pdf.set_font("Helvetica", "I", 7.8)
            pdf.set_text_color(100, 116, 139)
            pdf.cell(0, 4, _pdf_safe("Izquierda: vista general. Derecha: ampliación de la zona."), ln=True)
            pdf.set_text_color(20, 20, 20)
            pdf.ln(3)

    pdf.add_page()
    pdf.set_text_color(0, 59, 113)
    pdf.set_font("Helvetica", "B", 13)
    pdf.cell(0, 8, _pdf_safe("Conformidad del cliente"), ln=True)
    pdf.set_text_color(20, 20, 20)
    pdf.ln(2)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.multi_cell(
        0,
        5.5,
        _pdf_safe(
            "El cliente declara haber revisado el vehículo junto al personal de Rodi Motor Services y está "
            "conforme con el estado descrito en este informe a la entrada en taller. Cualquier desperfecto no "
            "recogido aquí deberá indicarse en el apartado de observaciones antes de firmar."
        ),
    )
    pdf.ln(4)
    pdf.cell(0, 6, "[  ] Conforme con el informe       [  ] Conforme con observaciones (indicadas abajo)", ln=True)
    pdf.ln(3)
    pdf.cell(0, 6, "Observaciones:", ln=True)
    pdf.rect(10, pdf.get_y(), 190, 26)
    pdf.ln(32)

    y_sig = pdf.get_y()
    pdf.rect(10, y_sig, 90, 48)
    pdf.rect(110, y_sig, 90, 48)
    pdf.set_font("Helvetica", "B", 9.5)
    pdf.set_xy(12, y_sig + 2)
    pdf.cell(86, 6, "Cliente")
    pdf.set_xy(112, y_sig + 2)
    pdf.cell(86, 6, _pdf_safe("Recepción · Rodi Motor Services"))

    pdf.set_font("Helvetica", "", 8.5)
    for offset, label in [
        (10, "Nombre y apellidos:"),
        (18, "DNI / NIE:"),
        (26, "Fecha:"),
        (34, "Firma:"),
    ]:
        pdf.set_xy(12, y_sig + offset)
        pdf.cell(86, 6, _pdf_safe(label))
        pdf.set_xy(112, y_sig + offset)
        pdf.cell(86, 6, _pdf_safe(label))

    pdf.output(pdf_path)