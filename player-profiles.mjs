const outfieldSkills = Object.freeze({
  attack: "공격",
  defense: "수비",
  passing: "패스",
  stamina: "체력",
});

const goalkeeperSkills = Object.freeze({
  reflexes: "반사 신경",
  handling: "공 처리",
  positioning: "위치 선정",
  distribution: "킥·배급",
});

export const FOOT_LABELS = Object.freeze({ right: "오른발", left: "왼발", both: "양발" });

// Dominant feet from club, league, and EA Sports profiles. Other demo
// players retain an unspecified value until their information is available.
const verifiedFeet = {
  saka: "left",
  salah: "left",
  "alexander-arnold": "right",
  foden: "left",
  haaland: "left",
  yamal: "left",
  raphinha: "left",
  lewandowski: "right",
};

export function getPreferredFoot(player) {
  if (Object.hasOwn(player, "preferredFoot")) {
    return Object.hasOwn(FOOT_LABELS, player.preferredFoot) ? player.preferredFoot : "";
  }
  return Object.hasOwn(verifiedFeet, player.id) ? verifiedFeet[player.id] : "";
}

export const TRAIT_EFFECT_LABELS = Object.freeze({
  finishing: "골 결정력",
  creation: "기회 창출",
  defense: "수비",
  pressing: "압박",
  control: "볼 유지",
  transition: "공수 전환",
  goalkeeping: "선방",
  distribution: "킥·배급",
});

export function getPlayerSkills(position) {
  return position === "GK" ? goalkeeperSkills : outfieldSkills;
}

// Historical demo values. The legacy baseline translates training gains without
// mistaking an old generic attack rating for a goalkeeper's handling ability.
const keepers = {
  raya: { old: [15, 85, 76, 72], current: [86, 87, 89, 88] },
  alisson: { old: [16, 91, 79, 74], current: [94, 92, 92, 87] },
  ederson: { old: [18, 87, 89, 73], current: [87, 86, 89, 97] },
  szczesny: { old: [16, 86, 72, 71], current: [90, 88, 87, 77] },
};

function bounded(value, fallback) {
  return Number.isFinite(value) ? Math.min(99, Math.max(1, Math.round(value))) : fallback;
}

export function normalizePlayer(player) {
  if (player.position !== "GK") return player;
  const { attack, defense, passing, stamina, ...goalkeeper } = player;
  const preset = Object.hasOwn(keepers, player.id) ? keepers[player.id] : null;
  const rating = bounded(player.rating, 70);
  const saves = bounded(defense, rating);
  const defaults = [
    saves,
    Math.round((saves + rating) / 2),
    Math.round((saves + bounded(stamina, rating)) / 2),
    bounded(passing, rating),
  ];
  const legacy = [defense, attack, stamina, passing];
  const legacyOrder = [1, 0, 3, 2];

  for (const [index, key] of Object.keys(goalkeeperSkills).entries()) {
    let fallback = defaults[index];
    if (preset) {
      const baseline = preset.old[legacyOrder[index]];
      const gain = Math.max(0, bounded(legacy[index], baseline) - baseline);
      fallback = bounded(preset.current[index] + gain, rating);
    }
    goalkeeper[key] = bounded(goalkeeper[key], fallback);
  }
  return goalkeeper;
}

const trait = (label, detail, effects) => ({ label, detail, effects });
const profile = (strength, weakness) => ({ strengths: [strength], weaknesses: [weakness] });

// Relative tactical assumptions for the demo, not scouting grades or measured
// effects. A weakness describes a matchup or role that calls for extra support.
const profiles = {
  // Arsenal
  raya: profile(
    trait("크로스 처리", "측면에서 올라오는 공을 먼저 잡아 수비의 두 번째 상황을 줄입니다.", { goalkeeping: 3 }),
    trait("끊긴 배급 경로", "상대가 짧은 패스 길을 모두 막으면 후방 전개의 이점이 줄어듭니다.", { distribution: -1 }),
  ),
  white: profile(
    trait("오른쪽 연계", "윙어와 짧게 공을 주고받으며 측면 안팎에 패스 선택지를 만듭니다.", { creation: 2, control: 1 }),
    trait("오버래핑 뒷공간", "윙어를 지원하러 올라갈 때 중원이 뒷공간을 메워줘야 합니다.", { defense: -1 }),
  ),
  saliba: profile(
    trait("일대일 대응", "공격수의 방향 전환을 따라가며 높은 수비 라인 뒤를 지킵니다.", { defense: 4 }),
    trait("전진 패스 지원", "중원이 깊게 내려앉으면 수비에서 공격으로 바로 연결할 선택지가 줄어듭니다.", { creation: -1 }),
  ),
  "gabriel-magalhaes": profile(
    trait("공중볼 경합", "크로스를 걷어내고 두 번째 공을 빼앗는 데 힘을 보탭니다.", { defense: 3 }),
    trait("압박 아래 패스", "공을 잡자마자 압박을 받으면 가까운 패스 지원이 필요합니다.", { control: -2 }),
  ),
  calafiori: profile(
    trait("안쪽 전진", "왼쪽에서 중앙으로 운반해 전진 패스 각도를 엽니다.", { creation: 2, control: 1 }),
    trait("측면 복귀", "중앙으로 이동한 뒤 볼을 잃으면 넓은 왼쪽 공간을 되돌아가야 합니다.", { defense: -2 }),
  ),
  rice: profile(
    trait("공수 전환 차단", "중앙에서 상대의 첫 패스를 끊고 공격으로 넘어갈 시간을 벌어줍니다.", { defense: 3, transition: 1 }),
    trait("촘촘한 블록 공략", "상대가 박스 앞을 좁히면 좁은 틈을 만드는 동료가 필요합니다.", { creation: -1 }),
  ),
  odegaard: profile(
    trait("하프스페이스 패스", "오른쪽 안쪽 공간에서 수비 사이로 마지막 패스를 넣습니다.", { creation: 4, control: 1 }),
    trait("거친 경합", "중원에서 등진 채 몸싸움이 반복되면 전진 패스 각이 줄어듭니다.", { defense: -2 }),
  ),
  merino: profile(
    trait("두 번째 공 회수", "공중 경합 뒤 떨어지는 공을 잡고 중원의 공격을 이어갑니다.", { defense: 2, pressing: 1 }),
    trait("넓은 공간에서의 전환", "한 번에 넓은 공간을 만회해야 할 때 빠른 지원이 필요합니다.", { transition: -2 }),
  ),
  saka: profile(
    trait("안쪽 돌파와 선택", "오른쪽 측면에서 안으로 들어와 슛과 마지막 패스를 모두 위협합니다.", { creation: 3, finishing: 2 }),
    trait("이중 압박", "두 수비수가 안쪽 통로를 막으면 바깥으로 돌아갈 지원이 필요합니다.", { control: -1 }),
  ),
  havertz: profile(
    trait("공중 연계", "긴 패스를 지켜내고 뒤에서 올라오는 동료에게 공을 연결합니다.", { creation: 2, pressing: 2 }),
    trait("고립된 마무리", "박스 안에서 혼자 여러 수비수를 상대하면 슛 각을 만들기 어렵습니다.", { finishing: -1 }),
  ),
  martinelli: profile(
    trait("터치라인 침투", "측면의 넓은 공간을 빠르게 전진해 역습의 첫 출구가 됩니다.", { transition: 4 }),
    trait("좁은 공간 연계", "상대가 깊게 서서 뒷공간을 닫으면 짧은 패스 지원이 필요합니다.", { control: -2 }),
  ),
  trossard: profile(
    trait("짧은 동작으로 마무리", "박스 안에서 공을 오래 끌지 않고 빠르게 슛으로 연결합니다.", { finishing: 3 }),
    trait("긴 거리 속도전", "터치라인에서 장거리로 달려야 할 때 주변의 빠른 주자가 필요합니다.", { transition: -2 }),
  ),
  jesus: profile(
    trait("전방 연계 압박", "내려와 공을 받거나 즉시 압박해 동료가 들어갈 공간을 만듭니다.", { pressing: 3, creation: 2 }),
    trait("박스 고정 역할", "전방에 머무는 역할에서는 움직임과 연계의 이점을 살리기 어렵습니다.", { finishing: -1 }),
  ),
  timber: profile(
    trait("측면 대인 수비", "윙어를 바깥으로 몰고 방향을 바꿀 때까지 따라갑니다.", { defense: 3 }),
    trait("마지막 크로스", "높은 위치에서 빠른 크로스가 반복되는 공격에는 추가 지원이 필요합니다.", { creation: -1 }),
  ),
  partey: profile(
    trait("압박 탈출 패스", "상대 첫 압박 뒤의 미드필더에게 패스를 연결합니다.", { control: 2, creation: 1 }),
    trait("측면 커버 범위", "수비형 미드필더 혼자 중앙과 측면을 넓게 맡으면 부담이 커집니다.", { transition: -2 }),
  ),
  kiwior: profile(
    trait("왼발 전개", "왼쪽 수비에서 풀백이나 윙어로 이어지는 패스 각을 만듭니다.", { control: 2 }),
    trait("높은 라인 일대일", "수비 라인 뒤의 넓은 공간을 혼자 막는 상황에서 도움을 받으면 좋습니다.", { defense: -2 }),
  ),

  // Liverpool
  alisson: profile(
    trait("일대일 선방", "공격수에게 빠르게 다가가 슈팅 각도를 좁힙니다.", { goalkeeping: 4 }),
    trait("짧은 배급 고립", "첫 패스 선택지가 닫히면 센터백의 넓은 위치 선정이 필요합니다.", { distribution: -1 }),
  ),
  "alexander-arnold": profile(
    trait("대각 전환 패스", "오른쪽 후방에서 반대 측면과 수비 뒤를 한 번에 겨냥합니다.", { creation: 4, transition: 2 }),
    trait("전진 뒤 측면 커버", "패스 위치를 높이면 볼을 잃었을 때 오른쪽 공간에 수비 지원이 필요합니다.", { defense: -3 }),
  ),
  konate: profile(
    trait("신체 경합", "측면 방향으로 밀려도 힘 있는 대인 수비로 상대의 전진을 늦춥니다.", { defense: 3 }),
    trait("좁은 후방 패스", "압박으로 패스 각이 좁을 때 가까운 출구를 마련해야 합니다.", { control: -1 }),
  ),
  "van-dijk": profile(
    trait("공중볼과 라인 지휘", "중앙에서 높은 공과 수비 라인 뒤의 패스에 대응합니다.", { defense: 4 }),
    trait("넓은 지역 동시 대응", "양쪽 풀백이 함께 전진하면 센터백 한 명이 막아야 할 공간이 커집니다.", { transition: -1 }),
  ),
  robertson: profile(
    trait("반복 오버래핑", "왼쪽에서 여러 차례 공격에 가담하고 볼을 잃으면 즉시 돌아옵니다.", { creation: 2, pressing: 2 }),
    trait("오버래핑 뒤 공간", "측면을 높게 쓰는 전술에서는 중원의 수비 지원이 필요합니다.", { defense: -2 }),
  ),
  gravenberch: profile(
    trait("첫 압박 넘기", "공을 돌려 받거나 직접 운반해 상대 전방 압박을 지나갑니다.", { control: 3, transition: 1 }),
    trait("최후방 고정 수비", "낮게 고정하면 운반의 이점이 줄고 센터백 앞 커버 부담이 커집니다.", { defense: -1 }),
  ),
  "mac-allister": profile(
    trait("중원의 빠른 연결", "공을 받기 전 다음 전개 방향을 정해 짧은 패스로 리듬을 만듭니다.", { control: 3, creation: 2 }),
    trait("공중 경합", "상대가 긴 공으로 중원을 건너뛰면 옆의 경합 지원이 필요합니다.", { defense: -2 }),
  ),
  szoboszlai: profile(
    trait("연속 전방 압박", "공을 잃은 직후 빠르게 따라붙어 상대의 첫 전개를 방해합니다.", { pressing: 4 }),
    trait("낮은 블록 상대", "상대가 깊게 자리 잡으면 압박의 이점이 줄어들고 연계가 필요합니다.", { control: -1 }),
  ),
  salah: profile(
    trait("오른쪽 안쪽 마무리", "오른쪽에서 안쪽 통로와 먼 쪽 코너를 위협합니다.", { finishing: 4, transition: 2 }),
    trait("전담 측면 수비", "깊게 내려가 상대 풀백을 따라가면 역습 때 골문과 멀어집니다.", { defense: -2 }),
  ),
  jota: profile(
    trait("박스 안 위치 선정", "수비수 사이에서 짧게 움직여 크로스와 컷백을 슛으로 연결합니다.", { finishing: 3 }),
    trait("등진 채 연결", "긴 공을 등지고 지켜야 할 때 중원의 가까운 지원이 중요합니다.", { control: -1 }),
  ),
  diaz: profile(
    trait("돌파 직후 압박", "드리블로 측면을 밀고 올라간 뒤 공을 잃었을 때도 바로 압박합니다.", { transition: 3, pressing: 2 }),
    trait("돌파 이후 마지막 선택", "두 번째 수비수가 기다리는 상황에서는 패스 출구를 마련해야 합니다.", { creation: -1 }),
  ),
  gakpo: profile(
    trait("왼쪽에서 오른발 슛", "왼쪽에서 안으로 좁히며 박스 바깥과 안쪽 모두를 위협합니다.", { finishing: 3 }),
    trait("바깥쪽 반복 돌파", "안쪽 길이 닫히면 풀백이 바깥을 돌아 공간을 만들어줘야 합니다.", { transition: -1 }),
  ),
  nunez: profile(
    trait("뒷공간 질주", "수비수 옆을 빠르게 파고들어 직선적인 역습에 속도를 더합니다.", { transition: 4, pressing: 1 }),
    trait("빠르게 들어오는 슛", "시간이 부족한 마무리에서 슈팅 효율을 보수적으로 계산합니다.", { finishing: -2 }),
  ),
  jones: profile(
    trait("압박 아래 볼 보호", "몸으로 공을 지켜 짧은 패스로 점유를 이어갑니다.", { control: 3 }),
    trait("직선적인 전개 속도", "공을 되찾은 즉시 먼 공간으로 연결하는 전술에선 다음 패스 선택이 중요합니다.", { transition: -1 }),
  ),
  gomez: profile(
    trait("수비 뒷공간 복귀", "공격수의 침투를 따라가며 측면과 중앙을 메웁니다.", { defense: 2, transition: 1 }),
    trait("마지막 패스 기여", "측면을 높게 맡으면 크로스와 마지막 패스를 다른 선수가 보완해야 합니다.", { creation: -2 }),
  ),
  endo: profile(
    trait("중앙 패스 길 차단", "수비 라인 앞에 자리해 상대 공격수에게 향하는 패스를 막습니다.", { defense: 3 }),
    trait("넓은 지역에서의 전진", "상대가 패스 길을 먼저 닫으면 뒤에서 공을 받을 동료가 필요합니다.", { control: -1 }),
  ),

  // Manchester City
  ederson: profile(
    trait("장거리 배급", "상대 전방 압박 위로 정확한 긴 패스를 보내 바로 공격을 시작합니다.", { distribution: 4, transition: 2 }),
    trait("근거리 연속 슛", "공을 잡아 전개할 시간이 적은 경기에서는 배급의 이점이 줄어듭니다.", { goalkeeping: -1 }),
  ),
  walker: profile(
    trait("회복 속도", "높은 수비 라인이 뚫렸을 때 빠르게 따라가 역습을 되돌립니다.", { defense: 3, transition: 2 }),
    trait("좁은 공간의 마지막 패스", "측면에 수비가 몰린 상황에서는 가까운 공격 지원이 필요합니다.", { creation: -1 }),
  ),
  dias: profile(
    trait("박스 수비", "슈팅 각을 좁히고 박스 안에서 크로스와 세컨드볼을 정리합니다.", { defense: 4 }),
    trait("넓은 공간 추격", "수비 라인이 높아져 뒷공간이 벌어지면 복귀 가능한 동료가 필요합니다.", { transition: -2 }),
  ),
  stones: profile(
    trait("중원 진입", "수비에서 중앙 미드필더 위치로 올라가 압박을 넘길 패스 선택지를 더합니다.", { control: 3, creation: 2 }),
    trait("전진 뒤 중앙 공백", "중원에 올라갔다가 공을 잃으면 수비 대형을 재정비해야 합니다.", { defense: -1 }),
  ),
  gvardiol: profile(
    trait("왼쪽 전진 운반", "왼쪽 수비에서 공을 몰아 전진하며 측면과 안쪽 공격을 모두 돕습니다.", { transition: 3, creation: 1 }),
    trait("넓은 측면 커버", "공격에 적극적으로 가담할 때 뒤를 지킬 동료가 필요합니다.", { defense: -1 }),
  ),
  rodri: profile(
    trait("중앙 경기 조율", "압박을 피해 패스를 풀고 볼을 잃으면 중앙의 첫 패스를 차단합니다.", { control: 4, defense: 3 }),
    trait("단독 측면 추격", "중앙의 동료가 전진한 뒤 넓은 측면으로 밀리면 조율과 차단 효과가 함께 낮아집니다.", { transition: -1 }),
  ),
  "de-bruyne": profile(
    trait("빠른 마지막 패스", "수비가 정렬하기 전에 이른 크로스나 전진 패스로 기회를 만듭니다.", { creation: 4, transition: 2 }),
    trait("후반 지속 압박", "공을 되찾지 못한 채 높은 위치에서 압박을 반복하면 부담이 커집니다.", { pressing: -2 }),
  ),
  bernardo: profile(
    trait("좁은 공간 볼 유지", "수비 여러 명 사이에서도 공을 지켜 다음 패스 길을 엽니다.", { control: 4, pressing: 1 }),
    trait("공중볼 경합", "상대가 공을 머리 위로 자주 넘기면 중원에서 신체 경합 지원이 필요합니다.", { defense: -2 }),
  ),
  foden: profile(
    trait("안쪽 수신과 슈팅", "미드필더와 수비수 사이에서 돌아서며 왼발 슛을 위협합니다.", { finishing: 3, creation: 2 }),
    trait("바깥쪽 폭 유지", "터치라인에 고정되면 안쪽으로 들어와 영향력을 발휘할 거리가 멀어집니다.", { transition: -1 }),
  ),
  haaland: {
    strengths: [
      trait("골 결정력", "박스 안에서 첫 터치나 짧은 동작으로 슛까지 이어갑니다.", { finishing: 4 }),
      trait("뒷공간 침투", "수비수의 시야 바깥에서 출발해 전진 패스를 받습니다.", { transition: 3 }),
    ],
    weaknesses: [
      trait("좁은 공간 연계", "상대가 낮게 서고 패스 공급까지 끊기면 직접 기회를 만드는 비중이 제한됩니다.", { creation: -2 }),
      trait("전방 압박 지원", "골문 가까이에 머무는 역할에서는 주변 윙어의 압박 지원이 필요합니다.", { pressing: -1 }),
    ],
  },
  doku: profile(
    trait("측면 일대일 돌파", "정지 상태에서 속도를 붙여 풀백을 제치고 수비를 측면으로 끌어냅니다.", { transition: 4, creation: 1 }),
    trait("돌파 뒤 마무리 선택", "수비가 여러 겹이면 첫 돌파 후 슛과 패스 각이 좁아집니다.", { finishing: -1 }),
  ),
  grealish: profile(
    trait("측면 점유 유지", "공을 지켜 동료가 자리를 잡을 시간을 벌고 왼쪽 패스 연결을 돕습니다.", { control: 3, creation: 1 }),
    trait("공 없는 긴 침투", "공을 길게 보내는 빠른 역습에서는 다른 주자의 침투가 필요합니다.", { transition: -2 }),
  ),
  gundogan: profile(
    trait("늦은 박스 침투", "공격수가 수비를 끌어낸 뒤 빈 박스 공간으로 들어갑니다.", { finishing: 2, control: 2 }),
    trait("넓은 공간 압박", "중원 간격이 크게 벌어지면 높은 위치에서 압박을 반복하기 어렵습니다.", { pressing: -2 }),
  ),
  akanji: profile(
    trait("공간 커버", "수비 대형이 변해도 옆으로 이동해 센터백과 풀백 사이를 메웁니다.", { defense: 3 }),
    trait("긴 마지막 패스 의존", "상대가 후방의 짧은 길을 막으면 전방을 바로 찾기보다 패스 지원이 필요합니다.", { creation: -1 }),
  ),
  kovacic: profile(
    trait("중앙 볼 운반", "첫 압박을 피해 드리블로 전진하고 공을 유지합니다.", { control: 3, transition: 2 }),
    trait("박스 마무리", "깊은 수비 블록을 상대할 때 직접 슈팅보다 전방 동료의 움직임이 필요합니다.", { finishing: -2 }),
  ),
  savinho: profile(
    trait("측면 방향 전환", "발밑에서 빠르게 방향을 돌려 수비수 옆으로 전진합니다.", { transition: 3, creation: 1 }),
    trait("박스 중앙 경합", "크로스의 중앙 표적이 필요한 상황에서는 공격수 지원을 받는 편이 좋습니다.", { finishing: -1 }),
  ),

  // Barcelona
  szczesny: profile(
    trait("박스 내 반응", "근거리 슈팅에 반응하고 몸을 사용해 골문을 가립니다.", { goalkeeping: 3 }),
    trait("압박 아래 빌드업", "골킥 때 상대가 높게 압박하면 명확한 짧은 패스 선택지가 필요합니다.", { distribution: -3 }),
  ),
  kounde: profile(
    trait("측면과 중앙 사이 수비", "안쪽 침투를 따라가며 오른쪽 수비 라인의 간격을 유지합니다.", { defense: 3 }),
    trait("전담 측면 창출", "윙어 없이 혼자 측면을 맡으면 마지막 패스와 폭 유지 부담이 커집니다.", { creation: -1 }),
  ),
  cubarsi: profile(
    trait("수비선 사이 전진 패스", "센터백 자리에서 상대 첫 압박을 넘는 짧거나 중간 거리의 패스를 찾습니다.", { creation: 3, control: 2 }),
    trait("강한 신체 경합", "몸싸움이 잦은 공격수를 상대로는 옆 센터백과 함께 대응하는 편이 유리합니다.", { defense: -1 }),
  ),
  martinez: profile(
    trait("왼발 빌드업", "후방 왼쪽에서 중앙과 측면으로 전개 방향을 고릅니다.", { control: 2, defense: 1 }),
    trait("높은 라인 회복", "수비 라인 뒤로 빠르게 침투하는 상대를 잡을 때 복귀 지원이 필요합니다.", { transition: -2 }),
  ),
  balde: profile(
    trait("왼쪽 폭과 속도", "터치라인 쪽을 넓게 쓰며 전진해 윙어에게 안쪽 공간을 만듭니다.", { transition: 3, creation: 1 }),
    trait("전진 이후 수비 간격", "높은 위치에서 공을 잃으면 왼쪽 뒷공간을 다른 선수가 먼저 막아줘야 합니다.", { defense: -2 }),
  ),
  casado: profile(
    trait("짧은 압박과 차단", "중앙에서 상대에게 가까이 붙어 패스를 끊고 공을 되돌립니다.", { defense: 2, pressing: 2 }),
    trait("박스 근처 마지막 패스", "상대 수비를 낮게 몰아넣으면 기회를 마무리할 전방 플레이메이커가 필요합니다.", { creation: -1 }),
  ),
  "de-jong": profile(
    trait("후방 운반과 압박 탈출", "수비 앞에서 몸을 돌려 공을 운반하며 압박 뒤에 공간을 만듭니다.", { control: 4, transition: 1 }),
    trait("수비형 미드필더 고정", "운반을 위해 전진할 경우 수비선 앞을 다른 선수가 메워줘야 합니다.", { defense: -2 }),
  ),
  olmo: profile(
    trait("수비 사이 공간 공략", "두 줄 사이에서 공을 받아 슛이나 짧은 마지막 패스로 연결합니다.", { creation: 3, finishing: 2 }),
    trait("반복적인 후방 복귀", "전방에서 수비 깊은 위치까지 여러 차례 돌아가면 공격에 가담할 시간이 줄어듭니다.", { pressing: -1 }),
  ),
  yamal: profile(
    trait("안쪽 마지막 패스", "오른쪽에서 수비를 끌어당겨 왼발로 컷백이나 반대편 패스를 넣습니다.", { creation: 4, finishing: 1 }),
    trait("측면 단독 수비", "풀백과 거리가 멀어지면 상대의 오버래핑을 혼자 막기 어렵습니다.", { defense: -2 }),
  ),
  lewandowski: profile(
    trait("박스 움직임과 결정력", "수비수 사이에서 짧게 자리를 옮겨 기회를 정확한 슛으로 연결합니다.", { finishing: 4 }),
    trait("장거리 역습 침투", "먼 거리에서 바로 달리는 전술에서는 주변의 빠른 주자가 더 필요합니다.", { transition: -2 }),
  ),
  raphinha: profile(
    trait("안쪽 침투와 전방 압박", "측면에서 중앙으로 달려 들어가고 볼을 잃으면 곧바로 첫 패스를 압박합니다.", { transition: 3, pressing: 3 }),
    trait("터치라인 고정", "정지 상태에서 바깥쪽 공간만 사용하면 공 없이 안으로 들어가는 이점이 줄어듭니다.", { control: -1 }),
  ),
  pedri: profile(
    trait("탈압박과 템포 조절", "공을 받을 때 방향을 바꿔 수비를 제치고 전개 속도를 조절합니다.", { control: 4, creation: 3 }),
    trait("중원의 공중 경합", "긴 공 중심 경기에서는 공중 경합과 두 번째 공에 대한 지원이 필요합니다.", { defense: -2 }),
  ),
  gavi: profile(
    trait("즉시 압박과 경합", "공을 잃은 직후 가까운 상대에게 붙어 공을 되찾습니다.", { pressing: 4 }),
    trait("자리 유지", "공을 따라 전진할 때 중앙 패스 길을 다른 미드필더가 맡아야 합니다.", { defense: -1 }),
  ),
  araujo: profile(
    trait("힘 있는 일대일 수비", "빠른 공격수를 따라가며 몸싸움과 공중볼 경합에서 수비를 지탱합니다.", { defense: 4 }),
    trait("좁은 후방 패스", "상대가 적극적으로 압박하면 옆 수비수와 수비형 미드필더의 패스 지원이 필요합니다.", { control: -2 }),
  ),
  "ferran-torres": profile(
    trait("수비 사이 침투", "측면과 중앙을 오가며 수비수 사이로 빠르게 들어갑니다.", { transition: 3, finishing: 1 }),
    trait("등지고 하는 연계", "박스에서 등진 채 공을 지켜야 할 때 옆에서 다음 패스 길을 만들어줘야 합니다.", { control: -1 }),
  ),
  fermin: profile(
    trait("두 번째 줄의 박스 침투", "미드필더 위치에서 타이밍을 맞춰 박스로 들어가 슛을 보탭니다.", { finishing: 2, pressing: 2 }),
    trait("깊은 위치 템포 조절", "후방에서 출발하면 박스로 들어갈 거리가 멀고 짧은 패스 지원이 필요합니다.", { control: -1 }),
  ),
};

const sampleDimensions = {
  attack: { label: "공격 전개와 마무리", axis: "finishing" },
  defense: { label: "상대 공격 차단", axis: "defense" },
  passing: { label: "패스 연결", axis: "creation" },
  stamina: { label: "반복 압박", axis: "pressing" },
  reflexes: { label: "근거리 슈팅 대응", axis: "goalkeeping" },
  handling: { label: "공 잡기와 세컨드볼 처리", axis: "goalkeeping" },
  positioning: { label: "각도와 위치 선정", axis: "goalkeeping" },
  distribution: { label: "후방 배급", axis: "distribution" },
};

function profileFromSkills(player) {
  const current = normalizePlayer(player);
  const keys = Object.keys(getPlayerSkills(current.position));
  const ranked = keys.map((key) => ({ ...sampleDimensions[key], value: bounded(current[key], 70) }))
    .sort((first, second) => second.value - first.value);
  const strongest = ranked[0];
  const weakest = ranked.at(-1);
  if (strongest.value === weakest.value) {
    const keeper = current.position === "GK";
    return profile(
      trait("균형 잡힌 기본기", "입력한 능력치가 같아 여러 역할에 고르게 기여합니다.", { [keeper ? "goalkeeping" : "control"]: 1 }),
      trait("뚜렷한 특기 부족", "특정 능력이 필요한 매치업에서 이점을 얻기 위해 해당 항목을 훈련할 수 있습니다.", { [keeper ? "distribution" : "transition"]: -1 }),
    );
  }
  return profile(
    trait(strongest.label, "현재 능력치에서 가장 강한 항목이며 관련된 경기 상황에 보탬이 됩니다.", { [strongest.axis]: 2 }),
    trait(weakest.label, "다른 능력치에 비해 낮아 관련된 경기 상황에서 동료의 지원이 필요합니다.", { [weakest.axis]: -2 }),
  );
}

function addCustomTrait(entry, baseTraits, impact) {
  const label = typeof entry?.label === "string" ? entry.label.trim() : "";
  if (!label) return baseTraits;

  const effect = entry.effect;
  if (!Object.hasOwn(TRAIT_EFFECT_LABELS, effect)) {
    // A profile note leaves the existing skill-based simulation intact.
    return [trait(label, "직접 기록한 특징입니다.", {}), ...baseTraits];
  }
  const kind = impact > 0 ? "강점" : "약점";
  return [trait(label, `${TRAIT_EFFECT_LABELS[effect]}에 ${kind}으로 반영합니다.`, { [effect]: impact })];
}

export function getPlayerProfile(player) {
  const baseline = Object.hasOwn(profiles, player.id) ? profiles[player.id] : profileFromSkills(player);
  if (!player.customTraits) return baseline;

  return {
    strengths: addCustomTrait(player.customTraits.strength, baseline.strengths, 2),
    weaknesses: addCustomTrait(player.customTraits.weakness, baseline.weaknesses, -2),
  };
}
