// Percentages: the prize wheel always has them (manual.js) and on the main wheel they are an
// option. Loaded after app.js: uses its globals.

// --- Chances ---
// state.pins holds only the percentages set by hand; the rest is worked out here, so the
// total is always 100 and one that comes back finds everything as it was.
// Without a number of its own, a prize weighs the same however many units it has; a person
// weighs their slots (state.byUnit), so turning the percentages on changes nobody's odds.
function prizeShares(slots = state.participants, pins = state.pins) {
  const units = new Map();
  slots.forEach((n) => units.set(n, state.byUnit ? (units.get(n) || 0) + 1 : 1));
  const names = [...units.keys()];
  const auto = names.filter((n) => !pins.has(n));
  const weigh = (list) => list.reduce((total, n) => total + units.get(n), 0);
  const sum = names.reduce((total, n) => total + (pins.get(n) || 0), 0);
  let perUnit = 0; // share of each unit of the calculated ones
  let scale = 1;
  if (auto.length) {
    // With no room left for the calculated ones, each gets an even part and the others shrink
    const fits = sum < 100 - 1e-6;
    perUnit = fits ? (100 - sum) / weigh(auto) : 100 / weigh(names);
    if (!fits) scale = (100 - perUnit * weigh(auto)) / sum;
  } else if (sum > 0) {
    scale = 100 / sum;
  } else {
    return new Map(names.map((n) => [n, (100 * units.get(n)) / weigh(names)]));
  }
  return new Map(names.map((n) => [n, pins.has(n) ? pins.get(n) * scale : perUnit * units.get(n)]));
}

// Part of the circle (0..1) of each slice. The units of a prize share its chance.
function slotShares(slots, pins) {
  const shares = prizeShares(slots, pins);
  const units = new Map();
  slots.forEach((n) => units.set(n, (units.get(n) || 0) + 1));
  return slots.map((n) => shares.get(n) / units.get(n) / 100);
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

// --- Percentages in the lists ---
let shareEdit = null; // { wheel, name, pins } while a percentage is being typed: pins from before

const editingShare = (name) => !!shareEdit && shareEdit.wheel === activeWheel && shareEdit.name === name;

function paintShares() {
  const shown = displayShares();
  const names = [...shown.keys()];
  const sum = Math.round(names.reduce((total, n) => total + (state.pins.get(n) || 0), 0) * 100) / 100;
  const adjusted = names.length > 1 && names.every((n) => state.pins.has(n)) && sum !== 100;
  els.shareNote.textContent = adjusted ? t('prizeShareNote', { n: sum }) : '';
  els.participantList.querySelectorAll('input.prize-share').forEach((input) => {
    const { name } = input.dataset;
    const pinned = state.pins.has(name);
    input.classList.toggle('pinned', pinned);
    input.title = t(pinned ? 'prizeSharePinned' : 'prizeShareAuto');
    if (!editingShare(name)) input.value = shown.get(name);
  });
}

function shareField(name, disabled) {
  const share = document.createElement('label');
  share.className = 'share';
  const input = document.createElement('input');
  input.className = 'prize-share';
  Object.assign(input, { type: 'number', min: 0, max: 100, step: 'any', disabled });
  input.dataset.name = name;
  input.setAttribute('aria-label', t('prizeShareLabel', { name }));
  input.addEventListener('focus', bindWheel(() => { if (!editingShare(name)) { shareEdit = { wheel: activeWheel, name, pins: state.pins }; input.select(); } }));
  // Every keystroke starts from the values before the edit: typing 5 on the way to 50 leaves no trace
  input.addEventListener('input', bindWheel(() => {
    if (!editingShare(name) || !state.pins || input.validity.badInput) return;
    state.pins = new Map(shareEdit.pins);
    if (input.value === '') state.pins.delete(name);
    else setPrizeShare(name, Number(input.value));
    paintShares();
    drawWheel();
    saveState();
  }));
  input.addEventListener('blur', bindWheel(() => { if (input.isConnected) { shareEdit = null; paintShares(); } }));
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
  return share;
}

// The main list is rebuilt whenever someone joins: this puts back a percentage being typed
function keepShareEdit(rebuild) {
  const field = () => (shareEdit && shareEdit.wheel === activeWheel
    ? [...els.participantList.querySelectorAll('input.prize-share')].find((i) => i.dataset.name === shareEdit.name) : null);
  const before = field();
  const typed = before && document.activeElement === before ? before.value : null;
  const edit = shareEdit;
  rebuild();
  shareEdit = typed === null ? (edit && edit.wheel !== activeWheel ? edit : null) : edit;
  const after = field();
  if (!after || after.disabled) { if (typed !== null) shareEdit = null; return; }
  after.value = typed;
  after.focus();
}

// --- Spin ---
// Slices for `count` arrows, each as likely as it is wide and never the same person twice while
// there are others. Arrows at fixed angles could all fall on one wide slice, so each arrow is
// sent to its own: returns { indices, targets }, the angle of the wheel where each one stops.
function pickByChance(slices, count) {
  const { slots } = state.result;
  const pool = new Set(slots.map((_, i) => i).filter((i) => slices.size(i) > 0));
  const indices = [];
  while (indices.length < count && pool.size) {
    const left = [...pool];
    let point = Math.random() * left.reduce((total, i) => total + slices.size(i), 0);
    const hit = left.find((i) => { point -= slices.size(i); return point < 0; }) ?? left[left.length - 1];
    indices.push(hit);
    left.filter((i) => slots[i] === slots[hit]).forEach((i) => pool.delete(i));
  }
  const targets = indices.map((i) => {
    if (indices.length > 1) return slices.start(i) + slices.size(i) / 2;
    // Slices can be very wide: stop anywhere in it, away from the edges
    const margin = Math.min(slices.size(i) / 2, Math.max(slices.size(i) * 0.1, 0.03));
    return slices.start(i) + margin + Math.random() * (slices.size(i) - 2 * margin);
  });
  return { indices, targets };
}

// --- Main wheel: percentages are an option ---
// Turning them off keeps what was typed (state.sparePins) for the next time
function setChances(on, pins = state.pins || state.sparePins) {
  state.pins = on ? pins : null;
  state.sparePins = on ? new Map() : pins;
  syncChances();
}
const chancePins = () => [...(state.pins || state.sparePins)];
const readPins = (list) => new Map((Array.isArray(list) ? list : []).filter((p) => (
  Array.isArray(p) && typeof p[0] === 'string' && Number.isFinite(p[1]) && p[1] >= 0 && p[1] <= 100
)));

function syncChances() {
  const on = !!mainWheel.state.pins;
  document.body.classList.toggle('chances', on);
  document.getElementById('chancesCheckbox').checked = on;
  document.getElementById('evenBtn').hidden = !on;
  document.getElementById('manualShareInput').hidden = !on;
}

function evenShares() {
  if (state.animating || !state.pins || !state.pins.size) return;
  const before = state.pins;
  const paint = () => { renderParticipants(); drawWheel(); };
  state.pins = new Map();
  paint();
  draws.offerUndo(t('prizeEvened'), bindWheel(() => {
    if (state.animating || !state.pins) return false;
    state.pins = before;
    paint();
    return true;
  }));
}

if (!IS_OVERLAY) {
  document.getElementById('chancesCheckbox').addEventListener('change', (e) => {
    setChances(e.target.checked);
    renderParticipants();
    drawWheel();
  });
  document.getElementById('evenBtn').addEventListener('click', evenShares);
}
