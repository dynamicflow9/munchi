/**
 * Core — 뭉치와 나래의 게임 규칙 (DOM·네트워크와 무관한 순수 로직).
 *
 * 목적: 두 캐릭터의 물리, 장치(발판·문·다리·승강기·블록·문지기 퍼즐), 스테이지 클리어 판정.
 * 한 프레임 흐름: 입력 → step() → 상태(state) 변경 → 화면은 state만 읽어 그림.
 * 스테이지 지도는 stages.js(STAGES)에 있고, 여기서는 읽어서 계산하기 쉬운 모양으로 바꾼다.
 *
 * 두 기기 원칙: 각 기기는 자기 캐릭터와 자기 블록만 계산해 알려 준다.
 *   문·다리·승강기는 발판과 스위치 상태에서 정해지므로 두 기기가 각자 계산해도 같아진다.
 *   한 번 풀리면 되돌아가지 않는 값(문지기가 비켜 줌, 저울 진행, 수수께끼 틀린 횟수)은 '큰 쪽'을 따른다.
 *
 * 예제:
 *   const st = Core.newState(0);                       // 1스테이지
 *   Core.step(st, { h: { r: true }, l: {} }, { h: 'local', l: 'local' });
 *   st.chars.h.x;                                      // 뭉치가 오른쪽으로 조금 이동
 */
const Core = (() => {
  'use strict';

  const DEFS = typeof STAGES !== 'undefined' ? STAGES : require('./stages.js');

  const T = 32;            // 타일 한 칸(px)
  const DT = 1 / 60;       // 고정 시간 간격(초) — 기기 성능과 무관하게 같은 물리
  const G = 1700;          // 중력(px/s²)
  const MAX_FALL = 760;
  const COYOTE = 0.09;     // 발이 떨어진 뒤에도 점프를 받아 주는 시간
  const BUFFER = 0.12;     // 착지 직전 누른 점프를 기억하는 시간
  const JUMP_CUT = 0.45;   // 점프 버튼을 일찍 떼면 낮게 뜀
  const HEAD_BOOST = 1.15; // 뭉치 머리 위에서 뛰면 더 높이
  const LIFT_SPEED = 64;   // 승강기 속도(px/s)
  const HOLD = 75;         // 저울: 딱 맞는 무게가 이만큼(1.25초) 이어져야 인정
  const MONO_MAX = 99;     // 되돌아가지 않는 값의 상한(엉뚱한 값 방지)

  /** 캐릭터 제원. h = 뭉치(무거움), l = 나래(가벼움). */
  const CHAR = {
    h: { w: 26, h: 24, speed: 140, jump: 520, glide: 0 },
    l: { w: 18, h: 28, speed: 165, jump: 620, glide: 85 },
  };
  /** 무게: 발판의 need, 저울에 쓰인다. */
  const WEIGHT = { h: 2, l: 1 };
  const ROLES = ['h', 'l'];
  const other = (r) => (r === 'h' ? 'l' : 'h');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /**
   * 지도 문자열을 계산하기 쉬운 스테이지 데이터로 바꾼다. (지도 문자와 연결 규칙 설명은 stages.js 머리말)
   * @param {object} def STAGES의 원소
   * @param {number} index 스테이지 번호(0부터) — 오류 메시지용
   * @returns {object} { w, h, solid, dyn, sees, fake, swAt, plates, switches, links, lifts, bosses, spawn, exit, signs, hints, name }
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
    const swDef = def.switches || {};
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
        else if (has(swDef, ch) || (ch >= '1' && ch <= '9')) {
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
      const d = (def.plates || {})[id];
      if (!d) throw new Error(`${where}: 발판 '${id}'의 주인 설정 없음`);
      const o = typeof d === 'string' ? { who: d } : d;
      const cells = plateCells[id];
      const x0 = Math.min(...cells.map((c) => c.x)), x1 = Math.max(...cells.map((c) => c.x));
      const y = cells[0].y;
      if (cells.some((c) => c.y !== y) || x1 - x0 + 1 !== cells.length) {
        throw new Error(`${where}: 발판 '${id}'는 한 줄로 붙어 있어야 함`);
      }
      return {
        id, who: o.who || 'any', need: o.need || 1, scale: false,
        x: x0 * T + 4, y: (y + 1) * T - 6, w: (x1 - x0 + 1) * T - 8, h: 6,
      };
    });
    const swIds = Object.keys(swCells).sort();
    const switches = swIds.map((id, i) => {
      const d = swDef[id], o = typeof d === 'string' ? { owner: d } : (d || {});
      const kind = o.kind || 'toggle';
      if (o.owner !== 'h' && o.owner !== 'l' && !(o.owner === 'any' && kind === 'bell')) {
        throw new Error(`${where}: 스위치 '${id}'의 주인 설정 없음`);
      }
      const c = swCells[id];
      swAt[c.y * w + c.x] = i;
      // kind: toggle(켜고 끔) | note(음 블록) | bell(답을 내는 종).  link/k = 딸린 연결과 그 안에서 몇 번째인지
      return { id, owner: o.owner, kind, link: -1, k: -1, tx: c.x, ty: c.y };
    });

    // 신호 번호: 발판 0..P-1, 그 뒤로 스위치
    const P = plates.length, used = new Set();
    const sigOf = (id, what) => {
      const s = swIds.indexOf(id), i = s >= 0 ? P + s : plateIds.indexOf(id);
      if (i < 0) throw new Error(`${where}: ${what}가 없는 발판·스위치 '${id}'를 가리킴`);
      used.add(i);
      return i;
    };
    const sigIndex = (ids, what) => [...(ids || '')].map((id) => sigOf(id, what));
    const linkDefs = def.links || {};
    const linkIds = [...new Set([...Object.keys(linkCells), ...Object.keys(linkDefs)])].sort();
    const linkOf = (id, what) => {
      const k = linkIds.indexOf(id);
      if (k < 0) throw new Error(`${where}: ${what}가 없는 연결 '${id}'를 가리킴`);
      return k;
    };
    /**
     * 연결 규칙 한 벌. on(켜는 것), off(끄는 것), base(기본값), xor(뒤집는 것), code(조합 자물쇠), seq(노래 순서),
     * dep(다른 연결에 달림), scale(저울), latch(한 번 켜지면 유지), clues/bell(추리 자물쇠)
     */
    const rule = (d, what) => {
      const r = {
        on: sigIndex(d.on, what), off: sigIndex(d.off, what), base: !!d.base,
        xor: d.xor ? sigIndex(d.xor, what) : null, code: d.code ? sigIndex(d.code, what) : null,
        seq: d.seq ? sigIndex(d.seq, what) : null, len: d.len | 0, owner: null,
        dep: null, scale: null, latch: !!d.latch, clues: !!d.clues, bell: -1,
      };
      if (d.allOn || d.allOff) r.dep = { ids: [...(d.allOn || d.allOff)].map((id) => linkOf(id, what)), want: !!d.allOn };
      if (d.scale) {
        const p = plateIds.indexOf(d.scale);
        if (p < 0) throw new Error(`${where}: ${what}의 저울 발판 '${d.scale}'가 없음`);
        used.add(p); plates[p].scale = true;
        r.scale = { plate: p, n: d.wants || 3, pool: d.pool || [1, 2, 3] };
      }
      if (d.bell) r.bell = sigOf(d.bell, what) - P;
      if (!r.on.length && !r.off.length && !r.code && !r.xor && !r.seq && !r.dep && !r.scale) {
        throw new Error(`${where}: ${what}에 연결된 발판이 없음`);
      }
      return r;
    };

    const links = linkIds.map((id, li) => {
      const d = linkDefs[id];
      if (!d) throw new Error(`${where}: 칸 '${id}'의 연결 설정 없음`);
      const cells = linkCells[id] || [];
      if (!cells.length && d.kind !== 'lamp') throw new Error(`${where}: 연결 '${id}'가 지도에 없음`);
      for (const c of cells) dyn[c.y * w + c.x] = li;
      return { id, kind: d.kind, ...rule(d, `'${id}'`), tiles: cells };
    });
    // 블록에 딸린 연결 표시: 음 블록(노래), 종(추리 자물쇠), 번호가 적히는 블록(추리 자물쇠)
    links.forEach((lk, li) => {
      if (lk.seq) {
        lk.seq.forEach((sg, k) => {
          const sw = switches[sg - P];
          if (!sw || sw.kind !== 'toggle') throw new Error(`${where}: '${lk.id}'의 노래에 쓸 수 없는 블록`);
          sw.kind = 'note'; sw.link = li; sw.k = k;
          if (lk.owner && lk.owner !== sw.owner) throw new Error(`${where}: '${lk.id}'의 음 블록은 주인이 같아야 함`);
          lk.owner = sw.owner;
        });
        if (lk.len < 2) throw new Error(`${where}: '${lk.id}'의 노래 길이(len)가 없음`);
      }
      if (lk.bell >= 0) {
        const sw = switches[lk.bell];
        if (!sw || sw.kind !== 'bell') throw new Error(`${where}: '${lk.id}'의 종이 종 블록이 아님`);
        sw.link = li;
      }
      if (lk.code && lk.clues) {
        if (lk.bell < 0) throw new Error(`${where}: 추리 자물쇠 '${lk.id}'에 종(bell)이 없음`);
        lk.code.forEach((sg, k) => { const sw = switches[sg - P]; sw.link = li; sw.k = k; });
      }
    });
    const lifts = (def.lifts || []).map((l, i) => ({
      x: l.tx * T, w: l.w * T, y0: l.rest * T, y1: l.top * T, ...rule(l, `승강기 ${i}`),
    }));
    for (let i = 0; i < P + switches.length; i++) {
      if (!used.has(i)) throw new Error(`${where}: '${i < P ? plateIds[i] : swIds[i - P]}'가 아무것에도 연결되지 않음`);
    }

    // 문지기: 막고 있는 문의 칸에서 자리를 잡는다
    const bosses = (def.boss || []).map((b) => {
      const gate = linkOf(b.gate, '문지기'), cells = links[gate].tiles;
      if (!cells.length) throw new Error(`${where}: 문지기의 문 '${b.gate}'가 지도에 없음`);
      const tunes = b.tunes ? [...b.tunes].map((id) => linkOf(id, '문지기')) : (links[gate].seq ? [gate] : []);
      return {
        kind: b.kind, mini: !!b.mini, gate, tunes,
        eyes: [...(b.eyes || '')].map((id) => linkOf(id, '문지기')),
        x: cells[0].x * T + T / 2, y: (Math.max(...cells.map((c) => c.y)) + 1) * T,
      };
    });

    const px = (role) => ({
      x: spawn[role].tx * T + (T - CHAR[role].w) / 2,
      y: (spawn[role].ty + 1) * T - CHAR[role].h,
    });
    return {
      name: def.name, w, h, solid, dyn, sees, fake, swAt, plates, switches, links, lifts, bosses,
      pips: def.pips || 'all', hints: def.hints || [],
      mono: links.some((l) => l.latch || l.scale || l.clues),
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

  // ───────────── 판마다 달라지는 문제 만들기(두 기기가 같은 seed를 쓰면 같은 문제가 나온다) ─────────────

  function mix(seed, a, b, c) {
    let x = ((seed | 0) * 2654435761 + (a + 1) * 40503 + (b + 1) * 9973 + (c | 0) * 7919) >>> 0;
    x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0;
    x ^= x >>> 13; x = Math.imul(x, 3266489917) >>> 0;
    x ^= x >>> 16;
    return x >>> 0;
  }
  /** 0 이상 1 미만의 수를 차례로 내는 함수. 같은 인자면 같은 수열. */
  function rng(seed, a, b, c) {
    let s = mix(seed, a, b, c) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function shuffle(arr, rnd) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }

  /**
   * 이번 판의 자물쇠 조합. 전부 꺼짐인 조합은 만들지 않는다.
   * @param {number} seed 판 순번
   * @param {number} lv 스테이지 번호
   * @param {number} i 자물쇠 번호
   * @param {number} n 스위치 개수
   * @returns {boolean[]} 예: genCode(3, 3, 0, 3) → [true, false, true]
   */
  function genCode(seed, lv, i, n) {
    const v = (mix(seed, lv, i, 0) % ((1 << n) - 1)) + 1;
    return Array.from({ length: n }, (_, k) => !!((v >> k) & 1));
  }

  /**
   * 이번 판의 노래: 음 블록 번호(0..n-1)를 len개. 같은 블록이 연달아 나오지 않고, 길이가 되면 모든 블록이 한 번은 나온다.
   * 예: genTune(1, 7, 0, 3, 4) → [2, 0, 1, 0]
   */
  function genTune(seed, lv, i, n, len) {
    for (let salt = 0; salt < 40; salt++) {
      const rnd = rng(seed, lv, i, 300 + salt), out = [];
      for (let k = 0; k < len; k++) {
        let v = Math.floor(rnd() * n);
        if (n > 1 && v === out[k - 1]) v = (v + 1 + Math.floor(rnd() * (n - 1))) % n;
        out.push(v);
      }
      if (len < n || new Set(out).size === n) return out;
    }
    return Array.from({ length: len }, (_, k) => k % n);
  }
  /** 블록마다의 음높이 순위(0 = 가장 낮은 음). 블록이 놓인 순서와 음높이 순서는 다르다. */
  function genPitch(seed, lv, i, n) {
    return shuffle(Array.from({ length: n }, (_, k) => k), rng(seed, lv, i, 500));
  }
  /** 저울이 차례로 원하는 무게. 같은 값이 연달아 나오지 않는다. 예: genWants(1, 6, 0, 3, [1,2,3]) → [2, 3, 1] */
  function genWants(seed, lv, i, count, pool) {
    const rnd = rng(seed, lv, i, 700), out = [];
    for (let k = 0; k < count; k++) {
      let v = Math.floor(rnd() * pool.length);
      if (pool.length > 1 && pool[v] === out[k - 1]) v = (v + 1 + Math.floor(rnd() * (pool.length - 1))) % pool.length;
      out.push(pool[v]);
    }
    return out;
  }

  // ── 추리 자물쇠: 답(켜고 끌 조합)과, 합치면 답이 하나로 정해지는 단서들 ──
  const popcount = (m) => { let c = 0; while (m) { c += m & 1; m >>>= 1; } return c; };
  /** 단서 c가 조합 m(비트 k = k번째 블록이 켜짐)에서 참인가. */
  function clueHolds(c, m, n) {
    const bit = (a) => (m >> a) & 1;
    switch (c.t) {
      case 'on': return bit(c.a) === 1;
      case 'off': return bit(c.a) === 0;
      case 'same': return bit(c.a) === bit(c.b);
      case 'diff': return bit(c.a) !== bit(c.b);
      case 'count': return popcount(m) === c.k;
      case 'first': return m !== 0 && (m & -m) === (1 << c.a);
      case 'last': return m !== 0 && 31 - Math.clz32(m) === c.a;
      case 'apart': for (let a = 0; a + 1 < n; a++) { if (bit(a) && bit(a + 1)) return false; } return true;
      default: return false;
    }
  }
  /** 단서들을 모두 만족하는 조합의 목록. */
  function clueSolutions(n, clues) {
    const out = [];
    for (let m = 0; m < 1 << n; m++) if (clues.every((c) => clueHolds(c, m, n))) out.push(m);
    return out;
  }
  const CIRCLED = '①②③④⑤⑥⑦⑧⑨';
  /** 단서를 사람이 읽는 문장으로. 예: clueText({ t: 'diff', a: 0, b: 2 }) → '①번과 ③번은 다르다' */
  function clueText(c) {
    const A = CIRCLED[c.a] + '번', B = CIRCLED[c.b] + '번';
    switch (c.t) {
      case 'on': return `${A}은 켠다`;
      case 'off': return `${A}은 끈다`;
      case 'same': return `${A}과 ${B}은 같다`;
      case 'diff': return `${A}과 ${B}은 다르다`;
      case 'count': return `켜는 블록은 모두 ${c.k}개`;
      case 'first': return `켜는 것 중 맨 앞은 ${A}`;
      case 'last': return `켜는 것 중 맨 뒤는 ${A}`;
      case 'apart': return '켜는 블록끼리는 이웃하지 않는다';
      default: return '';
    }
  }
  /**
   * 추리 문제 하나: 답과 두 사람 몫의 단서.
   * 보장: 두 사람 단서를 합치면 답이 하나뿐이고, 한 사람 단서만으로는 정해지지 않는다. 전부 켬·전부 끔인 답은 없다.
   * @param {number} tries 지금까지 틀린 횟수 — 틀릴 때마다 새 문제가 나온다
   * @returns {{code: boolean[], h: object[], l: object[]}}
   */
  function genRiddle(seed, lv, i, n, tries) {
    const all = (1 << n) - 1;
    for (let salt = 0; salt < 80; salt++) {
      const rnd = rng(seed, lv, i, 1000 + (tries | 0) * 97 + salt);
      const m = 1 + Math.floor(rnd() * (all - 1));                 // 1 .. 2^n-2
      const bit = (a) => (m >> a) & 1, pool = [];
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) pool.push({ t: bit(a) === bit(b) ? 'same' : 'diff', a, b });
      pool.push({ t: 'count', k: popcount(m) });
      pool.push({ t: 'first', a: 31 - Math.clz32(m & -m) });
      pool.push({ t: 'last', a: 31 - Math.clz32(m) });
      if (popcount(m) >= 2 && clueHolds({ t: 'apart' }, m, n)) pool.push({ t: 'apart' });
      shuffle(pool, rnd);
      const direct = Math.floor(rnd() * n);                        // 직접 알려 주는 단서는 많아야 하나, 맨 뒤 순서
      pool.push({ t: bit(direct) ? 'on' : 'off', a: direct });
      let chosen = [], left = clueSolutions(n, []);
      for (const c of pool) {
        const next = left.filter((x) => clueHolds(c, x, n));
        if (next.length < left.length) { chosen.push(c); left = next; }
        if (left.length === 1) break;
      }
      if (left.length !== 1) continue;
      for (let k = chosen.length - 1; k >= 0; k--) {               // 없어도 되는 단서는 뺀다
        const rest = chosen.filter((_, j) => j !== k);
        if (clueSolutions(n, rest).length === 1) chosen = rest;
      }
      if (chosen.length < 2 || chosen.length > 6) continue;
      shuffle(chosen, rnd);
      const mine = { h: chosen.filter((_, k) => k % 2 === 0), l: chosen.filter((_, k) => k % 2 === 1) };
      return { code: Array.from({ length: n }, (_, k) => !!bit(k)), h: mine.h, l: mine.l };
    }
    // 여기까지 오는 일은 없지만, 만약을 위해 직접 단서로만 된 문제
    const code = genCode(seed + (tries | 0), lv, i, n), d = code.map((v, a) => ({ t: v ? 'on' : 'off', a }));
    return { code, h: d.filter((_, k) => k % 2 === 0), l: d.filter((_, k) => k % 2 === 1) };
  }

  // ───────────── 상태 ─────────────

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

  /** 추리 자물쇠의 문제를 (틀린 횟수에 맞춰) 다시 낸다. */
  function setRiddle(st, level, li) {
    const lk = level.links[li], r = genRiddle(st.seed, st.lv, li, lk.code.length, st.tries[li]);
    st.codes[li] = r.code; st.clues[li] = { h: r.h, l: r.l }; st.riddleOf[li] = st.tries[li];
  }

  /**
   * 스테이지의 새 상태를 만든다.
   * @param {number} lv 스테이지 번호(0부터). 범위를 벗어나면 가장 가까운 스테이지.
   * @param {number} [seed=0] 판 순번 — 조합·노래·수수께끼의 답을 정한다(두 기기가 같은 값을 써야 함)
   * @returns {object} state
   */
  function newState(lv, seed) {
    lv = Math.max(0, Math.min(LEVELS.length - 1, lv | 0));
    seed |= 0;
    const level = LEVELS[lv];
    const st = {
      lv, seed, frame: 0, cleared: false,
      chars: { h: newChar(level, 'h'), l: newChar(level, 'l') },
      plates: level.plates.map(() => false),
      weight: level.plates.map(() => 0),                            // 발판 위 무게(저울·무게 발판 표시용)
      sw: level.switches.map(() => false),
      codes: level.links.map((l, i) => (l.code && !l.clues ? genCode(seed, lv, i, l.code.length) : null)),
      clues: level.links.map(() => null),                           // 추리 자물쇠의 단서 { h: [], l: [] }
      riddleOf: level.links.map(() => -1),
      tunes: level.links.map((l, i) => (l.seq ? genTune(seed, lv, i, l.seq.length, l.len) : null)),
      pitch: level.links.map((l, i) => (l.seq ? genPitch(seed, lv, i, l.seq.length) : null)),
      seq: level.links.map((l) => (l.seq ? 0 : null)),              // 노래를 어디까지 맞게 쳤나(음 블록 주인이 계산)
      wants: level.links.map((l, i) => (l.scale ? genWants(seed, lv, i, l.scale.n, l.scale.pool) : null)),
      hold: level.links.map(() => 0),                               // 저울: 맞는 무게가 이어진 프레임 수
      mono: level.links.map(() => 0),                               // 되돌아가지 않는 진행(풀림 1, 저울 단계 수) — 큰 쪽을 따름
      tries: level.links.map(() => 0),                              // 수수께끼를 틀린 횟수 — 큰 쪽을 따름
      note: { h: { i: -1, n: 0 }, l: { i: -1, n: 0 } },             // 마지막으로 친 음 블록(짝꿍 기기에서 소리 내는 용도)
      links: level.links.map((l) => (l.code || l.seq || l.dep || l.scale ? false : l.base)),
      linkV: level.links.map((l) => (!l.code && !l.seq && !l.dep && !l.scale && l.base ? 1 : 0)),   // 0~1, 화면 애니메이션용
      lifts: level.lifts.map((l) => ({ y: l.base ? l.y1 : l.y0, dy: 0 })),
    };
    level.links.forEach((l, i) => { if (l.clues) setRiddle(st, level, i); });
    return st;
  }

  // ───────────── 충돌과 이동 ─────────────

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

  /** 캐릭터의 발이 그 발판 위에 있나. */
  function standsOn(c, p) {
    const feet = c.y + c.h;
    return overlapX(c, p.x, p.w) > 0 && feet >= p.y - 2 && feet <= p.y + p.h + 3;
  }
  /**
   * 발판 위 무게. 뭉치 2, 나래 1. 뭉치 머리에 탄 나래도 뭉치가 선 발판에 무게를 더한다.
   * @returns {number} 예: 둘이 함께 서 있으면 3
   */
  function plateWeight(st, p) {
    const h = st.chars.h, l = st.chars.l;
    let w = 0;
    if (standsOn(h, p)) { w += WEIGHT.h; if (l.on === 'head') w += WEIGHT.l; }
    if (l.on !== 'head' && standsOn(l, p)) w += WEIGHT.l;
    return w;
  }
  function platePressed(st, p, weight) {
    if (p.who === 'h') return standsOn(st.chars.h, p);
    if (p.who === 'l') return st.chars.l.on !== 'head' && standsOn(st.chars.l, p);
    return weight >= p.need;
  }

  // ───────────── 블록을 머리로 쳤을 때 ─────────────

  /** 음 블록: 노래 순서와 맞으면 한 음 나아가고, 틀리면 처음부터(그 음이 첫 음이면 한 음 맞춘 것으로). */
  function hitNote(level, st, si, role, ev) {
    const sw = level.switches[si], li = sw.link, lk = level.links[li], tune = st.tunes[li];
    st.note[role] = { i: si, n: (st.note[role].n + 1) % 1000 };
    ev.push('note:' + si);
    const p = st.seq[li];
    if (p >= lk.len) return;                                      // 이미 다 부른 노래
    if (sw.k === tune[p]) { st.seq[li] = p + 1; if (p + 1 < lk.len) ev.push('tunestep:' + li); }
    else { st.seq[li] = sw.k === tune[0] ? 1 : 0; if (p > 0) ev.push('tunemiss:' + li); }
  }
  /** 종: 지금 블록 상태가 답과 같으면 풀리고, 다르면 틀린 횟수가 늘어 새 문제가 나온다. */
  function ringBell(level, st, si, ev) {
    const li = level.switches[si].link, lk = level.links[li], P = level.plates.length;
    ev.push('bell:' + si);
    if (st.mono[li] >= 1) return;
    if (lk.code.every((sg, k) => st.sw[sg - P] === st.codes[li][k])) st.mono[li] = 1;
    else { st.tries[li] = Math.min(MONO_MAX, st.tries[li] + 1); setRiddle(st, level, li); ev.push('riddlemiss:' + li); }
  }
  function hitBlock(level, st, si, role, ev) {
    const sw = level.switches[si];
    if (sw.owner !== role && sw.owner !== 'any') { ev.push('thunk:' + si); return; }
    if (sw.kind === 'note') hitNote(level, st, si, role, ev);
    else if (sw.kind === 'bell') ringBell(level, st, si, ev);
    else { st.sw[si] = !st.sw[si]; ev.push('sw:' + si); }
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
      if (si >= 0) hitBlock(level, st, si, role, ev);            // 블록을 머리로 쳤다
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
   * @returns {string[]} 이번 프레임에 일어난 일('jump:h', 'land:l', 'fall:h', 'sw:2', 'note:4', 'clear' 등)
   */
  function step(st, inputs, ctl) {
    const level = LEVELS[st.lv], ev = [], P = level.plates.length;
    st.frame++;
    for (const r of ROLES) { const c = st.chars[r]; c.px = c.x; c.py = c.y; }

    // 발판(무게 포함)
    for (let i = 0; i < P; i++) {
      const p = level.plates[i], w = plateWeight(st, p), now = platePressed(st, p, w);
      st.weight[i] = w;
      if (now !== st.plates[i]) ev.push((now ? 'on:' : 'off:') + p.id);
      st.plates[i] = now;
    }

    // 짝꿍 기기에서 수수께끼를 틀려 문제가 바뀌었으면 따라 바꾼다
    for (let i = 0; i < level.links.length; i++) {
      if (level.links[i].clues && st.riddleOf[i] !== st.tries[i]) setRiddle(st, level, i);
    }

    // 발판·스위치 → 문·다리·등불 → (다른 연결에 달린 것) → 승강기
    const sig = (i) => (i < P ? st.plates[i] : st.sw[i - P]);
    const isOn = (r, i) => {
      if (r.dep) return r.dep.ids.every((k) => st.links[k] === r.dep.want);
      if (r.scale) return st.mono[i] >= r.scale.n;
      if (r.seq) return st.seq[i] >= r.len;
      if (r.code) return r.clues ? st.mono[i] >= 1 : r.code.every((s, k) => sig(s) === st.codes[i][k]);
      if (r.xor) return r.xor.filter(sig).length % 2 === 1 ? !r.base : r.base;
      if (r.off.some(sig)) return false;
      if (r.on.some(sig)) return true;
      return r.base;
    };
    for (const pass of [false, true]) {
      for (let i = 0; i < level.links.length; i++) {
        const lk = level.links[i];
        if (!!lk.dep !== pass) continue;
        let v = isOn(lk, i);
        if (lk.latch) { if (v) st.mono[i] = 1; v = st.mono[i] >= 1; }
        st.links[i] = v;
      }
    }
    for (let i = 0; i < level.links.length; i++) {
      const goal = st.links[i] ? 1 : 0;
      st.linkV[i] += Math.max(-DT * 6, Math.min(DT * 6, goal - st.linkV[i]));
    }
    // 저울: 원하는 무게와 딱 같게 잠깐 유지하면 한 단계 나아간다
    for (let i = 0; i < level.links.length; i++) {
      const sc = level.links[i].scale;
      if (!sc || st.mono[i] >= sc.n) continue;
      if (st.weight[sc.plate] === st.wants[i][st.mono[i]]) st.hold[i]++; else st.hold[i] = 0;
      if (st.hold[i] >= HOLD) { st.mono[i]++; st.hold[i] = 0; ev.push('scalestep:' + i); }
    }
    for (let i = 0; i < level.lifts.length; i++) {
      const lf = level.lifts[i], s = st.lifts[i];
      const goal = isOn(lf, -1) ? lf.y1 : lf.y0;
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

  // ───────────── 두 기기 맞추기 ─────────────

  const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : null);
  const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

  /**
   * 상대 기기가 보낸 값을 원격 캐릭터와 그 캐릭터의 장치에 넣는다. 값은 믿지 않고 숫자만 골라 쓴다.
   * @param {object} st 상태
   * @param {'h'|'l'} role 원격 캐릭터
   * @param {object} p { x, y, vx, f, g, o, gl, sw(켜 둔 내 스위치 비트), q(내 노래 진행), nt(마지막에 친 음), mo·tr(되돌아가지 않는 값) }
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
      level.switches.forEach((s, i) => { if (s.owner === role && s.kind === 'toggle') st.sw[i] = !!((p.sw >> i) & 1); });
    }
    if (Array.isArray(p.q)) {
      let k = 0;
      level.links.forEach((lk, i) => {
        if (!lk.seq || lk.owner !== role) return;
        const v = int(p.q[k++], 0, lk.len);
        if (v != null) st.seq[i] = v;
      });
    }
    if (Array.isArray(p.nt)) {
      const i = int(p.nt[0], 0, level.switches.length - 1), n = int(p.nt[1], 0, 999);
      if (i != null && n != null && level.switches[i].kind === 'note') st.note[role] = { i, n };
    }
    for (const [key, arr] of [['mo', st.mono], ['tr', st.tries]]) {
      if (!Array.isArray(p[key]) || p[key].length !== arr.length) continue;
      for (let i = 0; i < arr.length; i++) { const v = int(p[key][i], 0, MONO_MAX); if (v != null && v > arr[i]) arr[i] = v; }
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
   * 내가 맡은 장치 상태를 상대에게 보낼 객체로 만든다. 스테이지에 없는 장치의 값은 넣지 않는다.
   * @returns {{sw:number, q?:number[], nt?:number[], mo?:number[], tr?:number[]}} 예: { sw: 5 } (1번·3번이 켜져 있음)
   */
  function worldSnapshot(st, role) {
    const level = LEVELS[st.lv], out = { sw: 0 };
    level.switches.forEach((s, i) => { if (s.owner === role && st.sw[i]) out.sw |= 1 << i; });
    const q = [];
    level.links.forEach((lk, i) => { if (lk.seq && lk.owner === role) q.push(st.seq[i]); });
    if (q.length) { out.q = q; out.nt = [st.note[role].i, st.note[role].n]; }
    if (level.mono) { out.mo = st.mono.slice(); out.tr = st.tries.slice(); }
    return out;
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
    T, DT, CHAR, WEIGHT, ROLES, LEVELS, HEAD_BOOST, LIFT_SPEED, HOLD,
    parseLevel, newState, step, setRemote, snapshot, worldSnapshot, adopt, toSpawn, syncLevel, keepsRole, other,
    genCode, genTune, genPitch, genWants, genRiddle, clueText, clueHolds, clueSolutions,
  };
})();
if (typeof module !== 'undefined') module.exports = Core;
