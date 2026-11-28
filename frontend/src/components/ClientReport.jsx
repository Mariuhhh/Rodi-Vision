import { useState } from "react";
import { generateClientPdf, getFileUrl } from "../services/api";

const POSITIONS = [
  { key: "FL", short: "Davanter Esquerre", axis: "front" },
  { key: "FR", short: "Davanter Dret", axis: "front" },
  { key: "RL", short: "Posterior Esquerre", axis: "rear" },
  { key: "RR", short: "Posterior Dret", axis: "rear" },
];

function evaluateTire(tire) {
  const minMm = tire.tread?.min_depth_mm;
  const alerts = [];

  let status = "PENDENT";
  let color = "slate";
  let needsChange = false;

  if (minMm !== null && minMm !== undefined && !Number.isNaN(minMm)) {
    if (minMm < 1.6) {
      status = "IL·LEGAL";
      color = "red";
      needsChange = true;
      alerts.push(`Profunditat crítica (${minMm.toFixed(1)} mm). Per sota del mínim legal d'1,6 mm.`);
    } else if (minMm < 3.0) {
      status = "CANVIAR";
      color = "orange";
      needsChange = true;
      alerts.push(`Desgast avançat (${minMm.toFixed(1)} mm). Es recomana substituir-lo aviat.`);
    } else if (minMm < 4.0) {
      status = "PLANIFICAR";
      color = "yellow";
      alerts.push(`Profunditat mitjana (${minMm.toFixed(1)} mm). Planificar revisió properament.`);
    } else {
      status = "CORRECTE";
      color = "green";
    }
  }

  const zones = [
    tire.tread?.interior_mm,
    tire.tread?.center_mm,
    tire.tread?.exterior_mm,
  ].filter((v) => typeof v === "number" && !Number.isNaN(v));

  if (zones.length >= 2) {
    const diff = Math.max(...zones) - Math.min(...zones);
    if (diff >= 1.5) {
      alerts.push(
        `Desgast desigual detectat (diferència de ${diff.toFixed(1)} mm). Revisar alineació o pressions.`
      );
    }
  }

  const age = tire.sidewall?.parsed?.age_years;
  if (typeof age === "number" && !Number.isNaN(age)) {
    if (age >= 10) {
      alerts.push(`Pneumàtic caducat (${age} anys). Substitució recomanada per envelliment de la goma.`);
      needsChange = true;
    } else if (age >= 5) {
      alerts.push(`Pneumàtic amb ${age} anys. Recomanable revisar possibles esquerdes.`);
    }
  }

  return { status, color, alerts, needsChange, minMm };
}

const COLOR_STYLES = {
  green: { badge: "bg-emerald-600 text-white", border: "border-emerald-300", bg: "bg-emerald-50" },
  yellow: { badge: "bg-yellow-400 text-slate-900", border: "border-yellow-300", bg: "bg-yellow-50" },
  orange: { badge: "bg-orange-500 text-white", border: "border-orange-300", bg: "bg-orange-50" },
  red: { badge: "bg-red-600 text-white", border: "border-red-300", bg: "bg-red-50" },
  slate: { badge: "bg-slate-300 text-slate-700", border: "border-slate-200", bg: "bg-slate-50" },
};

export default function ClientReport({ plate, tires, onGoTo360 }) {
  const [downloading, setDownloading] = useState(false);

  const evaluated = {};
  POSITIONS.forEach((p) => {
    evaluated[p.key] = evaluateTire(tires[p.key]);
  });

  const axleRecommendations = [];
  if (evaluated.FL.needsChange || evaluated.FR.needsChange) {
    axleRecommendations.push(
      "Eix Davanter: Es recomana substituir els dos pneumàtics davanters junts per garantir estabilitat i frenada."
    );
  }
  if (evaluated.RL.needsChange || evaluated.RR.needsChange) {
    axleRecommendations.push(
      "Eix Posterior: Es recomana substituir els dos pneumàtics posteriors junts per seguretat en mullat."
    );
  }

  const anyMeasured = Object.values(evaluated).some((e) => e.status !== "PENDENT");
  const criticalCount = Object.values(evaluated).filter((e) => e.needsChange).length;

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const report = await generateClientPdf(plate, tires);
      if (report.pdf_path) {
        window.open(getFileUrl(report.pdf_path), "_blank");
      } else {
        window.print();
      }
    } catch {
      window.print();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
          <div>
            <h2 className="font-extrabold text-rodi-blue text-base">
              Informe de Pneumàtics
            </h2>
            <p className="text-xs text-slate-500">
              Vehicle: <span className="font-mono font-bold text-slate-800">{plate || "Sense matrícula"}</span>
            </p>
          </div>
          <span
            className={`text-xs font-extrabold px-2.5 py-1 rounded-full ${
              !anyMeasured
                ? "bg-slate-200 text-slate-600"
                : criticalCount > 0
                ? "bg-red-100 text-red-700"
                : "bg-emerald-100 text-emerald-700"
            }`}
          >
            {!anyMeasured
              ? "Sense dades"
              : criticalCount > 0
              ? `${criticalCount} atenció urgent`
              : "Apte per circular"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {POSITIONS.map((pos) => {
            const ev = evaluated[pos.key];
            const st = COLOR_STYLES[ev.color];
            const sw = tires[pos.key].sidewall;

            return (
              <div
                key={pos.key}
                className={`rounded-lg p-3 border ${st.border} ${st.bg} flex flex-col justify-between gap-2`}
              >
                <div className="flex items-start justify-between gap-1">
                  <span className="text-[11px] font-black text-slate-800 leading-tight">
                    {pos.short}
                  </span>
                  <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${st.badge}`}>
                    {ev.status}
                  </span>
                </div>

                <div>
                  <div className="text-lg font-mono font-black text-slate-900">
                    {ev.minMm != null ? `${ev.minMm.toFixed(1)} mm` : "—"}
                  </div>
                  <div className="text-[10px] text-slate-600 truncate">
                    {sw?.brand ? `${sw.brand} ${sw.model || ""}` : "Flanc no escanejat"}
                  </div>
                  {sw?.parsed?.raw_input && (
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      {sw.parsed.raw_input}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {axleRecommendations.length > 0 && (
        <div className="bg-amber-50 border-l-4 border-rodi-yellow rounded-r-xl p-3.5 shadow-sm space-y-1.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
            🔧 Recomanació del Taller (Per Eix)
          </h3>
          {axleRecommendations.map((rec, idx) => (
            <p key={idx} className="text-xs text-amber-950 font-medium leading-relaxed">
              • {rec}
            </p>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-200 space-y-2.5">
        <h3 className="font-extrabold text-rodi-blue text-sm">
          Observacions i Alertes
        </h3>
        {Object.values(evaluated).every((e) => e.alerts.length === 0) ? (
          <p className="text-xs text-slate-500">
            {anyMeasured
              ? "Tots els pneumàtics mesurats es troben en bon estat i sense desgast irregular."
              : "Escaneja almenys un pneumàtic a la pestanya anterior per veure el diagnòstic."}
          </p>
        ) : (
          <ul className="space-y-2">
            {POSITIONS.map((pos) =>
              evaluated[pos.key].alerts.map((alert, i) => (
                <li
                  key={`${pos.key}-${i}`}
                  className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-200"
                >
                  <span className="font-bold text-rodi-dark">{pos.short}:</span> {alert}
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          onClick={handleDownloadPdf}
          disabled={downloading}
          className="py-3 px-3 rounded-xl bg-rodi-yellow hover:bg-rodi-yellowHover text-rodi-dark font-extrabold text-xs shadow-sm transition-colors"
        >
          {downloading ? "Generant PDF..." : "📄 Descarregar PDF"}
        </button>
        <button
          onClick={onGoTo360}
          className="py-3 px-3 rounded-xl bg-rodi-blue hover:bg-rodi-dark text-white font-extrabold text-xs shadow-sm transition-colors"
        >
          Següent: Volta 360° →
        </button>
      </div>
    </div>
  );
}