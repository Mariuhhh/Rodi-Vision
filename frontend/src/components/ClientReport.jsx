import { useState } from "react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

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

const PDF_STATUS_COLORS = {
  CORRECTE: { fill: [22, 163, 74], text: [255, 255, 255] },
  PLANIFICAR: { fill: [250, 204, 21], text: [15, 23, 42] },
  CANVIAR: { fill: [249, 115, 22], text: [255, 255, 255] },
  "IL·LEGAL": { fill: [220, 38, 38], text: [255, 255, 255] },
  PENDENT: { fill: [203, 213, 225], text: [51, 65, 85] },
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
  const measuredCount = Object.values(evaluated).filter((e) => e.status !== "PENDENT").length;
  const criticalCount = Object.values(evaluated).filter((e) => e.needsChange).length;

  const handleDownloadPdf = () => {
    setDownloading(true);
    try {
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const margin = 14;

      const RODI_BLUE = [0, 59, 113];
      const RODI_YELLOW = [255, 209, 0];
      const DARK_TEXT = [15, 23, 42];
      const MUTED_TEXT = [100, 116, 139];

      // 1. Capçalera corporativa
      doc.setFillColor(...RODI_BLUE);
      doc.rect(0, 0, pageW, 30, "F");
      doc.setFillColor(...RODI_YELLOW);
      doc.rect(0, 30, pageW, 2.5, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(17);
      doc.text("RODI-VISION", margin, 13);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text("Informe Tècnic d'Inspecció de Pneumàtics", margin, 21);

      const nowStr = new Date().toLocaleString("ca-ES", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
      doc.setFontSize(9);
      doc.text(`Data: ${nowStr}`, pageW - margin, 13, { align: "right" });
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(`Matrícula: ${plate ? plate.toUpperCase() : "NO INDICADA"}`, pageW - margin, 21, {
        align: "right",
      });

      // 2. Targeta de resum executiu
      let y = 40;
      const globalLabel = !anyMeasured
        ? "SENSE DADES"
        : criticalCount > 0
        ? `ATENCIÓ URGENT (${criticalCount} pneumàtic/s)`
        : "APTE PER CIRCULAR";
      const globalBg = !anyMeasured
        ? [241, 245, 249]
        : criticalCount > 0
        ? [254, 242, 242]
        : [236, 253, 245];
      const globalBorder = !anyMeasured
        ? [203, 213, 225]
        : criticalCount > 0
        ? [220, 38, 38]
        : [22, 163, 74];

      doc.setFillColor(...globalBg);
      doc.setDrawColor(...globalBorder);
      doc.setLineWidth(0.5);
      doc.roundedRect(margin, y, pageW - margin * 2, 16, 2.5, 2.5, "FD");

      doc.setTextColor(...DARK_TEXT);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("Estat Global del Vehicle:", margin + 4, y + 6.5);

      doc.setTextColor(...globalBorder);
      doc.text(globalLabel, margin + 50, y + 6.5);

      doc.setTextColor(...MUTED_TEXT);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(
        `Pneumàtics mesurats: ${measuredCount} de 4   |   Límit legal mínim: 1,6 mm   |   Recomanat taller: > 3,0 mm`,
        margin + 4,
        y + 12.5
      );

      // 3. Taula tècnica de les 4 rodes
      y += 23;
      doc.setTextColor(...RODI_BLUE);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("1. Detall de Mesures per Pneumàtic", margin, y);

      const fmtMm = (val) =>
        typeof val === "number" && !Number.isNaN(val) ? val.toFixed(1) : "-";

      const tableRows = POSITIONS.map((pos) => {
        const tire = tires[pos.key];
        const ev = evaluated[pos.key];
        const sw = tire.sidewall;
        const p = sw?.parsed;

        const brandModel = [sw?.brand, sw?.model].filter(Boolean).join(" ") || "No escanejat";
        const sizeStr =
          p?.raw_input ||
          (p?.width_mm ? `${p.width_mm}/${p.aspect_ratio_pct} R${p.rim_diameter_in}` : "-");
        const dotStr = p?.dot_code
          ? `${p.dot_code}${p.age_years != null ? ` (${p.age_years} a.)` : ""}`
          : p?.age_years != null
          ? `${p.age_years} anys`
          : "-";
        const zonesStr = tire.tread
          ? `${fmtMm(tire.tread.interior_mm)} / ${fmtMm(tire.tread.center_mm)} / ${fmtMm(
              tire.tread.exterior_mm
            )}`
          : "-";
        const minStr = ev.minMm != null ? `${ev.minMm.toFixed(1)} mm` : "-";

        return [pos.short, brandModel, sizeStr, dotStr, zonesStr, minStr, ev.status];
      });

      autoTable(doc, {
        startY: y + 3,
        margin: { left: margin, right: margin },
        head: [["Posició", "Marca i Model", "Mida", "DOT (Edat)", "Int / Cen / Ext", "Mínim", "Estat"]],
        body: tableRows,
        theme: "grid",
        styles: {
          font: "helvetica",
          fontSize: 8.5,
          cellPadding: 3,
          textColor: DARK_TEXT,
          lineColor: [226, 232, 240],
          lineWidth: 0.25,
          valign: "middle",
        },
        headStyles: {
          fillColor: RODI_BLUE,
          textColor: [255, 255, 255],
          fontStyle: "bold",
          halign: "center",
        },
        columnStyles: {
          0: { fontStyle: "bold", cellWidth: 30 },
          1: { cellWidth: 32 },
          2: { cellWidth: 28, halign: "center" },
          3: { cellWidth: 23, halign: "center" },
          4: { cellWidth: 27, halign: "center" },
          5: { cellWidth: 18, halign: "center", fontStyle: "bold" },
          6: { cellWidth: 24, halign: "center", fontStyle: "bold" },
        },
        didParseCell: (data) => {
          if (data.section === "body" && data.column.index === 6) {
            const st = PDF_STATUS_COLORS[data.cell.raw] || PDF_STATUS_COLORS.PENDENT;
            data.cell.styles.fillColor = st.fill;
            data.cell.styles.textColor = st.text;
          }
        },
      });

      y = doc.lastAutoTable.finalY + 10;

      // 4. Recomanacions del taller per eix
      if (axleRecommendations.length > 0) {
        const recLines = axleRecommendations.flatMap((rec) =>
          doc.splitTextToSize(`• ${rec}`, pageW - margin * 2 - 10)
        );
        const boxH = 10 + recLines.length * 4.8;

        if (y + boxH > pageH - 25) {
          doc.addPage();
          y = 20;
        }

        doc.setFillColor(255, 251, 235);
        doc.setDrawColor(245, 158, 11);
        doc.setLineWidth(0.4);
        doc.roundedRect(margin, y, pageW - margin * 2, boxH, 2, 2, "FD");
        doc.setFillColor(...RODI_YELLOW);
        doc.rect(margin, y, 2.5, boxH, "F");

        doc.setTextColor(120, 53, 15);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text("RECOMANACIÓ DEL TALLER (PER EIX)", margin + 6, y + 6.5);

        doc.setTextColor(69, 26, 3);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.text(recLines, margin + 6, y + 12);

        y += boxH + 10;
      }

      // 5. Observacions i alertes detallades
      if (y > pageH - 45) {
        doc.addPage();
        y = 20;
      }

      doc.setTextColor(...RODI_BLUE);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("2. Observacions i Alertes Detectades", margin, y);
      y += 6;

      const allAlerts = [];
      POSITIONS.forEach((pos) => {
        evaluated[pos.key].alerts.forEach((alert) => {
          allAlerts.push([pos.short, alert]);
        });
      });

      if (allAlerts.length === 0) {
        doc.setTextColor(...MUTED_TEXT);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.text(
          anyMeasured
            ? "Tots els pneumàtics mesurats es troben en bon estat i sense desgast irregular detectat."
            : "Encara no s'ha completat cap mesura de profunditat.",
          margin,
          y + 2
        );
        y += 10;
      } else {
        autoTable(doc, {
          startY: y,
          margin: { left: margin, right: margin },
          head: [["Pneumàtic", "Diagnòstic / Alerta"]],
          body: allAlerts,
          theme: "striped",
          styles: {
            font: "helvetica",
            fontSize: 8.5,
            cellPadding: 2.8,
            textColor: DARK_TEXT,
          },
          headStyles: {
            fillColor: [241, 245, 249],
            textColor: RODI_BLUE,
            fontStyle: "bold",
          },
          columnStyles: {
            0: { cellWidth: 38, fontStyle: "bold" },
          },
        });
        y = doc.lastAutoTable.finalY + 10;
      }

      // 6. Peu de pàgina i signatura
      const footerY = pageH - 22;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.line(margin, footerY, pageW - margin, footerY);

      doc.setTextColor(...MUTED_TEXT);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.text(
        "Informe generat automàticament amb Rodi-Vision. Les mesures òptiques són orientatives i validades pel tècnic.",
        margin,
        footerY + 5
      );
      doc.text("Signatura / Segell del Taller:", pageW - margin - 52, footerY + 5);
      doc.line(pageW - margin - 52, footerY + 14, pageW - margin, footerY + 14);

      const safePlate = (plate || "Vehicle").trim().replace(/[^a-zA-Z0-9_-]/g, "_");
      doc.save(`Informe_Rodi_${safePlate}.pdf`);
    } catch (err) {
      console.error("Error generant PDF:", err);
      alert("No s'ha pogut generar el PDF. Revisa la consola del navegador.");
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