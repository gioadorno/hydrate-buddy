// Hydrate Buddy — main process
// Keeps the reminder timers, the avatar window, the menu and desktop notifications.
const {
  app, BrowserWindow, ipcMain, Menu, Notification, Tray, nativeImage, powerMonitor, screen,
} = require('electron');
const path = require('path');
const fs = require('fs');
const hypr = require('./hypr');

app.setName('hydrate-buddy');
app.commandLine.appendSwitch('ozone-platform-hint', 'auto');

if (!app.requestSingleInstanceLock({ argv: process.argv })) {
  app.quit();
  process.exit(0);
}

const MIN = 60 * 1000;
const RENAG_EVERY = 10 * MIN; // repeat a reminder you haven't answered
const SNOOZE = 5 * MIN;
const ICON_PNG = path.join(__dirname, 'assets', 'icon.png');
const STATE_FILE = () => path.join(app.getPath('userData'), 'state.json');

const todayKey = () => new Date().toISOString().slice(0, 10);

const DEFAULTS = {
  waterMins: 30,
  standMins: 60,
  waterGoal: 8,
  lastWater: 0,
  lastStand: 0,
  visible: true,
  sound: true,
  popOnReminder: true,
  locked: false,
  pos: null, // {x, y} where you last dropped the avatar
  pausedUntil: 0,
  day: todayKey(),
  waterCount: 0,
  standCount: 0,
};

let state = { ...DEFAULTS };
let win = null;
let tray = null;
let quitting = false;
let wasPaused = false;
const alerts = { water: false, stand: false };
const lastNudge = { water: 0, stand: 0 };

// ---------- persistence ----------
function load() {
  try {
    state = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')) };
  } catch {
    state = { ...DEFAULTS };
  }
  const now = Date.now();
  // A fresh start (login, reboot) shouldn't fire overdue reminders straight away.
  if (now - state.lastWater > state.waterMins * MIN) state.lastWater = now;
  if (now - state.lastStand > state.standMins * MIN) state.lastStand = now;
  rollDay();
}

function save() {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(state, null, 2));
  } catch (e) {
    console.error('Could not save state', e);
  }
}

function rollDay() {
  if (state.day !== todayKey()) {
    state.day = todayKey();
    state.waterCount = 0;
    state.standCount = 0;
  }
}

// ---------- reminder logic ----------
const lastKey = (kind) => (kind === 'water' ? 'lastWater' : 'lastStand');
const minsKey = (kind) => (kind === 'water' ? 'waterMins' : 'standMins');
const dueAt = (kind) => state[lastKey(kind)] + state[minsKey(kind)] * MIN;
const isPaused = () => Date.now() < state.pausedUntil;

const MESSAGES = {
  water: {
    title: 'Time to hydrate 💧',
    bodies: [
      'Grab a glass of water — your brain is ~75% water.',
      'Sip break! A glass of water now keeps the 3pm slump away.',
      'Your buddy is getting thirsty. Drink some water!',
    ],
  },
  stand: {
    title: 'Stand up & stretch 🧍',
    bodies: [
      "You've been sitting a while. Stand up, stretch, walk a bit.",
      'Up you get! Roll your shoulders and take a few steps.',
      'Stand-up time — a 2 minute break does wonders.',
    ],
  },
};

function nudge(kind) {
  lastNudge[kind] = Date.now();
  const m = MESSAGES[kind];
  const body = m.bodies[Math.floor(Math.random() * m.bodies.length)];
  if (Notification.isSupported()) {
    const n = new Notification({ title: m.title, body, icon: ICON_PNG, silent: true, urgency: 'normal' });
    n.on('click', () => showAvatar());
    n.show();
  }
  if (state.popOnReminder && win && !win.isVisible()) showAvatar(false);
  send('nudge', { kind, text: body });
}

function tick() {
  rollDay();
  const now = Date.now();
  const paused = isPaused();
  if (wasPaused && !paused) {
    // pause just ended: start counting fresh
    state.lastWater = now;
    state.lastStand = now;
    state.pausedUntil = 0;
    save();
  }
  wasPaused = paused;

  if (!paused) {
    for (const kind of ['water', 'stand']) {
      if (now >= dueAt(kind)) {
        if (!alerts[kind]) {
          alerts[kind] = true;
          nudge(kind);
        } else if (now - lastNudge[kind] >= RENAG_EVERY) {
          nudge(kind);
        }
      }
    }
  }
  pushState();
}

function ack(kind) {
  const now = Date.now();
  state[lastKey(kind)] = now;
  if (kind === 'water') state.waterCount += 1;
  else state.standCount += 1;
  alerts[kind] = false;
  save();
  send('celebrate', { kind });
  pushState();
}

function snooze(kind) {
  // make it due again in SNOOZE ms
  state[lastKey(kind)] = Date.now() - state[minsKey(kind)] * MIN + SNOOZE;
  alerts[kind] = false;
  save();
  pushState();
}

function setPause(ms) {
  state.pausedUntil = ms ? Date.now() + ms : 0;
  alerts.water = alerts.stand = false;
  if (!ms) {
    state.lastWater = state.lastStand = Date.now();
  }
  wasPaused = !!ms;
  save();
  pushState();
}

function snapshot() {
  return {
    now: Date.now(),
    waterDue: dueAt('water'),
    standDue: dueAt('stand'),
    waterMins: state.waterMins,
    standMins: state.standMins,
    waterCount: state.waterCount,
    standCount: state.standCount,
    waterGoal: state.waterGoal,
    alerts: { ...alerts },
    paused: isPaused(),
    pausedUntil: state.pausedUntil,
    sound: state.sound,
    locked: state.locked,
  };
}

// ---------- moving the avatar ----------
// Wayland apps can't place their own windows, so on Hyprland we follow the
// cursor through Hyprland's IPC; elsewhere (X11) Electron can do it directly.
let drag = null;

async function dragStart() {
  if (state.locked || drag) return;
  const d = { moved: false, busy: false, timer: null };
  drag = d;
  try {
    if (hypr.available()) {
      const [c, w] = await Promise.all([hypr.cursor(), hypr.findWindow('hydrate-buddy')]);
      if (!w) throw new Error('window not found');
      if (drag !== d) return; // mouse already released
      d.address = w.address;
      d.start = c;
      d.off = { x: c.x - w.at[0], y: c.y - w.at[1] };
      d.timer = setInterval(async () => {
        if (d.busy) return;
        d.busy = true;
        try {
          const p = await hypr.cursor();
          if (Math.abs(p.x - d.start.x) + Math.abs(p.y - d.start.y) > 3) d.moved = true;
          if (d.moved) await hypr.moveWindow(d.address, p.x - d.off.x, p.y - d.off.y);
          d.last = { x: p.x - d.off.x, y: p.y - d.off.y };
        } catch {}
        d.busy = false;
      }, 16);
    } else {
      const c = screen.getCursorScreenPoint();
      const [wx, wy] = win.getPosition();
      d.start = c;
      d.off = { x: c.x - wx, y: c.y - wy };
      d.timer = setInterval(() => {
        const p = screen.getCursorScreenPoint();
        if (Math.abs(p.x - d.start.x) + Math.abs(p.y - d.start.y) > 3) d.moved = true;
        if (d.moved) win.setPosition(p.x - d.off.x, p.y - d.off.y);
        d.last = { x: p.x - d.off.x, y: p.y - d.off.y };
      }, 16);
    }
  } catch (e) {
    console.warn('Drag failed:', e.message);
    if (drag === d) drag = null;
  }
}

function dragEnd() {
  const d = drag;
  drag = null;
  if (!d) return false;
  clearInterval(d.timer);
  if (d.moved && d.last) {
    state.pos = d.last;
    save();
  }
  return d.moved;
}

// Put the avatar back where you left it (if that spot is still on a screen).
async function restorePosition() {
  if (!state.pos || !win) return;
  const { x, y } = state.pos;
  try {
    if (hypr.available()) {
      const mons = await hypr.monitors();
      const onScreen = mons.some((m) => {
        const w = m.width / m.scale;
        const h = m.height / m.scale;
        return x + 40 >= m.x && x + 40 <= m.x + w && y + 40 >= m.y && y + 40 <= m.y + h;
      });
      if (!onScreen) return;
      // The window rule places the window right after it maps; keep nudging it
      // back to the saved spot until it sticks (or ~2s pass).
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      let settled = 0;
      for (let i = 0; i < 20 && settled < 3; i++) {
        await sleep(100);
        const w = await hypr.findWindow('hydrate-buddy');
        if (!w) continue;
        if (Math.abs(w.at[0] - x) <= 1 && Math.abs(w.at[1] - y) <= 1) settled++;
        else { settled = 0; await hypr.moveWindow(w.address, x, y); }
      }
    } else {
      win.setPosition(x, y);
    }
  } catch {}
}

function resetPosition() {
  state.pos = null;
  save();
  if (hypr.available()) {
    // re-mapping lets the Hyprland window rule put it bottom-right on the focused screen
    win.hide();
    setTimeout(() => showAvatar(), 150);
  } else {
    const wa = screen.getPrimaryDisplay().workArea;
    const [w, h] = win.getSize();
    win.setPosition(wa.x + wa.width - w - 24, wa.y + wa.height - h - 24);
  }
}

function setLocked(v) {
  state.locked = v;
  save();
  pushState();
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function pushState() {
  send('state', snapshot());
  if (tray) tray.setContextMenu(buildMenu());
}

// ---------- window ----------
function createWindow() {
  const W = 240;
  const H = 340;
  win = new BrowserWindow({
    width: W,
    height: H,
    title: 'Hydrate Buddy',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    icon: ICON_PNG,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);

  // On X11 / other desktops we place it bottom-right ourselves.
  // On Hyprland the window rule (see install.sh) positions and pins it.
  const wa = screen.getPrimaryDisplay().workArea;
  win.setPosition(wa.x + wa.width - W - 24, wa.y + wa.height - H - 24);

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', pushState);
  win.once('ready-to-show', () => {
    if (state.visible) {
      win.showInactive();
      restorePosition();
    }
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      hideAvatar();
    }
  });
}

function showAvatar(remember = true) {
  if (!win) return;
  const wasHidden = !win.isVisible();
  win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  if (wasHidden) restorePosition();
  if (remember) {
    state.visible = true;
    save();
  }
  pushState();
}

function hideAvatar() {
  if (!win) return;
  win.hide();
  state.visible = false;
  save();
  pushState();
}

function toggleAvatar() {
  if (win && win.isVisible()) hideAvatar();
  else showAvatar();
}

// ---------- menu / tray ----------
function buildMenu() {
  const visible = win && win.isVisible();
  const radio = (values, key, unit) =>
    values.map((v) => ({
      label: `${v} ${unit}`,
      type: 'radio',
      checked: state[key] === v,
      click: () => {
        state[key] = v;
        if (key === 'waterMins') alerts.water = false;
        if (key === 'standMins') alerts.stand = false;
        save();
        pushState();
      },
    }));
  const paused = isPaused();
  return Menu.buildFromTemplate([
    { label: `💧 I drank water  (${state.waterCount}/${state.waterGoal} today)`, click: () => ack('water') },
    { label: `🧍 I stood up  (${state.standCount} today)`, click: () => ack('stand') },
    { type: 'separator' },
    { label: visible ? 'Hide avatar' : 'Show avatar', click: toggleAvatar },
    {
      label: 'Lock position',
      type: 'checkbox',
      checked: state.locked,
      click: (i) => setLocked(i.checked),
    },
    { label: 'Reset position', click: resetPosition },
    paused
      ? { label: 'Resume reminders', click: () => setPause(0) }
      : {
          label: 'Pause reminders',
          submenu: [
            { label: '30 minutes', click: () => setPause(30 * MIN) },
            { label: '1 hour', click: () => setPause(60 * MIN) },
            { label: '2 hours', click: () => setPause(120 * MIN) },
          ],
        },
    { type: 'separator' },
    { label: 'Drink water every', submenu: radio([15, 20, 30, 45, 60], 'waterMins', 'minutes') },
    { label: 'Stand up every', submenu: radio([30, 45, 60], 'standMins', 'minutes') },
    { label: 'Daily water goal', submenu: radio([6, 8, 10, 12], 'waterGoal', 'glasses') },
    {
      label: 'Sound',
      type: 'checkbox',
      checked: state.sound,
      click: (i) => { state.sound = i.checked; save(); pushState(); },
    },
    {
      label: 'Pop up avatar on reminders',
      type: 'checkbox',
      checked: state.popOnReminder,
      click: (i) => { state.popOnReminder = i.checked; save(); },
    },
    { type: 'separator' },
    { label: 'Quit Hydrate Buddy', click: () => { quitting = true; app.quit(); } },
  ]);
}

function createTray() {
  try {
    const img = nativeImage.createFromPath(ICON_PNG).resize({ width: 22, height: 22 });
    tray = new Tray(img);
    tray.setToolTip('Hydrate Buddy');
    tray.setContextMenu(buildMenu());
    tray.on('click', toggleAvatar);
  } catch (e) {
    console.warn('No system tray available:', e.message);
  }
}

// ---------- IPC ----------
ipcMain.on('action', (_e, { type, kind }) => {
  if (type === 'done') ack(kind);
  else if (type === 'snooze') snooze(kind);
});
ipcMain.on('menu', () => buildMenu().popup({ window: win }));
ipcMain.on('hide', hideAvatar);
ipcMain.on('drag-start', dragStart);
ipcMain.handle('drag-end', () => dragEnd());
ipcMain.on('set-locked', (_e, v) => setLocked(!!v));

// A second launch toggles (or shows) the avatar: `hydrate-buddy --toggle`
app.on('second-instance', (_e, argv) => {
  // --nudge-water / --nudge-stand: fire a reminder right now (handy for testing)
  const forced = argv.find((a) => a === '--nudge-water' || a === '--nudge-stand');
  if (forced) {
    const kind = forced.endsWith('water') ? 'water' : 'stand';
    state[lastKey(kind)] = Date.now() - state[minsKey(kind)] * MIN;
    alerts[kind] = false;
    tick();
    return;
  }
  if (argv.includes('--toggle')) toggleAvatar();
  else if (argv.includes('--hide')) hideAvatar();
  else showAvatar();
});

app.whenReady().then(() => {
  load();
  if (process.argv.includes('--hide')) state.visible = false;
  createWindow();
  createTray();
  powerMonitor.on('resume', () => {
    // back from sleep: start fresh rather than firing stale reminders
    state.lastWater = state.lastStand = Date.now();
    alerts.water = alerts.stand = false;
    save();
    pushState();
  });
  setInterval(tick, 10 * 1000);
  tick();
});

app.on('before-quit', () => { quitting = true; save(); });
app.on('window-all-closed', (e) => e.preventDefault());
