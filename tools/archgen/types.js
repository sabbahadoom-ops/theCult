// 건물 유형별 프로그램: 층수·크기 범위, 층별 평면 유형, 띠(band)별 방 목록.
//
// 평면 유형
//   double  중복도: 북쪽 방 띠 | 복도 | 남쪽 방 띠
//   single  편복도: 북쪽 방 띠 | 복도(남쪽 외벽, 창)
//   hall    로비층: 북쪽 방 띠 | 복도 | 남쪽은 로비(복도와 트임, 정문) + 양 끝 방
//
// 띠 프로그램: { minW, maxW, required: [{ name, use, small?, numbered? }], filler: (n, ctx) => ({ name, use, numbered? }) }
//   방 너비는 minW~maxW에서 고르고, required 중 small은 가장 좁은 자리, 나머지 required는 무작위 자리에 놓은 뒤
//   남은 자리를 filler로 채운다. numbered면 호수(층 번호 + 두 자리)가 붙는다.
'use strict';

const cycle = list => (n) => list[(n - 1) % list.length];

const hospital = {
  label: '병원',
  names: ['새벽 의원', '성 안나 병원', '시립 요양병원', '해안 요양원', '중앙 의료원', '백합 산부인과'],
  floorsAbove: [2, 4],
  floorsBelow: [0, 1],
  length: [14, 22],          // 탑(위층 공통 부분) 길이
  northDepth: [2, 3],
  southDepth: [2, 3],
  podium: 4,                 // 1층이 탑보다 양옆으로 늘어날 수 있는 최대 칸
  basementExt: 4,            // 지하가 탑보다 양옆으로 늘어날 수 있는 최대 칸
  topSetback: 0.5,           // 3층 이상일 때 맨 위층이 좁아질 확률
  atrium: 0.6,               // 로비 위 2층에 아트리움이 생길 확률
  elevator: 1,               // 엘리베이터가 있을 확률
  elevatorToBasement: 0.5,
  secondStairs: 20,          // 탑 길이가 이 이상이면 동쪽 계단을 하나 더
  lift: true,                // 지하·1층이 동쪽으로 넓으면 화물 리프트
  sideDoor: 0.5,             // 1층 복도 서쪽 끝 후문
  plans: { basement: 'double', ground: 'hall', upper: 'double' },
  floorName: { basement: n => `지하 ${n}층 설비·창고`, ground: () => '1층 로비·외래', upper: n => `${n}층 병동` },
  bands: {
    upper: {
      north: { minW: 2, maxW: 3, required: [{ name: '간호사실', use: 'nurse_station' }, { name: '처치실', use: 'treatment' }, { name: '린넨실', small: true, use: 'linen' }, { name: '화장실', small: true, use: 'toilet' }],
        filler: n => ({ name: cycle(['직원실', '상담실', '창고', '오물처리실'])(n), use: 'support' }) },
      south: { minW: 3, maxW: 3, required: [{ name: '격리 병실', use: 'isolation', numbered: true }],
        filler: (n, c) => ({ name: '병실', use: 'ward', numbered: true }) },
    },
    ground: {
      north: { minW: 2, maxW: 4, required: [{ name: '원무과', use: 'office' }, { name: '진료실 1', use: 'exam' }, { name: '진료실 2', use: 'exam' }, { name: '응급처치실', use: 'emergency' }, { name: '화장실', small: true, use: 'toilet' }],
        filler: n => ({ name: cycle(['검사실', '상담실', '창고'])(n), use: 'support' }) },
      side: { minW: 2, maxW: 4, required: [{ name: '약국', use: 'pharmacy' }, { name: '편의점', small: true, use: 'shop' }],
        filler: n => ({ name: cycle(['카페', '창고', '경비실'])(n), use: 'support' }) },
    },
    basement: {
      north: { minW: 2, maxW: 4, required: [{ name: '기계실', use: 'mechanical' }, { name: '전기실', small: true, use: 'electrical' }],
        filler: n => ({ name: '창고', use: 'storage' }) },
      south: { minW: 3, maxW: 5, required: [{ name: '기록 보관실', use: 'archive' }, { name: '영안실', use: 'morgue' }, { name: '세탁실', use: 'laundry' }],
        filler: n => ({ name: '창고', use: 'storage' }) },
    },
  },
};

const school = {
  label: '학교',
  names: ['새벽 중학교', '해안 초등학교', '구 시립 여고', '산마루 분교', '성 요셉 학교'],
  floorsAbove: [2, 4],
  floorsBelow: [0, 0],
  length: [16, 26],
  northDepth: [3, 4],
  southDepth: null,          // 편복도: 남쪽 방 띠 없음
  podium: 0,
  basementExt: 0,
  topSetback: 0.4,
  atrium: 0,
  elevator: 0.4,
  elevatorToBasement: 0,
  secondStairs: 0,           // 계단은 언제나 양 끝에 둘
  lift: false,
  sideDoor: 0.6,
  plans: { basement: 'single', ground: 'single', upper: 'single' },
  floorName: { basement: n => `지하 ${n}층`, ground: () => '1층 교무실·교실', upper: n => `${n}층 교실` },
  specials: ['과학실', '음악실', '미술실', '도서실', '컴퓨터실'],
  bands: {
    ground: {
      north: { minW: 3, maxW: 5, required: [{ name: '교무실', use: 'staff_room' }, { name: '행정실', use: 'office' }, { name: '보건실', small: true, use: 'infirmary' }, { name: '화장실', small: true, use: 'toilet' }],
        filler: (n, c) => ({ name: `교실 1-${n}`, use: 'classroom' }) },
    },
    upper: {
      north: { minW: 4, maxW: 5, required: [{ name: '화장실', small: true, use: 'toilet' }],
        filler: (n, c) => ({ name: `교실 ${c.floorNo}-${n}`, use: 'classroom' }) },
    },
    basement: {
      north: { minW: 3, maxW: 5, required: [{ name: '기계실', use: 'mechanical' }], filler: n => ({ name: '창고', use: 'storage' }) },
    },
  },
};

module.exports = { hospital, school };
