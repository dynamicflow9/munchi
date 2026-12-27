/**
 * Guard — 문지기 그리기(캔버스). 상태를 받아 그리기만 하고 아무것도 바꾸지 않는다.
 *
 * 문지기는 싸우는 상대가 아니다. 길을 막고 있다가, 퍼즐이 풀리면 잠들거나 날아올라 비켜 준다.
 *   kkubeok 꾸벅이   — 눈이 여러 개인 졸린 덩어리. 눈을 모두 감기면 잠든다
 *   meari   메아리   — 노래하는 새. 노래를 따라 치면 문 위로 날아오른다
 *   bueong  부엉 선생 — 안경 쓴 부엉이. 수수께끼를 맞히면 날아오른다
 *   mukjik  묵직이   — 돌덩이. 저울을 맞추면 납작 엎드린다
 *
 * 쓰는 법:
 *   Guard.draw(ctx, { kind: 'kkubeok', x: 320, y: 352, frame: 120, calm: 0, eyes: [{ color: '#b9a7f5', open: true }] });
 *     x = 가운데, y = 발바닥(땅), calm = 0(막고 있음) ~ 1(비켜 줌), mini = 작은 문지기, sing = 노래하는 중
 *   Guard.top({ kind: 'meari', mini: true })   // → 머리 꼭대기 높이(px). 말풍선을 붙일 자리
 */
const Guard = (() => {
  'use strict';
  const INK = '#0f1b25', PAPER = '#f4ecd9', GLOW = '#ffe7a3';
  const MINI = 0.64, FLY = 80;   // 작은 문지기의 크기 비율, 날아오르는 높이(px)
  const HEIGHT = { kkubeok: 92, meari: 60, bueong: 74, mukjik: 66 };
  const NAME = { kkubeok: '꾸벅이', meari: '메아리', bueong: '부엉 선생', mukjik: '묵직이' };

  const dot = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  const oval = (ctx, x, y, rx, ry, rot) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, 7); ctx.fill(); };
  const shadow = (ctx, rx, a) => { ctx.fillStyle = `rgba(15,27,37,${a})`; oval(ctx, 0, 1, rx, 4); };

  /** 눈 n개를 놓을 자리(가운데 기준). 3개까지 한 줄, 그 뒤로 두 줄. */
  function eyeSpots(n) {
    const rows = n <= 3 ? [n] : [Math.ceil(n / 2), Math.floor(n / 2)], out = [];
    rows.forEach((cnt, r) => {
      for (let k = 0; k < cnt; k++) out.push({ x: (k - (cnt - 1) / 2) * 19, y: (rows.length === 1 ? -38 : -47) + r * 19 });
    });
    return out;
  }

  function kkubeok(ctx, o) {
    const breathe = Math.sin(o.frame * 0.045) * 1.6 * (1 - o.calm);
    shadow(ctx, 40, 0.3);
    ctx.save();
    ctx.scale(1 + o.calm * 0.1, 1 - o.calm * 0.3);                  // 잠들면 납작하게 퍼진다
    const top = -68 - breathe;
    const body = () => {
      ctx.beginPath(); ctx.moveTo(-38, 0);
      ctx.bezierCurveTo(-45, -32, -30, top, 0, top); ctx.bezierCurveTo(30, top, 45, -32, 38, 0); ctx.closePath();
    };
    ctx.fillStyle = '#8f7fd6'; body(); ctx.fill();
    ctx.save(); body(); ctx.clip(); ctx.fillStyle = '#7566c0'; ctx.fillRect(-46, -13, 92, 14); ctx.restore();
    // 눈: 색 = 걸려 있는 등불. 감긴 눈도 색이 남아 어느 눈인지 알 수 있다
    const eyes = o.eyes || [], spots = eyeSpots(eyes.length);
    eyes.forEach((e, k) => {
      const s = spots[k];
      if (e.open) {
        ctx.fillStyle = INK; dot(ctx, s.x, s.y, 8.6);
        ctx.fillStyle = PAPER; dot(ctx, s.x, s.y, 7.4);
        ctx.fillStyle = e.color; dot(ctx, s.x, s.y + 1, 4.8);
        ctx.fillStyle = INK; dot(ctx, s.x, s.y + 1.4, 2.2);
        ctx.fillStyle = '#8f7fd6'; ctx.fillRect(s.x - 8, s.y - 9, 16, 5);   // 졸려서 반쯤 내려온 눈꺼풀
      } else {
        ctx.lineCap = 'round';
        for (const [color, wdt] of [[INK, 5], [e.color, 2.6]]) {
          ctx.strokeStyle = color; ctx.lineWidth = wdt;
          ctx.beginPath(); ctx.moveTo(s.x - 6, s.y); ctx.quadraticCurveTo(s.x, s.y + 5, s.x + 6, s.y); ctx.stroke();
        }
      }
    });
    ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, -15, o.calm > 0.5 ? 3 : 2.2, 0, o.calm > 0.5 ? 7 : Math.PI); ctx.stroke();   // 입(잠들면 동그랗게)
    // 잠옷 모자
    ctx.fillStyle = PAPER;
    ctx.beginPath(); ctx.moveTo(-17, top + 7); ctx.quadraticCurveTo(-4, top - 26, 25, top - 10);
    ctx.quadraticCurveTo(8, top - 8, 15, top + 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = GLOW; dot(ctx, 27, top - 9, 5);
    ctx.restore();
    if (o.calm > 0.6) {                                             // 쿨쿨
      ctx.fillStyle = PAPER; ctx.textAlign = 'center';
      for (let k = 0; k < 3; k++) {
        const ph = ((o.frame + k * 40) % 120) / 120;
        ctx.globalAlpha = (1 - ph) * 0.9; ctx.font = `${10 + k * 3}px sans-serif`;
        ctx.fillText('z', 30 + ph * 14 + k * 4, -56 - ph * 34);
      }
      ctx.globalAlpha = 1;
    }
  }

  /** 날아올라 문 위에 앉는 문지기 공통: calm만큼 떠오르고, 떠오르는 동안 날갯짓 값을 돌려준다. */
  function lift(ctx, o) {
    const moving = o.calm > 0.02 && o.calm < 0.98;
    ctx.translate(0, -o.calm * FLY + (moving ? Math.sin(o.frame * 0.6) * 2 : 0));
    return moving ? Math.sin(o.frame * 0.7) : 0;
  }

  function meari(ctx, o) {
    if (o.calm < 0.5) shadow(ctx, 24, 0.3 * (1 - o.calm * 2));
    const flap = lift(ctx, o), bob = o.sing ? Math.sin(o.frame * 0.35) * 1.6 : Math.sin(o.frame * 0.06) * 0.8;
    ctx.scale(-1, 1);                                                // 걸어오는 쪽(왼쪽)을 본다
    ctx.translate(0, bob);
    ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(-6, 0); ctx.moveTo(6, -6); ctx.lineTo(6, 0); ctx.stroke();
    ctx.fillStyle = '#4f9fd0';
    ctx.beginPath(); ctx.moveTo(-18, -24); ctx.lineTo(-40, -34); ctx.lineTo(-36, -18); ctx.closePath(); ctx.fill();   // 꼬리
    ctx.beginPath(); ctx.moveTo(-3, -50); ctx.lineTo(-10, -64); ctx.lineTo(3, -54); ctx.lineTo(4, -66); ctx.lineTo(10, -50); ctx.closePath(); ctx.fill();   // 볏
    ctx.fillStyle = '#7cc6f4'; dot(ctx, 0, -28, 24);
    ctx.fillStyle = '#d8eefb'; oval(ctx, 5, -20, 14, 12);
    ctx.fillStyle = '#4f9fd0'; oval(ctx, -9, -27 - flap * 5, 12, 8 + Math.abs(flap) * 3, -0.35 + flap * 0.5);         // 날개
    ctx.fillStyle = PAPER; dot(ctx, 10, -37, 4.6);
    ctx.fillStyle = INK; dot(ctx, 11, -37, 2.6);
    ctx.fillStyle = GLOW;                                            // 부리(노래할 때 벌어진다)
    const open = o.sing ? 5 + Math.sin(o.frame * 0.5) * 2 : 0;
    ctx.beginPath(); ctx.moveTo(21, -34); ctx.lineTo(34, -31 - open); ctx.lineTo(22, -28); ctx.closePath(); ctx.fill();
    if (open) { ctx.fillStyle = '#e5c56b'; ctx.beginPath(); ctx.moveTo(21, -29); ctx.lineTo(32, -26 + open * 0.6); ctx.lineTo(21, -25); ctx.closePath(); ctx.fill(); }
  }

  function bueong(ctx, o) {
    if (o.calm < 0.5) shadow(ctx, 26, 0.3 * (1 - o.calm * 2));
    const flap = lift(ctx, o), tilt = Math.sin(o.frame * 0.03) * 0.04;
    ctx.rotate(tilt);
    ctx.fillStyle = '#a8824f';                                       // 귀깃, 날개
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * 21, -54); ctx.lineTo(sx * 27, -74); ctx.lineTo(sx * 9, -60); ctx.closePath(); ctx.fill();
      oval(ctx, sx * 25, -26 - flap * 6, 7 + Math.abs(flap) * 5, 17, sx * (0.15 + flap * 0.5));
    }
    ctx.fillStyle = '#c9a26b';
    ctx.beginPath(); ctx.moveTo(-24, 0); ctx.bezierCurveTo(-31, -30, -25, -62, 0, -62); ctx.bezierCurveTo(25, -62, 31, -30, 24, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = PAPER; oval(ctx, 0, -19, 15, 18);
    ctx.strokeStyle = 'rgba(15,27,37,.28)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    for (const [x, y] of [[-6, -22], [6, -22], [0, -13]]) { ctx.beginPath(); ctx.moveTo(x - 3, y - 2); ctx.lineTo(x, y + 1); ctx.lineTo(x + 3, y - 2); ctx.stroke(); }
    for (const sx of [-1, 1]) {                                      // 눈과 안경
      ctx.fillStyle = PAPER; dot(ctx, sx * 11, -41, 10.5);
      if (o.calm > 0.5) {
        ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(sx * 11 - 5, -40); ctx.quadraticCurveTo(sx * 11, -46, sx * 11 + 5, -40); ctx.stroke();
      } else { ctx.fillStyle = INK; dot(ctx, sx * 11 - 2, -40, 4.4); }
      ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(sx * 11, -41, 12, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = GLOW; ctx.beginPath(); ctx.moveTo(-4, -33); ctx.lineTo(4, -33); ctx.lineTo(0, -26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = INK;                                             // 학사모
    ctx.beginPath(); ctx.moveTo(-19, -64); ctx.lineTo(0, -72); ctx.lineTo(19, -64); ctx.lineTo(0, -57); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = GLOW; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(11, -63); ctx.lineTo(15, -52); ctx.stroke();
  }

  function mukjik(ctx, o) {
    shadow(ctx, 38, 0.3);
    ctx.beginPath(); ctx.rect(-60, -140, 120, 140); ctx.clip();      // 땅 밑으로 꺼지는 부분은 가린다
    ctx.translate(0, o.calm * 44 + Math.abs(Math.sin(o.frame * 0.02)) * (1 - o.calm) * -1.2);
    const body = () => {
      ctx.beginPath(); ctx.moveTo(-34, 0); ctx.lineTo(-36, -40); ctx.quadraticCurveTo(-34, -60, -14, -62);
      ctx.lineTo(16, -64); ctx.quadraticCurveTo(36, -60, 36, -38); ctx.lineTo(34, 0); ctx.closePath();
    };
    ctx.fillStyle = '#7f9aa3'; body(); ctx.fill();
    ctx.save(); body(); ctx.clip();
    ctx.fillStyle = '#5d7781'; ctx.fillRect(-40, -15, 80, 16);
    ctx.fillStyle = 'rgba(244,236,217,.12)'; ctx.fillRect(-40, -66, 80, 9);
    ctx.restore();
    ctx.fillStyle = '#84dcc0';                                       // 머리의 이끼
    for (const [x, r] of [[-18, 8], [-4, 10], [12, 8], [24, 6]]) dot(ctx, x, -63, r);
    ctx.fillStyle = '#7f9aa3'; ctx.fillRect(-30, -62, 60, 6);
    ctx.strokeStyle = 'rgba(15,27,37,.25)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-26, -22); ctx.lineTo(-18, -27); ctx.lineTo(-20, -18); ctx.moveTo(24, -46); ctx.lineTo(18, -41); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
    if (o.calm > 0.5) {
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sx * 13 - 5, -37); ctx.quadraticCurveTo(sx * 13, -42, sx * 13 + 5, -37); ctx.stroke(); }
    } else {
      ctx.fillStyle = INK; dot(ctx, -13, -37, 3.2); dot(ctx, 13, -37, 3.2);
      ctx.beginPath(); ctx.moveTo(-19, -45); ctx.lineTo(-8, -43); ctx.moveTo(19, -45); ctx.lineTo(8, -43); ctx.stroke();   // 무뚝뚝한 눈썹
    }
    ctx.beginPath(); ctx.moveTo(-6, -26); ctx.lineTo(6, -26); ctx.stroke();
  }

  const KINDS = { kkubeok, meari, bueong, mukjik };

  /** 문지기 하나를 그린다. 모르는 kind는 조용히 지나간다. */
  function draw(ctx, o) {
    const fn = KINDS[o.kind];
    if (!fn) return false;
    ctx.save();
    ctx.translate(o.x, o.y);
    if (o.mini) ctx.scale(MINI, MINI);
    fn(ctx, o);
    ctx.restore();
    return true;
  }
  /** 머리 꼭대기 높이(px, 발바닥에서 위로). 예: top({ kind: 'mukjik' }) → 66 */
  const top = (o) => (HEIGHT[o.kind] || 64) * (o.mini ? MINI : 1);

  return { draw, top, eyeSpots, NAME, KINDS: Object.keys(KINDS) };
})();
if (typeof module !== 'undefined') module.exports = Guard;
