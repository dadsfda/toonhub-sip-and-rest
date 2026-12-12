import { CharacterId, CharacterProfile } from './types';

export const CHARACTERS: CharacterProfile[] = [
  {
    id: 'bubble-chief',
    name: 'Bubble Chief',
    zhName: '泡泡队长',
    code: 'TOON-001',
    channel: 'CHANNEL 001',
    signal: 'ORANGE SIGNAL',
    src: './figurines/figurine-1.webp',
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

export const CHARACTER_MAP: Record<CharacterId, CharacterProfile> = CHARACTERS.reduce(
  (acc, c) => {
    acc[c.id] = c;
    return acc;
  },
  {} as Record<CharacterId, CharacterProfile>
);

export function getCharacterById(id: CharacterId): CharacterProfile {
  return CHARACTER_MAP[id] ?? CHARACTERS[0];
}
