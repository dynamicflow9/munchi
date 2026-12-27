/**
 * 중계 통로 확인: 패킷 만들기·자르기, 그리고 로컬 MQTT 중계 서버를 통한 두 접속자 주고받기.
 * 먼저 로컬 중계 서버를 띄운다(aedes 같은 MQTT 브로커를 웹소켓 1884번에). 없으면 패킷 시험만 하고 끝낸다.
 * 실행: node tests/relay.test.js [ws://127.0.0.1:1884]
 */
const assert = require('node:assert/strict');
const Relay = require('../src/io/relay.js');   // Node 22 이상의 내장 WebSocket 사용
assert.deepEqual(Relay.encodeLen(0), [0]);
assert.deepEqual(Relay.encodeLen(127), [127]);
assert.deepEqual(Relay.encodeLen(128), [128, 1]);
assert.deepEqual(Relay.encodeLen(321), [193, 2]);
const a = Relay.packet(3, 0, Relay.str('t/x'), new TextEncoder().encode('hello')), b = Relay.packet(12, 0);
const big = Relay.packet(3, 0, Relay.str('t/y'), new Uint8Array(300));
const joined = new Uint8Array([...a, ...b, ...big]);
let r = Relay.parse(joined);
assert.equal(r.packets.length, 3); assert.equal(r.rest.length, 0);
assert.equal(new TextDecoder().decode(r.packets[0].body.subarray(5)), 'hello');
assert.equal(r.packets[2].body.length, 305);
r = Relay.parse(joined.subarray(0, a.length + 1));               // 중간에서 잘린 경우
assert.equal(r.packets.length, 1); assert.equal(r.rest.length, 1);
r = Relay.parse(joined.subarray(0, a.length + b.length + 2));    // 길이 표기 중간에서 잘린 경우
assert.equal(r.packets.length, 2); assert.equal(r.rest.length, 2);
console.log('패킷 만들기·자르기 OK');
(async () => {
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const live = process.argv[2];
  if (!live) { console.log('중계 서버 주소를 주지 않아 패킷 시험만 했습니다'); return; }
  const urls = [live, 'ws://127.0.0.1:1'];     // 둘째는 일부러 죽은 주소(한 곳만 살아도 되는지)
  const A = Relay.join({ urls, room: 'unit1' }), B = Relay.join({ urls, room: 'unit1' }), C = Relay.join({ urls, room: 'other' });
  await sleep(700);
  assert.equal(A.connected() && B.connected(), true, '접속');
  A.presence({ r: 'h', x: 1 }); B.presence({ r: 'l', x: 2 }); C.presence({ r: 'h', x: 9 });
  await sleep(300);
  assert.deepEqual(A.peers().map((p) => p.presence.x), [1, 2]);
  assert.deepEqual(B.peers().map((p) => p.presence.x), [2, 1]);
  assert.equal(A.peers()[0].sameTab, true); assert.equal(A.peers()[1].peer, B.id);
  assert.equal(C.peers().length, 1, '다른 방 사람은 안 보임');
  for (let i = 0; i < 50; i++) A.presence({ r: 'h', x: 100 + i });
  await sleep(300);
  assert.equal(B.peers()[1].presence.x, 149, '마지막 상태가 남음');
  B.close(); await sleep(4300);
  assert.equal(A.peers().length, 1, '4초 동안 소식 없으면 나간 것으로 봄');
  A.close(); C.close();
  console.log('로컬 중계 서버로 두 접속자 주고받기 OK');
  process.exit(0);
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });
