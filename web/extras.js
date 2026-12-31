// Results history, winner confirmation, exclusion of past winners, search, import
// choice, volume, presentation mode and keyboard shortcuts.
// Loaded before draws.js and after app.js: uses its globals. app.js calls initExtras().

// --- Volume: every sound goes through one gain node ---
const SOUND_KEY = 'htz_volume';
const volume = { level: 1, muted: false };
let masterGain = null;
function audioOut(ctx) {
  if (!masterGain || masterGain.context !== ctx) {
    masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);
    applyVolume();
  }
  return masterGain;
}
function applyVolume() {
  if (masterGain) masterGain.gain.value = volume.muted ? 0 : volume.level;
}

function initExtras() {
  const $ = (id) => document.getElementById(id);
  const HISTORY_KEY = 'htz_history';
  const RULES_KEY = 'htz_rules';
  const read = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (err) { return fallback; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* storage unavailable */ }
  };
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const api = { respinCount: 0 };

  // --- Volume ---
  const savedVolume = read(SOUND_KEY, {});
  volume.level = savedVolume.level >= 0 && savedVolume.level <= 1 ? Number(savedVolume.level) : 1;
  volume.muted = !!savedVolume.muted;
  function paintVolume() {
    $('volumeSlider').value = Math.round(volume.level * 100);
    $('volumeVal').textContent = `${Math.round(volume.level * 100)}%`;
    $('muteCheckbox').checked = volume.muted;
    $('muteBtn').textContent = volume.muted ? '🔇' : '🔊';
    $('muteBtn').title = t(volume.muted ? 'muteOff' : 'muteOn');
    $('muteBtn').setAttribute('aria-pressed', String(volume.muted));
    applyVolume();
  }
  function setVolume(change) {
    Object.assign(volume, change);
    paintVolume();
    write(SOUND_KEY, volume);
  }
  $('volumeSlider').addEventListener('input', () => setVolume({ level: $('volumeSlider').value / 100, muted: false }));
  $('muteCheckbox').addEventListener('change', () => setVolume({ muted: $('muteCheckbox').checked }));
  $('muteBtn').addEventListener('click', () => setVolume({ muted: !volume.muted }));
  paintVolume();

  // --- Rules: exclude past winners, confirm in chat ---
  const rules = { exclude: false, confirm: false, seconds: 60, ...read(RULES_KEY, {}) };
  $('excludeWinners').checked = rules.exclude;
  $('confirmWinner').checked = rules.confirm;
  $('confirmSeconds').value = rules.seconds;
  [$('excludeWinners'), $('confirmWinner'), $('confirmSeconds')].forEach((el) => el.addEventListener('change', () => {
    rules.exclude = $('excludeWinners').checked;
    rules.confirm = $('confirmWinner').checked;
    rules.seconds = Math.min(600, Math.max(5, Number($('confirmSeconds').value) || 60));
    $('confirmSeconds').value = rules.seconds;
    write(RULES_KEY, rules);
    renderAllParticipants();
  }));

  // --- History: { id, at, draw, mode, winners } ---
  const HISTORY_MAX = 500;
  const storedHistory = read(HISTORY_KEY, {}).items;
  let history = (Array.isArray(storedHistory) ? storedHistory : []).filter((h) => (
    h && Array.isArray(h.winners) && h.winners.length && h.winners.every((n) => typeof n === 'string') && Number.isFinite(h.at)
  ));
  let pastWinners = new Set();
  function historyChanged() {
    history = history.slice(-HISTORY_MAX);
    pastWinners = new Set(history.filter((h) => h.mode !== 'prize').flatMap((h) => h.winners.map((n) => n.toLowerCase())));
    write(HISTORY_KEY, { items: history });
    renderHistory();
    renderAllParticipants();
  }
  const MODE_KEYS = { normal: 'modeNormal', elimination: 'modeElimination', winners: 'modeWinnersShort', prize: 'modePrize' };
  const when = (at) => new Date(at).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function renderHistory() {
    $('historyList').replaceChildren(...[...history].reverse().map((h) => {
      const li = el('li');
      const info = el('div', 'history-info');
      info.append(el('strong', '', h.winners.join(', ')), el('span', '', `${h.draw || t('historyUnsaved')} · ${t(MODE_KEYS[h.mode] || 'modeNormal')} · ${when(h.at)}`));
      const del = el('button', 'mini-btn', '✕');
      del.type = 'button';
      del.title = t('historyRemove');
      del.addEventListener('click', () => { history = history.filter((x) => x !== h); historyChanged(); });
      li.append(info, del);
      return li;
    }));
    if (!history.length) $('historyList').append(el('li', 'history-empty', t('historyEmpty')));
    $('historyCopy').disabled = $('historyClear').disabled = !history.length;
  }
  const showHistory = (open) => $('historyModal').classList.toggle('hidden', !open);
  $('historyBtn').addEventListener('click', () => { $('historyStatus').textContent = ''; showHistory(true); });
  $('historyClose').addEventListener('click', () => showHistory(false));
  $('historyModal').addEventListener('click', (e) => { if (e.target === $('historyModal')) showHistory(false); });
  $('historyCopy').addEventListener('click', async () => {
    const text = history.map((h) => `${when(h.at)}\t${h.draw || t('historyUnsaved')}\t${h.winners.join(', ')}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      $('historyStatus').textContent = t('copied');
    } catch (err) {
      $('historyStatus').textContent = t('copyBlocked');
    }
  });
  let clearArmed = null;
  $('historyClear').addEventListener('click', () => {
    const disarm = () => { clearTimeout(clearArmed); clearArmed = null; $('historyClear').textContent = t('historyClear'); };
    if (clearArmed) { disarm(); history = []; historyChanged(); return; }
    $('historyClear').textContent = t('historyClearSure');
    clearArmed = setTimeout(disarm, 4000);
  });

  api.isExcluded = (name) => rules.exclude && activeWheel === mainWheel && pastWinners.has(name.toLowerCase());

  // Runs before each spin; false cancels it
  api.beforeSpin = () => {
    if (activeWheel !== mainWheel) return true; // the rules are about people, not prizes
    closeConfirm();
    const midGame = els.modeSelect.value === 'elimination' && state.eliminatedLog.length > 0;
    if (!rules.exclude || midGame || api.respinCount) return true;
    const allowed = state.participants.filter((n) => !api.isExcluded(n));
    if (allowed.length === state.participants.length) return true;
    const unique = new Set(allowed).size;
    if (!unique || (els.modeSelect.value === 'elimination' && unique <= getSettings().eliminationFinalWinnersCount)) {
      els.modeStatus.textContent = t('notEnoughLeft');
      return false;
    }
    state.participants = allowed;
    renderParticipants();
    return true;
  };

  // --- Winner confirmation ---
  let waiting = null; // { names, confirmed, deadline, entry, timer }
  function closeConfirm() {
    if (waiting) clearInterval(waiting.timer);
    waiting = null;
    $('confirmBox').hidden = true;
  }
  // Changing wheels does not cancel it: it waits with its wheel, and the chat can still answer
  const parked = new Map();
  api.parkConfirm = (id) => {
    if (waiting) parked.set(id, waiting);
    closeConfirm();
  };
  api.resumeConfirm = (id) => {
    if (!parked.has(id)) return;
    waiting = parked.get(id);
    parked.delete(id);
    waiting.timer = setInterval(() => paintConfirm(), 500);
    $('confirmBox').hidden = false;
    paintConfirm();
  };
  const missingIn = (w) => w.names.filter((n) => !w.confirmed.some((c) => same(c, n)));
  const missing = () => missingIn(waiting);
  function paintConfirm(message) {
    const left = missing();
    const secs = Math.max(0, Math.ceil((waiting.deadline - Date.now()) / 1000));
    const late = left.length && secs === 0;
    $('confirmBox').classList.toggle('late', !!late);
    $('confirmBox').classList.toggle('ok', !left.length);
    if (!left.length) $('confirmText').textContent = message || t('confirmDone', { names: waiting.names.join(', ') });
    else if (late) $('confirmText').textContent = t('confirmLate', { names: left.join(', ') });
    else $('confirmText').textContent = t('confirmWaiting', { names: left.join(', '), time: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` });
    $('confirmYes').hidden = $('confirmNext').hidden = !left.length;
    $('confirmNext').textContent = t(els.modeSelect.value === 'elimination' ? 'confirmNext' : 'confirmAgain');
    if (!left.length || late) clearInterval(waiting.timer);
  }

  api.drawFinished = (winners) => {
    const isMain = activeWheel === mainWheel;
    if (isMain) api.respinCount = 0;
    const entry = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), draw: isMain ? draws.activeName() : t('manualWheelTitle'), mode: isMain ? els.modeSelect.value : 'prize', winners: [...winners] };
    history.push(entry);
    historyChanged();
    if (!isMain) return;
    closeConfirm();
    if (!rules.confirm) return;
    waiting = { names: [...winners], confirmed: [], deadline: Date.now() + rules.seconds * 1000, entry, timer: 0 };
    waiting.timer = setInterval(() => paintConfirm(), 500);
    $('confirmBox').hidden = false;
    paintConfirm();
  };
  api.chatMessage = (who, text) => {
    [waiting, ...parked.values()].forEach((w) => {
      const name = w && missingIn(w).find((n) => same(n, who.displayName) || same(n, who.login));
      const platform = name && state.participantPlatform.get(name.toLowerCase());
      if (!name || (platform && platform !== who.platform)) return;
      w.confirmed.push(name);
      if (w === waiting) paintConfirm(`✓ ${name}: «${text.slice(0, 60)}»`);
    });
  };
  $('confirmYes').addEventListener('click', () => { waiting.confirmed = [...waiting.names]; paintConfirm(); });

  // Takes out the winners who did not answer and draws their places again
  $('confirmNext').addEventListener('click', () => {
    if (!waiting || state.animating) return;
    const gone = missing();
    const { entry } = waiting;
    const isGone = (n) => gone.some((g) => same(g, n));
    const mode = els.modeSelect.value;
    if (mode === 'elimination') {
      const back = [];
      const log = [...state.eliminatedLog];
      while (back.length < gone.length && log.length) {
        const n = log.pop();
        if (!isGone(n) && !back.includes(n) && !state.participants.includes(n)) back.push(n);
      }
      if (!back.length) { $('confirmText').textContent = t('nobodyLeft'); return; }
      history = history.filter((h) => h !== entry);
      state.participants = [...state.participants.filter((n) => !isGone(n)), ...back];
      state.eliminatedLog = [...gone, ...state.eliminatedLog.filter((n) => !back.includes(n))];
      const now = [...new Set(state.participants)];
      renderLogs();
      drawWheel();
      els.winnerText.textContent = t(now.length === 1 ? 'finalWinner' : 'finalWinnerTie', { name: now[0], names: now.join(', ') });
      els.modeStatus.textContent = t('confirmLate', { names: gone.join(', ') });
      api.drawFinished(now);
      return;
    }
    state.participants = state.participants.filter((n) => !isGone(n));
    if (!state.participants.length) { $('confirmText').textContent = t('nobodyLeft'); renderParticipants(); return; }
    gone.forEach((n) => {
      const at = state.winnersLog.lastIndexOf(n);
      if (at >= 0) state.winnersLog.splice(at, 1);
    });
    state.winnersBase = Math.min(state.winnersBase, state.winnersLog.length);
    entry.winners = entry.winners.filter((n) => !isGone(n));
    const partial = mode === 'winners' && els.winnersSubMode.value === 'simultaneous';
    if (!entry.winners.length || !partial) history = history.filter((h) => h !== entry);
    historyChanged();
    renderLogs();
    api.respinCount = partial ? gone.length : 0;
    spin();
  });
  // Emptying, restarting or changing the draw clears the result: stop waiting too
  new MutationObserver(() => { if (!els.winnerText.textContent) closeConfirm(); }).observe(els.winnerText, { childList: true });

  // --- Search ---
  function filterList() {
    const q = $('searchInput').hidden ? '' : $('searchInput').value.trim().toLowerCase();
    let shown = 0;
    [...els.participantList.children].forEach((li) => {
      const name = li.querySelector('.full-name');
      const hide = !!(q && name && !name.textContent.toLowerCase().includes(q));
      li.hidden = hide;
      if (!hide) shown += 1;
    });
    els.participantList.dataset.none = q && !shown ? t('searchNone') : '';
  }
  function toggleSearch(open) {
    $('searchInput').hidden = !open;
    $('searchBtn').setAttribute('aria-expanded', String(open));
    $('searchInput').value = '';
    filterList();
    if (open) $('searchInput').focus();
  }
  $('searchBtn').addEventListener('click', () => toggleSearch($('searchInput').hidden));
  $('searchInput').addEventListener('input', filterList);
  $('searchInput').addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleSearch(false); });
  new MutationObserver(filterList).observe(els.participantList, { childList: true });

  // --- Import: add or replace ---
  const choose = (open) => { $('importChoice').hidden = !open; };
  els.importBtn.addEventListener('click', () => {
    const lines = readImportLines();
    if (!lines.length) { els.importExportArea.focus(); return; }
    if (state.participants.length) choose($('importChoice').hidden);
    else replaceParticipants(lines);
  });
  $('importAdd').addEventListener('click', () => {
    const lines = readImportLines().filter((n) => !hasParticipant(n));
    choose(false);
    draws.withUndo(lines.length ? t('imported', { n: new Set(lines).size }) : t('importedNone'), () => {
      state.participants.push(...lines);
      renderParticipants();
      drawWheel();
    });
  });
  $('importReplace').addEventListener('click', () => {
    choose(false);
    draws.withUndo(t('listReplaced'), () => replaceParticipants(readImportLines()));
  });

  // --- Presentation mode ---
  function present(on) {
    document.body.classList.toggle('presenting', on);
    $('presentBtn').setAttribute('aria-pressed', String(on));
    requestAnimationFrame(() => drawWheel());
  }
  $('presentBtn').addEventListener('click', () => present(true));
  $('presentExit').addEventListener('click', () => present(false));

  // --- Settings groups ---
  document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
    $(b.dataset.goto).scrollIntoView({ block: 'start', behavior: 'smooth' });
  }));

  // --- Keyboard shortcuts ---
  // A button keeps the focus after a mouse click, and then Space would press it again
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button, label.sw');
    if (b && e.detail > 0 && document.activeElement && document.activeElement.matches('button, input[type="checkbox"]')) document.activeElement.blur();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('historyModal').classList.contains('hidden')) showHistory(false);
      else if (els.appearanceModal.classList.contains('hidden')) present(false);
      return;
    }
    const target = e.target instanceof Element ? e.target : document.body;
    if (target.matches('input:not([type="checkbox"]), textarea, select') || e.altKey || e.repeat) return;
    if (document.querySelector('.modal-overlay:not(.hidden)')) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' && !e.shiftKey && !$('undoToast').hidden) { e.preventDefault(); $('undoBtn').click(); }
      return;
    }
    if (key === ' ' && target.closest('button, a, input, [tabindex]')) return;
    const actions = {
      ' ': () => (e.shiftKey ? onWheel(manualWheel, spin) : spin()),
      b: () => { if (!state.animating) shuffleParticipants(); },
      m: () => $('muteBtn').click(),
      f: () => present(!document.body.classList.contains('presenting')),
      '/': () => { present(false); toggleSearch(true); },
    };
    if (!actions[key]) return;
    e.preventDefault();
    actions[key]();
  });

  // app.js needs `extras` to draw the list, and this runs before it is assigned
  extras = api;
  historyChanged();
  return api;
}
