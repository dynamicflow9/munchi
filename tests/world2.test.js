/**
 * 6~10스테이지(속닥속닥 골목) 테스트: 문지기 퍼즐 규칙 + 스테이지 자동 플레이.
 * 실행: node --test tests/world2.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  Core, T, cx, mid, feet, solo, duo, bump, headBump, mount, place, tap, addLevel, swIndex, linkIndex,
} = require('./helpers.js');

const L = (n) => n - 1;   // 스테이지 번호(1부터) → 내부 번호

// ───────────── 등불(문지기의 눈)과 다른 연결에 달린 문 ─────────────

/** 눈을 모두 감기는 스위치 조합을 전부 찾는다. @returns {number[]} 비트마스크 목록 */
function sleepSolutions(lv, eyeIds, swIds) {
  const Lv = Core.LEVELS[lv], P = Lv.plates.length;
  const eyes = [...eyeIds].map((id) => Lv.links[linkIndex(lv, id)]), sws = [...swIds].map((id) => swIndex(lv, id));
  const out = [];
  for (let m = 0; m < 1 << sws.length; m++) {
    const on = (sg) => { const k = sws.indexOf(sg - P); return k >= 0 && !!((m >> k) & 1); };
    if (eyes.every((e) => (e.xor.filter(on).length % 2 === 1 ? !e.base : e.base) === false)) out.push(m);
  }
  return out;
}

test('6스테이지 꾸벅이: 눈을 모두 감기는 조합은 하나뿐이고, 두 사람 블록과 높은 블록이 모두 필요하다', () => {
  const sols = sleepSolutions(L(6), 'PQRS', '1234');
  assert.deepEqual(sols, [0b1011]);                          // 1·2·4번
  const owners = [...'124'].map((id) => Core.LEVELS[L(6)].switches[swIndex(L(6), id)].owner);
  assert.ok(owners.includes('h') && owners.includes('l'));
});

test('10스테이지 꾸벅이: 조합은 하나뿐이고 블록 셋(1·3·4번)이다', () => {
  assert.deepEqual(sleepSolutions(L(10), 'PQRST', '12345'), [0b01101]);
});

test('등불은 걸린 스위치를 칠 때마다 뒤집히고, 모두 꺼지면 문지기가 비켜난 채로 남는다(래치)', () => {
  const lv = addLevel({
    name: 't', map: ['....1.2.......', '..............', 'H.L.......G.EE', '##############'],
    switches: { 1: 'h', 2: 'l' },
    links: { P: { kind: 'lamp', base: true, xor: '1' }, Q: { kind: 'lamp', base: true, xor: '12' }, G: { kind: 'gate', allOff: 'PQ', latch: true } },
    boss: [{ kind: 'kkubeok', gate: 'G', eyes: 'PQ' }],
  });
  const s = solo(lv), g = linkIndex(lv, 'G'), p = linkIndex(lv, 'P'), q = linkIndex(lv, 'Q');
  const set = (a, b) => { s.st.sw = [a, b]; s.step(); return [s.st.links[p], s.st.links[q], s.st.links[g]].join(); };
  assert.equal(set(false, false), 'true,true,false');
  assert.equal(set(false, true), 'true,false,false');
  assert.equal(set(true, false), 'false,false,true', '눈이 모두 감기면 문이 열림');
  assert.equal(set(true, true), 'false,true,true', '다시 눈을 떠도 문은 열린 채');
  assert.equal(Core.LEVELS[lv].bosses[0].eyes.length, 2);
});

test('풀린 문지기는 짝꿍 기기에도 풀린 것으로 전해지고, 되돌아가지 않는다', () => {
  const lv = L(6), a = Core.newState(lv, 1), b = Core.newState(lv, 1), g = linkIndex(lv, 'G');
  a.mono[g] = 1;
  Core.setRemote(b, 'h', { ...Core.snapshot(a.chars.h), ...Core.worldSnapshot(a, 'h') });
  assert.equal(b.mono[g], 1);
  Core.setRemote(b, 'h', { x: 10, y: 10, mo: b.mono.map(() => 0), tr: b.tries.map(() => 0) });
  assert.equal(b.mono[g], 1, '작은 값이 와도 줄지 않음');
  Core.setRemote(b, 'h', { x: 10, y: 10, mo: [1e9, 'x'], tr: null });
  assert.ok(b.mono.every((v) => v <= 1), '엉뚱한 값은 무시');
});

// ───────────── 무게 발판과 저울 ─────────────

function weightLevel() {
  return addLevel({
    name: 't', map: ['H.L..d....sss...G.EE', '####################'],
    plates: { d: { need: 3 }, s: 'any' },
    links: { G: { kind: 'gate', scale: 's', wants: 3, pool: [1, 2, 3] }, B: { kind: 'lamp', on: 'd' } },
  });
}

test('무게 발판: 뭉치 2, 나래 1. 무게 3 발판은 둘이 함께 서야 눌린다', () => {
  const lv = weightLevel(), s = solo(lv), d = Core.LEVELS[lv].plates.findIndex((p) => p.id === 'd');
  place(s, 'l', 5, 1); assert.equal(s.st.weight[d], 1); assert.equal(s.st.plates[d], false);
  place(s, 'l', 1, 1); place(s, 'h', 5, 1); assert.equal(s.st.weight[d], 2); assert.equal(s.st.plates[d], false);
  place(s, 'l', 5, 1); assert.equal(s.st.weight[d], 3); assert.equal(s.st.plates[d], true);
});

test('뭉치 머리에 탄 나래의 무게도 뭉치가 선 발판에 더해진다', () => {
  const lv = weightLevel(), s = solo(lv), d = Core.LEVELS[lv].plates.findIndex((p) => p.id === 'd');
  place(s, 'h', 5, 1);
  s.st.chars.l.x = s.st.chars.h.x + 4; s.st.chars.l.y = s.st.chars.h.y - s.st.chars.l.h - 10;
  s.hold('l', {}, (c) => c.on === 'head', 60);
  s.wait(2);
  assert.equal(s.st.weight[d], 3);
});

test('저울: 원하는 무게와 딱 같게 잠깐 서 있어야 한 단계 나아가고, 세 번 맞추면 열린다', () => {
  const lv = weightLevel(), s = solo(lv), g = linkIndex(lv, 'G'), wants = s.st.wants[g];
  assert.equal(wants.length, 3);
  for (let k = 0; k < 3; k++) assert.ok([1, 2, 3].includes(wants[k]) && wants[k] !== wants[k - 1], `원하는 무게 ${wants}`);
  const stand = (w) => { place(s, 'h', w >= 2 ? 11 : 1, 1); place(s, 'l', w % 2 ? 11 : 3, 1); };
  for (let k = 0; k < 3; k++) {
    stand(wants[k] === 3 ? 2 : 3);                              // 일부러 다른 무게 → 진행 없음
    s.wait(Core.HOLD + 20);
    assert.equal(s.st.mono[g], k, '틀린 무게로는 안 나아감');
    stand(wants[k]);
    s.wait(Core.HOLD - 20);
    assert.equal(s.st.mono[g], k, '아직 시간이 모자람');
    s.wait(40);
    assert.equal(s.st.mono[g], k + 1);
  }
  s.step();
  assert.equal(s.st.links[g], true);
});

test('저울이 원하는 무게는 판마다 달라지고 두 기기가 같다', () => {
  const seen = new Set();
  for (let seed = 0; seed < 60; seed++) {
    const w = Core.genWants(seed, 6, 1, 3, [1, 2, 3]);
    assert.deepEqual(w, Core.genWants(seed, 6, 1, 3, [1, 2, 3]));
    assert.ok(w[0] !== w[1] && w[1] !== w[2]);
    seen.add(w.join(''));
  }
  assert.ok(seen.size >= 8, `${seen.size}가지`);
});

// ───────────── 노래(순서 자물쇠) ─────────────

function tuneLevel() {
  return addLevel({
    name: 't', map: ['....α.β.γ.........', '..................', 'H.L...........A.EE', '##################'],
    switches: { α: 'h', β: 'h', γ: 'h' },
    links: { A: { kind: 'gate', seq: 'αβγ', len: 4 } },
    boss: [{ kind: 'meari', gate: 'A' }],
  });
}

test('노래: 같은 블록이 연달아 나오지 않고, 모든 블록이 한 번은 나오며, 판마다 달라진다', () => {
  const seen = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const t = Core.genTune(seed, 7, 0, 3, 4), p = Core.genPitch(seed, 7, 0, 3);
    assert.equal(t.length, 4);
    for (let k = 1; k < 4; k++) assert.notEqual(t[k], t[k - 1]);
    assert.equal(new Set(t).size, 3);
    assert.deepEqual([...p].sort(), [0, 1, 2]);
    seen.add(t.join(''));
  }
  assert.ok(seen.size >= 10, `${seen.size}가지`);
});

test('노래: 순서대로 치면 열리고, 틀리면 처음부터 다시', () => {
  const lv = tuneLevel(), s = solo(lv), a = linkIndex(lv, 'A'), tune = s.st.tunes[a];
  const cols = [4, 6, 8];
  const hit = (k) => { s.go('h', cx(cols[k])); tap(s, 'h'); };
  hit(tune[0]); assert.equal(s.st.seq[a], 1);
  hit(tune[1]); assert.equal(s.st.seq[a], 2);
  const wrong = [0, 1, 2].find((k) => k !== tune[2] && k !== tune[0]);
  hit(wrong); assert.equal(s.st.seq[a], 0, '틀리면 처음으로');
  hit(tune[0]); hit(tune[1]); hit(tune[2]);
  assert.equal(s.st.links[a], false);
  hit(tune[3]); s.step();
  assert.equal(s.st.seq[a], 4);
  assert.equal(s.st.links[a], true);
  hit(wrong); s.step();
  assert.equal(s.st.links[a], true, '다 부른 뒤에는 잘못 쳐도 그대로');
});

test('음 블록은 주인만 칠 수 있고, 진행과 마지막 음이 짝꿍 기기에 전해진다', () => {
  const lv = tuneLevel(), s = solo(lv), a = linkIndex(lv, 'A');
  s.go('l', cx(4)); tap(s, 'l');
  assert.equal(s.st.note.l.n, 0, '나래가 쳐도 소리가 안 남');
  s.go('h', cx([4, 6, 8][s.st.tunes[a][0]])); tap(s, 'h');
  const snap = { ...Core.snapshot(s.st.chars.h), ...Core.worldSnapshot(s.st, 'h') };
  assert.deepEqual(snap.q, [1]);
  const b = Core.newState(lv, s.st.seed);
  Core.setRemote(b, 'h', snap);
  assert.equal(b.seq[a], 1);
  assert.deepEqual(b.note.h, s.st.note.h);
  Core.setRemote(b, 'l', { x: 1, y: 1, q: [3], nt: [0, 5] });
  assert.equal(b.seq[a], 1, '주인이 아닌 쪽이 보낸 진행은 무시');
  Core.setRemote(b, 'h', { x: 1, y: 1, q: [99], nt: [77, -1] });
  assert.equal(b.seq[a], 1, '범위를 벗어난 값은 무시');
});

// ───────────── 추리 자물쇠 ─────────────

test('수수께끼: 두 사람 단서를 합치면 답이 하나뿐이고, 한 사람 단서만으로는 정해지지 않는다', () => {
  for (const n of [3, 4, 5]) {
    const kinds = new Set();
    for (let seed = 0; seed < 150; seed++) {
      for (const tries of [0, 1, 4]) {
        const r = Core.genRiddle(seed, 8, 0, n, tries), m = r.code.reduce((acc, v, k) => acc | (v << k), 0);
        const tag = `n=${n} seed=${seed} tries=${tries}`;
        assert.ok(m > 0 && m < (1 << n) - 1, `${tag}: 전부 켬·전부 끔은 없음`);
        assert.deepEqual(Core.clueSolutions(n, [...r.h, ...r.l]), [m], `${tag}: 합치면 답 하나`);
        assert.ok(r.h.length >= 1 && r.l.length >= 1, `${tag}: 두 사람 모두 단서가 있음`);
        assert.ok(Core.clueSolutions(n, r.h).length > 1, `${tag}: 뭉치 단서만으로는 모름`);
        assert.ok(Core.clueSolutions(n, r.l).length > 1, `${tag}: 나래 단서만으로는 모름`);
        assert.ok(r.h.length <= 3 && r.l.length <= 3, `${tag}: 한 사람 단서는 세 줄까지`);
        for (const c of [...r.h, ...r.l]) { kinds.add(c.t); assert.ok(Core.clueText(c).length >= 5); }
      }
    }
    assert.ok(kinds.size >= 5, `n=${n}: 단서 종류 ${[...kinds]}`);
  }
});

test('수수께끼: 같은 판이면 두 기기의 문제가 같고, 틀린 횟수가 다르면 문제가 달라진다', () => {
  assert.deepEqual(Core.genRiddle(3, 8, 1, 4, 0), Core.genRiddle(3, 8, 1, 4, 0));
  let diff = 0;
  for (let seed = 0; seed < 30; seed++) if (JSON.stringify(Core.genRiddle(seed, 8, 1, 4, 0)) !== JSON.stringify(Core.genRiddle(seed, 8, 1, 4, 1))) diff++;
  assert.ok(diff >= 25, `${diff}/30`);
});

test('수수께끼: 종을 쳤을 때 답이 맞아야 열리고, 틀리면 문제가 바뀌며 짝꿍 기기도 같은 문제로 바뀐다', () => {
  const lv = L(9), s = solo(lv), a = linkIndex(lv, 'A'), bell = Core.LEVELS[lv].links[a].bell;
  const before = JSON.stringify(s.st.clues[a]), code0 = s.st.codes[a].slice();
  assert.equal(s.st.codes[a].length, 3);
  s.go('h', cx(16)); tap(s, 'h');                              // 아무것도 안 켜고 종 → 틀림
  assert.equal(Core.LEVELS[lv].switches[bell].kind, 'bell');
  assert.equal(s.st.tries[a], 1);
  assert.equal(s.st.mono[a], 0);
  assert.notEqual(JSON.stringify(s.st.clues[a]) + s.st.codes[a], before + code0);
  const b = Core.newState(lv, s.st.seed);
  Core.setRemote(b, 'h', { ...Core.snapshot(s.st.chars.h), ...Core.worldSnapshot(s.st, 'h') });
  Core.step(b, {}, { h: 'remote', l: 'local' });
  assert.deepEqual(b.codes[a], s.st.codes[a]);
  assert.deepEqual(b.clues[a], s.st.clues[a]);
  const P = Core.LEVELS[lv].plates.length;
  Core.LEVELS[lv].links[a].code.forEach((sg, k) => { s.st.sw[sg - P] = s.st.codes[a][k]; });
  s.step();
  assert.equal(s.st.links[a], false, '종을 치기 전에는 안 열림');
  tap(s, 'h'); s.step();
  assert.equal(s.st.mono[a], 1);
  assert.equal(s.st.links[a], true);
});

// ───────────── 스테이지 자동 플레이(실제로 깰 수 있는지) ─────────────

function play6(s) {
  const lv = L(6);
  assert.ok(s.go('h', cx(18))); bump(s, 'h', swIndex(lv, '1'));
  assert.ok(s.go('l', cx(21))); bump(s, 'l', swIndex(lv, '2'));
  assert.equal(s.go('h', cx(36), 500), false, '꾸벅이가 깨어 있는 동안은 못 지나감');
  assert.ok(s.go('h', cx(12)), '뭉치가 높은 블록 밑에');
  mount(s); headBump(s, swIndex(lv, '4'));                       // 높은 블록은 뭉치 머리를 밟고
  s.wait(s.settle);
  assert.equal(s.view('h').links[linkIndex(lv, 'G')], true, '꾸벅이가 잠듦');
  assert.ok(s.go('h', cx(40)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(41)), '나래가 출구에');
}

function play7(s) {
  const lv = L(7), g = linkIndex(lv, 'G');
  assert.ok(s.go('l', 13 * T), '나래가 승강기에');
  assert.ok(s.go('h', 9 * T), '뭉치가 넓은 발판에');
  s.hold('l', {}, (c, st) => st.lifts[0].y === 8 * T && feet(c) === 8 * T, 600);
  assert.ok(s.go('l', cx(15)), '나래가 위쪽 땅에');
  assert.ok(s.go('h', 13 * T), '뭉치가 승강기 자리에');
  s.hold('h', {}, (c, st) => st.lifts[0].y === 14 * T, 600);
  s.wait(s.settle);
  assert.ok(s.go('l', cx(17)), '나래가 위쪽 발판에');
  s.hold('h', {}, (c, st) => st.lifts[0].y === 8 * T && feet(c) === 8 * T, 600);
  assert.ok(s.go('h', cx(15)), '뭉치도 위쪽 땅에');
  assert.equal(s.go('h', cx(30), 400), false, '다리가 없으면 못 건넘');
  assert.ok(s.go('h', cx(21))); assert.ok(s.go('l', cx(21)));    // 무게 3 발판: 둘이 함께
  s.wait(s.settle);
  assert.equal(s.view('h').links[linkIndex(lv, 'B')], true, '다리가 놓임');
  assert.ok(s.go('h', cx(38)), '뭉치가 다리를 건넘');
  assert.ok(s.go('l', cx(39)), '나래가 다리를 건넘');
  const wants = s.view('h').wants[g];
  assert.deepEqual(wants, s.view('l').wants[g]);
  wants.forEach((w, k) => {                                      // 저울: 딱 맞는 무게를 세 번
    assert.ok(s.go('h', w >= 2 ? cx(42) : cx(38)));
    assert.ok(s.go('l', w % 2 ? cx(42) : cx(39)));
    s.hold('h', {}, (c, st) => st.mono[g] > k, 400);
    s.wait(s.settle);
  });
  assert.ok(s.go('h', cx(52)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(53)), '나래가 출구에');
}

/** 노래 한 곡을 친다: cols = 음 블록이 놓인 칸(블록 순서대로). */
function sing(s, role, li, cols) {
  for (const k of s.view(role).tunes[li]) { assert.ok(s.go(role, cx(cols[k]))); tap(s, role); }
  assert.equal(s.view(role).seq[li], Core.LEVELS[s.view(role).lv].links[li].len, '노래를 끝까지 침');
}

function play8(s) {
  const lv = L(8);
  sing(s, 'h', linkIndex(lv, 'A'), [9, 12, 15]);
  assert.ok(s.go('h', cx(23)), '뭉치가 아기 메아리를 지남');
  assert.ok(s.go('l', cx(24)), '나래가 아기 메아리를 지남');
  sing(s, 'l', linkIndex(lv, 'G'), [28, 31, 34, 37]);
  assert.ok(s.go('h', cx(47)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(48)), '나래가 출구에');
}

/** 추리 자물쇠를 답대로 맞추고 종을 친다: ids = 블록 글자(조합 순서대로), cols = 그 블록들의 칸. */
function answer(s, lv, linkId, ids, cols, bellCol, ringer) {
  const li = linkIndex(lv, linkId), Lv = Core.LEVELS[lv];
  [...ids].forEach((id, k) => {
    const si = swIndex(lv, id), owner = Lv.switches[si].owner;
    if (s.view(owner).sw[si] === s.view(owner).codes[li][k]) return;
    assert.ok(s.go(owner, cx(cols[k]))); bump(s, owner, si);
  });
  assert.ok(s.go(ringer, cx(bellCol))); tap(s, ringer);
  s.wait(s.settle);
  assert.equal(s.view('h').mono[li], 1, '수수께끼를 맞힘');
}

function play9(s) {
  const lv = L(9);
  answer(s, lv, 'A', '123', [9, 11, 13], 16, 'h');
  assert.ok(s.go('h', cx(23)), '뭉치가 아기 부엉이를 지남');
  assert.ok(s.go('l', cx(24)), '나래가 아기 부엉이를 지남');
  answer(s, lv, 'G', '4567', [28, 30, 32, 34], 37, 'l');
  assert.ok(s.go('h', cx(48)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(49)), '나래가 출구에');
}

function play10(s) {
  const lv = L(10);
  assert.ok(s.go('h', cx(13))); mount(s); headBump(s, swIndex(lv, '4'));   // 꾸벅이: 1·3·4번(4번은 높은 블록)
  assert.ok(s.go('l', cx(10)), '나래가 머리에서 내려옴(업고는 못 뛰므로)');
  assert.ok(s.go('h', cx(17))); bump(s, 'h', swIndex(lv, '1'));
  assert.ok(s.go('h', cx(23))); bump(s, 'h', swIndex(lv, '3'));
  s.wait(s.settle);
  assert.ok(s.go('h', cx(34)), '뭉치가 꾸벅이를 지남');
  assert.ok(s.go('l', cx(35)), '나래가 꾸벅이를 지남');
  sing(s, 'h', linkIndex(lv, 'M'), [37, 39, 41, 43]);            // 메아리: 한 곡씩 번갈아
  assert.equal(s.go('h', cx(62), 500), false, '한 곡만으로는 안 비켜 줌');
  sing(s, 'l', linkIndex(lv, 'N'), [47, 49, 51, 53]);
  s.wait(s.settle);
  assert.ok(s.go('h', cx(62)), '뭉치가 메아리를 지남');
  assert.ok(s.go('l', cx(63)), '나래가 메아리를 지남');
  answer(s, lv, 'G', '6789ι', [65, 67, 69, 71, 73], 76, 'l');     // 부엉 선생: 블록 다섯
  assert.ok(s.go('h', cx(86)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(87)), '나래가 출구에');
}

const PLAYS = { 6: play6, 7: play7, 8: play8, 9: play9, 10: play10 };

for (const [no, play] of Object.entries(PLAYS)) {
  test(`스테이지 ${no}: 한 기기에서 번갈아 조작해 클리어`, () => {
    const s = solo(L(+no));
    play(s);
    assert.equal(s.st.cleared, true);
  });
}

test('문제가 달라져도(순번 20가지) 6~10스테이지를 깬다', () => {
  for (const [no, play] of Object.entries(PLAYS)) {
    for (let seed = 0; seed < 20; seed++) {
      const s = solo(L(+no), seed);
      try { play(s); } catch (e) { e.message = `스테이지 ${no} seed ${seed}: ${e.message}`; throw e; }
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

test('6스테이지 높은 블록은 나래 혼자 뛰어서는 못 친다', () => {
  const s = solo(L(6)), si = swIndex(L(6), '4');
  place(s, 'l', 12, 11);
  for (let i = 0; i < 30; i++) s.step({ l: { j: true } });
  s.hold('l', {}, (c) => c.g, 300);
  assert.equal(s.st.sw[si], false);
});

test('7스테이지: 위쪽 땅은 혼자서는 못 오르고, 다리 없는 구덩이는 나래도 날아서 못 건넌다', () => {
  const s = solo(L(7));
  assert.equal(s.go('l', cx(15), 500), false, '나래 혼자 못 오름');
  place(s, 'l', 24, 8);
  s.hold('l', { r: true }, (c) => mid(c) >= 26 * T - 6, 300);
  s.step({ l: { r: true, j: true } });
  let fell = false;
  for (let i = 0; i < 900 && !fell; i++) fell = s.step({ l: { r: true, j: true } }).includes('fall:l');
  assert.equal(fell, true);
});
