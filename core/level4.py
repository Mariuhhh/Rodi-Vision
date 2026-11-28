from datetime import datetime
from pathlib import Path
from typing import List, Optional
from fpdf import FPDF

from core.schemas import ClientTireReport, SingleTireInspection

SEVERITY_ORDER = {"illegal": 0, "canviar": 1, "planificar": 2, "correcte": 3}

POSITION_LABELS = {
    "davanter_esquerre": "Davanter esquerre",
    "davanter_dret": "Davanter dret",
    "posterior_esquerre": "Posterior esquerre",
    "posterior_dret": "Posterior dret",
}

STATUS_LABELS = {
    "illegal": "IL-LEGAL (< 1,6 mm)",
    "canviar": "CANVIAR (1,6 - 3,0 mm)",
    "planificar": "PLANIFICAR (3,0 - 4,0 mm)",
    "correcte": "CORRECTE (> 4,0 mm)",
}


def build_client_tire_report(
    pneumatics: List[SingleTireInspection],
    matricula: Optional[str] = None,
    output_dir: str = "data/outputs",
) -> ClientTireReport:
    worst_state = "correcte"
    for tire in pneumatics:
        if tire.dibuix and SEVERITY_ORDER[tire.dibuix.estat] < SEVERITY_ORDER[worst_state]:
            worst_state = tire.dibuix.estat

    by_pos = {t.posicio: t for t in pneumatics}
    recomanacions: List[str] = []

    # Comprobación por eje (regla de taller Rodi)
    front_states = [
        by_pos[p].dibuix.estat
        for p in ("davanter_esquerre", "davanter_dret")
        if p in by_pos and by_pos[p].dibuix
    ]
    rear_states = [
        by_pos[p].dibuix.estat
        for p in ("posterior_esquerre", "posterior_dret")
        if p in by_pos and by_pos[p].dibuix
    ]

    if any(s in {"illegal", "canviar"} for s in front_states):
        recomanacions.append("Recomanacio urgent: canviar l'eix davanter complet.")
    elif any(s == "planificar" for s in front_states):
        recomanacions.append("Planificar proximament la substitucio de l'eix davanter.")

    if any(s in {"illegal", "canviar"} for s in rear_states):
        recomanacions.append("Recomanacio urgent: canviar l'eix posterior complet.")
    elif any(s == "planificar" for s in rear_states):
        recomanacions.append("Planificar proximament la substitucio de l'eix posterior.")

    # Desgaste irregular y antigüedad DOT
    for tire in pneumatics:
        label = POSITION_LABELS.get(tire.posicio, tire.posicio)
        if tire.dibuix and tire.dibuix.desgast_desigual:
            recomanacions.append(
                f"Desgast irregular a {label} (dif. > 1,0 mm): es recomana revisar l'alineacio / paral-lel."
            )
        if tire.specs and tire.specs.avis_envelliment:
            recomanacions.append(
                f"Pneumatic {label} amb {tire.specs.antiguitat_anys} anys (DOT {tire.specs.dot_raw}): revisar possible cristallitzacio."
            )

    if not recomanacions:
        recomanacions.append("Tots els pneumatics estan en bon estat. Revisar pressions periodicament.")

    Path(output_dir).mkdir(parents=True, exist_ok=True)
    plate_slug = (matricula or "VEHICLE").replace(" ", "_")
    pdf_file = Path(output_dir) / f"informe_pneumatics_{plate_slug}.pdf"

    _render_tire_pdf(
        pdf_path=str(pdf_file),
        matricula=matricula or "No especificada",
        pneumatics=pneumatics,
        estat_global=worst_state,
        recomanacions=recomanacions,
    )

    return ClientTireReport(
        matricula=matricula,
        pneumatics=pneumatics,
        estat_global=worst_state,
        recomanacions=recomanacions,
        pdf_path=str(pdf_file),
    )


def _render_tire_pdf(
    pdf_path: str,
    matricula: str,
    pneumatics: List[SingleTireInspection],
    estat_global: str,
    recomanacions: List[str],
) -> None:
    pdf = FPDF()
    pdf.add_page()

    # Cabecera estilo Rodi Motor Services
    pdf.set_fill_color(30, 30, 30)
    pdf.rect(0, 0, 210, 28, style="F")
    pdf.set_text_color(255, 209, 0)
    pdf.set_font("Helvetica", "B", 16)
    pdf.set_xy(12, 8)
    pdf.cell(0, 8, "RODI MOTOR SERVICES - INFORME DE PNEUMATICS", ln=True)

    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "", 10)
    pdf.set_x(12)
    pdf.cell(0, 6, f"Matricula: {matricula}   |   Data: {datetime.now().strftime('%d/%m/%Y %H:%M')}", ln=True)

    pdf.set_text_color(20, 20, 20)
    pdf.ln(12)

    # Estado global
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, f"Estat general: {STATUS_LABELS.get(estat_global, estat_global.upper())}", ln=True)
    pdf.ln(3)

    # Tabla de los 4 neumáticos
    pdf.set_fill_color(240, 240, 240)
    pdf.set_font("Helvetica", "B", 9)
    headers = [("Posicio", 42), ("Mida / DOT", 52), ("Int / Cen / Ext (mm)", 46), ("Estat", 50)]
    for title, w in headers:
        pdf.cell(w, 8, title, border=1, fill=True)
    pdf.ln()

    pdf.set_font("Helvetica", "", 9)
    for tire in pneumatics:
        pos_txt = POSITION_LABELS.get(tire.posicio, tire.posicio)
        if tire.specs and tire.specs.amplada_mm:
            spec_txt = f"{tire.specs.amplada_mm}/{tire.specs.perfil_pct} R{tire.specs.llanta_polzades} ({tire.specs.dot_raw or '-'})"
        else:
            spec_txt = tire.specs.codigo_raw[:24] if tire.specs else "Lectura manual"

        if tire.dibuix:
            depth_txt = f"{tire.dibuix.interior_mm:.1f} / {tire.dibuix.centre_mm:.1f} / {tire.dibuix.exterior_mm:.1f}"
            stat_txt = STATUS_LABELS.get(tire.dibuix.estat, tire.dibuix.estat)
        else:
            depth_txt = "- / - / -"
            stat_txt = "No mesurat"

        pdf.cell(42, 8, pos_txt, border=1)
        pdf.cell(52, 8, spec_txt, border=1)
        pdf.cell(46, 8, depth_txt, border=1)
        pdf.cell(50, 8, stat_txt, border=1)
        pdf.ln()

    pdf.ln(6)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 8, "Recomanacions del taller:", ln=True)
    pdf.set_font("Helvetica", "", 10)
    for rec in recomanacions:
        pdf.multi_cell(0, 6, f"- {rec}")

    pdf.output(pdf_path)