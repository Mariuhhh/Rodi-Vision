export const API_URL = "";

const KNOWN_BRANDS = [
  "MICHELIN", "GOODYEAR", "PIRELLI", "BRIDGESTONE", "CONTINENTAL",
  "DUNLOP", "HANKOOK", "NEXEN", "YOKOHAMA", "FIRESTONE",
  "KUMHO", "TOYO", "FALKEN", "BFGOODRICH", "KLEBER", "UNIROYAL"
];

function extractBrand(rawText = "") {
  const upper = rawText.toUpperCase();
  const found = KNOWN_BRANDS.find((b) => upper.includes(b));
  return found ? found.charAt(0) + found.slice(1).toLowerCase() : "";
}

function compressImage(file, maxDim = 960, quality = 0.78) {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith("image/")) {
      resolve(file);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          resolve(new File([blob], "capture.jpg", { type: "image/jpeg" }));
        },
        "image/jpeg",
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export function getFileUrl(filePath) {
  if (!filePath) return null;
  if (filePath.startsWith("http")) return filePath;
  return `${API_URL}/api/pdf?path=${encodeURIComponent(filePath)}`;
}

// Nivel 2: Lectura cercana del flanco (admite capturas parciales)
export async function analyzeSidewall(file) {
  const lightFile = await compressImage(file, 960, 0.78);
  const formData = new FormData();
  formData.append("file", lightFile);

  const res = await fetch(`${API_URL}/api/level2`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error("Error analitzant el flanc");
  const data = await res.json();

  const formattedSize = data.amplada_mm
    ? `${data.amplada_mm}/${data.perfil_pct} ${data.construccio || "R"}${data.llanta_polzades} ${data.index_carrega || ""}${data.codi_velocitat || ""}`.trim()
    : "";

  const detectedAny = Boolean(
    data.marca || data.model || data.amplada_mm || data.dot_raw
  );

  return {
    brand: data.marca || extractBrand(data.codigo_raw),
    model: data.model || "",
    confidence: detectedAny ? "alta" : "baixa",
    parsed: {
      raw_input: formattedSize,
      width_mm: data.amplada_mm,
      aspect_ratio_pct: data.perfil_pct,
      construction: data.construccio,
      rim_diameter_in: data.llanta_polzades,
      load_index: data.index_carrega,
      max_load_kg: data.carrega_max_kg,
      speed_rating: data.codi_velocitat,
      max_speed_kmh: data.velocitat_max_kmh,
      dot_code: data.dot_raw || "",
      dot_week: data.dot_setmana,
      dot_year: data.dot_any,
      age_years: data.antiguitat_anys,
      special_markings: data.marcatges_extra || [],
      valid: Boolean(data.amplada_mm),
    },
  };
}

// Nivel 3: Medición del dibujo en local (Depth Anything V2 + calibración con amplada_mm)
export async function analyzeTread(file, widthMm = null, roiWidthRatio = 0.72) {
  const lightFile = await compressImage(file, 960, 0.82);
  const formData = new FormData();
  formData.append("files", lightFile);
  if (widthMm) {
    formData.append("width_mm", String(widthMm));
  }
  formData.append("roi_width_ratio", String(roiWidthRatio));

  const res = await fetch(`${API_URL}/api/level3`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error("Error analitzant el dibuix");
  const data = await res.json();

  return {
    interior_mm: data.interior_mm,
    center_mm: data.centre_mm,
    exterior_mm: data.exterior_mm,
    min_depth_mm: data.minima_mm,
    confidence: (data.confianca || "Media").toLowerCase(),
    notes: data.desgast_desigual ? "Desgast desigual detectat" : "Desgast uniforme",
  };
}

// Nivel 4: Generación del informe PDF real usando el estado fusionado y editado
export async function generateClientPdf(plate, tires) {
  const posMap = {
    FL: "davanter_esquerre",
    FR: "davanter_dret",
    RL: "posterior_esquerre",
    RR: "posterior_dret",
  };

  const pneumatics = Object.entries(posMap).map(([frontKey, backPos]) => {
    const t = tires[frontKey] || {};
    const sw = t.sidewall;
    const tr = t.tread;

    const specs = sw
      ? {
          marca: sw.brand || null,
          model: sw.model || null,
          codigo_raw:
            `${sw.brand || ""} ${sw.model || ""} ${sw.parsed?.raw_input || ""} ${sw.parsed?.dot_code || ""}`.trim() ||
            "Manual",
          amplada_mm: sw.parsed?.width_mm ?? null,
          perfil_pct: sw.parsed?.aspect_ratio_pct ?? null,
          construccio: sw.parsed?.construction ?? "R",
          llanta_polzades: sw.parsed?.rim_diameter_in ?? null,
          index_carrega: sw.parsed?.load_index ?? null,
          carrega_max_kg: sw.parsed?.max_load_kg ?? null,
          codi_velocitat: sw.parsed?.speed_rating ?? null,
          velocitat_max_kmh: sw.parsed?.max_speed_kmh ?? null,
          dot_raw: sw.parsed?.dot_code || null,
          dot_setmana: sw.parsed?.dot_week ?? null,
          dot_any: sw.parsed?.dot_year ?? null,
          antiguitat_anys: sw.parsed?.age_years ?? null,
          avis_envelliment: (sw.parsed?.age_years ?? 0) >= 5,
          marcatges_extra: sw.parsed?.special_markings || [],
        }
      : null;

    let dibuix = null;
    if (tr && tr.min_depth_mm != null) {
      const i = tr.interior_mm ?? tr.min_depth_mm;
      const c = tr.center_mm ?? tr.min_depth_mm;
      const e = tr.exterior_mm ?? tr.min_depth_mm;
      const min = tr.min_depth_mm;
      const estat =
        min < 1.6 ? "illegal" : min < 3.0 ? "canviar" : min <= 4.0 ? "planificar" : "correcte";

      dibuix = {
        interior_mm: i,
        centre_mm: c,
        exterior_mm: e,
        mitjana_mm: Number(((i + c + e) / 3).toFixed(2)),
        minima_mm: min,
        estat,
        desgast_desigual: Math.abs(i - e) > 1.0,
        confianca: "Alta",
      };
    }

    return { posicio: backPos, specs, dibuix };
  });

  const res = await fetch(`${API_URL}/api/level4`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ matricula: plate || null, pneumatics }),
  });
  if (!res.ok) throw new Error("Error generant el PDF de pneumàtics");
  return res.json();
}

// Nivel 5: Análisis vídeo 360°
export async function analyzeWalkaround(videoFile) {
  const formData = new FormData();
  formData.append("file", videoFile);

  const res = await fetch(`${API_URL}/api/level5`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) throw new Error("Error analitzant el vídeo 360°");
  const data = await res.json();

  return {
    plate: data.matricula,
    vehicle_model: data.vehicle,
    color: data.color,
    conditions: "Inspecció digital 360°",
    summary: data.resum,
    no_damage_zones: Array.isArray(data.zones_sense_danys)
      ? data.zones_sense_danys.join(", ")
      : data.zones_sense_danys || "",
    damages: (data.desperfectes || []).map((d) => ({
      id: d.id,
      zone: d.zona,
      description: d.descripcio,
      status: d.estat,
      timestamp_sec: d.timestamp_seg,
      image_general_path: d.img_general_path,
      image_zoom_path: d.img_zoom_path,
    })),
    pdf_path: data.pdf_path,
  };
}