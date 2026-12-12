import { COLORS } from './looks.js';

const SWITCHES = [
  ['noMouse', 'Disable Mouse Movement', false, 'Steer with the keyboard only. Moving the mouse does nothing.'],
  ['click', 'Click to Build', true, 'Clicking builds on your land.'],
  ['names', 'Show Names', true, "Names under everyone's house. The leaderboard always shows them."],
  ['sweep', 'Screen Transitions', true, 'The land that sweeps over the screen when you join or leave, and the menus dropping in.'],
];
const KEYS = [
  ['up', 'Up', 'KeyW', 'Walk up. The arrow keys always work too.'],
  ['left', 'Left', 'KeyA', 'Walk left.'],
  ['down', 'Down', 'KeyS', 'Walk down.'],
  ['right', 'Right', 'KeyD', 'Walk right.'],
  ['build', 'Build', 'Space', "Puts a house where you're standing, or upgrades the one you're next to."],
  ['cursor', 'Free Cursor', 'KeyM', 'Lets go of your mouse so you can click things. Press it again to steer.'],
  ['menu', 'Menu', 'Escape', "Nobody can hurt you in the menu, but you earn nothing and your land slowly shrinks."],
  ['guard', 'Bodyguard', 'Digit1', 'Advanced only. Hires a bodyguard. The next time someone cuts your line, he takes the hit and you live.'],
  ['wall', 'Wall', 'Digit2', 'Advanced only. Walls in your land for 60 seconds, so nobody can claim any of it.'],
  ['port', 'Port', 'Digit3', 'Advanced only. Build on your own land next to water. You sail fast instead of swimming slowly, and the bigger the sea, the more it pays.'],
  ['bomb', 'Waterbomb', 'Digit4', 'Advanced only. Drops where you stand and floods everything around it 3 seconds later, yours too.'],
];
const PAINT = [0, 1, 3, 19, 10, 7, 15].map((i) => COLORS[i]);

const fresh = () => ({
  ...Object.fromEntries(SWITCHES.map(([id, , on]) => [id, on])),
  volume: 10,
  binds: Object.fromEntries(KEYS.map(([id, , key]) => [id, key])),
});

export const settings = fresh();
try {
  const saved = JSON.parse(localStorage.getItem('landlordia-settings')) || {};
  for (const [id] of SWITCHES) if (typeof saved[id] === 'boolean') settings[id] = saved[id];
  if (Number.isInteger(saved.volume)) settings.volume = Math.max(0, Math.min(10, saved.volume));
  for (const [id] of KEYS) if (typeof saved.binds?.[id] === 'string') settings.binds[id] = saved.binds[id];
} catch {}

const NAMES = {
  Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'L Shift', ShiftRight: 'R Shift',
  ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
};
export const keyName = (code) => NAMES[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');

const $ = (id) => document.getElementById(id);
let changed = () => {};
let waiting = null;

function save() {
  try { localStorage.setItem('landlordia-settings', JSON.stringify(settings)); } catch {}
  changed();
}

function plot(title, about, color, ...controls) {
  const row = document.createElement('div');
  row.className = 'plot';
  row.style.setProperty('--paint', color);
  const top = document.createElement('div');
  top.className = 'top';
  const name = document.createElement('span');
  name.textContent = title;
  top.append(name, ...controls);
  const tell = document.createElement('div');
  tell.className = 'tell';
  const p = document.createElement('p');
  p.textContent = about;
  p.id = `about-${title.replace(/\W/g, '')}`;
  for (const c of controls) c.setAttribute('aria-describedby', p.id);
  const clip = document.createElement('div');
  clip.append(p);
  tell.append(clip);
  row.append(top, tell);
  return row;
}

function button(text, label, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (label) b.ariaLabel = label;
  b.onclick = () => onclick(b);
  return b;
}

function draw() {
  waiting = null;
  const rows = SWITCHES.map(([id, title, , about], i) => {
    const show = (b) => {
      b.textContent = settings[id] ? 'ON' : 'OFF';
      b.className = settings[id] ? 'sign on' : 'sign';
      b.ariaPressed = String(settings[id]);
    };
    const b = button('', title, () => { settings[id] = !settings[id]; show(b); save(); });
    show(b);
    return plot(title, about, PAINT[i], b);
  });
  const level = document.createElement('b');
  level.textContent = settings.volume;
  const turn = (by) => () => {
    settings.volume = Math.max(0, Math.min(10, settings.volume + by));
    level.textContent = settings.volume;
    save();
  };
  rows.push(plot('Sound', 'How loud the game is. 0 turns it off.', PAINT[6],
    button('-', 'Quieter', turn(-1)), level, button('+', 'Louder', turn(1))));
  $('switches').replaceChildren(...rows);

  $('keys').replaceChildren(...KEYS.map(([id, title, , about], i) => plot(title, about, PAINT[(i + 3) % 7],
    button(keyName(settings.binds[id]), `${title} key`, (b) => {
      if (waiting) waiting.button.textContent = keyName(settings.binds[waiting.id]);
      waiting = { id, button: b };
      b.textContent = 'Press a key';
    }))));
}

export const settingsOpen = () => !$('settings').hidden;
export function openSettings() { draw(); $('settings').hidden = false; }
export function closeSettings() { waiting = null; $('settings').hidden = true; }

export function settingsKey(e) {
  if (!waiting) {
    if (e.code === 'Escape') { closeSettings(); changed(); }
    return;
  }
  e.preventDefault();
  const { id } = waiting;
  if (e.code && (e.code !== 'Escape' || id === 'menu')) {
    const other = Object.keys(settings.binds).find((k) => settings.binds[k] === e.code);
    if (other) settings.binds[other] = settings.binds[id];
    settings.binds[id] = e.code;
    save();
  }
  draw();
}

export function setUpSettings(onchange) {
  changed = onchange;
  $('settings-done').onclick = () => { closeSettings(); changed(); };
  $('settings-reset').onclick = () => { Object.assign(settings, fresh()); save(); draw(); };
}
