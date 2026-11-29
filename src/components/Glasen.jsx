import React, { useEffect, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { TeamAvatar } from './ui';
import { getTeamId, getTeamStyle, vibrate } from '../lib/helpers';
import { Sound } from '../lib/sound';

// --- GLASEN: Zeitgefühl ---
// Jedes Gerät startet selbst, sieht die Sekunden nur am Anfang und stoppt dann blind.
// Wer am nächsten an der Zielzeit liegt, gewinnt. Gemessen wird nur auf dem eigenen Gerät – Verzögerungen spielen keine Rolle.

export const GLASEN_POINTS = [3, 2, 1];
export const getGlasenTarget = (q) => Math.min(60, Math.max(3, Number(q?.glasenTarget) || 10));
export const getGlasenVisible = (q) => Math.max(0, Math.min(getGlasenTarget(q) - 1, Number(q?.glasenVisible ?? 3)));
const fmtSec = (ms) => (ms / 1000).toFixed(2).replace('.', ',');

export const computeGlasenResults = (room, players, q) => {
  const target = getGlasenTarget(q) * 1000;
  const teams = {};
  (players || []).forEach(p => {
    const id = getTeamId(p);
    if (!teams[id]) teams[id] = { name: id, best: null, members: [] };
    const r = p.glasen && p.glasen.id === room.glasenId ? p.glasen.time : null;
    teams[id].members.push({ name: p.name, time: r });
    if (r !== null && (teams[id].best === null || Math.abs(r - target) < Math.abs(teams[id].best - target))) teams[id].best = r;
  });
  const rows = Object.values(teams).map(t => ({ ...t, diff: t.best === null ? null : t.best - target }));
  rows.sort((a, b) => (a.diff === null) - (b.diff === null) || Math.abs(a.diff) - Math.abs(b.diff));
  rows.forEach(r => {
    r.place = r.diff === null ? rows.length : 1 + rows.filter(o => o.diff !== null && Math.abs(o.diff) < Math.abs(r.diff) - 1e-9).length;
    r.points = r.diff === null ? 0 : (GLASEN_POINTS[r.place - 1] || 0);
  });
  return rows;
};

// --- BEAMER / HOST ---
export function GlasenHostView({ room, q, players, isBeamer, soundOn, onNext, isLastQuestion, footer }) {
  const idx = room.currentQuestionIndex;
  const result = room.glasenHistory?.[idx] || null;
  const phase = result ? 'done' : room.glasenPhase === 'open' ? 'open' : 'ready';
  const target = getGlasenTarget(q);
  const latest = useRef({ room, players });
  latest.current = { room, players };
  const finishing = useRef(false);
  useEffect(() => { finishing.current = false; }, [room.glasenId]);

  const teamIds = [...new Set((players || []).map(p => getTeamId(p)))];
  const stopped = teamIds.filter(id => players.some(p => getTeamId(p) === id && p.glasen && p.glasen.id === room.glasenId));

  const open = () => updateDoc(doc(db, 'rooms', room.id), { glasenPhase: 'open', glasenId: `${idx}-${Date.now()}` });
  const finish = async () => {
    const { room: r, players: ps } = latest.current;
    if (finishing.current || r.glasenHistory?.[idx]) return;
    finishing.current = true;
    const res = computeGlasenResults(r, ps, q);
    const teamScores = { ...(r.teamScores || {}) };
    res.forEach(x => { if (x.points) teamScores[x.name] = (teamScores[x.name] || 0) + x.points; });
    await updateDoc(doc(db, 'rooms', r.id), { teamScores, [`glasenHistory.${idx}`]: res, glasenPhase: 'done' });
  };
  useEffect(() => { if (soundOn && phase === 'done') Sound.fanfare(true); }, [phase]);
  useEffect(() => {
    if (isBeamer || phase !== 'open') return;
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (e.repeat || tag === 'input' || tag === 'textarea') return;
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); finish(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isBeamer, phase]);

  return (
    <div className="max-w-5xl mx-auto py-6 space-y-6">
      <div>
        <div className="inline-flex bg-[#14284B] text-[#F4E9D4] rounded-full px-5 py-2 text-sm font-black tracking-[0.15em]">🔔 GLASEN · ZEITGEFÜHL</div>
        <h2 className="text-6xl mt-3">{q.q || 'Glasen'}</h2>
      </div>

      {phase !== 'done' && (
        <div className="bg-[#14284B] text-[#F4E9D4] rounded-3xl p-10 text-center">
          <div className="text-2xl font-bold opacity-80">Stoppt die Uhr bei genau</div>
          <div className="font-mono text-[9rem] leading-none text-[#D4A12A] my-2">{target},00</div>
          <div className="text-2xl font-bold opacity-80">Sekunden – nach {getGlasenVisible(q)} Sekunden wird die Uhr unsichtbar!</div>
        </div>
      )}

      {phase === 'open' && (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl p-6">
          <div className="text-xl font-bold text-[#14284B] mb-4">⏱️ Gestoppt: {stopped.length} / {teamIds.length}</div>
          <div className="flex flex-wrap gap-3">
            {teamIds.map(id => {
              const done = stopped.includes(id);
              return (
                <span key={id} className={`flex items-center gap-2 pl-1 pr-4 py-1 rounded-full border-2 font-bold ${done ? 'bg-emerald-50 border-emerald-400 text-[#14284B]' : 'bg-white border-[#E6D6B8] text-slate-400'}`}>
                  <TeamAvatar style={getTeamStyle(id, players)} size="sm" /> {id} {done ? '✓' : '…'}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {phase === 'done' && result && (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl overflow-hidden">
          {result.map((r, i) => (
            <div key={r.name} className="flex items-center gap-4 px-6 py-4 border-t border-[#EFE3CC] first:border-t-0 text-[#14284B]" style={{ animation: `qkRow .5s ease-out ${(result.length - i) * 0.35}s both` }}>
              <span className="text-3xl w-12">{r.diff !== null && r.place <= 3 ? ['🥇', '🥈', '🥉'][r.place - 1] : `${r.place}.`}</span>
              <TeamAvatar style={getTeamStyle(r.name, players)} size="md" />
              <span className="flex-1 font-bold text-xl truncate">{r.name}</span>
              <span className="font-mono text-4xl">{r.best === null ? '—' : `${fmtSec(r.best)} s`}</span>
              <span className={`w-28 text-right font-bold ${r.diff === null ? 'text-slate-400' : Math.abs(r.diff) < 100 ? 'text-emerald-600' : 'text-slate-500'}`}>{r.diff === null ? 'nicht gestoppt' : `${r.diff >= 0 ? '+' : '−'}${fmtSec(Math.abs(r.diff))}`}</span>
              <span className="w-16 text-right font-mono text-3xl text-[#D4A12A]">{r.points ? `+${r.points}` : ''}</span>
            </div>
          ))}
          <style>{`@keyframes qkRow { from { opacity: 0; transform: translateX(-30px); } to { opacity: 1; transform: none; } }`}</style>
        </div>
      )}

      {!isBeamer && (
        <div className="flex gap-4">
          {phase === 'ready' && <button onClick={open} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">🔔 Los geht's!</button>}
          {phase === 'open' && <button onClick={finish} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">🏁 Auflösen</button>}
          {phase === 'done' && <button onClick={onNext} className="flex-1 bg-emerald-500 text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">{isLastQuestion ? 'Zur Siegerehrung' : 'Weiter'}</button>}
        </div>
      )}
      {footer}
    </div>
  );
}

// --- HANDY ---
export function GlasenPlayerView({ room, q, player, players }) {
  const idx = room.currentQuestionIndex;
  const result = room.glasenHistory?.[idx] || null;
  const phase = result ? 'done' : room.glasenPhase === 'open' ? 'open' : 'ready';
  const target = getGlasenTarget(q);
  const visible = getGlasenVisible(q);
  const myResult = player.glasen && player.glasen.id === room.glasenId ? player.glasen.time : null;
  const [startAt, setStartAt] = useState(null);
  const [now, setNow] = useState(0);
  const [stoppedLocal, setStoppedLocal] = useState(null);
  const raf = useRef(null);

  useEffect(() => { setStartAt(null); setStoppedLocal(null); }, [room.glasenId]);
  useEffect(() => {
    if (!startAt || stoppedLocal !== null) return;
    const tick = () => { setNow(performance.now() - startAt); raf.current = requestAnimationFrame(tick); };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [startAt, stoppedLocal]);

  const card = 'bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto text-center';

  if (phase === 'done') {
    const mine = result.find(r => r.name === getTeamId(player));
    return (
      <div className={`${card} py-12 px-6`}>
        <div className="text-6xl mb-4">{mine && mine.diff !== null && mine.place <= 3 ? ['🥇', '🥈', '🥉'][mine.place - 1] : '🔔'}</div>
        <h2 className="text-3xl mb-2">{mine && mine.diff !== null ? `Platz ${mine.place}` : 'Glasen vorbei'}</h2>
        {myResult !== null && <p className="text-slate-500 text-lg">Du hast bei {fmtSec(myResult)} s gestoppt ({myResult - target * 1000 >= 0 ? '+' : '−'}{fmtSec(Math.abs(myResult - target * 1000))} s)</p>}
        {mine && mine.points > 0 && <p className="text-[#B98A1C] font-bold text-xl mt-2">+{mine.points} Punkte</p>}
      </div>
    );
  }
  if (phase === 'ready') {
    return (
      <div className={`${card} py-12 px-6`}>
        <div className="text-6xl mb-4">🔔</div>
        <h2 className="text-3xl mb-3">Glasen!</h2>
        <p className="text-slate-500 text-lg">Starte die Uhr und stoppe sie bei genau <b>{target} Sekunden</b>. Nach {visible} Sekunden wird sie unsichtbar …</p>
      </div>
    );
  }
  if (myResult !== null || stoppedLocal !== null) {
    return (
      <div className={`${card} py-14 px-6`}>
        <div className="text-6xl mb-4">⏱️</div>
        <h2 className="text-3xl mb-2">Gestoppt!</h2>
        <p className="text-slate-500 text-lg">Wie nah warst du dran? Das erfahrt ihr bei der Auflösung …</p>
      </div>
    );
  }

  const running = startAt !== null;
  const hidden = running && now > visible * 1000;
  const press = (e) => {
    e.preventDefault();
    if (!running) { setStartAt(performance.now()); setNow(0); vibrate(30); return; }
    const t = Math.round(performance.now() - startAt);
    setStoppedLocal(t);
    vibrate(60);
    updateDoc(doc(db, 'players', player.id), { glasen: { id: room.glasenId, time: t } }).catch(() => {});
  };

  return (
    <div className="max-w-md mx-auto text-center select-none" style={{ touchAction: 'manipulation' }}>
      <div className="font-mono text-7xl text-[#14284B] mb-2" style={{ minHeight: 90 }}>{!running ? '0,00' : hidden ? '🙈' : fmtSec(now)}</div>
      <p className="text-slate-500 mb-6 font-bold">{!running ? `Ziel: ${target},00 Sekunden` : hidden ? 'Jetzt zählt dein Gefühl …' : 'Gleich wird die Uhr unsichtbar!'}</p>
      <div style={{ position: 'relative', width: 'min(80vw, 300px)', height: 'min(80vw, 300px)', margin: '0 auto' }}>
        <button onPointerDown={press} aria-label={running ? 'Stopp' : 'Start'}
          style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: 'none', cursor: 'pointer', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent',
            background: running ? '#D93A2B' : '#14284B', boxShadow: `0 10px 0 ${running ? '#9E2A1F' : '#0E1D38'}`, color: '#F4E9D4',
            fontFamily: "'DM Serif Display', serif", fontSize: 54 }}>
          {running ? 'STOPP' : 'START'}
        </button>
      </div>
    </div>
  );
}
