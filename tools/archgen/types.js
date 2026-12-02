// 건물 유형별 프로그램 (archgen-2): 층수·크기 범위, 평면, 띠(band)별 방 목록.
//
// 평면 (단면은 위에서부터: 북쪽 방 띠 | 북쪽 복도 | 가운데 | 남쪽 복도 | 남쪽 방 띠)
//   ring   중앙 코어 순환 복도: 가운데는 계단·엘리베이터·지원실 블록, 양 끝 연결 복도로 복도가 한 바퀴 돈다
//   court  중정 순환 복도: 가운데는 중정(바깥), 양 날개의 연결 복도로 복도가 한 바퀴 돈다. 코어는 북쪽 방 띠에
// 복도는 방화문(gate)으로 구획(section)이 나뉜다. 한 구획 경계의 북쪽·남쪽 방화문을 둘 다 잠그면 그 층에서 구획이 끊긴다.
//
// 띠 프로그램: { minW, maxW, required: [항목], filler: (n, ctx) => 항목 }
//   항목: { name, use, small?(가장 좁은 자리), big?: [최소, 최대 너비](따로 크게 떼어 낸다), numbered?(호수), counter?(복도 쪽이 트인 카운터) }
'use strict';

const cycle = list => n => list[(n - 1) % list.length];

const hospital = {
  label: '병원',
  names: ['새벽 의원', '성 안나 병원', '시립 요양병원', '해안 요양원', '중앙 의료원', '백합 산부인과'],
  center: 'ring',
  floorsAbove: [2, 4],
  floorsBelow: [0, 1],
  length: [12, 17],          // 탑(위층 공통 부분) 길이
  northDepth: [2, 3],
  centerDepth: [2, 3],
  southDepth: [2, 3],
  podium: 3,                 // 1층이 탑보다 양옆으로 늘어날 수 있는 최대 칸
  basementExt: 3,
  topSetback: 0.5,
  atrium: 0.5,               // 로비 위 2층 아트리움
  elevator: 1,
  elevatorToBasement: 0.5,
  eastStairsAll: 0.6,        // 동쪽 계단이 모든 층을 잇는 확률 (아니면 일부 구간만)
  lift: true,                // 지하·1층이 동쪽으로 넓으면 화물 리프트
  sideDoor: 0.5,
  suite: 0.3,                // 이웃한 방끼리 안쪽 문
  passThrough: 0.35,         // 가운데 방이 양쪽 복도로 문이 날 확률
  segment: [4, 9],           // 방화문 사이 복도 길이
  maxRun: 10,                // 최장 직선 시야 상한 (지표 검사)
  closedShare: 0.45,         // 닫힌 방(관계자 외 출입금지) 비율 — 문으로만 드나드는 방 중에서
  minOpenRooms: 5,           // 층마다 열어 둘 이름 있는 방 최소 수
  keepOpen: ['lobby', 'day_room', 'nurse_station', 'reception', 'emergency', 'mechanical'],   // 랜드마크는 닫지 않는다
  hall: { name: '로비', use: 'lobby', w: [5, 8] },
  sectionWord: { basement: '설비 구역', ground: '외래 구역', upper: '병동' },
  floorName: { basement: n => `지하 ${n}층 설비·창고`, ground: () => '1층 로비·외래', upper: n => `${n}층 병동` },
  bands: {
    upper: {
      north: { minW: 3, maxW: 4, required: [], filler: () => ({ name: '병실', use: 'ward', numbered: true }) },
      south: { minW: 3, maxW: 4, required: [{ name: '데이룸', use: 'day_room', big: [5, 6] }, { name: '격리 병실', use: 'isolation', numbered: true }],
        filler: () => ({ name: '병실', use: 'ward', numbered: true }) },
      center: { minW: 2, maxW: 4, required: [{ name: '간호사실', use: 'nurse_station', counter: true }, { name: '처치실', use: 'treatment' }, { name: '린넨실', use: 'linen', small: true }, { name: '화장실', use: 'toilet', small: true }],
        filler: n => ({ name: cycle(['직원실', '오물처리실', '창고', '상담실'])(n), use: 'support' }) },
    },
    ground: {
      north: { minW: 3, maxW: 4, required: [{ name: '원무과', use: 'office' }, { name: '응급처치실', use: 'emergency' }],
        filler: n => ({ name: `진료실 ${n}`, use: 'exam' }) },
      south: { minW: 3, maxW: 4, required: [{ name: '약국', use: 'pharmacy', small: true }, { name: '편의점', use: 'shop', small: true }],
        filler: n => ({ name: cycle(['검사실', '상담실', '대기실'])(n), use: 'support' }) },
      center: { minW: 2, maxW: 4, required: [{ name: '안내 데스크', use: 'reception', counter: true }, { name: '화장실', use: 'toilet', small: true }],
        filler: n => ({ name: cycle(['의무기록실', '경비실', '창고'])(n), use: 'support' }) },
    },
    basement: {
      north: { minW: 3, maxW: 5, required: [{ name: '기계실', use: 'mechanical', big: [5, 7] }, { name: '전기실', use: 'electrical', small: true }],
        filler: () => ({ name: '창고', use: 'storage' }) },
      south: { minW: 3, maxW: 5, required: [{ name: '영안실', use: 'morgue' }, { name: '기록 보관실', use: 'archive' }, { name: '세탁실', use: 'laundry' }],
        filler: () => ({ name: '창고', use: 'storage' }) },
      center: { minW: 2, maxW: 4, required: [{ name: '펌프실', use: 'pump' }], filler: () => ({ name: '창고', use: 'storage' }) },
    },
  },
};

const school = {
  label: '학교',
  names: ['새벽 중학교', '해안 초등학교', '구 시립 여고', '산마루 분교', '성 요셉 학교'],
  center: 'court',
  floorsAbove: [2, 4],
  floorsBelow: [0, 0],
  length: [15, 20],
  northDepth: [3, 4],
  centerDepth: [2, 4],       // 중정 깊이
  southDepth: [3, 4],
  wing: [3, 4],              // 날개 폭 (연결 복도 포함)
  podium: 0,
  basementExt: 0,
  topSetback: 0,
  atrium: 0,
  elevator: 0.4,
  elevatorToBasement: 0,
  eastStairsAll: 0.7,
  lift: false,
  sideDoor: 0.6,
  suite: 0.25,
  passThrough: 0,
  segment: [4, 9],
  maxRun: 10,
  closedShare: 0.45,
  minOpenRooms: 5,
  keepOpen: ['entrance_hall', 'staff_room', 'infirmary', 'special', 'mechanical'],
  hall: { name: '현관', use: 'entrance_hall', w: [3, 4] },
  sectionWord: { basement: '구역', ground: '구역', upper: '구역' },
  floorName: { basement: n => `지하 ${n}층`, ground: () => '1층 교무실·교실', upper: n => `${n}층 교실` },
  specials: ['과학실', '음악실', '미술실', '도서실', '컴퓨터실'],
  bands: {
    ground: {
      north: { minW: 4, maxW: 5, required: [{ name: '교무실', use: 'staff_room', big: [5, 6] }, { name: '행정실', use: 'office' }],
        filler: n => ({ name: `교실 1-${n}`, use: 'classroom' }) },
      south: { minW: 4, maxW: 5, required: [{ name: '보건실', use: 'infirmary', small: true }, { name: '화장실', use: 'toilet', small: true }],
        filler: n => ({ name: `교실 1-${n + 4}`, use: 'classroom' }) },
      wing: ['교장실', '방송실', '상담실', '창고'],
    },
    upper: {
      north: { minW: 4, maxW: 5, required: [], filler: (n, c) => ({ name: `교실 ${c.floorNo}-${n}`, use: 'classroom' }) },
      south: { minW: 4, maxW: 5, required: [{ name: '화장실', use: 'toilet', small: true }], filler: (n, c) => ({ name: `교실 ${c.floorNo}-${n + 4}`, use: 'classroom' }) },
      wing: ['준비실', '창고', '교사 휴게실', '탈의실'],
    },
    basement: {
      north: { minW: 3, maxW: 5, required: [{ name: '기계실', use: 'mechanical' }], filler: () => ({ name: '창고', use: 'storage' }) },
      south: { minW: 3, maxW: 5, required: [], filler: () => ({ name: '창고', use: 'storage' }) },
      wing: ['창고', '창고'],
    },
  },
};

module.exports = { hospital, school };
