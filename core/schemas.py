from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class TireSpecs(BaseModel):
    marca: Optional[str] = Field(None, description="Marca del fabricante, ej. Goodyear, Michelin, Nexen")
    model: Optional[str] = Field(None, description="Modelo comercial del neumático, ej. EfficientGrip, Primacy 4")
    codigo_raw: str = Field(..., description="Texto completo leído del neumático")
    amplada_mm: Optional[int] = Field(None, description="Anchura en mm, ej. 205")
    perfil_pct: Optional[int] = Field(None, description="Perfil en %, ej. 55")
    construccio: Optional[str] = Field(None, description="Tipo de construcción, ej. R")
    llanta_polzades: Optional[int] = Field(None, description="Diámetro llanta en pulgadas, ej. 16")
    index_carrega: Optional[int] = Field(None, description="Índice numérico de carga, ej. 91")
    carrega_max_kg: Optional[int] = Field(None, description="Carga máxima en kg por neumático")
    codi_velocitat: Optional[str] = Field(None, description="Letra de velocidad máxima, ej. V")
    velocitat_max_kmh: Optional[int] = Field(None, description="Velocidad máxima en km/h")
    dot_raw: Optional[str] = Field(None, description="Código DOT completo, ej. 4B2X 3423")
    dot_setmana: Optional[int] = Field(None, description="Semana de fabricación (1-53)")
    dot_any: Optional[int] = Field(None, description="Año de fabricación, ej. 2023")
    antiguitat_anys: Optional[int] = Field(None, description="Años desde fabricación hasta 2026")
    avis_envelliment: bool = Field(False, description="True si tiene 5 o más años")
    marcatges_extra: List[str] = Field(default_factory=list, description="M+S, TUBELESS, XL, etc.")


class TreadMeasurement(BaseModel):
    interior_mm: float = Field(..., description="Profundidad zona interior en mm")
    centre_mm: float = Field(..., description="Profundidad zona central en mm")
    exterior_mm: float = Field(..., description="Profundidad zona exterior en mm")
    mitjana_mm: float = Field(..., description="Media de las 3 zonas en mm")
    minima_mm: float = Field(..., description="Valor mínimo medido en mm")
    estat: Literal["illegal", "canviar", "planificar", "correcte"]
    desgast_desigual: bool = Field(False, description="True si diferencia interior-exterior > 1.0 mm")
    confianca: Literal["Alta", "Media", "Baja"] = "Media"


class SingleTireInspection(BaseModel):
    posicio: Literal["davanter_esquerre", "davanter_dret", "posterior_esquerre", "posterior_dret"]
    specs: Optional[TireSpecs] = None
    dibuix: Optional[TreadMeasurement] = None


class ClientTireReport(BaseModel):
    matricula: Optional[str] = None
    pneumatics: List[SingleTireInspection]
    estat_global: Literal["illegal", "canviar", "planificar", "correcte"]
    recomanacions: List[str]
    pdf_path: Optional[str] = None


class VehicleDamage(BaseModel):
    id: int
    zona: str
    descripcio: str
    confianca: Literal["Alta", "Media", "Baja"]
    estat: Literal["Confirmado", "Pendiente de verificar"]
    timestamp_seg: Optional[float] = None
    bbox_norm: Optional[List[int]] = Field(None, description="[ymin, xmin, ymax, xmax] de 0 a 1000")
    img_general_path: Optional[str] = None
    img_zoom_path: Optional[str] = None


class Vehicle360Report(BaseModel):
    matricula: str
    vehicle: str
    color: str
    resum: str
    desperfectes: List[VehicleDamage]
    zones_sense_danys: List[str]
    pdf_path: Optional[str] = None