// Draws ("sorteos"): several wheels in this browser, one of them on screen. The ones that are
// open have a tab above the wheel; all of them are in the selector.
// A draw = participants, subs, percentages, logs, result texts and the options of the "Sorteo"
// and "Subs" groups. Each one has two copies:
//   live: how it is right now. Kept up to date on its own, so changing wheels loses nothing.
//   data: the last time the user pressed "Guardar" (null = never). "Reiniciar sorteo" goes back to it.
// Loaded after app.js: uses its globals (state, els, t, saveState, resetParticipants...).
// app.js calls initDraws() once the saved state has been applied.
const DRAWS_KEY = 'htz_draws';
const OLD_LISTS_KEY = 'htz_saved_lists';
const DRAW_NAME_MAX = 60;
// Controls whose value belongs to a draw
const DRAW_VALUE_CONTROLS = [
  'modeSelect', 'eliminationSubMode', 'eliminationArrowCount', 'eliminationFinalWinnersCount',
  'winnersSubMode', 'winnersCountInput', 'subExtraTier1', 'subExtraTier2', 'subExtraTier3',
];

function initDraws() {
  const $ = (id) => document.getElementById(id);
  const ui = {
    select: $('drawSelect'),
    saveBtn: $('drawSaveBtn'),
    newBtn: $('drawNewBtn'),
    restartBtn: $('drawRestartBtn'),
    menuBtn: $('drawMenuBtn'),
    menu: $('drawMenu'),
    copyBtn: $('drawCopyBtn'),
    renameBtn: $('drawRenameBtn'),
    deleteBtn: $('drawDeleteBtn'),
    prompt: $('drawPrompt'),
    promptText: $('drawPromptText'),
    promptInput: $('drawPromptInput'),
    promptButtons: $('drawPromptButtons'),
    status: $('drawStatus'),
    tabs: $('wheelTabs'),
    addBtn: $('wheelAddBtn'),
  };

  // --- Storage: { activeId, items: [{ id, name, savedAt, data, live, dirty, open }] } ---
  function loadStore() {
    let raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(DRAWS_KEY));
    } catch (err) {
      // Unreadable or unavailable storage: start empty
    }
    const isData = (v) => !!v && typeof v === 'object';
    const items = (raw && Array.isArray(raw.items) ? raw.items : [])
      .filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string' && (isData(d.data) || isData(d.live)))
      .map((d) => ({ ...d, data: isData(d.data) ? d.data : null, live: isData(d.live) ? d.live : d.data, dirty: !!d.dirty, open: !!d.open }));
    const activeId = items.some((d) => d.id === (raw && raw.activeId)) ? raw.activeId : null;
    return { activeId, items };
  }

  const store = loadStore();
  const activeDraw = () => store.items.find((d) => d.id === store.activeId) || null;

  // Applies a change and stores it; if the browser refuses, the change is undone
  function commit(change) {
    const before = { activeId: store.activeId, items: store.items };
    store.items = store.items.map((d) => ({ ...d }));
    change();
    try {
      localStorage.setItem(DRAWS_KEY, JSON.stringify(store));
      return true;
    } catch (err) {
      Object.assign(store, before);
      setStatus('drawStorageError');
      return false;
    }
  }

  // --- Current draw <-> data ---
  function captureDraw() {
    const controls = {};
    DRAW_VALUE_CONTROLS.forEach((k) => { controls[k] = els[k].value; });
    return {
      participants: [...state.participants],
      recentOrder: [...state.recentOrder],
      subNames: [...state.subNames],
      platforms: platformsInDraw(),
      eliminatedLog: [...state.eliminatedLog],
      winnersLog: [...state.winnersLog],
      winnersBase: state.winnersBase,
      chances: !!state.pins,
      pins: chancePins(),
      controls,
      subBonus: els.subBonusCheckbox.checked,
      winnerText: els.winnerText.textContent,
      modeStatus: els.modeStatus.textContent,
      // An elimination that already has its winner stays locked (state.spinning without animation)
      finished: state.spinning && !state.animating,
    };
  }

  const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string') : []);

  function applyResult(data) {
    els.winnerText.textContent = typeof data.winnerText === 'string' ? data.winnerText : '';
    els.modeStatus.textContent = typeof data.modeStatus === 'string' ? data.modeStatus : '';
    state.spinning = !!data.finished;
  }

  function applyDraw(data) {
    if (extras) extras.respinCount = 0;
    resetParticipants(); // also cancels a pending automatic spin
    state.participants = names(data.participants);
    state.recentOrder = names(data.recentOrder);
    state.subNames = new Set(names(data.subNames));
    Object.entries(data.platforms || {}).forEach(([n, p]) => state.participantPlatform.set(n, p));
    state.eliminatedLog = names(data.eliminatedLog);
    state.winnersLog = names(data.winnersLog);
    state.winnersBase = Math.min(Number(data.winnersBase) || 0, state.winnersLog.length);
    setChances(data.chances === true, readPins(data.pins)); // chances.js
    const controls = data.controls || {};
    DRAW_VALUE_CONTROLS.forEach((k) => {
      if (typeof controls[k] === 'string') els[k].value = controls[k];
    });
    els.subBonusCheckbox.checked = !!data.subBonus;
    applyResult(data);
    renderParticipants();
    renderLogs();
    updateSettingsVisibility();
    saveState();
  }

  // What counts as a change (display order of the list and order of the subs do not)
  function fingerprint(data, withResult) {
    const controls = data.controls || {};
    return JSON.stringify([
      names(data.participants), names(data.subNames).sort(), names(data.eliminatedLog), names(data.winnersLog),
      DRAW_VALUE_CONTROLS.map((k) => controls[k]), !!data.subBonus, !!data.chances, readPins(data.pins).size ? [...readPins(data.pins)].sort() : [],
      withResult ? [data.winnerText || '', data.modeStatus || '', !!data.finished] : null,
    ]);
  }

  const slotCount = (data) => names(data.participants).length;
  const isEmpty = (data) => slotCount(data) + names(data.eliminatedLog).length + names(data.winnersLog).length === 0;
  const isDirty = (live, data) => (data ? fingerprint(live, true) !== fingerprint(data, true) : !isEmpty(live));

  // The marked slice and the angle of each wheel, only until the page is closed
  const views = new Map();

  // Writes down how the wheel on screen is. Quiet: the page state (saveState) has it as well
  let liveMark = '';
  let leaving = false; // a backup has just been imported: do not write over it
  function keepLive() {
    if (leaving) return;
    const active = activeDraw();
    const live = captureDraw();
    const mark = `${active.id}${fingerprint(live, true)}`;
    if (mark === liveMark) return;
    active.live = live;
    active.dirty = isDirty(live, active.data);
    try {
      localStorage.setItem(DRAWS_KEY, JSON.stringify(store));
      liveMark = mark;
    } catch (err) {
      // No room: tried again with the next change
    }
  }

  // --- UI ---
  let statusTimer = null;
  function setStatus(key, vars) {
    ui.status.textContent = key ? t(key, vars) : '';
    clearTimeout(statusTimer);
    if (key) statusTimer = setTimeout(() => { ui.status.textContent = ''; }, 6000);
  }

  function refresh() {
    keepLive();
    const active = activeDraw();
    const option = (value, text) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      return o;
    };
    const options = store.items.map((d) => option(d.id, `${d.dirty ? '● ' : ''}${d.name} (${slotCount(d.live)})`));
    // Rebuilding the options closes an open dropdown, so only do it when something changed
    const signature = (list) => list.map((o) => `${o.value}\n${o.textContent}`).join('\n\n');
    if (signature(options) !== signature([...ui.select.options])) ui.select.replaceChildren(...options);
    ui.select.value = store.activeId;
    ui.saveBtn.disabled = !active.dirty;
    ui.saveBtn.title = t(active.dirty ? 'drawSaveTitle' : 'drawSavedTitle');
    ui.restartBtn.disabled = !active.data || fingerprint(active.live, true) === fingerprint(restarted(active.data), true);
    ui.restartBtn.title = t(active.data ? 'drawRestartTitle' : 'drawRestartUnsaved');
    renderTabs();
  }

  function renderTabs() {
    const open = store.items.filter((d) => d.open);
    const mark = JSON.stringify(open.map((d) => [d.id, d.name, slotCount(d.live), d.id === store.activeId]));
    if (ui.tabs.dataset.mark === mark) return;
    const moved = ui.tabs.dataset.active !== store.activeId;
    const focused = ui.tabs.contains(document.activeElement);
    ui.tabs.dataset.mark = mark;
    ui.tabs.dataset.active = store.activeId;
    ui.tabs.replaceChildren(...open.map((d) => {
      const isActive = d.id === store.activeId;
      const tab = document.createElement('div');
      tab.className = `wheel-tab${isActive ? ' on' : ''}`;
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'wheel-tab-go';
      go.title = d.name;
      if (isActive) go.setAttribute('aria-current', 'true');
      const label = document.createElement('span');
      label.className = 'full-name';
      label.textContent = d.name;
      const count = document.createElement('small');
      count.textContent = slotCount(d.live);
      go.append(label, count);
      go.addEventListener('click', () => { if (d.id !== store.activeId && openDraw(d.id)) closePrompt(); });
      tab.append(go);
      if (open.length > 1) {
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'wheel-tab-close';
        close.textContent = '×';
        close.title = t('wheelTabClose', { name: d.name });
        close.setAttribute('aria-label', close.title);
        close.addEventListener('click', () => closeTab(d.id));
        tab.append(close);
      }
      return tab;
    }));
    const on = ui.tabs.querySelector('.on');
    if (moved && on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focused && on) on.firstChild.focus();
  }

  let refreshTimer = null;
  function queueRefresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => { refreshTimer = null; refresh(); }, 150);
  }

  function closePrompt() {
    ui.prompt.hidden = true;
    refresh();
  }

  // buttons: [{ key, primary, run }]; run returns false to keep the prompt open
  function openPrompt({ text, input, buttons }) {
    setStatus('');
    ui.promptText.textContent = text;
    ui.promptInput.hidden = input === undefined;
    ui.promptInput.value = input || '';
    ui.promptButtons.replaceChildren(...[...buttons, { key: 'drawCancel' }].map((b) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = t(b.key);
      if (b.primary) el.className = 'primary';
      el.addEventListener('click', () => { if (!b.run || b.run() !== false) closePrompt(); });
      return el;
    }));
    ui.prompt.hidden = false;
    if (input !== undefined) {
      ui.promptInput.focus();
      ui.promptInput.select();
    } else {
      ui.promptButtons.querySelector('button').focus();
    }
  }

  ui.promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') ui.promptButtons.querySelector('.primary').click();
  });
  ui.prompt.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePrompt();
  });

  // Nothing can be saved or replaced while the wheel is turning
  function busy() {
    if (!state.animating) return false;
    setStatus('cmdBusy');
    return true;
  }

  function suggestName() {
    const used = new Set(store.items.map((d) => d.name.toLowerCase()));
    let n = 1;
    while (used.has(t('drawDefaultName', { n }).toLowerCase())) n += 1;
    return t('drawDefaultName', { n });
  }

  // Validated name from the prompt, or null (with the reason in the status line)
  function readName(ignoreId) {
    const name = ui.promptInput.value.trim().slice(0, DRAW_NAME_MAX);
    if (!name) {
      setStatus('drawNameMissing');
      return null;
    }
    if (store.items.some((d) => d.id !== ignoreId && d.name.toLowerCase() === name.toLowerCase())) {
      setStatus('drawNameTaken', { name });
      return null;
    }
    return name;
  }

  // --- Actions ---
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  function blankDraw() {
    // Same options as the wheel on screen, with nobody in it
    const { controls, subBonus, chances } = captureDraw();
    const live = { participants: [], controls, subBonus, chances };
    return { id: newId(), name: suggestName(), savedAt: 0, data: null, live, dirty: false, open: true };
  }

  // Saves the wheel on screen, with a new name if there is one
  function saveActive(name = activeDraw().name) {
    if (busy()) return false;
    const data = captureDraw();
    const ok = commit(() => Object.assign(activeDraw(), { name, data, live: data, dirty: false, savedAt: Date.now() }));
    if (ok) setStatus('drawSaved', { name });
    return ok;
  }

  // Saves a copy of the wheel on screen and goes on with the copy
  function saveAsNew(name) {
    if (busy()) return false;
    keepLive();
    const id = newId();
    const data = captureDraw();
    const ok = commit(() => {
      store.items.push({ id, name, savedAt: Date.now(), data, live: data, dirty: false, open: true });
      store.activeId = id;
    });
    if (ok) setStatus('drawSaved', { name });
    return ok;
  }

  // Asks for a name: the first time a draw is saved, or to save a copy
  function askNameAndSave(copy) {
    const active = activeDraw();
    openPrompt({
      text: t('drawNamePrompt'),
      input: copy ? suggestName() : active.name,
      buttons: [{
        key: 'drawSave',
        primary: true,
        run: () => {
          const name = readName(copy ? null : active.id);
          return !!name && (copy ? saveAsNew(name) : saveActive(name));
        },
      }],
    });
  }

  // Puts another wheel on screen. The one that was there stays as it is
  function openDraw(id) {
    if (busy()) return false;
    const target = store.items.find((d) => d.id === id);
    if (!target) return false;
    if (id === store.activeId) return true;
    keepLive();
    const from = store.activeId;
    if (!commit(() => { store.activeId = id; store.items.find((d) => d.id === id).open = true; })) return false;
    views.set(from, { rotation: state.rotation, result: state.result, pins: state.pins });
    if (extras) extras.parkConfirm(from);
    applyDraw(target.live);
    const view = views.get(id);
    if (view) {
      // The result only holds with the very same percentages it came from
      if (view.pins && state.pins) state.pins = view.pins;
      state.rotation = view.rotation;
      state.result = view.result;
      drawWheel();
    }
    if (extras) extras.resumeConfirm(id);
    setStatus('');
    return true;
  }

  function newDraw() {
    if (busy()) return;
    const draw = blankDraw();
    if (!commit(() => { store.items.push(draw); }) || !openDraw(draw.id)) return;
    closePrompt();
    setStatus('drawNewDone');
  }

  // The wheel leaves the tabs and stays in the selector, unless there was nothing in it
  function closeTab(id) {
    if (busy()) return;
    keepLive();
    const open = store.items.filter((d) => d.open);
    const at = open.findIndex((d) => d.id === id);
    if (at < 0 || open.length < 2) return;
    if (id === store.activeId && !openDraw((open[at + 1] || open[at - 1]).id)) return;
    const { name, data, live } = store.items.find((d) => d.id === id);
    const drop = !data && isEmpty(live);
    const ok = commit(() => {
      if (drop) store.items = store.items.filter((d) => d.id !== id);
      else store.items.find((d) => d.id === id).open = false;
    });
    closePrompt();
    if (ok && !drop) setStatus('wheelTabClosed', { name });
  }

  function deleteActive() {
    if (busy()) return false;
    keepLive();
    const gone = activeDraw();
    const at = store.items.indexOf(gone);
    const next = store.items.find((d) => d.open && d !== gone);
    if (!next) {
      const draw = blankDraw();
      if (!commit(() => { store.items.push(draw); }) || !openDraw(draw.id)) return false;
    } else if (!openDraw(next.id)) return false;
    if (!commit(() => { store.items = store.items.filter((d) => d.id !== gone.id); })) return false;
    offerUndo(t('drawDeleted', { name: gone.name }), () => {
      if (busy()) return false;
      if (!commit(() => { store.items.splice(at, 0, gone); })) return false;
      const ok = openDraw(gone.id);
      closePrompt();
      return ok;
    });
    return true;
  }

  ui.select.addEventListener('change', () => {
    if (openDraw(ui.select.value)) closePrompt();
    else refresh();
  });
  ui.newBtn.addEventListener('click', newDraw);
  ui.addBtn.addEventListener('click', newDraw);
  ui.saveBtn.addEventListener('click', () => {
    if (busy()) return;
    if (!activeDraw().data) askNameAndSave(false);
    else if (saveActive()) closePrompt();
  });
  ui.copyBtn.addEventListener('click', () => { if (!busy()) askNameAndSave(true); });
  ui.renameBtn.addEventListener('click', () => {
    const { id, name: current } = activeDraw();
    openPrompt({
      text: t('drawRenamePrompt'),
      input: current,
      buttons: [{
        key: 'drawRename',
        primary: true,
        run: () => {
          const name = readName(id);
          return !!name && commit(() => { store.items.find((d) => d.id === id).name = name; });
        },
      }],
    });
  });
  ui.deleteBtn.addEventListener('click', () => {
    openPrompt({
      text: t('drawDeletePrompt', { name: activeDraw().name }),
      buttons: [{ key: 'deleteBtn', primary: true, run: deleteActive }],
    });
  });

  // --- Restart and empty, both with undo ---
  // Last saved copy with its eliminated and winners back on the wheel
  function restarted(data) {
    const participants = [...names(data.participants), ...names(data.eliminatedLog)];
    names(data.winnersLog).forEach((n) => { if (!participants.includes(n)) participants.push(n); });
    return { ...data, participants, eliminatedLog: [], winnersLog: [], winnersBase: 0, winnerText: '', modeStatus: '', finished: false };
  }
  let undoTimer = null;
  // restore() returns false when it could not be done yet
  function offerUndo(text, restore) {
    $('undoText').textContent = text;
    $('undoToast').hidden = false;
    $('undoBtn').onclick = () => {
      if (restore() !== false) $('undoToast').hidden = true;
    };
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { $('undoToast').hidden = true; }, 10000);
  }
  function withUndo(text, action) {
    if (busy()) return;
    const before = captureDraw();
    const beforeId = store.activeId;
    action();
    closePrompt();
    offerUndo(text, () => {
      if (busy()) return false;
      if (store.activeId !== beforeId && !openDraw(beforeId)) return false;
      applyDraw(before);
      closePrompt();
      return true;
    });
  }
  ui.restartBtn.addEventListener('click', () => {
    const draw = activeDraw();
    withUndo(t('drawRestarted', { name: draw.name }), () => applyDraw(restarted(draw.data)));
  });
  function empty() {
    if (state.participants.length + state.eliminatedLog.length + state.winnersLog.length === 0) return;
    withUndo(t('listEmptied'), resetParticipants);
  }
  els.resetBtn.addEventListener('click', empty);

  // --- Chat commands: same draws, no questions; opening one can be undone ---
  const byName = (name) => store.items.find((d) => d.name.toLowerCase() === name.trim().slice(0, DRAW_NAME_MAX).toLowerCase());
  function saveByName(rawName) {
    if (busy()) return t('cmdBusy');
    const known = byName(rawName);
    const name = known ? known.name : rawName.trim().slice(0, DRAW_NAME_MAX);
    if (known && known.id !== store.activeId) {
      // Another draw with that name: it takes what is on screen
      keepLive();
      const data = captureDraw();
      const { id } = known;
      const done = commit(() => {
        Object.assign(store.items.find((d) => d.id === id), { data, live: data, dirty: false, open: true, savedAt: Date.now() });
        store.activeId = id;
      });
      if (!done) return t('drawStorageError');
      views.delete(id);
    } else if (!(known || !activeDraw().data ? saveActive(name) : saveAsNew(name))) {
      return t('drawStorageError');
    }
    closePrompt();
    return t('cmdDrawSaved', { name, n: state.participants.length });
  }
  function openByName(rawName) {
    if (busy()) return t('cmdBusy');
    const known = byName(rawName);
    if (!known) return t('cmdDrawNotFound', { name: rawName });
    const beforeId = store.activeId;
    if (!openDraw(known.id)) return t('drawStorageError');
    closePrompt();
    if (beforeId !== known.id) {
      offerUndo(t('drawOpened', { name: known.name }), () => {
        const ok = openDraw(beforeId);
        closePrompt();
        return ok;
      });
    }
    return t('cmdDrawLoaded', { name: known.name, n: state.participants.length });
  }

  // Lists saved with the old chat commands become draws, once
  function importOldLists() {
    let lists = null;
    try {
      lists = JSON.parse(localStorage.getItem(OLD_LISTS_KEY));
    } catch (err) {
      return;
    }
    if (!lists || typeof lists !== 'object') return;
    const { controls, subBonus } = captureDraw();
    const added = Object.keys(lists).filter((k) => lists[k] && Array.isArray(lists[k].participants)).map((k, i) => ({
      id: `list-${Date.now().toString(36)}-${i}`,
      name: byName(k) ? `${k} (lista)` : k,
      savedAt: lists[k].savedAt || Date.now(),
      data: { participants: names(lists[k].participants), subNames: names(lists[k].subNames), controls, subBonus },
    })).map((draw) => ({ ...draw, live: draw.data, dirty: false, open: false }));
    if (commit(() => { store.items.push(...added); })) localStorage.removeItem(OLD_LISTS_KEY);
  }

  // --- "More" menu ---
  function toggleMenu(open) {
    ui.menu.hidden = !open;
    ui.menuBtn.setAttribute('aria-expanded', String(open));
  }
  ui.menuBtn.addEventListener('click', () => toggleMenu(ui.menu.hidden));
  document.addEventListener('click', (e) => { if (!ui.menuBtn.contains(e.target)) toggleMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMenu(false); });

  // --- Keep the live copy, the tabs and the "unsaved changes" mark up to date ---
  const watcher = new MutationObserver(queueRefresh);
  [els.participantList, els.eliminatedLogList, els.winnersLogList, els.winnerText, els.modeStatus].forEach((el) => {
    watcher.observe(el, { childList: true, characterData: true, subtree: true });
  });
  [...DRAW_VALUE_CONTROLS.map((k) => els[k]), els.subBonusCheckbox, $('chancesCheckbox')].forEach((el) => {
    el.addEventListener('change', queueRefresh);
  });

  els.participantList.addEventListener('input', queueRefresh); // percentages
  window.addEventListener('pagehide', keepLive);

  // The page state keeps the list and logs but not the result texts: after a reload,
  // bring them back from the live copy when it is the same draw, untouched.
  importOldLists();
  if (!activeDraw()) {
    const draw = blankDraw();
    store.items.push(draw);
    store.activeId = draw.id;
  } else {
    const active = activeDraw();
    active.open = true;
    if (fingerprint(captureDraw(), false) === fingerprint(active.live, false)) applyResult(active.live);
  }
  refresh();

  return { has: (name) => !!byName(name), saveByName, openByName, empty, withUndo, offerUndo, activeName: () => activeDraw().name, leave: () => { leaving = true; } };
}
