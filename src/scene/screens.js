// 스크린 종류: 투사면이 단단한 판인지, 천인지, 샤막(망사)인지에 따라 빛이 얼마나 되비치고 얼마나 뒤로 지나가는지를 정한다.
//   front: 프로젝터와 같은 쪽에서 볼 때 영상 밝기 배율
//   back:  반대쪽(뒷면)에서 볼 때 영상 밝기 배율
//   pass:  빛이 면을 지나 뒤쪽 무대·배우에 그대로 떨어지는 비율(투과율)
//   see:   면 자체가 비쳐 보이는 정도(0 = 불투명, 1 = 거의 안 보임)
// 값은 실측이 아닌 눈대중이다. 원단마다 차이가 크므로 투과율은 직접 고칠 수 있게 했다.
export const SCREENS = {
  hard: { name: '하드 스크린 (판)', trans: 0, adjustable: false, note: '빛이 지나가지 않고 뒷면에서는 영상이 보이지 않습니다.' },
  cloth: { name: '천 (면막 · 옥양목)', trans: 0.12, adjustable: true, note: '뒷면에서도 영상이 흐리게 비쳐 보이고, 빛이 조금 새어 뒤쪽에 떨어집니다.' },
  scrim: { name: '샤막 (망사)', trans: 0.5, adjustable: true, note: '빛의 일부가 그물코를 지나 뒤쪽 무대와 배우에 그대로 맺히고, 면 자체도 비쳐 보입니다. 뒤를 조명으로 밝히면 뒤가 보이고, 어두우면 영상이 또렷합니다.' },
  rear: { name: '리어 스크린 (뒤에서 투사)', trans: 0.05, adjustable: false, note: '프로젝터 반대쪽에서 볼 때 영상이 밝게 보입니다.' },
};

export function screenProps(o) {
  const S = o && SCREENS[o.screen];
  if (!S) return { front: 1, back: 1, pass: 0, see: 0 };   // 지정 안 함: 예전처럼 앞뒤 구분 없이 보인다
  const t = S.adjustable && typeof o.trans === 'number' ? Math.min(Math.max(o.trans, 0), 0.95) : S.trans;
  if (o.screen === 'hard') return { front: 1, back: 0, pass: 0, see: 0 };
  if (o.screen === 'cloth') return { front: 1 - t, back: Math.min(0.9, 0.25 + t), pass: t, see: 0 };
  if (o.screen === 'scrim') return { front: 1 - t, back: 0.6 * (1 - t), pass: t, see: t };
  return { front: 0.15, back: 0.85, pass: t, see: 0 };
}
