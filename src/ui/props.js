/**
 * Props — 소품 그리기(캔버스): 상자, 말뚝, 들고 다니는 아이템, 빛꽃, 자물쇠 구멍. 상태를 받아 그리기만 한다.
 *
 * 쓰는 법:
 *   Props.crate(ctx, 320, 288);                                  // 칸의 왼쪽 위 모서리(px)
 *   Props.item(ctx, 'key', 400, 352, { n: 2, only: 'h' });       // 가운데 x, 바닥 y. n = 적힌 번호(0부터, 없으면 -1), only = 들 수 있는 사람
 *   Props.flower(ctx, 432, 352, true, frame);                    // 빛꽃(가운데 x, 땅 y, 켜졌나)
 */
const Props = (() => {
  'use strict';
  const T = 32, INK = '#0f1b25', PAPER = '#f4ecd9', GLOW = '#ffe7a3';
  const OWNER = { h: '#eaa83f', l: '#f0706b' };
  const dot = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /** 상자: 뭉치가 미는 나무 상자. 무게 2라서 점 둘. */
  function crate(ctx, x, y) {
    ctx.fillStyle = 'rgba(15,27,37,.3)'; ctx.fillRect(x + 2, y + 3, T, T - 3);
    ctx.fillStyle = '#8f6b3d'; rr(ctx, x, y, T, T, 4); ctx.fill();
    ctx.fillStyle = '#c9a26b'; rr(ctx, x + 3, y + 3, T - 6, T - 6, 2); ctx.fill();
    ctx.strokeStyle = '#8f6b3d'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x + 4, y + 4); ctx.lineTo(x + T - 4, y + T - 4); ctx.moveTo(x + T - 4, y + 4); ctx.lineTo(x + 4, y + T - 4); ctx.stroke();
    ctx.fillStyle = 'rgba(244,236,217,.3)'; ctx.fillRect(x + 3, y + 3, T - 6, 3);
    ctx.fillStyle = INK; dot(ctx, x + T / 2 - 4, y + T / 2, 3.4); dot(ctx, x + T / 2 + 4, y + T / 2, 3.4);
    ctx.fillStyle = GLOW; dot(ctx, x + T / 2 - 4, y + T / 2, 2); dot(ctx, x + T / 2 + 4, y + T / 2, 2);
  }

  /** 말뚝: 상자만 막는 낮은 나무 기둥. */
  function peg(ctx, x, y) {
    const cx = x + T / 2;
    ctx.fillStyle = '#8f6b3d'; rr(ctx, cx - 4, y + T - 13, 8, 13, 3); ctx.fill();
    ctx.fillStyle = '#c9a26b'; ctx.fillRect(cx - 4, y + T - 9, 8, 2);
  }

  function key(ctx, o) {
    const bow = o.only ? OWNER[o.only] : GLOW;
    ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(0, -2); ctx.moveTo(0, -3); ctx.lineTo(5, -3); ctx.moveTo(0, -8); ctx.lineTo(4, -8); ctx.stroke();
    ctx.strokeStyle = GLOW; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(0, -2); ctx.moveTo(0, -3); ctx.lineTo(5, -3); ctx.moveTo(0, -8); ctx.lineTo(4, -8); ctx.stroke();
    ctx.fillStyle = INK; dot(ctx, 0, -19, 8.5);
    ctx.fillStyle = bow; dot(ctx, 0, -19, 7);
    ctx.fillStyle = INK;
    if (o.n >= 0) {                                               // 고르기 열쇠: 번호
      ctx.font = `11px ${o.font || 'sans-serif'}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(o.n + 1), 0, -18.5);
    } else dot(ctx, 0, -19, 2.6);
  }
  function lantern(ctx, o) {
    const flick = 1 + Math.sin((o.frame || 0) * 0.31) * 0.06;
    ctx.fillStyle = 'rgba(255,231,163,.22)'; dot(ctx, 0, -11, 17 * flick);
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -19, 6, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = INK; rr(ctx, -8, -19, 16, 19, 4); ctx.fill();
    ctx.fillStyle = GLOW; rr(ctx, -5.5, -16, 11, 13, 3); ctx.fill();
    ctx.fillStyle = '#fff6d6'; dot(ctx, 0, -9.5, 3.2 * flick);
  }
  function feather(ctx) {
    ctx.rotate(0.5);
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.moveTo(-2, 1); ctx.quadraticCurveTo(-11, -12, -3, -27); ctx.quadraticCurveTo(9, -14, 2, 1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.beginPath(); ctx.moveTo(-1.5, -1); ctx.quadraticCurveTo(-8, -12, -2.5, -24); ctx.quadraticCurveTo(6.5, -13, 1.5, -1); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(15,27,37,.45)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-2, -22); ctx.stroke();
  }
  function stone(ctx) {
    ctx.fillStyle = INK;
    ctx.beginPath(); ctx.moveTo(-12, 0); ctx.quadraticCurveTo(-14, -14, -3, -18); ctx.quadraticCurveTo(12, -19, 12.5, -5); ctx.lineTo(11, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8fa3b0';
    ctx.beginPath(); ctx.moveTo(-10, -1.5); ctx.quadraticCurveTo(-11.5, -12.5, -3, -16); ctx.quadraticCurveTo(10, -16.5, 10.5, -5); ctx.lineTo(9.5, -1.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6c828f'; ctx.fillRect(-9.5, -5, 19, 3.5);
    ctx.fillStyle = INK; dot(ctx, -3.5, -9.5, 2.2); dot(ctx, 3.5, -9.5, 2.2);    // 무게 2
  }
  const ITEMS = { key, lantern, feather, stone };

  /** 아이템 하나. x = 가운데, y = 바닥. o.held = 누가 들고 있음(조금 작게), o.frame = 흔들림용. */
  function item(ctx, kind, x, y, o) {
    const fn = ITEMS[kind];
    if (!fn) return false;
    o = o || {};
    ctx.save();
    ctx.translate(x, y + (o.held ? 0 : Math.sin((o.frame || 0) * 0.08 + x) * 1.5 - 3));
    if (o.held) ctx.scale(0.82, 0.82);
    fn(ctx, o);
    ctx.restore();
    return true;
  }

  /** 빛꽃: 등불이 가까이 있으면 피어서 빛난다. */
  function flower(ctx, x, y, on, frame) {
    ctx.strokeStyle = '#3f9c7d'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 4, y - 10, x, y - 18); ctx.stroke();
    ctx.fillStyle = '#3f9c7d';
    ctx.beginPath(); ctx.ellipse(x + 5, y - 7, 5, 2.4, -0.5, 0, 7); ctx.fill();
    if (on) {
      ctx.fillStyle = 'rgba(255,231,163,.25)'; dot(ctx, x, y - 22, 15 + Math.sin(frame * 0.1) * 1.5);
      ctx.fillStyle = PAPER;
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + frame * 0.01; ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 6, y - 22 + Math.sin(a) * 6, 5, 3.2, a, 0, 7); ctx.fill(); }
      ctx.fillStyle = GLOW; dot(ctx, x, y - 22, 4);
    } else {
      ctx.fillStyle = '#5d7781';
      ctx.beginPath(); ctx.ellipse(x, y - 22, 4.5, 7, 0, 0, 7); ctx.fill();
    }
  }

  /** 자물쇠 구멍(열쇠로 여는 문에 그린다). x, y = 가운데. */
  function keyhole(ctx, x, y) {
    ctx.fillStyle = INK; rr(ctx, x - 9, y - 10, 18, 20, 5); ctx.fill();
    ctx.fillStyle = GLOW; dot(ctx, x, y - 3, 3.4);
    ctx.beginPath(); ctx.moveTo(x - 2.2, y - 1); ctx.lineTo(x + 2.2, y - 1); ctx.lineTo(x + 3.2, y + 6); ctx.lineTo(x - 3.2, y + 6); ctx.closePath(); ctx.fill();
  }

  return { crate, peg, item, flower, keyhole, KINDS: Object.keys(ITEMS) };
})();
if (typeof module !== 'undefined') module.exports = Props;
