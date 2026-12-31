// Second wheel, with prizes: each one has its own chance (%). It has its own list, logs and
// spin, and shares the look and spin options with the main wheel. app.js holds both wheels
// (mainWheel, manualWheel) and calls initManualWheel() once the saved state has been applied.
const MANUAL_WHEEL_KEY = 'htz_manual_wheel';

// --- Chances ---
// state.pins holds only the percentages set by hand; the rest is worked out here, so the
// total is always 100 and a prize that comes back finds everything as it was.
function prizeShares() {
  const names = [...new Set(state.participants)];
  const auto = names.filter((n) => !state.pins.has(n));
  const sum = names.reduce((total, n) => total + (state.pins.get(n) || 0), 0);
  let autoShare = 0;
  let scale = 1;
  if (auto.length) {
    // With no room left for the calculated ones, each gets an even part and the others shrink
    const fits = sum < 100 - 1e-6;
    autoShare = fits ? (100 - sum) / auto.length : 100 / names.length;
    if (!fits) scale = (100 - autoShare * auto.length) / sum;
  } else if (sum > 0) {
    scale = 100 / sum;
  }
  const even = !auto.length && !sum;
  return new Map(names.map((n) => [n, even ? 100 / names.length : (state.pins.has(n) ? state.pins.get(n) * scale : autoShare)]));
}

// Part of the circle (0..1) of each entry of state.participants. The units of a prize share its chance.
function slotShares() {
  const shares = prizeShares();
  const units = new Map();
  state.participants.forEach((n) => units.set(n, (units.get(n) || 0) + 1));
  return state.participants.map((n) => shares.get(n) / units.get(n) / 100);
}

// Sets one percentage and makes the others fit in what is left
function setPrizeShare(name, value) {
  const shares = prizeShares();
  const others = [...shares.keys()].filter((n) => n !== name);
  if (!others.length) return; // a single prize always has 100 %
  const share = Math.round(Math.min(100, Math.max(0, value)) * 100) / 100;
  const rest = 100 - share;
  const pins = new Map(state.pins);
  const pinned = others.filter((n) => pins.has(n));
  pinned.forEach((n) => pins.set(n, shares.get(n))); // from what is on screen
  const pinnedSum = pinned.reduce((total, n) => total + pins.get(n), 0);
  if (rest === 0) {
    others.forEach((n) => pins.set(n, 0));
  } else if (pinned.length === others.length || pinnedSum >= rest) {
    const total = others.reduce((sum, n) => sum + shares.get(n), 0);
    if (total > 1e-6) pinned.forEach((n) => pins.set(n, (pins.get(n) * rest) / total));
    else others.forEach((n) => pins.delete(n));
  }
  pins.set(name, share);
  state.pins = pins;
}

// Percentage typed together with a new prize. While the list is being filled in, what was typed
// for the others is kept, even if it does not reach 100 yet
function addShare(name, value) {
  const others = [...new Set(state.participants)].filter((n) => n !== name);
  const typed = others.reduce((total, n) => total + (state.pins.get(n) || 0), 0);
  const allTyped = others.every((n) => state.pins.has(n));
  if (allTyped && value >= 0 && typed + value <= 100) state.pins.set(name, value);
  else setPrizeShare(name, value);
}

// Two decimals that still add up to 100 (33.34 + 33.33 + 33.33)
function displayShares() {
  const rows = [...prizeShares()].map(([name, share]) => {
    const cents = Math.floor(share * 100 + 1e-6);
    return { name, cents, left: share * 100 - cents };
  });
  let missing = Math.round(10000 - rows.reduce((total, r) => total + r.cents, 0));
  if (rows.length) [...rows].sort((a, b) => b.left - a.left).forEach((r) => { if (missing > 0) { r.cents += 1; missing -= 1; } });
  return new Map(rows.map((r) => [r.name, String(r.cents / 100)]));
}

// --- List ---
let shareEdit = null; // { name, pins } while a percentage is being typed: pins from before

function paintShares() {
  const shown = displayShares();
  const names = [...shown.keys()];
  const sum = Math.round(names.reduce((total, n) => total + (state.pins.get(n) || 0), 0) * 100) / 100;
  const adjusted = names.length > 1 && names.every((n) => state.pins.has(n)) && sum !== 100;
  document.getElementById('mwShareNote').textContent = adjusted ? t('prizeShareNote', { n: sum }) : '';
  els.participantList.querySelectorAll('.prize-share').forEach((input) => {
    const { name } = input.dataset;
    const pinned = state.pins.has(name);
    input.classList.toggle('pinned', pinned);
    input.title = t(pinned ? 'prizeSharePinned' : 'prizeShareAuto');
    if (!shareEdit || shareEdit.name !== name) input.value = shown.get(name);
  });
}

function renderPrizes() {
  const list = els.participantList;
  const units = new Map();
  state.participants.forEach((n) => units.set(n, (units.get(n) || 0) + 1));
  els.participantCount.textContent = t('prizesCount', { n: state.participants.length });

  // Same prizes: keep the rows, so that a field being typed in is not lost
  const rows = JSON.stringify([...state.recentOrder].reverse().map((n) => [n, units.get(n)]));
  if (list.dataset.rows === rows) { paintShares(); return; }
  list.dataset.rows = rows;
  shareEdit = null;

  const el = (tag, className, text = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const button = (className, text, title, fn) => {
    const b = el('button', className, text);
    b.type = 'button';
    b.title = title;
    b.addEventListener('click', bindWheel(fn));
    return b;
  };
  list.replaceChildren(...[...state.recentOrder].reverse().map((name) => {
    const li = el('li', '');
    const wrap = el('span', 'name-wrap');
    const label = el('span', 'full-name', name);
    label.title = name;
    wrap.append(label);
    if (units.get(name) > 1) wrap.append(el('span', 'count-badge', `×${units.get(name)}`));

    const share = el('label', 'share');
    const input = el('input', 'prize-share');
    Object.assign(input, { type: 'number', min: 0, max: 100, step: 'any', disabled: units.size < 2 });
    input.dataset.name = name;
    input.setAttribute('aria-label', t('prizeShareLabel', { name }));
    input.addEventListener('focus', bindWheel(() => { shareEdit = { name, pins: state.pins }; input.select(); }));
    // Every keystroke starts from the values before the edit: typing 5 on the way to 50 leaves no trace
    input.addEventListener('input', bindWheel(() => {
      if (!shareEdit || input.validity.badInput) return;
      state.pins = new Map(shareEdit.pins);
      if (input.value === '') state.pins.delete(name);
      else setPrizeShare(name, Number(input.value));
      paintShares();
      drawWheel();
      saveState();
    }));
    input.addEventListener('blur', bindWheel(() => { shareEdit = null; paintShares(); }));
    input.addEventListener('keydown', bindWheel((e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key !== 'Escape' || !shareEdit) return;
      e.stopPropagation();
      state.pins = shareEdit.pins;
      input.blur();
      drawWheel();
      saveState();
    }));
    share.append(input, '%');

    const actions = el('span', 'actions');
    actions.append(
      button('dup-btn', '+', t('prizeUnitTitle'), () => duplicateParticipantByName(name)),
      button('remove-btn', '×', t('removeTitle'), () => {
        if (units.get(name) === 1 && !state.eliminatedLog.includes(name)) state.pins.delete(name);
        removeParticipantByName(name);
      }),
    );
    li.append(wrap, share, actions);
    return li;
  }));
  if (!state.participants.length) list.append(el('li', 'empty-row', t('prizesEmpty')));
  paintShares();
}

// --- Spin ---
// The list cannot change during a spin: that would move the slices under the arrow
function lockPrizes(locked) {
  if (!IS_OVERLAY) els.participantList.closest('.participants').inert = locked;
}

function prizeWon(name, indices) {
  lockPrizes(false);
  els.winnerText.textContent = t('prizeWon', { name });
  els.modeStatus.textContent = '';
  state.winnersLog.push(name);
  if (document.getElementById('mwAutoRemove').checked) {
    state.eliminatedLog.push(name);
    removeIndices(indices);
  }
  renderParticipants();
  renderLogs();
  drawWheel();
  extras.drawFinished([name]);
}

function saveManualWheel() {
  const s = manualWheel.state;
  try {
    localStorage.setItem(MANUAL_WHEEL_KEY, JSON.stringify({
      visible: manualWheel.visible,
      participants: s.participants,
      recentOrder: s.recentOrder,
      pins: [...s.pins],
      autoRemove: document.getElementById('mwAutoRemove').checked,
      eliminatedLog: s.eliminatedLog,
      winnersLog: s.winnersLog,
    }));
  } catch (err) {
    // Storage may be unavailable (private browsing, quota); ignore
  }
}

function initManualWheel() {
  const $ = (id) => document.getElementById(id);
  const run = (fn) => () => onWheel(manualWheel, fn);
  const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string') : []);

  function load() {
    let data = null;
    try {
      data = JSON.parse(localStorage.getItem(MANUAL_WHEEL_KEY));
    } catch (err) {
      // Unreadable or unavailable storage: start empty
    }
    if (!data || typeof data !== 'object') return;
    const s = manualWheel.state;
    s.participants = names(data.participants);
    s.recentOrder = names(data.recentOrder);
    s.pins = new Map((Array.isArray(data.pins) ? data.pins : []).filter((p) => (
      Array.isArray(p) && typeof p[0] === 'string' && Number.isFinite(p[1]) && p[1] >= 0 && p[1] <= 100
    )));
    $('mwAutoRemove').checked = data.autoRemove === true;
    s.eliminatedLog = names(data.eliminatedLog);
    s.winnersLog = names(data.winnersLog);
    manualWheel.visible = data.visible === true;
  }

  function render() {
    renderParticipants();
    renderLogs();
    drawWheel();
  }

  function show(visible) {
    manualWheel.visible = visible;
    $('dualWheelCheckbox').checked = visible;
    document.body.classList.toggle('dual', visible);
    onWheel(manualWheel, render); // also saves
  }

  // Replaces the list, the logs and the percentages, with undo
  function replace(text, next, pins = state.pins) {
    if (state.animating) return;
    const { participants, recentOrder, eliminatedLog, winnersLog } = state;
    const before = { participants, recentOrder, eliminatedLog, winnersLog, pins: state.pins };
    const texts = [els.winnerText.textContent, els.modeStatus.textContent];
    resetParticipants();
    Object.assign(state, { participants: next, pins });
    render();
    draws.offerUndo(text, bindWheel(() => {
      if (state.animating) return false;
      Object.assign(state, before);
      [els.winnerText.textContent, els.modeStatus.textContent] = texts;
      render();
      return true;
    }));
  }

  function restart() {
    if (!state.eliminatedLog.length && !state.winnersLog.length) return;
    replace(t('manualRestarted'), [...state.participants, ...state.eliminatedLog]);
  }

  function empty() {
    if (state.participants.length + state.eliminatedLog.length + state.winnersLog.length === 0) return;
    replace(t('manualEmptied'), [], new Map());
  }

  function even() {
    if (state.animating || !state.pins.size) return;
    const before = state.pins;
    state.pins = new Map();
    render();
    draws.offerUndo(t('prizeEvened'), bindWheel(() => {
      if (state.animating) return false;
      state.pins = before;
      render();
      return true;
    }));
  }

  function add() {
    const name = $('mwNameInput').value.trim();
    if (!name || state.animating) return;
    const share = $('mwShareInput').value;
    state.participants.push(name); // a repeated name is one more unit of that prize
    if (share !== '') addShare(name, Number(share));
    render();
    $('mwNameInput').value = '';
    $('mwShareInput').value = '';
    $('mwNameInput').focus();
  }

  $('dualWheelCheckbox').addEventListener('change', () => show($('dualWheelCheckbox').checked));
  $('mwBox').addEventListener('click', run(spin));
  $('mwAddBtn').addEventListener('click', run(add));
  [$('mwNameInput'), $('mwShareInput')].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('mwAddBtn').click(); }));
  $('mwAutoRemove').addEventListener('change', saveManualWheel);
  $('mwEvenBtn').addEventListener('click', run(even));
  $('mwShuffleBtn').addEventListener('click', run(() => { if (!state.animating) shuffleParticipants(); }));
  $('mwRestartBtn').addEventListener('click', run(restart));
  $('mwEmptyBtn').addEventListener('click', run(empty));

  load();
  show(manualWheel.visible);
}
