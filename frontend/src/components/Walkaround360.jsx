import { useState } from "react";
import { analyzeWalkaround, getFileUrl } from "../services/api";

function formatTime(sec) {
  if (sec == null || Number.isNaN(sec)) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function Walkaround360({ plate, setPlate }) {
  const [videoName, setVideoName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);

  const handleVideoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoName(file.name);
    setError("");
    setLoading(true);
    setReport(null);

    try {
      const data = await analyzeWalkaround(file);
      setReport(data);
      if (!plate && data.plate && setPlate) {
        setPlate(data.plate.toUpperCase());
      }
    } catch (err) {
      setError("No s'ha pogut processar el vídeo 360°. Comprova la connexió amb el servidor.");
    } finally {
      setLoading(false);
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
              status:
                d.status === "Confirmado"
                  ? "Pendiente de verificar"
                  : "Confirmado",
            }
          : d
      ),
    }));
  };

  const handleDownloadPdf = () => {
    if (report?.pdf_path) {
      window.open(getFileUrl(report.pdf_path), "_blank");
    } else {
      window.print();
    }
  };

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
          💡 Fes una volta completa al cotxe a pas lent (20–40 segons) o puja un vídeo <code className="font-mono font-bold">.mp4</code>.
        </p>

        <label
          className={`w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-extrabold text-sm cursor-pointer transition-colors shadow-sm ${
            loading
              ? "bg-slate-300 text-slate-600 cursor-wait"
              : "bg-rodi-yellow hover:bg-rodi-yellowHover text-rodi-dark"
          }`}
        >
          <span>
            {loading ? "Analitzant carrosseria..." : "🎥 Gravar / Pujar Vídeo 360°"}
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
            <p className="text-xs font-bold text-rodi-blue">
              Extraient fotogrames i revisant danys...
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
              <h3 className="font-extrabold text-rodi-blue text-sm">
                Fitxa d'Entrada
              </h3>
              <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {report.damages?.length || 0} desperfectes
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">Matrícula</span>
                <span className="font-mono font-extrabold text-slate-800">
                  {report.plate || plate || "No detectada"}
                </span>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">Model</span>
                <span className="font-bold text-slate-800">
                  {report.vehicle_model || "—"}
                </span>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">Color</span>
                <span className="font-bold text-slate-800">{report.color || "—"}</span>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                <span className="block text-[10px] font-bold text-slate-400 uppercase">Condicions</span>
                <span className="font-bold text-slate-800">{report.conditions || "—"}</span>
              </div>
            </div>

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
              <h3 className="font-extrabold text-rodi-blue text-sm">
                Danys Detectats
              </h3>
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
                  return (
                    <div
                      key={dmg.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2"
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

                        <button
                          onClick={() => toggleDamageStatus(dmg.id)}
                          className={`text-[10px] font-extrabold px-2 py-1 rounded-full shrink-0 transition-colors ${
                            isConfirmed
                              ? "bg-red-600 text-white"
                              : "bg-yellow-400 text-slate-900"
                          }`}
                        >
                          {dmg.status}
                        </button>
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
            onClick={handleDownloadPdf}
            className="w-full py-3.5 rounded-xl bg-rodi-blue hover:bg-rodi-dark text-white font-extrabold text-sm shadow-md transition-colors"
          >
            📄 Descarregar Fitxa d'Entrada PDF
          </button>
        </>
      )}
    </div>
  );
}