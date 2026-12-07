// Hydrate Buddy — renderer (avatar animation + UI)
const api = window.buddy || {
  // fallback so the page can be previewed in a normal browser
  done() {}, snooze() {}, menu() {}, hide() {},
  dragStart() {}, async dragEnd() { return false; }, setLocked() {},
  onState() {}, onNudge() {}, onCelebrate() {},
};

const $ = (id) => document.getElementById(id);
const appEl = $('app');
const bubble = $('bubble');
const bubbleText = $('bubble-text');
const waterLevel = $('water-level');

let s = null;          // last state from main
let clockSkew = 0;     // main clock - renderer clock
let activeAsk = null;  // 'water' | 'stand' currently shown in bubble
let celebrating = false;
let bubbleTimer = null;

// ---------- helpers ----------
function fmt(ms) {
  if (ms <= 0) return 'now';
  const m = Math.ceil(ms / 60000);
  if (m >= 60) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
  return `${m}m`;
}

function showBubble(text, ask = null, ttl = 0) {
  clearTimeout(bubbleTimer);
  bubbleText.textContent = text;
  bubble.classList.toggle('ask', !!ask);
  bubble.classList.add('show');
  appEl.classList.add('talking');
  activeAsk = ask;
  if (ttl) bubbleTimer = setTimeout(hideBubble, ttl);
}

function hideBubble() {
  bubble.classList.remove('show');
  appEl.classList.remove('talking');
  activeAsk = null;
}

// ---------- render loop ----------
function render() {
  if (!s) return;
  const now = Date.now() + clockSkew;
  const wLeft = s.waterDue - now;
  const sLeft = s.standDue - now;
  const wFrac = Math.max(0, Math.min(1, wLeft / (s.waterMins * 60000)));
  const sFrac = Math.max(0, Math.min(1, sLeft / (s.standMins * 60000)));

  $('water-bar').style.width = `${wFrac * 100}%`;
  $('stand-bar').style.width = `${sFrac * 100}%`;
  $('water-time').textContent = s.paused ? '—' : fmt(wLeft);
  $('stand-time').textContent = s.paused ? '—' : fmt(sLeft);
  document.querySelector('.row.water').classList.toggle('due', s.alerts.water);
  document.querySelector('.row.stand').classList.toggle('due', s.alerts.stand);
  $('counts').textContent = s.paused
    ? `Paused until ${new Date(s.pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : `${s.waterCount}/${s.waterGoal} glasses · ${s.standCount} stand${s.standCount === 1 ? '' : 's'}`;

  // water inside the buddy drains as the next drink approaches
  const level = 0.12 + 0.88 * wFrac;
  const y = 182 - level * 142;
  waterLevel.style.transform = `translateY(${y}px)`;

  if (!celebrating) {
    appEl.classList.toggle('water-alert', s.alerts.water && (activeAsk === 'water' || !s.alerts.stand));
    appEl.classList.toggle('stand-alert', s.alerts.stand && activeAsk !== 'water');
    appEl.classList.toggle('thirsty', !s.alerts.water && wFrac < 0.25);
  }
  appEl.classList.toggle('paused', s.paused);
  appEl.classList.toggle('unlocked', !s.locked);
  $('btn-lock').title = s.locked ? 'Unlock to move' : 'Lock position';

  // keep a pending reminder visible in the bubble
  if (!celebrating && !activeAsk) {
    if (s.alerts.stand) askFor('stand');
    else if (s.alerts.water) askFor('water');
  }
  if (activeAsk && !s.alerts[activeAsk]) hideBubble();
}

const ASK_TEXT = {
  water: 'Time for a glass of water! 💧',
  stand: 'Stand up and stretch for a minute! 🧍',
};

function askFor(kind, text) {
  showBubble(text || ASK_TEXT[kind], kind);
  appEl.classList.toggle('water-alert', kind === 'water');
  appEl.classList.toggle('stand-alert', kind === 'stand');
}

// ---------- sound (WebAudio, no files) ----------
let ctx = null;
function tone(freq, start, dur, type = 'sine', gain = 0.12, slideTo = null) {
  ctx = ctx || new AudioContext();
  const t0 = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}
function playSound(kind) {
  if (!s || !s.sound) return;
  try {
    if (kind === 'water') {           // two water "bloops"
      tone(420, 0, 0.18, 'sine', 0.16, 900);
      tone(520, 0.22, 0.2, 'sine', 0.16, 1100);
    } else if (kind === 'stand') {    // rising arpeggio
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.25, 'triangle', 0.1));
    } else {                          // happy ding
      tone(880, 0, 0.3, 'sine', 0.1);
      tone(1320, 0.08, 0.4, 'sine', 0.08);
    }
  } catch {}
}

// ---------- sparkles ----------
function burst() {
  const box = $('sparkles');
  const colors = ['#38bdf8', '#818cf8', '#f472b6', '#fbbf24', '#34d399', '#ffffff'];
  for (let i = 0; i < 18; i++) {
    const el = document.createElement('div');
    el.className = 'spark';
    const a = (Math.PI * 2 * i) / 18 + Math.random() * 0.4;
    const r = 60 + Math.random() * 40;
    el.style.setProperty('--dx', `${Math.cos(a) * r}px`);
    el.style.setProperty('--dy', `${Math.sin(a) * r}px`);
    el.style.background = colors[i % colors.length];
    if (i % 3 === 0) el.style.borderRadius = '50%';
    el.style.animationDelay = `${Math.random() * 0.1}s`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }
}

const CHEERS = {
  water: ['Ahh, refreshing! 💦', 'Hydration level: up! 💧', 'Nice sip! Keep it flowing.', 'Your cells say thanks! ✨'],
  stand: ['Great stretch! 🙌', 'Body says thank you! 💪', 'Nice! Moving is magic. ✨', "That's the spirit! 🧍"],
};

function celebrate(kind) {
  celebrating = true;
  hideBubble();
  appEl.classList.remove('water-alert', 'stand-alert', 'thirsty');
  appEl.classList.add('celebrate');
  burst();
  playSound('cheer');
  const list = CHEERS[kind];
  let extra = '';
  if (kind === 'water' && s) {
    const n = s.waterCount + 1;
    extra = n >= s.waterGoal ? ` Goal reached! 🏆` : ` (${n}/${s.waterGoal})`;
  }
  showBubble(list[Math.floor(Math.random() * list.length)] + extra, null, 2600);
  setTimeout(() => {
    appEl.classList.remove('celebrate');
    celebrating = false;
    render();
  }, 1800);
}

// ---------- eyes follow the cursor ----------
const pupils = document.querySelectorAll('.pupil');
function look(dx, dy) {
  pupils.forEach((p) => { p.style.transform = `translate(${dx}px, ${dy}px)`; });
}
document.addEventListener('mousemove', (e) => {
  const r = $('stage').getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height * 0.58;
  const ang = Math.atan2(e.clientY - cy, e.clientX - cx);
  const dist = Math.min(1, Math.hypot(e.clientX - cx, e.clientY - cy) / 80);
  look(Math.cos(ang) * 4 * dist, Math.sin(ang) * 4 * dist);
});
document.addEventListener('mouseleave', () => look(0, 0));

// idle glances around now and then
setInterval(() => {
  if (document.querySelector('#app:hover')) return;
  const spots = [[-4, 0], [4, 0], [0, -3], [3, 2], [-3, 2], [0, 0], [0, 0]];
  const [x, y] = spots[Math.floor(Math.random() * spots.length)];
  look(x, y);
}, 3500);

// ---------- interactions ----------
$('btn-done').addEventListener('click', () => { if (activeAsk) api.done(activeAsk); });
$('btn-snooze').addEventListener('click', () => {
  if (!activeAsk) return;
  api.snooze(activeAsk);
  hideBubble();
  showBubble('Okay, I\'ll remind you in 5 minutes ⏰', null, 2200);
});
$('btn-menu').addEventListener('click', () => api.menu());
$('btn-hide').addEventListener('click', () => api.hide());
$('stage').addEventListener('contextmenu', (e) => { e.preventDefault(); api.menu(); });
$('pill').addEventListener('contextmenu', (e) => { e.preventDefault(); api.menu(); });

$('btn-lock').addEventListener('click', () => {
  const lock = !(s && s.locked);
  api.setLocked(lock);
  showBubble(lock ? 'Locked in place 🔒' : 'Unlocked — drag me anywhere! ✥', null, 1800);
});

// Press on the buddy or the status pill: when unlocked, dragging moves the
// window; a press without movement still counts as a normal click.
let pressed = false;
function onPress(e) {
  if (e.button !== 0) return;
  pressed = true;
  if (s && !s.locked) {
    appEl.classList.add('dragging');
    api.dragStart();
  }
}
async function onRelease(e) {
  if (!pressed || e.button !== 0) return;
  pressed = false;
  const moved = s && !s.locked ? await api.dragEnd() : false;
  appEl.classList.remove('dragging');
  if (!moved && $('stage').contains(e.target)) onBuddyClick();
}
$('stage').addEventListener('mousedown', onPress);
$('pill').addEventListener('mousedown', onPress);
window.addEventListener('mouseup', onRelease);
window.addEventListener('blur', () => {
  if (pressed) { pressed = false; api.dragEnd(); appEl.classList.remove('dragging'); }
});

// click the buddy: if it's asking for something, open the bubble; else say hi
function onBuddyClick() {
  if (s && s.alerts.stand) return askFor('stand');
  if (s && s.alerts.water) return askFor('water');
  const now = Date.now() + clockSkew;
  const lines = s ? [
    `Next sip in ${fmt(s.waterDue - now)}. Right-click for options.`,
    `Stand break in ${fmt(s.standDue - now)}.`,
    `${s.waterCount} glass${s.waterCount === 1 ? '' : 'es'} today. Keep it up!`,
  ] : ['Hi there! 👋'];
  showBubble(lines[Math.floor(Math.random() * lines.length)], null, 3000);
  appEl.classList.add('celebrate');
  setTimeout(() => appEl.classList.remove('celebrate'), 600);
}

// ---------- wire up main process ----------
api.onState((next) => {
  clockSkew = next.now - Date.now();
  s = next;
  render();
});
api.onNudge(({ kind, text }) => {
  playSound(kind);
  askFor(kind, text);
});
api.onCelebrate(({ kind }) => celebrate(kind));

setInterval(render, 1000);

// browser preview (no Electron): fake a state so the page shows something
if (!window.buddy) {
  const now = Date.now();
  s = { now, waterDue: now + 12 * 60000, standDue: now + 41 * 60000, waterMins: 30, standMins: 60,
        waterCount: 3, standCount: 2, waterGoal: 8, alerts: { water: false, stand: false }, paused: false, sound: false };
  render();
}
