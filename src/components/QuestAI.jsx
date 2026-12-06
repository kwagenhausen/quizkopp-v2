import React, { useMemo, useState } from 'react';
import { Modal } from './ui';
import { makeRiddle } from './Quest';

// --- KI-KOPIERBRÜCKE FÜR DIE FLASCHENPOST ---
// 1) Die App baut einen Auftrag für eine KI (z.B. Claude) → kopieren & im KI-Chat einfügen.
// 2) Die KI antwortet in einem festen JSON-Format → hier einfügen → die Quest ist befüllt.
// Dasselbe Format nutzt später auch ein eingebauter Quest-Assistent.

export const RIDDLE_KINDS = [
  { key: 'wort',     label: '🔤 Wortspiel & Anagramm' },
  { key: 'zahl',     label: '🔢 Zahlen & Rechnen' },
  { key: 'logik',    label: '🧠 Logik & Deduktion' },
  { key: 'wissen',   label: '📚 Wissen mit Twist' },
  { key: 'code',     label: '🔐 Geheimschrift & Code' },
  { key: 'emoji',    label: '😀 Emoji-/Bilderrätsel (in Text)' },
  { key: 'bild',     label: '🖼️ Bilderrätsel (Bild füge ich selbst ein)' },
  { key: 'kette',    label: '⛓️ Kombination aus früheren Lösungen' },
];

const DIFFICULTY = { leicht: 'leicht – für Gelegenheits-Rätsler, schnelle Erfolgserlebnisse', mittel: 'mittel – fordernd, aber in der Zeit gut lösbar', knifflig: 'knifflig – echte Kopfnüsse, die Teamarbeit brauchen' };

export const buildQuestPrompt = (o) => {
  const kinds = RIDDLE_KINDS.filter(k => o.kinds.includes(k.key)).map(k => k.label.replace(/^\S+\s/, '')).join(', ');
  return `Du bist Rätsel-Autor für „Der Quizkopp“ – maritime Quizevents aus Hamburg mit norddeutschem Humor („Moin!“, „Klar Schiff!“).
Erstelle eine Escape-Quest („Flaschenpost“) für ein digitales Pubquiz.

RAHMEN
- Thema: ${o.theme || 'frei wählbar, gern maritim/norddeutsch'}
- Schwierigkeit: ${DIFFICULTY[o.difficulty] || o.difficulty}
- Aufbau: ${o.stages} Stages mit je ${o.perStage} Rätseln. Innerhalb einer Stage lösen die Teams die Rätsel in freier Reihenfolge; erst wenn alle gelöst sind, öffnet sich die nächste Stage. Die Stages sollen schwieriger werden.
- Zeitlimit: ${o.minutes} Minuten für die ganze Quest
- Rätselarten (möglichst abwechslungsreich mischen): ${kinds || 'bunt gemischt'}
${o.story ? '- Roter Faden: Erzähle über alle Stages eine kleine Geschichte (z.B. eine Schatzsuche oder ein Krimi). Jede Stage ist ein Kapitel mit passendem Namen.\n' : ''}${o.wishes ? `- Zusätzliche Wünsche: ${o.wishes}\n` : ''}
SPIELER
- 4 bis 10 Teams, verteilt an verschiedenen Orten. Jedes Team tippt seine Lösungen gemeinsam auf einem Handy ein.
- Die Teams könnten googeln: Bevorzuge Rätsel, die man durch Nachdenken, Kombinieren oder Entschlüsseln löst – nicht durch eine schnelle Suche.

REGELN FÜR DIE LÖSUNGEN
- Jede Lösung ist kurz: ein Wort, ein Name oder eine Zahl (höchstens 3 Wörter).
- Jede Lösung muss eindeutig sein. Prüfe jedes Rätsel kritisch: Gibt es eine zweite plausible Antwort? Dann formuliere das Rätsel um oder gib alle gültigen Varianten an.
- Gleichwertige Schreibweisen mit „ | “ trennen, z.B. "Michel | St. Michaelis".
- Groß/klein, Umlaute, Artikel und kleine Tippfehler werden automatisch toleriert; Zahlen müssen exakt stimmen. Setze "exakt": true nur bei Codewörtern, wo jeder Buchstabe zählt.
- Setze "ratebremse": true, wenn die möglichen Antworten im Rätsel selbst stehen (z.B. Auswahl aus wenigen genannten Begriffen) – dann wird Durchprobieren kurz gesperrt. Besser noch: Frag so, dass man nicht raten kann (z.B. die komplette Reihenfolge als Buchstabencode).
- Bei Kombinations-Rätseln darfst du auf Lösungen früherer Rätsel verweisen (aber nicht auf spätere).
- Bei Bilderrätseln beschreibe in "bildidee" genau, welches Bild ich einfügen soll; der Rätseltext muss dazu passen.
- Jedes Rätsel bekommt einen hilfreichen Hinweis, der die Lösung NICHT verrät.
- Punkte: 1 (leicht) bis 4 (schwer), passend zur Schwierigkeit.

AUSGABE
Antworte zuerst mit 2–3 Sätzen zu deiner Idee. Danach gib die komplette Quest als EIN JSON-Codeblock aus – exakt in diesem Format:

\`\`\`json
{
  "titel": "Name der Quest",
  "einleitung": "1–2 Sätze für den Beamer zum Einstieg",
  "zeitlimitMinuten": ${o.minutes},
  "stages": [
    {
      "name": "Name der Stage",
      "raetsel": [
        {
          "titel": "Kurzer Titel",
          "text": "Der Rätseltext, den die Teams lesen (Zeilenumbrüche mit \\n)",
          "loesung": "Lösung | alternative Schreibweise",
          "hinweis": "Hilfreicher Tipp ohne die Lösung zu verraten",
          "punkte": 2,
          "exakt": false,
          "ratebremse": false,
          "bildidee": ""
        }
      ]
    }
  ]
}
\`\`\``;
};

// Aktuellen Stand der Quest im gleichen JSON-Format ausgeben (mit IDs, damit Bilder erhalten bleiben)
export const exportQuest = (q) => ({
  titel: q.q || '',
  einleitung: q.note || '',
  zeitlimitMinuten: q.questMinutes || 10,
  stages: (q.questStages || []).map((st, si) => ({
    name: st.name || `Stage ${si + 1}`,
    raetsel: (st.riddles || []).map(r => ({
      id: r.id,
      titel: r.title || '',
      text: r.text || '',
      loesung: r.answers || '',
      hinweis: r.hint || '',
      punkte: r.points ?? 2,
      exakt: !!r.exact,
      ratebremse: !!r.slowGuess,
      ...(r.kind === 'slide' ? { art: 'Schiebepuzzle (die App zerlegt das Bild – Lösung optional)' } : r.kind === 'grid' ? { art: 'Kapitänsrechnung (Zahlengitter in der App – Lösung optional)' } : {}),
      bildidee: r.imgIdea || '',
      ...(r.imgUrl ? { hatBild: true } : {}),
    })),
  })),
});

export const REVISE_WISHES = [
  { key: 'harder', label: '💪 schwerer', text: 'deutlich schwerer machen (mehr Denkschritte, weniger offensichtlich) – aber weiterhin fair und eindeutig lösbar' },
  { key: 'easier', label: '🪶 leichter', text: 'leichter und zugänglicher machen' },
  { key: 'google', label: '🔍 weniger googlebar', text: 'so umbauen, dass man die Lösung nicht einfach googeln kann' },
  { key: 'type', label: '🔀 andere Rätselart', text: 'durch eine andere Rätselart ersetzen, damit die Quest abwechslungsreicher wird' },
  { key: 'fun', label: '😄 witziger', text: 'witziger formulieren, mit mehr norddeutschem Quizkopp-Humor' },
  { key: 'short', label: '✂️ kürzer', text: 'kürzer und knackiger formulieren' },
];

export const buildRevisePrompt = (q, selectedIds, wishKeys, freeText) => {
  const all = (q.questStages || []).flatMap(st => st.riddles || []);
  const sel = all.filter(r => selectedIds.includes(r.id));
  const wishes = REVISE_WISHES.filter(w => wishKeys.includes(w.key)).map(w => `- ${w.text}`);
  if (freeText.trim()) wishes.push(`- ${freeText.trim()}`);
  const scope = sel.length
    ? `Überarbeite NUR diese Rätsel (erkennbar an der "id"):\n${sel.map(r => `- ${r.id}: „${r.title || 'ohne Titel'}“`).join('\n')}\nAlle anderen Rätsel, Stages, der Titel und die Einleitung bleiben Zeichen für Zeichen unverändert.`
    : 'Die Änderungswünsche betreffen die ganze Quest. Rätsel, die du nicht ändern musst, bleiben Zeichen für Zeichen unverändert.';
  return `Du bist Rätsel-Autor für „Der Quizkopp“ – maritime Quizevents aus Hamburg mit norddeutschem Humor.
Hier ist eine bestehende Escape-Quest („Flaschenpost“) für ein digitales Pubquiz. Bitte überarbeite sie.

WAS SICH ÄNDERN SOLL
${scope}

Wünsche:
${wishes.length ? wishes.join('\n') : '- (siehe oben)'}

REGELN
- Behalte bei jedem bestehenden Rätsel die "id" exakt bei – auch wenn du es komplett umschreibst. Neue Rätsel bekommen keine "id".
- Rätsel mit "art" sind Puzzles, die die App selbst steuert (Schiebepuzzle oder Zahlengitter). Lass "art" und "id" unverändert; du darfst Titel, Text, Hinweis und Punkte anpassen.
- Rätsel mit "hatBild": true haben ein Bild, das ich eingefügt habe. Wenn du so ein Rätsel änderst, muss der Text weiterhin zum Bild passen – oder du schreibst in "bildidee", welches neue Bild ich einfügen soll.
- Die Teams sind an verschiedenen Orten und könnten googeln: Rätsel sollen durch Nachdenken, Kombinieren oder Entschlüsseln lösbar sein.
- Lösungen kurz (max. 3 Wörter) und eindeutig; gleichwertige Schreibweisen mit „ | “ trennen. Zahlen müssen exakt stimmen; "exakt": true nur bei Codewörtern.
- Verweist ein Rätsel auf Lösungen anderer Rätsel, prüfe, dass diese Verweise nach deinen Änderungen noch stimmen – und nur auf frühere Stages verweisen.
- Jedes Rätsel hat einen Hinweis, der die Lösung nicht verrät. Punkte 1–4 passend zur Schwierigkeit.
- Setze "ratebremse": true, wenn die möglichen Antworten im Rätsel selbst stehen und man sie durchprobieren könnte.

AUSGABE
Schreibe zuerst in 2–4 Sätzen, was du geändert hast. Gib danach die KOMPLETTE Quest (auch alle unveränderten Rätsel) als EIN JSON-Codeblock im selben Format aus.

AKTUELLE QUEST
\`\`\`json
${JSON.stringify(exportQuest(q), null, 2)}
\`\`\``;
};

// Antwort der KI einlesen – tolerant gegenüber Text drumherum, Codeblöcken und englischen Feldnamen
export const parseQuestImport = (raw) => {
  let text = String(raw || '').trim();
  if (!text) throw new Error('Bitte zuerst die Antwort der KI einfügen.');
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1];
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a === -1 || b <= a) throw new Error('Keine Quest gefunden – bitte den kompletten JSON-Block kopieren (beginnt mit { und endet mit }).');
  let data;
  try {
    const body = text.slice(a, b + 1);
    try { data = JSON.parse(body); }
    catch (e1) { data = JSON.parse(body.replace(/[“”„]/g, '"')); } // nur falls die KI typografische Anführungszeichen als JSON-Zeichen benutzt hat
  } catch (e) {
    throw new Error('Das Format ist fehlerhaft (' + e.message + '). Tipp: Bitte die KI, „nur den JSON-Block nochmal sauber auszugeben“.');
  }
  const pick = (o, ...keys) => { for (const k of keys) if (o && o[k] !== undefined && o[k] !== null) return o[k]; return undefined; };
  const rawStages = pick(data, 'stages', 'Stages', 'stufen');
  if (!Array.isArray(rawStages) || rawStages.length === 0) throw new Error('In der Antwort sind keine Stages enthalten.');
  const seenIds = new Set();
  const stages = rawStages.slice(0, 6).map((st, si) => {
    const riddles = (pick(st, 'raetsel', 'rätsel', 'riddles', 'puzzles') || []).slice(0, 8).map((r) => {
      let ans = pick(r, 'loesung', 'lösung', 'answer', 'answers', 'solution');
      if (Array.isArray(ans)) ans = ans.join(' | ');
      const points = parseInt(pick(r, 'punkte', 'points'), 10);
      const base = makeRiddle();
      const givenId = String(pick(r, 'id') || '').trim();
      const id = givenId && !seenIds.has(givenId) ? givenId : base.id;
      seenIds.add(id);
      return {
        ...base,
        id,
        title: String(pick(r, 'titel', 'title') || '').trim(),
        text: String(pick(r, 'text', 'frage', 'question') || '').replace(/\\n/g, '\n').trim(),
        answers: String(ans || '').trim(),
        hint: String(pick(r, 'hinweis', 'hint') || '').trim(),
        points: Number.isFinite(points) && points >= 0 ? Math.min(20, points) : 2,
        exact: !!pick(r, 'exakt', 'exact'),
        slowGuess: !!pick(r, 'ratebremse', 'slowGuess'),
        imgIdea: String(pick(r, 'bildidee', 'imageIdea', 'bild') || '').trim(),
      };
    });
    return { name: String(pick(st, 'name', 'titel', 'title') || `Stage ${si + 1}`).trim(), riddles };
  }).filter(st => st.riddles.length > 0);
  if (!stages.length) throw new Error('Die Stages enthalten keine Rätsel.');
  const minutes = parseInt(pick(data, 'zeitlimitMinuten', 'zeitlimit', 'minutes', 'timeLimit'), 10);
  return {
    title: String(pick(data, 'titel', 'title') || '').trim(),
    intro: String(pick(data, 'einleitung', 'intro', 'beschreibung') || '').trim(),
    minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(90, minutes) : null,
    stages,
  };
};

const Field = ({ label, children }) => (
  <label className="block">
    <span className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-1">{label}</span>
    {children}
  </label>
);

// --- Auftrag für die KI zusammenstellen ---
export function QuestPromptModal({ q, onClose }) {
  const [o, setO] = useState({
    theme: '', difficulty: 'mittel',
    stages: Math.max(1, (q.questStages || []).length || 3),
    perStage: Math.max(1, ((q.questStages || [])[0]?.riddles || []).length || 3),
    minutes: q.questMinutes || 15,
    kinds: RIDDLE_KINDS.filter(k => k.key !== 'bild').map(k => k.key),
    story: true, wishes: '',
  });
  const [copied, setCopied] = useState(false);
  const prompt = useMemo(() => buildQuestPrompt(o), [o]);
  const set = (patch) => { setO(prev => ({ ...prev, ...patch })); setCopied(false); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(prompt); setCopied(true); }
    catch (e) {
      const ta = document.getElementById('qk-prompt'); if (ta) { ta.select(); document.execCommand('copy'); setCopied(true); }
    }
  };
  const input = 'w-full bg-white p-2.5 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A]';

  return (
    <Modal title="✨ KI-Vorlage für die Flaschenpost" onClose={onClose} wide>
      <div className="space-y-5 text-[#14284B]">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Thema">
            <input className={input} placeholder="z.B. Krimi in der Speicherstadt, Weihnachten an der Nordsee …" value={o.theme} onChange={e => set({ theme: e.target.value })} />
          </Field>
          <Field label="Schwierigkeit">
            <select className={input} value={o.difficulty} onChange={e => set({ difficulty: e.target.value })}>
              <option value="leicht">Leicht</option><option value="mittel">Mittel</option><option value="knifflig">Knifflig</option>
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <Field label="Stages"><input type="number" min="1" max="6" className={input} value={o.stages} onChange={e => set({ stages: Math.min(6, Math.max(1, parseInt(e.target.value) || 1)) })} /></Field>
          <Field label="Rätsel pro Stage"><input type="number" min="1" max="8" className={input} value={o.perStage} onChange={e => set({ perStage: Math.min(8, Math.max(1, parseInt(e.target.value) || 1)) })} /></Field>
          <Field label="Minuten"><input type="number" min="1" max="90" className={input} value={o.minutes} onChange={e => set({ minutes: Math.min(90, Math.max(1, parseInt(e.target.value) || 10)) })} /></Field>
        </div>
        <Field label="Rätselarten">
          <div className="grid sm:grid-cols-2 gap-2 mt-1">
            {RIDDLE_KINDS.map(k => (
              <label key={k.key} className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer text-sm font-semibold ${o.kinds.includes(k.key) ? 'bg-amber-50 border-[#D4A12A]' : 'bg-white border-[#E6D6B8] text-slate-500'}`}>
                <input type="checkbox" checked={o.kinds.includes(k.key)} onChange={e => set({ kinds: e.target.checked ? [...o.kinds, k.key] : o.kinds.filter(x => x !== k.key) })} />
                {k.label}
              </label>
            ))}
          </div>
        </Field>
        <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer"><input type="checkbox" checked={o.story} onChange={e => set({ story: e.target.checked })} /> 📖 Mit rotem Faden (eine Geschichte über alle Stages)</label>
        <Field label="Weitere Wünsche (optional)">
          <textarea className={`${input} resize-none h-16`} placeholder="z.B. ein Rätsel mit Hamburger Platt, Zielgruppe Firmenfeier, keine Rechenaufgaben …" value={o.wishes} onChange={e => set({ wishes: e.target.value })} />
        </Field>

        <div className="bg-[#14284B] text-[#F4E9D4] rounded-2xl p-4 space-y-3">
          <div className="text-sm font-bold">So geht's: <span className="font-normal opacity-80">① Auftrag kopieren → ② in Claude (am besten in deinem Quizkopp-Projekt) einfügen und gern noch nachschärfen → ③ die JSON-Antwort kopieren und über „📥 Quest einfügen“ übernehmen.</span></div>
          <div className="flex flex-wrap gap-2">
            <button onClick={copy} className="bg-[#D4A12A] text-white px-5 py-3 rounded-xl font-bold">{copied ? '✓ Kopiert!' : '📋 Auftrag kopieren'}</button>
            <a href="https://claude.ai/new" target="_blank" rel="noreferrer" className="px-5 py-3 rounded-xl font-bold border border-[#F4E9D4]/40 hover:bg-white/10">Claude öffnen ↗</a>
          </div>
        </div>
        <details>
          <summary className="text-sm font-bold text-slate-500 cursor-pointer">Auftrag ansehen</summary>
          <textarea id="qk-prompt" readOnly value={prompt} className="w-full h-64 mt-2 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-xs font-mono" />
        </details>
      </div>
    </Modal>
  );
}

// --- Bestehende Quest mit KI überarbeiten ---
export function QuestReviseModal({ q, onClose, onPaste }) {
  const stages = q.questStages || [];
  const [sel, setSel] = useState([]);
  const [wishes, setWishes] = useState(['harder']);
  const [free, setFree] = useState('');
  const [copied, setCopied] = useState(false);
  const prompt = useMemo(() => buildRevisePrompt(q, sel, wishes, free), [q, sel, wishes, free]);
  const touch = () => setCopied(false);
  const toggle = (arr, setArr, v) => { setArr(arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]); touch(); };
  const allIds = stages.flatMap(st => (st.riddles || []).map(r => r.id));
  const copy = async () => {
    try { await navigator.clipboard.writeText(prompt); setCopied(true); }
    catch (e) { const ta = document.getElementById('qk-revise'); if (ta) { ta.select(); document.execCommand('copy'); setCopied(true); } }
  };
  const canCopy = wishes.length > 0 || free.trim();

  return (
    <Modal title="🔁 Quest mit KI überarbeiten" onClose={onClose} wide>
      <div className="space-y-5 text-[#14284B]">
        <Field label="① Welche Rätsel sollen sich ändern?">
          <div className="flex gap-3 text-xs font-bold mb-2">
            <button onClick={() => { setSel(allIds); touch(); }} className="text-[#14284B] underline">alle</button>
            <button onClick={() => { setSel([]); touch(); }} className="text-slate-400 underline">keins</button>
            <span className="text-slate-400 font-semibold">{sel.length ? `${sel.length} ausgewählt` : 'Nichts ausgewählt = Wünsche gelten für die ganze Quest'}</span>
          </div>
          <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
            {stages.map((st, si) => (
              <div key={si}>
                <div className="text-xs font-black tracking-widest text-slate-400 mb-1">{(st.name || `Stage ${si + 1}`).toUpperCase()}</div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {(st.riddles || []).map((r, ri) => (
                    <label key={r.id} className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer text-sm ${sel.includes(r.id) ? 'bg-amber-50 border-[#D4A12A]' : 'bg-white border-[#E6D6B8]'}`}>
                      <input type="checkbox" checked={sel.includes(r.id)} onChange={() => toggle(sel, setSel, r.id)} />
                      <span className="flex-1 min-w-0 truncate font-semibold">{r.imgUrl ? '🖼️ ' : ''}{r.title || `Rätsel ${ri + 1}`}</span>
                      <span className="text-xs text-emerald-700 font-bold truncate max-w-[35%]">{(r.answers || '').split('|')[0]}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Field>
        <Field label="② Was soll passieren?">
          <div className="flex flex-wrap gap-2 mt-1">
            {REVISE_WISHES.map(w => (
              <button key={w.key} onClick={() => toggle(wishes, setWishes, w.key)} className={`px-3 py-2 rounded-full border text-sm font-bold ${wishes.includes(w.key) ? 'bg-[#14284B] text-[#F4E9D4] border-[#14284B]' : 'bg-white border-[#E6D6B8] text-slate-500'}`}>{w.label}</button>
            ))}
          </div>
          <textarea className="w-full mt-3 bg-white p-2.5 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] resize-none h-16 text-sm" placeholder="Eigene Wünsche, z.B. „Beim Zahlenschloss soll eine Rechnung dazukommen“ oder „Füge eine vierte Stage hinzu“" value={free} onChange={e => { setFree(e.target.value); touch(); }} />
        </Field>
        <div className="bg-[#14284B] text-[#F4E9D4] rounded-2xl p-4 space-y-3">
          <div className="text-sm font-bold">③ So geht's: <span className="font-normal opacity-80">Auftrag kopieren → in Claude einfügen (gern ein neuer Chat – der aktuelle Stand steckt im Auftrag) → Antwort hier einfügen. Deine Bilder bleiben erhalten.</span></div>
          <div className="flex flex-wrap gap-2">
            <button onClick={copy} disabled={!canCopy} className="bg-[#D4A12A] text-white px-5 py-3 rounded-xl font-bold disabled:opacity-40">{copied ? '✓ Kopiert!' : '📋 Auftrag kopieren'}</button>
            <a href="https://claude.ai/new" target="_blank" rel="noreferrer" className="px-5 py-3 rounded-xl font-bold border border-[#F4E9D4]/40 hover:bg-white/10">Claude öffnen ↗</a>
            <button onClick={onPaste} className="px-5 py-3 rounded-xl font-bold border border-[#F4E9D4]/40 hover:bg-white/10">📥 Antwort einfügen</button>
          </div>
        </div>
        <details>
          <summary className="text-sm font-bold text-slate-500 cursor-pointer">Auftrag ansehen</summary>
          <textarea id="qk-revise" readOnly value={prompt} className="w-full h-64 mt-2 bg-slate-50 p-3 rounded-xl border border-[#E6D6B8] text-xs font-mono" />
        </details>
      </div>
    </Modal>
  );
}

// --- Antwort der KI einfügen ---
const riddleStatus = (r, oldById) => {
  const o = oldById[r.id];
  if (!o) return 'new';
  const same = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
  return same(o.title, r.title) && same(o.text, r.text) && same(o.answers, r.answers) && same(o.hint, r.hint) && Number(o.points ?? 2) === Number(r.points) && !!o.exact === !!r.exact && !!o.slowGuess === !!r.slowGuess ? 'same' : 'changed';
};

export function QuestImportModal({ q, onApply, onClose, revise = false }) {
  const [raw, setRaw] = useState('');
  const result = useMemo(() => {
    if (!raw.trim()) return { data: null, error: null };
    try { return { data: parseQuestImport(raw), error: null }; } catch (e) { return { data: null, error: e.message }; }
  }, [raw]);
  const data = result.data;
  const hasContent = (q.questStages || []).some(st => (st.riddles || []).some(r => (r.text || '').trim() || (r.answers || '').trim()));
  const riddleCount = data ? data.stages.reduce((s, st) => s + st.riddles.length, 0) : 0;
  const missing = data ? data.stages.flatMap(st => st.riddles).filter(r => !r.answers).length : 0;
  const oldById = useMemo(() => Object.fromEntries((q.questStages || []).flatMap(st => st.riddles || []).map(r => [r.id, r])), [q]);
  const newRiddles = data ? data.stages.flatMap(st => st.riddles) : [];
  const matched = newRiddles.filter(r => oldById[r.id]).length;
  const changedCount = newRiddles.filter(r => riddleStatus(r, oldById) !== 'same').length;
  const keptIds = new Set(newRiddles.map(r => r.id));
  const removed = Object.values(oldById).filter(r => !keptIds.has(r.id));
  const showDiff = revise || matched > 0;

  const apply = (mode) => {
    if (!data) return;
    if (mode === 'replace' && hasContent && !showDiff && !window.confirm('Die bisherigen Stages und Rätsel werden ersetzt. Fortfahren?')) return;
    if (showDiff && removed.length && !window.confirm(`${removed.length} Rätsel fehlen in der neuen Version und werden entfernt:\n${removed.map(r => '• ' + (r.title || 'ohne Titel')).join('\n')}\n\nTrotzdem übernehmen?`)) return;
    onApply(data, mode);
    onClose();
  };

  return (
    <Modal title={revise ? '📥 Überarbeitete Quest einfügen' : '📥 Quest aus KI-Antwort einfügen'} onClose={onClose} wide>
      <div className="space-y-4 text-[#14284B]">
        <p className="text-sm text-slate-500">Füge hier die komplette Antwort der KI ein – Text drumherum ist kein Problem, die App sucht sich den JSON-Block heraus.</p>
        <textarea autoFocus value={raw} onChange={e => setRaw(e.target.value)} placeholder='```json { "titel": … } ```'
          className="w-full h-44 bg-white p-3 rounded-xl border border-[#E6D6B8] outline-none focus:border-[#D4A12A] text-xs font-mono" />
        {result.error && <div className="bg-red-50 border border-red-200 text-[#D93A2B] rounded-xl p-3 text-sm font-semibold">⚠️ {result.error}</div>}
        {data && (
          <div className="bg-[#FFFBF3] border border-[#E6D6B8] rounded-2xl p-4 space-y-3 max-h-72 overflow-y-auto">
            <div>
              <div className="font-bold text-xl" style={{ fontFamily: "'DM Serif Display', serif" }}>{data.title || 'Flaschenpost'}</div>
              <div className="text-sm text-slate-500">{data.stages.length} Stages · {riddleCount} Rätsel{data.minutes ? ` · ${data.minutes} Minuten` : ''}{missing ? ` · ⚠️ ${missing} ohne Lösung` : ''}</div>
              {data.intro && <div className="text-sm mt-1 italic">{data.intro}</div>}
              {showDiff && <div className="text-sm font-bold mt-2">✏️ {changedCount} von {newRiddles.length} Rätseln neu oder geändert{removed.length ? ` · 🗑️ ${removed.length} entfernt` : ''}</div>}
              {revise && matched === 0 && <div className="text-sm font-semibold text-[#D93A2B] mt-2">⚠️ Die KI hat die IDs nicht übernommen – eingefügte Bilder können nicht zugeordnet werden. Bitte sie, „die id-Felder unverändert zu lassen“.</div>}
            </div>
            {data.stages.map((st, si) => (
              <div key={si}>
                <div className="text-xs font-black tracking-widest text-slate-400">{st.name.toUpperCase()}</div>
                {st.riddles.map((r, ri) => {
                  const status = showDiff ? riddleStatus(r, oldById) : null;
                  const keepsImg = oldById[r.id]?.imgUrl;
                  return (
                    <div key={ri} className={`flex justify-between gap-3 text-sm py-0.5 border-b border-[#EFE3CC] last:border-0 ${status === 'same' ? 'opacity-45' : ''}`}>
                      <span className="truncate">
                        {status === 'changed' && <span className="text-[10px] font-black bg-amber-200 text-[#14284B] px-1.5 py-0.5 rounded mr-1.5">GEÄNDERT</span>}
                        {status === 'new' && <span className="text-[10px] font-black bg-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded mr-1.5">NEU</span>}
                        {r.imgIdea ? '🖼️ ' : ''}{r.title || `Rätsel ${ri + 1}`}
                        {keepsImg && status === 'changed' && <span className="text-xs text-slate-500"> · Bild bleibt – passt es noch?</span>}
                      </span>
                      <span className="font-bold text-emerald-700 truncate max-w-[40%]">{r.answers || '—'}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2 justify-end">
          <button onClick={onClose} className="px-5 py-3 rounded-xl font-bold text-slate-500 bg-slate-100">Abbrechen</button>
          {hasContent && !revise && <button onClick={() => apply('append')} disabled={!data} className="px-5 py-3 rounded-xl font-bold border-2 border-[#D4A12A] text-[#14284B] disabled:opacity-40">Stages anhängen</button>}
          <button onClick={() => apply('replace')} disabled={!data} className="px-5 py-3 rounded-xl font-bold bg-[#D4A12A] text-white disabled:opacity-40">{revise || showDiff ? 'Änderungen übernehmen' : hasContent ? 'Quest ersetzen' : 'Übernehmen'}</button>
        </div>
      </div>
    </Modal>
  );
}
