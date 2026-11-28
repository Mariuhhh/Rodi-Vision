import io
import os
import sys
from typing import Any, List, Type
from PIL import Image
from dotenv import load_dotenv
from pydantic import BaseModel
from google import genai
from google.genai import types
from google.genai.errors import APIError

load_dotenv()

CANDIDATE_MODELS = [
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-3.6-flash",
]


def _optimize_contents(contents: List[Any]) -> List[Any]:
    image_count = sum(1 for item in contents if isinstance(item, Image.Image))
    max_size = 640 if image_count > 3 else 1100
    jpeg_quality = 65 if image_count > 3 else 75

    optimized = []
    for item in contents:
        if isinstance(item, Image.Image):
            img = item.convert("RGB")
            img.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
            optimized.append(
                types.Part.from_bytes(data=buf.getvalue(), mime_type="image/jpeg")
            )
        else:
            optimized.append(item)
    return optimized


def call_gemini_structured(
    contents: List[Any],
    schema: Type[BaseModel],
    models: List[str] = CANDIDATE_MODELS,
    timeout_ms: int = 12000,
) -> BaseModel:
    prepared_contents = _optimize_contents(contents)
    http_opts = {"timeout": timeout_ms}
    if hasattr(types, "HttpRetryOptions"):
        http_opts["retry_options"] = types.HttpRetryOptions(attempts=1)

    client = genai.Client(
        api_key=os.getenv("GEMINI_API_KEY"),
        http_options=types.HttpOptions(**http_opts),
    )
    last_error = None

    for model_name in models:
        print(f"[IA] Consultando {model_name}...", file=sys.stderr, flush=True)
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prepared_contents,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=schema,
                    temperature=0.0,
                ),
            )
            return schema.model_validate_json(response.text)
        except APIError as e:
            last_error = e
            print(f"[IA] Error {getattr(e, 'code', '')} en {model_name}, saltando...", file=sys.stderr, flush=True)
        except Exception as e:
            last_error = e
            print(f"[IA] Fallo rápido en {model_name}: {e}", file=sys.stderr, flush=True)

    raise RuntimeError(f"Todos los modelos fallaron. Último error: {last_error}")