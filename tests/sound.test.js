/**
 * 소리 모듈 테스트: 악보 계산, 효과음 표, 켜고 끄기·잠금 풀기 동작.
 * 실제 소리는 내지 않고, 오디오 환경을 흉내 낸 대역으로 "무엇을 예약했는지"만 본다.
 * 실행: node --test tests/sound.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

/** CORE_FROM_HTML처럼, 합쳐진 index.html 안의 코드로도 같은 테스트를 돌릴 수 있다. */
function loadSound() {
  const html = process.env.SOUND_FROM_HTML;
  if (!html) return require('../src/io/sound.js');
  const m = fs.readFileSync(path.resolve(html), 'utf8').match(/<script id="sound">([\s\S]*?)<\/script>/);
  assert.ok(m, 'index.html 안에 sound 스크립트가 있어야 함');
  const mod = { exports: {} };
  new Function('module', m[1])(mod);
  return mod.exports;
}
const Sound = loadSound();
const Core = require('../src/core/core.js');

// ── 오디오 환경 대역 ──
function fakeAudio() {
  const log = { osc: 0, started: [], stopped: [], gains: [], contexts: 0 };
  const param = (v) => {
    const p = { value: v, events: [] };
    for (const k of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime']) {
      p[k] = (val, t) => { assert.ok(Number.isFinite(val) && Number.isFinite(t), `${k}(${val}, ${t})`); if (k[0] === 'e') assert.ok(val > 0, '지수 변화의 목표는 0보다 커야 함'); p.events.push([k, val, t]); };
    }
    p.setTargetAtTime = (val, t, c) => { assert.ok(Number.isFinite(val) && Number.isFinite(t) && c > 0); p.target = val; p.events.push(['target', val, t]); };
    return p;
  };
  const node = (extra) => Object.assign({ connect(to) { assert.ok(to, '연결 대상이 있어야 함'); return to; } }, extra);
  class Ctx {
    constructor() { log.contexts++; this.currentTime = 10; this.state = 'suspended'; this.sampleRate = 44100; this.destination = node({}); log.ctx = this; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    close() { this.state = 'closed'; }
    createGain() { const g = node({ gain: param(1) }); log.gains.push(g); return g; }
    createBiquadFilter() { return node({ type: '', frequency: param(350), Q: param(1) }); }
    createDelay() { return node({ delayTime: param(0) }); }
    createWaveShaper() { return node({ curve: null }); }
    createBuffer(ch, len) { const d = new Float32Array(len); return { getChannelData: () => d }; }
    createBufferSource() { return node({ buffer: null, start(t) { log.started.push(t); }, stop(t) { log.stopped.push(t); } }); }
    createOscillator() {
      log.osc++;
      return node({ type: 'sine', frequency: param(440), detune: param(0), start(t) { log.started.push(t); }, stop(t) { log.stopped.push(t); } });
    }
  }
  const mem = {};
  const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  return { Ctx, log, storage, mem };
}
const quiet = (extra) => Object.assign({ every: () => null }, extra);   // 타이머 없이(테스트가 바로 끝나도록)

// ── 악보 ──
test('건반 번호 → 주파수', () => {
  assert.strictEqual(Sound.hz(69), 440);
  assert.ok(Math.abs(Sound.hz(60) - 261.63) < 0.01);
  assert.ok(Math.abs(Sound.hz(81) - 880) < 1e-9);
});

test('배경음악: 24마디가 되풀이되고 모든 음이 올바른 범위', () => {
  assert.strictEqual(Sound.LOOP_BARS, 24);
  assert.deepStrictEqual(Sound.barNotes(0), Sound.barNotes(24));
  assert.deepStrictEqual(Sound.barNotes(5), Sound.barNotes(29));
  for (let b = 0; b < Sound.LOOP_BARS; b++) {
    const notes = Sound.barNotes(b);
    assert.ok(notes.length >= 6, `${b}마디에 음이 너무 적음`);
    for (const n of notes) {
      assert.ok(['pad', 'bass', 'pluck', 'lead'].includes(n.inst));
      assert.ok(Number.isInteger(n.midi) && n.midi >= 36 && n.midi <= 96, `${b}마디 음높이 ${n.midi}`);
      assert.ok(n.at >= 0 && n.at < 4 && n.dur > 0 && n.vol > 0 && n.vol <= 1, `${b}마디 박자`);
    }
  }
});

test('배경음악: 가락은 바장조 음만 쓰고, 마지막 8마디는 쉰다', () => {
  const scale = new Set([5, 7, 9, 10, 0, 2, 4]);   // 파 솔 라 시♭ 도 레 미
  let leads = 0;
  for (let b = 0; b < 24; b++) {
    const lead = Sound.barNotes(b).filter((n) => n.inst === 'lead');
    if (b >= 16) assert.strictEqual(lead.length, 0, `${b}마디는 가락이 쉬어야 함`);
    else assert.ok(lead.length >= 1, `${b}마디에 가락이 있어야 함`);
    for (const n of lead) { leads++; assert.ok(scale.has(n.midi % 12), `${b}마디 가락 음 ${n.midi}`); assert.ok(n.at + n.dur <= 4.0001, '가락이 마디를 넘지 않음'); }
  }
  assert.ok(leads >= 30);
  for (let b = 0; b < 24; b++) for (const n of Sound.barNotes(b)) assert.ok(scale.has(n.midi % 12), `${b}마디 ${n.inst} 음 ${n.midi}이 조에서 벗어남`);
});

// ── 효과음 표 ──
test('효과음: 게임이 내는 모든 사건에 소리가 있다', () => {
  const events = ['jump:h', 'jump:l', 'land:h', 'land:l', 'heavy:h', 'fall:h', 'fall:l', 'sw:0', 'sw:3', 'thunk:1', 'on:a', 'off:b', 'clear'];
  for (const e of events) assert.ok(Sound.sfxName(e), `${e}에 맞는 효과음이 없음`);
  assert.strictEqual(Sound.sfxName('sw:2'), 'sw');
  assert.strictEqual(Sound.sfxName('jump:l'), 'jump:l');
  assert.strictEqual(Sound.sfxName('모르는것'), null);
  assert.strictEqual(Sound.sfxName('constructor'), null);
  assert.strictEqual(Sound.sfxName('__proto__:x'), null);
});

test('효과음: core.js가 실제로 내는 사건 이름을 빠짐없이 다룬다', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/core/core.js'), 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/ev\.push\(\(?'([a-z]+):?'/g)) names.add(m[1]);
  for (const m of src.matchAll(/'(on|off):'/g)) names.add(m[1]);
  assert.ok(names.size >= 8, '사건 이름을 찾지 못함: ' + [...names]);
  for (const what of names) assert.ok(Sound.sfxName(what + ':h') || Sound.sfxName(what), `${what} 사건의 효과음이 없음`);
});

test('효과음: 길이·크기·주파수가 안전한 범위', () => {
  for (const [name, blips] of Object.entries(Sound.SFX)) {
    assert.ok(blips.length >= 1, name);
    let end = 0;
    for (const b of blips) {
      assert.ok(b.d > 0 && b.d <= 0.6 && b.v > 0 && b.v <= 0.3, `${name} 길이/크기`);
      if (!b.n) for (const f of b.f) assert.ok(f >= 40 && f <= 4000, `${name} 주파수 ${f}`);
      end = Math.max(end, (b.t || 0) + b.d);
    }
    assert.ok(end <= 1, `${name}이 1초를 넘음`);
  }
});

// ── 재생 관리 ──
test('오디오 기능이 없거나 화면을 누르기 전에는 조용히 지나간다', () => {
  const none = Sound.make({});
  assert.strictEqual(none.unlock(), false);
  assert.strictEqual(none.play('jump:l'), false);
  assert.deepStrictEqual(none.get(), { music: true, sfx: true, ready: false });
  none.set({ music: false });
  assert.strictEqual(none.get().music, false);

  const a = fakeAudio(), s = Sound.make(quiet({ AudioContext: a.Ctx, storage: a.storage }));
  assert.strictEqual(s.play('jump:l'), false, '잠금을 풀기 전에는 소리를 내지 않음');
  assert.strictEqual(a.log.contexts, 0, '누르기 전에는 오디오 환경을 만들지 않음');
});

test('잠금 풀기: 한 번만 만들고, 배경음악을 앞당겨 예약한다', () => {
  const a = fakeAudio(), s = Sound.make(quiet({ AudioContext: a.Ctx, storage: a.storage }));
  assert.strictEqual(s.unlock(), true);
  assert.strictEqual(s.unlock(), true);
  assert.strictEqual(a.log.contexts, 1);
  assert.strictEqual(s.get().ready, true);
  const p = s.peek();
  assert.ok(p.bar >= 1, '첫 마디가 예약되어야 함');
  assert.ok(p.at >= a.log.ctx.currentTime + 1.2, '1.2초 앞까지 예약');
  assert.ok(a.log.osc > 10, '악기 소리가 만들어져야 함');
  for (const t of a.log.started) assert.ok(t >= a.log.ctx.currentTime, '과거 시각에 예약하지 않음');
  // 시간이 흐르면 다음 마디를 이어서 예약한다
  const before = p.bar;
  a.log.ctx.currentTime += Sound.BAR * 2;
  s.set({});
  assert.ok(s.peek().bar > before);
  s.close();
});

test('효과음: 켜져 있을 때만 나고, 같은 소리는 겹쳐 내지 않는다', () => {
  const a = fakeAudio(), s = Sound.make(quiet({ AudioContext: a.Ctx, storage: a.storage }));
  s.set({ music: false });
  s.unlock();
  const base = a.log.osc;
  assert.strictEqual(s.play('jump:l'), true);
  assert.strictEqual(a.log.osc, base + 1);
  assert.strictEqual(s.play('jump:l'), false, '0.05초 안의 같은 소리는 건너뜀');
  assert.strictEqual(s.play('jump:h'), true, '다른 소리는 난다');
  a.log.ctx.currentTime += 0.2;
  assert.strictEqual(s.play('sw:1'), true);
  assert.strictEqual(s.play('없는소리'), false);
  s.set({ sfx: false });
  a.log.ctx.currentTime += 0.2;
  const off = a.log.osc;
  assert.strictEqual(s.play('jump:l'), false);
  assert.strictEqual(a.log.osc, off, '꺼 두면 아무것도 만들지 않음');
  s.close();
});

test('배경음악 끄기: 더 예약하지 않고, 다시 켜면 이어진다', () => {
  const a = fakeAudio(), s = Sound.make(quiet({ AudioContext: a.Ctx, storage: a.storage }));
  s.set({ music: false });
  s.unlock();
  assert.strictEqual(s.peek().bar, 0, '꺼 둔 채로는 예약하지 않음');
  s.set({ music: true });
  assert.ok(s.peek().bar >= 1);
  const n = s.peek().bar;
  s.set({ music: false });
  a.log.ctx.currentTime += 30;
  s.set({});
  assert.strictEqual(s.peek().bar, n);
  s.set({ music: true });
  assert.ok(s.peek().bar > n);
  assert.ok(s.peek().at > a.log.ctx.currentTime, '다시 켜면 지금 시각부터');
  s.close();
});

test('설정은 기억되고, 손상된 값은 기본값으로', () => {
  const a = fakeAudio();
  Sound.make(quiet({ storage: a.storage })).set({ music: false, sfx: true });
  assert.deepStrictEqual(JSON.parse(a.mem[Sound.SAVE_KEY]), { music: false, sfx: true });
  assert.strictEqual(Sound.make(quiet({ storage: a.storage })).get().music, false);
  a.mem[Sound.SAVE_KEY] = '{깨진 값';
  assert.deepStrictEqual(Sound.make(quiet({ storage: a.storage })).get(), { music: true, sfx: true, ready: false });
  const broken = { getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); } };
  const s = Sound.make(quiet({ storage: broken }));
  assert.doesNotThrow(() => s.set({ sfx: false }));
  assert.strictEqual(s.get().sfx, false);
  // 이상한 값은 무시
  s.set({ music: 'yes', sfx: 0 }); s.set(null); s.set('x');
  assert.deepStrictEqual(s.get(), { music: true, sfx: false, ready: false });
});

test('처음 누른 순간: 잠금이 풀리는 동안 낸 소리는 몇 개만 예약해 둔다', async () => {
  const a = fakeAudio();
  let open = null;
  class Slow extends a.Ctx { resume() { return new Promise((res) => { open = () => { this.state = 'running'; res(); }; }); } }
  const s = Sound.make(quiet({ AudioContext: Slow, storage: a.storage }));
  s.unlock();
  assert.strictEqual(s.get().ready, false);
  assert.strictEqual(s.peek().bar, 0, '풀리기 전에는 배경음악을 예약하지 않음');
  assert.strictEqual(s.play('pick'), true, '누른 순간의 소리는 예약됨');
  assert.strictEqual(s.play('pick'), false, '같은 소리는 겹치지 않음');
  for (const e of ['jump:l', 'jump:h', 'land:l']) assert.strictEqual(s.play(e), true);
  assert.strictEqual(s.play('land:h'), false, '풀리기 전에는 4개까지만');
  open(); await null; await null;
  assert.strictEqual(s.get().ready, true);
  assert.ok(s.peek().bar >= 1, '풀리면 배경음악이 시작됨');
  assert.strictEqual(s.play('land:h'), true);
  s.close();
});

test('잠금이 끝내 풀리지 않으면 소리를 쌓아 두지 않는다', async () => {
  const a = fakeAudio();
  class Never extends a.Ctx { resume() { return Promise.reject(new Error('허용 안 됨')); } }
  const s = Sound.make(quiet({ AudioContext: Never, storage: a.storage }));
  s.unlock(); await null; await null;
  const n = a.log.osc;
  assert.strictEqual(s.play('jump:l'), false);
  assert.strictEqual(a.log.osc, n);
  s.close();
});

test('보호 장치: 보통 크기는 그대로, 지나치게 큰 소리만 1 아래로 누른다', () => {
  const a = fakeAudio();
  let shaper = null;
  class Ctx extends a.Ctx { createWaveShaper() { shaper = super.createWaveShaper(); return shaper; } }
  Sound.engine(new Ctx(), {});
  const c = shaper.curve, at = (x) => { const p = ((x + 2) / 4) * (c.length - 1), i = Math.floor(p), f = p - i; return (c[i] * (1 - f) + c[Math.min(i + 1, c.length - 1)] * f) * 2; };
  for (const x of [0, 0.1, -0.3, 0.5, -0.6]) assert.ok(Math.abs(at(x) - x) < 1e-3, `${x}는 그대로 지나가야 함: ${at(x)}`);
  for (const x of [0.9, 1.2, 1.6, 2, -2]) assert.ok(Math.abs(at(x)) <= 0.921 && Math.abs(at(x)) > 0.6, `${x}는 눌려야 함: ${at(x)}`);
  for (let x = -2; x < 2; x += 0.01) assert.ok(at(x + 0.01) >= at(x) - 1e-6, '순서가 뒤집히지 않음');
});

test('오디오 환경을 만들다 실패해도 게임은 멈추지 않는다', () => {
  class Bad { constructor() { throw new Error('오디오 장치 없음'); } }
  const s = Sound.make(quiet({ AudioContext: Bad }));
  assert.strictEqual(s.unlock(), false);
  assert.strictEqual(s.play('clear'), false);
});

test('게임 규칙과 맞물림: 실제 플레이에서 나온 사건이 모두 소리로 이어진다', () => {
  const st = Core.newState(0, 1);
  const seen = new Set();
  for (let f = 0; f < 240; f++) {
    const inp = { h: { r: f % 90 < 60, l: false, j: f % 45 === 0 }, l: { r: f % 80 < 50, l: false, j: f % 30 === 0 } };
    for (const e of Core.step(st, inp, { h: 'local', l: 'local' })) seen.add(e);
  }
  assert.ok(seen.size >= 2, '사건이 나와야 함: ' + [...seen]);
  for (const e of seen) assert.ok(Sound.sfxName(e), `${e}에 소리가 없음`);
});
