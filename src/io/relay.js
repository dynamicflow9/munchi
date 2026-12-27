/**
 * Relay — Claude 밖(웹 주소)에서 두 기기를 이어 주는 통로.
 *
 * 목적: 같은 방 코드로 들어온 접속자끼리 '내 상태'(작은 JSON)를 주고받는다. 계정이 필요 없다.
 * 방법: 누구나 쓸 수 있는 공개 MQTT 중계 서버에 웹소켓으로 붙어, 방마다 정해진 주제로 내 상태를 올리고 남의 상태를 받는다.
 *       라이브러리 없이 MQTT 3.1.1 중 필요한 것(CONNECT, SUBSCRIBE, PUBLISH QoS 0, PING)만 구현했다.
 * 주의: 공개 서버라 주제를 아는 사람은 내용을 볼 수 있다. 캐릭터 위치 같은 게임 상태만 보낸다.
 *       공개 서버는 서비스 보장이 없어서, 여러 곳에 동시에 붙고 어느 한 곳만 되어도 이어지게 했다.
 *
 * 예제:
 *   const link = Relay.join({ urls: ['wss://broker.emqx.io:8084/mqtt'], room: 'k7qf2' });
 *   link.presence({ x: 10 });        // 내 상태 올리기
 *   link.peers();                    // [{ peer, sameTab, kind, presence }, ...] (맨 앞이 나)
 */
const Relay = (() => {
  'use strict';
  const enc = new TextEncoder(), dec = new TextDecoder();

  /** MQTT '남은 길이' 가변 길이 표기. 예: encodeLen(321) → [193, 2] */
  function encodeLen(n) {
    const out = [];
    do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; out.push(b); } while (n > 0);
    return out;
  }
  /** 길이 2바이트 + UTF-8 문자열 */
  function str(s) {
    const b = enc.encode(s), out = new Uint8Array(b.length + 2);
    out[0] = b.length >> 8; out[1] = b.length & 255; out.set(b, 2);
    return out;
  }
  /** 패킷 한 개 만들기: 종류(1~14), 플래그, 내용 조각들 */
  function packet(type, flags, ...parts) {
    const body = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
    const len = body.reduce((t, p) => t + p.length, 0), head = [(type << 4) | flags, ...encodeLen(len)];
    const out = new Uint8Array(head.length + len);
    out.set(head, 0);
    let at = head.length;
    for (const p of body) { out.set(p, at); at += p.length; }
    return out;
  }
  /**
   * 받은 바이트 더미에서 완성된 패킷을 꺼낸다(웹소켓 한 덩어리에 패킷이 여러 개이거나 잘려 올 수 있다).
   * @returns {{packets: {type:number, flags:number, body:Uint8Array}[], rest: Uint8Array}}
   */
  function parse(buf) {
    const packets = [];
    let at = 0;
    for (;;) {
      if (buf.length - at < 2) break;
      let len = 0, mul = 1, i = at + 1, done = false;
      for (; i < buf.length && i <= at + 4; i++) {
        len += (buf[i] & 127) * mul; mul *= 128;
        if (!(buf[i] & 128)) { done = true; i++; break; }
      }
      if (!done || buf.length - i < len) break;
      packets.push({ type: buf[at] >> 4, flags: buf[at] & 15, body: buf.subarray(i, i + len) });
      at = i + len;
    }
    return { packets, rest: buf.subarray(at) };
  }

  /** 중계 서버 한 곳과의 연결. 끊기면 점점 간격을 늘려 가며 다시 붙는다. */
  function connectOne(url, clientId, filter, onMessage) {
    let ws = null, alive = true, ready = false, buf = new Uint8Array(0), ping = 0, again = 0, tries = 0;
    const drop = () => {
      ready = false; clearInterval(ping);
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch (e) { /* 이미 닫힘 */ } ws = null; }
      if (alive) { clearTimeout(again); again = setTimeout(open, Math.min(15000, 1000 * 2 ** tries++)); }
    };
    const open = () => {
      if (!alive) return;
      try { ws = new WebSocket(url, 'mqtt'); } catch (e) { return drop(); }
      ws.binaryType = 'arraybuffer'; buf = new Uint8Array(0);
      ws.onopen = () => ws.send(packet(1, 0, str('MQTT'), [4, 2, 0, 30], str(clientId)));   // 3.1.1, 새 세션, 30초 유지
      ws.onclose = ws.onerror = drop;
      ws.onmessage = (e) => {
        const add = new Uint8Array(e.data), all = new Uint8Array(buf.length + add.length);
        all.set(buf, 0); all.set(add, buf.length);
        const r = parse(all);
        buf = r.rest.slice();
        for (const p of r.packets) {
          if (p.type === 2) {                                   // 접속 승인
            if (p.body[1] !== 0) return drop();
            ws.send(packet(8, 2, [0, 1], str(filter), [0]));    // 구독(QoS 0)
            ping = setInterval(() => { if (ws && ws.readyState === 1) ws.send(packet(12, 0)); }, 20000);
          } else if (p.type === 9) { ready = true; tries = 0; } // 구독 승인
          else if (p.type === 3) {                              // 메시지
            const tl = (p.body[0] << 8) | p.body[1], skip = (p.flags & 6) ? 2 : 0;
            onMessage(dec.decode(p.body.subarray(2, 2 + tl)), dec.decode(p.body.subarray(2 + tl + skip)));
          }
        }
      };
    };
    open();
    return {
      ready: () => ready,
      publish(topic, text) { if (ready && ws && ws.readyState === 1) { try { ws.send(packet(3, 0, str(topic), enc.encode(text))); } catch (e) { /* 끊기는 순간 */ } } },
      close() { alive = false; clearTimeout(again); drop(); },
    };
  }

  /**
   * 방에 들어간다.
   * @param {{urls: string[], room: string, topic?: string}} o 중계 서버 주소들, 방 코드(영문 소문자·숫자), 주제 앞부분
   * @returns {{id, presence(p), peers(), connected(), beat(), close()}} Claude의 접속자 공유와 같은 모양
   */
  function join(o) {
    const id = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
    const base = `${o.topic || 'mungnarae/v1'}/${o.room}/`, others = new Map();
    let mine = {}, n = Date.now(), sentAt = 0;
    const onMessage = (topic, text) => {
      if (topic.slice(0, base.length) !== base) return;
      const from = topic.slice(base.length);
      if (from === id || !/^[a-z0-9]{8}$/.test(from) || text.length > 2000) return;
      let m;
      try { m = JSON.parse(text); } catch (e) { return; }
      if (!m || typeof m !== 'object' || typeof m.n !== 'number' || !m.p || typeof m.p !== 'object') return;
      const old = others.get(from);
      if (old && m.n <= old.n) return;                          // 여러 서버로 같이 보내므로 중복·뒤늦은 것은 버린다
      others.set(from, { presence: Object.freeze(m.p), n: m.n, at: Date.now() });
    };
    const conns = o.urls.map((u, i) => connectOne(u, `mn-${id}-${i}`, base + '+', onMessage));
    const send = () => {
      const text = JSON.stringify({ n: ++n, p: mine });
      for (const c of conns) c.publish(base + id, text);
      sentAt = Date.now();
    };
    return {
      id,
      presence(p) { mine = p; send(); return Promise.resolve(); },
      peers() {
        const now = Date.now(), list = [{ peer: id, sameTab: true, kind: 'viewer', presence: mine }];
        for (const [peer, v] of others) {
          if (now - v.at > 4000) others.delete(peer);           // 4초 동안 소식이 없으면 나간 것으로 본다
          else list.push({ peer, sameTab: false, kind: 'viewer', presence: v.presence });
        }
        return list;
      },
      connected: () => conns.some((c) => c.ready()),
      /** 가만히 있어도 1초에 한 번은 '나 여기 있어요'를 보낸다. */
      beat() { if (Date.now() - sentAt > 1000) send(); },
      close() { for (const c of conns) c.close(); },
    };
  }

  return { join, encodeLen, packet, parse, str };
})();
if (typeof module !== 'undefined') module.exports = Relay;
