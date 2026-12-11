// --- ZEITSCHÄTZUNG FÜR DEN QUIZABEND ---
// Regelbasiert und nachvollziehbar: Antwortzeit (Timer oder Erfahrungswert je Fragetyp)
// + Moderation/Auflösung (abhängig vom Moderationstempo) + Bewerten bei offenen Fragen (abhängig von der Teamzahl)
// + Vorlesen des Fun Facts. Jedes Element kann eine eigene Dauer bekommen (estMinutes).

export const PACES = [
  { value: 'mine', label: '🎯 Mein Tempo', hint: 'Aus deinen echten Quizabenden gelernt', needsStats: true },
  { value: 'quick', label: '⚡ Zügig', hint: 'Kurz auflösen, wenig Plaudern' },
  { value: 'normal', label: '⚓ Normal', hint: 'Auflösen mit kurzer Anekdote' },
  { value: 'relaxed', label: '🛋️ Gemütlich', hint: 'Viel Interaktion, Fun Facts ausführlich' },
];

const P = {
  quick:   { overhead: 35, perTeam: 3, readFactor: 0.7, breakSec: 45,  gameExtra: 90 },
  normal:  { overhead: 60, perTeam: 5, readFactor: 1.0, breakSec: 75,  gameExtra: 120 },
  relaxed: { overhead: 95, perTeam: 8, readFactor: 1.3, breakSec: 110, gameExtra: 170 },
};

// typische Antwortzeit ohne Timer (Sekunden)
const ANSWER_SEC = { multiple: 25, text: 60, estimation: 40, swarm: 45, buzzer: 45, geo: 50, order: 50, zoom: 40 };
const MANUAL = ['text', 'geo', 'step'];

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const readSec = (text, pace) => (words(text) / 2.5) * (P[pace] || P.normal).readFactor; // laut vorlesen ≈ 2,5 Wörter/s

export const DEFAULT_TIMING = { pace: 'normal', teams: 6, targetMinutes: 0, openingMinutes: 10 };
export const getTiming = (t) => ({ ...DEFAULT_TIMING, ...(t || {}) });

// Lernfaktor je Typ aus echten Quizabenden (echte Dauer ÷ Schätzung bei Tempo „normal“)
export const MIN_SAMPLES = 3;
export const getLearnFactor = (stats, type) => {
  if (!stats) return null;
  const s = stats[type];
  if (s && s.n >= MIN_SAMPLES && s.e > 0) return Math.min(4, Math.max(0.25, s.a / s.e));
  const all = Object.values(stats).reduce((acc, x) => ({ a: acc.a + (x.a || 0), e: acc.e + (x.e || 0), n: acc.n + (x.n || 0) }), { a: 0, e: 0, n: 0 });
  return all.n >= 5 && all.e > 0 ? Math.min(4, Math.max(0.25, all.a / all.e)) : null;
};
export const hasLearnData = (stats) => !!stats && Object.values(stats).reduce((n, x) => n + (x.n || 0), 0) >= 5;

export const estimateItemSeconds = (q, timing) => {
  const tm = getTiming(timing);
  if (Number(q.estMinutes) > 0) return Number(q.estMinutes) * 60;
  if (tm.pace === 'mine') {
    const base = estimateItemSeconds(q, { ...tm, pace: 'normal' });
    if (q.type === 'slide' && q.slideLayout === 'pause') return base;
    const f = getLearnFactor(tm.stats, q.type);
    return f ? base * f : base;
  }
  const { pace, teams } = tm;
  const p = P[pace] || P.normal;
  const t = q.type;
  const noteSec = (q.note || q.noteImg) ? Math.min(120, 8 + readSec(q.note, pace)) : 0;

  switch (t) {
    case 'round': return 40 + readSec(q.note, pace) + (q.slideBullets || []).length * 6;
    case 'slide':
      if (q.slideLayout === 'pause') return (Number(q.pauseMinutes) || 10) * 60;
      return 25 + readSec(`${q.q || ''} ${q.note || ''}`, pace) + (q.slideBullets || []).length * 8;
    case 'break': return p.breakSec;
    case 'roundEnd': return 30 + (q.endHighlights !== false ? 25 : 0) + (q.endRoundRank !== false ? 20 : 0) + (q.endTotal ? 25 : 0);
    case 'quest': return (Number(q.questMinutes) || 10) * 60 + p.gameExtra + 60;
    case 'regatta': return (Number(q.regattaSeconds) || 20) + p.gameExtra;
    case 'glasen': return 60 + p.gameExtra;
    case 'hering': return (Number(q.heringSeconds) || 30) + 30 + p.gameExtra;
    case 'flags': case 'seagull': return (Math.min(5, Math.max(1, Number(q.arcadeAttempts) || 2))) * 70 + p.gameExtra;
    case 'step': {
      const n = (q.steps || []).length || 3;
      return n * (Number(q.timer) > 0 ? Number(q.timer) : 20) + p.overhead + teams * p.perTeam + noteSec;
    }
    default: {
      const answer = t === 'zoom' && q.zoomMode === 'stop'
        ? (Number(q.zoomSeconds) || 30) * 0.7 + (Number(q.zoomAnswerSeconds) || 10) + 8 // Stopp-Zoom: im Schnitt wird vor Ende gestoppt + Auflösungs-Animation
        : Number(q.timer) > 0 ? Number(q.timer) + 5 : (ANSWER_SEC[t] || 45);
      const grading = MANUAL.includes(t) ? teams * p.perTeam : 0;
      return answer + p.overhead + grading + noteSec;
    }
  }
};

// Gesamtschätzung + Aufteilung nach Runden
export const estimateQuiz = (qs, timing) => {
  const tm = getTiming(timing);
  const items = (qs || []).map(q => estimateItemSeconds(q, tm));
  const rounds = [];
  let cur = { title: 'Vor der ersten Runde', sec: 0, count: 0, from: 0 };
  (qs || []).forEach((q, i) => {
    if (q.type === 'round') {
      if (cur.count || cur.sec) rounds.push(cur);
      cur = { title: q.q || 'Runde', sec: 0, count: 0, from: i };
    }
    cur.sec += items[i];
    if (!['round', 'slide', 'break', 'roundEnd'].includes(q.type)) cur.count += 1;
  });
  if (cur.count || cur.sec) rounds.push(cur);
  const content = items.reduce((a, b) => a + b, 0);
  const opening = (Number(tm.openingMinutes) || 0) * 60; // Begrüßung, Beitreten, Siegerehrung
  return { items, rounds, content, opening, total: content + opening };
};

// „ca. 2 h 35 min“ – auf 5 Minuten gerundet (ab 30 Minuten)
export const fmtDuration = (sec, exact = false) => {
  let m = Math.round(sec / 60);
  if (!exact && m >= 30) m = Math.round(m / 5) * 5;
  if (m < 1) return '< 1 min';
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
};
export const fmtItem = (sec) => {
  const m = sec / 60;
  if (m < 1) return `${Math.max(10, Math.round(sec / 10) * 10)} s`;
  return `${Math.round(m * 2) / 2} min`.replace('.5', '½').replace('0½', '½');
};

// ---------- Echte Zeiten mitschreiben ----------
const MAX_ITEM_SEC = 60 * 60; // mehr als eine Stunde auf einer Folie = vergessen weiterzuschalten → kappen

// Felder fürs Raum-Update beim Weiter-/Zurückschalten: Zeit auf dem aktuellen Element aufaddieren
export const logElapsedFields = (room, now = Date.now()) => {
  if (!room || !room.itemStartedAt || room.status === 'lobby' || room.status === 'finished') return { itemStartedAt: now };
  const idx = room.currentQuestionIndex;
  const sec = Math.min(MAX_ITEM_SEC, Math.max(0, (now - room.itemStartedAt) / 1000));
  return { [`timeLog.${idx}`]: Math.round(((room.timeLog?.[idx] || 0) + sec) * 10) / 10, itemStartedAt: now };
};

// Am Ende eines Quizabends: Lauf zusammenfassen (für die Vorlage) + Lernwerte je Typ
export const buildRun = (room, timeLog, teams) => {
  const items = {}, learn = {};
  let total = 0;
  (room.questions || []).forEach((q, i) => {
    const a = Number(timeLog?.[i]) || 0;
    if (a < 3) return;
    total += a;
    if (q._key) items[q._key] = Math.round(a);
    if (Number(q.estMinutes) > 0 || (q.type === 'slide' && q.slideLayout === 'pause')) return; // feste Dauern nicht zum Lernen nutzen
    const e = estimateItemSeconds({ ...q, estMinutes: 0 }, { pace: 'normal', teams });
    if (!learn[q.type]) learn[q.type] = { a: 0, e: 0, n: 0 };
    learn[q.type].a += a; learn[q.type].e += e; learn[q.type].n += 1;
  });
  return { run: { at: Date.now(), teams, total: Math.round(total), items }, learn };
};

export const lastRun = (runs) => (Array.isArray(runs) && runs.length ? runs[runs.length - 1] : null);
export const fmtDate = (ts) => { try { return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' }); } catch (e) { return ''; } };
