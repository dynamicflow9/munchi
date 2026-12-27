/**
 * Core 단위 테스트 + 스테이지 자동 플레이.
 * 실행: node --test tests/core.test.js
 * 환경변수 CORE_FROM_HTML=경로 를 주면 게시용 index.html 안의 코드를 꺼내 같은 테스트를 돌린다.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

function loadCore() {
  const html = process.env.CORE_FROM_HTML;
  if (!html) return require('../src/core/core.js');
  const src = fs.readFileSync(html, 'utf8');
  const m = src.match(/<script id="core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('index.html에 <script id="core">가 없음');
  const mod = { exports: {} };
  new Function('module', m[1])(mod);
  return mod.exports;
}
const Core = loadCore();
const T = Core.T;
const cx = (tile) => tile * T + T / 2;                 // 타일 가운데 x
const mid = (c) => c.x + c.w / 2;
const feet = (c) => c.y + c.h;
const near = (a, b, eps = 1) => Math.abs(a - b) <= eps;
const SEED = 7;

/** 막히면 점프하며 목표 x까지 걷는 공통 동작. step(keys)는 한 프레임 진행. */
function walk(c, targetX, step, max) {
  const dir = targetX > mid(c) ? 'r' : 'l';
  const done = () => (dir === 'r' ? mid(c) >= targetX : mid(c) <= targetX);
  let last = NaN, stuck = 0, jump = 0;
  for (let i = 0; i < max && !done(); i++) {
    if (c.g && Math.abs(c.x - last) < 0.01) stuck++; else stuck = 0;
    last = c.x;
    if (stuck > 2 && jump <= -4) jump = 40;
    step({ [dir]: true, j: jump > 0 });
    jump--;
  }
  return done();
}

/** 한 기기에서 두 캐릭터를 모두 계산하는 시뮬레이터(혼자 연습 모드와 같음: 조작 중인 캐릭터의 입력만 넣는다). */
function solo(lv, seed = SEED) {
  const st = Core.newState(lv, seed);
  const ctl = { h: 'local', l: 'local' };
  const s = {
    st, chars: st.chars, settle: 2,
    view: () => st,                                   // 역할별로 '자기 기기'의 상태
    step(inputs = {}) { return Core.step(st, inputs, ctl); },
    wait(n) { for (let i = 0; i < n; i++) s.step(); },
    hold(role, keys, until, max = 900) {
      for (let i = 0; i < max; i++) {
        s.step({ [role]: keys });
        if (until(st.chars[role], st)) return i + 1;
      }
      const c = st.chars[role];
      throw new Error(`시간 초과: ${role} ${JSON.stringify(keys)} x=${c.x.toFixed(1)} y=${c.y.toFixed(1)}`);
    },
    go(role, targetX, max = 1500) {
      const ok = walk(st.chars[role], targetX, (keys) => s.step({ [role]: keys }), max);
      s.wait(8);
      return ok;
    },
  };
  return s;
}

/**
 * 두 기기 시뮬레이터: A는 뭉치와 뭉치 것만, B는 나래와 나래 것만 계산하고 delay 프레임 늦게 주고받는다.
 * 스크립트는 solo와 같은 것을 그대로 쓴다.
 */
function duo(lv, delay, seed = SEED) {
  const A = Core.newState(lv, seed), B = Core.newState(lv, seed);
  const own = { h: A, l: B };
  const ctl = { h: { h: 'local', l: 'remote' }, l: { h: 'remote', l: 'local' } };
  const queue = [];
  let frame = 0;
  const s = {
    A, B, chars: { h: A.chars.h, l: B.chars.l }, settle: 30 + delay * 2,
    view: (role) => own[role],
    step(inputs = {}) {
      frame++;
      while (queue.length && queue[0].at <= frame) {
        const m = queue.shift();
        Core.setRemote(own[Core.other(m.role)], m.role, m.snap);
      }
      Core.step(A, { h: inputs.h || {} }, ctl.h);
      Core.step(B, { l: inputs.l || {} }, ctl.l);
      if (frame % 2 === 0) {
        for (const r of Core.ROLES) {
          const snap = { ...Core.snapshot(own[r].chars[r]), ...Core.worldSnapshot(own[r], r) };
          queue.push({ at: frame + delay, role: r, snap });
        }
      }
    },
    wait(n) { for (let i = 0; i < n; i++) s.step(); },
    hold(role, keys, until, max = 900) {
      for (let i = 0; i < max; i++) {
        s.step({ [role]: keys });
        if (until(own[role].chars[role], own[role])) return i + 1;
      }
      const c = own[role].chars[role];
      throw new Error(`시간 초과(2기기): ${role} ${JSON.stringify(keys)} x=${c.x.toFixed(1)} y=${c.y.toFixed(1)}`);
    },
    go(role, targetX, max = 1500) {
      const ok = walk(own[role].chars[role], targetX, (keys) => s.step({ [role]: keys }), max);
      s.wait(8 + delay * 2);
      return ok;
    },
  };
  return s;
}

// ───────────── 자동 플레이용 동작 ─────────────

/**
 * 뛰어서 높이 feetY인 곳의 targetX 근처에 내려선다. wait=true면 충분히 떠오른 뒤에 방향을 잡는다(바로 옆 디딤돌용).
 */
function hopTo(s, role, targetX, feetY, wait = false) {
  const c = s.chars[role];
  s.step({ [role]: { j: true } });
  for (let i = 0; i < 500; i++) {
    const keys = { j: true }, d = targetX - mid(c);
    if (!wait || feet(c) <= feetY) { if (d > 3) keys.r = true; else if (d < -3) keys.l = true; }
    s.step({ [role]: keys });
    if (c.g) break;
  }
  s.wait(4);
  assert.ok(near(feet(c), feetY), `${role} 착지 높이 ${feet(c).toFixed(1)} ≠ ${feetY} (x=${mid(c).toFixed(0)})`);
}
/** 제자리에서 뛰어 머리 위 스위치 블록을 친다. */
function bump(s, role, swIndex) {
  const before = s.view(role).sw[swIndex];
  for (let i = 0; i < 16; i++) s.step({ [role]: { j: true } });
  s.hold(role, {}, (c) => c.g, 300);
  s.wait(s.settle);
  assert.equal(s.view(role).sw[swIndex], !before, `스위치 ${swIndex + 1}이 안 바뀜 (${role} x=${mid(s.chars[role]).toFixed(0)})`);
}
/** 뭉치 머리 위의 나래가 높이 뛰어, 혼자서는 안 닿는 스위치 블록을 친다. */
function headBump(s, swIndex) {
  const before = s.view('l').sw[swIndex];
  s.step();
  for (let i = 0; i < 24; i++) s.step({ l: { j: true } });
  s.hold('l', {}, (c) => c.g, 300);
  s.wait(s.settle);
  assert.equal(s.view('l').sw[swIndex], !before, `높은 스위치 ${swIndex + 1}이 안 바뀜`);
}
/** 나래가 뭉치 옆에서 살짝 뛰어 머리 위에 올라탄다. */
function mount(s) {
  const h = s.chars.h, l = s.chars.l;
  s.go('l', mid(h) - 34);
  for (let i = 0; i < 240; i++) {
    const d = mid(h) - mid(l), keys = { j: i < 5 };
    if (d > 3) keys.r = true; else if (d < -3) keys.l = true;
    s.step({ l: keys });
    if (i > 5 && l.on === 'head') return;
  }
  throw new Error('머리에 못 올라탐');
}
/** 시험용: 캐릭터를 원하는 칸에 세워 둔다(한 기기 시뮬레이터 전용). */
function place(s, role, tile, feetRow) {
  const c = s.st.chars[role];
  c.x = tile * T + (T - c.w) / 2; c.y = feetRow * T - c.h; c.vx = c.vy = 0;
  s.wait(3);
}

function addLevel(def) {
  Core.LEVELS.push(Core.parseLevel(def, Core.LEVELS.length));
  return Core.LEVELS.length - 1;
}
const REAL_LEVELS = Core.LEVELS.length;

/** 높이 n칸짜리 계단 하나가 있는 시험용 지도. */
function stepLevel(n) {
  const rows = [];
  for (let y = 0; y < 10; y++) rows.push('.'.repeat(8) + (y >= 10 - n ? '####' : '....') + '....');
  rows[9] = 'H.L.....' + (n >= 1 ? '####' : '....') + '..EE';
  rows.push('#'.repeat(16));
  return addLevel({ name: 't', map: rows });
}
/** 폭 n칸짜리 구덩이가 있는 시험용 지도. */
function gapLevel(n) {
  const rows = [];
  for (let y = 0; y < 9; y++) rows.push('.'.repeat(12 + n));
  rows.push('H.L...' + '.'.repeat(n) + '....EE');
  rows.push('######' + '.'.repeat(n) + '######');
  return addLevel({ name: 't', map: rows });
}

// ───────────── 스테이지 데이터 ─────────────

test('스테이지 5개가 문제없이 읽힌다', () => {
  assert.equal(REAL_LEVELS, 5);
  for (const lv of Core.LEVELS.slice(0, 5)) assert.ok(lv.spawn.h && lv.spawn.l && lv.exit.w > 0);
});

test('잘못된 지도는 거부한다', () => {
  assert.throws(() => Core.parseLevel({ name: 'x', map: ['H.L.E', '####'] }, 9), /길이/);
  assert.throws(() => Core.parseLevel({ name: 'x', map: ['HLaE', '####'] }, 9), /발판/);
  assert.throws(() => Core.parseLevel({ name: 'x', map: ['HLaE', '####'], plates: { a: 'any' } }, 9), /연결되지/);
  assert.throws(() => Core.parseLevel({ name: 'x', map: ['HLaAE', '#####'], plates: { a: 'any' }, links: { A: { kind: 'gate' } } }, 9), /연결된 발판이 없음/);
  assert.throws(() => Core.parseLevel({ name: 'x', map: ['HL1E', '####'] }, 9), /스위치/);
});

// ───────────── 가장 단순한 입력 ─────────────

test('입력이 없으면 제자리에 서 있다', () => {
  const s = solo(0), x0 = s.st.chars.h.x, y0 = s.st.chars.h.y;
  s.wait(120);
  assert.equal(s.st.chars.h.x, x0);
  assert.equal(s.st.chars.h.y, y0);
  assert.equal(s.st.chars.h.g, true);
});

test('오른쪽을 누르면 오른쪽으로 간다', () => {
  const s = solo(0), x0 = s.st.chars.l.x;
  for (let i = 0; i < 30; i++) s.step({ l: { r: true } });
  assert.ok(s.st.chars.l.x > x0 + 40);
});

// ───────────── 캐릭터 능력 차이 ─────────────

function climbs(role, n) {
  const s = solo(stepLevel(n));
  s.go(role, cx(9), 400);
  const c = s.st.chars[role];
  return c.g && feet(c) <= (10 - n) * T + 0.01 && mid(c) > 8 * T;
}

test('뭉치는 2칸까지, 나래는 3칸까지 혼자 오른다', () => {
  assert.equal(climbs('h', 2), true);
  assert.equal(climbs('h', 3), false);
  assert.equal(climbs('l', 3), true);
  assert.equal(climbs('l', 4), false);
});

function headClimb(n) {
  const s = solo(stepLevel(n));
  s.go('h', cx(7));
  mount(s);
  s.step();
  s.step({ l: { j: true } });
  s.hold('l', { r: true, j: true }, (c) => c.g, 400);
  const c = s.st.chars.l;
  return c.on === 'ground' && feet(c) <= (10 - n) * T + 0.01;
}

test('나래는 뭉치 머리를 밟으면 4칸을 오르고, 6칸은 못 오른다', () => {
  assert.equal(headClimb(4), true);
  assert.equal(headClimb(6), false);
});

test('나래를 업은 뭉치는 점프하지 못한다', () => {
  const s = solo(0);
  s.st.chars.l.x = s.st.chars.h.x + 4;
  s.st.chars.l.y = s.st.chars.h.y - s.st.chars.l.h - 12;
  s.hold('l', {}, (c) => c.on === 'head', 60);
  const y0 = s.st.chars.h.y;
  let heavy = false;
  for (let i = 0; i < 20; i++) heavy = s.step({ h: { j: i === 0 } }).includes('heavy:h') || heavy;
  assert.equal(s.st.chars.h.y, y0);
  assert.equal(heavy, true);
});

function crosses(role, n, glideHeld) {
  const s = solo(gapLevel(n));
  const c = s.st.chars[role];
  s.hold(role, { r: true }, () => mid(c) >= 6 * T - 4, 300);
  s.step({ [role]: { r: true, j: true } });
  let fell = false;
  for (let i = 0; i < 600; i++) {
    const ev = s.step({ [role]: { r: true, j: glideHeld || i < 12 } });
    if (ev.includes('fall:' + role)) { fell = true; break; }
    if (c.g) break;
  }
  return !fell && mid(c) > (6 + n) * T;
}

test('구덩이: 뭉치는 2칸만, 나래는 활공으로 7칸까지', () => {
  assert.equal(crosses('h', 2, false), true);
  assert.equal(crosses('h', 6, false), false);
  assert.equal(crosses('l', 7, true), true);
  assert.equal(crosses('l', 7, false), false);
});

test('떨어지면 마지막으로 서 있던 땅으로 돌아온다', () => {
  const s = solo(gapLevel(7));
  const c = s.st.chars.h;
  let fell = false;
  for (let i = 0; i < 900 && !fell; i++) fell = s.step({ h: { r: true } }).includes('fall:h');
  assert.equal(fell, true);
  assert.ok(mid(c) < 6 * T && mid(c) > 4 * T, `x=${c.x}`);
  assert.equal(c.g, true);
});

// ───────────── 발판·문·승강기(1스테이지와 공통 규칙) ─────────────

test('넓은 발판은 뭉치만 누를 수 있다', () => {
  const s = solo(0), c = Core.LEVELS[0].plates.findIndex((p) => p.id === 'c'), spot = Core.LEVELS[0].plates[c];
  s.st.chars.l.x = spot.x + 10; s.st.chars.l.y = spot.y + spot.h - s.st.chars.l.h;
  s.wait(3);
  assert.equal(s.st.plates[c], false);
  s.st.chars.h.x = spot.x + 10; s.st.chars.h.y = spot.y + spot.h - s.st.chars.h.h;
  s.wait(3);
  assert.equal(s.st.plates[c], true);
});

test('문은 발판을 밟는 동안만 열리고, 혼자서는 지나갈 수 없다', () => {
  const s = solo(0);
  assert.equal(s.go('l', cx(22), 700), false);
  assert.ok(mid(s.st.chars.l) < 18 * T);
});

test('닫히는 문 안에 있어도 끼지 않고 빠져나온다', () => {
  const s = solo(0);
  s.go('h', cx(14));
  s.go('l', cx(18));
  s.go('h', cx(12));
  assert.equal(s.st.links[0], false);
  assert.equal(s.go('l', cx(20), 200), true);
});

test('연결 규칙: 끄는 발판이 켜는 발판보다 우선하고, 기본값이 켜짐일 수 있다', () => {
  const lv = addLevel({
    name: 't', map: ['H.L.a.b.A.B.EE', '##############'],
    plates: { a: 'any', b: 'any' },
    links: { A: { kind: 'gate', on: 'a', off: 'b' }, B: { kind: 'gate', base: true, off: 'a' } },
  });
  const s = solo(lv);
  assert.deepEqual(s.st.links, [false, true]);
  place(s, 'h', 4, 1); assert.deepEqual(s.st.links, [true, false]);
  place(s, 'l', 6, 1); assert.deepEqual(s.st.links, [false, false]);
});

test('승강기는 탄 사람을 태우고 끝까지 올라간다', () => {
  const lv = addLevel({
    name: 't',
    map: ['..........', '..........', '..........', '..........', 'H.L.a...EE', '##########'],
    plates: { a: 'h' }, lifts: [{ tx: 6, w: 2, rest: 5, top: 1, on: 'a' }],
  });
  const s = solo(lv);
  s.go('l', 7 * T);
  s.go('h', cx(4));
  s.hold('h', {}, (c, st) => st.lifts[0].y === 1 * T, 400);
  s.wait(2);
  assert.equal(s.st.chars.l.on, 0);
  assert.equal(feet(s.st.chars.l), 1 * T);
});

// ───────────── 칠 때마다 뒤집히는 다리 ─────────────

test('뒤집기 규칙: 걸린 스위치 중 켜진 개수가 홀수면 기본값의 반대가 된다', () => {
  const lv = addLevel({
    name: 't', map: ['....1.2.......', '..............', 'H.L.....A.B.EE', '##############'],
    switches: { 1: 'h', 2: 'l' },
    links: { A: { kind: 'gate', xor: '12' }, B: { kind: 'gate', base: true, xor: '2' } },
  });
  const s = solo(lv);
  const set = (a, b) => { s.st.sw = [a, b]; s.step(); return s.st.links.join(); };
  assert.equal(set(false, false), 'false,true');
  assert.equal(set(true, false), 'true,true');
  assert.equal(set(true, true), 'false,false');
  assert.equal(set(false, true), 'true,false');
});

test('지붕 아래에서는 나래도 넓은 틈을 날아서 못 건넌다(5스테이지)', () => {
  const s = solo(4);
  s.hold('l', { r: true }, (c) => mid(c) >= 12 * T - 6, 600);
  s.step({ l: { r: true, j: true } });
  let fell = false;
  for (let i = 0; i < 900 && !fell; i++) fell = s.step({ l: { r: true, j: true } }).includes('fall:l');
  assert.equal(fell, true);
});

/**
 * 다리 퍼즐을 '어느 땅에 있나 + 스위치 상태'로 줄여서 전부 따져 본다.
 * regions: 땅 구역의 열 범위(왼쪽부터), bridges: 구역 사이 다리의 연결 이름(왼쪽부터), free: 다리 없이 건널 수 있는 캐릭터.
 * @returns {{min:number, dead:number, states:number}} 최소 타격 횟수, 목표에 못 가는 막다른 상태 수, 도달 가능한 상태 수
 */
function analyze(lvIndex, regions, bridges, free = []) {
  const L = Core.LEVELS[lvIndex], P = L.plates.length, n = L.switches.length, goal = regions.length - 1;
  const where = L.switches.map((sw) => regions.findIndex(([a, b]) => sw.tx >= a && sw.tx <= b));
  assert.ok(where.every((r) => r >= 0), '모든 스위치가 어느 구역 안에 있어야 함');
  const links = bridges.map((id) => L.links.find((l) => l.id === id));
  const open = (k, mask) => { const r = links[k]; return (r.xor.filter((sg) => (mask >> (sg - P)) & 1).length % 2 === 1) ? !r.base : r.base; };
  const key = (h, l, m) => (h * regions.length + l) * (1 << n) + m;
  const next = (h, l, m) => {
    const out = [];
    for (const [role, pos] of [['h', h], ['l', l]]) {
      for (const d of [-1, 1]) {
        const to = pos + d, k = Math.min(pos, to);
        if (to < 0 || to > goal) continue;
        if (free.includes(role) || open(k, m)) out.push([role === 'h' ? to : h, role === 'l' ? to : l, m, 0]);
      }
      L.switches.forEach((sw, i) => { if (sw.owner === role && where[i] === pos) out.push([h, l, m ^ (1 << i), 1]); });
    }
    return out;
  };
  // 0-1 BFS: 걷기는 0, 스위치 치기는 1
  const dist = new Map([[key(0, 0, 0), 0]]), dq = [[0, 0, 0]], seen = [];
  while (dq.length) {
    const [h, l, m] = dq.shift(), d = dist.get(key(h, l, m));
    seen.push([h, l, m]);
    for (const [h2, l2, m2, c] of next(h, l, m)) {
      const k2 = key(h2, l2, m2);
      if (!dist.has(k2) || dist.get(k2) > d + c) { dist.set(k2, d + c); if (c) dq.push([h2, l2, m2]); else dq.unshift([h2, l2, m2]); }
    }
  }
  let min = Infinity;
  for (const [k, d] of dist) { const pos = Math.floor(k / (1 << n)); if (pos === goal * regions.length + goal) min = Math.min(min, d); }
  // 막다른 상태: 거기서부터는 목표에 못 가는 상태
  const canWin = (start) => {
    const q = [start], vis = new Set([key(...start)]);
    while (q.length) {
      const [h, l, m] = q.pop();
      if (h === goal && l === goal) return true;
      for (const [h2, l2, m2] of next(h, l, m)) { const k2 = key(h2, l2, m2); if (!vis.has(k2)) { vis.add(k2); q.push([h2, l2, m2]); } }
    }
    return false;
  };
  const uniq = [...new Map(seen.map((x) => [key(...x), x])).values()];
  return { min, dead: uniq.filter((x) => !canWin(x)).length, states: uniq.length };
}

test('2스테이지 다리 퍼즐: 풀 수 있고 막다른 길이 없으며, 스위치를 3번은 쳐야 한다', () => {
  const r = analyze(1, [[0, 9], [17, 23], [31, 37], [45, 49]], ['A', 'B', 'C'], ['l']);   // 나래는 활공으로 건넘
  assert.equal(r.min, 3);
  assert.equal(r.dead, 0);
});

test('5스테이지 다리 퍼즐: 풀 수 있고 막다른 길이 없으며, 스위치를 적어도 5번 쳐야 한다', () => {
  const r = analyze(4, [[0, 11], [19, 23], [31, 37], [45, 65]], ['P', 'Q', 'R']);
  assert.equal(r.min, 5);
  assert.equal(r.dead, 0);
  assert.ok(r.states > 40, `따져 본 상태 ${r.states}가지`);
});

// ───────────── 스위치와 조합 자물쇠 ─────────────

function lockLevel() {
  return addLevel({
    name: 't',
    map: ['......1.2.3.......', '..................', 'H.L...........A.EE', '##################'],
    switches: { 1: 'h', 2: 'l', 3: 'h' },
    links: { A: { kind: 'gate', code: '123' } },
  });
}

test('스위치: 주인이 머리로 치면 켜졌다 꺼지고, 남이 치면 그대로다', () => {
  const s = solo(lockLevel());
  s.go('h', cx(6)); bump(s, 'h', 0);
  assert.equal(s.st.sw[0], true);
  bump(s, 'h', 0);
  assert.equal(s.st.sw[0], false);
  s.go('l', cx(6));
  for (let i = 0; i < 16; i++) s.step({ l: { j: true } });
  s.hold('l', {}, (c) => c.g, 200);
  assert.equal(s.st.sw[0], false, '나래는 뭉치 스위치를 못 켬');
});

test('조합 자물쇠: 조합이 정확히 맞을 때만 열린다', () => {
  const lv = lockLevel();
  const s = solo(lv), want = s.st.codes[0];
  assert.equal(want.length, 3);
  for (let mask = 0; mask < 8; mask++) {
    s.st.sw = [0, 1, 2].map((k) => !!((mask >> k) & 1));
    s.step();
    assert.equal(s.st.links[0], s.st.sw.every((v, k) => v === want[k]), `조합 ${mask}`);
  }
});

test('조합은 판 순번에 따라 달라지고, 전부 꺼짐인 조합은 없으며, 같은 순번이면 두 기기가 같다', () => {
  const seen = new Set();
  for (let seed = 0; seed < 200; seed++) {
    const c = Core.genCode(seed, 3, 0, 3);
    assert.ok(c.some(Boolean), `seed ${seed}`);
    assert.deepEqual(c, Core.genCode(seed, 3, 0, 3));
    seen.add(c.map(Number).join(''));
  }
  assert.equal(seen.size, 7, '가능한 7가지가 모두 나옴');
  assert.deepEqual(Core.newState(3, 11).codes, Core.newState(3, 11).codes);
});

test('내가 켠 스위치를 보내면 상대 기기에 반영되고, 남의 스위치는 못 바꾼다', () => {
  const lv = lockLevel();
  const a = Core.newState(lv, 1), b = Core.newState(lv, 1);
  a.sw[0] = true; a.sw[2] = true; a.sw[1] = true;       // sw[1]은 나래 것 → 뭉치가 보내도 무시돼야 함
  const snap = { ...Core.snapshot(a.chars.h), ...Core.worldSnapshot(a, 'h') };
  assert.equal(snap.sw, 0b101);
  Core.setRemote(b, 'h', snap);
  assert.deepEqual(b.sw, [true, false, true]);
  Core.setRemote(b, 'l', { x: 10, y: 10, sw: 0b111 });
  assert.deepEqual(b.sw, [true, true, true], '나래는 자기 스위치(2번)만 바꿈');
  Core.setRemote(b, 'l', { x: 10, y: 10, sw: 'x' });
  assert.deepEqual(b.sw, [true, true, true], '이상한 값은 무시');
});

// ───────────── 한쪽 화면에만 보이는 땅 ─────────────

test('보이지 않는 땅은 단단하고, 가짜 땅은 비어 있다', () => {
  const lv = addLevel({ name: 't', map: ['H.L.........EE', '####%%&&??!!##'] });
  const L = Core.LEVELS[lv];
  assert.deepEqual([...L.sees.slice(14 + 4, 14 + 8)], [1, 1, 2, 2]);
  assert.deepEqual([...L.fake.slice(14 + 8, 14 + 12)], [1, 1, 2, 2]);
  const s = solo(lv);
  assert.ok(s.go('h', cx(7)), '보이지 않는 땅 위를 걸어감');
  let fell = false;
  for (let i = 0; i < 300 && !fell; i++) fell = s.step({ h: { r: true } }).includes('fall:h');
  assert.equal(fell, true, '가짜 땅에서는 떨어짐');
});

// ───────────── 스테이지 자동 플레이(실제로 깰 수 있는지) ─────────────

function play1(s) {
  assert.ok(s.go('h', cx(14)), '뭉치가 첫 발판에');
  assert.ok(s.go('l', cx(22)), '나래가 첫 문을 지나 둘째 발판에');
  assert.ok(s.go('h', 27 * T), '뭉치가 첫 문을 지나 넓은 발판에');
  assert.ok(s.go('l', cx(34)), '나래가 둘째 문을 지나 발판에');
  assert.ok(s.go('h', cx(36)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(37)), '나래가 출구에');
}

function play2(s) {
  assert.ok(s.go('h', cx(6))); bump(s, 'h', 0);                  // 1번: 첫 다리 놓임
  assert.ok(s.go('h', cx(22)), '뭉치가 첫 다리를 건넘');
  assert.ok(s.go('l', 10 * T - 8)); hopTo(s, 'l', cx(18), 12 * T);   // 나래는 활공
  assert.ok(s.go('l', cx(20))); bump(s, 'l', 1);                 // 2번: 둘째 다리 놓임
  assert.ok(s.go('h', cx(34)), '뭉치가 둘째 다리를 건넘');
  assert.equal(s.go('h', cx(40), 300), false, '셋째 다리는 1번 때문에 접혀 있음');
  assert.ok(s.go('h', cx(34))); bump(s, 'h', 2);                 // 3번: 셋째 다리가 돌아옴
  assert.ok(s.go('h', cx(46)), '뭉치가 셋째 다리를 건넘');
  assert.ok(s.go('l', 24 * T - 8)); hopTo(s, 'l', cx(32), 12 * T);
  assert.ok(s.go('l', cx(46)), '나래가 셋째 다리를 건넘');
  assert.ok(s.go('h', cx(47)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(48)), '나래가 출구에');
}

function play3(s) {
  const h = s.chars.h;
  assert.ok(s.go('l', 8 * T - 8));
  hopTo(s, 'l', 11 * T, 10 * T);                                 // 보이지 않는 디딤돌 1
  assert.ok(s.go('l', 12 * T - 10));
  hopTo(s, 'l', 14 * T, 7 * T);                                  // 디딤돌 2 (3칸 위)
  assert.ok(s.go('l', 15 * T - 10));
  hopTo(s, 'l', cx(27), 12 * T);                                 // 활공해서 가운데 땅으로
  assert.ok(s.go('l', cx(29))); bump(s, 'l', 0);                 // 나래 스위치: 뭉치가 건널 다리
  assert.ok(s.go('h', cx(27)), '뭉치가 다리를 건너 가운데 땅에');
  for (const role of ['h', 'l']) {                               // 가짜 널빤지를 뛰어넘기
    const hops = [[36 * T - 6, 38 * T], [39 * T - 6, 41 * T + 16], [42 * T - 6, 44 * T], [45 * T - 6, 48 * T]];
    for (const [from, to] of hops) {
      assert.ok(s.go(role, from), `${role} 도약 자리 ${from}`);
      hopTo(s, role, to, 12 * T);
    }
    if (role === 'h') assert.ok(s.go('h', cx(50)), '먼저 건넌 뭉치는 비켜섬');
  }
  assert.ok(mid(h) > 47 * T);
  assert.ok(s.go('h', cx(52)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(53)), '나래가 출구에');
}

function play4(s) {
  const code = (i) => s.view('h').codes[i];
  [8, 10, 12].forEach((col, k) => {                              // 첫 자물쇠: 뭉치 블록 1·2·3
    if (!code(0)[k]) return;
    assert.ok(s.go('h', cx(col))); bump(s, 'h', k);
  });
  assert.ok(s.go('h', cx(19)), '뭉치가 첫 문을 지남');
  assert.ok(s.go('l', cx(20)), '나래가 첫 문을 지남');
  [22, 24, 26].forEach((col, k) => {                             // 둘째 자물쇠: 나래 블록 4·5·6
    if (!code(1)[k]) return;
    assert.ok(s.go('l', cx(col))); bump(s, 'l', 3 + k);
  });
  assert.ok(s.go('l', cx(32)), '나래가 둘째 문을 지남');
  [35, 38].forEach((col, k) => {                                 // 셋째 자물쇠: 뭉치 블록 7·8
    if (!code(2)[k]) return;
    assert.ok(s.go('h', cx(col))); bump(s, 'h', 6 + k);
  });
  if (code(2)[2]) {                                              // 9번은 높아서 뭉치 머리를 밟고 쳐야 한다
    assert.ok(s.go('h', cx(43)), '뭉치가 높은 블록 밑에');
    mount(s); headBump(s, 8);
  }
  assert.ok(s.go('h', cx(51)), '뭉치가 셋째 문을 지나 출구에');
  assert.ok(s.go('l', cx(52)), '나래가 출구에');
}

function play5(s) {
  assert.ok(s.go('h', cx(4))); bump(s, 'h', 0);                  // 1번: 첫 다리 놓이고 둘째 다리 접힘
  assert.ok(s.go('l', cx(21)), '나래가 첫 섬에');
  assert.equal(s.go('l', cx(32), 300), false, '둘째 다리는 접혀 있음');
  assert.ok(s.go('l', cx(22)));
  bump(s, 'h', 0);                                               // 1번 다시: 첫 다리 접히고 둘째 다리 돌아옴(뭉치는 남음)
  assert.ok(s.go('l', cx(35)), '나래가 둘째 섬에'); bump(s, 'l', 3);   // 4번: 둘째 다리 접힘
  bump(s, 'h', 0);                                               // 1번 또: 첫·둘째 다리가 함께 놓임
  assert.ok(s.go('h', cx(33)), '뭉치가 둘째 섬까지'); bump(s, 'h', 2);  // 3번: 셋째 다리 놓임
  for (const role of ['h', 'l']) {                               // 나래 화면에만 보이는 디딤돌 계단
    assert.ok(s.go(role, 48 * T - 22), `${role}가 셋째 다리를 건넘`);
    hopTo(s, role, 49 * T, 12 * T, true);
    assert.ok(s.go(role, 50 * T - 8));
    hopTo(s, role, 52 * T, 10 * T);
    assert.ok(s.go(role, 53 * T - 8));
    hopTo(s, role, 55 * T, 8 * T);
    assert.ok(s.go(role, 56 * T - 8));
    hopTo(s, role, cx(58), 6 * T);
  }
  assert.ok(s.go('h', cx(62)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(63)), '나래가 출구에');
}

const PLAYS = [play1, play2, play3, play4, play5];

for (let lv = 0; lv < PLAYS.length; lv++) {
  test(`스테이지 ${lv + 1}: 한 기기에서 번갈아 조작해 클리어`, () => {
    const s = solo(lv);
    PLAYS[lv](s);
    assert.equal(s.st.cleared, true);
  });
}

test('조합이 달라져도(순번 30가지) 4스테이지를 깬다', () => {
  for (let seed = 0; seed < 30; seed++) {
    const s = solo(3, seed);
    PLAYS[3](s);
    assert.equal(s.st.cleared, true, `seed ${seed}`);
  }
});

for (const delay of [3, 12]) {
  for (let lv = 0; lv < PLAYS.length; lv++) {
    test(`스테이지 ${lv + 1}: 두 기기(지연 ${Math.round(delay / 60 * 1000)}ms)에서 클리어`, () => {
      const s = duo(lv, delay);
      PLAYS[lv](s);
      s.wait(60);
      assert.equal(s.A.cleared, true, '뭉치 쪽 기기에서 클리어');
      assert.equal(s.B.cleared, true, '나래 쪽 기기에서 클리어');
    });
  }
}

test('4스테이지 높은 블록은 나래 혼자 뛰어서는 못 친다', () => {
  const s = solo(3);
  place(s, 'l', 43, 12);
  for (let i = 0; i < 30; i++) s.step({ l: { j: true } });
  s.hold('l', {}, (c) => c.g, 300);
  assert.equal(s.st.sw[8], false);
});

// ───────────── 두 기기 맞추기 ─────────────

test('진행도는 순번이 큰 쪽을 따른다', () => {
  assert.deepEqual(Core.syncLevel({ lv: 0, ls: 0 }, { lv: 1, ls: 1 }), { lv: 1, ls: 1 });
  assert.deepEqual(Core.syncLevel({ lv: 2, ls: 5 }, { lv: 0, ls: 6 }), { lv: 0, ls: 6 });
  assert.deepEqual(Core.syncLevel({ lv: 2, ls: 5 }, { lv: 1, ls: 4 }), { lv: 2, ls: 5 });
  assert.deepEqual(Core.syncLevel({ lv: 1, ls: 2 }, { lv: 2, ls: 2 }), { lv: 2, ls: 2 });
});

test('이상한 진행도 값은 무시한다', () => {
  const mine = { lv: 1, ls: 3 };
  for (const bad of [null, {}, { lv: 'x', ls: 9 }, { lv: -1, ls: 9 }, { lv: 999, ls: 9 }, { lv: 1.5, ls: 9 }]) {
    assert.deepEqual(Core.syncLevel(mine, bad), mine);
  }
});

test('같은 캐릭터를 골랐으면 표식이 앞선 쪽이 가진다', () => {
  assert.equal(Core.keepsRole('aaa', 'h', [{ peer: 'bbb', role: 'h' }]), true);
  assert.equal(Core.keepsRole('bbb', 'h', [{ peer: 'aaa', role: 'h' }]), false);
  assert.equal(Core.keepsRole('bbb', 'h', [{ peer: 'aaa', role: 'l' }]), true);
});

test('상대가 보낸 엉뚱한 위치 값은 받지 않는다', () => {
  const st = Core.newState(0), x0 = st.chars.l.x;
  for (const bad of [null, {}, { x: 'a', y: 1 }, { x: NaN, y: 0 }, { x: Infinity, y: 0 }]) Core.setRemote(st, 'l', bad);
  assert.equal(st.chars.l.tx, null);
  Core.setRemote(st, 'l', { x: 1e9, y: 100 });
  assert.ok(st.chars.l.tx <= Core.LEVELS[0].w * T);
  assert.equal(st.chars.l.x, x0);
});
