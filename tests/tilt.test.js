/**
 * Tilt(폰 기울이기 입력) 테스트. 실제 센서 없이 값만 넣어 본다.
 * 실행: node --test tests/tilt.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Tilt = require('../src/io/tilt.js');

test('처음 값은 기준 자세가 되고, 충분히 기울여야 방향을 알린다', () => {
  const got = [], t = Tilt.make({ onTilt: (d) => got.push(d) });
  assert.equal(t.feed(45, 0, 0), null);
  assert.equal(t.feed(45, 10, 0), null, '조금 기울인 것은 무시');
  assert.equal(t.feed(45, 22, 0), 2, '오른쪽');
  assert.deepEqual(got, [2]);
});

test('한 번 알린 뒤에는 제자리로 돌아와야 다음 기울임을 받는다', () => {
  const t = Tilt.make();
  t.feed(45, 0, 0);
  assert.equal(t.feed(45, 25, 0), 2);
  assert.equal(t.feed(45, 30, 0), null, '기울인 채로는 다시 알리지 않음');
  assert.equal(t.feed(45, -25, 0), null, '돌아오지 않고 반대로 넘겨도 아직');
  assert.equal(t.feed(45, 2, 0), null, '제자리');
  assert.equal(t.feed(45, -25, 0), 1, '왼쪽');
});

test('네 방향: 왼쪽 1, 오른쪽 2, 위(멀리) 3, 아래(몸 쪽) 4', () => {
  const dirOf = (beta, gamma) => { const t = Tilt.make(); t.feed(45, 0, 0); return t.feed(beta, gamma, 0); };
  assert.equal(dirOf(45, -24), 1);
  assert.equal(dirOf(45, 24), 2);
  assert.equal(dirOf(20, 0), 3);
  assert.equal(dirOf(70, 0), 4);
  assert.equal(dirOf(66, 15), 4, '더 크게 기울인 쪽을 따른다');
});

test('화면을 돌려 잡아도 화면 기준 방향이 맞는다', () => {
  assert.deepEqual(Tilt.screenTilt(40, 10, 0), { roll: 10, pitch: 40 });
  assert.deepEqual(Tilt.screenTilt(40, 10, 90), { roll: 40, pitch: -10 });
  assert.deepEqual(Tilt.screenTilt(40, 10, 270), { roll: -40, pitch: 10 });
  assert.deepEqual(Tilt.screenTilt(40, 10, -90), { roll: -40, pitch: 10 });
  const t = Tilt.make();
  t.feed(0, -40, 90);                                           // 가로로 잡은 기준 자세
  assert.equal(t.feed(25, -40, 90), 2, '가로 화면에서 오른쪽');
});

test('이상한 값은 무시하고, 가만히 있을 때의 느린 자세 변화는 기준에 반영한다', () => {
  const t = Tilt.make();
  assert.equal(t.feed(null, 3, 0), null);
  assert.equal(t.feed(NaN, 3, 0), null);
  t.feed(45, 0, 0);
  for (let i = 0; i < 400; i++) t.feed(45 + Math.min(6, i * 0.05), 0, 0);   // 천천히 6도 눕힘
  assert.equal(t.feed(45 + 6 + 15, 0, 0), null, '바뀐 자세에서 15도는 아직 모자람');
  assert.equal(t.feed(45 + 6 + 20, 0, 0), 4);
});

test('센서가 없는 곳에서는 "안 됨", 값이 오면 "켜짐"', async () => {
  const t = Tilt.make();
  assert.equal(await t.enable({}), 'unavailable');
  assert.equal(await t.enable(null), 'unavailable');
  const mk = (fire) => {                                         // 흉내 낸 창
    const hs = [];
    return {
      DeviceOrientationEvent: function () {}, screen: { orientation: { angle: 0 } },
      addEventListener: (n, h) => { hs.push(h); if (fire) setTimeout(() => h({ beta: 45, gamma: 0 }), 5); },
      removeEventListener: (n, h) => { hs.splice(hs.indexOf(h), 1); },
      setTimeout: (fn) => setTimeout(fn, 30), hs,
    };
  };
  const silent = mk(false);
  assert.equal(await t.enable(silent), 'unavailable', '값이 오지 않으면 안 됨(Claude 앱 안 등)');
  assert.equal(silent.hs.length, 0, '듣기를 그만둠');
  const live = mk(true);
  assert.equal(await t.enable(live), 'on');
  assert.equal(t.state(), 'on');
  t.disable();
  assert.equal(t.state(), 'off');
  const denied = { ...mk(false), DeviceOrientationEvent: Object.assign(function () {}, { requestPermission: () => Promise.resolve('denied') }) };
  assert.equal(await t.enable(denied), 'unavailable', '허용하지 않아 값이 오지 않으면 안 됨');
  const asked = { ...mk(true), DeviceOrientationEvent: Object.assign(function () {}, { requestPermission: () => Promise.reject(new Error('x')) }) };
  assert.equal(await t.enable(asked), 'on', '허용을 묻는 데 실패해도 값이 오면 켜짐');
});
