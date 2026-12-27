/* 화면·조작·실시간 연결. 게임 규칙은 위 Core에만 있고, 여기서는 Core의 state를 읽어 그리기만 한다. */
(() => {
  'use strict';
  const { T, DT, LEVELS, ROLES, other } = Core;
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  const NAME = { h: '뭉치', l: '나래' };
  const COL = { h: '#eaa83f', l: '#f0706b' }, COL2 = { h: '#c98a2b', l: '#f7aaa5' };
  const LINK_COL = ['#84dcc0', '#b9a7f5', '#7cc6f4', '#f4a3cf', '#cfe57a', '#e9eef2'];
  const INK = '#0f1b25', PAPER = '#f4ecd9', GLOW = '#ffe7a3';
  const MAX_KEY = 'mungchi-narae:max';   // 가 본 가장 높은 스테이지(스테이지 고르기에 쓴다)
  const SAVE_KEY = 'mungchi-narae:v4', OLD_KEYS = ['mungchi-narae:v3', 'mungchi-narae:v2', 'mungchi-narae:v1'], DATA_VER = 4;
  const ROOM_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
  const BODY_FONT = '"Gowun Dodum","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

  const G = {
    role: null,                 // 내가 고른 캐릭터
    active: 'h',                // 혼자일 때 지금 조작 중인 캐릭터
    prog: { lv: 0, ls: 0 },     // 진행도(스테이지, 순번) — 두 기기가 이 값을 맞춘다. 순번은 조합 자물쇠의 답도 정한다
    st: Core.newState(0, 0),
    ctl: { h: 'local', l: 'local' },
    input: { l: false, r: false, j: false, d: false },   // d = 줍기·놓기
    release: { j: false, d: false },                     // 터치 버튼에서 손을 뗐음(다음 프레임에 반영)
    seen: new Set(),            // 내 화면에 안 보이지만 밟아 본 땅(흐릿하게 표시)
    cam: { x: 0, y: 0 }, view: { w: 352, h: 336, s: 1, inset: 0, dpr: 1 },
    clearAt: 0, fx: [], bannerOff: 0, uiTick: 0,
    max: 0,                     // 가 본 가장 높은 스테이지
    heard: new Set(),           // 쳐 본 음 블록(음높이를 표시해 준다)
    flash: new Map(),           // 방금 친 블록 → 반짝임이 끝나는 프레임
    noteSeen: { h: 0, l: 0 },   // 짝꿍이 친 음을 어디까지 들었나
    calm: [], calmOf: null,     // 문지기가 비켜난 정도(0~1), 그 값이 어느 state의 것인지
    hintNo: 0,                  // 이 스테이지에서 다음에 보여 줄 힌트
    bubbles: [],                // 이번 프레임에 그린 문지기 말풍선 자리
    tubeSeen: [],               // 미로판을 몇 번 기울였는지(짝꿍이 굴린 것을 소리로 알기 위해)
    tiltDir: 0,                 // 방금 폰을 기울인 방향(다음 프레임에 한 번만 쓴다)
    // room = 접속자끼리 상태를 나누는 통로(Claude 안: Claude의 접속자 공유 / 밖: 공개 중계 서버). kind로 구분
    net: { room: null, kind: '', code: '', state: 'off', me: null, partner: { h: null, l: null }, others: 0, last: '' },
  };

  // ── 저장(이 브라우저에만 남는 편의 기능. 없어도 게임은 된다) ──
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(G.prog)); localStorage.setItem(MAX_KEY, String(G.max)); } catch (e) { /* 저장 불가 환경 */ }
  }
  function load() {
    try {
      const p = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (p) G.prog = Core.syncLevel(G.prog, p);
      else {
        // 스테이지 구성이 바뀌었으므로 예전 진행도는 '1스테이지를 깼는지'만 이어받는다
        for (const key of OLD_KEYS) {
          const old = JSON.parse(localStorage.getItem(key) || 'null');
          if (old && Number.isInteger(old.lv) && Number.isInteger(old.ls)) {
            if (old.lv >= 1) G.prog = { lv: 1, ls: old.ls + 1 };
            break;
          }
        }
      }
      const max = parseInt(localStorage.getItem(MAX_KEY) || '0', 10);
      if (max >= 0) G.max = Math.min(max, LEVELS.length - 1);
      if (ended()) { G.max = LEVELS.length - 1; G.prog = { lv: 0, ls: G.prog.ls + 1 }; }   // 다 깬 뒤 다시 열면 처음부터
    } catch (e) { /* 손상된 값은 무시 */ }
  }

  // ── 스테이지 진행 ──
  const ended = () => G.prog.lv >= LEVELS.length;
  function applyProg() {
    const lv = Math.min(G.prog.lv, LEVELS.length - 1), key = G.prog.lv + ':' + G.prog.ls;
    if (!ended() && G.loadedKey !== key) {
      G.st = Core.newState(lv, G.prog.ls);
      G.clearAt = 0; G.fx.length = 0; G.seen = new Set();
      G.heard = new Set(); G.flash = new Map(); G.noteSeen = { h: 0, l: 0 }; G.hintNo = 0;
      G.tubeSeen = G.st.tubes.map((t) => t.n);
      $('hint').hidden = true;
      snapCam();
      if (!ended()) banner(`${lv + 1} / ${LEVELS.length}`, LEVELS[lv].name, 150);
    }
    G.loadedKey = key;
    if (Math.min(G.prog.lv, LEVELS.length - 1) > G.max) { G.max = Math.min(G.prog.lv, LEVELS.length - 1); save(); }
    $('ending').hidden = !ended();
    $('hudNo').textContent = `${lv + 1} / ${LEVELS.length}`;
    $('hudName').textContent = LEVELS[lv].name;
  }
  function setProg(lv) {
    G.prog = { lv, ls: G.prog.ls + 1 };
    save(); applyProg(); netSend(true);
  }
  function banner(small, big, frames) {
    $('banSmall').textContent = small; $('banBig').textContent = big;
    $('banner').classList.add('show');
    G.bannerOff = G.uiTick + frames;
  }

  // ── 캐릭터 고르기 ──
  const partnerIsRemote = () => !!G.role && G.ctl[other(G.role)] === 'remote';
  const focusRole = () => (G.role ? (partnerIsRemote() ? G.role : G.active) : 'h');
  /** 지금 누구의 눈으로 보고 있나: 혼자 연습에서는 조작 중인 캐릭터, 구경 중이면 null(다 보임). */
  const eyes = () => (G.role ? focusRole() : null);
  function pickRole(r) {
    if (G.net.partner[r]) return;
    G.role = r; G.active = r;
    Sound.unlock(); Sound.play('pick');
    $('lobby').hidden = true;
    snapCam();
    banner(`${G.st.lv + 1} / ${LEVELS.length}`, LEVELS[G.st.lv].name, 150);
    netSend(true);
  }
  function dropRole(msg) {
    G.role = null;
    G.input.l = G.input.r = G.input.j = G.input.d = false; G.release.j = G.release.d = false;
    $('lobby').hidden = false;
    if (msg) { $('lobbyText').textContent = msg; G.lobbyHold = G.uiTick + 240; }
    netSend(true);
  }

  // ── 실시간 연결: 접속자끼리 '내 상태'만 주고받는다. 각 기기는 자기 캐릭터와 자기 스위치만 계산한다. ──
  function initNet() {
    const c = window.claude, n = G.net;
    if (c && typeof c.use === 'function') {                     // Claude 페이지 안: Claude 로그인한 사람끼리
      n.kind = 'claude'; n.state = 'wait';
      c.use('room').then((room) => {
        if (!room) { n.state = 'off'; return; }
        const dead = () => { n.room = null; n.state = 'off'; };
        n.room = room; n.state = 'on';
        room.onPeers(() => {}, dead);
        room.onConnection(() => {}, dead);
        netSend(true);
      }, () => { n.state = 'off'; });
      return;
    }
    if (typeof Relay === 'undefined' || typeof CONFIG === 'undefined' || typeof WebSocket === 'undefined') return;
    // Claude 밖(웹 주소): 주소 끝의 방 코드가 같은 사람끼리. 코드가 없으면 새로 만든다
    let code = (location.hash || '').slice(1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
    if (code.length < 4) {
      code = Array.from({ length: 5 }, () => ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)]).join('');
      try { history.replaceState(null, '', '#' + code); } catch (e) { location.hash = code; }
    }
    n.kind = 'relay'; n.code = code; n.state = 'wait';
    n.room = Relay.join({ urls: window.MN_RELAYS || CONFIG.relays, room: code, topic: CONFIG.topic });
    window.addEventListener('pagehide', () => { try { n.room.close(); } catch (e) { /* 닫는 중 */ } });
    $('invite').hidden = false;
    $('roomCode').textContent = code.toUpperCase();
  }

  function netSync() {
    const n = G.net;
    let peers = [];
    if (n.room) { try { peers = n.room.peers() || []; } catch (e) { peers = []; } }
    let me = null; const others = [];
    for (const p of peers) {
      if (p.sameTab) me = p.peer;
      else if (p.kind !== 'agent' && p.presence) others.push(p);
    }
    n.me = me; n.others = others.length;

    let prog = G.prog;
    for (const p of others) prog = Core.syncLevel(prog, p.presence);
    if (prog !== G.prog) { G.prog = prog; save(); applyProg(); }

    const claims = [];
    for (const p of others) {
      const r = p.presence.r;
      if (r === 'h' || r === 'l') claims.push({ peer: p.peer, role: r, presence: p.presence });
    }
    if (G.role && me && !Core.keepsRole(me, G.role, claims)) {
      dropRole(`상대가 ${NAME[G.role]}를 먼저 골랐어요. 다른 쪽을 골라 주세요.`);
    }
    for (const r of ROLES) {
      let partner = null;
      if (r !== G.role) {
        for (const c of claims) if (c.role === r && (!partner || String(c.peer) < String(partner.peer))) partner = c;
      }
      if (G.ctl[r] === 'remote' && !partner) Core.adopt(G.st, r);
      if (G.ctl[r] !== 'remote' && partner && G.role) G.active = G.role;
      G.ctl[r] = partner ? 'remote' : 'local';
      // 같은 판(스테이지·순번)에 있을 때만 상대 값을 받는다
      if (partner && partner.presence.lv === G.prog.lv && partner.presence.ls === G.prog.ls && !ended()) Core.setRemote(G.st, r, partner.presence);
      n.partner[r] = partner;
    }
  }

  function netSend(force) {
    const n = G.net;
    if (!n.room) return;
    if (!force && G.st.frame % (n.kind === 'relay' ? 3 : 2)) return;   // 중계 서버로는 1초에 20번까지
    const p = { r: G.role || '', lv: G.prog.lv, ls: G.prog.ls };
    if (G.role && !ended()) Object.assign(p, Core.snapshot(G.st.chars[G.role]), Core.worldSnapshot(G.st, G.role));
    const key = JSON.stringify(p);
    if (key === n.last) { if (n.kind === 'relay') n.room.beat(); return; }
    n.last = key;
    try { n.room.presence(p).catch(() => {}); } catch (e) { /* 연결이 끊긴 순간 */ }
  }

  // ── 한 프레임 ──
  function tick() {
    G.uiTick++;
    netSync();
    const inputs = {};
    const playing = G.role && !ended() && $('lobby').hidden;
    if (playing) inputs[focusRole()] = G.tiltDir ? { ...G.input, t: G.tiltDir } : G.input;
    G.tiltDir = 0;
    const ev = Core.step(G.st, inputs, G.ctl);
    for (const k of ['j', 'd']) if (G.release[k]) { G.input[k] = false; G.release[k] = false; }   // 손을 뗀 것은 한 프레임 뒤에 반영
    for (const e of ev) onEvent(e);
    hearSwitches(ev);
    hearPartner();
    G.st.tubes.forEach((t, i) => {                                 // 짝꿍이 굴린 판은 내 기기에서 사건이 생기지 않는다
      if (t.n !== G.tubeSeen[i] && G.ctl[LEVELS[G.st.lv].tubes[i].owner] === 'remote') Sound.play(t.last ? 'roll' : 'tubereset', 0.8);
      G.tubeSeen[i] = t.n;
    });
    watchGuards();
    singTunes();
    remember();
    if (G.st.cleared && !G.clearAt) G.clearAt = G.st.frame + 110;
    if (G.clearAt && G.st.frame >= G.clearAt && !ended()) setProg(G.st.lv + 1);
    netSend(false);
    stepFx();
    if (G.bannerOff && G.uiTick >= G.bannerOff) { $('banner').classList.remove('show'); G.bannerOff = 0; }
    if (G.uiTick % 6 === 0) refreshItemButton(playing);
    if (G.uiTick % 20 === 0) refreshUi();
  }

  /** 줍기·놓기 버튼: 들고 있으면 '놓기', 주울 것 위에 서 있으면 '줍기', 아니면 숨긴다. */
  function refreshItemButton(playing) {
    let label = '';
    if (playing && G.st.items.length) {
      const r = focusRole();
      label = Core.heldIndex(G.st, r) >= 0 ? '놓기' : (Core.canPick(G.st, r) >= 0 ? '줍기' : '');
    }
    if (label === G.itemLabel) return;
    G.itemLabel = label;
    $('bd').hidden = !label;
    if (label) $('bd').textContent = label;
  }

  /** 짝꿍이 켠 스위치는 내 기기에서 사건이 생기지 않는다. 값이 바뀐 것을 보고 딸깍 소리를 낸다. */
  function hearSwitches(ev) {
    const key = G.st.sw.map((v) => (v ? 1 : 0)).join('');
    if (G.swOf === G.st && key !== G.swKey && !ev.some((e) => e.startsWith('sw:'))) Sound.play('sw', 0.7);
    G.swOf = G.st; G.swKey = key;
  }

  // ── 노래 퍼즐의 소리 ──
  /** 음 블록 수에 따라 쓰는 음(건반 번호). 낮은 음부터. */
  const SCALE = { 2: [72, 79], 3: [72, 76, 79], 4: [72, 76, 79, 84], 5: [72, 74, 76, 79, 81], 6: [72, 74, 76, 79, 81, 84] };
  /** 연결 li의 노래에서 k번째 음 블록이 내는 음. */
  function toneOf(li, k) {
    const n = LEVELS[G.st.lv].links[li].seq.length;
    return (SCALE[n] || SCALE[6])[G.st.pitch[li][k]] || 76;
  }
  /** 음 블록 si가 울린다: 소리, 반짝임, 떠오르는 음표. 한 번 쳐 본 블록은 음높이를 기억해 표시한다. */
  function playNote(si, vol) {
    const sw = LEVELS[G.st.lv].switches[si];
    if (!sw || sw.kind !== 'note') return;
    Sound.play('tone' + toneOf(sw.link, sw.k), vol);
    G.flash.set(si, G.st.frame + 18); G.heard.add(si);
    G.fx.push({ glyph: '♪', color: GLOW, x: sw.tx * T + T / 2 + 10, y: sw.ty * T - 6, vy: -34, life: 46, max: 46 });
  }
  /** 짝꿍이 친 음은 내 기기에서 사건이 생기지 않는다. 번호가 바뀐 것을 보고 소리를 낸다. */
  function hearPartner() {
    for (const r of ROLES) {
      const nt = G.st.note[r];
      if (G.ctl[r] === 'remote' && nt.n !== G.noteSeen[r]) playNote(nt.i, 0.85);
      G.noteSeen[r] = nt.n;
    }
  }
  /**
   * 문지기 b의 노래 가운데 지금 내 귀에 들리는 곡과 박자. 듣는 사람 = 그 곡의 음 블록 주인이 아닌 쪽.
   * @returns {{li:number, k:number}|null} k = 지금 부르는 음의 순서(쉬는 박이면 -1)
   */
  function singInfo(b, me) {
    const lv = LEVELS[G.st.lv];
    if (!me || !b.tunes.length) return null;
    const li = b.tunes.find((t) => lv.links[t].owner !== me && G.st.seq[t] < lv.links[t].len);
    if (li == null) return null;
    const len = lv.links[li].len, period = len * NOTE_GAP + 110, ph = G.st.frame % period, k = Math.floor(ph / NOTE_GAP);
    return { li, k: k < len && ph % NOTE_GAP < NOTE_GAP - 6 ? k : -1, start: k < len && ph % NOTE_GAP === 0 };
  }
  const NOTE_GAP = 28;   // 노래의 음 사이 간격(프레임)
  const nearGuard = (b, c) => Math.abs(c.x + c.w / 2 - b.x) < 13 * T;
  /** 메아리의 노래: 듣는 사람 기기에서만, 문지기 가까이 있을 때 소리가 난다. */
  function singTunes() {
    if (!G.role || ended() || !$('lobby').hidden) return;
    const me = eyes(), c = G.st.chars[focusRole()];
    for (const b of LEVELS[G.st.lv].bosses) {
      const s = singInfo(b, me);
      if (s && s.start && nearGuard(b, c)) Sound.play('tone' + toneOf(s.li, G.st.tunes[s.li][s.k]), 0.9);
    }
  }
  const CALM_SAY = {
    kkubeok: '꾸벅이가 잠들었어요', meari: '메아리가 길을 비켜 줬어요', bueong: '정답! 부엉 선생이 비켜 줬어요', mukjik: '묵직이가 길을 비켜 줬어요',
    giuttung: '기우뚱이가 데굴 누웠어요', geurim: '그림자 문지기가 스르륵 사라졌어요', night: '밤의 문지기가 길을 내줬어요',
  };
  /** 문지기가 비켜나는 순간(내가 풀었든 짝꿍이 풀었든)을 알아채 소리와 효과를 낸다. */
  function watchGuards() {
    const lv = LEVELS[G.st.lv], fresh = G.calmOf !== G.st;
    if (fresh) { G.calmOf = G.st; G.calm = lv.bosses.map((b) => (G.st.links[b.gate] ? 1 : 0)); G.calmOn = lv.bosses.map((b) => G.st.links[b.gate]); }
    lv.bosses.forEach((b, i) => {
      const on = G.st.links[b.gate];
      if (on && !G.calmOn[i] && !fresh) {
        Sound.play(b.kind === 'kkubeok' ? 'sleep' : 'calm');
        say(CALM_SAY[b.kind] || '길이 열렸어요', b.x, b.y - Guard.top(b) - 26);
        for (let k = 0; k < 26; k++) {
          const a = Math.random() * Math.PI * 2, v = 50 + Math.random() * 120;
          puff(b.x, b.y - 40, Math.cos(a) * v, Math.sin(a) * v - 70, [GLOW, PAPER, '#84dcc0'][k % 3], 3, 50 + Math.random() * 30);
        }
      }
      G.calmOn[i] = on;
      G.calm[i] += ((on ? 1 : 0) - G.calm[i]) * 0.07;              // 날아오르거나 엎드리는 움직임은 천천히
    });
  }

  /** 이 기기에서 움직이는 캐릭터가 밟은 '보이지 않는 땅'을 기억해 둔다. */
  function remember() {
    const lv = LEVELS[G.st.lv];
    for (const r of ROLES) {
      const c = G.st.chars[r];
      if (G.ctl[r] === 'remote' || c.on !== 'ground') continue;
      const ty = Math.floor((c.y + c.h + 1) / T);
      if (ty < 0 || ty >= lv.h) continue;
      for (let tx = Math.max(0, Math.floor(c.x / T)); tx <= Math.min(lv.w - 1, Math.floor((c.x + c.w - 0.001) / T)); tx++) {
        const i = ty * lv.w + tx;
        if (lv.sees[i]) G.seen.add(i);
      }
    }
  }

  function onEvent(e) {
    const [what, who] = e.split(':');
    if (what === 'note') playNote(+who, 1); else Sound.play(e);
    const lv = LEVELS[G.st.lv], c = G.st.chars[who];
    if (what === 'land' && c) for (let i = 0; i < 5; i++) puff(c.x + c.w / 2, c.y + c.h, (i - 2) * 22, -20 - Math.random() * 30, 'rgba(244,236,217,.55)', 2.5, 22);
    if (what === 'heavy' && c) say('나래가 타고 있어 못 뛰어요', c.x + c.w / 2, c.y - 34);
    if (what === 'sw' || what === 'thunk') {
      const sw = lv.switches[+who], x = sw.tx * T + T / 2, y = sw.ty * T + T;
      if (what === 'sw') for (let i = 0; i < 8; i++) puff(x, y - T / 2, (i - 3.5) * 26, -60 - Math.random() * 40, GLOW, 3, 26);
      else say(`${NAME[sw.owner]}만 ${sw.kind === 'toggle' ? '켤' : '칠'} 수 있어요`, x, y + 16);
    }
    if (what === 'bell') {
      const sw = lv.switches[+who];
      G.flash.set(+who, G.st.frame + 24);
      for (let i = 0; i < 8; i++) puff(sw.tx * T + T / 2, sw.ty * T + T / 2, (i - 3.5) * 30, -70 - Math.random() * 40, GLOW, 3, 30);
    }
    if (what === 'tunemiss' || what === 'riddlemiss') {
      const b = lv.bosses.find((g) => g.gate === +who || g.tunes.indexOf(+who) >= 0), f = G.st.chars[focusRole()];
      const text = what === 'tunemiss' ? '앗, 처음부터 다시!' : '땡! 문제가 바뀌었어요';
      say(text, b ? b.x : f.x, b ? b.y - Guard.top(b) - 26 : f.y - 30);
    }
    if (what === 'push' || what === 'cratehome') {
      const cr = G.st.crates[+who];
      for (let i = 0; i < 5; i++) puff(cr.tx * T + T / 2, (cr.ty + 1) * T, (i - 2) * 30, -24 - Math.random() * 30, what === 'push' ? 'rgba(244,236,217,.5)' : GLOW, 2.5, 22);
    }
    if (what === 'roll' || what === 'tubereset') {
      lv.switches.forEach((sw, si) => { if (sw.tube === +who && (G.st.chars[lv.tubes[+who].owner].bump === sw.ty * lv.w + sw.tx)) G.flash.set(si, G.st.frame + 14); });
    }
    if (what === 'pushno') { const h = G.st.chars.h; say('나래가 타고 있어 못 밀어요', h.x + h.w / 2, h.y - 34); }
    if (what === 'unlock') {
      const li = lv.items[+who].opens, t = lv.links[li].tiles[0];
      for (let i = 0; i < 14; i++) puff(t.x * T + T / 2, t.y * T + T / 2, (i - 6.5) * 22, -70 - Math.random() * 50, GLOW, 3, 34);
    }
    if (what === 'scalestep') {
      const p = lv.plates[lv.links[+who].scale.plate];
      for (let i = 0; i < 12; i++) puff(p.x + p.w / 2, p.y - 8, (i - 5.5) * 24, -80 - Math.random() * 50, GLOW, 3, 34);
    }
    if (what === 'clear') {
      const ex = lv.exit;
      banner('통과', '좋아요, 다음으로!', 100);
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 170;
        puff(ex.x + ex.w / 2, ex.y + ex.h / 2, Math.cos(a) * v, Math.sin(a) * v - 80, [COL.h, COL.l, GLOW, '#84dcc0'][i % 4], 3.5, 60 + Math.random() * 40);
      }
    }
  }
  function puff(x, y, vx, vy, color, size, life) { G.fx.push({ x, y, vx, vy, color, size, life, max: life }); }
  function say(text, x, y) {
    if (G.fx.some((p) => p.text === text)) return;
    G.fx.push({ text, x, y, vy: -14, life: 80, max: 80 });
  }
  function stepFx() {
    for (let i = G.fx.length - 1; i >= 0; i--) {
      const p = G.fx[i];
      p.life--;
      if (p.text || p.glyph) p.y += p.vy * DT;
      else { p.vy += 380 * DT; p.x += p.vx * DT; p.y += p.vy * DT; }
      if (p.life <= 0) G.fx.splice(i, 1);
    }
  }

  // ── 화면 글자 갱신(가끔만) ──
  function refreshUi() {
    const n = G.net, duo = partnerIsRemote();
    if (n.kind === 'relay') n.state = n.room.connected() ? 'on' : 'wait';
    const linked = n.room && n.state === 'on';
    let text = '혼자 연습', on = false;
    if (n.state === 'wait') text = '연결 확인 중';
    else if (linked && duo) { text = '둘이 접속'; on = true; }
    else if (linked && n.others > 0) text = '상대가 고르는 중';
    else if (linked) text = '혼자 접속 중';
    $('netText').textContent = text; $('netDot').classList.toggle('on', on);

    $('bs').hidden = !G.role || duo;
    $('bsName').textContent = NAME[other(G.active)];

    if (!$('lobby').hidden) {
      for (const r of ROLES) {
        const taken = !!n.partner[r], btn = r === 'h' ? $('pickH') : $('pickL');
        btn.disabled = taken;
        (r === 'h' ? $('tagH') : $('tagL')).textContent = taken ? '상대가 골랐어요' : '고르기';
      }
      if (!G.lobbyHold || G.uiTick > G.lobbyHold) {
        G.lobbyHold = 0;
        let s = '같이 할 사람이 이 페이지를 열면 자동으로 연결돼요. 혼자서도 두 캐릭터를 번갈아 조작해 연습할 수 있어요.';
        if (n.state === 'wait') s = n.kind === 'relay' ? '연결 서버에 붙는 중이에요. 기다리지 않고 바로 골라도 돼요.' : '연결을 확인하고 있어요. 기다리지 않고 바로 골라도 돼요.';
        else if (linked && n.partner.h && n.partner.l) s = '두 자리가 모두 찼어요. 한 명이 나가면 고를 수 있어요.';
        else if (linked && (n.partner.h || n.partner.l)) s = `상대가 ${NAME[n.partner.h ? 'h' : 'l']}를 골랐어요. 남은 쪽을 골라 주세요.`;
        else if (linked && n.others > 0) s = '상대가 접속했어요. 캐릭터를 하나씩 골라 주세요.';
        else if (linked && n.kind === 'relay') s = '지금은 혼자 접속해 있어요. 아래 초대 링크를 짝꿍에게 보내면 같은 방으로 들어와요.';
        else if (linked) s = '지금은 혼자 접속해 있어요. 상대가 들어오면 여기에 표시돼요. 혼자서도 번갈아 조작해 연습할 수 있어요.';
        $('lobbyText').textContent = s;
        $('lobbyDot').classList.toggle('on', !!linked && n.others > 0);
      }
    }
  }

  // ── 카메라 ──
  function resize() {
    const r = $('stage').getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.max(1, Math.round(r.width * dpr));
    cv.height = Math.max(1, Math.round(r.height * dpr));
    const overlay = getComputedStyle($('pad')).position === 'absolute';
    const padH = overlay ? $('pad').getBoundingClientRect().height : 0;
    const usable = Math.max(120, r.height - padH);
    let s = usable / (10.5 * T);
    if (r.width / s < 10.5 * T) s = r.width / (10.5 * T);
    G.view = { w: r.width / s, h: r.height / s, s: s * dpr, inset: padH / s, dpr };
    snapCam();
  }
  function camGoal() {
    const lv = LEVELS[G.st.lv], c = G.st.chars[focusRole()], v = G.view;
    const W = lv.w * T, H = lv.h * T + v.inset, vh = v.h;
    let x = c.x + c.w / 2 - v.w / 2 + c.f * 20;
    let y = c.y + c.h / 2 - (vh - v.inset) * 0.68;
    const mx = c.x + c.w / 2, zone = lv.tubes.find((tb) => mx > tb.x - 1.5 * T && mx < tb.x + tb.w * tb.cell + 1.5 * T);
    if (zone) {                                                   // 판과 블록 다섯 개가 한 화면에 들어오게(가로 화면에서는 판 위쪽이 잘리지 않게 위로도)
      x = zone.x + zone.w * zone.cell / 2 - v.w / 2;
      y = Math.min(y, zone.y - 56 * v.dpr / v.s);
    }
    x = v.w >= W ? (W - v.w) / 2 : Math.max(0, Math.min(W - v.w, x));
    y = vh >= H ? H - vh : Math.max(0, Math.min(H - vh, y));
    return { x, y };
  }
  function snapCam() { const g = camGoal(); G.cam.x = g.x; G.cam.y = g.y; }

  // ── 그리기 ──
  function rr(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  const dot = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };

  function drawSky(W, H) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#17293a'); g.addColorStop(0.62, '#34586a'); g.addColorStop(1, '#5d7f7c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const u = Math.min(W, H);
    ctx.fillStyle = 'rgba(255,231,163,.10)'; dot(W * 0.76, H * 0.2, u * 0.2);
    ctx.fillStyle = '#f6e6b4'; dot(W * 0.76, H * 0.2, u * 0.105);
    // 겹겹이 오려 붙인 언덕 세 장(멀수록 느리게 움직인다)
    const layers = [['#2b4d5f', 0.12, 0.60, 0.050], ['#24424f', 0.26, 0.70, 0.065], ['#1b333f', 0.45, 0.80, 0.045]];
    layers.forEach(([color, par, base, amp], i) => {
      const off = G.cam.x * par * G.view.s, k = (2 * Math.PI) / (u * (1.5 - i * 0.28));
      ctx.fillStyle = 'rgba(15,27,37,.28)'; hill(off, base, amp, k, i, W, H, -3 * (G.view.s / 2)); ctx.fill();
      ctx.fillStyle = color; hill(off, base, amp, k, i, W, H, 0); ctx.fill();
    });
  }
  function hill(off, base, amp, k, i, W, H, lift) {
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W + 16; x += 16) {
      const a = (x + off) * k + i * 1.7;
      ctx.lineTo(x, H * (base + amp * Math.sin(a) + amp * 0.5 * Math.sin(a * 2.3 + i)) + lift);
    }
    ctx.lineTo(W, H); ctx.closePath();
  }

  const FX_CACHE = new Map();
  /** 발판마다 영향을 주는 장치 목록: [{ color, off }] (off = 밟는 동안 끈다). */
  function plateEffects(lv) {
    let e = FX_CACHE.get(lv);
    if (e) return e;
    e = lv.plates.map(() => []);
    const P = lv.plates.length;
    const add = (rule, color) => {
      rule.on.forEach((p) => { if (p < P) e[p].push({ color, off: false }); });
      rule.off.forEach((p) => { if (p < P) e[p].push({ color, off: true }); });
    };
    lv.links.forEach((lk, i) => add(lk, LINK_COL[i % LINK_COL.length]));
    lv.lifts.forEach((lf, i) => add(lf, LINK_COL[(lv.links.length + i) % LINK_COL.length]));
    FX_CACHE.set(lv, e);
    return e;
  }

  function drawGround(lv, x, y, topOpen) {
    ctx.fillStyle = '#13222d'; ctx.fillRect(x * T, y * T, T + 0.5, T + 0.5);
    if (topOpen) {
      ctx.fillStyle = '#6fae96'; ctx.fillRect(x * T, y * T, T + 0.5, 5);
      ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(x * T, y * T + 5, T + 0.5, 3);
    }
  }
  /** 한쪽 화면에만 보이는 땅. full = 내 눈에 보이는 것, 아니면 밟아 봐서 아는 흔적. */
  function drawSecret(x, y, full, f) {
    const a = full ? 0.26 + Math.sin(f * 0.06 + x) * 0.05 : 0.12;
    ctx.fillStyle = `rgba(244,236,217,${a})`; rr(x * T + 1, y * T + 1, T - 2, T - 2, 5); ctx.fill();
    ctx.strokeStyle = `rgba(244,236,217,${full ? 0.85 : 0.4})`; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
    rr(x * T + 1.5, y * T + 1.5, T - 3, T - 3, 5); ctx.stroke(); ctx.setLineDash([]);
  }
  const PIP_CACHE = new Map();
  /** 스위치마다 뒤집는 장치 번호 목록(조합 자물쇠는 빼고). */
  function switchPips(lv) {
    let e = PIP_CACHE.get(lv);
    if (e) return e;
    const P = lv.plates.length;
    e = lv.switches.map((_, i) => lv.links.map((lk, k) => ((lk.xor || []).concat(lk.on, lk.off).indexOf(P + i) >= 0 ? k : -1)).filter((k) => k >= 0));
    PIP_CACHE.set(lv, e);
    return e;
  }
  /** 머리로 치는 블록 하나. 종류: 켜고 끄는 스위치(추리 자물쇠용은 번호가 적힘), 음 블록, 종. */
  function drawBlock(sw, si, st, pips, showPips) {
    const x = sw.tx * T, y = sw.ty * T, lv = LEVELS[st.lv], cx = x + T / 2, cy = y + T / 2;
    if (showPips) {
      pips.forEach((k, n) => {                                  // 점: 색 = 걸려 있는 다리·눈, 채워짐 = 지금 놓여(떠) 있음
        const px = cx - (pips.length - 1) * 7 + n * 14, py = y + T + 9;
        ctx.fillStyle = INK; dot(px, py, 6.5);
        ctx.fillStyle = LINK_COL[k % LINK_COL.length]; dot(px, py, 5);
        if (!st.links[k]) { ctx.fillStyle = INK; dot(px, py, 3); }
      });
    }
    const lit = (G.flash.get(si) || 0) > st.frame;
    ctx.fillStyle = sw.owner === 'any' ? PAPER : COL[sw.owner]; rr(x + 1, y + 1, T - 2, T - 2, 8); ctx.fill();
    ctx.fillStyle = INK; rr(x + 5, y + 5, T - 10, T - 10, 5); ctx.fill();
    if (sw.kind === 'note') {
      if (lit) { ctx.fillStyle = 'rgba(255,231,163,.35)'; dot(cx, cy, 10); }
      ctx.fillStyle = lit ? GLOW : '#8fa3b0';                   // 음표
      dot(cx - 3, cy + 5, 3.4); ctx.fillRect(cx - 0.6, cy - 7, 2, 12);
      ctx.beginPath(); ctx.moveTo(cx + 1.4, cy - 7); ctx.lineTo(cx + 7, cy - 4); ctx.lineTo(cx + 1.4, cy - 1.5); ctx.closePath(); ctx.fill();
      const n = lv.links[sw.link].seq.length, rank = st.pitch[sw.link][sw.k];
      for (let k = 0; k < n; k++) {                             // 음높이 사다리: 쳐 본 블록만 자기 칸이 켜진다
        const on = G.heard.has(si) && k === rank;
        ctx.fillStyle = on ? GLOW : 'rgba(244,236,217,.22)';
        ctx.fillRect(cx - (on ? 9 : 5), y - 7 - k * 5, on ? 18 : 10, 3);
      }
    } else if (sw.tube >= 0) {                                    // 미로판을 기울이는 화살표(↺ = 처음으로)
      if (lit) { ctx.fillStyle = 'rgba(255,231,163,.4)'; dot(cx, cy, 11); }
      ctx.fillStyle = lit ? GLOW : PAPER; ctx.strokeStyle = lit ? GLOW : PAPER;
      if (sw.kind === 'tz') {
        ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(cx, cy, 6, -0.4, Math.PI * 1.45); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + 2, cy - 9.5); ctx.lineTo(cx + 8.5, cy - 5.5); ctx.lineTo(cx + 3, cy - 1.5); ctx.closePath(); ctx.fill();
      } else {
        const a = { tl: Math.PI, tr: 0, tu: -Math.PI / 2, td: Math.PI / 2 }[sw.kind];
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
        ctx.beginPath(); ctx.moveTo(7.5, 0); ctx.lineTo(-5, -7); ctx.lineTo(-5, 7); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    } else if (sw.kind === 'bell') {
      if (lit) { ctx.fillStyle = 'rgba(255,231,163,.4)'; dot(cx, cy, 11); }
      ctx.fillStyle = GLOW;
      ctx.beginPath(); ctx.arc(cx, cy, 7, Math.PI, 0); ctx.lineTo(cx + 9, cy + 6); ctx.lineTo(cx - 9, cy + 6); ctx.closePath(); ctx.fill();
      dot(cx, cy + 8.5, 2); ctx.fillRect(cx - 1, cy - 10, 2, 4);
    } else {
      const on = st.sw[si];
      if (on) { ctx.fillStyle = 'rgba(255,231,163,.35)'; dot(cx, cy, 10); }
      if (sw.k >= 0) {                                          // 추리 자물쇠의 번호 블록
        ctx.fillStyle = on ? GLOW : '#31475a'; rr(x + 8, y + 8, T - 16, T - 16, 4); ctx.fill();
        ctx.fillStyle = on ? INK : PAPER; ctx.font = `13px ${BODY_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(sw.k + 1), cx, cy + 1);
      } else { ctx.fillStyle = on ? GLOW : '#31475a'; dot(cx, cy, 6); }
    }
  }

  /** 저울 접시: 지금 올라선 무게가 숫자로 보인다. */
  function drawPan(p, weight) {
    const y = p.y + p.h, cxp = p.x + p.w / 2;
    ctx.fillStyle = 'rgba(15,27,37,.35)'; ctx.fillRect(p.x - 2, y - 3, p.w + 6, 4);
    ctx.fillStyle = '#7f9aa3';
    ctx.beginPath(); ctx.moveTo(p.x - 7, y - 9); ctx.lineTo(p.x + p.w + 7, y - 9); ctx.lineTo(p.x + p.w - 3, y); ctx.lineTo(p.x + 3, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(244,236,217,.5)'; ctx.fillRect(p.x - 7, y - 9, p.w + 14, 2);
    ctx.fillStyle = 'rgba(244,236,217,.16)'; rr(cxp - 31, y + 7, 62, 24, 12); ctx.fill();   // 숫자는 땅에 새겨 캐릭터를 가리지 않는다
    ctx.fillStyle = INK; rr(cxp - 30, y + 8, 60, 22, 11); ctx.fill();
    ctx.fillStyle = weight ? GLOW : '#8fa3b0'; ctx.font = `13px ${BODY_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(`지금 ${weight}`, cxp, y + 19.5);
  }

  /** 구슬 미로판. 속을 가린 판(hide)은 주인 화면에서 뿌옇게만 보인다. 구슬은 굴러간 길을 따라 움직여 보인다. */
  function drawTube(lv, st, ti, me) {
    const tb = lv.tubes[ti], s = st.tubes[ti], c = tb.cell, W = tb.w * c, H = tb.h * c;
    const blind = tb.hide && me === tb.owner;
    ctx.fillStyle = 'rgba(15,27,37,.35)'; rr(tb.x - 1, tb.y + 2, W + 8, H + 6, 12); ctx.fill();
    ctx.fillStyle = COL[tb.owner]; rr(tb.x - 5, tb.y - 5, W + 10, H + 10, 12); ctx.fill();   // 테두리 색 = 주인
    ctx.fillStyle = blind ? '#4b6f7c' : '#1b333f'; rr(tb.x, tb.y, W, H, 8); ctx.fill();
    if (blind) {                                                   // 속이 안 보이는 판: 빗금과 물음표, 구멍에 든 구슬 수만 보인다
      ctx.save(); rr(tb.x, tb.y, W, H, 8); ctx.clip();
      ctx.strokeStyle = 'rgba(244,236,217,.14)'; ctx.lineWidth = 8;
      for (let x = -H; x < W; x += 26) { ctx.beginPath(); ctx.moveTo(tb.x + x, tb.y + H); ctx.lineTo(tb.x + x + H, tb.y); ctx.stroke(); }
      ctx.restore();
      ctx.fillStyle = 'rgba(244,236,217,.7)'; ctx.font = `34px ${BODY_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('?', tb.x + W / 2, tb.y + H / 2 - 8);
      tb.cups.forEach((cup, k) => {
        const inCup = s.orbs.some((o) => o.x === cup.x && o.y === cup.y), px = tb.x + W / 2 - (tb.cups.length - 1) * 11 + k * 22, py = tb.y + H - 22;
        ctx.fillStyle = INK; dot(px, py, 8); ctx.fillStyle = inCup ? GLOW : '#31475a'; dot(px, py, 5.5);
      });
      return;
    }
    for (let y = 0; y < tb.h; y++) {
      for (let x = 0; x < tb.w; x++) {
        if (!tb.wall[y * tb.w + x]) continue;
        const edge = x === 0 || y === 0 || x === tb.w - 1 || y === tb.h - 1;
        ctx.fillStyle = edge ? '#2b4d5f' : '#6fae96';
        if (edge) ctx.fillRect(tb.x + x * c, tb.y + y * c, c + 0.5, c + 0.5); else { rr(tb.x + x * c + 2, tb.y + y * c + 2, c - 4, c - 4, 5); ctx.fill(); }
      }
    }
    for (const cup of tb.cups) {
      const px = tb.x + (cup.x + 0.5) * c, py = tb.y + (cup.y + 0.5) * c;
      ctx.fillStyle = GLOW; dot(px, py, c * 0.42); ctx.fillStyle = INK; dot(px, py, c * 0.32);
    }
    const t = (st.frame - s.at) * 0.4;                              // 구슬은 한 프레임에 0.4칸씩 굴러 보인다
    s.orbs.forEach((o, k) => {
      let ox = o.x, oy = o.y;
      const path = s.paths && s.paths[k];
      if (path && t < path.length - 1) { const i = Math.floor(t), f2 = t - i; ox = path[i].x + (path[i + 1].x - path[i].x) * f2; oy = path[i].y + (path[i + 1].y - path[i].y) * f2; }
      const px = tb.x + (ox + 0.5) * c, py = tb.y + (oy + 0.5) * c;
      ctx.fillStyle = 'rgba(15,27,37,.4)'; dot(px + 1, py + 2, c * 0.3);
      ctx.fillStyle = PAPER; dot(px, py, c * 0.3);
      ctx.fillStyle = '#fff'; dot(px - c * 0.09, py - c * 0.1, c * 0.09);
    });
  }
  /** 그림자: 주인의 어두운 짝. 눈만 빛나고, 테두리 색으로 누구의 그림자인지 알 수 있다. */
  function drawShadow(sh, of, f) {
    const cx = sh.x + sh.w / 2, by = sh.y + sh.h;
    ctx.save(); ctx.translate(cx, by);
    ctx.fillStyle = '#0b141c'; ctx.strokeStyle = COL[of]; ctx.lineWidth = 1.6;
    if (of === 'h') { rr(-15, -24, 30, 24, 9); ctx.fill(); ctx.stroke(); }
    else {
      ctx.beginPath(); ctx.moveTo(0, -31);
      ctx.bezierCurveTo(8, -22, 10.5, -16, 10.5, -10.5); ctx.arc(0, -10.5, 10.5, 0, Math.PI);
      ctx.bezierCurveTo(-10.5, -16, -8, -22, 0, -31); ctx.fill(); ctx.stroke();
    }
    const blink = (f + (of === 'h' ? 0 : 60)) % 150 < 5 ? 0.3 : 1;
    ctx.fillStyle = GLOW;
    ctx.beginPath(); ctx.ellipse(sh.f * 3 - 4.5, -13, 2.2, 2.6 * blink, 0, 0, 7); ctx.ellipse(sh.f * 3 + 4.5, -13, 2.2, 2.6 * blink, 0, 0, 7); ctx.fill();
    ctx.restore();
  }

  // ── 문지기와 말풍선 ──
  /** 말풍선에 넣을 줄들. 줄 = { t: 글자 } 또는 { w, h, draw(x, y) }(그림 줄, x = 가운데). 보는 사람(me)에 따라 다르다. */
  function guardLines(lv, st, b, me) {
    const out = [], text = (t) => out.push({ t });
    if (st.links[b.gate]) {
      text({
        kkubeok: '쿨쿨… 살금살금 지나가요', meari: '짹! 잘 불렀어요', bueong: '정답! 지나가렴', mukjik: '좋아. 지나가',
        giuttung: '데굴데굴, 잘했어', geurim: '스르륵… 지나가렴', night: '좋은 밤이야. 잘 가렴',
      }[b.kind] || '지나가도 돼요');
      return out;
    }
    if (b.kind === 'kkubeok') {
      const n = b.eyes.length;
      out.push({ w: n * 22, h: 22, draw(x, y) {
        b.eyes.forEach((k, i) => {
          const ex = x - (n - 1) * 11 + i * 22, ey = y + 11, color = LINK_COL[k % LINK_COL.length];
          ctx.fillStyle = INK; dot(ex, ey, 8.5);
          if (st.links[k]) { ctx.fillStyle = color; dot(ex, ey, 7); ctx.fillStyle = INK; dot(ex, ey, 2.6); }
          else { ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(ex - 5, ey - 1); ctx.quadraticCurveTo(ex, ey + 4, ex + 5, ey - 1); ctx.stroke(); }
        });
      } });
      text('눈을 모두 감겨 주세요');
    } else if (b.kind === 'meari') {
      const sing = singInfo(b, me);
      let listen = null, play = null;
      for (const li of b.tunes) {
        const lk = lv.links[li], len = lk.len, n = lk.seq.length;
        if (st.seq[li] >= len) continue;
        if (me && lk.owner === me) {                                // 내가 칠 노래: 가락은 안 보이고 맞춘 만큼만 켜진다
          play = lk.owner;
          out.push({ w: len * 16 + 26, h: 18, draw(x, y) {
            const x0 = x - (len * 16 + 26) / 2;
            ctx.fillStyle = COL[lk.owner]; rr(x0, y + 2, 14, 14, 4); ctx.fill();
            for (let k = 0; k < len; k++) { ctx.fillStyle = k < st.seq[li] ? '#3f9c7d' : 'rgba(15,27,37,.22)'; dot(x0 + 30 + k * 16, y + 9, 5); }
          } });
        } else {                                                    // 내가 듣는 노래: 높낮이가 보인다
          listen = lk.owner;
          const step = n > 1 ? 26 / (n - 1) : 0;
          out.push({ w: len * 22 + 26, h: 44, draw(x, y) {
            const x0 = x - (len * 22 + 26) / 2;
            ctx.fillStyle = COL[lk.owner]; rr(x0, y + 15, 14, 14, 4); ctx.fill();
            ctx.strokeStyle = 'rgba(15,27,37,.16)'; ctx.lineWidth = 1;
            for (let r = 0; r < n; r++) { ctx.beginPath(); ctx.moveTo(x0 + 20, y + 35 - r * step); ctx.lineTo(x0 + 26 + len * 22, y + 35 - r * step); ctx.stroke(); }
            st.tunes[li].forEach((blk, k) => {
              const nx = x0 + 34 + k * 22, ny = y + 35 - st.pitch[li][blk] * step, now = sing && sing.li === li && sing.k === k;
              if (now) { ctx.fillStyle = GLOW; dot(nx, ny, 9); }
              ctx.fillStyle = INK; dot(nx, ny, now ? 6 : 4.6);
            });
          } });
        }
      }
      if (listen) text(`${NAME[listen]}에게 높낮이를 알려 주세요`);
      else if (play) text(`노래는 ${NAME[other(play)]}에게만 들려요`);
    } else if (b.kind === 'giuttung') {
      const tb = lv.tubes[lv.links[b.gate].tube];
      text('구슬을 구멍에 넣어 봐');
      if (tb && tb.hide) out.push({ t: me === tb.owner ? `판 속은 ${NAME[other(tb.owner)]}에게만 보여요` : `${NAME[tb.owner]}에게 방향을 불러 주세요`, dim: true });
    } else if (b.kind === 'geurim') {
      text('그림자를 같은 색 발판에 세워 줘');
      out.push({ t: '내 그림자는 짝꿍에게만 보여요', dim: true });
    } else if (b.kind === 'night') {
      const n = b.stars.length;
      out.push({ w: n * 22, h: 20, draw(x, y) {
        b.stars.forEach((k, i) => { const px = x - (n - 1) * 11 + i * 22; ctx.fillStyle = INK; dot(px, y + 10, 8); ctx.fillStyle = st.links[k] ? GLOW : '#31475a'; dot(px, y + 10, 5.5); });
      } });
      text('문지기 넷을 모두 달래 주렴');
    } else if (b.kind === 'bueong' && lv.links[b.gate].scatter) {
      text(`단서 쪽지 ${lv.links[b.gate].scatter}장을 숨겨 뒀단다`);
      out.push({ t: '빛을 비춰 모으고, 종을 치렴', dim: true });
    } else if (b.kind === 'bueong') {
      const cl = st.clues[b.gate], mine = !cl ? [] : me ? cl[me] : cl.h.concat(cl.l);
      for (const c of mine) text(Core.clueText(c));
      const how = lv.links[b.gate].pick ? '진짜 열쇠를 문에 대 보렴' : '블록을 맞추고 종을 쳐요';
      out.push({ t: me ? `나머지 단서는 ${NAME[other(me)]}에게 있어요` : how, dim: true });
    } else if (b.kind === 'mukjik') {
      const sc = lv.links[b.gate].scale, k = st.mono[b.gate], teller = k % 2 === 0 ? 'h' : 'l';
      out.push({ w: sc.n * 18, h: 16, draw(x, y) {                  // 몇 번째인지
        for (let i = 0; i < sc.n; i++) { ctx.fillStyle = i < k ? '#3f9c7d' : 'rgba(15,27,37,.22)'; dot(x - (sc.n - 1) * 9 + i * 18, y + 8, 5.5); }
      } });
      if (!me || me === teller) text(`저울에 딱 ${st.wants[b.gate][k]}만큼!`);
      else text(`얼마인지는 ${NAME[teller]}에게만 말했어`);
      const hold = st.hold[b.gate] / Core.HOLD;
      out.push({ t: '맞는 무게로 잠깐 서 있어요', dim: true });
      if (hold > 0) out.push({ w: 90, h: 8, draw(x, y) { ctx.fillStyle = 'rgba(15,27,37,.18)'; rr(x - 45, y + 1, 90, 6, 3); ctx.fill(); ctx.fillStyle = '#3f9c7d'; rr(x - 45, y + 1, 90 * Math.min(1, hold), 6, 3); ctx.fill(); } });
    }
    return out;
  }
  function drawGuardSprites(lv, st, me, fc) {
    lv.bosses.forEach((b, i) => {
      const calm = G.calmOf === st ? G.calm[i] || 0 : 0, sing = singInfo(b, me);
      Guard.draw(ctx, {
        kind: b.kind, mini: b.mini, x: b.x, y: b.y, frame: st.frame + i * 37, calm,
        stars: b.stars.map((k) => st.links[k]),
        sing: !!sing && sing.k >= 0 && nearGuard(b, fc),
        eyes: b.eyes.map((k) => ({ color: LINK_COL[k % LINK_COL.length], open: st.links[k] })),
      });
    });
  }
  function drawGuardBubbles(lv, st, me, fc, cam, v) {
    G.bubbles = [];                                                // 이번 프레임에 그린 말풍선 자리(쪽지가 피해 간다)
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `13px ${BODY_FONT}`;
    lv.bosses.forEach((b, i) => {                                  // 말풍선: 가까이 가면 보이고, 화면 밖으로 나가지 않게 붙잡아 둔다
      const d = Math.abs(fc.x + fc.w / 2 - b.x), a = Math.max(0, Math.min(1, 1 - (d - 11 * T) / (3 * T)));
      if (a <= 0) return;
      const rowsOf = guardLines(lv, st, b, me), calm = G.calm[i] || 0;
      const w = Math.max(...rowsOf.map((r) => (r.t ? ctx.measureText(r.t).width : r.w))) + 24;
      const h = rowsOf.reduce((sum, r) => sum + (r.t ? 18 : r.h + 4), 0) + 14;
      const flies = b.kind === 'meari' || b.kind === 'bueong';
      const bx = Math.max(cam.x + w / 2 + 6, Math.min(cam.x + v.w - w / 2 - 6, b.x));
      // 낮은 블록(문지기 발에서 3칸 위)과 그 위 표시를 가리지 않도록 그보다 위에, 화면 위쪽 글자판 아래에 둔다
      const head = b.y - Guard.top(b) - (flies ? calm * 80 * (b.mini ? 0.64 : 1) : 0);
      let by = Math.min(head - 14, b.y - 132) - h;
      for (const tb of lv.tubes) {                                  // 미로판을 가리지 않게 그 위로 올린다
        if (bx - w / 2 < tb.x + tb.w * tb.cell + 6 && bx + w / 2 > tb.x - 6 && by < tb.y + tb.h * tb.cell + 6 && by + h > tb.y - 6) by = tb.y - h - 12;
      }
      by = Math.max(cam.y + 50 * v.dpr / v.s, by);
      G.bubbles.push({ x: bx - w / 2, y: by, w, h });
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(15,27,37,.35)'; rr(bx - w / 2 + 2, by + 3, w, h, 10); ctx.fill();
      ctx.fillStyle = PAPER; rr(bx - w / 2, by, w, h, 10); ctx.fill();
      if (Math.abs(bx - b.x) < w / 2 - 14 && head - 6 > by + h) { ctx.beginPath(); ctx.moveTo(b.x - 7, by + h - 1); ctx.lineTo(b.x + 7, by + h - 1); ctx.lineTo(b.x, Math.min(head - 4, by + h + 14)); ctx.closePath(); ctx.fill(); }
      let y = by + 7;
      for (const r of rowsOf) {
        if (r.t) { ctx.fillStyle = r.dim ? 'rgba(15,27,37,.6)' : INK; ctx.fillText(r.t, bx, y + 10); y += 18; }
        else { r.draw(bx, y); y += r.h + 4; ctx.font = `13px ${BODY_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; }
      }
      ctx.globalAlpha = 1;
    });
  }

  function drawWorld() {
    const st = G.st, lv = LEVELS[st.lv], v = G.view, cam = G.cam, f = st.frame;
    const x0 = Math.max(0, Math.floor(cam.x / T)), x1 = Math.min(lv.w - 1, Math.floor((cam.x + v.w) / T));
    const y0 = Math.max(0, Math.floor(cam.y / T)), y1 = Math.min(lv.h - 1, Math.floor((cam.y + v.h) / T));
    const H = lv.h * T, me = eyes(), eye = me === 'h' ? 1 : me === 'l' ? 2 : 0, P = lv.plates.length, pips = switchPips(lv);
    // 내 눈에 '땅으로 보이는' 칸인가(윗면 풀 띠를 그릴지 정할 때 쓴다)
    const looks = (x, y) => {
      if (x < 0 || x >= lv.w) return true;
      if (y < 0 || y >= lv.h) return false;
      const i = y * lv.w + x;
      return (lv.solid[i] === 1 && !lv.sees[i]) || (lv.fake[i] !== 0 && lv.fake[i] === eye);
    };

    // 출구: 둘이 함께 서야 켜지는 등불 문
    const ex = lv.exit, inX = (c) => { const m = c.x + c.w / 2; return m >= ex.x && m <= ex.x + ex.w && c.y + c.h > ex.y; };
    const hin = inX(st.chars.h), lin = inX(st.chars.l), lit = (hin ? 0.5 : 0) + (lin ? 0.5 : 0);
    const eg = ctx.createRadialGradient(ex.x + ex.w / 2, ex.y + ex.h * 0.55, 4, ex.x + ex.w / 2, ex.y + ex.h * 0.55, 80);
    eg.addColorStop(0, `rgba(255,231,163,${0.3 + lit * 0.5})`); eg.addColorStop(1, 'rgba(255,231,163,0)');
    ctx.fillStyle = eg; ctx.fillRect(ex.x - 60, ex.y - 50, ex.w + 120, ex.h + 70);
    ctx.fillStyle = `rgba(255,231,163,${0.42 + lit * 0.58})`;
    ctx.beginPath(); ctx.moveTo(ex.x + 6, ex.y + ex.h); ctx.lineTo(ex.x + 6, ex.y + 26);
    ctx.arc(ex.x + ex.w / 2, ex.y + 26, ex.w / 2 - 6, Math.PI, 0); ctx.lineTo(ex.x + ex.w - 6, ex.y + ex.h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = hin ? COL.h : 'rgba(244,236,217,.28)'; dot(ex.x + ex.w / 2 - 9, ex.y - 10, 5);
    ctx.fillStyle = lin ? COL.l : 'rgba(244,236,217,.28)'; dot(ex.x + ex.w / 2 + 9, ex.y - 10, 5);

    // 승강기 길
    lv.lifts.forEach((lf, i) => {
      ctx.strokeStyle = LINK_COL[(lv.links.length + i) % LINK_COL.length]; ctx.globalAlpha = 0.35; ctx.lineWidth = 2; ctx.setLineDash([4, 7]);
      ctx.beginPath(); ctx.moveTo(lf.x + 8, lf.y1); ctx.lineTo(lf.x + 8, lf.y0); ctx.moveTo(lf.x + lf.w - 8, lf.y1); ctx.lineTo(lf.x + lf.w - 8, lf.y0); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    });
    // 땅, 스위치 블록, 한쪽에만 보이는 땅
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * lv.w + x;
        if (lv.peg[i]) Props.peg(ctx, x * T, y * T);
        if (lv.fake[i]) { if (lv.fake[i] === eye) drawGround(lv, x, y, y > 0 && !looks(x, y - 1)); continue; }
        if (!lv.solid[i]) continue;
        if (lv.swAt[i] >= 0) {
          const si = lv.swAt[i], sw = lv.switches[si];
          drawBlock(sw, si, st, pips[si], lv.pips !== 'partner' || eye === 0 || (sw.owner === 'h' ? 1 : 2) !== eye);
          continue;
        }
        if (lv.sees[i]) {
          if (lv.sees[i] === eye) drawSecret(x, y, true, f);
          else if (eye === 0 || G.seen.has(i)) drawSecret(x, y, false, f);
          continue;
        }
        drawGround(lv, x, y, y > 0 && !looks(x, y - 1));
      }
    }
    ctx.fillStyle = '#13222d';
    for (let x = x0; x <= x1; x++) if (lv.solid[(lv.h - 1) * lv.w + x]) ctx.fillRect(x * T, H - 0.5, T + 0.5, 900);

    // 문·다리
    lv.links.forEach((lk, i) => {
      const color = LINK_COL[i % LINK_COL.length], open = st.linkV[i];
      if (lk.kind === 'lamp' || lv.bosses.some((b) => b.gate === i)) return;   // 등불은 문지기가, 문지기의 문은 문지기 그림이 대신한다
      if (lk.kind === 'gate') {
        const tx = lk.tiles[0].x, ty0 = Math.min(...lk.tiles.map((t) => t.y)), span = lk.tiles.length * T;
        const hgt = Math.max(5, span * (1 - open));
        ctx.fillStyle = 'rgba(15,27,37,.35)'; ctx.fillRect(tx * T + 8, ty0 * T, 20, hgt);
        ctx.fillStyle = color; ctx.fillRect(tx * T + 6, ty0 * T, 20, hgt);
        ctx.fillStyle = 'rgba(15,27,37,.22)';
        for (let yy = ty0 * T + 10; yy < ty0 * T + hgt - 4; yy += 14) ctx.fillRect(tx * T + 6, yy, 20, 3);
        if ((lk.key || lk.pick) && open < 0.5) Props.keyhole(ctx, tx * T + 16, ty0 * T + hgt / 2);
        if (lk.code && open < 0.5) {                            // 조합 자물쇠 표시
          const ly = ty0 * T + hgt / 2;
          ctx.fillStyle = INK; rr(tx * T + 9, ly - 7, 14, 13, 3); ctx.fill();
          ctx.strokeStyle = INK; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(tx * T + 16, ly - 7, 4.5, Math.PI, 0); ctx.stroke();
          ctx.fillStyle = color; dot(tx * T + 16, ly - 1, 2);
        }
      } else {
        for (const t of lk.tiles) {
          ctx.strokeStyle = color; ctx.globalAlpha = 0.4; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
          ctx.strokeRect(t.x * T + 2, t.y * T + 1, T - 4, 9); ctx.setLineDash([]);
          if (open > 0.02) { ctx.globalAlpha = open; ctx.fillStyle = color; ctx.fillRect(t.x * T + 1, t.y * T, T - 2, 10); ctx.fillStyle = 'rgba(15,27,37,.25)'; ctx.fillRect(t.x * T + 1, t.y * T + 7, T - 2, 3); }
          ctx.globalAlpha = 1;
        }
      }
    });

    // 발판: 색 = 무엇을 움직이는지, 겨자색 테두리 = 뭉치만, 위의 둥근 표시에 가로줄 = 밟는 동안 그 색을 끈다
    const fxs = plateEffects(lv);
    lv.plates.forEach((p, i) => {
      if (p.scale) { drawPan(p, st.weight[i]); return; }
      if (p.who === 'light') { Props.flower(ctx, p.x + p.w / 2, p.y + p.h, st.plates[i], f); return; }
      if (p.who === 'sh' || p.who === 'sl') {                      // 그림자 발판: 테두리 색 = 누구의 그림자가 서야 하나
        const hgt2 = st.plates[i] ? 2 : 6;
        ctx.fillStyle = COL[p.who[1]]; ctx.fillRect(p.x - 3, p.y + p.h - hgt2 - 2, p.w + 6, hgt2 + 2);
        ctx.fillStyle = st.plates[i] ? GLOW : '#0b141c'; ctx.fillRect(p.x, p.y + p.h - hgt2, p.w, hgt2);
        return;
      }
      const down = st.plates[i], hgt = down ? 2 : 6, fx = fxs[i];
      const main = fx.find((e) => !e.off) || fx[0];
      if (p.need > 1) {                                           // 무게 발판: 필요한 무게만큼 점, 올라선 만큼 켜진다
        for (let k = 0; k < p.need; k++) {
          const px = p.x + p.w / 2 - (p.need - 1) * 7 + k * 14, py = p.y - 12;
          ctx.fillStyle = INK; dot(px, py, 6);
          ctx.fillStyle = k < st.weight[i] ? GLOW : '#31475a'; dot(px, py, 4);
        }
      }
      if (p.who === 'h') { ctx.fillStyle = COL.h; ctx.fillRect(p.x - 3, p.y + p.h - hgt - 2, p.w + 6, hgt + 2); }
      ctx.fillStyle = main.color; ctx.fillRect(p.x, p.y + p.h - hgt, p.w, hgt);
      const cxp = p.x + p.w / 2;
      if (fx.length > 1 || fx[0].off) {
        const by = p.y - 42, n = fx.length + (p.who === 'h' ? 1 : 0), bx0 = cxp - (n - 1) * 8;
        ctx.strokeStyle = 'rgba(244,236,217,.45)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cxp, p.y + p.h - hgt); ctx.lineTo(cxp, by + 7); ctx.stroke();
        let k = 0;
        if (p.who === 'h') {
          ctx.fillStyle = COL.h; rr(bx0 - 8, by - 6, 16, 12, 5); ctx.fill();
          ctx.fillStyle = INK; ctx.fillRect(bx0 - 4, by - 1, 2, 2); ctx.fillRect(bx0 + 2, by - 1, 2, 2);
          k = 1;
        }
        for (const e of fx) {
          const bx = bx0 + k++ * 16;
          ctx.fillStyle = INK; dot(bx, by, 7);
          ctx.fillStyle = e.color; dot(bx, by, 5.5);
          if (e.off) { ctx.fillStyle = INK; ctx.fillRect(bx - 4, by - 1.4, 8, 2.8); }
        }
      } else if (p.who === 'h' && !down) {
        const ty = p.y - 24 + Math.sin(f * 0.08) * 2;
        ctx.fillStyle = COL.h; rr(cxp - 8, ty, 16, 12, 5); ctx.fill();
        ctx.fillStyle = INK; ctx.fillRect(cxp - 4, ty + 5, 2, 2); ctx.fillRect(cxp + 2, ty + 5, 2, 2);
      }
    });

    // 승강기 판
    lv.lifts.forEach((lf, i) => {
      const y = st.lifts[i].y, color = LINK_COL[(lv.links.length + i) % LINK_COL.length];
      ctx.fillStyle = 'rgba(15,27,37,.4)'; ctx.fillRect(lf.x + 2, y + 3, lf.w - 4, 8);
      ctx.fillStyle = color; rr(lf.x + 1, y, lf.w - 2, 8, 3); ctx.fill();
    });

    for (let i = 0; i < lv.tubes.length; i++) drawTube(lv, st, i, me);
    const fc = st.chars[focusRole()];
    drawGuardSprites(lv, st, me, fc);
    lv.shadows.forEach((d, i) => { if (!(d.hide && me === d.of)) drawShadow(st.shadows[i], d.of, f + i * 31); });

    // 상자와 놓여 있는 아이템
    for (const cr of st.crates) if (cr.ty < lv.h) Props.crate(ctx, cr.rx, cr.ry);
    const itemLook = (i) => ({ n: lv.items[i].n, only: lv.items[i].only, frame: f, font: BODY_FONT });
    st.items.forEach((it, i) => { if (!it.holder && !it.used) Props.item(ctx, lv.items[i].kind, it.x, it.y, itemLook(i)); });

    drawSigns(lv, st, me, fc, cam, v, true);                       // 빛이 닿아야 보이는 쪽지(어둠 밑에 그린다)

    // 캐릭터: 상대(또는 쉬는 쪽)를 먼저, 내가 조작하는 쪽을 위에. 든 것은 머리 위에
    const mine = focusRole();
    for (const r of [other(mine), mine]) {
      drawChar(r, r === mine && !!G.role);
      const hi = Core.heldIndex(st, r), c = st.chars[r];
      if (hi >= 0) Props.item(ctx, lv.items[hi].kind, c.x + c.w / 2, c.y - (r === 'l' ? 5 : 1), { ...itemLook(hi), held: true });
    }

    // 효과(조각들. 글자는 어둠 위에 따로 그린다)
    for (const p of G.fx) {
      if (p.text || p.glyph) continue;
      ctx.globalAlpha = Math.min(1, p.life / (p.max * 0.5));
      ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  /** 안내 쪽지. lit = true면 '빛이 닿아야 보이는 쪽지'만(제자리에, 어둠 밑), false면 나머지(화면 안에 붙잡아 두고, 어둠 위). */
  function drawSigns(lv, st, me, fc, cam, v, lit) {
    const P = lv.plates.length;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `13px ${BODY_FONT}`;
    for (const s of lv.signs) {
      if (s.lit !== lit) continue;
      if (s.for && me && s.for !== me) continue;
      const d = Math.abs(fc.x + fc.w / 2 - s.x), a = lit ? 1 : Math.max(0, Math.min(1, 1 - (d - 6 * T) / (3 * T)));
      if (a <= 0) continue;
      const scattered = s.clue >= 0 && st.clues[s.clue] ? st.clues[s.clue].h.concat(st.clues[s.clue].l)[s.k] : null;   // 흩어진 단서 쪽지
      const lines = wrap(scattered ? Core.clueText(scattered) : s.text);
      const lamps = s.code >= 0 ? (s.show || st.codes[s.code].map((_, k) => k)) : null;
      const lampH = lamps ? 26 : 0, lampW = lamps ? lamps.length * 24 + 8 : 0;
      const w = Math.max(lampW, ...lines.map((t) => ctx.measureText(t).width)) + 22, h = lines.length * 18 + 12 + lampH;
      const sx = lit ? s.x : Math.max(cam.x + w / 2 + 6, Math.min(cam.x + v.w - w / 2 - 6, s.x));
      let sy = s.y;                                                 // 문지기 말풍선과 겹치면 그 위로 비켜 준다
      if (!lit) {
        for (const tb of lv.tubes) {                                // 미로판을 가리지 않게 그 위로
          if (sx - w / 2 < tb.x + tb.w * tb.cell + 6 && sx + w / 2 > tb.x - 6 && sy < tb.y + tb.h * tb.cell + 6 && sy + h > tb.y - 6) sy = tb.y - h - 12;
        }
        for (const bb of G.bubbles) {
          if (sx - w / 2 < bb.x + bb.w && sx + w / 2 > bb.x && sy < bb.y + bb.h && sy + h > bb.y) sy = bb.y - h - 6;
        }
      }
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(15,27,37,.35)'; rr(sx - w / 2 + 2, sy + 3, w, h, 9); ctx.fill();
      ctx.fillStyle = PAPER; rr(sx - w / 2, sy, w, h, 9); ctx.fill();
      if (lamps) {
        lamps.forEach((k, n) => {
          const lx = sx - (lamps.length - 1) * 12 + n * 24, ly = sy + 17;
          const owner = lv.switches[lv.links[s.code].code[k] - P].owner;
          ctx.fillStyle = COL[owner]; rr(lx - 10, ly - 10, 20, 20, 6); ctx.fill();
          ctx.fillStyle = INK; rr(lx - 7, ly - 7, 14, 14, 4); ctx.fill();
          ctx.fillStyle = st.codes[s.code][k] ? GLOW : '#31475a'; dot(lx, ly, 4.5);
        });
      }
      ctx.fillStyle = INK; lines.forEach((t, k) => ctx.fillText(t, sx, sy + lampH + 15 + k * 18));
      ctx.globalAlpha = 1;
    }
  }

  /** 어둠 위에 그리는 것: 문지기 말풍선, 쪽지, 떠오르는 글자. */
  function drawOverlay() {
    const st = G.st, lv = LEVELS[st.lv], me = eyes(), fc = st.chars[focusRole()];
    drawGuardBubbles(lv, st, me, fc, G.cam, G.view);
    drawSigns(lv, st, me, fc, G.cam, G.view, false);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of G.fx) {
      if (!p.text && !p.glyph) continue;
      ctx.globalAlpha = Math.min(1, p.life / (p.max * 0.5));
      if (p.glyph) { ctx.font = `18px ${BODY_FONT}`; ctx.fillStyle = p.color; ctx.fillText(p.glyph, p.x, p.y); }
      else {
        ctx.font = `12px ${BODY_FONT}`; const w = ctx.measureText(p.text).width + 16;
        ctx.fillStyle = INK; rr(p.x - w / 2, p.y - 11, w, 22, 11); ctx.fill();
        ctx.fillStyle = PAPER; ctx.fillText(p.text, p.x, p.y);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** 어두운 스테이지: 빛이 닿는 곳만 남기고 화면을 덮는다. 빛 = 등불(넓게), 캐릭터·출구·문지기·켜진 것(좁게). */
  function drawDark(W, H) {
    const st = G.st, lv = LEVELS[st.lv];
    if (!lv.dark) return;
    const v = G.view, q = 0.5, w = Math.ceil(W * q), h = Math.ceil(H * q), k = v.s * q;
    const dc = G.darkCv || (G.darkCv = document.createElement('canvas'));
    if (dc.width !== w || dc.height !== h) { dc.width = w; dc.height = h; }
    const d = dc.getContext('2d');
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, w, h);
    d.fillStyle = 'rgba(6,11,17,.94)'; d.fillRect(0, 0, w, h);
    d.globalCompositeOperation = 'destination-out';
    const light = (x, y, r) => {
      const sx = (x - G.cam.x) * k, sy = (y - G.cam.y) * k, sr = r * k;
      if (sx < -sr || sy < -sr || sx > w + sr || sy > h + sr) return;
      const g = d.createRadialGradient(sx, sy, sr * 0.3, sx, sy, sr);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g; d.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    };
    for (const r of ROLES) { const c = st.chars[r]; light(c.x + c.w / 2, c.y + c.h / 2, 1.8 * T); }
    st.items.forEach((it, i) => {
      if (it.used) return;
      const p = Core.itemPos(st, i);
      if (lv.items[i].kind === 'lantern') light(p.x, p.y - 12, (4.6 + Math.sin(st.frame * 0.13) * 0.08) * T);
      else if (!it.holder) light(p.x, p.y - 10, 0.8 * T);
    });
    light(lv.exit.x + lv.exit.w / 2, lv.exit.y + lv.exit.h * 0.55, 2.4 * T);
    lv.switches.forEach((sw, i) => { if (st.sw[i] || (G.flash.get(i) || 0) > st.frame) light(sw.tx * T + T / 2, sw.ty * T + T / 2, T); });
    lv.plates.forEach((p, i) => {
      if (p.who === 'light' && st.plates[i]) light(p.x + p.w / 2, p.y - 16, 1.5 * T);
      if (p.scale) light(p.x + p.w / 2, p.y + 14, 1.4 * T);
    });
    lv.bosses.forEach((b, i) => {                                   // 날아오른 문지기는 빛도 따라 올라간다
      const up = (b.kind === 'meari' || b.kind === 'bueong') ? (G.calm[i] || 0) * 80 * (b.mini ? 0.64 : 1) : 0;
      light(b.x, b.y - 36 - up, (b.mini ? 1.2 : 1.7) * T);
    });
    for (const tb of lv.tubes) light(tb.x + tb.w * tb.cell / 2, tb.y + tb.h * tb.cell / 2, tb.w * tb.cell * 0.75);
    for (const sh of st.shadows) light(sh.x + sh.w / 2, sh.y + sh.h / 2, 1.2 * T);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(dc, 0, 0, W, H);
  }

  function wrap(text) {
    if (text.length <= 13) return [text];
    let cut = -1; const half = text.length / 2;
    for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (cut < 0 || Math.abs(i - half) < Math.abs(cut - half))) cut = i;
    return cut < 0 ? [text] : [text.slice(0, cut), text.slice(cut + 1)];
  }

  function drawChar(role, marker) {
    const c = G.st.chars[role], f = G.st.frame;
    const cx = c.x + c.w / 2, by = c.y + c.h;
    const air = !c.g, k = air ? Math.max(-0.1, Math.min(0.12, -(c.vy || 0) / 4200)) : 0;
    const walk = c.g && Math.abs(c.vx) > 12 ? Math.sin(f * 0.42) * 1.6 : 0;
    ctx.save();
    ctx.translate(cx, by);
    if (c.g) { ctx.fillStyle = 'rgba(15,27,37,.3)'; ctx.beginPath(); ctx.ellipse(0, 1, c.w * 0.55, 3, 0, 0, 7); ctx.fill(); }
    ctx.scale(1 - k, 1 + k);
    ctx.translate(0, -Math.abs(walk) * 0.6);
    if (role === 'h') {
      const w = 30, h = 24;
      ctx.fillStyle = COL.h; rr(-w / 2, -h, w, h, 9); ctx.fill();
      ctx.save(); rr(-w / 2, -h, w, h, 9); ctx.clip(); ctx.fillStyle = COL2.h; ctx.fillRect(-w / 2, -7, w, 7); ctx.restore();
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(c.f * 3 - 5, -13, 2.3, 0, 7); ctx.arc(c.f * 3 + 5, -13, 2.3, 0, 7); ctx.fill();
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(c.f * 3 - 2.5, -8.5); ctx.quadraticCurveTo(c.f * 3, -6.8, c.f * 3 + 2.5, -8.5); ctx.stroke();
    } else {
      const h = 28;
      if (c.gl) {
        const flap = Math.sin(f * 0.5) * 2;
        ctx.fillStyle = COL2.l;
        ctx.beginPath(); ctx.moveTo(-6, -17); ctx.lineTo(-21, -22 + flap); ctx.lineTo(-7, -9); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(6, -17); ctx.lineTo(21, -22 + flap); ctx.lineTo(7, -9); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = COL2.l;
        ctx.beginPath(); ctx.moveTo(-c.f * 5, -15); ctx.lineTo(-c.f * 15, -11 + walk); ctx.lineTo(-c.f * 6, -8); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = COL.l;
      ctx.beginPath(); ctx.moveTo(0, -h - 3);
      ctx.bezierCurveTo(8, -h + 6, 10.5, -16, 10.5, -10.5); ctx.arc(0, -10.5, 10.5, 0, Math.PI);
      ctx.bezierCurveTo(-10.5, -16, -8, -h + 6, 0, -h - 3); ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(c.f * 2.5 - 4, -12.5, 2, 0, 7); ctx.arc(c.f * 2.5 + 4, -12.5, 2, 0, 7); ctx.fill();
    }
    ctx.restore();
    if (marker) {
      const y = c.y - 12 + Math.sin(f * 0.1) * 2 - (role === 'l' ? 4 : 0) - (Core.heldIndex(G.st, role) >= 0 ? 22 : 0);
      ctx.fillStyle = PAPER; ctx.beginPath(); ctx.moveTo(cx - 6, y - 7); ctx.lineTo(cx + 6, y - 7); ctx.lineTo(cx, y); ctx.closePath(); ctx.fill();
    }
  }

  /** 화면 밖에 있는 짝꿍 쪽을 가리키는 화살표. */
  function drawPointer(W, H) {
    if (!G.role) return;
    const who = other(focusRole()), o = G.st.chars[who], v = G.view;
    const x = (o.x + o.w / 2 - G.cam.x) * v.s, y = (o.y + o.h / 2 - G.cam.y) * v.s;
    if (x >= 0 && x <= W && y >= 0 && y <= H) return;
    const u = 20 * v.dpr;
    const px = Math.max(u, Math.min(W - u, x)), py = Math.max(u * 3.2, Math.min(H - u - v.inset * v.s, y));
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(y - py, x - px));
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(0, 0, u * 0.8, 0, 7); ctx.fill();
    ctx.fillStyle = COL[who];
    ctx.beginPath(); ctx.moveTo(u * 0.5, 0); ctx.lineTo(-u * 0.32, -u * 0.42); ctx.lineTo(-u * 0.32, u * 0.42); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function render() {
    const W = cv.width, H = cv.height, v = G.view;
    const g = camGoal();
    G.cam.x += (g.x - G.cam.x) * 0.14; G.cam.y += (g.y - G.cam.y) * 0.12;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawSky(W, H);
    ctx.setTransform(v.s, 0, 0, v.s, -Math.round(G.cam.x * v.s), -Math.round(G.cam.y * v.s));
    drawWorld();
    drawDark(W, H);
    ctx.setTransform(v.s, 0, 0, v.s, -Math.round(G.cam.x * v.s), -Math.round(G.cam.y * v.s));
    drawOverlay();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawPointer(W, H);
  }

  // ── 입력 ──
  function bindPad() {
    const dpad = $('dpad'), bl = $('bl'), br = $('br'), bj = $('bj');
    let dpId = null;
    const setDir = (e) => {
      const r = dpad.getBoundingClientRect(), left = e.clientX < r.left + r.width / 2;
      G.input.l = left; G.input.r = !left;
      bl.classList.toggle('on', left); br.classList.toggle('on', !left);
    };
    const clearDir = () => { dpId = null; G.input.l = G.input.r = false; bl.classList.remove('on'); br.classList.remove('on'); };
    dpad.addEventListener('pointerdown', (e) => {
      e.preventDefault(); dpId = e.pointerId;
      try { dpad.setPointerCapture(e.pointerId); } catch (err) { /* 일부 브라우저 */ }
      setDir(e);
    });
    dpad.addEventListener('pointermove', (e) => { if (e.pointerId === dpId) setDir(e); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) dpad.addEventListener(t, (e) => { if (e.pointerId === dpId) clearDir(); });

    let jId = null;
    const jOff = () => { jId = null; G.release.j = true; bj.classList.remove('on'); };
    bj.addEventListener('pointerdown', (e) => {
      e.preventDefault(); jId = e.pointerId; G.input.j = true; G.release.j = false; bj.classList.add('on');
      try { bj.setPointerCapture(e.pointerId); } catch (err) { /* 일부 브라우저 */ }
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) bj.addEventListener(t, (e) => { if (e.pointerId === jId) jOff(); });

    const bd = $('bd');
    let dId = null;
    const dOff = () => { dId = null; G.release.d = true; };       // 아주 짧게 눌러도 한 프레임은 눌린 것으로 친다
    bd.addEventListener('pointerdown', (e) => { e.preventDefault(); dId = e.pointerId; G.input.d = true; G.release.d = false; });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) bd.addEventListener(t, (e) => { if (e.pointerId === dId) dOff(); });
    $('bs').addEventListener('click', swap);
    for (const el of [dpad, bj, cv]) el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => { clearDir(); jOff(); dOff(); });
  }

  function swap() {
    if (!G.role || partnerIsRemote()) return;
    G.active = other(G.active);
    Sound.play('swap');
    refreshUi();
  }
  function bindKeys() {
    const map = { ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r', ' ': 'j', ArrowUp: 'j', w: 'j', W: 'j', ArrowDown: 'd', s: 'd', S: 'd', e: 'd', E: 'd' };
    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter') && !$('lobby').hidden) return;
      const k = map[e.key];
      if (k) { G.input[k] = true; e.preventDefault(); }
      else if ((e.key === 'Tab' || e.key === 'q' || e.key === 'Q') && $('lobby').hidden && !e.repeat) { swap(); e.preventDefault(); }
    });
    window.addEventListener('keyup', (e) => { const k = map[e.key]; if (k) G.input[k] = false; });
  }
  function bindMenu() {
    const menu = $('menu'), bm = $('bm');
    const close = () => { menu.hidden = true; bm.setAttribute('aria-expanded', 'false'); };
    bm.addEventListener('click', () => { menu.hidden = !menu.hidden; bm.setAttribute('aria-expanded', String(!menu.hidden)); });
    cv.addEventListener('pointerdown', close);
    $('mSpawn').addEventListener('click', () => { if (G.role) Core.toSpawn(G.st, focusRole()); snapCam(); close(); });
    $('mHint').addEventListener('click', () => { showHint(); close(); });
    const mTilt = $('mTilt');                                      // 센서가 있는 기기에서만 보인다. 누른 순간에 켜야 아이폰의 허용 창이 뜬다
    mTilt.hidden = typeof window.DeviceOrientationEvent === 'undefined';
    mTilt.addEventListener('click', () => {
      close();
      if (G.tilt.state() === 'on') { G.tilt.disable(); mTilt.textContent = '기울이기 조작 꺼짐'; mTilt.setAttribute('aria-pressed', 'false'); return; }
      mTilt.textContent = '기울이기 확인 중…';
      G.tilt.enable(window).then((state) => {
        mTilt.textContent = state === 'on' ? '기울이기 조작 켜짐' : '기울이기 조작 꺼짐';
        mTilt.setAttribute('aria-pressed', String(state === 'on'));
        note(state === 'on' ? '기울이기' : '기울이기가 안 돼요',
          state === 'on' ? '구슬 미로판 앞에 서서 폰을 기울이면 판이 그쪽으로 기울어요. 한 번 기울인 뒤에는 폰을 바로 세워 주세요.'
            : '이 화면에서는 폰의 기울기를 읽을 수 없어요(Claude 앱 안에서는 안 돼요). 화살표 블록을 쳐서 기울여 주세요.');
      });
    });
    $('mRetry').addEventListener('click', () => { if (!ended()) setProg(G.st.lv); close(); });
    $('mStages').addEventListener('click', () => { openStages(); close(); });
    $('hintMore').addEventListener('click', showHint);
    $('hintClose').addEventListener('click', () => { $('hint').hidden = true; });
    $('stClose').addEventListener('click', () => { $('stages').hidden = true; });
    $('mRole').addEventListener('click', () => { dropRole(''); refreshUi(); close(); });
    $('mReset').addEventListener('click', () => { setProg(0); close(); });
    const showSound = () => {
      const s = Sound.get();
      for (const [id, on, name] of [['mMusic', s.music, '배경음악'], ['mSfx', s.sfx, '효과음']]) {
        $(id).textContent = `${name} ${on ? '켜짐' : '꺼짐'}`; $(id).setAttribute('aria-pressed', String(on));
      }
    };
    $('mMusic').addEventListener('click', () => { Sound.set({ music: !Sound.get().music }); showSound(); });
    $('mSfx').addEventListener('click', () => { Sound.set({ sfx: !Sound.get().sfx }); Sound.play('swap'); showSound(); });
    showSound();
    // 브라우저는 사용자가 화면을 누른 뒤에만 소리를 허용한다. 어떤 누름이든 그때 소리를 깨운다
    for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(t, () => Sound.unlock(), { passive: true });
    $('again').addEventListener('click', () => setProg(0));
    $('endStages').addEventListener('click', openStages);
    $('pickH').addEventListener('click', () => pickRole('h'));
    $('pickL').addEventListener('click', () => pickRole('l'));
    $('copyLink').addEventListener('click', () => {
      // 휴대폰에서는 공유 창을, 안 되면 주소를 복사한다(누른 순간에만 허용되는 기능이라 여기서 바로 부른다)
      const url = location.href, done = (t) => { $('copyLink').textContent = t; setTimeout(() => { $('copyLink').textContent = '초대 링크 보내기'; }, 2500); };
      if (navigator.share) { navigator.share({ title: '뭉치와 나래', url }).then(() => done('보냈어요'), () => {}); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => done('주소를 복사했어요'), () => done('주소창의 주소를 보내 주세요'));
      else done('주소창의 주소를 보내 주세요');
    });
  }

  /** 힌트 카드 자리에 알림 한 줄을 띄운다(닫기만 있음). */
  function note(title, text) {
    $('hintNo').textContent = title; $('hintText').textContent = text;
    $('hintMore').hidden = true; $('hint').hidden = false;
  }
  /** 힌트를 한 줄씩 보여 준다. 부를 때마다 다음 힌트로 넘어가고, 마지막 힌트에서 멈춘다. */
  function showHint() {
    const hints = LEVELS[G.st.lv].hints, i = Math.min(G.hintNo, hints.length - 1);
    $('hintNo').textContent = hints.length ? `힌트 ${i + 1} / ${hints.length}` : '힌트';
    $('hintText').textContent = hints.length ? hints[i] : '표지판을 천천히 읽어 보세요.';
    $('hintMore').hidden = i >= hints.length - 1;
    $('hint').hidden = false;
    G.hintNo = Math.min(hints.length - 1, i + 1);
    Sound.play('hint');
  }
  /** 스테이지 고르기: 가 본 곳까지만 누를 수 있다. 고르면 짝꿍도 함께 옮겨 간다(진행도 맞추기). */
  function openStages() {
    const grid = $('stGrid');
    grid.textContent = '';
    LEVELS.forEach((lv, i) => {
      const b = document.createElement('button');
      b.textContent = String(i + 1);
      b.setAttribute('aria-label', `${i + 1}스테이지 ${lv.name}`);
      b.disabled = i > G.max;
      if (i === G.st.lv && !ended()) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => { $('stages').hidden = true; setProg(i); });
      grid.appendChild(b);
    });
    $('stages').hidden = false;
  }

  // ── 시작 ──
  function start(kept) {
    load();
    if (kept && typeof kept === 'object') {
      if (kept.v === DATA_VER) G.prog = Core.syncLevel(G.prog, kept.prog);
      if (kept.role === 'h' || kept.role === 'l') { G.role = G.active = kept.role; $('lobby').hidden = true; }
    }
    bindPad(); bindKeys(); bindMenu();
    applyProg();
    resize();
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe($('stage'));
    if (G.role) banner(`${G.st.lv + 1} / ${LEVELS.length}`, LEVELS[G.st.lv].name, 150);
    initNet();
    refreshUi();
    if (document.fonts && document.fonts.load) {
      const txt = LEVELS.map((l) => l.signs.map((s) => s.text).join('')).join('') + '나래가 타고 있어 못 뛰어요 뭉치만 켤 칠 수 있어요'
        + Object.values(CALM_SAY).join('') + '①②③④⑤⑥번은 켠다 끈다 같다 다르다 켜는 블록은 모두 개 것 중 맨 앞 뒤 블록끼리는 이웃하지 않는다 나머지 단서는 에게 있어요'
        + Object.values(Guard.NAME).join('') + '구슬을 구멍에 넣어 봐 판 속은 에게만 보여요 방향을 불러 주세요 그림자를 같은 색 발판에 세워 줘 내 짝꿍 문지기 넷을 모두 달래 주렴 단서 쪽지 장을 숨겨 뒀단다 빛을 비춰 모으고 종을 치렴 데굴 잘했어 스르륵 좋은 밤이야 잘 가렴 ?'
        + '나래가 타고 있어 못 밀어요 진짜 열쇠를 문에 대 보렴 는 가짜 아니면 맨 끝에 있다 있지 않다 바로 옆에 홀수 짝수 보다 앞에 뒤에 줍기 놓기 '
        + '지금 0123456789 저울에 딱 만큼! 얼마인지는 말했어 노래는 들려요 높낮이를 알려 주세요 눈을 모두 감겨 쿨쿨 살금살금 지나가요 짹 잘 불렀어요 정답 지나가렴 좋아 앗 처음부터 다시 땡 문제가 바뀌었어요 ♪';
      document.fonts.load(`13px "Gowun Dodum"`, txt).catch(() => {});
    }
    let last = performance.now(), acc = 0;
    const frame = (now) => {
      acc += Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      let n = 0;
      while (acc >= DT && n < 6) { tick(); acc -= DT; n++; }
      if (n === 6) acc = 0;
      render();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  // 폰 기울이기(선택 조작): 미로판 앞에서 기울인 방향을 다음 프레임의 입력으로 넘긴다
  G.tilt = Tilt.make({ onTilt: (dir) => { G.tiltDir = dir; } });

  // 새 버전이 게시되어 페이지가 다시 열려도 고른 캐릭터와 진행도는 이어 간다
  window.__game = G;   // 자동 검증에서 상태를 읽는 용도
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ v: DATA_VER, role: G.role, prog: G.prog }));
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data ? hot.data : {});
})();
