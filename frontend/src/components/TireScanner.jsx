import { useState } from "react";
import { analyzeSidewall, analyzeTread } from "../services/api";

const POSITIONS = [
  { key: "FL", short: "DAV. ESQ.", axis: "Eix Davanter" },
  { key: "FR", short: "DAV. DRET", axis: "Eix Davanter" },
  { key: "RL", short: "POST. ESQ.", axis: "Eix Posterior" },
  { key: "RR", short: "POST. DRET", axis: "Eix Posterior" },
];

function getTreadBadge(minMm) {
  if (minMm === null || minMm === undefined || Number.isNaN(minMm)) return null;
  if (minMm < 1.6) return { label: "IL·LEGAL (<1.6 mm)", cls: "bg-red-600 text-white" };
  if (minMm < 3.0) return { label: "CANVIAR (1.6–3 mm)", cls: "bg-orange-500 text-white" };
  if (minMm < 4.0) return { label: "PLANIFICAR (3–4 mm)", cls: "bg-yellow-400 text-slate-900" };
  return { label: "CORRECTE (>4 mm)", cls: "bg-emerald-600 text-white" };
}

export default function TireScanner({ tires, setTires, onGoToReport }) {
  const [selected, setSelected] = useState("FL");
  const [loadingSidewall, setLoadingSidewall] = useState(false);
  const [loadingTread, setLoadingTread] = useState(false);
  const [error, setError] = useState("");

  const current = tires[selected];

  const updateTire = (pos, patch) => {
    setTires((prev) => ({
      ...prev,
      [pos]: { ...prev[pos], ...patch },
    }));
  };

  const handleSidewallPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setLoadingSidewall(true);
    try {
      const data = await analyzeSidewall(file);
      updateTire(selected, { sidewall: data });
    } catch (err) {
      setError("No s'ha pogut llegir el flanc. Pots omplir-lo manualment.");
    } finally {
      setLoadingSidewall(false);
      e.target.value = "";
    }
  };

  const handleTreadPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setLoadingTread(true);
    try {
      const data = await analyzeTread(file);
      updateTire(selected, { tread: data });
    } catch (err) {
      setError("No s'ha pogut mesurar el dibuix. Pots introduir els mm a mà.");
    } finally {
      setLoadingTread(false);
      e.target.value = "";
    }
  };

  const initManualSidewall = () => {
    updateTire(selected, {
      sidewall: {
        brand: "",
        model: "",
        confidence: "manual",
        parsed: {
          raw_input: "",
          width_mm: null,
          aspect_ratio_pct: null,
          rim_diameter_in: null,
          load_index: null,
          speed_rating: "",
          dot_code: "",
          age_years: null,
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

  return (
    <div className="space-y-4">
      {/* Selector visual de les 4 rodes */}
      <div className="bg-white rounded-xl p-3.5 shadow-sm border border-slate-200">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-extrabold uppercase tracking-wider text-rodi-blue">
            Selecciona pneumàtic
          </span>
          <span className="text-[11px] text-slate-500 font-medium">
            {current.label}
          </span>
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

      {/* BLOC 1: FLANC (Nivells 1 i 2) */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold text-rodi-blue text-sm">
            1. Lectura del Flanc
          </h3>
          {current.sidewall && (
            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-blue-50 text-rodi-blue">
              Confiança: {current.sidewall.confidence}
            </span>
          )}
        </div>

        <label
          className={`w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg font-extrabold text-sm cursor-pointer transition-colors shadow-sm ${
            loadingSidewall
              ? "bg-slate-300 text-slate-600 cursor-wait"
              : "bg-rodi-yellow hover:bg-rodi-yellowHover text-rodi-dark"
          }`}
        >
          <span>{loadingSidewall ? "Analitzant flanc..." : "📷 Fer / Pujar foto del Flanc"}</span>
          <input
            type="file"
            accept="image/*"
            disabled={loadingSidewall}
            onChange={handleSidewallPhoto}
            className="hidden"
          />
        </label>

        {!current.sidewall ? (
          <button
            onClick={initManualSidewall}
            className="w-full text-center text-xs font-semibold text-slate-500 underline py-1"
          >
            O introduir dades del flanc manualment
          </button>
        ) : (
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

      {/* BLOC 2: PROFUNDITAT DEL DIBUIX (Nivell 3) */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold text-rodi-blue text-sm">
            2. Profunditat del Dibuix (mm)
          </h3>
          {badge && (
            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${badge.cls}`}>
              {badge.label}
            </span>
          )}
        </div>

        <p className="text-[11px] bg-blue-50 text-rodi-blue px-2.5 py-1.5 rounded-md font-medium">
          💡 Consell: Col·loca una moneda d'1 € al solc principal per millorar la precisió.
        </p>

        <label
          className={`w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg font-extrabold text-sm cursor-pointer transition-colors shadow-sm ${
            loadingTread
              ? "bg-slate-300 text-slate-600 cursor-wait"
              : "bg-rodi-blue hover:bg-rodi-dark text-white"
          }`}
        >
          <span>{loadingTread ? "Mesurant solcs..." : "📏 Fer / Pujar foto del Dibuix"}</span>
          <input
            type="file"
            accept="image/*"
            disabled={loadingTread}
            onChange={handleTreadPhoto}
            className="hidden"
          />
        </label>

        {/* Camps editables dels 3 canals (sempre visibles per rapidesa en taller) */}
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

      {/* Botó ràpid per anar a l'Informe */}
      <button
        onClick={onGoToReport}
        className="w-full py-3 rounded-xl bg-rodi-dark text-rodi-yellow font-extrabold text-sm shadow-md hover:opacity-95 transition-opacity"
      >
        Veure Informe del Client →
      </button>
    </div>
  );
}