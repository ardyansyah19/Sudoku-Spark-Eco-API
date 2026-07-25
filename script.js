'use strict';

/* =========================================================
   SUDOKU CORE: generator + solver
   ========================================================= */

function emptyGrid(){
  return Array.from({length:9}, () => Array(9).fill(0));
}

function shuffle(arr){
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function isValid(grid, r, c, n){
  for (let i = 0; i < 9; i++){
    if (grid[r][i] === n) return false;
    if (grid[i][c] === n) return false;
  }
  const br = Math.floor(r / 3) * 3;
  const bc = Math.floor(c / 3) * 3;
  for (let i = 0; i < 3; i++){
    for (let j = 0; j < 3; j++){
      if (grid[br + i][bc + j] === n) return false;
    }
  }
  return true;
}

function findEmpty(grid){
  for (let r = 0; r < 9; r++){
    for (let c = 0; c < 9; c++){
      if (grid[r][c] === 0) return [r, c];
    }
  }
  return null;
}

function fillGrid(grid){
  const pos = findEmpty(grid);
  if (!pos) return true;
  const [r, c] = pos;
  for (const n of shuffle([1,2,3,4,5,6,7,8,9])){
    if (isValid(grid, r, c, n)){
      grid[r][c] = n;
      if (fillGrid(grid)) return true;
      grid[r][c] = 0;
    }
  }
  return false;
}

function generateSolved(){
  const grid = emptyGrid();
  fillGrid(grid);
  return grid;
}

// Counts solutions up to a cap (used to verify puzzle has a unique solution).
function countSolutions(grid, cap = 2){
  let count = 0;
  function backtrack(g){
    if (count >= cap) return;
    const pos = findEmpty(g);
    if (!pos){ count++; return; }
    const [r, c] = pos;
    for (let n = 1; n <= 9; n++){
      if (count >= cap) return;
      if (isValid(g, r, c, n)){
        g[r][c] = n;
        backtrack(g);
        g[r][c] = 0;
      }
    }
  }
  backtrack(grid.map(row => row.slice()));
  return count;
}

const DIFFICULTY = {
  easy:   { removeTarget: 40, hints: 5, mistakes: 4, bonus: 100, parSeconds: 300 },
  medium: { removeTarget: 49, hints: 3, mistakes: 3, bonus: 250, parSeconds: 480 },
  hard:   { removeTarget: 55, hints: 2, mistakes: 3, bonus: 500, parSeconds: 720 },
};

function generatePuzzle(difficulty){
  const solved = generateSolved();
  const puzzle = solved.map(row => row.slice());
  const target = DIFFICULTY[difficulty].removeTarget;
  const positions = shuffle(
    Array.from({length:81}, (_, i) => [Math.floor(i/9), i%9])
  );
  let removed = 0;
  for (const [r, c] of positions){
    if (removed >= target) break;
    const backup = puzzle[r][c];
    puzzle[r][c] = 0;
    if (countSolutions(puzzle) === 1){
      removed++;
    } else {
      puzzle[r][c] = backup;
    }
  }
  return { puzzle, solved };
}

/* =========================================================
   GAME STATE
   ========================================================= */

const state = {
  difficulty: 'medium',
  puzzle: null,
  solution: null,
  given: null,       // boolean 9x9
  board: null,       // current values 9x9
  notes: null,       // Set per cell
  selected: null,    // {r,c}
  pencilMode: false,
  score: 0,
  streak: 0,
  mistakes: 0,
  hintsUsed: 0,
  hintsMax: 3,
  seconds: 0,
  timerId: null,
  paused: false,
  over: false,
  won: false,
  history: [],       // undo stack
  soundOn: true,
};

/* =========================================================
   DOM REFS
   ========================================================= */

const boardEl = document.getElementById('board');
const overlayEl = document.getElementById('board-overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySub = document.getElementById('overlay-sub');
const overlayResumeBtn = document.getElementById('overlay-resume');

const timerEl = document.getElementById('timer');
const scoreEl = document.getElementById('score');
const streakEl = document.getElementById('streak');
const streakStatEl = document.getElementById('streak-stat');
const mistakesEl = document.getElementById('mistakes');
const maxMistakesEl = document.getElementById('max-mistakes');
const bestScoreEl = document.getElementById('best-score');

const soundToggleBtn = document.getElementById('sound-toggle');
const levelTabs = document.querySelectorAll('.level-tab');

const numpadEl = document.getElementById('numpad');
const btnUndo = document.getElementById('btn-undo');
const btnErase = document.getElementById('btn-erase');
const btnPencil = document.getElementById('btn-pencil');
const btnHint = document.getElementById('btn-hint');
const hintCountEl = document.getElementById('hint-count');
const btnPause = document.getElementById('btn-pause');
const btnNewGame = document.getElementById('btn-new-game');

const winModal = document.getElementById('win-modal');
const winTime = document.getElementById('win-time');
const winScore = document.getElementById('win-score');
const winBonus = document.getElementById('win-bonus');
const winNote = document.getElementById('win-note');
const winClose = document.getElementById('win-close');
const winNext = document.getElementById('win-next');

const overModal = document.getElementById('over-modal');
const overClose = document.getElementById('over-close');
const overRetry = document.getElementById('over-retry');

const genToast = document.getElementById('gen-toast');

/* =========================================================
   SOUND (tiny WebAudio beeps — no external files)
   ========================================================= */

let audioCtx = null;
function beep(freq, duration = 0.09, type = 'sine', gain = 0.05){
  if (!state.soundOn) return;
  try{
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.value = gain;
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start();
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
    osc.stop(audioCtx.currentTime + duration);
  }catch(e){ /* audio unavailable, ignore */ }
}
const sfx = {
  place: () => beep(520, 0.08, 'triangle', 0.05),
  error: () => beep(140, 0.18, 'sawtooth', 0.06),
  hint:  () => beep(700, 0.12, 'sine', 0.05),
  win:   () => { beep(523,0.12); setTimeout(()=>beep(659,0.12),100); setTimeout(()=>beep(784,0.2),200); },
  streak:() => beep(880, 0.1, 'triangle', 0.04),
};

/* =========================================================
   LOCAL STORAGE
   ========================================================= */

const LS_KEY = 'sudoku-seru-progress-v1';

function loadProgress(){
  try{
    return JSON.parse(localStorage.getItem(LS_KEY)) || {};
  }catch(e){ return {}; }
}
function saveProgress(data){
  try{ localStorage.setItem(LS_KEY, JSON.stringify(data)); }catch(e){}
}
function getBest(difficulty){
  const p = loadProgress();
  return (p[difficulty] && p[difficulty].bestScore) || 0;
}
function updateBest(difficulty, score, seconds){
  const p = loadProgress();
  const cur = p[difficulty] || { bestScore: 0, bestTime: null, wins: 0 };
  cur.wins = (cur.wins || 0) + 1;
  if (score > cur.bestScore) cur.bestScore = score;
  if (cur.bestTime === null || seconds < cur.bestTime) cur.bestTime = seconds;
  p[difficulty] = cur;
  saveProgress(p);
}

/* =========================================================
   BOARD RENDERING
   ========================================================= */

function buildBoardDOM(){
  boardEl.innerHTML = '';
  for (let r = 0; r < 9; r++){
    for (let c = 0; c < 9; c++){
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.r = r;
      cell.dataset.c = c;
      cell.tabIndex = 0;
      if (r === 2 || r === 5) cell.classList.add('row-thick-bottom');
      if (r === 3 || r === 6) cell.classList.add('row-thick-top');

      const notes = document.createElement('div');
      notes.className = 'notes';
      for (let n = 1; n <= 9; n++){
        const span = document.createElement('span');
        span.dataset.n = n;
        notes.appendChild(span);
      }
      cell.appendChild(notes);

      cell.addEventListener('click', () => selectCell(r, c));
      boardEl.appendChild(cell);
    }
  }
}

function cellEl(r, c){
  return boardEl.children[r * 9 + c];
}

function renderBoard(){
  for (let r = 0; r < 9; r++){
    for (let c = 0; c < 9; c++){
      const el = cellEl(r, c);
      const val = state.board[r][c];
      const isGiven = state.given[r][c];

      // clear text nodes but keep .notes div
      Array.from(el.childNodes).forEach(n => {
        if (!n.classList || !n.classList.contains('notes')) el.removeChild(n);
      });
      el.classList.remove('given','user-filled','error');

      const notesDiv = el.querySelector('.notes');

      if (val !== 0){
        notesDiv.style.display = 'none';
        const span = document.createElement('span');
        span.textContent = val;
        span.style.position = 'relative';
        span.style.zIndex = '1';
        el.appendChild(span);
        el.classList.add(isGiven ? 'given' : 'user-filled');
      } else {
        notesDiv.style.display = 'grid';
        const noteSet = state.notes[r][c];
        notesDiv.querySelectorAll('span').forEach(s => {
          const n = Number(s.dataset.n);
          s.textContent = noteSet.has(n) ? n : '';
          s.classList.toggle('on', noteSet.has(n));
        });
      }
    }
  }
  refreshHighlights();
  refreshNumpadState();
}

function refreshHighlights(){
  for (let r = 0; r < 9; r++){
    for (let c = 0; c < 9; c++){
      cellEl(r,c).classList.remove('selected','peer','same-value');
    }
  }
  if (!state.selected) return;
  const { r: sr, c: sc } = state.selected;
  const val = state.board[sr][sc];

  for (let r = 0; r < 9; r++){
    for (let c = 0; c < 9; c++){
      const sameRow = r === sr;
      const sameCol = c === sc;
      const sameBox = Math.floor(r/3) === Math.floor(sr/3) && Math.floor(c/3) === Math.floor(sc/3);
      if (sameRow || sameCol || sameBox) cellEl(r,c).classList.add('peer');
      if (val !== 0 && state.board[r][c] === val) cellEl(r,c).classList.add('same-value');
    }
  }
  cellEl(sr, sc).classList.remove('peer');
  cellEl(sr, sc).classList.add('selected');
}

function refreshNumpadState(){
  const counts = Array(10).fill(0);
  for (let r=0;r<9;r++) for (let c=0;c<9;c++){
    if (state.board[r][c] !== 0) counts[state.board[r][c]]++;
  }
  numpadEl.querySelectorAll('.num-tile').forEach(btn => {
    const n = Number(btn.dataset.num);
    btn.classList.toggle('complete', counts[n] >= 9);
  });
}

/* =========================================================
   SELECTION & INPUT
   ========================================================= */

function selectCell(r, c){
  if (state.over || state.won || state.paused) return;
  state.selected = { r, c };
  refreshHighlights();
}

function pushHistory(entry){
  state.history.push(entry);
  btnUndo.disabled = false;
}

function placeNumber(n){
  if (!state.selected || state.over || state.won || state.paused) return;
  const { r, c } = state.selected;
  if (state.given[r][c]) return;

  if (state.pencilMode){
    const set = state.notes[r][c];
    const wasOn = set.has(n);
    pushHistory({ type:'note', r, c, n, wasOn });
    if (wasOn) set.delete(n); else set.add(n);
    renderBoard();
    return;
  }

  if (state.board[r][c] === n) return; // no-op

  const prevVal = state.board[r][c];
  const prevNotes = new Set(state.notes[r][c]);
  const correct = state.solution[r][c] === n;

  state.board[r][c] = n;
  state.notes[r][c] = new Set();

  pushHistory({ type:'value', r, c, prevVal, prevNotes, newVal: n });

  if (correct){
    onCorrectEntry();
  } else {
    onWrongEntry(r, c);
  }

  renderBoard();
  checkWin();
}

function onCorrectEntry(){
  state.streak++;
  const multiplier = 1 + Math.min(2, Math.floor(state.streak / 5) * 0.5);
  const gained = Math.round(10 * multiplier);
  state.score += gained;
  sfx.place();
  if (state.streak > 0 && state.streak % 5 === 0){
    sfx.streak();
    flashToast(`🔥 Runtutan ${state.streak}! Bonus poin naik`);
  }
  updateStatsUI();
}

function onWrongEntry(r, c){
  state.streak = 0;
  state.score = Math.max(0, state.score - 5);
  state.mistakes++;
  sfx.error();
  cellEl(r,c).classList.add('error');
  setTimeout(() => cellEl(r,c) && cellEl(r,c).classList.remove('error'), 320);
  updateStatsUI();

  const maxM = DIFFICULTY[state.difficulty].mistakes;
  if (state.mistakes >= maxM){
    endGameOver();
  }
}

function eraseSelected(){
  if (!state.selected || state.over || state.won || state.paused) return;
  const { r, c } = state.selected;
  if (state.given[r][c]) return;
  if (state.board[r][c] === 0 && state.notes[r][c].size === 0) return;

  pushHistory({
    type:'erase', r, c,
    prevVal: state.board[r][c],
    prevNotes: new Set(state.notes[r][c]),
  });
  state.board[r][c] = 0;
  state.notes[r][c] = new Set();
  renderBoard();
}

function undo(){
  const entry = state.history.pop();
  if (!entry) return;
  if (entry.type === 'value'){
    state.board[entry.r][entry.c] = entry.prevVal;
    state.notes[entry.r][entry.c] = entry.prevNotes;
  } else if (entry.type === 'erase'){
    state.board[entry.r][entry.c] = entry.prevVal;
    state.notes[entry.r][entry.c] = entry.prevNotes;
  } else if (entry.type === 'note'){
    const set = state.notes[entry.r][entry.c];
    if (entry.wasOn) set.add(entry.n); else set.delete(entry.n);
  } else if (entry.type === 'hint'){
    state.board[entry.r][entry.c] = 0;
    state.hintsUsed--;
    updateHintUI();
  }
  btnUndo.disabled = state.history.length === 0;
  renderBoard();
}

function useHint(){
  if (state.over || state.won || state.paused) return;
  const maxHints = DIFFICULTY[state.difficulty].hints;
  if (state.hintsUsed >= maxHints) return;

  let target = state.selected;
  if (!target || state.board[target.r][target.c] !== 0 === false){
    // find an empty cell if nothing sensible selected
  }
  if (!target || state.board[target.r][target.c] !== 0){
    outer:
    for (let r = 0; r < 9; r++){
      for (let c = 0; c < 9; c++){
        if (state.board[r][c] === 0){ target = { r, c }; break outer; }
      }
    }
  }
  if (!target) return;
  const { r, c } = target;
  if (state.board[r][c] !== 0) return;

  state.board[r][c] = state.solution[r][c];
  state.notes[r][c] = new Set();
  state.hintsUsed++;
  state.score = Math.max(0, state.score - 15);
  state.streak = 0;
  pushHistory({ type:'hint', r, c });
  sfx.hint();
  cellEl(r,c).classList.add('hinted');
  updateHintUI();
  updateStatsUI();
  renderBoard();
  checkWin();
}

function updateHintUI(){
  const maxHints = DIFFICULTY[state.difficulty].hints;
  const left = Math.max(0, maxHints - state.hintsUsed);
  hintCountEl.textContent = left;
  btnHint.disabled = left <= 0;
}

/* =========================================================
   WIN / GAME OVER
   ========================================================= */

function checkWin(){
  for (let r = 0; r < 9; r++){
    for (let c = 0; c < 9; c++){
      if (state.board[r][c] !== state.solution[r][c]) return;
    }
  }
  endWin();
}

function endWin(){
  state.won = true;
  stopTimer();
  sfx.win();

  const cfg = DIFFICULTY[state.difficulty];
  const timeBonus = Math.max(0, cfg.parSeconds - state.seconds);
  const bonus = cfg.bonus + timeBonus;
  state.score += bonus;

  updateBest(state.difficulty, state.score, state.seconds);
  bestScoreEl.textContent = getBest(state.difficulty);

  winTime.textContent = formatTime(state.seconds);
  winScore.textContent = state.score;
  winBonus.textContent = `+${bonus}`;
  winNote.textContent = state.hintsUsed > 0
    ? `Selesai dengan ${state.hintsUsed} bantuan. Coba tanpa bantuan lain kali!`
    : `Selesai tanpa bantuan sama sekali. Mantap!`;

  updateStatsUI();
  openModal(winModal);
  launchConfetti();
}

function endGameOver(){
  state.over = true;
  stopTimer();
  openModal(overModal);
}

/* =========================================================
   TIMER
   ========================================================= */

function formatTime(s){
  const m = Math.floor(s / 60).toString().padStart(2,'0');
  const sec = Math.floor(s % 60).toString().padStart(2,'0');
  return `${m}:${sec}`;
}

function startTimer(){
  stopTimer();
  state.timerId = setInterval(() => {
    if (state.paused || state.over || state.won) return;
    state.seconds++;
    timerEl.textContent = formatTime(state.seconds);
  }, 1000);
}
function stopTimer(){
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
}

/* =========================================================
   PAUSE / RESUME
   ========================================================= */

function togglePause(){
  if (state.over || state.won) return;
  state.paused = !state.paused;
  if (state.paused){
    overlayTitle.textContent = 'Jeda';
    overlaySub.textContent = 'Klik lanjutkan untuk main lagi';
    overlayEl.classList.add('show');
  } else {
    overlayEl.classList.remove('show');
  }
}

/* =========================================================
   STATS UI
   ========================================================= */

function updateStatsUI(){
  scoreEl.textContent = state.score;
  streakEl.textContent = state.streak;
  streakStatEl.classList.toggle('active', state.streak >= 3);
  mistakesEl.textContent = state.mistakes;
  maxMistakesEl.textContent = DIFFICULTY[state.difficulty].mistakes;
}

let toastTimeout = null;
function flashToast(msg){
  genToast.textContent = msg;
  genToast.classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => genToast.classList.remove('show'), 1600);
}

/* =========================================================
   MODALS
   ========================================================= */

function openModal(el){ el.classList.add('show'); }
function closeModal(el){ el.classList.remove('show'); }

/* =========================================================
   NEW GAME
   ========================================================= */

function newGame(difficulty){
  state.difficulty = difficulty;
  closeModal(winModal);
  closeModal(overModal);
  overlayEl.classList.remove('show');

  flashToast('Menyusun papan sudoku…');

  // slight delay so the toast can paint before the (synchronous) generation work
  setTimeout(() => {
    const { puzzle, solved } = generatePuzzle(difficulty);
    state.puzzle = puzzle;
    state.solution = solved;
    state.board = puzzle.map(row => row.slice());
    state.given = puzzle.map(row => row.map(v => v !== 0));
    state.notes = Array.from({length:9}, () => Array.from({length:9}, () => new Set()));
    state.selected = null;
    state.score = 0;
    state.streak = 0;
    state.mistakes = 0;
    state.hintsUsed = 0;
    state.seconds = 0;
    state.history = [];
    state.paused = false;
    state.over = false;
    state.won = false;

    btnUndo.disabled = true;
    timerEl.textContent = '00:00';
    updateStatsUI();
    updateHintUI();
    bestScoreEl.textContent = getBest(difficulty);

    buildBoardDOM();
    renderBoard();
    startTimer();

    setTimeout(() => genToast.classList.remove('show'), 250);
  }, 30);
}

/* =========================================================
   CONFETTI (lightweight canvas burst)
   ========================================================= */

function launchConfetti(){
  const canvas = document.getElementById('confetti-canvas');
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  canvas.width = rect.width;
  canvas.height = rect.height;
  const ctx = canvas.getContext('2d');
  const colors = ['#ff6b4a','#2ec4b6','#ffb627','#f4f1ea'];

  const particles = Array.from({length: 70}, () => ({
    x: canvas.width / 2,
    y: 30,
    vx: (Math.random() - 0.5) * 8,
    vy: Math.random() * -6 - 2,
    size: Math.random() * 5 + 3,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    gravity: 0.22,
  }));

  let frame = 0;
  function tick(){
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles.forEach(p => {
      p.vy += p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size/2, -p.size/2, p.size, p.size);
      ctx.restore();
    });
    if (frame < 110){
      requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  tick();
}

/* =========================================================
   EVENT WIRING
   ========================================================= */

numpadEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.num-tile');
  if (!btn) return;
  placeNumber(Number(btn.dataset.num));
});

btnUndo.addEventListener('click', undo);
btnErase.addEventListener('click', eraseSelected);
btnHint.addEventListener('click', useHint);
btnPause.addEventListener('click', togglePause);
overlayResumeBtn.addEventListener('click', togglePause);

btnPencil.addEventListener('click', () => {
  state.pencilMode = !state.pencilMode;
  btnPencil.classList.toggle('on', state.pencilMode);
});

btnNewGame.addEventListener('click', () => newGame(state.difficulty));

levelTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    levelTabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    newGame(tab.dataset.level);
  });
});

soundToggleBtn.addEventListener('click', () => {
  state.soundOn = !state.soundOn;
  soundToggleBtn.textContent = state.soundOn ? '🔊' : '🔇';
});

winClose.addEventListener('click', () => closeModal(winModal));
winNext.addEventListener('click', () => newGame(state.difficulty));
overClose.addEventListener('click', () => closeModal(overModal));
overRetry.addEventListener('click', () => newGame(state.difficulty));

document.addEventListener('keydown', (e) => {
  if (winModal.classList.contains('show') || overModal.classList.contains('show')) return;

  if (/^[1-9]$/.test(e.key)){
    placeNumber(Number(e.key));
    return;
  }
  if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0'){
    eraseSelected();
    return;
  }
  if (e.key.toLowerCase() === 'p'){
    btnPencil.click();
    return;
  }
  if (!state.selected) return;
  let { r, c } = state.selected;
  if (e.key === 'ArrowUp') r = Math.max(0, r - 1);
  else if (e.key === 'ArrowDown') r = Math.min(8, r + 1);
  else if (e.key === 'ArrowLeft') c = Math.max(0, c - 1);
  else if (e.key === 'ArrowRight') c = Math.min(8, c + 1);
  else return;
  e.preventDefault();
  selectCell(r, c);
});

/* =========================================================
   INIT
   ========================================================= */

newGame('medium');
