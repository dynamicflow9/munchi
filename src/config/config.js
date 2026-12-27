/**
 * CONFIG — 바꿀 수 있는 값 모음(비밀 값 없음).
 *
 * relays: Claude 밖에서 두 기기를 이어 주는 공개 MQTT 중계 서버(웹소켓 주소). 여러 곳에 동시에 붙고 한 곳만 되어도 이어진다.
 *         두 사람이 같은 목록을 써야 만난다. 직접 운영하는 서버가 있으면 여기에 넣으면 된다.
 * topic:  중계 서버에서 쓰는 주제의 앞부분. 뒤에 방 코드와 접속자 표식이 붙는다.
 */
const CONFIG = {
  relays: ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'],
  topic: 'mungnarae/v1',
};
if (typeof module !== 'undefined') module.exports = CONFIG;
