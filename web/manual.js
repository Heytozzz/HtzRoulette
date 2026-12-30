// Second wheel, only for names added by hand. It has its own list, logs and spin, and
// shares the options with the main wheel. app.js holds both wheels (mainWheel, manualWheel)
// and calls initManualWheel() once the saved state has been applied.
const MANUAL_WHEEL_KEY = 'htz_manual_wheel';

function saveManualWheel() {
  const s = manualWheel.state;
  try {
    localStorage.setItem(MANUAL_WHEEL_KEY, JSON.stringify({
      visible: manualWheel.visible,
      participants: s.participants,
      recentOrder: s.recentOrder,
      subNames: [...s.subNames],
      eliminatedLog: s.eliminatedLog,
      winnersLog: s.winnersLog,
      winnersBase: s.winnersBase,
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
    s.subNames = new Set(names(data.subNames));
    s.eliminatedLog = names(data.eliminatedLog);
    s.winnersLog = names(data.winnersLog);
    s.winnersBase = Math.min(Number(data.winnersBase) || 0, s.winnersLog.length);
    manualWheel.visible = data.visible === true;
  }

  function render() {
    renderParticipants();
    renderLogs();
    drawWheel();
  }

  function show(visible) {
    manualWheel.visible = visible;
    if (!visible) bgTimers.clear(manualWheel.state.autoTimer);
    $('dualWheelCheckbox').checked = visible;
    document.body.classList.toggle('dual', visible);
    onWheel(manualWheel, render); // also saves
  }

  // Replaces the list and the logs, with undo
  function replace(text, next) {
    if (state.animating) return;
    const { participants, recentOrder, eliminatedLog, winnersLog, winnersBase, spinning } = state;
    const before = { participants, recentOrder, eliminatedLog, winnersLog, winnersBase, spinning, subNames: new Set(state.subNames) };
    const texts = [els.winnerText.textContent, els.modeStatus.textContent];
    const subNames = new Set(state.subNames);
    resetParticipants();
    Object.assign(state, { participants: next, subNames });
    render();
    draws.offerUndo(text, bindWheel(() => {
      if (state.animating) return false;
      resetParticipants(); // also cancels a pending automatic spin
      Object.assign(state, before);
      [els.winnerText.textContent, els.modeStatus.textContent] = texts;
      render();
      return true;
    }));
  }

  function restart() {
    if (!state.eliminatedLog.length && !state.winnersLog.length) return;
    const all = [...state.participants, ...state.eliminatedLog];
    state.winnersLog.forEach((n) => { if (!all.includes(n)) all.push(n); });
    replace(t('manualRestarted'), all);
  }

  function empty() {
    if (state.participants.length + state.eliminatedLog.length + state.winnersLog.length === 0) return;
    replace(t('manualEmptied'), []);
  }

  function add() {
    const name = $('mwNameInput').value.trim();
    if (!name) return;
    addManualParticipant(name, $('mwSubCheckbox').checked, Number($('mwSubTier').value));
    $('mwNameInput').value = '';
  }

  $('dualWheelCheckbox').addEventListener('change', () => show($('dualWheelCheckbox').checked));
  $('mwBox').addEventListener('click', run(spin));
  $('mwAddBtn').addEventListener('click', run(add));
  $('mwNameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('mwAddBtn').click(); });
  $('mwSubCheckbox').addEventListener('change', () => $('mwSubTier').classList.toggle('hidden', !$('mwSubCheckbox').checked));
  $('mwShuffleBtn').addEventListener('click', run(() => { if (!state.animating) shuffleParticipants(); }));
  $('mwRestartBtn').addEventListener('click', run(restart));
  $('mwEmptyBtn').addEventListener('click', run(empty));

  load();
  show(manualWheel.visible);
}
