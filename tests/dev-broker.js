// 시험용 MQTT 중계 서버(웹소켓). 실제 공개 서버 대신 로컬에서 같은 규격으로 받아 준다.
const { WebSocketServer, createWebSocketStream } = require('ws');
const mod = require('aedes');
const make = mod.createBroker || mod.Aedes?.createBroker || mod.default || mod;
(async () => {
  const aedes = typeof make === 'function' ? await make() : make;
  const port = +process.argv[2] || 1884;
  const wss = new WebSocketServer({ port, handleProtocols: (p) => (p.has('mqtt') ? 'mqtt' : false) });
  wss.on('connection', (socket) => aedes.handle(createWebSocketStream(socket)));
  let n = 0; aedes.on('publish', (p, c) => { if (c) n++; });
  setInterval(() => console.log('relayed', n), 5000).unref();
  console.log('broker on', port);
})();
