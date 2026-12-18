export const fmtNum = (n) => n.toLocaleString('ko-KR');
export const fmtSteps = (n) => `${fmtNum(n)}보`;

export function fmtActive(sec) {
  if (!sec || sec < 60) return `${sec || 0}초`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}시간 ${m}분` : `${m}분 ${s}초`;
}

export const initialDogs = [
  {
    id: 1, name: '뭉치', meta: '말티즈 · 3.2kg', emoji: '🐶',
    breed: '말티즈', birth: '2021-03-02', gender: '수컷', weight: '3.2kg', deviceId: 'MEONGB0GI-A1',
    steps: 8500, goal: 10000, activeSec: 6120,
    hourly: [120, 80, 40, 60, 180, 420, 880, 1240, 980, 760, 540, 620, 480, 390, 520, 860, 1120, 940, 610, 420, 300, 180, 110, 60],
  },
  {
    id: 2, name: '보리', meta: '골든 리트리버 · 28.0kg', emoji: '🐕',
    breed: '골든 리트리버', birth: '2019-07-15', gender: '암컷', weight: '28.0kg', deviceId: 'MEONGB0GI-A2',
    steps: 13200, goal: 15000, activeSec: 8280,
    hourly: [180, 140, 90, 120, 260, 560, 980, 1420, 1180, 920, 760, 840, 690, 580, 720, 1040, 1280, 1100, 820, 560, 420, 260, 160, 90],
  },
];

// 날짜별 기록 시뮬레이션용 일별 배율 (실제 구현에서는 날짜별 누적 데이터 사용)
export const DATE_FACTOR = { '-6': 0.68, '-5': 0.82, '-4': 0.76, '-3': 0.90, '-2': 0.84, '-1': 0.93, '0': 1 };

export function effectiveHourly(dog, offset) {
  const f = DATE_FACTOR[String(offset)] ?? 1;
  return dog.hourly.map((v) => Math.round(v * f));
}

export function nowTimeLabel() {
  const d = new Date();
  const ap = d.getHours() < 12 ? '오전' : '오후';
  const h = d.getHours() % 12 || 12;
  return `${ap} ${String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
