/**
 * 브라우저 확인(1회용).
 *  ① 계정 없는 연결: 서로 다른 브라우저 두 개(폰 두 대 역할)가 같은 방 코드로 만나 1스테이지를 깨는지 — 로컬 MQTT 중계 서버 사용
 *  ② Claude 안의 연결: 문서 규격대로 만든 대역으로 역할 고르기·스위치 반영 확인
 *  ③ 화면 캡처
 * 실행: NODE_PATH=/opt/npm-tools/node_modules node tests/browser-check.js http://127.0.0.1:8765/index.html out/ ws://127.0.0.1:1884
 */
const { chromium } = require('playwright');
const [url, out, relay] = process.argv.slice(2);
const KEY = 'mungchi-narae:v4';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK_ROOM = () => {
  const id = Math.random().toString(36).slice(2, 10);
  const bc = new BroadcastChannel('mockroom');
  const peers = new Map();
  let mine = {}, snap = Object.freeze([]);
  const rebuild = () => {
    const list = [{ peer: id, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze({ ...mine }), updatedAt: Date.now() }];
    for (const [peer, v] of peers) list.push({ peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: true, presence: v, updatedAt: Date.now() });
    snap = Object.freeze(list);
  };
  bc.onmessage = (e) => {
    const m = e.data;
    if (m.t === 'p') { peers.set(m.id, Object.freeze(m.p)); rebuild(); }
    else if (m.t === 'hello') bc.postMessage({ t: 'p', id, p: mine });
    else if (m.t === 'bye') { peers.delete(m.id); rebuild(); }
  };
  const room = {
    presence(patch) { mine = { ...mine, ...patch }; const p = { ...mine }; setTimeout(() => bc.postMessage({ t: 'p', id, p }), 60); rebuild(); return Promise.resolve(); },
    peers: () => snap, onPeers: () => () => {}, connected: () => true,
    onConnection(h) { Promise.resolve().then(() => h(true)); return () => {}; },
  };
  window.claude = { use: (n) => new Promise((res) => setTimeout(() => res(n === 'room' ? room : null), 150)) };
  bc.postMessage({ t: 'hello' });
  addEventListener('pagehide', () => bc.postMessage({ t: 'bye', id }));
};

const read = (page) => page.evaluate(() => {
  const G = window.__game, c = G.st.chars;
  return {
    lv: G.prog.lv, role: G.role, ctl: { ...G.ctl }, kind: G.net.kind, code: G.net.code, others: G.net.others,
    h: { x: c.h.x + c.h.w / 2 }, l: { x: c.l.x + c.l.w / 2 }, chip: document.getElementById('netText').textContent,
  };
});
const put = (page, pos) => page.evaluate((pos) => {
  const G = window.__game, T = 32;
  for (const r of Object.keys(pos)) {
    const c = G.st.chars[r];
    c.x = c.sx = pos[r][0] * T + (T - c.w) / 2; c.y = c.sy = pos[r][1] * T - c.h; c.vx = c.vy = 0;
  }
}, pos);
async function goTo(page, role, targetX) {
  await page.keyboard.down('ArrowRight');
  let last = -1, stuck = 0;
  for (let i = 0; i < 400; i++) {
    const s = await read(page);
    if (s[role].x >= targetX) break;
    stuck = Math.abs(s[role].x - last) < 0.5 ? stuck + 1 : 0; last = s[role].x;
    if (stuck >= 3) { await page.keyboard.down(' '); await sleep(350); await page.keyboard.up(' '); stuck = 0; }
    await sleep(40);
  }
  await page.keyboard.up('ArrowRight'); await sleep(250);
  const s = await read(page);
  if (s[role].x < targetX) throw new Error(`${role}가 x=${targetX}에 못 감 (지금 ${s[role].x.toFixed(0)})`);
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  const watch = (page, tag) => page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
  const phone = () => browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 1, hasTouch: true });

  // ① 계정 없는 연결: 브라우저 두 개(쿠키·저장소도 따로)
  const c1 = await phone(), c2 = await phone();
  for (const c of [c1, c2]) await c.addInitScript((r) => { window.MN_RELAYS = [r, 'ws://127.0.0.1:1']; }, relay);
  const A = await c1.newPage(); watch(A, 'A');
  await A.goto(url); await sleep(1200);
  const a0 = await read(A);
  const invite = await A.evaluate(() => ({ shown: !document.getElementById('invite').hidden, code: document.getElementById('roomCode').textContent, hash: location.hash }));
  console.log('① 방 만들기:', JSON.stringify({ kind: a0.kind, code: a0.code, 초대줄: invite.shown, 주소끝: invite.hash, 표시: a0.chip }));
  await A.screenshot({ path: `${out}/1-lobby-web.png` });
  const B = await c2.newPage(); watch(B, 'B');
  await B.goto(url + '#' + a0.code.toUpperCase()); await sleep(1200);     // 대문자로 받아도 같은 방
  await A.click('#pickH'); await sleep(700);
  const bLobby = await B.evaluate(() => ({ hDisabled: document.getElementById('pickH').disabled, text: document.getElementById('lobbyText').textContent }));
  console.log('   B 로비:', JSON.stringify(bLobby));
  await B.click('#pickL'); await sleep(900);
  let a = await read(A), b = await read(B);
  console.log('   연결:', JSON.stringify({ A: { ctl: a.ctl, chip: a.chip }, B: { ctl: b.ctl, chip: b.chip } }));
  if (a.chip !== '둘이 접속' || b.chip !== '둘이 접속') errors.push('중계 서버로 두 기기가 만나지 못함');
  await goTo(A, 'h', 464); await goTo(B, 'l', 720);
  a = await read(A); b = await read(B);
  console.log('   위치 오차(px): A가 보는 나래', Math.abs(a.l.x - b.l.x).toFixed(1), '/ B가 보는 뭉치', Math.abs(b.h.x - a.h.x).toFixed(1));
  await goTo(A, 'h', 864); await goTo(B, 'l', 1104); await goTo(A, 'h', 1168); await goTo(B, 'l', 1200);
  await sleep(2800);
  a = await read(A); b = await read(B);
  console.log('   1스테이지 뒤 스테이지(0부터) A/B:', a.lv, b.lv);
  if (a.lv !== 1 || b.lv !== 1) errors.push('중계 연결에서 1스테이지 클리어가 맞춰지지 않음');
  for (const p of [A, B]) await p.evaluate(() => { window.__plays = []; const orig = Sound.play; Sound.play = (e, v) => { window.__plays.push(String(e)); return orig(e, v); }; });
  await put(A, { h: [6, 12] }); await sleep(300);                      // 2스테이지: 뭉치가 1번 스위치를 침
  await A.keyboard.down(' '); await sleep(250); await A.keyboard.up(' '); await sleep(1000);
  const sw = await Promise.all([A, B].map((p) => p.evaluate(() => ({ sw: window.__game.st.sw[0], bridge: window.__game.st.links[0] }))));
  console.log('   2스테이지 스위치 1과 첫 다리: 뭉치 기기', JSON.stringify(sw[0]), '/ 나래 기기', JSON.stringify(sw[1]));
  if (!(sw[0].sw && sw[1].sw && sw[0].bridge && sw[1].bridge)) errors.push('스위치·다리가 상대 기기에 반영되지 않음');
  const heard = await Promise.all([A, B].map((p) => p.evaluate(() => window.__plays.filter((e) => e.startsWith('sw')))));
  console.log('   스위치 소리: 친 기기', JSON.stringify(heard[0]), '/ 짝꿍 기기', JSON.stringify(heard[1]));
  if (heard[0].join() !== 'sw:0' || heard[1].join() !== 'sw') errors.push('스위치 소리가 두 기기에서 한 번씩 나지 않음');
  await B.screenshot({ path: `${out}/2-duo-stage2.png` });
  await c2.close(); await sleep(4800);
  a = await read(A);
  console.log('   B가 나간 뒤 A:', JSON.stringify({ ctl: a.ctl, chip: a.chip }));
  if (a.ctl.l !== 'local') errors.push('상대가 나갔는데 혼자 모드로 돌아오지 않음');
  await c1.close();

  // ② Claude 안의 연결(대역)
  const c3 = await phone(); await c3.addInitScript(MOCK_ROOM);
  const P = await c3.newPage(), Q = await c3.newPage(); watch(P, 'P'); watch(Q, 'Q');
  await P.goto(url); await Q.goto(url); await sleep(900);
  await P.click('#pickH'); await sleep(400); await Q.click('#pickL'); await sleep(700);
  const p = await read(P), q = await read(Q);
  const inviteHidden = await P.evaluate(() => document.getElementById('invite').hidden);
  console.log('② Claude 안:', JSON.stringify({ kind: p.kind, P: p.chip, Q: q.chip, 초대줄숨김: inviteHidden }));
  if (p.chip !== '둘이 접속' || q.chip !== '둘이 접속' || !inviteHidden) errors.push('Claude 안 연결 경로가 예상과 다름');
  await c3.close();

  // ③ 화면 캡처
  const SHOTS = [
    { name: '3-s2', lv: 1, role: '#pickH', vp: [900, 420], pos: { h: [8, 12], l: [20, 12] } },
    { name: '4-s4-high', lv: 3, role: '#pickL', vp: [900, 420], pos: { h: [43, 12], l: [40, 12] } },
    { name: '5-s5', lv: 4, role: '#pickH', vp: [900, 420], pos: { h: [9, 14], l: [7, 14] } },
    { name: '6-s5-portrait', lv: 4, role: '#pickL', vp: [390, 760], pos: { h: [21, 14], l: [33, 14] } },
  ];
  for (const shot of SHOTS) {
    const ctx = await browser.newContext({ viewport: { width: shot.vp[0], height: shot.vp[1] }, deviceScaleFactor: 1, hasTouch: true });
    await ctx.addInitScript(([k, v, r]) => { try { localStorage.setItem(k, v); } catch (e) {} window.MN_RELAYS = [r]; }, [KEY, JSON.stringify({ lv: shot.lv, ls: 5 }), relay]);
    const page = await ctx.newPage(); watch(page, shot.name);
    await page.goto(url + '#shots'); await sleep(500);
    await page.click(shot.role); await sleep(200);
    await put(page, shot.pos);
    await sleep(3200);
    await page.screenshot({ path: `${out}/${shot.name}.png` });
    await ctx.close();
  }

  await browser.close();
  console.log(errors.length ? '문제:\n' + errors.join('\n') : '문제 없음');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });
