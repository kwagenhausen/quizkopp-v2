import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TeamAvatar } from './ui';

// --- ZAHLENSTRAHL FÜR SCHÄTZFRAGEN ---
// Alle Team-Tipps als Punkte auf einer Linie; die richtige Zahl fährt danach ein.
// entries: [{ key, label, value, style, winner }]
const fmt = (n) => {
  if (!Number.isFinite(n)) return '–';
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return n.toLocaleString('de-DE', { maximumFractionDigits: digits });
};

export const layoutLanes = (items, widthPct) => {
  // Beschriftungen auf Reihen verteilen, damit sie sich nicht überlappen (Breite je Schild in % der Linie)
  const lanesEnd = [];
  return items.map(it => {
    const half = widthPct(it) / 2;
    let lane = lanesEnd.findIndex(end => it.pos - half >= end + 1);
    if (lane === -1) { lane = lanesEnd.length; lanesEnd.push(it.pos + half); } else lanesEnd[lane] = it.pos + half;
    return { ...it, lane };
  });
};

export function NumberLine({ entries, target }) {
  const [stage, setStage] = useState(0); // 0 = nur Tipps, 1 = Ziel fährt ein
  const track = useRef(null);
  const [trackW, setTrackW] = useState(900);
  useLayoutEffect(() => { if (track.current) setTrackW(track.current.offsetWidth || 900); }, []);
  useEffect(() => { setStage(0); const t = setTimeout(() => setStage(1), 900); return () => clearTimeout(t); }, [target, entries.length]);

  const values = entries.map(e => e.value).filter(Number.isFinite);
  if (!values.length) return null;
  const all = Number.isFinite(target) ? [...values, target] : values;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const pos = (v) => ((v - lo) / (hi - lo)) * 100;

  const sorted = entries.filter(e => Number.isFinite(e.value)).map(e => ({ ...e, pos: pos(e.value) })).sort((a, b) => a.pos - b.pos);
  const placed = layoutLanes(sorted, (it) => ((String(it.label).slice(0, 18).length * 8.5 + fmt(it.value).length * 8.5 + 70) / trackW) * 100);
  const lanes = Math.max(1, ...placed.map(p => p.lane + 1));
  const laneH = 62;
  const tPos = Number.isFinite(target) ? pos(target) : null;

  return (
    <div className="mt-8 border-t border-[#E6D6B8] pt-8">
      <h3 className="text-xl font-bold text-slate-600 mb-4">📏 Wer lag wie weit daneben?</h3>
      <div className="relative bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl px-10 pt-6 pb-16" style={{ color: '#14284B' }}>
        <div ref={track} className="relative" style={{ height: lanes * laneH + 40 }}>
          {/* Linie */}
          <div className="absolute left-0 right-0 h-1.5 rounded-full bg-[#14284B]/20" style={{ bottom: 18 }} />
          {/* Team-Tipps */}
          {placed.map(p => (
            <div key={p.key} className="absolute flex flex-col items-center -translate-x-1/2 transition-all duration-700" style={{ left: `${p.pos}%`, bottom: 12, zIndex: 2 }}>
              <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 whitespace-nowrap text-sm font-bold shadow-sm ${p.winner && stage ? 'bg-emerald-500 border-emerald-600 text-white' : 'bg-white border-[#E6D6B8]'}`} style={{ marginBottom: p.lane * laneH + 6 }}>
                {p.style && <TeamAvatar style={p.style} size="xs" />}
                <span className="max-w-[140px] truncate">{p.label}</span>
                <span className="font-mono">{fmt(p.value)}</span>
              </div>
              <div className="w-0.5 bg-[#14284B]/25 absolute" style={{ bottom: 6, height: p.lane * laneH + 6 }} />
              <div className={`w-4 h-4 rounded-full border-2 border-white shadow ${p.winner && stage ? 'bg-emerald-500' : 'bg-[#14284B]'}`} />
            </div>
          ))}
          {/* Richtige Zahl */}
          {tPos !== null && (
            <div className="absolute flex flex-col items-center -translate-x-1/2 transition-all ease-out" style={{ left: `${stage ? tPos : 0}%`, bottom: -52, opacity: stage ? 1 : 0, transitionDuration: '1400ms', zIndex: 1 }}>
              <div className="w-1 bg-[#D93A2B]/70" style={{ height: lanes * laneH + 70 }} />
              <div className="px-4 py-1.5 rounded-xl bg-[#D93A2B] text-white font-black text-xl shadow-lg whitespace-nowrap">🎯 {fmt(target)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
