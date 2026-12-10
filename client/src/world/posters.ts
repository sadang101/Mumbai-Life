import * as THREE from 'three';

/**
 * Street posters for the Andheri pilot (docs/design/ANDHERI-PILOT.md): one 1024 x 1024 canvas atlas of 16
 * fictional posters (films, coaching classes, festival notices, rooms for rent, rallies), drawn like the ad
 * atlas in props.ts. Names, parties, phone numbers and brands are made up. Some are creased, stained,
 * faded or torn: torn edges are transparent pixels, cut out by alphaTest, so every poster is just a quad.
 * The atlas texture and material are created once and shared by every chunk.
 */

const CELL = 256, GRID = 4, PAD = 4;
type Ctx = CanvasRenderingContext2D;

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FONT = "'Nirmala UI','Mangal',Arial,sans-serif";

interface Spec {
  /** Pixel size of the paper inside its cell (at most 248 x 248). */
  w: number;
  h: number;
  /** How worn it is: 0 fresh, 1 creased and stained, 2 also torn. */
  wear: 0 | 1 | 2;
  draw: (g: Ctx, w: number, h: number) => void;
}

function text(g: Ctx, s: string, x: number, y: number, size: number, col: string, weight = 900, align: CanvasTextAlign = 'center', maxW = 0, stroke = '') {
  g.font = `${weight} ${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  if (stroke) { g.lineWidth = Math.max(2, size / 8); g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(s, x, y, maxW || undefined); }
  g.fillStyle = col;
  g.fillText(s, x, y, maxW || undefined);
}

function grad(g: Ctx, w: number, h: number, a: string, b: string, vertical = true) {
  const gr = vertical ? g.createLinearGradient(0, 0, 0, h) : g.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, a);
  gr.addColorStop(1, b);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

/** A film-poster hero: head, shoulders and a pose, in one flat colour. */
function figure(g: Ctx, x: number, y: number, s: number, col: string, flip = 1) {
  g.fillStyle = col;
  g.beginPath();
  g.arc(x, y - s * 0.62, s * 0.2, 0, 7);
  g.fill();
  g.beginPath();
  g.moveTo(x - s * 0.42 * flip, y + s * 0.5);
  g.quadraticCurveTo(x - s * 0.5 * flip, y - s * 0.3, x, y - s * 0.38);
  g.quadraticCurveTo(x + s * 0.5 * flip, y - s * 0.3, x + s * 0.42 * flip, y + s * 0.5);
  g.closePath();
  g.fill();
}

const SPECS: Spec[] = [
  // 0 Hindi action film
  { w: 172, h: 240, wear: 1, draw: (g, w, h) => {
    grad(g, w, h, '#1b0b0b', '#c1121f');
    g.fillStyle = 'rgba(255,200,60,0.25)';
    g.beginPath(); g.arc(w / 2, h * 0.45, h * 0.32, 0, 7); g.fill();
    figure(g, w * 0.5, h * 0.55, 110, '#0d0d0d');
    figure(g, w * 0.25, h * 0.7, 70, '#2a0a0a', -1);
    text(g, 'TUFAN MAIL', w / 2, h * 0.14, 34, '#ffd60a', 900, 'center', w - 16, '#000');
    text(g, 'Raj Kishore Mane · Pooja Deshkar', w / 2, h * 0.84, 11, '#fff', 700, 'center', w - 12);
    text(g, 'AB SINEMA GHAR MEIN · SHUKRAWAR', w / 2, h * 0.92, 11, '#ffd60a', 800, 'center', w - 12);
  } },
  // 1 Marathi family film
  { w: 172, h: 240, wear: 0, draw: (g, w, h) => {
    grad(g, w, h, '#fff1c1', '#f4a261');
    figure(g, w * 0.36, h * 0.5, 100, '#7a3b10');
    figure(g, w * 0.66, h * 0.55, 80, '#b5651d', -1);
    text(g, 'आई चा आशीर्वाद', w / 2, h * 0.15, 25, '#7a0c0c', 900, 'center', w - 14, '#fff3d6');
    text(g, 'AAI CHA AASHIRWAD', w / 2, h * 0.26, 14, '#7a0c0c', 800, 'center', w - 14);
    text(g, 'एक कौटुंबिक चित्रपट', w / 2, h * 0.86, 13, '#5a2a05', 700, 'center', w - 12);
    text(g, 'Sunanda Joshi · Mohan Kale', w / 2, h * 0.94, 10, '#5a2a05', 700, 'center', w - 12);
  } },
  // 2 Hindi romance
  { w: 172, h: 240, wear: 2, draw: (g, w, h) => {
    grad(g, w, h, '#3a0ca3', '#f72585');
    g.fillStyle = 'rgba(255,255,255,0.18)';
    for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(20 + i * 28, 40 + (i % 2) * 30, 10 + i * 2, 0, 7); g.fill(); }
    figure(g, w * 0.4, h * 0.58, 100, '#1b0b3a');
    figure(g, w * 0.62, h * 0.6, 90, '#4a0b4a', -1);
    text(g, 'CHAND KI CHAAV', w / 2, h * 0.13, 25, '#fff', 900, 'center', w - 12, '#3a0ca3');
    text(g, 'Ek prem kahani', w / 2, h * 0.23, 13, '#ffd6e8', 700, 'center', w - 12);
    text(g, 'Aryan Verma · Tanya Rawal', w / 2, h * 0.92, 11, '#fff', 700, 'center', w - 12);
  } },
  // 3 Marathi comedy, landscape
  { w: 240, h: 172, wear: 1, draw: (g, w, h) => {
    grad(g, w, h, '#06d6a0', '#118ab2', false);
    figure(g, w * 0.3, h * 0.62, 90, '#073b4c');
    figure(g, w * 0.55, h * 0.66, 80, '#0a2a3a', -1);
    figure(g, w * 0.78, h * 0.62, 90, '#073b4c');
    text(g, 'खोपडी खोल', w / 2, h * 0.15, 32, '#ffd166', 900, 'center', w - 14, '#073b4c');
    text(g, 'KHOPDI KHOL · धमाल विनोदी चित्रपट', w / 2, h * 0.9, 11, '#fff', 800, 'center', w - 12);
  } },
  // 4 Coaching: entrance exams
  { w: 172, h: 240, wear: 0, draw: (g, w, h) => {
    grad(g, w, h, '#0b2a6b', '#1d4ed8');
    g.fillStyle = '#ffd60a';
    g.fillRect(0, 0, w, 38);
    text(g, 'TOPPERS ACADEMY', w / 2, 19, 20, '#0b2a6b', 900, 'center', w - 10);
    text(g, 'JEE · NEET · CET', w / 2, 62, 22, '#fff', 900, 'center', w - 12);
    ['Small batches (max 25)', 'Weekly test series', 'Doubt solving daily', 'Study material free'].forEach((s, i) => {
      g.fillStyle = '#ffd60a';
      g.fillRect(14, 92 + i * 24 - 5, 9, 9);
      text(g, s, 30, 92 + i * 24, 13, '#fff', 700, 'left', w - 40);
    });
    g.fillStyle = '#fff';
    g.fillRect(10, h - 56, w - 20, 40);
    text(g, 'NEW BATCH 1 JUNE', w / 2, h - 44, 14, '#c1121f', 900, 'center', w - 24);
    text(g, 'Call 98XXXXXX10 · Andheri', w / 2, h - 27, 11, '#0b2a6b', 800, 'center', w - 24);
  } },
  // 5 Maths classes, handwritten-style flyer
  { w: 172, h: 240, wear: 1, draw: (g, w, h) => {
    g.fillStyle = '#fff7d6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d00000'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    text(g, 'SHARMA SIR', w / 2, 36, 26, '#d00000', 900, 'center', w - 20);
    text(g, 'MATHS CLASSES', w / 2, 64, 21, '#111', 900, 'center', w - 20);
    text(g, '10th · 11th · 12th', w / 2, 92, 16, '#1d3557', 800, 'center', w - 20);
    text(g, 'CBSE / ICSE / State Board', w / 2, 116, 12, '#333', 700, 'center', w - 20);
    text(g, 'Result 2 saal se 100%*', w / 2, 146, 13, '#2b9348', 800, 'center', w - 20);
    text(g, '*sharte lagu', w / 2, 160, 9, '#555', 600, 'center', w - 20);
    g.fillStyle = '#111'; g.fillRect(14, h - 54, w - 28, 34);
    text(g, 'Ph: 98XXXXXX21', w / 2, h - 37, 16, '#ffd60a', 900, 'center', w - 34);
  } },
  // 6 Spoken English
  { w: 240, h: 172, wear: 0, draw: (g, w, h) => {
    grad(g, w, h, '#ff7b00', '#ffb700', false);
    text(g, 'SPEAK UP', w * 0.3, h * 0.28, 34, '#fff', 900, 'center', w * 0.55, '#7a2e00');
    text(g, 'ENGLISH SPEAKING COURSE', w * 0.5, h * 0.52, 15, '#3b1d00', 900, 'center', w - 20);
    text(g, 'Personality · Interview · Grammar', w * 0.5, h * 0.68, 12, '#3b1d00', 700, 'center', w - 20);
    g.fillStyle = '#3b1d00'; g.fillRect(0, h - 36, w, 36);
    text(g, 'Admission open · Call 97XXXXXX33', w / 2, h - 18, 13, '#fff', 800, 'center', w - 16);
  } },
  // 7 Ganpati mandal notice
  { w: 172, h: 240, wear: 1, draw: (g, w, h) => {
    grad(g, w, h, '#ff9f1c', '#e63946');
    g.fillStyle = '#fff3c4';
    g.beginPath(); g.arc(w / 2, h * 0.34, 38, 0, 7); g.fill();
    g.fillStyle = '#c1121f';
    g.beginPath(); g.arc(w / 2, h * 0.34, 14, 0, 7); g.fill();
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(w / 2 + s * 34, h * 0.34, 16, 26, s * 0.3, 0, 7); g.fill(); }
    text(g, '|| श्री गणेशाय नमः ||', w / 2, 20, 15, '#fff', 800, 'center', w - 10);
    text(g, 'GANESH UTSAV 2026', w / 2, h * 0.6, 17, '#fff', 900, 'center', w - 12, '#7a0c0c');
    text(g, 'Shree Siddhi Mitra Mandal', w / 2, h * 0.7, 12, '#fff', 800, 'center', w - 12);
    text(g, 'Aagman sohala · Shanivar 6 PM', w / 2, h * 0.8, 11, '#fff3c4', 700, 'center', w - 12);
    text(g, 'Bhakton ka swagat hai', w / 2, h * 0.9, 11, '#fff3c4', 700, 'center', w - 12);
  } },
  // 8 Dandiya night
  { w: 172, h: 240, wear: 0, draw: (g, w, h) => {
    grad(g, w, h, '#240046', '#9d4edd');
    for (let i = 0; i < 9; i++) { g.fillStyle = ['#ffd60a', '#ff6d00', '#f72585', '#00f5d4'][i % 4]; g.beginPath(); g.arc(18 + i * 17, 62 + (i % 2) * 9, 6, 0, 7); g.fill(); }
    text(g, 'DANDIYA', w / 2, h * 0.28, 36, '#ffd60a', 900, 'center', w - 10, '#240046');
    text(g, 'RAAS NIGHT', w / 2, h * 0.42, 26, '#fff', 900, 'center', w - 10);
    text(g, 'Live dhol · Garba · Prizes', w / 2, h * 0.58, 12, '#e0aaff', 700, 'center', w - 12);
    text(g, 'Society Ground, 8 PM', w / 2, h * 0.74, 13, '#fff', 800, 'center', w - 12);
    text(g, 'Passes: committee room', w / 2, h * 0.86, 11, '#ffd60a', 700, 'center', w - 12);
  } },
  // 9 Satyanarayan puja notice
  { w: 172, h: 240, wear: 1, draw: (g, w, h) => {
    g.fillStyle = '#fffbe6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e07a00'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.strokeStyle = '#c1121f'; g.lineWidth = 2; g.strokeRect(14, 14, w - 28, h - 28);
    text(g, 'सूचना', w / 2, 38, 26, '#c1121f', 900, 'center', w - 30);
    text(g, 'SATYANARAYAN MAHAPUJA', w / 2, 66, 13, '#222', 900, 'center', w - 30);
    text(g, 'Sabhi sadasyon ko', w / 2, 100, 13, '#333', 700, 'center', w - 30);
    text(g, 'sapariwar amantrit', w / 2, 118, 13, '#333', 700, 'center', w - 30);
    text(g, 'Ravivar · 10 AM', w / 2, 150, 17, '#c1121f', 900, 'center', w - 30);
    text(g, 'Mahaprasad 1 PM', w / 2, 172, 13, '#333', 700, 'center', w - 30);
    text(g, '- Managing committee', w / 2, h - 30, 11, '#555', 600, 'center', w - 30);
  } },
  // 10 Room for rent, with tear-off tabs
  { w: 172, h: 240, wear: 2, draw: (g, w, h) => {
    g.fillStyle = '#fff3a3'; g.fillRect(0, 0, w, h);
    text(g, 'ROOM FOR RENT', w / 2, 30, 23, '#c1121f', 900, 'center', w - 12);
    text(g, '1 RK / 1 BHK', w / 2, 62, 20, '#111', 900, 'center', w - 12);
    text(g, 'Near station · 5 min walk', w / 2, 88, 12, '#222', 700, 'center', w - 12);
    text(g, 'Family only · No brokerage', w / 2, 106, 12, '#222', 700, 'center', w - 12);
    text(g, 'Deposit negotiable', w / 2, 124, 12, '#222', 700, 'center', w - 12);
    g.strokeStyle = '#444'; g.lineWidth = 1; g.setLineDash([4, 3]);
    for (let i = 0; i < 6; i++) {
      const x = i * (w / 6);
      g.beginPath(); g.moveTo(x, 146); g.lineTo(x, h); g.stroke();
      g.save(); g.translate(x + w / 12, h - 8); g.rotate(-Math.PI / 2);
      g.font = `800 11px ${FONT}`; g.fillStyle = '#111'; g.textAlign = 'left'; g.textBaseline = 'middle';
      if (i !== 2) g.fillText('98XXXXXX' + (40 + i), 0, 0, 84);
      g.restore();
    }
    g.setLineDash([]);
  } },
  // 11 Paying guest
  { w: 240, h: 172, wear: 1, draw: (g, w, h) => {
    grad(g, w, h, '#2a9d8f', '#264653', false);
    text(g, 'PAYING GUEST', w / 2, h * 0.2, 30, '#fff', 900, 'center', w - 14);
    text(g, 'Boys & Girls · AC / Non-AC', w / 2, h * 0.42, 15, '#e9c46a', 800, 'center', w - 14);
    text(g, 'Meals · Wi-Fi · Laundry', w / 2, h * 0.58, 14, '#fff', 700, 'center', w - 14);
    g.fillStyle = '#e9c46a'; g.fillRect(0, h - 40, w, 40);
    text(g, 'Sai Residency · 99XXXXXX08', w / 2, h - 20, 15, '#264653', 900, 'center', w - 14);
  } },
  // 12 Political rally, wide
  { w: 240, h: 172, wear: 1, draw: (g, w, h) => {
    grad(g, w, h, '#ff9933', '#ffffff', true);
    g.fillStyle = '#138808'; g.fillRect(0, h * 0.66, w, h * 0.34);
    figure(g, w * 0.2, h * 0.42, 74, '#1b3a6b');
    text(g, 'MAHA JANSABHA', w * 0.6, h * 0.2, 25, '#1b3a6b', 900, 'center', w * 0.62, '#fff');
    text(g, 'Jan Shakti Morcha', w * 0.6, h * 0.38, 15, '#7a0c0c', 900, 'center', w * 0.6);
    text(g, 'Shri Ramesh K. Pawar', w * 0.6, h * 0.52, 13, '#111', 800, 'center', w * 0.6);
    text(g, 'Ravivar 5 PM · Sahar Road maidan', w / 2, h * 0.78, 12, '#fff', 800, 'center', w - 14);
    text(g, 'Aap sabhi aamantrit hain', w / 2, h * 0.9, 11, '#fff', 700, 'center', w - 14);
  } },
  // 13 Municipal-election style candidate poster
  { w: 172, h: 240, wear: 2, draw: (g, w, h) => {
    grad(g, w, h, '#ffffff', '#dbe9ff');
    g.fillStyle = '#0b5ed7'; g.fillRect(0, 0, w, 44);
    text(g, 'NAGARSEVAK', w / 2, 15, 15, '#fff', 900, 'center', w - 12);
    text(g, 'PRABHAG 61', w / 2, 33, 14, '#ffd60a', 800, 'center', w - 12);
    figure(g, w / 2, h * 0.5, 110, '#37474f');
    g.fillStyle = '#0b5ed7'; g.fillRect(0, h - 62, w, 62);
    text(g, 'SMT. SUNITA GAIKWAD', w / 2, h - 46, 14, '#fff', 900, 'center', w - 14);
    text(g, 'Gaon Vikas Sangh · Nishani: Ghadi', w / 2, h - 28, 10, '#cfe0ff', 700, 'center', w - 14);
    text(g, 'Vikas, Pani, Raste', w / 2, h - 12, 11, '#ffd60a', 800, 'center', w - 14);
  } },
  // 14 Blood donation camp
  { w: 172, h: 240, wear: 0, draw: (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c1121f'; g.fillRect(0, 0, w, 56);
    text(g, 'RAKTADAN SHIBIR', w / 2, 28, 20, '#fff', 900, 'center', w - 12);
    g.fillStyle = '#c1121f';
    g.beginPath(); g.moveTo(w / 2, 80); g.quadraticCurveTo(w / 2 + 40, 130, w / 2, 150); g.quadraticCurveTo(w / 2 - 40, 130, w / 2, 80); g.fill();
    text(g, 'Blood Donation Camp', w / 2, 172, 13, '#c1121f', 900, 'center', w - 12);
    text(g, 'Sunday · 9 AM to 3 PM', w / 2, 192, 12, '#222', 700, 'center', w - 12);
    text(g, 'Community Hall', w / 2, 208, 12, '#222', 700, 'center', w - 12);
    text(g, 'Ek unit, teen zindagi', w / 2, 227, 10, '#555', 700, 'center', w - 12);
  } },
  // 15 Free health camp / tailoring
  { w: 172, h: 240, wear: 1, draw: (g, w, h) => {
    grad(g, w, h, '#d8f3dc', '#74c69d');
    g.fillStyle = '#1b4332'; g.fillRect(0, 0, w, 44);
    text(g, 'FREE HEALTH CAMP', w / 2, 22, 17, '#fff', 900, 'center', w - 12);
    g.fillStyle = '#fff';
    g.fillRect(w / 2 - 8, 66, 16, 48); g.fillRect(w / 2 - 24, 82, 48, 16);
    text(g, 'Eye · BP · Sugar · Dental', w / 2, 138, 13, '#1b4332', 800, 'center', w - 12);
    text(g, 'Shanivar, 10 AM - 2 PM', w / 2, 160, 12, '#1b4332', 700, 'center', w - 12);
    text(g, 'Lions-style Seva Mandal', w / 2, 184, 11, '#2d6a4f', 700, 'center', w - 12);
    text(g, 'Free medicines for seniors', w / 2, 208, 11, '#2d6a4f', 700, 'center', w - 12);
  } },
];

export const POSTER_COUNT = SPECS.length;

export interface PosterDef {
  /** UV rectangle of the paper in the atlas (u0, v0 bottom-left, u1, v1 top-right). */
  uv: [number, number, number, number];
  /** Width over height of the paper. */
  aspect: number;
}

export const POSTERS: PosterDef[] = SPECS.map((s, i) => {
  const x0 = (i % GRID) * CELL + PAD, y0 = Math.floor(i / GRID) * CELL + PAD, size = CELL * GRID;
  return { uv: [(x0 + 0.5) / size, 1 - (y0 + s.h - 0.5) / size, (x0 + s.w - 0.5) / size, 1 - (y0 + 0.5) / size], aspect: s.w / s.h };
});

/** Pasted-paper wear: stains, creases, fading and torn corners (transparent pixels). */
function weather(g: Ctx, w: number, h: number, wear: number, seed: number) {
  const r = rand(seed);
  if (wear >= 1) {
    for (let i = 0; i < 5; i++) {
      const x = r() * w, len = 30 + r() * 80, top = r() * h * 0.5;
      const gr = g.createLinearGradient(0, top, 0, top + len);
      gr.addColorStop(0, 'rgba(70,45,20,0.28)');
      gr.addColorStop(1, 'rgba(70,45,20,0)');
      g.fillStyle = gr;
      g.fillRect(x, top, 2 + r() * 5, len);
    }
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      const y = h * (0.25 + 0.25 * i) + r() * 10;
      g.moveTo(0, y); g.lineTo(w, y + (r() - 0.5) * 8);
      g.stroke();
    }
    g.fillStyle = 'rgba(120,100,70,0.12)';
    g.fillRect(0, 0, w, h);
  }
  if (wear >= 2) {
    // Torn: a jagged bite out of the lower corner and a ragged strip off one edge.
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    const cx = r() < 0.5 ? 0 : w, cy = h, rad = 28 + r() * 26;
    g.beginPath();
    g.moveTo(cx, cy);
    for (let a = 0; a <= 9; a++) {
      const ang = Math.PI + (cx === 0 ? 0 : -Math.PI / 2) + (a / 9) * (Math.PI / 2);
      const rr = rad * (0.55 + r() * 0.6);
      g.lineTo(cx + Math.cos(ang) * rr * (cx === 0 ? -1 : 1) * -1, cy - Math.abs(Math.sin(ang)) * rr);
    }
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(0, 0);
    for (let x = 0; x <= w; x += 8) g.lineTo(x, r() * 7);
    g.lineTo(w, 0);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'source-over';
  }
}

let cache: { map: THREE.CanvasTexture; material: THREE.MeshStandardMaterial } | null = null;

/** The shared poster atlas and its material (built on first use). */
export function posterMaterial() {
  if (cache) return cache.material;
  const c = document.createElement('canvas');
  c.width = c.height = CELL * GRID;
  const g = c.getContext('2d')!;
  SPECS.forEach((s, i) => {
    g.save();
    g.translate((i % GRID) * CELL + PAD, Math.floor(i / GRID) * CELL + PAD);
    g.beginPath();
    g.rect(0, 0, s.w, s.h);
    g.clip();
    // Paper into its own layer so the tear can cut through the paint
    const layer = document.createElement('canvas');
    layer.width = s.w;
    layer.height = s.h;
    const lg = layer.getContext('2d')!;
    s.draw(lg, s.w, s.h);
    weather(lg, s.w, s.h, s.wear, 1000 + i * 37);
    g.drawImage(layer, 0, 0);
    g.restore();
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.92, metalness: 0 });
  cache = { map, material };
  return material;
}

/**
 * One poster as a quad, `width` metres wide, centre at (x, y, z), facing the horizontal direction (nx, nz).
 * World space; indexed geometry with position, normal and uv, ready to merge per chunk.
 */
export function posterQuad(index: number, x: number, y: number, z: number, nx: number, nz: number, width: number) {
  const p = POSTERS[index % POSTERS.length];
  const g = new THREE.PlaneGeometry(width, width / p.aspect);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.uv[0] + uv.getX(i) * (p.uv[2] - p.uv[0]), p.uv[1] + uv.getY(i) * (p.uv[3] - p.uv[1]));
  g.rotateY(Math.atan2(nx, nz));
  g.translate(x, y, z);
  return g;
}
