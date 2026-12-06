// --- RÄTSELARTEN DER FLASCHENPOST ---
// 'text'  : Lösung eintippen (Standard)
// 'slide' : Schiebepuzzle – ein Bild in Teile zerlegt, Teile zurückschieben
// 'grid'  : Kapitänsrechnung – Zahlengitter, Zeilen- und Spaltensummen müssen stimmen

export const RIDDLE_TYPES = [
  { value: 'text', icon: '✍️', label: 'Lösung eintippen' },
  { value: 'slide', icon: '🧩', label: 'Schiebepuzzle' },
  { value: 'grid', icon: '🔢', label: 'Kapitänsrechnung' },
];
export const getRiddleKind = (r) => (r && (r.kind === 'slide' || r.kind === 'grid') ? r.kind : 'text');

// ---------- Schiebepuzzle ----------
// Zustand: Array der Länge n*n; tiles[pos] = Nummer des Teils an dieser Position, n*n-1 = Lücke
export const slideSolved = (n) => Array.from({ length: n * n }, (_, i) => i);
export const isSlideSolved = (tiles) => tiles.every((t, i) => t === i);

// kleiner, deterministischer Zufall (gleicher Start auf allen Team-Geräten)
const seeded = (seedStr) => {
  let h = 2166136261;
  for (const ch of String(seedStr)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
};

export const slideNeighbors = (n, pos) => {
  const r = Math.floor(pos / n), c = pos % n, out = [];
  if (r > 0) out.push(pos - n);
  if (r < n - 1) out.push(pos + n);
  if (c > 0) out.push(pos - 1);
  if (c < n - 1) out.push(pos + 1);
  return out;
};

// Mischen durch echte Züge → immer lösbar
export const shuffleSlide = (n, seed, moves = n === 3 ? 80 : 160) => {
  const rnd = seeded(seed);
  const tiles = slideSolved(n);
  let blank = n * n - 1, prev = -1;
  for (let i = 0; i < moves; i++) {
    const opts = slideNeighbors(n, blank).filter(p => p !== prev);
    const next = opts[Math.floor(rnd() * opts.length)];
    [tiles[blank], tiles[next]] = [tiles[next], tiles[blank]];
    prev = blank; blank = next;
  }
  if (isSlideSolved(tiles)) { // sehr unwahrscheinlich – dann einen Zug machen
    const next = slideNeighbors(n, blank)[0];
    [tiles[blank], tiles[next]] = [tiles[next], tiles[blank]];
  }
  return tiles;
};

// Teil an Position pos verschieben (auch mehrere in einer Reihe/Spalte, wie beim echten Puzzle)
export const slideMove = (tiles, n, pos) => {
  const blank = tiles.indexOf(n * n - 1);
  const br = Math.floor(blank / n), bc = blank % n, r = Math.floor(pos / n), c = pos % n;
  if (pos === blank || (br !== r && bc !== c)) return null;
  const next = [...tiles];
  const step = br === r ? (c > bc ? 1 : -1) : (r > br ? n : -n);
  let b = blank;
  while (b !== pos) { next[b] = next[b + step]; b += step; }
  next[pos] = n * n - 1;
  return next;
};

// ---------- Kapitänsrechnung ----------
// grid = { n, cells: [Zahlen 1–9], given: [bool], distinct: bool (nur 3×3: jede Zahl 1–9 genau einmal) }
export const makeGrid = (n = 3, seed = Math.random(), distinct = n === 3) => {
  const rnd = seeded(seed);
  const cells = distinct && n === 3
    ? [1, 2, 3, 4, 5, 6, 7, 8, 9].map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1])
    : Array.from({ length: n * n }, () => 1 + Math.floor(rnd() * 9));
  const given = cells.map(() => false);
  const reveal = n === 3 ? 3 : 6;
  const order = cells.map((_, i) => i).sort(() => rnd() - 0.5);
  order.slice(0, reveal).forEach(i => { given[i] = true; });
  return { n, cells, given, distinct: distinct && n === 3 };
};

export const gridSums = (grid) => {
  const { n, cells } = grid;
  const rows = Array.from({ length: n }, (_, r) => cells.slice(r * n, r * n + n).reduce((a, b) => a + (Number(b) || 0), 0));
  const cols = Array.from({ length: n }, (_, c) => Array.from({ length: n }, (_, r) => Number(cells[r * n + c]) || 0).reduce((a, b) => a + b, 0));
  return { rows, cols };
};

export const isGridValid = (grid) => !!grid && grid.n >= 3 && grid.n <= 4 && Array.isArray(grid.cells) && grid.cells.length === grid.n * grid.n
  && grid.cells.every(v => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 9)
  && Array.isArray(grid.given) && grid.given.some(g => !g)
  && (!grid.distinct || (grid.n === 3 && new Set(grid.cells.map(Number)).size === 9));
const isDistinct = (grid) => !!grid.distinct && grid.n === 3;

// Eingabe der Spieler prüfen: vorgegebene Felder fest, alle Summen müssen stimmen
export const checkGridEntry = (grid, entry) => {
  const { n } = grid;
  const target = gridSums(grid);
  const filled = grid.cells.map((v, i) => (grid.given[i] ? Number(v) : Number(entry[i]) || 0));
  const { rows, cols } = gridSums({ n, cells: filled });
  const complete = filled.every(v => v >= 1 && v <= 9);
  const rowState = rows.map((s, r) => {
    const full = filled.slice(r * n, r * n + n).every(v => v > 0);
    return !full ? 'open' : s === target.rows[r] ? 'ok' : 'bad';
  });
  const colState = cols.map((s, c) => {
    const full = Array.from({ length: n }, (_, r) => filled[r * n + c]).every(v => v > 0);
    return !full ? 'open' : s === target.cols[c] ? 'ok' : 'bad';
  });
  const dupes = isDistinct(grid) ? filled.map((v, i) => v > 0 && filled.indexOf(v) !== i || (v > 0 && filled.lastIndexOf(v) !== i)) : filled.map(() => false);
  const noDupes = !dupes.some(Boolean);
  return { complete, solved: complete && noDupes && rowState.every(x => x === 'ok') && colState.every(x => x === 'ok'), rowState, colState, rows, cols, dupes };
};

// Anzahl Lösungen (bis max) – hilft beim Erstellen, ob das Gitter eindeutig ist
export const countGridSolutions = (grid, max = 2) => {
  const distinct = isDistinct(grid);
  let steps = 0;
  const { n } = grid;
  const { rows, cols } = gridSums(grid);
  const vals = grid.cells.map((v, i) => (grid.given[i] ? Number(v) : 0));
  const open = vals.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
  let count = 0;
  const rowSum = (r) => { let s = 0, empty = 0; for (let c = 0; c < n; c++) { const v = vals[r * n + c]; if (v) s += v; else empty++; } return { s, empty }; };
  const colSum = (c) => { let s = 0, empty = 0; for (let r = 0; r < n; r++) { const v = vals[r * n + c]; if (v) s += v; else empty++; } return { s, empty }; };
  const feasible = ({ s, empty }, target) => s + empty * 1 <= target && s + empty * 9 >= target;
  const go = (k) => {
    if (count >= max) return;
    if (k === open.length) { count++; return; }
    const i = open[k], r = Math.floor(i / n), c = i % n;
    for (let v = 1; v <= 9; v++) {
      if (++steps > 3000000) { count = max; return; }
      if (distinct && vals.includes(v)) continue;
      vals[i] = v;
      if (feasible(rowSum(r), rows[r]) && feasible(colSum(c), cols[c])) go(k + 1);
      if (count >= max) break;
    }
    vals[i] = 0;
  };
  go(0);
  return count;
};

// Ist ein Rätsel spielbar?
export const isRiddlePlayable = (r) => {
  const kind = getRiddleKind(r);
  if (kind === 'slide') return !!r.imgUrl;
  if (kind === 'grid') return isGridValid(r.grid);
  return !!(r.answers || '').trim();
};
