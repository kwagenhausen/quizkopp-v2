import React, { useEffect, useRef, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { TeamAvatar } from './ui';
import { getTeamId, getTeamStyle, vibrate } from '../lib/helpers';
import { Sound } from '../lib/sound';
import { FlagMemoGame, HeringGame, SeagullGame, FLAG_SET } from './ArcadeGames';
import { ArcadeDemo } from './ArcadeDemo';

// --- SPIELHALLE: Mini-Games, die jedes Handy selbst spielt ---
// Der Quizmaster gibt frei, jedes Gerät spielt (ggf. mehrere Versuche), der beste Wert des Teams zählt.
// Alle Teams bekommen dieselbe Zufallsfolge (gleicher Startwert) – das ist fair.
// Die drei besten Teams bekommen 3 · 2 · 1 Punkte (Gleichstand = gleicher Platz).

export const ARCADE_POINTS = [3, 2, 1];
export const ARCADE_TYPES = ['flags', 'hering', 'seagull'];

export const ARCADE_INFO = {
  flags: {
    icon: '🚩', title: 'Signalflaggen-Memo', badge: 'SIGNALFLAGGEN · MERKEN',
    howto: 'Merkt euch die Flaggenfolge und tippt sie nach. Jede Runde kommt eine Flagge dazu – wie weit schafft ihr es?',
    unit: (n) => `${n} Flagge${n === 1 ? '' : 'n'}`,
  },
  hering: {
    icon: '🐟', title: 'Hau den Hering', badge: 'HAU DEN HERING · REAKTION',
    howto: 'Tippt die Heringe an, bevor sie wieder abtauchen (+1). Aber Finger weg von den Krabben – jede kostet 2 Punkte!',
    unit: (n) => `${n} Punkt${n === 1 ? '' : 'e'}`,
    detail: (n, d) => d ? `🐟 ${d.fish}${d.crabs ? ` · 🦀 ${d.crabs} (−${d.crabs * 2})` : ' · 🦀 0'} = ${n}` : null,
  },
  seagull: {
    icon: '🕊️', title: 'Möwenflug', badge: 'MÖWENFLUG · GESCHICK',
    howto: 'Tippt, damit die Möwe flattert, und lenkt sie durch die Lücken zwischen den Dalben. Jede Lücke zählt!',
    unit: (n) => `${n} Dalbe${n === 1 ? '' : 'n'}`,
  },
};

export const getArcadeAttempts = (q) => (q?.type === 'hering' ? 1 : Math.min(5, Math.max(1, Number(q?.arcadeAttempts) || 2)));
export const getHeringSeconds = (q) => Math.min(60, Math.max(15, Number(q?.heringSeconds) || 30));
export const getFlagStart = (q) => Math.min(6, Math.max(2, Number(q?.flagStart) || 3));
export const getFlagCount = (q) => (Number(q?.flagCount) === 6 ? 6 : 8);

const historyOf = (room) => room.arcadeHistory || {};
// Wert anzeigen – bei Hau den Hering als Rechnung: Heringe, Krabben = Punkte
const showScore = (info, n, d) => (info.detail && info.detail(n, d)) || info.unit(n);

export const computeArcadeResults = (room, players) => {
  const teams = {};
  (players || []).forEach(p => {
    const id = getTeamId(p);
    if (!teams[id]) teams[id] = { name: id, best: null, detail: null };
    const s = p.arcade && p.arcade.id === room.arcadeId ? p.arcade.best : null;
    if (s !== null && s !== undefined && (teams[id].best === null || s > teams[id].best)) { teams[id].best = s; teams[id].detail = p.arcade.detail || null; }
  });
  const rows = Object.values(teams);
  rows.sort((a, b) => (a.best === null) - (b.best === null) || (b.best || 0) - (a.best || 0));
  rows.forEach(r => {
    r.place = r.best === null ? rows.length : 1 + rows.filter(o => o.best !== null && o.best > r.best).length;
    r.points = r.best === null || r.best <= 0 ? 0 : (ARCADE_POINTS[r.place - 1] || 0);
  });
  return rows;
};

// --- BEAMER / HOST ---
export function ArcadeHostView({ room, q, players, isBeamer, soundOn, onNext, isLastQuestion, footer }) {
  const info = ARCADE_INFO[q.type];
  const idx = room.currentQuestionIndex;
  const result = historyOf(room)[idx] || null;
  const phase = result ? 'done' : room.arcadePhase === 'open' ? 'open' : 'ready';
  const latest = useRef({ room, players });
  latest.current = { room, players };
  const finishing = useRef(false);
  useEffect(() => { finishing.current = false; }, [room.arcadeId]);

  const live = phase === 'open' ? computeArcadeResults(room, players) : [];
  const attempts = getArcadeAttempts(q);
  const finishedTeams = [...new Set((players || []).filter(p => p.arcade && p.arcade.id === room.arcadeId && p.arcade.tries >= attempts).map(getTeamId))];
  const teamCount = new Set((players || []).map(getTeamId)).size;

  const open = () => updateDoc(doc(db, 'rooms', room.id), { arcadePhase: 'open', arcadeId: `${idx}-${Date.now()}` });
  const finish = async () => {
    const { room: r, players: ps } = latest.current;
    if (finishing.current || historyOf(r)[idx]) return;
    finishing.current = true;
    const res = computeArcadeResults(r, ps);
    const teamScores = { ...(r.teamScores || {}) };
    res.forEach(x => { if (x.points) teamScores[x.name] = (teamScores[x.name] || 0) + x.points; });
    await updateDoc(doc(db, 'rooms', r.id), { teamScores, [`arcadeHistory.${idx}`]: res, arcadePhase: 'done' });
  };
  useEffect(() => { if (soundOn && phase === 'done') Sound.fanfare(true); }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const settings = q.type === 'hering' ? `${getHeringSeconds(q)} Sekunden` : `${attempts} Versuch${attempts === 1 ? '' : 'e'} pro Handy – der beste zählt`;

  return (
    <div className="max-w-5xl mx-auto py-6 space-y-6">
      <div>
        <div className="inline-flex bg-[#14284B] text-[#F4E9D4] rounded-full px-5 py-2 text-sm font-black tracking-[0.15em]">{info.icon} {info.badge}</div>
        <h2 className="text-6xl mt-3">{q.q || info.title}</h2>
      </div>

      {phase === 'ready' && (
        <div className="bg-[#14284B] text-[#F4E9D4] rounded-3xl p-8 grid grid-cols-[minmax(0,400px)_minmax(0,1fr)] gap-10 items-center">
          <div className="text-[#14284B]"><ArcadeDemo type={q.type} big /></div>
          <div className="space-y-5">
            <div className="text-xs font-black tracking-[0.25em] opacity-60">SO GEHT'S</div>
            <p className="text-3xl font-bold leading-snug">{info.howto}</p>
            {q.type === 'flags' && (
              <div className="flex flex-wrap gap-2">{FLAG_SET.slice(0, getFlagCount(q)).map(f => <span key={f.key} className="w-14 h-10 rounded overflow-hidden shadow-lg">{f.svg}</span>)}</div>
            )}
            <p className="text-xl opacity-70">{settings} · Die besten drei Teams bekommen 3 · 2 · 1 Punkte</p>
            <p className="text-lg font-bold text-[#D4A12A]">Auf geht's, sobald der Quizmaster startet – dann tippt jedes Handy auf „Spiel starten“.</p>
          </div>
        </div>
      )}

      {phase === 'open' && (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl p-6 text-[#14284B]">
          <div className="flex justify-between items-center mb-4">
            <div className="text-xl font-bold">🏆 Live-Bestenliste</div>
            <div className="text-lg font-bold text-slate-500">{finishedTeams.length} / {teamCount} Teams fertig</div>
          </div>
          <div className="space-y-2">
            {live.map((r, i) => (
              <div key={r.name} className="flex items-center gap-4 px-4 py-2 rounded-2xl bg-white border border-[#EFE3CC] transition-all">
                <span className="w-8 font-black text-slate-400">{r.best === null ? '–' : `${r.place}.`}</span>
                <TeamAvatar style={getTeamStyle(r.name, players)} size="sm" />
                <span className="flex-1 font-bold text-lg truncate">{r.name}</span>
                <span className="font-mono text-2xl">{r.best === null ? '…' : showScore(info, r.best, r.detail)}</span>
                {finishedTeams.includes(r.name) && <span className="text-emerald-600 font-bold">✓</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {phase === 'done' && result && (
        <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-3xl overflow-hidden">
          {result.map((r, i) => (
            <div key={r.name} className="flex items-center gap-4 px-6 py-4 border-t border-[#EFE3CC] first:border-t-0 text-[#14284B]" style={{ animation: `qkRow .5s ease-out ${(result.length - i) * 0.35}s both` }}>
              <span className="text-3xl w-12">{r.points && r.place <= 3 ? ['🥇', '🥈', '🥉'][r.place - 1] : `${r.place}.`}</span>
              <TeamAvatar style={getTeamStyle(r.name, players)} size="md" />
              <span className="flex-1 font-bold text-xl truncate">{r.name}</span>
              <span className="font-mono text-3xl">{r.best === null ? 'nicht gespielt' : showScore(info, r.best, r.detail)}</span>
              <span className="w-16 text-right font-mono text-3xl text-[#D4A12A]">{r.points ? `+${r.points}` : ''}</span>
            </div>
          ))}
          <style>{`@keyframes qkRow { from { opacity: 0; transform: translateX(-30px); } to { opacity: 1; transform: none; } }`}</style>
        </div>
      )}

      {!isBeamer && (
        <div className="flex gap-4">
          {phase === 'ready' && <button onClick={open} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">{info.icon} Los geht's!</button>}
          {phase === 'open' && <button onClick={finish} className="flex-1 bg-[#D4A12A] text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">🏁 Auswerten{finishedTeams.length < teamCount ? ` (${teamCount - finishedTeams.length} spielen noch)` : ''}</button>}
          {phase === 'done' && <button onClick={onNext} className="flex-1 bg-emerald-500 text-white py-6 rounded-3xl text-3xl font-bold shadow-xl">{isLastQuestion ? 'Zur Siegerehrung' : 'Weiter'}</button>}
        </div>
      )}
      {footer}
    </div>
  );
}

// --- HANDY ---
export function ArcadePlayerView({ room, q, player }) {
  const info = ARCADE_INFO[q.type];
  const idx = room.currentQuestionIndex;
  const result = historyOf(room)[idx] || null;
  const phase = result ? 'done' : room.arcadePhase === 'open' ? 'open' : 'ready';
  const attempts = getArcadeAttempts(q);
  const mineSaved = player.arcade && player.arcade.id === room.arcadeId ? player.arcade : null;
  const [local, setLocal] = useState({ best: null, tries: 0, last: null, lastDetail: null, bestDetail: null });
  const [playing, setPlaying] = useState(false);
  const [showDemo, setShowDemo] = useState(false);
  useEffect(() => { setLocal({ best: null, tries: 0, last: null, lastDetail: null, bestDetail: null }); setPlaying(false); }, [room.arcadeId]);

  // Stand vom Server übernehmen (z.B. nach Neuladen der Seite)
  const tries = Math.max(local.tries, mineSaved?.tries || 0);
  const best = [local.best, mineSaved?.best].filter(v => v !== null && v !== undefined).reduce((a, b) => Math.max(a, b), null);
  const card = 'bg-[#FFFBF3] rounded-3xl border border-[#E6D6B8] shadow-xl max-w-md mx-auto text-center';

  if (phase === 'done') {
    const mine = result.find(r => r.name === getTeamId(player));
    return (
      <div className={`${card} py-12 px-6`}>
        <div className="text-6xl mb-4">{mine && mine.points && mine.place <= 3 ? ['🥇', '🥈', '🥉'][mine.place - 1] : info.icon}</div>
        <h2 className="text-3xl mb-2">{mine && mine.best !== null ? `Platz ${mine.place}` : `${info.title} vorbei`}</h2>
        {mine && mine.best !== null && <p className="text-slate-500 text-lg">Euer Bestwert: {showScore(info, mine.best, mine.detail)}</p>}
        {mine && mine.points > 0 && <p className="text-[#B98A1C] font-bold text-xl mt-2">+{mine.points} Punkte</p>}
      </div>
    );
  }
  if (phase === 'ready') {
    return (
      <div className={`${card} py-12 px-6`}>
        <div className="text-6xl mb-4">{info.icon}</div>
        <h2 className="text-3xl mb-3">{info.title}</h2>
        <p className="text-slate-500 text-lg mb-5">{info.howto}</p>
        <div className="text-left max-w-xs mx-auto"><ArcadeDemo type={q.type} /></div>
        <p className="text-slate-400 mt-5 font-bold">Gleich geht's los – wartet auf den Startschuss!</p>
      </div>
    );
  }

  const onFinish = (score, detail = null) => {
    const nextTries = tries + 1;
    const improved = best === null || score > best;
    const nextBest = improved ? score : best;
    const bestDetail = improved ? detail : (local.bestDetail || mineSaved?.detail || null);
    setLocal({ best: nextBest, tries: nextTries, last: score, lastDetail: detail, bestDetail });
    setPlaying(false);
    vibrate([40, 30, 40]);
    updateDoc(doc(db, 'players', player.id), { arcade: { id: room.arcadeId, best: nextBest, tries: nextTries, ...(bestDetail ? { detail: bestDetail } : {}) } }).catch(() => {});
  };

  if (playing) {
    const seed = `${room.arcadeId}#${tries}`;
    const Game = q.type === 'flags' ? FlagMemoGame : q.type === 'hering' ? HeringGame : SeagullGame;
    return <Game q={q} seed={seed} onFinish={onFinish} />;
  }

  const left = attempts - tries;
  return (
    <div className={`${card} py-10 px-6 space-y-4`}>
      <div className="text-6xl">{info.icon}</div>
      <h2 className="text-3xl">{info.title}</h2>
      {local.last !== null && <p className="text-2xl font-bold text-[#14284B]">Geschafft: {showScore(info, local.last, local.lastDetail)}</p>}
      {best !== null && attempts > 1 && <p className="text-slate-500">Euer Bestwert: <b>{showScore(info, best, local.bestDetail || mineSaved?.detail)}</b></p>}
      {left > 0 ? (
        <>
          {tries === 0 && <p className="text-slate-500">{info.howto}</p>}
          {tries === 0 && (showDemo
            ? <div className="text-left max-w-xs mx-auto"><ArcadeDemo type={q.type} /></div>
            : <button onClick={() => setShowDemo(true)} className="text-sm font-bold text-slate-500 underline">▶ Demo nochmal ansehen</button>)}
          <button onClick={() => { Sound.unlock(); setPlaying(true); }} className="w-full bg-[#D4A12A] text-white py-5 rounded-2xl text-2xl font-bold shadow-lg">
            {tries === 0 ? '▶︎ Spiel starten' : `🔁 Nochmal (${left} Versuch${left === 1 ? '' : 'e'} übrig)`}
          </button>
        </>
      ) : (
        <p className="text-slate-500 font-bold">Alle Versuche gespielt – gleich kommt die Auswertung!</p>
      )}
    </div>
  );
}
