/**
 * 소리 확인(브라우저 필요, 선택 사항).
 *  ① 합성 결과를 소리 없이 계산해(OfflineAudioContext) 무음·찢어짐·깨진 값이 없는지 잰다 — 배경음악 24마디, 효과음 전부
 *  ② 실제 페이지에서: 캐릭터를 고르면 소리가 깨어나는지, 점프 소리가 나는지, 메뉴의 켜고 끄기가 듣는 그대로 반영되는지
 * 실행: NODE_PATH=/opt/npm-tools/node_modules node tests/sound-check.js http://127.0.0.1:8765/index.html [결과폴더]
 * 사람 귀로 듣기에 좋은지는 이 검사로 알 수 없다.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const [url, out] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const check = (ok, msg) => { console.log(`${ok ? '  OK ' : '  실패'} ${msg}`); if (!ok) problems.push(msg); };
const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { window.MN_RELAYS = ['ws://127.0.0.1:9/none']; });   // 소리만 보므로 연결은 쓰지 않는다
  await page.goto(url);
  await page.waitForFunction(() => window.__game && typeof Sound !== 'undefined');

  // ── ① 배경음악 전체를 계산해서 잰다 ──
  console.log('① 배경음악 24마디 합성');
  const music = await page.evaluate(async () => {
    const sr = 22050, bars = Sound.LOOP_BARS, len = bars * Sound.BAR + 2.5;
    const off = new OfflineAudioContext(1, Math.ceil(sr * len), sr), eng = Sound.engine(off, off.destination);
    for (let b = 0; b < bars; b++) eng.bar(b, 0.05 + b * Sound.BAR);
    const d = (await off.startRendering()).getChannelData(0);
    let peak = 0, sum = 0, bad = 0;
    for (let i = 0; i < d.length; i++) { const v = d[i]; if (!Number.isFinite(v)) bad++; const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; }
    const perBar = [];
    for (let b = 0; b < bars; b++) {
      const a = Math.floor((0.05 + b * Sound.BAR) * sr), z = Math.floor((0.05 + (b + 1) * Sound.BAR) * sr);
      let s = 0; for (let i = a; i < z; i++) s += d[i] * d[i];
      perBar.push(Math.sqrt(s / (z - a)));
    }
    // 가장 급한 변화(딱 소리가 나는 불연속)를 찾는다
    let jump = 0; for (let i = 1; i < d.length; i++) { const j = Math.abs(d[i] - d[i - 1]); if (j > jump) jump = j; }
    // 들어 볼 수 있게 16비트 WAV로도 내보낸다(앞 8마디)
    const n = Math.floor(sr * (8 * Sound.BAR + 1.5)), wav = new DataView(new ArrayBuffer(44 + n * 2));
    const put = (o, t) => { for (let i = 0; i < t.length; i++) wav.setUint8(o + i, t.charCodeAt(i)); };
    put(0, 'RIFF'); wav.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
    wav.setUint32(24, sr, true); wav.setUint32(28, sr * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); put(36, 'data'); wav.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true);
    let bin = ''; const u8 = new Uint8Array(wav.buffer); for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
    return { peak, rms: Math.sqrt(sum / d.length), bad, perBar, jump, seconds: len, wav: btoa(bin) };
  });
  console.log(`  길이 ${music.seconds.toFixed(1)}초, 최고 ${db(music.peak)} dB, 평균 ${db(music.rms)} dB, 가장 급한 변화 ${music.jump.toFixed(3)}`);
  console.log('  마디별 크기(dB): ' + music.perBar.map(db).join(' '));
  check(music.bad === 0, '깨진 값(NaN) 없음');
  check(music.peak > 0.05 && music.peak < 0.8, `배경음악 최고 크기가 적당함(${music.peak.toFixed(3)})`);
  check(music.rms > 0.01, '배경음악이 무음이 아님');
  check(Math.min(...music.perBar) > 0.008, '소리가 끊기는 마디 없음');
  check(Math.max(...music.perBar) / Math.min(...music.perBar) < 3, '마디마다 크기가 고름');
  check(music.jump < 0.12, '딱 소리가 날 만한 급한 변화 없음');
  if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'bgm-first-8-bars.wav'), Buffer.from(music.wav, 'base64')); }

  // ── ① 효과음 하나씩 ──
  console.log('① 효과음 합성');
  const sfx = await page.evaluate(async () => {
    const sr = 44100, res = {};
    for (const name of Object.keys(Sound.SFX)) {
      const off = new OfflineAudioContext(1, sr * 1.2, sr), eng = Sound.engine(off, off.destination);
      eng.sfx(name, 0.01, 1);
      const d = (await off.startRendering()).getChannelData(0);
      let peak = 0, bad = 0, lastLoud = 0, firstLoud = -1;
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (!Number.isFinite(d[i])) bad++; if (a > peak) peak = a; if (a > 0.003) { lastLoud = i; if (firstLoud < 0) firstLoud = i; } }
      res[name] = { peak, bad, start: firstLoud / sr, end: lastLoud / sr, tail: Math.abs(d[d.length - 1]) };
    }
    return res;
  });
  for (const [name, r] of Object.entries(sfx)) {
    console.log(`  ${name.padEnd(8)} 최고 ${db(r.peak)} dB, ${(r.start * 1000).toFixed(0)}~${(r.end * 1000).toFixed(0)}ms`);
    check(r.bad === 0 && r.peak > 0.1 && r.peak < 0.5, `${name}: 들리고, 지나치게 크지 않음`);
    check(r.start >= 0 && r.start < 0.02 && r.end < 1.0 && r.tail < 0.001, `${name}: 바로 시작해서 1초 안에 끝남`);
  }

  // ── ① 폰의 작은 스피커 흉내: 300Hz 아래를 걸러 내고도 들리는지 ──
  console.log('① 작은 스피커 기준(300Hz 아래 제거)');
  const small = await page.evaluate(async () => {
    const speaker = (off) => { const a = off.createBiquadFilter(), b = off.createBiquadFilter(); for (const q of [a, b]) { q.type = 'highpass'; q.frequency.value = 300; q.Q.value = 0.707; } a.connect(b); b.connect(off.destination); return a; };
    const pk = (d) => { let x = 0; for (let i = 0; i < d.length; i++) x = Math.max(x, Math.abs(d[i])); return x; };
    const res = { sfx: {} };
    for (const name of Object.keys(Sound.SFX)) {
      const off = new OfflineAudioContext(1, 44100 * 1.2, 44100), eng = Sound.engine(off, speaker(off));
      eng.sfx(name, 0.01, 1);
      res.sfx[name] = pk((await off.startRendering()).getChannelData(0));
    }
    const sr = 22050, off = new OfflineAudioContext(1, Math.ceil(sr * (8 * Sound.BAR + 1)), sr), eng = Sound.engine(off, speaker(off));
    for (let b = 0; b < 8; b++) eng.bar(b, 0.05 + b * Sound.BAR);
    const d = (await off.startRendering()).getChannelData(0);
    let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    res.music = { rms: Math.sqrt(s / d.length), peak: pk(d) };
    return res;
  });
  console.log('  효과음 최고(dB): ' + Object.entries(small.sfx).map(([k, v]) => `${k} ${db(v)}`).join(', '));
  console.log(`  배경음악: 평균 ${db(small.music.rms)} dB, 최고 ${db(small.music.peak)} dB`);
  for (const [name, v] of Object.entries(small.sfx)) check(v > 0.05, `${name}: 작은 스피커에서도 들림(${v.toFixed(3)})`);
  check(small.music.rms > 0.03, `배경음악: 작은 스피커에서도 들림(평균 ${small.music.rms.toFixed(3)})`);
  const quietSfx = Math.min(...['jump:h', 'jump:l', 'sw', 'on', 'clear', 'fall'].map((n) => small.sfx[n]));
  check(quietSfx > small.music.rms * 2.5, '주요 효과음이 배경음악에 묻히지 않음');

  // ── ① 최악의 경우: 음악 + 효과음 여럿이 한꺼번에 ──
  const worst = await page.evaluate(async () => {
    const sr = 44100, off = new OfflineAudioContext(1, sr * 4, sr), eng = Sound.engine(off, off.destination);
    eng.bar(0, 0.05);
    for (const n of Object.keys(Sound.SFX)) eng.sfx(n, 1.5, 1);
    const d = (await off.startRendering()).getChannelData(0);
    let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    return peak;
  });
  console.log(`  모든 효과음을 동시에 낸 최악의 경우 최고 ${db(worst)} dB`);
  check(worst <= 0.925, '한꺼번에 겹쳐도 한계(0.92)를 넘지 않음');

  // ── ② 실제 페이지 ──
  console.log('② 실제 페이지');
  check(await page.evaluate(() => Sound.get().ready) === false, '누르기 전에는 소리가 깨어 있지 않음');
  check(await page.evaluate(() => Sound.peek().ctx) === null, '누르기 전에는 오디오 환경을 만들지 않음');
  await page.click('#pickH');
  await page.waitForFunction(() => Sound.get().ready, null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => Sound.get().ready), '캐릭터를 고르면 소리가 깨어남');
  // 실제 출력 직전에 측정기를 달아 듣는 그대로 잰다
  await page.evaluate(() => {
    const { ctx, eng } = Sound.peek(), an = ctx.createAnalyser();
    an.fftSize = 2048; eng.out.connect(an);
    const buf = new Float32Array(an.fftSize);
    window.__loud = (ms) => new Promise((res) => {
      let peak = 0; const t0 = performance.now();
      const tickFn = () => { an.getFloatTimeDomainData(buf); for (const v of buf) peak = Math.max(peak, Math.abs(v)); if (performance.now() - t0 < ms) setTimeout(tickFn, 15); else res(peak); };
      tickFn();
    });
  });
  const bgm = await page.evaluate(() => window.__loud(1500));
  check(bgm > 0.01, `배경음악이 실제로 흐름(최고 ${bgm.toFixed(3)})`);
  check(await page.evaluate(() => Sound.peek().bar) >= 1, '배경음악 마디가 예약됨');

  const jumpLoud = async () => {
    await page.evaluate(() => { const G = window.__game, c = G.st.chars[G.active]; window.__y0 = c.y; window.__top = c.y; clearInterval(window.__watch); window.__watch = setInterval(() => { window.__top = Math.min(window.__top, G.st.chars[G.active].y); }, 10); });
    const p = page.evaluate(() => window.__loud(500)); await sleep(60); await page.keyboard.down(' '); await sleep(80); await page.keyboard.up(' '); return p;
  };
  const jumped = () => page.evaluate(() => window.__y0 - window.__top > 8);
  await page.click('#bm'); await page.click('#mMusic');
  check(await page.textContent('#mMusic') === '배경음악 꺼짐', '메뉴 글자가 "배경음악 꺼짐"으로 바뀜');
  if (out) await page.screenshot({ path: path.join(out, 'menu.png') });
  await sleep(4500);   // 이미 울리던 음의 꼬리와 메아리가 사라질 때까지
  const silent = await page.evaluate(() => window.__loud(800));
  check(silent < 0.004, `배경음악을 끄면 조용해짐(최고 ${silent.toFixed(4)})`);
  await page.mouse.click(120, 300);   // 메뉴 닫기
  const jump = await jumpLoud();
  check(jump > 0.02, `배경음악을 꺼도 점프 소리는 남(최고 ${jump.toFixed(3)})`);
  check(await jumped(), '실제로 점프함');

  await sleep(900);
  await page.click('#bm'); await page.click('#mSfx');
  check(await page.textContent('#mSfx') === '효과음 꺼짐', '메뉴 글자가 "효과음 꺼짐"으로 바뀜');
  await page.mouse.click(120, 300); await sleep(700);
  const muted = await jumpLoud();
  check(muted < 0.004, `효과음을 끄면 점프 소리가 안 남(최고 ${muted.toFixed(4)})`);
  check(await jumped(), '소리만 꺼지고 점프는 그대로 됨');

  await page.reload();
  await page.waitForFunction(() => window.__game && typeof Sound !== 'undefined');
  check(await page.textContent('#mMusic') === '배경음악 꺼짐' && await page.textContent('#mSfx') === '효과음 꺼짐', '다시 열어도 끈 설정이 기억됨');
  await page.click('#pickL'); await sleep(300);
  await page.click('#bm'); await page.click('#mMusic'); await page.click('#mSfx'); await page.mouse.click(120, 300);
  await page.waitForFunction(() => Sound.get().ready, null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => { const { ctx, eng } = Sound.peek(), an = ctx.createAnalyser(); an.fftSize = 2048; eng.out.connect(an); const buf = new Float32Array(2048);
    window.__loud = (ms) => new Promise((res) => { let peak = 0; const t0 = performance.now(); const f = () => { an.getFloatTimeDomainData(buf); for (const v of buf) peak = Math.max(peak, Math.abs(v)); if (performance.now() - t0 < ms) setTimeout(f, 15); else res(peak); }; f(); }); });
  const back = await page.evaluate(() => window.__loud(1500));
  check(back > 0.01, `다시 켜면 배경음악이 돌아옴(최고 ${back.toFixed(3)})`);

  // 화면을 내리면 멈추는지
  const hid = await page.evaluate(async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 300));
    const a = Sound.peek().ctx.state;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 300));
    return [a, Sound.peek().ctx.state];
  });
  check(hid[0] === 'suspended' && hid[1] === 'running', `화면을 내리면 멈추고 돌아오면 이어짐(${hid.join(' → ')})`);

  check(errors.length === 0, '페이지 오류 없음' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(problems.length ? `\n문제 ${problems.length}개:\n- ` + problems.join('\n- ') : '\n문제 없음');
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
