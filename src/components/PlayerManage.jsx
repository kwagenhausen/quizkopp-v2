import React, { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { Modal } from './ui';
import { getTeamId, getTeamStyle } from '../lib/helpers';

// --- 👥 SPIELER VERWALTEN: wer nicht mehr mitspielt, wird rausgenommen ---
// Rausgenommene zählen nicht mehr beim Warten auf Antworten und bekommen keine neuen Punkte.
// Ihre bisherigen Punkte bleiben im Ranking – ganz am Ende, mit 🚪.
export function PlayerManageModal({ room, allPlayers, onClose }) {
  const [busy, setBusy] = useState(null);
  const teams = {};
  allPlayers.forEach(p => { const t = getTeamId(p); (teams[t] = teams[t] || []).push(p); });
  const list = Object.entries(teams).sort(([a], [b]) => a.localeCompare(b, 'de'));
  const outCount = allPlayers.filter(p => p.kicked).length;

  const setKicked = async (players, kicked, label) => {
    if (kicked && !window.confirm(`${label} aus dem Quiz nehmen?\n\nDie bisherigen Punkte bleiben im Ranking (ganz am Ende). Du kannst das jederzeit rückgängig machen.`)) return;
    setBusy(label);
    try {
      await Promise.all(players.map(p => updateDoc(doc(db, 'players', p.id), kicked ? { kicked: true, kickedAt: Date.now(), currentAnswer: null } : { kicked: false })));
    } catch (e) { alert('Hat nicht geklappt – bitte nochmal versuchen.'); }
    setBusy(null);
  };

  return (
    <Modal onClose={onClose} title="👥 Spieler verwalten">
      <p className="text-sm text-slate-500 mb-4">Wer nicht mehr mitspielt, kommt mit 🚪 raus: Auf ihn wird nicht mehr gewartet, und er bekommt keine neuen Punkte. Seine bisherigen Punkte bleiben im Ranking, ganz am Ende.</p>
      <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
        {list.map(([team, members]) => {
          const st = getTeamStyle(team, allPlayers);
          const allOut = members.every(p => p.kicked);
          const many = members.length > 1;
          return (
            <div key={team} className={`rounded-2xl border p-3 ${allOut ? 'bg-slate-100 border-slate-200 opacity-70' : 'bg-[#FFFBF3] border-[#E6D6B8]'}`}>
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-full flex items-center justify-center text-lg shrink-0" style={{ background: st?.color || '#D4A12A' }}>{st?.emoji}</span>
                <div className="flex-1 min-w-0">
                  <div className={`font-bold truncate ${allOut ? 'line-through text-slate-400' : 'text-[#14284B]'}`}>{team}</div>
                  {many && <div className="text-xs text-slate-400">{members.length} Geräte</div>}
                </div>
                {allOut
                  ? <button disabled={!!busy} onClick={() => setKicked(members, false, team)} className="px-3 py-2 rounded-xl text-sm font-bold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 disabled:opacity-50">↩️ Zurückholen</button>
                  : <button disabled={!!busy} onClick={() => setKicked(members.filter(p => !p.kicked), true, many ? `Team „${team}“ (alle Geräte)` : `„${team}“`)} className="px-3 py-2 rounded-xl text-sm font-bold bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50">🚪 Rausnehmen</button>}
              </div>
              {many && (
                <div className="mt-2 pl-12 space-y-1">
                  {members.map(p => (
                    <div key={p.id} className="flex items-center gap-2 text-sm">
                      <span className={`flex-1 truncate ${p.kicked ? 'line-through text-slate-400' : 'text-slate-600'}`}>📱 {p.name}</span>
                      {p.kicked
                        ? <button disabled={!!busy} onClick={() => setKicked([p], false, p.name)} className="text-xs font-bold text-emerald-700 hover:underline">zurückholen</button>
                        : <button disabled={!!busy} onClick={() => setKicked([p], true, `Gerät „${p.name}“`)} className="text-xs font-bold text-red-600 hover:underline">nur dieses Gerät raus</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {!list.length && <p className="text-slate-400 text-center py-6">Noch keine Spieler im Raum.</p>}
      </div>
      {outCount > 0 && <p className="text-xs text-slate-400 mt-3">{outCount} {outCount === 1 ? 'Gerät ist' : 'Geräte sind'} rausgenommen.</p>}
    </Modal>
  );
}
