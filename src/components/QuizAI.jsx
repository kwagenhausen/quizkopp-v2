import React, { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { Modal } from './ui';
import { MAP_VIEWS } from './GeoMap';
import { createItem, makeKey } from '../lib/questionTypes';
import { parseQuestImport } from './QuestAI';

// --- ✨ GANZES QUIZ PER KI: Bauplan → Prompt → Antwort einfügen ---
// Der Bauplan (Runden, Fragetypen, Spiele, Folien …) lässt sich als Vorlage speichern.
// Gespeichert wird in quiz_templates/_blueprints – dort darf die App schon schreiben.

export const AI_QTYPES = [
  { key: 'multiple', label: '🔤 Multiple Choice' },
  { key: 'text', label: '✍️ Freitext' },
  { key: 'estimation', label: '⚖️ Schätzfrage' },
  { key: 'order', label: '🔢 Reihenfolge' },
  { key: 'geo', label: '🗺️ Geo-Quiz' },
  { key: 'step', label: '🪜 Stufen-Rätsel' },
  { key: 'swarm', label: '🐟 Schwarmfrage' },
  { key: 'buzzer', label: '🔔 Buzzer' },
  { key: 'zoom', label: '🔍 Bild-Zoom (Bild lädst du hoch)' },
];
export const AI_GAMES = [
  { key: 'none', label: '– kein Spiel –' },
  { key: 'quest', label: '🍾 Flaschenpost (KI schreibt Rätsel)' },
  { key: 'flags', label: '🚩 Signalflaggen-Memo' },
  { key: 'hering', label: '🐟 Hau den Hering' },
  { key: 'seagull', label: '🕊️ Möwenflug' },
  { key: 'glasen', label: '⏱️ Glasen' },
  { key: 'regatta', label: '🚣 Ruder-Regatta' },
];
// Kurzanleitung für die Rundenfolie, wenn eine Runde nur eine Fragelogik hat
export const HOWTO = {
  multiple: ['Vier Antworten – eine davon ist richtig.', 'Tippt eure Antwort an, bevor die Zeit abläuft.'],
  text: ['Tippt eure Antwort ins Feld und schickt sie ab.', 'Kleine Tippfehler sind kein Problem.'],
  estimation: ['Gebt eine Zahl ein – so genau wie möglich.', 'Wer am nächsten dran ist, holt die Punkte.'],
  order: ['Bringt die Einträge in die richtige Reihenfolge.', 'Mit den Pfeilen hoch und runter schieben, dann einloggen.'],
  geo: ['Tippt auf die Karte, um euren Pin zu setzen.', 'Zum Feinjustieren reinzoomen und den Pin verschieben.', 'Wer am nächsten dran ist, gewinnt.'],
  step: ['Die Hinweise kommen nacheinander – vom schweren zum leichten.', 'Je früher ihr richtig liegt, desto mehr Punkte.'],
  swarm: ['Hier gibt es keine richtige Antwort!', 'Punkte gibt es, wenn ihr so antwortet wie die meisten.'],
  buzzer: ['Wer zuerst buzzert, darf antworten.', 'Falsch? Dann sind die anderen dran.'],
  zoom: ['Das Bild zoomt langsam heraus.', 'Wer es zuerst erkennt, tippt die Antwort ein.'],
};
const TYP_NAME = { multiple: 'multiple', text: 'text', estimation: 'schaetzen', order: 'reihenfolge', geo: 'geo', step: 'stufen', swarm: 'schwarm', buzzer: 'buzzer', zoom: 'zoom' };
const typeLabel = (k) => (AI_QTYPES.find(t => t.key === k)?.label || k).replace(/\s*\(.*\)$/, '');

const DIFF = {
  leicht: 'leicht – Allgemeinwissen, das die meisten draufhaben',
  mittel: 'mittel – gute Mischung, jede Frage hat eine faire Chance',
  schwer: 'schwer – für Quiz-Profis, aber immer lösbar',
  steigend: 'steigend – Runde 1 leicht, die letzte Runde knackig',
};

export const DEFAULT_BLUEPRINT = {
  theme: '', audience: 'Erwachsene beim Kneipenquiz, gemischtes Publikum', difficulty: 'mittel',
  rounds: 4, perRound: 6, types: ['multiple', 'text', 'estimation', 'order', 'geo'], timer: 30,
  mixMode: 'mixed', roundHowto: true,
  roundSpecs: [], intro: true, rules: true, roundEnd: true, standings: false, pauseAfter: 0,
  funFacts: true, hostNotes: true, wishes: '',
};
const spec = (bp, i) => {
  const s = { theme: '', count: bp.perRound, game: 'none', joker: true, ...(bp.roundSpecs?.[i] || {}) };
  // Eine Logik pro Runde: ohne eigene Wahl werden die erlaubten Typen der Reihe nach verteilt
  if (!s.qtypeManual || !AI_QTYPES.some(t => t.key === s.qtype)) s.qtype = (bp.types || [])[i % Math.max(1, (bp.types || []).length)] || 'multiple';
  return s;
};
const isSingle = (bp) => bp.mixMode === 'single';
const roundTypes = (bp) => (isSingle(bp) ? [...new Set(Array.from({ length: bp.rounds }, (_, i) => spec(bp, i).qtype))] : bp.types);

// ---------- Prompt ----------
export const buildQuizPrompt = (bp) => {
  const single = isSingle(bp);
  const types = AI_QTYPES.filter(t => roundTypes(bp).includes(t.key)).map(t => t.key);
  const typName = TYP_NAME;
  const rounds = Array.from({ length: bp.rounds }, (_, i) => spec(bp, i));
  const total = rounds.reduce((n, r) => n + Number(r.count || 0), 0);
  const formats = {
    multiple: `{ "typ": "multiple", "frage": "…", "antworten": ["A", "B", "C", "D"], "richtig": 0 }   ← richtig = Index 0–3, die richtige Antwort nicht immer an dieselbe Stelle`,
    text: `{ "typ": "text", "frage": "…", "loesung": "Michel | St. Michaelis" }   ← kurze Antwort, gleichwertige Schreibweisen mit „ | “`,
    estimation: `{ "typ": "schaetzen", "frage": "Wie hoch ist … (in Metern)?", "loesung": 132 }   ← Zahl ohne Einheit, Einheit gehört in die Frage`,
    order: `{ "typ": "reihenfolge", "frage": "…", "sortierung": "vom ältesten zum jüngsten", "eintraege": ["erstes", "zweites", "drittes", "viertes"] }   ← 4–6 Einträge in RICHTIGER Reihenfolge`,
    geo: `{ "typ": "geo", "frage": "Wo liegt …?", "ort": "Name des Ortes", "lat": 53.5413, "lng": 9.9841, "karte": "europe" }   ← exakte Koordinaten (4 Nachkommastellen); karte = ${Object.keys(MAP_VIEWS).join(' | ')}`,
    step: `{ "typ": "stufen", "frage": "Wer bin ich?", "hinweise": ["schwerer Hinweis", "mittlerer Hinweis", "leichter Hinweis"], "loesung": "…" }`,
    swarm: `{ "typ": "schwarm", "frage": "Was ist das typischste Hamburger Wort?", "modus": "text" }   ← keine richtige Antwort, Punkte für die Mehrheit; alternativ "modus": "auswahl" mit "optionen": [4 Antworten]`,
    buzzer: `{ "typ": "buzzer", "frage": "…", "loesung": "…" }   ← schnelle Frage, kurze Antwort`,
    zoom: `{ "typ": "zoom", "frage": "Was ist auf dem Bild?", "loesung": "…", "bildidee": "Genaue Beschreibung des Bildes, das ich selbst hochlade" }`,
  };
  const questGames = rounds.map((r, i) => (r.game === 'quest' ? i + 1 : null)).filter(Boolean);
  const roundLines = rounds.map((r, i) => {
    const game = r.game !== 'none' ? ` · danach Spiel: ${AI_GAMES.find(g => g.key === r.game)?.label.replace(/^\S+\s/, '')}` : '';
    const logic = single ? `NUR ${{ multiple: 'Multiple-Choice', text: 'Freitext', estimation: 'Schätz', order: 'Reihenfolge', geo: 'Geo', step: 'Stufen-Rätsel', swarm: 'Schwarm', buzzer: 'Buzzer', zoom: 'Bild-Zoom' }[r.qtype]}-Fragen ("typ": "${TYP_NAME[r.qtype]}") · ` : '';
    return `- Runde ${i + 1}: ${logic}${r.theme ? `Thema „${r.theme}“` : 'Thema frei – schlag ein passendes vor'} · ${r.count} Fragen${game}`;
  }).join('\n');

  return `Du bist Quiz-Autor für „Der Quizkopp“ – maritime Quizevents aus Hamburg mit norddeutschem Humor („Moin!“, „Klar Schiff!“).
Erstelle ein komplettes Pubquiz, das ich direkt in meine Quiz-App einfüge.

RAHMEN
- Motto / Anlass: ${bp.theme || 'frei – gern mit einem Augenzwinkern'}
- Publikum: ${bp.audience || 'gemischt'}
- Schwierigkeit: ${DIFF[bp.difficulty] || bp.difficulty}
- ${bp.rounds} Runden, insgesamt ${total} Fragen:
${roundLines}
${single
  ? `- WICHTIG: Jede Runde hat genau EINE Fragelogik (siehe oben) – alle Fragen einer Runde haben denselben "typ". So müssen die Teams die Bedienung nur einmal pro Runde lernen.
- Gib jeder Runde einen griffigen Namen, der Logik und Thema verbindet (z.B. „Pin-Pong: Städte der Welt“ oder „Schätzen wie die Profis“).
- Abwechslung entsteht innerhalb der Runde über die Themen: jede Frage aus einem anderen Wissensgebiet, wenn kein Rundenthema vorgegeben ist.`
  : `- Erlaubte Fragetypen (abwechslungsreich mischen, keine Runde nur mit einem Typ): ${types.map(t => typName[t]).join(', ')}`}
${bp.wishes ? `- Meine Wünsche: ${bp.wishes}\n` : ''}
QUALITÄT – BITTE STRENG PRÜFEN
- Jede Frage muss eindeutig und faktisch korrekt sein. Prüfe jede Antwort zweimal. Bist du bei einer Frage nicht ganz sicher, setze "unsicher": true – ich prüfe sie dann selbst.
- Keine Fragen, deren Antwort sich schnell ändert (aktuelle Rekorde, Preise, Amtsinhaber), außer das Datum steht in der Frage.
- Bei Multiple Choice: drei plausible falsche Antworten, keine Scherz-Antworten (höchstens eine pro Runde mit Augenzwinkern).
- Schätzfragen: eine eindeutige, belegbare Zahl.
- Abwechslung: verschiedene Wissensgebiete, mal leicht, mal knackig – jede Runde mit einem Aha-Moment.
${bp.funFacts ? '- Jede Frage bekommt einen kurzen, überraschenden "funfact" (1–2 Sätze), der nach der Auflösung gezeigt wird.\n' : ''}${bp.hostNotes ? '- Jede Frage bekommt eine "moderation": ein lockerer Satz für mich als Quizmaster (Überleitung oder Gag).\n' : ''}${bp.rules ? '- Schreib 3–5 kurze Spielregeln für die Regel-Folie ("regeln").\n' : ''}${questGames.length ? `- In Runde ${questGames.join(' und ')} gibt es eine „Flaschenpost“: eine kleine Escape-Quest mit 2 Stages à 3 Rätseln (Wortspiele, Logik, Codes – lösbar durch Nachdenken, nicht durch Googeln; Lösungen max. 3 Wörter; Hinweis pro Rätsel; Punkte 1–3). Format siehe unten bei "flaschenpost".\n` : ''}
FRAGEFORMATE (jede Frage kann zusätzlich "funfact", "moderation" und "unsicher" haben)
${types.map(t => `- ${formats[t]}`).join('\n')}

AUSGABE
Schreib zuerst 2–3 Sätze zu deiner Idee. Danach das komplette Quiz als EIN JSON-Codeblock in genau diesem Aufbau:

\`\`\`json
{
  "titel": "Name des Quiz",
  "untertitel": "Ein Satz für die Startfolie",
  "regeln": ["Regel 1", "Regel 2", "Regel 3"],
  "runden": [
    {
      "name": "Name der Runde",
      "fragen": [
        { "typ": "multiple", "frage": "…", "antworten": ["…", "…", "…", "…"], "richtig": 2, "funfact": "…", "moderation": "…" }
      ]${questGames.length ? `,
      "flaschenpost": {
        "titel": "Name der Quest", "einleitung": "1–2 Sätze", "zeitlimitMinuten": 10,
        "stages": [ { "name": "Kapitel 1", "raetsel": [ { "titel": "…", "text": "…", "loesung": "…", "hinweis": "…", "punkte": 2 } ] } ]
      }` : ''}
    }
  ]
}
\`\`\`
Wichtig: genau ${bp.rounds} Runden mit der angegebenen Fragenzahl, ${single ? 'pro Runde nur der vorgegebene Fragetyp' : 'nur die erlaubten Fragetypen'}, gültiges JSON (doppelte Anführungszeichen, keine Kommentare).`;
};

// ---------- Antwort einlesen ----------
const pick = (o, ...keys) => { for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k]; return undefined; };
const TYPE_ALIASES = {
  multiple: 'multiple', mc: 'multiple', 'multiple-choice': 'multiple', auswahl: 'multiple',
  text: 'text', freitext: 'text',
  schaetzen: 'estimation', schätzen: 'estimation', schaetzfrage: 'estimation', estimation: 'estimation',
  reihenfolge: 'order', sortieren: 'order', order: 'order',
  geo: 'geo', karte: 'geo',
  stufen: 'step', step: 'step', 'stufen-rätsel': 'step',
  schwarm: 'swarm', swarm: 'swarm', schwarmfrage: 'swarm',
  buzzer: 'buzzer',
  zoom: 'zoom', bild: 'zoom', 'bild-zoom': 'zoom',
};

const extractJson = (raw) => {
  let text = String(raw || '').trim();
  if (!text) throw new Error('Bitte zuerst die Antwort der KI einfügen.');
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1];
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a === -1 || b <= a) throw new Error('Kein JSON gefunden – bitte den kompletten Codeblock kopieren (beginnt mit { und endet mit }).');
  const body = text.slice(a, b + 1);
  try { return JSON.parse(body); }
  catch (e1) {
    try { return JSON.parse(body.replace(/[“”„]/g, '"')); }
    catch (e) { throw new Error('Das Format ist fehlerhaft (' + e.message + '). Tipp: Bitte die KI, „nur den JSON-Block nochmal sauber auszugeben“.'); }
  }
};

// Eine Frage aus dem KI-Format in ein Quiz-Element umwandeln
export const mapAiQuestion = (f, opts = {}) => {
  const t = TYPE_ALIASES[String(pick(f, 'typ', 'type') || '').toLowerCase().trim()];
  if (!t) return null;
  const n = createItem(t);
  n.q = String(pick(f, 'frage', 'question', 'text') || '').trim();
  const funfact = String(pick(f, 'funfact', 'funFact', 'schongewusst') || '').trim();
  if (funfact && opts.funFacts !== false) n.note = funfact;
  const notes = [];
  const mod = String(pick(f, 'moderation', 'host', 'notiz') || '').trim();
  if (mod && opts.hostNotes !== false) notes.push(mod);
  if (pick(f, 'unsicher', 'uncertain')) notes.push('⚠️ KI war sich nicht ganz sicher – bitte Antwort prüfen!');
  const sol = pick(f, 'loesung', 'lösung', 'answer', 'solution');
  const solStr = Array.isArray(sol) ? sol.join(' | ') : String(sol ?? '').trim();
  const timer = Number(opts.timer) || 0;

  if (t === 'multiple') {
    const ans = (pick(f, 'antworten', 'optionen', 'options') || []).map(x => String(x).trim()).slice(0, 4);
    while (ans.length < 4) ans.push('');
    let ri = pick(f, 'richtig', 'correct', 'correctIndex');
    if (typeof ri === 'string' && isNaN(Number(ri))) ri = ans.findIndex(a => a.toLowerCase() === ri.toLowerCase());
    n.options = ans; n.correctIndex = Math.min(3, Math.max(0, Number(ri) || 0)); n.timer = timer;
  } else if (t === 'text' || t === 'buzzer') {
    n.correctValue = solStr; if (t === 'text') n.timer = timer;
  } else if (t === 'estimation') {
    n.correctValue = String(solStr).replace(/[^\d,.-]/g, '').replace(',', '.'); n.timer = timer;
  } else if (t === 'order') {
    const items = (pick(f, 'eintraege', 'einträge', 'items', 'reihenfolge') || []).map(x => String(x).trim()).filter(Boolean).slice(0, 8);
    n.orderItems = items.length >= 2 ? items : ['', '', '', ''];
    n.orderHint = String(pick(f, 'sortierung', 'hinweis', 'hint') || '').trim(); n.timer = timer ? Math.max(timer, 45) : 0;
  } else if (t === 'geo') {
    const lat = parseFloat(pick(f, 'lat', 'breite')), lng = parseFloat(pick(f, 'lng', 'lon', 'laenge', 'länge'));
    if (Number.isFinite(lat) && Number.isFinite(lng)) { n.targetLat = lat; n.targetLng = lng; }
    else notes.push('⚠️ Keine Koordinaten von der KI – Ziel bitte selbst setzen.');
    const view = String(pick(f, 'karte', 'startView') || '').trim();
    if (MAP_VIEWS[view]) n.startView = view;
    const ort = String(pick(f, 'ort', 'place') || '').trim();
    if (ort) notes.push(`📍 Ziel: ${ort}`);
    n.timer = timer ? Math.max(timer, 45) : 0;
  } else if (t === 'step') {
    const hints = (pick(f, 'hinweise', 'hints', 'stufen') || []).map(x => String(x).trim()).filter(Boolean).slice(0, 5);
    if (hints.length) { const pts = [5, 3, 1, 1, 1]; n.steps = hints.map((h, i) => ({ text: h, points: pts[i] ?? 1 })); }
    n.correctValue = solStr;
  } else if (t === 'swarm') {
    const mode = String(pick(f, 'modus', 'mode') || 'text').toLowerCase();
    const options = (pick(f, 'optionen', 'antworten', 'options') || []).map(x => String(x).trim()).filter(Boolean);
    if ((mode.startsWith('ausw') || mode === 'choice') && options.length >= 2) { n.swarmMode = 'choice'; n.options = options.slice(0, 6); }
    else n.swarmMode = 'text';
    n.timer = timer;
  } else if (t === 'zoom') {
    n.correctValue = solStr;
    const idea = String(pick(f, 'bildidee', 'bild', 'imageIdea') || '').trim();
    if (idea) notes.push(`📷 Bildidee: ${idea}`);
  }
  if (notes.length) n.hostNotes = notes.join('\n');
  return n;
};

const makeSlide = (patch) => ({ ...createItem('slide'), ...patch });

// Ganzes Quiz aus der KI-Antwort bauen – Ablauf (Spiele, Folien) kommt aus dem Bauplan
export const parseQuizImport = (raw, bp) => {
  const data = extractJson(raw);
  const rounds = pick(data, 'runden', 'rounds');
  if (!Array.isArray(rounds) || !rounds.length) throw new Error('In der Antwort sind keine Runden enthalten.');
  const items = [];
  const warnings = [];
  const title = String(pick(data, 'titel', 'title') || '').trim();
  if (bp.intro) items.push(makeSlide({ slideLayout: 'title', q: title || 'Moin und herzlich willkommen!', note: String(pick(data, 'untertitel', 'subtitle') || '').trim() }));
  if (bp.rules) {
    const rules = (pick(data, 'regeln', 'rules') || []).map(x => String(x).trim()).filter(Boolean).slice(0, 10);
    if (rules.length) items.push(makeSlide({ slideLayout: 'rules', q: 'So wird gespielt', slideBullets: rules }));
  }
  let questionCount = 0;
  rounds.forEach((r, i) => {
    const sp = spec(bp, i);
    const roundItem = { ...createItem('round'), q: String(pick(r, 'name', 'titel', 'title') || `Runde ${i + 1}`).trim(), jokerRound: sp.joker !== false };
    if (isSingle(bp) && bp.roundHowto !== false) {
      roundItem.note = `${(AI_QTYPES.find(t => t.key === sp.qtype)?.label || '').split(' ')[0]} So geht's in dieser Runde:`;
      roundItem.slideBullets = HOWTO[sp.qtype] || ['', '', ''];
    }
    items.push(roundItem);
    const qs = (pick(r, 'fragen', 'questions') || []).map(f => mapAiQuestion(f, bp)).filter(Boolean);
    if (isSingle(bp)) {
      const off = qs.filter(x => x.type !== sp.qtype).length;
      if (off) warnings.push(`Runde ${i + 1}: ${off} Frage(n) mit anderem Typ als ${typeLabel(sp.qtype)} – bitte prüfen.`);
    }
    if (!qs.length) warnings.push(`Runde ${i + 1} enthält keine verwertbaren Fragen.`);
    qs.forEach(x => {
      if (x.hostNotes && x.hostNotes.includes('⚠️')) warnings.push(`Bitte prüfen: „${(x.q || '').slice(0, 60)}“`);
      if (x.type === 'zoom') warnings.push(`Bild hochladen (Runde ${i + 1}): „${(x.q || '').slice(0, 50)}“ – die Bildidee steht in der Moderationsnotiz.`);
    });
    questionCount += qs.length;
    items.push(...qs);
    if (sp.game && sp.game !== 'none') {
      const g = createItem(sp.game);
      if (sp.game === 'quest') {
        const fp = pick(r, 'flaschenpost', 'quest');
        if (fp) {
          try {
            const qd = parseQuestImport(JSON.stringify(fp));
            g.questStages = qd.stages; if (qd.title) g.q = qd.title; if (qd.intro) g.note = qd.intro; if (qd.minutes) g.questMinutes = qd.minutes;
          } catch (e) { warnings.push(`Flaschenpost in Runde ${i + 1} konnte nicht gelesen werden – bitte dort „📥 Quest einfügen“ nutzen.`); }
        } else warnings.push(`Runde ${i + 1}: Die KI hat keine Flaschenpost geliefert – Rätsel bitte im Editor ergänzen.`);
      }
      items.push(g);
    }
    if (bp.roundEnd) items.push(createItem('roundEnd'));
    if (bp.standings && i < rounds.length - 1) items.push(createItem('break'));
    if (Number(bp.pauseAfter) === i + 1 && i < rounds.length - 1) items.push(makeSlide({ slideLayout: 'pause', q: 'Kurze Pause', pauseMinutes: 10 }));
  });
  if (rounds.length !== Number(bp.rounds)) warnings.push(`Die KI hat ${rounds.length} statt ${bp.rounds} Runden geliefert.`);
  return { title, items: items.map(x => ({ ...x, _key: x._key || makeKey() })), questionCount, roundCount: rounds.length, warnings };
};

// ---------- Einzelne Frage tauschen ----------
const exportQuestion = (q) => {
  const o = { typ: { multiple: 'multiple', text: 'text', estimation: 'schaetzen', order: 'reihenfolge', geo: 'geo', step: 'stufen', swarm: 'schwarm', buzzer: 'buzzer', zoom: 'zoom' }[q.type] || q.type, frage: q.q || '' };
  if (q.type === 'multiple') { o.antworten = q.options; o.richtig = q.correctIndex; }
  if (['text', 'buzzer', 'step', 'zoom', 'estimation'].includes(q.type)) o.loesung = q.correctValue;
  if (q.type === 'order') { o.eintraege = q.orderItems; o.sortierung = q.orderHint; }
  if (q.type === 'geo') { o.lat = q.targetLat; o.lng = q.targetLng; o.karte = q.startView; }
  if (q.type === 'step') o.hinweise = (q.steps || []).map(s => s.text);
  if (q.note) o.funfact = q.note;
  return o;
};
export const SWAP_WISHES = [
  { key: 'neu', label: '🔁 Andere Frage, gleiches Thema' },
  { key: 'leichter', label: '🪶 Leichter' },
  { key: 'schwerer', label: '🧠 Schwerer' },
  { key: 'typ', label: '🔀 Anderer Fragetyp' },
  { key: 'witzig', label: '😄 Mit mehr Augenzwinkern' },
];
const buildSwapPrompt = (q, ctx, wishes, free) => `Du bist Quiz-Autor für „Der Quizkopp“ (maritime Pubquizze aus Hamburg mit norddeutschem Humor).
Ich brauche einen Ersatz für diese Frage${ctx.roundName ? ` aus der Runde „${ctx.roundName}“` : ''}:

\`\`\`json
${JSON.stringify(exportQuestion(q), null, 2)}
\`\`\`

Wünsche: ${[...SWAP_WISHES.filter(w => wishes.includes(w.key)).map(w => w.label.replace(/^\S+\s/, '')), free].filter(Boolean).join('; ') || 'eine andere, gleich gute Frage'}
${ctx.others.length ? `Diese Fragen sind schon im Quiz – bitte keine Doppelung:\n${ctx.others.map(x => `- ${x}`).join('\n')}\n` : ''}
Regeln: eindeutig und faktisch korrekt (zweimal prüfen, sonst "unsicher": true), kurze Antwort, mit "funfact" und "moderation".
${wishes.includes('typ') ? 'Erlaubte Typen: multiple, text, schaetzen, reihenfolge, geo, stufen, schwarm, buzzer.' : 'Gleicher Fragetyp wie oben.'}
Antworte mit einem Satz und dann NUR einem JSON-Codeblock mit genau einer Frage im selben Format.`;

export function QuestionSwapModal({ q, ctx, onApply, onClose }) {
  const [wishes, setWishes] = useState(['neu']);
  const [free, setFree] = useState('');
  const [raw, setRaw] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const prompt = buildSwapPrompt(q, ctx, wishes, free);
  const copy = async () => { try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch (e) { setErr('Kopieren hat nicht geklappt – bitte den Text unten markieren und kopieren.'); } };
  const apply = () => {
    try {
      const data = extractJson(raw);
      const f = Array.isArray(data.fragen) ? data.fragen[0] : data;
      const n = mapAiQuestion(f, { timer: q.timer || 0 });
      if (!n) throw new Error('Unbekannter Fragetyp in der Antwort.');
      onApply(n);
    } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title="🔁 Frage mit KI tauschen" onClose={onClose} wide>
      <div className="space-y-4">
        <div>
          <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">1 · Was soll anders sein?</div>
          <div className="flex flex-wrap gap-2">
            {SWAP_WISHES.map(w => (
              <button key={w.key} onClick={() => setWishes(ws => ws.includes(w.key) ? ws.filter(x => x !== w.key) : [...ws, w.key])}
                className={`px-3 py-2 rounded-xl text-sm font-bold border-2 ${wishes.includes(w.key) ? 'bg-[#14284B] text-white border-[#14284B]' : 'bg-white border-[#E6D6B8] text-[#14284B]'}`}>{w.label}</button>
            ))}
          </div>
          <input value={free} onChange={e => setFree(e.target.value)} placeholder="Eigener Wunsch, z.B. „lieber was über Fußball“" className="mt-2 w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] text-sm" />
        </div>
        <div>
          <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">2 · Prompt kopieren und bei Claude einfügen</div>
          <button onClick={copy} className="bg-[#D4A12A] text-white px-4 py-2 rounded-xl font-bold text-sm">{copied ? '✓ Kopiert!' : '📋 Prompt kopieren'}</button>
        </div>
        <div>
          <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">3 · Antwort der KI hier einfügen</div>
          <textarea value={raw} onChange={e => { setRaw(e.target.value); setErr(''); }} placeholder="Komplette Antwort einfügen (der JSON-Block reicht)" className="w-full h-36 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] font-mono text-xs" />
          {err && <p className="text-sm text-red-600 font-bold mt-1">{err}</p>}
          <button onClick={apply} disabled={!raw.trim()} className="mt-2 w-full bg-emerald-500 text-white py-3 rounded-xl font-bold disabled:opacity-40">🔁 Frage ersetzen</button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Der Assistent ----------
const BP_DOC = () => doc(db, 'quiz_templates', '_blueprints');

const Chip = ({ on, onClick, children }) => (
  <button onClick={onClick} className={`px-3 py-2 rounded-xl text-sm font-bold border-2 transition-all ${on ? 'bg-[#14284B] text-white border-[#14284B]' : 'bg-white border-[#E6D6B8] text-[#14284B] hover:border-[#D4A12A]'}`}>{children}</button>
);
const Lbl = ({ children }) => <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">{children}</div>;
const Check = ({ on, onChange, children }) => (
  <label className="flex items-start gap-2 text-sm text-[#14284B] cursor-pointer"><input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#D4A12A]" /><span>{children}</span></label>
);
const num = (v, min, max, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

export function QuizAIModal({ hasContent, onApply, onClose }) {
  const [step, setStep] = useState(1);
  const [bp, setBp] = useState(DEFAULT_BLUEPRINT);
  const [saved, setSaved] = useState({});
  const [tplName, setTplName] = useState('');
  const [copied, setCopied] = useState(false);
  const [raw, setRaw] = useState('');
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { getDoc(BP_DOC()).then(sn => { if (sn.exists()) setSaved(sn.data().items || {}); }).catch(() => {}); }, []);
  const set = (patch) => setBp(b => ({ ...b, ...patch }));
  const setSpec = (i, patch) => setBp(b => { const specs = Array.from({ length: b.rounds }, (_, k) => spec(b, k)); specs[i] = { ...specs[i], ...patch, ...(patch.qtype ? { qtypeManual: true } : {}) }; return { ...b, roundSpecs: specs }; });

  const saveTpl = async () => {
    const name = tplName.trim(); if (!name) return;
    setBusy(true);
    const id = Object.entries(saved).find(([, v]) => v.name === name)?.[0] || makeKey();
    const next = { ...saved, [id]: { name, bp, updatedAt: Date.now() } };
    try { await setDoc(BP_DOC(), { items: next }); setSaved(next); setTplName(''); }
    catch (e) { setErr('Vorlage speichern hat nicht geklappt.'); }
    setBusy(false);
  };
  const delTpl = async (id) => {
    if (!window.confirm(`Vorlage „${saved[id].name}“ löschen?`)) return;
    const next = { ...saved }; delete next[id];
    try { await setDoc(BP_DOC(), { items: next }); setSaved(next); } catch (e) {}
  };

  const prompt = buildQuizPrompt(bp);
  const copy = async () => { try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch (e) { setErr('Kopieren hat nicht geklappt – bitte den Text markieren und kopieren.'); } };
  const check = () => { try { setResult(parseQuizImport(raw, bp)); setErr(''); } catch (e) { setResult(null); setErr(e.message); } };
  const total = Array.from({ length: bp.rounds }, (_, i) => spec(bp, i)).reduce((n, r) => n + Number(r.count || 0), 0);

  return (
    <Modal title="✨ Quiz mit KI erstellen" onClose={onClose} wide>
      <div className="flex gap-2 mb-5">
        {['Bauplan', 'Prompt kopieren', 'Antwort einfügen'].map((t, i) => (
          <button key={t} onClick={() => setStep(i + 1)} className={`flex-1 py-2 rounded-xl text-sm font-bold ${step === i + 1 ? 'bg-[#14284B] text-white' : 'bg-slate-100 text-slate-500'}`}>{i + 1} · {t}</button>
        ))}
      </div>

      {step === 1 && (
        <div className="space-y-5">
          {Object.keys(saved).length > 0 && (
            <div className="bg-[#F8EFDF] rounded-2xl p-3">
              <Lbl>📐 Meine Vorlagen</Lbl>
              <div className="flex flex-wrap gap-2">
                {Object.entries(saved).sort((a, b) => a[1].name.localeCompare(b[1].name, 'de')).map(([id, t]) => (
                  <span key={id} className="inline-flex items-center bg-white rounded-xl border border-[#E6D6B8] overflow-hidden">
                    <button onClick={() => { setBp({ ...DEFAULT_BLUEPRINT, ...t.bp }); setTplName(t.name); }} className="px-3 py-2 text-sm font-bold text-[#14284B] hover:bg-amber-50">{t.name}</button>
                    <button onClick={() => delTpl(id)} className="px-2 py-2 text-slate-300 hover:text-red-500" title="Vorlage löschen">✕</button>
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <div><Lbl>Motto / Anlass</Lbl><input value={bp.theme} onChange={e => set({ theme: e.target.value })} placeholder="z.B. Weihnachtsquiz, Hamburg, 90er …" className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" /></div>
            <div><Lbl>Publikum</Lbl><input value={bp.audience} onChange={e => set({ audience: e.target.value })} className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]" /></div>
          </div>
          <div>
            <Lbl>Schwierigkeit</Lbl>
            <div className="flex flex-wrap gap-2">{Object.keys(DIFF).map(k => <Chip key={k} on={bp.difficulty === k} onClick={() => set({ difficulty: k })}>{{ leicht: '🪶 Leicht', mittel: '⚓ Mittel', schwer: '🧠 Schwer', steigend: '📈 Steigend' }[k]}</Chip>)}</div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div><Lbl>Runden</Lbl><input type="number" min="1" max="10" value={bp.rounds} onChange={e => set({ rounds: num(e.target.value, 1, 10, 4) })} className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-center font-bold" /></div>
            <div><Lbl>Fragen pro Runde</Lbl><input type="number" min="1" max="15" value={bp.perRound} onChange={e => { const v = num(e.target.value, 1, 15, 6); setBp(b => ({ ...b, perRound: v, roundSpecs: (b.roundSpecs || []).map(r => ({ ...r, count: v })) })); }} className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-center font-bold" /></div>
            <div><Lbl>Timer (Sek., 0 = aus)</Lbl><input type="number" min="0" max="180" value={bp.timer} onChange={e => set({ timer: num(e.target.value, 0, 180, 30) })} className="w-full bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-center font-bold" /></div>
          </div>
          <div>
            <Lbl>Fragelogik in den Runden</Lbl>
            <div className="grid sm:grid-cols-2 gap-2">
              <button onClick={() => set({ mixMode: 'mixed' })} className={`text-left p-3 rounded-xl border-2 ${!isSingle(bp) ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-white'}`}>
                <div className="font-bold text-[#14284B]">🎲 Bunt gemischt</div><div className="text-xs text-slate-500">Jede Runde ein Thema, darin wechseln die Fragetypen.</div>
              </button>
              <button onClick={() => set({ mixMode: 'single' })} className={`text-left p-3 rounded-xl border-2 ${isSingle(bp) ? 'border-[#D4A12A] bg-amber-50' : 'border-[#E6D6B8] bg-white'}`}>
                <div className="font-bold text-[#14284B]">🎯 Eine Logik pro Runde</div><div className="text-xs text-slate-500">z.B. eine Geo-Runde, eine Schätz-Runde – die Bedienung wird nur einmal erklärt.</div>
              </button>
            </div>
            {isSingle(bp) && <div className="mt-2"><Check on={bp.roundHowto !== false} onChange={v => set({ roundHowto: v })}>📋 Kurzanleitung („So geht's“) automatisch auf die Rundenfolie</Check></div>}
          </div>
          <div>
            <Lbl>{isSingle(bp) ? 'Fragetypen – werden der Reihe nach auf die Runden verteilt (unten pro Runde änderbar)' : 'Fragetypen, die vorkommen dürfen'}</Lbl>
            <div className="flex flex-wrap gap-2">{AI_QTYPES.map(t => <Chip key={t.key} on={bp.types.includes(t.key)} onClick={() => set({ types: bp.types.includes(t.key) ? bp.types.filter(x => x !== t.key) : [...bp.types, t.key] })}>{t.label}</Chip>)}</div>
          </div>
          <div>
            <Lbl>Runden im Detail ({total} Fragen insgesamt)</Lbl>
            <div className="space-y-2">
              {Array.from({ length: bp.rounds }, (_, i) => spec(bp, i)).map((r, i) => (
                <div key={i} className={`grid ${isSingle(bp) ? 'grid-cols-[3rem_minmax(0,10rem)_minmax(0,1fr)_4.5rem_minmax(0,11rem)_auto]' : 'grid-cols-[3rem_minmax(0,1fr)_4.5rem_minmax(0,12rem)_auto]'} gap-2 items-center bg-slate-50 rounded-xl p-2`}>
                  <span className="text-sm font-black text-slate-400 text-center">R{i + 1}</span>
                  {isSingle(bp) && <select value={r.qtype} onChange={e => setSpec(i, { qtype: e.target.value })} className="bg-white p-2 rounded-lg border-2 border-[#D4A12A] text-sm font-bold text-[#14284B]" title="Fragelogik dieser Runde">{AI_QTYPES.map(t => <option key={t.key} value={t.key}>{typeLabel(t.key)}</option>)}</select>}
                  <input value={r.theme} onChange={e => setSpec(i, { theme: e.target.value })} placeholder="Thema (leer = KI schlägt vor)" className="bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm outline-none focus:border-[#D4A12A]" />
                  <input type="number" min="1" max="15" value={r.count} onChange={e => setSpec(i, { count: num(e.target.value, 1, 15, bp.perRound) })} className="bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm text-center font-bold" title="Fragen in dieser Runde" />
                  <select value={r.game} onChange={e => setSpec(i, { game: e.target.value })} className="bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm">{AI_GAMES.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
                  <label className="text-xs font-bold text-slate-500 flex items-center gap-1 px-1" title="Joker in dieser Runde erlaubt"><input type="checkbox" checked={r.joker !== false} onChange={e => setSpec(i, { joker: e.target.checked })} className="accent-[#D4A12A]" />🌟</label>
                </div>
              ))}
            </div>
          </div>
          <div>
            <Lbl>Folien & Ablauf</Lbl>
            <div className="grid sm:grid-cols-2 gap-2">
              <Check on={bp.intro} onChange={v => set({ intro: v })}>🎤 Begrüßungsfolie mit Quiz-Titel</Check>
              <Check on={bp.rules} onChange={v => set({ rules: v })}>⚓ Regel-Folie (KI schreibt die Regeln)</Check>
              <Check on={bp.roundEnd} onChange={v => set({ roundEnd: v })}>🏁 Rundenabschluss nach jeder Runde</Check>
              <Check on={bp.standings} onChange={v => set({ standings: v })}>⏸️ Zwischenstand nach jeder Runde</Check>
              <Check on={bp.funFacts} onChange={v => set({ funFacts: v })}>💡 Fun Fact zu jeder Frage</Check>
              <Check on={bp.hostNotes} onChange={v => set({ hostNotes: v })}>🎤 Moderationsnotiz zu jeder Frage</Check>
              <label className="flex items-center gap-2 text-sm text-[#14284B]">☕ Pause nach Runde
                <select value={bp.pauseAfter} onChange={e => set({ pauseAfter: Number(e.target.value) })} className="bg-white p-1 rounded-lg border border-[#E6D6B8] text-sm">
                  <option value={0}>keine</option>{Array.from({ length: Math.max(0, bp.rounds - 1) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
              </label>
            </div>
          </div>
          <div><Lbl>Weitere Wünsche an die KI</Lbl><textarea value={bp.wishes} onChange={e => set({ wishes: e.target.value })} placeholder="z.B. „Runde 3 nur mit Musik-Fragen aus den 80ern“, „keine Sportfragen“, „viel Hamburg-Bezug“" className="w-full h-20 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] text-sm resize-none" /></div>
          <div className="flex flex-wrap gap-2 items-center bg-[#F8EFDF] rounded-2xl p-3">
            <span className="text-sm font-bold text-[#14284B]">📐 Als Vorlage speichern:</span>
            <input value={tplName} onChange={e => setTplName(e.target.value)} placeholder="z.B. Mein 5-Runden-Template" className="flex-1 min-w-[10rem] bg-white p-2 rounded-lg border border-[#E6D6B8] text-sm" />
            <button onClick={saveTpl} disabled={!tplName.trim() || busy} className="px-4 py-2 rounded-xl bg-[#14284B] text-white text-sm font-bold disabled:opacity-40">{saved && Object.values(saved).some(v => v.name === tplName.trim()) ? 'Aktualisieren' : 'Speichern'}</button>
          </div>
          {!bp.types.length && <p className="text-sm text-red-600 font-bold">Bitte mindestens einen Fragetyp auswählen.</p>}
          <button onClick={() => setStep(2)} disabled={!bp.types.length} className="w-full bg-[#D4A12A] text-white py-4 rounded-2xl font-bold text-lg disabled:opacity-40">Weiter zum Prompt →</button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <p className="text-slate-600">Kopiere den Prompt, füge ihn bei Claude ein und kopiere die komplette Antwort zurück. Tipp: Bei großen Quizzen ruhig sagen „gib alles in einem Block aus“.</p>
          <button onClick={copy} className="w-full bg-[#D4A12A] text-white py-4 rounded-2xl font-bold text-lg">{copied ? '✓ Prompt kopiert!' : '📋 Prompt kopieren'}</button>
          <textarea readOnly value={prompt} className="w-full h-72 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] font-mono text-xs" onFocus={e => e.target.select()} />
          <button onClick={() => setStep(3)} className="w-full bg-[#14284B] text-white py-3 rounded-2xl font-bold">Weiter: Antwort einfügen →</button>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <textarea value={raw} onChange={e => { setRaw(e.target.value); setResult(null); setErr(''); }} placeholder="Hier die komplette Antwort der KI einfügen …" className="w-full h-56 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] font-mono text-xs" />
          {!result && <button onClick={check} disabled={!raw.trim()} className="w-full bg-[#14284B] text-white py-3 rounded-2xl font-bold disabled:opacity-40">🔍 Antwort prüfen</button>}
          {err && <p className="text-sm text-red-600 font-bold">{err}</p>}
          {result && (
            <div className="space-y-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-[#14284B]">
                <div className="font-bold text-lg">✓ {result.title || 'Quiz'} – {result.roundCount} Runden, {result.questionCount} Fragen</div>
                <div className="text-sm text-slate-600 mt-1">{result.items.length} Elemente im Ablauf, inkl. Folien und Spiele. Danach kannst du alles im Editor anpassen – und einzelne Fragen mit „🔁 Mit KI tauschen“ ersetzen.</div>
              </div>
              {result.warnings.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900 space-y-1 max-h-40 overflow-y-auto">
                  <div className="font-bold">Bitte kurz prüfen:</div>
                  {result.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}
              <div className="flex gap-2">
                <button onClick={() => onApply(result, 'replace')} className="flex-1 bg-emerald-500 text-white py-4 rounded-2xl font-bold">{hasContent ? '♻️ Aktuelles Quiz ersetzen' : '✨ Quiz übernehmen'}</button>
                {hasContent && <button onClick={() => onApply(result, 'append')} className="flex-1 bg-[#14284B] text-white py-4 rounded-2xl font-bold">➕ Hinten anhängen</button>}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
