// BLE 서비스 스텁.
// 실제 안드로이드 연동 시 react-native-ble-plx 로 교체:
//   스캔(MEONGB0GI-A1) -> 연결 -> 걸음 수/활동시간 Characteristic 구독 -> 배터리 읽기
// GPS/위치 권한은 사용하지 않습니다 (Android 12+ BLUETOOTH_SCAN 권한만 사용).

export async function scanAndConnect() {
  return { deviceId: 'MEONGB0GI-A1', battery: 78 };
}

export async function disconnect() {
  return true;
}

// 실시간 걸음 수 콜백 구독 스텁: { steps, activeSec } 를 반환하는 형태로 확장 예정
export function subscribeSteps(_onUpdate) {
  return () => {};
}
