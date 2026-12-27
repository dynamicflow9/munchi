/**
 * Sound — 효과음과 배경음악. 음원 파일 없이 브라우저의 Web Audio로 그때그때 합성한다.
 *
 * 왜 이렇게 만들었나
 *  - 게임이 index.html 한 파일로 유지된다(내려받을 음원이 없다).
 *  - 배경음악은 이 게임을 위해 새로 지은 24마디짜리 잔잔한 반복 선율이다(바장조, 느린 4박자).
 *
 * 쓰는 법(화면 쪽에서는 이 네 가지만 쓴다)
 *   Sound.unlock();                    // 사용자가 화면을 누른 순간에 부른다. 브라우저는 그 전에는 소리를 허용하지 않는다
 *   Sound.play('jump:l');              // 게임 사건 이름 그대로. 모르는 이름은 조용히 무시한다 → true/false
 *   Sound.set({ music: false });       // 배경음악·효과음 켜고 끄기. 이 브라우저에 기억해 둔다
 *   Sound.get();                       // → { music: true, sfx: true, ready: false }
 *
 * 소리가 나지 않는 환경(오디오 기능 없음, 아직 화면을 누르지 않음)에서도 모든 함수는 오류 없이 그냥 지나간다.
 */
const Sound = (() => {
  'use strict';

  /** 건반 번호(MIDI, 69 = 라 440Hz)를 주파수로. 예: hz(60) → 261.63 */
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  // ── 효과음 ──
  // 짧은 음 조각들의 목록. w 파형, f [시작Hz, 끝Hz], t 시작(초), d 길이(초), v 크기(0~1). n: true 이면 잡음(lp = 저역 통과 Hz)
  const chime = (midis, gap, d, v) => midis.flatMap((m, i) => [
    { w: 'sine', f: [hz(m), hz(m)], t: i * gap, d, v },
    { w: 'triangle', f: [hz(m + 12), hz(m + 12)], t: i * gap, d: d * 0.45, v: v * 0.25 },
  ]);
  /** 오르골 같은 한 음. 노래 퍼즐의 음 블록과 메아리의 노래에 쓴다. */
  const bell = (m) => [
    { w: 'sine', f: [hz(m), hz(m)], d: 0.42, v: 0.22 },
    { w: 'triangle', f: [hz(m + 12), hz(m + 12)], d: 0.14, v: 0.06 },
  ];
  const SFX = {
    // 폰의 작은 스피커는 300Hz 아래를 거의 내지 못한다. 묵직한 소리도 그 위에서 들리게 잡았다
    'jump:h': [{ w: 'triangle', f: [300, 470], d: 0.15, v: 0.26 }],                       // 뭉치: 묵직하게 '붕'
    'jump:l': [{ w: 'sine', f: [560, 1040], d: 0.13, v: 0.2 }],                           // 나래: 가볍게 '뾱'
    'land:h': [{ w: 'triangle', f: [230, 115], d: 0.11, v: 0.24 }, { n: true, lp: 1000, d: 0.07, v: 0.16 }],
    'land:l': [{ w: 'sine', f: [400, 270], d: 0.06, v: 0.1 }],
    sw: [{ w: 'square', f: [900, 900], d: 0.03, v: 0.09 }, { w: 'triangle', f: [hz(88), hz(88)], t: 0.04, d: 0.16, v: 0.2 }],   // 딸깍
    thunk: [{ w: 'triangle', f: [270, 165], d: 0.13, v: 0.24 }, { n: true, lp: 900, d: 0.05, v: 0.12 }],                   // 남의 스위치
    on: [{ w: 'sine', f: [hz(72), hz(72)], d: 0.1, v: 0.16 }, { w: 'sine', f: [hz(79), hz(79)], t: 0.075, d: 0.16, v: 0.16 }],
    off: [{ w: 'sine', f: [hz(76), hz(76)], d: 0.08, v: 0.1 }, { w: 'sine', f: [hz(71), hz(71)], t: 0.06, d: 0.13, v: 0.1 }],
    heavy: [{ w: 'triangle', f: [250, 175], d: 0.1, v: 0.2 }],
    fall: [{ w: 'sine', f: [640, 190], d: 0.4, v: 0.2 }],
    clear: chime([72, 76, 79, 84, 88], 0.085, 0.55, 0.16),
    pick: chime([77, 84], 0.07, 0.3, 0.14),
    swap: [{ w: 'sine', f: [700, 780], d: 0.06, v: 0.1 }],
    // ── 6스테이지부터: 문지기 퍼즐 ──
    note: bell(76),                                                                       // 음 블록(음높이를 모를 때의 기본 소리)
    tone72: bell(72), tone74: bell(74), tone76: bell(76), tone79: bell(79), tone81: bell(81), tone84: bell(84),   // 노래의 음들(도 레 미 솔 라 도)
    tunestep: [{ w: 'sine', f: [hz(96), hz(96)], d: 0.05, v: 0.05 }],
    tunemiss: [{ w: 'triangle', f: [hz(70), hz(70)], d: 0.12, v: 0.14 }, { w: 'triangle', f: [hz(65), hz(65)], t: 0.11, d: 0.2, v: 0.14 }],
    bell: [{ w: 'sine', f: [hz(88), hz(88)], d: 0.5, v: 0.2 }, { w: 'sine', f: [hz(95), hz(95)], d: 0.3, v: 0.08 }, { w: 'triangle', f: [hz(100), hz(100)], d: 0.08, v: 0.06 }],
    riddlemiss: [{ w: 'sine', f: [hz(67), hz(66)], d: 0.16, v: 0.2 }, { w: 'sine', f: [hz(62), hz(60)], t: 0.2, d: 0.28, v: 0.2 }],   // 부엉
    scalestep: chime([79, 86], 0.09, 0.3, 0.15),
    calm: chime([76, 79, 84, 88, 91], 0.1, 0.5, 0.13),                                    // 문지기가 비켜 줌
    sleep: chime([84, 79, 76, 72], 0.16, 0.45, 0.12),                                     // 꾸벅이가 잠듦(자장가처럼 내려감)
    hint: [{ n: true, lp: 2400, d: 0.06, v: 0.1 }, { w: 'sine', f: [hz(84), hz(86)], t: 0.04, d: 0.12, v: 0.08 }],
    // ── 11스테이지부터: 상자와 아이템 ──
    push: [{ n: true, lp: 900, d: 0.1, v: 0.16 }, { w: 'triangle', f: [330, 290], d: 0.1, v: 0.14 }],       // 상자가 한 칸 밀림
    pushno: [{ w: 'triangle', f: [290, 250], d: 0.09, v: 0.16 }],                                           // 못 밂
    cratehome: [{ w: 'sine', f: [480, 900], d: 0.14, v: 0.14 }],                                            // 떨어진 상자가 제자리로
    drop: [{ w: 'sine', f: [620, 400], d: 0.08, v: 0.12 }],
    // ── 16스테이지부터: 구슬 미로판 ──
    roll: [{ n: true, lp: 1600, d: 0.22, v: 0.13 }, { w: 'sine', f: [520, 430], d: 0.2, v: 0.1 }, { w: 'triangle', f: [hz(84), hz(84)], t: 0.2, d: 0.08, v: 0.1 }],   // 데구르르 톡
    tubereset: [{ w: 'sine', f: [700, 440], d: 0.12, v: 0.12 }, { w: 'sine', f: [440, 700], t: 0.1, d: 0.12, v: 0.1 }],
    unlock: [{ w: 'square', f: [1200, 1200], d: 0.03, v: 0.07 }, ...chime([79, 86, 91], 0.07, 0.3, 0.14).map((b) => ({ ...b, t: (b.t || 0) + 0.05 }))],
  };

  /** 게임 사건 이름('jump:l', 'sw:2', 'on:a', 'clear')에 맞는 효과음 이름. 없으면 null. 예: sfxName('sw:2') → 'sw' */
  function sfxName(event) {
    const e = String(event), what = e.split(':')[0];
    if (Object.prototype.hasOwnProperty.call(SFX, e)) return e;
    return Object.prototype.hasOwnProperty.call(SFX, what) ? what : null;
  }

  // ── 배경음악(새로 지은 곡) ──
  const BPM = 76, BEAT = 60 / BPM, BAR = 4 * BEAT, LOOP_BARS = 24;
  // 8마디 화음 진행을 세 번 돈다. bass 뿌리음, pad 길게 깔리는 화음, arp 또르르 울리는 음들
  const CHORDS = [
    { bass: 41, pad: [57, 60, 64], arp: [65, 69, 72, 76] },   // 바(F)
    { bass: 45, pad: [55, 60, 64], arp: [64, 67, 72, 76] },   // 라단조(Am)
    { bass: 46, pad: [57, 62, 65], arp: [65, 70, 74, 77] },   // 내림나(B♭)
    { bass: 48, pad: [55, 60, 62], arp: [67, 72, 74, 79] },   // 다(C)
    { bass: 50, pad: [57, 60, 65], arp: [65, 69, 72, 77] },   // 레단조(Dm)
    { bass: 46, pad: [58, 62, 65], arp: [65, 70, 74, 77] },   // 내림나(B♭)
    { bass: 43, pad: [58, 62, 65], arp: [67, 70, 74, 77] },   // 사단조(Gm)
    { bass: 48, pad: [58, 60, 65], arp: [67, 70, 72, 77] },   // 다(C) 걸림음 → 처음으로
  ];
  // 반 박마다 한 칸(8칸). 숫자는 arp의 몇 번째 음, null은 쉼
  const ARP = [
    [0, null, 2, 1, null, 3, 2, null],
    [0, null, 1, 2, null, 2, 3, 1],
    [0, 2, 1, 3, null, 2, 1, null],
  ];
  // 가락: 마디마다 [시작 박, 길이(박), 건반 번호]. 첫 8마디는 묻고, 다음 8마디는 답하고, 마지막 8마디는 쉰다
  const MELODY = [
    [[0, 1.5, 81], [2, 1, 84], [3, 1, 81]],
    [[0, 2, 79], [2.5, 1.5, 76]],
    [[0, 1.5, 77], [2, 1, 74], [3, 1, 77]],
    [[0, 3, 79]],
    [[0, 1.5, 81], [2, 1, 77], [3, 1, 74]],
    [[0, 2, 77], [2.5, 1.5, 74]],
    [[0, 1, 74], [1, 1, 77], [2, 1, 79], [3, 1, 82]],
    [[0, 1, 81], [1, 3, 79]],
    [[1, 1, 72], [2, 1, 77], [3, 1, 81]],
    [[0, 1.5, 79], [2, 2, 76]],
    [[1, 1, 74], [2, 1, 77], [3, 1, 81]],
    [[0, 2, 79], [2.5, 1.5, 74]],
    [[0, 1.5, 84], [2, 1, 81], [3, 1, 77]],
    [[0, 2, 74], [2, 2, 77]],
    [[0, 1.5, 79], [2, 1, 77], [3, 1, 74]],
    [[0, 3, 72]],
  ];

  /**
   * 한 마디에 울릴 음들(순수 계산, 소리는 내지 않는다).
   * @param {number} bar 0부터 세는 마디 번호. 24마디마다 되풀이된다
   * @returns {{inst: 'pad'|'bass'|'pluck'|'lead', at: number, dur: number, midi: number, vol: number}[]} at·dur 단위는 박
   * 예: barNotes(0).filter((n) => n.inst === 'lead').length → 3
   */
  function barNotes(bar) {
    const b = ((Math.floor(bar) % LOOP_BARS) + LOOP_BARS) % LOOP_BARS, part = Math.floor(b / 8), ch = CHORDS[b % 8], out = [];
    for (const m of ch.pad) out.push({ inst: 'pad', at: 0, dur: 4, midi: m, vol: 1 });
    out.push({ inst: 'bass', at: 0, dur: 3, midi: ch.bass, vol: 1 });
    const pat = ARP[part === 2 ? (b % 2 ? 1 : 2) : b % 2];
    pat.forEach((idx, i) => { if (idx != null) out.push({ inst: 'pluck', at: i / 2, dur: 1.5, midi: ch.arp[idx], vol: i === 0 ? 1 : 0.7 }); });
    for (const [at, dur, midi] of MELODY[b] || []) out.push({ inst: 'lead', at, dur, midi, vol: 1 });
    return out;
  }

  // ── 소리 내기: 주어진 오디오 환경(ctx)에 악기와 효과음을 만든다 ──
  const MUSIC_VOL = 0.85, SFX_VOL = 1.4;

  /**
   * @param {BaseAudioContext} ctx 실제 재생용 AudioContext 또는 검사용 OfflineAudioContext
   * @param {AudioNode} dest 최종 출력(보통 ctx.destination)
   * @returns {{sfx(name, t, vol), bar(bar, t0), mix(want, now), out: AudioNode}}
   */
  function engine(ctx, dest) {
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const lowpass = (f) => { const q = ctx.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = f; q.Q.value = 0.4; return q; };
    const master = gain(0.9), sfxBus = gain(SFX_VOL), musicBus = gain(MUSIC_VOL);
    sfxBus.connect(master); musicBus.connect(master);
    if (ctx.createWaveShaper) {
      // 여러 소리가 겹쳐 지나치게 커질 때만 부드럽게 눌러 찢어지지 않게 한다. 보통 크기(0.6 이하)는 그대로 지나간다.
      // (브라우저의 자동 압축기는 짧은 소리를 절반으로 줄이는 등 크기를 제멋대로 바꿔서 쓰지 않는다)
      const N = 4097, curve = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const x = (i / (N - 1)) * 4 - 2, a = Math.abs(x);       // 입력 -2 ~ 2
        curve[i] = (Math.sign(x) * (a <= 0.6 ? a : 0.6 + 0.32 * Math.tanh((a - 0.6) / 0.32))) / 2;   // 아무리 커도 0.92를 넘지 않는다
      }
      const pre = gain(0.5), soft = ctx.createWaveShaper(), post = gain(2);
      soft.curve = curve;
      master.connect(pre); pre.connect(soft); soft.connect(post); post.connect(dest);
    } else master.connect(dest);

    const padLP = lowpass(1500), leadLP = lowpass(2600), pluckBus = gain(1);
    const echoIn = gain(1), echo = ctx.createDelay(1.5), back = gain(0.3), wet = gain(0.28);   // 은은한 메아리
    echo.delayTime.value = BEAT * 0.75;
    echoIn.connect(echo); echo.connect(back); back.connect(echo); echo.connect(wet); wet.connect(musicBus);
    padLP.connect(musicBus); leadLP.connect(musicBus); leadLP.connect(echoIn); pluckBus.connect(musicBus); pluckBus.connect(echoIn);

    let noise = null;
    const noiseBuf = () => {
      if (!noise) {
        noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      return noise;
    };
    const osc = (type, f, t, end, to) => {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.setValueAtTime(f, t);
      o.connect(to); o.start(t); o.stop(end);
      return o;
    };

    function sfx(name, t, vol) {
      for (const b of SFX[name] || []) {
        const at = t + (b.t || 0), end = at + b.d, g = ctx.createGain();
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(b.v * vol, at + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        if (b.n) {
          const src = ctx.createBufferSource(), lp = lowpass(b.lp || 500);
          src.buffer = noiseBuf(); src.connect(lp); lp.connect(g); src.start(at); src.stop(end + 0.03);
        } else {
          const o = osc(b.w || 'sine', b.f[0], at, end + 0.03, g);
          if (b.f[1] !== b.f[0]) o.frequency.exponentialRampToValueAtTime(b.f[1], end);
        }
        g.connect(sfxBus);
      }
    }

    function note(n, t) {
      const f = hz(n.midi), len = n.dur * BEAT, g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      if (n.inst === 'pad') {                                   // 천천히 부풀었다 다음 마디와 겹치며 사라진다
        const peak = 0.034 * n.vol, end = t + len + 1.2;
        g.gain.linearRampToValueAtTime(peak, t + 1.0);
        g.gain.setValueAtTime(peak, t + len - 0.1);
        g.gain.linearRampToValueAtTime(0, end);
        for (const cents of [-5, 5]) osc('triangle', f, t, end + 0.05, g).detune.value = cents;
        g.connect(padLP);
      } else if (n.inst === 'bass') {
        const peak = 0.075 * n.vol, end = t + len;
        g.gain.linearRampToValueAtTime(peak, t + 0.03);
        g.gain.exponentialRampToValueAtTime(peak * 0.45, t + 0.9);
        g.gain.setValueAtTime(peak * 0.45, end - 0.4);
        g.gain.linearRampToValueAtTime(0, end);
        osc('triangle', f, t, end + 0.05, g);
        const up = gain(0.4); up.connect(g);                    // 작은 스피커에서도 들리도록 한 옥타브 위를 살짝 더한다
        osc('sine', f * 2, t, end + 0.05, up);
        g.connect(musicBus);
      } else if (n.inst === 'pluck') {                          // 오르골처럼 또르르
        const end = t + 1.1;
        g.gain.linearRampToValueAtTime(0.11 * n.vol, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        osc('sine', f, t, end + 0.05, g);
        const hi = ctx.createGain();
        hi.gain.setValueAtTime(0, t);
        hi.gain.linearRampToValueAtTime(0.026 * n.vol, t + 0.004);
        hi.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        osc('sine', f * 3, t, t + 0.3, hi);
        hi.connect(pluckBus); g.connect(pluckBus);
      } else {                                                  // lead: 가락. 길게 끄는 음에는 잔떨림을 조금 준다
        const peak = 0.092 * n.vol, hold = Math.max(t + 0.36, t + len), end = hold + 0.5;
        g.gain.linearRampToValueAtTime(peak, t + 0.035);
        g.gain.exponentialRampToValueAtTime(peak * 0.6, t + 0.35);
        g.gain.setValueAtTime(peak * 0.6, hold);
        g.gain.linearRampToValueAtTime(0, end);
        const o = osc('triangle', f, t, end + 0.05, g), depth = ctx.createGain();
        depth.gain.setValueAtTime(0, t);
        depth.gain.linearRampToValueAtTime(5, t + 0.7);         // 단위: 센트(반음의 1/100)
        osc('sine', 4.8, t, end + 0.05, depth);
        depth.connect(o.detune);
        g.connect(leadLP);
      }
    }

    return {
      sfx,
      /** bar번 마디를 t0(초)부터 울리도록 예약한다. */
      bar(bar, t0) { for (const n of barNotes(bar)) note(n, t0 + n.at * BEAT); },
      /** 켜고 끄기를 부드럽게 반영한다. */
      mix(want, now) {
        musicBus.gain.setTargetAtTime(want.music ? MUSIC_VOL : 0, now, 0.12);
        sfxBus.gain.setTargetAtTime(want.sfx ? SFX_VOL : 0, now, 0.02);
      },
      out: master,
    };
  }

  // ── 재생 관리: 잠금 풀기, 배경음악 미리 예약하기, 설정 기억 ──
  const AHEAD = 1.2, SAVE_KEY = 'mungchi-narae:sound';

  /**
   * 소리 담당 하나를 만든다. 보통은 아래의 기본 담당(Sound.unlock 등)을 쓰고, 검사할 때만 직접 만든다.
   * @param {{AudioContext?: Function, storage?: Storage, doc?: Document, every?: Function}} env 실행 환경(없으면 소리 없이 동작)
   */
  function make(env) {
    env = env || {};
    const want = { music: true, sfx: true }, last = {};
    let ctx = null, eng = null, timer = null, bar = 0, at = 0;
    let waiting = false, queued = 0;   // 잠금이 풀리기를 기다리는 중인지, 그동안 미리 예약해 둔 효과음 수
    try {
      const s = JSON.parse((env.storage && env.storage.getItem(SAVE_KEY)) || 'null');
      if (s && typeof s === 'object') { want.music = s.music !== false; want.sfx = s.sfx !== false; }
    } catch (e) { /* 저장 불가 환경이거나 손상된 값: 기본값(둘 다 켬) */ }

    const running = () => !!ctx && ctx.state === 'running';
    /** 배경음악을 조금 앞까지만 예약해 둔다(1초에 네 번쯤 불린다). */
    function pump() {
      if (!running() || !want.music) return;
      const now = ctx.currentTime;
      if (at < now) at = now + 0.12;                            // 처음이거나, 꺼 두었다가 다시 켠 경우
      while (at < now + AHEAD) { eng.bar(bar++, at); at += BAR; }
    }
    function resume() {
      if (!ctx || ctx.state === 'running' || !ctx.resume) return;
      try {
        const p = ctx.resume();
        if (p && p.then) {
          waiting = true;
          p.then(() => { waiting = false; queued = 0; pump(); }, () => { waiting = false; queued = 0; });
        }
      } catch (e) { /* 아직 허용되지 않음 */ }
    }
    function unlock() {
      try {
        if (!ctx) {
          if (!env.AudioContext) return false;
          ctx = new env.AudioContext();
          eng = engine(ctx, ctx.destination);
          eng.mix(want, ctx.currentTime);
          timer = (env.every || ((fn, ms) => setInterval(fn, ms)))(pump, 250);
          if (env.doc && env.doc.addEventListener) {
            env.doc.addEventListener('visibilitychange', () => {   // 화면을 내리면 멈추고, 돌아오면 이어서
              try { if (env.doc.hidden) { if (ctx.suspend) ctx.suspend(); } else resume(); } catch (e) { /* 닫힌 뒤 */ }
            });
          }
        }
        resume(); pump();
        return true;
      } catch (e) { return false; }
    }
    function play(event, vol) {
      const name = sfxName(event);
      if (!name || !want.sfx || !ctx) return false;
      // 화면을 처음 누른 바로 그 순간에는 잠금이 아직 풀리는 중이다. 그때 낸 소리 몇 개는 예약해 두면 풀리자마자 난다
      const early = !running();
      if (early && !(waiting && ctx.state === 'suspended' && queued < 4)) return false;
      const now = ctx.currentTime;
      if (last[name] != null && now - last[name] < 0.05) return false;   // 같은 소리가 한꺼번에 겹치지 않게
      last[name] = now;
      if (early) queued++;
      try { eng.sfx(name, now + 0.005, vol == null ? 1 : Math.max(0, Math.min(1.5, +vol || 0))); } catch (e) { return false; }
      return true;
    }
    function set(patch) {
      if (patch && typeof patch === 'object') {
        if (typeof patch.music === 'boolean') want.music = patch.music;
        if (typeof patch.sfx === 'boolean') want.sfx = patch.sfx;
      }
      try { if (env.storage) env.storage.setItem(SAVE_KEY, JSON.stringify(want)); } catch (e) { /* 저장 불가 환경 */ }
      if (ctx && eng) { try { eng.mix(want, ctx.currentTime); pump(); } catch (e) { /* 닫힌 뒤 */ } }
      return get();
    }
    const get = () => ({ music: want.music, sfx: want.sfx, ready: running() });
    return {
      unlock, play, set, get,
      /** 검사용: 내부 오디오 환경과 다음에 예약할 마디. */
      peek: () => ({ ctx, eng, bar, at }),
      close() { if (timer != null && typeof clearInterval === 'function') clearInterval(timer); timer = null; try { if (ctx && ctx.close) ctx.close(); } catch (e) { /* 이미 닫힘 */ } ctx = null; eng = null; },
    };
  }

  // 기본 담당: 브라우저에서 처음 쓸 때 만든다. 브라우저가 아니면 소리 없이 동작한다
  let main = null;
  const inst = () => {
    if (!main) {
      const w = typeof window !== 'undefined' ? window : {};
      let storage = null;
      try { storage = w.localStorage || null; } catch (e) { /* 저장소 접근이 막힌 환경 */ }
      main = make({ AudioContext: w.AudioContext || w.webkitAudioContext, storage, doc: w.document });
    }
    return main;
  };

  return {
    unlock: () => inst().unlock(),
    play: (event, vol) => inst().play(event, vol),
    set: (patch) => inst().set(patch),
    get: () => inst().get(),
    peek: () => inst().peek(),
    make, engine, barNotes, sfxName, hz, SFX, BPM, BEAT, BAR, LOOP_BARS, SAVE_KEY,
  };
})();
if (typeof module !== 'undefined') module.exports = Sound;
