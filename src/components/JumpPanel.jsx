import React, { useEffect, useRef } from 'react';
import { Modal } from './ui';
import { getQuestionNumber, isInfoItem } from '../lib/helpers';
import { getItemTitle, getTypeInfo } from '../lib/questionTypes';

// --- SPRINGEN ZU EINER BELIEBIGEN FOLIE ---
// Gruppiert nach Runden; bereits gespielte Folien sind markiert (öffnen sich aufgelöst), andere starten frisch.
export function JumpModal({ room, onJump, onClose }) {
  const qs = room.questions || [];
  const cur = room.currentQuestionIndex;
  const curRef = useRef(null);
  useEffect(() => { if (curRef.current) curRef.current.scrollIntoView({ block: 'center' }); }, []);

  const jump = (i) => {
    const played = (room.timeLog?.[i] || 0) > 0 && i < cur;
    const msg = played
      ? `Zurück zu „${getItemTitle(qs[i])}“? Die Folie öffnet sich aufgelöst – Punkte bleiben, wie sie sind.`
      : `Zu „${getItemTitle(qs[i])}“ springen? Die Folie startet frisch.${i > cur ? ' Übersprungene Fragen werden nicht gewertet.' : ''}`;
    if (!window.confirm(msg)) return;
    onJump(i);
    onClose();
  };

  return (
    <Modal title="⤵︎ Springen zu …" onClose={onClose} wide>
      <div className="text-[#14284B] space-y-1 max-h-[65vh] overflow-y-auto pr-1">
        <p className="text-xs text-slate-500 mb-3">Praktisch zum Testen hinterer Runden oder um live etwas zu überspringen. Nach einem Sprung werden die Zeiten dieses Abends nicht für die Zeitschätzung gespeichert.</p>
        {qs.map((q, i) => {
          const isRound = q.type === 'round';
          const info = getTypeInfo(q.type);
          const played = (room.timeLog?.[i] || 0) > 0 && i !== cur;
          const isCur = i === cur;
          return (
            <button key={q._key || i} ref={isCur ? curRef : null} onClick={() => !isCur && jump(i)} disabled={isCur}
              className={`w-full flex items-center gap-3 text-left rounded-xl px-3 py-2 transition-colors ${isRound ? 'mt-3 bg-[#14284B] text-[#F4E9D4] hover:bg-[#1E3A66]' : isCur ? 'bg-amber-100 border-2 border-[#D4A12A]' : 'hover:bg-slate-100'}`}>
              <span className="w-8 text-center">{info.icon}</span>
              <span className={`text-xs font-bold w-28 flex-shrink-0 truncate ${isRound ? 'text-[#D4A12A]' : 'text-slate-400'}`}>{isRound ? 'RUNDE' : isInfoItem(q) ? info.label : `Frage ${getQuestionNumber(qs, i)}`}</span>
              <span className={`flex-1 truncate ${isRound ? 'font-black' : 'font-semibold'}`}>{getItemTitle(q)}</span>
              {isCur && <span className="text-xs font-black text-[#B98A1C]">● JETZT</span>}
              {played && !isCur && <span className={`text-xs font-bold ${isRound ? 'text-[#F4E9D4]/60' : 'text-emerald-600'}`}>✓ gespielt</span>}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
