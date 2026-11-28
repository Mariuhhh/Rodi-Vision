import { useEffect, useRef, useState } from "react";
import { analyzeSidewall, analyzeTread } from "../services/api";

const POSITIONS = [
  { key: "FL", short: "DAV. ESQ.", axis: "Eix Davanter" },
  { key: "FR", short: "DAV. DRET", axis: "Eix Davanter" },
  { key: "RL", short: "POST. ESQ.", axis: "Eix Posterior" },
  { key: "RR", short: "POST. DRET", axis: "Eix Posterior" },
];

const SCAN_STEPS = [
  {
    id: "brand",
    short: "Marca",
    title: "Pas 1/3 · Marca i Model",
    hint: "Enquadra les lletres grans del fabricant (ex. Goodyear, Nexen)",
    boxClass: "w-[86%] h-28",
    badgeText: "ZONA MARCA I MODEL",
  },
  {
    id: "size",
    short: "Mida",
    title: "Pas 2/3 · Mida i Índexs",
    hint: "Enquadra la mesura completa (ex. 205/55 R16 91V)",
    boxClass: "w-[88%] h-24",
    badgeText: "ZONA MIDA (AAA/PP RLL)",
  },
  {
    id: "dot",
    short: "DOT",
    title: "Pas 3/3 · Codi DOT",
    hint: "Acosta el mòbil a l'òval de 4 dígits (ex. 3423 / 1624)",
    boxClass: "w-56 h-24",
    badgeText: "ÒVAL DOT (WWYY)",
  },
];

const TREAD_ROI_WIDTH_RATIO = 0.72;

function getTreadBadge(minMm) {
  if (minMm === null || minMm === undefined || Number.isNaN(minMm)) return null;
  if (minMm < 1.6) return { label: "IL·LEGAL (<1.6 mm)", cls: "bg-red-600 text-white" };
  if (minMm < 3.0) return { label: "CANVIAR (1.6–3 mm)", cls: "bg-orange-500 text-white" };
  if (minMm < 4.0) return { label: "PLANIFICAR (3–4 mm)", cls: "bg-yellow-400 text-slate-900" };
  return { label: "CORRECTE (>4 mm)", cls: "bg-emerald-600 text-white" };
}

function getStepStatus(sw, stepId) {
  if (!sw) return false;
  if (stepId === "brand") return Boolean(sw.brand?.trim() || sw.model?.trim());
  if (stepId === "size") return Boolean(sw.parsed?.raw_input?.trim() || sw.parsed?.width_mm);
  if (stepId === "dot") return Boolean(sw.parsed?.age_years != null || sw.parsed?.dot_code?.trim());
  return false;
}

function getNextPendingStep(sw) {
  const idx = SCAN_STEPS.findIndex((s) => !getStepStatus(sw, s.id));
  return idx === -1 ? 2 : idx;
}

function mergeSidewallData(prevSw, newSw) {
  if (!prevSw) {
    return { ...newSw, scansCount: 1 };
  }

  const prevP = prevSw.parsed || {};
  const newP = newSw.parsed || {};

  const pick = (newVal, prevVal) =>
    newVal !== null && newVal !== undefined && newVal !== "" ? newVal : prevVal;

  const keepPrevDot = prevP.age_years != null && newP.age_years == null;

  const mergedParsed = {
    ...prevP,
    raw_input: pick(newP.raw_input, prevP.raw_input),
    width_mm: pick(newP.width_mm, prevP.width_mm),
    aspect_ratio_pct: pick(newP.aspect_ratio_pct, prevP.aspect_ratio_pct),
    construction: pick(newP.construction, prevP.construction),
    rim_diameter_in: pick(newP.rim_diameter_in, prevP.rim_diameter_in),
    load_index: pick(newP.load_index, prevP.load_index),
    max_load_kg: pick(newP.max_load_kg, prevP.max_load_kg),
    speed_rating: pick(newP.speed_rating, prevP.speed_rating),
    max_speed_kmh: pick(newP.max_speed_kmh, prevP.max_speed_kmh),
    dot_code: keepPrevDot ? prevP.dot_code : pick(newP.dot_code, prevP.dot_code),
    dot_week: pick(newP.dot_week, prevP.dot_week),
    dot_year: pick(newP.dot_year, prevP.dot_year),
    age_years: pick(newP.age_years, prevP.age_years),
    special_markings: Array.from(
      new Set([...(prevP.special_markings || []), ...(newP.special_markings || [])])
    ),
  };
  mergedParsed.valid = Boolean(mergedParsed.width_mm || mergedParsed.raw_input);

  return {
    ...prevSw,
    brand: pick(newSw.brand?.trim(), prevSw.brand),
    model: pick(newSw.model?.trim(), prevSw.model),
    confidence:
      prevSw.confidence === "alta" || newSw.confidence === "alta"
        ? "alta"
        : newSw.confidence || prevSw.confidence,
    scansCount: (prevSw.scansCount || 1) + 1,
    parsed: mergedParsed,
  };
}

export default function TireScanner({ tires, setTires, onGoToReport }) {
  const [selected, setSelected] = useState("FL");
  const [activeStep, setActiveStep] = useState(0);
  const [loadingSidewall, setLoadingSidewall] = useState(false);
  const [loadingTread, setLoadingTread] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // cameraMode: null | "sidewall" | "tread"
  const [cameraMode, setCameraMode] = useState(null);
  const [cameraError, setCameraError] = useState("");
  const [cameraToast, setCameraToast] = useState("");
  const videoRef = useRef(null);
  const guideBoxRef = useRef(null);
  const streamRef = useRef(null);

  const current = tires[selected];
  const step = SCAN_STEPS[activeStep] || SCAN_STEPS[0];
  const detectedWidthMm = current.sidewall?.parsed?.width_mm || null;

  useEffect(() => {
    setError("");
    setStatusMsg("");
    setActiveStep(getNextPendingStep(tires[selected]?.sidewall));
  }, [selected]);

  // Obrir/tancar la càmera en directe quan canvia cameraMode
  useEffect(() => {
    if (!cameraMode) return;

    let cancelled = false;
    setCameraError("");
    setCameraToast("");

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "El navegador bloqueja la càmera en directe perquè la web no està en HTTPS. Obre-la amb https:// o fes servir 'Pujar de galeria'."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch (err) {
        setCameraError(
          "No s'ha pogut accedir a la càmera. Revisa els permisos del navegador o puja una foto de la galeria."
        );
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [cameraMode]);

  const updateTire = (pos, patch) => {
    setTires((prev) => ({
      ...prev,
      [pos]: { ...prev[pos], ...patch },
    }));
  };

  const clearCurrentTire = () => {
    setError("");
    setStatusMsg("");
    setActiveStep(0);
    updateTire(selected, { sidewall: null, tread: null });
  };

  const processSidewallFile = async (file, fromLiveCamera = false) => {
    setError("");
    setStatusMsg("");
    if (fromLiveCamera) setCameraToast("");
    setLoadingSidewall(true);

    try {
      const data = await analyzeSidewall(file);
      const nextSw = mergeSidewallData(current.sidewall, data);
      updateTire(selected, { sidewall: nextSw });

      const stepDone = getStepStatus(nextSw, step.id);
      const allDone = SCAN_STEPS.every((s) => getStepStatus(nextSw, s.id));

      if (allDone) {
        const msg = "Lectura del flanc completada (Marca, Mida i DOT).";
        setStatusMsg(msg);
        if (fromLiveCamera) {
          setCameraToast(msg);
          setTimeout(() => setCameraMode(null), 900);
        }
      } else if (stepDone && activeStep < SCAN_STEPS.length - 1) {
        const nextIdx = getNextPendingStep(nextSw);
        const targetIdx = nextIdx > activeStep ? nextIdx : activeStep + 1;
        setActiveStep(targetIdx);
        const msg = `${step.short} detectat! Ara enfoca: ${SCAN_STEPS[targetIdx].short}.`;
        setStatusMsg(msg);
        if (fromLiveCamera) setCameraToast(msg);
      } else if (stepDone) {
        const msg = `${step.short} detectat.`;
        setStatusMsg(msg);
        if (fromLiveCamera) setCameraToast(msg);
      } else {
        const msg = `No s'ha llegit clarament (${step.short}). Apropa una mica més o toca 'Saltar'.`;
        if (fromLiveCamera) setCameraToast(msg);
        else setStatusMsg(msg);
      }
    } catch (err) {
      const msg = "Error de lectura. Apropa la càmera amb bona llum o edita a mà.";
      if (fromLiveCamera) setCameraToast(msg);
      else setError(msg);
    } finally {
      setLoadingSidewall(false);
    }
  };

  const processTreadFile = async (file, fromLiveCamera = false) => {
    setError("");
    setStatusMsg("");
    if (fromLiveCamera) setCameraToast("");
    setLoadingTread(true);

    try {
      const data = await analyzeTread(file, detectedWidthMm, TREAD_ROI_WIDTH_RATIO);
      updateTire(selected, { tread: data });
      const msg = `Dibuix mesurat: mínim ${data.min_depth_mm.toFixed(1)} mm (${
        detectedWidthMm ? `calibrat amb ${detectedWidthMm} mm` : "amplada 205 mm per defecte"
      }).`;
      setStatusMsg(msg);
      if (fromLiveCamera) {
        setCameraToast(msg);
        setTimeout(() => setCameraMode(null), 900);
      }
    } catch (err) {
      const msg = "No s'ha pogut mesurar el dibuix. Prova amb més llum o edita els mm a mà.";
      if (fromLiveCamera) setCameraToast(msg);
      else setError(msg);
    } finally {
      setLoadingTread(false);
    }
  };

  // Captura del Flanc: retalla el rectangle groc discontinu
  const captureSidewallFromCamera = () => {
    const video = videoRef.current;
    const box = guideBoxRef.current;
    if (!video || !box || !video.videoWidth || !video.videoHeight) return;

    const vRect = video.getBoundingClientRect();
    const bRect = box.getBoundingClientRect();
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    const scale = Math.max(vRect.width / vw, vRect.height / vh);
    const offsetX = (vw * scale - vRect.width) / 2;
    const offsetY = (vh * scale - vRect.height) / 2;

    let sx = (bRect.left - vRect.left + offsetX) / scale;
    let sy = (bRect.top - vRect.top + offsetY) / scale;
    let sw = bRect.width / scale;
    let sh = bRect.height / scale;

    const padX = sw * 0.15;
    const padY = sh * 0.2;
    sx = Math.max(0, sx - padX);
    sy = Math.max(0, sy - padY);
    sw = Math.min(vw - sx, sw + padX * 2);
    sh = Math.min(vh - sy, sh + padY * 2);

    const maxOutWidth = 960;
    const outScale = sw > maxOutWidth ? maxOutWidth / sw : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sw * outScale);
    canvas.height = Math.round(sh * outScale);

    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `scan_${step.id}.jpg`, { type: "image/jpeg" });
        processSidewallFile(file, true);
      },
      "image/jpeg",
      0.85
    );
  };

  // Captura del Dibuix: retalla exactament el viewport visible perquè el 72% coincideixi amb les 2 línies
  const captureTreadFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const vRect = video.getBoundingClientRect();
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    const scale = Math.max(vRect.width / vw, vRect.height / vh);
    const offsetX = (vw * scale - vRect.width) / 2;
    const offsetY = (vh * scale - vRect.height) / 2;

    const sx = offsetX / scale;
    const sy = offsetY / scale;
    const sw = vRect.width / scale;
    const sh = vRect.height / scale;

    const maxOutDim = 960;
    const outScale = Math.max(sw, sh) > maxOutDim ? maxOutDim / Math.max(sw, sh) : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sw * outScale);
    canvas.height = Math.round(sh * outScale);

    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], "tread_depth.jpg", { type: "image/jpeg" });
        processTreadFile(file, true);
      },
      "image/jpeg",
      0.85
    );
  };

  const handleSidewallFileInput = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processSidewallFile(file, false);
    e.target.value = "";
  };

  const handleTreadFileInput = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processTreadFile(file, false);
    e.target.value = "";
  };

  const initManualSidewall = () => {
    updateTire(selected, {
      sidewall: {
        brand: "",
        model: "",
        confidence: "manual",
        scansCount: 0,
        parsed: {
          raw_input: "",
          width_mm: null,
          aspect_ratio_pct: null,
          rim_diameter_in: null,
          load_index: null,
          speed_rating: "",
          dot_code: "",
          dot_week: null,
          dot_year: null,
          age_years: null,
          special_markings: [],
          valid: true,
        },
      },
    });
  };

  const updateSidewallField = (field, value, isParsed = false) => {
    const sw = current.sidewall;
    if (!sw) return;
    if (isParsed) {
      updateTire(selected, {
        sidewall: { ...sw, parsed: { ...sw.parsed, [field]: value } },
      });
    } else {
      updateTire(selected, {
        sidewall: { ...sw, [field]: value },
      });
    }
  };

  const updateTreadField = (field, rawVal) => {
    const num = rawVal === "" ? null : parseFloat(rawVal);
    const nextTread = {
      interior_mm: null,
      center_mm: null,
      exterior_mm: null,
      confidence: "manual",
      notes: "",
      ...(current.tread || {}),
      [field]: Number.isNaN(num) ? null : num,
    };
    const vals = [nextTread.interior_mm, nextTread.center_mm, nextTread.exterior_mm].filter(
      (v) => typeof v === "number" && !Number.isNaN(v)
    );
    nextTread.min_depth_mm = vals.length ? Math.min(...vals) : null;
    updateTire(selected, { tread: nextTread });
  };

  const badge = getTreadBadge(current.tread?.min_depth_mm);
  const isBusy = loadingSidewall || loadingTread;

  return (
    <div className="space-y-4">
      {/* MODAL DE CÀMERA EN DIRECTE (FLANC O DIBUIX) */}
      {cameraMode && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col">
          {/* Capçalera */}
          <div className="relative z-20 bg-black/80 px-4 pt-4 pb-3 space-y-2.5 border-b border-white/10">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-rodi-yellow">
                  {current.label} ·{" "}
                  {cameraMode === "sidewall" ? "Lector Flanc" : "Escàner 3D Profunditat"}
                </div>
                <div className="text-sm font-extrabold text-white">
                  {cameraMode === "sidewall"
                    ? step.title
                    : `Calibració automàtica (${detectedWidthMm ? `${detectedWidthMm} mm` : "205 mm per defecte"})`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCameraMode(null)}
                className="w-8 h-8 rounded-full bg-white/15 text-white font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            {cameraMode === "sidewall" && (
              <div className="grid grid-cols-3 gap-1.5">
                {SCAN_STEPS.map((s, idx) => {
                  const done = getStepStatus(current.sidewall, s.id);
                  const isCurrent = idx === activeStep;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setCameraToast("");
                        setActiveStep(idx);
                      }}
                      className={`py-1 rounded-md text-[11px] font-extrabold border transition-all ${
                        isCurrent
                          ? "bg-rodi-yellow text-rodi-dark border-rodi-yellow"
                          : done
                          ? "bg-emerald-600/80 text-white border-emerald-400"
                          : "bg-white/10 text-slate-300 border-white/20"
                      }`}
                    >
                      {done ? "✓ " : `${idx + 1}. `}
                      {s.short}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Àrea de vídeo + guies */}
          <div className="relative flex-1 overflow-hidden bg-slate-950 flex items-center justify-center">
            {cameraError ? (
              <div className="p-6 text-center space-y-3 max-w-xs">
                <p className="text-xs text-red-300 font-medium leading-relaxed">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => setCameraMode(null)}
                  className="px-4 py-2 rounded-lg bg-rodi-yellow text-rodi-dark font-extrabold text-xs"
                >
                  Tornar enrere
                </button>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="absolute inset-0 w-full h-full object-cover"
                />

                {cameraMode === "sidewall" ? (
                  /* GUIA FLANC: Rectangle horitzontal discontinu */
                  <div className="relative z-10 w-full flex flex-col items-center px-4 pointer-events-none">
                    <span className="mb-2 px-2.5 py-0.5 rounded-full bg-rodi-yellow text-rodi-dark text-[10px] font-black tracking-wider uppercase shadow">
                      {step.badgeText}
                    </span>

                    <div
                      ref={guideBoxRef}
                      className={`${step.boxClass} rounded-xl border-[3px] border-dashed border-rodi-yellow transition-all duration-200 flex items-center justify-center`}
                      style={{ boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.62)" }}
                    >
                      {loadingSidewall && (
                        <div className="bg-black/70 px-3 py-1.5 rounded-lg flex items-center gap-2">
                          <div className="w-4 h-4 border-2 border-rodi-yellow border-t-transparent rounded-full animate-spin" />
                          <span className="text-xs font-extrabold text-rodi-yellow">
                            Llegint...
                          </span>
                        </div>
                      )}
                    </div>

                    <p className="mt-3 text-center text-xs font-semibold text-white bg-black/60 px-3 py-1.5 rounded-lg max-w-xs">
                      {step.hint}
                    </p>

                    {cameraToast && (
                      <div className="mt-2 bg-emerald-600/95 text-white text-xs font-bold px-3 py-1.5 rounded-lg shadow">
                        {cameraToast}
                      </div>
                    )}
                  </div>
                ) : (
                  /* GUIA DIBUIX: 2 línies verticals discontínues al 72% per alinear les vores del pneumàtic */
                  /* GUIA DIBUIX: Mira enfocada al testimoni TWI (1.6 mm) a 35°-45° */
                  <div className="relative z-10 w-full flex flex-col items-center px-4 pointer-events-none">
                    <span className="mb-2 px-2.5 py-0.5 rounded-full bg-rodi-yellow text-rodi-dark text-[10px] font-black tracking-wider uppercase shadow">
                      ENFOCA EL TESTIMONI TWI (1.6 MM) · ANGLE 35°–45°
                    </span>

                    <div
                      className="w-[82%] h-52 rounded-2xl border-[3px] border-dashed border-rodi-yellow flex flex-col items-center justify-center relative"
                      style={{ boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)" }}
                    >
                      {loadingTread ? (
                        <div className="bg-black/75 px-3 py-1.5 rounded-lg flex items-center gap-2">
                          <div className="w-4 h-4 border-2 border-rodi-yellow border-t-transparent rounded-full animate-spin" />
                          <span className="text-xs font-extrabold text-rodi-yellow">
                            Analitzant TWI...
                          </span>
                        </div>
                      ) : (
                        <div className="w-12 h-12 rounded-full border-2 border-white/80 flex items-center justify-center">
                          <div className="w-2 h-2 rounded-full bg-rodi-yellow" />
                        </div>
                      )}
                    </div>

                    <p className="mt-3 text-center text-xs font-semibold text-white bg-black/70 px-3 py-1.5 rounded-lg max-w-xs">
                      Inclina el mòbil a 35°–45° mirant dins del solc amb el pont TWI ben il·luminat (10–15 cm).
                    </p>

                    {cameraToast && (
                      <div className="mt-2 bg-emerald-600/95 text-white text-xs font-bold px-3 py-1.5 rounded-lg shadow">
                        {cameraToast}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Barra inferior */}
          {!cameraError && (
            <div className="relative z-20 bg-black/90 px-4 py-4 flex items-center justify-between gap-3 border-t border-white/10">
              {cameraMode === "sidewall" && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setCameraToast("");
                    setActiveStep((prev) => (prev + 1) % SCAN_STEPS.length);
                  }}
                  className="px-3.5 py-3 rounded-xl bg-white/10 text-white text-xs font-bold"
                >
                  Saltar →
                </button>
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={
                  cameraMode === "sidewall" ? captureSidewallFromCamera : captureTreadFromCamera
                }
                className={`flex-1 py-3.5 rounded-xl font-black text-sm shadow-lg transition-all ${
                  isBusy
                    ? "bg-slate-600 text-slate-300"
                    : "bg-rodi-yellow text-rodi-dark active:scale-95"
                }`}
              >
                {isBusy
                  ? "Processant..."
                  : cameraMode === "sidewall"
                  ? `📷 Capturar ${step.short}`
                  : "📏 Mesurar Profunditat 3D"}
              </button>

              <button
                type="button"
                onClick={() => setCameraMode(null)}
                className="px-3.5 py-3 rounded-xl bg-emerald-600 text-white text-xs font-extrabold"
              >
                Fet
              </button>
            </div>
          )}
        </div>
      )}

      {/* Selector visual de les 4 rodes */}
      <div className="bg-white rounded-xl p-3.5 shadow-sm border border-slate-200">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-extrabold uppercase tracking-wider text-rodi-blue">
            Selecciona pneumàtic
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500 font-medium">{current.label}</span>
            {(current.sidewall || current.tread) && (
              <button
                type="button"
                onClick={clearCurrentTire}
                className="text-[10px] font-bold text-red-600 hover:text-red-700 bg-red-50 px-2 py-0.5 rounded"
              >
                Netejar
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {POSITIONS.map((pos) => {
            const t = tires[pos.key];
            const isSelected = selected === pos.key;
            const hasSidewall = Boolean(
              t.sidewall?.brand?.trim() ||
                t.sidewall?.model?.trim() ||
                t.sidewall?.parsed?.raw_input?.trim() ||
                t.sidewall?.parsed?.dot_code?.trim() ||
                t.sidewall?.parsed?.age_years != null
            );
            const hasTread = t.tread?.min_depth_mm != null;
            const isComplete = hasSidewall && hasTread;
            const isPartial = (hasSidewall || hasTread) && !isComplete;

            return (
              <button
                key={pos.key}
                type="button"
                onClick={() => setSelected(pos.key)}
                className={`p-2.5 rounded-lg border-2 text-left transition-all flex items-center justify-between ${
                  isSelected
                    ? "border-rodi-blue bg-blue-50 shadow-sm"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300"
                }`}
              >
                <div className="min-w-0 pr-1">
                  <div className="text-xs font-black text-rodi-dark">{pos.short}</div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {t.tread?.min_depth_mm != null
                      ? `${t.tread.min_depth_mm.toFixed(1)} mm`
                      : t.sidewall?.parsed?.width_mm
                      ? `${t.sidewall.parsed.width_mm}/${t.sidewall.parsed.aspect_ratio_pct} R${t.sidewall.parsed.rim_diameter_in}`
                      : t.sidewall?.parsed?.raw_input?.trim()
                      ? t.sidewall.parsed.raw_input
                      : t.sidewall?.brand?.trim()
                      ? t.sidewall.brand
                      : "Pendent"}
                  </div>
                </div>
                <span
                  className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold ${
                    isComplete
                      ? "bg-emerald-500 text-white"
                      : isPartial
                      ? "bg-rodi-yellow text-rodi-dark"
                      : "bg-slate-200 text-slate-400"
                  }`}
                >
                  {isComplete ? "✓" : isPartial ? "•" : pos.key[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium px-3 py-2 rounded-lg">
          {error}
        </div>
      )}

      {statusMsg && !error && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold px-3 py-2 rounded-lg">
          ✓ {statusMsg}
        </div>
      )}

      {/* BLOC 1: LECTOR GUIAT DEL FLANC */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold text-rodi-blue text-sm">1. Lector Guiat del Flanc</h3>
          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-50 text-rodi-blue">
            {step.title}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {SCAN_STEPS.map((s, idx) => {
            const done = getStepStatus(current.sidewall, s.id);
            const isCurrent = idx === activeStep;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setStatusMsg("");
                  setActiveStep(idx);
                }}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-extrabold border transition-all flex items-center justify-center gap-1 ${
                  isCurrent
                    ? "bg-rodi-blue text-white border-rodi-blue shadow-sm"
                    : done
                    ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                    : "bg-slate-50 text-slate-500 border-slate-200"
                }`}
              >
                <span>{done ? "✓" : `${idx + 1}.`}</span>
                <span>{s.short}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setCameraMode("sidewall")}
          disabled={isBusy}
          className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-extrabold text-sm bg-rodi-yellow hover:bg-rodi-yellowHover text-rodi-dark shadow-sm transition-colors"
        >
          <span>🎯 Obrir Lector amb Càmera ({step.short})</span>
        </button>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <label className="text-xs font-semibold text-rodi-blue underline cursor-pointer">
            {loadingSidewall ? "Analitzant foto..." : "O pujar foto de la galeria"}
            <input
              type="file"
              accept="image/*"
              disabled={isBusy}
              onChange={handleSidewallFileInput}
              className="hidden"
            />
          </label>

          {!current.sidewall && (
            <button
              type="button"
              onClick={initManualSidewall}
              className="text-xs font-semibold text-slate-500 underline"
            >
              Omplir a mà
            </button>
          )}
        </div>

        {current.sidewall && (
          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Marca</label>
              <input
                type="text"
                value={current.sidewall.brand || ""}
                onChange={(e) => updateSidewallField("brand", e.target.value)}
                className="w-full mt-0.5 px-2.5 py-1.5 text-sm font-semibold border border-slate-300 rounded-md focus:border-rodi-blue outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Model</label>
              <input
                type="text"
                value={current.sidewall.model || ""}
                onChange={(e) => updateSidewallField("model", e.target.value)}
                className="w-full mt-0.5 px-2.5 py-1.5 text-sm font-semibold border border-slate-300 rounded-md focus:border-rodi-blue outline-none"
              />
            </div>
            <div className="col-span-2">
              <label className="text-[10px] font-bold text-slate-500 uppercase">
                Mida / Codi complet
              </label>
              <input
                type="text"
                value={current.sidewall.parsed?.raw_input || ""}
                onChange={(e) => updateSidewallField("raw_input", e.target.value, true)}
                placeholder="Ex: 205/55 R16 91V"
                className="w-full mt-0.5 px-2.5 py-1.5 text-sm font-mono font-bold border border-slate-300 rounded-md focus:border-rodi-blue outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">DOT (WWYY)</label>
              <input
                type="text"
                value={current.sidewall.parsed?.dot_code || ""}
                onChange={(e) => updateSidewallField("dot_code", e.target.value, true)}
                placeholder="Ex: 3423"
                className="w-full mt-0.5 px-2.5 py-1.5 text-sm font-mono font-bold border border-slate-300 rounded-md focus:border-rodi-blue outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase">Edat (anys)</label>
              <input
                type="number"
                step="0.1"
                value={current.sidewall.parsed?.age_years ?? ""}
                onChange={(e) =>
                  updateSidewallField(
                    "age_years",
                    e.target.value === "" ? null : parseFloat(e.target.value),
                    true
                  )
                }
                className="w-full mt-0.5 px-2.5 py-1.5 text-sm font-semibold border border-slate-300 rounded-md focus:border-rodi-blue outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* BLOC 2: PROFUNDITAT DEL DIBUIX (SENSE MONEDA · DEPTH ANYTHING V2) */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold text-rodi-blue text-sm">2. Profunditat del Dibuix (mm)</h3>
          {badge && (
            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${badge.cls}`}>
              {badge.label}
            </span>
          )}
        </div>

        <p className="text-[11px] bg-blue-50 text-rodi-blue px-2.5 py-1.5 rounded-md font-medium">
          📐 Sense moneda: enfoca un solc amb el <strong>testimoni TWI (1,6 mm)</strong> en angle
          de 35°–45° i bona llum.
        </p>

        <button
          type="button"
          onClick={() => setCameraMode("tread")}
          disabled={isBusy}
          className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-extrabold text-sm bg-rodi-blue hover:bg-rodi-dark text-white shadow-sm transition-colors"
        >
          <span>{loadingTread ? "Calculant relleu 3D..." : "📏 Obrir Escàner 3D del Dibuix"}</span>
        </button>

        <div className="pt-0.5">
          <label className="text-xs font-semibold text-rodi-blue underline cursor-pointer">
            {loadingTread ? "Processant..." : "O pujar foto del dibuix de la galeria"}
            <input
              type="file"
              accept="image/*"
              disabled={isBusy}
              onChange={handleTreadFileInput}
              className="hidden"
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          {[
            { field: "interior_mm", label: "Interior" },
            { field: "center_mm", label: "Centre" },
            { field: "exterior_mm", label: "Exterior" },
          ].map((zone) => (
            <div key={zone.field}>
              <label className="block text-[10px] font-bold text-slate-500 uppercase text-center">
                {zone.label} (mm)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="12"
                placeholder="0.0"
                value={current.tread?.[zone.field] ?? ""}
                onChange={(e) => updateTreadField(zone.field, e.target.value)}
                className="w-full mt-1 px-2 py-2 text-center font-mono font-extrabold text-base border border-slate-300 rounded-md focus:border-rodi-blue outline-none"
              />
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onGoToReport}
        className="w-full py-3 rounded-xl bg-rodi-dark text-rodi-yellow font-extrabold text-sm shadow-md hover:opacity-95 transition-opacity"
      >
        Veure Informe del Client →
      </button>
    </div>
  );
}