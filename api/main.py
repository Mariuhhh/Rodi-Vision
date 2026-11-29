import shutil
import uuid
from pathlib import Path
from typing import List, Optional
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from core.schemas import ClientTireReport, SingleTireInspection, TireSpecs, TreadMeasurement, Vehicle360Report
from core.level1 import parse_tire_code
from core.level2 import read_tire_sidewall
from core.level3 import measure_tread_depth
from core.level4 import build_client_tire_report
from core.level5 import analyze_360_video

app = FastAPI(title="Rodi Vision API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = Path("data/uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _save_upload(upload: UploadFile) -> Path:
    ext = Path(upload.filename or "file.bin").suffix or ".bin"
    dest = UPLOAD_DIR / f"{uuid.uuid4().hex}{ext}"
    with dest.open("wb") as buffer:
        shutil.copyfileobj(upload.file, buffer)
    return dest


class CodeRequest(BaseModel):
    codigo: str


class ReportRequest(BaseModel):
    matricula: Optional[str] = None
    pneumatics: List[SingleTireInspection]


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/api/level1", response_model=TireSpecs)
def api_level1(req: CodeRequest):
    return parse_tire_code(req.codigo)


@app.post("/api/level2", response_model=TireSpecs)
def api_level2(file: UploadFile = File(...)):
    saved = _save_upload(file)
    return read_tire_sidewall(str(saved))


@app.post("/api/level3", response_model=TreadMeasurement)
def api_level3(
    files: List[UploadFile] = File(...),
    width_mm: Optional[int] = Form(None),
    roi_width_ratio: float = Form(0.72),
):
    saved_paths = [str(_save_upload(f)) for f in files]
    return measure_tread_depth(
        saved_paths,
        width_mm=width_mm,
        roi_width_ratio=roi_width_ratio,
    )

@app.post("/api/level4", response_model=ClientTireReport)
def api_level4(req: ReportRequest):
    return build_client_tire_report(req.pneumatics, matricula=req.matricula)


@app.post("/api/level5", response_model=Vehicle360Report)
def api_level5(file: UploadFile = File(...)):
    saved = _save_upload(file)
    return analyze_360_video(str(saved))


@app.get("/api/pdf")
def get_pdf(path: str):
    pdf_path = Path(path)
    if not pdf_path.exists():
        return {"error": "Archivo no encontrado"}
    ext = pdf_path.suffix.lower()
    media_types = {
        ".pdf": "application/pdf",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
    }
    media_type = media_types.get(ext, "application/octet-stream")
    return FileResponse(path=str(pdf_path), media_type=media_type, filename=pdf_path.name)