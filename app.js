/* ============================================================
   Ядро демо: маршрут, препятствия, планировщик, роботы
   ============================================================ */
'use strict';

const ARENA = { w: 12, h: 8 };
const ROBOT_R = 0.28;
const DT = 1 / 240;
const TAU = Math.PI * 2;

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const wrapS = s => ((s % ROUTE.len) + ROUTE.len) % ROUTE.len;

function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1) : 0;
  const cx = x1 + dx * t, cy = y1 + dy * t;
  return Math.hypot(px - cx, py - cy);
}

/* ---------- маршруты: замкнутые сплайны Catmull-Rom ---------- */
const ROUTE_DEFS = [
  {
    name: 'A',
    note: 'кольцо по периметру',
    wpts: [
      [1.7, 1.6], [4.4, 1.3], [8.0, 1.5], [10.6, 2.5],
      [10.5, 5.2], [8.8, 6.6], [5.4, 6.6], [2.7, 6.4],
      [1.35, 5.1], [1.35, 3.2]
    ]
  },
  {
    name: 'B',
    note: 'объезд через центр',
    wpts: [
      [1.7, 1.6], [4.6, 3.0], [7.8, 3.2], [10.6, 2.6],
      [10.4, 5.3], [8.8, 6.6], [5.4, 6.6], [2.7, 6.4],
      [1.3, 5.1], [1.3, 3.2]
    ]
  },
  {
    name: 'C',
    note: 'срез через середину',
    wpts: [
      [1.7, 1.6], [4.4, 1.3], [8.0, 1.5], [10.6, 2.5],
      [10.5, 4.3], [8.6, 5.0], [5.6, 4.6], [3.1, 4.9],
      [1.35, 4.2], [1.35, 2.8]
    ]
  }
];

function buildRoute(pts) {
  const samples = [], n = pts.length, sub = 16;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      samples.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
      ]);
    }
  }
  const cum = [0];
  for (let i = 1; i <= samples.length; i++) {
    const a = samples[i - 1], b = samples[i % samples.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { pts: samples, cum, len: cum[cum.length - 1] };
}

const ROUTES = ROUTE_DEFS.map(def => {
  const route = buildRoute(def.wpts);
  route.name = def.name;
  route.note = def.note;
  return route;
});

let ROUTE = ROUTES[0];

function routePoint(s, route = ROUTE) {
  const L = route.len;
  s = ((s % L) + L) % L;
  let lo = 0, hi = route.cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (route.cum[mid] <= s) lo = mid; else hi = mid;
  }
  const a = route.pts[lo], b = route.pts[(lo + 1) % route.pts.length];
  const seg = Math.max(1e-9, route.cum[lo + 1] - route.cum[lo]);
  const t = (s - route.cum[lo]) / seg;
  const tx = b[0] - a[0], ty = b[1] - a[1];
  return { x: a[0] + tx * t, y: a[1] + ty * t, ang: Math.atan2(ty, tx) };
}

function nearestS(x, y, sPrev, back, fwd, route = ROUTE) {
  const L = route.len;
  let bd = Infinity, best = sPrev == null ? 0 : sPrev;
  if (sPrev == null) {
    for (let s = 0; s < L; s += 0.15) {
      const p = routePoint(s, route), d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  back = back == null ? 1.8 : back;
  fwd = fwd == null ? 3.5 : fwd;
  for (let off = -back; off <= fwd; off += 0.07) {
    const p = routePoint(sPrev + off, route), d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bd) { bd = d; best = ((sPrev + off) % L + L) % L; }
  }
  return best;
}

function routeSpeedTarget(s, route = ROUTE) {
  const a = routePoint(s + 0.5, route), b = routePoint(s + 1.5, route), c = routePoint(s + 2.5, route);
  const k = Math.abs(angDiff(Math.atan2(c.y - b.y, c.x - b.x), Math.atan2(b.y - a.y, b.x - a.x))) / 2;
  return clamp(2.35 / (1 + 4.2 * k), 1.0, 2.35);
}

/* ---------- препятствия ---------- */
const obstacles = [];

function surfaceDist(x, y) {
  let m = Infinity;
  for (const o of obstacles) {
    const d = o.type === 'circle'
      ? Math.hypot(x - o.x, y - o.y) - o.r
      : segDist(x, y, o.x1, o.y1, o.x2, o.y2) - o.r;
    if (d < m) m = d;
  }
  return m;
}

function rayCircle(ox, oy, dx, dy, cx, cy, r) {
  const gx = ox - cx, gy = oy - cy;
  const b = gx * dx + gy * dy;
  const c = gx * gx + gy * gy - r * r;
  if (c < 0) return 0;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

function raycast(ox, oy, ang, range) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let best = range, ob = null;
  for (const o of obstacles) {
    if (o.type === 'circle') {
      const t = rayCircle(ox, oy, dx, dy, o.x, o.y, o.r);
      if (t != null && t < best) { best = t; ob = o; }
    } else {
      const len = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
      const n = Math.max(2, Math.ceil(len / Math.max(0.08, o.r * 0.9)));
      for (let k = 0; k <= n; k++) {
        const cx = o.x1 + (o.x2 - o.x1) * k / n;
        const cy = o.y1 + (o.y2 - o.y1) * k / n;
        const t = rayCircle(ox, oy, dx, dy, cx, cy, o.r);
        if (t != null && t < best) { best = t; ob = o; }
      }
    }
  }
  return { d: best, ob };
}

/* блокирует ли препятствие маршрут впереди; возвращает дистанцию или null */
function routeBlocked(s, len, route = ROUTE) {
  for (let d = 0.35; d <= len; d += 0.16) {
    const p = routePoint(s + d, route);
    if (surfaceDist(p.x, p.y) < ROBOT_R + 0.10) return d;
  }
  return null;
}

function pointClear(x, y, margin) {
  if (x < 0.34 || x > ARENA.w - 0.34 || y < 0.34 || y > ARENA.h - 0.34) return false;
  return surfaceDist(x, y) > ROBOT_R + margin;
}

/* ---------- A* по локальной сетке ---------- */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(n, p) {
    this.a.push({ n, p });
    let i = this.a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (this.a[j].p <= this.a[i].p) break;
      const t = this.a[i]; this.a[i] = this.a[j]; this.a[j] = t; i = j;
    }
  }
  pop() {
    const top = this.a[0], last = this.a.pop();
    if (this.a.length) {
      this.a[0] = last;
      let i = 0;
      const n = this.a.length;
      for (;;) {
        let l = 2 * i + 1, r = l + 1, m = i;
        if (l < n && this.a[l].p < this.a[m].p) m = l;
        if (r < n && this.a[r].p < this.a[m].p) m = r;
        if (m === i) break;
        const t = this.a[i]; this.a[i] = this.a[m]; this.a[m] = t; i = m;
      }
    }
    return top;
  }
}

function astar(sx, sy, gx, gy) {
  const res = 0.34, margin = 0.42;
  const minX = Math.max(margin, Math.min(sx, gx) - 2.9);
  const maxX = Math.min(ARENA.w - margin, Math.max(sx, gx) + 2.9);
  const minY = Math.max(margin, Math.min(sy, gy) - 2.9);
  const maxY = Math.min(ARENA.h - margin, Math.max(sy, gy) + 2.9);
  const nx = Math.ceil((maxX - minX) / res) + 1;
  const ny = Math.ceil((maxY - minY) / res) + 1;
  if (nx < 3 || ny < 3) return null;
  const N = nx * ny;
  const g = new Float64Array(N).fill(Infinity);
  const parent = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const cellX = i => minX + (i % nx) * res;
  const cellY = i => minY + Math.floor(i / nx) * res;
  const blocked = i => surfaceDist(cellX(i), cellY(i)) < ROBOT_R + 0.20;

  const toCell = (x, y) => {
    const ix = clamp(Math.round((x - minX) / res), 0, nx - 1);
    const iy = clamp(Math.round((y - minY) / res), 0, ny - 1);
    return iy * nx + ix;
  };
  const nearestFree = (start, sx0, sy0) => {
    if (!blocked(start)) return start;
    const cx = Math.round((sx0 - minX) / res), cy = Math.round((sy0 - minY) / res);
    for (let r = 1; r <= 5; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const ix = cx + dx, iy = cy + dy;
        if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) continue;
        const i = iy * nx + ix;
        if (!blocked(i)) return i;
      }
    }
    return -1;
  };

  const s = nearestFree(toCell(sx, sy), sx, sy);
  const t = nearestFree(toCell(gx, gy), gx, gy);
  if (s < 0 || t < 0) return null;
  const gix = t % nx, giy = Math.floor(t / nx);
  const h = i => {
    const dx = Math.abs((i % nx) - gix), dy = Math.abs(Math.floor(i / nx) - giy);
    return (Math.max(dx, dy) + 0.414 * Math.min(dx, dy)) * res;
  };

  const open = new Heap();
  g[s] = 0;
  open.push(s, h(s));
  let expanded = 0;
  while (open.size) {
    const cur = open.pop().n;
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === t) break;
    if (++expanded > 12000) break;
    const cx = cur % nx, cy = Math.floor(cur / nx);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x2 = cx + dx, y2 = cy + dy;
      if (x2 < 0 || y2 < 0 || x2 >= nx || y2 >= ny) continue;
      const ni = y2 * nx + x2;
      if (closed[ni] || blocked(ni)) continue;
      if (dx && dy) {
        const o1 = cy * nx + x2, o2 = y2 * nx + cx;
        if (blocked(o1) || blocked(o2)) continue;
      }
      const ng = g[cur] + (dx && dy ? 1.414 : 1) * res;
      if (ng < g[ni]) {
        g[ni] = ng;
        parent[ni] = cur;
        open.push(ni, ng + h(ni));
      }
    }
  }
  if (parent[t] === -1 && s !== t) return null;

  const cells = [];
  let cur = t;
  while (cur !== -1) { cells.push(cur); cur = parent[cur]; }
  cells.reverse();
  const path = cells.map(i => [cellX(i), cellY(i)]);
  path[0] = [sx, sy];
  path[path.length - 1] = [gx, gy];
  return { path, nodes: expanded };
}

function clearLine(ax, ay, bx, by) {
  const d = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(2, Math.ceil(d / 0.12));
  for (let k = 1; k < steps; k++) {
    const x = ax + (bx - ax) * k / steps, y = ay + (by - ay) * k / steps;
    if (surfaceDist(x, y) < ROBOT_R + 0.18) return false;
  }
  return true;
}

function resamplePath(points, step) {
  if (points.length < 2) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) {
      out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
  }
  return out;
}

function smoothPath(points) {
  if (points.length < 3) return points;
  const out = [points[0]];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    for (; j > i + 1; j--) {
      if (clearLine(points[i][0], points[i][1], points[j][0], points[j][1])) break;
    }
    out.push(points[j]);
    i = j;
  }
  return out;
}

function planPath(x, y, sMod, route = ROUTE) {
  const t0 = performance.now();
  for (const ahead of [6, 8, 10, 12]) {
    const goal = routePoint(sMod + ahead, route);
    if (!pointClear(goal.x, goal.y, 0.16)) continue;
    const raw = astar(x, y, goal.x, goal.y);
    if (!raw) continue;
    const path = resamplePath(smoothPath(raw.path), 0.3);
    if (path.length < 3) continue;
    let len = 0;
    for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    return { path, nodes: raw.nodes, ms: performance.now() - t0, ahead, len };
  }
  return null;
}

/* ---------- робот ---------- */
class Rover {
  constructor(ai) {
    this.ai = ai;
    this.route = ROUTE;
    this.routeName = ROUTE.name;
    this.stale = false;
    this.rejoin = false;
    this.planKind = null;
    this.frozenPct = 0;
    const p = routePoint(0.6, this.route);
    this.x = p.x; this.y = p.y; this.h = p.ang;
    this.v = 0; this.omega = 0;
    this.sMod = 0.6; this.sAbs = 0.6;
    this.mode = 'route';
    this.status = 'по маршруту';
    this.plan = null; this.planIdx = 1;
    this.scanData = null;
    this.scanTimer = 0; this.planTimer = 0; this.stopTimer = 0;
    this.trail = []; this.trailT = 0;
    this.blockedLogged = false;
    this.justReturned = 0;
    this.recoverT = 0;
    this.recoverTotal = 0;
    this.lastContactLog = -9;
    this.blockS = 0;
  }

  update(dt) {
    const route = this.route;
    const L = route.len;

    /* ИИ: восприятие и планирование */
    if (this.ai) {
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) { this.scanTimer = 0.05; this.doScan(); }

      this.planTimer -= dt;
      if (this.planTimer <= 0) {
        this.planTimer = 0.12;
        if (this.mode === 'route') {
          if (this.rejoin) {
            const rp = routePoint(this.sMod, route);
            if (Math.hypot(this.x - rp.x, this.y - rp.y) < 0.6) {
              this.rejoin = false;
              this.justReturned = 1.2;
              logEvent('[ии] на новой схеме · продолжил движение', 'plan');
            }
          } else if (routeBlocked(this.sMod, 4.3, route)) this.startPlan();
        } else if (this.mode === 'plan') {
          if (this.rejoin) {
            const rp = routePoint(this.sMod, route);
            if (Math.hypot(this.x - rp.x, this.y - rp.y) < 0.62) this.returnToRoute();
            else if (!this.planClear()) this.startJoin();
          } else {
            const passed = ((this.sMod - this.blockS + L * 1.5) % L) - L * 0.5;
            if (passed > 1.2 && !routeBlocked(this.sMod, 2.2, route)) this.returnToRoute();
            else if (!this.planClear()) this.startPlan();
          }
        } else if (this.mode === 'stop') {
          this.stopTimer -= 0.12;
          if (this.stopTimer <= 0) {
            this.stopTimer = 0.6;
            if (!routeBlocked(this.sMod, 4.3, route)) {
              this.mode = 'route'; this.plan = null; this.status = 'по маршруту';
              logEvent('[ии] путь свободен · возврат на маршрут', 'plan');
            } else this.startPlan();
          }
        }
      }
      if (this.mode === 'recover') {
        this.recoverT -= dt;
        if (this.recoverT <= 0) {
          if (surfaceDist(this.x, this.y) < ROBOT_R + 0.08 && this.recoverTotal < 2.2) {
            this.recoverT = 0.4;
            this.recoverTotal += 0.4;
          } else {
            this.recoverTotal = 0;
            this.startPlan();
          }
        }
      }
    }

    /* цель движения */
    let tx = null, ty = null, targetSpeed = 0, useLd = 0.85, alpha = 0;
    if (this.mode === 'plan' && this.plan) {
      const last = this.plan[this.plan.length - 1];
      if (Math.hypot(last[0] - this.x, last[1] - this.y) < 0.4) {
        if (this.rejoin) this.returnToRoute();
        else if (!routeBlocked(this.sMod, 3.2, route)) this.returnToRoute();
        else this.startPlan();
      }
      if (this.mode === 'plan' && this.plan) {
        const tgt = this.planTarget();
        if (tgt) { tx = tgt[0]; ty = tgt[1]; }
        targetSpeed = 1.55;
        this.status = this.rejoin
          ? 'перестроение'
          : (this.justReturned > 0 ? 'возврат на маршрут' : 'объезд препятствия');
      }
    } else if (this.mode === 'recover') {
      targetSpeed = -0.6;
      this.status = 'объезд · сдаю назад';
    } else if (this.mode === 'stop') {
      targetSpeed = 0;
      this.status = 'путь закрыт · стоп';
    } else {
      const lad = clamp(0.75 + 0.55 * this.v, 0.95, 1.9);
      const p = routePoint(this.sMod + lad, route);
      tx = p.x; ty = p.y;
      targetSpeed = routeSpeedTarget(this.sMod, route);
      if (this.rejoin) this.status = 'перестроение';
      else if (this.stale) this.status = 'старая схема';
      else this.status = 'по маршруту';
      this.justReturned = Math.max(0, this.justReturned - dt);
    }

    let omega = 0;
    if (this.mode === 'recover') {
      omega = -1.15;
    } else if (this.mode !== 'stop' && tx != null) {
      alpha = angDiff(Math.atan2(ty - this.y, tx - this.x), this.h);
      omega = clamp(2 * Math.max(this.v, 0.4) * Math.sin(alpha) / useLd, -2.4, 2.4);
      if (this.mode === 'plan') targetSpeed = clamp(1.7 - 1.0 * Math.abs(alpha), 0.7, 1.7);
    }

    const accel = targetSpeed > this.v ? 2.6 : 4.8;
    this.v += clamp(targetSpeed - this.v, -accel * dt, accel * dt);
    this.omega = omega;
    this.h += omega * dt;
    if (this.h > Math.PI) this.h -= TAU;
    if (this.h < -Math.PI) this.h += TAU;

    const px = this.x, py = this.y;
    const nx = this.x + Math.cos(this.h) * this.v * dt;
    const ny = this.y + Math.sin(this.h) * this.v * dt;
    let moved = 0;
    if (nx < 0.22 || nx > ARENA.w - 0.22 || ny < 0.22 || ny > ARENA.h - 0.22) {
      this.v = 0;
    } else if (surfaceDist(nx, ny) < ROBOT_R + 0.012) {
      this.v = 0;
      if (this.ai) {
        if (this.mode !== 'recover') {
          this.mode = 'recover'; this.recoverT = 0.55; this.recoverTotal = 0.55;
          this.status = 'объезд · сдаю назад';
          if (state.t - this.lastContactLog > 2) {
            this.lastContactLog = state.t;
            logEvent('[ии] контакт с препятствием · манёвр отхода', 'err');
          }
        }
      } else {
        this.status = 'аварийный стоп';
        if (!this.blockedLogged) {
          this.blockedLogged = true;
          logEvent('[классика] аварийный стоп: препятствие', 'base');
        }
      }
    } else {
      this.x = nx; this.y = ny;
      moved = Math.hypot(nx - px, ny - py);
      if (!this.ai && this.blockedLogged) this.blockedLogged = false;
    }

    /* прогресс привязан к реально пройденному пути */
    const sNear = nearestS(this.x, this.y, this.sMod, 1.8, this.ai ? 5.5 : 3.5, route);
    const diff = ((sNear - this.sMod + L * 1.5) % L) - L * 0.5;
    const cap = moved * 1.4;
    if (diff > 0 && cap > 0) {
      const adv = Math.min(diff, cap);
      this.sAbs += adv;
      this.sMod = (this.sMod + adv) % L;
    }

    this.trailT -= dt;
    if (this.trailT <= 0) {
      this.trailT = 0.05;
      this.trail.push([this.x, this.y]);
      if (this.trail.length > 46) this.trail.shift();
    }
  }

  doScan() {
    const range = 4.4, beams = 21, spread = 1.5;
    const arr = [];
    let targets = 0;
    const seen = new Set();
    for (let i = 0; i < beams; i++) {
      const a = this.h - spread / 2 + spread * i / (beams - 1);
      const hit = raycast(this.x, this.y, a, range);
      arr.push({ a, d: hit.d, hit: !!hit.ob });
      if (hit.ob && !seen.has(hit.ob)) { seen.add(hit.ob); targets++; }
    }
    this.scanData = { t: state.t, beams: arr, range, spread };
    stats.rays += beams;
    stats.targets = targets;
  }

  returnToRoute() {
    const wasJoin = this.planKind === 'join';
    this.mode = 'route'; this.plan = null;
    this.rejoin = false; this.planKind = null;
    this.status = this.stale ? 'старая схема' : 'по маршруту';
    this.justReturned = 1.0;
    logEvent(wasJoin
      ? '[ии] принял новую схему · продолжил маршрут'
      : '[ии] обход завершён · вернулся на маршрут', 'plan');
  }

  startPlan() {
    const b = routeBlocked(this.sMod, 4.3, this.route);
    this.blockS = this.sMod + (b == null ? 3 : b);
    const res = planPath(this.x, this.y, this.sMod, this.route);
    if (res) {
      this.plan = res.path;
      this.planIdx = 1;
      this.mode = 'plan';
      this.planKind = 'avoid';
      this.status = 'объезд препятствия';
      stats.lastPlan = { nodes: res.nodes, ms: res.ms, len: res.len, ahead: res.ahead };
      logPlan(res);
    } else {
      this.mode = 'stop';
      this.status = 'путь закрыт · стоп';
      this.stopTimer = 0.6;
      logEvent('[ии] путь не найден · безопасная остановка', 'err');
    }
  }

  adoptRoute(route, name) {
    if (!this.ai || route === this.route) return;
    this.route = route;
    this.routeName = name;
    this.stale = false;
    this.mode = 'route';
    this.plan = null;
    this.justReturned = 0;
    this.sMod = nearestS(this.x, this.y, null, null, null, route);
    this.rejoin = true;
    this.planKind = 'join';
    this.status = 'перестроение';
    const rp = routePoint(this.sMod, route);
    const joinDist = Math.hypot(rp.x - this.x, rp.y - this.y);
    logEvent(`[ии] новая схема ${name} распознана · до неё ${joinDist.toFixed(1)} м`, 'map');
    this.startJoin();
  }

  startJoin() {
    const res = planPath(this.x, this.y, this.sMod, this.route);
    if (res) {
      this.plan = res.path;
      this.planIdx = 1;
      this.mode = 'plan';
      this.rejoin = true;
      this.planKind = 'join';
      this.status = 'перестроение';
      stats.lastPlan = { nodes: res.nodes, ms: res.ms, len: res.len, ahead: res.ahead };
      logPlan(res, 'join');
    } else {
      this.plan = null;
      this.mode = 'route';
      this.status = 'перестроение';
      this.rejoin = true;
      this.planKind = 'join';
      logEvent('[ии] новая схема · двигаюсь к ближайшей точке', 'plan');
    }
  }

  planClear() {
    if (!this.plan) return false;
    for (let i = Math.max(1, this.planIdx); i < this.plan.length; i++) {
      const a = this.plan[i - 1], b = this.plan[i];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(d / 0.15));
      for (let k = 0; k <= steps; k++) {
        const x = a[0] + (b[0] - a[0]) * k / steps;
        const y = a[1] + (b[1] - a[1]) * k / steps;
        if (surfaceDist(x, y) < ROBOT_R + 0.05) return false;
      }
    }
    return true;
  }

  planTarget() {
    const p = this.plan;
    if (!p || p.length < 2) return null;
    let bi = 1, bd = Infinity;
    for (let i = 1; i < p.length; i++) {
      const d = (p[i][0] - this.x) ** 2 + (p[i][1] - this.y) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    this.planIdx = bi;
    let acc = 0, i = bi;
    while (i < p.length - 1 && acc < 0.7) {
      acc += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
      i++;
    }
    return p[i];
  }
}

/* ---------- состояние и сценарии ---------- */
const state = {
  t: 0, paused: false, base: null, ai: null,
  routeIndex: 0, routeName: ROUTE.name, routeChangeAt: -9
};
const stats = { rays: 0, lines: 0, rayRate: 0, lineRate: 0, lastPlan: null, targets: 0 };

let logTimer = 0, rateTimer = 0;

function leadingS() {
  /* схема у роботов может отличаться — препятствия ставим по актуальной дороге */
  if (state.ai) return state.ai.sMod;
  return state.base ? state.base.sMod : 0;
}

function clampPoint(x, y) {
  return [clamp(x, 0.34, ARENA.w - 0.34), clamp(y, 0.34, ARENA.h - 0.34)];
}

function spawnWall() {
  const s0 = wrapS(leadingS() + 4.3);
  const p = routePoint(s0);
  const nx = -Math.sin(p.ang), ny = Math.cos(p.ang);
  const half = 1.45;
  const a = clampPoint(p.x - nx * half, p.y - ny * half);
  const b = clampPoint(p.x + nx * half, p.y + ny * half);
  obstacles.push({ type: 'capsule', x1: a[0], y1: a[1], x2: b[0], y2: b[1], r: 0.16 });
  logEvent('[событие] обвал: стена перекрыла маршрут', 'event');
  toast('Маршрут перекрыт');
}

function spawnRocks() {
  const s0 = leadingS() + 4.6;
  for (let i = 0; i < 5; i++) {
    const p = routePoint(s0 + (Math.random() * 1.8 - 0.9));
    const nx = -Math.sin(p.ang), ny = Math.cos(p.ang);
    const lat = Math.random() * 1.6 - 0.8;
    const c = clampPoint(p.x + nx * lat, p.y + ny * lat);
    obstacles.push({ type: 'circle', x: c[0], y: c[1], r: 0.26 + Math.random() * 0.16 });
  }
  logEvent('[событие] камнепад: россыпь камней на маршруте', 'event');
  toast('Камнепад — ИИ ищет проход');
}

function clearMap() {
  if (!obstacles.length) { toast('Карта уже чистая'); return; }
  obstacles.length = 0;
  logEvent('[событие] карта очищена · препятствий нет', 'event');
  toast('Карта очищена');
}

function changeRoute() {
  setRoute((state.routeIndex + 1) % ROUTES.length);
}

function setRoute(idx) {
  const next = ROUTES[idx];
  if (!next || next === ROUTE) return;
  const prev = ROUTE;
  ROUTE = next;
  state.routeIndex = idx;
  state.routeName = next.name;
  state.routeChangeAt = state.t;

  if (state.base) {
    const wasStale = state.base.stale;
    state.base.stale = state.base.route !== next;
    if (state.base.stale) {
      const bl = state.base.route.len;
      state.base.frozenPct = ((state.base.sAbs % bl) + bl) % bl / bl * 100;
      state.base.status = 'старая схема';
    } else if (wasStale) {
      state.base.status = state.base.blockedLogged ? 'аварийный стоп' : 'по маршруту';
    }
  }
  if (state.ai) state.ai.adoptRoute(next, next.name);

  logEvent(`[событие] маршрут изменён: схема ${prev.name} → ${next.name}`, 'event');
  if (state.base && state.base.stale) {
    logEvent('[классика] маршрут в памяти не обновлён · едет по старой схеме', 'base');
    toast(`Схема ${next.name}: ИИ перестраивается`);
  } else {
    logEvent(`[классика] схема ${next.name} есть в памяти · продолжает движение`, 'base');
    toast(`Схема ${next.name}: обе обновились`);
  }
}

function resetAll() {
  obstacles.length = 0;
  ROUTE = ROUTES[0];
  state.t = 0;
  state.paused = false;
  state.routeIndex = 0;
  state.routeName = ROUTE.name;
  state.routeChangeAt = -9;
  state.base = new Rover(false);
  state.ai = new Rover(true);
  stats.rays = 0; stats.lines = 0; stats.rayRate = 0; stats.lineRate = 0;
  stats.lastPlan = null; stats.targets = 0;
  logTimer = 0; rateTimer = 0;
  if (typeof clearLog === 'function') clearLog();
  logEvent('[система] сцена сброшена · два робота на маршруте', 'sys');
  logEvent(`[система] схема ${ROUTE.name} · ${ROUTE.len.toFixed(1)} м · ${ROUTE.pts.length} точек · шаг 1/240 с`, 'sys');
}

function simulate(dt) {
  state.t += dt;
  state.base.update(dt);
  state.ai.update(dt);
}
