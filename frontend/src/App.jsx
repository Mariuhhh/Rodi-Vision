import { useState } from "react";
import TireScanner from "./components/TireScanner";
import ClientReport from "./components/ClientReport";
import Walkaround360 from "./components/Walkaround360";

export default function App() {
  const [tab, setTab] = useState("tires"); // "tires" | "report" | "360"
  const [plate, setPlate] = useState("");
  const [tires, setTires] = useState({
    FL: { label: "Davanter Esquerre", sidewall: null, tread: null },
    FR: { label: "Davanter Dret", sidewall: null, tread: null },
    RL: { label: "Posterior Esquerre", sidewall: null, tread: null },
    RR: { label: "Posterior Dret", sidewall: null, tread: null },
  });

  const hasRealData = (t) => {
    const hasSidewall = Boolean(
      t.sidewall?.brand?.trim() ||
      t.sidewall?.model?.trim() ||
      t.sidewall?.parsed?.raw_input?.trim() ||
      t.sidewall?.parsed?.dot_code?.trim() ||
      t.sidewall?.parsed?.age_years != null
    );
    const hasTread = t.tread?.min_depth_mm != null;
    return hasSidewall || hasTread;
  };

  const completedTires = Object.values(tires).filter(hasRealData).length;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col max-w-md mx-auto shadow-2xl font-sans">
      {/* Capçalera Corporativa Rodi Motor Services */}
      <header className="bg-rodi-blue text-white px-4 pt-4 pb-3 sticky top-0 z-20 shadow-md border-b-4 border-rodi-yellow">
        <div className="flex items-center justify-between gap-2">
          {/* Logo estilitzat Rodi */}
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <span className="bg-rodi-yellow text-rodi-dark font-black italic text-lg px-2 py-0.5 rounded-sm tracking-tight leading-none">
                RODI
              </span>
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-100 leading-tight">
                Motor<br />Services
              </span>
            </div>
            <span className="text-[10px] text-blue-200 mt-1 font-medium">
              Inspecció Digital de Taller · Lleida
            </span>
          </div>

          {/* Matrícula estil espanyol (UE) */}
          <div className="flex items-center bg-white rounded border-2 border-slate-800 overflow-hidden shadow-sm h-9">
            <div className="bg-blue-700 text-white text-[9px] font-bold px-1.5 h-full flex flex-col justify-center items-center leading-none">
              <span className="text-[7px] text-yellow-300 mb-0.5">★</span>
              <span>E</span>
            </div>
            <input
              type="text"
              maxLength={8}
              placeholder="1234 ABC"
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              className="w-24 px-1.5 text-center font-mono font-extrabold text-sm text-slate-900 uppercase outline-none placeholder-slate-300 tracking-wider"
            />
          </div>
        </div>

        {/* Barra de progrés ràpid de recepció */}
        <div className="mt-3 flex items-center justify-between text-[11px] text-blue-100">
          <span>Estat de la revisió</span>
          <span className="font-bold text-rodi-yellow">
            {completedTires}/4 pneumàtics
          </span>
        </div>
        <div className="w-full bg-rodi-dark h-1.5 rounded-full mt-1 overflow-hidden">
          <div
            className="bg-rodi-yellow h-full transition-all duration-300"
            style={{ width: `${(completedTires / 4) * 100}%` }}
          />
        </div>
      </header>

      {/* Contingut principal */}
      <main className="flex-1 p-4 pb-24">
        {tab === "tires" && (
          <TireScanner
            tires={tires}
            setTires={setTires}
            onGoToReport={() => setTab("report")}
          />
        )}

        {tab === "report" && (
          <ClientReport
            plate={plate}
            tires={tires}
            onGoTo360={() => setTab("360")}
          />
        )}

        {tab === "360" && (
          <Walkaround360 plate={plate} setPlate={setPlate} />
        )}
      </main>

      {/* Barra de navegació inferior estil App Rodi */}
      <nav className="fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-rodi-dark text-blue-200 flex border-t-2 border-rodi-blue z-20">
        <button
          onClick={() => setTab("tires")}
          className={`flex-1 py-2.5 text-xs font-bold flex flex-col items-center gap-1 transition-colors ${
            tab === "tires"
              ? "text-rodi-yellow bg-rodi-blue border-t-2 border-rodi-yellow"
              : "hover:text-white"
          }`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="3" />
            <path d="M12 3v6m0 6v6M3 12h6m6 0h6" />
          </svg>
          Pneumàtics
        </button>

        <button
          onClick={() => setTab("report")}
          className={`flex-1 py-2.5 text-xs font-bold flex flex-col items-center gap-1 transition-colors ${
            tab === "report"
              ? "text-rodi-yellow bg-rodi-blue border-t-2 border-rodi-yellow"
              : "hover:text-white"
          }`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" />
            <rect x="9" y="3" width="6" height="4" rx="1" />
            <path d="M9 12h6m-6 4h4" />
          </svg>
          Informe
        </button>

        <button
          onClick={() => setTab("360")}
          className={`flex-1 py-2.5 text-xs font-bold flex flex-col items-center gap-1 transition-colors ${
            tab === "360"
              ? "text-rodi-yellow bg-rodi-blue border-t-2 border-rodi-yellow"
              : "hover:text-white"
          }`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
          </svg>
          Volta 360°
        </button>
      </nav>
    </div>
  );
}