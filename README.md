# Rodi Vision

Prototipo de inspección digital de vehículos desarrollado para el reto de **Rodi Motor Services** en la **HackEPS 2026** (Universitat de Lleida).

**Equipo:** Héctor Pueyo Mateo, Iñigo Labrador Orús y Marius Rusu Catalin.

---

## Descripción general

Rodi Vision permite realizar la recepción de un vehículo desde el navegador del móvil en menos de 3 minutos, cubriendo los 5 niveles del reto:

1. **Nivel 1 — Parser determinista de neumáticos (`core/level1.py`):** interpreta el código técnico del flanco (anchura, perfil, construcción, llanta, índice de carga en kg, código de velocidad en km/h, marcajes especiales y antigüedad exacta mediante DOT con alerta a partir de 5 años).
2. **Nivel 2 — Lectura guiada del flanco (`core/level2.py` + `TireScanner.jsx`):** lector en cámara en directo en 3 pasos (Marca/Modelo, Medida e Índices, y DOT) con recorte en cliente sobre el visor guía, compresión JPEG (~50 KB) y fusión acumulativa de campos.
3. **Nivel 3 — Medición de profundidad del dibujo (`core/level3.py`):** estima la profundidad en Interior, Centro y Exterior sin accesorios externos utilizando el testigo legal de desgaste **TWI (1,6 mm)** como referencia de escala integrada, con estabilización matemática en Python y detección de desgaste desigual (`|Interior - Exterior| > 1,0 mm`).
4. **Nivel 4 — Informe de cliente (`core/level4.py` + `ClientReport.jsx`):** evalúa los 4 neumáticos, aplica reglas de sustitución por eje completo, cruza alertas de desgaste/antigüedad y genera el informe PDF directamente en el navegador con `jsPDF` y `jspdf-autotable`.
5. **Nivel 5 — Inspección exterior 360° (`core/level5.py` + `Walkaround360.jsx`):** extrae los fotogramas más nítidos del vídeo 360° mediante varianza Laplaciana (OpenCV), analiza la carrocería en dos fases (lotes paralelos + consolidación), genera recortes anotados (vista general + ampliación), muestra un mapa cenital interactivo con pines numerados, permite comparar Entrada vs. Salida y genera la ficha de entrada en PDF con hoja de conformidad y firma (`FPDF`).

---

## Estructura del proyecto

```text
Rodi-Vision/
├── api/
│   ├── __init__.py
│   └── main.py
├── core/
│   ├── __init__.py
│   ├── level1.py
│   ├── level2.py
│   ├── level3.py
│   ├── level4.py
│   ├── level5.py
│   ├── llm.py
│   └── schemas.py
├── data/
│   ├── flancs/
│   ├── outputs/
│   ├── uploads/
│   └── videos_360/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── ClientReport.jsx
│   │   │   ├── TireScanner.jsx
│   │   │   └── Walkaround360.jsx
│   │   ├── services/
│   │   │   └── api.js
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── tests/
│   └── test_level1.py
├── .env
├── .gitignore
├── evaluate.py
├── pytest.ini
├── README.md
└── requirements.txt
```

---

## Servicios y modelos de IA utilizados

El proyecto utiliza la API de **Google Gemini** (`google-genai`) con salidas estructuradas (`Structured Outputs` mediante esquemas Pydantic y `temperature=0.0`) y cascada de respaldo automática (`core/llm.py`):

- **Nivel 2 (lectura de flanco):** `gemini-3.1-flash-lite` como modelo principal, con respaldo en `gemini-3.5-flash-lite` y `gemini-3.6-flash`.
- **Nivel 3 (profundidad por testigo TWI):** `gemini-3.6-flash` como modelo principal, con respaldo en `gemini-3.5-flash-lite` y `gemini-3.1-flash-lite`.
- **Nivel 5 (inspección 360° de vídeo):** `gemini-3.6-flash` en dos fases (análisis paralelo por lotes de fotogramas y consolidación final), con respaldo en `gemini-3.5-flash-lite` y `gemini-3.1-flash-lite`.

### Otras dependencias principales

- **Backend:** Python 3, FastAPI, Uvicorn, Pydantic v2, OpenCV (`opencv-python`), Pillow, NumPy, FPDF.
- **Frontend:** React 18, Vite 6, Tailwind CSS, `jsPDF`, `jspdf-autotable`.

---

## Instalación y configuración

### 1. Clonar el repositorio y configurar variables de entorno

Crea un archivo `.env` en la raíz del proyecto con tu clave de la API de Gemini:

```env
GEMINI_API_KEY=tu_api_key_aqui
```

### 2. Instalar dependencias del Backend (Python)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### 3. Instalar dependencias del Frontend (Node.js)

```powershell
cd frontend
npm install
cd ..
```

---

## Cómo ejecutar la aplicación

Abre dos terminales en la raíz del proyecto:

### Terminal 1 — Backend (FastAPI)

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn api.main:app --host 0.0.0.0 --port 8000
```

### Terminal 2 — Frontend (Vite)

```powershell
cd frontend
npm run dev -- --host
```

La aplicación quedará disponible en el navegador en `http://localhost:5173` (o a través de HTTPS en red local/túnel para habilitar `getUserMedia` en cámara móvil).

---

## Tests y script de evaluación

Para ejecutar los tests unitarios del Nivel 1:

```powershell
pytest
```

Para ejecutar el script de corrección sobre los niveles 1 a 3:

```powershell
python evaluate.py
```

---

## Endpoints principales de la API

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/health` | Comprobación de estado del servidor |
| `POST` | `/api/level1` | Parseo determinista de código de neumático |
| `POST` | `/api/level2` | Lectura de flanco desde imagen recortada |
| `POST` | `/api/level3` | Medición de profundidad del dibujo (Interior, Centro, Exterior) |
| `POST` | `/api/level4` | Generación del diagnóstico estructurado de los 4 neumáticos |
| `POST` | `/api/level5` | Análisis de vídeo 360° y generación de ficha PDF con evidencias |
| `GET` | `/api/pdf` | Descarga de informes PDF e imágenes anotadas generadas |