// Second wheel, with prizes: each one has its own chance (%), worked out in chances.js. It has
// its own list, logs and spin, and shares the look and spin options with the main wheel. app.js
// holds both wheels (mainWheel, manualWheel) and calls initManualWheel() once the saved state
// has been applied.
const MANUAL_WHEEL_KEY = 'htz_manual_wheel';

// --- List ---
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

    const share = shareField(name, units.size < 2);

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
    s.pins = readPins(data.pins);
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
  $('mwEvenBtn').addEventListener('click', run(evenShares));
  $('mwShuffleBtn').addEventListener('click', run(() => { if (!state.animating) shuffleParticipants(); }));
  $('mwRestartBtn').addEventListener('click', run(restart));
  $('mwEmptyBtn').addEventListener('click', run(empty));

  const toggleMenu = (open) => {
    $('mwMenu').hidden = !open;
    $('mwMenuBtn').setAttribute('aria-expanded', String(open));
  };
  $('mwMenuBtn').addEventListener('click', () => toggleMenu($('mwMenu').hidden));
  document.addEventListener('click', (e) => { if (!$('mwMenuBtn').contains(e.target)) toggleMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMenu(false); });

  load();
  show(manualWheel.visible);
}
