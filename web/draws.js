// Saved draws ("sorteos"): keeps several draws in this browser and switches between them.
// A draw = participants, subs, logs, result texts and the options of the "Sorteo" and
// "Subs" groups. The draw on screen is only written to its saved copy when the user
// saves it, so spinning or resetting never destroys a saved draw by accident.
// Loaded after app.js: uses its globals (state, els, t, saveState, resetParticipants...).
// app.js calls initDraws() once the saved state has been applied.
const DRAWS_KEY = 'htz_draws';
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
    copyBtn: $('drawCopyBtn'),
    renameBtn: $('drawRenameBtn'),
    deleteBtn: $('drawDeleteBtn'),
    prompt: $('drawPrompt'),
    promptText: $('drawPromptText'),
    promptInput: $('drawPromptInput'),
    promptButtons: $('drawPromptButtons'),
    status: $('drawStatus'),
  };

  // --- Storage: { activeId, items: [{ id, name, savedAt, data }] } ---
  function loadStore() {
    let raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(DRAWS_KEY));
    } catch (err) {
      // Unreadable or unavailable storage: start empty
    }
    const items = (raw && Array.isArray(raw.items) ? raw.items : []).filter((d) => (
      d && typeof d.id === 'string' && typeof d.name === 'string' && d.data && typeof d.data === 'object'
    ));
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
      eliminatedLog: [...state.eliminatedLog],
      winnersLog: [...state.winnersLog],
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
    resetParticipants(); // also cancels a pending automatic spin
    state.participants = names(data.participants);
    state.recentOrder = names(data.recentOrder);
    state.subNames = new Set(names(data.subNames));
    state.eliminatedLog = names(data.eliminatedLog);
    state.winnersLog = names(data.winnersLog);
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
      DRAW_VALUE_CONTROLS.map((k) => controls[k]), !!data.subBonus,
      withResult ? [data.winnerText || '', data.modeStatus || '', !!data.finished] : null,
    ]);
  }

  function hasUnsavedChanges() {
    const active = activeDraw();
    if (active) return fingerprint(captureDraw(), true) !== fingerprint(active.data, true);
    return state.participants.length + state.eliminatedLog.length + state.winnersLog.length > 0;
  }

  // --- UI ---
  let statusTimer = null;
  function setStatus(key, vars) {
    ui.status.textContent = key ? t(key, vars) : '';
    clearTimeout(statusTimer);
    if (key) statusTimer = setTimeout(() => { ui.status.textContent = ''; }, 6000);
  }

  function refresh() {
    const dirty = hasUnsavedChanges();
    const option = (value, text) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      return o;
    };
    const options = store.items.map((d) => {
      const isActive = d.id === store.activeId;
      const label = `${d.name} (${isActive ? state.participants.length : names(d.data.participants).length})`;
      return option(d.id, isActive && dirty ? `● ${label}` : label);
    });
    if (!store.activeId) options.unshift(option('', t(dirty ? 'drawUnsaved' : 'drawNone')));
    // Rebuilding the options closes an open dropdown, so only do it when something changed
    const signature = (list) => list.map((o) => `${o.value}\n${o.textContent}`).join('\n\n');
    if (signature(options) !== signature([...ui.select.options])) ui.select.replaceChildren(...options);
    ui.select.value = store.activeId || '';
    ui.saveBtn.disabled = !dirty;
    ui.saveBtn.title = t(dirty ? 'drawSaveTitle' : 'drawSavedTitle');
    [ui.copyBtn, ui.renameBtn, ui.deleteBtn].forEach((b) => { b.disabled = !store.activeId; });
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
  function saveActive() {
    if (busy()) return false;
    const data = captureDraw();
    const ok = commit(() => Object.assign(activeDraw(), { data, savedAt: Date.now() }));
    if (ok) setStatus('drawSaved', { name: activeDraw().name });
    return ok;
  }

  function saveAsNew(name) {
    if (busy()) return false;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const data = captureDraw();
    const ok = commit(() => {
      store.items.push({ id, name, savedAt: Date.now(), data });
      store.activeId = id;
    });
    if (ok) setStatus('drawSaved', { name });
    return ok;
  }

  // Asks for a name, saves the draw on screen under it and then runs `next`
  function askNameAndSave(next) {
    openPrompt({
      text: t('drawNamePrompt'),
      input: suggestName(),
      buttons: [{
        key: 'drawSave',
        primary: true,
        run: () => {
          const name = readName();
          if (!name || !saveAsNew(name)) return false;
          return next ? next() : true;
        },
      }],
    });
  }

  // id = null starts an empty draw
  function openDraw(id) {
    if (busy()) return false;
    const target = store.items.find((d) => d.id === id);
    if (!commit(() => { store.activeId = target ? id : null; })) return false;
    if (target) {
      applyDraw(target.data);
      setStatus('drawOpened', { name: target.name });
    } else {
      resetParticipants();
      saveState();
      setStatus('drawNewDone');
    }
    return true;
  }

  function leaveCurrent(next) {
    if (busy()) { refresh(); return; }
    if (!hasUnsavedChanges()) {
      if (next()) closePrompt();
      return;
    }
    const active = activeDraw();
    refresh(); // the selector keeps showing the current draw until the user decides
    openPrompt({
      text: active ? t('drawChangedPrompt', { name: active.name }) : t('drawUnsavedPrompt'),
      buttons: [
        {
          key: 'drawSave',
          primary: true,
          run: () => {
            if (active) return saveActive() && next();
            askNameAndSave(next);
            return false; // the prompt now asks for the name
          },
        },
        { key: 'drawDiscard', run: next },
      ],
    });
  }

  ui.select.addEventListener('change', () => {
    const id = ui.select.value;
    if (id !== (store.activeId || '')) leaveCurrent(() => openDraw(id));
  });
  ui.newBtn.addEventListener('click', () => leaveCurrent(() => openDraw(null)));
  ui.saveBtn.addEventListener('click', () => {
    if (busy()) return;
    if (!store.activeId) askNameAndSave();
    else if (saveActive()) closePrompt();
  });
  ui.copyBtn.addEventListener('click', () => { if (!busy()) askNameAndSave(); });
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
    const { id, name } = activeDraw();
    openPrompt({
      text: t('drawDeletePrompt', { name }),
      buttons: [{
        key: 'deleteBtn',
        primary: true,
        run: () => {
          const ok = commit(() => {
            store.items = store.items.filter((d) => d.id !== id);
            store.activeId = null;
          });
          if (ok) setStatus('drawDeleted', { name });
          return ok;
        },
      }],
    });
  });

  // --- Keep the "unsaved changes" mark up to date ---
  const watcher = new MutationObserver(queueRefresh);
  [els.participantList, els.eliminatedLogList, els.winnersLogList, els.winnerText, els.modeStatus].forEach((el) => {
    watcher.observe(el, { childList: true, characterData: true, subtree: true });
  });
  [...DRAW_VALUE_CONTROLS.map((k) => els[k]), els.subBonusCheckbox].forEach((el) => {
    el.addEventListener('change', queueRefresh);
  });

  // The page state keeps the list and logs but not the result texts: after a reload,
  // bring them back from the saved draw when it is the same draw, untouched.
  const active = activeDraw();
  if (active && fingerprint(captureDraw(), false) === fingerprint(active.data, false)) applyResult(active.data);
  refresh();
}
