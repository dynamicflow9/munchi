/**
 * Tilt — 폰을 기울여 구슬 미로판을 조작하는 선택 입력. 센서가 없거나 막힌 곳에서는 조용히 '안 됨'으로 남는다.
 *
 * 왜 따로 두었나
 *  - 기울기 센서는 일반 웹 주소를 폰 브라우저로 열었을 때만 온다. Claude 앱 안에서는 값이 오지 않는다.
 *  - 그래서 게임은 블록(◀ ▲ ▼ ▶)만으로도 깰 수 있게 만들고, 기울이기는 같은 동작의 지름길로만 쓴다.
 *
 * 방식: 켠 순간의 자세를 기준으로, 어느 쪽으로든 TRIG도 넘게 기울이면 그 방향을 한 번 알리고,
 *       REARM도 안쪽으로 돌아와야 다음 기울임을 받는다(구슬이 한 번에 한 방향씩만 구르도록).
 *
 * 쓰는 법:
 *   const tilt = Tilt.make({ onTilt: (dir) => console.log(dir) });   // dir: 1 왼쪽, 2 오른쪽, 3 위(멀리), 4 아래(몸 쪽)
 *   tilt.feed(45, 0, 0);       // 처음 값이 기준 자세가 된다 → null
 *   tilt.feed(45, 25, 0);      // 오른쪽으로 25도 → 2 (onTilt도 불린다)
 *   tilt.enable(window).then((state) => ...)   // 'on' | 'unavailable' — 화면을 누른 순간에 불러야 한다(아이폰의 허용 창)
 */
const Tilt = (() => {
  'use strict';
  const TRIG = 18, REARM = 8;

  /**
   * 센서 값을 화면 기준의 좌우·앞뒤 기울기로 바꾼다.
   * @param {number} beta 앞뒤 기울기(도), @param {number} gamma 좌우 기울기(도), @param {number} angle 화면이 돌아간 각도(0, 90, 180, 270)
   * @returns {{roll:number, pitch:number}} roll > 0 = 화면 오른쪽이 내려감, pitch > 0 = 화면 위쪽이 내 쪽으로 올라옴
   * 예: screenTilt(40, 10, 0) → { roll: 10, pitch: 40 }
   */
  function screenTilt(beta, gamma, angle) {
    const a = ((Math.round((angle || 0) / 90) * 90) % 360 + 360) % 360;
    if (a === 90) return { roll: beta, pitch: -gamma };
    if (a === 270) return { roll: -beta, pitch: gamma };
    if (a === 180) return { roll: -gamma, pitch: -beta };
    return { roll: gamma, pitch: beta };
  }

  function make(opts) {
    const onTilt = (opts && opts.onTilt) || (() => {});
    let base = null, armed = true, state = 'off', stop = null, seen = false;

    /** 센서 값 하나를 넣는다. 기울임이 인정되면 방향 번호를, 아니면 null을 돌려준다. */
    function feed(beta, gamma, angle) {
      if (typeof beta !== 'number' || typeof gamma !== 'number' || !isFinite(beta) || !isFinite(gamma)) return null;
      seen = true;
      const t = screenTilt(beta, gamma, angle);
      if (!base) { base = t; return null; }
      const dr = t.roll - base.roll, dp = t.pitch - base.pitch, big = Math.max(Math.abs(dr), Math.abs(dp));
      if (!armed) {
        if (big < REARM) armed = true;
        return null;
      }
      if (big < REARM) {                                          // 가만히 들고 있는 동안 자세가 조금씩 바뀌는 것은 기준에 반영한다
        base = { roll: base.roll + dr * 0.02, pitch: base.pitch + dp * 0.02 };
        return null;
      }
      if (big < TRIG) return null;
      armed = false;
      const dir = Math.abs(dr) >= Math.abs(dp) ? (dr < 0 ? 1 : 2) : (dp < 0 ? 3 : 4);
      onTilt(dir);
      return dir;
    }

    /**
     * 센서를 켠다. 사용자가 화면을 누른 순간에 불러야 한다.
     * @param {Window} win 브라우저 창(검사할 때는 흉내 낸 객체)
     * @returns {Promise<'on'|'unavailable'>} 1.5초 안에 값이 하나도 오지 않으면 'unavailable'
     */
    function enable(win) {
      disable();
      base = null; armed = true; seen = false;
      const E = win && win.DeviceOrientationEvent;
      if (!E || !win.addEventListener) { state = 'unavailable'; return Promise.resolve(state); }
      const listen = () => new Promise((resolve) => {
        const h = (e) => {
          const o = win.screen && win.screen.orientation;
          feed(e.beta, e.gamma, o && typeof o.angle === 'number' ? o.angle : (typeof win.orientation === 'number' ? win.orientation : 0));
        };
        win.addEventListener('deviceorientation', h);
        stop = () => win.removeEventListener('deviceorientation', h);
        (win.setTimeout || setTimeout)(() => {
          if (seen) state = 'on'; else { disable(); state = 'unavailable'; }
          resolve(state);
        }, 1500);
      });
      // 허용 창이 있는 기기(아이폰 등)에서는 먼저 묻는다. 답이 무엇이든 실제로 값이 오는지로 판단한다
      // (허용을 묻는 기능은 있지만 묻지 않고도 값을 주는 브라우저가 있어서, 거절·오류여도 잠깐 들어 본다)
      try {
        if (typeof E.requestPermission === 'function') return Promise.resolve(E.requestPermission()).then(listen, listen);
      } catch (e) { /* 물을 수 없는 상황: 그냥 들어 본다 */ }
      return listen();
    }
    function disable() { if (stop) { try { stop(); } catch (e) { /* 이미 떨어짐 */ } stop = null; } state = 'off'; }

    return { feed, enable, disable, state: () => state, recenter() { base = null; armed = true; } };
  }

  return { make, screenTilt, TRIG, REARM };
})();
if (typeof module !== 'undefined') module.exports = Tilt;
