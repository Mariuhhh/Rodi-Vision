from datetime import datetime
from pathlib import Path
from typing import List, Optional
import cv2
import numpy as np
from PIL import Image
from pydantic import BaseModel, Field
from fpdf import FPDF

from core.schemas import Vehicle360Report, VehicleDamage
from core.llm import call_gemini_structured


class RawDamageItem(BaseModel):
    zona: str = Field(..., description="Ej: Paragolpes trasero, esquina derecha")
    descripcio: str = Field(..., description="Descripción clara del daño observado")
    confianca: str = Field(..., description="Alta, Media o Baja")
    frame_idx: int = Field(..., description="Índice del frame (0 a N-1) donde mejor se ve el daño")
    bbox_norm: List[int] = Field(..., description="[ymin, xmin, ymax, xmax] normalizado de 0 a 1000")


class Raw360Analysis(BaseModel):
    matricula: str = Field(..., description="Matrícula detectada o 'No visible'")
    vehicle: str = Field(..., description="Marca y modelo estimado, ej. Toyota Corolla Touring Sports")
    color: str = Field(..., description="Color de la carrocería")
    resum: str = Field(..., description="Resumen breve del estado exterior del vehículo")
    desperfectes: List[RawDamageItem] = Field(default_factory=list)
    zones_sense_danys: List[str] = Field(default_factory=list)


def _extract_sharp_frames(video_path: str, max_frames: int = 14) -> List[dict]:
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise FileNotFoundError(f"No se pudo abrir el vídeo: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = total_frames / fps if total_frames > 0 else 10.0

    # Muestra cada 0.5 segundos y quédate con los frames más nítidos por tramo
    step = max(1, int(fps * 0.5))
    candidates = []
    idx = 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        if idx % step == 0:
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
            candidates.append({
                "timestamp": round(idx / fps, 1),
                "sharpness": sharpness,
                "bgr": frame,
            })
        idx += 1
    cap.release()

    if not candidates:
        raise ValueError("El vídeo no contiene fotogramas legibles.")

    # Divide el vídeo en bloques temporales y elige el frame más nítido de cada bloque
    chunks = np.array_split(candidates, min(max_frames, len(candidates)))
    selected = []
    for chunk in chunks:
        best = max(chunk, key=lambda x: x["sharpness"])
        selected.append(best)
    return selected


def _draw_annotated_crops(frame_bgr: np.ndarray, bbox_norm: List[int], damage_num: int, out_dir: Path, base_name: str):
    h, w, _ = frame_bgr.shape
    if len(bbox_norm) != 4:
        bbox_norm = [300, 300, 700, 700]

    ymin = max(0, min(h - 1, int(bbox_norm[0] * h / 1000)))
    xmin = max(0, min(w - 1, int(bbox_norm[1] * w / 1000)))
    ymax = max(ymin + 10, min(h, int(bbox_norm[2] * h / 1000)))
    xmax = max(xmin + 10, min(w, int(bbox_norm[3] * w / 1000)))

    cx, cy = (xmin + xmax) // 2, (ymin + ymax) // 2
    radius = max(24, int(max(xmax - xmin, ymax - ymin) * 0.65))

    # 1. Vista general con círculo rojo numerado
    general_img = frame_bgr.copy()
    cv2.circle(general_img, (cx, cy), radius, (0, 0, 220), 3)
    cv2.circle(general_img, (cx + int(radius * 0.7), cy - int(radius * 0.7)), 16, (0, 0, 220), -1)
    cv2.putText(
        general_img, str(damage_num),
        (cx + int(radius * 0.7) - 6, cy - int(radius * 0.7) + 6),
        cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2
    )
    gen_path = out_dir / f"{base_name}_d{damage_num}_gen.jpg"
    cv2.imwrite(str(gen_path), general_img)

    # 2. Vista ampliada (crop con margen)
    pad_x = max(40, int((xmax - xmin) * 0.8))
    pad_y = max(40, int((ymax - ymin) * 0.8))
    x1, y1 = max(0, xmin - pad_x), max(0, ymin - pad_y)
    x2, y2 = min(w, xmax + pad_x), min(h, ymax + pad_y)
    zoom_img = frame_bgr[y1:y2, x1:x2].copy()
    zh, zw, _ = zoom_img.shape
    cv2.circle(zoom_img, (zw // 2, zh // 2), max(20, min(zw, zh) // 3), (0, 0, 220), 3)
    zoom_path = out_dir / f"{base_name}_d{damage_num}_zoom.jpg"
    cv2.imwrite(str(zoom_path), zoom_img)

    return str(gen_path), str(zoom_path)


def analyze_360_video(video_path: str, output_dir: str = "data/outputs") -> Vehicle360Report:
    frames = _extract_sharp_frames(video_path, max_frames=14)

    contents = [
        (
            "Eres un perito recepcionista de talleres Rodi Motor Services realizando la inspección exterior 360° "
            "a la entrada del vehículo. Analiza esta secuencia ordenada de fotogramas del vídeo:\n"
            "- Extrae la matrícula exacta, marca/modelo y color del coche.\n"
            "- Detecta los desperfectos exteriores reales (golpes, abolladuras, rayadas, piezas desencajadas, "
            "llantas rascadas, ópticas opacas o elementos faltantes).\n"
            "- REGLA ANTI-FALSOS POSITIVOS: NO confundas reflejos del sol o luces de parking en la pintura, "
            "gotas de agua ni suciedad superficial con daños reales.\n"
            "- Usa 'izquierda' para el lado del conductor y 'derecha' para el lado del acompañante.\n"
            "- Para cada desperfecto indica: zona, descripción, confianza ('Alta', 'Media' o 'Baja'), "
            "frame_idx (0 a N-1) y bbox_norm [ymin, xmin, ymax, xmax] en escala 0-1000."
        )
    ]

    for i, item in enumerate(frames):
        rgb = cv2.cvtColor(item["bgr"], cv2.COLOR_BGR2RGB)
        contents.append(f"Frame {i} (t={item['timestamp']}s):")
        contents.append(Image.fromarray(rgb))

    raw = call_gemini_structured(contents, Raw360Analysis)

    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)
    stem = Path(video_path).stem

    damages: List[VehicleDamage] = []
    for idx, d in enumerate(raw.desperfectes, start=1):
        f_idx = max(0, min(len(frames) - 1, d.frame_idx))
        conf = d.confianca if d.confianca in {"Alta", "Media", "Baja"} else "Media"
        estat = "Confirmado" if conf == "Alta" else "Pendiente de verificar"
        gen_img, zoom_img = _draw_annotated_crops(frames[f_idx]["bgr"], d.bbox_norm, idx, out_path, stem)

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

    pdf_file = out_path / f"informe_360_{stem}.pdf"
    _render_360_pdf(str(pdf_file), raw, damages)

    return Vehicle360Report(
        matricula=raw.matricula,
        vehicle=raw.vehicle,
        color=raw.color,
        resum=raw.resum,
        desperfectes=damages,
        zones_sense_danys=raw.zones_sense_danys,
        pdf_path=str(pdf_file),
    )


def _render_360_pdf(pdf_path: str, raw: Raw360Analysis, damages: List[VehicleDamage]) -> None:
    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    # Cabecera corporativa Rodi
    pdf.set_fill_color(30, 30, 30)
    pdf.rect(0, 0, 210, 26, style="F")
    pdf.set_text_color(255, 209, 0)
    pdf.set_font("Helvetica", "B", 15)
    pdf.set_xy(12, 7)
    pdf.cell(0, 7, "RODI MOTOR SERVICES - INFORME DE ESTADO DEL VEHICULO", ln=True)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "", 9)
    pdf.set_x(12)
    pdf.cell(0, 6, f"Revision exterior a la entrada en taller   |   Fecha: {datetime.now().strftime('%d/%m/%Y')}", ln=True)

    pdf.set_text_color(20, 20, 20)
    pdf.ln(10)

    # Datos del vehículo
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(95, 7, f"Matricula: {raw.matricula}", border=1)
    pdf.cell(95, 7, f"Color: {raw.color}", border=1, ln=True)
    pdf.cell(190, 7, f"Vehiculo: {raw.vehicle}", border=1, ln=True)
    pdf.ln(4)

    # Resumen
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Resumen de inspeccion", ln=True)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.multi_cell(0, 5.5, raw.resum)
    pdf.ln(3)

    # Tabla resumen de desperfectos
    pdf.set_fill_color(240, 240, 240)
    pdf.set_font("Helvetica", "B", 9)
    pdf.cell(12, 7, "N.", border=1, fill=True)
    pdf.cell(123, 7, "Zona", border=1, fill=True)
    pdf.cell(55, 7, "Estado", border=1, fill=True, ln=True)

    pdf.set_font("Helvetica", "", 9)
    for d in damages:
        pdf.cell(12, 7, str(d.id), border=1)
        pdf.cell(123, 7, d.zona[:68], border=1)
        pdf.cell(55, 7, d.estat, border=1, ln=True)

    if raw.zones_sense_danys:
        pdf.ln(3)
        pdf.set_font("Helvetica", "I", 9)
        pdf.multi_cell(0, 5, "Sin danos apreciables en: " + ", ".join(raw.zones_sense_danys) + ".")

    # Páginas de detalle con vista general + ampliación
    if damages:
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 13)
        pdf.cell(0, 8, "Detalle de los desperfectos", ln=True)
        pdf.ln(2)

        for d in damages:
            if pdf.get_y() > 215:
                pdf.add_page()
            pdf.set_font("Helvetica", "B", 10)
            pdf.cell(0, 6, f"{d.id}. {d.zona}  [{d.estat}]", ln=True)
            pdf.set_font("Helvetica", "", 9)
            pdf.multi_cell(0, 5, d.descripcio)
            y_img = pdf.get_y() + 2
            if d.img_general_path and Path(d.img_general_path).exists():
                pdf.image(d.img_general_path, x=12, y=y_img, w=58, h=44)
            if d.img_zoom_path and Path(d.img_zoom_path).exists():
                pdf.image(d.img_zoom_path, x=76, y=y_img, w=58, h=44)
            pdf.set_y(y_img + 47)

    # Página final de conformidad y firma del cliente
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 13)
    pdf.cell(0, 8, "Conformidad del cliente", ln=True)
    pdf.ln(2)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.multi_cell(
        0, 5.5,
        "El cliente declara haber revisado el vehiculo junto al personal de Rodi Motor Services y esta conforme "
        "con el estado descrito en este informe a la entrada en taller. Cualquier desperfecto no recogido aqui "
        "debera indicarse en el apartado de observaciones antes de firmar."
    )
    pdf.ln(4)
    pdf.cell(0, 6, "[  ] Conforme con el informe       [  ] Conforme con observaciones", ln=True)
    pdf.ln(3)
    pdf.cell(0, 6, "Observaciones:", ln=True)
    pdf.rect(10, pdf.get_y(), 190, 24)
    pdf.ln(30)

    y_sig = pdf.get_y()
    pdf.rect(10, y_sig, 90, 48)
    pdf.rect(110, y_sig, 90, 48)
    pdf.set_font("Helvetica", "B", 9.5)
    pdf.set_xy(12, y_sig + 2)
    pdf.cell(86, 6, "Cliente")
    pdf.set_xy(112, y_sig + 2)
    pdf.cell(86, 6, "Recepcion - Rodi Motor Services")

    pdf.set_font("Helvetica", "", 8.5)
    for offset, label in [(10, "Nombre y apellidos:"), (18, "DNI / NIE:"), (26, "Fecha:"), (34, "Firma:")]:
        pdf.set_xy(12, y_sig + offset)
        pdf.cell(86, 6, label)
        pdf.set_xy(112, y_sig + offset)
        pdf.cell(86, 6, label)

    pdf.output(pdf_path)