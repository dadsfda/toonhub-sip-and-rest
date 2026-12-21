import {
  BuiltInCharacterId,
  CharacterId,
  CharacterPose,
  CharacterProfile,
  CustomCharacterMeta,
} from './types';

export const CHARACTER_POSES: CharacterPose[] = [
  'idle',
  'drinking',
  'resting',
  'celebrate',
  'waving',
];

export const POSE_LABELS: Record<CharacterPose, string> = {
  idle: '待机',
  drinking: '喝水',
  resting: '休息',
  celebrate: '庆祝',
  waving: '挥手',
};

export const CHARACTERS: CharacterProfile[] = [
  {
    id: 'bubble-chief',
    name: 'Bubble Chief',
    zhName: '泡泡队长',
    code: 'TOON-001',
    channel: 'CHANNEL 001',
    signal: 'ORANGE SIGNAL',
    src: './figurines/figurine-1.webp',
    poses: {
      idle: './figurines/bubble-chief/idle.webp',
      drinking: './figurines/bubble-chief/drinking.webp',
      resting: './figurines/bubble-chief/resting.webp',
      celebrate: './figurines/bubble-chief/celebrate.webp',
      waving: './figurines/bubble-chief/waving.webp',
    },
    bg: '#F4845F',
    bgDeep: '#D9643F',
    panel: '#F79B7F',
    accent: '#FFF0E8',
    roleTag: '专注与严格督导',
    focusQuote: '保持专注，但别忘了听我的信号补水！',
    waterQuote: '盯住你了，先喝一杯水再继续冲！',
    breakQuote: '够钟啦，离开屏幕活动一下肩膀！',
    celebrateQuote: '不错嘛，节奏稳得很！',
    strictQuote: '严格模式已锁定，倒计时归零前乖乖休息！',
  },
  {
    id: 'mint-scout',
    name: 'Mint Scout',
    zhName: '薄荷探险家',
    code: 'TOON-002',
    channel: 'CHANNEL 002',
    signal: 'MINT SIGNAL',
    src: './figurines/figurine-2.webp',
    poses: {
      idle: './figurines/mint-scout/idle.webp',
      drinking: './figurines/mint-scout/drinking.webp',
      resting: './figurines/mint-scout/resting.webp',
      celebrate: './figurines/mint-scout/celebrate.webp',
      waving: './figurines/mint-scout/waving.webp',
    },
    bg: '#6BBF7A',
    bgDeep: '#4B9B5B',
    panel: '#85CC92',
    accent: '#ECFAF0',
    roleTag: '舒展与达标向导',
    focusQuote: '轻轻松松保持节奏，今天也要元气满满~',
    waterQuote: '耶！补充一杯清凉水分，能量回满！',
    breakQuote: '起来伸个大懒腰，看看远处放松眼睛吧~',
    celebrateQuote: '太棒了！今日饮水目标 100% 达成！',
    strictQuote: '闭眼深呼吸，马上就能满血复活啦~',
  },
  {
    id: 'pink-signal',
    name: 'Pink Signal',
    zhName: '粉红电波',
    code: 'TOON-003',
    channel: 'CHANNEL 003',
    signal: 'PINK SIGNAL',
    src: './figurines/figurine-3.webp',
    poses: {
      idle: './figurines/pink-signal/idle.webp',
      drinking: './figurines/pink-signal/drinking.webp',
      resting: './figurines/pink-signal/resting.webp',
      celebrate: './figurines/pink-signal/celebrate.webp',
      waving: './figurines/pink-signal/waving.webp',
    },
    bg: '#E882B4',
    bgDeep: '#C95E93',
    panel: '#ED9DC4',
    accent: '#FFF0F7',
    roleTag: '打卡欢呼官',
    focusQuote: '每一次小打卡，我都在频道里为你欢呼！',
    waterQuote: '吨吨吨时间到！喝完我给你鼓掌~',
    breakQuote: '辛苦啦！先歇一小会儿，充个电再战~',
    celebrateQuote: '水分 +1！你今天也太自律了吧！',
    strictQuote: '嘘——现在是强制充电时间，好好休息哦~',
  },
  {
    id: 'sky-runner',
    name: 'Sky Runner',
    zhName: '天空领航员',
    code: 'TOON-004',
    channel: 'CHANNEL 004',
    signal: 'SKY SIGNAL',
    src: './figurines/figurine-4.webp',
    poses: {
      idle: './figurines/sky-runner/idle.webp',
      drinking: './figurines/sky-runner/drinking.webp',
      resting: './figurines/sky-runner/resting.webp',
      celebrate: './figurines/sky-runner/celebrate.webp',
      waving: './figurines/sky-runner/waving.webp',
    },
    bg: '#6EB5FF',
    bgDeep: '#448EE0',
    panel: '#8DC4FF',
    accent: '#EEF6FF',
    roleTag: '喝水突击手',
    focusQuote: '状态拉满！水润在线才能全速前进。',
    waterQuote: '就是你！现在立刻喝一口水 💧',
    breakQuote: '高速巡航也得进站补给，歇 5 分钟！',
    celebrateQuote: '补水到位，继续保持清爽航线！',
    strictQuote: '进站强制维护中，倒计时结束立刻出发！',
  },
];

export const CHARACTER_MAP: Record<BuiltInCharacterId, CharacterProfile> = CHARACTERS.reduce(
  (acc, c) => {
    acc[c.id as BuiltInCharacterId] = c;
    return acc;
  },
  {} as Record<BuiltInCharacterId, CharacterProfile>
);

export function isBuiltInCharacterId(id: string): id is BuiltInCharacterId {
  return id in CHARACTER_MAP;
}

export function buildCustomAssetUrl(characterId: string, filename: string): string {
  return `sip-asset://character/${encodeURIComponent(characterId)}/${encodeURIComponent(filename)}`;
}

export function deriveThemeColors(hex: string): {
  bg: string;
  bgDeep: string;
  panel: string;
  accent: string;
} {
  const valid = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#6EB5FF';
  const r = parseInt(valid.slice(1, 3), 16);
  const g = parseInt(valid.slice(3, 5), 16);
  const b = parseInt(valid.slice(5, 7), 16);
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const darken = (f: number) => `#${toHex(r * f)}${toHex(g * f)}${toHex(b * f)}`;
  const lighten = (f: number) =>
    `#${toHex(r + (255 - r) * f)}${toHex(g + (255 - g) * f)}${toHex(b + (255 - b) * f)}`;
  return {
    bg: valid.toUpperCase(),
    bgDeep: darken(0.76).toUpperCase(),
    panel: lighten(0.22).toUpperCase(),
    accent: lighten(0.88).toUpperCase(),
  };
}

export function buildCustomCharacterProfile(meta: CustomCharacterMeta): CharacterProfile {
  const poses: Partial<Record<CharacterPose, string>> = {};
  for (const pose of CHARACTER_POSES) {
    const file = meta.poses[pose];
    if (file) poses[pose] = buildCustomAssetUrl(meta.id, file);
  }
  const idleSrc = poses.idle ?? Object.values(poses)[0] ?? CHARACTERS[0].src;
  return {
    id: meta.id,
    name: meta.name || meta.zhName,
    zhName: meta.zhName,
    code: 'CUSTOM',
    channel: 'CUSTOM CHANNEL',
    signal: 'CUSTOM SIGNAL',
    src: idleSrc,
    poses,
    isCustom: true,
    bg: meta.bg,
    bgDeep: meta.bgDeep,
    panel: meta.panel,
    accent: meta.accent,
    roleTag: '自定义陪伴搭档',
    focusQuote: '今天也陪你保持好节奏！',
    waterQuote: '记得喝一口水，照顾好自己~',
    breakQuote: '忙了一阵子，歇一会儿放松一下吧！',
    celebrateQuote: '太棒啦，又完成一次打卡！',
    strictQuote: '现在是专注休息时间，倒计时结束见~',
  };
}

export function getAllCharacterProfiles(customCharacters: CustomCharacterMeta[] = []): CharacterProfile[] {
  return [...CHARACTERS, ...customCharacters.map(buildCustomCharacterProfile)];
}

export function getCharacterById(
  id: CharacterId,
  customCharacters: CustomCharacterMeta[] = []
): CharacterProfile {
  if (isBuiltInCharacterId(id)) {
    return CHARACTER_MAP[id];
  }
  const custom = customCharacters.find((c) => c.id === id);
  if (custom) {
    return buildCustomCharacterProfile(custom);
  }
  return CHARACTERS[0];
}

export function getCharacterPoseSrc(character: CharacterProfile, pose: CharacterPose): string {
  return character.poses?.[pose] ?? character.src;
}
