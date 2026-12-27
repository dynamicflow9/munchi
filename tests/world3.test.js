/**
 * 11~15스테이지(달그락 창고) 테스트: 상자·아이템·어둠 규칙 + 스테이지 자동 플레이.
 * 실행: node --test tests/world3.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  Core, T, cx, mid, feet, solo, duo, bump, hopTo, place, tap, addLevel, swIndex, linkIndex,
} = require('./helpers.js');

const L = (n) => n - 1;   // 스테이지 번호(1부터) → 내부 번호

// ───────────── 자동 플레이용 동작 ─────────────

/** 뭉치가 상자 k를 targetTx 칸까지 민다(상자 왼쪽에 있으면 오른쪽으로, 오른쪽에 있으면 왼쪽으로). */
function pushTo(s, k, targetTx) {
  const crate = () => s.view('h').crates[k];
  const dir = targetTx > crate().tx ? 'r' : 'l';
  // 상자 뒤쪽(미는 방향의 반대편)에 서야 한다. 반대편에 있으면 뛰어넘는다(walk가 막히면 뛰는 것을 이용)
  const behind = dir === 'r' ? crate().tx * T - 20 : (crate().tx + 1) * T + 20;
  assert.ok(s.go('h', behind), `뭉치가 상자 ${k} 뒤로`);
  s.hold('h', { [dir]: true }, (c, st) => st.crates[k].tx === targetTx && st.crates[k].ty < Core.LEVELS[st.lv].h, 900);
  s.wait(s.settle + 12);
  assert.equal(crate().tx, targetTx, `상자 ${k}가 ${targetTx}칸에`);
}
/** 아이템 i가 있는 곳에서 줍기 버튼을 눌러 줍는다(col = 서 있을 칸. 생략하면 지금 자리). */
function pick(s, role, i, col) {
  if (col != null) assert.ok(s.go(role, cx(col)), `${role}가 ${col}칸으로`);
  assert.equal(Core.canPick(s.view(role), role), i, `${role}가 아이템 ${i}를 주울 수 있는 자리`);
  s.step({ [role]: { d: true } });
  s.step({ [role]: {} });
  assert.ok(holds(s, role, i), `${role}가 아이템 ${i}를 듦`);
}
/** 놓기 버튼을 눌러 들고 있던 것을 내려놓는다. */
function drop(s, role) {
  const before = Core.heldIndex(s.view(role), role);
  assert.ok(before >= 0, `${role}가 든 것이 없음`);
  s.step({ [role]: { d: true } });
  s.step({ [role]: {} });
  s.wait(s.settle);
  assert.equal(Core.heldIndex(s.view(role), role), -1, '내려놓음');
  return before;
}
/** 그 캐릭터가 아이템 i를 들고 있나(두 기기 모두에서). */
function holds(s, role, i) {
  s.wait(s.settle);
  return s.view('h').items[i].holder === role && s.view('l').items[i].holder === role;
}
/** 뛰어서(점프를 꾹 눌러 천천히 내려오며) 틈을 건넌다. */
function glideTo(s, role, fromX, toX, feetY) {
  assert.ok(s.go(role, fromX), `${role}가 도약 자리 ${fromX}에`);
  hopTo(s, role, toX, feetY);
}

// ───────────── 상자 ─────────────

function crateLevel() {
  return addLevel({
    name: 't',
    map: ['....................', 'H.L..^.$..a.^.....EE', '####################'],
    plates: { a: 'h' }, links: { X: { kind: 'lamp', on: 'a' } },
  });
}

test('상자: 뭉치가 계속 걸으면 한 칸씩 밀리고, 나래는 못 민다', () => {
  const lv = crateLevel(), s = solo(lv);
  s.go('l', 7 * T - 12);
  for (let i = 0; i < 90; i++) s.step({ l: { r: true } });
  assert.equal(s.st.crates[0].tx, 7, '나래가 밀어도 그대로');
  assert.ok(mid(s.st.chars.l) < 7 * T, '나래는 상자에 막힘');
  s.go('l', cx(2));
  pushTo(s, 0, 9);
  assert.equal(s.st.crates[0].tx, 9);
});

test('상자: 말뚝은 상자만 막고 캐릭터는 지나간다. 발판 위의 상자는 발판을 누른다(무게 2)', () => {
  const lv = crateLevel(), s = solo(lv), a = 0;
  pushTo(s, 0, 10);
  s.wait(3);
  assert.equal(s.st.plates[a], true, '무거운 발판이 상자에 눌림');
  assert.equal(s.st.weight[a], Core.CRATE_W);
  pushTo(s, 0, 11);
  for (let i = 0; i < 120; i++) s.step({ h: { r: true } });
  assert.equal(s.st.crates[0].tx, 11, '말뚝(12칸) 앞에서 멈춤');
  assert.ok(s.go('h', cx(14)), '뭉치는 상자를 뛰어넘고 말뚝을 지나감');
  pushTo(s, 0, 8);                                              // 반대쪽에서 되밀 수 있다
  for (let i = 0; i < 300; i++) s.step({ h: { l: true } });
  assert.equal(s.st.crates[0].tx, 6, '왼쪽 말뚝(5칸) 앞에서 멈춤');
});

test('발판 위 상자를 딛고 선 사람의 무게도 발판에 실린다', () => {
  const lv = addLevel({
    name: 't', map: ['....................', 'H.L..^.$..ss^.....EE', '####################'],
    plates: { s: 'any' }, links: { G: { kind: 'lamp', scale: 's', wants: 1, pool: [5] } },
  });
  const s = solo(lv);
  pushTo(s, 0, 10); s.wait(3);
  assert.equal(s.st.weight[0], 2);
  place(s, 'l', 10, 1); s.wait(8);
  assert.equal(feet(s.st.chars.l), 1 * T, '나래가 상자 위에');
  assert.equal(s.st.weight[0], 3);
  place(s, 'h', 11, 2); s.wait(3);
  assert.equal(s.st.weight[0], 5);
});

test('상자: 딛고 올라설 수 있고, 나래가 올라타 있으면 못 민다', () => {
  const lv = crateLevel(), s = solo(lv);
  place(s, 'l', 7, 1);
  s.wait(10);
  assert.equal(feet(s.st.chars.l), 1 * T, '나래가 상자 위에 섬');
  s.go('h', 7 * T - 20);
  let no = false;
  for (let i = 0; i < 120; i++) no = s.step({ h: { r: true } }).some((e) => e.startsWith('pushno')) || no;
  assert.equal(s.st.crates[0].tx, 7);
  assert.equal(no, true, '못 민다는 신호가 나옴');
});

test('상자: 받칠 것이 없으면 떨어지고, 지도 밖으로 떨어지면 제자리로 돌아온다', () => {
  const lv = addLevel({ name: 't', map: ['H.L.$.....EE', '######.#####', '######.#####', '############'] });
  const s = solo(lv);
  pushTo(s, 0, 6);
  s.wait(40);
  assert.deepEqual([s.st.crates[0].tx, s.st.crates[0].ty], [6, 2], '구덩이 바닥까지 떨어짐');
  const lv2 = addLevel({ name: 't', map: ['H.L.$.....EE', '######.#####'] });
  const s2 = solo(lv2);
  let home = false;
  s2.go('h', 4 * T - 20);
  for (let i = 0; i < 400 && !home; i++) home = s2.step({ h: { r: s2.st.crates[0].tx < 6 } }).some((e) => e.startsWith('cratehome'));
  assert.equal(home, true);
  assert.deepEqual([s2.st.crates[0].tx, s2.st.crates[0].ty], [4, 0], '제자리로');
});

test('상자 위치는 뭉치 쪽 기기가 정해 짝꿍 기기에 전한다', () => {
  const lv = crateLevel(), a = Core.newState(lv, 1), b = Core.newState(lv, 1);
  a.crates[0].tx = 9;
  const snap = { ...Core.snapshot(a.chars.h), ...Core.worldSnapshot(a, 'h') };
  assert.deepEqual(snap.cr, [9, 1]);
  Core.setRemote(b, 'h', snap);
  assert.equal(b.crates[0].tx, 9);
  Core.setRemote(b, 'l', { x: 1, y: 1, cr: [3, 1] });
  assert.equal(b.crates[0].tx, 9, '나래 쪽이 보낸 상자 위치는 무시');
  Core.setRemote(b, 'h', { x: 1, y: 1, cr: [999, 'x'] });
  assert.equal(b.crates[0].tx, 9, '엉뚱한 값은 무시');
  assert.equal(Core.worldSnapshot(a, 'l').cr, undefined);
});

// ───────────── 아이템 ─────────────

function itemLevel() {
  return addLevel({
    name: 't',
    map: [...new Array(5).fill('.............#......'), '.............K......', 'H.L.......a..K....EE', '####################'],
    plates: { a: 'h' },
    links: { K: { kind: 'gate', key: true }, X: { kind: 'lamp', on: 'a' } },
    items: [{ kind: 'key', tx: 5, ty: 6, opens: 'K' }, { kind: 'stone', tx: 7, ty: 6 }, { kind: 'feather', tx: 8, ty: 6, only: 'h' }],
  });
}

test('아이템: 줍기 버튼으로 줍고, 한 번에 하나만 들며, 같은 버튼으로 내려놓는다', () => {
  const s = solo(itemLevel());
  s.go('l', cx(5)); s.go('l', cx(9)); s.go('l', cx(5));
  assert.equal(s.st.items[0].holder, null, '지나가기만 해서는 줍지 않음');
  pick(s, 'l', 0);
  s.go('l', cx(7));
  s.step({ l: { d: true } }); s.step({ l: {} });               // 손이 차 있을 때 누르면 줍는 게 아니라 내려놓는다
  assert.equal(s.st.items[0].holder, null);
  assert.equal(s.st.items[1].holder, null);
  assert.ok(Math.abs(s.st.items[0].x - mid(s.st.chars.l)) < 2, '발밑에 놓임');
  assert.equal(Core.canPick(s.st, 'l'), 1, '겹쳐 있으면 방금 내려놓은 것 말고 다른 것을 먼저 줍는다');
  pick(s, 'l', 1);
  assert.equal(drop(s, 'l'), 1);
});

test('아이템: 주인이 정해진 것은 그 사람만 든다', () => {
  const s = solo(itemLevel());
  s.go('l', cx(8) + 8);
  assert.equal(Core.canPick(s.st, 'l'), -1, '나래는 뭉치 것을 못 주움');
  s.go('h', cx(8) + 8);
  assert.equal(Core.canPick(s.st, 'h'), 2);
});

test('열쇠: 문에 대면 열리고 사라진다. 열쇠 없이는 못 지나간다', () => {
  const s = solo(itemLevel()), k = linkIndex(s.st.lv, 'K');
  assert.equal(s.go('h', cx(15), 500), false);
  pick(s, 'l', 0, 5);
  assert.ok(s.go('l', cx(15)), '열쇠를 든 나래가 문을 지남');
  assert.equal(s.st.items[0].used, true);
  assert.equal(s.st.items[0].holder, null);
  assert.equal(s.st.links[k], true);
  assert.ok(s.go('h', cx(15)), '열린 문은 뭉치도 지남');
});

test('돌: 든 사람이 무거워져 무거운 발판을 누르고, 낮게 뛰며, 날지 못한다. 내려놓아도 발판을 누른다', () => {
  const lv = itemLevel(), s = solo(lv);
  place(s, 'l', 10, 7); s.wait(3);
  assert.equal(s.st.plates[0], false, '맨몸의 나래는 무거운 발판을 못 누름');
  pick(s, 'l', 1, 7);
  s.go('l', cx(10)); s.wait(3);
  assert.equal(s.st.plates[0], true);
  assert.equal(s.st.weight[0], Core.WEIGHT.l + Core.STONE_W);
  const jump = (role) => {
    const c = s.st.chars[role], y0 = c.y; let top = y0;
    for (let i = 0; i < 80; i++) { s.step({ [role]: { j: i < 30 } }); top = Math.min(top, c.y); }
    return y0 - top;
  };
  const heavy = jump('l');
  assert.ok(heavy > 2 * T && heavy < 3 * T, `돌을 든 나래의 점프 ${heavy.toFixed(0)}px은 2칸과 3칸 사이`);
  drop(s, 'l'); s.wait(3);
  assert.equal(s.st.plates[0], true, '놓인 돌이 발판을 누름');
  s.go('l', cx(7)); s.wait(3);
  assert.equal(s.st.plates[0], true);
  assert.ok(jump('l') > 3 * T, '돌을 내려놓으면 다시 높이 뜀');
});

test('깃털: 든 뭉치는 천천히 내려와 4칸 틈을 건넌다(깃털 없이는 못 건넘)', () => {
  const lv = addLevel({
    name: 't', map: ['....................', 'H.L.................', '########....######EE', '########....########'],
    items: [{ kind: 'feather', tx: 5, ty: 1 }],
  });
  const fly = (withFeather) => {
    const s = solo(lv), c = s.st.chars.h;
    if (withFeather) pick(s, 'h', 0, 5);
    s.hold('h', { r: true }, () => mid(c) >= 8 * T - 4, 300);
    s.step({ h: { r: true, j: true } });
    let fell = false;
    for (let i = 0; i < 600; i++) { if (s.step({ h: { r: true, j: true } }).includes('fall:h')) { fell = true; break; } if (c.g) break; }
    return !fell && mid(c) > 12 * T;
  };
  assert.equal(fly(false), false);
  assert.equal(fly(true), true);
});

test('아이템 맞추기: 바뀐 횟수가 큰 쪽을 따르고, 같은 순간에 둘이 주우면 뭉치가 가진다', () => {
  const lv = itemLevel(), a = Core.newState(lv, 1), b = Core.newState(lv, 1);
  const send = (from, to, role) => Core.setRemote(to, role, { ...Core.snapshot(from.chars[role]), ...Core.worldSnapshot(from, role) });
  a.items[0].holder = 'h'; a.items[0].v = 1;                     // 같은 순간에 둘 다 주움
  b.items[0].holder = 'l'; b.items[0].v = 1;
  send(a, b, 'h'); send(b, a, 'l');
  assert.equal(a.items[0].holder, 'h');
  assert.equal(b.items[0].holder, 'h', '나래 쪽 기기가 양보');
  b.items[1].holder = 'l'; b.items[1].v = 1;                     // 나래가 돌을 주움 → 뭉치 기기에 반영
  send(b, a, 'l');
  assert.equal(a.items[1].holder, 'l');
  a.items[0].holder = null; a.items[0].x = 123; a.items[0].y = 64; a.items[0].v = 2;   // 뭉치가 내려놓음
  send(a, b, 'h');
  assert.deepEqual([b.items[0].holder, b.items[0].x, b.items[0].y], [null, 123, 64]);
  Core.setRemote(b, 'h', { x: 1, y: 1, it: [[9, 'x', 0, 5], [1, 0, 0, 0], null] });
  assert.equal(b.items[0].holder, null, '엉뚱한 값·옛 값은 무시');
  assert.equal(b.items[1].holder, 'l');
});

test('빛꽃: 등불이 가까이 있는 동안만 켜진다(들고 있든 내려놓았든)', () => {
  const lv = addLevel({
    name: 't', map: ['....................', 'H.L.......f..A....EE', '####################'],
    plates: { f: { light: 3 } }, links: { A: { kind: 'gate', on: 'f' } },
    items: [{ kind: 'lantern', tx: 4, ty: 1 }],
  });
  const s = solo(lv);
  s.wait(3); assert.equal(s.st.plates[0], false);
  pick(s, 'l', 0, 4); s.go('l', cx(9)); s.wait(3);
  assert.equal(s.st.plates[0], true, '등불을 들고 다가가면 켜짐');
  drop(s, 'l'); s.go('l', cx(15));
  assert.equal(s.st.plates[0], true, '내려놓아도 켜져 있음');
  pick(s, 'l', 0, 9); s.go('l', cx(2)); s.wait(3);
  assert.equal(s.st.plates[0], false, '등불을 들고 멀어지면 꺼짐');
});

// ───────────── 진짜 열쇠 고르기 ─────────────

test('진짜 열쇠: 두 사람 단서를 합치면 하나로 정해지고, 한 사람 단서만으로는 정해지지 않는다', () => {
  for (const n of [3, 4]) {
    const kinds = new Set(), answers = new Set();
    for (let seed = 0; seed < 150; seed++) {
      for (const tries of [0, 1, 3]) {
        const r = Core.genPick(seed, 11, 2, n, tries), tag = `n=${n} seed=${seed} tries=${tries}`;
        assert.deepEqual(Core.pickSolutions(n, [...r.h, ...r.l]), [r.answer], `${tag}: 합치면 하나`);
        assert.ok(r.h.length >= 1 && r.l.length >= 1, `${tag}: 둘 다 단서가 있음`);
        assert.ok(Core.pickSolutions(n, r.h).length > 1 && Core.pickSolutions(n, r.l).length > 1, `${tag}: 혼자서는 모름`);
        for (const c of [...r.h, ...r.l]) { kinds.add(c.t); assert.ok(Core.clueText(c).length >= 5); }
        answers.add(r.answer);
      }
    }
    assert.equal(answers.size, n, '모든 열쇠가 진짜가 될 수 있음');
    assert.ok(kinds.size >= 4, `단서 종류 ${[...kinds]}`);
  }
});

test('진짜 열쇠: 가짜를 대면 제자리로 돌아가고 문제가 바뀐다. 진짜를 대면 열린다', () => {
  const lv = L(15), s = solo(lv), k = linkIndex(lv, 'K');
  const keyOf = (n) => Core.LEVELS[lv].items.findIndex((it) => it.opens === k && it.n === n);
  const answer0 = s.st.picks[k], wrong = (answer0 + 1) % 3 === 1 ? (answer0 + 2) % 3 : (answer0 + 1) % 3;   // 턱 위의 ②번(1)은 피한다
  const col = [10, 14, 18];
  pick(s, 'h', keyOf(wrong), col[wrong]);
  s.go('h', cx(21), 400);
  assert.equal(s.st.tries[k], 1, '틀린 횟수가 늚');
  assert.equal(s.st.items[keyOf(wrong)].holder, null);
  assert.equal(s.st.items[keyOf(wrong)].x, Core.LEVELS[lv].items[keyOf(wrong)].x, '가짜 열쇠는 제자리로');
  assert.equal(s.st.links[k], false);
});

// ───────────── 스테이지 자동 플레이 ─────────────

/** 저울: 원하는 무게를 차례로 맞춘다. arrange(w, k)가 그 무게가 되도록 세워 놓는다. */
function weigh(s, lv, linkId, arrange) {
  const g = linkIndex(lv, linkId), wants = s.view('h').wants[g];
  assert.deepEqual(wants, s.view('l').wants[g]);
  wants.forEach((w, k) => {
    arrange(w);
    s.hold('h', {}, (c, st) => st.mono[g] > k, 500);
    s.wait(s.settle);
  });
}

function play11(s) {
  const lv = L(11);
  pushTo(s, 1, 12);                                              // 상자로 발판을 눌러 둔다
  s.wait(s.settle);
  assert.ok(s.go('h', cx(19)), '뭉치가 열린 문을 지남');
  assert.ok(s.go('l', cx(20)), '나래가 열린 문을 지남');
  assert.equal(s.go('h', cx(27), 300), false, '높은 턱은 뭉치 혼자 못 오름');
  assert.ok(s.go('h', cx(19)));
  pushTo(s, 2, 25);                                              // 상자를 턱 옆에 붙여 딛고 오른다
  assert.ok(s.go('h', 25 * T - 20));
  hopTo(s, 'h', cx(25), 10 * T);
  hopTo(s, 'h', cx(27), 8 * T);
  assert.ok(s.go('l', cx(28)), '나래는 혼자 오름');
  // 묵직이: 상자(2)를 저울(34~37칸)에 올리거나 내려서 맞춘다
  weigh(s, lv, 'G', (w) => {                                     // 둘은 서로 다른 자리에 선다(나래가 뭉치 머리에 올라타면 뭉치가 못 뛰므로)
    const crateOn = s.view('h').crates[0].tx >= 34;
    if (w >= 4 && !crateOn) { assert.ok(s.go('l', cx(28))); pushTo(s, 0, 34); }
    if (w === 1 && crateOn) { assert.ok(s.go('l', cx(28))); pushTo(s, 0, 33); }
    const c = s.view('h').crates[0].tx >= 34 ? 2 : 0, rest = w - c;
    assert.ok(s.go('l', cx(28)));
    assert.ok(s.go('h', rest >= 2 ? cx(37) : cx(31)));
    assert.ok(s.go('l', rest % 2 ? cx(35) : cx(28)));
  });
  assert.ok(s.go('h', cx(46)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(47)), '나래가 출구에');
}

function play12(s) {
  const lv = L(12), K = linkIndex(lv, 'K'), G = linkIndex(lv, 'G');
  assert.ok(s.go('l', cx(8) - 6));
  for (let i = 0; i < 60; i++) s.step({ l: { r: true } });
  assert.ok(mid(s.chars.l) < 9 * T, '굴은 상자에 막혀 나래가 못 들어감');
  assert.ok(s.go('l', cx(6)));
  pushTo(s, 0, 12);                                              // 굴 속 상자를 끝까지 밀면 구덩이에 들어간다
  s.wait(30 + s.settle);
  assert.equal(s.view('h').crates[0].ty, 11, '상자가 구덩이를 메움');
  pick(s, 'h', 0, 11);                                           // 굴 속 열쇠
  assert.ok(s.go('h', cx(6)), '굴 밖으로');
  assert.ok(s.go('h', 9 * T - 20));
  hopTo(s, 'h', cx(10), 9 * T);                                  // 굴 입구 앞에서 굴 위로 뛰어오른다
  assert.ok(s.go('h', cx(17)), '턱을 넘어 틈 앞까지');
  drop(s, 'h');
  assert.ok(s.go('h', cx(15)));
  assert.ok(s.go('l', 9 * T - 20));
  hopTo(s, 'l', cx(10), 9 * T);                                  // 나래도 굴 위로 넘어간다
  pick(s, 'l', 0, 17);                                           // 열쇠가 나래에게 넘어감
  glideTo(s, 'l', 19 * T - 8, cx(25), 11 * T);                   // 날아서 건넘
  assert.ok(s.go('l', cx(29)), '자물쇠를 열고 지남');
  s.wait(s.settle);
  assert.equal(s.view('h').links[K], true);
  assert.equal(s.view('h').links[linkIndex(lv, 'B')], true, '다리가 놓임');
  assert.ok(s.go('h', cx(30)), '뭉치가 다리를 건넘');
  const n = s.view('h').picks[G], owner = n % 2 === 0 ? 'h' : 'l';   // ①③은 뭉치, ②④는 나래
  assert.equal(s.view('l').picks[G], n);
  pick(s, owner, 1 + n, [33, 35, 37, 39][n]);                    // 진짜 열쇠
  assert.ok(s.go(owner, cx(49)), '진짜 열쇠로 부엉 선생을 지남');
  s.wait(s.settle);
  assert.ok(s.go(owner === 'h' ? 'l' : 'h', cx(49)));
  assert.ok(s.go('h', cx(51)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(52)), '나래가 출구에');
}

function play13(s) {
  const lv = L(13), B = linkIndex(lv, 'B');
  assert.equal(s.go('h', cx(18), 400), false, '빛이 없으면 첫 문이 닫혀 있음');
  pick(s, 'l', 0, 7);                                            // 등불
  assert.ok(s.go('l', cx(14)));
  assert.ok(s.go('h', cx(18)), '등불이 빛꽃 곁에 있는 동안 뭉치가 지남');
  assert.ok(s.go('l', cx(19)), '나래도 등불을 든 채 지남');
  const code = s.view('h').codes[B];                             // (턱 위 벽에서 읽은) 조합대로
  [[28, '1', 'h'], [30, '2', 'l'], [32, '3', 'h']].forEach(([col, id, who], k) => {
    if (!code[k]) return;
    assert.ok(s.go(who, cx(col))); bump(s, who, swIndex(lv, id));
  });
  assert.ok(s.go('h', cx(38)), '뭉치가 조합 문을 지남');
  assert.ok(s.go('l', cx(39)), '나래가 조합 문을 지남');
  assert.ok(s.go('l', cx(45))); bump(s, 'l', swIndex(lv, '5'));  // 꾸벅이: 5·6번
  assert.ok(s.go('h', cx(48))); bump(s, 'h', swIndex(lv, '6'));
  s.wait(s.settle);
  assert.ok(s.go('h', cx(60)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(61)), '나래가 출구에');
}

/** 노래 한 곡을 친다. */
function sing(s, role, li, cols) {
  for (const k of s.view(role).tunes[li]) { assert.ok(s.go(role, cx(cols[k]))); tap(s, role); }
  assert.equal(s.view(role).seq[li], Core.LEVELS[s.view(role).lv].links[li].len, '노래를 끝까지 침');
}

function play14(s) {
  const lv = L(14);
  glideTo(s, 'l', 20 * T - 8, cx(24) + 6, 11 * T);                // 나래가 날아가 깃털을 가져온다
  assert.ok(s.go('l', 26 * T - 14));
  hopTo(s, 'l', cx(27), 8 * T, true);                            // 선반 옆에서 뛰어올라 선반 위로
  pick(s, 'l', 1);                                               // 깃털
  assert.ok(s.go('l', 26 * T - 14));
  s.wait(6);
  glideTo(s, 'l', 24 * T + 8, cx(18), 11 * T);
  assert.ok(s.go('l', cx(17)));
  drop(s, 'l');
  assert.ok(s.go('l', cx(3)));
  pushTo(s, 0, 12);                                              // 뭉치가 상자를 선반 옆에 붙여 둔다
  pick(s, 'h', 1, 17);                                           // 깃털이 뭉치에게 넘어감
  glideTo(s, 'h', 20 * T - 10, cx(25), 11 * T);                  // 깃털을 든 뭉치가 틈을 건넌다
  assert.ok(s.go('h', cx(31)), '뭉치가 오른쪽 넓은 발판에');
  pick(s, 'l', 0, 5);                                            // 돌
  assert.ok(s.go('l', 12 * T - 12));
  hopTo(s, 'l', cx(12), 10 * T);                                 // 상자를 딛고
  hopTo(s, 'l', cx(14), 8 * T, true);                            // 선반 위로
  assert.ok(s.go('l', cx(14)), '선반 위 발판으로');
  s.wait(s.settle);
  assert.equal(s.view('h').links[linkIndex(lv, 'D')], true, '두 발판이 함께 눌려 문이 열림');
  drop(s, 'l');
  assert.ok(s.go('l', 16 * T - 8));
  s.wait(4);
  glideTo(s, 'l', 20 * T - 8, cx(25), 11 * T);
  assert.ok(s.go('h', cx(38)), '뭉치가 문을 지남');
  assert.ok(s.go('l', cx(39)), '나래가 문을 지남');
  sing(s, 'h', linkIndex(lv, 'M'), [42, 44, 46]);
  sing(s, 'l', linkIndex(lv, 'N'), [49, 51, 53]);
  s.wait(s.settle);
  assert.ok(s.go('h', cx(62)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(63)), '나래가 출구에');
}

function play15(s) {
  const lv = L(15), K = linkIndex(lv, 'K'), items = Core.LEVELS[lv].items;
  const n = s.view('h').picks[K], key = items.findIndex((it) => it.opens === K && it.n === n);
  if (n === 1) {                                                 // ②번은 높은 턱 위: 나래가 가져온다
    assert.ok(s.go('l', 13 * T - 12));
    hopTo(s, 'l', cx(14), 8 * T, true);
    pick(s, 'l', key);
    assert.ok(s.go('l', cx(23)), '나래가 진짜 열쇠로 문을 지남');
    assert.ok(s.go('h', cx(23)));
  } else {
    pick(s, 'h', key, [10, 14, 18][n]);
    assert.ok(s.go('h', cx(23)), '뭉치가 진짜 열쇠로 문을 지남');
    assert.ok(s.go('l', cx(23)));
  }
  s.wait(s.settle);
  assert.equal(s.view('l').mono[K], 1);
  pushTo(s, 0, 33);                                              // 상자(2)를 저울 위에 올려 둔다
  const stone = items.findIndex((it) => it.kind === 'stone');
  weigh(s, lv, 'G', (w) => {                                     // 상자 2 + 뭉치 2(돌을 들면 4) + 나래 1
    const rest = w - 2, hasStone = s.view('h').items[stone].holder === 'h';
    if (rest >= 4 && !hasStone) pick(s, 'h', stone, 24);
    if (rest < 4 && hasStone) { assert.ok(s.go('h', cx(24))); drop(s, 'h'); }
    const hw = rest >= 4 ? 4 : (rest >= 2 ? 2 : 0);
    assert.ok(s.go('h', hw ? cx(35) : cx(29)));
    assert.ok(s.go('l', rest - hw ? cx(31) : cx(27)));
  });
  assert.ok(s.go('h', cx(45)), '뭉치가 출구에');
  assert.ok(s.go('l', cx(46)), '나래가 출구에');
}

const PLAYS = { 11: play11, 12: play12, 13: play13, 14: play14, 15: play15 };

for (const [no, play] of Object.entries(PLAYS)) {
  test(`스테이지 ${no}: 한 기기에서 번갈아 조작해 클리어`, () => {
    const s = solo(L(+no));
    play(s);
    assert.equal(s.st.cleared, true);
  });
}

test('문제가 달라져도(순번 20가지) 11~15스테이지를 깬다', () => {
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

test('13스테이지 꾸벅이: 눈을 모두 감기는 조합은 5·6번 하나뿐이다', () => {
  const lv = L(13), Lv = Core.LEVELS[lv], P = Lv.plates.length;
  const eyes = [...'PQRS'].map((id) => Lv.links[linkIndex(lv, id)]), sws = [...'4567'].map((id) => swIndex(lv, id));
  const sols = [];
  for (let m = 0; m < 16; m++) {
    const on = (sg) => { const k = sws.indexOf(sg - P); return k >= 0 && !!((m >> k) & 1); };
    if (eyes.every((e) => e.xor.filter(on).length % 2 === 1)) sols.push(m);
  }
  assert.deepEqual(sols, [0b0110]);
});

test('14스테이지: 깃털 없는 뭉치는 틈을 못 건너고, 돌을 든 나래는 상자 없이 턱에 못 오른다', () => {
  const s = solo(L(14));
  assert.equal(s.go('h', cx(25), 600), false);
  pick(s, 'l', 0, 5);
  assert.ok(s.go('l', 13 * T - 12));
  let up = false;
  for (let i = 0; i < 90; i++) { s.step({ l: { j: i < 40, r: i > 12 } }); up = up || (s.st.chars.l.g && feet(s.st.chars.l) <= 8 * T); }
  assert.equal(up, false, '돌을 들고는 상자 없이 3칸 선반에 못 오름');
});

test('모서리 봐주기: 선반 모서리 밑에 살짝 걸친 채 뛰어도 머리를 박지 않고 올라선다', () => {
  const lv = addLevel({ name: 't', map: ['............', '............', '.....##.....', '............', 'H.L.......EE', '############'] });
  for (const off of [0, 3, 6]) {                               // 선반 밑으로 off px 들어간 자리에서
    const s = solo(lv), l = s.st.chars.l;
    l.x = 5 * T - l.w + off; s.wait(2);
    for (let i = 0; i < 70; i++) { const up = feet(l) <= 2 * T; s.step({ l: { j: true, r: up } }); if (i > 5 && l.g) break; }
    assert.equal(feet(l), 2 * T, `${off}px 걸친 자리에서 선반 위로 (실제 ${feet(l)})`);
  }
  const s = solo(lv), l = s.st.chars.l;                         // 깊이 들어가 있으면 그대로 머리를 박는다
  l.x = 5 * T - l.w + 12; s.wait(2);
  for (let i = 0; i < 70; i++) { s.step({ l: { j: true } }); if (i > 5 && l.g) break; }
  assert.equal(feet(l), 5 * T);
});
