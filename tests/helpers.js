/**
 * 테스트 공통 도구: Core 불러오기, 한 기기·두 기기 시뮬레이터, 자동 플레이용 동작.
 * 환경변수 CORE_FROM_HTML=경로 를 주면 게시용 index.html 안의 코드를 꺼내 같은 테스트를 돌린다.
 *
 * 예제:
 *   const { Core, solo, cx } = require('./helpers.js');
 *   const s = solo(0);            // 1스테이지를 한 기기에서
 *   s.go('h', cx(14));            // 뭉치를 14번 칸 가운데까지 걷게 한다
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');

function loadCore() {
  const html = process.env.CORE_FROM_HTML;
  if (!html) return require('../src/core/core.js');
  const src = fs.readFileSync(html, 'utf8');
  const pick = (id) => {
    const m = src.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)<\\/script>'));
    if (!m) throw new Error('index.html에 <script id="' + id + '">가 없음');
    return m[1];
  };
  const mod = { exports: {} };
  new Function('module', pick('stages') + '\n' + pick('core'))(mod);   // 스테이지 정의 + 규칙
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

/** 제자리에서 뛰어 머리 위 블록을 한 번 친다(켜짐 여부는 따지지 않는다 — 음 블록·종용). */
function tap(s, role) {
  for (let i = 0; i < 16; i++) s.step({ [role]: { j: true } });
  s.hold(role, {}, (c) => c.g, 300);
  s.wait(s.settle);
}
/** 스테이지 lv에서 글자 id인 블록의 번호. 예: swIndex(5, '4') → 3 */
const swIndex = (lv, id) => {
  const i = Core.LEVELS[lv].switches.findIndex((sw) => sw.id === id);
  assert.ok(i >= 0, `블록 '${id}' 없음`);
  return i;
};
/** 스테이지 lv에서 글자 id인 연결의 번호. */
const linkIndex = (lv, id) => {
  const i = Core.LEVELS[lv].links.findIndex((l) => l.id === id);
  assert.ok(i >= 0, `연결 '${id}' 없음`);
  return i;
};

module.exports = {
  Core, T, SEED, REAL_LEVELS, cx, mid, feet, near, walk, solo, duo,
  hopTo, bump, headBump, mount, place, tap, addLevel, stepLevel, gapLevel, swIndex, linkIndex,
};
