import React, { useEffect, useRef, useState } from 'react';
import { TeamAvatar, ZoomImage } from './ui';
import { fmtPts, getPlayerStyle, isAnswerCorrect, usedJokerAt, vibrate } from '../lib/helpers';
import { fmtSec, getStopSec, getZoomAnswerSeconds, getZoomPoints, getZoomSeconds, getZoomTiers } from '../lib/zoomStop';

// ================= HANDY =================
// Zoom läuft lokal ab Erscheinen der Frage; Startzeit wird gemerkt (Neuladen setzt nicht zurück).
// Zeitstufen als Abschnitte von 0 bis Zoom-Ende: [{ from, to, points }]
const tierSegments = (q, D) => {
  const segs = []; let from = 0;
  getZoomTiers(q).forEach(t => { const to = Math.min(D, t.sec); if (to > from) { segs.push({ from, to, points: t.points }); from = to; } });
  if (from < D) segs.push({ from, to: D, points: Math.max(0, Number(q?.zoomLatePoints) || 0) });
  return segs;
};
const segColor = (pts, max) => (pts <= 0 ? '#CBD5E1' : max <= 1 ? '#D4A12A' : `hsl(42, ${45 + 35 * (pts / max)}%, ${70 - 22 * (pts / max)}%)`);

// 🎯 Live-Anzeige: In welcher Punktestufe bin ich gerade – und wie lange noch?
export function ZoomTierMeter({ q, elapsed, D }) {
  const segs = tierSegments(q, D);
  const max = Math.max(1, ...segs.map(x => x.points));
  const i = Math.max(0, segs.findIndex(x => elapsed <= x.to));
  const cur = segs[i] || segs[segs.length - 1];
  const next = segs[i + 1];
  const left = Math.max(0, cur.to - elapsed);
  const urgent = left <= 2 && next && next.points < cur.points;
  return (
    <div className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-black tracking-widest text-slate-400">JETZT STOPPEN =</div>
          <div className={`text-3xl font-black leading-none ${cur.points > 0 ? 'text-[#14284B]' : 'text-slate-400'}`} style={urgent ? { animation: 'qkPulse .5s ease-in-out infinite alternate' } : undefined}>
            {cur.points} {cur.points === 1 ? 'Punkt' : 'Punkte'}
          </div>
        </div>
        <div className={`text-right text-sm font-bold ${urgent ? 'text-[#D93A2B]' : 'text-slate-500'}`}>
          {next ? <>noch <span className="font-mono text-lg">{left.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</span><br />bis {next.points} {next.points === 1 ? 'Punkt' : 'Punkte'}</> : <>letzte Stufe</>}
        </div>
      </div>
      <div className="relative h-7 rounded-full overflow-hidden flex bg-[#E6D6B8]">
        {segs.map((x, k) => (
          <div key={k} className="h-full flex items-center justify-center text-xs font-black border-r-2 border-white/80 last:border-r-0"
            style={{ width: `${((x.to - x.from) / D) * 100}%`, background: segColor(x.points, max), color: x.points > 0 ? '#14284B' : '#64748B', opacity: k < i ? 0.35 : 1 }}>
            {x.points}
          </div>
        ))}
        <div className="absolute top-0 bottom-0 w-1 bg-[#D93A2B] shadow" style={{ left: `calc(${Math.min(100, (elapsed / D) * 100)}% - 2px)` }} />
      </div>
      <style>{`@keyframes qkPulse { from { transform: scale(1); } to { transform: scale(1.08); color: #D93A2B; } }`}</style>
    </div>
  );
}

export function ZoomStopPlayer({ q, room, player, onStop, onAnswer }) {
  const idx = room.currentQuestionIndex;
  const D = getZoomSeconds(q), A = getZoomAnswerSeconds(q);
  const key = `qk-zoom-${room.id}-${idx}-${room.questionStartedAt || ''}`;
  const [t0] = useState(() => {
    try { const v = Number(sessionStorage.getItem(key)); if (v > 0) return v; } catch (e) {}
    const now = Date.now(); try { sessionStorage.setItem(key, String(now)); } catch (e) {}
    return now;
  });
  const serverStop = getStopSec(player, idx);
  const [localStop, setLocalStop] = useState(null); // { sec, at }
  const stopSec = serverStop ?? localStop?.sec ?? null;
  const stoppedAt = localStop?.at ?? (serverStop !== null ? t0 + serverStop * 1000 : null);
  const [now, setNow] = useState(Date.now());
  const [v, setV] = useState('');
  const sent = player.currentAnswer !== null && player.currentAnswer !== undefined && player.currentAnswer !== '';
  const submitted = useRef(false);

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 100); return () => clearInterval(id); }, []);
  const elapsed = Math.max(0, (now - t0) / 1000);

  // Zeit für den Zoom abgelaufen → automatisch stoppen
  useEffect(() => { if (stopSec === null && elapsed >= D) stop(D); }); // eslint-disable-line react-hooks/exhaustive-deps
  const answerLeft = stoppedAt ? Math.max(0, A - (now - stoppedAt) / 1000) : A;
  // Antwortzeit abgelaufen → abschicken, was da ist
  useEffect(() => {
    if (stopSec !== null && !sent && !submitted.current && answerLeft <= 0) { submitted.current = true; onAnswer(v.trim() || '–'); }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  function stop(sec) {
    if (stopSec !== null) return;
    const s = Math.round(Math.min(D, sec) * 10) / 10;
    setLocalStop({ sec: s, at: Date.now() });
    vibrate(80);
    onStop(s);
  }
  const send = () => { if (submitted.current || !v.trim()) return; submitted.current = true; onAnswer(v.trim()); };

  const progress = (stopSec ?? elapsed) / D;
  return (
    <div className="space-y-4">
      {/* Während des Zooms: Bild etwas kleiner, damit Stopp-Knopf ohne Scrollen sichtbar ist.
          Beim Antworten: Eingabe nach oben, Bild klein darunter – passt auch mit offener Handy-Tastatur. */}
      {(stopSec === null || sent) && <ZoomImage q={q} progress={Math.min(1, progress)} maxH={sent ? '26vh' : '30vh'} tickMs={120} showBadge={false} />}
      {stopSec === null ? (
        <>
          <ZoomTierMeter q={q} elapsed={elapsed} D={D} />
          <button onPointerDown={(e) => { e.preventDefault(); stop(elapsed); }} className="w-full bg-[#D93A2B] text-white py-5 rounded-3xl text-3xl font-black shadow-xl active:scale-95 transition-transform">✋ STOPP!</button>
          <p className="text-xs text-center text-slate-400">Drückt Stopp, sobald ihr es erkannt habt – je früher, desto mehr Punkte. Es gibt nur eine Chance!</p>
        </>
      ) : sent ? (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-2xl p-5 text-center">
          <div className="text-sm font-bold text-slate-400">Gestoppt nach {fmtSec(stopSec)}</div>
          <div className="text-2xl font-black text-[#14284B] mt-1">„{player.currentAnswer}“</div>
          <div className="text-sm text-slate-500 mt-2">Abgegeben – gleich gibt's die Auflösung auf dem Beamer!</div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <span className="font-bold text-[#14284B]">✋ Gestoppt nach {fmtSec(stopSec)}<span className="block text-sm text-slate-500 font-semibold">= {getZoomPoints(q, stopSec)} {getZoomPoints(q, stopSec) === 1 ? 'Punkt' : 'Punkte'}, wenn's richtig ist</span></span>
            <span className={`font-mono text-3xl font-black ${answerLeft <= 3 ? 'text-[#D93A2B]' : 'text-[#14284B]'}`}>{Math.ceil(answerLeft)}</span>
          </div>
          <input autoFocus value={v} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') send(); }} placeholder="Was ist es?"
            className="w-full bg-white p-5 rounded-2xl border-2 border-[#D4A12A] outline-none text-lg" />
          <button onClick={send} disabled={!v.trim()} className="w-full bg-[#D4A12A] text-white py-4 rounded-2xl font-bold shadow-md disabled:opacity-50">Abschicken</button>
          <ZoomImage q={q} progress={Math.min(1, progress)} maxH="20vh" tickMs={120} showBadge={false} />
        </div>
      )}
    </div>
  );
}

// ================= BEAMER: während des Zooms =================
export function ZoomStopLive({ q, room, players }) {
  const idx = room.currentQuestionIndex;
  const stopped = players.filter(p => getStopSec(p, idx) !== null);
  return (
    <div className="mb-8 rounded-3xl border border-[#E6D6B8] bg-[#FFFBF3] p-8 text-center" style={{ color: '#14284B' }}>
      <div className="text-7xl mb-3">🔍</div>
      <p className="text-3xl font-bold">Der Zoom läuft auf euren Handys!</p>
      <p className="text-xl text-slate-500 mt-2">Drückt Stopp, sobald ihr es erkannt habt – je früher, desto mehr Punkte.</p>
      <div className="flex flex-wrap justify-center gap-2 mt-6">
        {players.map(p => {
          const s = getStopSec(p, idx) !== null;
          return (
            <span key={p.id} className={`flex items-center gap-2 rounded-full pl-1.5 pr-4 py-1 font-bold border-2 transition-all ${s ? 'bg-[#14284B] text-[#F4E9D4] border-[#14284B]' : 'bg-white text-slate-400 border-[#E6D6B8]'}`}>
              <TeamAvatar style={getPlayerStyle(p, players)} size="xs" />{p.team || p.name} {s ? '✋' : '…'}
            </span>
          );
        })}
      </div>
      <p className="text-sm font-bold text-slate-400 mt-4">{stopped.length} / {players.length} gestoppt</p>
    </div>
  );
}

// ================= BEAMER: Auflösung =================
// Erst zoomt das Bild langsam heraus (Aha!), danach kommen Lösung, Antworten, Zeiten und Punkte.
export function ZoomStopReveal({ q, room, players, isBeamer, onCorrect }) {
  const idx = room.currentQuestionIndex;
  const [stage, setStage] = useState(0); // 0 = Start-Ausschnitt, 1 = zoomt raus, 2 = Ergebnisse
  useEffect(() => {
    setStage(0);
    const a = setTimeout(() => setStage(1), 500);
    const b = setTimeout(() => setStage(2), 500 + 4200);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [idx]);

  const rows = players
    .map(p => ({ p, sec: getStopSec(p, idx), ans: p.currentAnswer, mult: usedJokerAt(p, idx) ? 2 : 1 }))
    .filter(r => r.sec !== null || (r.ans && r.ans !== ''))
    .sort((a, b) => (a.sec ?? 1e9) - (b.sec ?? 1e9));

  return (
    <div className="space-y-6">
      <ZoomImage q={q} progress={0} revealed={stage >= 1} revealMs={4000} maxH="50vh" showBadge={false} />
      {stage < 2 && <p className="text-center text-2xl font-bold text-slate-400 animate-pulse">🔍 …</p>}
      {stage === 2 && (
        <div className="space-y-4" style={{ animation: 'qkZsIn .6s ease-out' }}>
          <div className="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-5 text-center" style={{ color: '#14284B' }}>
            <div className="text-sm font-black tracking-widest text-emerald-700">LÖSUNG</div>
            <div className="text-4xl font-black mt-1">{String(q.correctValue || '').split('|')[0].trim() || '–'}</div>
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            {rows.map(({ p, sec, ans, mult }, i) => {
              const right = ans && ans !== '–' && isAnswerCorrect(ans, q.correctValue || '');
              const suggest = getZoomPoints(q, sec);
              const pts = p.currentAwardedPoints || 0;
              return (
                <div key={p.id} className={`rounded-2xl border-2 p-4 flex items-center gap-4 ${pts > 0 ? 'bg-emerald-50 border-emerald-400' : 'bg-[#FFFBF3] border-[#E6D6B8]'}`} style={{ color: '#14284B', animation: `qkZsIn .4s ease-out ${i * 0.12}s both` }}>
                  <TeamAvatar style={getPlayerStyle(p, players)} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="font-bold truncate">{p.team || p.name} {mult === 2 && <span title="Joker">🌟</span>}</div>
                    <div className="text-xl font-black truncate">„{ans || '–'}“</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-bold text-slate-500">⏱ {fmtSec(sec)}</div>
                    <div className={`text-2xl font-black ${pts > 0 ? 'text-emerald-600' : 'text-slate-300'}`}>{pts > 0 ? `+${fmtPts(pts)}` : '0'}</div>
                  </div>
                  {!isBeamer && onCorrect && (
                    <div className="flex flex-col gap-1">
                      <button onClick={() => onCorrect(p.id, suggest || 1)} className={`px-2 py-1 rounded-lg text-xs font-bold ${pts > 0 ? 'bg-emerald-500 text-white' : 'bg-white border border-[#E6D6B8] text-emerald-700'}`} title="Als richtig werten">✓ {fmtPts((suggest || 1) * mult)}</button>
                      <button onClick={() => onCorrect(p.id, 0)} className={`px-2 py-1 rounded-lg text-xs font-bold ${pts === 0 ? 'bg-red-500 text-white' : 'bg-white border border-[#E6D6B8] text-red-500'}`} title="Als falsch werten">✗ 0</button>
                      {!right && pts === 0 && ans && ans !== '–' && <span className="text-[10px] text-slate-400 text-center">auto: falsch</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {rows.length === 0 && <p className="text-center text-slate-400">Niemand hat gestoppt.</p>}
        </div>
      )}
      <style>{`@keyframes qkZsIn { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}
