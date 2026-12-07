import React, { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { Modal, TeamAvatar } from './ui';
import { getSortedTeams } from '../lib/helpers';

// --- PUNKTE NACHTRÄGLICH ANPASSEN (Kulanz, Nachzügler, Internet-Aussetzer) ---
// Korrekturen landen in room.teamScores (wie Bonuspunkte aus Games) und werden in room.scoreLog protokolliert.
export function ScoreAdjustModal({ room, players, onClose }) {
  const teams = getSortedTeams(players, room);
  const [pending, setPending] = useState({}); // Teamname → Änderung
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const log = [...(room.scoreLog || [])].reverse();

  const bump = (name, d) => setPending(p => ({ ...p, [name]: Math.round(((p[name] || 0) + d) * 10) / 10 }));
  const changes = Object.entries(pending).filter(([, d]) => d);

  const save = async () => {
    if (!changes.length || busy) return;
    setBusy(true);
    const teamScores = { ...(room.teamScores || {}) };
    const entries = changes.map(([name, d]) => {
      teamScores[name] = Math.round(((teamScores[name] || 0) + d) * 10) / 10;
      return { team: name, delta: d, reason: reason.trim(), at: Date.now(), question: room.currentQuestionIndex ?? null };
    });
    try {
      await updateDoc(doc(db, 'rooms', room.id), { teamScores, scoreLog: [...(room.scoreLog || []), ...entries].slice(-100) });
      setPending({}); setReason('');
    } catch (e) { alert('Speichern hat nicht geklappt – bitte nochmal versuchen.'); }
    setBusy(false);
  };

  const undo = async (entry) => {
    if (!window.confirm(`Korrektur „${entry.delta > 0 ? '+' : ''}${entry.delta}“ für ${entry.team} rückgängig machen?`)) return;
    const teamScores = { ...(room.teamScores || {}) };
    teamScores[entry.team] = Math.round(((teamScores[entry.team] || 0) - entry.delta) * 10) / 10;
    const scoreLog = (room.scoreLog || []).filter(e => !(e.at === entry.at && e.team === entry.team && e.delta === entry.delta));
    await updateDoc(doc(db, 'rooms', room.id), { teamScores, scoreLog });
  };

  const toggleCode = () => updateDoc(doc(db, 'rooms', room.id), { showJoinCode: !room.showJoinCode });

  return (
    <Modal title="✏️ Punkte anpassen" onClose={onClose} wide>
      <div className="space-y-5 text-[#14284B]">
        <div className="flex flex-wrap items-center gap-3 bg-[#F4E9D4]/70 border border-[#E6D6B8] rounded-2xl p-4">
          <div className="flex-1 min-w-[220px] text-sm">
            <b>Nachzügler?</b> Sie können jederzeit mit dem Code <span className="font-mono font-black text-[#B98A1C] text-base">{room.id}</span> beitreten und steigen bei der aktuellen Frage ein.
          </div>
          <button onClick={toggleCode} className={`px-4 py-2 rounded-xl font-bold text-sm ${room.showJoinCode ? 'bg-[#14284B] text-[#F4E9D4]' : 'bg-white border border-[#E6D6B8]'}`}>
            📺 Code auf dem Beamer {room.showJoinCode ? 'ausblenden' : 'einblenden'}
          </button>
        </div>

        {teams.length === 0 && <p className="text-slate-500">Noch keine Teams im Raum.</p>}
        <div className="space-y-2">
          {teams.map(t => {
            const d = pending[t.name] || 0;
            return (
              <div key={t.name} className={`flex flex-wrap items-center gap-3 px-4 py-3 rounded-2xl border ${d ? 'bg-amber-50 border-[#D4A12A]' : 'bg-white border-[#EFE3CC]'}`}>
                <TeamAvatar style={t.style} size="sm" />
                <span className="flex-1 min-w-[120px] font-bold truncate">{t.name}</span>
                <span className="font-mono text-lg w-24 text-right">{Math.round(t.totalScore * 10) / 10}{d ? <b className={d > 0 ? 'text-emerald-600' : 'text-[#D93A2B]'}> {d > 0 ? '+' : ''}{d}</b> : ''}</span>
                <div className="flex items-center gap-1">
                  <button onClick={() => bump(t.name, -1)} className="w-10 h-10 rounded-xl bg-slate-100 font-black text-lg">−1</button>
                  <button onClick={() => bump(t.name, -0.5)} className="w-10 h-10 rounded-xl bg-slate-100 font-bold text-xs">−½</button>
                  <button onClick={() => bump(t.name, 0.5)} className="w-10 h-10 rounded-xl bg-emerald-50 font-bold text-xs text-emerald-700">+½</button>
                  <button onClick={() => bump(t.name, 1)} className="w-10 h-10 rounded-xl bg-emerald-100 font-black text-lg text-emerald-700">+1</button>
                  <button onClick={() => bump(t.name, 5)} className="w-10 h-10 rounded-xl bg-emerald-100 font-black text-sm text-emerald-700">+5</button>
                </div>
              </div>
            );
          })}
        </div>

        {changes.length > 0 && (
          <div className="sticky bottom-0 bg-[#FFFBF3] pt-2 space-y-3">
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Grund (optional), z.B. „Nachzügler – Fragen 1–5 mündlich beantwortet“"
              className="w-full bg-white p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] text-sm" />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setPending({})} className="px-5 py-3 rounded-xl font-bold text-slate-500 bg-slate-100">Verwerfen</button>
              <button onClick={save} disabled={busy} className="px-5 py-3 rounded-xl font-bold bg-[#D4A12A] text-white disabled:opacity-50">✓ {changes.length} Änderung{changes.length === 1 ? '' : 'en'} speichern</button>
            </div>
          </div>
        )}

        {log.length > 0 && (
          <details className="border-t border-[#EFE3CC] pt-4">
            <summary className="text-sm font-bold text-slate-500 cursor-pointer">📒 Bisherige Korrekturen ({log.length})</summary>
            <div className="mt-3 space-y-1.5">
              {log.map((e, i) => (
                <div key={i} className="flex items-center gap-3 text-sm bg-white rounded-xl px-3 py-2 border border-[#EFE3CC]">
                  <span className={`font-mono font-black w-12 ${e.delta > 0 ? 'text-emerald-600' : 'text-[#D93A2B]'}`}>{e.delta > 0 ? '+' : ''}{e.delta}</span>
                  <span className="font-bold">{e.team}</span>
                  <span className="flex-1 text-slate-500 truncate">{e.reason || ''}{e.question !== null && e.question !== undefined ? ` · bei Folie ${e.question + 1}` : ''}</span>
                  <button onClick={() => undo(e)} className="text-xs font-bold text-slate-400 hover:text-[#D93A2B]">↩︎ Rückgängig</button>
                </div>
              ))}
            </div>
          </details>
        )}
        <p className="text-xs text-slate-400">Korrekturen zählen sofort in Zwischenstand, Siegerehrung und Export.</p>
      </div>
    </Modal>
  );
}

// Kleiner Hinweis auf dem Beamer, damit Nachzügler beitreten können
export function JoinCodeBadge({ code }) {
  return (
    <div className="fixed left-6 bottom-6 z-[60] bg-[#14284B] text-[#F4E9D4] rounded-2xl px-5 py-3 shadow-2xl flex items-center gap-4">
      <div className="text-3xl">📱</div>
      <div>
        <div className="text-xs font-black tracking-widest opacity-70">NOCH NICHT DABEI?</div>
        <div className="text-lg font-bold">{window.location.host} · Code <span className="font-mono text-2xl text-[#D4A12A] ml-1">{code}</span></div>
      </div>
    </div>
  );
}
