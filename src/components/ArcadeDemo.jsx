import React, { useEffect, useState } from 'react';
import { FLAG_SET, SeagullGame } from './ArcadeGames';

// --- DEMO-SCHLEIFEN FÜR DIE SPIELHALLE ---
// Laufen von selbst (ohne Ton, ohne Eingabe), damit alle sehen, wie das Spiel funktioniert,
// bevor der Quizmaster auf „Los geht's“ drückt.

// Gemeinsame Uhr: Millisekunden seit Start, läuft in Schleife
const useLoopClock = (total, tick = 80) => {
  const [t, setT] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setT((Date.now() - start) % total), tick);
    return () => clearInterval(id);
  }, [total, tick]);
  return t;
};

const Finger = ({ big }) => (
  <span className="absolute pointer-events-none" style={{ right: '-6%', bottom: '-18%', fontSize: big ? 46 : 30, filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.4))', animation: 'qkTap .35s ease-out' }}>👆</span>
);

// ================= 🚩 SIGNALFLAGGEN-MEMO =================
function FlagsDemo({ big }) {
  const flags = FLAG_SET.slice(0, 8);
  const seq = [0, 3, 6];
  const SHOW = 900, GAP = 250, TAP = 800;
  const tShowEnd = 600 + seq.length * (SHOW + GAP);
  const tTapStart = tShowEnd + 700;
  const tTapEnd = tTapStart + seq.length * TAP;
  const total = tTapEnd + 2600;
  const t = useLoopClock(total);

  let stage = 'wait', showIdx = -1, tapIdx = -1;
  if (t >= 600 && t < tShowEnd) {
    stage = 'show';
    const k = Math.floor((t - 600) / (SHOW + GAP));
    showIdx = (t - 600) % (SHOW + GAP) < SHOW ? k : -1;
  } else if (t >= tShowEnd && t < tTapEnd) {
    stage = 'input';
    tapIdx = t >= tTapStart ? Math.floor((t - tTapStart) / TAP) : -1;
  } else if (t >= tTapEnd && t < tTapEnd + 1300) stage = 'good';
  else if (t >= tTapEnd + 1300) stage = 'next';
  const tapping = stage === 'input' && tapIdx >= 0 && (t - tTapStart) % TAP < 420;
  const doneTaps = stage === 'input' ? Math.max(0, tapIdx + (tapping ? 0 : 1)) : stage === 'good' || stage === 'next' ? seq.length : 0;

  return (
    <div className="space-y-3 select-none">
      <div className="flex justify-between text-xs font-black tracking-widest" style={{ color: '#94A3B8' }}>
        <span>🚩 {seq.length} FLAGGEN</span>
        <span>{stage === 'show' ? 'GUT AUFPASSEN …' : stage === 'input' ? 'JETZT IHR!' : ''}</span>
      </div>
      <div className="rounded-2xl flex items-center justify-center" style={{ background: '#14284B', height: big ? 190 : 120 }}>
        {stage === 'show' && showIdx >= 0 && <div className="rounded-lg overflow-hidden shadow-2xl" style={{ width: big ? 200 : 130, height: big ? 133 : 86, animation: 'qkFlagIn .25s ease-out' }}>{flags[seq[showIdx]].svg}</div>}
        {(stage === 'wait' || (stage === 'show' && showIdx < 0)) && <div style={{ color: 'rgba(244,233,212,.4)', fontSize: big ? 48 : 34 }}>⚓</div>}
        {stage === 'input' && <div className="font-bold" style={{ color: '#F4E9D4', fontSize: big ? 26 : 18 }}>Flagge {Math.min(seq.length, doneTaps + 1)} von {seq.length}</div>}
        {stage === 'good' && <div className="font-black" style={{ color: '#34D399', fontSize: big ? 38 : 26 }}>✓ Richtig!</div>}
        {stage === 'next' && <div className="font-black text-center" style={{ color: '#F2C230', fontSize: big ? 28 : 19 }}>Nächste Runde:<br />eine Flagge mehr!</div>}
      </div>
      <div className="flex justify-center gap-1.5">
        {seq.map((_, i) => <span key={i} className="rounded-full" style={{ width: 10, height: 10, background: stage === 'show' && i <= showIdx ? '#D4A12A' : i < doneTaps ? '#10B981' : '#E6D6B8' }} />)}
      </div>
      <div className="grid grid-cols-4 gap-2" style={{ opacity: stage === 'input' ? 1 : 0.4 }}>
        {flags.map((f, i) => {
          const active = tapping && seq[tapIdx] === i;
          return (
            <div key={f.key} className="relative rounded-lg overflow-visible" style={{ aspectRatio: '3 / 2' }}>
              <div className="w-full h-full rounded-lg overflow-hidden" style={{ border: `3px solid ${active ? '#D4A12A' : '#fff'}`, transform: active ? 'scale(.9)' : 'none', transition: 'transform .1s', boxShadow: '0 2px 4px rgba(0,0,0,.2)' }}>{f.svg}</div>
              {active && <Finger big={big} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ================= 🐟 HAU DEN HERING =================
const HERING_PLAN = [
  { at: 400, hole: 4, crab: false, tap: 1100, end: 1700 },
  { at: 1900, hole: 0, crab: true, tap: null, end: 3300 },
  { at: 3500, hole: 7, crab: false, tap: 4100, end: 4700 },
  { at: 4900, hole: 2, crab: false, tap: 5400, end: 6000 },
  { at: 6200, hole: 5, crab: true, tap: 6800, end: 7400 },
];
const HERING_TOTAL = 9200;

function HeringDemo({ big }) {
  const t = useLoopClock(HERING_TOTAL, 60);
  const score = HERING_PLAN.reduce((sum, e) => sum + (e.tap !== null && t >= e.tap ? (e.crab ? -2 : 1) : 0), 0);
  const fish = HERING_PLAN.filter(e => !e.crab && e.tap !== null && t >= e.tap).length;
  const crabs = HERING_PLAN.filter(e => e.crab && e.tap !== null && t >= e.tap).length;
  const cur = HERING_PLAN.find(e => t >= e.at && t < e.end);
  const caption = !cur ? (t >= 7400 ? `🐟 ${fish} · 🦀 ${crabs} (−${crabs * 2}) = ${score} Punkte` : 'Gleich taucht was auf …')
    : cur.crab ? (cur.tap !== null && t >= cur.tap ? '❌ Krabbe erwischt: −2 Punkte!' : '🦀 Krabbe? Finger weg!')
    : (t >= cur.tap ? '💥 Hering erwischt: +1' : '🐟 Hering! Schnell antippen!');

  return (
    <div className="space-y-3 select-none">
      <div className="flex justify-between items-end">
        <div>
          <div className="text-xs font-black tracking-widest" style={{ color: '#94A3B8' }}>PUNKTE</div>
          <div className="font-black font-mono" style={{ fontSize: big ? 44 : 30, color: '#14284B', lineHeight: 1 }}>{score}</div>
        </div>
        <div className="font-bold text-right" style={{ fontSize: big ? 18 : 13, color: score < 0 || (cur && cur.crab) ? '#B91C1C' : '#14284B', maxWidth: '65%' }}>{caption}</div>
      </div>
      <div className="grid grid-cols-3 gap-2 p-2 rounded-2xl" style={{ background: 'linear-gradient(180deg,#2B5B94,#14284B)' }}>
        {Array.from({ length: 9 }).map((_, i) => {
          const e = cur && cur.hole === i ? cur : null;
          const hit = e && e.tap !== null && t >= e.tap;
          const tapping = e && e.tap !== null && t >= e.tap - 250 && t < e.tap + 250;
          return (
            <div key={i} className="relative aspect-square rounded-full overflow-visible">
              <div className="absolute inset-0 rounded-full overflow-hidden flex items-center justify-center" style={{ background: 'radial-gradient(circle at 50% 40%, #0E1D38 55%, #1E3A66 56%, #2B5B94 70%)' }}>
                {e && <span style={{ fontSize: big ? 46 : 30, animation: hit ? 'qkHitOut .4s forwards' : 'qkPopIn .25s ease-out' }}>{hit ? (e.crab ? '❌' : '💥') : e.crab ? '🦀' : '🐟'}</span>}
              </div>
              {tapping && <Finger big={big} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ================= Rahmen =================
export function ArcadeDemo({ type, big = false }) {
  return (
    <div className="relative">
      <div className="absolute -top-3 left-4 z-10 px-3 py-1 rounded-full text-xs font-black tracking-widest" style={{ background: '#D4A12A', color: '#14284B' }}>▶ DEMO</div>
      <div className="rounded-3xl p-4 pt-5" style={{ background: '#FFFBF3', border: '1px solid #E6D6B8' }}>
        {type === 'flags' && <FlagsDemo big={big} />}
        {type === 'hering' && <HeringDemo big={big} />}
        {type === 'seagull' && <div className="mx-auto" style={{ maxWidth: big ? 300 : 220 }}><SeagullGame seed="demo-möwe" demo onFinish={() => {}} /></div>}
      </div>
      <style>{`
        @keyframes qkTap { from { transform: translate(10px, 10px) scale(1.2); opacity: .3; } to { transform: none; opacity: 1; } }
        @keyframes qkFlagIn { from { transform: scale(.6) rotate(-6deg); opacity: 0; } to { transform: none; opacity: 1; } }
        @keyframes qkPopIn { from { transform: translateY(60%) scale(.6); } to { transform: none; } }
        @keyframes qkHitOut { to { transform: scale(1.4); opacity: 0; } }
      `}</style>
    </div>
  );
}
