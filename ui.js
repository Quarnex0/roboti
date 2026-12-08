/* ============================================================
   Рендер, журнал ИИ, интерфейс и главный цикл
   ============================================================ */
'use strict';

const cvBase = document.getElementById('cvBase');
const cvAI = document.getElementById('cvAI');
const logBody = document.getElementById('logBody');
const sceneT = new Map();
const MAX_LINES = 260;

const el = {
  clock: document.getElementById('clock'),
  toast: document.getElementById('toast'),
  stBase: document.getElementById('stBase'),
  spBase: document.getElementById('spBase'),
  stAI: document.getElementById('stAI'),
  spAI: document.getElementById('spAI'),
  pctBase: document.getElementById('pctBase'),
  barBase: document.getElementById('barBase'),
  subBase: document.getElementById('subBase'),
  pctAI: document.getElementById('pctAI'),
  barAI: document.getElementById('barAI'),
  subAI: document.getElementById('subAI'),
  statRays: document.getElementById('statRays'),
  statLines: document.getElementById('statLines'),
  statTargets: document.getElementById('statTargets'),
  statPlan: document.getElementById('statPlan'),
  logRate: document.getElementById('logRate'),
  rayRate: document.getElementById('rayRate'),
  pauseState: document.getElementById('pauseState'),
  routeChip: document.getElementById('routeChip')
};

/* ---------- утилиты ---------- */
function fit(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ---------- журнал ---------- */
function fmtT(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t % 1) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function addLog(tag, cls, text) {
  const line = document.createElement('div');
  line.className = 'log-line';
  const t = document.createElement('span');
  t.className = 'lt'; t.textContent = fmtT(state.t);
  const g = document.createElement('span');
  g.className = 'tag ' + cls; g.textContent = tag;
  const m = document.createElement('span');
  m.textContent = text;
  line.append(t, g, m);
  logBody.appendChild(line);
  while (logBody.childElementCount > MAX_LINES) logBody.removeChild(logBody.firstChild);
  logBody.scrollTop = logBody.scrollHeight;
  stats.lines++;
}

function clearLog() { logBody.innerHTML = ''; }

function logEvent(text, cls) {
  const m = /^\[([^\]]+)\]\s*([\s\S]*)$/.exec(text);
  addLog(m ? '[' + m[1] + ']' : '[лог]', cls || 'status', m ? m[2] : text);
}

function logPlan(res, kind) {
  addLog('[план]', 'plan',
    `${kind === 'join' ? 'новая схема · ' : ''}A* · ${res.nodes} узлов · ${res.ms.toFixed(1)} мс · путь ${res.len.toFixed(1)} м · возврат через ${res.ahead} м`);
}

function devFromRoute(r) {
  const p = routePoint(r.sMod, r.route);
  return Math.hypot(r.x - p.x, r.y - p.y);
}

function nearestBeam(info) {
  let min = Infinity, beam = null;
  for (const b of info.beams) if (b.d < min) { min = b.d; beam = b; }
  return { min, beam };
}

function emitTelemetry() {
  const ai = state.ai;
  if (!ai) return;
  const roll = Math.random();
  if (ai.scanData && roll < 0.52) {
    const info = ai.scanData;
    const hits = info.beams.filter(b => b.hit);
    if (hits.length && Math.random() < 0.4) {
      const b = hits[Math.floor(Math.random() * hits.length)];
      const deg = Math.round((b.a - ai.h) * 180 / Math.PI);
      const side = deg === 0 ? 'прямо' : deg > 0 ? 'слева' : 'справа';
      addLog('[сенсор]', 'sensor', `луч ${deg > 0 ? '+' : ''}${deg}° (${side}) → препятствие ${b.d.toFixed(2)} м`);
    } else {
      const groups = [
        { name: 'сектор −75…−25°', a: 0, b: 7 },
        { name: 'сектор −25…+25°', a: 7, b: 14 },
        { name: 'сектор +25…+75°', a: 14, b: 21 }
      ];
      const gr = groups[Math.floor(Math.random() * 3)];
      let min = Infinity;
      for (let i = gr.a; i < gr.b; i++) if (info.beams[i].d < min) min = info.beams[i].d;
      addLog('[скан]', 'scan', `${gr.name} · 7 лучей · ${min < info.range ? 'цель ' + min.toFixed(2) + ' м' : 'чисто'}`);
    }
  } else if (roll < 0.74) {
    addLog('[контр.]', 'ctrl',
      `v ${ai.v.toFixed(1)} м/с · ω ${ai.omega >= 0 ? '+' : ''}${ai.omega.toFixed(2)} рад/с · e ${devFromRoute(ai).toFixed(2)} м`);
  } else if (roll < 0.9) {
    const L = ai.route.len;
    addLog('[прогресс]', 'status',
      `${Math.floor((ai.sMod % L) / L * 100)}% круга · ${ai.sAbs.toFixed(1)} м · ${ai.status}`);
  } else {
    addLog('[карта]', 'map',
      `препятствий ${obstacles.length} · инфляция 0.20 м · сетка 0.34 м`);
  }
}

/* ---------- отрисовка сцены ---------- */
const ROAD_W = 1.62;

const GRASS_DOTS = (() => {
  let seed = 20260417;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  return Array.from({ length: 220 }, () => [rnd() * ARENA.w, rnd() * ARENA.h, 0.5 + rnd() * 1.2, 0.035 + rnd() * 0.07]);
})();

function traceRoute(ctx, route, X, Y) {
  ctx.beginPath();
  route.pts.forEach((p, i) => i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])));
  ctx.closePath();
}

function drawRoad(ctx, X, Y, s) {
  const half = ROAD_W * 0.5 * s;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  /* тень и обочина */
  traceRoute(ctx, ROUTE, X, Y);
  ctx.strokeStyle = 'rgba(0,0,0,.55)';
  ctx.lineWidth = half * 2 + Math.max(8, 0.5 * s);
  ctx.stroke();

  traceRoute(ctx, ROUTE, X, Y);
  ctx.strokeStyle = '#2b3742';
  ctx.lineWidth = half * 2 + 5;
  ctx.stroke();

  /* асфальт */
  const g = ctx.createLinearGradient(0, Y(ARENA.h), 0, Y(0));
  g.addColorStop(0, '#1a232c');
  g.addColorStop(0.55, '#222e39');
  g.addColorStop(1, '#171f27');
  traceRoute(ctx, ROUTE, X, Y);
  ctx.strokeStyle = g;
  ctx.lineWidth = half * 2;
  ctx.stroke();

  /* лёгкая колея */
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ROUTE.pts.forEach((p, i) => {
      const q = ROUTE.pts[(i + 1) % ROUTE.pts.length];
      const tx = q[0] - p[0], ty = q[1] - p[1];
      const d = Math.hypot(tx, ty) || 1;
      const nx = -ty / d, ny = tx / d;
      const x = X(p[0] + nx * 0.32 * side), y = Y(p[1] + ny * 0.32 * side);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0,0,0,.14)';
    ctx.lineWidth = Math.max(1.4, 0.14 * s);
    ctx.stroke();
  }

  /* краевые линии */
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ROUTE.pts.forEach((p, i) => {
      const q = ROUTE.pts[(i + 1) % ROUTE.pts.length];
      const tx = q[0] - p[0], ty = q[1] - p[1];
      const d = Math.hypot(tx, ty) || 1;
      const nx = -ty / d, ny = tx / d;
      const off = (ROAD_W * 0.5 - 0.075) * side;
      const x = X(p[0] + nx * off), y = Y(p[1] + ny * off);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(224,238,247,.24)';
    ctx.lineWidth = Math.max(1, 0.035 * s);
    ctx.stroke();
  }

  /* осевая разметка */
  traceRoute(ctx, ROUTE, X, Y);
  ctx.setLineDash([Math.max(4, 0.3 * s), Math.max(6, 0.48 * s)]);
  ctx.strokeStyle = 'rgba(246,235,205,.34)';
  ctx.lineWidth = Math.max(1.2, 0.035 * s);
  ctx.stroke();
  ctx.setLineDash([]);

  /* шевроны направления */
  const arrows = Math.max(7, Math.floor(ROUTE.len / 2.9));
  for (let i = 0; i < arrows; i++) {
    const p = routePoint(ROUTE.len * (i + 0.5) / arrows);
    ctx.save();
    ctx.translate(X(p.x), Y(p.y));
    ctx.rotate(-p.ang);
    ctx.strokeStyle = 'rgba(235,245,255,.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-0.16 * s, -0.15 * s);
    ctx.lineTo(0.04 * s, 0);
    ctx.lineTo(-0.16 * s, 0.15 * s);
    ctx.stroke();
    ctx.restore();
  }

  /* столбики вдоль обочины */
  for (let d = 1.3; d < ROUTE.len; d += 2.65) {
    const p = routePoint(d);
    const nx = -Math.sin(p.ang), ny = Math.cos(p.ang);
    for (const side of [-1, 1]) {
      const wx = p.x + nx * (ROAD_W * 0.5 + 0.24) * side;
      const wy = p.y + ny * (ROAD_W * 0.5 + 0.24) * side;
      ctx.fillStyle = 'rgba(210,228,242,.22)';
      ctx.fillRect(X(wx) - 1, Y(wy) - 1, 2, 2);
    }
  }

  /* стартовая линия */
  const sp = routePoint(0.04);
  const nx = -Math.sin(sp.ang), ny = Math.cos(sp.ang);
  const cell = 0.165;
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 10; k++) {
      const o1 = -ROAD_W * 0.45 + k * cell;
      const o2 = o1 + cell;
      const along = row * cell;
      const x1 = X(sp.x + nx * o1 + Math.cos(sp.ang) * along);
      const y1 = Y(sp.y + ny * o1 + Math.sin(sp.ang) * along);
      const x2 = X(sp.x + nx * o2 + Math.cos(sp.ang) * along);
      const y2 = Y(sp.y + ny * o2 + Math.sin(sp.ang) * along);
      const x3 = X(sp.x + nx * o2 + Math.cos(sp.ang) * (along + cell));
      const y3 = Y(sp.y + ny * o2 + Math.sin(sp.ang) * (along + cell));
      const x4 = X(sp.x + nx * o1 + Math.cos(sp.ang) * (along + cell));
      const y4 = Y(sp.y + ny * o1 + Math.sin(sp.ang) * (along + cell));
      ctx.fillStyle = (k + row) % 2 ? 'rgba(236,245,250,.72)' : 'rgba(20,30,38,.85)';
      ctx.beginPath();
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
      ctx.closePath();
      ctx.fill();
    }
  }

  /* вспышка после смены схемы */
  const age = state.t - state.routeChangeAt;
  if (age >= 0 && age < 1.45) {
    const a = 1 - age / 1.45;
    traceRoute(ctx, ROUTE, X, Y);
    ctx.strokeStyle = `rgba(127,200,255,${0.75 * a})`;
    ctx.lineWidth = 2.4;
    ctx.shadowBlur = 16 * a;
    ctx.shadowColor = 'rgba(127,200,255,.8)';
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.restore();
}

function drawGhostRoute(ctx, route, X, Y) {
  ctx.save();
  ctx.setLineDash([5, 7]);
  ctx.strokeStyle = 'rgba(255,95,109,.42)';
  ctx.lineWidth = 1.4;
  traceRoute(ctx, route, X, Y);
  ctx.stroke();
  ctx.setLineDash([]);

  /* компактная легенда под чипом схемы */
  ctx.setLineDash([4, 5]);
  ctx.strokeStyle = 'rgba(255,95,109,.75)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(12, 43); ctx.lineTo(32, 43);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,142,151,.9)';
  ctx.font = '600 9.5px system-ui,sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`память классики · схема ${route.name}`, 38, 43.5);
  ctx.restore();
}

function drawSceneChip(ctx, w, isAI, rover) {
  const text = `схема ${ROUTE.name} · ${ROUTE.note}`;
  ctx.save();
  ctx.font = '600 10px system-ui,sans-serif';
  const tw = ctx.measureText(text).width;
  const x = 10, y = 10, hgt = 22;
  roundRect(ctx, x, y, tw + 28, hgt, 11);
  ctx.fillStyle = 'rgba(5,12,19,.72)';
  ctx.fill();
  ctx.strokeStyle = isAI ? 'rgba(62,224,139,.32)' : 'rgba(255,95,109,.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = isAI ? 'rgba(126,233,171,.95)' : 'rgba(255,150,158,.95)';
  ctx.beginPath();
  ctx.arc(x + 11, y + hgt / 2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(214,231,244,.82)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 20, y + hgt / 2 + 0.5);
  ctx.restore();
}

function drawScene(cv, rover, accent, isAI) {
  const { ctx, w, h } = fit(cv);
  ctx.clearRect(0, 0, w, h);

  const s = Math.min((w - 26) / ARENA.w, (h - 26) / ARENA.h);
  const ox = (w - ARENA.w * s) / 2;
  const oy = (h - ARENA.h * s) / 2;
  sceneT.set(cv, { s, ox, oy });
  const X = x => ox + x * s;
  const Y = y => oy + (ARENA.h - y) * s;

  /* арена */
  const floorBg = ctx.createLinearGradient(0, 0, w, h);
  floorBg.addColorStop(0, '#08131d');
  floorBg.addColorStop(0.55, '#07111a');
  floorBg.addColorStop(1, '#060d14');
  ctx.fillStyle = floorBg;
  ctx.fillRect(X(0), Y(ARENA.h), ARENA.w * s, ARENA.h * s);

  /* трава / техно-поле */
  for (const [gx, gy, gr, ga] of GRASS_DOTS) {
    ctx.fillStyle = `rgba(120,170,150,${ga})`;
    ctx.beginPath();
    ctx.arc(X(gx), Y(gy), gr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(90,130,170,.16)';
  ctx.lineWidth = 1;
  for (let x = 0.5; x < ARENA.w; x += 0.5) {
    ctx.strokeStyle = x % 1 === 0 ? 'rgba(90,130,170,.085)' : 'rgba(90,130,170,.04)';
    ctx.beginPath(); ctx.moveTo(X(x), Y(0)); ctx.lineTo(X(x), Y(ARENA.h)); ctx.stroke();
  }
  for (let y = 0.5; y < ARENA.h; y += 0.5) {
    ctx.strokeStyle = y % 1 === 0 ? 'rgba(90,130,170,.085)' : 'rgba(90,130,170,.04)';
    ctx.beginPath(); ctx.moveTo(X(0), Y(y)); ctx.lineTo(X(ARENA.w), Y(y)); ctx.stroke();
  }

  /* дорога */
  drawRoad(ctx, X, Y, s);
  if (rover.stale && rover.route !== ROUTE) drawGhostRoute(ctx, rover.route, X, Y);

  ctx.strokeStyle = 'rgba(70,110,150,.32)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(X(0), Y(ARENA.h), ARENA.w * s, ARENA.h * s);

  /* препятствия: камни и каменная стена */
  const rock = (cx, cy, r, tone) => {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.38)';
    ctx.beginPath(); ctx.ellipse(cx + r * 0.18, cy + r * 0.28, r * 1.02, r * 0.74, 0, 0, Math.PI * 2); ctx.fill();
    const gr = ctx.createRadialGradient(cx - r * .32, cy - r * .38, r * .08, cx, cy, r);
    gr.addColorStop(0, tone[0]);
    gr.addColorStop(0.55, tone[1]);
    gr.addColorStop(1, tone[2]);
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,120,.28)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(28,18,8,.45)';
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.42, cy - r * 0.1);
    ctx.lineTo(cx - r * 0.05, cy + r * 0.18);
    ctx.lineTo(cx + r * 0.34, cy + r * 0.02);
    ctx.stroke();
    ctx.restore();
  };

  for (const o of obstacles) {
    if (o.type === 'circle') {
      const cx = X(o.x), cy = Y(o.y), r = o.r * s;
      rock(cx, cy, r, ['#d4a052', '#96702f', '#5b3d14']);
    } else {
      const ax = X(o.x1), ay = Y(o.y1), bx = X(o.x2), by = Y(o.y2);
      const lenPx = Math.hypot(bx - ax, by - ay) || 1;
      const n = Math.max(3, Math.ceil(lenPx / Math.max(7, o.r * s * 1.05)));
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,.45)';
      ctx.lineWidth = o.r * s * 2 + 6;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const cx = ax + (bx - ax) * t, cy = ay + (by - ay) * t;
        const r = o.r * s * (0.92 + 0.22 * Math.sin(k * 2.3 + 1.2));
        rock(cx, cy, r, ['#c8944a', '#8a652c', '#4e3412']);
      }
      /* предупреждающие огни на концах */
      for (const [px, py] of [[ax, ay], [bx, by]]) {
        ctx.fillStyle = 'rgba(255,150,60,.9)';
        ctx.beginPath(); ctx.arc(px, py - o.r * s - 5, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  /* план ИИ */
  if (isAI && rover.plan) {
    ctx.save();
    ctx.strokeStyle = 'rgba(62,224,139,.75)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    rover.plan.forEach((p, i) => i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(62,224,139,.75)';
    for (const p of rover.plan) {
      ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 1.6, 0, Math.PI * 2); ctx.fill();
    }
    const g = rover.plan[rover.plan.length - 1];
    ctx.strokeStyle = 'rgba(62,224,139,.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(X(g[0]), Y(g[1]), 0.16 * s, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  /* лучи сенсора */
  if (isAI && rover.scanData) {
    const age = state.t - rover.scanData.t;
    if (age < 0.32) {
      const fade = 1 - age / 0.32;
      ctx.save();
      for (const b of rover.scanData.beams) {
        const d = Math.min(b.d, rover.scanData.range);
        const ex = rover.x + Math.cos(b.a) * d;
        const ey = rover.y + Math.sin(b.a) * d;
        ctx.strokeStyle = `rgba(99,200,255,${(b.hit ? 0.5 : 0.16) * fade})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(X(rover.x), Y(rover.y)); ctx.lineTo(X(ex), Y(ey)); ctx.stroke();
        if (b.hit) {
          ctx.fillStyle = `rgba(255,181,71,${0.85 * fade})`;
          ctx.beginPath(); ctx.arc(X(ex), Y(ey), 2.2, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  /* след */
  if (rover.trail.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < rover.trail.length; i++) {
      const a = (i / rover.trail.length) * 0.4;
      ctx.strokeStyle = hexA(accent, a);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(X(rover.trail[i - 1][0]), Y(rover.trail[i - 1][1]));
      ctx.lineTo(X(rover.trail[i][0]), Y(rover.trail[i][1]));
      ctx.stroke();
    }
    ctx.restore();
  }

  /* робот */
  const cx = X(rover.x), cy = Y(rover.y);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(cx + 2, cy + 3, 0.34 * s, 0.24 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(cx, cy);
  ctx.rotate(-rover.h);

  ctx.fillStyle = '#0a1219';
  roundRect(ctx, -0.24 * s, -0.235 * s, 0.44 * s, 0.07 * s, 0.03 * s); ctx.fill();
  roundRect(ctx, -0.24 * s, 0.165 * s, 0.44 * s, 0.07 * s, 0.03 * s); ctx.fill();

  const bg = ctx.createLinearGradient(-0.31 * s, 0, 0.31 * s, 0);
  bg.addColorStop(0, hexA(accent, .75));
  bg.addColorStop(1, accent);
  ctx.fillStyle = bg;
  roundRect(ctx, -0.31 * s, -0.2 * s, 0.62 * s, 0.4 * s, 0.09 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(4,10,16,.85)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,.28)';
  roundRect(ctx, -0.23 * s, -0.13 * s, 0.4 * s, 0.07 * s, 0.03 * s);
  ctx.fill();

  ctx.fillStyle = '#04100b';
  ctx.beginPath();
  ctx.moveTo(0.24 * s, -0.1 * s);
  ctx.lineTo(0.37 * s, 0);
  ctx.lineTo(0.24 * s, 0.1 * s);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.arc(0.1 * s, 0, 0.045 * s, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  /* индикатор состояния */
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
  if (!isAI && rover.blockedLogged) {
    ctx.save();
    ctx.translate(cx, cy - 0.62 * s);
    ctx.globalAlpha = 0.55 + 0.45 * pulse;
    ctx.fillStyle = '#ff5f6d';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(9, 7); ctx.lineTo(-9, 7); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#20060a';
    ctx.font = '700 11px system-ui,sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, 1.5);
    ctx.restore();
  }
  if (isAI && rover.mode === 'plan') {
    ctx.save();
    ctx.strokeStyle = `rgba(62,224,139,${0.35 + 0.4 * pulse})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(cx, cy, 0.5 * s, -0.4 + pulse, 1.9 + pulse); ctx.stroke();
    ctx.restore();
  }

  /* подписи */
  drawSceneChip(ctx, w, isAI, rover);
  ctx.save();
  ctx.font = '600 10px system-ui,sans-serif';
  ctx.fillStyle = 'rgba(138,161,181,.72)';
  ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.fillText(
    isAI
      ? 'радар 21 луч · 20 Гц · A*'
      : (rover.stale ? 'едет по записанной схеме · карта не обновляется' : 'маршрут из памяти · без сенсоров'),
    10, h - 9
  );

  const sbx = w - 58, sby = h - 12;
  ctx.strokeStyle = 'rgba(138,161,181,.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(sbx, sby); ctx.lineTo(sbx + s, sby);
  ctx.moveTo(sbx, sby - 3); ctx.lineTo(sbx, sby + 3);
  ctx.moveTo(sbx + s, sby - 3); ctx.lineTo(sbx + s, sby + 3);
  ctx.stroke();
  ctx.fillStyle = 'rgba(138,161,181,.7)';
  ctx.font = '9px system-ui,sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('1 м', sbx + s / 2, sby - 5);
  ctx.restore();
}

/* ---------- интерфейс ---------- */
let toastTimer = null;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2800);
}

function setStatus(node, r) {
  node.textContent = r.status;
  node.classList.toggle('bad', /стоп|закрыт|аварийн|старая/i.test(r.status));
  node.classList.toggle('warn', r.mode === 'plan' || r.rejoin);
  node.classList.toggle('ok', r.mode === 'route' && !r.stale && !/стоп|аварийн/i.test(r.status));
}

function updateUI() {
  const b = state.base, a = state.ai;
  if (!b || !a) return;
  el.clock.textContent = state.t.toFixed(1);
  el.spBase.textContent = b.v.toFixed(1);
  el.spAI.textContent = a.v.toFixed(1);
  setStatus(el.stBase, b);
  setStatus(el.stAI, a);

  const L = ROUTE.len;
  const pb = clamp(b.stale ? b.frozenPct : b.sMod / b.route.len * 100, 0, 100);
  const pa = clamp(a.sMod / L * 100, 0, 100);
  el.barBase.style.width = pb.toFixed(1) + '%';
  el.barAI.style.width = pa.toFixed(1) + '%';
  el.pctBase.textContent = b.stale ? 'вне' : Math.floor(pb) + '%';
  el.pctAI.textContent = Math.floor(pa) + '%';
  el.subBase.textContent = b.stale
    ? `схема ${b.routeName} · память не обновлена`
    : `круг ${Math.floor(b.sAbs / L) + 1} · ${b.sAbs.toFixed(1)} м`;
  el.subAI.textContent = `круг ${Math.floor(a.sAbs / L) + 1} · ${a.sAbs.toFixed(1)} м`;

  if (el.routeChip) {
    el.routeChip.textContent = `схема ${ROUTE.name}`;
    el.routeChip.title = ROUTE.note;
  }

  el.statRays.textContent = stats.rayRate;
  el.statLines.textContent = stats.lineRate;
  el.statTargets.textContent = stats.targets;
  el.statPlan.textContent = stats.lastPlan
    ? `${stats.lastPlan.nodes} узлов · ${stats.lastPlan.ms.toFixed(1)} мс`
    : '—';
  el.logRate.textContent = stats.lineRate;
  el.rayRate.textContent = stats.rayRate;
  el.pauseState.textContent = state.paused ? 'на паузе' : 'идёт';
}

/* ---------- ввод ---------- */
function setupDraw(cv) {
  let drawing = false, last = null, count = 0;

  function drawAt(e) {
    const t = sceneT.get(cv);
    if (!t) return;
    const rect = cv.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const wx = (px - t.ox) / t.s, wy = ARENA.h - (py - t.oy) / t.s;
    if (last && Math.hypot(wx - last[0], wy - last[1]) < 0.32) return;
    if (wx < 0.4 || wx > ARENA.w - 0.4 || wy < 0.4 || wy > ARENA.h - 0.4) return;
    if (state.base && Math.hypot(wx - state.base.x, wy - state.base.y) < 0.8) return;
    if (state.ai && Math.hypot(wx - state.ai.x, wy - state.ai.y) < 0.8) return;
    obstacles.push({ type: 'circle', x: wx, y: wy, r: 0.3 });
    last = [wx, wy];
    count++;
  }

  cv.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    drawing = true; last = null; count = 0;
    drawAt(e);
  });
  cv.addEventListener('pointermove', e => { if (drawing) drawAt(e); });
  const end = () => {
    if (drawing && count) logEvent(`[карта] добавлено вручную: ${count} препятствий`, 'map');
    drawing = false;
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
}

document.getElementById('btnWall').addEventListener('click', spawnWall);
document.getElementById('btnRocks').addEventListener('click', spawnRocks);
document.getElementById('btnRoute').addEventListener('click', changeRoute);
document.getElementById('btnClear').addEventListener('click', clearMap);
document.getElementById('btnPause').addEventListener('click', () => {
  state.paused = !state.paused;
  updateUI();
});
document.getElementById('btnReset').addEventListener('click', () => {
  resetAll(); acc = 0; logTimer = 0;
  toast('Сцена сброшена');
});

window.addEventListener('keydown', e => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.code === 'Digit1' || e.code === 'Numpad1') { if (!e.repeat) { e.preventDefault(); spawnWall(); } }
  else if (e.code === 'Digit2' || e.code === 'Numpad2') { if (!e.repeat) { e.preventDefault(); spawnRocks(); } }
  else if (e.code === 'Digit3' || e.code === 'Numpad3' || e.code === 'KeyT') { if (!e.repeat) { e.preventDefault(); changeRoute(); } }
  else if (e.code === 'KeyC') { if (!e.repeat) { e.preventDefault(); clearMap(); } }
  else if (e.code === 'KeyR') { e.preventDefault(); resetAll(); acc = 0; logTimer = 0; toast('Сцена сброшена'); }
  else if (e.code === 'Space') {
    e.preventDefault();
    state.paused = !state.paused;
    updateUI();
  }
});

/* ---------- главный цикл ---------- */
let acc = 0, lastAdvance = performance.now();

function advance(now) {
  let dtReal = (now - lastAdvance) / 1000;
  lastAdvance = now;
  if (!(dtReal > 0)) return;
  if (dtReal > 0.1) dtReal = 0.1;

  if (!state.paused) {
    acc += dtReal;
    let steps = 0;
    while (acc >= DT && steps < 300) { simulate(DT); acc -= DT; steps++; }
    if (steps >= 300) acc = 0;

    logTimer += dtReal;
    while (logTimer >= 0.08) { logTimer -= 0.08; emitTelemetry(); }

    rateTimer += dtReal;
    if (rateTimer >= 1) {
      rateTimer -= 1;
      stats.rayRate = stats.rays; stats.rays = 0;
      stats.lineRate = stats.lines; stats.lines = 0;
    }
  }
}

function render() {
  drawScene(cvBase, state.base, '#ff5f6d', false);
  drawScene(cvAI, state.ai, '#3ee08b', true);
  updateUI();
}

function frame(now) {
  advance(now);
  render();
  requestAnimationFrame(frame);
}

setupDraw(cvBase);
setupDraw(cvAI);
resetAll();
updateUI();
requestAnimationFrame(frame);
setInterval(() => {
  if (performance.now() - lastAdvance > 350) { advance(performance.now()); render(); }
}, 250);
setTimeout(() => toast('Нажмите 1 — обвал'), 600);

window.addEventListener('error', e => {
  try { addLog('[ошибка]', 'err', String(e.message || e.error).slice(0, 160)); } catch (_) {}
});

window.__demo = {
  state, stats, obstacles, resetAll, spawnWall, spawnRocks, clearMap, changeRoute, setRoute,
  routes: ROUTES,
  route: () => ROUTE,
  tick: (sec) => {
    const n = Math.max(1, Math.round(sec / DT));
    for (let i = 0; i < n; i++) {
      simulate(DT);
      logTimer += DT;
      rateTimer += DT;
      while (logTimer >= 0.08) { logTimer -= 0.08; emitTelemetry(); }
      if (rateTimer >= 1) { rateTimer -= 1; stats.rayRate = stats.rays; stats.rays = 0; stats.lineRate = stats.lines; stats.lines = 0; }
    }
    render();
    return window.__demo.info();
  },
  info: () => ({
    t: +state.t.toFixed(2),
    paused: state.paused,
    route: ROUTE.name, routeIndex: state.routeIndex,
    base: {
      status: state.base.status, v: +state.base.v.toFixed(2), s: +state.base.sAbs.toFixed(2),
      mode: state.base.mode, route: state.base.route.name, stale: state.base.stale
    },
    ai: {
      status: state.ai.status, v: +state.ai.v.toFixed(2), s: +state.ai.sAbs.toFixed(2),
      mode: state.ai.mode, route: state.ai.route.name, rejoin: state.ai.rejoin,
      planLen: state.ai.plan ? state.ai.plan.length : 0
    },
    obstacles: obstacles.length,
    raysPerSec: stats.rayRate, linesPerSec: stats.lineRate,
    lastPlan: stats.lastPlan && { nodes: stats.lastPlan.nodes, ms: +stats.lastPlan.ms.toFixed(2) },
    finite: Number.isFinite(state.ai.x) && Number.isFinite(state.base.x)
  })
};
