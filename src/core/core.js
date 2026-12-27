/**
 * Core — 뭉치와 나래의 게임 규칙 (DOM·네트워크와 무관한 순수 로직).
 *
 * 목적: 두 캐릭터의 물리, 장치(발판·문·다리·승강기·스위치 블록), 스테이지 클리어 판정.
 * 한 프레임 흐름: 입력 → step() → 상태(state) 변경 → 화면은 state만 읽어 그림.
 *
 * 두 기기 원칙: 각 기기는 자기 캐릭터와 자기 스위치만 계산해 알려 준다.
 *   문·다리·승강기는 발판과 스위치 상태에서 정해지므로 두 기기가 각자 계산해도 같아진다.
 *
 * 예제:
 *   const st = Core.newState(0);                       // 1스테이지
 *   Core.step(st, { h: { r: true }, l: {} }, { h: 'local', l: 'local' });
 *   st.chars.h.x;                                      // 뭉치가 오른쪽으로 조금 이동
 */
const Core = (() => {
  'use strict';

  const T = 32;            // 타일 한 칸(px)
  const DT = 1 / 60;       // 고정 시간 간격(초) — 기기 성능과 무관하게 같은 물리
  const G = 1700;          // 중력(px/s²)
  const MAX_FALL = 760;
  const COYOTE = 0.09;     // 발이 떨어진 뒤에도 점프를 받아 주는 시간
  const BUFFER = 0.12;     // 착지 직전 누른 점프를 기억하는 시간
  const JUMP_CUT = 0.45;   // 점프 버튼을 일찍 떼면 낮게 뜀
  const HEAD_BOOST = 1.15; // 뭉치 머리 위에서 뛰면 더 높이
  const LIFT_SPEED = 64;   // 승강기 속도(px/s)

  /** 캐릭터 제원. h = 뭉치(무거움), l = 나래(가벼움). */
  const CHAR = {
    h: { w: 26, h: 24, speed: 140, jump: 520, glide: 0 },
    l: { w: 18, h: 28, speed: 165, jump: 620, glide: 85 },
  };
  const ROLES = ['h', 'l'];
  const other = (r) => (r === 'h' ? 'l' : 'h');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /**
   * 지도 한 줄 만들기. 지정하지 않은 칸은 빈칸('.').
   * @param {number} w 줄 길이
   * @param {...Array} parts [시작 열, 문자열, 반복 횟수(선택)]
   * @returns {string}
   * 예: R(8, [2, 'H'], [4, '#', 3]) → '..H.###.'
   */
  function R(w, ...parts) {
    const a = new Array(w).fill('.');
    for (const [col, str, n] of parts) {
      const t = n ? str.repeat(n) : str;
      for (let i = 0; i < t.length; i++) a[col + i] = t[i];
    }
    return a.join('');
  }
  /** 같은 줄을 n번 반복. */
  const rows = (n, line) => new Array(n).fill(line);

  /**
   * 스테이지 정의.
   * 지도 문자:
   *   # 땅   . 빈칸   H/L 시작점   E 출구
   *   소문자 = 발판, 대문자 = 문(gate)·다리(bridge) 칸
   *   1~9 = 스위치 블록(아래에서 머리로 치면 켜짐/꺼짐, 주인만 가능)
   *   % = 뭉치 화면에만 보이는 땅   & = 나래 화면에만 보이는 땅   (둘 다 실제로는 단단함)
   *   ? = 뭉치 화면에만 그려지는 가짜 땅   ! = 나래 화면에만 그려지는 가짜 땅   (실제로는 비어 있음)
   * plates: 누가 밟을 수 있나('any' | 'h' | 'l'),  switches: 스위치 주인('h' | 'l')
   * links / lifts 의 연결 규칙(문은 열림, 다리는 놓임, 승강기는 올라감을 '켜짐'이라 한다):
   *   code가 있으면 → 적힌 스위치들이 이번 판의 조합과 모두 같을 때만 켜짐
   *   xor가 있으면 → 적힌 것 중 켜진 개수가 홀수면 base의 반대, 짝수면 base (칠 때마다 뒤집히는 장치)
   *   둘 다 없으면 → off 중 하나라도 켜져 있으면 꺼짐 → on 중 하나라도 켜져 있으면 켜짐 → 아니면 base
   * lifts: tx 열, w 폭, rest/top = 윗면이 닿는 타일 행의 위쪽 모서리(꺼짐/켜짐 위치).
   * 주의: 문을 여는 발판은 그 문에서 2칸 이상 떼어 놓는다(붙어 있으면 혼자 밟고 지나갈 수 있음).
   */
  const DEFS = [
    {
      name: '먼저 가, 잡아 줄게',
      map: [
        '..................#............#........',
        '..................#............#........',
        '..................#............#........',
        '..................#............#........',
        '..................#............#........',
        '..................#............#........',
        '..................#............#........',
        '..................#............#........',
        '..................A............C........',
        '..H.L...##....a...A...b...cc...C..d.EE..',
        '########################################',
        '########################################',
      ],
      plates: { a: 'any', b: 'any', c: 'h', d: 'any' },
      links: { A: { kind: 'gate', on: 'ab' }, C: { kind: 'gate', on: 'cd' } },
      signs: [
        { tx: 13, ty: 6, text: '발판을 밟고 있는 동안만 문이 열려요' },
        { tx: 26, ty: 6, text: '넓은 발판은 뭉치만 누를 수 있어요' },
      ],
    },
    {
      // 딸깍 다리: 스위치는 친 채로 남는다. 1번은 첫 다리를 놓지만 (처음엔 놓여 있던) 셋째 다리를 접고, 3번이 그것을 되돌린다.
      name: '딸깍, 다리가 뒤집혀',
      map: [
        ...rows(8, R(50)),
        R(50, [20, '2']),
        R(50, [6, '1'], [34, '3']),
        R(50),
        R(50, [2, 'H'], [4, 'L'], [47, 'EE']),
        R(50, [0, '#', 10], [10, 'A', 7], [17, '#', 7], [24, 'B', 7], [31, '#', 7], [38, 'C', 7], [45, '#', 5]),
        R(50, [0, '#', 10], [17, '#', 7], [31, '#', 7], [45, '#', 5]),
      ],
      switches: { 1: 'h', 2: 'l', 3: 'h' },
      links: {
        A: { kind: 'bridge', xor: '1' },
        B: { kind: 'bridge', xor: '2' },
        C: { kind: 'bridge', base: true, xor: '13' },
      },
      signs: [
        { tx: 5, ty: 5, text: '블록을 밑에서 머리로 치면 켜진 채로 남아요' },
        { tx: 20, ty: 4, text: '블록 밑의 점은 뒤집히는 다리예요. 채워지면 놓인 상태' },
      ],
    },
    {
      // 서로 다른 화면: 허공의 디딤돌은 뭉치 화면에만 보이고(나래가 건넘), 널빤지 다리의 가짜 칸은 뭉치 화면에만 진짜처럼 보인다.
      name: '내 눈에만 보여',
      map: [
        ...rows(7, R(56)),
        R(56, [13, '%%']),
        R(56, [29, '1']),
        R(56, [18, '%%']),
        R(56, [10, '%%']),
        R(56, [2, 'H'], [4, 'L'], [52, 'EE']),
        R(56, [0, '#', 8], [8, 'K', 18], [26, '#', 8], [34, '##?##??#?##??#'], [48, '#', 8]),
        R(56, [0, '#', 8], [26, '#', 8], [48, '#', 8]),
      ],
      switches: { 1: 'l' },
      links: { K: { kind: 'bridge', xor: '1' } },
      signs: [
        { tx: 4, ty: 7, for: 'h', text: '허공의 디딤돌이 보이나요? 나래에게 알려 주세요' },
        { tx: 4, ty: 7, for: 'l', text: '디딤돌이 안 보여요. 뭉치가 보고 알려 줄 거예요' },
        { tx: 30, ty: 5, for: 'l', text: '진짜 널빤지만 보여요. 뭉치에게 알려 주세요' },
        { tx: 30, ty: 5, for: 'h', text: '널빤지 몇 개는 가짜예요. 나래에게 물어보세요' },
      ],
    },
    {
      // 비밀 조합: 스위치는 주인만 켤 수 있고, 조합은 짝꿍 화면에만 적혀 있다. 셋째 자물쇠의 9번은 뭉치 머리를 밟아야 닿는다.
      name: '비밀 조합',
      map: [
        ...rows(6, R(54, [16, '#'], [30, '#'], [48, '#'])),
        R(54, [16, '#'], [30, '#'], [43, '9'], [48, '#']),
        R(54, [16, '#'], [30, '#'], [48, '#']),
        R(54, [16, '#'], [22, '4'], [24, '5'], [26, '6'], [30, '#'], [48, '#']),
        R(54, [8, '1'], [10, '2'], [12, '3'], [16, '#'], [30, '#'], [35, '7'], [38, '8'], [48, '#']),
        R(54, [16, 'A'], [30, 'B'], [48, 'C']),
        R(54, [2, 'H'], [4, 'L'], [16, 'A'], [30, 'B'], [48, 'C'], [51, 'EE']),
        ...rows(2, R(54, [0, '#', 54])),
      ],
      switches: { 1: 'h', 2: 'h', 3: 'h', 4: 'l', 5: 'l', 6: 'l', 7: 'h', 8: 'h', 9: 'l' },
      links: {
        A: { kind: 'gate', code: '123' },
        B: { kind: 'gate', code: '456' },
        C: { kind: 'gate', code: '789' },
      },
      signs: [
        { tx: 10, ty: 5, for: 'l', code: 'A', show: '123', text: '뭉치 블록을 이렇게' },
        { tx: 10, ty: 5, for: 'h', text: '조합은 나래 화면에 있어요' },
        { tx: 24, ty: 4.5, for: 'h', code: 'B', show: '456', text: '나래 블록을 이렇게' },
        { tx: 24, ty: 4.5, for: 'l', text: '조합은 뭉치 화면에 있어요' },
        { tx: 36, ty: 4, for: 'l', code: 'C', show: '78', text: '뭉치 블록을 이렇게' },
        { tx: 36, ty: 4, for: 'h', code: 'C', show: '9', text: '높은 나래 블록을 이렇게' },
      ],
    },
    {
      // 엇갈린 다리: 지붕 밑이라 나래도 다리가 있어야 건넌다. 다리 P·Q·R은 스위치 둘씩에 걸려 있어 흩어졌다 모여야 풀린다.
      // (가능한 연결을 모두 따져 '최소 5번은 쳐야 하고 막다른 길이 없는' 것을 골랐다 — tests의 analyze 참고)
      // 마지막 디딤돌 계단은 나래 화면에만 보인다.
      name: '엇갈린 다리',
      map: [
        ...rows(5, R(66, [12, '#', 7], [24, '#', 7], [38, '#', 7])),
        R(66, [12, '#', 7], [24, '#', 7], [38, '#', 7], [62, 'EE']),
        ...rows(2, R(66, [12, '#', 7], [24, '#', 7], [38, '#', 7], [57, '#', 9])),
        R(66, [12, '#', 7], [24, '#', 7], [38, '#', 7], [54, '&&'], [57, '#', 9]),
        R(66, [12, '#', 7], [24, '#', 7], [38, '#', 7], [57, '#', 9]),
        R(66, [8, '2'], [12, '#', 7], [24, '#', 7], [35, '4'], [38, '#', 7], [51, '&&'], [57, '#', 9]),
        R(66, [4, '1'], [12, '#', 7], [24, '#', 7], [33, '3'], [38, '#', 7], [57, '#', 9]),
        R(66, [48, '&&'], [57, '#', 9]),
        R(66, [2, 'H'], [5, 'L'], [57, '#', 9]),
        R(66, [0, '#', 12], [12, 'P', 7], [19, '#', 5], [24, 'Q', 7], [31, '#', 7], [38, 'R', 7], [45, '#', 21]),
        R(66, [0, '#', 12], [19, '#', 5], [31, '#', 7], [45, '#', 21]),
      ],
      switches: { 1: 'h', 2: 'l', 3: 'h', 4: 'l' },
      links: {
        P: { kind: 'bridge', xor: '13' },
        Q: { kind: 'bridge', base: true, xor: '14' },
        R: { kind: 'bridge', xor: '23' },
      },
      signs: [
        { tx: 6, ty: 6.5, text: '다리마다 스위치 둘에 걸려 있어요' },
        { tx: 21, ty: 9, text: '블록 밑 점으로 먼 다리도 알 수 있어요' },
        { tx: 48, ty: 5, for: 'l', text: '디딤돌이 보이나요? 뭉치에게 알려 주세요' },
        { tx: 48, ty: 5, for: 'h', text: '보이지 않는 디딤돌이 있어요' },
      ],
    },
  ];

  /**
   * 지도 문자열을 계산하기 쉬운 스테이지 데이터로 바꾼다.
   * @param {object} def DEFS의 원소
   * @param {number} index 스테이지 번호(0부터) — 오류 메시지용
   * @returns {object} { w, h, solid, dyn, sees, fake, swAt, plates, switches, links, lifts, spawn, exit, signs, name }
   * @throws 줄 길이가 다르거나 연결이 빠진 경우
   */
  function parseLevel(def, index) {
    const lines = def.map, h = lines.length, w = lines[0].length;
    const where = `스테이지 ${index + 1}`;
    lines.forEach((r, i) => {
      if (r.length !== w) throw new Error(`${where}: ${i}행 길이 ${r.length} ≠ ${w}`);
    });
    const solid = new Uint8Array(w * h);
    const dyn = new Int16Array(w * h).fill(-1);
    const sees = new Uint8Array(w * h);      // 0 모두에게 보임, 1 뭉치 화면에만, 2 나래 화면에만
    const fake = new Uint8Array(w * h);      // 1 뭉치 화면에만 그려지는 가짜, 2 나래 화면에만
    const swAt = new Int16Array(w * h).fill(-1);
    const spawn = {}, plateCells = {}, linkCells = {}, swCells = {};
    let ex0 = Infinity, ex1 = -Infinity, ey = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = lines[y][x], i = y * w + x;
        if (ch === '.') continue;
        if (ch === '#') solid[i] = 1;
        else if (ch === '%' || ch === '&') { solid[i] = 1; sees[i] = ch === '%' ? 1 : 2; }
        else if (ch === '?' || ch === '!') fake[i] = ch === '?' ? 1 : 2;
        else if (ch === 'H') spawn.h = { tx: x, ty: y };
        else if (ch === 'L') spawn.l = { tx: x, ty: y };
        else if (ch === 'E') { ex0 = Math.min(ex0, x); ex1 = Math.max(ex1, x); ey = y; }
        else if (ch >= '1' && ch <= '9') {
          if (swCells[ch]) throw new Error(`${where}: 스위치 '${ch}'가 두 번 나옴`);
          solid[i] = 1; swCells[ch] = { x, y };
        }
        else if (ch >= 'a' && ch <= 'z') (plateCells[ch] = plateCells[ch] || []).push({ x, y });
        else if (ch >= 'A' && ch <= 'Z') (linkCells[ch] = linkCells[ch] || []).push({ x, y });
        else throw new Error(`${where}: 모르는 문자 '${ch}' (${x},${y})`);
      }
    }
    if (!spawn.h || !spawn.l || ey < 0) throw new Error(`${where}: 시작점 또는 출구 없음`);

    const plateIds = Object.keys(plateCells).sort();
    const plates = plateIds.map((id) => {
      const who = (def.plates || {})[id];
      if (!who) throw new Error(`${where}: 발판 '${id}'의 주인 설정 없음`);
      const cells = plateCells[id];
      const x0 = Math.min(...cells.map((c) => c.x)), x1 = Math.max(...cells.map((c) => c.x));
      const y = cells[0].y;
      if (cells.some((c) => c.y !== y) || x1 - x0 + 1 !== cells.length) {
        throw new Error(`${where}: 발판 '${id}'는 한 줄로 붙어 있어야 함`);
      }
      return { id, who, x: x0 * T + 4, y: (y + 1) * T - 6, w: (x1 - x0 + 1) * T - 8, h: 6 };
    });
    const swIds = Object.keys(swCells).sort();
    const switches = swIds.map((id, i) => {
      const owner = (def.switches || {})[id];
      if (owner !== 'h' && owner !== 'l') throw new Error(`${where}: 스위치 '${id}'의 주인 설정 없음`);
      const c = swCells[id];
      swAt[c.y * w + c.x] = i;
      return { id, owner, tx: c.x, ty: c.y };
    });

    // 신호 번호: 발판 0..P-1, 그 뒤로 스위치
    const P = plates.length, used = new Set();
    const sigIndex = (ids, what) => [...(ids || '')].map((id) => {
      const i = id >= '1' && id <= '9' ? (swIds.indexOf(id) < 0 ? -1 : P + swIds.indexOf(id)) : plateIds.indexOf(id);
      if (i < 0) throw new Error(`${where}: ${what}가 없는 발판·스위치 '${id}'를 가리킴`);
      used.add(i);
      return i;
    });
    /** 연결 규칙 한 벌: on(켜는 것), off(끄는 것), base(기본값), xor(뒤집는 것), code(조합 자물쇠에 쓰는 스위치들) */
    const rule = (d, what) => {
      const r = {
        on: sigIndex(d.on, what), off: sigIndex(d.off, what), base: !!d.base,
        xor: d.xor ? sigIndex(d.xor, what) : null, code: d.code ? sigIndex(d.code, what) : null,
      };
      if (!r.on.length && !r.off.length && !r.code && !r.xor) throw new Error(`${where}: ${what}에 연결된 발판이 없음`);
      return r;
    };

    const linkIds = Object.keys(linkCells).sort();
    const links = linkIds.map((id, li) => {
      const d = (def.links || {})[id];
      if (!d) throw new Error(`${where}: 칸 '${id}'의 연결 설정 없음`);
      for (const c of linkCells[id]) dyn[c.y * w + c.x] = li;
      return { id, kind: d.kind, ...rule(d, `'${id}'`), tiles: linkCells[id] };
    });
    const lifts = (def.lifts || []).map((l, i) => ({
      x: l.tx * T, w: l.w * T, y0: l.rest * T, y1: l.top * T, ...rule(l, `승강기 ${i}`),
    }));
    for (let i = 0; i < P + switches.length; i++) {
      if (!used.has(i)) throw new Error(`${where}: '${i < P ? plateIds[i] : swIds[i - P]}'가 아무것에도 연결되지 않음`);
    }

    const px = (role) => ({
      x: spawn[role].tx * T + (T - CHAR[role].w) / 2,
      y: (spawn[role].ty + 1) * T - CHAR[role].h,
    });
    return {
      name: def.name, w, h, solid, dyn, sees, fake, swAt, plates, switches, links, lifts,
      spawn: { h: px('h'), l: px('l') },
      exit: { x: ex0 * T, y: (ey - 1) * T, w: (ex1 - ex0 + 1) * T, h: 2 * T },
      signs: (def.signs || []).map((s) => {
        const code = s.code ? linkIds.indexOf(s.code) : -1;
        if (s.code && (code < 0 || !links[code].code)) throw new Error(`${where}: 쪽지가 가리키는 자물쇠 '${s.code}'가 없음`);
        return {
          x: s.tx * T + T / 2, y: s.ty * T, text: s.text, for: s.for || null, code,
          show: s.show ? [...s.show].map((id) => {
            const k = links[code].code.indexOf(P + swIds.indexOf(id));
            if (k < 0) throw new Error(`${where}: 쪽지의 스위치 '${id}'가 그 자물쇠에 없음`);
            return k;                                      // 자물쇠 조합 안에서 몇 번째 칸인지
          }) : null,
        };
      }),
    };
  }

  const LEVELS = DEFS.map(parseLevel);

  /**
   * 이번 판의 자물쇠 조합. 두 기기가 같은 seed를 쓰면 같은 조합이 나온다. 전부 꺼짐인 조합은 만들지 않는다.
   * @param {number} seed 판 순번
   * @param {number} lv 스테이지 번호
   * @param {number} i 자물쇠 번호
   * @param {number} n 스위치 개수
   * @returns {boolean[]} 예: genCode(3, 3, 0, 3) → [true, false, true]
   */
  function genCode(seed, lv, i, n) {
    let x = ((seed | 0) * 2654435761 + (lv + 1) * 40503 + (i + 1) * 9973) >>> 0;
    x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0;
    x ^= x >>> 13; x = Math.imul(x, 3266489917) >>> 0;
    x ^= x >>> 16;
    const v = ((x >>> 0) % ((1 << n) - 1)) + 1;
    return Array.from({ length: n }, (_, k) => !!((v >> k) & 1));
  }

  function newChar(level, role) {
    const s = level.spawn[role];
    return {
      x: s.x, y: s.y, px: s.x, py: s.y, vx: 0, vy: 0, f: 1,
      w: CHAR[role].w, h: CHAR[role].h,
      g: true, on: 'ground', coy: 0, buf: 0, jh: false, rise: false, gl: false, bump: -1,
      sx: s.x, sy: s.y,          // 마지막으로 안전하게 서 있던 자리(떨어지면 여기로)
      tx: null, ty: null,        // 원격 캐릭터의 목표 위치
    };
  }

  /**
   * 스테이지의 새 상태를 만든다.
   * @param {number} lv 스테이지 번호(0부터). 범위를 벗어나면 가장 가까운 스테이지.
   * @param {number} [seed=0] 판 순번 — 조합 자물쇠의 답을 정한다(두 기기가 같은 값을 써야 함)
   * @returns {object} state
   */
  function newState(lv, seed) {
    lv = Math.max(0, Math.min(LEVELS.length - 1, lv | 0));
    const level = LEVELS[lv];
    return {
      lv, seed: seed | 0, frame: 0, cleared: false,
      chars: { h: newChar(level, 'h'), l: newChar(level, 'l') },
      plates: level.plates.map(() => false),
      sw: level.switches.map(() => false),
      codes: level.links.map((l, i) => (l.code ? genCode(seed | 0, lv, i, l.code.length) : null)),
      links: level.links.map((l) => (l.code ? false : l.base)),
      linkV: level.links.map((l) => (!l.code && l.base ? 1 : 0)),   // 0~1, 화면 애니메이션용
      lifts: level.lifts.map((l) => ({ y: l.base ? l.y1 : l.y0, dy: 0 })),
    };
  }

  function solidAt(level, st, tx, ty, ignore) {
    if (tx < 0 || tx >= level.w) return true;   // 좌우 끝은 벽
    if (ty >= level.h) return false;            // 바닥 아래는 낭떠러지
    if (ty < 0) ty = 0;                         // 지도 위쪽은 맨 윗줄이 이어짐(벽 넘기 방지)
    const i = ty * level.w + tx;
    if (level.solid[i]) return true;
    const d = level.dyn[i];
    if (d < 0) return false;
    if (ignore && ignore.indexOf(i) >= 0) return false;
    return level.links[d].kind === 'gate' ? !st.links[d] : st.links[d];
  }

  /** 캐릭터가 지금 겹쳐 있는 문·다리 칸 — 닫히는 문에 끼지 않도록 이번 프레임엔 통과시킨다. */
  function dynOverlap(level, c) {
    const out = [];
    const x0 = Math.max(0, Math.floor((c.x + 0.01) / T)), x1 = Math.min(level.w - 1, Math.floor((c.x + c.w - 0.01) / T));
    const y0 = Math.max(0, Math.floor((c.y + 0.01) / T)), y1 = Math.min(level.h - 1, Math.floor((c.y + c.h - 0.01) / T));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const i = ty * level.w + tx;
        if (level.dyn[i] >= 0) out.push(i);
      }
    }
    return out;
  }

  function moveX(level, st, c, dx, ignore) {
    c.x += dx;
    const y0 = Math.floor(c.y / T), y1 = Math.floor((c.y + c.h - 0.001) / T);
    if (dx > 0) {
      const tx = Math.floor((c.x + c.w - 0.001) / T);
      for (let ty = y0; ty <= y1; ty++) {
        if (solidAt(level, st, tx, ty, ignore)) { c.x = tx * T - c.w; c.vx = 0; return true; }
      }
    } else if (dx < 0) {
      const tx = Math.floor(c.x / T);
      for (let ty = y0; ty <= y1; ty++) {
        if (solidAt(level, st, tx, ty, ignore)) { c.x = (tx + 1) * T; c.vx = 0; return true; }
      }
    }
    return false;
  }

  function moveY(level, st, c, dy, ignore) {
    c.y += dy;
    c.bump = -1;
    const x0 = Math.floor(c.x / T), x1 = Math.floor((c.x + c.w - 0.001) / T);
    if (dy > 0) {
      const ty = Math.floor((c.y + c.h - 0.001) / T);
      for (let tx = x0; tx <= x1; tx++) {
        if (solidAt(level, st, tx, ty, ignore)) { c.y = ty * T - c.h; c.vy = 0; return 'floor'; }
      }
    } else if (dy < 0) {
      const ty = Math.floor(c.y / T);
      let best = -1, bestOv = 0, hit = false;
      for (let tx = x0; tx <= x1; tx++) {
        if (!solidAt(level, st, tx, ty, ignore)) continue;
        hit = true;
        const ov = Math.min(c.x + c.w, (tx + 1) * T) - Math.max(c.x, tx * T);   // 머리가 가장 많이 닿은 칸
        if (ov > bestOv && ty >= 0 && tx >= 0 && tx < level.w) { bestOv = ov; best = ty * level.w + tx; }
      }
      if (hit) { c.y = (ty + 1) * T; c.vy = 0; c.bump = best; return 'ceil'; }
    }
    return null;
  }

  const overlapX = (a, bx, bw) => Math.min(a.x + a.w, bx + bw) - Math.max(a.x, bx);

  function platePressed(st, p) {
    for (const role of ROLES) {
      if (p.who !== 'any' && p.who !== role) continue;
      const c = st.chars[role], feet = c.y + c.h;
      if (overlapX(c, p.x, p.w) > 0 && feet >= p.y - 2 && feet <= p.y + p.h + 3) return true;
    }
    return false;
  }

  function stepLocalChar(level, st, role, inp, ev) {
    const c = st.chars[role], spec = CHAR[role], o = st.chars[other(role)];
    const ignore = dynOverlap(level, c);

    // 1) 타고 있는 것(뭉치 머리·승강기)이 움직인 만큼 같이 움직인다
    if (c.on === 'head') {
      const dx = o.x - o.px, dy = o.y - o.py;
      if (Math.abs(dx) < 24 && Math.abs(dy) < 24 && overlapX(c, o.x, o.w) > 2) {
        if (dx) moveX(level, st, c, dx, ignore);
        c.y = o.y - c.h;
      } else c.on = null;
    } else if (typeof c.on === 'number') {
      c.y += st.lifts[c.on].dy;
    }

    // 2) 좌우
    const dir = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
    const target = dir * spec.speed, acc = (c.g ? 2200 : 1500) * DT;
    if (c.vx < target) c.vx = Math.min(target, c.vx + acc);
    else if (c.vx > target) c.vx = Math.max(target, c.vx - acc);
    if (dir) c.f = dir;
    if (c.vx) moveX(level, st, c, c.vx * DT, ignore);

    // 3) 점프 (나래를 업은 뭉치는 못 뜀)
    const pressed = !!inp.j && !c.jh;
    c.jh = !!inp.j;
    if (pressed) c.buf = BUFFER; else if (c.buf > 0) c.buf -= DT;
    if (c.g) c.coy = COYOTE; else if (c.coy > 0) c.coy -= DT;
    const carrying = role === 'h' && o.on === 'head';
    if (c.buf > 0 && c.coy > 0) {
      if (carrying) { c.buf = 0; ev.push('heavy:' + role); }
      else {
        c.vy = -spec.jump * (c.on === 'head' ? HEAD_BOOST : 1);
        c.buf = 0; c.coy = 0; c.g = false; c.on = null; c.rise = true;
        ev.push('jump:' + role);
      }
    }
    if (c.rise && !inp.j && c.vy < 0) { c.vy *= JUMP_CUT; c.rise = false; }
    if (c.vy >= 0) c.rise = false;

    // 4) 중력, 나래의 활공
    c.vy += G * DT;
    c.gl = false;
    if (spec.glide && inp.j && !c.g && c.vy > spec.glide) { c.vy = spec.glide; c.gl = true; }
    if (c.vy > MAX_FALL) c.vy = MAX_FALL;

    // 5) 상하 + 위에서만 올라설 수 있는 것들(승강기, 뭉치 머리)
    const feet0 = c.y + c.h, wasG = c.g, falling = c.vy >= 0;
    const hit = moveY(level, st, c, c.vy * DT, ignore);
    let g = hit === 'floor', on = g ? 'ground' : null;
    if (hit === 'ceil' && c.bump >= 0) {
      const si = level.swAt[c.bump];
      if (si >= 0) {                                            // 스위치 블록을 머리로 쳤다
        if (level.switches[si].owner === role) { st.sw[si] = !st.sw[si]; ev.push('sw:' + si); }
        else ev.push('thunk:' + si);
      }
    }
    if (falling) {
      for (let i = 0; i < level.lifts.length; i++) {
        const lf = level.lifts[i], top = st.lifts[i].y, tol = 2 + Math.abs(st.lifts[i].dy);
        if (overlapX(c, lf.x, lf.w) >= c.w / 2 && feet0 <= top + tol && c.y + c.h >= top - 0.01) {
          c.y = top - c.h; c.vy = 0; g = true; on = i;
        }
      }
      if (role === 'l') {
        const top = o.y, tol = 2 + Math.abs(o.y - o.py);
        if (overlapX(c, o.x, o.w) >= 4 && feet0 <= top + tol && c.y + c.h >= top - 0.01) {
          c.y = top - c.h; c.vy = 0; g = true; on = 'head';
        }
      }
    }
    if (g && !wasG) ev.push('land:' + role);
    c.g = g; c.on = on;
    if (g) c.gl = false;

    // 6) 안전한 자리 기억, 떨어지면 그 자리로
    if (on === 'ground') {
      const tx = Math.floor((c.x + c.w / 2) / T), ty = Math.floor((c.y + c.h + 1) / T);
      if (tx >= 0 && tx < level.w && ty >= 0 && ty < level.h && level.solid[ty * level.w + tx]) {
        c.sx = c.x; c.sy = c.y;
      }
    }
    if (c.y > level.h * T + 96) {
      c.x = c.sx; c.y = c.sy; c.vx = 0; c.vy = 0; c.g = true; c.on = 'ground';
      ev.push('fall:' + role);
    }
  }

  function stepRemoteChar(c) {
    if (c.tx == null) return;
    const far = Math.abs(c.tx - c.x) > 3 * T || Math.abs(c.ty - c.y) > 3 * T;
    const k = far ? 1 : Math.min(1, DT * 18);
    c.x += (c.tx - c.x) * k;
    c.y += (c.ty - c.y) * k;
  }

  /**
   * 한 프레임(1/60초) 진행. state를 직접 바꾼다.
   * @param {object} st newState()가 만든 상태
   * @param {{h?:object,l?:object}} inputs 캐릭터별 입력 { l, r, j } (불리언)
   * @param {{h:string,l:string}} ctl 'local' = 이 기기에서 계산, 'remote' = 상대 기기가 보낸 값을 따름
   * @returns {string[]} 이번 프레임에 일어난 일('jump:h', 'land:l', 'fall:h', 'sw:2', 'clear' 등)
   */
  function step(st, inputs, ctl) {
    const level = LEVELS[st.lv], ev = [], P = level.plates.length;
    st.frame++;
    for (const r of ROLES) { const c = st.chars[r]; c.px = c.x; c.py = c.y; }

    // 발판
    for (let i = 0; i < P; i++) {
      const now = platePressed(st, level.plates[i]);
      if (now !== st.plates[i]) ev.push((now ? 'on:' : 'off:') + level.plates[i].id);
      st.plates[i] = now;
    }

    // 발판·스위치 → 문·다리 → 승강기
    const sig = (i) => (i < P ? st.plates[i] : st.sw[i - P]);
    const isOn = (r, want) => {
      if (r.code) return r.code.every((s, k) => sig(s) === want[k]);
      if (r.xor) return r.xor.filter(sig).length % 2 === 1 ? !r.base : r.base;
      if (r.off.some(sig)) return false;
      if (r.on.some(sig)) return true;
      return r.base;
    };
    const evalLinks = () => {
      for (let i = 0; i < level.links.length; i++) st.links[i] = isOn(level.links[i], st.codes[i]);
    };
    evalLinks();
    for (let i = 0; i < level.links.length; i++) {
      const goal = st.links[i] ? 1 : 0;
      st.linkV[i] += Math.max(-DT * 6, Math.min(DT * 6, goal - st.linkV[i]));
    }
    for (let i = 0; i < level.lifts.length; i++) {
      const lf = level.lifts[i], s = st.lifts[i];
      const goal = isOn(lf, null) ? lf.y1 : lf.y0;
      const d = Math.max(-LIFT_SPEED * DT, Math.min(LIFT_SPEED * DT, goal - s.y));
      s.y += d; s.dy = d;
    }

    for (const r of ROLES) if (ctl[r] === 'remote') stepRemoteChar(st.chars[r]);
    for (const r of ROLES) if (ctl[r] !== 'remote') stepLocalChar(level, st, r, inputs[r] || {}, ev);

    if (!st.cleared) {
      const e = level.exit;
      const inExit = (c) => {
        const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
        return cx >= e.x && cx <= e.x + e.w && cy >= e.y && cy <= e.y + e.h;
      };
      if (inExit(st.chars.h) && inExit(st.chars.l)) { st.cleared = true; ev.push('clear'); }
    }
    return ev;
  }

  const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : null);

  /**
   * 상대 기기가 보낸 값을 원격 캐릭터와 그 캐릭터의 장치에 넣는다. 값은 믿지 않고 숫자만 골라 쓴다.
   * @param {object} st 상태
   * @param {'h'|'l'} role 원격 캐릭터
   * @param {object} p { x, y, vx, f, g, o, gl, sw(켜 둔 내 스위치 비트) }
   */
  function setRemote(st, role, p) {
    const c = st.chars[role], level = LEVELS[st.lv];
    const x = num(p && p.x, -T, level.w * T), y = num(p && p.y, -20 * T, (level.h + 4) * T);
    if (x == null || y == null) return;
    c.tx = x; c.ty = y;
    c.vx = num(p.vx, -400, 400) || 0;
    c.f = p.f === -1 ? -1 : 1;
    c.g = !!p.g; c.gl = !!p.gl;
    c.on = p.o ? 'head' : (c.g ? 'ground' : null);
    if (Number.isInteger(p.sw)) {
      level.switches.forEach((s, i) => { if (s.owner === role) st.sw[i] = !!((p.sw >> i) & 1); });
    }
  }

  /** 내 캐릭터 상태를 상대에게 보낼 작은 객체로 만든다. */
  function snapshot(c) {
    return {
      x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10, vx: Math.round(c.vx),
      f: c.f, g: c.g ? 1 : 0, o: c.on === 'head' ? 1 : 0, gl: c.gl ? 1 : 0,
    };
  }

  /**
   * 내가 켜 둔 스위치를 상대에게 보낼 객체로 만든다.
   * @returns {{sw:number}} 예: { sw: 5 } (1번·3번이 켜져 있음)
   */
  function worldSnapshot(st, role) {
    let sw = 0;
    LEVELS[st.lv].switches.forEach((s, i) => { if (s.owner === role && st.sw[i]) sw |= 1 << i; });
    return { sw };
  }

  /** 원격이던 캐릭터를 이 기기에서 이어받을 때(상대가 나감) 물리 상태를 정리한다. */
  function adopt(st, role) {
    const c = st.chars[role];
    c.tx = c.ty = null; c.vx = 0; c.vy = 0; c.jh = false; c.buf = 0; c.rise = false;
  }

  /** 캐릭터를 스테이지 시작점으로 되돌린다(막혔을 때 쓰는 버튼). */
  function toSpawn(st, role) {
    const s = LEVELS[st.lv].spawn[role], c = st.chars[role];
    c.x = c.sx = s.x; c.y = c.sy = s.y; c.vx = c.vy = 0; c.g = true; c.on = 'ground';
  }

  /**
   * 두 기기의 진행도 맞추기: 순번(ls)이 큰 쪽을 따르고, 같으면 스테이지가 높은 쪽.
   * @returns {{lv:number, ls:number}} 채택할 진행도
   * 예: syncLevel({lv:0,ls:0}, {lv:1,ls:1}) → {lv:1,ls:1}
   */
  function syncLevel(mine, theirs) {
    const ok = (v) => Number.isInteger(v) && v >= 0;
    if (!theirs || !ok(theirs.ls) || !ok(theirs.lv) || theirs.lv > LEVELS.length) return mine;
    if (theirs.ls > mine.ls || (theirs.ls === mine.ls && theirs.lv > mine.lv)) return { lv: theirs.lv, ls: theirs.ls };
    return mine;
  }

  /**
   * 같은 캐릭터를 둘이 골랐을 때 누가 양보하나: 접속 표식(peer)이 사전순으로 앞선 쪽이 가진다.
   * @returns {boolean} 내가 계속 가져도 되면 true
   */
  function keepsRole(myPeer, myRole, others) {
    return !others.some((p) => p.role === myRole && String(p.peer) < String(myPeer));
  }

  return {
    T, DT, CHAR, ROLES, LEVELS, HEAD_BOOST, LIFT_SPEED,
    parseLevel, newState, step, setRemote, snapshot, worldSnapshot, adopt, toSpawn, syncLevel, keepsRole, genCode, other,
  };
})();
if (typeof module !== 'undefined') module.exports = Core;
