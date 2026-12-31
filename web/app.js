// Web app: runs entirely in the browser. Talks to Twitch chat directly over
// a WebSocket using Twitch's IRC protocol (no server/backend, no tmi.js
// dependency — its browser CDN bundle is unreliable), to Kick chat over its
// public WebSocket and to TikTok LIVE through TikFinity. Themes/images are
// stored in this browser's IndexedDB (there's no filesystem to read from).

// Sub text customization (crown/icon, animated effects, font styles)
const SUB_EFFECT_KEYS = ['bounce', 'wave', 'blink', 'glitch', 'rainbow', 'gradient'];
const SUB_STYLE_KEYS = ['bold', 'italic', 'underline', 'strike', 'uppercase'];
const capitalize = (str) => str.charAt(0).toUpperCase() + str.slice(1);

const state = {
  // participants, spinning, rotation, logs... belong to each wheel: see "Wheels" below
  colorPalette: 'red',
  // Sub text colors on the wheel; null = default (fill: white, stroke/glow: theme color)
  subColors: { fill: null, stroke: null, glow: null },
  subCrown: 'none', // 'none' | 'crown' (gold ♕) | 'icon' (channel sub badge image)
  subBadgeUrl: null,
  subEffects: { bounce: false, wave: false, blink: false, glitch: false, rainbow: false, gradient: false },
  subStyles: { bold: false, italic: false, underline: false, strike: false, uppercase: false },
  userShadow: { enabled: false, color: '#000000' },
  soundPack: 'original', // key of SOUND_PACKS
  wheelFontScale: 1,
  joinAccepted: false,
  joinCommand: '!join',
  themeImages: { bg: [], roulette: [] },
  rouletteImageMode: 'colors',
  playerImageMap: new Map(),
  fullWheelImageUrl: null,
  imageCache: new Map(),
  profilePhotoMap: new Map(),
  twitchApiToken: null,
  twitchApiTokenClientId: null,
};

// Overlay mode: index.html?overlay=wheel|eliminated|participants&room=XXXX
const OVERLAY_PARAMS = new URLSearchParams(location.search);
const OVERLAY_TYPE = OVERLAY_PARAMS.get('overlay');
const IS_OVERLAY = ['wheel', 'eliminated', 'participants'].includes(OVERLAY_TYPE);
const OVERLAY_SOUND = OVERLAY_PARAMS.get('sound') === '1';
const OVERLAY_MANUAL = OVERLAY_PARAMS.get('wheel') === 'manual'; // shows the manual wheel instead of the main one

// Timers that keep running in background tabs/minimized windows. Browsers
// throttle/pause setTimeout and requestAnimationFrame there, but timers
// living inside a Web Worker are not throttled. Falls back to normal timers.
const bgTimers = (() => {
  let worker = null;
  const entries = new Map();
  let nextId = 1;
  try {
    const src = 'const t=new Map();onmessage=(e)=>{const{c,id,ms,rep}=e.data;'
      + 'if(c==="set"){t.set(id,(rep?setInterval:setTimeout)(()=>{if(!rep)t.delete(id);postMessage(id)},ms))}'
      + 'else{const h=t.get(id);if(h!==undefined){clearTimeout(h);clearInterval(h);t.delete(id)}}}';
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = (e) => {
      const en = entries.get(e.data);
      if (!en) return;
      if (!en.rep) entries.delete(e.data);
      en.fn();
    };
  } catch (err) {
    worker = null;
  }
  function set(fn, ms, rep) {
    const id = nextId++;
    if (worker) {
      entries.set(id, { fn, rep });
      worker.postMessage({ c: 'set', id, ms, rep });
    } else {
      const h = (rep ? setInterval : setTimeout)(() => { if (!rep) entries.delete(id); fn(); }, ms);
      entries.set(id, { h });
    }
    return id;
  }
  function clear(id) {
    const en = entries.get(id);
    if (!en) return;
    entries.delete(id);
    if (worker) worker.postMessage({ c: 'clear', id });
    else { clearTimeout(en.h); clearInterval(en.h); }
  }
  return { timeout: (fn, ms) => set(fn, ms, false), interval: (fn, ms) => set(fn, ms, true), clear };
})();

const PLACEHOLDER_SLICE_COUNT = 8;
const WHEEL_FONT = '"DM Sans", "Segoe UI", sans-serif';
let wheelAccent = '#ffcc00'; // theme color, used by the wheel's rim

const els = {
  channelInput: document.getElementById('channelInput'),
  kickChannelInput: document.getElementById('kickChannelInput'),
  statusText: document.getElementById('statusText'),
  joinCommandInput: document.getElementById('joinCommandInput'),
  startJoinBtn: document.getElementById('startJoinBtn'),
  stopJoinBtn: document.getElementById('stopJoinBtn'),
  joinStatusText: document.getElementById('joinStatusText'),
  wheelBox: document.getElementById('wheelBox'),
  resetBtn: document.getElementById('resetBtn'),
  subsOnlyCheckbox: document.getElementById('subsOnlyCheckbox'),

  spinDurationInput: document.getElementById('spinDurationInput'),
  spinStyleSelect: document.getElementById('spinStyleSelect'),
  modeSelect: document.getElementById('modeSelect'),
  eliminationOptions: document.getElementById('eliminationOptions'),
  eliminationSubMode: document.getElementById('eliminationSubMode'),
  eliminationArrowRow: document.getElementById('eliminationArrowRow'),
  eliminationArrowCount: document.getElementById('eliminationArrowCount'),
  eliminationFinalWinnersCount: document.getElementById('eliminationFinalWinnersCount'),
  winnersOptions: document.getElementById('winnersOptions'),
  winnersSubMode: document.getElementById('winnersSubMode'),
  winnersCountInput: document.getElementById('winnersCountInput'),
  autoModeRow: document.getElementById('autoModeRow'),
  autoModeCheckbox: document.getElementById('autoModeCheckbox'),
  idleSpinCheckbox: document.getElementById('idleSpinCheckbox'),
  idleSpinSpeed: document.getElementById('idleSpinSpeed'),
  autoWaitInput: document.getElementById('autoWaitInput'),

  manualNameInput: document.getElementById('manualNameInput'),
  manualSubCheckbox: document.getElementById('manualSubCheckbox'),
  manualSubTier: document.getElementById('manualSubTier'),
  manualAddBtn: document.getElementById('manualAddBtn'),
  shuffleBtn: document.getElementById('shuffleBtn'),
  exportBtn: document.getElementById('exportBtn'),
  importBtn: document.getElementById('importBtn'),
  importExportArea: document.getElementById('importExportArea'),

  subBonusCheckbox: document.getElementById('subBonusCheckbox'),
  subBonusRow: document.getElementById('subBonusRow'),
  subExtraTier1: document.getElementById('subExtraTier1'),
  subExtraTier2: document.getElementById('subExtraTier2'),
  subExtraTier3: document.getElementById('subExtraTier3'),

  gearBtn: document.getElementById('gearBtn'),
  appearanceModal: document.getElementById('appearanceModal'),
  closeAppearanceModal: document.getElementById('closeAppearanceModal'),
  colorPaletteSelect: document.getElementById('colorPaletteSelect'),
  wheelScaleSlider: document.getElementById('wheelScaleSlider'),
  wheelFontSizeSlider: document.getElementById('wheelFontSizeSlider'),
  themeSelect: document.getElementById('themeSelect'),
  deleteThemeBtn: document.getElementById('deleteThemeBtn'),
  rouletteImageModeSelect: document.getElementById('rouletteImageModeSelect'),
  twitchClientId: document.getElementById('twitchClientId'),
  twitchClientSecret: document.getElementById('twitchClientSecret'),
  newThemeName: document.getElementById('newThemeName'),
  newThemeBgFiles: document.getElementById('newThemeBgFiles'),
  newThemeRouletteFiles: document.getElementById('newThemeRouletteFiles'),
  saveThemeBtn: document.getElementById('saveThemeBtn'),
  debugModeCheckbox: document.getElementById('debugModeCheckbox'),
  resetLayoutBtn: document.getElementById('resetLayoutBtn'),
  imagesBtn: document.getElementById('imagesBtn'),
  imagesWidget: document.getElementById('imagesWidget'),
  imagesHeader: document.getElementById('imagesHeader'),
  imagesCloseBtn: document.getElementById('imagesCloseBtn'),
  imageWinSelect: document.getElementById('imageWinSelect'),
  imagesMenu: document.getElementById('imagesMenu'),
  imagesMenuToggle: document.getElementById('imagesMenuToggle'),
  imagesTitleText: document.getElementById('imagesTitleText'),
  imageEditBox: document.getElementById('imageEditBox'),
  renameImageInput: document.getElementById('renameImageInput'),
  renameImageBtn: document.getElementById('renameImageBtn'),
  replaceImageFile: document.getElementById('replaceImageFile'),
  replaceImageBtn: document.getElementById('replaceImageBtn'),
  imageEditStatus: document.getElementById('imageEditStatus'),
  imageWinImg: document.getElementById('imageWinImg'),
  imageWinEmpty: document.getElementById('imageWinEmpty'),
  imageWinMessage: document.getElementById('imageWinMessage'),
  imageWinCreateBtn: document.getElementById('imageWinCreateBtn'),
  imageWinFile: document.getElementById('imageWinFile'),
  imageWinDrop: document.getElementById('imageWinDrop'),
  imageWinNameBox: document.getElementById('imageWinNameBox'),
  imageWinNameThumb: document.getElementById('imageWinNameThumb'),
  imageWinNameInput: document.getElementById('imageWinNameInput'),
  imageWinNameNote: document.getElementById('imageWinNameNote'),
  imageWinNameSave: document.getElementById('imageWinNameSave'),
  imageWinNameCancel: document.getElementById('imageWinNameCancel'),
  imageWinNotice: document.getElementById('imageWinNotice'),
  imagesShowCheckbox: document.getElementById('imagesShowCheckbox'),
  newImageTitle: document.getElementById('newImageTitle'),
  newImageFile: document.getElementById('newImageFile'),
  saveImagePresetBtn: document.getElementById('saveImagePresetBtn'),
  imagePresetStatus: document.getElementById('imagePresetStatus'),
  imageManageSelect: document.getElementById('imageManageSelect'),
  imageManagePreview: document.getElementById('imageManagePreview'),
  deleteImagePresetBtn: document.getElementById('deleteImagePresetBtn'),
  timerBtn: document.getElementById('timerBtn'),
  timerWidget: document.getElementById('timerWidget'),
  timerHeader: document.getElementById('timerHeader'),
  timerCloseBtn: document.getElementById('timerCloseBtn'),
  timerIdle: document.getElementById('timerIdle'),
  timerPicker: document.getElementById('timerPicker'),
  timerRun: document.getElementById('timerRun'),
  timerCustomBtn: document.getElementById('timerCustomBtn'),
  timerPickerStart: document.getElementById('timerPickerStart'),
  timerPickerCancel: document.getElementById('timerPickerCancel'),
  timerDisplay: document.getElementById('timerDisplay'),
  timerProgressBar: document.getElementById('timerProgressBar'),
  timerStatus: document.getElementById('timerStatus'),
  timerPauseBtn: document.getElementById('timerPauseBtn'),
  timerRepeatBtn: document.getElementById('timerRepeatBtn'),
  timerCancelBtn: document.getElementById('timerCancelBtn'),
  timerShowCheckbox: document.getElementById('timerShowCheckbox'),
  timerAlarmCheckbox: document.getElementById('timerAlarmCheckbox'),
  timerAlarmTestBtn: document.getElementById('timerAlarmTestBtn'),
  timerActShuffle: document.getElementById('timerActShuffle'),
  timerActCloseJoin: document.getElementById('timerActCloseJoin'),
  timerActOpenJoin: document.getElementById('timerActOpenJoin'),
  timerActSpin: document.getElementById('timerActSpin'),
  overlayStatusText: document.getElementById('overlayStatusText'),
  cmdStatusText: document.getElementById('cmdStatusText'),
  cmdPrefixInput: document.getElementById('cmdPrefixInput'),
  modCmdEnabled: document.getElementById('modCmdEnabled'),
  modCmdAllowMods: document.getElementById('modCmdAllowMods'),
  modCmdWhitelist: document.getElementById('modCmdWhitelist'),
  subFillColor: document.getElementById('subFillColor'),
  subFillReset: document.getElementById('subFillReset'),
  subFillHint: document.getElementById('subFillHint'),
  subStrokeColor: document.getElementById('subStrokeColor'),
  subStrokeReset: document.getElementById('subStrokeReset'),
  subStrokeHint: document.getElementById('subStrokeHint'),
  subGlowColor: document.getElementById('subGlowColor'),
  subGlowReset: document.getElementById('subGlowReset'),
  subGlowHint: document.getElementById('subGlowHint'),
  subCrownSelect: document.getElementById('subCrownSelect'),
  subBadgeFile: document.getElementById('subBadgeFile'),
  subBadgeTwitchBtn: document.getElementById('subBadgeTwitchBtn'),
  subBadgeClearBtn: document.getElementById('subBadgeClearBtn'),
  subBadgePreview: document.getElementById('subBadgePreview'),
  subBadgeStatus: document.getElementById('subBadgeStatus'),
  userShadowCheckbox: document.getElementById('userShadowCheckbox'),
  userShadowColor: document.getElementById('userShadowColor'),
  soundPackSelect: document.getElementById('soundPackSelect'),
  soundPreviewTick: document.getElementById('soundPreviewTick'),
  soundPreviewSelect: document.getElementById('soundPreviewSelect'),
  soundPreviewFinal: document.getElementById('soundPreviewFinal'),
};
SUB_EFFECT_KEYS.forEach((k) => {
  els[`subFx${capitalize(k)}`] = document.getElementById(`subFx${capitalize(k)}`);
});
SUB_STYLE_KEYS.forEach((k) => {
  els[`subStyle${capitalize(k)}`] = document.getElementById(`subStyle${capitalize(k)}`);
});

// --- Wheels ---
// There are two: the main one (chat) and an optional one with prizes (manual.js).
// The code below works on `state` and `els` without knowing which wheel it is: the fields
// that belong to a wheel are read from the active one. It is always the main wheel, except
// while onWheel() runs something on the other. Callbacks that run later need bindWheel().
function createWheel(ids) {
  const nodes = {};
  Object.entries(ids).forEach(([k, id]) => { nodes[k] = document.getElementById(id); });
  return {
    els: nodes,
    ctx: nodes.wheelCanvas.getContext('2d'),
    visible: true,
    idleResumeAt: 0,
    idleRamp: 0,
    state: {
      participants: [],
      recentOrder: [], // unique participant names in the order they joined (oldest first)
      subNames: new Set(),
      // Lowercase name -> 'twitch' | 'kick' | 'tiktok', for people who joined from chat
      participantPlatform: new Map(),
      spinning: false,
      animating: false,
      rotation: 0,
      eliminatedLog: [],
      winnersLog: [],
      winnersBase: 0, // entries of winnersLog that come from the normal mode
      autoTimer: null,
      // Map of name -> % set by hand (chances.js). null = every slot has the same chance
      pins: null,
      sparePins: new Map(), // what was typed, while the percentages are off
      byUnit: true, // without a % of their own, someone with more slots gets more
      // What the wheel shows from the start of a spin until its list changes (see currentResult)
      result: null,
    },
  };
}
const mainWheel = createWheel({
  wheelCanvas: 'wheelCanvas',
  winnerText: 'winnerText',
  modeStatus: 'modeStatus',
  participantCount: 'participantCount',
  participantList: 'participantList',
  eliminatedLogList: 'eliminatedLogList',
  winnersLogList: 'winnersLogList',
  shareNote: 'shareNote',
});
const manualWheel = createWheel({
  wheelCanvas: 'mwCanvas',
  winnerText: 'mwWinnerText',
  modeStatus: 'mwModeStatus',
  participantCount: 'mwCount',
  participantList: 'mwList',
  eliminatedLogList: 'mwEliminatedList',
  winnersLogList: 'mwWinnersList',
  shareNote: 'mwShareNote',
});
manualWheel.visible = false;
manualWheel.state.pins = new Map();
manualWheel.state.byUnit = false;
const WHEELS = [mainWheel, manualWheel];
let activeWheel = mainWheel;
let ctx = mainWheel.ctx;

function onWheel(wheel, fn) {
  const previous = activeWheel;
  activeWheel = wheel;
  ctx = wheel.ctx;
  try {
    return fn();
  } finally {
    activeWheel = previous;
    ctx = previous.ctx;
  }
}
function bindWheel(fn) {
  const wheel = activeWheel;
  return (...args) => onWheel(wheel, () => fn(...args));
}
Object.keys(mainWheel.state).forEach((k) => {
  Object.defineProperty(state, k, {
    get: () => activeWheel.state[k],
    set: (value) => { activeWheel.state[k] = value; },
  });
});
Object.keys(mainWheel.els).forEach((k) => {
  Object.defineProperty(els, k, { get: () => activeWheel.els[k] });
});

// Two tones per palette, [h, s, l], that alternate around the wheel: a deep one and a lighter
// one, saturated enough not to look dull and dark enough not to glare
const PALETTE_TONES = {
  red: [[357, 80, 41], [5, 86, 53]],
  pink: [[325, 72, 48], [333, 84, 63]],
  purple: [[264, 64, 48], [274, 74, 62]],
  blue: [[220, 76, 46], [210, 84, 57]],
  cyan: [[195, 86, 36], [187, 78, 46]],
  green: [[152, 74, 30], [143, 62, 43]],
  yellow: [[34, 90, 48], [45, 94, 56]],
  gray: [[250, 6, 36], [250, 6, 55]],
  black: [[255, 10, 10], [255, 9, 21]],
};
// Rainbow: each hue has its own strength, since yellows and greens glare long before blues do
const RAINBOW_TONES = [
  [0, 80, 51], [25, 88, 53], [45, 92, 53], [80, 64, 45], [140, 62, 41], [175, 74, 39],
  [200, 82, 46], [222, 78, 57], [255, 70, 61], [285, 62, 55], [325, 74, 56], [360, 80, 51],
];

function slicePaint(index, count) {
  let tone;
  if (state.colorPalette === 'rainbow') {
    const h = (index * 360) / count;
    const k = RAINBOW_TONES.findIndex((stop) => stop[0] > h);
    const [from, to] = [RAINBOW_TONES[k - 1], RAINBOW_TONES[k]];
    const f = (h - from[0]) / (to[0] - from[0]);
    tone = [h, from[1] + (to[1] - from[1]) * f, from[2] + (to[2] - from[2]) * f];
  } else {
    const [deep, light] = PALETTE_TONES[state.colorPalette] || PALETTE_TONES.red;
    tone = index % 2 ? light : deep;
    // With an odd number, the last slice touches the first: it takes the tone in between
    if (count > 1 && count % 2 && index === count - 1) {
      const turn = ((light[0] - deep[0] + 540) % 360) - 180;
      tone = [(deep[0] + turn / 2 + 360) % 360, (deep[1] + light[1]) / 2, (deep[2] + light[2]) / 2];
    }
  }
  const [h, sat, l] = tone;
  return { h, s: sat, l, color: `hsl(${h}, ${sat}%, ${l}%)`, edge: state.colorPalette === 'black' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.38)' };
}

// Relative luminance (0..1) of an hsl color: decides between dark and white text on a slice
function lumaOf(h, s, l) {
  const sat = s / 100;
  const lig = l / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return lig - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(f(0)) + 0.7152 * lin(f(8)) + 0.0722 * lin(f(4));
}

function getSliceColor(index, count) {
  return slicePaint(index, count).color;
}

// --- i18n ---
let strings = {};
async function loadStrings() {
  const response = await fetch('i18n/es.json', { cache: 'no-store' });
  strings = await response.json();
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (strings[key]) el.textContent = strings[key];
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (strings[key]) el.setAttribute('placeholder', strings[key]);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (strings[key]) el.setAttribute('title', strings[key]);
  });
  // Texts that CSS shows through attr(): the idle hint of the banner and "nothing yet" in the logs
  ['idle', 'empty'].forEach((name) => {
    document.querySelectorAll(`[data-i18n-${name}]`).forEach((el) => {
      const key = el.getAttribute(`data-i18n-${name}`);
      if (strings[key]) el.dataset[name] = strings[key];
    });
  });
  if (typeof syncSwitches === 'function') syncSwitches();
}

function t(key, vars = {}) {
  let text = strings[key] || key;
  Object.keys(vars).forEach((k) => {
    text = text.replace(`{${k}}`, vars[k]);
  });
  return text;
}

// --- Settings helpers ---
function getSettings() {
  return {
    spinDurationMs: Math.max(1, Number(els.spinDurationInput.value) || 4) * 1000,
    mode: activeWheel === manualWheel ? 'normal' : els.modeSelect.value, // the prize wheel gives one prize per spin
    eliminationSubMode: els.eliminationSubMode.value,
    eliminationArrowCount: Math.max(2, Number(els.eliminationArrowCount.value) || 2),
    eliminationFinalWinnersCount: Math.max(1, Number(els.eliminationFinalWinnersCount.value) || 1),
    winnersSubMode: els.winnersSubMode.value,
    winnersCount: Math.max(2, Number(els.winnersCountInput.value) || 2),
    autoMode: els.autoModeCheckbox.checked,
    autoWaitMs: Math.max(0, Number(els.autoWaitInput.value) || 0) * 1000,
    subBonusEnabled: els.subBonusCheckbox.checked,
    subExtra: {
      1: Math.max(0, Number(els.subExtraTier1.value) || 0),
      2: Math.max(0, Number(els.subExtraTier2.value) || 0),
      3: Math.max(0, Number(els.subExtraTier3.value) || 0),
    },
  };
}

function pointerCountForCurrentSettings() {
  const s = getSettings();
  // Only the places left by winners who did not answer are drawn again
  if (extras && extras.respinCount && activeWheel === mainWheel && s.mode === 'winners') return Math.min(extras.respinCount, Math.max(1, state.participants.length));
  if (s.mode === 'elimination' && s.eliminationSubMode === 'multiple') {
    const maxRemovable = Math.max(1, state.participants.length - s.eliminationFinalWinnersCount);
    return Math.min(s.eliminationArrowCount, maxRemovable, Math.max(1, state.participants.length));
  }
  if (s.mode === 'winners' && s.winnersSubMode === 'simultaneous') {
    return Math.min(s.winnersCount, Math.max(1, state.participants.length));
  }
  return 1;
}

function updateSettingsVisibility() {
  const mode = els.modeSelect.value;
  els.eliminationOptions.classList.toggle('hidden', mode !== 'elimination');
  els.winnersOptions.classList.toggle('hidden', mode !== 'winners');

  const isMultipleElimination = mode === 'elimination' && els.eliminationSubMode.value === 'multiple';
  els.eliminationArrowRow.classList.toggle('hidden', !isMultipleElimination);

  const canAuto = mode === 'elimination' || (mode === 'winners' && els.winnersSubMode.value === 'sequential');
  els.autoModeRow.classList.toggle('hidden', !canAuto);
  const autoSwitch = document.getElementById('autoSwitch');
  if (autoSwitch) autoSwitch.classList.toggle('hidden', !canAuto);
  els.subBonusRow.classList.toggle('hidden', !els.subBonusCheckbox.checked);
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
  syncPaletteSwatches();
  syncRangeValues();

  drawWheel();
}

[els.modeSelect, els.eliminationSubMode, els.winnersSubMode, els.subBonusCheckbox].forEach((el) => {
  el.addEventListener('change', updateSettingsVisibility);
});

// Segmented mode control: the (hidden) select stays the source of truth
document.querySelectorAll('#modeSeg button').forEach((b) => {
  b.addEventListener('click', () => {
    els.modeSelect.value = b.dataset.m;
    els.modeSelect.dispatchEvent(new Event('change'));
  });
});

els.manualSubCheckbox.addEventListener('change', () => {
  els.manualSubTier.classList.toggle('hidden', !els.manualSubCheckbox.checked);
});

[els.eliminationArrowCount, els.eliminationFinalWinnersCount, els.winnersCountInput].forEach((el) => {
  el.addEventListener('input', () => drawWheel());
});

// The canvas has a margin around the wheel for the selection arrows (30px at 100%): 560 / 2 - 30 = 250 = wheel radius
const WHEEL_BASE_SIZE = 560;
const WHEEL_RADIUS_RATIO = 250 / 280;
// Canvas pixels per CSS pixel, so that names and edges stay sharp. A crowded wheel goes back
// to 1, or it would not turn smoothly
const SHARP_DENSITY = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
const SHARP_MAX_SLICES = 120;
let wheelDensity = 1; // of the wheel being painted
let wheelSize = WHEEL_BASE_SIZE; // CSS pixels

function applyWheelScale(scaleValue) {
  wheelSize = Math.round(WHEEL_BASE_SIZE * (scaleValue / 100));
  WHEELS.forEach(({ els: { wheelCanvas } }) => wheelCanvas.style.setProperty('--wheel-size', `${wheelSize}px`));
  drawWheel();
  refreshLayoutMetrics();
}

els.wheelScaleSlider.addEventListener('input', () => {
  applyWheelScale(els.wheelScaleSlider.value);
});

els.wheelFontSizeSlider.addEventListener('input', () => {
  state.wheelFontScale = els.wheelFontSizeSlider.value / 100;
  drawWheel();
});

// --- Participants list ---
function createSubBadgeElement() {
  if (state.subCrown === 'none') return null;
  if (state.subCrown === 'icon' && state.subBadgeUrl) {
    const img = document.createElement('img');
    img.className = 'sub-badge-img';
    img.src = state.subBadgeUrl;
    img.alt = '';
    return img;
  }
  const crown = document.createElement('span');
  crown.className = 'sub-crown';
  crown.textContent = '\u2655';
  return crown;
}

// Keeps recentOrder in step with state.participants: names that left are dropped
// and names that are new are appended (newest last). The list shows it reversed,
// so the most recent participant is always on top, whatever order the wheel has
// (e.g. after shuffling).
function syncRecentOrder() {
  const present = new Set(state.participants);
  const seen = new Set();
  const order = [];
  state.recentOrder.forEach((name) => {
    if (present.has(name) && !seen.has(name)) {
      seen.add(name);
      order.push(name);
    }
  });
  state.participants.forEach((name) => {
    if (!seen.has(name)) {
      seen.add(name);
      order.push(name);
    }
  });
  state.recentOrder = order;
}

// Where each participant of this draw joined from (only the ones that came from a chat)
function platformsInDraw() {
  const out = {};
  [...state.participants, ...state.eliminatedLog, ...state.winnersLog].forEach((n) => {
    const p = state.participantPlatform.get(n.toLowerCase());
    if (p) out[n.toLowerCase()] = p;
  });
  return out;
}

const PLATFORM_NAMES = { twitch: 'Twitch', kick: 'Kick', tiktok: 'TikTok' };
const PLATFORM_ICONS = {
  twitch: '<path d="M3 2h11v7l-3 3H8l-2 2v-2H3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M7.5 5v3M10.5 5v3" stroke="currentColor" stroke-width="1.6"/>',
  kick: '<path d="M3 2h4v4h2V4h2V2h3v4h-2v1.5h-2v1h2V10h2v4h-3v-2H9v-2H7v4H3z" fill="currentColor"/>',
  tiktok: '<path d="M9 2v8.2a2.6 2.6 0 1 1-2.6-2.6M9 2c.3 2 1.8 3.4 4 3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
};
function createPlatformIcon(name) {
  const platform = state.participantPlatform.get(name.toLowerCase());
  if (!PLATFORM_ICONS[platform]) return null;
  const span = document.createElement('span');
  span.className = `platform platform-${platform}`;
  span.title = PLATFORM_NAMES[platform];
  span.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" role="img" aria-label="${PLATFORM_NAMES[platform]}">${PLATFORM_ICONS[platform]}</svg>`;
  return span;
}

// For changes that affect how both lists look
function renderAllParticipants() {
  WHEELS.forEach((wheel) => onWheel(wheel, renderParticipants));
}

function renderParticipants() {
  syncRecentOrder();
  if (activeWheel === manualWheel) {
    renderPrizes(); // manual.js
    saveState();
    return;
  }
  keepShareEdit(renderPeople); // chances.js
  saveState();
}

function renderPeople() {
  els.participantCount.textContent = t('slotsCount', { n: state.participants.length });
  els.participantList.innerHTML = '';
  els.shareNote.textContent = '';
  if (state.participants.length === 0) {
    if (!IS_OVERLAY) {
      const li = document.createElement('li');
      li.className = 'empty-row';
      li.textContent = t('empty');
      els.participantList.appendChild(li);
    }
    return;
  }

  // Group by name for display only (×N badge). The wheel and shuffle still
  // use the full flat state.participants array, so every extra slot spins
  // and can be won/eliminated independently.
  const counts = new Map();
  state.participants.forEach((name) => counts.set(name, (counts.get(name) || 0) + 1));
  const shares = state.pins && IS_OVERLAY ? displayShares() : null;

  [...state.recentOrder].reverse().forEach((name) => {
    const count = counts.get(name);
    const li = document.createElement('li');

    const nameWrap = document.createElement('span');
    nameWrap.className = 'name-wrap';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'full-name';
    nameSpan.textContent = name;
    nameSpan.title = name;
    if (state.subNames.has(name)) {
      nameSpan.classList.add('sub-name');
      const subBadge = createSubBadgeElement();
      if (subBadge) nameWrap.appendChild(subBadge);
    }
    const platform = createPlatformIcon(name);
    if (platform) nameWrap.appendChild(platform);
    nameWrap.appendChild(nameSpan);
    if (extras && extras.isExcluded(name)) {
      li.classList.add('excluded');
      li.title = t('alreadyWon');
    }

    if (count > 1) {
      const badge = document.createElement('span');
      badge.className = 'count-badge';
      badge.textContent = `×${count}`;
      nameWrap.appendChild(badge);
    }
    li.appendChild(nameWrap);
    if (shares) {
      const share = document.createElement('span');
      share.textContent = `${shares.get(name)} %`;
      li.appendChild(share);
    } else if (state.pins) {
      li.appendChild(shareField(name, counts.size < 2));
    }

    const actions = document.createElement('span');
    actions.className = 'actions';

    const isSub = state.subNames.has(name);
    const subBtn = document.createElement('button');
    subBtn.className = `sub-btn${isSub ? ' active' : ''}`;
    subBtn.textContent = '\u2655';
    subBtn.title = t(isSub ? 'removeSubTitle' : 'makeSubTitle');
    subBtn.addEventListener('click', bindWheel(() => toggleSubByName(name)));
    actions.appendChild(subBtn);

    const dupBtn = document.createElement('button');
    dupBtn.className = 'dup-btn';
    dupBtn.textContent = '+';
    dupBtn.title = t('duplicateTitle');
    dupBtn.addEventListener('click', bindWheel(() => duplicateParticipantByName(name)));
    actions.appendChild(dupBtn);

    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove-btn';
    removeBtn.textContent = '×';
    removeBtn.title = t('removeTitle');
    removeBtn.addEventListener('click', bindWheel(() => removeParticipantByName(name)));
    actions.appendChild(removeBtn);

    li.appendChild(actions);
    els.participantList.appendChild(li);
  });
  if (state.pins && !shares) paintShares();
}

// Someone who is gone for good does not keep a percentage for when they come back
function forgetShare(name) {
  if (state.participants.includes(name) || state.eliminatedLog.includes(name)) return;
  [state.pins, state.sparePins].forEach((pins) => { if (pins) pins.delete(name); });
}

// Marks/unmarks a participant as sub (applies to all of their slots on the wheel)
function toggleSubByName(name) {
  if (state.subNames.has(name)) state.subNames.delete(name);
  else state.subNames.add(name);
  renderParticipants();
  drawWheel();
}

function duplicateParticipantByName(name) {
  const lastIndex = state.participants.lastIndexOf(name);
  state.participants.splice(lastIndex + 1, 0, name);
  renderParticipants();
  drawWheel();
}

function removeParticipantByName(name) {
  const index = state.participants.indexOf(name);
  if (index === -1) return;
  state.participants.splice(index, 1);
  if (!state.participants.includes(name)) state.subNames.delete(name);
  forgetShare(name);
  renderParticipants();
  drawWheel();
}

// Twitch chat join: one entry per person, plus sub bonus extras applied at once
function addParticipant(username, subTier) {
  if (!username) return;
  if (hasParticipant(username)) return;
  if (subTier > 0) state.subNames.add(username);
  const settings = getSettings();
  let copies = 1;
  if (settings.subBonusEnabled && subTier > 0) {
    copies += settings.subExtra[subTier] || 0;
  }
  for (let i = 0; i < copies; i += 1) {
    state.participants.push(username);
  }
  requestParticipantsRender();
}

// Joins can arrive in bursts (hundreds of chatters typing !join at once) and each
// full list + wheel rebuild gets slower as the crowd grows. The first join renders
// right away; the ones that follow within PARTICIPANTS_FLUSH_MS are batched into a
// single render, so a burst costs a handful of rebuilds instead of one per join.
const PARTICIPANTS_FLUSH_MS = 80;
let participantsFlushTimer = null;
let participantsFlushDirty = false;

function requestParticipantsRender() {
  if (participantsFlushTimer !== null) {
    participantsFlushDirty = true;
    return;
  }
  renderParticipants();
  drawWheel();
  participantsFlushTimer = bgTimers.timeout(() => {
    participantsFlushTimer = null;
    if (participantsFlushDirty) {
      participantsFlushDirty = false;
      requestParticipantsRender();
    }
  }, PARTICIPANTS_FLUSH_MS);
}

// Renders any batched joins right now
function flushParticipantsRender() {
  if (participantsFlushTimer !== null) {
    bgTimers.clear(participantsFlushTimer);
    participantsFlushTimer = null;
  }
  if (participantsFlushDirty) {
    participantsFlushDirty = false;
    renderParticipants();
    drawWheel();
  }
}

// Manual add: allows duplicates on purpose, so sub-bonus extra entries work
function addManualParticipant(name, isSub, tier, share = '') {
  if (!name) return;
  if (isSub) state.subNames.add(name);
  const settings = getSettings();
  let copies = 1;
  if (settings.subBonusEnabled && isSub) {
    copies += settings.subExtra[tier] || 0;
  }
  for (let i = 0; i < copies; i += 1) {
    state.participants.push(name);
  }
  if (state.pins && share !== '') addShare(name, Number(share));
  renderParticipants();
  drawWheel();
}

function shuffleParticipants() {
  for (let i = state.participants.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.participants[i], state.participants[j]] = [state.participants[j], state.participants[i]];
  }
  renderParticipants();
  drawWheel();
}

// Puts one eliminated entry back on the wheel (one slot)
function returnEliminated(index) {
  if (state.animating) return;
  const [name] = state.eliminatedLog.splice(index, 1);
  if (name === undefined) return;
  state.participants.push(name);
  const left = new Set(state.participants).size;
  if (state.spinning && left > getSettings().eliminationFinalWinnersCount) {
    state.spinning = false;
    els.winnerText.textContent = '';
  }
  els.modeStatus.textContent = t('returned', { name });
  renderParticipants();
  renderLogs();
  drawWheel();
}

function renderLogs() {
  els.eliminatedLogList.innerHTML = '';
  [...state.eliminatedLog].reverse().forEach((name, i) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'full-name';
    label.textContent = name;
    li.appendChild(label);
    if (!IS_OVERLAY) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'back-btn';
      back.textContent = '↩';
      back.title = t('returnTitle', { name });
      back.setAttribute('aria-label', back.title);
      back.addEventListener('click', bindWheel(() => returnEliminated(state.eliminatedLog.length - 1 - i)));
      li.appendChild(back);
    }
    els.eliminatedLogList.appendChild(li);
  });

  els.winnersLogList.innerHTML = '';
  state.winnersLog.forEach((name) => {
    const li = document.createElement('li');
    li.textContent = name;
    els.winnersLogList.appendChild(li);
  });
  queueOverlaySync();
}

function getLoadedImage(url) {
  if (!url) return null;
  const cached = state.imageCache.get(url);
  if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
  const img = new Image();
  img.onload = () => drawWheel();
  img.src = url;
  state.imageCache.set(url, img);
  return null;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function getPlayerImage(name) {
  if (state.playerImageMap.has(name)) return state.playerImageMap.get(name);
  const images = state.themeImages.roulette;
  const url = images && images.length > 0 ? pickRandom(images) : null;
  state.playerImageMap.set(name, url);
  return url;
}

// --- Twitch profile photos (Helix API) ---
// Uses the user's own Client ID/Secret (entered by them, stored only in this
// browser's localStorage) to fetch real Twitch avatars. Only resolves for
// names that match an actual Twitch login exactly (case-insensitive) —
// localized display names that differ from the login won't match.
const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const TWITCH_USERS_URL = 'https://api.twitch.tv/helix/users';

async function getTwitchAppToken(clientId, clientSecret) {
  if (state.twitchApiToken && state.twitchApiTokenClientId === clientId) {
    return state.twitchApiToken;
  }
  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'client_credentials',
  });
  const res = await fetch(`${TWITCH_TOKEN_URL}?${params.toString()}`, { method: 'POST' });
  if (!res.ok) throw new Error('twitch-token-request-failed');
  const data = await res.json();
  state.twitchApiToken = data.access_token;
  state.twitchApiTokenClientId = clientId;
  return state.twitchApiToken;
}

let profilePhotoFetchInFlight = false;

async function fetchProfilePhotos(names) {
  if (profilePhotoFetchInFlight) return;
  const clientId = els.twitchClientId.value.trim();
  const clientSecret = els.twitchClientSecret.value.trim();
  if (!clientId || !clientSecret) return;

  const logins = [...new Set(names.map((n) => n.toLowerCase()))].filter(
    // The same name on Kick or TikTok can be someone else on Twitch
    (n) => !state.profilePhotoMap.has(n) && ['twitch', undefined].includes(state.participantPlatform.get(n))
  );
  if (logins.length === 0) return;

  profilePhotoFetchInFlight = true;
  try {
    const token = await getTwitchAppToken(clientId, clientSecret);
    for (let i = 0; i < logins.length; i += 100) {
      const chunk = logins.slice(i, i + 100);
      const params = chunk.map((login) => `login=${encodeURIComponent(login)}`).join('&');
      const res = await fetch(`${TWITCH_USERS_URL}?${params}`, {
        headers: { 'Client-Id': clientId, Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('twitch-users-request-failed');
      const data = await res.json();
      (data.data || []).forEach((u) => {
        state.profilePhotoMap.set(u.login, u.profile_image_url);
      });
      chunk.forEach((login) => {
        if (!state.profilePhotoMap.has(login)) state.profilePhotoMap.set(login, null);
      });
    }
    profilePhotoFetchInFlight = false; // drawing may ask for the names of the other wheel
    drawWheel();
  } catch (err) {
    console.error('Twitch profile photo fetch failed:', err);
  } finally {
    profilePhotoFetchInFlight = false;
  }
}

function getProfilePhotoImage(name) {
  const key = name.toLowerCase();
  if (!state.profilePhotoMap.has(key)) {
    fetchProfilePhotos([...new Set(state.participants)]);
    return null;
  }
  return state.profilePhotoMap.get(key);
}

function loadTwitchCredentials() {
  els.twitchClientId.value = localStorage.getItem('htz_twitch_client_id') || '';
  els.twitchClientSecret.value = localStorage.getItem('htz_twitch_client_secret') || '';
}

els.twitchClientId.addEventListener('change', () => {
  localStorage.setItem('htz_twitch_client_id', els.twitchClientId.value.trim());
  state.twitchApiToken = null;
});

els.twitchClientSecret.addEventListener('change', () => {
  localStorage.setItem('htz_twitch_client_secret', els.twitchClientSecret.value.trim());
  state.twitchApiToken = null;
});

// --- Wheel drawing ---
// Redraws every wheel on screen. The animation loops use paintWheel() for just their own.
function drawWheel() {
  WHEELS.forEach((wheel) => { if (wheel.visible) onWheel(wheel, paintWheel); });
}

function paintWheel() {
  subStyleKeyCached = null; // colors/styles may have changed since the last frame
  const slots = wheelSlots();
  wheelDensity = slots.length > SHARP_MAX_SLICES ? 1 : SHARP_DENSITY;
  const canvas = els.wheelCanvas;
  const pixels = Math.round(wheelSize * wheelDensity);
  if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
  const width = wheelSize;
  const height = wheelSize;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(cx, cy) * WHEEL_RADIUS_RATIO;

  ctx.setTransform(wheelDensity, 0, 0, wheelDensity, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const count = slots.length;

  drawRim(cx, cy, radius);

  if (count === 0) {
    drawColorSlices(cx, cy, radius, PLACEHOLDER_SLICE_COUNT, []);
    drawHub(cx, cy, radius);
    drawPointers(cx, cy, radius);
    return;
  }

  const mode = state.rouletteImageMode;
  if (mode === 'full-wheel' && state.fullWheelImageUrl) {
    drawFullWheelImage(cx, cy, radius, count);
    drawGloss(cx, cy, radius);
  } else if (mode === 'per-player') {
    drawAvatarSlices(cx, cy, radius, count, getPlayerImage);
  } else if (mode === 'profile-photos') {
    drawAvatarSlices(cx, cy, radius, count, getProfilePhotoImage);
  } else {
    drawColorSlices(cx, cy, radius, count, slots);
  }

  drawHub(cx, cy, radius);
  drawPointers(cx, cy, radius);
  updateEffectsLoop();
}

// --- Satin finish: volume from gradients. The light comes from the top left and does not turn ---
function linearLight(radius, ...stops) {
  const g = ctx.createLinearGradient(-radius * 0.5, -radius, radius * 0.5, radius);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  return g;
}
function radialLight(radius, ...stops) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  return g;
}
const steel = (radius) => linearLight(radius, [0, '#6d6a7c'], [0.35, '#2b2836'], [0.65, '#17151f'], [1, '#4b4858']);
function fillDisc(radius, fill) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}
function strokeDisc(radius, width, color) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}
// Canvas shadows ignore the scale of the canvas, so it has to be added by hand
function dropShadow(g, color, blur, offsetY = 0) {
  const m = g.getTransform();
  const scale = Math.hypot(m.a, m.b);
  g.shadowColor = color;
  g.shadowBlur = blur * scale;
  g.shadowOffsetY = offsetY * scale;
}

// The rim, the light and the hub never turn: they are drawn once and then copied on every frame
const wheelLayers = new Map();
function drawLayer(name, cx, cy, reach, draw) {
  const key = `${name}|${reach}|${wheelAccent}|${wheelDensity}`;
  let layer = wheelLayers.get(key);
  if (!layer) {
    if (wheelLayers.size > 12) wheelLayers.clear(); // left over from other sizes or palettes
    layer = document.createElement('canvas');
    layer.width = layer.height = Math.ceil(reach * 2 * wheelDensity);
    const target = ctx;
    ctx = layer.getContext('2d');
    ctx.setTransform(wheelDensity, 0, 0, wheelDensity, reach * wheelDensity, reach * wheelDensity);
    draw();
    ctx = target;
    wheelLayers.set(key, layer);
  }
  ctx.drawImage(layer, cx - reach, cy - reach, layer.width / wheelDensity, layer.height / wheelDensity);
}

// Dark metal ring with a thin line of the theme color. It lives in the canvas margin that is
// reserved for the arrows.
function drawRim(cx, cy, radius) {
  const k = radius / POINTER_REF_RADIUS;
  drawLayer('rim', cx, cy, radius / WHEEL_RADIUS_RATIO, () => {
    ctx.save();
    dropShadow(ctx, 'rgba(0, 0, 0, 0.6)', 9 * k, 2 * k);
    fillDisc(radius + 20 * k, steel(radius));
    ctx.restore();
    strokeDisc(radius + 19.5 * k, 1, 'rgba(255, 255, 255, 0.22)');
    fillDisc(radius + 7 * k, '#0c0a13');
    strokeDisc(radius + 5 * k, Math.max(1, 1.5 * k), wheelAccent);
  });
}

// Soft light over the slices
function drawGloss(cx, cy, radius) {
  drawLayer('gloss', cx, cy, radius, () => {
    fillDisc(radius, linearLight(radius, [0, 'rgba(255, 255, 255, 0.10)'], [0.45, 'rgba(255, 255, 255, 0)'], [1, 'rgba(0, 0, 0, 0.12)']));
    fillDisc(radius, radialLight(radius, [0, 'rgba(0, 0, 0, 0)'], [0.92, 'rgba(0, 0, 0, 0)'], [1, 'rgba(0, 0, 0, 0.3)']));
  });
}

// Cuts a name with "…" so that it never reaches the hub (measured once per font and width)
const fitCache = new Map();
function fitWheelName(name, max) {
  const key = `${ctx.font}|${Math.round(max)}|${name}`;
  if (fitCache.has(key)) return fitCache.get(key);
  let out = name;
  const chars = [...name];
  while (chars.length > 1 && ctx.measureText(out).width > max) {
    chars.pop();
    out = `${chars.join('')}…`;
  }
  if (fitCache.size > 2000) fitCache.clear();
  fitCache.set(key, out);
  return out;
}

function drawHub(cx, cy, radius) {
  const k = radius / POINTER_REF_RADIUS;
  drawLayer('hub', cx, cy, 44 * k, () => {
    ctx.save();
    dropShadow(ctx, 'rgba(0, 0, 0, 0.6)', 10 * k, 3 * k);
    fillDisc(28 * k, steel(28 * k));
    ctx.restore();
    fillDisc(20 * k, linearLight(20 * k, [0, '#1a1723'], [1, '#34303f']));
    strokeDisc(20 * k, Math.max(1, 1.5 * k), wheelAccent);
  });
}

// Normal users' wheel text: white, with an optional drop shadow.
// (Canvas shadow offsets are in screen space, so the "light" stays fixed while the wheel spins.)
function drawUserText(text, x, y, fontSize, color = '#fff') {
  ctx.fillStyle = color;
  if (!state.userShadow.enabled) {
    if (color === '#fff' && wheelDensity > 1) { // a plain dark copy: blurred shadows are slow with many names
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillText(text, x, y + 1.2);
      ctx.fillStyle = color;
    }
    ctx.fillText(text, x, y);
    return;
  }
  const offset = Math.max(1.5, fontSize * 0.1) * wheelDensity;
  if (state.participants.length > 80) {
    // Crowded wheel: a blurred shadow per name is too slow, so draw a plain dark copy
    // shifted in screen space (the offset is rotated into the text's own frame).
    const m = ctx.getTransform();
    const det = m.a * m.d - m.b * m.c || 1;
    const lx = (m.d * offset - m.c * offset) / det;
    const ly = (-m.b * offset + m.a * offset) / det;
    ctx.fillStyle = state.userShadow.color;
    ctx.fillText(text, x + lx, y + ly);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    return;
  }
  ctx.save();
  ctx.shadowColor = state.userShadow.color;
  ctx.shadowBlur = Math.max(3, fontSize * 0.25) * wheelDensity;
  ctx.shadowOffsetX = offset;
  ctx.shadowOffsetY = offset;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// The glow of sub names would otherwise spill past the edge of the wheel
function clipToWheelDisc(radius) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.clip();
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(a, b, amount) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * amount));
}

// Animated-gradient color built from the theme's own color: p in 0..1 goes
// from a light tint of the theme color to white. It never goes darker than the
// tint, so the fill always contrasts with the theme-colored outline and glow.
function themeGradientColor(p) {
  const base = hexToRgb(getSubNeonColor());
  const rgb = mixRgb(base, [255, 255, 255], 0.3 + 0.7 * p);
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function pseudoRandom(n) {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
}

function subFontString(fontSize) {
  const st = state.subStyles;
  return `${st.italic ? 'italic ' : ''}${st.bold ? 'bold ' : ''}${fontSize}px ${WHEEL_FONT}`;
}

const NO_EFFECTS = { bounce: false, wave: false, blink: false, glitch: false, rainbow: false, gradient: false };

// Measures a sub's name and badge (gold crown or channel sub icon) with context g
function layoutSubText(g, name, fontSize) {
  const text = state.subStyles.uppercase ? name.toUpperCase() : name;
  g.font = subFontString(fontSize);
  let badge = null;
  if (state.subCrown === 'crown') {
    badge = { kind: 'crown' };
  } else if (state.subCrown === 'icon') {
    const img = getLoadedImage(state.subBadgeUrl);
    if (img) badge = { kind: 'image', img };
    else if (!state.subBadgeUrl) badge = { kind: 'crown' }; // no icon configured: fall back to the crown
  }
  const crownFont = `${Math.round(fontSize * 1.15)}px ${WHEEL_FONT}`;
  let badgeSize = 0;
  if (badge && badge.kind === 'image') {
    badgeSize = fontSize * 1.15;
  } else if (badge) {
    g.font = crownFont;
    badgeSize = g.measureText('\u2655').width;
    g.font = subFontString(fontSize);
  }
  const badgeW = badge ? badgeSize + fontSize * 0.25 : 0;
  return { text, badge, badgeSize, badgeW, crownFont, textW: g.measureText(text).width };
}

// Draws a sub's name on context g: optional badge, then the name with an outline +
// glow + fill (each with its own color), font styles and animated effects.
// `slot` is the wheel position, used so the effects are not all in sync.
// opts.staticOnly ignores the animated effects (used to build cached sprites);
// opts.lite uses a cheaper glow (one pass, smaller blur) for crowded wheels.
function renderSubText(g, name, x, y, fontSize, slot, opts = {}) {
  const m = g.getTransform();
  const shadowScale = Math.hypot(m.a, m.b); // shadows ignore the scale of the canvas
  const fx = opts.staticOnly ? NO_EFFECTS : state.subEffects;
  const st = state.subStyles;
  const time = performance.now() / 1000;
  const phase = slot * 0.9;

  g.save();
  g.textAlign = 'left';
  g.lineJoin = 'round';
  g.miterLimit = 2;

  const { text, badge, badgeSize, badgeW, crownFont, textW } = layoutSubText(g, name, fontSize);
  const startX = x - badgeW - textW;
  const textX = startX + badgeW;

  const chars = [...text];
  const perChar = fx.wave || fx.rainbow || fx.gradient;
  const charX = perChar ? chars.map((_, i) => g.measureText(chars.slice(0, i).join('')).width) : null;
  const waveY = (i) => (fx.wave ? Math.sin(time * 4 + i * 0.7 + phase) * fontSize * 0.2 : 0);
  const rainbow = (i) => `hsl(${Math.floor((time * 140 + i * 35 + phase * 40) % 360)}, 100%, 60%)`;
  // Gradient: a band of light flowing through the letters, in the theme's color
  const gradient = (i) => themeGradientColor(0.5 + 0.5 * Math.sin(time * 2.4 - i * 0.55 + phase));
  const fillColor = (i) => {
    if (fx.rainbow) return rainbow(i); // rainbow wins if both are on
    if (fx.gradient) return gradient(i);
    return getSubFillColor();
  };

  const baseY = y + (fx.bounce ? -Math.abs(Math.sin(time * 5 + phase)) * fontSize * 0.4 : 0);
  g.globalAlpha *= fx.blink && Math.sin(time * 6 + phase) <= -0.2 ? 0.15 : 1;

  const strokeText = (ox, oy) => {
    if (!perChar) g.strokeText(text, textX + ox, baseY + oy);
    else chars.forEach((ch, i) => g.strokeText(ch, textX + ox + charX[i], baseY + oy + waveY(i)));
  };
  const fillText = (ox, oy, colorAt) => {
    if (!perChar) {
      g.fillStyle = colorAt(0);
      g.fillText(text, textX + ox, baseY + oy);
    } else {
      chars.forEach((ch, i) => {
        g.fillStyle = colorAt(i);
        g.fillText(ch, textX + ox + charX[i], baseY + oy + waveY(i));
      });
    }
  };

  // Glitch: short bursts with cyan/magenta ghost copies and a small jitter
  const glitching = fx.glitch && (time * 1000 + slot * 350) % 1700 < 220;
  let mx = 0;
  let my = 0;
  let ghostDx = 0;
  if (glitching) {
    const seed = Math.floor(time * 30) + slot * 17;
    const gx = (pseudoRandom(seed) - 0.5) * fontSize * 0.5;
    const gy = (pseudoRandom(seed + 1) - 0.5) * fontSize * 0.15;
    ghostDx = fontSize * 0.12 + Math.abs(gx) * 0.6;
    mx = gx * 0.3;
    my = gy;
  }

  // Outline + glow (blurred shadows are the expensive part of this whole function)
  g.lineWidth = Math.max(3, fontSize * 0.2);
  g.strokeStyle = getSubStrokeColor();
  g.shadowColor = getSubGlowColor();
  g.shadowBlur = (opts.lite ? Math.max(6, fontSize * 0.35) : Math.max(10, fontSize * 0.6)) * shadowScale;
  strokeText(mx, my);
  if (!opts.lite) strokeText(mx, my); // second pass makes the glow stronger

  g.shadowBlur = 0;
  g.shadowColor = 'transparent';

  // Glitch ghosts: cyan/magenta copies shifted sideways, between outline and fill
  if (glitching) {
    fillText(mx - ghostDx, my, () => '#00ffff');
    fillText(mx + ghostDx, my - 1, () => '#ff00ff');
  }

  // Fill
  fillText(mx, my, fillColor);

  // Underline / strikethrough
  if (st.underline || st.strike) {
    g.fillStyle = fillColor(0);
    g.shadowColor = getSubGlowColor();
    g.shadowBlur = (fontSize * 0.3) * shadowScale;
    const thick = Math.max(1.5, fontSize * 0.08);
    if (st.underline) g.fillRect(textX + mx, baseY + my + fontSize * 0.16, textW, thick);
    if (st.strike) g.fillRect(textX + mx, baseY + my - fontSize * 0.3, textW, thick);
    g.shadowBlur = 0;
    g.shadowColor = 'transparent';
  }

  // Badge
  if (badge) {
    const bx = startX + mx;
    const by = baseY + my + waveY(0);
    if (badge.kind === 'crown') {
      g.font = crownFont;
      g.lineWidth = Math.max(2, fontSize * 0.14);
      g.strokeStyle = getSubStrokeColor();
      g.shadowColor = '#ffd700';
      g.shadowBlur = (fontSize * 0.35) * shadowScale;
      g.strokeText('\u2655', bx, by);
      g.shadowBlur = 0;
      g.shadowColor = 'transparent';
      g.fillStyle = '#ffd700';
      g.fillText('\u2655', bx, by);
    } else {
      g.shadowColor = getSubGlowColor();
      g.shadowBlur = (fontSize * 0.3) * shadowScale;
      g.drawImage(badge.img, bx, by - fontSize * 0.3 - badgeSize / 2, badgeSize, badgeSize);
    }
  }
  g.restore();
}

// Performance with big crowds: re-rendering every sub's blurred glow on every
// frame is what makes a crowded wheel lag. When there are many participants and
// no per-letter animation, each name is rendered once into a small sprite and then
// just blitted every frame. (1x on purpose: drawing a 2x sprite scaled down was
// measured to be about 5x slower than blitting a 1x one.)
const SUB_SPRITE_SCALE = 1;
const SUB_SPRITE_MIN_PARTICIPANTS = 60;
// Sprites are only used while every sub fits in the cache: with more subs than
// this they would be evicted and rebuilt on every frame, which is slower than drawing directly.
const SUB_SPRITE_MAX = 1500;
const subSprites = new Map();
let subMeasureCtx = null;
let subStyleKeyCached = null; // same for every sub in a frame, so it is built once per drawWheel

function computeSubStyleKey() {
  const st = state.subStyles;
  return [
    st.bold, st.italic, st.underline, st.strike, st.uppercase,
    getSubFillColor(), getSubStrokeColor(), getSubGlowColor(),
    state.subCrown, state.subCrown === 'icon' ? state.subBadgeUrl : '',
  ].join('|');
}

function getSubSprite(name, fontSize) {
  // An icon that is still loading must not be cached as "no badge"
  if (state.subCrown === 'icon' && state.subBadgeUrl && !getLoadedImage(state.subBadgeUrl)) return null;
  if (subStyleKeyCached === null) subStyleKeyCached = computeSubStyleKey();
  const key = `${name}|${fontSize}|${subStyleKeyCached}`;
  let sprite = subSprites.get(key);
  if (sprite) return sprite;

  if (!subMeasureCtx) subMeasureCtx = document.createElement('canvas').getContext('2d');
  const layout = layoutSubText(subMeasureCtx, name, fontSize);
  const pad = Math.ceil(Math.max(10, fontSize * 0.6) * 1.7 + Math.max(3, fontSize * 0.2));
  const ascent = Math.ceil(fontSize * 1.05);
  const width = Math.ceil(layout.badgeW + layout.textW + pad * 2);
  const height = ascent + Math.ceil(fontSize * 0.4) + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * SUB_SPRITE_SCALE;
  canvas.height = height * SUB_SPRITE_SCALE;
  const g = canvas.getContext('2d');
  g.scale(SUB_SPRITE_SCALE, SUB_SPRITE_SCALE);
  const anchorX = width - pad; // where the right end of the name goes
  const anchorY = pad + ascent; // baseline
  renderSubText(g, name, anchorX, anchorY, fontSize, 0, { staticOnly: true });
  sprite = { canvas, width, height, anchorX, anchorY };
  if (subSprites.size >= SUB_SPRITE_MAX) subSprites.clear();
  subSprites.set(key, sprite);
  return sprite;
}

function drawSubText(name, x, y, fontSize, slot) {
  const fx = state.subEffects;
  const perLetterEffect = fx.wave || fx.rainbow || fx.gradient || fx.glitch;
  const crowded = state.participants.length >= SUB_SPRITE_MIN_PARTICIPANTS;
  if (crowded && !perLetterEffect && state.subNames.size <= SUB_SPRITE_MAX) {
    const sprite = getSubSprite(name, fontSize);
    if (sprite) {
      // Jump and blink don't change the shape, so they are just a shift/alpha on the sprite
      const time = performance.now() / 1000;
      const phase = slot * 0.9;
      const dy = fx.bounce ? -Math.abs(Math.sin(time * 5 + phase)) * fontSize * 0.4 : 0;
      const dim = fx.blink && Math.sin(time * 6 + phase) <= -0.2;
      if (dim) {
        ctx.save();
        ctx.globalAlpha = 0.15;
      }
      ctx.drawImage(sprite.canvas, x - sprite.anchorX, y + dy - sprite.anchorY, sprite.width, sprite.height);
      if (dim) ctx.restore();
      return;
    }
  }
  renderSubText(ctx, name, x, y, fontSize, slot, { lite: crowded });
}

// Redraw the wheel continuously while a sub effect is on (the spin loop already
// redraws every frame while spinning). Throttled to save CPU.
let effectsRaf = null;
let lastEffectDraw = 0;
let effectsInterval = 33;

function subEffectsActive() {
  return SUB_EFFECT_KEYS.some((k) => state.subEffects[k])
    && state.participants.some((n) => state.subNames.has(n));
}

function effectsTick(now) {
  effectsRaf = null;
  const animated = WHEELS.filter((wheel) => wheel.visible && onWheel(wheel, subEffectsActive));
  if (!animated.length) return;
  if (now - lastEffectDraw >= effectsInterval) {
    lastEffectDraw = now;
    const started = performance.now();
    animated.forEach((wheel) => { if (!wheel.state.animating) onWheel(wheel, paintWheel); });
    // Never spend more than about a third of the time drawing: a heavy wheel just animates at a lower frame rate
    const crowded = animated.some((wheel) => wheel.state.participants.length > 40);
    effectsInterval = Math.max(crowded ? 50 : 33, (performance.now() - started) * 3);
  }
  if (effectsRaf === null) effectsRaf = requestAnimationFrame(effectsTick);
}

function updateEffectsLoop() {
  if (effectsRaf === null && subEffectsActive()) effectsRaf = requestAnimationFrame(effectsTick);
}

function subNameWidth(name, fontSize) {
  if (!subMeasureCtx) subMeasureCtx = document.createElement('canvas').getContext('2d');
  const layout = layoutSubText(subMeasureCtx, name, fontSize);
  return layout.badgeW + layout.textW;
}

// Slices under an arrow pop out a little and light up; next to a result, the rest go dark. Names on the left half of the
// wheel are turned around so they always read upright.
function drawColorSlices(cx, cy, radius, count, names) {
  const slices = sliceGeometry(count);
  const wheelRot = wheelDrawRotation();
  const under = new Set(names.length ? markedSlices() : []);
  const popScale = 1.02;
  const result = currentResult();
  const dimOthers = !!result && result.done && under.size > 0;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(wheelRot);

  const paint = (i, hl) => {
    const start = slices.start(i);
    const sliceAngle = slices.size(i);
    if (!sliceAngle) return;
    const p = slicePaint(i, count);
    ctx.save();
    if (hl) dropShadow(ctx, 'rgba(0, 0, 0, 0.6)', 14, 2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, hl ? radius * popScale : radius, start, start + sliceAngle);
    ctx.closePath();
    ctx.fillStyle = hl ? `hsl(${p.h}, ${p.s}%, ${Math.min(p.l + 9, 66)}%)` : p.color;
    ctx.fill();
    ctx.restore();
    if (hl) {
      ctx.fillStyle = shade;
      ctx.fill();
    }
    if (hl || count <= 120) {
      ctx.lineWidth = hl ? 2 : 1;
      ctx.strokeStyle = hl ? 'rgba(255, 255, 255, 0.8)' : p.edge;
      ctx.stroke();
    }
  };
  // Darker towards the middle. One gradient serves all the slices
  const shade = radialLight(radius * popScale, [0, 'rgba(0, 0, 0, 0.34)'], [0.6, 'rgba(0, 0, 0, 0.06)'], [0.88, 'rgba(255, 255, 255, 0.05)'], [1, 'rgba(255, 255, 255, 0)']);
  for (let i = 0; i < count; i += 1) if (!under.has(i)) paint(i, false);
  fillDisc(radius, shade);
  if (dimOthers) fillDisc(radius, 'rgba(8, 6, 14, 0.4)');
  ctx.save();
  ctx.rotate(-wheelRot);
  drawGloss(0, 0, radius);
  ctx.restore();
  under.forEach((i) => paint(i, true));

  // Names in a second pass: a sub's glow is no longer painted over by the next
  // slice, and a single clip to the wheel's disc serves every name.
  ctx.save();
  clipToWheelDisc(radius);
  const baseFont = Math.round(21 * state.wheelFontScale);
  ctx.textAlign = 'right';
  for (let i = 0; i < count; i += 1) {
    const sliceAngle = slices.size(i);
    if (!names[i] || !sliceAngle) continue;
    const hl = under.has(i);
    let fontSize = hl ? Math.round(baseFont * 1.1) : baseFont;
    // A prize with a small chance has a thin slice: its name shrinks to stay inside
    if (wheelPins()) fontSize = Math.max(8, Math.min(fontSize, Math.floor(sliceAngle * radius * 0.8)));
    const angle = slices.start(i) + sliceAngle / 2;
    const flip = Math.cos(wheelRot + angle) < 0;
    const edge = radius - 14 * (radius / POINTER_REF_RADIUS) - 8; // clear of the tip of the arrow
    ctx.font = `${wheelDensity > 1 ? 600 : 400} ${fontSize}px ${WHEEL_FONT}`;
    const label = fitWheelName(names[i], radius * 0.9 - 10 - (state.subNames.has(names[i]) ? fontSize * 1.3 : 0));
    ctx.save();
    if (dimOthers && !hl) ctx.globalAlpha = 0.55;
    ctx.rotate(angle);
    if (flip) ctx.rotate(Math.PI);
    if (state.subNames.has(names[i])) {
      drawSubText(label, flip ? -edge + subNameWidth(label, fontSize) : edge, 4, fontSize, i);
    } else {
      const p = slicePaint(i, count);
      const light = hl ? Math.min(p.l + 9, 66) : p.l;
      if (flip) ctx.textAlign = 'left';
      drawUserText(label, flip ? -edge : edge, 4, fontSize, lumaOf(p.h, p.s, light) > 0.38 ? '#14101c' : '#fff');
    }
    ctx.restore();
    ctx.textAlign = 'right';
  }
  ctx.restore();
  ctx.restore();
}

function drawAvatarSlices(cx, cy, radius, count, getImageForName) {
  const slices = sliceGeometry(count);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(wheelDrawRotation());

  for (let i = 0; i < count; i += 1) {
    const start = slices.start(i);
    const sliceAngle = slices.size(i);
    if (!sliceAngle) continue;
    const end = start + sliceAngle;
    const name = wheelSlots()[i];

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius, start, end);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? '#2b2937' : '#211f2b';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.stroke();

    const imageUrl = getImageForName(name);
    const img = getLoadedImage(imageUrl);

    ctx.save();
    ctx.rotate(start + sliceAngle / 2);

    if (img) {
      const avatarRadius = Math.min(radius * 0.28, (sliceAngle * radius) / 2.2);
      const avatarCx = radius * 0.62;
      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarCx, 0, avatarRadius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, avatarCx - avatarRadius, -avatarRadius, avatarRadius * 2, avatarRadius * 2);
      ctx.restore();
    }

    ctx.textAlign = 'right';
    const nameIsSub = state.subNames.has(name);
    const fontSize = Math.round(20 * state.wheelFontScale);
    ctx.font = `${fontSize}px ${WHEEL_FONT}`;
    if (nameIsSub) {
      clipToWheelDisc(radius);
      drawSubText(name, radius - 8, radius * 0.25, fontSize, i);
    } else {
      drawUserText(name, radius - 8, radius * 0.25, fontSize);
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawFullWheelImage(cx, cy, radius, count) {
  const img = getLoadedImage(state.fullWheelImageUrl);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(wheelDrawRotation());

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.closePath();

  if (img) {
    ctx.save();
    ctx.clip();
    ctx.drawImage(img, -radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  } else {
    ctx.fillStyle = '#20212a';
    ctx.fill();
  }

  const slices = sliceGeometry(count);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < count; i += 1) {
    const angle = slices.start(i);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

const POINTER_REF_RADIUS = 250; // arrow dimensions below are for a wheel of this radius and scale with it

function drawPointers(cx, cy, radius) {
  const pointerCount = wheelPointerCount();
  const k = radius / POINTER_REF_RADIUS;
  // "Girar las flechas" mode: the wheel stays still and the arrows travel around it
  const orbit = spinStyle() === 'arrows' ? state.rotation : 0;
  getPointerAngles(pointerCount).forEach((angle) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle + orbit);
    ctx.beginPath();
    ctx.moveTo(radius - 13 * k, 0);
    ctx.lineTo(radius + 16 * k, -12 * k);
    ctx.quadraticCurveTo(radius + 26 * k, 0, radius + 16 * k, 12 * k);
    ctx.closePath();
    const metal = ctx.createLinearGradient(0, -12 * k, 0, 12 * k);
    metal.addColorStop(0, '#ffffff');
    metal.addColorStop(1, '#b9b5c8');
    ctx.fillStyle = metal;
    dropShadow(ctx, 'rgba(0, 0, 0, 0.65)', 6 * k, 2 * k);
    ctx.fill();
    ctx.restore();
  });
}

// Spin style: 'wheel' (normal: the wheel turns) or 'arrows' (the wheel stays still
// and the arrows turn). state.rotation is the single animated value for both; in
// arrows mode the arrows sit at angle + rotation, so relative to the wheel the
// rotation runs the other way. `effectiveRotation` is that wheel-relative rotation.
function spinStyle() {
  return els.spinStyleSelect.value;
}
function effectiveRotation(rotation) {
  return spinStyle() === 'arrows' ? -rotation : rotation;
}
function wheelDrawRotation() {
  return spinStyle() === 'arrows' ? 0 : state.rotation;
}
// Evenly spaced, except in a spin with percentages: there each arrow slides to its own slice
function getPointerAngles(n) {
  const r = currentResult();
  const own = r && r.angles && r.angles.length === n ? r.angles : null;
  const angles = [];
  for (let p = 0; p < n; p += 1) {
    const even = (p * Math.PI * 2) / n;
    angles.push(own ? even + (own[p] - even) * (r.slide ?? 1) : even);
  }
  return angles;
}

function normalizeAngle(angle) {
  const twoPi = Math.PI * 2;
  return ((angle % twoPi) + twoPi) % twoPi;
}

// --- What is on the wheel ---
// A spin keeps its own copy of the slices, so that someone joining or leaving meanwhile does
// not move them under the arrow. The winner is decided when it starts, and the wheel stays
// still with the winner marked until the next spin or until the list changes.
// result: { slots, pins, pointers, angles, slide, indices, done, released, after, afterPins }
function currentResult() {
  const r = state.result;
  if (!r || r.released) return null;
  if (r.done && r.after) {
    const same = r.afterPins === state.pins && r.after.length === state.participants.length
      && r.after.every((n, i) => n === state.participants[i]);
    if (!same) r.released = true;
  }
  return r.released ? null : r;
}
function wheelSlots() {
  const r = currentResult();
  return r ? r.slots : state.participants;
}
function wheelPins() {
  const r = currentResult();
  return r ? r.pins : state.pins;
}
function wheelPointerCount() {
  const r = currentResult();
  return r ? r.pointers : pointerCountForCurrentSettings();
}
// Slices drawn as chosen. Next to a result only the chosen ones are marked, never whoever
// happens to be under the arrow afterwards.
function markedSlices() {
  const r = currentResult();
  if (r && r.done) return r.indices;
  if (!state.animating && (state.result || els.winnerText.textContent)) return [];
  return getSelectionForRotation(state.rotation, wheelPointerCount()).indices;
}
// Called once the outcome of a spin has been applied to the list
function holdResult() {
  const r = state.result;
  if (!r) return;
  r.done = true;
  r.after = [...state.participants];
  r.afterPins = state.pins;
}

// Where each slice starts, how wide it is and which one is at an angle. All slices are equal,
// except with percentages, where the width of a slice is its chance.
function sliceGeometry(count) {
  const full = Math.PI * 2;
  const pins = wheelPins();
  const slots = wheelSlots();
  if (!pins || !count || count !== slots.length) {
    const size = full / Math.max(1, count);
    return { start: (i) => i * size, size: () => size, at: (angle) => Math.floor(angle / size) % Math.max(1, count) };
  }
  const sizes = slotShares(slots, pins).map((share) => share * full); // chances.js
  const starts = [];
  let end = 0;
  sizes.forEach((size) => { starts.push(end); end += size; });
  return {
    start: (i) => starts[i],
    size: (i) => sizes[i],
    at: (angle) => {
      const i = sizes.findIndex((size, k) => size > 0 && angle < starts[k] + size);
      return i >= 0 ? i : sizes.findLastIndex((size) => size > 0); // rounding at the very end of the turn
    },
  };
}

function getSelectionForRotation(rotation, pointerCount) {
  const slots = wheelSlots();
  const count = slots.length;
  if (count === 0) return { indices: [], names: [] };
  const slices = sliceGeometry(count);
  const pointerAngles = getPointerAngles(pointerCount);

  const rawIndices = pointerAngles.map((angle) => {
    const wheelSpaceAngle = normalizeAngle(angle - effectiveRotation(rotation));
    return slices.at(wheelSpaceAngle);
  });

  const indices = [...new Set(rawIndices)];
  const names = indices.map((i) => slots[i]);
  return { indices, names };
}

// --- Spin logic ---
function spinEasing(x) {
  const rampFraction = 0.1;
  const rampDistance = 0.18;
  if (x < rampFraction) {
    return (x / rampFraction) * rampDistance;
  }
  const remaining = (x - rampFraction) / (1 - rampFraction);
  const easeOutQuart = 1 - Math.pow(1 - remaining, 4);
  return rampDistance + (1 - rampDistance) * easeOutQuart;
}

// Time-based animation. requestAnimationFrame draws it smoothly while the
// tab is visible; a Web Worker watchdog keeps stepping it (and finishes it on
// time) when the browser stops delivering animation frames in the background.
function runSpinAnimation({ startRotation, targetRotation, duration, endKind, onDone }) {
  const startTime = performance.now();
  let lastStep = 0;
  let finished = false;
  let watchdog = null;
  const wheel = activeWheel;

  scheduleSpinSounds({ startRotation, targetRotation, duration, endKind });
  state.animating = true;
  if (wheel === mainWheel) document.body.classList.add('spinning');
  els.spinStyleSelect.disabled = true; // changing the style mid-spin would change where it lands

  const step = bindWheel(() => {
    if (finished) return;
    const now = performance.now();
    lastStep = now;
    const progress = Math.min((now - startTime) / duration, 1);
    state.rotation = startRotation + (targetRotation - startRotation) * spinEasing(progress);
    if (state.result) state.result.slide = Math.min(1, progress * 4);
    if (wheel.visible) paintWheel();

    if (progress >= 1) {
      finished = true;
      state.animating = false;
      if (wheel === mainWheel) document.body.classList.remove('spinning');
      wheel.idleResumeAt = performance.now() + 2500; // the result stays still for a moment
      els.spinStyleSelect.disabled = WHEELS.some((w) => w.state.animating);
      bgTimers.clear(watchdog);
      onDone();
    }
  });

  function frame() {
    if (finished) return;
    step();
    requestAnimationFrame(frame);
  }

  watchdog = bgTimers.interval(() => {
    if (performance.now() - lastStep > 60) step();
  }, 30);
  requestAnimationFrame(frame);
}
// --- Slow idle rotation: the wheel creeps around while nobody is spinning ---
// It eases in (and out of the way when a spin starts: spin() begins from the current angle).
// Overlays run it on their own and are told whether it is on, how fast, and whether to hold.
let idleLast = 0;
const overlayIdle = { on: false, speed: 6, hold: false };
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function idleSettings() {
  if (IS_OVERLAY) return { on: overlayIdle.on && !overlayIdle.hold && !overlaySpinning, speed: overlayIdle.speed };
  return { on: els.idleSpinCheckbox.checked && !state.spinning, speed: Number(els.idleSpinSpeed.value) || 6 };
}

function idleTick(now) {
  requestAnimationFrame(idleTick);
  const elapsed = now - idleLast;
  if (elapsed < 33) return; // ~30 fps is plenty for a slow turn
  idleLast = now;
  const dt = Math.min(0.1, elapsed / 1000);
  WHEELS.forEach((wheel) => { if (wheel.visible) onWheel(wheel, () => idleStep(wheel, dt)); });
}
function idleStep(wheel, dt) {
  const idle = idleSettings();
  if (!idle.on || reducedMotion.matches || document.hidden || state.animating || performance.now() < wheel.idleResumeAt) {
    wheel.idleRamp = 0;
    return;
  }
  if (currentResult()) { // moving would put someone else under the arrow
    wheel.idleRamp = 0;
    return;
  }
  wheel.idleRamp = Math.min(1, wheel.idleRamp + dt / 1.5);
  state.rotation += (idle.speed * wheel.idleRamp * dt * Math.PI) / 180;
  paintWheel();
}
if (!IS_OVERLAY || OVERLAY_TYPE === 'wheel') requestAnimationFrame(idleTick);

// Winners of the current "winners" round (without the ones of the normal mode)
const roundWinners = () => state.winnersLog.slice(state.winnersBase);

// What the end of this spin means, so the right sound can be scheduled up front:
// 'final' = a final winner is chosen, 'select' = someone is picked but the game goes on.
// (Mirrors the decisions in onSpinComplete.)
function predictSpinEndKind(selection, settings) {
  const { indices, names } = selection;
  if (settings.mode === 'normal') return 'final';
  const gone = new Set(indices);
  const remaining = new Set(state.participants.filter((_, i) => !gone.has(i)));
  if (settings.mode === 'elimination') {
    return remaining.size <= settings.eliminationFinalWinnersCount ? 'final' : 'select';
  }
  if (settings.winnersSubMode === 'simultaneous') return 'final';
  const round = roundWinners();
  const won = round.length + (round.includes(names[0]) ? 0 : 1);
  return won >= settings.winnersCount || remaining.size === 0 ? 'final' : 'select';
}

// Where in its slice the first arrow stops (0..1). The other arrows are at fixed angles from it,
// so the middle could leave one of them exactly between two people: this keeps all of them clear.
function landingFraction(count, pointers) {
  let best = 0.5;
  let bestGap = -1;
  for (let k = 0; k <= 40; k += 1) {
    const x = 0.5 + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 0.02; // from the middle outwards
    let gap = 1;
    for (let p = 0; p < pointers; p += 1) {
      const at = (x + (p * count) / pointers) % 1;
      gap = Math.min(gap, at, 1 - at);
    }
    if (gap > bestGap + 1e-6) { best = x; bestGap = gap; }
  }
  return best;
}

function spin() {
  if (!activeWheel.visible || state.spinning || state.participants.length === 0) return;
  if (extras && !extras.beforeSpin()) return;
  state.spinning = true;
  els.winnerText.textContent = '';

  const settings = getSettings();
  const pointerCount = pointerCountForCurrentSettings();
  const count = state.participants.length;
  state.result = { slots: [...state.participants], pins: state.pins && new Map(state.pins), pointers: pointerCount, indices: [], done: false };
  const slices = sliceGeometry(count);

  // A random point of the circle, so that a slice is as likely as it is wide
  const point = Math.random() * Math.PI * 2;
  const anchorIndex = slices.at(point);
  const anchorStart = slices.start(anchorIndex);
  const anchorSize = slices.size(anchorIndex);
  let target = anchorStart + anchorSize * landingFraction(count, pointerCount);
  let picks = null;
  if (state.pins) {
    picks = pickByChance(slices, pointerCount); // chances.js
    [target] = picks.targets;
    state.result.pointers = picks.indices.length;
    state.result.angles = picks.targets.map((angle) => normalizeAngle(angle - target));
  }
  if (activeWheel === manualWheel) lockPrizes(true); // manual.js
  const extraSpins = 8 + Math.floor(Math.random() * 4);

  const startRotation = state.rotation;
  // wheel mode: the wheel must end turned by -target; arrows mode: the arrow must end at +target
  const desiredMod = normalizeAngle(spinStyle() === 'arrows' ? target : -target);
  const currentMod = normalizeAngle(startRotation);
  const alignmentDelta = normalizeAngle(desiredMod - currentMod);
  const targetRotation = startRotation + alignmentDelta + extraSpins * Math.PI * 2;

  const duration = settings.spinDurationMs;
  const selection = picks
    ? { indices: picks.indices, names: picks.indices.map((i) => state.result.slots[i]) }
    : getSelectionForRotation(targetRotation, pointerCount);
  state.result.indices = selection.indices;
  const { result } = state;
  const endKind = predictSpinEndKind(selection, settings);
  const spinMessage = { t: 'spin', result: packResult(), startRotation, targetRotation, duration, endKind };
  sendOverlay(activeWheel === manualWheel ? { manual: spinMessage } : spinMessage);
  runSpinAnimation({
    startRotation,
    targetRotation,
    duration,
    endKind,
    onDone: () => {
      if (state.result !== result) { state.spinning = false; return; } // the list was emptied meanwhile
      onSpinComplete(selection, settings);
      holdResult();
      // A finished elimination shows who is left, not the last one eliminated
      if (settings.mode === 'elimination' && state.spinning) result.released = true;
      drawWheel();
      queueOverlaySync();
    },
  });
}

// Takes the chosen slices out of the list, which may have changed during the spin
function removeIndices(indices) {
  const { slots } = state.result;
  const gone = new Set();
  indices.forEach((i) => {
    let at = state.participants[i] === slots[i] && !gone.has(i) ? i : -1;
    if (at < 0) at = state.participants.findIndex((n, k) => n === slots[i] && !gone.has(k));
    if (at >= 0) gone.add(at);
  });
  state.participants = state.participants.filter((_, i) => !gone.has(i));
}

// The switch is read live: a spin that is already running must not chain into another one
// if auto mode was turned off meanwhile (the settings snapshot of that spin is stale).
function scheduleAutoSpin(waitMs) {
  bgTimers.clear(state.autoTimer);
  if (!els.autoModeCheckbox.checked) return;
  state.autoTimer = bgTimers.timeout(bindWheel(() => {
    if (els.autoModeCheckbox.checked) spin();
  }), waitMs);
}
els.autoModeCheckbox.addEventListener('change', () => {
  if (!els.autoModeCheckbox.checked) WHEELS.forEach((wheel) => bgTimers.clear(wheel.state.autoTimer));
});

function onSpinComplete(selection, settings) {
  state.spinning = false;
  const { indices, names } = selection;
  const uniqueRoundNames = [...new Set(names)];

  if (activeWheel === manualWheel) {
    prizeWon(names[0], indices); // manual.js
    return;
  }

  if (settings.mode === 'normal') {
    els.winnerText.textContent = t('winner', { name: names[0] });
    els.modeStatus.textContent = '';
    state.winnersLog.push(names[0]);
    state.winnersBase = state.winnersLog.length; // these do not count for the winners mode
    renderLogs();
    saveState();
    extras.drawFinished([names[0]]);
    return;
  }

  if (settings.mode === 'elimination') {
    state.eliminatedLog.push(...uniqueRoundNames);
    removeIndices(indices);
    renderParticipants();
    renderLogs();
    drawWheel();
    // Lives = copies of the participant still on the wheel. Shown while at least one is left
    // (nothing is shown when the participant is out for good).
    const withLives = (name) => {
      const lives = state.participants.filter((n) => n === name).length;
      if (lives < 1) return name;
      return `${name} (${lives === 1 ? t('livesRemainingOne') : t('livesRemaining', { n: lives })})`;
    };
    els.modeStatus.textContent = t('roundEliminated', { names: uniqueRoundNames.map(withLives).join(', ') });

    const remainingUniqueNames = [...new Set(state.participants)];
    if (remainingUniqueNames.length <= settings.eliminationFinalWinnersCount) {
      state.spinning = true;
      if (remainingUniqueNames.length === 1) {
        els.winnerText.textContent = t('finalWinner', { name: remainingUniqueNames[0] });
      } else if (remainingUniqueNames.length > 1) {
        els.winnerText.textContent = t('finalWinnerTie', { names: remainingUniqueNames.join(', ') });
      } else {
        els.winnerText.textContent = '';
      }
      if (remainingUniqueNames.length) extras.drawFinished(remainingUniqueNames);
      return;
    }

    if (els.autoModeCheckbox.checked) {
      scheduleAutoSpin(settings.autoWaitMs);
    }
    return;
  }

  if (settings.mode === 'winners') {
    if (settings.winnersSubMode === 'simultaneous') {
      uniqueRoundNames.forEach((name) => {
        if (!roundWinners().includes(name)) state.winnersLog.push(name);
      });
      removeIndices(indices);
      renderParticipants();
      renderLogs();
      drawWheel();
      els.winnerText.textContent = t('winnersLabel', { names: uniqueRoundNames.join(', ') });
      extras.drawFinished(uniqueRoundNames);
      return;
    }

    const name = names[0];
    removeIndices(indices);
    if (!roundWinners().includes(name)) state.winnersLog.push(name);
    renderParticipants();
    renderLogs();
    drawWheel();
    els.modeStatus.textContent = `${roundWinners().length}/${settings.winnersCount}`;

    const remainingUniqueNames = new Set(state.participants).size;
    const done = roundWinners().length >= settings.winnersCount || remainingUniqueNames === 0;
    if (done) {
      els.winnerText.textContent = t('finalWinnerTie', { names: roundWinners().join(', ') });
      extras.drawFinished(roundWinners());
      return;
    }

    if (els.autoModeCheckbox.checked) {
      scheduleAutoSpin(settings.autoWaitMs);
    }
  }
}

function resetParticipants() {
  bgTimers.clear(state.autoTimer);
  state.participants = [];
  state.result = null;
  state.rotation = 0;
  state.eliminatedLog = [];
  state.winnersLog = [];
  state.winnersBase = 0;
  state.subNames.clear();
  if (activeWheel === mainWheel) {
    if (state.pins) state.pins = new Map();
    state.sparePins = new Map();
  }
  state.spinning = false;
  els.winnerText.textContent = '';
  els.modeStatus.textContent = '';
  renderParticipants();
  renderLogs();
  drawWheel();
}

// --- Twitch connection ---
// tmi.js has no reliable browser CDN bundle (its official CDN has been down
// for a long time and the npm package doesn't ship one), so the web version
// speaks Twitch's chat IRC protocol directly over WebSocket instead. This is
// a small, well-documented protocol for anonymous read-only access.

// Unescape IRCv3 tag values: \s -> space, \: -> ;, \\ -> \, \r -> CR, \n -> LF
function unescapeIrcTagValue(value) {
  if (!value) return value;
  return value.replace(/\\(.)/g, (match, ch) => {
    if (ch === 's') return ' ';
    if (ch === ':') return ';';
    if (ch === 'r') return '\r';
    if (ch === 'n') return '\n';
    return ch; // \\ -> \
  });
}

function parseIrcLine(line) {
  let rest = line;
  const tags = {};

  if (rest.startsWith('@')) {
    const spaceIdx = rest.indexOf(' ');
    const tagStr = rest.slice(1, spaceIdx);
    rest = rest.slice(spaceIdx + 1);
    tagStr.split(';').forEach((pair) => {
      const eqIdx = pair.indexOf('=');
      const key = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
      const value = eqIdx === -1 ? '' : unescapeIrcTagValue(pair.slice(eqIdx + 1));
      tags[key] = value;
    });
  }

  let prefix = '';
  if (rest.startsWith(':')) {
    const spaceIdx = rest.indexOf(' ');
    prefix = rest.slice(1, spaceIdx);
    rest = rest.slice(spaceIdx + 1);
  }

  const trailingIdx = rest.indexOf(' :');
  const paramsPart = trailingIdx === -1 ? rest : rest.slice(0, trailingIdx);
  const trailing = trailingIdx === -1 ? '' : rest.slice(trailingIdx + 2);
  const paramTokens = paramsPart.trim().split(' ').filter(Boolean);
  const command = paramTokens[0] || '';
  const channel = paramTokens[1] || '';

  return { tags, prefix, command, channel, message: trailing };
}

// Badge version convention: 4+ digit versions are prefixed with the tier
// ("3018" = Tier 3, 18-month badge); shorter values ("0".."120") are plain
// Tier 1 month milestones.
function getSubTierFromTags(tags) {
  const badgesStr = tags.badges || '';
  if (!badgesStr) return 0;
  const badgeMap = {};
  badgesStr.split(',').forEach((entry) => {
    const [name, version] = entry.split('/');
    badgeMap[name] = version;
  });
  const badgeVersion = badgeMap.subscriber;
  if (!badgeVersion) return 0;
  if (badgeVersion.length >= 4) {
    if (badgeVersion.startsWith('3')) return 3;
    if (badgeVersion.startsWith('2')) return 2;
  }
  return 1;
}

// --- Chat commands: "<prefix> <command> [args]" (default prefix "!htz") ---
// User commands: join, leave. Mod commands (off by default): add, kick, spin,
// reset, open, close, mode, arrows, save, load. Each has a Spanish alias.
const DEFAULT_CMD_PREFIX = '!htz';
const normCmd = (str) => str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const CMD_ALIASES = {
  join: ['join', 'unirse', 'entrar'],
  leave: ['leave', 'salir'],
  add: ['add', 'anadir', 'agregar'],
  kick: ['kick', 'expulsar', 'sacar'],
  spin: ['spin', 'girar'],
  reset: ['reset', 'reiniciar'],
  open: ['open', 'abrir'],
  close: ['close', 'cerrar'],
  mode: ['mode', 'modo'],
  arrows: ['arrows', 'flechas'],
  save: ['save', 'guardar'],
  load: ['load', 'cargar'],
};
const CMD_LOOKUP = new Map();
Object.entries(CMD_ALIASES).forEach(([name, aliases]) => {
  aliases.forEach((alias) => CMD_LOOKUP.set(alias, name));
});

// normal / multiple = "Ganadores múltiples" / deathmatch = "Eliminatoria"
const MODE_ALIASES = {
  normal: ['normal'],
  winners: ['multiple', 'multiples', 'ganadores', 'winners'],
  elimination: ['deathmatch', 'eliminatoria', 'eliminacion', 'elimination'],
};
const CMDS_BLOCKED_WHILE_SPINNING = new Set(['add', 'kick', 'reset', 'mode', 'arrows', 'load']);
const CHAT_NAME_RE = /^[A-Za-z0-9_.-]{1,30}$/; // Twitch, Kick and TikTok usernames

function hasParticipant(name) {
  const lower = name.toLowerCase();
  return state.participants.some((n) => n.toLowerCase() === lower);
}

function removeAllByName(name) {
  const lower = name.toLowerCase();
  if (!hasParticipant(name)) return false;
  const gone = state.participants.filter((n) => n.toLowerCase() === lower);
  state.participants = state.participants.filter((n) => n.toLowerCase() !== lower);
  gone.forEach(forgetShare);
  [...state.subNames].forEach((n) => { if (n.toLowerCase() === lower) state.subNames.delete(n); });
  renderParticipants();
  drawWheel();
  return true;
}

function setJoinAccepted(open) {
  state.joinAccepted = open;
  els.startJoinBtn.disabled = open;
  els.stopJoinBtn.disabled = !open;
  els.joinStatusText.textContent = t(open ? 'joinOpen' : 'joinStopped');
}

let extras = null; // history, confirmation, search... (extras.js), set at start
let draws = null; // saved draws (draws.js), set at start

let cmdStatusTimer = null;
function setCmdStatus(message) {
  els.cmdStatusText.textContent = message;
  clearTimeout(cmdStatusTimer);
  cmdStatusTimer = setTimeout(() => { els.cmdStatusText.textContent = ''; }, 10000);
}

function setControl(el, value) {
  el.value = value;
  el.dispatchEvent(new Event('input'));
  el.dispatchEvent(new Event('change'));
}

function getCmdWhitelist() {
  return new Set(
    els.modCmdWhitelist.value.split(/[\s,;]+/).map((n) => n.replace(/^@/, '').toLowerCase()).filter(Boolean),
  );
}

// Master switch must be on. Then: broadcaster always, mods if allowed, or whitelisted users.
// A plain whitelist name is a Twitch user; Kick and TikTok need "kick:name" / "tiktok:name",
// because anyone could register a whitelisted Twitch name on another platform.
function isModAuthorized({ platform, login, displayName, isBroadcaster, isMod }) {
  if (!els.modCmdEnabled.checked) return false;
  if (isBroadcaster) return true;
  if (els.modCmdAllowMods.checked && isMod) return true;
  const whitelist = getCmdWhitelist();
  return [login, displayName.toLowerCase()].some((name) => (
    whitelist.has(`${platform}:${name}`) || (platform === 'twitch' && whitelist.has(name))
  ));
}

function parseChatCommand(text) {
  const prefix = els.cmdPrefixInput.value.trim() || DEFAULT_CMD_PREFIX;
  const prefixTokens = prefix.split(/\s+/).map(normCmd);
  const tokens = text.split(/\s+/);
  if (tokens.length <= prefixTokens.length) return null;
  for (let i = 0; i < prefixTokens.length; i += 1) {
    if (normCmd(tokens[i]) !== prefixTokens[i]) return null;
  }
  const name = CMD_LOOKUP.get(normCmd(tokens[prefixTokens.length]));
  if (!name) return null;
  return { name, args: tokens.slice(prefixTokens.length + 1) };
}

// A name can only be in the draw once, whichever platform it joins from
function handleJoin({ platform, displayName, subTier }) {
  if (!state.joinAccepted) return;
  if (els.subsOnlyCheckbox.checked && !(subTier > 0)) return;
  if (hasParticipant(displayName) || extras.isExcluded(displayName)) return;
  state.participantPlatform.set(displayName.toLowerCase(), platform);
  addParticipant(displayName, subTier);
}

// Someone with the same name on another platform cannot take a participant out
function handleLeave({ platform, displayName }) {
  if (state.animating) return;
  const joinedFrom = state.participantPlatform.get(displayName.toLowerCase());
  if (joinedFrom && joinedFrom !== platform) return;
  removeAllByName(displayName);
}

// "sorteo" / "lista" before the name is optional, but a draw can also be called "Sorteo 1"
function parseDrawName(args) {
  const full = args.join(' ').trim();
  const short = args.length && ['draw', 'sorteo', 'list', 'lista'].includes(normCmd(args[0])) ? args.slice(1).join(' ').trim() : full;
  return { full, short };
}

// Returns a feedback message (shown in the header) or '' for none
function runModCommand({ name, args }) {
  if (state.animating && CMDS_BLOCKED_WHILE_SPINNING.has(name)) return t('cmdBusy');

  switch (name) {
    case 'add': {
      if (!args.length) return t('cmdMissingArg');
      const added = [];
      const existing = [];
      const invalid = [];
      args.forEach((raw) => {
        const user = raw.replace(/^@/, '');
        if (!CHAT_NAME_RE.test(user)) invalid.push(raw);
        else if (hasParticipant(user)) existing.push(user);
        else { addParticipant(user, 0); added.push(user); }
      });
      const parts = [];
      if (added.length) parts.push(t('cmdAdded', { names: added.join(', ') }));
      if (existing.length) parts.push(t('cmdAlready', { names: existing.join(', ') }));
      if (invalid.length) parts.push(t('cmdInvalidName', { name: invalid.join(', ') }));
      return parts.join(' · ');
    }
    case 'kick': {
      if (!args.length) return t('cmdMissingArg');
      const kicked = [];
      const missing = [];
      args.forEach((raw) => {
        const user = raw.replace(/^@/, '');
        if (removeAllByName(user)) kicked.push(user);
        else missing.push(user);
      });
      const parts = [];
      if (kicked.length) parts.push(t('cmdKicked', { names: kicked.join(', ') }));
      if (missing.length) parts.push(t('cmdNotFound', { name: missing.join(', ') }));
      return parts.join(' · ');
    }
    case 'spin':
      if (state.spinning) return t('cmdCannotSpin');
      if (state.participants.length === 0) return t('cmdNoParticipants');
      spin();
      return t('cmdSpinning');
    case 'reset':
      draws.empty();
      return t('cmdResetDone');
    case 'open':
      setJoinAccepted(true);
      return t('cmdOpened');
    case 'close':
      setJoinAccepted(false);
      return t('cmdClosed');
    case 'mode': {
      const key = args[0] ? normCmd(args[0]) : '';
      const target = Object.keys(MODE_ALIASES).find((m) => MODE_ALIASES[m].includes(key));
      if (!target) return t('cmdModeInvalid');
      setControl(els.modeSelect, target);
      return t('cmdModeSet', { mode: els.modeSelect.selectedOptions[0].textContent });
    }
    case 'arrows': {
      const mode = els.modeSelect.value;
      if (mode === 'normal') return t('cmdArrowsNotApplicable');
      const min = mode === 'winners' ? 2 : 1;
      const max = 8;
      const n = /^\d+$/.test(args[0] || '') ? Number(args[0]) : NaN;
      if (!(n >= min && n <= max)) return t('cmdArrowsInvalid', { min, max });
      if (mode === 'elimination') {
        setControl(els.eliminationSubMode, n >= 2 ? 'multiple' : 'simple');
        if (n >= 2) setControl(els.eliminationArrowCount, n);
      } else {
        setControl(els.winnersSubMode, 'simultaneous');
        setControl(els.winnersCountInput, n);
      }
      return t('cmdArrowsSet', { n });
    }
    case 'save': {
      const { full, short } = parseDrawName(args);
      if (!short) return t('cmdDrawNameMissing');
      if (state.participants.length === 0) return t('cmdDrawEmpty');
      return draws.saveByName(draws.has(full) ? full : short);
    }
    case 'load': {
      const { full, short } = parseDrawName(args);
      if (!short) return t('cmdDrawNameMissing');
      return draws.openByName(draws.has(full) ? full : short);
    }
    default:
      return '';
  }
}

// Every platform ends up here. who: { platform, login, displayName, subTier, isBroadcaster, isMod }
function handleChatMessage(rawText, who) {
  // Twitch appends an invisible character to repeated messages; strip it and zero-width chars
  const text = rawText.replace(/[\u{E0000}-\u{E007F}\u200B-\u200D\uFEFF]/gu, '').trim();
  if (!text) return;

  // Classic join command from the header (e.g. "!join")
  if (text.toLowerCase() === state.joinCommand) {
    handleJoin(who);
    return;
  }

  extras.chatMessage(who, text);

  const cmd = parseChatCommand(text);
  if (!cmd) return;

  if (cmd.name === 'join') { handleJoin(who); return; }
  if (cmd.name === 'leave') { handleLeave(who); return; }

  if (!isModAuthorized(who)) return;
  const message = runModCommand(cmd);
  if (message) setCmdStatus(`@${who.displayName}: ${message}`);
}

// --- Chat connections (Twitch, Kick, TikTok) ---
// Each one is independent, so several can be connected at once. An error is the
// strings key of the message shown to the user.
const chatError = (key) => Object.assign(new Error(key), { key });

// Opens a WebSocket and resolves with it once the handler calls ready(). Rejects if the
// handler calls fail(key), the socket closes first or nothing happens within timeoutMs.
function openChatSocket(url, { onOpen, onMessage, errorKey = 'connErrorNetwork', timeoutMs = 8000 }) {
  return new Promise((resolve, reject) => {
    let ws;
    let timer = null;
    const ready = () => { clearTimeout(timer); resolve(ws); };
    const fail = (key) => { clearTimeout(timer); reject(chatError(key)); ws.close(); };
    ws = new WebSocket(url);
    timer = setTimeout(() => fail(errorKey), timeoutMs);
    ws.onopen = () => onOpen(ws, ready);
    ws.onmessage = (event) => onMessage(event.data, { ws, ready, fail });
    ws.addEventListener('close', () => { clearTimeout(timer); reject(chatError(errorKey)); });
  });
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    return null;
  }
}

// Twitch: anonymous IRC login
function handleTwitchMessage(parsed) {
  const { tags } = parsed;
  const badges = tags.badges || '';
  const login = parsed.prefix.split('!')[0].toLowerCase();
  handleChatMessage(parsed.message, {
    platform: 'twitch',
    login,
    displayName: tags['display-name'] || login,
    subTier: getSubTierFromTags(tags),
    isBroadcaster: /(^|,)broadcaster\//.test(badges),
    isMod: tags.mod === '1' || /(^|,)moderator\//.test(badges),
  });
}

function connectTwitch(channel) {
  const nick = 'justinfan' + Math.floor(10000 + Math.random() * 90000);
  return openChatSocket('wss://irc-ws.chat.twitch.tv:443', {
    onOpen: (ws) => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send(`NICK ${nick}`);
      ws.send(`JOIN #${channel}`);
    },
    onMessage: (data, { ws, ready }) => {
      data.split('\r\n').filter(Boolean).forEach((line) => {
        if (line.startsWith('PING')) {
          ws.send('PONG :tmi.twitch.tv');
          return;
        }
        const parsed = parseIrcLine(line);
        if (parsed.command === '001' || parsed.command === 'JOIN') ready();
        if (parsed.command === 'PRIVMSG') handleTwitchMessage(parsed);
      });
    },
  });
}

// Kick: the website's own public chat feed (Pusher), read-only and without login. The
// official API only delivers chat to a server (webhooks), which this page does not have.
// This is not a documented API: Kick changed the key in October 2026 and can do it again.
// The current one is the "app key" in the reply to
// POST https://web.kick.com/api/v1/realtime/connection {"accepted_providers":["pusher"]},
// which only answers to kick.com pages, so it cannot be requested from here.
const KICK_SOCKET_URL = 'wss://ws-us2.pusher.com/app/34bf7a0ff419a2a775b9?protocol=7&client=js&version=8.4.0&flash=false';
const KICK_CHANNELS_URL = 'https://kick.com/api/v2/channels/';
const KICK_PING_MS = 60000; // Pusher drops connections that are silent for 120 s

async function getKickChatroomId(channel) {
  // Channel addresses use "-" where the username has "_"
  const slugs = [...new Set([channel, channel.replace(/_/g, '-')])];
  for (const slug of slugs) {
    let res;
    try {
      res = await fetch(KICK_CHANNELS_URL + encodeURIComponent(slug), { credentials: 'omit' });
    } catch (err) {
      throw chatError('connErrorNetwork');
    }
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.chatroom && data.chatroom.id) return data.chatroom.id;
      throw chatError('connErrorNetwork');
    }
    if (res.status !== 404) throw chatError('connErrorNetwork');
  }
  throw chatError('connErrorChannel');
}

function handleKickMessage(message) {
  const sender = message && message.sender;
  if (!sender || !sender.username || typeof message.content !== 'string') return;
  const badges = ((sender.identity && sender.identity.badges) || []).map((badge) => badge.type);
  handleChatMessage(message.content, {
    platform: 'kick',
    login: sender.username.toLowerCase(),
    displayName: sender.username,
    // Kick has a single sub tier; "founder" is the badge of the channel's first subs
    subTier: badges.includes('subscriber') || badges.includes('founder') ? 1 : 0,
    isBroadcaster: badges.includes('broadcaster'),
    isMod: badges.includes('moderator'),
  });
}

async function connectKick(channel) {
  const chatroomId = await getKickChatroomId(channel);
  const ws = await openChatSocket(KICK_SOCKET_URL, {
    onOpen: (socket) => socket.send(JSON.stringify({
      event: 'pusher:subscribe',
      data: { auth: '', channel: `chatrooms.${chatroomId}.v2` },
    })),
    onMessage: (raw, { ws: socket, ready, fail }) => {
      const packet = parseJson(raw);
      if (!packet) return;
      if (packet.event === 'pusher:ping') socket.send(JSON.stringify({ event: 'pusher:pong', data: {} }));
      else if (packet.event === 'pusher_internal:subscription_succeeded') ready();
      else if (packet.event === 'pusher:error') fail('connErrorKickRefused');
      else if (packet.event === 'App\\Events\\ChatMessageEvent') handleKickMessage(parseJson(packet.data));
    },
  });
  const ping = bgTimers.interval(() => ws.send(JSON.stringify({ event: 'pusher:ping', data: {} })), KICK_PING_MS);
  ws.addEventListener('close', () => bgTimers.clear(ping));
  return ws;
}

// TikTok: it has no public chat API, so messages come from the TikFinity desktop app,
// which reads the LIVE and shares it on this computer. The channel is the one set there.
const TIKFINITY_SOCKET_URL = 'ws://localhost:21213/';

function handleTikTokMessage(data) {
  if (!data) return;
  const user = data.user || data;
  if (!user.uniqueId || typeof data.comment !== 'string') return;
  handleChatMessage(data.comment, {
    platform: 'tiktok',
    login: String(user.uniqueId).toLowerCase(),
    displayName: String(user.uniqueId), // the nickname is not unique
    subTier: user.isSubscriber ? 1 : 0,
    isBroadcaster: false, // TikFinity does not tell
    isMod: !!user.isModerator,
  });
}

function connectTikTok() {
  return openChatSocket(TIKFINITY_SOCKET_URL, {
    errorKey: 'connErrorTikFinity',
    timeoutMs: 60000, // the browser may be asking for permission to reach the local app
    onOpen: (ws, ready) => ready(),
    onMessage: (raw) => {
      const packet = parseJson(raw);
      if (packet && packet.event === 'chat') handleTikTokMessage(packet.data);
    },
  });
}

// Accepts a name, "#name", "@name" or the address of the channel
function readChannel(input) {
  return input.value.trim().replace(/^(https?:\/\/)?(www\.)?(twitch\.tv|kick\.com)\//i, '')
    .replace(/^[#@]/, '').replace(/[/?#].*$/, '').toLowerCase();
}

// status: 'off' | 'connecting' | 'on' | 'error'
const chatConnections = [
  { id: 'twitch', name: 'Twitch', input: els.channelInput, open: connectTwitch },
  { id: 'kick', name: 'Kick', input: els.kickChannelInput, open: connectKick },
  { id: 'tiktok', name: 'TikTok', input: null, open: connectTikTok },
].map((conn) => ({
  ...conn,
  ws: null,
  status: 'off',
  channel: '',
  errorKey: '',
  switchEl: document.getElementById(`${conn.id}Switch`),
  statusEl: document.getElementById(`${conn.id}Status`),
}));

function renderChatConnections() {
  chatConnections.forEach((conn) => {
    const { status, switchEl, statusEl } = conn;
    paintSwitch(switchEl, status === 'on', 'switchConnect', status === 'connecting');
    statusEl.classList.toggle('error', status === 'error');
    if (status === 'connecting') statusEl.textContent = t('connConnecting');
    else if (status === 'error') statusEl.textContent = t(conn.errorKey);
    else if (status === 'on') statusEl.textContent = conn.channel ? t('statusConnected', { channel: conn.channel }) : t('connTikFinityOn');
    else statusEl.textContent = t('statusDisconnected');
  });

  // Summary under the title, so a dropped chat is noticed with the settings closed
  const namesWith = (status) => chatConnections.filter((c) => c.status === status).map((c) => c.name).join(', ');
  const parts = [];
  if (namesWith('on')) parts.push(t('statusConnected', { channel: namesWith('on') }));
  if (namesWith('connecting')) parts.push(t('statusConnecting', { names: namesWith('connecting') }));
  if (namesWith('error')) parts.push(t('statusFailed', { names: namesWith('error') }));
  els.statusText.textContent = parts.join(' · ') || t('statusDisconnected');
}

async function connectChat(conn) {
  const channel = conn.input ? readChannel(conn.input) : '';
  if (conn.input && !channel) {
    Object.assign(conn, { status: 'error', errorKey: 'connErrorNoChannel' });
    renderChatConnections();
    conn.input.focus();
    return;
  }
  Object.assign(conn, { status: 'connecting', channel, errorKey: '' });
  renderChatConnections();
  try {
    const ws = await conn.open(channel);
    if (ws.readyState !== WebSocket.OPEN) throw chatError('connErrorDropped');
    conn.ws = ws;
    conn.status = 'on';
    ws.addEventListener('close', () => {
      if (conn.ws !== ws) return; // closed by the user
      Object.assign(conn, { ws: null, status: 'error', errorKey: 'connErrorDropped' });
      renderChatConnections();
    });
  } catch (err) {
    if (!err.key) console.error(`${conn.name} connection failed:`, err);
    Object.assign(conn, { status: 'error', errorKey: err.key || 'connErrorNetwork' });
  }
  renderChatConnections();
}

function disconnectChat(conn) {
  const { ws } = conn;
  Object.assign(conn, { ws: null, status: 'off' });
  if (ws) ws.close();
  renderChatConnections();
}

chatConnections.forEach((conn) => {
  conn.switchEl.addEventListener('click', () => (conn.status === 'on' ? disconnectChat(conn) : connectChat(conn)));
  if (conn.input) {
    conn.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && ['off', 'error'].includes(conn.status)) connectChat(conn);
    });
  }
});

// The Twitch channel is remembered by backup.js
const KICK_CHANNEL_KEY = 'htz_kick_channel';
try {
  els.kickChannelInput.value = localStorage.getItem(KICK_CHANNEL_KEY) || '';
} catch (err) {
  // Storage may be unavailable; ignore
}
els.kickChannelInput.addEventListener('change', () => {
  try {
    localStorage.setItem(KICK_CHANNEL_KEY, els.kickChannelInput.value.trim());
  } catch (err) {
    // ignore
  }
});

// "Para participar: <command>" text under the header buttons
function updateJoinHint() {
  const el = document.getElementById('joinHintCmd');
  if (el) el.textContent = els.joinCommandInput.value.trim() || '!join';
}
els.joinCommandInput.addEventListener('input', updateJoinHint);

els.joinCommandInput.addEventListener('change', () => {
  state.joinCommand = els.joinCommandInput.value.trim().toLowerCase() || '!join';
  updateJoinHint();
});

els.startJoinBtn.addEventListener('click', () => setJoinAccepted(true));
els.stopJoinBtn.addEventListener('click', () => setJoinAccepted(false));

function paintSwitch(sw, on, key, busy = false) {
  sw.setAttribute('aria-checked', String(on));
  sw.disabled = busy;
  sw.querySelector('.sw-label').textContent = t(`${key}${on ? 'On' : 'Off'}`);
  sw.title = t(`${key}Title${on ? 'On' : 'Off'}`);
}

// One switch for the pair of buttons that accept/stop joins. The original buttons stay in
// the page, hidden, as the single source of truth: the switch clicks the one that applies
// and mirrors their disabled state.
const joinSwitch = document.getElementById('joinSwitch');
function syncSwitches() {
  paintSwitch(joinSwitch, !els.stopJoinBtn.disabled, 'switchJoin');
  renderChatConnections();
}
joinSwitch.addEventListener('click', () => (els.stopJoinBtn.disabled ? els.startJoinBtn : els.stopJoinBtn).click());
const joinSwitchWatcher = new MutationObserver(syncSwitches);
[els.startJoinBtn, els.stopJoinBtn].forEach((b) => {
  joinSwitchWatcher.observe(b, { attributes: true, attributeFilter: ['disabled'] });
});

els.wheelBox.addEventListener('click', (e) => {
  if (e.target.closest('.eliminated-panel')) return;
  spin();
});


els.manualAddBtn.addEventListener('click', () => {
  const name = els.manualNameInput.value.trim();
  if (!name) return;
  const isSub = els.manualSubCheckbox.checked;
  const tier = Number(els.manualSubTier.value);
  const shareInput = document.getElementById('manualShareInput');
  addManualParticipant(name, isSub, tier, shareInput.value);
  els.manualNameInput.value = '';
  shareInput.value = '';
});

[els.manualNameInput, document.getElementById('manualShareInput')].forEach((el) => el.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  els.manualAddBtn.click();
  els.manualNameInput.focus();
}));

els.shuffleBtn.addEventListener('click', shuffleParticipants);

// Settings modal tabs (the last opened tab is remembered until the page reloads)
function showSettingsTab(name) {
  document.querySelectorAll('#appearanceModal .tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('#appearanceModal .settings-tab').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.tab !== name);
  });
}
document.querySelectorAll('#appearanceModal .tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => showSettingsTab(btn.dataset.tab));
});

els.gearBtn.addEventListener('click', () => {
  els.appearanceModal.classList.remove('hidden');
});

// The connection status under the title leads to its settings
els.statusText.addEventListener('click', () => {
  showSettingsTab('connections');
  els.appearanceModal.classList.remove('hidden');
});

els.closeAppearanceModal.addEventListener('click', () => {
  els.appearanceModal.classList.add('hidden');
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') els.appearanceModal.classList.add('hidden');
});

els.appearanceModal.addEventListener('click', (e) => {
  if (e.target === els.appearanceModal) els.appearanceModal.classList.add('hidden');
});

const THEME_ACCENT_COLORS = {
  // [accent, hover, text color on top of the accent]
  red: ['#e5483f', '#ee6d64', '#ffffff'],
  pink: ['#e556a0', '#ee7bb6', '#ffffff'],
  purple: ['#a262e0', '#b782ea', '#ffffff'],
  blue: ['#4a8be0', '#70a5ea', '#ffffff'],
  cyan: ['#3fb8d4', '#66c9e0', '#0b1a20'],
  green: ['#45c480', '#6bd39a', '#0b1f12'],
  yellow: ['#e8bd42', '#efcd6b', '#1a1400'],
  gray: ['#b2b2b2', '#c7c7c7', '#14101c'],
  black: ['#8c8c9c', '#a8a8b8', '#14101c'],
  rainbow: ['#a262e0', '#b782ea', '#ffffff'],
};

const SUB_NEON_COLORS = {
  red: '#ff3b3b',
  blue: '#3bb0ff',
  green: '#39ff6a',
  purple: '#c23bff',
  gray: '#e8e8e8',
  pink: '#ff6bd5',
  cyan: '#3be8ff',
  yellow: '#ffe83b',
  black: '#f2f2ff',
  rainbow: '#ffd700',
};
const SUB_FILL_DEFAULT = '#ffffff';
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function getSubNeonColor() {
  return SUB_NEON_COLORS[state.colorPalette] || SUB_NEON_COLORS.red;
}
function getSubFillColor() {
  return state.subColors.fill || SUB_FILL_DEFAULT;
}
function getSubStrokeColor() {
  return state.subColors.stroke || getSubNeonColor();
}
function getSubGlowColor() {
  return state.subColors.glow || getSubNeonColor();
}

// Color pickers show the effective color; outline/glow are marked while they follow the theme
const SUB_COLOR_FIELDS = [
  { key: 'fill', input: 'subFillColor', reset: 'subFillReset', hint: 'subFillHint' },
  { key: 'stroke', input: 'subStrokeColor', reset: 'subStrokeReset', hint: 'subStrokeHint' },
  { key: 'glow', input: 'subGlowColor', reset: 'subGlowReset', hint: 'subGlowHint' },
];

function refreshSubColorInputs() {
  const effective = { fill: getSubFillColor(), stroke: getSubStrokeColor(), glow: getSubGlowColor() };
  SUB_COLOR_FIELDS.forEach(({ key, input, hint }) => {
    els[input].value = effective[key];
    els[hint].textContent = key !== 'fill' && !state.subColors[key] ? t('followsTheme') : '';
  });
}

SUB_COLOR_FIELDS.forEach(({ key, input, reset }) => {
  els[input].addEventListener('input', () => {
    state.subColors[key] = els[input].value;
    refreshSubColorInputs();
    drawWheel();
    saveState();
  });
  els[reset].addEventListener('click', () => {
    state.subColors[key] = null;
    refreshSubColorInputs();
    drawWheel();
    saveState();
  });
});

// --- Sub text look: crown/icon, effects, styles + normal-user shadow (Texto tab) ---
const TWITCH_BADGES_URL = 'https://api.twitch.tv/helix/chat/badges';

function getSubTextSettings() {
  return {
    crown: state.subCrown,
    badgeUrl: state.subBadgeUrl,
    effects: { ...state.subEffects },
    styles: { ...state.subStyles },
    userShadow: { ...state.userShadow },
  };
}

function applySubStyleClasses() {
  SUB_STYLE_KEYS.forEach((k) => document.body.classList.toggle(`sub-${k}`, !!state.subStyles[k]));
}

function updateBadgePreview() {
  const has = !!state.subBadgeUrl;
  els.subBadgePreview.style.display = has ? 'inline-block' : 'none';
  els.subBadgeClearBtn.style.display = has ? '' : 'none';
  if (has && els.subBadgePreview.getAttribute('src') !== state.subBadgeUrl) {
    els.subBadgePreview.src = state.subBadgeUrl;
  }
}

function syncSubTextUi() {
  els.subCrownSelect.value = state.subCrown;
  SUB_EFFECT_KEYS.forEach((k) => { els[`subFx${capitalize(k)}`].checked = !!state.subEffects[k]; });
  SUB_STYLE_KEYS.forEach((k) => { els[`subStyle${capitalize(k)}`].checked = !!state.subStyles[k]; });
  els.userShadowCheckbox.checked = state.userShadow.enabled;
  els.userShadowColor.value = state.userShadow.color;
  updateBadgePreview();
}

function applySubTextSettings(o) {
  if (!o) return;
  state.subCrown = ['none', 'crown', 'icon'].includes(o.crown) ? o.crown : 'none';
  state.subBadgeUrl = typeof o.badgeUrl === 'string' && /^(data:image\/|https:\/\/)/.test(o.badgeUrl) ? o.badgeUrl : null;
  SUB_EFFECT_KEYS.forEach((k) => { state.subEffects[k] = !!(o.effects && o.effects[k]); });
  SUB_STYLE_KEYS.forEach((k) => { state.subStyles[k] = !!(o.styles && o.styles[k]); });
  const shadow = o.userShadow || {};
  state.userShadow = {
    enabled: !!shadow.enabled,
    color: typeof shadow.color === 'string' && HEX_COLOR_RE.test(shadow.color) ? shadow.color : '#000000',
  };
  syncSubTextUi();
  applySubStyleClasses();
}

function onSubTextChanged() {
  applySubStyleClasses();
  renderAllParticipants(); // rebuilds the lists (crown/styles) and saves
  drawWheel();
}

function setBadgeStatus(key, params) {
  els.subBadgeStatus.textContent = key ? t(key, params) : '';
}

function setSubBadgeUrl(url) {
  state.subBadgeUrl = url;
  if (url) state.subCrown = 'icon'; // an icon was configured: use it
  syncSubTextUi();
  onSubTextChanged();
}

function fileToBadgeDataUrl(file, size = 72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
        const w = img.naturalWidth * scale;
        const h = img.naturalHeight * scale;
        canvas.getContext('2d').drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

els.subCrownSelect.addEventListener('change', () => {
  state.subCrown = els.subCrownSelect.value;
  onSubTextChanged();
});

SUB_EFFECT_KEYS.forEach((k) => {
  els[`subFx${capitalize(k)}`].addEventListener('change', () => {
    state.subEffects[k] = els[`subFx${capitalize(k)}`].checked;
    onSubTextChanged();
  });
});

SUB_STYLE_KEYS.forEach((k) => {
  els[`subStyle${capitalize(k)}`].addEventListener('change', () => {
    state.subStyles[k] = els[`subStyle${capitalize(k)}`].checked;
    onSubTextChanged();
  });
});

els.userShadowCheckbox.addEventListener('change', () => {
  state.userShadow.enabled = els.userShadowCheckbox.checked;
  onSubTextChanged();
});
els.userShadowColor.addEventListener('input', () => {
  state.userShadow.color = els.userShadowColor.value;
  onSubTextChanged();
});

els.subBadgeFile.addEventListener('change', async () => {
  const file = els.subBadgeFile.files[0];
  if (!file) return;
  try {
    setSubBadgeUrl(await fileToBadgeDataUrl(file));
    setBadgeStatus('badgeLoaded');
  } catch (err) {
    setBadgeStatus('badgeError');
  }
  els.subBadgeFile.value = '';
});

els.subBadgeClearBtn.addEventListener('click', () => {
  setSubBadgeUrl(null);
  setBadgeStatus('');
});

// Channel sub badge from Twitch (Helix chat/badges), using the channel typed in
// the Conexiones tab and the Client ID/Secret from the Temas tab.
els.subBadgeTwitchBtn.addEventListener('click', async () => {
  const channel = readChannel(els.channelInput);
  const clientId = els.twitchClientId.value.trim();
  const clientSecret = els.twitchClientSecret.value.trim();
  if (!channel) { setBadgeStatus('badgeNoChannel'); return; }
  if (!clientId || !clientSecret) { setBadgeStatus('badgeNoCreds'); return; }
  setBadgeStatus('badgeLoading');
  try {
    const token = await getTwitchAppToken(clientId, clientSecret);
    const headers = { 'Client-Id': clientId, Authorization: `Bearer ${token}` };
    const userRes = await fetch(`${TWITCH_USERS_URL}?login=${encodeURIComponent(channel)}`, { headers });
    if (!userRes.ok) throw new Error('twitch-users-request-failed');
    const user = ((await userRes.json()).data || [])[0];
    if (!user) { setBadgeStatus('badgeChannelNotFound'); return; }
    const badgeRes = await fetch(`${TWITCH_BADGES_URL}?broadcaster_id=${encodeURIComponent(user.id)}`, { headers });
    if (!badgeRes.ok) throw new Error('twitch-badges-request-failed');
    const set = ((await badgeRes.json()).data || []).find((b) => b.set_id === 'subscriber');
    const version = set && ((set.versions || []).find((v) => v.id === '0') || (set.versions || [])[0]);
    const url = version && (version.image_url_2x || version.image_url_1x);
    if (!url) { setBadgeStatus('badgeNoneFound'); return; }
    setSubBadgeUrl(url);
    setBadgeStatus('badgeLoaded');
  } catch (err) {
    console.error('Twitch sub badge fetch failed:', err);
    setBadgeStatus('badgeError');
  }
});

function applyThemeAccent(palette) {
  const [accent, hover, onAccent] = THEME_ACCENT_COLORS[palette] || THEME_ACCENT_COLORS.red;
  document.documentElement.style.setProperty('--on-accent', onAccent || '#ffffff');
  document.documentElement.style.setProperty('--theme-accent', accent);
  document.documentElement.style.setProperty('--theme-accent-hover', hover);
  wheelAccent = accent;
  refreshSubColorInputs();
}

els.colorPaletteSelect.addEventListener('change', () => {
  state.colorPalette = els.colorPaletteSelect.value;
  applyThemeAccent(state.colorPalette);
  drawWheel();
  syncPaletteSwatches();
});

// Palette swatches on the main page; they drive the same select as the settings window
function syncPaletteSwatches() {
  document.querySelectorAll('.palette-swatches button').forEach((b) => {
    b.classList.toggle('on', b.dataset.p === els.colorPaletteSelect.value);
  });
  // preview of the slice colors of the chosen palette (settings window)
  const strip = document.getElementById('paletteStrip');
  if (strip) {
    strip.innerHTML = '';
    for (let i = 0; i < 10; i += 1) {
      const c = document.createElement('i');
      c.style.background = slicePaint(i, 10).color;
      strip.appendChild(c);
    }
  }
}

// "100%" readouts next to the sliders of the settings window
function syncRangeValues() {
  document.querySelectorAll('.val[data-for]').forEach((v) => {
    const input = document.getElementById(v.dataset.for);
    if (input) v.textContent = `${input.value}%`;
  });
}
document.addEventListener('input', (ev) => {
  if (ev.target.matches && ev.target.matches('input[type="range"]')) syncRangeValues();
});
document.querySelectorAll('.palette-swatches').forEach((swatchBox) => {
  [...els.colorPaletteSelect.options].forEach((opt) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.p = opt.value;
    b.title = opt.textContent;
    b.style.background = opt.value === 'rainbow'
      ? 'conic-gradient(#e33, #ea3, #3c4, #3ae, #93e, #e33)'
      : opt.value === 'black'
        ? '#0b0b10'
        : (THEME_ACCENT_COLORS[opt.value] || THEME_ACCENT_COLORS.red)[0];
    b.addEventListener('click', () => {
      els.colorPaletteSelect.value = opt.value;
      els.colorPaletteSelect.dispatchEvent(new Event('change'));
    });
    swatchBox.appendChild(b);
  });
});
syncPaletteSwatches();

els.exportBtn.addEventListener('click', async () => {
  const text = state.participants.join('\n');
  els.importExportArea.value = text;
  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    // Clipboard permissions may be unavailable; the textarea still holds the list
  }
});

function readImportLines() {
  return els.importExportArea.value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function replaceParticipants(lines) {
  state.participants = lines;
  const stillPresent = new Set(lines);
  [...state.subNames].forEach((name) => {
    if (!stillPresent.has(name)) state.subNames.delete(name);
  });
  chancePins().forEach(([name]) => forgetShare(name));
  renderParticipants();
  drawWheel();
}

// --- Theme storage (IndexedDB: images live in this browser, not a server) ---
const THEMES_DB_NAME = 'htzroulette-themes';
const THEMES_STORE = 'themes';

function openThemesDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(THEMES_DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(THEMES_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveThemeToDB(name, data) {
  const db = await openThemesDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(THEMES_STORE, 'readwrite');
    tx.objectStore(THEMES_STORE).put(data, name);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadThemeNamesFromDB() {
  const db = await openThemesDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(THEMES_STORE, 'readonly');
    const req = tx.objectStore(THEMES_STORE).getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadThemeFromDB(name) {
  const db = await openThemesDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(THEMES_STORE, 'readonly');
    const req = tx.objectStore(THEMES_STORE).get(name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function deleteThemeFromDB(name) {
  const db = await openThemesDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(THEMES_STORE, 'readwrite');
    tx.objectStore(THEMES_STORE).delete(name);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function refreshThemeSelect() {
  const names = await loadThemeNamesFromDB();
  els.themeSelect.innerHTML = `<option value="">${t('themeNone')}</option>`;
  names.forEach((name) => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    els.themeSelect.appendChild(option);
  });
}

async function applyTheme(themeName) {
  state.playerImageMap.clear();
  state.fullWheelImageUrl = null;
  els.deleteThemeBtn.classList.toggle('hidden', !themeName);

  if (!themeName) {
    state.themeImages = { bg: [], roulette: [] };
    document.body.style.backgroundImage = '';
    drawWheel();
    return;
  }

  const data = await loadThemeFromDB(themeName);
  if (!data) return;

  const bgUrls = data.bg.map((blob) => URL.createObjectURL(blob));
  const rouletteUrls = data.roulette.map((blob) => URL.createObjectURL(blob));
  state.themeImages = { bg: bgUrls, roulette: rouletteUrls };

  document.body.style.backgroundImage = bgUrls.length > 0 ? `url("${pickRandom(bgUrls)}")` : '';
  if (rouletteUrls.length > 0) state.fullWheelImageUrl = pickRandom(rouletteUrls);

  drawWheel();
}

els.themeSelect.addEventListener('change', () => {
  applyTheme(els.themeSelect.value);
});

els.rouletteImageModeSelect.addEventListener('change', () => {
  state.rouletteImageMode = els.rouletteImageModeSelect.value;
  drawWheel();
});

els.saveThemeBtn.addEventListener('click', async () => {
  const name = els.newThemeName.value.trim();
  if (!name) return;
  const bgFiles = Array.from(els.newThemeBgFiles.files || []);
  const rouletteFiles = Array.from(els.newThemeRouletteFiles.files || []);
  await saveThemeToDB(name, { bg: bgFiles, roulette: rouletteFiles });
  els.newThemeName.value = '';
  els.newThemeBgFiles.value = '';
  els.newThemeRouletteFiles.value = '';
  await refreshThemeSelect();
  els.themeSelect.value = name;
  applyTheme(name);
});

els.deleteThemeBtn.addEventListener('click', async () => {
  const name = els.themeSelect.value;
  if (!name) return;
  await deleteThemeFromDB(name);
  await refreshThemeSelect();
  applyTheme('');
});

// --- Sound effects (sound packs) ---
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

// Unlock/create the AudioContext on the first user gesture so it is already
// running (not suspended) when a spin starts from a background tab.
function unlockAudio() {
  try { getAudioCtx(); } catch (err) { /* audio unavailable */ }
}
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
  window.addEventListener(ev, unlockAudio, { passive: true });
});
document.addEventListener('visibilitychange', () => {
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
});

// Sound packs. 'original' is synthesized (a tick while spinning, one sound when it
// lands). 'minecraft' uses samples: click = each wheel tick, orb = someone is
// selected but the game goes on, levelup = a final winner is chosen.
const SOUND_PACKS = {
  original: null,
  minecraft: {
    click: { url: 'sounds/minecraft/click.ogg', gain: 0.5 },
    orb: { url: 'sounds/minecraft/orb.ogg', gain: 0.6 },
    levelup: { url: 'sounds/minecraft/levelup.ogg', gain: 0.6 },
  },
};
// Which sample plays for each kind of sound
const SOUND_SAMPLE_FOR = { tick: 'click', select: 'orb', final: 'levelup' };
const soundBuffers = {}; // pack -> { sampleName: AudioBuffer }
const soundLoads = {}; // pack -> Promise

// Decoding with an OfflineAudioContext needs no user gesture, and the
// resulting buffers can be played by any AudioContext.
function decodeSample(arrayBuffer) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const decoder = new Offline(1, 1, 44100);
  return new Promise((resolve, reject) => {
    const maybePromise = decoder.decodeAudioData(arrayBuffer, resolve, reject);
    if (maybePromise && typeof maybePromise.catch === 'function') maybePromise.catch(() => {});
  });
}

function loadSoundPack(pack) {
  const samples = SOUND_PACKS[pack];
  if (!samples) return Promise.resolve();
  if (soundLoads[pack]) return soundLoads[pack];
  soundBuffers[pack] = {};
  soundLoads[pack] = Promise.all(Object.entries(samples).map(async ([name, { url }]) => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      soundBuffers[pack][name] = await decodeSample(await res.arrayBuffer());
    } catch (err) {
      // Falls back to the original synthesized sound for this one
      console.warn(`Sound "${name}" of pack "${pack}" could not be loaded`, err);
    }
  }));
  return soundLoads[pack];
}

function getPackSample(name) {
  const samples = SOUND_PACKS[state.soundPack];
  const buffer = samples && soundBuffers[state.soundPack] && soundBuffers[state.soundPack][name];
  return buffer ? { buffer, gain: samples[name].gain } : null;
}

function scheduleTick(ctx, when) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = 900;
  gain.gain.setValueAtTime(0.12, when);
  gain.gain.exponentialRampToValueAtTime(0.001, when + 0.04);
  osc.connect(gain).connect(audioOut(ctx));
  osc.start(when);
  osc.stop(when + 0.05);
}

function scheduleLanding(ctx, when) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(420, when);
  osc.frequency.exponentialRampToValueAtTime(140, when + 0.35);
  gain.gain.setValueAtTime(0.35, when);
  gain.gain.exponentialRampToValueAtTime(0.001, when + 0.45);
  osc.connect(gain).connect(audioOut(ctx));
  osc.start(when);
  osc.stop(when + 0.45);
}

// kind: 'tick' | 'select' | 'final'. Uses the current pack's sample, or the
// original synthesized sound when the pack has none for it (or it isn't loaded).
function scheduleSound(ctx, kind, when, gainScale = 1) {
  const sample = getPackSample(SOUND_SAMPLE_FOR[kind]);
  if (sample) {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = sample.buffer;
    gain.gain.value = sample.gain * gainScale;
    src.connect(gain).connect(audioOut(ctx));
    src.start(when);
    return;
  }
  if (kind === 'tick') scheduleTick(ctx, when);
  else scheduleLanding(ctx, when);
}

// Times (ms from the start of the spin) at which a slice boundary crosses an arrow
function computeTickTimesMs({ startRotation, targetRotation, duration }) {
  const slices = sliceGeometry(wheelSlots().length);
  const times = [];
  const MIN_TICK_GAP_MS = 20;
  let lastIndex = null;
  let lastTickMs = -Infinity;
  for (let ms = 0; ms <= duration; ms += 2) {
    const rot = startRotation + (targetRotation - startRotation) * spinEasing(ms / duration);
    const idx = slices.at(normalizeAngle(-effectiveRotation(rot)));
    if (lastIndex !== null && idx !== lastIndex && ms - lastTickMs >= MIN_TICK_GAP_MS) {
      times.push(ms);
      lastTickMs = ms;
    }
    lastIndex = idx;
  }
  return times;
}

// The spin is fully deterministic (same easing/duration as the animation), so
// every tick and the end sound are computed up front and scheduled on the
// audio clock. The audio thread plays them on time regardless of whether the
// tab is in the background or the main thread is throttled.
function scheduleSpinSounds({ startRotation, targetRotation, duration, endKind }) {
  if (IS_OVERLAY && !OVERLAY_SOUND) return;
  let ctx;
  try {
    ctx = getAudioCtx();
  } catch (err) {
    return;
  }
  loadSoundPack(state.soundPack); // no-op when already loaded
  const startPerf = performance.now();

  const tickTimesMs = computeTickTimesMs({ startRotation, targetRotation, duration });

  const schedule = () => {
    try {
      const elapsedMs = performance.now() - startPerf;
      const spinStartOnAudioClock = ctx.currentTime - elapsedMs / 1000;
      tickTimesMs.forEach((ms, i) => {
        if (ms < elapsedMs) return;
        // Sampled clicks pile up when the wheel is fast, so quiet them down when ticks are dense
        const gapMs = i === 0 ? Infinity : ms - tickTimesMs[i - 1];
        const density = Math.min(1, Math.max(0.35, gapMs / 80));
        scheduleSound(ctx, 'tick', spinStartOnAudioClock + ms / 1000, density);
      });
      if (duration >= elapsedMs) {
        scheduleSound(ctx, endKind === 'final' ? 'final' : 'select', spinStartOnAudioClock + duration / 1000);
      }
    } catch (err) {
      // Audio may be unavailable/blocked; fail silently
    }
  };

  if (ctx.state === 'running') schedule();
  else ctx.resume().then(schedule).catch(() => {});
}

// Plays one sound of the current pack (used by the preview buttons)
function previewSound(kind) {
  try {
    const ctx = getAudioCtx();
    scheduleSound(ctx, kind, ctx.currentTime + 0.02);
  } catch (err) {
    // Audio unavailable
  }
}

els.soundPackSelect.addEventListener('change', () => {
  state.soundPack = SOUND_PACKS[els.soundPackSelect.value] !== undefined ? els.soundPackSelect.value : 'original';
  loadSoundPack(state.soundPack);
  saveState();
});
els.soundPreviewTick.addEventListener('click', () => previewSound('tick'));
els.soundPreviewSelect.addEventListener('click', () => previewSound('select'));
els.soundPreviewFinal.addEventListener('click', () => previewSound('final'));

// --- Persist settings + participants across page reloads ---
const SAVED_STATE_KEY = 'htz_saved_state';

function saveState() {
  if (IS_OVERLAY) return;
  queueOverlaySync();
  if (activeWheel === manualWheel) {
    saveManualWheel(); // manual.js
    return;
  }
  try {
    const data = {
      participants: state.participants,
      recentOrder: state.recentOrder,
      subNames: [...state.subNames],
      platforms: platformsInDraw(),
      eliminatedLog: state.eliminatedLog,
      winnersLog: state.winnersLog,
      winnersBase: state.winnersBase,
      chances: !!state.pins,
      pins: chancePins(),
      spinDuration: els.spinDurationInput.value,
      spinStyle: els.spinStyleSelect.value,
      mode: els.modeSelect.value,
      eliminationSubMode: els.eliminationSubMode.value,
      eliminationArrowCount: els.eliminationArrowCount.value,
      eliminationFinalWinnersCount: els.eliminationFinalWinnersCount.value,
      winnersSubMode: els.winnersSubMode.value,
      winnersCount: els.winnersCountInput.value,
      autoMode: els.autoModeCheckbox.checked,
      autoWait: els.autoWaitInput.value,
      idleSpin: els.idleSpinCheckbox.checked,
      idleSpeed: els.idleSpinSpeed.value,
      subBonusEnabled: els.subBonusCheckbox.checked,
      subExtraTier1: els.subExtraTier1.value,
      subExtraTier2: els.subExtraTier2.value,
      subExtraTier3: els.subExtraTier3.value,
      colorPalette: state.colorPalette,
      subColors: state.subColors,
      subText: getSubTextSettings(),
      soundPack: state.soundPack,
      wheelScale: els.wheelScaleSlider.value,
      wheelFontSize: els.wheelFontSizeSlider.value,
      theme: els.themeSelect.value,
      rouletteImageMode: state.rouletteImageMode,
      joinCommand: els.joinCommandInput.value,
      subsOnly: els.subsOnlyCheckbox.checked,
      cmdPrefix: els.cmdPrefixInput.value,
      modCmdEnabled: els.modCmdEnabled.checked,
      modCmdAllowMods: els.modCmdAllowMods.checked,
      modCmdWhitelist: els.modCmdWhitelist.value,
    };
    localStorage.setItem(SAVED_STATE_KEY, JSON.stringify(data));
  } catch (err) {
    // Storage may be unavailable (private browsing, quota); ignore
  }
}

function loadSavedState() {
  try {
    const raw = localStorage.getItem(SAVED_STATE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

async function applySavedState() {
  const data = loadSavedState();
  if (!data) return;

  state.participants = Array.isArray(data.participants) ? data.participants : [];
  state.recentOrder = Array.isArray(data.recentOrder) ? data.recentOrder.filter((n) => typeof n === 'string') : [];
  state.subNames = new Set(Array.isArray(data.subNames) ? data.subNames : []);
  Object.entries(data.platforms || {}).forEach(([n, p]) => state.participantPlatform.set(n, p));
  state.eliminatedLog = Array.isArray(data.eliminatedLog) ? data.eliminatedLog : [];
  state.winnersLog = Array.isArray(data.winnersLog) ? data.winnersLog : [];
  state.winnersBase = Math.min(Number(data.winnersBase) || 0, state.winnersLog.length);

  setChances(data.chances === true, readPins(data.pins));

  if (data.spinDuration != null) els.spinDurationInput.value = data.spinDuration;
  if (data.spinStyle === 'wheel' || data.spinStyle === 'arrows') els.spinStyleSelect.value = data.spinStyle;
  if (data.mode != null) els.modeSelect.value = data.mode;
  if (data.eliminationSubMode != null) els.eliminationSubMode.value = data.eliminationSubMode;
  if (data.eliminationArrowCount != null) els.eliminationArrowCount.value = data.eliminationArrowCount;
  if (data.eliminationFinalWinnersCount != null) {
    els.eliminationFinalWinnersCount.value = data.eliminationFinalWinnersCount;
  }
  if (data.winnersSubMode != null) els.winnersSubMode.value = data.winnersSubMode;
  if (data.winnersCount != null) els.winnersCountInput.value = data.winnersCount;
  els.autoModeCheckbox.checked = !!data.autoMode;
  els.idleSpinCheckbox.checked = data.idleSpin !== false; // on by default
  if (['3', '6', '12'].includes(String(data.idleSpeed))) els.idleSpinSpeed.value = String(data.idleSpeed);
  if (data.autoWait != null) els.autoWaitInput.value = data.autoWait;
  els.subBonusCheckbox.checked = !!data.subBonusEnabled;
  if (data.subExtraTier1 != null) els.subExtraTier1.value = data.subExtraTier1;
  if (data.subExtraTier2 != null) els.subExtraTier2.value = data.subExtraTier2;
  if (data.subExtraTier3 != null) els.subExtraTier3.value = data.subExtraTier3;

  if (data.colorPalette) {
    state.colorPalette = data.colorPalette;
    els.colorPaletteSelect.value = data.colorPalette;
    applyThemeAccent(data.colorPalette);
  }
  if (data.subColors) {
    ['fill', 'stroke', 'glow'].forEach((k) => {
      const v = data.subColors[k];
      state.subColors[k] = typeof v === 'string' && HEX_COLOR_RE.test(v) ? v : null;
    });
    refreshSubColorInputs();
  }
  if (data.subText) applySubTextSettings(data.subText);
  if (typeof data.soundPack === 'string' && data.soundPack in SOUND_PACKS) {
    state.soundPack = data.soundPack;
    els.soundPackSelect.value = data.soundPack;
  }
  if (data.wheelScale != null) {
    els.wheelScaleSlider.value = data.wheelScale;
    applyWheelScale(data.wheelScale);
  }
  if (data.wheelFontSize != null) {
    els.wheelFontSizeSlider.value = data.wheelFontSize;
    state.wheelFontScale = data.wheelFontSize / 100;
  }
  if (data.rouletteImageMode) {
    state.rouletteImageMode = data.rouletteImageMode;
    els.rouletteImageModeSelect.value = data.rouletteImageMode;
  }
  if (data.joinCommand) {
    els.joinCommandInput.value = data.joinCommand;
    state.joinCommand = data.joinCommand.trim().toLowerCase() || '!join';
  }
  els.subsOnlyCheckbox.checked = !!data.subsOnly;
  if (data.cmdPrefix != null) els.cmdPrefixInput.value = data.cmdPrefix;
  els.modCmdEnabled.checked = !!data.modCmdEnabled;
  if (data.modCmdAllowMods != null) els.modCmdAllowMods.checked = !!data.modCmdAllowMods;
  if (data.modCmdWhitelist != null) els.modCmdWhitelist.value = data.modCmdWhitelist;

  if (data.theme) {
    els.themeSelect.value = data.theme;
    await applyTheme(data.theme);
  }
}

[
  els.spinDurationInput, els.modeSelect, els.eliminationSubMode, els.eliminationArrowCount,
  els.eliminationFinalWinnersCount, els.winnersSubMode, els.winnersCountInput, els.autoModeCheckbox,
  els.autoWaitInput, els.idleSpinCheckbox, els.idleSpinSpeed, els.subBonusCheckbox, els.subExtraTier1, els.subExtraTier2, els.subExtraTier3,
  els.colorPaletteSelect, els.wheelScaleSlider, els.wheelFontSizeSlider, els.rouletteImageModeSelect, els.joinCommandInput,
  els.subsOnlyCheckbox, els.cmdPrefixInput, els.modCmdEnabled, els.modCmdAllowMods, els.modCmdWhitelist,
].forEach((el) => el.addEventListener('change', saveState));

// --- Debug mode: temporary drag-to-reorder for layout tuning (flex `order`,
// so gaps/margins/padding stay exactly as configured; nothing is persisted) ---
// --- Movable boxes (debug mode) ---
// Every box can be dragged on its own. Positions snap to a grid so nothing ends
// up misaligned, and they are saved in localStorage. Moving a box for the first
// time switches the page from the flow layout to a free layout (each box gets
// absolute left/top); "Restablecer disposición" goes back to the original one.
const LAYOUT_KEY = 'htz_layout';
const LAYOUT_GRID = 20;
const LAYOUT_BOXES = [
  { id: 'wheel', selector: '#wheelBox', labelKey: 'layoutBoxWheel' },
  { id: 'eliminated', selector: '.eliminated-panel', labelKey: 'layoutBoxEliminated' },
  { id: 'messages', selector: '#messagesBox', labelKey: 'layoutBoxMessages' },
  { id: 'participants', selector: '.participants', labelKey: 'layoutBoxParticipants' },
  { id: 'controls', selector: '.participants-controls', labelKey: 'layoutBoxControls' },
  { id: 'winners', selector: '.logs-box', labelKey: 'layoutBoxWinners' },
  { id: 'settings', selector: '.settings', labelKey: 'layoutBoxSettings' },
];
let layoutEditing = false;
let layoutDrag = null;
let layoutResizeObserver = null;

const layoutMain = () => document.querySelector('main');
const layoutBoxEl = (id) => document.querySelector(`[data-layout-id="${id}"]`);
const snapToGrid = (value) => Math.round(value / LAYOUT_GRID) * LAYOUT_GRID;
const isCustomLayout = () => document.body.classList.contains('custom-layout');

// Keeps the free layout consistent: the page is tall enough for the lowest box.
function refreshLayoutMetrics() {
  if (!isCustomLayout()) return;
  let bottom = 0;
  LAYOUT_BOXES.forEach(({ id }) => {
    const el = layoutBoxEl(id);
    if (el) bottom = Math.max(bottom, el.offsetTop + el.offsetHeight);
  });
  layoutMain().style.minHeight = `${bottom + LAYOUT_GRID}px`;
  layoutMain().style.setProperty('--boxes-height', `${bottom + LAYOUT_GRID}px`); // the manual wheel goes below
}

function applyLayout(positions) {
  document.body.classList.add('custom-layout');
  LAYOUT_BOXES.forEach(({ id }) => {
    const el = layoutBoxEl(id);
    if (!el) return;
    const pos = positions[id] || { x: 0, y: 0 };
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
  });
  if (typeof ResizeObserver !== 'undefined' && !layoutResizeObserver) {
    layoutResizeObserver = new ResizeObserver(() => refreshLayoutMetrics());
    LAYOUT_BOXES.forEach(({ id }) => {
      const el = layoutBoxEl(id);
      if (el) layoutResizeObserver.observe(el);
    });
  }
  refreshLayoutMetrics();
}

// Turns the current flow layout into positions (snapped to the grid)
function freezeLayout() {
  document.body.classList.remove('dual'); // measured without the manual wheel, which goes below the boxes
  const mainRect = layoutMain().getBoundingClientRect();
  const positions = {};
  LAYOUT_BOXES.forEach(({ id }) => {
    const el = layoutBoxEl(id);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    positions[id] = {
      x: Math.max(0, snapToGrid(rect.left - mainRect.left)),
      y: Math.max(0, snapToGrid(rect.top - mainRect.top)),
    };
  });
  document.body.classList.toggle('dual', manualWheel.visible);
  applyLayout(positions);
  saveLayout();
}

function saveLayout() {
  if (!isCustomLayout()) return;
  const boxes = {};
  LAYOUT_BOXES.forEach(({ id }) => {
    const el = layoutBoxEl(id);
    if (el) boxes[id] = { x: parseInt(el.style.left, 10) || 0, y: parseInt(el.style.top, 10) || 0 };
  });
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, grid: LAYOUT_GRID, boxes }));
  } catch (err) {
    // Storage may be unavailable; the layout just won't persist
  }
}

function loadLayout() {
  try {
    const data = JSON.parse(localStorage.getItem(LAYOUT_KEY));
    if (!data || typeof data.boxes !== 'object' || data.boxes === null) return null;
    const positions = {};
    LAYOUT_BOXES.forEach(({ id }) => {
      const p = data.boxes[id];
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        positions[id] = { x: Math.max(0, Math.round(p.x)), y: Math.max(0, Math.round(p.y)) };
      }
    });
    return Object.keys(positions).length ? positions : null;
  } catch (err) {
    return null;
  }
}

function resetLayout() {
  try {
    localStorage.removeItem(LAYOUT_KEY);
  } catch (err) {
    // ignore
  }
  document.body.classList.remove('custom-layout');
  LAYOUT_BOXES.forEach(({ id }) => {
    const el = layoutBoxEl(id);
    if (!el) return;
    el.style.left = '';
    el.style.top = '';
    el.style.height = '';
  });
  layoutMain().style.minHeight = '';
}

function onLayoutPointerDown(e) {
  if (!layoutEditing || e.button !== 0) return;
  const box = e.currentTarget;
  e.preventDefault();
  if (!isCustomLayout()) freezeLayout();
  if (box.setPointerCapture) box.setPointerCapture(e.pointerId);
  layoutDrag = {
    box,
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    origX: parseInt(box.style.left, 10) || 0,
    origY: parseInt(box.style.top, 10) || 0,
  };
  box.classList.add('layout-dragging');
}

function onLayoutPointerMove(e) {
  if (!layoutDrag || layoutDrag.pointerId !== e.pointerId || layoutDrag.box !== e.currentTarget) return;
  const { box } = layoutDrag;
  const maxX = Math.max(0, Math.floor((layoutMain().clientWidth - box.offsetWidth) / LAYOUT_GRID) * LAYOUT_GRID);
  const x = Math.min(maxX, Math.max(0, snapToGrid(layoutDrag.origX + e.clientX - layoutDrag.startX)));
  const y = Math.max(0, snapToGrid(layoutDrag.origY + e.clientY - layoutDrag.startY));
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
  refreshLayoutMetrics();
}

function onLayoutPointerUp(e) {
  if (!layoutDrag || layoutDrag.pointerId !== e.pointerId || layoutDrag.box !== e.currentTarget) return;
  const { box } = layoutDrag;
  if (box.releasePointerCapture) {
    try { box.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
  }
  box.classList.remove('layout-dragging');
  layoutDrag = null;
  saveLayout();
  refreshLayoutMetrics();
}

function initLayoutBoxes() {
  LAYOUT_BOXES.forEach(({ id, selector, labelKey }) => {
    const el = document.querySelector(selector);
    if (!el) return;
    el.classList.add('layout-box');
    el.dataset.layoutId = id;
    el.dataset.layoutLabel = t(labelKey);
    el.addEventListener('pointerdown', onLayoutPointerDown);
    el.addEventListener('pointermove', onLayoutPointerMove);
    el.addEventListener('pointerup', onLayoutPointerUp);
    el.addEventListener('pointercancel', onLayoutPointerUp);
  });
  // While editing, clicks on boxes must not trigger their actions (e.g. spinning the wheel)
  document.addEventListener('click', (e) => {
    if (layoutEditing && e.target.closest && e.target.closest('.layout-box')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  const saved = loadLayout();
  if (saved) applyLayout(saved);
}

function setDebugMode(enabled) {
  layoutEditing = enabled;
  document.body.classList.toggle('debug-mode', enabled);
}

els.debugModeCheckbox.addEventListener('change', () => {
  setDebugMode(els.debugModeCheckbox.checked);
});
els.resetLayoutBtn.addEventListener('click', resetLayout);
els.spinStyleSelect.addEventListener('change', () => {
  drawWheel();
  saveState();
});

// --- Floating windows (timer, images) ---
// Draggable by the title bar, snapped to the same grid as the boxes and kept inside the
// viewport. Clicking a window brings it to the front (always below the settings window).
const floatingWindows = [];

function bringFloatingToFront(el) {
  floatingWindows.forEach((w) => {
    w.el.style.zIndex = w.el === el ? '41' : '40';
  });
}

function initFloatingWindow({ el, header, settings, fallback, save }) {
  const win = { el };
  floatingWindows.push(win);

  win.place = (x, y) => {
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(0, Math.floor((window.innerWidth - rect.width) / LAYOUT_GRID) * LAYOUT_GRID);
    const maxY = Math.max(0, Math.floor((window.innerHeight - rect.height) / LAYOUT_GRID) * LAYOUT_GRID);
    const pos = settings.pos || fallback(rect);
    const nx = Math.min(maxX, Math.max(0, snapToGrid(x === undefined ? pos.x : x)));
    const ny = Math.min(maxY, Math.max(0, snapToGrid(y === undefined ? pos.y : y)));
    el.style.left = `${nx}px`;
    el.style.top = `${ny}px`;
    return { x: nx, y: ny };
  };

  let drag = null;
  el.addEventListener('pointerdown', () => bringFloatingToFront(el));
  header.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const rect = el.getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    header.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  header.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    win.place(e.clientX - drag.dx, e.clientY - drag.dy);
  });
  const endDrag = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    drag = null;
    settings.pos = win.place(parseInt(el.style.left, 10), parseInt(el.style.top, 10));
    save();
  };
  header.addEventListener('pointerup', endDrag);
  header.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', () => {
    if (!el.hidden) win.place();
  });
  return win;
}

// Resize like a normal window: handles on the 4 edges and 4 corners. Every edge that
// moves snaps to the grid, so the window keeps its alignment with the boxes (position
// and size always end up as multiples of the grid). Keeps min size and stays on screen.
function initFloatingResize({ el, settings, min, save }) {
  const floorGrid = (v) => Math.floor(v / LAYOUT_GRID) * LAYOUT_GRID;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].forEach((edge) => {
    const handle = document.createElement('div');
    handle.className = `resize-handle resize-${edge}`;
    handle.dataset.edge = edge;
    el.appendChild(handle);
    let drag = null;

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const rect = el.getBoundingClientRect();
      drag = {
        id: e.pointerId, x: e.clientX, y: e.clientY,
        left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
      };
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    handle.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      let { left, top, right, bottom } = drag;
      if (edge.includes('e')) right = clamp(snapToGrid(drag.right + dx), drag.left + min.w, floorGrid(window.innerWidth));
      if (edge.includes('w')) left = clamp(snapToGrid(drag.left + dx), 0, drag.right - min.w);
      if (edge.includes('s')) bottom = clamp(snapToGrid(drag.bottom + dy), drag.top + min.h, floorGrid(window.innerHeight));
      if (edge.includes('n')) top = clamp(snapToGrid(drag.top + dy), 0, drag.bottom - min.h);
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.style.width = `${right - left}px`;
      el.style.height = `${bottom - top}px`;
      settings.pos = { x: left, y: top };
      settings.size = { w: right - left, h: bottom - top };
    });

    const end = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      drag = null;
      if (handle.releasePointerCapture) {
        try { handle.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
      }
      save();
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
}

// --- Timer widget ---
// A floating countdown (30s / 1m / 5m / custom). When it ends it sounds an alarm and
// can optionally run actions (shuffle, close/open joins, spin). By default it only
// sounds the alarm. The countdown is driven by a worker timer and a monotonic clock,
// so it keeps running when the tab is in the background.
const TIMER_KEY = 'htz_timer';
const TIMER_TICK_MS = 200;
const TIMER_MAX_SECONDS = 24 * 3600 - 1;
const timerSettings = {
  visible: false,
  alarm: true,
  actions: { shuffle: false, closeJoin: false, openJoin: false, spin: false },
  pos: null, // { x, y } in viewport px, always on the grid
  custom: { h: 0, m: 2, s: 0 }, // last value picked with "..."
};
const timer = { status: 'idle', totalMs: 0, endAt: 0, remainingMs: 0, tickId: null, doneText: '' };
const TIMER_ACTION_IDS = {
  shuffle: 'timerActShuffle',
  closeJoin: 'timerActCloseJoin',
  openJoin: 'timerActOpenJoin',
  spin: 'timerActSpin',
};
const TIMER_PICKER_MAX = { h: 23, m: 59, s: 59 };
const timerPickerValue = { h: 0, m: 0, s: 0 };
const timerBaseTitle = document.title;
let timerWin = null;

function saveTimerSettings() {
  try {
    localStorage.setItem(TIMER_KEY, JSON.stringify(timerSettings));
  } catch (err) {
    // Storage may be unavailable; settings just won't persist
  }
}

function loadTimerSettings() {
  try {
    const data = JSON.parse(localStorage.getItem(TIMER_KEY));
    if (!data || typeof data !== 'object') return;
    timerSettings.visible = !!data.visible;
    timerSettings.alarm = data.alarm !== false;
    Object.keys(timerSettings.actions).forEach((k) => {
      timerSettings.actions[k] = !!(data.actions && data.actions[k]);
    });
    if (timerSettings.actions.closeJoin && timerSettings.actions.openJoin) timerSettings.actions.openJoin = false;
    if (data.pos && Number.isFinite(data.pos.x) && Number.isFinite(data.pos.y)) {
      timerSettings.pos = { x: data.pos.x, y: data.pos.y };
    }
    if (data.custom) {
      const clamp = (v, max) => Math.min(max, Math.max(0, Math.floor(Number(v)) || 0));
      timerSettings.custom = {
        h: clamp(data.custom.h, TIMER_PICKER_MAX.h),
        m: clamp(data.custom.m, TIMER_PICKER_MAX.m),
        s: clamp(data.custom.s, TIMER_PICKER_MAX.s),
      };
    }
  } catch (err) {
    // Unreadable data: keep the defaults
  }
}

function formatTimer(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function showTimerView(view) {
  els.timerIdle.hidden = view !== 'idle';
  els.timerPicker.hidden = view !== 'picker';
  els.timerRun.hidden = view !== 'run';
}

function renderTimer() {
  const { status } = timer;
  const remaining = status === 'running' ? Math.max(0, timer.endAt - performance.now()) : timer.remainingMs;
  const text = formatTimer(remaining);
  els.timerDisplay.textContent = text;
  els.timerProgressBar.style.width = timer.totalMs
    ? `${Math.max(0, Math.min(100, (remaining / timer.totalMs) * 100))}%`
    : '0%';
  els.timerWidget.dataset.status = status;
  els.timerPauseBtn.hidden = status === 'finished';
  els.timerRepeatBtn.hidden = status !== 'finished';
  els.timerPauseBtn.textContent = t(status === 'paused' ? 'timerResume' : 'timerPause');
  els.timerCancelBtn.textContent = t(status === 'finished' ? 'timerClose' : 'timerCancel');
  if (status === 'paused') els.timerStatus.textContent = t('timerPausedLabel');
  else if (status === 'finished') els.timerStatus.textContent = [t('timerTimeUp'), timer.doneText].filter(Boolean).join(' · ');
  else els.timerStatus.textContent = '';

  // Visible even when the widget is hidden or the tab is in the background
  const counting = status === 'running' || status === 'paused';
  els.timerBtn.textContent = counting ? `⏱ ${text}` : '⏱';
  els.timerBtn.classList.toggle('timer-active', counting);
  document.title = counting ? `⏱ ${text} · ${timerBaseTitle}` : timerBaseTitle;
}

function stopTimerTick() {
  if (timer.tickId !== null) {
    bgTimers.clear(timer.tickId);
    timer.tickId = null;
  }
}

function timerTick() {
  if (timer.status !== 'running') return;
  if (timer.endAt - performance.now() <= 0) finishTimer();
  else renderTimer();
}

function startTimer(seconds) {
  const sec = Math.max(1, Math.min(TIMER_MAX_SECONDS, Math.floor(seconds)));
  stopTimerTick();
  timer.status = 'running';
  timer.totalMs = sec * 1000;
  timer.remainingMs = timer.totalMs;
  timer.endAt = performance.now() + timer.totalMs;
  timer.doneText = '';
  timer.tickId = bgTimers.interval(timerTick, TIMER_TICK_MS);
  try {
    getAudioCtx(); // create/unlock audio now, inside the click, so the alarm can sound later
  } catch (err) {
    // Audio unavailable
  }
  showTimerView('run');
  renderTimer();
}

function pauseTimer() {
  if (timer.status !== 'running') return;
  timer.remainingMs = Math.max(0, timer.endAt - performance.now());
  timer.status = 'paused';
  stopTimerTick();
  renderTimer();
}

function resumeTimer() {
  if (timer.status !== 'paused') return;
  timer.endAt = performance.now() + timer.remainingMs;
  timer.status = 'running';
  timer.tickId = bgTimers.interval(timerTick, TIMER_TICK_MS);
  renderTimer();
}

function cancelTimer() {
  stopTimerTick();
  timer.status = 'idle';
  timer.remainingMs = 0;
  timer.totalMs = 0;
  timer.doneText = '';
  showTimerView('idle');
  renderTimer();
}

// Runs the configured actions in a fixed order: shuffle, joins, spin.
// Returns what was done (for the status line).
function runTimerActions() {
  const a = timerSettings.actions;
  const done = [];
  if (a.shuffle) {
    if (!state.animating && state.participants.length > 1) {
      shuffleParticipants();
      done.push(t('timerDoShuffle'));
    }
  }
  if (a.closeJoin) {
    setJoinAccepted(false);
    done.push(t('timerDoCloseJoin'));
  }
  if (a.openJoin) {
    setJoinAccepted(true);
    done.push(t('timerDoOpenJoin'));
  }
  if (a.spin) {
    if (state.spinning) done.push(t('timerSpinBusy'));
    else if (state.participants.length === 0) done.push(t('timerSpinEmpty'));
    else {
      spin();
      done.push(t('timerDoSpin'));
    }
  }
  return done;
}

function scheduleAlarmBeep(ctx, when, freq) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(0.28, when + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.15);
  osc.connect(gain).connect(audioOut(ctx));
  osc.start(when);
  osc.stop(when + 0.16);
}

// Three groups of three beeps (about 2.7 s), scheduled on the audio clock
function playAlarm() {
  try {
    const ctx = getAudioCtx();
    const start = () => {
      const t0 = ctx.currentTime + 0.05;
      for (let group = 0; group < 3; group += 1) {
        for (let beep = 0; beep < 3; beep += 1) {
          scheduleAlarmBeep(ctx, t0 + group * 0.9 + beep * 0.2, beep === 2 ? 1319 : 988);
        }
      }
    };
    if (ctx.state === 'running') start();
    else ctx.resume().then(start).catch(() => {});
  } catch (err) {
    // Audio unavailable
  }
}

function finishTimer() {
  stopTimerTick();
  timer.status = 'finished';
  timer.remainingMs = 0;
  const done = runTimerActions();
  timer.doneText = done.length ? t('timerDoneActions', { list: done.join(', ') }) : '';
  if (timerSettings.alarm) playAlarm();
  if (!timerSettings.visible) setTimerVisible(true); // make sure the "time's up" is seen
  showTimerView('run');
  renderTimer();
}

// ---- time picker (hours : minutes : seconds, like the Windows one) ----
function renderTimerPicker() {
  els.timerPicker.querySelectorAll('.timer-col').forEach((col) => {
    const unit = col.dataset.unit;
    const size = TIMER_PICKER_MAX[unit] + 1;
    const items = col.querySelector('.timer-col-items');
    items.innerHTML = '';
    for (let offset = -2; offset <= 2; offset += 1) {
      const value = (timerPickerValue[unit] + offset + size) % size;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `timer-col-item${offset === 0 ? ' selected' : ''}`;
      btn.dataset.offset = String(offset);
      btn.textContent = String(value).padStart(2, '0');
      btn.addEventListener('click', () => {
        timerPickerValue[unit] = value;
        renderTimerPicker();
      });
      items.appendChild(btn);
    }
  });
  els.timerPickerStart.disabled = timerPickerValue.h + timerPickerValue.m + timerPickerValue.s === 0;
}

function stepTimerPicker(unit, dir) {
  const size = TIMER_PICKER_MAX[unit] + 1;
  timerPickerValue[unit] = (timerPickerValue[unit] + dir + size) % size;
  renderTimerPicker();
}

function openTimerPicker() {
  Object.assign(timerPickerValue, timerSettings.custom);
  renderTimerPicker();
  showTimerView('picker');
}

function startFromTimerPicker() {
  const { h, m, s } = timerPickerValue;
  if (h + m + s === 0) return;
  timerSettings.custom = { h, m, s };
  saveTimerSettings();
  startTimer(h * 3600 + m * 60 + s);
}

// ---- visibility ----
function setTimerVisible(visible) {
  timerSettings.visible = visible;
  els.timerWidget.hidden = !visible;
  els.timerShowCheckbox.checked = visible;
  els.timerBtn.classList.toggle('active', visible);
  if (visible) timerWin.place();
  saveTimerSettings();
}

function initTimer() {
  loadTimerSettings();
  els.timerAlarmCheckbox.checked = timerSettings.alarm;
  Object.entries(TIMER_ACTION_IDS).forEach(([key, id]) => {
    els[id].checked = timerSettings.actions[key];
  });

  els.timerBtn.addEventListener('click', () => setTimerVisible(!timerSettings.visible));
  els.timerCloseBtn.addEventListener('click', () => setTimerVisible(false));
  els.timerShowCheckbox.addEventListener('change', () => setTimerVisible(els.timerShowCheckbox.checked));
  els.timerAlarmCheckbox.addEventListener('change', () => {
    timerSettings.alarm = els.timerAlarmCheckbox.checked;
    saveTimerSettings();
  });
  els.timerAlarmTestBtn.addEventListener('click', playAlarm);
  Object.entries(TIMER_ACTION_IDS).forEach(([key, id]) => {
    els[id].addEventListener('change', () => {
      timerSettings.actions[key] = els[id].checked;
      // "stop joins" and "accept joins" contradict each other
      if (els[id].checked && key === 'closeJoin') {
        timerSettings.actions.openJoin = false;
        els.timerActOpenJoin.checked = false;
      }
      if (els[id].checked && key === 'openJoin') {
        timerSettings.actions.closeJoin = false;
        els.timerActCloseJoin.checked = false;
      }
      saveTimerSettings();
    });
  });

  els.timerWidget.querySelectorAll('[data-seconds]').forEach((btn) => {
    btn.addEventListener('click', () => startTimer(Number(btn.dataset.seconds)));
  });
  els.timerCustomBtn.addEventListener('click', openTimerPicker);
  els.timerPickerStart.addEventListener('click', startFromTimerPicker);
  els.timerPickerCancel.addEventListener('click', () => showTimerView('idle'));
  els.timerPauseBtn.addEventListener('click', () => (timer.status === 'paused' ? resumeTimer() : pauseTimer()));
  els.timerRepeatBtn.addEventListener('click', () => startTimer(timer.totalMs / 1000));
  els.timerCancelBtn.addEventListener('click', cancelTimer);

  els.timerPicker.querySelectorAll('.timer-col').forEach((col) => {
    const unit = col.dataset.unit;
    col.addEventListener('wheel', (e) => {
      e.preventDefault();
      stepTimerPicker(unit, e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    col.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') { e.preventDefault(); stepTimerPicker(unit, -1); }
      if (e.key === 'ArrowDown') { e.preventDefault(); stepTimerPicker(unit, 1); }
    });
    col.querySelectorAll('.timer-col-arrow').forEach((arrow) => {
      arrow.addEventListener('click', () => stepTimerPicker(unit, Number(arrow.dataset.dir)));
    });
  });
  els.timerPicker.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') startFromTimerPicker();
    if (e.key === 'Escape') showTimerView('idle');
  });

  timerWin = initFloatingWindow({
    el: els.timerWidget,
    header: els.timerHeader,
    settings: timerSettings,
    fallback: (rect) => ({ x: window.innerWidth - rect.width - 40, y: 140 }),
    save: saveTimerSettings,
  });

  showTimerView('idle');
  setTimerVisible(timerSettings.visible);
  renderTimer();
}

// --- Image presets window ---
// Presets (title + image) are created like image themes: a title, a file and "Save".
// They live in IndexedDB (key = title, so saving an existing title replaces it). A
// floating window shows the one picked in its drop-down list.
const IMAGE_SETTINGS_KEY = 'htz_images';
const IMAGE_PRESETS_DB = 'htzroulette-image-presets';
const IMAGE_PRESETS_STORE = 'presets';
const IMAGE_WIN_MIN = { w: 220, h: 180 };
const imageSettings = { visible: false, pos: null, size: null, selected: '' };
let imageWin = null;
let imageWinUrl = null;
let imageManageUrl = null;
let imageShowToken = 0;
let imagePresetTitles = [];

function openImagePresetsDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IMAGE_PRESETS_DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(IMAGE_PRESETS_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbRequest(mode, fn) {
  const db = await openImagePresetsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IMAGE_PRESETS_STORE, mode);
    const req = fn(tx.objectStore(IMAGE_PRESETS_STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const saveImagePreset = (title, image) => idbRequest('readwrite', (store) => store.put({ image, savedAt: Date.now() }, title));
const loadImagePreset = (title) => idbRequest('readonly', (store) => store.get(title));
const deleteImagePreset = (title) => idbRequest('readwrite', (store) => store.delete(title));

// The title is the key, so renaming = copying the record under the new key and removing the old
// one, both in the same transaction (it either fully happens or not at all).
async function renameImagePresetDB(oldTitle, newTitle) {
  const db = await openImagePresetsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IMAGE_PRESETS_STORE, 'readwrite');
    const store = tx.objectStore(IMAGE_PRESETS_STORE);
    const getOld = store.get(oldTitle);
    const getNew = store.getKey(newTitle);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onabort = () => reject(tx.error || new Error('rename-aborted'));
    tx.onerror = () => reject(tx.error);
    getNew.onsuccess = () => {
      if (getNew.result !== undefined || !getOld.result) {
        tx.abort(); // the new title is taken, or the old preset is gone
        return;
      }
      store.put(getOld.result, newTitle);
      store.delete(oldTitle);
    };
  });
}
const listImagePresetTitles = () => idbRequest('readonly', (store) => store.getAllKeys());

function saveImageSettings() {
  try {
    localStorage.setItem(IMAGE_SETTINGS_KEY, JSON.stringify(imageSettings));
  } catch (err) {
    // Storage may be unavailable; settings just won't persist
  }
}

function loadImageSettings() {
  try {
    const data = JSON.parse(localStorage.getItem(IMAGE_SETTINGS_KEY));
    if (!data || typeof data !== 'object') return;
    imageSettings.visible = !!data.visible;
    imageSettings.selected = typeof data.selected === 'string' ? data.selected : '';
    if (data.pos && Number.isFinite(data.pos.x) && Number.isFinite(data.pos.y)) {
      imageSettings.pos = { x: data.pos.x, y: data.pos.y };
    }
    if (data.size && Number.isFinite(data.size.w) && Number.isFinite(data.size.h)) {
      imageSettings.size = { w: Math.round(data.size.w), h: Math.round(data.size.h) };
    }
  } catch (err) {
    // Unreadable data: keep the defaults
  }
}

function setImageStatus(key, params) {
  els.imagePresetStatus.textContent = key ? t(key, params) : '';
}

function setImageEditStatus(key, params) {
  els.imageEditStatus.textContent = key ? t(key, params) : '';
}

function setImagesVisible(visible) {
  imageSettings.visible = visible;
  els.imagesWidget.hidden = !visible;
  els.imagesShowCheckbox.checked = visible;
  els.imagesMenuToggle.checked = visible;
  els.imagesBtn.classList.toggle('active', visible);
  if (visible) imageWin.place();
  saveImageSettings();
}

// The 🖼 button opens a menu: a switch to turn the window on and, below it, the preset picker
function positionImagesMenu() {
  const button = els.imagesBtn.getBoundingClientRect();
  const width = els.imagesMenu.offsetWidth;
  const left = Math.min(window.innerWidth - width - 8, Math.max(8, button.right - width));
  els.imagesMenu.style.left = `${left}px`;
  els.imagesMenu.style.top = `${button.bottom + 10}px`;
  els.imagesMenu.style.setProperty('--caret', `${Math.round(button.left + button.width / 2 - left - 6)}px`);
}

function setImagesMenuOpen(open) {
  els.imagesMenu.hidden = !open;
  els.imagesBtn.setAttribute('aria-expanded', String(open));
  if (open) positionImagesMenu();
}

// Fills both lists (the window's drop-down and the one used to manage presets)
function renderImagePresetLists() {
  const fill = (select, placeholderKey) => {
    select.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = t(placeholderKey);
    select.appendChild(none);
    imagePresetTitles.forEach((title) => {
      const option = document.createElement('option');
      option.value = title;
      option.textContent = title; // text, never HTML: titles are free text
      select.appendChild(option);
    });
  };
  const managed = els.imageManageSelect.value;
  fill(els.imageWinSelect, imagePresetTitles.length ? 'imageWinNone' : 'imageWinNoPresets');
  fill(els.imageManageSelect, 'imageManageNone');
  els.imageWinSelect.value = imageSettings.selected;
  els.imageManageSelect.value = imagePresetTitles.includes(managed) ? managed : '';
  els.imageWinSelect.disabled = imagePresetTitles.length === 0;
  updateImageManage();
}

// Shows the picked preset in the window (or the matching empty message)
async function showImagePreset(title) {
  const token = ++imageShowToken;
  // The preset's name is the window's only title ("Imágenes" while none is selected)
  els.imagesTitleText.textContent = title || t('tabImages');
  els.imagesTitleText.title = title || t('tabImages');
  let url = null;
  if (title) {
    const data = await loadImagePreset(title).catch(() => null);
    if (token !== imageShowToken) return; // a newer pick replaced this one
    if (data && data.image) url = URL.createObjectURL(data.image);
  }
  if (imageWinUrl) URL.revokeObjectURL(imageWinUrl);
  imageWinUrl = url;
  if (url) els.imageWinImg.src = url;
  else els.imageWinImg.removeAttribute('src');
  els.imageWinImg.hidden = !url;
  els.imageWinEmpty.hidden = !!url;
  els.imageWinEmpty.parentElement.classList.toggle('is-empty', !url);
  const hasPresets = imagePresetTitles.length > 0;
  els.imageWinMessage.textContent = t(hasPresets ? 'imageWinPick' : 'imageWinEmpty');
}

// Preview + delete button for the preset picked in the settings list
async function updateImageManage() {
  const title = els.imageManageSelect.value;
  els.deleteImagePresetBtn.hidden = !title;
  els.imageEditBox.hidden = !title;
  els.renameImageInput.value = title;
  els.replaceImageFile.value = '';
  setImageEditStatus('');
  if (imageManageUrl) {
    URL.revokeObjectURL(imageManageUrl);
    imageManageUrl = null;
  }
  els.imageManagePreview.hidden = true;
  els.imageManagePreview.removeAttribute('src');
  if (!title) return;
  const data = await loadImagePreset(title).catch(() => null);
  if (els.imageManageSelect.value !== title || !data || !data.image) return;
  imageManageUrl = URL.createObjectURL(data.image);
  els.imageManagePreview.src = imageManageUrl;
  els.imageManagePreview.hidden = false;
}

async function refreshImagePresets() {
  try {
    const titles = await listImagePresetTitles();
    imagePresetTitles = titles.slice().sort((a, b) => String(a).localeCompare(String(b)));
  } catch (err) {
    imagePresetTitles = [];
  }
  if (!imagePresetTitles.includes(imageSettings.selected)) imageSettings.selected = '';
  renderImagePresetLists();
  await showImagePreset(imageSettings.selected);
  saveImageSettings();
}

// --- New preset from the floating window: drop an image on it, or click it while no
// image is selected; then a name field opens before saving. ---
let pendingImage = null; // { file, url }
let imageNoticeTimer = null;

function showImageNotice(key) {
  els.imageWinNotice.textContent = t(key);
  els.imageWinNotice.hidden = false;
  clearTimeout(imageNoticeTimer);
  imageNoticeTimer = setTimeout(() => { els.imageWinNotice.hidden = true; }, 3000);
}

function closeImageNameBox() {
  els.imageWinNameBox.hidden = true;
  if (pendingImage) URL.revokeObjectURL(pendingImage.url);
  pendingImage = null;
  els.imageWinNameThumb.removeAttribute('src');
}

function updateImageNameNote() {
  const title = els.imageWinNameInput.value.trim();
  els.imageWinNameNote.textContent = title && imagePresetTitles.includes(title) ? t('imageWinNameReplace') : '';
}

function startNewImagePreset(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) { showImageNotice('imageStatusNotImage'); return; }
  closeImageNameBox();
  pendingImage = { file, url: URL.createObjectURL(file) };
  els.imageWinNameThumb.src = pendingImage.url;
  els.imageWinNameInput.value = file.name.replace(/\.[^.]+$/, '').slice(0, 80); // file name as a suggestion
  updateImageNameNote();
  els.imageWinNameBox.hidden = false;
  els.imageWinNameInput.focus();
  els.imageWinNameInput.select();
}

async function confirmNewImagePreset() {
  if (!pendingImage) return;
  const title = els.imageWinNameInput.value.trim();
  if (!title) { els.imageWinNameNote.textContent = t('imageStatusNoTitle'); els.imageWinNameInput.focus(); return; }
  try {
    await saveImagePreset(title, pendingImage.file);
  } catch (err) {
    console.error('Could not save the image preset:', err);
    els.imageWinNameNote.textContent = t('imageStatusError');
    return;
  }
  closeImageNameBox();
  imageSettings.selected = title;
  await refreshImagePresets();
}

function initImageWindowDrop() {
  const widget = els.imagesWidget;
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  let depth = 0;
  widget.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth += 1;
    els.imageWinDrop.hidden = false;
  });
  widget.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  widget.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) els.imageWinDrop.hidden = true;
  });
  widget.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    els.imageWinDrop.hidden = true;
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
    if (file) startNewImagePreset(file);
    else showImageNotice('imageStatusNotImage');
  });

  const view = els.imageWinEmpty.parentElement;
  const pickFile = () => { els.imageWinFile.value = ''; els.imageWinFile.click(); };
  view.addEventListener('click', (e) => {
    if (!view.classList.contains('is-empty') || !els.imageWinNameBox.hidden) return;
    if (e.target === els.imageWinCreateBtn) return; // its own handler
    pickFile();
  });
  els.imageWinCreateBtn.addEventListener('click', pickFile);
  els.imageWinFile.addEventListener('change', () => startNewImagePreset(els.imageWinFile.files[0]));
  els.imageWinNameInput.addEventListener('input', updateImageNameNote);
  els.imageWinNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); confirmNewImagePreset(); }
    if (e.key === 'Escape') { e.stopPropagation(); closeImageNameBox(); }
  });
  els.imageWinNameSave.addEventListener('click', confirmNewImagePreset);
  els.imageWinNameCancel.addEventListener('click', closeImageNameBox);
}

async function saveImagePresetFromForm() {
  const title = els.newImageTitle.value.trim();
  const file = els.newImageFile.files && els.newImageFile.files[0];
  if (!title) { setImageStatus('imageStatusNoTitle'); return; }
  if (!file) { setImageStatus('imageStatusNoFile'); return; }
  if (!file.type.startsWith('image/')) { setImageStatus('imageStatusNotImage'); return; }
  const replaced = imagePresetTitles.includes(title);
  try {
    await saveImagePreset(title, file);
  } catch (err) {
    console.error('Could not save the image preset:', err);
    setImageStatus('imageStatusError');
    return;
  }
  els.newImageTitle.value = '';
  els.newImageFile.value = '';
  imageSettings.selected = title; // shown right away, like a newly saved theme
  await refreshImagePresets();
  setImageStatus(replaced ? 'imageStatusUpdated' : 'imageStatusSaved', { title });
}

async function deleteSelectedImagePreset() {
  const title = els.imageManageSelect.value;
  if (!title) return;
  await deleteImagePreset(title);
  if (imageSettings.selected === title) imageSettings.selected = '';
  await refreshImagePresets();
  setImageStatus('imageStatusDeleted', { title });
}

// Snaps the saved size to the grid and keeps it within the screen
async function renameSelectedImagePreset() {
  const oldTitle = els.imageManageSelect.value;
  const newTitle = els.renameImageInput.value.trim();
  if (!oldTitle) return;
  if (!newTitle) { setImageEditStatus('imageStatusNoTitle'); return; }
  if (newTitle === oldTitle) { setImageEditStatus('imageStatusSameName'); return; }
  if (imagePresetTitles.includes(newTitle)) { setImageEditStatus('imageStatusNameTaken', { title: newTitle }); return; }
  try {
    await renameImagePresetDB(oldTitle, newTitle);
  } catch (err) {
    console.error('Could not rename the image preset:', err);
    setImageEditStatus('imageStatusNameTaken', { title: newTitle });
    return;
  }
  if (imageSettings.selected === oldTitle) imageSettings.selected = newTitle;
  await refreshImagePresets();
  els.imageManageSelect.value = newTitle;
  await updateImageManage();
  setImageEditStatus('imageStatusRenamed', { old: oldTitle, title: newTitle });
}

async function replaceSelectedImagePresetImage() {
  const title = els.imageManageSelect.value;
  const file = els.replaceImageFile.files && els.replaceImageFile.files[0];
  if (!title) return;
  if (!file) { setImageEditStatus('imageStatusNoFile'); return; }
  if (!file.type.startsWith('image/')) { setImageEditStatus('imageStatusNotImage'); return; }
  try {
    await saveImagePreset(title, file); // same key: the title stays, the image changes
  } catch (err) {
    console.error('Could not replace the preset image:', err);
    setImageEditStatus('imageStatusError');
    return;
  }
  await refreshImagePresets();
  els.imageManageSelect.value = title;
  await updateImageManage();
  setImageEditStatus('imageStatusImageReplaced', { title });
}

function applyImageWindowSize() {
  const rect = els.imagesWidget.getBoundingClientRect();
  const base = imageSettings.size || { w: rect.width, h: rect.height };
  const floorGrid = (v) => Math.floor(v / LAYOUT_GRID) * LAYOUT_GRID;
  const fit = (value, min, max) => Math.min(Math.max(snapToGrid(value), min), Math.max(min, floorGrid(max)));
  const w = fit(base.w, IMAGE_WIN_MIN.w, window.innerWidth);
  const h = fit(base.h, IMAGE_WIN_MIN.h, window.innerHeight);
  els.imagesWidget.style.width = `${w}px`;
  els.imagesWidget.style.height = `${h}px`;
  imageSettings.size = { w, h };
}

async function initImages() {
  loadImageSettings();
  if (imageSettings.size) applyImageWindowSize(); // without a saved size the default from the CSS stays

  imageWin = initFloatingWindow({
    el: els.imagesWidget,
    header: els.imagesHeader,
    settings: imageSettings,
    fallback: (rect) => ({ x: 40, y: Math.max(0, window.innerHeight - rect.height - 40) }),
    save: saveImageSettings,
  });

  els.imagesBtn.addEventListener('click', () => setImagesMenuOpen(els.imagesMenu.hidden));
  els.imagesMenuToggle.addEventListener('change', () => setImagesVisible(els.imagesMenuToggle.checked));
  document.addEventListener('pointerdown', (e) => {
    if (els.imagesMenu.hidden) return;
    if (els.imagesMenu.contains(e.target) || els.imagesBtn.contains(e.target)) return;
    setImagesMenuOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.imagesMenu.hidden) setImagesMenuOpen(false);
  });
  els.imagesCloseBtn.addEventListener('click', () => setImagesVisible(false));
  els.imagesShowCheckbox.addEventListener('change', () => setImagesVisible(els.imagesShowCheckbox.checked));
  els.imageWinSelect.addEventListener('change', () => {
    imageSettings.selected = els.imageWinSelect.value;
    saveImageSettings();
    showImagePreset(imageSettings.selected);
  });
  initImageWindowDrop();
  els.saveImagePresetBtn.addEventListener('click', saveImagePresetFromForm);
  els.deleteImagePresetBtn.addEventListener('click', deleteSelectedImagePreset);
  els.renameImageBtn.addEventListener('click', renameSelectedImagePreset);
  els.renameImageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') renameSelectedImagePreset();
  });
  els.replaceImageBtn.addEventListener('click', replaceSelectedImagePresetImage);
  els.replaceImageFile.addEventListener('change', () => setImageEditStatus(''));
  els.imageManageSelect.addEventListener('change', updateImageManage);
  els.newImageTitle.addEventListener('input', () => setImageStatus(''));
  els.newImageFile.addEventListener('change', () => setImageStatus(''));

  initFloatingResize({ el: els.imagesWidget, settings: imageSettings, min: IMAGE_WIN_MIN, save: saveImageSettings });
  window.addEventListener('resize', () => {
    if (!els.imagesMenu.hidden) positionImagesMenu();
    if (els.imagesWidget.hidden) return;
    applyImageWindowSize();
    imageWin.place();
  });

  setImagesVisible(imageSettings.visible);
  await refreshImagePresets();
}

// --- OBS overlays ---
// The control page (host) pushes its state to overlay pages over WebRTC
// (PeerJS public signaling, no own server) and BroadcastChannel (same browser).
// Overlays run the same wheel code and replay each spin locally.
const OVERLAY_SETTING_KEYS = [
  'modeSelect', 'spinStyleSelect', 'eliminationSubMode', 'eliminationArrowCount',
  'eliminationFinalWinnersCount', 'winnersSubMode', 'winnersCountInput',
];
const overlaySid = Math.random().toString(36).slice(2);
let overlayRotationSeen = false;
const overlayConns = new Set();
const overlayDataUrls = new Map();
let overlaySeq = 0;
let overlayLastSeq = 0;
let overlayRemoteSid = null;
let overlayChannel = null;
let overlayQueued = false;
let overlayImagesSig = '';
let overlaySpinning = false;
let overlayPending = null;
let overlayScale = null;

function getOverlayRoom() {
  if (IS_OVERLAY) return OVERLAY_PARAMS.get('room') || '';
  let room = localStorage.getItem('htz_overlay_room');
  if (!room) {
    room = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('');
    localStorage.setItem('htz_overlay_room', room);
  }
  return room;
}

function sendOverlay(msg) {
  if (IS_OVERLAY) return;
  msg.sid = overlaySid;
  msg.seq = ++overlaySeq;
  overlayConns.forEach((c) => { if (c.open) c.send(msg); });
  if (overlayChannel) overlayChannel.postMessage(msg);
}

function toDataUrl(blobUrl) {
  if (!blobUrl || !blobUrl.startsWith('blob:')) return blobUrl;
  if (overlayDataUrls.has(blobUrl)) return overlayDataUrls.get(blobUrl);
  overlayDataUrls.set(blobUrl, null);
  fetch(blobUrl)
    .then((r) => r.blob())
    .then((b) => new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.readAsDataURL(b);
    }))
    .then((d) => {
      overlayDataUrls.set(blobUrl, d);
      queueOverlaySync();
    })
    .catch(() => {});
  return null;
}

// The result as sent to the overlays, which mark the same slices
function packResult() {
  currentResult(); // notices a list that has changed
  const r = state.result;
  return r && { slots: r.released ? [] : r.slots, pins: r.pins && [...r.pins], pointers: r.pointers, angles: r.angles, indices: r.indices, done: r.done, released: !!r.released };
}
const unpackResult = (r) => (r ? { ...r, pins: r.pins && new Map(r.pins) } : null);

function overlaySnapshot() {
  const settings = {};
  OVERLAY_SETTING_KEYS.forEach((k) => { settings[k] = els[k].value; });
  settings.modeSelect = getSettings().mode;
  return {
    t: 'state',
    participants: state.participants,
    recentOrder: state.recentOrder,
    subNames: [...state.subNames],
    eliminatedLog: state.eliminatedLog,
    winnersLog: state.winnersLog,
    pins: state.pins && [...state.pins],
    byUnit: state.byUnit,
    result: packResult(),
    rotation: state.rotation,
    idleSpin: els.idleSpinCheckbox.checked,
    idleSpeed: Number(els.idleSpinSpeed.value) || 6,
    idleHold: state.spinning,
    colorPalette: state.colorPalette,
    subColors: state.subColors,
    subText: getSubTextSettings(),
    soundPack: state.soundPack,
    wheelFontScale: state.wheelFontScale,
    wheelScale: els.wheelScaleSlider.value,
    rouletteImageMode: state.rouletteImageMode,
    settings,
    winnerText: els.winnerText.textContent,
    modeStatus: els.modeStatus.textContent,
  };
}

function overlayImagesMessage() {
  const pool = state.themeImages.roulette;
  const idx = {};
  state.playerImageMap.forEach((url, name) => {
    const i = pool.indexOf(url);
    if (i >= 0) idx[name] = i;
  });
  return {
    t: 'images',
    list: pool.map(toDataUrl),
    idx,
    full: state.fullWheelImageUrl ? pool.indexOf(state.fullWheelImageUrl) : -1,
    profiles: [...state.profilePhotoMap],
  };
}

function queueOverlaySync() {
  if (IS_OVERLAY || overlayQueued) return;
  overlayQueued = true;
  // Microtask: runs right after the current logic, and isn't throttled in background tabs
  queueMicrotask(() => {
    overlayQueued = false;
    sendOverlay(overlaySnapshot());
    // Wrapped, so that only the overlays of the manual wheel read it
    sendOverlay({ manual: manualWheel.visible ? onWheel(manualWheel, overlaySnapshot) : { t: 'off' } });
    const img = overlayImagesMessage();
    const sig = JSON.stringify({ l: img.list.map((x) => (x ? x.length : 0)), i: img.idx, f: img.full, p: img.profiles });
    if (sig !== overlayImagesSig) {
      overlayImagesSig = sig;
      sendOverlay(img);
    }
  });
}

function updateOverlayStatus(err) {
  if (!els.overlayStatusText) return;
  els.overlayStatusText.textContent = err
    ? `Overlays: error (${err})`
    : t('overlayStatus', { n: overlayConns.size });
}

function fillOverlayLinks(room) {
  const base = `${location.origin}${location.pathname}`;
  [['overlayLinkWheel', 'wheel'], ['overlayLinkEliminated', 'eliminated'], ['overlayLinkParticipants', 'participants']]
    .forEach(([id, type]) => {
      document.getElementById(id).value = `${base}?overlay=${type}&room=${room}`;
    });
  document.getElementById('overlayLinkManual').value = `${base}?overlay=wheel&wheel=manual&room=${room}`;
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const input = document.getElementById(btn.dataset.copy);
      input.select();
      try { await navigator.clipboard.writeText(input.value); } catch (err) { document.execCommand('copy'); }
    });
  });
}

function startOverlayHost() {
  const room = getOverlayRoom();
  fillOverlayLinks(room);

  try {
    overlayChannel = new BroadcastChannel(`htz-${room}`);
    overlayChannel.onmessage = (e) => {
      if (e.data && e.data.t === 'hello') { overlayImagesSig = ''; queueOverlaySync(); }
    };
  } catch (err) {
    overlayChannel = null;
  }

  const mo = new MutationObserver(() => queueOverlaySync());
  WHEELS.flatMap((w) => [w.els.winnerText, w.els.modeStatus]).forEach((el) => mo.observe(el, { childList: true, characterData: true, subtree: true }));

  if (!window.Peer) { updateOverlayStatus('PeerJS no cargó'); return; }
  const open = () => {
    const peer = new Peer(`htzroulette-${room}`);
    peer.on('connection', (conn) => {
      conn.on('open', () => {
        overlayConns.add(conn);
        updateOverlayStatus();
        overlayImagesSig = '';
        queueOverlaySync();
      });
      const drop = () => { overlayConns.delete(conn); updateOverlayStatus(); };
      conn.on('close', drop);
      conn.on('error', drop);
    });
    peer.on('open', () => updateOverlayStatus());
    peer.on('disconnected', () => peer.reconnect());
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        // Old registration still lingering or another tab is open: retry shortly
        peer.destroy();
        updateOverlayStatus('ID en uso, reintentando');
        setTimeout(open, 4000);
      } else {
        updateOverlayStatus(err.type);
      }
    });
  };
  open();
}

function initOverlayMode() {
  document.body.classList.add('overlay-mode', `overlay-${OVERLAY_TYPE}`);
  document.title = `HtzRoulette overlay: ${OVERLAY_TYPE}`;
  const zoom = Number(OVERLAY_PARAMS.get('scale'));
  if (zoom > 0) document.body.style.zoom = zoom;

  const root = document.createElement('div');
  root.id = 'overlayRoot';

  // Lists get their own dedicated panel (title + list), sized to fit the list.
  if (OVERLAY_TYPE === 'wheel') {
    [els.wheelCanvas, els.winnerText, els.modeStatus].forEach((el) => root.appendChild(el));
  } else {
    const isParticipants = OVERLAY_TYPE === 'participants';
    const panel = document.createElement('div');
    panel.className = 'ov-panel';
    const title = document.createElement('div');
    title.className = 'ov-title';
    title.textContent = t(isParticipants ? 'participantsTitle' : 'eliminatedLog');
    const list = isParticipants ? els.participantList : els.eliminatedLogList;
    list.classList.add('ov-list');
    panel.append(title, list);
    root.appendChild(panel);
  }

  Array.from(document.body.children).forEach((c) => { if (c.tagName !== 'SCRIPT') c.style.display = 'none'; });
  document.body.appendChild(root);
}

function applyOverlayState(m, keepRotation) {
  state.participants = m.participants;
  state.recentOrder = Array.isArray(m.recentOrder) ? m.recentOrder : [];
  state.subNames = new Set(m.subNames);
  state.eliminatedLog = m.eliminatedLog;
  state.winnersLog = m.winnersLog;
  state.pins = m.pins ? new Map(m.pins) : null;
  state.byUnit = m.byUnit !== false;
  state.result = unpackResult(m.result);
  overlayIdle.on = !!m.idleSpin;
  overlayIdle.speed = Number(m.idleSpeed) || 6;
  overlayIdle.hold = !!m.idleHold;
  // While the overlay idles on its own, do not snap it to the host's angle (it would jerk on every join)
  // A result always takes it: the arrow has to be on the marked slice
  if (currentResult() || (!keepRotation && !(overlayIdle.on && overlayRotationSeen))) state.rotation = m.rotation;
  overlayRotationSeen = true;
  state.colorPalette = m.colorPalette;
  if (m.subColors) state.subColors = m.subColors;
  if (m.subText) applySubTextSettings(m.subText);
  if (typeof m.soundPack === 'string' && m.soundPack in SOUND_PACKS) {
    state.soundPack = m.soundPack;
    if (OVERLAY_SOUND) loadSoundPack(state.soundPack); // overlays are silent unless &sound=1
  }
  state.wheelFontScale = m.wheelFontScale;
  state.rouletteImageMode = m.rouletteImageMode;
  Object.entries(m.settings).forEach(([k, v]) => { els[k].value = v; });
  els.winnerText.textContent = m.winnerText;
  els.modeStatus.textContent = m.modeStatus;
  applyThemeAccent(m.colorPalette);
  if (m.wheelScale !== overlayScale) {
    overlayScale = m.wheelScale;
    applyWheelScale(m.wheelScale);
  }
  renderParticipants();
  renderLogs();
  drawWheel();
}

function applyOverlayImages(m) {
  state.playerImageMap = new Map(Object.entries(m.idx).map(([n, i]) => [n, m.list[i]]));
  state.fullWheelImageUrl = m.full >= 0 ? m.list[m.full] : null;
  state.profilePhotoMap = new Map(m.profiles);
  drawWheel();
}

function handleOverlayMessage(message) {
  if (!message) return;
  let m = message;
  if (OVERLAY_MANUAL && message.t !== 'images') m = message.manual && { ...message.manual, sid: message.sid, seq: message.seq };
  if (!m || !m.t || m.t === 'hello') return;
  if (m.sid !== overlayRemoteSid) { overlayRemoteSid = m.sid; overlayLastSeq = 0; }
  if (m.seq <= overlayLastSeq) return; // same message arriving via both transports
  overlayLastSeq = m.seq;

  if (m.t === 'images') { applyOverlayImages(m); return; }
  if (OVERLAY_MANUAL) document.getElementById('overlayRoot').style.visibility = m.t === 'off' ? 'hidden' : '';
  if (m.t === 'off') return;

  if (m.t === 'spin') {
    if (overlaySpinning) return;
    overlaySpinning = true;
    els.winnerText.textContent = '';
    state.result = unpackResult(m.result);
    // If the overlay is idling, start from its own angle and land on the same slice as the host
    let { startRotation, targetRotation } = m;
    if (overlayIdle.on) {
      const turns = Math.floor((m.targetRotation - m.startRotation) / (Math.PI * 2));
      startRotation = state.rotation;
      targetRotation = startRotation
        + normalizeAngle(normalizeAngle(m.targetRotation) - normalizeAngle(startRotation)) + turns * Math.PI * 2;
    }
    runSpinAnimation({
      startRotation,
      targetRotation,
      duration: m.duration,
      endKind: m.endKind,
      onDone: () => {
        overlaySpinning = false;
        if (state.result) state.result.done = true;
        if (overlayPending) {
          const p = overlayPending;
          overlayPending = null;
          applyOverlayState(p, true);
        }
      },
    });
    return;
  }

  // State updates that arrive mid-spin wait until the wheel stops
  if (overlaySpinning) overlayPending = m;
  else applyOverlayState(m, false);
}

function startOverlayClient() {
  const room = getOverlayRoom();
  if (!room) return;
  try {
    const ch = new BroadcastChannel(`htz-${room}`);
    ch.onmessage = (e) => handleOverlayMessage(e.data);
    ch.postMessage({ t: 'hello' });
  } catch (err) { /* BroadcastChannel unavailable */ }

  if (!window.Peer) return;
  const peer = new Peer();
  let retry = null;
  const scheduleConnect = () => { clearTimeout(retry); retry = setTimeout(connect, 2000); };
  function connect() {
    if (peer.destroyed || peer.disconnected) { scheduleConnect(); return; }
    const conn = peer.connect(`htzroulette-${room}`, { reliable: true });
    conn.on('data', handleOverlayMessage);
    conn.on('close', scheduleConnect);
    conn.on('error', scheduleConnect);
  }
  peer.on('open', connect);
  peer.on('disconnected', () => peer.reconnect());
  peer.on('error', (err) => { if (err.type === 'peer-unavailable') scheduleConnect(); });
}

// --- Init ---
loadStrings().then(async () => {
  els.colorPaletteSelect.value = state.colorPalette;
  applyThemeAccent(state.colorPalette);
  applyWheelScale(els.wheelScaleSlider.value);
  if (IS_OVERLAY) {
    initOverlayMode();
  } else {
    loadTwitchCredentials();
    await refreshThemeSelect();
    await applySavedState();
    updateJoinHint();
    loadSoundPack(state.soundPack);
    initLayoutBoxes();
    initTimer();
    initImages();
  }
  renderParticipants();
  renderLogs();
  updateSettingsVisibility();
  if (!IS_OVERLAY) {
    draws = initDraws(); // draws.js
    initManualWheel(); // manual.js
    extras = initExtras(); // extras.js
  }
  drawWheel();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => drawWheel());
  if (IS_OVERLAY) startOverlayClient();
  else startOverlayHost();
});
