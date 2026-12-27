/**
 * 화면 확인용 캡처(선택 사항, Playwright 필요).
 * 실행: node tests/shots.js <출력 폴더> <스테이지 번호…>      예: node tests/shots.js out 6 7 8
 * 스테이지마다 세로(폰)·가로 화면을 뭉치·나래 눈으로 찍고, 페이지 오류가 있으면 실패로 끝난다.
 * 환경변수 SHOT_POS='{"h":[20,10],"l":[22,10]}' 로 캐릭터를 원하는 칸에 세울 수 있다(칸, 발 밑 행).
 */
const { chromium } = require('playwright');
const path = require('node:path');
const [out, ...stages] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'mungchi-narae:v4';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const url = 'file://' + path.resolve(__dirname, '../index.html');
  const pos = process.env.SHOT_POS ? JSON.parse(process.env.SHOT_POS) : null;
  for (const no of stages.map(Number)) {
    for (const [tag, vp, role] of [['p-h', [390, 760], '#pickH'], ['p-l', [390, 760], '#pickL'], ['w-h', [844, 390], '#pickH']]) {
      const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, deviceScaleFactor: 2, hasTouch: true });
      await ctx.addInitScript(([k, v]) => {
        try { localStorage.setItem(k, v); localStorage.setItem('mungchi-narae:max', '99'); } catch (e) { /* 저장 불가 */ }
        window.WebSocket = undefined;                                  // 캡처에서는 연결하지 않는다
      }, [KEY, JSON.stringify({ lv: no - 1, ls: 5 })]);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${no}-${tag}: ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`${no}-${tag} console: ${m.text()}`); });
      await page.goto(url);
      await sleep(400);
      await page.click(role);
      await sleep(200);
      await page.evaluate((pos) => {
        const G = window.__game, T = 32, lv = Core.LEVELS[G.st.lv];
        const b = lv.bosses[lv.bosses.length - 1];
        const want = pos || (b ? { h: [Math.round(b.x / T) - 6, Math.round(b.y / T)], l: [Math.round(b.x / T) - 4, Math.round(b.y / T)] } : null);
        if (!want) return;
        for (const r of Object.keys(want)) {
          const c = G.st.chars[r];
          c.x = c.sx = want[r][0] * T + (T - c.w) / 2; c.y = c.sy = want[r][1] * T - c.h; c.vx = c.vy = 0;
        }
      }, pos);
      await sleep(3000);
      await page.screenshot({ path: `${out}/s${no}-${tag}.png` });
      await ctx.close();
    }
  }
  await browser.close();
  console.log(errors.length ? '문제:\n' + errors.join('\n') : '문제 없음');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('실패:', e.message); process.exit(1); });
