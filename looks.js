export const COLORS = [
  '#e8453c', '#3f7de8', '#f5b921', '#9a55db', '#f57f2a', '#ff7ab8', '#24b5bd', '#8a5a3c', '#f2efe6', '#46506b',
  '#b8326f', '#6fd0ff', '#c9a7ff', '#ffd9a0', '#7a1f1f', '#1f3f9a', '#ffe95e', '#5d2f86', '#c2c8d4', '#00806e',
];

export const PURPLE = '#7851a9';
export const GOLD = '#ffd83a';
const INK = '#33291f';

function shape(c, points, fill, width = 2) {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = width;
  c.strokeStyle = INK;
  c.stroke();
}

function blob(c, x, y, rx, ry, fill, width = 2) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, 7);
  c.fillStyle = fill;
  c.fill();
  if (!width) return;
  c.lineWidth = width;
  c.strokeStyle = INK;
  c.stroke();
}

const CROWN = [[-10, 0], [-12, -14], [-5, -7], [0, -16], [5, -7], [12, -14], [10, 0]];

export function crown(c, color, real, t, size = 1) {
  c.save();
  c.scale(size, size);
  shape(c, CROWN, color);
  if (real) {
    c.save();
    c.beginPath();
    CROWN.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.clip();
    const x = -24 + ((t / 18) % 110);
    c.fillStyle = '#ffffffc8';
    c.beginPath();
    c.moveTo(x, 2); c.lineTo(x + 5, 2); c.lineTo(x + 13, -18); c.lineTo(x + 8, -18);
    c.fill();
    c.restore();
    [[-12, -14], [0, -16], [12, -14]].forEach(([sx, sy], i) => {
      const s = 5 * Math.max(0, Math.sin(t / 330 + i * 2.1));
      c.fillStyle = '#fff';
      c.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const r = k % 2 ? s * 0.25 : s;
        c.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
      }
      c.fill();
    });
  }
  c.restore();
  return 11 * size;
}

export const HATS = {
  none: ['None', () => 0],
  crowns: ['Three Crowns', (c, color) => {
    let up = 0;
    for (const size of [1, 0.85, 0.7]) {
      c.save();
      c.translate(0, -up);
      up += crown(c, color, false, 0, size);
      c.restore();
    }
    return up;
  }],
  top: ['Top Hat', (c, color) => {
    shape(c, [[-9, 0], [-10, -19], [10, -19], [9, 0]], '#2b2b33');
    c.fillStyle = color;
    c.fillRect(-9, -7, 18, 5);
    shape(c, [[-16, 2], [-16, -2], [16, -2], [16, 2]], '#2b2b33');
    return 19;
  }],
  party: ['Party Hat', (c, color) => {
    shape(c, [[-9, 1], [0, -22], [9, 1]], color);
    blob(c, -2, -5, 2, 2, '#fff', 0);
    blob(c, 2, -11, 1.7, 1.7, '#fff', 0);
    blob(c, 4, -3, 1.7, 1.7, '#fff', 0);
    blob(c, 0, -23, 4, 4, '#fff');
    return 25;
  }],
  cone: ['Traffic Cone', (c) => {
    shape(c, [[-9, 0], [-3, -21], [3, -21], [9, 0]], '#ff7a1a');
    c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(-6.6, -7); c.lineTo(-4.9, -13); c.lineTo(4.9, -13); c.lineTo(6.6, -7); c.fill();
    shape(c, [[-14, 3], [-14, -1], [14, -1], [14, 3]], '#ff7a1a');
    return 21;
  }],
  propeller: ['Propeller Cap', (c, color, t) => {
    c.beginPath(); c.arc(0, 1, 12, Math.PI, 0); c.closePath();
    c.fillStyle = color; c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke();
    c.fillStyle = INK; c.fillRect(-1, -17, 2, 6);
    blob(c, 0, -17, 3 + 12 * Math.abs(Math.cos(t / 70)), 2.6, '#ffe95e');
    return 20;
  }],
  halo: ['Halo', (c) => {
    c.beginPath(); c.ellipse(0, -9, 14, 4.5, 0, 0, 7);
    c.lineWidth = 6; c.strokeStyle = INK; c.stroke();
    c.lineWidth = 3; c.strokeStyle = '#fff3a0'; c.stroke();
    return 15;
  }],
  toilet: ['Toilet', (c) => {
    shape(c, [[-11, -8], [-11, -24], [-3, -24], [-3, -8]], '#e9eef2');
    shape(c, [[-5, 0], [-9, -9], [12, -9], [6, 0]], '#fff');
    blob(c, 2, -9, 11, 3.6, '#8fc6e8');
    return 12;
  }],
};

const pair = (c, draw) => { for (const x of [-6, 6]) draw(c, x); };
const ball = (white, black) => (c, look) => pair(c, (_, x) => {
  blob(c, x, -4, 5.2, 5.2, white, 1.5);
  blob(c, x + Math.cos(look) * 2.4, -4 + Math.sin(look) * 2.4, 2.5, 2.5, black, 0);
});

export const EYES = {
  googly: ['Googly', ball('#fff', '#1d1712')],
  inverted: ['Inverted', ball('#1d1712', '#fff')],
  angry: ['Angry', (c, look) => {
    ball('#fff', '#c1121f')(c, look);
    c.lineWidth = 3; c.strokeStyle = INK;
    c.beginPath(); c.moveTo(-12, -11); c.lineTo(-2, -7); c.moveTo(12, -11); c.lineTo(2, -7); c.stroke();
  }],
  sleepy: ['Sleepy', (c, look) => {
    ball('#fff', '#1d1712')(c, look);
    pair(c, (_, x) => {
      c.beginPath(); c.arc(x, -4, 5.2, Math.PI, 0); c.closePath();
      c.fillStyle = '#d9c7a8'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = INK; c.stroke();
    });
  }],
  cyclops: ['One Big Eye', (c, look) => {
    blob(c, 0, -3, 8, 8, '#fff', 1.5);
    blob(c, Math.cos(look) * 3.5, -3 + Math.sin(look) * 3.5, 3.8, 3.8, '#1d1712', 0);
  }],
  shades: ['Shades', (c) => {
    shape(c, [[-13, -8], [-1, -8], [-2, 0], [-11, 0]], '#17171c', 1);
    shape(c, [[13, -8], [1, -8], [2, 0], [11, 0]], '#17171c', 1);
    c.fillStyle = '#17171c'; c.fillRect(-2, -8, 4, 2);
    c.fillStyle = '#fff9'; c.fillRect(-10, -6, 3, 2); c.fillRect(4, -6, 3, 2);
  }],
  money: ['Money', (c) => {
    c.font = '15px Lilita, sans-serif';
    c.textAlign = 'center';
    c.lineWidth = 3; c.strokeStyle = INK; c.fillStyle = '#4fd15a';
    pair(c, (_, x) => { c.strokeText('$', x, 1); c.fillText('$', x, 1); });
  }],
};

export const LINES = {
  road: ['Road', null, '#fffc', [0.4, 0.55]],
  tape: ['Caution Tape', '#ffd21f', '#1d1712', [0.45, 0.45], 0.3],
  paper: ['Toilet Paper', '#fbfbf5', '#c9c9bd', [0.06, 0.8], 0.4],
  rainbow: ['Rainbow', 'rainbow'],
};

export const PARTS = { hat: HATS, eyes: EYES, line: LINES };
export const PLAIN = { hat: 'none', eyes: 'googly', line: 'road' };
