import { useState } from "react";
import { analyzeWalkaround, getFileUrl } from "../services/api";

function formatTime(sec) {
  if (sec == null || Number.isNaN(sec)) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function normalizeText(str = "") {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Mapeja la zona detectada a coordenades (x, y) sobre el diagrama cenital (viewBox 0 0 320 150, 'davant' a la dreta)
function getCarPinCoords(zone = "", index = 0) {
  const z = normalizeText(zone);
  const isFront = /davanter|delanter|front|capo|faro|optica/.test(z);
  const isRear = /posterior|traser|rear|maleter|porto|piloto|combustible/.test(z);
  const isLeft = /esquerr|izquierd|conductor|left/.test(z);
  const isRight = /dret|derech|copilot|acompanyant|right/.test(z);
  const isWheel = /llanta|roda|rueda|tapacubos|neumat|pneumat/.test(z);
  const isMirror = /retrovisor|espejo|mirall/.test(z);
  const isRoof = /sostre|techo|roof/.test(z);
  const isHood = /capo/.test(z);
  const isLights = /faro|optica/.test(z);

  let x = 160;
  let y = 75;

  if (isRoof) {
    x = 150;
    y = isLeft ? 42 : isRight ? 108 : 75;
  } else if (isHood) {
    x = 240;
    y = isLeft ? 54 : isRight ? 96 : 75;
  } else if (isMirror) {
    x = 205;
    y = isRight ? 124 : 26;
  } else if (isWheel) {
    x = isRear ? 82 : 228;
    y = isRight ? 132 : 18;
  } else if (isLights) {
    x = isRear ? 38 : 276;
    y = isLeft ? 42 : isRight ? 108 : 75;
  } else if (isFront && !isLeft && !isRight) {
    x = 278;
    y = 75;
  } else if (isRear && !isLeft && !isRight) {
    x = 38;
    y = 75;
  } else {
    if (isFront) x = /porta|puerta/.test(z) ? 185 : 246;
    else if (isRear) x = /porta|puerta/.test(z) ? 125 : 68;
    else x = 158;

    if (isLeft) y = 30;
    else if (isRight) y = 120;
    else y = 75;
  }

  // Petit desplaçament si coincideixen dos danys a la mateixa zona
  const jitter = (index % 3) * 6 - 6;
  return { x: Math.min(295, Math.max(25, x + jitter)), y: Math.min(136, Math.max(14, y)) };
}

function CarDiagram360({ damages, selectedId, onSelect }) {
  return (
    <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-rodi-blue">
          Mapa de Danys (Vista Cenital)
        </span>
        <span className="text-[10px] text-slate-400 font-semibold">
          Toca un número per veure'l
        </span>
      </div>

      <svg viewBox="0 0 320 150" className="w-full h-auto select-none">
        {/* Etiquetes orientació */}
        <text x="155" y="10" textAnchor="middle" className="fill-slate-400 text-[8px] font-bold">
          ESQUERRA (CONDUCTOR)
        </text>
        <text x="155" y="147" textAnchor="middle" className="fill-slate-400 text-[8px] font-bold">
          DRETA (COPILOT)
        </text>
        <text x="303" y="78" textAnchor="middle" className="fill-rodi-blue text-[9px] font-black">
          DAVANT
        </text>

        {/* Rodes */}
        <rect x="64" y="18" width="38" height="10" rx="3" fill="#1e293b" />
        <rect x="208" y="18" width="38" height="10" rx="3" fill="#1e293b" />
        <rect x="64" y="122" width="38" height="10" rx="3" fill="#1e293b" />
        <rect x="208" y="122" width="38" height="10" rx="3" fill="#1e293b" />

        {/* Carrosseria */}
        <rect
          x="34"
          y="26"
          width="246"
          height="98"
          rx="26"
          fill="#ffffff"
          stroke="#64748b"
          strokeWidth="2.5"
        />

        {/* Parabrisa i vidre posterior */}
        <path
          d="M 190 36 L 222 42 L 222 108 L 190 114 Z"
          fill="#e2e8f0"
          stroke="#94a3b8"
          strokeWidth="1.5"
        />
        <path
          d="M 88 42 L 112 36 L 112 114 L 88 108 Z"
          fill="#e2e8f0"
          stroke="#94a3b8"
          strokeWidth="1.5"
        />

        {/* Sostre */}
        <rect
          x="112"
          y="36"
          width="78"
          height="78"
          rx="8"
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth="1.5"
        />

        {/* Fars davanters */}
        <rect x="272" y="34" width="6" height="16" rx="2" fill="#facc15" />
        <rect x="272" y="100" width="6" height="16" rx="2" fill="#facc15" />

        {/* Pines numerats de danys */}
        {damages.map((dmg, idx) => {
          const { x, y } = getCarPinCoords(dmg.zone, idx);
          const isSelected = selectedId === dmg.id;
          const isConfirmed = dmg.status === "Confirmado";
          return (
            <g
              key={dmg.id}
              onClick={() => onSelect(dmg.id)}
              className="cursor-pointer"
            >
              {isSelected && (
                <circle cx={x} cy={y} r="15" fill="rgba(220, 38, 38, 0.25)" />
              )}
              <circle
                cx={x}
                cy={y}
                r="10.5"
                fill={isConfirmed ? "#dc2626" : "#f59e0b"}
                stroke="#ffffff"
                strokeWidth="2"
              />
              <text
                x={x}
                y={y + 3.5}
                textAnchor="middle"
                fill="#ffffff"
                className="text-[10px] font-black"
              >
                {dmg.id}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function Walkaround360({ plate, setPlate }) {
  const [videoName, setVideoName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);
  const [selectedDamageId, setSelectedDamageId] = useState(null);

  // Extra: comparació Entrada vs Sortida
  const [loadingExit, setLoadingExit] = useState(false);
  const [exitReport, setExitReport] = useState(null);
  const [exitError, setExitError] = useState("");

  const handleVideoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoName(file.name);
    setError("");
    setLoading(true);
    setReport(null);
    setExitReport(null);
    setSelectedDamageId(null);

    try {
      const data = await analyzeWalkaround(file);
      setReport(data);
      if (!plate && data.plate && data.plate !== "No visible" && setPlate) {
        setPlate(data.plate.toUpperCase());
      }
    } catch (err) {
      setError("No s'ha pogut processar el vídeo 360°. Comprova la connexió amb el servidor.");
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  };

  const handleExitVideoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExitError("");
    setLoadingExit(true);
    setExitReport(null);

    try {
      const data = await analyzeWalkaround(file);
      setExitReport(data);
    } catch (err) {
      setExitError("Error analitzant el vídeo de sortida.");
    } finally {
      setLoadingExit(false);
      e.target.value = "";
    }
  };

  const toggleDamageStatus = (id) => {
    if (!report) return;
    setReport((prev) => ({
      ...prev,
      damages: prev.damages.map((d) =>
        d.id === id
          ? {
              ...d,
              status: d.status === "Confirmado" ? "Pendiente de verificar" : "Confirmado",
            }
          : d
      ),
    }));
  };

  const discardDamage = (id) => {
    if (!report) return;
    setReport((prev) => ({
      ...prev,
      damages: prev.damages.filter((d) => d.id !== id),
    }));
  };

  const handleDownloadPdf = () => {
    if (report?.pdf_path) {
      window.open(getFileUrl(report.pdf_path), "_blank");
    } else {
      window.print();
    }
  };

  // Comparació simple Entrada vs Sortida per zona normalitzada
  const exitComparison =
    report && exitReport
      ? exitReport.damages.map((exitDmg) => {
          const exitZoneNorm = normalizeText(exitDmg.zone);
          const alreadyExisted = report.damages.some((entryDmg) => {
            const entryZoneNorm = normalizeText(entryDmg.zone);
            return (
              entryZoneNorm === exitZoneNorm ||
              entryZoneNorm.includes(exitZoneNorm) ||
              exitZoneNorm.includes(entryZoneNorm)
            );
          });
          return { ...exitDmg, isNew: !alreadyExisted };
        })
      : null;

  const newDamagesCount = exitComparison
    ? exitComparison.filter((d) => d.isNew).length
    : 0;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-extrabold text-rodi-blue text-base">
              Recepció 360° del Vehicle
            </h2>
            <p className="text-xs text-slate-500">
              Detecció automàtica de ratllades, cops i desperfectes
            </p>
          </div>
          <span className="text-[11px] font-bold bg-blue-50 text-rodi-blue px-2 py-0.5 rounded-full">
            Nivell 5
          </span>
        </div>

        <p className="text-[11px] bg-blue-50 text-rodi-blue px-2.5 py-2 rounded-md font-medium">
          💡 Fes una volta completa al cotxe a pas lent (20–40 segons) o puja un vídeo{" "}
          <code className="font-mono font-bold">.mp4</code>.
        </p>

        <label
          className={`w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-extrabold text-sm cursor-pointer transition-colors shadow-sm ${
            loading
              ? "bg-slate-300 text-slate-600 cursor-wait"
              : "bg-rodi-yellow hover:bg-rodi-yellowHover text-rodi-dark"
          }`}
        >
          <span>
            {loading ? "Analitzant carrosseria (20–40s)..." : "🎥 Gravar / Pujar Vídeo 360°"}
          </span>
          <input
            type="file"
            accept="video/*"
            disabled={loading}
            onChange={handleVideoUpload}
            className="hidden"
          />
        </label>

        {videoName && (
          <div className="text-[11px] text-slate-500 text-center truncate">
            Fitxer: <span className="font-semibold text-slate-700">{videoName}</span>
          </div>
        )}

        {loading && (
          <div className="flex flex-col items-center justify-center py-4 space-y-2">
            <div className="w-8 h-8 border-4 border-rodi-blue border-t-rodi-yellow rounded-full animate-spin" />
            <p className="text-xs font-bold text-rodi-blue text-center">
              Extraient els 12 fotogrames més nítids i inspeccionant danys amb IA...
            </p>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium px-3 py-2 rounded-lg">
            {error}
          </div>
        )}
      </div>

      {report && (
        <>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="font-extrabold text-rodi-blue text-sm">Fitxa d'Entrada</h3>
              <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {report.damages?.length || 0} desperfectes
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">
                  Matrícula
                </span>
                <span className="font-mono font-extrabold text-slate-800">
                  {report.plate || plate || "No detectada"}
                </span>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">Model</span>
                <span className="font-bold text-slate-800">{report.vehicle_model || "—"}</span>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">Color</span>
                <span className="font-bold text-slate-800">{report.color || "—"}</span>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">
                  Condicions
                </span>
                <span className="font-bold text-slate-800">{report.conditions || "—"}</span>
              </div>
            </div>

            {/* Mapa cenital del cotxe amb pins numerats */}
            <CarDiagram360
              damages={report.damages || []}
              selectedId={selectedDamageId}
              onSelect={setSelectedDamageId}
            />

            {report.summary && (
              <p className="text-xs text-slate-700 bg-blue-50/70 p-2.5 rounded-lg border border-blue-100 font-medium">
                {report.summary}
              </p>
            )}

            {report.no_damage_zones && (
              <p className="text-[11px] text-emerald-800 bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">
                <span className="font-bold">✓ Zones sense danys:</span> {report.no_damage_zones}
              </p>
            )}
          </div>

          <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-rodi-blue text-sm">Danys Detectats</h3>
              <span className="text-[10px] text-slate-400 font-medium">
                Toca l'estat per validar
              </span>
            </div>

            {!report.damages || report.damages.length === 0 ? (
              <p className="text-xs text-slate-500">
                No s'han detectat desperfectes visibles a la carrosseria.
              </p>
            ) : (
              <div className="space-y-2.5">
                {report.damages.map((dmg) => {
                  const isConfirmed = dmg.status === "Confirmado";
                  const isSelected = selectedDamageId === dmg.id;
                  return (
                    <div
                      key={dmg.id}
                      onClick={() => setSelectedDamageId(dmg.id)}
                      className={`rounded-lg border p-3 space-y-2 transition-all ${
                        isSelected
                          ? "border-red-500 bg-red-50/40 ring-2 ring-red-200"
                          : "border-slate-200 bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-black text-rodi-dark">
                            #{dmg.id} · {dmg.zone}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500">
                            Minut {formatTime(dmg.timestamp_sec)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleDamageStatus(dmg.id);
                            }}
                            className={`text-[10px] font-extrabold px-2 py-1 rounded-full transition-colors ${
                              isConfirmed
                                ? "bg-red-600 text-white"
                                : "bg-yellow-400 text-slate-900"
                            }`}
                          >
                            {dmg.status}
                          </button>
                          <button
                            type="button"
                            title="Descartar fals positiu"
                            onClick={(e) => {
                              e.stopPropagation();
                              discardDamage(dmg.id);
                            }}
                            className="text-[10px] font-bold px-1.5 py-1 rounded bg-slate-200 text-slate-600 hover:bg-slate-300"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-700">{dmg.description}</p>

                      {(dmg.image_general_path || dmg.image_zoom_path) && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {dmg.image_general_path && (
                            <img
                              src={getFileUrl(dmg.image_general_path)}
                              alt={`Vista general ${dmg.zone}`}
                              className="w-full h-24 object-cover rounded border border-slate-300"
                            />
                          )}
                          {dmg.image_zoom_path && (
                            <img
                              src={getFileUrl(dmg.image_zoom_path)}
                              alt={`Detall ${dmg.zone}`}
                              className="w-full h-24 object-cover rounded border border-slate-300"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="w-full py-3.5 rounded-xl bg-rodi-blue hover:bg-rodi-dark text-white font-extrabold text-sm shadow-md transition-colors"
          >
            📄 Descarregar Fitxa d'Entrada PDF
          </button>

          {/* EXTRA DIAPOSITIVA 9: COMPARAR ENTRADA VS SORTIDA */}
          <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-rodi-blue text-sm">
                Extra: Comparació Entrada vs. Sortida
              </h3>
              <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">
                Bonus
              </span>
            </div>

            <p className="text-[11px] text-slate-600">
              Puja el vídeo 360° de sortida del taller per verificar automàticament si ha aparegut
              cap desperfecte nou.
            </p>

            <label
              className={`w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl font-extrabold text-xs cursor-pointer border-2 border-dashed transition-colors ${
                loadingExit
                  ? "border-slate-300 text-slate-400 cursor-wait"
                  : "border-rodi-blue text-rodi-blue hover:bg-blue-50"
              }`}
            >
              <span>
                {loadingExit ? "Comparant vídeo de sortida..." : "🔄 Pujar Vídeo de Sortida 360°"}
              </span>
              <input
                type="file"
                accept="video/*"
                disabled={loadingExit}
                onChange={handleExitVideoUpload}
                className="hidden"
              />
            </label>

            {exitError && (
              <div className="text-xs text-red-600 font-medium">{exitError}</div>
            )}

            {exitComparison && (
              <div className="space-y-2 pt-1">
                <div
                  className={`p-2.5 rounded-lg text-xs font-extrabold ${
                    newDamagesCount === 0
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : "bg-red-50 text-red-800 border border-red-200"
                  }`}
                >
                  {newDamagesCount === 0
                    ? "✓ Sense danys nous a la sortida. Tots els desperfectes ja existien a l'entrada."
                    : `⚠ Atenció: s'han detectat ${newDamagesCount} possible(s) dany(s) NOU(S) no presents a l'entrada.`}
                </div>

                {exitComparison.map((d) => (
                  <div
                    key={d.id}
                    className={`text-xs p-2.5 rounded-lg border flex items-start justify-between gap-2 ${
                      d.isNew
                        ? "bg-red-50/70 border-red-300"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div>
                      <span className="font-bold text-slate-800">{d.zone}:</span>{" "}
                      <span className="text-slate-600">{d.description}</span>
                    </div>
                    <span
                      className={`text-[9px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                        d.isNew
                          ? "bg-red-600 text-white"
                          : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      {d.isNew ? "NOU" : "PREEXISTENT"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}