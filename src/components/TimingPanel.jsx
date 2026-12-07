import React from 'react';
import { Modal } from './ui';
import { PACES, estimateQuiz, fmtDate, fmtDuration, getTiming, hasLearnData, lastRun } from '../lib/timing';

// Farbe/Text für den Vergleich mit dem gebuchten Zeitfenster
export const timingStatus = (total, targetMinutes) => {
  if (!(targetMinutes > 0)) return { cls: 'bg-slate-100 text-slate-600', text: '' };
  const diff = total / 60 - targetMinutes;
  const rel = diff / targetMinutes;
  if (rel > 0.08) return { cls: 'bg-red-50 text-[#D93A2B] border-red-200', text: `≈ ${fmtDuration(Math.abs(diff) * 60, true)} zu viel` };
  if (rel < -0.12) return { cls: 'bg-amber-50 text-amber-700 border-amber-200', text: `≈ ${fmtDuration(Math.abs(diff) * 60, true)} Luft` };
  return { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', text: 'passt ins Zeitfenster' };
};

export function TimingModal({ qs, timing, stats, runs = [], onChange, onClose }) {
  const base = getTiming(timing);
  const tm = { ...base, stats };
  const est = estimateQuiz(qs, tm);
  const learned = hasLearnData(stats);
  const paces = PACES.filter(pc => !pc.needsStats || learned || base.pace === pc.value);
  const last = lastRun(runs);
  // echte Dauer der letzten Runde pro Abschnitt (über die Element-Schlüssel)
  const roundActual = (r, ri) => {
    if (!last) return null;
    const to = ri + 1 < est.rounds.length ? est.rounds[ri + 1].from : qs.length;
    let sum = 0, any = false;
    for (let i = r.from; i < to; i++) { const a = last.items?.[qs[i]?._key]; if (a) { sum += a; any = true; } }
    return any ? sum : null;
  };
  const maxActual = last ? Math.max(...est.rounds.map((r, i) => roundActual(r, i) || 0)) : 0;
  const status = timingStatus(est.total, tm.targetMinutes);
  const max = Math.max(...est.rounds.map(r => r.sec), maxActual, 1);
  const set = (patch) => onChange({ ...base, ...patch });
  const input = 'w-24 bg-white p-2 rounded-lg border border-[#E6D6B8] text-center font-bold';

  return (
    <Modal title="⏱️ Wie lange dauert das Quiz?" onClose={onClose} wide>
      <div className="space-y-6 text-[#14284B]">
        <div className="flex flex-wrap items-end gap-6">
          <div>
            <div className="text-xs font-black tracking-widest text-slate-400">GESCHÄTZTE DAUER</div>
            <div className="text-5xl" style={{ fontFamily: "'DM Serif Display', serif" }}>ca. {fmtDuration(est.total)}</div>
          </div>
          {status.text && <div className={`px-4 py-2 rounded-xl border font-bold ${status.cls}`}>{status.text}</div>}
          {last && <div className="px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold">Beim letzten Mal ({fmtDate(last.at)}, {last.teams} Teams): {fmtDuration(last.total + (base.openingMinutes || 0) * 60)}</div>}
        </div>
        {!learned && <p className="text-xs text-slate-500 -mt-3">💡 Nach deinen ersten Quizabenden lernt die App dein echtes Tempo – dann gibt es zusätzlich „🎯 Mein Tempo“.</p>}

        <div className="grid sm:grid-cols-3 gap-4">
          <div className="sm:col-span-3">
            <div className="text-xs font-bold text-slate-500 mb-2">🎤 Dein Moderationstempo</div>
            <div className={`grid gap-2 ${paces.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
              {paces.map(pc => (
                <button key={pc.value} onClick={() => set({ pace: pc.value })} className={`text-left p-3 rounded-xl border-2 ${tm.pace === pc.value ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-white'}`}>
                  <div className="font-bold">{pc.label}</div><div className="text-xs text-slate-500">{pc.hint}</div>
                </button>
              ))}
            </div>
          </div>
          <label className="text-sm font-semibold">👥 Erwartete Teams<br /><input type="number" min="1" max="40" className={input + ' mt-1'} value={tm.teams} onChange={e => set({ teams: Math.max(1, Math.min(40, parseInt(e.target.value) || 1)) })} /></label>
          <label className="text-sm font-semibold">🎯 Gebuchtes Zeitfenster<br /><input type="number" min="0" max="12" step="0.5" className={input + ' mt-1'} value={tm.targetMinutes ? tm.targetMinutes / 60 : ''} placeholder="–" onChange={e => set({ targetMinutes: Math.round((parseFloat(String(e.target.value).replace(',', '.')) || 0) * 60) })} /> <span className="text-slate-400">Stunden</span></label>
          <label className="text-sm font-semibold">👋 Begrüßung & Siegerehrung<br /><input type="number" min="0" max="60" className={input + ' mt-1'} value={tm.openingMinutes} onChange={e => set({ openingMinutes: Math.max(0, Math.min(60, parseInt(e.target.value) || 0)) })} /> <span className="text-slate-400">min</span></label>
        </div>

        <div>
          <div className="text-xs font-bold text-slate-500 mb-2 flex gap-4">Aufteilung nach Runden {last && <span className="flex items-center gap-3 font-semibold"><span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded bg-[#D4A12A]/80" /> geschätzt</span><span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded bg-emerald-500/70" /> beim letzten Mal</span></span>}</div>
          <div className="space-y-1.5">
            {est.rounds.map((r, i) => {
              const act = roundActual(r, i);
              return (
                <div key={i} className="flex items-center gap-3 text-sm">
                  <span className="w-48 truncate font-semibold">{r.title}</span>
                  <div className="flex-1 space-y-0.5">
                    <div className="h-4 bg-slate-100 rounded-md overflow-hidden"><div className="h-full bg-[#D4A12A]/80 rounded-md" style={{ width: `${(r.sec / max) * 100}%` }} /></div>
                    {act !== null && <div className="h-2 bg-slate-100 rounded-md overflow-hidden"><div className="h-full bg-emerald-500/70 rounded-md" style={{ width: `${(act / max) * 100}%` }} /></div>}
                  </div>
                  <span className="w-28 text-right font-mono leading-tight">{fmtDuration(r.sec, true)}{act !== null && <span className="block text-xs text-emerald-700">zuletzt {fmtDuration(act, true)}</span>}</span>
                  <span className="w-20 text-xs text-slate-400">{r.count ? `${r.count} Fragen/Games` : ''}</span>
                </div>
              );
            })}
            {est.opening > 0 && (
              <div className="flex items-center gap-3 text-sm text-slate-500">
                <span className="w-48 truncate">Begrüßung & Siegerehrung</span>
                <div className="flex-1" />
                <span className="w-20 text-right font-mono">{fmtDuration(est.opening, true)}</span>
                <span className="w-20" />
              </div>
            )}
          </div>
        </div>

        {runs.length > 0 && (
          <details className="text-sm">
            <summary className="font-bold text-slate-500 cursor-pointer">📒 Bisherige Quizabende mit diesem Quiz ({runs.length})</summary>
            <div className="mt-2 space-y-1">
              {[...runs].reverse().map((r, i) => (
                <div key={i} className="flex gap-4 bg-white rounded-lg border border-[#EFE3CC] px-3 py-2">
                  <span className="font-semibold w-24">{fmtDate(r.at)}</span><span className="w-20">{r.teams} Teams</span><span className="font-mono">{fmtDuration(r.total, true)}</span><span className="text-slate-400">(ohne Begrüßung & Siegerehrung)</span>
                </div>
              ))}
            </div>
          </details>
        )}

        <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-4 leading-relaxed">
          <b>So wird gerechnet:</b> Fragen mit Timer: Timer + Auflösung. Offene Fragen: Erfahrungswert je Fragetyp + Auflösung; bei Freitext, Geo und Stufen-Rätsel kommt das Bewerten pro Team dazu. Fun Facts zählen nach Textlänge (vorgelesen). Games und Flaschenpost: Spielzeit + Erklären und Auswertung. Pausen-Folien mit ihrer eingestellten Dauer.
          Passt ein Element nicht zu deinem Gefühl, trag bei ihm eine <b>eigene Dauer</b> ein – die gilt dann fest.
          <br /><b>Echte Zeiten:</b> Bei jedem Quizabend schreibt die App mit, wie lange jedes Element wirklich gedauert hat (Probedurchläufe unter 10 Minuten und reine Simulator-Tests werden ignoriert). „🎯 Mein Tempo“ rechnet die Schätzung mit deinen echten Zeiten über alle Quizze hoch.
        </div>
      </div>
    </Modal>
  );
}
