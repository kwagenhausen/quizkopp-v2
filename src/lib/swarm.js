import { getTeamId, isAnswerCorrect, normalizeAnswer, usedJokerAt } from './helpers';

// --- SCHWARMFRAGE ---
// Es gibt keine richtige Antwort: Punkte bekommt, wer mit der Mehrheit schwimmt.
// Antworten werden tolerant zu „Schwärmen“ gruppiert; der Quizmaster kann Schwärme zusammenlegen.

export const SWARM_SCORING = [
  { value: 'ranked', label: 'Größte drei Schwärme: 3 · 2 · 1 Punkte', hint: 'Gleich große Schwärme teilen sich den Platz. Wer allein schwimmt, bekommt nichts.' },
  { value: 'top', label: 'Nur der größte Schwarm bekommt Punkte', hint: 'Die Punktzahl legst du selbst fest.' },
];

const hasAnswer = (p) => p.currentAnswer !== null && p.currentAnswer !== undefined && String(p.currentAnswer).trim() !== '';

// Antwort eines Teams: die häufigste Antwort seiner Geräte (bei Gleichstand die erste)
export const getTeamSwarmAnswers = (q, players) => {
  const byTeam = {};
  (players || []).filter(hasAnswer).forEach(p => {
    const tId = getTeamId(p);
    (byTeam[tId] = byTeam[tId] || []).push(p);
  });
  return Object.entries(byTeam).map(([tId, members]) => {
    const counts = {};
    members.forEach(m => { const k = q.swarmMode === 'choice' ? String(m.currentAnswer) : normalizeAnswer(m.currentAnswer); counts[k] = (counts[k] || 0) + 1; });
    const best = members.reduce((a, m) => {
      const k = q.swarmMode === 'choice' ? String(m.currentAnswer) : normalizeAnswer(m.currentAnswer);
      return !a || counts[k] > a.c ? { m, c: counts[k] } : a;
    }, null).m;
    return { tId, member: best, raw: q.swarmMode === 'choice' ? (q.options || [])[Number(best.currentAnswer)] || '?' : String(best.currentAnswer).trim(), choice: q.swarmMode === 'choice' ? Number(best.currentAnswer) : null };
  });
};

export const resolveSwarmKey = (merges, key) => {
  const seen = new Set();
  while (merges && merges[key] && !seen.has(key)) { seen.add(key); key = merges[key]; }
  return key;
};

// Vorab-Stimmen (Quizmaster & weitere Befragte): zählen im Schwarm mit, bekommen aber keine Punkte
export const getSwarmVoters = (q) => (q.swarmVoters || []).filter(v => {
  if (q.swarmMode === 'choice') return v.answer !== '' && v.answer !== null && v.answer !== undefined && (q.options || [])[Number(v.answer)];
  return String(v.answer || '').trim();
});
const voterAnswers = (q) => getSwarmVoters(q).map((v, i) => ({
  tId: `__voter_${v.id || i}`, virtual: true, name: (v.name || '').trim() || 'Vorab-Stimme',
  raw: q.swarmMode === 'choice' ? q.options[Number(v.answer)] : String(v.answer).trim(),
  choice: q.swarmMode === 'choice' ? Number(v.answer) : null,
}));

// Schwärme bilden: [{ key, label, teams: [{ tId, raw, member, virtual? }] }], größte zuerst
export const buildSwarms = (q, players, merges = {}) => {
  const answers = [...getTeamSwarmAnswers(q, players), ...voterAnswers(q)];
  const clusters = [];
  answers.forEach(a => {
    let c;
    if (q.swarmMode === 'choice') c = clusters.find(x => x.key === 'opt' + a.choice);
    else c = clusters.find(x => x.samples.some(s => isAnswerCorrect(a.raw, s) || isAnswerCorrect(s, a.raw)));
    if (!c) { c = { key: q.swarmMode === 'choice' ? 'opt' + a.choice : 'txt:' + normalizeAnswer(a.raw), samples: [], teams: [] }; clusters.push(c); }
    c.samples.push(a.raw);
    c.teams.push(a);
  });
  // vom Quizmaster zusammengelegte Schwärme vereinen
  const byKey = {};
  clusters.forEach(c => {
    const root = resolveSwarmKey(merges, c.key);
    const target = byKey[root] || (byKey[root] = { key: root, samples: [], teams: [], parts: [] });
    target.samples.push(...c.samples);
    target.teams.push(...c.teams);
    target.parts.push(c.key);
  });
  return Object.values(byKey).map(g => {
    // Bezeichnung: häufigste Schreibweise im Schwarm
    const freq = {};
    g.samples.forEach(s => { freq[s] = (freq[s] || 0) + 1; });
    const label = Object.keys(freq).sort((a, b) => freq[b] - freq[a] || a.length - b.length)[0];
    return { key: g.key, label, teams: g.teams, parts: g.parts };
  }).sort((a, b) => b.teams.length - a.teams.length || a.label.localeCompare(b.label));
};

// Punkte pro Schwarm-Größe
export const scoreSwarms = (q, groups) => {
  const mode = q.swarmScoring || 'ranked';
  const sizes = [...new Set(groups.map(g => g.teams.length).filter(n => n >= 2))].sort((a, b) => b - a);
  const table = mode === 'top' ? [Math.max(1, parseInt(q.swarmTopPoints, 10) || 3)] : [3, 2, 1];
  return groups.map(g => {
    const rank = sizes.indexOf(g.teams.length);
    return { ...g, points: rank === -1 ? 0 : (table[rank] || 0) };
  });
};

// Gesamtergebnis: Schwärme mit Punkten + Punkte je Team (Joker verdoppelt)
export const computeSwarmResult = (q, players, merges = {}, questionIndex = null) => {
  const groups = scoreSwarms(q, buildSwarms(q, players, merges));
  const teamPoints = {};
  groups.forEach(g => g.teams.forEach(t => {
    if (t.virtual) return;
    const joker = questionIndex !== null && (players || []).some(p => getTeamId(p) === t.tId && usedJokerAt(p, questionIndex));
    teamPoints[t.tId] = g.points * (joker ? 2 : 1);
  }));
  return { groups, teamPoints };
};

// Punkte-Differenz auf die Team-Punkte anwenden (damit Zusammenlegen nachträglich korrekt umrechnet)
export const applySwarmDelta = (teamScores, oldPoints, newPoints) => {
  const next = { ...(teamScores || {}) };
  const keys = new Set([...Object.keys(oldPoints || {}), ...Object.keys(newPoints || {})]);
  keys.forEach(k => {
    const d = (newPoints?.[k] || 0) - (oldPoints?.[k] || 0);
    if (d) next[k] = (next[k] || 0) + d;
  });
  return next;
};
