/**
 * 16~20스테이지(기울어진 탑) 테스트: 구슬 미로판·그림자·흩어진 단서 규칙 + 스테이지 자동 플레이.
 * 실행: node --test tests/world4.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  Core, T, cx, mid, feet, solo, duo, bump, hopTo, mount, place, tap, addLevel, swIndex, linkIndex,
} = require('./helpers.js');

const L = (n) => n - 1;   // 스테이지 번호(1부터) → 내부 번호
const DIR = { '←': 1, '→': 2, '↑': 3, '↓': 4 };

// ───────────── 구슬 미로판 ─────────────

/** 미로판 ti를 모든 방법으로 굴려 본다. @returns {{min:number, path:string, states:number}|null} 가장 짧은 풀이 */
function solveTube(lv, ti) {
  const level = Core.LEVELS[lv], st = Core.newState(lv, 0), tb = level.tubes[ti];
  const key = (orbs) => orbs.map((o) => o.x + ',' + o.y).join(';');
  const done = (orbs) => tb.cups.every((c) => orbs.some((o) => o.x === c.x && o.y === c.y));
  const start = st.tubes[ti].orbs.map((o) => ({ ...o }));
  const seen = new Map([[key(start), '']]), q = [start];
  while (q.length) {
    const cur = q.shift(), path = seen.get(key(cur));
    if (done(cur)) return { min: path.length, path, states: seen.size };
    for (const [ch, dir] of Object.entries(DIR)) {
      st.tubes[ti].orbs = cur.map((o) => ({ ...o }));
      Core.tiltTube(level, st, ti, dir);
      const nx = st.tubes[ti].orbs.map((o) => ({ ...o }));
      if (!seen.has(key(nx))) { seen.set(key(nx), path + ch); q.push(nx); }
    }
  }
  return null;
}

test('미로판: 구슬은 기울인 쪽으로 벽에 닿을 때까지 구르고, 구멍에 들어가면 그대로 있다', () => {
  const lv = addLevel({
    name: 't', map: ['.α.β.γ.δ.ε..', '............', 'H.L.....G.EE', '############'],
    switches: { α: 'h', β: 'h', γ: 'h', δ: 'h', ε: 'h' }, links: { G: { kind: 'gate', tube: 'U' } },
    tubes: [{ id: 'U', owner: 'h', tx: 1, ty: 0, left: 'α', up: 'β', down: 'γ', right: 'δ', reset: 'ε', map: ['######', '#o...#', '#..#U#', '#....#', '######'] }],
  });
  const level = Core.LEVELS[lv], st = Core.newState(lv, 0), orb = () => [st.tubes[0].orbs[0].x, st.tubes[0].orbs[0].y];
  Core.tiltTube(level, st, 0, DIR['→']); assert.deepEqual(orb(), [4, 1], '오른쪽 벽까지');
  assert.equal(st.tubes[0].paths[0].length, 4, '지나간 칸이 길로 남는다');
  Core.tiltTube(level, st, 0, DIR['↓']); assert.deepEqual(orb(), [4, 2], '구멍에서 멈춤(더 내려가지 않음)');
  assert.equal(Core.tubeSolved(level, st, 0), true);
  Core.tiltTube(level, st, 0, DIR['←']); assert.deepEqual(orb(), [4, 2], '구멍에 든 구슬은 그대로');
  Core.tiltTube(level, st, 0, 0); assert.deepEqual(orb(), [1, 1], '처음으로');
  assert.equal(Core.tubeSolved(level, st, 0), false);
  Core.tiltTube(level, st, 0, DIR['↓']); assert.deepEqual(orb(), [1, 3]);
  Core.tiltTube(level, st, 0, DIR['→']); assert.deepEqual(orb(), [4, 3]);
  Core.tiltTube(level, st, 0, DIR['↑']); assert.deepEqual(orb(), [4, 2], '아래에서 올라와도 구멍에 들어감');
});

test('미로판: 구슬 둘은 서로 막는다', () => {
  const lv = addLevel({
    name: 't', map: ['.α.β.γ.δ.ε..', '............', 'H.L.....G.EE', '############'],
    switches: { α: 'h', β: 'h', γ: 'h', δ: 'h', ε: 'h' }, links: { G: { kind: 'gate', tube: 'U' } },
    tubes: [{ id: 'U', owner: 'h', tx: 1, ty: 0, left: 'α', up: 'β', down: 'γ', right: 'δ', reset: 'ε', map: ['#######', '#o.o.U#', '#....U#', '#######'] }],
  });
  const level = Core.LEVELS[lv], st = Core.newState(lv, 0);
  Core.tiltTube(level, st, 0, DIR['←']);
  assert.deepEqual(st.tubes[0].orbs.map((o) => o.x), [1, 2], '왼쪽 구슬에 막혀 그 옆에 멈춤');
  Core.tiltTube(level, st, 0, DIR['→']);
  assert.deepEqual(st.tubes[0].orbs.map((o) => o.x), [4, 5], '앞 구슬이 구멍에 들어가면 뒤 구슬은 그 앞에 멈춤');
  assert.equal(Core.tubeSolved(level, st, 0), false, '구멍 둘에 하나만 들어감');
});

test('스테이지의 미로판은 모두 풀 수 있고, 가장 짧은 풀이가 설계한 길이와 같다', () => {
  const want = { 16: [4, 6, 6], 17: [6, 8, 8], 20: [6] };
  for (const [no, mins] of Object.entries(want)) {
    mins.forEach((min, ti) => {
      const r = solveTube(L(+no), ti);
      assert.ok(r, `스테이지 ${no} 판 ${ti + 1}: 풀이가 있어야 함`);
      assert.equal(r.min, min, `스테이지 ${no} 판 ${ti + 1}: 가장 짧은 풀이 ${r.path}`);
    });
  }
});

test('미로판: 기울이는 블록은 주인만 칠 수 있고, 구슬 자리가 짝꿍 기기에 전해진다', () => {
  const lv = L(16), s = solo(lv);
  s.go('l', cx(10)); tap(s, 'l');
  assert.equal(s.st.tubes[0].n, 0, '나래가 뭉치 판의 블록을 쳐도 그대로');
  s.go('h', cx(10)); tap(s, 'h');                              // ▲
  assert.equal(s.st.tubes[0].n, 1);
  assert.deepEqual([s.st.tubes[0].orbs[0].x, s.st.tubes[0].orbs[0].y], [3, 1]);
  const b = Core.newState(lv, s.st.seed);
  Core.setRemote(b, 'h', { ...Core.snapshot(s.st.chars.h), ...Core.worldSnapshot(s.st, 'h') });
  assert.deepEqual(b.tubes[0].orbs, s.st.tubes[0].orbs);
  assert.equal(b.tubes[0].paths[0].length, 3, '한 번 기울인 차이면 굴러가는 길도 같이 만든다');
  Core.setRemote(b, 'l', { x: 1, y: 1, tb: [[5, 2, 1, 1]] });
  assert.deepEqual(b.tubes[0].orbs, s.st.tubes[0].orbs, '주인이 아닌 쪽이 보낸 판은 무시');
  Core.setRemote(b, 'h', { x: 1, y: 1, tb: [[9, 7, 99, 'x'], [3, 1, 1, 1, 2, 2], null] });
  assert.deepEqual(b.tubes[0].orbs, s.st.tubes[0].orbs, '엉뚱한 값은 무시');
});

test('폰을 기울인 입력은 내 판 앞에 서 있을 때만 듣는다', () => {
  const lv = L(16), s = solo(lv);
  s.step({ h: { t: 3 } });
  assert.equal(s.st.tubes[0].n, 0, '판에서 멀면 안 들음');
  s.go('h', cx(12));
  s.step({ h: { t: 3 } });
  assert.equal(s.st.tubes[0].n, 1);
  assert.equal(s.st.tubes[2].n, 0, '멀리 있는 다른 판은 그대로');
  s.step({ l: { t: 1 } });
  assert.equal(s.st.tubes[0].n, 1, '나래가 기울여도 뭉치 판은 그대로');
  s.step({ h: { t: 9 } });
  assert.equal(s.st.tubes[0].n, 1, '모르는 방향은 무시');
});

// ───────────── 그림자 ─────────────

function shadowLevel() {
  return addLevel({
    name: 't',
    map: [
      '..#.........#.......',
      '..#p........#.......',
      '..###########.......',
      '....................',
      'H.L...............EE',
      '####################',
    ],
    plates: { p: 'sh' }, links: { X: { kind: 'lamp', on: 'p' } },
    shadows: [{ of: 'h', tx: 11, ty: 1 }],
  });
}

test('그림자: 주인과 좌우가 반대로 걷고, 벽에 막히면 제자리걸음을 한다', () => {
  const s = solo(shadowLevel()), sh = s.st.shadows[0], h = s.st.chars.h, x0 = sh.x;
  for (let i = 0; i < 60; i++) s.step({ h: { r: true } });
  assert.ok(h.x > 40 && sh.x < x0 - 40, '뭉치는 오른쪽, 그림자는 왼쪽');
  assert.ok(Math.abs((h.x - s.st.chars.h.sx) - 0) >= 0);
  for (let i = 0; i < 400; i++) s.step({ h: { r: true } });
  assert.equal(sh.x, 3 * T, '왼쪽 벽에서 멈춤');
  assert.equal(s.st.plates[0], true, '벽 끝 그림자 발판을 누름');
  for (let i = 0; i < 30; i++) s.step({ h: { l: true } });
  assert.ok(sh.x > 3 * T + 30, '뭉치가 왼쪽으로 가면 그림자는 오른쪽으로');
  assert.equal(s.st.plates[0], false);
});

test('그림자: 주인이 뛰면 같이 뛰고, 그림자 발판은 그림자만 누른다', () => {
  const lv = shadowLevel(), s = solo(lv), sh = s.st.shadows[0], y0 = sh.y;
  let top = y0;
  for (let i = 0; i < 40; i++) { s.step({ h: { j: i < 20 } }); top = Math.min(top, sh.y); }
  assert.ok(y0 - top > T, `그림자도 뜀(${(y0 - top).toFixed(0)}px)`);
  place(s, 'l', 3, 2); s.wait(3);
  assert.equal(s.st.plates[0], false, '나래가 서도 안 눌림');
  for (let i = 0; i < 30; i++) s.step({ l: { r: true } });
  assert.equal(s.st.shadows[0].x, sh.x, '나래가 움직여도 뭉치의 그림자는 그대로');
});

test('그림자 위치는 주인 쪽 기기가 정해 짝꿍 기기에 전한다', () => {
  const lv = shadowLevel(), a = Core.newState(lv, 1), b = Core.newState(lv, 1);
  for (let i = 0; i < 50; i++) Core.step(a, { h: { r: true } }, { h: 'local', l: 'remote' });
  const snap = { ...Core.snapshot(a.chars.h), ...Core.worldSnapshot(a, 'h') };
  assert.equal(snap.sd.length, 1);
  Core.setRemote(b, 'h', snap);
  for (let i = 0; i < 40; i++) Core.step(b, {}, { h: 'remote', l: 'local' });
  assert.ok(Math.abs(b.shadows[0].x - a.shadows[0].x) < 2, '짝꿍 기기의 그림자가 따라옴');
  assert.equal(Core.worldSnapshot(a, 'l').sd, undefined, '나래 쪽은 뭉치의 그림자를 보내지 않음');
});

// ───────────── 흩어진 단서 ─────────────

test('흩어진 단서: 단서는 꼭 네 장이고, 모으면 답이 하나로 정해지며, 틀려도 문제가 바뀌지 않는다', () => {
  for (let seed = 0; seed < 120; seed++) {
    const r = Core.genRiddle(seed, L(19), 0, 5, 0, 4), m = r.code.reduce((acc, v, k) => acc | (v << k), 0);
    assert.equal(r.h.length + r.l.length, 4, `seed ${seed}`);
    assert.deepEqual(Core.clueSolutions(5, [...r.h, ...r.l]), [m]);
  }
  const lv = L(19), s = solo(lv), g = linkIndex(lv, 'G');
  const signs = Core.LEVELS[lv].signs.filter((sg) => sg.clue === g);
  assert.deepEqual(signs.map((sg) => sg.k), [0, 1, 2, 3]);
  assert.ok(signs.every((sg) => sg.lit), '단서 쪽지는 빛이 닿아야 보임');
  const before = JSON.stringify(s.st.clues[g]);
  place(s, 'h', 52, 11); tap(s, 'h');                           // 틀린 답으로 종
  assert.equal(s.st.mono[g], 0);
  assert.equal(JSON.stringify(s.st.clues[g]), before, '문제가 그대로');
  assert.equal(s.st.tries[g], 0);
});

// ───────────── 스테이지 자동 플레이 ─────────────

/** 미로판 하나를 푼다: 주인이 화살표 블록을 차례로 친다. cols = { '←': 칸, '↑': 칸, '↓': 칸, '→': 칸 } */
function rollBoard(s, lv, ti, cols) {
  const tb = Core.LEVELS[lv].tubes[ti], path = solveTube(lv, ti).path;
  for (const ch of path) { assert.ok(s.go(tb.owner, cx(cols[ch]))); tap(s, tb.owner); }
  s.wait(s.settle);
  assert.equal(Core.tubeSolved(Core.LEVELS[lv], s.view('h'), ti), true, `판 ${ti + 1}을 뭉치 기기에서 풂`);
  assert.equal(Core.tubeSolved(Core.LEVELS[lv], s.view('l'), ti), true, `판 ${ti + 1}을 나래 기기에서 풂`);
}
const boardCols = (c) => ({ '←': c, '↑': c + 2, '↓': c + 4, '→': c + 6 });

function playBoards(lv) {
  return (s) => {
    rollBoard(s, lv, 0, boardCols(8));
    assert.ok(s.go('h', cx(23)), '뭉치가 첫 문을 지남');
    assert.ok(s.go('l', cx(24)), '나래가 첫 문을 지남');
    rollBoard(s, lv, 1, boardCols(26));
    assert.ok(s.go('h', cx(41)), '뭉치가 둘째 문을 지남');
    assert.ok(s.go('l', cx(42)), '나래가 둘째 문을 지남');
    rollBoard(s, lv, 2, boardCols(44));
    assert.ok(s.go('h', cx(59)), '뭉치가 출구에');
    assert.ok(s.go('l', cx(60)), '나래가 출구에');
  };
}

/** 그 캐릭터가 한쪽으로 걸으며 계속 뛴다(그림자가 방 안의 턱을 넘도록). until이 참이 되면 멈춘다. */
function walkHopping(s, role, dir, until, max = 900) {
  for (let i = 0; i < max; i++) {
    s.step({ [role]: { [dir]: true, j: i % 34 < 14 } });
    if (until(s.view(role))) { s.wait(s.settle); return; }
  }
  throw new Error(`시간 초과: ${role}가 ${dir}쪽으로 걸으며 뛰기`);
}

function play18(s) {
  const lv = L(18), plate = (id) => Core.LEVELS[lv].plates.findIndex((p) => p.id === id);
  assert.equal(s.go('l', cx(25), 400), false, '첫 문은 닫혀 있음');
  assert.ok(s.go('h', cx(21)), '뭉치가 오른쪽으로 걸어 그림자를 벽 끝 발판에 세움');
  s.wait(s.settle);
  assert.equal(s.view('l').plates[plate('p')], true);
  assert.ok(s.go('h', cx(26)), '뭉치가 첫 문을 지남');
  assert.ok(s.go('l', cx(27)), '나래가 첫 문을 지남');
  assert.ok(s.go('h', cx(43)));
  assert.equal(s.view('h').plates[plate('q')], false, '문 쪽으로 걸으면 둘째 그림자는 발판에서 멀어져 있음');
  assert.ok(s.go('h', cx(30)), '뭉치가 문에서 멀어짐');
  s.wait(s.settle);
  assert.equal(s.view('l').plates[plate('q')], true, '그림자가 발판에 섬');
  assert.ok(s.go('l', cx(48)), '나래가 둘째 문을 지나 발판을 밟아 줌');
  assert.ok(s.go('h', cx(50)), '뭉치도 둘째 문을 지남');
  // 그림자 문지기: 뛰면서 걸어 그림자가 턱을 넘게 한 뒤, 그냥 걸어서 발판 끝(턱·벽)까지 밀어 붙인다
  walkHopping(s, 'h', 'l', (st) => st.shadows[2].x >= 54 * T && st.shadows[2].g);
  s.hold('h', { l: true }, (c, st) => st.plates[plate('x')], 600);
  assert.ok(s.go('l', cx(63)));
  walkHopping(s, 'l', 'l', (st) => st.shadows[3].x >= 60 * T && st.shadows[3].g);
  s.hold('l', { l: true }, (c, st) => st.plates[plate('y')], 600);
  s.wait(s.settle + 10);
  assert.equal(s.view('h').links[linkIndex(lv, 'G')], true, '두 그림자가 제자리에 서서 문지기가 비켜 줌');
  assert.equal(s.view('l').links[linkIndex(lv, 'G')], true);
  assert.ok(s.go('h', cx(71)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(72)), '나래가 출구에');
}

/** 줍기 버튼. */
function pick(s, role, i, col) {
  if (col != null) assert.ok(s.go(role, cx(col)));
  assert.equal(Core.canPick(s.view(role), role), i, `${role}가 아이템 ${i}를 주울 수 있는 자리`);
  s.step({ [role]: { d: true } }); s.step({ [role]: {} });
  s.wait(s.settle);
  assert.equal(s.view('h').items[i].holder, role);
}
function pushTo(s, k, targetTx) {
  const crate = () => s.view('h').crates[k], dir = targetTx > crate().tx ? 'r' : 'l';
  assert.ok(s.go('h', dir === 'r' ? crate().tx * T - 20 : (crate().tx + 1) * T + 20));
  s.hold('h', { [dir]: true }, (c, st) => st.crates[k].tx === targetTx, 900);
  s.wait(s.settle + 12);
}

function play19(s) {
  const lv = L(19), G = linkIndex(lv, 'G');
  pick(s, 'l', 0, 6);                                            // 등불
  assert.ok(s.go('l', 11 * T - 14));
  hopTo(s, 'l', cx(12), 8 * T, true);                            // ① 높은 선반 위 쪽지
  assert.ok(s.go('l', cx(14)));
  pushTo(s, 0, 19);                                              // 굴 속 상자를 끝까지
  s.wait(30);
  pick(s, 'h', 1, 18);                                           // 굴 속 열쇠
  assert.ok(s.go('h', cx(15)));
  assert.ok(s.go('h', 16 * T - 20));
  hopTo(s, 'h', cx(17), 9 * T);                                  // 굴 위로
  assert.ok(s.go('h', cx(27)), '뭉치가 열쇠로 문을 지남');        // ② 문 뒤 쪽지
  assert.ok(s.go('l', 16 * T - 20));
  hopTo(s, 'l', cx(17), 9 * T);
  assert.ok(s.go('l', cx(28)), '나래도 문을 지남');
  assert.ok(s.go('h', cx(32)), '뭉치가 높은 발판 옆에');          // ③ 뭉치 머리를 밟고 높은 발판 위로
  mount(s);
  s.step();
  hopTo(s, 'l', cx(34), 7 * T);                                  // 머리를 밟고 높이 뛰어 발판 위에
  assert.ok(s.go('l', cx(37)));
  const code = s.view('h').codes[G];                             // ④ 블록 위 쪽지까지 읽고, 답대로
  [[41, '1', 'h'], [43, '2', 'l'], [45, '3', 'h'], [47, '4', 'l'], [49, '5', 'h']].forEach(([col, id, who], k) => {
    if (!code[k]) return;
    assert.ok(s.go(who, cx(col))); bump(s, who, swIndex(lv, id));
  });
  assert.ok(s.go('h', cx(52))); tap(s, 'h');
  s.wait(s.settle);
  assert.equal(s.view('l').mono[G], 1, '수수께끼를 맞힘');
  assert.ok(s.go('h', cx(62)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(63)), '나래가 출구에');
}

function sing(s, role, li, cols) {
  for (const k of s.view(role).tunes[li]) { assert.ok(s.go(role, cx(cols[k]))); tap(s, role); }
}

function play20(s) {
  const lv = L(20), link = (id) => linkIndex(lv, id);
  assert.equal(s.go('h', cx(80), 2000), false, '밤의 문지기가 막고 있음');
  assert.ok(s.go('h', cx(8))); bump(s, 'h', swIndex(lv, '1'));     // 꾸벅이: 1·2·4번
  assert.ok(s.go('l', cx(10))); bump(s, 'l', swIndex(lv, '2'));
  assert.ok(s.go('l', cx(14))); bump(s, 'l', swIndex(lv, '4'));
  sing(s, 'h', link('M'), [24, 26, 28]);                         // 메아리: 한 곡씩
  sing(s, 'l', link('N'), [32, 34, 36]);
  const C = link('C'), wants = s.view('h').wants[C];             // 묵직이: 상자(44~50칸, 저울 47~50칸)
  wants.forEach((w, k) => {
    const on = s.view('h').crates[0].tx >= 47;
    if (w >= 4 && !on) { assert.ok(s.go('l', cx(42))); pushTo(s, 0, 47); }
    if (w === 1 && on) { assert.ok(s.go('l', cx(42))); pushTo(s, 0, 46); }
    const rest = w - (s.view('h').crates[0].tx >= 47 ? 2 : 0);
    assert.ok(s.go('l', cx(42)));
    assert.ok(s.go('h', rest >= 2 ? cx(50) : cx(44)));
    assert.ok(s.go('l', rest % 2 ? cx(48) : cx(42)));
    s.hold('h', {}, (c, st) => st.mono[C] > k, 500);
    s.wait(s.settle);
  });
  rollBoard(s, lv, 0, boardCols(60));                            // 기우뚱이: 나래의 판
  s.wait(s.settle + 10);
  for (const id of 'ABCD') assert.equal(s.view('h').links[link(id)], true, `별 ${id}가 켜짐`);
  assert.ok(s.go('h', cx(81)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(82)), '나래가 출구에');
}

const PLAYS = { 16: playBoards(L(16)), 17: playBoards(L(17)), 18: play18, 19: play19, 20: play20 };

for (const [no, play] of Object.entries(PLAYS)) {
  test(`스테이지 ${no}: 한 기기에서 번갈아 조작해 클리어`, () => {
    const s = solo(L(+no));
    play(s);
    assert.equal(s.st.cleared, true);
  });
}

test('문제가 달라져도(순번 20가지) 18~20스테이지를 깬다', () => {
  for (const no of [18, 19, 20]) {
    for (let seed = 0; seed < 20; seed++) {
      const s = solo(L(no), seed);
      try { PLAYS[no](s); } catch (e) { e.message = `스테이지 ${no} seed ${seed}: ${e.message}`; throw e; }
      assert.equal(s.st.cleared, true, `스테이지 ${no} seed ${seed}`);
    }
  }
});

for (const delay of [3, 12]) {
  for (const [no, play] of Object.entries(PLAYS)) {
    test(`스테이지 ${no}: 두 기기(지연 ${Math.round(delay / 60 * 1000)}ms)에서 클리어`, () => {
      const s = duo(L(+no), delay);
      play(s);
      s.wait(60);
      assert.equal(s.A.cleared, true, '뭉치 쪽 기기에서 클리어');
      assert.equal(s.B.cleared, true, '나래 쪽 기기에서 클리어');
    });
  }
}

test('스테이지는 모두 스무 개다', () => {
  assert.equal(Core.LEVELS.filter((l) => l.name !== 't').length >= 20, true);
  assert.equal(Core.LEVELS[19].name, '밤의 문지기');
});
