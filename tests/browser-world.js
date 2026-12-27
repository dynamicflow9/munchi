/**
 * 브라우저 확인(선택 사항, Playwright 필요): 6스테이지 이후의 화면 요소가 오류 없이 그려지고 메뉴가 동작하는지.
 * 실행: node tests/browser-world.js <출력 폴더>
 * 규칙 자체는 node 테스트가 따진다. 여기서는 '그리기·메뉴·소리 호출이 터지지 않는가'와 눈으로 볼 캡처를 남긴다.
 */
const { chromium } = require('playwright');
const path = require('node:path');
const out = process.argv[2] || 'out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const url = 'file://' + path.resolve(__dirname, '../index.html');

/** 장면: 스테이지, 고를 캐릭터, 화면 크기, 페이지 안에서 상태를 꾸미는 함수(문자열 인자 하나) */
const SCENES = [
  { name: 's6-asleep', lv: 6, role: 'l', vp: [390, 760], setup: () => { const G = window.__game; G.st.sw = [true, true, false, true]; stand({ h: [28, 11], l: [26, 11] }); } },
  { name: 's7-lift', lv: 7, role: 'h', vp: [390, 760], setup: () => { stand({ h: [8, 14], l: [12, 14] }); } },
  { name: 's7-need3', lv: 7, role: 'l', vp: [844, 390], setup: () => { stand({ h: [21, 8], l: [21, 8] }); } },
  { name: 's8-player', lv: 8, role: 'h', vp: [390, 760], setup: () => { const G = window.__game; stand({ h: [12, 11], l: [16, 11] }); G.heard.add(0); G.heard.add(1); G.st.seq[0] = 2; } },
  { name: 's8-listener', lv: 8, role: 'l', vp: [390, 760], setup: () => { stand({ h: [12, 11], l: [16, 11] }); } },
  { name: 's8-flown', lv: 8, role: 'l', vp: [844, 390], setup: () => { const G = window.__game; G.st.seq[0] = 4; stand({ h: [16, 11], l: [18, 11] }); } },
  { name: 's9-h', lv: 9, role: 'h', vp: [390, 760], setup: () => { const G = window.__game; G.st.sw[0] = true; stand({ h: [11, 11], l: [14, 11] }); } },
  { name: 's10-pips-h', lv: 10, role: 'h', vp: [390, 760], setup: () => { stand({ h: [20, 11], l: [23, 11] }); } },
  { name: 's10-pips-l', lv: 10, role: 'l', vp: [390, 760], setup: () => { stand({ h: [20, 11], l: [23, 11] }); } },
  { name: 's10-duet-h', lv: 10, role: 'h', vp: [390, 760], setup: () => { const G = window.__game; G.st.mono[0] = 1; stand({ h: [50, 11], l: [52, 11] }); } },
  { name: 's10-owl-w', lv: 10, role: 'l', vp: [844, 390], setup: () => { const G = window.__game; G.st.mono[0] = 1; G.st.mono[1] = 1; stand({ h: [70, 11], l: [74, 11] }); } },
  { name: 's11-crate', lv: 11, role: 'h', vp: [390, 760], setup: () => { stand({ h: [7, 11], l: [10, 10] }); } },
  { name: 's11-scale', lv: 11, role: 'l', vp: [844, 390], setup: () => { const G = window.__game; G.st.crates[0].tx = 35; stand({ h: [36, 8], l: [33, 8] }); } },
  { name: 's12-tunnel', lv: 12, role: 'h', vp: [390, 760], setup: () => { stand({ h: [7, 11], l: [5, 11] }); } },
  { name: 's12-keys-h', lv: 12, role: 'h', vp: [390, 760], setup: () => { const G = window.__game; G.st.items[0].used = true; G.st.items[1].holder = 'h'; stand({ h: [36, 11], l: [40, 11] }); } },
  { name: 's12-keys-w', lv: 12, role: 'l', vp: [844, 390], setup: () => { const G = window.__game; G.st.items[0].used = true; stand({ h: [36, 11], l: [41, 11] }); } },
  { name: 's13-dark-start', lv: 13, role: 'h', vp: [390, 760], setup: () => { stand({ h: [5, 11], l: [9, 11] }); } },
  { name: 's13-flower', lv: 13, role: 'l', vp: [390, 760], setup: () => { const G = window.__game; G.st.items[0].holder = 'l'; stand({ h: [12, 11], l: [14, 11] }); } },
  { name: 's13-code', lv: 13, role: 'l', vp: [844, 390], setup: () => { const G = window.__game; G.st.items[0].holder = 'l'; stand({ h: [28, 11], l: [21, 8] }); } },
  { name: 's13-boss', lv: 13, role: 'h', vp: [844, 390], setup: () => { const G = window.__game; G.st.items[0].holder = 'l'; G.st.sw[4] = true; stand({ h: [48, 11], l: [46, 11] }); } },
  { name: 's14-start', lv: 14, role: 'h', vp: [844, 390], setup: () => { stand({ h: [8, 11], l: [11, 11] }); } },
  { name: 's14-swap', lv: 14, role: 'l', vp: [390, 760], setup: () => { const G = window.__game; G.st.items[0].holder = 'l'; G.st.items[1].holder = 'h'; G.st.crates[0].tx = 12; stand({ h: [17, 11], l: [14, 8] }); } },
  { name: 's15-keys', lv: 15, role: 'h', vp: [390, 760], setup: () => { const G = window.__game; G.st.items[0].holder = 'h'; stand({ h: [11, 11], l: [16, 11] }); } },
  { name: 's16-board', lv: 16, role: 'h', vp: [390, 760], setup: () => { const G = window.__game; stand({ h: [10, 11], l: [6, 11] }); Core.tiltTube(Core.LEVELS[15], G.st, 0, 3); } },
  { name: 's16-board-w', lv: 16, role: 'l', vp: [844, 390], setup: () => { stand({ h: [24, 11], l: [28, 11] }); } },
  { name: 's17-blind-h', lv: 17, role: 'h', vp: [390, 760], setup: () => { stand({ h: [12, 11], l: [15, 11] }); } },
  { name: 's17-blind-l', lv: 17, role: 'l', vp: [390, 760], setup: () => { stand({ h: [12, 11], l: [15, 11] }); } },
  { name: 's18-room1', lv: 18, role: 'h', vp: [844, 390], setup: () => { const G = window.__game; G.st.shadows[0].x = 14 * 32; stand({ h: [7, 12], l: [4, 12] }); } },
  { name: 's18-boss-h', lv: 18, role: 'h', vp: [390, 760], setup: () => { const G = window.__game; G.st.shadows[3].x = 60 * 32; stand({ h: [55, 12], l: [58, 12] }); } },
  { name: 's18-boss-l', lv: 18, role: 'l', vp: [390, 760], setup: () => { const G = window.__game; G.st.shadows[2].x = 54 * 32; stand({ h: [55, 12], l: [58, 12] }); } },
  { name: 's19-clue', lv: 19, role: 'l', vp: [390, 760], setup: () => { const G = window.__game; G.st.items[0].holder = 'l'; stand({ h: [9, 11], l: [11, 8] }); } },
  { name: 's19-owl', lv: 19, role: 'h', vp: [844, 390], setup: () => { const G = window.__game; G.st.items[0].holder = 'l'; G.st.items[1].used = true; stand({ h: [49, 11], l: [45, 11] }); } },
  { name: 's20-night', lv: 20, role: 'h', vp: [844, 390], setup: () => { const G = window.__game; G.st.mono[0] = 1; G.st.mono[1] = 1; stand({ h: [70, 11], l: [66, 11] }); } },
  { name: 's20-start', lv: 20, role: 'l', vp: [390, 760], setup: () => { stand({ h: [12, 11], l: [15, 11] }); } },
  { name: 's20-done', lv: 20, role: 'l', vp: [390, 760], setup: () => { const G = window.__game; G.st.mono = G.st.mono.map(() => 3); stand({ h: [74, 11], l: [76, 11] }); } },
  { name: 's15-scale', lv: 15, role: 'l', vp: [844, 390], setup: () => { const G = window.__game; G.st.mono[1] = 1; G.st.items[0].holder = 'l'; G.st.items[4].holder = 'h'; G.st.crates[0].tx = 33; stand({ h: [35, 11], l: [31, 11] }); } },
];

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (lv, vp) => {
    const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: 2, hasTouch: true });
    await ctx.addInitScript((prog) => {
      try { localStorage.setItem('mungchi-narae:v4', prog); localStorage.setItem('mungchi-narae:max', '99'); } catch (e) { /* 저장 불가 */ }
      window.WebSocket = undefined;
      window.stand = (pos) => {
        const G = window.__game, T = 32;
        for (const r of Object.keys(pos)) {
          const c = G.st.chars[r];
          c.x = c.sx = pos[r][0] * T + (T - c.w) / 2; c.y = c.sy = pos[r][1] * T - c.h; c.vx = c.vy = 0;
        }
      };
    }, JSON.stringify({ lv: lv - 1, ls: 5 }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${lv}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${lv} console: ${m.text()}`); });
    await page.goto(url);
    await sleep(300);
    return { ctx, page };
  };

  const only = process.argv[3];
  for (const sc of SCENES) {
    if (only && !sc.name.includes(only)) continue;
    const { ctx, page } = await open(sc.lv, sc.vp);
    await page.click(sc.role === 'h' ? '#pickH' : '#pickL');
    await sleep(150);
    await page.evaluate(sc.setup);
    await sleep(2600);
    await page.screenshot({ path: `${out}/${sc.name}.png` });
    await ctx.close();
  }

  if (!only) {
    // 메뉴: 힌트, 다시 하기, 스테이지 고르기
    const { ctx, page } = await open(6, [390, 760]);
    await page.click('#pickH'); await sleep(200);
    await page.click('#bm'); await page.click('#mHint'); await sleep(200);
    const h1 = await page.textContent('#hintText'), n1 = await page.textContent('#hintNo');
    await page.click('#hintMore'); await sleep(100);
    const h2 = await page.textContent('#hintText');
    await page.click('#hintMore'); await sleep(100);
    const moreHidden = await page.isHidden('#hintMore');
    await page.screenshot({ path: `${out}/menu-hint.png` });
    console.log('힌트:', n1, '|', h1.slice(0, 20), '→', h2.slice(0, 20), '| 마지막에서 "다음" 숨김:', moreHidden);
    if (!(h1 && h2 && h1 !== h2 && moreHidden)) errors.push('힌트가 차례로 넘어가지 않음');
    await page.click('#hintClose');
    const before = await page.evaluate(() => window.__game.prog.ls);
    await page.evaluate(() => { window.__game.st.sw[0] = true; });
    await page.click('#bm'); await page.click('#mRetry'); await sleep(300);
    const after = await page.evaluate(() => ({ ls: window.__game.prog.ls, lv: window.__game.prog.lv, sw: window.__game.st.sw[0] }));
    console.log('다시 하기:', JSON.stringify(after));
    if (!(after.ls === before + 1 && after.lv === 5 && after.sw === false)) errors.push('이 스테이지 다시 하기가 동작하지 않음');
    await page.click('#bm'); await page.click('#mStages'); await sleep(200);
    await page.screenshot({ path: `${out}/menu-stages.png` });
    const count = await page.locator('#stGrid button').count();
    await page.click('#stGrid button:nth-child(9)'); await sleep(300);
    const picked = await page.evaluate(() => ({ lv: window.__game.prog.lv, hidden: document.getElementById('stages').hidden, hud: document.getElementById('hudNo').textContent }));
    console.log('스테이지 고르기:', count, '개 →', JSON.stringify(picked));
    if (!(picked.lv === 8 && picked.hidden)) errors.push('스테이지 고르기가 동작하지 않음');
    // 블록을 실제로 쳐 본다: 9스테이지 종(틀린 답) → 문제 바뀜, 말풍선 표시
    await page.evaluate(() => stand({ h: [16, 11] }));
    await sleep(200);
    await page.keyboard.down(' '); await sleep(260); await page.keyboard.up(' '); await sleep(900);
    const rid = await page.evaluate(() => ({ tries: window.__game.st.tries[0], fx: window.__game.fx.filter((p) => p.text).map((p) => p.text) }));
    console.log('종(틀린 답):', JSON.stringify(rid));
    if (rid.tries !== 1) errors.push('종을 쳐도 틀린 횟수가 늘지 않음');
    await ctx.close();

    // 기울이기(선택 조작): 메뉴에서 켜고, 센서 값을 흉내 내어 넣으면 판이 기운다. 값이 안 오는 곳에서는 '안 됨'으로 알린다
    const t16 = await open(16, [390, 760]);
    await t16.page.click('#pickH'); await sleep(200);
    await t16.page.evaluate(() => stand({ h: [12, 11] })); await sleep(200);
    const feed = (beta, gamma) => t16.page.evaluate(([b, g]) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: b, gamma: g })), [beta, gamma]);
    await t16.page.click('#bm'); await t16.page.click('#mTilt'); await sleep(300);
    await feed(45, 0); await sleep(1500);
    const on = await t16.page.evaluate(() => ({ label: document.getElementById('mTilt').textContent, note: document.getElementById('hintText').textContent.slice(0, 24) }));
    await t16.page.click('#hintClose');
    await feed(20, 0); await sleep(300);                           // 위(멀리)로 기울임 → 구슬이 위로
    const up = await t16.page.evaluate(() => ({ n: window.__game.st.tubes[0].n, orb: window.__game.st.tubes[0].orbs[0] }));
    await feed(22, 0); await sleep(150);                           // 기울인 채로는 다시 안 굴러감
    await feed(45, 0); await sleep(150); await feed(45, -25); await sleep(300);   // 바로 세웠다가 왼쪽으로
    const left = await t16.page.evaluate(() => ({ n: window.__game.st.tubes[0].n, orb: window.__game.st.tubes[0].orbs[0] }));
    console.log('기울이기:', JSON.stringify(on), '위', JSON.stringify(up), '왼쪽', JSON.stringify(left));
    if (!(on.label === '기울이기 조작 켜짐' && up.n === 1 && up.orb.y === 1 && left.n === 2 && left.orb.x === 1)) errors.push('기울이기 입력으로 판이 기울지 않음');
    await t16.page.screenshot({ path: `${out}/tilt-on.png` });
    await t16.ctx.close();
    const t17 = await open(17, [390, 760]);                          // 값이 오지 않는 곳(Claude 앱 안과 같은 상황)
    await t17.page.click('#pickH'); await sleep(200);
    await t17.page.click('#bm'); await t17.page.click('#mTilt'); await sleep(1900);
    const off = await t17.page.evaluate(() => ({ label: document.getElementById('mTilt').textContent, note: document.getElementById('hintNo').textContent }));
    console.log('기울이기(값이 안 올 때):', JSON.stringify(off));
    if (!(off.label === '기울이기 조작 꺼짐' && off.note === '기울이기가 안 돼요')) errors.push('기울이기가 안 되는 곳에서 알림이 뜨지 않음');
    await t17.ctx.close();

    // 엔딩: 마지막 스테이지 다음에는 엔딩 화면이 뜨고, 거기서 스테이지를 고를 수 있다
    const end = await open(21, [390, 760]);
    await end.page.click('#pickL').catch(() => {}); await sleep(300);
    const e1 = await end.page.evaluate(() => ({ ending: !document.getElementById('ending').hidden, title: document.querySelector('#ending h2').textContent, lv: window.__game.prog.lv }));
    await end.page.screenshot({ path: `${out}/ending.png` });
    console.log('엔딩:', JSON.stringify(e1));
    await end.ctx.close();
    const fin = await open(20, [844, 390]);                          // 마지막 스테이지를 실제로 끝내 본다(출구에 둘 다 세움)
    await fin.page.click('#pickH'); await sleep(200);
    await fin.page.evaluate(() => { const G = window.__game; G.st.mono = G.st.mono.map(() => 3); stand({ h: [81, 11], l: [82, 11] }); });
    await sleep(3200);
    const e2 = await fin.page.evaluate(() => ({ ending: !document.getElementById('ending').hidden, lv: window.__game.prog.lv }));
    await fin.page.screenshot({ path: `${out}/ending-w.png` });
    await fin.page.click('#endStages'); await sleep(200);
    const grid = await fin.page.locator('#stGrid button:not([disabled])').count();
    console.log('마지막 스테이지 뒤:', JSON.stringify(e2), '고를 수 있는 스테이지', grid);
    if (!(e2.ending && e2.lv === 20 && grid === 20)) errors.push('마지막 스테이지 뒤 엔딩·스테이지 고르기가 맞지 않음');
    await fin.ctx.close();
  }

  // 두 기기(로컬 중계 서버가 있을 때만): 새 장치가 짝꿍 기기에 전해지는지
  const relay = process.argv[4];
  if (relay && !only) {
    const mk = async (lv) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 1, hasTouch: true });
      await ctx.addInitScript(([prog, r]) => {
        try { localStorage.setItem('mungchi-narae:v4', prog); localStorage.setItem('mungchi-narae:max', '99'); } catch (e) { /* 저장 불가 */ }
        window.MN_RELAYS = [r];
        window.stand = (pos) => { const G = window.__game, T = 32; for (const r2 of Object.keys(pos)) { const c = G.st.chars[r2]; c.x = c.sx = pos[r2][0] * T + (T - c.w) / 2; c.y = c.sy = pos[r2][1] * T - c.h; c.vx = c.vy = 0; } };
      }, [JSON.stringify({ lv: lv - 1, ls: 9 }), relay]);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`duo: ${e.message}`));
      return { ctx, page };
    };
    const web = process.argv[5] || url;
    const A = await mk(8), B = await mk(8);
    await A.page.goto(web + '#duo8'); await B.page.goto(web + '#duo8'); await sleep(1200);
    await A.page.click('#pickH'); await sleep(500); await B.page.click('#pickL'); await sleep(1000);
    for (const p of [A.page, B.page]) await p.evaluate(() => { window.__plays = []; const orig = Sound.play; Sound.play = (e, v) => { window.__plays.push(String(e)); return orig(e, v); }; });
    // 8스테이지: 뭉치가 첫 음을 맞게 친다 → 나래 기기에서도 소리가 나고 진행이 전해진다
    await A.page.evaluate(() => { const G = window.__game, k = G.st.tunes[0][0]; stand({ h: [[9, 12, 15][k], 11] }); });
    await sleep(300);
    await A.page.keyboard.down(' '); await sleep(260); await A.page.keyboard.up(' '); await sleep(1200);
    const n8 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => ({ seq: window.__game.st.seq[0], tones: window.__plays.filter((e) => e.startsWith('tone')).length }))));
    console.log('두 기기 8스테이지 음 블록: 친 기기', JSON.stringify(n8[0]), '/ 짝꿍 기기', JSON.stringify(n8[1]));
    if (!(n8[0].seq === 1 && n8[1].seq === 1 && n8[0].tones >= 1 && n8[1].tones >= 1)) errors.push('음 블록의 진행·소리가 짝꿍 기기에 전해지지 않음');
    // 9스테이지로 함께 옮겨 가서, 나래가 종을 틀리게 친다 → 두 기기의 문제가 같이 바뀐다
    await A.page.click('#bm'); await A.page.click('#mStages'); await A.page.click('#stGrid button:nth-child(9)'); await sleep(1200);
    const lv9 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => window.__game.prog.lv)));
    await B.page.evaluate(() => stand({ l: [16, 11] })); await sleep(300);
    await B.page.keyboard.down(' '); await sleep(260); await B.page.keyboard.up(' '); await sleep(1200);
    const r9 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => ({ tries: window.__game.st.tries[0], clues: JSON.stringify(window.__game.st.clues[0]), code: window.__game.st.codes[0].join() }))));
    console.log('두 기기 9스테이지: 스테이지', lv9.join('/'), '틀린 횟수', r9[0].tries, r9[1].tries, '문제 같음:', r9[0].clues === r9[1].clues && r9[0].code === r9[1].code);
    if (!(lv9[0] === 8 && lv9[1] === 8 && r9[0].tries === 1 && r9[1].tries === 1 && r9[0].clues === r9[1].clues && r9[0].code === r9[1].code)) errors.push('수수께끼가 두 기기에서 같이 바뀌지 않음');
    // 6스테이지: 각자 자기 블록을 켠다 → 두 기기 모두에서 꾸벅이가 잠든다
    await B.page.click('#bm'); await B.page.click('#mStages'); await B.page.click('#stGrid button:nth-child(6)'); await sleep(1200);
    await A.page.evaluate(() => { window.__game.st.sw[0] = true; });
    await B.page.evaluate(() => { window.__game.st.sw[1] = true; window.__game.st.sw[3] = true; });
    await sleep(1500);
    const k6 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => ({ lv: window.__game.prog.lv, open: window.__game.st.links[0], mono: window.__game.st.mono[0], calm: window.__plays.includes('sleep') }))));
    console.log('두 기기 6스테이지 꾸벅이:', JSON.stringify(k6[0]), '/', JSON.stringify(k6[1]));
    if (!k6.every((k) => k.lv === 5 && k.open && k.mono === 1 && k.calm)) errors.push('꾸벅이가 두 기기에서 함께 잠들지 않음');
    await A.page.screenshot({ path: `${out}/duo6-a.png` });
    // 11스테이지: 뭉치가 상자를 민다 → 나래 기기에서도 상자가 옮겨진다
    await A.page.click('#bm'); await A.page.click('#mStages'); await A.page.click('#stGrid button:nth-child(11)'); await sleep(1200);
    await A.page.evaluate(() => stand({ h: [8, 11] })); await sleep(300);
    await A.page.keyboard.down('ArrowRight'); await sleep(1500); await A.page.keyboard.up('ArrowRight'); await sleep(900);
    const c11 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => ({ lv: window.__game.prog.lv, tx: window.__game.st.crates[1].tx, gate: window.__game.st.links[0] }))));
    console.log('두 기기 11스테이지 상자:', JSON.stringify(c11[0]), '/', JSON.stringify(c11[1]));
    if (!(c11[0].tx === 12 && c11[1].tx === 12 && c11[0].gate && c11[1].gate)) errors.push('상자 위치가 짝꿍 기기에 전해지지 않음');
    // 12스테이지: 나래가 줍기 버튼으로 열쇠를 줍는다 → 뭉치 기기에서도 나래가 든 것으로 보인다. 놓으면 그 자리에 놓인다
    await A.page.click('#bm'); await A.page.click('#mStages'); await A.page.click('#stGrid button:nth-child(12)'); await sleep(1200);
    await B.page.evaluate(() => stand({ l: [35, 11] })); await sleep(500);
    const btn1 = await B.page.evaluate(() => ({ hidden: document.getElementById('bd').hidden, text: document.getElementById('bd').textContent }));
    await B.page.tap('#bd'); await sleep(900);
    const k12 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => window.__game.st.items[2].holder)));
    const btn2 = await B.page.evaluate(() => ({ hidden: document.getElementById('bd').hidden, text: document.getElementById('bd').textContent }));
    await B.page.screenshot({ path: `${out}/duo12-b.png` });
    await B.page.tap('#bd'); await sleep(900);
    const d12 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => { const it = window.__game.st.items[2]; return [it.holder, Math.round(it.x)]; })));
    console.log('두 기기 12스테이지 열쇠: 버튼', JSON.stringify(btn1), '→', JSON.stringify(btn2), '든 사람', k12.join('/'), '놓은 뒤', JSON.stringify(d12));
    if (!(btn1.text === '줍기' && !btn1.hidden && btn2.text === '놓기' && k12[0] === 'l' && k12[1] === 'l' && d12[0][0] === null && d12[0][1] === d12[1][1])) errors.push('아이템 줍기·놓기가 두 기기에서 맞지 않음');
    // 16스테이지: 뭉치가 ▲ 블록을 친다 → 나래 기기에서도 구슬이 굴러가고 소리가 난다
    await A.page.click('#bm'); await A.page.click('#mStages'); await A.page.click('#stGrid button:nth-child(16)'); await sleep(1200);
    for (const p of [A.page, B.page]) await p.evaluate(() => { window.__plays.length = 0; });
    await A.page.evaluate(() => stand({ h: [10, 11] })); await sleep(300);
    await A.page.keyboard.down(' '); await sleep(260); await A.page.keyboard.up(' '); await sleep(1000);
    const t16 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => ({ lv: window.__game.prog.lv, orb: window.__game.st.tubes[0].orbs[0], rolls: window.__plays.filter((e) => e.startsWith('roll')).length }))));
    console.log('두 기기 16스테이지 구슬:', JSON.stringify(t16[0]), '/', JSON.stringify(t16[1]));
    if (!(t16[0].orb.y === 1 && t16[1].orb.y === 1 && t16[0].rolls >= 1 && t16[1].rolls >= 1)) errors.push('구슬 미로판이 짝꿍 기기에 전해지지 않음');
    // 18스테이지: 뭉치가 오른쪽으로 걷는다 → 나래 기기에서도 뭉치의 그림자가 왼쪽으로 간다
    await B.page.click('#bm'); await B.page.click('#mStages'); await B.page.click('#stGrid button:nth-child(18)'); await sleep(1200);
    const sx0 = await B.page.evaluate(() => window.__game.st.shadows[0].x);
    await A.page.keyboard.down('ArrowRight'); await sleep(1200); await A.page.keyboard.up('ArrowRight'); await sleep(800);
    const s18 = await Promise.all([A.page, B.page].map((p) => p.evaluate(() => Math.round(window.__game.st.shadows[0].x))));
    console.log('두 기기 18스테이지 그림자 x:', Math.round(sx0), '→', s18.join(' / '));
    if (!(s18[0] < sx0 - 60 && Math.abs(s18[0] - s18[1]) < 6)) errors.push('그림자가 짝꿍 기기에 전해지지 않음');
    await B.page.screenshot({ path: `${out}/duo18-b.png` });
    await A.ctx.close(); await B.ctx.close();
  }

  await browser.close();
  console.log(errors.length ? '문제:\n' + errors.join('\n') : '문제 없음');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });
