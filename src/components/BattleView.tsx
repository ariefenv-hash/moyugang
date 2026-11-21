import React, { useEffect, useRef, useState, useCallback } from 'react';
import { pickBlessings } from '../utils/blessingPick';
import {
  LevelConfig,
  UnitInstance,
  HeroInstance,
  Projectile,
  Particle,
  DamageNumber,
  ArmyCommand,
  UnitType,
  PlayerProgress,
  InkLotusTrap,
  SealStamp,
  CalligraphyCombo,
  ComboTier,
  WeatherEvent,
  BattleResultStats,
  BlessingDef,
  BlessingMults,
  InkDragon,
  InkTreasure,
  InkSplat,
  InkCorruptZone,
} from '../types/game';
import {
  UNIT_CONFIGS,
  HERO_INITIAL_STATS,
  WEATHER_EFFECTS,
  BLESSINGS,
} from '../data/gameData';
import { CanvasRenderer, detectLowEndDevice } from '../utils/canvasRenderer';
import { sound } from '../utils/audio';
import { GestureRecognizer, GestureResult, InkTint } from '../utils/gestureRecognizer';
import {
  recognizeChar,
  peekCharMatch,
  demoteCharGrade,
  CHAR_MAX_STROKES,
  CHAR_EARLY_COMMIT_SCORE,
  CharStrokePoint,
  CharMatchResult,
} from '../utils/charRecognizer';
import { setActiveWeapon, type WeaponId } from '../utils/weaponSystem';
import { ParticlePool } from '../utils/particlePool';
import { PauseOverlay } from './PauseOverlay';
import { BlessingModal } from './BlessingModal';
import bgInkMountains from '../assets/images/bg_ink_mountains_1791652099827.jpg';
import {
  Shield,
  Zap,
  Sparkles,
  Scroll,
  Sword,
  Crosshair,
  Music,
  Feather,
  Volume2,
  VolumeX,
  Flag,
  ChevronLeft,
  ArrowUp,
  Flame,
  CloudRain,
  CloudDrizzle,
  Snowflake,
  MoonStar,
  Wind,
  Moon,
  PenTool,
  HelpCircle,
  Pause,
  Infinity as InfinityIcon,
  X,
  Gem,
  Umbrella,
} from 'lucide-react';

/** 连墨段位表：连击越高，墨水与伤害双倍率同步提升（连招体验核心） */
const COMBO_TIERS: { min: number; tier: ComboTier; text: string; ink: number; dmg: number }[] = [
  { min: 45, tier: 'TRANSCEND', text: '翰墨通神', ink: 2.0, dmg: 1.35 },
  { min: 30, tier: 'DIVINE', text: '出神入化', ink: 1.6, dmg: 1.26 },
  { min: 20, tier: 'DRAGON', text: '笔走龙蛇', ink: 1.4, dmg: 1.18 },
  { min: 12, tier: 'FLOW', text: '行云流水', ink: 1.25, dmg: 1.12 },
  { min: 7, tier: 'PROGRESS', text: '渐入佳境', ink: 1.15, dmg: 1.08 },
  { min: 3, tier: 'ENTRY', text: '初窥门径', ink: 1.05, dmg: 1.04 },
];
const tierInfoFor = (count: number) => COMBO_TIERS.find((t) => count >= t.min);

/** 连墨段位墨色：段位越高，笔锋染色愈贵气（笔迹外晕承载段位色，指尖实时感知连击价值） */
const TIER_INK: Record<ComboTier, InkTint> = {
  NONE: { core: 'rgba(9, 9, 11, 0.92)', halo: 'rgba(56, 189, 248, 0.28)' },
  ENTRY: { core: 'rgba(9, 9, 11, 0.92)', halo: 'rgba(56, 189, 248, 0.3)' },
  PROGRESS: { core: 'rgba(13, 42, 51, 0.94)', halo: 'rgba(56, 189, 248, 0.36)' }, // 黛青
  FLOW: { core: 'rgba(11, 58, 67, 0.94)', halo: 'rgba(45, 212, 191, 0.4)' }, // 行云·青金
  DRAGON: { core: 'rgba(61, 17, 20, 0.94)', halo: 'rgba(248, 113, 113, 0.44)' }, // 笔走龙蛇·朱砂
  DIVINE: { core: 'rgba(42, 18, 64, 0.94)', halo: 'rgba(192, 132, 252, 0.46)' }, // 出神入化·紫金
  TRANSCEND: { core: 'rgba(58, 42, 8, 0.95)', halo: 'rgba(251, 191, 36, 0.52)' }, // 翰墨通神·鎏金
};
const inkTintFor = (tier: ComboTier): InkTint => TIER_INK[tier] ?? TIER_INK.NONE;
/** 无尽试炼·波次里程碑词库：每十波一演出（鈐金卷轴横幅 + 金砂粒子），词随波轮换 */
const WAVE_MILESTONES: Record<number, { title: string; verse: string }> = {
  10: { title: '十波 · 初澜既平', verse: '墨浪初歇，笔底微凉' },
  20: { title: '廿波 · 墨海听涛', verse: '长夜未央，涛声入砚' },
  30: { title: '卅波 · 长夜将阑', verse: '灯花挑尽，晓色在望' },
  40: { title: '卌波 · 星垂平野', verse: '星河低垂，阔野无声' },
  50: { title: '伍拾波 · 月涌江流', verse: '月涌大江，笔锋不眠' },
};
/** 六十波起通用词（卷极·问天） */
const WAVE_MILESTONE_LATE = { title: '卷极 · 问天', verse: '长夜无尽，问天不止' };

/** 字迹化灵：字诀成字后墨稿化作该字属性的灵韵飞散（色/流向/粒子形态） */
const CHAR_GHOST_FX: Record<
  string,
  { color: string; vx: number; vy: number; type: Particle['type'] }
> = {
  '之': { color: '#38bdf8', vx: 230, vy: -50, type: 'SLASH' },
  '山': { color: '#34d399', vx: 0, vy: -80, type: 'BAMBOO' },
  '火': { color: '#fbbf24', vx: 150, vy: -150, type: 'STAR' },
  '水': { color: '#2dd4bf', vx: 40, vy: 130, type: 'WATER_RIPPLE' },
  '川': { color: '#7dd3fc', vx: 300, vy: -20, type: 'WATER_RIPPLE' },
  '心': { color: '#4ade80', vx: 0, vy: -140, type: 'PETAL' },
  '王': { color: '#fcd34d', vx: 0, vy: -190, type: 'STAR' },
};

/** 字诀模式：已收笔画的墨稿预览（青晕 + 墨芯双描，停笔判定前可见所书之字）
 *  tint：连墨段位染色；alphaOverride：字迹化灵淡出时复用本函数绘制残稿 */
const drawCharStrokesPreview = (
  ctx: CanvasRenderingContext2D,
  strokes: CharStrokePoint[][],
  tint?: InkTint,
  alphaOverride?: number
) => {
  ctx.save();
  if (alphaOverride !== undefined) ctx.globalAlpha = alphaOverride;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
    ctx.strokeStyle = tint?.halo ?? 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 13;
    ctx.stroke();
    ctx.strokeStyle = tint?.core ?? 'rgba(9, 9, 11, 0.85)';
    ctx.lineWidth = 6.5;
    ctx.stroke();
  }
  ctx.restore();
};

// ===== 粒子对象池（Task 41）· 模块级单例：跨战斗复用，GC 压力趋平 =====
const particlePool = new ParticlePool();

/** 统一落笔：取池对象 → 字面量全量覆盖（tsc 保证必填齐备）→ 入册 */
function spawnParticle(list: Particle[], init: Particle): void {
  const p = particlePool.acquire();
  Object.assign(p, init);
  list.push(p);
}

interface BattleViewProps {
  level: LevelConfig;
  progress: PlayerProgress;
  onVictory: (stats: BattleResultStats) => void;
  onDefeat: (stats: BattleResultStats) => void;
  onExit: () => void;
  onRestart: () => void;
  onTutorialDone: () => void;
  /** 每日试炼：开局墨灵祝福（战斗开场静默生效，一条汇总 banner） */
  initialBlessings?: BlessingDef[];
}

export const BattleView: React.FC<BattleViewProps> = ({
  level,
  progress,
  onVictory,
  onDefeat,
  onExit,
  onRestart,
  onTutorialDone,
  initialBlessings,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /** 活动指针隔离：只处理起笔那根指针，第二指/掌缘不毁点集 */
  const activePointerIdRef = useRef<number | null>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  // 画布尺寸同步器：游戏循环每帧自检，防地址栏伸缩/旋转/分屏导致的位图与渲染器逻辑尺寸脱耦
  const syncCanvasSizeRef = useRef<(() => void) | null>(null);

  // Sound Mute State
  const [isMuted, setIsMuted] = useState(sound.getMuted());

  // 行云性能模式：30fps 节流 + 减特效（弱机/省电），持久化 + 低帧自动建议。
  // 画质档位优先级：玩家显式选择 > 设备内存/核数自动分档（deviceMemory≤4GB 或核≤4 → 行云）
  const [qualityLow, setQualityLowState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('ink_steel_quality');
      if (saved === 'low') return true;
      if (saved === 'high') return false;
    } catch {}
    return detectLowEndDevice();
  });
  const qualityLowRef = useRef(qualityLow);
  const [showPerfTip, setShowPerfTip] = useState(false);
  const perfTipShownRef = useRef(false);

  // 操控：全平台统一「挥毫手势」（点地漫步 / 点敌出剑 / 横竖提折画圆施法 / 字诀书字），
  // 虚拟摇杆已随三模式机制移除；桌面端 WASD + J/Q/W/E/R 键盘全程原生支持
  const [showGestureGuide, setShowGestureGuide] = useState(false);

  // ===== 高频游戏状态：真相源在 ref，节流同步到 state（避免每帧 setState 性能灾难） =====
  const [ink, setInk] = useState(level.initialInk);
  const inkRef = useRef(level.initialInk);
  const [armyCommand, setArmyCommandState] = useState<ArmyCommand>('ATTACK');
  const armyCommandRef = useRef<ArmyCommand>('ATTACK');
  const playerBaseHpRef = useRef(level.playerBaseHp + (progress.citadelUpgrades.baseHpLevel * 300));
  const [playerBaseHp, setPlayerBaseHp] = useState(playerBaseHpRef.current);
  const playerBaseMaxHpRef = useRef(level.playerBaseHp + (progress.citadelUpgrades.baseHpLevel * 300));
  const enemyBaseHpRef = useRef(level.enemyBaseHp);
  const [enemyBaseHp, setEnemyBaseHp] = useState(level.enemyBaseHp);
  const enemyBaseMaxHpRef = useRef(level.enemyBaseHp);
  const armyCountRef = useRef(0);
  const [armyCount, setArmyCount] = useState(0);
  const [maxArmy] = useState(25);

  // ===== 暂停系统 =====
  const isPausedRef = useRef(false);
  const [paused, setPaused] = useState(false);

  // ===== 战斗统计（击杀 / 最高连击） =====
  const statsRef = useRef({ kills: 0, maxCombo: 0 });

  // ===== 无尽试炼波次 =====
  const endlessWaveRef = useRef(1);
  const [endlessWave, setEndlessWave] = useState(1);

  // ===== 首战教学 =====
  const [showTutorial, setShowTutorial] = useState(
    !progress.tutorialDone && !level.endless && level.id === 1
  );

  // Hero Cooldowns（真相源 skillCdsRef）
  const skillCdsRef = useRef<{ [key: string]: number }>({
    dash_slash: 0,
    bamboo_shield: 0,
    starlight_barrage: 0,
    lotus_trap: 0,
    river_waves: 0,
    heart_heal: 0,
    ultimate_landscape: 0,
    ink_nova: 0,
    dragon_sweep: 0,
  });
  const [skillCds, setSkillCds] = useState<{ [key: string]: number }>(skillCdsRef.current);
  const heroEnergyRef = useRef(60);
  const [heroEnergy, setHeroEnergy] = useState(60);
  const [heroHp, setHeroHp] = useState(HERO_INITIAL_STATS.maxHp);
  const [heroMaxHp] = useState(
    HERO_INITIAL_STATS.maxHp + (progress.heroUpgrades.hpLevel * 60)
  );
  const [heroReviving, setHeroReviving] = useState(false);
  const [heroReviveTimer, setHeroReviveTimer] = useState(0);

  // ===== 战况 HUD（随节流同步）：波次进度/场上敌情/用时/双方基地/护盾/文思段数 =====
  const [battleHud, setBattleHud] = useState({
    waveDone: 0,
    waveTotal: 0,
    enemyCount: 0,
    timeSec: 0,
    playerBasePct: 100,
    enemyBasePct: 100,
    shieldHp: 0,
    charChainN: 0,
  });

  // Calligraphy Combo state（真相源 comboRef，命中时即时同步，衰减走节流）
  const comboRef = useRef<CalligraphyCombo>({
    count: 0,
    tier: 'NONE',
    timer: 0,
    maxTimer: 2.8,
    ratingText: '',
    inkBonusMultiplier: 1.0,
    dmgMult: 1.0,
  });
  const [combo, setCombo] = useState<CalligraphyCombo>(comboRef.current);

  // ===== 衔招系统：普攻命中后 1.1s 内接技能 → 增伤 22%（真相源 lastMeleeHitAtRef） =====
  const lastMeleeHitAtRef = useRef(-999);
  const [chainReady, setChainReady] = useState(false);
  const chainTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ===== 字诀文思连段：8s 内连续写中 → 每段 +10% 增伤（至多 +30%） =====
  const charChainRef = useRef({ count: 0, lastAt: -999 });

  // Dynamic Weather Event（真相源 weatherRef）
  const weatherRef = useRef<WeatherEvent | null>(null);
  const [activeWeather, setActiveWeather] = useState<WeatherEvent | null>(null);

  // ===== 墨灵祝福（Roguelike 三选一，可叠加） =====
  const activeBlessingsRef = useRef<Record<string, number>>({});
  const [ownedBlessings, setOwnedBlessings] = useState<Record<string, number>>({});
  const blessingMultsRef = useRef<BlessingMults>({
    attack: 1,
    speed: 1,
    hp: 1,
    inkGain: 1,
    energyGain: 1,
    comboTimer: 1,
    cooldown: 1,
  });
  const [blessingOffer, setBlessingOffer] = useState<BlessingDef[] | null>(null);
  const blessingOfferRef = useRef<BlessingDef[] | null>(null);
  const nextBlessingTimeRef = useRef(45);
  const citadelRegenRef = useRef(0);

  // ===== 文房四宝收集 =====
  const TREASURE_KINDS: InkTreasure['kind'][] = ['BRUSH', 'INK', 'PAPER', 'STONE'];
  const TREASURE_CHAR: Record<InkTreasure['kind'], string> = {
    BRUSH: '笔',
    INK: '墨',
    PAPER: '纸',
    STONE: '砚',
  };
  const treasuresRef = useRef<InkTreasure[]>([]);
  const collectedTreasuresRef = useRef<Record<InkTreasure['kind'], boolean>>({
    BRUSH: false,
    INK: false,
    PAPER: false,
    STONE: false,
  });
  const [treasureCollected, setTreasureCollected] = useState<Record<InkTreasure['kind'], boolean>>({
    BRUSH: false,
    INK: false,
    PAPER: false,
    STONE: false,
  });

  // ===== 墨龙卷（高连击奖励） =====
  const inkDragonsRef = useRef<InkDragon[]>([]);
  const dragonComboMarkRef = useRef(0);
  const dragonCdRef = useRef(0);

  // ===== 墨滞时刻（残血子弹时间，每场一次） =====
  const INK_SLOW_DURATION = 3.0;
  const inkSlowUsedRef = useRef(false);
  const inkSlowTimerRef = useRef(0);
  const [inkSlowLeft, setInkSlowLeft] = useState(0);

  // Stage announcement / verse banner
  const [stageBanner, setStageBanner] = useState<string | null>(level.poeticVerse);
  const [bossAnnounced, setBossAnnounced] = useState(false);
  // ===== 无尽试炼·波次里程碑（每十波鈐金卷轴演出，seq 序号防陈旧清除） =====
  const [waveMilestone, setWaveMilestone] = useState<{
    wave: number;
    title: string;
    verse: string;
    seq: number;
  } | null>(null);
  const waveMilestoneSeqRef = useRef(0);

  // ===== 开战卷首语：本折剧情引言，8s 后自散（配合 stageBanner 诗签共同演出） =====
  const [storyHead, setStoryHead] = useState<string | null>(level.storyIntro ?? null);
  useEffect(() => {
    if (!storyHead) return;
    const tm = setTimeout(() => setStoryHead(null), 8000);
    return () => clearTimeout(tm);
  }, [storyHead]);

  // Recent Recognized Calligraphy Gesture Badge (e.g. 「横 · 断水东流」)
  const [gestureBadge, setGestureBadge] = useState<{ text: string; sub: string; seq: number } | null>(null);
  /** 徽章序号：每次点亮自增，清除时按序号比对——彻底根治「行」「周」等文案与手势名不一致导致的永不清散 */
  const gestureBadgeSeqRef = useRef(0);

  // ===== 字诀（汉字识别手势）：逐笔集字，停笔自动判定，朱印评级定威力 =====
  // 分屏时代（上区书符/下区行止）：起笔分区直接决定识别管线，不再需要全局模式开关
  const charStrokesRef = useRef<CharStrokePoint[][]>([]);
  const charCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [charStrokeCount, setCharStrokeCount] = useState(0);
  const [charHint, setCharHint] = useState<{ text: string; sub: string } | null>(null);

  // ===== 字迹化灵：成字墨稿化作灵韵飞散（世界锚定：记录起笔时镜头，镜头移动字迹不飘屏） =====
  const charGhostRef = useRef<{
    strokes: CharStrokePoint[][];
    /** 扁平笔画点序（沿写序发射灵韵粒子用） */
    flatPts: { x: number; y: number }[];
    bornAt: number;
    camX0: number;
    tint: InkTint;
    fx: { color: string; vx: number; vy: number; type: Particle['type'] };
    /** 粒子发射游标：沿写序自起笔向收笔燃尽 */
    emitCursor: number;
    totalPoints: number;
  } | null>(null);

  // ===== 地面墨渍贴花（击杀/重击飞溅痕迹） =====
  const inkSplatsRef = useRef<InkSplat[]>([]);

  // ===== 蚀痕污染带（蚀文咒师咒弹落点：污染书符笔迹，正字临痕可驱） =====
  const corruptZonesRef = useRef<InkCorruptZone[]>([]);
  const corruptHintShownRef = useRef(false);
  /** 单笔污染采点/总采点（收笔汇入整字，蚀痕剥级结算用） */
  const strokePollutedRef = useRef(0);
  const strokeTotalRef = useRef(0);
  /** 整字累计污染采点/总采点（commit 后清零） */
  const charPollutedAccRef = useRef(0);
  const charTotalAccRef = useRef(0);

  // 2.5D Arena Geometry
  const WORLD_WIDTH = 2600;
  const LANE_MIN_Y = useRef(390);
  const LANE_MAX_Y = useRef(520);
  const viewWRef = useRef(1280);
  const viewHRef = useRef(720);
  const cameraX = useRef(0);

  // level 快照：game loop 依赖数组清空后，内部改读 levelRef
  const levelRef = useRef(level);
  levelRef.current = level;

  // ===== 可靠清理的 setTimeout 登记（卸载后不再执行，防泄漏） =====
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const safeTimeout = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timeoutsRef.current.delete(id);
      fn();
    }, ms);
    timeoutsRef.current.add(id);
    return id;
  }, []);

  /** 点亮手势徽章（序号自增，到时按序号清除——文案与手势名不一致也能正确消散） */
  const flashGestureBadge = useCallback(
    (text: string, sub: string, ms = 1800) => {
      const seq = ++gestureBadgeSeqRef.current;
      setGestureBadge({ text, sub, seq });
      safeTimeout(
        () => setGestureBadge((prev) => (prev?.seq === seq ? null : prev)),
        ms
      );
    },
    [safeTimeout]
  );

  // ===== 升级效果实装：冷却缩短（每级 -8%，上限5级）与风雅领域共鸣增幅 =====
  const cdMult = Math.max(0.6, 1 - progress.heroUpgrades.cooldownLevel * 0.08);
  const resonanceMult = 1 + progress.heroUpgrades.resonanceLevel * 0.12;

  // 技能冷却设置（统一应用冷却缩短加成：研习等级 + 祝福笔势如虹）
  const applySkillCd = useCallback(
    (key: string, baseCd: number) => {
      skillCdsRef.current[key] =
        baseCd * cdMult * blessingMultsRef.current.cooldown;
    },
    [cdMult]
  );

  // 屏幕震动 / Hit Stop 触发器（供非 React 闭包调用）
  const triggerShakeRef = useRef<(i: number, d?: number) => void>(() => {});
  const triggerHitStopRef = useRef<(d?: number) => void>(() => {});

  // Screen Shake & Hitstop Refs
  const screenShakeRef = useRef({ x: 0, y: 0, intensity: 0, duration: 0 });
  const hitStopTimerRef = useRef(0);

  // Unified Gesture Recognizer Ref
  const gestureRecognizer = useRef(new GestureRecognizer());

  // Keyboard keys pressed tracking (Preserved for PC experience)
  const keysPressed = useRef<{ [key: string]: boolean }>({});

  // Target navigation destination for Tap-to-move
  const heroTargetMove = useRef<{ x: number; y: number } | null>(null);

  // #10 施法缓冲：结印（SKILL_）期间的手势暂存队列，收势回位后自动补发
  //（有效期按游戏时间计，暂停自动顺延；过期作废防陈旧指令）
  const GESTURE_BUFFER_SEC = 0.8;
  const pendingGestureRef = useRef<{ gesture: GestureResult; expiresAt: number } | null>(null);

  // ===== 上下分区操控：偏上「书符区」画字施法，下方「行止区」点地移形/拖动引路 =====
  // 分区线取视口高 56% 处：上区只出招不出行（画字/划手势绝不带跑角色），
  // 下区点地漫步、拖动引路、点敌出剑（移动泳道本就在屏幕底部泳道带，天然吻合）
  const CAST_ZONE_RATIO = 0.56;
  const strokeZoneRef = useRef<'CAST' | 'ACT'>('ACT');
  /** 起笔指针类型：触摸端点煞容差放宽（手指轻点天然带滑移） */
  const activePointerTypeRef = useRef<'mouse' | 'touch' | 'pen'>('mouse');
  const castZoneHintShownRef = useRef(false);

  // Core Simulation Entities Refs
  const heroRef = useRef<HeroInstance>({
    x: 240,
    y: 450,
    altitudeZ: 0,
    vz: 0,
    hp: HERO_INITIAL_STATS.maxHp + (progress.heroUpgrades.hpLevel * 60),
    maxHp: HERO_INITIAL_STATS.maxHp + (progress.heroUpgrades.hpLevel * 60),
    energy: 60,
    maxEnergy: 100,
    attack: HERO_INITIAL_STATS.attack + (progress.heroUpgrades.attackLevel * 10),
    speed: HERO_INITIAL_STATS.speed,
    facing: 1,
    state: 'IDLE',
    stateTime: 0,
    isInvulnerable: false,
    shieldHp: 0,
    shieldTimer: 0,
    reviveTimer: 0,
    comboIndex: 0,
    comboResetTimer: 0,
    isGrounded: true,
    capeSegments: [],
    flinchTimer: 0,
  });

  // ===== 双武器系统：青霜剑 ⇄ 青罗伞（V 键 / HUD 按钮实时切换，偏好持久化） =====
  const [weaponId, setWeaponIdState] = useState<WeaponId>(() => {
    return localStorage.getItem('ink_steel_weapon') === 'QINGLUO_SAN'
      ? 'QINGLUO_SAN'
      : 'QINGSHUANG_JIAN';
  });
  const weaponIdRef = useRef<WeaponId>(weaponId);
  const toggleWeapon = useCallback(() => {
    const next: WeaponId =
      weaponIdRef.current === 'QINGSHUANG_JIAN' ? 'QINGLUO_SAN' : 'QINGSHUANG_JIAN';
    weaponIdRef.current = next;
    setWeaponIdState(next);
    setActiveWeapon(next);
    localStorage.setItem('ink_steel_weapon', next);
    // 青罗伞轻捷：移速 +7%
    const hero = heroRef.current;
    if (hero.state !== 'DEAD') {
      hero.speed = Math.round(HERO_INITIAL_STATS.speed * (next === 'QINGLUO_SAN' ? 1.07 : 1));
    }
    flashGestureBadge(
      next === 'QINGLUO_SAN' ? '「伞」' : '「剑」',
      next === 'QINGLUO_SAN' ? '青罗伞 · 一伞烟雨' : '墨锋青霜 · 剑气纵横',
      1600
    );
    sound.playPluck(next === 'QINGLUO_SAN' ? 880 : 659.25, 0.5);
    triggerHaptic(15);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeTimeout]);

  // 挂载时同步持久化偏好至渲染器
  useEffect(() => {
    setActiveWeapon(weaponId);
    if (weaponId === 'QINGLUO_SAN') {
      heroRef.current.speed = Math.round(HERO_INITIAL_STATS.speed * 1.07);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unitsRef = useRef<UnitInstance[]>([]);
  const lotusTrapsRef = useRef<InkLotusTrap[]>([]);
  const projectilesRef = useRef<Projectile[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const damageNumbersRef = useRef<DamageNumber[]>([]);
  const sealStampsRef = useRef<SealStamp[]>([]);
  const wellsRef = useRef([
    { x: 550, y: 440, inkRemaining: 9999 },
    { x: 1100, y: 460, inkRemaining: 9999 },
    { x: 1750, y: 430, inkRemaining: 9999 },
  ]);

  const gameTimeRef = useRef(0);
  const lastTimeRef = useRef(performance.now());
  const spawnedWavesRef = useRef<Set<number>>(new Set());
  const nextEnemyWaveTimeRef = useRef(level.enemyWaveInterval);
  // 游戏时间错峰落兵队列（P0-4 修复：替代真实时间 safeTimeout——
  // 暂停/凝滞时 at 与 now 一同冻结，不再出现「暂停期间敌兵凭空出现」的时序不一致）
  const pendingSpawnsRef = useRef<
    Array<{
      at: number;
      type: UnitType;
      isEnemy: boolean;
      x: number;
      y?: number;
      isBoss?: boolean;
      diff?: number;
    }>
  >([]);
  const nextWeatherEventTimeRef = useRef(25);
  const isGameOverRef = useRef(false);
  const bossSpawnedRef = useRef(false);

  // Trigger Screen Shake
  const triggerShake = (intensity: number, duration: number = 0.2) => {
    screenShakeRef.current = {
      x: (Math.random() - 0.5) * intensity,
      y: (Math.random() - 0.5) * intensity,
      intensity,
      duration,
    };
  };
  triggerShakeRef.current = triggerShake;

  // Trigger Hit Stop
  const triggerHitStop = (duration: number = 0.04) => {
    hitStopTimerRef.current = duration;
  };
  triggerHitStopRef.current = triggerHitStop;

  // ===== 暂停切换（祝福三选一凝滞期间不可打断） =====
  const togglePause = useCallback(() => {
    if (isGameOverRef.current || blessingOfferRef.current) return;
    isPausedRef.current = !isPausedRef.current;
    setPaused(isPausedRef.current);
  }, []);

  const setArmyCommand = useCallback((cmd: ArmyCommand) => {
    armyCommandRef.current = cmd;
    setArmyCommandState(cmd);
  }, []);

  // Add Calligraphy Stamp on Critical Hits
  const triggerSealStamp = (x: number, y: number, text: string = '绝') => {
    sound.playStampSeal();
    sealStampsRef.current.push({
      id: `seal_${Math.random()}`,
      x,
      y,
      text,
      color: '#ef4444',
      alpha: 1,
      scale: 1.25,
      life: 0.8,
      maxLife: 0.8,
    });
  };

  // Dismiss stage banner
  useEffect(() => {
    const timer = safeTimeout(() => {
      setStageBanner(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [safeTimeout]);

  // Keyboard Event Listeners (PC experience fully preserved)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const code = e.key.toLowerCase();
      keysPressed.current[code] = true;

      // ESC / P 暂停切换
      if (code === 'escape' || code === 'p') {
        e.preventDefault();
        togglePause();
        return;
      }

      // 暂停时忽略操作键
      if (isPausedRef.current) return;

      // Reset auto-pathing if keyboard input is received
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(code)) {
        heroTargetMove.current = null;
      }

      if (code === 'j') {
        triggerHeroAttack();
      } else if (code === ' ' || e.code === 'Space') {
        e.preventDefault();
        triggerHeroJump();
      } else if (code === 'q' || code === 'k') {
        triggerSkillDashSlash();
      } else if (code === 'l') {
        triggerSkillBambooShield();
      } else if (code === 'e' || code === 'u') {
        triggerSkillStarlightBarrage();
      } else if (code === 't' || code === 'o') {
        triggerSkillInkLotus();
      } else if (code === 'r' || code === 'i') {
        triggerSkillUltimate();
      } else if (code === 'g') {
        triggerSkillInkNova();
      } else if (code === 'h') {
        triggerSkillDragonSweep();
      } else if (code === 'c') {
        // 分屏书写时代：C 键转义为「清纸」——废弃写坏的笔画重写
        clearCharStrokes();
      } else if (code === 'v') {
        toggleWeapon();
      } else if (code === '1') {
        setArmyCommand('DEFEND');
      } else if (code === '2') {
        setArmyCommand('HOLD');
      } else if (code === '3') {
        setArmyCommand('FOLLOW_HERO');
      } else if (code === '4') {
        setArmyCommand('ATTACK');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysPressed.current[e.key.toLowerCase()] = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  // Setup Canvas and Renderer（含 devicePixelRatio 高分屏适配）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const handleResize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      // HUD 细描边用真实 DPR（不截断）：CSS 侧按 1px/dpr 折算发丝线宽度，
      // 使 1px 描边在高分屏精确对齐设备像素网格（消除半像素发虚）
      const rawDpr = window.devicePixelRatio || 1;
      document.documentElement.style.setProperty('--dpr', String(Math.round(rawDpr * 100) / 100));
      const logicalW = parent.clientWidth;
      const logicalH = parent.clientHeight;
      if (logicalW <= 0 || logicalH <= 0) return; // 布局未就绪时跳过，防脏尺寸入侵
      canvas.width = Math.round(logicalW * dpr);
      canvas.height = Math.round(logicalH * dpr);
      viewWRef.current = logicalW;
      viewHRef.current = logicalH;
      LANE_MIN_Y.current = logicalH - 180;
      LANE_MAX_Y.current = logicalH - 60;
      heroRef.current.y = (LANE_MIN_Y.current + LANE_MAX_Y.current) * 0.5;

      if (rendererRef.current) {
        rendererRef.current.resize(logicalW, logicalH, dpr);
      }
    };

    syncCanvasSizeRef.current = handleResize;
    handleResize();
    window.addEventListener('resize', handleResize);
    // 移动浏览器地址栏伸缩/旋转常不触发 window resize，补挂可视视口监听
    window.visualViewport?.addEventListener('resize', handleResize);

    rendererRef.current = new CanvasRenderer(
      ctx,
      viewWRef.current,
      viewHRef.current,
      bgInkMountains
    );
    // 【关键修复】构造后立即告知 dpr：此前 resize 仅在 window resize 事件中调用，
    // 首次 handleResize 时渲染器尚未存在 → dpr 永久为 1 → 高分屏只绘入位图左上 1/4，
    // 清屏区外被画卷每帧 0.25 alpha 叠印成鬼影亮画（真机半屏割裂根因）
    rendererRef.current.resize(
      viewWRef.current,
      viewHRef.current,
      Math.min(2, Math.max(1, window.devicePixelRatio || 1))
    );
    rendererRef.current.setQualityLow(qualityLowRef.current);

    // Initial units
    spawnUnit('SCRIBE', false, 140, LANE_MIN_Y.current + 30);
    spawnUnit('SWORD', false, 180, LANE_MIN_Y.current + 60);

    // 卸载清理：超时登记 + BGM 停止
    return () => {
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      syncCanvasSizeRef.current = null;
      timeoutsRef.current.forEach((id) => clearTimeout(id));
      timeoutsRef.current.clear();
      sound.stopBGM();
    };
  }, []);

  // 行云模式切换（同步渲染器 + 持久化）
  const toggleQuality = useCallback(() => {
    setQualityLowState((prev) => {
      const next = !prev;
      qualityLowRef.current = next;
      try { localStorage.setItem('ink_steel_quality', next ? 'low' : 'high'); } catch {}
      rendererRef.current?.setQualityLow(next);
      if (next) { setShowPerfTip(false); perfTipShownRef.current = true; }
      return next;
    });
  }, []);

  // Helper to spawn unit with 2.5D lane depth
  const spawnUnit = useCallback(
    (
      type: UnitType,
      isEnemy: boolean,
      spawnX: number,
      customY?: number,
      isBoss: boolean = false,
      statScale: number = 1
    ) => {
      const config = UNIT_CONFIGS[type];
      const upgradeBonus = !isEnemy && progress.unitUpgrades[type] ? progress.unitUpgrades[type]! * 0.15 : 0;
      const laneY =
        customY ||
        LANE_MIN_Y.current + Math.random() * (LANE_MAX_Y.current - LANE_MIN_Y.current);

      const bossBase = isBoss && levelRef.current.boss ? levelRef.current.boss : null;
      // 祝福加成：仅友军享受剑气纵横（攻击）/墨甲如山（生命）乘数
      const blMult = blessingMultsRef.current;
      // 每日试炼词缀：敌军攻/血系数（非每日关卡恒为 1）
      const lvEnemyHp = isEnemy ? levelRef.current.enemyHpMult ?? 1 : 1;
      const lvEnemyAtk = isEnemy ? levelRef.current.enemyAtkMult ?? 1 : 1;
      const newUnit: UnitInstance = {
        id: `unit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        type,
        isEnemy,
        x: spawnX,
        y: laneY,
        altitudeZ: 0,
        vz: 0,
        hp: bossBase
          ? Math.round(bossBase.hp * statScale * lvEnemyHp)
          : Math.round(config.maxHp * (1 + upgradeBonus) * statScale * lvEnemyHp * (!isEnemy ? blMult.hp : 1)),
        maxHp: bossBase
          ? Math.round(bossBase.hp * statScale * lvEnemyHp)
          : Math.round(config.maxHp * (1 + upgradeBonus) * statScale * lvEnemyHp * (!isEnemy ? blMult.hp : 1)),
        attack: bossBase
          ? Math.round(bossBase.attack * statScale * lvEnemyAtk)
          : Math.round(config.attack * (1 + upgradeBonus) * statScale * lvEnemyAtk * (!isEnemy ? blMult.attack : 1)),
        attackRange: config.attackRange,
        attackCooldown: 0,
        speed: bossBase ? bossBase.speed : config.speed,
        facing: isEnemy ? -1 : 1,
        state: 'WALK',
        stateTime: 0,
        carriedInk: 0,
        limbPhase: Math.random() * Math.PI,
        capeWave: [0, 0, 0],
        flinchTimer: 0,
        isBoss,
        enraged: false,
        ...(type === 'PUPPET' && isEnemy
          ? {
              // 锁纹墨甲（Task 46）：甲值随波次难度缩放，入场即覆甲
              runeArmorMax: Math.round(150 * statScale),
              runeArmorHp: Math.round(150 * statScale),
              runeArmorRegenCd: 0,
            }
          : {}),
      };

      unitsRef.current.push(newUnit);
      if (!isEnemy) {
        sound.playPluck(523.25, 0.4);
      }
    },
    [progress]
  );

  // Trigger Recruit Unit
  const recruitUnit = (type: UnitType) => {
    const config = UNIT_CONFIGS[type];
    if (inkRef.current < config.cost) return;
    const currentAllies = unitsRef.current.filter((u) => !u.isEnemy).length;
    if (currentAllies >= maxArmy) return;

    inkRef.current -= config.cost;
    setInk(inkRef.current);
    spawnUnit(type, false, 130 + Math.random() * 40);
  };

  // 触觉反馈（移动端震动，桌面端无害跳过）
  const triggerHaptic = (pattern: number | number[]) => {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(pattern);
      }
    } catch {}
  };

  // ===== 波次里程碑演出：鈐金卷轴横幅 + 金砂粒子（低配机裁剪粒子，横幅保留） =====
  const fireWaveMilestone = (waveNo: number) => {
    const info = WAVE_MILESTONES[waveNo] ?? WAVE_MILESTONE_LATE;
    const seq = ++waveMilestoneSeqRef.current;
    setWaveMilestone({ wave: waveNo, title: info.title, verse: info.verse, seq });
    safeTimeout(
      () => setWaveMilestone((prev) => (prev?.seq === seq ? null : prev)),
      3000
    );
    sound.playPluck(1046.5, 0.6);
    triggerHaptic([18, 60, 18]);
    if (!qualityLowRef.current) {
      const hero = heroRef.current;
      for (let i = 0; i < 26; i++) {
        spawnParticle(particlesRef.current, {
          id: `p_milestone_${seq}_${i}`,
          x: hero.x + (Math.random() - 0.5) * 90,
          y: hero.y - 20 - Math.random() * 60,
          altitudeZ: 30 + Math.random() * 70,
          vx: (Math.random() - 0.5) * 160,
          vy: -60 - Math.random() * 90,
          vz: 40 + Math.random() * 80,
          color: i % 4 === 0 ? '#fde68a' : '#fbbf24',
          size: Math.random() * 2.4 + 1.2,
          alpha: 1,
          life: 0.9,
          maxLife: 0.9,
          type: 'STAR',
        });
      }
    }
  };

  // 墨龙卷：连墨达「翰墨通神」（45）时自动召唤，横扫战场（内置冷却防频繁）
  const spawnInkDragon = () => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD') return;
    const dir = hero.facing;
    inkDragonsRef.current.push({
      id: `dragon_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      x: hero.x + dir * 60,
      y: hero.y,
      vx: dir * 520,
      life: 2.4,
      maxLife: 2.4,
      hitIds: new Set(),
    });
    sound.playUltimate();
    triggerShake(10, 0.4);
    triggerSealStamp(hero.x + dir * 130, hero.y - 60, '龍');
    setStageBanner('墨龙卷 · 笔走龙蛇，横扫千军！');
    safeTimeout(() => setStageBanner(null), 2600);
    triggerHaptic(40);
  };

  // 地面墨渍：击杀/重击飞溅留痕（上限 26 张，超出移除最旧）
  const spawnInkSplat = (x: number, y: number, r: number) => {
    const splats = inkSplatsRef.current;
    splats.push({
      id: `splat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      x,
      y,
      r,
      seed: Math.random() * Math.PI * 2,
      life: 5,
      maxLife: 5,
    });
    if (splats.length > 26) splats.splice(0, splats.length - 26);
  };

  // 蚀痕落地：咒弹落点升腾污染带（上限 4 处，最旧者先散）
  const spawnCorruptZone = (x: number, y: number, r: number = 48) => {
    const zones = corruptZonesRef.current;
    zones.push({
      id: `corrupt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      x,
      y,
      r,
      seed: Math.random() * Math.PI * 2,
      life: 9,
      maxLife: 9,
    });
    if (zones.length > 4) zones.splice(0, zones.length - 4);
    // 落咒演出：紫黑墨尘自地缝翻起
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      spawnParticle(particlesRef.current, {
        id: `p_corrupt_${Date.now()}_${i}`,
        x: x + Math.cos(a) * 14,
        y: y + Math.sin(a) * 6,
        altitudeZ: 4,
        vx: Math.cos(a) * 46,
        vy: Math.sin(a) * 20,
        vz: 60 + Math.random() * 70,
        color: '#7c3aed',
        size: 2.2 + Math.random() * 2,
        alpha: 0.85,
        life: 0.7,
        maxLife: 0.7,
        type: 'SMOKE',
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 6,
      });
    }
    sound.playPluck(146.83, 0.45);
  };

  // ===== 字诀助手：收笔判定 / 技能投射（分屏时代：上区即纸，无模式开关） =====
  // 字诀收笔判定：停笔 550ms 自动识别（集满笔画数则立即判定）——笔间自然停顿实测约 300-500ms，550ms 不拆字
  const commitCharStrokes = () => {
    if (charCommitTimerRef.current) {
      clearTimeout(charCommitTimerRef.current);
      charCommitTimerRef.current = null;
    }
    const strokes = charStrokesRef.current;
    charStrokesRef.current = [];
    setCharStrokeCount(0);

    if (heroRef.current.state === 'DEAD') return;
    const match = recognizeChar({ strokes });
    // 蚀痕剥级占比先行结算并清零（不随成败分支遗漏）
    const corruptRatio =
      charTotalAccRef.current > 0
        ? charPollutedAccRef.current / charTotalAccRef.current
        : 0;
    const demoteLevels = corruptRatio >= 0.55 ? 2 : corruptRatio >= 0.25 ? 1 : 0;
    charPollutedAccRef.current = 0;
    charTotalAccRef.current = 0;
    if (!match) {
      sound.playCharFail();
      // 墨渍引导：足够接近某字时提示「近『X』形」，帮助玩家修正
      const near = peekCharMatch({ strokes });
      setCharHint({
        text: '墨渍',
        sub:
          near && near.rawScore <= 0.16
            ? `未成字 · 近「${near.char}」形 · 七诀：之 山 火 水 川 心 王`
            : '未成字 · 七诀：之 山 火 水 川 心 王',
      });
      safeTimeout(() => setCharHint((prev) => (prev?.text === '墨渍' ? null : prev)), 1500);
      return;
    }

    // 蚀痕剥级：触底保留能品，威力/文思收益必损；剥级时在提示中明示因果
    const finalMatch = demoteCharGrade(match, demoteLevels);
    const corrodeNote =
      demoteLevels > 0
        ? ` · 蚀痕剥级（污染${Math.round(corruptRatio * 100)}%）`
        : '';

    sound.playCharCast(finalMatch.grade);
    triggerHaptic(finalMatch.grade === 'SHEN' ? [20, 30, 20] : 20);
    triggerSealStamp(heroRef.current.x, heroRef.current.y - 72, finalMatch.char);

    // 正字驱蚀：成字笔迹所覆之蚀痕尽数消散（以书代战，化咒为净）
    if (corruptZonesRef.current.length > 0) {
      const strokeXs: number[] = [];
      for (const s of strokes) for (const p of s) strokeXs.push(p.x + cameraX.current);
      if (strokeXs.length > 0) {
        const minX = Math.min(...strokeXs) - 24;
        const maxX = Math.max(...strokeXs) + 24;
        const before = corruptZonesRef.current.length;
        const purged = corruptZonesRef.current.filter((z) => {
          const touched = z.x + z.r >= minX && z.x - z.r <= maxX;
          if (touched) {
            for (let i = 0; i < 8; i++) {
              spawnParticle(particlesRef.current, {
                id: `p_purge_${Date.now()}_${i}`,
                x: z.x + (Math.random() - 0.5) * z.r,
                y: z.y + (Math.random() - 0.5) * z.r * 0.5,
                altitudeZ: 6,
                vx: (Math.random() - 0.5) * 40,
                vy: (Math.random() - 0.5) * 16,
                vz: 90 + Math.random() * 80,
                color: '#fcd34d',
                size: 1.8 + Math.random() * 1.6,
                alpha: 0.9,
                life: 0.6,
                maxLife: 0.6,
                type: 'STAR',
              });
            }
          }
          return !touched;
        });
        corruptZonesRef.current = purged;
        if (purged.length < before) {
          sound.playPluck(659.25, 0.4);
          flashGestureBadge('「净」', '正字驱蚀 · 蚀痕消散');
        }
      }
    }

    // 字迹化灵：成字墨稿不即散，化作该字属性的灵韵（0.95s 内沿写序燃尽飞散，世界锚定）
    const ghostFx = CHAR_GHOST_FX[finalMatch.char];
    if (ghostFx) {
      const flatPts: { x: number; y: number }[] = [];
      for (const s of strokes) {
        for (const p of s) flatPts.push({ x: p.x, y: p.y });
      }
      charGhostRef.current = {
        strokes: strokes.map((s) => s.map((p) => ({ x: p.x, y: p.y }))),
        flatPts,
        bornAt: performance.now(),
        camX0: cameraX.current,
        tint: inkTintFor(comboRef.current.tier),
        fx: ghostFx,
        emitCursor: 0,
        totalPoints: flatPts.length,
      };
    }

    // 文思连段：8s 内连续写中 → 每段 +10% 增伤（至多 +30%），连写流玩家额外受益
    const nowT = gameTimeRef.current;
    const cc = charChainRef.current;
    cc.count = nowT - cc.lastAt <= 8 ? cc.count + 1 : 1;
    cc.lastAt = nowT;
    const chainBonus = Math.min(0.3, (cc.count - 1) * 0.1);

    setCharHint({
      text: `「${finalMatch.char}」`,
      sub:
        cc.count >= 2
          ? `${finalMatch.gradeText} · ${finalMatch.name}（${finalMatch.poetic}）· 文思${cc.count}段 增伤+${Math.round(chainBonus * 100)}%${corrodeNote}`
          : `${finalMatch.gradeText} · ${finalMatch.name}（${finalMatch.poetic}）${corrodeNote}`,
    });
    safeTimeout(
      () => setCharHint((prev) => (prev?.text === `「${finalMatch.char}」` ? null : prev)),
      2400
    );
    castCharAbility(finalMatch, chainBonus);
  };

  const scheduleCharCommit = () => {
    if (charCommitTimerRef.current) clearTimeout(charCommitTimerRef.current);
    charCommitTimerRef.current = safeTimeout(() => {
      charCommitTimerRef.current = null;
      commitCharStrokes();
    }, 550);
  };

  // 退一笔 / 重写：字诀书写后悔药（手势舒适度）
  const undoCharStroke = () => {
    if (charCommitTimerRef.current) {
      clearTimeout(charCommitTimerRef.current);
      charCommitTimerRef.current = null;
    }
    if (charStrokesRef.current.length === 0) return;
    charStrokesRef.current.pop();
    charPollutedAccRef.current = 0;
    charTotalAccRef.current = 0;
    setCharStrokeCount(charStrokesRef.current.length);
    if (charStrokesRef.current.length > 0) scheduleCharCommit();
    sound.playPluck(392, 0.25);
  };

  const clearCharStrokes = () => {
    if (charCommitTimerRef.current) {
      clearTimeout(charCommitTimerRef.current);
      charCommitTimerRef.current = null;
    }
    charStrokesRef.current = [];
    charPollutedAccRef.current = 0;
    charTotalAccRef.current = 0;
    setCharStrokeCount(0);
    sound.playPluck(329.63, 0.3);
  };

  const castCharAbility = (match: CharMatchResult, chainBonus: number = 0) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD') return;
    // 文思连段加成叠加到字诀评级威力上；「字诀精研」升级线每级再 +10%（乘算）
    const mult =
      (match.powerMult + chainBonus) *
      (1 + (progress.heroUpgrades.runeLevel ?? 0) * 0.10);
    switch (match.ability) {
      case 'dash_slash':
        triggerSkillDashSlash(undefined, mult);
        break;
      case 'bamboo_shield':
        triggerSkillBambooShield(mult);
        break;
      case 'starlight_barrage':
        triggerSkillStarlightBarrage(mult);
        break;
      case 'lotus_trap':
        triggerSkillInkLotus(hero.x + hero.facing * 40, hero.y, mult);
        break;
      case 'river_waves':
        triggerSkillRiverWaves(mult);
        break;
      case 'heart_heal':
        triggerSkillHeartHeal(mult);
        break;
      case 'ultimate_landscape':
        triggerSkillUltimate(mult);
        break;
      case 'ink_nova':
        triggerSkillInkNova(mult);
        break;
      case 'dragon_sweep':
        triggerSkillDragonSweep(mult);
        break;
    }
  };

  // ===== 连招助手：连墨伤害倍率 / 衔招武装与消耗 =====
  const getComboDmgMult = () => comboRef.current.dmgMult ?? 1.0;

  /** 普攻命中后武装衔招窗口（1.1s），HUD 亮「衔」徽记 */
  const armChain = () => {
    lastMeleeHitAtRef.current = gameTimeRef.current;
    setChainReady(true);
    if (chainTimeoutRef.current) clearTimeout(chainTimeoutRef.current);
    chainTimeoutRef.current = safeTimeout(() => setChainReady(false), 1250);
  };

  /** 攻击性技能调用：若处于衔招窗口则增伤 22% 并盖「衔」印，窗口随之消耗 */
  const takeChainBonus = (): number => {
    if (gameTimeRef.current - lastMeleeHitAtRef.current <= 1.15) {
      lastMeleeHitAtRef.current = -999;
      setChainReady(false);
      if (chainTimeoutRef.current) {
        clearTimeout(chainTimeoutRef.current);
        chainTimeoutRef.current = null;
      }
      const hero = heroRef.current;
      triggerSealStamp(hero.x, hero.y - 64, '衔');
      triggerHaptic(16);
      heroEnergyRef.current = Math.min(100, heroEnergyRef.current + 6);
      damageNumbersRef.current.push({
        id: `chain_${Math.random()}`,
        x: hero.x,
        y: hero.y - hero.altitudeZ - 88,
        text: '衔招！',
        color: '#fbbf24',
        alpha: 1,
        scale: 1.15,
        life: 0.85,
      });
      sound.playPluck(880, 0.35);
      return 1.22;
    }
    return 1;
  };

  // Add Hit to Calligraphy Combo Counter
  const registerHit = (isCritical = false) => {
    const prev = comboRef.current;
    const nextCount = prev.count + 1;
    const info = tierInfoFor(nextCount);
    const nextTier: ComboTier = info?.tier ?? prev.tier;
    const ratingText = info?.text ?? prev.ratingText;
    const mult = info?.ink ?? 1.0;
    const dmgMult = info?.dmg ?? 1.0;

    // 祝福「连墨永驻」：判定窗口延长
    const comboMaxTimer = 2.8 * blessingMultsRef.current.comboTimer;
    // 暴击奖励：判定窗延长 0.45s（至多 1.35 倍），高伤暴击更从容续连
    const timer = isCritical
      ? Math.min(comboMaxTimer * 1.35, comboMaxTimer + 0.45)
      : comboMaxTimer;

    const next: CalligraphyCombo = {
      count: nextCount,
      tier: nextTier,
      timer,
      maxTimer: comboMaxTimer,
      ratingText,
      inkBonusMultiplier: mult,
      dmgMult,
    };
    comboRef.current = next;

    // 统计最高连击
    if (nextCount > statsRef.current.maxCombo) {
      statsRef.current.maxCombo = nextCount;
    }

    // 命中即时反馈（低频事件，直接同步 UI）
    setCombo(next);

    // 墨龙卷：每次达到 45 连且间隔足够即触发
    if (
      nextCount >= 45 &&
      nextCount - dragonComboMarkRef.current >= 40 &&
      dragonCdRef.current <= 0
    ) {
      dragonComboMarkRef.current = nextCount;
      dragonCdRef.current = 8;
      spawnInkDragon();
    }

    if (nextTier !== prev.tier) {
      sound.playComboEscalation(
        ['ENTRY', 'PROGRESS', 'FLOW', 'DRAGON', 'DIVINE', 'TRANSCEND'].indexOf(nextTier)
      );
    }
  };

  // Combat Damage Calculation with Hitstop, Screen Shake & Ink Splatters
  // ===== 锁纹墨甲碎裂演出（Task 46）：金砂迸溅 + 「破」印 + 金石铮鸣 + 震屏 =====
  const breakPuppetArmor = (u: UnitInstance) => {
    u.runeArmorHp = 0;
    u.runeArmorRegenCd = 6;
    triggerSealStamp(u.x, u.y - 58, '破');
    triggerShake(6, 0.22);
    sound.playArmorBreak();
    for (let i = 0; i < 12; i++) {
      spawnParticle(particlesRef.current, {
        id: `p_${Math.random()}`,
        x: u.x,
        y: u.y,
        altitudeZ: u.altitudeZ + 28,
        vx: (Math.random() - 0.5) * 220,
        vy: (Math.random() - 0.5) * 90,
        vz: Math.random() * 130 + 50,
        color: '#c9a86a',
        size: Math.random() * 3.5 + 2,
        alpha: 1,
        life: 0.7,
        maxLife: 0.7,
        type: 'INK',
      });
    }
  };

  const applyDamage = (
    target: UnitInstance | 'HERO' | 'PLAYER_BASE' | 'ENEMY_BASE',
    dmg: number,
    isCritical = false,
    sourceX?: number,
    sourceY?: number,
    dmgSource: 'melee' | 'projectile' | 'ability' = 'melee'
  ) => {
    sound.playInkHit(isCritical || dmg > 80, isCritical);

    if (target === 'HERO') {
      const hero = heroRef.current;
      if (hero.isInvulnerable || hero.state === 'DEAD') return;

      let finalDmg = dmg;
      if (hero.shieldHp > 0) {
        if (hero.shieldHp >= finalDmg) {
          hero.shieldHp -= finalDmg;
          finalDmg = 0;
        } else {
          finalDmg -= hero.shieldHp;
          hero.shieldHp = 0;
        }
      }

      hero.hp = Math.max(0, hero.hp - finalDmg);
      hero.flinchTimer = 0.2;

      // 剑仙受创反馈：震屏 + 短顿帧 + 触觉
      triggerShake(4, 0.18);
      triggerHitStop(0.035);
      triggerHaptic(18);

      // 墨滞时刻：首次跌破三成气血，天地凝墨缓技喘息（每场一次）
      if (
        !inkSlowUsedRef.current &&
        hero.hp > 0 &&
        hero.hp <= hero.maxHp * 0.3
      ) {
        inkSlowUsedRef.current = true;
        inkSlowTimerRef.current = INK_SLOW_DURATION;
        setStageBanner('墨滞时刻 · 天地凝墨，剑仙独醒！');
        safeTimeout(() => setStageBanner(null), 2600);
        sound.playComboEscalation(4);
        triggerHaptic([60, 40, 60]);
      }

      damageNumbersRef.current.push({
        id: `dmg_${Math.random()}`,
        x: hero.x,
        y: hero.y - hero.altitudeZ - 75,
        text: finalDmg > 0 ? `-${Math.round(finalDmg)}` : '盾承',
        color: '#f87171',
        alpha: 1,
        scale: isCritical ? 1.4 : 1,
        life: 0.8,
      });

      if (hero.hp <= 0) {
        hero.state = 'DEAD';
        hero.reviveTimer = HERO_INITIAL_STATS.reviveDuration;
        setHeroReviving(true);
        setHeroReviveTimer(HERO_INITIAL_STATS.reviveDuration);
        sound.playDefeat();
      }
      return;
    }

    if (target === 'PLAYER_BASE') {
      if (isGameOverRef.current) return;
      playerBaseHpRef.current = Math.max(0, playerBaseHpRef.current - dmg);
      setPlayerBaseHp(playerBaseHpRef.current);
      triggerShake(3.5, 0.2);
      damageNumbersRef.current.push({
        id: `dmg_${Math.random()}`,
        x: 100,
        y: LANE_MIN_Y.current - 120,
        text: `-${Math.round(dmg)}`,
        color: '#ef4444',
        alpha: 1,
        scale: 1.2,
        life: 0.9,
      });
      if (playerBaseHpRef.current <= 0) {
        isGameOverRef.current = true;
        sound.playDefeat();
        // 无尽模式：坚守失败结算；普通模式：败北
        onDefeat({
          stars: 0,
          jadeEarned: 0,
          kills: statsRef.current.kills,
          maxCombo: statsRef.current.maxCombo,
          durationSec: Math.round(gameTimeRef.current),
          baseHpPct: 0,
          endlessWave: levelRef.current.endless ? endlessWaveRef.current - 1 : undefined,
        });
      }
      return;
    }

    if (target === 'ENEMY_BASE') {
      // 无尽试炼：敌阵不可摧毁，坚守到底
      if (levelRef.current.endless || isGameOverRef.current) return;
      enemyBaseHpRef.current = Math.max(0, enemyBaseHpRef.current - dmg);
      setEnemyBaseHp(enemyBaseHpRef.current);
      triggerShake(3, 0.16);
      damageNumbersRef.current.push({
        id: `dmg_${Math.random()}`,
        x: WORLD_WIDTH - 100,
        y: LANE_MIN_Y.current - 130,
        text: `-${Math.round(dmg)}`,
        color: '#38bdf8',
        alpha: 1,
        scale: 1.2,
        life: 0.9,
      });
      if (enemyBaseHpRef.current <= 0) {
        isGameOverRef.current = true;
        sound.playVictory();
        // 真实星级评价：守护墨阁越完好，星级越高
        const baseHpPct =
          playerBaseHpRef.current / Math.max(1, playerBaseMaxHpRef.current);
        const stars = baseHpPct >= 0.7 ? 3 : baseHpPct >= 0.35 ? 2 : 1;
        onVictory({
          stars,
          jadeEarned: Math.round(levelRef.current.rewardJade * (0.6 + 0.2 * stars)),
          kills: statsRef.current.kills,
          maxCombo: statsRef.current.maxCombo,
          durationSec: Math.round(gameTimeRef.current),
          baseHpPct,
        });
      }
      return;
    }

    const unit = target;
    let finalDmg = dmg;
    // ===== 锁纹墨甲（Task 46 墨傀专属）：凡兵承甲，字诀透甲（先于护盾结算） =====
    if (unit.isEnemy && unit.type === 'PUPPET' && (unit.runeArmorHp ?? 0) > 0) {
      if (dmgSource === 'ability') {
        // 九字真言透甲：甲即刻碎裂，伤害全额入体
        breakPuppetArmor(unit);
      } else {
        const absorbed = Math.min(unit.runeArmorHp!, finalDmg);
        unit.runeArmorHp = unit.runeArmorHp! - absorbed;
        finalDmg -= absorbed;
        if ((unit.runeArmorHp ?? 0) <= 0) breakPuppetArmor(unit);
        if (finalDmg <= 0) {
          // 全额承甲：「甲承」反馈，不入气血、不触发击杀链/连墨计击
          damageNumbersRef.current.push({
            id: `dmg_${Math.random()}`,
            x: unit.x,
            y: unit.y - unit.altitudeZ - 55,
            text: '甲承',
            color: '#c9a86a',
            alpha: 1,
            scale: 1.0,
            life: 0.7,
          });
          return;
        }
      }
    }
    // 护盾先于气血承伤（P0-3 修复：竹影墨盾给部队的 200×共鸣护盾此前只加不扣，形同虚设）
    if (unit.shieldHp > 0) {
      if (unit.shieldHp >= finalDmg) {
        unit.shieldHp -= finalDmg;
        finalDmg = 0;
      } else {
        finalDmg -= unit.shieldHp;
        unit.shieldHp = 0;
      }
    }
    unit.hp -= finalDmg;
    const killShot = unit.hp <= 0 && unit.isEnemy;
    // 完全被护盾承接的攻击不触发重击腾空（盾扛住了不该被挑飞）
    const heavyHit = finalDmg > 0 && (isCritical || dmg > 80 || killShot);
    unit.flinchTimer = heavyHit ? 0.32 : finalDmg > 0 ? 0.2 : 0.1;
    // 连墨只计「我方攻势」：敌军受击才累积；我方部队挨打不再给连击充值（修复被动连墨漏洞）
    if (unit.isEnemy) registerHit(isCritical);

    // ===== 打击感分级：轻击/重击/暴击/击杀 → 顿帧·震屏·触觉逐级加码 =====
    if (killShot) {
      triggerHitStop(0.075);
      triggerShake(9, 0.3);
      triggerHaptic([25, 25, 45]);
      sound.playSlay();
      spawnInkSplat(unit.x, unit.y, 22 + Math.random() * 10);
    } else if (isCritical) {
      triggerHitStop(0.06);
      triggerShake(7, 0.24);
      triggerHaptic(30);
      if (Math.random() < 0.6) spawnInkSplat(unit.x, unit.y, 12 + Math.random() * 6);
    } else if (dmg > 80) {
      triggerHitStop(0.05);
      triggerShake(6, 0.2);
      triggerHaptic(24);
      if (Math.random() < 0.4) spawnInkSplat(unit.x, unit.y, 10 + Math.random() * 6);
    } else {
      triggerHitStop(0.028);
      triggerShake(2.5, 0.12);
    }

    // 重击受身腾空：受击者被击得离地弹起（Boss 沉稳不可挑空）
    if (heavyHit && !unit.isBoss) {
      unit.altitudeZ += 14;
      unit.vz = Math.max(unit.vz, 140);
    }

    if (isCritical) {
      triggerSealStamp(unit.x, unit.y - 45, '斩');
    }

    damageNumbersRef.current.push({
      id: `dmg_${Math.random()}`,
      x: unit.x,
      y: unit.y - unit.altitudeZ - 55,
      text: killShot
        ? `斩落 -${Math.round(finalDmg)}`
        : finalDmg <= 0
          ? '盾承'
          : isCritical
            ? `暴击 -${Math.round(finalDmg)}`
            : `-${Math.round(finalDmg)}`,
      color: unit.isEnemy
        ? killShot
          ? '#fbbf24'
          : isCritical
            ? '#facc15'
            : '#ffffff'
        : '#ef4444',
      alpha: 1,
      scale: killShot ? 1.55 : isCritical ? 1.4 : 1.0,
      life: 0.75,
    });

    const burst = killShot ? 14 : heavyHit ? 8 : 4;
    for (let i = 0; i < burst; i++) {
      spawnParticle(particlesRef.current, {
        id: `p_${Math.random()}`,
        x: unit.x,
        y: unit.y,
        altitudeZ: unit.altitudeZ + 25,
        vx: (Math.random() - 0.5) * (killShot ? 240 : 160),
        vy: (Math.random() - 0.5) * (killShot ? 90 : 60),
        vz: Math.random() * (killShot ? 150 : 90) + 40,
        color: unit.isEnemy ? '#09090b' : '#38bdf8',
        size: Math.random() * (killShot ? 4.5 : 3.5) + 2,
        alpha: 1,
        life: killShot ? 0.75 : 0.6,
        maxLife: killShot ? 0.75 : 0.6,
        type: 'INK',
      });
    }

    if (unit.hp <= 0 && unit.isEnemy) {
      statsRef.current.kills += 1;
      heroEnergyRef.current = Math.min(100, heroEnergyRef.current + 10);
      inkRef.current += Math.round(14 * comboRef.current.inkBonusMultiplier);

      // 文房四宝掉落：8% 概率，优先掉未收集的种类
      if (Math.random() < 0.08) {
        const missing = TREASURE_KINDS.filter((k) => !collectedTreasuresRef.current[k]);
        const pickKind =
          missing.length > 0
            ? missing[Math.floor(Math.random() * missing.length)]
            : TREASURE_KINDS[Math.floor(Math.random() * TREASURE_KINDS.length)];
        treasuresRef.current.push({
          id: `tre_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: pickKind,
          x: unit.x,
          y: unit.y,
          altitudeZ: 30,
          vz: 170,
          life: 12,
          maxLife: 12,
        });
      }
    }
  };

  // ===== 墨灵祝福：三选一 / 应用效果 =====
  const offerBlessings = () => {
    // 加权三选一：「祝福气运」升级线抬升稀世（RARE/EPIC）权重（局内仍 Math.random 语义）
    const picks = pickBlessings(
      BLESSINGS,
      3,
      Math.random,
      progress.heroUpgrades.blessingLuckLevel ?? 0
    );
    if (picks.length === 0) return;
    isPausedRef.current = true; // 战场凝滞，静心抉择
    blessingOfferRef.current = picks;
    setBlessingOffer(picks);
    sound.playPluck(880, 0.9);
    triggerHaptic(25);
  };

  const handlePickBlessing = (b: BlessingDef) => {
    applyBlessing(b);
    blessingOfferRef.current = null;
    setBlessingOffer(null);
    isPausedRef.current = false;
    sound.playPluck(659.25, 0.5);
  };

  const applyBlessing = (b: BlessingDef, silent: boolean = false) => {
    activeBlessingsRef.current[b.id] = (activeBlessingsRef.current[b.id] || 0) + 1;
    const M = blessingMultsRef.current;
    const hero = heroRef.current;

    switch (b.id) {
      case 'sword_aura': {
        // 全军攻击 +15%（含新招募单位，通过 spawnUnit 乘数生效）
        M.attack *= 1.15;
        unitsRef.current.forEach((u) => {
          if (!u.isEnemy) u.attack = Math.round(u.attack * 1.15);
        });
        hero.attack = Math.round(hero.attack * 1.15);
        break;
      }
      case 'wind_steps':
        M.speed *= 1.18;
        break;
      case 'ink_armor': {
        M.hp *= 1.2;
        unitsRef.current.forEach((u) => {
          if (!u.isEnemy) {
            u.maxHp = Math.round(u.maxHp * 1.2);
            u.hp = Math.min(u.maxHp, Math.round(u.hp + u.maxHp * 0.3));
          }
        });
        break;
      }
      case 'gold_ink':
        M.inkGain *= 1.35;
        break;
      case 'combo_steady':
        M.comboTimer *= 1.45;
        break;
      case 'citadel_bless': {
        playerBaseHpRef.current = Math.min(
          playerBaseMaxHpRef.current,
          Math.round(playerBaseHpRef.current + playerBaseMaxHpRef.current * 0.25)
        );
        setPlayerBaseHp(playerBaseHpRef.current);
        citadelRegenRef.current += playerBaseMaxHpRef.current * 0.008; // 每秒缓慢自愈
        break;
      }
      case 'swift_skill':
        M.cooldown = Math.max(0.4, M.cooldown * 0.78);
        break;
      case 'star_siphon':
        M.energyGain *= 1.55;
        break;
    }

    setOwnedBlessings({ ...activeBlessingsRef.current });
    if (silent) return; // 每日试炼开局赐福：静默生效，由汇总 banner 统一交代
    triggerSealStamp(hero.x, hero.y - 66, '祝');
    sound.playVictory();
    triggerShake(6, 0.3);
    setStageBanner(`墨灵祝福 · ${b.name}（${b.description}）`);
    safeTimeout(() => setStageBanner(null), 3000);
  };

  // 每日试炼：开局墨灵祝福静默生效（blessingMults 系数即时生效，
  // 后续招募/波次友军全部继承加成；汇总一条 banner 统一交代）
  const initialBlessingsAppliedRef = useRef(false);
  useEffect(() => {
    if (initialBlessingsAppliedRef.current) return;
    initialBlessingsAppliedRef.current = true;
    if (!initialBlessings || initialBlessings.length === 0) return;
    const names = initialBlessings.map((b) => b.name).join(' · ');
    initialBlessings.forEach((b) => applyBlessing(b, true));
    setStageBanner(`今日墨灵庇佑 · ${names}`);
    safeTimeout(() => setStageBanner(null), 4200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hero Attack Action (3-hit Combo or Aerial Plunge)
  const triggerHeroAttack = (targetWorldX?: number, targetWorldY?: number) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD') return;
    if (hero.state.startsWith('SKILL_') && hero.stateTime < 0.25) return;

    if (targetWorldX !== undefined) {
      hero.facing = targetWorldX >= hero.x ? 1 : -1;
    }

    if (!hero.isGrounded) {
      hero.state = 'ATTACK_AERIAL';
      hero.vz = -480;
      sound.playSlash(true);
      return;
    }

    sound.playSlash(hero.comboIndex === 2);

    hero.comboIndex = (hero.comboIndex + 1) % 3;
    hero.state = (`ATTACK_${hero.comboIndex + 1}` as any);
    hero.stateTime = 0;
    hero.comboResetTimer = 1.0;

    const reachX = 90;
    const reachDepth = 56;
    const isHeavy = hero.comboIndex === 2;
    // 暴击系统：残月生辉大幅提升暴击率（1.6倍伤害 + 朱印刻章）
    const critChance = weatherRef.current?.type === 'LUNAR_GLOW' ? 0.35 : 0.18;
    const isCrit = Math.random() < critChance;
    const isUmbrella = weaponIdRef.current === 'QINGLUO_SAN';
    // 青罗伞略轻（×0.95），青霜剑全力；伞三式为范围旋击；连墨段位驱动伤害倍率
    const attackDmg =
      hero.attack *
      (isHeavy ? 1.85 : 1.0) *
      (isCrit ? 1.6 : 1) *
      (isUmbrella ? 0.95 : 1) *
      getComboDmgMult();

    // ===== 突进补位：指定目标不在攻击圈内时自动跨步贴近，杜绝「点了却打空」 =====
    if (targetWorldX !== undefined) {
      const hasTargetInReach = unitsRef.current.some(
        (u) =>
          u.isEnemy &&
          u.hp > 0 &&
          (u.x - hero.x) * hero.facing >= -10 &&
          (u.x - hero.x) * hero.facing <= reachX &&
          Math.abs(u.y - hero.y) <= reachDepth
      );
      if (!hasTargetInReach) {
        let best: UnitInstance | null = null;
        let bestD = Infinity;
        unitsRef.current.forEach((u) => {
          if (!u.isEnemy || u.hp <= 0) return;
          const d = Math.hypot(u.x - hero.x, u.y - hero.y);
          if (d <= 280 && d < bestD) {
            bestD = d;
            best = u;
          }
        });
        if (best) {
          const tb = best as UnitInstance;
          const dirX = Math.sign(tb.x - hero.x) || hero.facing;
          const lungeX = Math.max(-140, Math.min(140, tb.x - hero.x - dirX * 46));
          hero.x = Math.max(100, Math.min(WORLD_WIDTH - 120, hero.x + lungeX));
          // 对位并线：跨步同时贴到目标所在泳道（保证跨步后必能衔接命中）
          hero.y = Math.max(LANE_MIN_Y.current, Math.min(LANE_MAX_Y.current, tb.y));
          // 跨步残影：三道笔势掠痕
          for (let i = 0; i < 6; i++) {
            spawnParticle(particlesRef.current, {
              id: `p_lunge_${Math.random()}`,
              x: hero.x - dirX * (10 + i * 16),
              y: hero.y,
              altitudeZ: 18 + Math.random() * 26,
              vx: -dirX * (90 + Math.random() * 60),
              vy: (Math.random() - 0.5) * 30,
              vz: 10 + Math.random() * 30,
              color: '#e7e5e4',
              size: 1.6 + Math.random() * 1.6,
              alpha: 0.8,
              life: 0.32,
              maxLife: 0.32,
              type: 'SLASH',
            });
          }
        }
      }
    }

    if (isHeavy && isUmbrella) {
      // 青罗伞三式「旋伞回雪」：周身伞影回旋，四方击退（范围 108）
      triggerSealStamp(hero.x, hero.y - 46, '旋');
      const spinR = 108;
      let spinHit = false;
      unitsRef.current.forEach((u) => {
        if (u.isEnemy && u.hp > 0) {
          const d = Math.hypot(u.x - hero.x, u.y - hero.y);
          if (d <= spinR) {
            applyDamage(u, attackDmg, isCrit, hero.x, hero.y);
            spinHit = true;
            const ang = Math.atan2(u.y - hero.y, u.x - hero.x);
            u.x += Math.cos(ang) * 46;
            u.y = Math.max(
              LANE_MIN_Y.current,
              Math.min(LANE_MAX_Y.current, u.y + Math.sin(ang) * 28)
            );
          }
        }
      });
      if (spinHit) armChain();
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * Math.PI * 2;
        spawnParticle(particlesRef.current, {
          id: `p_spin_${Math.random()}`,
          x: hero.x + Math.cos(ang) * 60,
          y: hero.y + Math.sin(ang) * 34,
          altitudeZ: 20 + Math.random() * 40,
          vx: Math.cos(ang) * 260,
          vy: Math.sin(ang) * 120,
          vz: 30 + Math.random() * 60,
          color: i % 2 === 0 ? '#5eead4' : '#0f172a',
          size: Math.random() * 3 + 1.5,
          alpha: 1,
          life: 0.45,
          maxLife: 0.45,
          type: 'SLASH',
        });
      }
    } else {
      let slashHit = false;
      unitsRef.current.forEach((u) => {
        if (u.isEnemy && u.hp > 0) {
          const dx = (u.x - hero.x) * hero.facing;
          const dy = Math.abs(u.y - hero.y);
          if (dx >= -10 && dx <= reachX && dy <= reachDepth) {
            applyDamage(u, attackDmg, isCrit || isHeavy, hero.x, hero.y);
            slashHit = true;
            if (isHeavy) {
              u.x += hero.facing * 40;
            }
          }
        }
      });
      // 命中即武装衔招窗口：普攻→技能的连招节奏由此成立
      if (slashHit) armChain();
    }

    const baseDist = (WORLD_WIDTH - 100 - hero.x) * hero.facing;
    if (baseDist >= 0 && baseDist <= reachX && Math.abs(hero.y - (LANE_MIN_Y.current + LANE_MAX_Y.current) * 0.5) <= 60) {
      applyDamage('ENEMY_BASE', attackDmg);
    }
  };

  // Hero Jump (Space or Up swipe)
  const triggerHeroJump = () => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || !hero.isGrounded) return;

    hero.isGrounded = false;
    hero.vz = 340;
    hero.state = 'JUMP';
    hero.stateTime = 0;
    sound.playPluck(659.25, 0.4);
  };

  // Skill 1: Dash Slash (Q or Horizontal Swipe 「横」 or 字诀「之」)；powerMult 由字诀评级驱动
  const triggerSkillDashSlash = (forceDirection?: 'LEFT' | 'RIGHT', powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.dash_slash > 0 || isPausedRef.current) return;

    if (forceDirection) {
      hero.facing = forceDirection === 'RIGHT' ? 1 : -1;
    }

    const isUmbrella = weaponIdRef.current === 'QINGLUO_SAN';
    sound.playDash();
    sound.playSlash(true);
    triggerSealStamp(hero.x + 80 * hero.facing, hero.y - 30, isUmbrella ? '旋' : '断');

    // 衔招：普攻命中后短时间内接技 → 增伤；连墨段位再乘伤害倍率
    const chainMult = takeChainBonus();

    hero.state = 'SKILL_DASH';
    hero.stateTime = 0;
    hero.isInvulnerable = true;

    const dashDist = 220 * hero.facing;
    const startX = hero.x;
    const endX = Math.max(100, Math.min(WORLD_WIDTH - 120, hero.x + dashDist));
    hero.x = endX;

    // 青罗伞「翻雨旋」：更宽的浪带与额外伞击退，冷却略短；青霜剑势大力沉
    applySkillCd('dash_slash', isUmbrella ? 3.6 : 4.0);

    const minX = Math.min(startX, endX) - 25;
    const maxX = Math.max(startX, endX) + 25;

    // 青罗伞「翻雨旋」：更宽的浪带（±70）与额外伞击退，单伤略低（2.5 vs 2.8）
    const bandY = isUmbrella ? 70 : 50;
    unitsRef.current.forEach((u) => {
      if (u.isEnemy && u.hp > 0 && u.x >= minX && u.x <= maxX && Math.abs(u.y - hero.y) <= bandY) {
        applyDamage(
          u,
          hero.attack * (isUmbrella ? 2.5 : 2.8) * powerMult * chainMult * getComboDmgMult(),
          true,
          hero.x,
          hero.y,
          'ability'
        );
        if (isUmbrella) u.x += hero.facing * 26;
      }
    });

    // 剑势呼应：前方友军移速提升（以短暂加速体现）
    unitsRef.current.forEach((u) => {
      if (!u.isEnemy && (hero.facing === 1 ? u.x > hero.x : u.x < hero.x) && Math.abs(u.y - hero.y) <= 60) {
        u.x += hero.facing * 24;
      }
    });

    // 特效强化：剑气残痕沿途飞溅 + 起收双冲击环 + 短震屏（青霜剑/翻雨旋异色）
    triggerShake(5, 0.22);
    const fxColor = isUmbrella ? 'rgba(125, 211, 252, 0.9)' : 'rgba(165, 243, 252, 0.9)';
    rendererRef.current?.addFxRing(startX, hero.y, fxColor, 8, 64, 0.32, 3, true);
    rendererRef.current?.addFxRing(endX, hero.y, fxColor, 6, 46, 0.3, 2.4, true);
    for (let i = 0; i < 10; i++) {
      const tt = i / 9;
      spawnParticle(particlesRef.current, {
        id: `p_dash_${Date.now()}_${i}`,
        x: startX + (endX - startX) * tt,
        y: hero.y + (Math.random() - 0.5) * 30,
        altitudeZ: 14 + Math.random() * 42,
        vx: hero.facing * (60 + Math.random() * 90),
        vy: (Math.random() - 0.5) * 70,
        vz: 40 + Math.random() * 110,
        color: i % 3 === 0 ? '#e0f2fe' : '#38bdf8',
        size: Math.random() * 3.4 + 1.6,
        alpha: 1,
        life: 0.42,
        maxLife: 0.42,
        type: 'SLASH',
        rotation: hero.facing === 1 ? -0.5 : Math.PI + 0.5,
        vRot: hero.facing * 9,
      });
    }

    safeTimeout(() => {
      hero.isInvulnerable = false;
    }, 350);
  };

  // 逆势横划「剑气逆寒」：撤步剑气——后撤步拉开身位，向面前敌阵荡出两道穿透剑气
  // （与断水斩共用 dash_slash 冷却槽；人退剑进，攻防一体，朝向不变始终面向敌阵）
  const triggerRetreatSlash = () => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.dash_slash > 0 || isPausedRef.current) return;

    const startX = hero.x;
    const backX = Math.max(120, Math.min(WORLD_WIDTH - 120, hero.x - hero.facing * 150));
    sound.playDash();
    sound.playSlash(false);
    triggerSealStamp(hero.x - hero.facing * 40, hero.y - 30, '逆');

    const chainMult = takeChainBonus();
    applySkillCd('dash_slash', 3.2);

    hero.state = 'SKILL_DASH';
    hero.stateTime = 0;
    hero.isInvulnerable = true;
    hero.x = backX;
    safeTimeout(() => {
      hero.isInvulnerable = false;
    }, 300);

    // 撤步残影带 + 双冲击环（与断水斩同构演出，方向反向）
    triggerShake(4, 0.18);
    const fxColor = 'rgba(125, 211, 252, 0.85)';
    rendererRef.current?.addFxRing(startX, hero.y, fxColor, 7, 58, 0.3, 2.6, true);
    rendererRef.current?.addFxRing(backX, hero.y, fxColor, 5, 40, 0.28, 2.2, true);
    for (let i = 0; i < 9; i++) {
      const tt = i / 8;
      spawnParticle(particlesRef.current, {
        id: `p_retreat_${Date.now()}_${i}`,
        x: startX + (backX - startX) * tt,
        y: hero.y + (Math.random() - 0.5) * 26,
        altitudeZ: 10 + Math.random() * 36,
        vx: -hero.facing * (40 + Math.random() * 70),
        vy: (Math.random() - 0.5) * 50,
        vz: 30 + Math.random() * 80,
        color: i % 3 === 0 ? '#e0f2fe' : '#38bdf8',
        size: Math.random() * 3 + 1.4,
        alpha: 1,
        life: 0.38,
        maxLife: 0.38,
        type: 'SLASH',
        rotation: hero.facing === 1 ? Math.PI - 0.5 : 0.5,
        vRot: -hero.facing * 8,
      });
    }

    // 剑气逆寒：两道穿透剑气荡向面前（delay 后自当前位置发出，覆盖撤步后的安全距离）
    const qiDmg = hero.attack * 1.55 * chainMult * getComboDmgMult();
    for (let i = 0; i < 2; i++) {
      safeTimeout(() => {
        const h = heroRef.current;
        if (h.state === 'DEAD') return;
        projectilesRef.current.push({
          id: `qi_${Date.now()}_${i}`,
          x: h.x + 22 * h.facing,
          y: h.y,
          altitudeZ: 24 + i * 8,
          targetX: h.x + 640 * h.facing,
          targetY: h.y,
          vx: 430 * h.facing,
          vy: 0,
          vz: 0,
          damage: qiDmg,
          isEnemy: false,
          type: 'INK_BLADE',
          pierce: true,
          source: 'ability',
          duration: 0,
          maxDuration: 1.5,
        });
      }, 90 + i * 110);
    }
  };

  // Skill 2: Bamboo Shield (W / L or Circle Gesture 「圆」 or 字诀「山」)
  const triggerSkillBambooShield = (powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.bamboo_shield > 0 || isPausedRef.current) return;

    sound.playShield();
    triggerSealStamp(hero.x, hero.y - 40, '阵');
    hero.state = 'SKILL_SHIELD';
    hero.stateTime = 0;
    // 风雅领域共鸣增幅：护盾厚度随共鸣等级提升；字诀评级再乘威力；青罗伞「伞盾同源」加成
    const shieldUmbMult = weaponIdRef.current === 'QINGLUO_SAN' ? 1.3 : 1;
    hero.shieldHp = Math.round(280 * resonanceMult * powerMult * shieldUmbMult);
    hero.shieldTimer = 7.0;

    applySkillCd('bamboo_shield', 8.0);

    unitsRef.current.forEach((u) => {
      if (!u.isEnemy && Math.hypot(u.x - hero.x, u.y - hero.y) <= 240) {
        u.shieldHp = Math.round(200 * resonanceMult);
        damageNumbersRef.current.push({
          id: `shield_${Math.random()}`,
          x: u.x,
          y: u.y - 65,
          text: '竹影护体',
          color: '#38bdf8',
          alpha: 1,
          scale: 1.1,
          life: 0.9,
        });
      }
    });

    // 特效强化：竹影升腾（环形竹节粒子螺旋上升 + 青碧护体环）
    rendererRef.current?.addFxRing(hero.x, hero.y, 'rgba(74, 222, 128, 0.85)', 14, 110, 0.4, 3.2, false);
    triggerShake(3.5, 0.16);
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      spawnParticle(particlesRef.current, {
        id: `p_bshield_${Date.now()}_${i}`,
        x: hero.x + Math.cos(ang) * 26,
        y: hero.y + Math.sin(ang) * 12,
        altitudeZ: 6 + Math.random() * 16,
        vx: Math.cos(ang) * 46,
        vy: Math.sin(ang) * 22,
        vz: 110 + Math.random() * 90,
        color: i % 2 === 0 ? '#4ade80' : '#22c55e',
        size: Math.random() * 2.6 + 1.6,
        alpha: 1,
        life: 0.7,
        maxLife: 0.7,
        type: 'BAMBOO',
        rotation: ang,
        vRot: 2.2,
      });
    }
  };

  // Skill 3: Starlight Barrage (E / U or Zigzag Gesture 「折」 or 字诀「火」)
  const triggerSkillStarlightBarrage = (powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.starlight_barrage > 0 || isPausedRef.current) return;

    sound.playArrow();
    hero.state = 'SKILL_BARRAGE';
    hero.stateTime = 0;

    applySkillCd('starlight_barrage', 7.0);

    // 衔招 + 连墨伤害倍率（发射时快照，弹幕飞行中不再变化）
    const chainMult = takeChainBonus();
    const barrageDmg = hero.attack * 0.95 * powerMult * chainMult * getComboDmgMult();

    for (let i = 0; i < 8; i++) {
      safeTimeout(() => {
        if (!heroRef.current) return;
        const spreadAngle = (i - 3.5) * 0.08;
        const speed = 480;
        projectilesRef.current.push({
          id: `quill_${Date.now()}_${i}`,
          x: heroRef.current.x + 20 * heroRef.current.facing,
          y: heroRef.current.y,
          altitudeZ: heroRef.current.altitudeZ + 25 + (i - 3.5) * 4,
          targetX: heroRef.current.x + 600 * heroRef.current.facing,
          targetY: heroRef.current.y,
          vx: Math.cos(spreadAngle) * speed * heroRef.current.facing,
          vy: Math.sin(spreadAngle) * (speed * 0.2),
          vz: 0,
          damage: barrageDmg,
          isEnemy: false,
          type: 'QUILL',
          pierce: true,
          source: 'ability',
          duration: 0,
          maxDuration: 1.6,
        });
        // 特效强化：针出金芒（枪口星火迸射）
        for (let k = 0; k < 3; k++) {
          spawnParticle(particlesRef.current, {
            id: `p_barrage_${Date.now()}_${i}_${k}`,
            x: heroRef.current.x + 24 * heroRef.current.facing,
            y: heroRef.current.y + (Math.random() - 0.5) * 14,
            altitudeZ: heroRef.current.altitudeZ + 22 + (Math.random() - 0.5) * 16,
            vx: heroRef.current.facing * (140 + Math.random() * 120),
            vy: (Math.random() - 0.5) * 60,
            vz: 30 + Math.random() * 70,
            color: k === 0 ? '#fde68a' : '#fbbf24',
            size: Math.random() * 2.2 + 1.2,
            alpha: 1,
            life: 0.34,
            maxLife: 0.34,
            type: 'STAR',
          });
        }
      }, i * 35);
    }
  };

  // Skill 4: Ink Lotus Trap (T or 字诀「水」)；评级放大半径与灼伤
  const triggerSkillInkLotus = (customX?: number, customY?: number, powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.lotus_trap > 0 || isPausedRef.current) return;

    sound.playLotusBloom();
    const spawnX = customX !== undefined ? customX : hero.x;
    const spawnY = customY !== undefined ? customY : hero.y;

    triggerSealStamp(spawnX, spawnY - 20, '妙');
    applySkillCd('lotus_trap', 10.0);

    // 衔招 + 连墨伤害倍率
    const chainMult = takeChainBonus();

    lotusTrapsRef.current.push({
      id: `lotus_${Date.now()}`,
      x: spawnX,
      y: spawnY,
      radius: Math.round(80 * Math.sqrt(powerMult)),
      isEnemy: false,
      duration: 12.0,
      maxDuration: 12.0,
      isBloomed: false,
      dmgPerSec: 15 * powerMult * chainMult * getComboDmgMult(),
    });
  };

  // Ultimate Skill: River Immortal (R / Space or 字诀「王」)
  const triggerSkillUltimate = (powerMult: number = 1) => {
    const hero = heroRef.current;
    if (
      hero.state === 'DEAD' ||
      heroEnergyRef.current < 100 ||
      skillCdsRef.current.ultimate_landscape > 0 ||
      isPausedRef.current
    )
      return;

    sound.playUltimate();
    triggerShake(14, 0.6);
    triggerSealStamp(hero.x, hero.y - 50, '绝');

    hero.state = 'SKILL_ULTIMATE';
    hero.stateTime = 0;
    heroEnergyRef.current = 0;
    setHeroEnergy(0);
    applySkillCd('ultimate_landscape', 28.0);

    // 衔招 + 连墨伤害倍率：绝招亦纳连招体系
    const chainMult = takeChainBonus();
    const ultDmgMult = chainMult * getComboDmgMult();

    setStageBanner('临江仙 · 水墨山河天地开');
    safeTimeout(() => setStageBanner(null), 3000);

    unitsRef.current.forEach((u) => {
      if (u.isEnemy && u.hp > 0) {
        applyDamage(u, hero.attack * 4.8 * powerMult * ultDmgMult, true, hero.x, hero.y, 'ability');
        u.x += 50;
      }
    });

    applyDamage('ENEMY_BASE', hero.attack * 3.5 * powerMult * ultDmgMult);

    unitsRef.current.forEach((u) => {
      if (!u.isEnemy) {
        u.hp = Math.min(u.maxHp, u.hp + Math.round(140 * resonanceMult));
        damageNumbersRef.current.push({
          id: `buff_${Math.random()}`,
          x: u.x,
          y: u.y - 70,
          text: '诗韵凌霄！',
          color: '#facc15',
          alpha: 1,
          scale: 1.25,
          life: 1.2,
        });
      }
    });

    for (let i = 0; i < 64; i++) {
      spawnParticle(particlesRef.current, {
        id: `p_ult_${i}`,
        x: hero.x + (Math.random() - 0.5) * 560,
        y: hero.y + (Math.random() - 0.5) * 90,
        altitudeZ: Math.random() * 170,
        vx: (Math.random() - 0.5) * 260,
        vy: (Math.random() - 0.5) * 100,
        vz: Math.random() * 220,
        color: i % 3 === 0 ? '#e0f2fe' : i % 3 === 1 ? '#38bdf8' : '#facc15',
        size: Math.random() * 5 + 2.4,
        alpha: 1,
        life: 1.7,
        maxLife: 1.7,
        type: i % 4 === 0 ? 'SLASH' : 'STAR',
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 14,
      });
    }

    // 特效强化：山河图天地开阖（地面金环 + 天穹青环双重冲击波，随行墨龙卷）
    rendererRef.current?.addFxRing(hero.x, hero.y, 'rgba(250, 204, 21, 0.9)', 24, 460, 0.55, 5, true);
    rendererRef.current?.addFxRing(hero.x, hero.y - 40, 'rgba(56, 189, 248, 0.85)', 10, 320, 0.45, 3.4, false);
    inkDragonsRef.current.push({
      id: `dragon_ult_${Date.now()}`,
      x: hero.x + hero.facing * 60,
      y: hero.y,
      vx: hero.facing * 520,
      life: 2.4,
      maxLife: 2.4,
      hitIds: new Set(),
    });
  };

  // Skill 6（字诀「川」）: 三江引·墨浪 — 三道墨浪沿三路横扫，穿行击退
  const triggerSkillRiverWaves = (powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.river_waves > 0 || isPausedRef.current)
      return;

    sound.playLotusBloom();
    triggerSealStamp(hero.x, hero.y - 42, '川');
    hero.state = 'SKILL_LOTUS';
    hero.stateTime = 0;
    applySkillCd('river_waves', 9.0);

    // 衔招 + 连墨伤害倍率（波发射时快照）
    const chainMult = takeChainBonus();
    const waveDmgBase = powerMult * chainMult * getComboDmgMult();

    [-64, 0, 64].forEach((dy, i) => {
      safeTimeout(() => {
        const h = heroRef.current;
        if (!h || h.state === 'DEAD') return;
        const wy = Math.max(LANE_MIN_Y.current, Math.min(LANE_MAX_Y.current, h.y + dy));
        projectilesRef.current.push({
          id: `wave_${Date.now()}_${i}`,
          x: h.x + 24 * h.facing,
          y: wy,
          altitudeZ: 0,
          targetX: h.x + 800 * h.facing,
          targetY: wy,
          vx: 400 * h.facing,
          vy: 0,
          vz: 0,
          damage: h.attack * 1.7 * waveDmgBase,
          isEnemy: false,
          type: 'INK_BLADE',
          pierce: true,
          source: 'ability',
          duration: 0,
          maxDuration: 2.0,
        });
        // 浪起水花
        for (let k = 0; k < 7; k++) {
          spawnParticle(particlesRef.current, {
            id: `p_wave_${Date.now()}_${i}_${k}`,
            x: h.x + 24 * h.facing + (Math.random() - 0.5) * 30,
            y: wy + (Math.random() - 0.5) * 26,
            altitudeZ: Math.random() * 18,
            vx: h.facing * (120 + Math.random() * 160),
            vy: (Math.random() - 0.5) * 60,
            vz: 60 + Math.random() * 120,
            color: k % 2 === 0 ? '#5eead4' : '#0d9488',
            size: Math.random() * 3 + 1.6,
            alpha: 1,
            life: 0.55,
            maxLife: 0.55,
            type: 'WATER_RIPPLE',
          });
        }
      }, i * 130);
    });
  };

  // Skill 7（字诀「心」）: 墨心归元 — 剑仙与全军浴墨回春
  const triggerSkillHeartHeal = (powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.heart_heal > 0 || isPausedRef.current)
      return;

    sound.playShield();
    triggerSealStamp(hero.x, hero.y - 46, '愈');
    hero.state = 'SKILL_SHIELD';
    hero.stateTime = 0;
    applySkillCd('heart_heal', 15.0);

    const heroHeal = Math.round(hero.maxHp * 0.32 * powerMult);
    hero.hp = Math.min(hero.maxHp, hero.hp + heroHeal);
    damageNumbersRef.current.push({
      id: `heal_${Math.random()}`,
      x: hero.x,
      y: hero.y - hero.altitudeZ - 70,
      text: `+${heroHeal}`,
      color: '#4ade80',
      alpha: 1,
      scale: 1.3,
      life: 1.0,
    });

    unitsRef.current.forEach((u) => {
      if (!u.isEnemy && u.hp > 0) {
        const heal = Math.round(u.maxHp * 0.28 * powerMult);
        u.hp = Math.min(u.maxHp, u.hp + heal);
        damageNumbersRef.current.push({
          id: `heal_${Math.random()}`,
          x: u.x,
          y: u.y - 60,
          text: `+${heal}`,
          color: '#86efac',
          alpha: 1,
          scale: 1.0,
          life: 0.9,
        });
      }
    });

    for (let i = 0; i < 22; i++) {
      spawnParticle(particlesRef.current, {
        id: `p_heart_${i}`,
        x: hero.x + (Math.random() - 0.5) * 320,
        y: hero.y + (Math.random() - 0.5) * 60,
        altitudeZ: Math.random() * 40,
        vx: (Math.random() - 0.5) * 60,
        vy: (Math.random() - 0.5) * 40,
        vz: 90 + Math.random() * 120,
        color: i % 3 === 0 ? '#facc15' : '#4ade80',
        size: Math.random() * 3.5 + 2,
        alpha: 1,
        life: 1.3,
        maxLife: 1.3,
        type: 'STAR',
      });
    }
  };

  // Skill 8（字诀「墨」）: 万墨归一 — 全屏墨爆：天地泼墨，敌军尽染
  const triggerSkillInkNova = (powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.ink_nova > 0 || isPausedRef.current)
      return;

    sound.playUltimate();
    triggerShake(12, 0.5);
    triggerSealStamp(hero.x, hero.y - 50, '墨');
    triggerHaptic([18, 40, 18]);
    hero.state = 'SKILL_LOTUS';
    hero.stateTime = 0;
    applySkillCd('ink_nova', 14.0);

    // 衔招 + 连墨伤害倍率（全屏快照）
    const chainMult = takeChainBonus();
    const novaDmg = powerMult * chainMult * getComboDmgMult();

    setStageBanner('万墨归一 · 天地泼墨，万物尽染！');
    safeTimeout(() => setStageBanner(null), 2800);

    // 全屏敌军伤害 + 墨染击退
    unitsRef.current.forEach((u) => {
      if (u.isEnemy && u.hp > 0) {
        applyDamage(u, hero.attack * 2.4 * novaDmg, true, hero.x, hero.y, 'ability');
        u.x += Math.sign(u.x - hero.x || 1) * 38;
      }
    });
    applyDamage('ENEMY_BASE', hero.attack * 1.6 * novaDmg);

    // 天地泼墨：全场随机墨渍贴花（上限内挤占）
    for (let i = 0; i < 9; i++) {
      spawnInkSplat(
        hero.x + (Math.random() - 0.5) * 900,
        hero.y + (Math.random() - 0.5) * 190,
        Math.random() * 34 + 22
      );
    }

    // 墨雨：自天而降的墨滴群
    for (let i = 0; i < 46; i++) {
      spawnParticle(particlesRef.current, {
        id: `p_nova_${i}`,
        x: hero.x + (Math.random() - 0.5) * 980,
        y: hero.y + (Math.random() - 0.5) * 200,
        altitudeZ: 140 + Math.random() * 200,
        vx: (Math.random() - 0.5) * 80,
        vy: (Math.random() - 0.5) * 60,
        vz: -(120 + Math.random() * 160),
        color: i % 4 === 0 ? '#7c3aed' : i % 4 === 1 ? '#18181b' : i % 4 === 2 ? '#3f3f46' : '#581c87',
        size: Math.random() * 4.5 + 2,
        alpha: 1,
        life: 1.15,
        maxLife: 1.15,
        type: 'INK',
      });
    }

    // 双色墨环：地面紫墨环 + 天穹玄环
    rendererRef.current?.addFxRing(hero.x, hero.y, 'rgba(124, 58, 237, 0.85)', 20, 560, 0.6, 5.5, true);
    rendererRef.current?.addFxRing(hero.x, hero.y - 60, 'rgba(24, 24, 27, 0.9)', 12, 380, 0.5, 3.6, false);
  };

  // Skill 9（字诀「龙」）: 唤墨龙 — 三墨龙品字扫场，龙吟震野
  const triggerSkillDragonSweep = (powerMult: number = 1) => {
    const hero = heroRef.current;
    if (hero.state === 'DEAD' || skillCdsRef.current.dragon_sweep > 0 || isPausedRef.current)
      return;

    sound.playUltimate();
    triggerShake(10, 0.45);
    triggerSealStamp(hero.x, hero.y - 54, '龍');
    triggerHaptic([24, 30, 24]);
    hero.state = 'SKILL_ULTIMATE';
    hero.stateTime = 0;
    applySkillCd('dragon_sweep', 18.0);

    const chainMult = takeChainBonus();
    const sweepMult = powerMult * chainMult * getComboDmgMult();

    setStageBanner('唤墨龙 · 龙吟九霄，墨浪滔天！');
    safeTimeout(() => setStageBanner(null), 2800);

    // 三墨龙品字阵：主龙居中，副龙上下翼从（伤害高于连击墨龙卷）
    const dir = hero.facing;
    const rows = [0, -46, 46];
    rows.forEach((dy, i) => {
      safeTimeout(() => {
        const h = heroRef.current;
        if (!h || h.state === 'DEAD') return;
        const rowY = Math.max(LANE_MIN_Y.current, Math.min(LANE_MAX_Y.current, h.y + dy));
        inkDragonsRef.current.push({
          id: `dragon_sw_${Date.now()}_${i}`,
          x: h.x + dir * (40 + i * 26),
          y: rowY,
          vx: dir * (560 + i * 40),
          life: 2.6,
          maxLife: 2.6,
          hitIds: new Set(),
          dmgMult: 2.6 * sweepMult,
          knockback: 62,
        });
      }, i * 120);
    });

    // 龙吟起手：墨尘腾空
    for (let i = 0; i < 26; i++) {
      spawnParticle(particlesRef.current, {
        id: `p_dk_${i}`,
        x: hero.x + dir * 60 + (Math.random() - 0.5) * 120,
        y: hero.y + (Math.random() - 0.5) * 80,
        altitudeZ: Math.random() * 60,
        vx: dir * (60 + Math.random() * 160),
        vy: (Math.random() - 0.5) * 50,
        vz: 80 + Math.random() * 150,
        color: i % 3 === 0 ? '#09090b' : i % 3 === 1 ? '#27272a' : '#52525b',
        size: Math.random() * 4 + 2,
        alpha: 1,
        life: 0.9,
        maxLife: 0.9,
        type: 'INK',
      });
    }
    rendererRef.current?.addFxRing(hero.x, hero.y, 'rgba(9, 9, 11, 0.8)', 16, 300, 0.5, 4.5, true);
  };

  // --- UNIFIED CALLIGRAPHY GESTURE & TOUCH HANDLERS (Screen-as-Canvas) ---
  // 指针路由策略（全平台统一，摇杆已移除）：
  //  · 所有指针 → 挥毫手势（点按/横竖提/画圆/折线/拖动/字诀书字）
  //  · 技能按钮（DOM 层，不穿透到画布）
  const handlePointerDown = (e: React.PointerEvent) => {
    // 多指守卫：已有笔在运（书写/手势）时忽略其他指针，防掌缘/第二指毁掉点集
    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;

    // Canvas client bounds
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    // 指针捕获：笔画滑出画布（扫到 HUD/屏边）不断笔
    const cv = canvasRef.current;
    if (cv?.setPointerCapture) {
      try {
        cv.setPointerCapture(e.pointerId);
      } catch {
        /* 部分虚拟设备不支持，忽略 */
      }
    }

    // 上下分区：记录起笔所属区（上=书符区 恒为纸只写字；下=行止区 快速手势/点地移形）
    strokeZoneRef.current =
      clientY < rect.height * CAST_ZONE_RATIO ? 'CAST' : 'ACT';
    activePointerTypeRef.current = e.pointerType;

    // 书符区续笔：新笔入字时取消待判定的收笔计时（行止区起笔不打断书写节奏）
    if (strokeZoneRef.current === 'CAST' && charCommitTimerRef.current) {
      clearTimeout(charCommitTimerRef.current);
      charCommitTimerRef.current = null;
    }

    // 单笔污染统计起点（收笔时汇入整字占比）
    strokePollutedRef.current = 0;
    strokeTotalRef.current = 0;

    gestureRecognizer.current.startStroke(clientX, clientY, e.pointerType);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    // 多指守卫：只跟踪起笔指针
    if (activePointerIdRef.current !== e.pointerId) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    if (!gestureRecognizer.current.getIsTracing()) return;

    // 蚀痕扰墨：书符区笔迹穿过蚀痕上空时手腕发蚀——点迹抖动，画得正也写得歪
    let ptX = clientX;
    let ptY = clientY;
    if (strokeZoneRef.current === 'CAST' && corruptZonesRef.current.length > 0) {
      const wX = clientX + cameraX.current;
      for (const z of corruptZonesRef.current) {
        if (z.life > 0 && Math.abs(wX - z.x) <= z.r) {
          const t = gameTimeRef.current;
          const idx = gestureRecognizer.current.getPoints().length;
          // 相关性摇摆（成段歪斜，视觉腕部发蚀）+ 逐点微颤
          ptX += Math.sin(t * 21 + idx * 1.9 + z.seed) * 6 + (Math.random() - 0.5) * 3;
          ptY += Math.cos(t * 24 + idx * 2.3 + z.seed) * 5 + (Math.random() - 0.5) * 2.4;
          // 污染采点统计（收笔结算蚀痕剥级）
          strokePollutedRef.current += 1;
          if (!corruptHintShownRef.current) {
            corruptHintShownRef.current = true;
            flashGestureBadge('「蚀」', '蚀痕扰墨 · 书字于痕上可驱之', 2600);
          }
          // 无头观测：本次会话被污染的采点数
          const dbg = (window as unknown as Record<string, any>).__inkGestureDebug;
          if (dbg) dbg.pollutedPoints = (dbg.pollutedPoints || 0) + 1;
          break;
        }
      }
    }

    gestureRecognizer.current.addPoint(ptX, ptY);
    strokeTotalRef.current += 1;

    // If dragging slowly in gesture mode, continuously lead the hero!
    // 分屏牵引法度：书符区（上）恒为纸绝不带跑角色；行止区（下）拖动引路
    // 笔速门控：快划（flick >0.55px/ms）不牵引——划招是出招不是引路，
    // 移动端「一划英雄先跑」的体验坑就此拔除；慢拖（≤0.55px/ms）才带跑
    const pts = gestureRecognizer.current.getPoints();
    let lastSpeed = Infinity;
    if (pts.length >= 2) {
      const a = pts[pts.length - 2];
      const b = pts[pts.length - 1];
      lastSpeed = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, b.time - a.time);
    }
    if (
      strokeZoneRef.current === 'ACT' &&
      pts.length > 5 &&
      lastSpeed <= 0.55 &&
      // 结印期间笔尖同样不带跑英雄：结印是出招承诺，滑笔意图由施法缓冲
      // 在收势后补发——否则牵引把英雄拽出 SKILL_ 姿势，缓冲与结印全部落空
      !heroRef.current.state.startsWith('SKILL_')
    ) {
      const worldX = clientX + cameraX.current;
      const clampedY = Math.max(LANE_MIN_Y.current, Math.min(LANE_MAX_Y.current, clientY));
      heroTargetMove.current = { x: worldX, y: clampedY };
    }
  };

  /** 经典手势 → 技能执行（挥毫模式与字诀模式的快速滑笔共用） */
  const executeGesture = (gesture: GestureResult) => {
    if (import.meta.env.DEV) {
      const dbgG = (window as unknown as Record<string, any>).__inkGestureDebug;
      if (dbgG) dbgG.lastGesture = { type: gesture.type, dir: gesture.direction ?? null };
    }
    const worldStartX = gesture.startX + cameraX.current;
    const worldEndX = gesture.endX + cameraX.current;
    const worldY = Math.max(LANE_MIN_Y.current, Math.min(LANE_MAX_Y.current, gesture.endY));

    // 起笔分区：上=书符区（画字施法） / 下=行止区（点地移形）
    const startInCastZone = gesture.startY < viewHRef.current * CAST_ZONE_RATIO;

    // 施法/攻击类手势即出招：清掉旧的点地漫步目标，
    // 防「划手势出招后角色仍走向旧落点」与「点敌出剑后继续行进」的残留移动
    if (gesture.type !== 'DRAG') {
      heroTargetMove.current = null;
    }

    // #10 施法缓冲：结印期间手势不丢弃——先入缓冲，收势回 IDLE 自动补发，
    // 写字/点敌/划招不再被施法动作吃掉；攻击后摇保持即点即发（连招取消已打通）
    const busyHero = heroRef.current;
    if (busyHero.state === 'DEAD') return;
    if (busyHero.state.startsWith('SKILL_')) {
      pendingGestureRef.current = {
        gesture,
        expiresAt: gameTimeRef.current + GESTURE_BUFFER_SEC,
      };
      if (gesture.type !== 'DRAG') flashGestureBadge('「蓄」', '结印收势 · 随势即发');
      return;
    }

    // Execute actions based on recognized gesture
    switch (gesture.type) {
      case 'TAP': {
        // Check if tap hit near enemy -> Attack!
        let hitEnemy = false;
        unitsRef.current.forEach((u) => {
          if (u.isEnemy && Math.hypot(u.x - worldEndX, u.y - worldY) <= 75) {
            hitEnemy = true;
          }
        });

        if (hitEnemy) {
          // 点敌出剑：两区通用（攻击意图明确，不算误触行进）
          triggerHeroAttack(worldEndX, worldY);
          flashGestureBadge('「点」', '落墨点煞');
        } else if (startInCastZone) {
          // 书符区空点：不移动（防「点其他地方误会朝对应地方行进」），首次轻提示分区用途
          if (!castZoneHintShownRef.current) {
            castZoneHintShownRef.current = true;
            flashGestureBadge('「书」', '此处画字施法 · 移步请点下方行止区', 2400);
          }
        } else {
          // Tap ground -> Glide move to position（仅行止区生效）
          heroTargetMove.current = { x: worldEndX, y: worldY };
          flashGestureBadge('「行」', '步移景从');
          sound.playPluck(523.25, 0.3);
        }
        break;
      }

      case 'SWIPE_HORIZONTAL': {
        // 「横」双向语义（朝向相对）：顺向横划 = 断水斩（突进攻击）；
        // 逆向横划 = 剑气逆寒（撤步剑气：后撤拉开身位，向面前敌阵荡出穿透剑气）
        const swipeDir: 1 | -1 = gesture.direction === 'LEFT' ? -1 : 1;
        if (swipeDir === heroRef.current.facing) {
          triggerSkillDashSlash(swipeDir === 1 ? 'RIGHT' : 'LEFT');
          flashGestureBadge('「横」', '断水东流');
        } else {
          triggerRetreatSlash();
          flashGestureBadge('「逆」', '剑气逆寒 · 撤步剑气');
        }
        break;
      }

      case 'SWIPE_DOWN': {
        // 「竖」- 笔落惊风 (Aerial Plunge / Slam)
        if (heroRef.current.isGrounded) {
          heroRef.current.altitudeZ = 20;
          heroRef.current.vz = 260;
          heroRef.current.isGrounded = false;
          safeTimeout(() => {
            triggerHeroAttack();
          }, 120);
        } else {
          triggerHeroAttack();
        }
        flashGestureBadge('「竖」', '笔落惊风');
        break;
      }

      case 'SWIPE_UP': {
        // 「提」- 轻功揽月 (Jump Leap)
        triggerHeroJump();
        flashGestureBadge('「提」', '轻功揽月');
        break;
      }

      case 'CIRCLE': {
        // 「圆」- 竹影墨盾 or 墨荷灵阵（读 ref 真相，避免节流 state 滞后误判）
        if (skillCdsRef.current.bamboo_shield <= 0) {
          triggerSkillBambooShield();
          flashGestureBadge('「圆」', '竹影护体');
        } else {
          triggerSkillInkLotus(worldStartX, worldY);
          flashGestureBadge('「周」', '墨荷灵阵');
        }
        break;
      }

      case 'ZIGZAG': {
        // 「折 / 撇捺」- 星河引毫 (Starlight Quill Barrage)
        triggerSkillStarlightBarrage();
        flashGestureBadge('「折」', '星河引毫');
        break;
      }

      case 'DRAG': {
        // 拖动引路仅行止区生效：书符区拖动视为画字起手，不带跑角色
        if (!startInCastZone) {
          heroTargetMove.current = { x: worldEndX, y: worldY };
        }
        break;
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    // 多指守卫：只处理起笔那根指针
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    const captured = canvasRef.current;
    if (captured?.hasPointerCapture?.(e.pointerId)) {
      try {
        captured.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }

    // 分屏路由：书符区（上）→ 字诀集字管线；行止区（下）→ 经典快速手势
    if (strokeZoneRef.current === 'CAST') {
      const strokePts = gestureRecognizer.current
        .getPoints()
        .map((p) => ({ x: p.x, y: p.y }));
      gestureRecognizer.current.endStroke();
      // 有效笔长门槛（与识别器 MIN_STROKE_PX 同源）：误触/掌缘不成笔，不污染集字
      let pathLen = 0;
      for (let i = 1; i < strokePts.length; i++) {
        pathLen += Math.hypot(
          strokePts[i].x - strokePts[i - 1].x,
          strokePts[i].y - strokePts[i - 1].y
        );
      }
      // 点煞：书符区点敌同样出剑（攻击意图明确，一个点不成字）——
      // 分屏后保留「点敌出剑两区通用」原则；触摸端容差放宽（手指轻点带滑移）
      const touchPtr = activePointerTypeRef.current !== 'mouse';
      const dotSlop = touchPtr ? 14 : 6;
      if (strokePts.length < 3 || pathLen < dotSlop) {
        const lastPt = strokePts[strokePts.length - 1];
        if (lastPt) {
          const worldX = lastPt.x + cameraX.current;
          const worldY = lastPt.y;
          const hitEnemy = unitsRef.current.some(
            (u) => u.isEnemy && u.hp > 0 && Math.hypot(u.x - worldX, u.y - worldY) <= 75
          );
          if (hitEnemy) {
            triggerHeroAttack(worldX, worldY);
            flashGestureBadge('「点」', '落墨点煞');
            return;
          }
        }
      }
      if (strokePts.length >= 2 && pathLen >= 6) {
        charStrokesRef.current.push(strokePts);
        // 汇入整字污染占比（蚀痕剥级在收笔判定时结算）
        charPollutedAccRef.current += strokePollutedRef.current;
        charTotalAccRef.current += strokePts.length;
        setCharStrokeCount(charStrokesRef.current.length);
        if (charStrokesRef.current.length >= CHAR_MAX_STROKES) {
          commitCharStrokes();
        } else {
          // 自信早判：最佳字的主模板笔数与有效笔数一致且写得足够正 → 立即施放；
          // 变体快写（笔数少于主模板）笔数不等 → 不早判，550ms 停笔判定兜底
          const peek = peekCharMatch({ strokes: charStrokesRef.current });
          if (
            peek &&
            peek.validCount === peek.primaryStrokes &&
            peek.rawScore <= CHAR_EARLY_COMMIT_SCORE
          ) {
            commitCharStrokes();
          } else {
            scheduleCharCommit();
          }
        }
      } else if (charStrokesRef.current.length > 0) {
        // 误触/掌缘不成笔：恢复此前被 pointerdown 暂停的待判定，已写笔画不悬挂
        scheduleCharCommit();
      }
      return;
    }

    // 无头透视：游戏侧真实笔画时长/点数/路径/指针类型（触摸阈值校准排查）
    if (import.meta.env.DEV) {
      const dbgS = (window as unknown as Record<string, any>).__inkGestureDebug;
      if (dbgS) {
        const sp = gestureRecognizer.current.getPoints();
        let pathAcc = 0;
        for (let i = 1; i < sp.length; i++) {
          pathAcc += Math.hypot(sp[i].x - sp[i - 1].x, sp[i].y - sp[i - 1].y);
        }
        dbgS.lastStroke = {
          durMs: sp.length > 1 ? Math.round(sp[sp.length - 1].time - sp[0].time) : 0,
          points: sp.length,
          pathLen: Math.round(pathAcc),
          ptr: activePointerTypeRef.current,
        };
      }
    }

    const gesture = gestureRecognizer.current.endStroke();
    if (!gesture) return;
    // 识别成功触觉反馈（轻震）
    if (gesture.type !== 'DRAG') triggerHaptic(12);

    executeGesture(gesture);
  };

  // 浏览器接管（系统手势/来电/通知下滑）→ 弃笔：半截笔画不触发任何技能
  const handlePointerCancel = (e: React.PointerEvent) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    gestureRecognizer.current.cancelStroke();
  };

  // 无头测试钩子（仅 dev 构建暴露，生产零开销）：验证书写不带跑角色等手势行为
  if (import.meta.env.DEV) {
    const dbg = window as unknown as Record<string, any>;
    if (!dbg.__inkGestureDebug) {
      dbg.__inkGestureDebug = {
        heroPos: () => ({ x: 0, y: 0 }),
        trace: [] as unknown[],
      };
    }
    dbg.__inkGestureDebug.heroPos = () => ({ x: heroRef.current.x, y: heroRef.current.y });
    // 状态机/分区/战况观测（无头实测用）：突刺收势/移动目标/基地血量/波次进度
    dbg.__inkGestureDebug.heroState = () => ({
      state: heroRef.current.state,
      stateTime: Math.round(heroRef.current.stateTime * 1000) / 1000,
      grounded: heroRef.current.isGrounded,
    });
    dbg.__inkGestureDebug.heroTarget = () => heroTargetMove.current;
    dbg.__inkGestureDebug.strokeZone = () => strokeZoneRef.current;
    // 蚀痕观测（无头验证用）：数量/位置/剩余寿命
    dbg.__inkGestureDebug.corruptZones = () =>
      corruptZonesRef.current.map((z) => ({
        x: Math.round(z.x),
        y: Math.round(z.y),
        r: z.r,
        life: Math.round(z.life * 10) / 10,
      }));
    // 蚀痕注入/清除（无头验证专用测试缝：与 spawnCorruptZone 同一落点管线）
    dbg.__inkGestureDebug.spawnCorruptZone = (x: number, y: number, r?: number) =>
      spawnCorruptZone(x, y, r);
    dbg.__inkGestureDebug.particlePool = () => particlePool.stats();
    // 次级池观测（Task 43）：剑气轨迹/特效环对象池统计快照
    dbg.__inkGestureDebug.fxPool = () => rendererRef.current?.fxPoolStats();
    dbg.__inkGestureDebug.clearCorruptZones = () => {
      corruptZonesRef.current = [];
    };
    // Boss 二阶段机制观测/无头驱动缝（spawnTestBoss 与正式 boss 同一 spawnUnit(isBoss=true) 管线，仅免 bossTime 等待）
    if (!dbg.__inkGestureDebug.bossPhase) {
      dbg.__inkGestureDebug.bossPhase = { slam: 0, summon: 0, strike: 0, lastSkill: '' };
    }
    dbg.__inkGestureDebug.bosses = () =>
      unitsRef.current
        .filter((u) => u.isBoss && u.hp > 0)
        .map((u) => ({
          type: u.type,
          enraged: !!u.enraged,
          hp: Math.round(u.hp),
          attack: u.attack,
          x: Math.round(u.x),
          bossSkillCd: u.bossSkillCd,
        }));
    dbg.__inkGestureDebug.spawnTestBoss = (type: string = 'GUARDIAN', x?: number) => {
      const known: UnitType[] = ['GUARDIAN', 'HARPIST', 'SWORD', 'ARCHER', 'RUNECASTER', 'PUPPET'];
      const t = known.includes(type as UnitType) ? (type as UnitType) : 'GUARDIAN';
      spawnUnit(t, true, x ?? WORLD_WIDTH - 200, undefined, true);
      return true;
    };
    // Task 46 锁纹墨傀验证缝：素体墨傀（非 Boss）/定向三源打击/甲态读数
    dbg.__inkGestureDebug.spawnPuppet = (x?: number) => {
      spawnUnit('PUPPET', true, x ?? WORLD_WIDTH - 200, undefined, false, 1);
      return true;
    };
    dbg.__inkGestureDebug.puppetStrike = (kind: 'melee' | 'projectile' | 'ability', dmg: number) => {
      const u = unitsRef.current.find((x) => x.isEnemy && x.type === 'PUPPET' && x.hp > 0);
      if (!u) return false;
      applyDamage(u, dmg, false, u.x, u.y, kind);
      return true;
    };
    dbg.__inkGestureDebug.puppetState = () => {
      const u = unitsRef.current.find((x) => x.isEnemy && x.type === 'PUPPET' && x.hp > 0);
      if (!u) return null;
      return {
        hp: Math.round(u.hp),
        maxHp: u.maxHp,
        armor: Math.round(u.runeArmorHp ?? 0),
        armorMax: u.runeArmorMax ?? 0,
        regenCd: +(u.runeArmorRegenCd ?? 0).toFixed(2),
      };
    };
    dbg.__inkGestureDebug.forceWeather = (type: string) => {
      const known: WeatherEvent['type'][] = [
        'INK_RAIN', 'POETIC_BREEZE', 'LUNAR_GLOW',
        'CRIMSON_ECLIPSE', 'PLUM_RAIN', 'FROST_DESCENT',
      ];
      const t = known.includes(type as WeatherEvent['type'])
        ? (type as WeatherEvent['type'])
        : 'INK_RAIN';
      weatherRef.current = {
        type: t,
        name: WEATHER_EFFECTS[t].name,
        description: WEATHER_EFFECTS[t].desc,
        duration: 15,
        timeRemaining: 15,
      };
      setActiveWeather(weatherRef.current);
      return true;
    };
    dbg.__inkGestureDebug.weatherState = () =>
      weatherRef.current
        ? {
            type: weatherRef.current.type,
            timeRemaining: +weatherRef.current.timeRemaining.toFixed(2),
          }
        : null;
    dbg.__inkGestureDebug.clearWeather = () => {
      weatherRef.current = null;
      setActiveWeather(null);
      return true;
    };
    dbg.__inkGestureDebug.forceEnrageBoss = (type?: string) => {
      const b = unitsRef.current.find(
        (u) => u.isBoss && u.hp > 0 && (!type || u.type === type)
      );
      if (!b) return false;
      if (!b.enraged) {
        b.enraged = true;
        b.attack = Math.round(b.attack * 1.25);
        b.speed = b.speed * 1.35;
      }
      b.bossSkillCd = 0.8;
      return true;
    };
    // 最近一次经典手势识别结果（无头透视 TAP/DRAG 误判排查；仅首次初始化，渲染不重置）
    if (dbg.__inkGestureDebug.lastGesture === undefined) {
      dbg.__inkGestureDebug.lastGesture = null;
    }
    dbg.__inkGestureDebug.forceVictory = () => {
      if (isGameOverRef.current || levelRef.current.endless) return false;
      enemyBaseHpRef.current = Math.min(5, enemyBaseHpRef.current);
      applyDamage('ENEMY_BASE', 10);
      return true;
    };
    dbg.__inkGestureDebug.battleState = () => ({
      enemyBaseHp: Math.round(enemyBaseHpRef.current),
      playerBaseHp: Math.round(playerBaseHpRef.current),
      enemyCount: unitsRef.current.filter((u) => u.isEnemy && u.hp > 0).length,
      friendlyCount: unitsRef.current.filter((u) => !u.isEnemy && u.hp > 0).length,
      waveDone: spawnedWavesRef.current.size,
      waveTotal: levelRef.current.enemySpawns?.length ?? 0,
      gameTime: Math.round(gameTimeRef.current * 10) / 10,
      bossSpawned: bossSpawnedRef.current,
      levelId: levelRef.current.id,
      levelTitle: levelRef.current.title,
      heroState: heroRef.current.state,
      skillCds: { ...skillCdsRef.current },
    });
    // 连招体系观测：连墨段位/伤害倍率/衔招窗口/文思段数/最近敌军（无头实测用）
    dbg.__inkGestureDebug.fxStats = () => ({
      particles: particlesRef.current.length,
      dragons: inkDragonsRef.current.length,
      inkSplats: inkSplatsRef.current.length,
      bossOnField: unitsRef.current.some((u) => u.isBoss && u.hp > 0),
      bossEnraged: unitsRef.current.some((u) => u.isBoss && u.enraged),
    });
    dbg.__inkGestureDebug.comboInfo = () => ({
      count: comboRef.current.count,
      tier: comboRef.current.tier,
      timer: Math.round(comboRef.current.timer * 1000) / 1000,
      maxTimer: Math.round(comboRef.current.maxTimer * 1000) / 1000,
      dmgMult: comboRef.current.dmgMult,
      chainReady: gameTimeRef.current - lastMeleeHitAtRef.current <= 1.15,
      charChain: charChainRef.current.count,
      heroAlive: heroRef.current.state !== 'DEAD',
      nearestEnemy: (() => {
        let best: { x: number; y: number; dist: number } | null = null;
        unitsRef.current.forEach((u) => {
          if (u.isEnemy && u.hp > 0) {
            const d = Math.hypot(u.x - heroRef.current.x, u.y - heroRef.current.y);
            if (!best || d < best.dist) best = { x: Math.round(u.x), y: Math.round(u.y), dist: Math.round(d) };
          }
        });
        return best;
      })(),
      heroX: Math.round(heroRef.current.x),
      cameraX: Math.round(cameraX.current),
      friendlyCount: unitsRef.current.filter((u) => !u.isEnemy && u.hp > 0).length,
    });
    // 本轮修复观测：部队快照（军令/护盾）/落兵队列/游戏时间（无头实测 HOLD·暂停波次·施法缓冲）
    dbg.__inkGestureDebug.units = () =>
      unitsRef.current.map((u) => ({
        x: Math.round(u.x),
        y: Math.round(u.y),
        isEnemy: u.isEnemy,
        type: u.type as string,
        hp: Math.round(u.hp),
        maxHp: Math.round(u.maxHp),
        attack: u.attack,
        shieldHp: Math.round(u.shieldHp),
        state: u.state as string,
      }));
    dbg.__inkGestureDebug.spawnQueue = () => pendingSpawnsRef.current.length;
    dbg.__inkGestureDebug.gameTime = () => Math.round(gameTimeRef.current * 100) / 100;
    dbg.__inkGestureDebug.armyCommand = () => armyCommandRef.current;
    // 原生捕获层指针轨迹（诊断指针捕获/弃笔；元素级去重防重渲染重复绑定）
    const cv = canvasRef.current as (HTMLCanvasElement & { __inkTraceBound?: boolean }) | null;
    if (cv && !cv.__inkTraceBound) {
      cv.__inkTraceBound = true;
      const rec = (ev: string) => (e: PointerEvent) => {
        dbg.__inkGestureDebug.trace.push({
          ev,
          x: Math.round(e.clientX),
          y: Math.round(e.clientY),
          id: e.pointerId,
          t: Math.round(performance.now()),
        });
        if (dbg.__inkGestureDebug.trace.length > 48) dbg.__inkGestureDebug.trace.shift();
      };
      cv.addEventListener('pointerdown', rec('down'), true);
      cv.addEventListener('pointermove', rec('move'), true);
      cv.addEventListener('pointerup', rec('up'), true);
      cv.addEventListener('pointercancel', rec('cancel'), true);
    }
  }

  // Main 60FPS Game Loop（依赖清空：内部全部读 ref，不再因状态变化销毁重建）
  // updateSimulation 通过 ref 晚绑定（定义于本 effect 之后）
  const updateSimulationRef = useRef<(dt: number) => void>(() => {});
  const lastSizeCheckRef = useRef(0);
  // 行云模式：帧累积器（30fps 节流）与帧率巡检（滚动均值）
  const frameAccRef = useRef(0);
  const fpsAccumRef = useRef(0);
  const fpsFramesRef = useRef(0);
  const fpsLowStreakRef = useRef(0);
  useEffect(() => {
    let animId: number;

    const gameLoop = (timestamp: number) => {
      let dt = Math.min(0.1, (timestamp - lastTimeRef.current) / 1000);
      lastTimeRef.current = timestamp;

      // 帧率巡检：滚动均值，持续低帧且未开行云 → 建议开启（每场至多一次）
      fpsAccumRef.current += dt;
      fpsFramesRef.current += 1;
      if (fpsAccumRef.current >= 2) {
        const avgFps = fpsFramesRef.current / fpsAccumRef.current;
        fpsAccumRef.current = 0;
        fpsFramesRef.current = 0;
        if (!qualityLowRef.current && !perfTipShownRef.current && gameTimeRef.current > 6) {
          if (avgFps < 42) {
            fpsLowStreakRef.current += 1;
            if (fpsLowStreakRef.current >= 3) {
              perfTipShownRef.current = true;
              setShowPerfTip(true);
              safeTimeout(() => setShowPerfTip(false), 12000);
            }
          } else {
            fpsLowStreakRef.current = 0;
          }
        }
      }

      // 行云模式 30fps 节流：不足 1/30s 的帧整体跳过（模拟+渲染同省）
      if (qualityLowRef.current) {
        frameAccRef.current += dt;
        if (frameAccRef.current < 1 / 30) {
          animId = requestAnimationFrame(gameLoop);
          return;
        }
        dt = Math.min(0.1, frameAccRef.current);
        frameAccRef.current = 0;
      }

      // 画布自愈：元素/位图/dpr 任一脱耦立即重同步（地址栏伸缩・旋转・分屏・缩放全兼容），250ms 节流防强制回流
      {
        const cv = canvasRef.current;
        const sync = syncCanvasSizeRef.current;
        if (cv && sync && timestamp - lastSizeCheckRef.current > 250) {
          lastSizeCheckRef.current = timestamp;
          const cw = cv.clientWidth;
          const ch = cv.clientHeight;
          const dprNow = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
          if (
            cw > 0 && ch > 0 &&
            (cw !== viewWRef.current ||
              ch !== viewHRef.current ||
              cv.width !== Math.round(cw * dprNow) ||
              cv.height !== Math.round(ch * dprNow))
          ) {
            sync();
          }
        }
      }

      if (hitStopTimerRef.current > 0) {
        hitStopTimerRef.current -= dt;
      } else if (!isPausedRef.current) {
        // 墨滞时刻：世界减速至 0.45x（剑仙在 updateSimulation 内速度补偿），计时走真实秒
        if (inkSlowTimerRef.current > 0) {
          inkSlowTimerRef.current -= dt;
          gameTimeRef.current += dt * 0.45;
          updateSimulationRef.current(dt * 0.45);
        } else {
          gameTimeRef.current += dt;
          if (!isGameOverRef.current) {
            updateSimulationRef.current(dt);
          }
        }
      }

      if (screenShakeRef.current.duration > 0) {
        screenShakeRef.current.duration -= dt;
        screenShakeRef.current.x = (Math.random() - 0.5) * screenShakeRef.current.intensity;
        screenShakeRef.current.y = (Math.random() - 0.5) * screenShakeRef.current.intensity;
        screenShakeRef.current.intensity *= 0.88;
      } else {
        screenShakeRef.current = { x: 0, y: 0, intensity: 0, duration: 0 };
      }

      // Render 2.5D Scene（暂停时仍渲染，但画面静止）
      if (rendererRef.current && canvasRef.current) {
        rendererRef.current.render(
          cameraX.current,
          levelRef.current,
          WORLD_WIDTH,
          LANE_MIN_Y.current,
          LANE_MAX_Y.current,
          playerBaseHpRef.current,
          playerBaseMaxHpRef.current,
          levelRef.current.endless ? enemyBaseMaxHpRef.current : enemyBaseHpRef.current,
          enemyBaseMaxHpRef.current,
          heroRef.current,
          unitsRef.current,
          lotusTrapsRef.current,
          projectilesRef.current,
          particlesRef.current,
          damageNumbersRef.current,
          sealStampsRef.current,
          wellsRef.current,
          gameTimeRef.current,
          screenShakeRef.current.x,
          screenShakeRef.current.y,
          inkDragonsRef.current,
          treasuresRef.current,
          inkSlowTimerRef.current > 0 ? inkSlowTimerRef.current / INK_SLOW_DURATION : 0,
          inkSplatsRef.current,
          corruptZonesRef.current,
          comboRef.current.tier,
          comboRef.current.count,
          weatherRef.current
        );

        // Render Real-time Calligraphy Brush Trail on screen
        const ctx = canvasRef.current.getContext('2d');
        if (ctx) {
          // 连墨段位染色：笔迹随段位由墨青渐至鎏金，指尖实时感知连击价值
          const inkTint = inkTintFor(comboRef.current.tier);
          gestureRecognizer.current.drawBrushTrail(ctx, inkTint);
          // 字诀墨稿预览：书符区已收笔画停笔判定前可见所书之字（随段位染色）
          if (charStrokesRef.current.length > 0) {
            drawCharStrokesPreview(ctx, charStrokesRef.current, inkTint);
          }
          // 字迹化灵：成字墨稿化作灵韵飞散（世界锚定，镜头移动不飘屏）
          const ghost = charGhostRef.current;
          if (ghost) {
            const ageMs = performance.now() - ghost.bornAt;
            const age = ageMs / 1000;
            if (age >= 0.95) {
              charGhostRef.current = null;
            } else {
              const fadeAlpha = Math.max(0, 1 - age / 0.95);
              const camDx = cameraX.current - ghost.camX0;
              ctx.save();
              ctx.translate(-camDx, -age * 24);
              drawCharStrokesPreview(ctx, ghost.strokes, ghost.tint, fadeAlpha);
              ctx.restore();
              // 沿写序发射灵韵粒子：字迹如被点燃，自起笔向收笔化灵而去
              if (ghost.totalPoints > 0 && age < 0.6) {
                const targetCursor = Math.min(
                  ghost.totalPoints,
                  Math.floor(ghost.totalPoints * (age / 0.6))
                );
                let emitted = 0;
                while (ghost.emitCursor < targetCursor && emitted < 14) {
                  const pt = ghost.flatPts[ghost.emitCursor];
                  ghost.emitCursor += 1;
                  emitted += 1;
                  if (!pt || Math.random() < 0.35) continue;
                  spawnParticle(particlesRef.current, {
                    id: `p_ghost_${Date.now()}_${ghost.emitCursor}`,
                    x: pt.x + ghost.camX0,
                    y: pt.y,
                    altitudeZ: 0,
                    vx: ghost.fx.vx + (Math.random() - 0.5) * 60,
                    vy: ghost.fx.vy + (Math.random() - 0.5) * 60,
                    vz: 30 + Math.random() * 60,
                    color: ghost.fx.color,
                    size: Math.random() * 2.6 + 1.4,
                    alpha: 1,
                    life: 0.55 + Math.random() * 0.3,
                    maxLife: 0.85,
                    type: ghost.fx.type,
                    vRot: (Math.random() - 0.5) * 6,
                  });
                }
              }
            }
          }
        }
      }

      animId = requestAnimationFrame(gameLoop);
    };

    animId = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(animId);
  }, []);

  // Update Simulation Physics in 2.5D（纯 ref 运算，不直接触发 setState）
  const updateSimulation = (dt: number) => {
    const hero = heroRef.current;
    const units = unitsRef.current;
    const now = gameTimeRef.current;
    const lv = levelRef.current;

    // 清算到期落兵（游戏时间驱动：暂停时 at 与 now 同冻结，恢复后按序补齐）
    if (pendingSpawnsRef.current.length > 0) {
      const dueSpawns = pendingSpawnsRef.current.filter((s) => s.at <= now);
      if (dueSpawns.length > 0) {
        pendingSpawnsRef.current = pendingSpawnsRef.current.filter((s) => s.at > now);
        dueSpawns.forEach((s) => spawnUnit(s.type, s.isEnemy, s.x, s.y, s.isBoss, s.diff));
      }
    }

    const weatherMult = weatherRef.current?.type === 'INK_RAIN' ? 3.0 : 1.0;
    inkRef.current +=
      (2.5 + progress.citadelUpgrades.gatherSpeedLevel * 0.6) *
      comboRef.current.inkBonusMultiplier *
      weatherMult *
      blessingMultsRef.current.inkGain *
      dt;
    heroEnergyRef.current = Math.min(
      100,
      heroEnergyRef.current + 2.8 * blessingMultsRef.current.energyGain * dt
    );

    // 墨龙卷冷却
    if (dragonCdRef.current > 0) dragonCdRef.current -= dt;

    // 文光护阁：墨阁持续缓慢自愈
    if (citadelRegenRef.current > 0 && playerBaseHpRef.current > 0) {
      playerBaseHpRef.current = Math.min(
        playerBaseMaxHpRef.current,
        playerBaseHpRef.current + citadelRegenRef.current * dt
      );
    }

    // 墨灵祝福：普通关卡按节奏提供三选一（无尽在波次逻辑中触发）
    if (
      !lv.endless &&
      !blessingOfferRef.current &&
      !isGameOverRef.current &&
      now >= nextBlessingTimeRef.current
    ) {
      nextBlessingTimeRef.current = now + 55;
      offerBlessings();
    }

    // Skill Cooldowns（ref 直减，HUD 节流同步）
    const cds = skillCdsRef.current;
    for (const k in cds) {
      if (cds[k] > 0) {
        cds[k] = Math.max(0, cds[k] - dt);
      }
    }

    // Combo Decay（ref 衰减；行云流水(12连)以上断连保留四成墨势，减少重爬挫败）
    const cb = comboRef.current;
    if (cb.timer > 0) {
      cb.timer -= dt;
      if (cb.timer <= 0) {
        if (cb.count >= 12) {
          const kept = Math.max(3, Math.floor(cb.count * 0.4));
          const keptInfo = tierInfoFor(kept);
          cb.count = kept;
          cb.tier = keptInfo?.tier ?? 'NONE';
          cb.timer = 0;
          cb.ratingText = keptInfo?.text ?? '';
          cb.inkBonusMultiplier = keptInfo?.ink ?? 1.0;
          cb.dmgMult = keptInfo?.dmg ?? 1.0;
          damageNumbersRef.current.push({
            id: `dmg_${Math.random()}`,
            x: hero.x,
            y: hero.y - hero.altitudeZ - 96,
            text: '墨势回落',
            color: '#a8a29e',
            alpha: 1,
            scale: 0.95,
            life: 0.9,
          });
        } else {
          cb.count = 0;
          cb.tier = 'NONE';
          cb.timer = 0;
          cb.ratingText = '';
          cb.inkBonusMultiplier = 1.0;
          cb.dmgMult = 1.0;
        }
      }
    }

    // Weather Events
    if (now >= nextWeatherEventTimeRef.current) {
      nextWeatherEventTimeRef.current = now + 40;
      const weatherTypes: WeatherEvent['type'][] = lv.endless
        ? ['INK_RAIN', 'POETIC_BREEZE', 'LUNAR_GLOW', 'CRIMSON_ECLIPSE', 'PLUM_RAIN', 'FROST_DESCENT']
        : ['INK_RAIN', 'POETIC_BREEZE', 'LUNAR_GLOW', 'PLUM_RAIN', 'FROST_DESCENT'];
      const pick = weatherTypes[Math.floor(Math.random() * weatherTypes.length)];

      weatherRef.current = {
        type: pick,
        name: WEATHER_EFFECTS[pick].name,
        description: WEATHER_EFFECTS[pick].desc,
        duration: 15,
        timeRemaining: 15,
      };
      setActiveWeather(weatherRef.current);
      // Task 48：异象入场所配古琴泛音按型分列（墨雨高泠/梅雨湿润/霜降清越）
      const weatherPitch: Record<WeatherEvent['type'], number> = {
        INK_RAIN: 880,
        POETIC_BREEZE: 659.25,
        LUNAR_GLOW: 783.99,
        CRIMSON_ECLIPSE: 440,
        PLUM_RAIN: 587.33,
        FROST_DESCENT: 523.25,
      };
      sound.playPluck(weatherPitch[pick], 1.2);
    }

    if (weatherRef.current) {
      if (weatherRef.current.timeRemaining > dt) {
        weatherRef.current.timeRemaining -= dt;
      } else {
        weatherRef.current = null;
        setActiveWeather(null);
      }
    }

    // Hero 2.5D Movement & Auto-Pathing
    if (hero.state === 'DEAD') {
      hero.reviveTimer -= dt;
      setHeroReviveTimer(Math.ceil(hero.reviveTimer));
      if (hero.reviveTimer <= 0) {
        hero.state = 'IDLE';
        hero.hp = hero.maxHp;
        hero.x = 220;
        hero.y = (LANE_MIN_Y.current + LANE_MAX_Y.current) * 0.5;
        setHeroReviving(false);
      }
    } else {
      if (hero.flinchTimer > 0) hero.flinchTimer -= dt;
      if (hero.shieldTimer > 0) {
        hero.shieldTimer -= dt;
        if (hero.shieldTimer <= 0) hero.shieldHp = 0;
      }
      if (hero.comboResetTimer > 0) {
        hero.comboResetTimer -= dt;
        if (hero.comboResetTimer <= 0) hero.comboIndex = 0;
      }

      // Jump Physics
      if (!hero.isGrounded) {
        hero.vz -= 850 * dt;
        hero.altitudeZ += hero.vz * dt;

        if (hero.altitudeZ <= 0) {
          hero.altitudeZ = 0;
          hero.vz = 0;
          hero.isGrounded = true;

          if (hero.state === 'ATTACK_AERIAL') {
            sound.playPlunge();
            triggerShake(8, 0.25);
            triggerSealStamp(hero.x, hero.y - 10, '灭');

            unitsRef.current.forEach((u) => {
              if (u.isEnemy && Math.hypot(u.x - hero.x, u.y - hero.y) <= 120) {
                applyDamage(u, hero.attack * 2.2, true, hero.x, hero.y);
                u.altitudeZ = 35;
                u.vz = 220;
              }
            });
            hero.state = 'IDLE';
          } else if (hero.state === 'JUMP') {
            hero.state = 'IDLE';
          }
        }
      }

      // Check input sources (Keyboard + Tap-to-move pathing)
      let inputX = 0;
      let inputY = 0;

      if (keysPressed.current['a'] || keysPressed.current['arrowleft']) inputX -= 1;
      if (keysPressed.current['d'] || keysPressed.current['arrowright']) inputX += 1;
      if (keysPressed.current['w'] || keysPressed.current['arrowup']) inputY -= 1;
      if (keysPressed.current['s'] || keysPressed.current['arrowdown']) inputY += 1;

      // Handle Tap/Drag Gesture Target Move
      if (heroTargetMove.current && inputX === 0 && inputY === 0) {
        const dx = heroTargetMove.current.x - hero.x;
        const dy = heroTargetMove.current.y - hero.y;
        const dist = Math.hypot(dx, dy);

        if (dist > 12) {
          // 行止区点地/拖动跟手：80px 缓停带内按距离比例减速（ease-out 归位），
          // 根治「满速抵达急停」与「拖动引路停-走-停」顿挫；下限 0.16 高于位移阈值 0.15，
          // 保证最后 12px 也能平滑蠕进而非悬挂在半路
          const ease = Math.max(0.16, Math.min(1, (dist - 12) / 80));
          inputX = (dx / dist) * ease;
          inputY = (dy / dist) * ease;
        } else {
          heroTargetMove.current = null;
        }
      }

      const inputMag = Math.hypot(inputX, inputY);
      if (inputMag > 1) {
        inputX /= inputMag;
        inputY /= inputMag;
      }

      const speedBonus = weatherRef.current?.type === 'POETIC_BREEZE' ? 1.35 : 1.0;
      // 墨滞时刻：世界减速，剑仙几乎全速行动（主角时间）
      const inkSlowBoost = inkSlowTimerRef.current > 0 ? 2.1 : 1.0;
      const effectiveHeroSpeed = hero.speed * speedBonus * inkSlowBoost * blessingMultsRef.current.speed;

      // ===== 技能姿势自动收势（根治突刺卡滞）=====
      // 「断水斩」突进为瞬发动作：0.35s 收势后自动回位——「突进→即行」两动作合为一体，
      // 不再永久卡在突进姿势（此前 SKILL_DASH 被移动锁与恢复条件双重排除，只能靠竖划解卡）
      if (hero.state === 'SKILL_DASH' && hero.stateTime > 0.35) {
        hero.state = 'IDLE';
      }
      // 其余技能结印姿势（竹影/笔阵/墨荷/临江仙/三江/归元）施毕 0.6s 自动收势，不残留定格
      if (
        hero.state.startsWith('SKILL_') &&
        hero.state !== 'SKILL_DASH' &&
        hero.stateTime > 0.6
      ) {
        hero.state = 'IDLE';
      }

      // #10 施法缓冲：收势回位后补发结印期间的手势（有效期按游戏时间计，暂停自动顺延）
      const bufferedGesture = pendingGestureRef.current;
      if (bufferedGesture && !hero.state.startsWith('SKILL_')) {
        pendingGestureRef.current = null;
        if (gameTimeRef.current <= bufferedGesture.expiresAt) {
          executeGesture(bufferedGesture.gesture);
        }
      }

      if (!hero.state.startsWith('ATTACK_')) {
        if (inputMag > 0.15) {
          hero.x = Math.max(120, Math.min(WORLD_WIDTH - 120, hero.x + inputX * effectiveHeroSpeed * dt));
          hero.y = Math.max(
            LANE_MIN_Y.current,
            Math.min(LANE_MAX_Y.current, hero.y + inputY * (effectiveHeroSpeed * 0.7) * dt)
          );

          if (inputMag > 0.3 && inputX !== 0) {
            // 朝向翻转死区：缓停带/跟手近距时不再因微小 dx 翻面抖动
            hero.facing = inputX > 0 ? 1 : -1;
          }

          if (hero.isGrounded) {
            hero.state = 'WALK';
          }
          hero.stateTime += dt;
        } else {
          if (hero.isGrounded && hero.state === 'WALK') {
            hero.state = 'IDLE';
          }
          hero.stateTime += dt;
        }
      } else {
        hero.stateTime += dt;
        // 攻击后摇走位（命中帧 0.24s 后允许 55% 移速提前走位，衔接即攻击取消）：
        // 连招不再「打一下顿一顿」，收招与起步融为一体——移动连贯性核心
        if (hero.stateTime > 0.24 && hero.isGrounded && inputMag > 0.15) {
          const recoverSpeed = effectiveHeroSpeed * 0.55;
          hero.x = Math.max(120, Math.min(WORLD_WIDTH - 120, hero.x + inputX * recoverSpeed * dt));
          hero.y = Math.max(
            LANE_MIN_Y.current,
            Math.min(LANE_MAX_Y.current, hero.y + inputY * (recoverSpeed * 0.7) * dt)
          );
          if (inputMag > 0.3 && inputX !== 0) {
            hero.facing = inputX > 0 ? 1 : -1;
          }
          hero.state = 'WALK';
        } else if (hero.stateTime > 0.35 && hero.isGrounded) {
          hero.state = 'IDLE';
        }
      }
    }

    // Camera follow hero（逻辑视宽，兼容高分屏）
    // 指数平滑按 dt 归一（0.12^(dt·60) 等效）：60fps 与 30fps 行云模式手感一致，
    // 消除低帧下相机拖沓、变帧率下跟拍松紧不一的漂移感（帧率不敏感 lerp）
    const viewW = viewWRef.current;
    const targetCamX = hero.x - viewW * 0.4;
    const clampedCamX = Math.max(0, Math.min(WORLD_WIDTH - viewW, targetCamX));
    const camLerp = 1 - Math.pow(0.88, Math.min(3, dt * 60));
    cameraX.current += (clampedCamX - cameraX.current) * camLerp;

    // Wave Progression（剧本波次：普通关卡）
    if (!lv.endless) {
      lv.enemySpawns.forEach((spawn, idx) => {
        if (now >= spawn.time && !spawnedWavesRef.current.has(idx)) {
          spawnedWavesRef.current.add(idx);
          for (let i = 0; i < spawn.count; i++) {
            pendingSpawnsRef.current.push({
              at: now + (i * 380) / 1000,
              type: spawn.unitType,
              isEnemy: true,
              x: WORLD_WIDTH - 140 - Math.random() * 60,
            });
          }
        }
      });

      if (now >= nextEnemyWaveTimeRef.current) {
        nextEnemyWaveTimeRef.current = now + lv.enemyWaveInterval;
        // 周期性基础波次：编成由关卡数据驱动（baselineWaves），缺省剑客打底
        const baseline: UnitType[] = lv.baselineWaves ?? ['SWORD'];
        baseline.forEach((unitT, i) => {
          pendingSpawnsRef.current.push({
            at: now + (i * 320) / 1000,
            type: unitT,
            isEnemy: true,
            x: WORLD_WIDTH - 140 - i * 14,
          });
        });
      }

      if (lv.boss && !bossSpawnedRef.current) {
        const baseDamaged = enemyBaseHpRef.current < enemyBaseMaxHpRef.current * 0.85;
        const timeThreshold = now >= (lv.bossTime ?? (lv.id === 5 ? 25 : 45));

        if (baseDamaged || timeThreshold) {
          bossSpawnedRef.current = true;
          setBossAnnounced(true);
          safeTimeout(() => setBossAnnounced(false), 4500);

          sound.playUltimate();
          triggerSealStamp(WORLD_WIDTH - 200, (LANE_MIN_Y.current + LANE_MAX_Y.current) * 0.5, '尊');
          // 特效强化：Boss 出场天地变色（震屏 + 玄墨迸发 + 暗红地面冲击环）
          triggerShake(10, 0.55);
          const bossSpawnX = WORLD_WIDTH - 200;
          const bossSpawnY = (LANE_MIN_Y.current + LANE_MAX_Y.current) * 0.5;
          rendererRef.current?.addFxRing(bossSpawnX, bossSpawnY, 'rgba(159, 18, 57, 0.9)', 12, 190, 0.5, 4, true);
          for (let i = 0; i < 16; i++) {
            spawnParticle(particlesRef.current, {
              id: `p_bossin_${Date.now()}_${i}`,
              x: bossSpawnX + (Math.random() - 0.5) * 70,
              y: bossSpawnY + (Math.random() - 0.5) * 46,
              altitudeZ: Math.random() * 90,
              vx: (Math.random() - 0.5) * 180,
              vy: (Math.random() - 0.5) * 90,
              vz: 60 + Math.random() * 130,
              color: i % 3 === 0 ? '#7f1d1d' : '#1c1917',
              size: Math.random() * 4.5 + 2,
              alpha: 1,
              life: 0.9,
              maxLife: 0.9,
              type: 'SMOKE',
            });
          }
          spawnUnit(lv.bossUnit ?? (lv.id === 5 ? 'GUARDIAN' : 'SWORD'), true, WORLD_WIDTH - 200, undefined, true);
        }
      }
    } else {
      // ===== 无尽试炼：波次无限递进，难度逐波攀升 =====
      if (now >= nextEnemyWaveTimeRef.current) {
        const waveNo = endlessWaveRef.current;
        nextEnemyWaveTimeRef.current = now + Math.max(5.5, lv.enemyWaveInterval - waveNo * 0.15);
        const diff = 1 + waveNo * 0.07;
        const count = Math.min(7, 2 + Math.floor(waveNo / 3));

        // 每 2 波墨灵赐福（波次越高，战斗越艰，祝福是活下去的关键）
        if (waveNo >= 2 && waveNo % 2 === 0 && !blessingOfferRef.current && !isGameOverRef.current) {
          offerBlessings();
        }

        // 兵种池随波次扩展
        const pool: UnitType[] = ['SWORD'];
        if (waveNo >= 3) pool.push('ARCHER');
        if (waveNo >= 5) pool.push('GUARDIAN');
        if (waveNo >= 7) pool.push('HARPIST');
        if (waveNo >= 9) pool.push('RUNECASTER');
        if (waveNo >= 11) pool.push('PUPPET');

        for (let i = 0; i < count; i++) {
          const pick = pool[Math.floor(Math.random() * pool.length)];
          pendingSpawnsRef.current.push({
            at: now + (i * 380) / 1000,
            type: pick,
            isEnemy: true,
            x: WORLD_WIDTH - 140 - Math.random() * 60,
            diff,
          });
        }

        // 每 5 波玄墨霸主压阵（入场预告即时播报，霸主本体走游戏时间队列压轴登场）
        if (waveNo % 5 === 0 && lv.boss) {
          pendingSpawnsRef.current.push({
            at: now + (count * 380) / 1000,
            type: 'GUARDIAN',
            isEnemy: true,
            x: WORLD_WIDTH - 200,
            isBoss: true,
            diff,
          });
          setBossAnnounced(true);
          safeTimeout(() => setBossAnnounced(false), 4500);
          sound.playUltimate();
        }

        // 每 10 波里程碑演出（鈐金卷轴 + 金砂）：与玄墨霸主同波叠加，卷轴位霸主横幅下方
        if (waveNo % 10 === 0) fireWaveMilestone(waveNo);

        endlessWaveRef.current += 1;
      }
    }

    // Update Lotus Traps（减速改为状态计算，不再永久污染单位速度）
    for (let i = lotusTrapsRef.current.length - 1; i >= 0; i--) {
      const trap = lotusTrapsRef.current[i];
      trap.duration -= dt;

      units.forEach((u) => {
        const d = Math.hypot(u.x - trap.x, u.y - trap.y);
        if (d <= trap.radius) {
          if (u.isEnemy) {
            u.hp -= (trap.dmgPerSec ?? 15) * dt;
          } else {
            if (!trap.isBloomed) {
              trap.isBloomed = true;
              u.hp = Math.min(u.maxHp, u.hp + 90);
              sound.playLotusBloom();
            }
          }
        }
      });

      if (trap.duration <= 0) {
        lotusTrapsRef.current.splice(i, 1);
      }
    }

    // ===== 文房四宝：下落弹跳 / 超时消散 / 剑仙拾取 / 集齐触发「文光焕彩」 =====
    for (let i = treasuresRef.current.length - 1; i >= 0; i--) {
      const tr = treasuresRef.current[i];
      tr.life -= dt;

      // 落地弹跳
      if (tr.altitudeZ > 0 || tr.vz !== 0) {
        tr.vz -= 700 * dt;
        tr.altitudeZ += tr.vz * dt;
        if (tr.altitudeZ <= 0) {
          tr.altitudeZ = 0;
          tr.vz = 0;
        }
      }

      // 拾取判定
      if (hero.state !== 'DEAD' && Math.hypot(hero.x - tr.x, hero.y - tr.y) < 60) {
        collectedTreasuresRef.current[tr.kind] = true;
        treasuresRef.current.splice(i, 1);
        sound.playGather();
        triggerSealStamp(hero.x, hero.y - 58, TREASURE_CHAR[tr.kind]);
        triggerHaptic(18);
        setTreasureCollected({ ...collectedTreasuresRef.current });

        // 集齐四宝 → 文光焕彩：绝意充满 + 全军治愈 + 墨韵大增
        if (TREASURE_KINDS.every((k) => collectedTreasuresRef.current[k])) {
          TREASURE_KINDS.forEach((k) => {
            collectedTreasuresRef.current[k] = false;
          });
          setTreasureCollected({ BRUSH: false, INK: false, PAPER: false, STONE: false });

          heroEnergyRef.current = 100;
          setHeroEnergy(100);
          inkRef.current += 120;
          setInk(inkRef.current);

          unitsRef.current.forEach((u) => {
            if (!u.isEnemy) {
              u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.35));
              damageNumbersRef.current.push({
                id: `wenguang_${Math.random()}`,
                x: u.x,
                y: u.y - 70,
                text: '文光焕彩！',
                color: '#facc15',
                alpha: 1,
                scale: 1.15,
                life: 1.1,
              });
            }
          });

          setStageBanner('文光焕彩 · 四宝归一，绝意盈胸！');
          safeTimeout(() => setStageBanner(null), 2800);
          sound.playUltimate();
          triggerShake(8, 0.35);
          triggerHaptic([30, 30, 30]);

          for (let pi = 0; pi < 32; pi++) {
            spawnParticle(particlesRef.current, {
              id: `wg_${pi}_${Math.random()}`,
              x: hero.x + (Math.random() - 0.5) * 260,
              y: hero.y + (Math.random() - 0.5) * 60,
              altitudeZ: Math.random() * 130,
              vx: (Math.random() - 0.5) * 150,
              vy: (Math.random() - 0.5) * 60,
              vz: Math.random() * 150,
              color: pi % 3 === 0 ? '#facc15' : pi % 3 === 1 ? '#38bdf8' : '#fef08a',
              size: Math.random() * 4 + 2,
              alpha: 1,
              life: 1.2,
              maxLife: 1.2,
              type: 'STAR',
            });
          }
        }
        continue;
      }

      if (tr.life <= 0) {
        treasuresRef.current.splice(i, 1);
      }
    }

    // ===== 墨龙卷：推进 + 尾迹 + 沿途横扫 =====
    for (let i = inkDragonsRef.current.length - 1; i >= 0; i--) {
      const dragon = inkDragonsRef.current[i];
      dragon.x += dragon.vx * dt;
      dragon.life -= dt;

      // 墨色尾迹
      if (Math.random() < 0.6) {
        spawnParticle(particlesRef.current, {
          id: `dk_${Math.random()}`,
          x: dragon.x - Math.sign(dragon.vx) * 20,
          y: dragon.y,
          altitudeZ: 30 + Math.random() * 45,
          vx: -dragon.vx * 0.08,
          vy: (Math.random() - 0.5) * 30,
          vz: 40 + Math.random() * 40,
          color: '#09090b',
          size: Math.random() * 4 + 2,
          alpha: 1,
          life: 0.5,
          maxLife: 0.5,
          type: 'INK',
        });
      }

      // 命中判定：每只敌军仅吃一次伤害 + 击退
      units.forEach((u) => {
        if (
          u.isEnemy &&
          u.hp > 0 &&
          !dragon.hitIds.has(u.id) &&
          Math.abs(u.x - dragon.x) < 72 &&
          Math.abs(u.y - dragon.y) < 55
        ) {
          dragon.hitIds.add(u.id);
          applyDamage(u, hero.attack * (dragon.dmgMult ?? 2.2), true, dragon.x, dragon.y, 'ability');
          u.x += Math.sign(dragon.vx) * (dragon.knockback ?? 45);
        }
      });

      if (dragon.life <= 0) {
        inkDragonsRef.current.splice(i, 1);
      }
    }

    // 地面墨渍贴花衰减
    for (let i = inkSplatsRef.current.length - 1; i >= 0; i--) {
      const sp = inkSplatsRef.current[i];
      sp.life -= dt;
      if (sp.life <= 0) inkSplatsRef.current.splice(i, 1);
    }

    // 蚀痕污染带自然消散（正字驱蚀另行即时清除）
    for (let i = corruptZonesRef.current.length - 1; i >= 0; i--) {
      const cz = corruptZonesRef.current[i];
      cz.life -= dt;
      if (cz.life <= 0) corruptZonesRef.current.splice(i, 1);
    }

    // Update Units
    for (let i = units.length - 1; i >= 0; i--) {
      const unit = units[i];

      if (unit.hp <= 0) {
        units.splice(i, 1);
        continue;
      }

      if (unit.flinchTimer > 0) unit.flinchTimer -= dt;
      unit.stateTime += dt;
      if (unit.attackCooldown > 0) unit.attackCooldown -= dt;
      // 锁纹墨甲重凝（Task 46）：甲碎六息后重凝满值，墨金环复现
      if (unit.isEnemy && unit.type === 'PUPPET' && (unit.runeArmorRegenCd ?? 0) > 0) {
        unit.runeArmorRegenCd = (unit.runeArmorRegenCd ?? 0) - dt;
        if ((unit.runeArmorRegenCd ?? 0) <= 0) {
          unit.runeArmorRegenCd = 0;
          unit.runeArmorHp = unit.runeArmorMax ?? 150;
          rendererRef.current?.addFxRing(unit.x, unit.y, 'rgba(201, 168, 106, 0.75)', 6, 46, 0.5, 4, true);
          sound.playPluck(329.63, 0.35);
        }
      }

      if (unit.altitudeZ > 0 || unit.vz !== 0) {
        unit.vz -= 800 * dt;
        unit.altitudeZ += unit.vz * dt;
        if (unit.altitudeZ <= 0) {
          unit.altitudeZ = 0;
          unit.vz = 0;
        }
      }

      const distToHero = Math.hypot(unit.x - hero.x, unit.y - hero.y);
      const isBuffedByHero = !unit.isEnemy && hero.state !== 'DEAD' && distToHero <= 230;
      const inSlowZone =
        unit.isEnemy &&
        lotusTrapsRef.current.some(
          (t) => Math.hypot(unit.x - t.x, unit.y - t.y) <= t.radius
        );
      const speedMult =
        (isBuffedByHero ? 1.25 : 1.0) *
        (weatherRef.current?.type === 'POETIC_BREEZE' && !unit.isEnemy ? 1.35 : 1.0) *
        (weatherRef.current?.type === 'CRIMSON_ECLIPSE' && unit.isEnemy ? 1.15 : 1.0) *
        (weatherRef.current?.type === 'PLUM_RAIN' && unit.isEnemy ? 0.75 : 1.0) *
        (inSlowZone ? 0.55 : 1.0);
      const effectiveSpeed = unit.speed * speedMult;

      // Boss 二阶段狂暴：血量跌破五成触发「暗墨狂姿」
      if (unit.isBoss && !unit.enraged && unit.hp < unit.maxHp * 0.5) {
        unit.enraged = true;
        unit.attack = Math.round(unit.attack * 1.25);
        unit.speed = unit.speed * 1.35;
        sound.playUltimate();
        triggerShake(12, 0.5);
        triggerSealStamp(unit.x, unit.y - 60, '狂');
        setStageBanner(`${unit.type === 'GUARDIAN' ? '玄墨狂姿 · 破阵' : '残红狂姿 · 破阵'}：敌首陷入暗墨狂暴！`);
        safeTimeout(() => setStageBanner(null), 3000);
      }

      // ===== Boss 二阶段专属机制（狂暴数值之上再开暗墨领域，按兵种三式循环） =====
      if (unit.isBoss && unit.isEnemy && unit.enraged && unit.hp > 0) {
        unit.bossSkillCd = (unit.bossSkillCd ?? 3.2) - dt;
        if (unit.bossSkillCd <= 0) {
          const dbgBoss = (window as unknown as Record<string, any>).__inkGestureDebug;
          if (unit.type === 'GUARDIAN') {
            // 墨震八荒：踞地践踏，震波重创近身全军（半径 240，武将七五折承伤）
            const R = 240;
            const dmg = Math.round(unit.attack * 1.6);
            for (const u of unitsRef.current) {
              if (!u.isEnemy && u.hp > 0 && Math.hypot(u.x - unit.x, u.y - unit.y) <= R) {
                applyDamage(u, dmg, true, unit.x, unit.y);
              }
            }
            const bh = heroRef.current;
            if (bh.state !== 'DEAD' && Math.hypot(bh.x - unit.x, bh.y - unit.y) <= R) {
              applyDamage('HERO', Math.round(dmg * 0.75), true, unit.x, unit.y);
            }
            rendererRef.current?.addFxRing(unit.x, unit.y, 'rgba(159, 18, 57, 0.85)', 10, R, 0.45, 6, true);
            triggerShake(11, 0.45);
            triggerSealStamp(unit.x, unit.y - 60, '震');
            sound.playUltimate();
            if (dbgBoss?.bossPhase) { dbgBoss.bossPhase.slam += 1; dbgBoss.bossPhase.lastSkill = '墨震八荒'; }
            unit.bossSkillCd = 8;
          } else if (unit.type === 'HARPIST') {
            // 弦召残响：弦音化卒——唤一对墨卒入阵（场上敌军 16 护栏防滚雪球）
            const foes = unitsRef.current.filter((u) => u.isEnemy && u.hp > 0).length;
            if (foes < 16) {
              spawnUnit('SWORD', true, Math.max(120, unit.x - 46));
              spawnUnit('SWORD', true, Math.max(120, unit.x - 92));
              triggerSealStamp(unit.x, unit.y - 60, '召');
              sound.playPluck(196, 0.5);
            }
            if (dbgBoss?.bossPhase) { dbgBoss.bossPhase.summon += 1; dbgBoss.bossPhase.lastSkill = '弦召残响'; }
            unit.bossSkillCd = 11;
          } else {
            // 影袭瞬步：向阵前瞬步 150 并挥出断金一刃（半径 110 溅射，武将七五折）
            unit.x = Math.max(120, unit.x - 150);
            const R2 = 110;
            const dmg2 = Math.round(unit.attack * 1.4);
            for (const u of unitsRef.current) {
              if (!u.isEnemy && u.hp > 0 && Math.hypot(u.x - unit.x, u.y - unit.y) <= R2) {
                applyDamage(u, dmg2, true, unit.x, unit.y);
              }
            }
            const sh = heroRef.current;
            if (sh.state !== 'DEAD' && Math.hypot(sh.x - unit.x, sh.y - unit.y) <= R2) {
              applyDamage('HERO', Math.round(dmg2 * 0.75), true, unit.x, unit.y);
            }
            rendererRef.current?.addFxRing(unit.x, unit.y, 'rgba(30, 30, 46, 0.9)', 8, R2, 0.4, 5, true);
            triggerSealStamp(unit.x, unit.y - 60, '影');
            sound.playPluck(146.83, 0.4);
            if (dbgBoss?.bossPhase) { dbgBoss.bossPhase.strike += 1; dbgBoss.bossPhase.lastSkill = '影袭瞬步'; }
            unit.bossSkillCd = 6;
          }
        }
      }

      if (unit.type === 'SCRIBE' && !unit.isEnemy) {
        if ((unit.carriedInk || 0) >= 15) {
          unit.facing = -1;
          unit.x -= effectiveSpeed * dt;
          unit.state = 'RETREAT';
          if (unit.x <= 130) {
            inkRef.current += (unit.carriedInk || 15) * comboRef.current.inkBonusMultiplier;
            unit.carriedInk = 0;
            sound.playGather();
          }
        } else {
          const targetWell = wellsRef.current[0];
          if (Math.abs(unit.x - targetWell.x) > 20) {
            unit.facing = 1;
            unit.x += effectiveSpeed * dt;
            unit.y += (targetWell.y - unit.y) * (1 - Math.pow(0.95, dt * 60));
            unit.state = 'WALK';
          } else {
            unit.state = 'MINE';
            unit.miningTimer = (unit.miningTimer || 0) + dt;
            if (unit.miningTimer >= 2.0) {
              unit.carriedInk = 15;
              unit.miningTimer = 0;
            }
          }
        }
        continue;
      }

      if (!unit.isEnemy) {
        if (armyCommandRef.current === 'HOLD') {
          // 坚守军令（P0-2 修复：此前 HOLD 只有 UI 无实装）：原地驻守，不推进不跟队，
          // 仅迎击进入攻击圈的目标（交战判定在下方通用逻辑，HOLD 不影响出手）
          if (unit.state !== 'ATTACK') unit.state = 'GUARD';
        } else if (armyCommandRef.current === 'DEFEND') {
          if (unit.x > 180) {
            unit.facing = -1;
            unit.x -= effectiveSpeed * dt;
            unit.state = 'RETREAT';
          }
        } else if (armyCommandRef.current === 'FOLLOW_HERO') {
          const targetX = hero.x + (Math.sin(unit.limbPhase) * 60);
          const targetY = hero.y + (Math.cos(unit.limbPhase) * 35);
          if (Math.hypot(unit.x - targetX, unit.y - targetY) > 35) {
            unit.facing = unit.x < targetX ? 1 : -1;
            const followLerp = 1 - Math.pow(0.92, dt * 60);
            unit.x += (targetX - unit.x) * followLerp;
            unit.y += (targetY - unit.y) * followLerp;
            unit.state = 'WALK';
          }
        }
      }

      let nearestTarget: UnitInstance | 'BASE' | 'HERO' | null = null;
      let minDistance = 9999;

      if (!unit.isEnemy) {
        units.forEach((other) => {
          if (other.isEnemy && other.hp > 0) {
            const d = Math.hypot(other.x - unit.x, (other.y - unit.y) * 1.5);
            if (other.x > unit.x && d < minDistance) {
              minDistance = d;
              nearestTarget = other;
            }
          }
        });

        const distToBase = WORLD_WIDTH - 100 - unit.x;
        if (distToBase > 0 && distToBase < minDistance) {
          minDistance = distToBase;
          nearestTarget = 'BASE';
        }
      } else {
        if (hero.state !== 'DEAD') {
          const dHero = Math.hypot(unit.x - hero.x, (unit.y - hero.y) * 1.5);
          if (unit.x > hero.x && dHero < minDistance) {
            minDistance = dHero;
            nearestTarget = 'HERO';
          }
        }

        units.forEach((other) => {
          if (!other.isEnemy && other.hp > 0) {
            const d = Math.hypot(unit.x - other.x, (unit.y - other.y) * 1.5);
            if (unit.x > other.x && d < minDistance) {
              minDistance = d;
              nearestTarget = other;
            }
          }
        });

        const distToBase = unit.x - 100;
        if (distToBase > 0 && distToBase < minDistance) {
          minDistance = distToBase;
          nearestTarget = 'BASE';
        }
      }

      if (unit.type === 'RUNECASTER' && nearestTarget) {
        // 咒师游斗：贴脸即退，咒距内吟唱遥书，过远则前压
        if (minDistance < 190) {
          unit.state = 'RETREAT';
          unit.facing = unit.isEnemy ? 1 : -1;
          unit.x += (unit.isEnemy ? 1 : -1) * effectiveSpeed * 0.9 * dt;
        } else if (minDistance <= unit.attackRange) {
          unit.state = 'ATTACK';
          unit.facing = unit.isEnemy ? -1 : 1;
          if (unit.attackCooldown <= 0) {
            unit.attackCooldown = 1 / UNIT_CONFIGS[unit.type].attackSpeed;
            const isBase = nearestTarget === 'BASE';
            const isHero = nearestTarget === 'HERO';
            const tgtUnit = isBase || isHero ? null : (nearestTarget as UnitInstance);
            const tx = isBase
              ? unit.isEnemy ? 100 : WORLD_WIDTH - 100
              : isHero
                ? hero.x
                : tgtUnit!.x;
            const ty = isBase ? unit.y : isHero ? hero.y : tgtUnit!.y;
            const dx = tx - unit.x;
            const dy = ty - unit.y;
            const dist = Math.max(60, Math.hypot(dx, dy));
            const orbSpeed = 300;
            sound.playPluck(164.81, 0.4);
            projectilesRef.current.push({
              id: `orb_${Date.now()}_${Math.random()}`,
              x: unit.x + unit.facing * 16,
              y: unit.y,
              altitudeZ: 30,
              targetX: tx,
              targetY: ty,
              vx: (dx / dist) * orbSpeed,
              vy: (dy / dist) * orbSpeed,
              vz: 0,
              damage: unit.attack,
              isEnemy: unit.isEnemy,
              type: 'DARK_ORB',
              duration: 0,
              maxDuration: dist / orbSpeed + 0.12,
            });
          }
        } else {
          unit.state = 'WALK';
          unit.facing = unit.isEnemy ? -1 : 1;
          unit.x += unit.facing * effectiveSpeed * dt;
        }
      } else if (nearestTarget && minDistance <= unit.attackRange) {
        unit.state = 'ATTACK';
        if (unit.attackCooldown <= 0) {
          unit.attackCooldown = 1 / UNIT_CONFIGS[unit.type].attackSpeed;

          if (unit.type === 'ARCHER') {
            sound.playArrow();
            projectilesRef.current.push({
              id: `arrow_${Date.now()}_${Math.random()}`,
              x: unit.x,
              y: unit.y,
              altitudeZ: 28,
              targetX: unit.x + unit.facing * 350,
              targetY: unit.y,
              vx: unit.facing * 440,
              vy: 0,
              vz: 0,
              damage: unit.attack,
              isEnemy: unit.isEnemy,
              type: 'ARROW',
              duration: 0,
              maxDuration: 1.2,
            });
          } else if (unit.type === 'HARPIST') {
            sound.playPluck(392, 0.6);
            projectilesRef.current.push({
              id: `wave_${Date.now()}_${Math.random()}`,
              x: unit.x,
              y: unit.y,
              altitudeZ: 22,
              targetX: unit.x + unit.facing * 280,
              targetY: unit.y,
              vx: unit.facing * 260,
              vy: 0,
              vz: 0,
              damage: unit.attack,
              isEnemy: unit.isEnemy,
              type: 'SOUNDWAVE',
              duration: 0,
              maxDuration: 1.1,
            });

            units.forEach((ally) => {
              if (ally.isEnemy === unit.isEnemy && Math.hypot(ally.x - unit.x, ally.y - unit.y) <= 220) {
                ally.hp = Math.min(ally.maxHp, ally.hp + 20);
              }
            });
          } else {
            sound.playSlash(false);
            // 霜降凝兵：霜气侵甲，敌军近战攻击 -15%（Task 48 天气扩展）
            const frostAtk =
              weatherRef.current?.type === 'FROST_DESCENT' && unit.isEnemy
                ? Math.round(unit.attack * 0.85)
                : unit.attack;
            if (nearestTarget === 'BASE') {
              applyDamage(unit.isEnemy ? 'PLAYER_BASE' : 'ENEMY_BASE', frostAtk);
            } else if (nearestTarget === 'HERO') {
              applyDamage('HERO', frostAtk, false, unit.x, unit.y);
            } else {
              applyDamage(nearestTarget, frostAtk, false, unit.x, unit.y);
            }
          }
        }
      } else {
        // DEFEND/HOLD 军令下我方不主动推进（HOLD 原地驻守 / DEFEND 退守墨阁一线）
        if (
          (armyCommandRef.current !== 'DEFEND' && armyCommandRef.current !== 'HOLD') ||
          unit.isEnemy
        ) {
          unit.state = 'WALK';
          unit.facing = unit.isEnemy ? -1 : 1;
          unit.x += unit.facing * effectiveSpeed * dt;
        }
      }
    }

    // Update Projectiles
    for (let i = projectilesRef.current.length - 1; i >= 0; i--) {
      const proj = projectilesRef.current[i];
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.duration += dt;

      if (proj.duration >= proj.maxDuration) {
        // 蚀文咒弹落空 → 咒力入地，蚀痕升腾
        if (proj.type === 'DARK_ORB') {
          spawnCorruptZone(proj.x, proj.y);
        }
        projectilesRef.current.splice(i, 1);
        continue;
      }

      let hit = false;
      units.forEach((u) => {
        if (u.isEnemy !== proj.isEnemy && u.hp > 0) {
          if (Math.abs(u.x - proj.x) < 26 && Math.abs(u.y - proj.y) < 32) {
            if (weatherRef.current?.type === 'FROST_DESCENT' && proj.isEnemy) {
              // 霜降凝兵：敌军弹体攻击 -15%（Task 48 天气扩展）
              applyDamage(u, Math.round(proj.damage * 0.85), false, proj.x, proj.y, proj.source ?? 'projectile');
            } else {
              applyDamage(u, proj.damage, false, proj.x, proj.y, proj.source ?? 'projectile');
            }
            hit = true;
          }
        }
      });

      if (proj.isEnemy && hero.state !== 'DEAD') {
        if (Math.abs(hero.x - proj.x) < 26 && Math.abs(hero.y - proj.y) < 35) {
          applyDamage('HERO', proj.damage, false, proj.x, proj.y);
          hit = true;
        }
      }

      if (hit && !proj.pierce) {
        projectilesRef.current.splice(i, 1);
      }
    }

    // Update Seals
    for (let i = sealStampsRef.current.length - 1; i >= 0; i--) {
      const stamp = sealStampsRef.current[i];
      stamp.life -= dt;
      stamp.alpha = stamp.life / stamp.maxLife;
      if (stamp.life <= 0) {
        sealStampsRef.current.splice(i, 1);
      }
    }

    // Update Particles
    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const p = particlesRef.current[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.altitudeZ !== undefined) {
        p.altitudeZ += (p.vz || 0) * dt;
      }
      p.life -= dt;
      p.alpha = p.life / p.maxLife;
      if (p.vRot) p.rotation = (p.rotation || 0) + p.vRot * dt;

      if (p.life <= 0) {
        // 池化回收 + 换出移除（反向迭代下与 splice(i,1) 等价且 O(1)）
        particlePool.release(p);
        const last = particlesRef.current.pop()!;
        if (i < particlesRef.current.length) particlesRef.current[i] = last;
      }
    }

    // 行云模式粒子预算：低载设备限制同屏粒子存量（裁最老，归还池）
    const maxParticles = qualityLowRef.current ? 130 : 420;
    if (particlesRef.current.length > maxParticles) {
      const overflow = particlesRef.current.length - maxParticles;
      const removed = particlesRef.current.splice(0, overflow);
      for (const rp of removed) particlePool.release(rp);
    }

    // Update Damage Numbers
    for (let i = damageNumbersRef.current.length - 1; i >= 0; i--) {
      const d = damageNumbersRef.current[i];
      d.y -= 26 * dt;
      d.life -= dt;
      d.alpha = Math.max(0, d.life / 0.75);
      if (d.life <= 0) {
        damageNumbersRef.current.splice(i, 1);
      }
    }

    armyCountRef.current = units.filter((u) => !u.isEnemy).length;
  };

  // 将 updateSimulation 晚绑定到游戏循环（避免循环 effect 依赖函数引用）
  updateSimulationRef.current = updateSimulation;

  // ===== HUD 节流同步：每 130ms 批量把 ref 真相同步到 React state（替代每帧 setState） =====
  useEffect(() => {
    const hudTimer = setInterval(() => {
      setInk(inkRef.current);
      setHeroHp(heroRef.current.hp);
      setHeroEnergy(heroEnergyRef.current);
      setSkillCds({ ...skillCdsRef.current });
      setCombo({ ...comboRef.current });
      setArmyCount(armyCountRef.current);
      setPlayerBaseHp(playerBaseHpRef.current);
      setEnemyBaseHp(enemyBaseHpRef.current);
      setEndlessWave(endlessWaveRef.current);
      setInkSlowLeft(inkSlowTimerRef.current > 0 ? inkSlowTimerRef.current : 0);

      // 战况详情：波次进度（剧本关）/当前波（无尽）/场上敌军/用时/双方基地血量/护盾/文思
      const lvNow = levelRef.current;
      const chainWindowOpen = gameTimeRef.current - charChainRef.current.lastAt <= 8;
      setBattleHud({
        waveDone: lvNow.endless ? endlessWaveRef.current : spawnedWavesRef.current.size,
        waveTotal: lvNow.endless ? 0 : lvNow.enemySpawns?.length ?? 0,
        enemyCount: unitsRef.current.filter((u) => u.isEnemy && u.hp > 0).length,
        timeSec: Math.floor(gameTimeRef.current),
        playerBasePct: Math.max(
          0,
          Math.round((playerBaseHpRef.current / Math.max(1, playerBaseMaxHpRef.current)) * 100)
        ),
        enemyBasePct: lvNow.endless
          ? -1
          : Math.max(0, Math.round((enemyBaseHpRef.current / Math.max(1, enemyBaseMaxHpRef.current)) * 100)),
        shieldHp: Math.max(0, Math.round(heroRef.current.shieldHp)),
        charChainN: chainWindowOpen ? charChainRef.current.count : 0,
      });
    }, 130);
    return () => clearInterval(hudTimer);
  }, []);

  const toggleSound = () => {
    const muted = sound.toggleMute();
    setIsMuted(muted);
  };

  return (
    <div
      className="hud-crisp relative w-full h-screen bg-stone-950 select-none overflow-hidden font-sans"
      style={{ height: '100dvh' }}
    >
      {/* Top Bar Header */}
      <header
        className="absolute top-0 left-0 right-0 z-20 flex flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 md:gap-4 md:px-6 py-2.5 bg-stone-950/85 backdrop-blur-md border-b border-stone-800"
        style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            onClick={onExit}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-stone-300 hover:text-white bg-stone-900 border border-stone-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">退出</span>
          </button>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-sm md:text-base font-bold tracking-wide text-stone-100 font-serif whitespace-nowrap shrink-0">
              {level.endless && (
                <span className="inline-flex items-center gap-1 mr-2 px-2 py-0.5 align-middle rounded-md bg-purple-950/80 border border-purple-700/60 text-[10px] font-bold text-purple-200">
                  <InfinityIcon className="w-3 h-3" />
                  第 {endlessWave} 波
                </span>
              )}
              {level.chapter} · {level.title}
            </span>
            {/* 战况详情行：波次进度 / 场上敌军 / 用时 / 双方基地完好度 */}
            <div className="flex items-center gap-2 text-[10px] font-mono text-stone-400 leading-none whitespace-nowrap overflow-hidden">
              <span title={level.endless ? '无尽试炼当前波次' : '敌军波次进度'}>
                {level.endless
                  ? `无尽第 ${battleHud.waveDone} 波`
                  : `波 ${battleHud.waveDone}/${battleHud.waveTotal}`}
              </span>
              <span className="text-stone-600">·</span>
              <span className="text-rose-400/90" title="场上存活敌军">
                敌 {battleHud.enemyCount}
              </span>
              <span className="text-stone-600">·</span>
              <span title="战斗用时">
                {String(Math.floor(battleHud.timeSec / 60)).padStart(2, '0')}:
                {String(battleHud.timeSec % 60).padStart(2, '0')}
              </span>
              <span className="text-stone-600">·</span>
              <span
                className={
                  battleHud.playerBasePct > 60
                    ? 'text-emerald-400/90'
                    : battleHud.playerBasePct > 30
                      ? 'text-amber-400/90'
                      : 'text-rose-400'
                }
                title="我方墨阁完好度"
              >
                墨阁 {battleHud.playerBasePct}%
              </span>
              {battleHud.enemyBasePct >= 0 && (
                <>
                  <span className="text-stone-600">·</span>
                  <span className="text-cyan-400/90" title="敌方大营完好度（打空即胜）">
                    敌营 {battleHud.enemyBasePct}%
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Army Commands Toolbar */}
        <div className="flex items-center gap-1.5 p-1 bg-stone-900/90 border border-stone-800 rounded-lg overflow-x-auto w-full md:w-auto md:max-w-none order-last md:order-none">
          <button
            onClick={() => setArmyCommand('DEFEND')}
            className={`px-2 md:px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
              armyCommand === 'DEFEND'
                ? 'bg-amber-700 text-amber-50 shadow-sm'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">坚守</span>墨阁
          </button>
          <button
            onClick={() => setArmyCommand('HOLD')}
            className={`px-2 md:px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
              armyCommand === 'HOLD'
                ? 'bg-stone-700 text-stone-50 shadow-sm'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">就地</span>御敌
          </button>
          <button
            onClick={() => setArmyCommand('FOLLOW_HERO')}
            className={`px-2 md:px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
              armyCommand === 'FOLLOW_HERO'
                ? 'bg-cyan-700 text-cyan-50 shadow-sm'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
            随君冲锋
          </button>
          <button
            onClick={() => setArmyCommand('ATTACK')}
            className={`px-2 md:px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
              armyCommand === 'ATTACK'
                ? 'bg-rose-800 text-rose-50 shadow-sm'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <Sword className="w-3.5 h-3.5" />
            全军破阵
          </button>
        </div>

        {/* Resources & Sound Action */}
        <div className="flex items-center gap-1.5 md:gap-3 shrink-0">
          {/* 暂停按钮 */}
          <button
            onClick={togglePause}
            className="p-2 text-stone-300 hover:text-white bg-stone-900 border border-stone-800 rounded-lg transition-colors cursor-pointer"
            title="暂停 (ESC / P)"
          >
            <Pause className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowGestureGuide((prev) => !prev)}
            className="p-1.5 text-stone-400 hover:text-stone-100 bg-stone-900 border border-stone-800 rounded-lg transition-colors cursor-pointer"
            title="手势指南"
          >
            <HelpCircle className="w-3.5 h-3.5 text-cyan-300" />
          </button>

          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-stone-900 border border-stone-800 rounded-lg">
            <span className="text-[11px] text-stone-400">墨韵</span>
            <span className="text-xs md:text-sm font-bold text-cyan-400 font-mono tabular-nums">
              {Math.floor(ink)}
            </span>
          </div>

          <button
            onClick={toggleQuality}
            title="行云模式：30帧 + 减特效（弱机省电利器）"
            className={`p-1.5 border rounded-lg transition-colors cursor-pointer ${
              qualityLow
                ? 'text-emerald-300 bg-emerald-950/60 border-emerald-700/60 shadow-[0_0_10px_rgba(52,211,153,0.35)]'
                : 'text-stone-400 hover:text-stone-100 bg-stone-900 border-stone-800'
            }`}
          >
            <Wind className="w-4 h-4" />
          </button>
          <button
            onClick={toggleSound}
            className="p-1.5 text-stone-400 hover:text-stone-100 bg-stone-900 border border-stone-800 rounded-lg transition-colors cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Full-Screen Unified Calligraphy Gesture Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        className="w-full h-full block touch-none select-none cursor-crosshair"
      />

      {/* 上下分区指示线：上=书符区（画字施法） / 下=行止区（划招移形）；分屏即法度恒显示 */}
      {(
        <div
          className="absolute left-0 right-0 z-10 pointer-events-none"
          style={{ top: `${CAST_ZONE_RATIO * 100}%` }}
        >
          <div
            className="h-px w-full"
            style={{
              background:
                'linear-gradient(90deg, transparent 4%, rgba(103,232,249,0.20) 22%, rgba(103,232,249,0.30) 50%, rgba(103,232,249,0.20) 78%, transparent 96%)',
            }}
          />
          <div className="relative">
            <span
              className="absolute left-3 -top-5 px-1.5 py-px text-[9px] font-serif tracking-[0.2em] rounded"
              style={{ color: 'rgba(165,243,252,0.42)', background: 'rgba(8,12,14,0.28)' }}
            >
              书符 · 画字施法
            </span>
            <span
              className="absolute right-3 top-1 px-1.5 py-px text-[9px] font-serif tracking-[0.2em] rounded"
              style={{ color: 'rgba(214,211,209,0.40)', background: 'rgba(8,12,14,0.28)' }}
            >
              行止 · 划招移形
            </span>
          </div>
        </div>
      )}

      {/* 文房四宝收集进度 + 已获墨灵祝福 */}
      <div className="absolute left-4 md:left-6 top-28 z-30 pointer-events-none flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-stone-950/80 border border-amber-800/50 rounded-xl backdrop-blur-sm shadow-xl">
          <Gem className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          {TREASURE_KINDS.map((k) => (
            <span
              key={k}
              className={`w-6 h-6 flex items-center justify-center rounded-md text-xs font-serif font-bold border transition-all ${
                treasureCollected[k]
                  ? 'bg-amber-400/90 border-amber-300 text-stone-950 shadow-[0_0_8px_rgba(250,204,21,0.7)] scale-110'
                  : 'bg-stone-900 border-stone-700 text-stone-600'
              }`}
            >
              {TREASURE_CHAR[k]}
            </span>
          ))}
        </div>
        {Object.keys(ownedBlessings).length > 0 && (
          <div className="flex flex-wrap items-center gap-1 max-w-[230px]">
            {BLESSINGS.filter((b) => ownedBlessings[b.id]).map((b) => (
              <span
                key={b.id}
                className="px-1.5 py-0.5 text-[10px] font-serif rounded-md bg-emerald-950/80 border border-emerald-700/50 text-emerald-200 backdrop-blur-sm"
              >
                {b.name} ×{ownedBlessings[b.id]}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 墨滞时刻倒计时指示 */}
      {inkSlowLeft > 0 && (
        <div className="absolute top-28 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-fade-in">
          <div className="px-4 py-1.5 bg-purple-950/85 border border-purple-500/60 rounded-xl backdrop-blur-md shadow-2xl text-center">
            <p className="text-xs font-serif font-bold text-purple-200 tracking-widest">
              墨滞时刻 · 天地凝墨
            </p>
            <div className="mt-1 w-32 h-1 bg-stone-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-purple-400 transition-all duration-100"
                style={{ width: `${Math.max(0, (inkSlowLeft / INK_SLOW_DURATION) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Floating Gesture Recognition Badge */}
      {gestureBadge && (
        <div className="absolute top-44 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-bounce">
          <div className="px-5 py-2 bg-stone-950/90 border border-cyan-500/70 rounded-2xl backdrop-blur-md shadow-2xl flex items-center gap-2">
            <span className="text-lg font-bold font-serif text-cyan-300">{gestureBadge.text}</span>
            <span className="text-xs font-serif text-stone-200">{gestureBadge.sub}</span>
          </div>
        </div>
      )}

      {/* 字诀：集字状态 / 判定结果（位于手势徽章下方） */}
      {charHint && (
        <div className="absolute top-56 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-fade-in">
          <div className="px-5 py-2 bg-stone-950/90 border border-amber-500/70 rounded-2xl backdrop-blur-md shadow-2xl flex items-center gap-2">
            <span className="text-lg font-bold font-serif text-amber-300">{charHint.text}</span>
            <span className="text-xs font-serif text-stone-200">{charHint.sub}</span>
          </div>
        </div>
      )}
      {/* 书写悬浮条：书符区有未判定笔画时浮现（退笔/重写后悔药） */}
      {charStrokeCount > 0 && !charHint && (
        <div className="absolute top-56 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div className="px-4 py-1.5 bg-stone-950/85 border border-amber-600/50 rounded-xl backdrop-blur-md flex items-center gap-2">
            <span className="text-xs font-serif text-amber-200 tracking-wider">
              ✍ 已书 {charStrokeCount} 笔 · 笔正即发 · 停笔亦判
            </span>
            <span className="text-[10px] font-serif text-amber-200/60 hidden md:inline">
              之断水 · 山墨盾 · 火笔阵 · 水墨荷 · 川三江 · 心归元 · 王临江
            </span>
            <button
              onClick={undoCharStroke}
              disabled={charStrokeCount === 0}
              className="px-1.5 py-0.5 text-[10px] rounded-md bg-stone-900 border border-amber-700/50 text-amber-200 enabled:hover:bg-amber-900/40 disabled:opacity-40 pointer-events-auto cursor-pointer"
              title="撤销上一笔"
            >
              退笔
            </button>
            <button
              onClick={clearCharStrokes}
              disabled={charStrokeCount === 0}
              className="px-1.5 py-0.5 text-[10px] rounded-md bg-stone-900 border border-amber-700/50 text-amber-200 enabled:hover:bg-amber-900/40 disabled:opacity-40 pointer-events-auto cursor-pointer"
              title="清空重写"
            >
              重写
            </button>
          </div>
        </div>
      )}

      {/* Gesture Quick Guide Overlay Modal */}
      {showGestureGuide && (
        <div className="absolute top-16 right-4 md:right-6 z-40 max-w-xs p-4 bg-stone-900/95 border border-stone-700 rounded-2xl shadow-2xl backdrop-blur-md text-xs text-stone-300 space-y-2 animate-fade-in font-sans max-h-[75vh] overflow-y-auto">
          <div className="flex items-center justify-between font-serif font-bold text-amber-200 border-b border-stone-800 pb-1.5">
            <span>操控心诀 · 挥毫归一</span>
            <button
              onClick={() => setShowGestureGuide(false)}
              className="text-stone-400 hover:text-white"
            >
              ✕
            </button>
          </div>
          <p className="text-[11px] font-bold text-cyan-300">
            【挥毫操控 · 全平台统一】上下分屏各司其职：上区书字施法、下区划招移形；右下技能按钮随时可点，电脑端键盘全程待命！
          </p>
          <div className="rounded-lg border border-cyan-800/50 bg-stone-950/60 px-2 py-1.5 space-y-0.5">
            <p className="text-[11px] font-bold text-cyan-200">【上下分屏 · 各司其职】</p>
            <p className="text-cyan-100/90">屏幕偏上＝书符区：以指书字，逐笔集字停笔判定，只出招不误走</p>
            <p className="text-cyan-100/90">屏幕偏下＝行止区：快速划招（横竖提圆折）、点地漫步、拖动引路、点敌出剑</p>
            <p className="text-[10px] text-stone-400">写坏按 C 清纸重写；书写中可点悬浮条「退笔/重写」</p>
            <p className="text-[10px] text-cyan-200/75">手机端：轻点选敌 · 快划出招（慢划也算） · 慢拖引路——笔速自动分辨，划招不再带跑英雄</p>
          </div>
          <p><strong className="text-cyan-300">轻点地面（下区）：</strong>剑仙踏墨巡行至该位置</p>
          <p><strong className="text-cyan-300">轻点敌军：</strong>施展落墨三式剑招</p>
          <p><strong className="text-cyan-300">「横」划：</strong>化身墨影疾驰【断水斩】</p>
          <p><strong className="text-cyan-300">「竖」划：</strong>凌空暴扣【笔落惊风俯冲斩】</p>
          <p><strong className="text-cyan-300">「提」划（向上）：</strong>轻功腾跃跳起</p>
          <p><strong className="text-cyan-300">「画圆」⭕：</strong>释放【竹影墨盾 / 墨荷灵阵】</p>
          <p><strong className="text-cyan-300">「折」划（Z型）：</strong>万毫齐发【星河笔阵】</p>
          <div className="pt-1.5 border-t border-stone-800">
            <p className="text-[11px] font-bold text-teal-300">【双武器 · V 键或右下按钮切换】</p>
            <p className="text-teal-200">「青霜剑」三式震退+重斩前击 ·「青罗伞」旋伞回雪周身击退、护盾+30%、身法+7%</p>
          </div>
          <div className="pt-1.5 border-t border-stone-800">
            <p className="text-[11px] font-bold text-amber-300">
              【字诀 · 以指书字】在书符区（屏幕上半）直接逐笔写整个字，停笔自动判定：
            </p>
            <p className="text-amber-200">「之」→ 断水斩 ·「山」→ 竹影墨盾 ·「火」→ 星河笔阵</p>
            <p className="text-amber-200">「水」→ 墨荷灵阵 ·「川」→ 三江引 ·「心」→ 墨心归元</p>
            <p className="text-amber-200">「王」→ 临江仙（需绝意满）·「墨」→ 万墨归一（全屏墨爆）</p>
            <p className="text-amber-200">「龙」→ 唤墨龙（三龙扫场）</p>
            <p className="text-[10px] text-stone-400">笔顺随意、大小随意；笔数齐且写得正立即施放（无需久停）；「之」「山」「墨」「龙」支持连笔快写</p>
            <p className="text-[10px] text-stone-400">书写时角色站定不被笔尖牵引；写坏了按 C 清纸，或点浮签上的「退笔 / 重写」</p>
            <p className="text-[10px] text-stone-400">字写得越正评级越高：神品 ×1.35 · 妙品 ×1.15 · 能品 ×1.0</p>
          </div>
          <div className="pt-1 border-t border-stone-800 text-[10px] text-stone-400 space-y-1">
            <p>* 电脑端键盘（WASD/J/Q/W/E/R/G/H/Space）全程原生支持！G＝万墨归一 · H＝唤墨龙</p>
            <p className="text-amber-300/80">
              ★ 连招体系：连墨越高伤害越高（伤×至多1.35）· 暴击延长连墨窗 · 断连保留四成墨势 ·
              普攻命中后 1.1 秒内接技能触发「衔招」增伤22% · 8秒内连写字诀叠「文思」每段+10%
            </p>
            <p className="text-amber-300/80">
              ★ 连墨 45 触发「墨龙卷」· 集齐文房四宝触发「文光焕彩」· 残血自动入「墨滞时刻」
            </p>
          </div>
        </div>
      )}

      {/* Active Calligraphy Combo Rating HUD —— 连墨段位 + 伤害倍率 + 衔招徽记 */}
      {combo.count >= 3 && (
        <div className="absolute top-14 right-6 z-30 pointer-events-none flex flex-col items-end animate-fade-in">
          <div className="flex items-center gap-2 px-3 py-1 bg-stone-950/80 border border-amber-600/60 rounded-xl backdrop-blur-sm shadow-xl">
            <Flame className="w-4 h-4 text-amber-400 animate-pulse" />
            <span className="text-sm font-bold font-mono text-amber-300">
              {combo.count} 连墨
            </span>
            <span className="text-xs font-serif font-bold text-amber-100">
              【{combo.ratingText}】
            </span>
            <span className="text-[10px] font-bold text-orange-300 font-mono">
              伤 ×{combo.dmgMult.toFixed(2)}
            </span>
          </div>
          <div className="w-24 h-1 bg-stone-800 rounded-full mt-1 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-75"
              style={{ width: `${Math.min(100, (combo.timer / combo.maxTimer) * 100)}%` }}
            />
          </div>
          {chainReady && (
            <div className="mt-1 flex items-center gap-1 px-2 py-0.5 bg-stone-950/85 border border-amber-400/70 rounded-lg backdrop-blur-sm animate-fade-in">
              <Zap className="w-3 h-3 text-amber-300" />
              <span className="text-[10px] font-bold text-amber-200 font-serif tracking-wider">
                衔 · 技能增伤中
              </span>
            </div>
          )}
        </div>
      )}

      {/* Dynamic Weather Event Indicator */}
      {activeWeather && (
        <div className="absolute top-14 left-6 z-30 pointer-events-none flex items-center gap-2 px-3 py-1.5 bg-stone-950/80 border border-cyan-800/60 rounded-xl backdrop-blur-sm shadow-xl">
          {activeWeather.type === 'INK_RAIN' && <CloudRain className="w-4 h-4 text-cyan-400" />}
          {activeWeather.type === 'POETIC_BREEZE' && <Wind className="w-4 h-4 text-emerald-400" />}
          {activeWeather.type === 'LUNAR_GLOW' && <Moon className="w-4 h-4 text-amber-300" />}
          {activeWeather.type === 'CRIMSON_ECLIPSE' && <MoonStar className="w-4 h-4 text-rose-400" />}
          {activeWeather.type === 'PLUM_RAIN' && <CloudDrizzle className="w-4 h-4 text-pink-300" />}
          {activeWeather.type === 'FROST_DESCENT' && <Snowflake className="w-4 h-4 text-sky-200" />}
          <div>
            <p className="text-xs font-serif font-bold text-stone-100">
              异象 · {activeWeather.name}
            </p>
            <p className="text-[10px] text-stone-400 font-serif">
              {activeWeather.description} ({Math.ceil(activeWeather.timeRemaining)}s)
            </p>
          </div>
        </div>
      )}

      {/* Poetic Verse Announcement Banner */}
      {stageBanner && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 pointer-events-none text-center animate-fade-in max-w-sm md:max-w-md w-full px-4">
          <div className="px-6 py-3.5 bg-stone-950/90 border border-stone-800 rounded-2xl backdrop-blur-md shadow-2xl">
            <p className="text-base md:text-lg font-serif font-semibold tracking-widest text-amber-100">
              {stageBanner}
            </p>
            <p className="mt-1 text-[11px] text-stone-400 font-serif tracking-wider">
              {level.poeticAuthor}
            </p>
          </div>
        </div>
      )}

      {/* 开战卷首语：本折剧情引言（纸卷风，8s 自散） */}
      {storyHead && (
        <div className="absolute top-44 left-1/2 -translate-x-1/2 z-20 pointer-events-none text-center animate-fade-in max-w-xs sm:max-w-sm md:max-w-md w-full px-4">
          <div className="px-5 py-2.5 bg-stone-900/85 border-x border-amber-900/40 rounded-md backdrop-blur-sm shadow-xl">
            <p className="text-[10px] text-amber-500/80 font-serif tracking-[0.3em] mb-0.5">卷首语</p>
            <p className="text-xs md:text-sm text-stone-200 font-serif leading-relaxed">
              {storyHead}
            </p>
          </div>
        </div>
      )}

      {/* Boss Announcement Banner */}
      {bossAnnounced && level.boss && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 z-30 pointer-events-none text-center">
          <div className="px-6 py-2.5 bg-rose-950/90 border border-rose-800 rounded-xl backdrop-blur-md shadow-2xl">
            <p className="text-xs text-rose-300 font-mono tracking-widest">警告 · 敌阵宿敌降临</p>
            <p className="text-base md:text-lg font-serif font-bold text-rose-100 tracking-wider">
              {level.boss.name} · {level.boss.title}
            </p>
          </div>
        </div>
      )}

      {/* 无尽试炼·波次里程碑横幅（鈐金卷轴，每十波一演出） */}
      {waveMilestone && (
        <div className="absolute top-[8.5rem] left-1/2 -translate-x-1/2 z-30 pointer-events-none text-center animate-fade-in max-w-xs sm:max-w-sm w-full px-4">
          <div className="relative px-6 py-3 bg-stone-950/90 border border-amber-700/60 rounded-xl backdrop-blur-md shadow-2xl">
            <span className="absolute -top-px left-4 right-4 h-px bg-gradient-to-r from-transparent via-amber-400/80 to-transparent" />
            <p className="text-[10px] text-amber-500/90 font-serif tracking-[0.3em] mb-0.5">
              无尽长卷 · 第 {waveMilestone.wave} 波
            </p>
            <p className="text-base md:text-lg font-serif font-bold tracking-widest text-amber-200">
              {waveMilestone.title}
            </p>
            <p className="mt-0.5 text-[11px] text-stone-400 font-serif tracking-wider">
              {waveMilestone.verse}
            </p>
          </div>
        </div>
      )}

      {/* Hero Reviving Overlay */}
      {heroReviving && (
        <div className="absolute top-36 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div className="px-5 py-2 bg-stone-900/90 border border-rose-900/50 rounded-xl backdrop-blur-sm text-center">
            <p className="text-xs text-rose-400 font-medium">剑仙重伤调息中</p>
            <p className="text-sm font-bold text-stone-100 font-mono tabular-nums">
              {heroReviveTimer} 秒后墨阁重塑真身
            </p>
          </div>
        </div>
      )}

      {/* Compact Troop Recruitment Dock (Always Accessible on Top or Bottom) */}
      <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 p-1.5 bg-stone-950/80 backdrop-blur-md border border-stone-800 rounded-xl shadow-2xl">
        <button
          onClick={() => recruitUnit('SCRIBE')}
          disabled={ink < UNIT_CONFIGS.SCRIBE.cost || armyCount >= maxArmy}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-all ${
            ink >= UNIT_CONFIGS.SCRIBE.cost && armyCount < maxArmy
              ? 'bg-stone-900 hover:bg-stone-800 border-stone-700 text-stone-200 cursor-pointer active:scale-95'
              : 'bg-stone-900/40 border-stone-800/40 text-stone-600 cursor-not-allowed'
          }`}
          title="采墨侍 (50 墨)"
        >
          <Feather className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-[11px] font-serif">采墨</span>
          <span className="text-[10px] text-cyan-300 font-mono">50</span>
        </button>

        <button
          onClick={() => recruitUnit('SWORD')}
          disabled={ink < UNIT_CONFIGS.SWORD.cost || armyCount >= maxArmy}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-all ${
            ink >= UNIT_CONFIGS.SWORD.cost && armyCount < maxArmy
              ? 'bg-stone-900 hover:bg-stone-800 border-stone-700 text-stone-200 cursor-pointer active:scale-95'
              : 'bg-stone-900/40 border-stone-800/40 text-stone-600 cursor-not-allowed'
          }`}
          title="折柳剑客 (100 墨)"
        >
          <Sword className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-[11px] font-serif">折柳</span>
          <span className="text-[10px] text-cyan-300 font-mono">100</span>
        </button>

        {level.id >= 2 && (
          <button
            onClick={() => recruitUnit('ARCHER')}
            disabled={ink < UNIT_CONFIGS.ARCHER.cost || armyCount >= maxArmy}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-all ${
              ink >= UNIT_CONFIGS.ARCHER.cost && armyCount < maxArmy
                ? 'bg-stone-900 hover:bg-stone-800 border-stone-700 text-stone-200 cursor-pointer active:scale-95'
                : 'bg-stone-900/40 border-stone-800/40 text-stone-600 cursor-not-allowed'
            }`}
            title="抚竹射手 (180 墨)"
          >
            <Crosshair className="w-3.5 h-3.5 text-lime-400" />
            <span className="text-[11px] font-serif">抚竹</span>
            <span className="text-[10px] text-cyan-300 font-mono">180</span>
          </button>
        )}

        {level.id >= 3 && (
          <button
            onClick={() => recruitUnit('GUARDIAN')}
            disabled={ink < UNIT_CONFIGS.GUARDIAN.cost || armyCount >= maxArmy}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-all ${
              ink >= UNIT_CONFIGS.GUARDIAN.cost && armyCount < maxArmy
                ? 'bg-stone-900 hover:bg-stone-800 border-stone-700 text-stone-200 cursor-pointer active:scale-95'
                : 'bg-stone-900/40 border-stone-800/40 text-stone-600 cursor-not-allowed'
            }`}
            title="墨岩卫 (280 墨)"
          >
            <Shield className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[11px] font-serif">墨岩</span>
            <span className="text-[10px] text-cyan-300 font-mono">280</span>
          </button>
        )}

        {level.id >= 4 && (
          <button
            onClick={() => recruitUnit('HARPIST')}
            disabled={ink < UNIT_CONFIGS.HARPIST.cost || armyCount >= maxArmy}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-all ${
              ink >= UNIT_CONFIGS.HARPIST.cost && armyCount < maxArmy
                ? 'bg-stone-900 hover:bg-stone-800 border-stone-700 text-stone-200 cursor-pointer active:scale-95'
                : 'bg-stone-900/40 border-stone-800/40 text-stone-600 cursor-not-allowed'
            }`}
            title="鸣筝琴师 (380 墨)"
          >
            <Music className="w-3.5 h-3.5 text-purple-400" />
            <span className="text-[11px] font-serif">鸣筝</span>
            <span className="text-[10px] text-cyan-300 font-mono">380</span>
          </button>
        )}
      </div>

      {/* 行云模式低帧建议浮签（帧率巡检自动触发，每场至多一次） */}
      {showPerfTip && !qualityLow && (
        <div className="absolute bottom-36 left-4 md:left-6 z-40 pointer-events-auto flex items-center gap-2 px-3 py-2 bg-stone-950/90 border border-emerald-800/60 rounded-xl backdrop-blur-md shadow-2xl animate-fade-in max-w-[92%]">
          <Wind className="w-4 h-4 text-emerald-300 shrink-0" />
          <span className="text-[11px] font-serif text-stone-200">检测到画面吃紧，建议开启行云模式（30帧 · 减特效）</span>
          <button onClick={toggleQuality} className="px-2 py-0.5 text-[11px] font-bold font-serif bg-emerald-700 text-emerald-50 rounded-md hover:bg-emerald-600 transition-colors cursor-pointer shrink-0">开启</button>
          <button onClick={() => setShowPerfTip(false)} className="px-1.5 py-0.5 text-[11px] text-stone-400 hover:text-stone-200 transition-colors cursor-pointer shrink-0">忽略</button>
        </div>
      )}

      {/* Floating Bottom HUD: Hero Health & Luminous Ultimate Seal */}
      <div className="absolute bottom-4 left-3 right-3 md:left-6 md:right-6 z-20 flex flex-col md:flex-row items-stretch md:items-end gap-2 md:justify-between pointer-events-none pb-[env(safe-area-inset-bottom)]">
        {/* Left: Hero Stats & Gesture Mode prompt */}
        <div className="flex flex-col items-start gap-1.5 pointer-events-auto min-w-0 max-w-full">
          {/* 增益实时 chips：墨盾厚度 / 文思连段（8s 窗内） */}
          {(battleHud.shieldHp > 0 || battleHud.charChainN > 1) && (
            <div className="flex items-center gap-1.5">
              {battleHud.shieldHp > 0 && (
                <span
                  className="px-2 py-0.5 text-[10px] font-serif font-bold rounded-lg bg-cyan-950/85 border border-cyan-600/60 text-cyan-200 backdrop-blur-sm animate-fade-in"
                  title="竹影墨盾剩余护体墨量"
                >
                  墨盾 {battleHud.shieldHp}
                </span>
              )}
              {battleHud.charChainN > 1 && (
                <span
                  className="px-2 py-0.5 text-[10px] font-serif font-bold rounded-lg bg-amber-950/85 border border-amber-500/60 text-amber-200 backdrop-blur-sm animate-fade-in"
                  title="字诀文思连段：8 秒内连续写中，每段 +10% 增伤（至多 +30%）"
                >
                  文思 ×{battleHud.charChainN} · 伤+
                  {Math.min(30, (battleHud.charChainN - 1) * 10)}%
                </span>
              )}
            </div>
          )}
          <div className="flex items-center gap-3 px-3.5 py-2 bg-stone-950/85 backdrop-blur-md border border-stone-800 rounded-xl shadow-xl">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-serif text-stone-300">云砚气血</span>
              <div className="w-16 sm:w-24 md:w-32 h-2.5 bg-stone-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-150"
                  style={{ width: `${Math.max(0, Math.min(100, (heroHp / heroMaxHp) * 100))}%` }}
                />
              </div>
              <span className="text-[10px] font-mono text-stone-400 tabular-nums">
                {Math.ceil(heroHp)}/{heroMaxHp}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-serif text-amber-200">绝意</span>
              <div className="w-14 sm:w-18 md:w-26 h-2.5 bg-stone-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-150"
                  style={{ width: `${Math.max(0, Math.min(100, (heroEnergy / 100) * 100))}%` }}
                />
              </div>
              <span className="text-[10px] font-mono text-amber-300 tabular-nums">
                {Math.floor(heroEnergy)}/100
              </span>
            </div>
          </div>

          <div className="hidden md:block text-[11px] font-serif text-stone-400 bg-stone-950/70 border border-stone-800 px-3 py-1 rounded-lg">
            ✨ 上区画字施法 · 下区点地移形：横划破水 · 画圆起盾 · 折线引星 · 「字诀」写字施法（C）
          </div>
        </div>

        {/* Right: Ultimate Seal & Action Cluster（挥毫一统后技能键常驻，手势之外多一手保险） */}
        <div className="pointer-events-auto flex items-center gap-2 min-w-0 max-w-full overflow-x-auto pb-1">
          <div className="flex items-center gap-1.5 p-2 bg-stone-950/90 backdrop-blur-md border border-stone-800 rounded-2xl shadow-2xl shrink-0">
            <button
              onClick={toggleWeapon}
              className="w-11 h-12 flex flex-col items-center justify-center bg-stone-900 border border-teal-700/60 rounded-xl text-teal-100 active:scale-95"
              title="切换武器（V）：墨锋青霜剑 ⇄ 青罗伞"
            >
              {weaponId === 'QINGSHUANG_JIAN' ? (
                <Sword className="w-4 h-4 text-cyan-300 mb-0.5" />
              ) : (
                <Umbrella className="w-4 h-4 text-teal-300 mb-0.5" />
              )}
              <span className="text-[9px] font-serif">
                {weaponId === 'QINGSHUANG_JIAN' ? '青霜' : '青罗'}
              </span>
            </button>
            <button
              onClick={triggerHeroJump}
              className="w-11 h-12 flex flex-col items-center justify-center bg-stone-900 border border-stone-700 rounded-xl text-stone-200 active:scale-95"
            >
              <ArrowUp className="w-4 h-4 text-cyan-300 mb-0.5" />
              <span className="text-[9px] font-serif">腾跃</span>
            </button>
            <button
              onClick={() => triggerSkillDashSlash()}
              disabled={skillCds.dash_slash > 0}
              className="relative w-11 h-12 flex flex-col items-center justify-center bg-stone-900 border border-stone-700 rounded-xl text-cyan-200 active:scale-95 disabled:opacity-55"
            >
              <Zap className="w-4 h-4 text-cyan-400 mb-0.5" />
              <span className="text-[9px] font-serif">断水</span>
              {skillCds.dash_slash > 0 && (
                <div className="absolute inset-0 bg-stone-950/75 rounded-xl flex items-center justify-center text-[11px] font-mono font-bold text-cyan-300">
                  {skillCds.dash_slash.toFixed(1)}
                </div>
              )}
            </button>
            <button
              onClick={() => triggerSkillBambooShield()}
              disabled={skillCds.bamboo_shield > 0}
              className="relative w-11 h-12 flex flex-col items-center justify-center bg-stone-900 border border-stone-700 rounded-xl text-emerald-200 active:scale-95 disabled:opacity-55"
            >
              <Shield className="w-4 h-4 text-emerald-400 mb-0.5" />
              <span className="text-[9px] font-serif">竹影</span>
              {skillCds.bamboo_shield > 0 && (
                <div className="absolute inset-0 bg-stone-950/75 rounded-xl flex items-center justify-center text-[11px] font-mono font-bold text-emerald-300">
                  {skillCds.bamboo_shield.toFixed(1)}
                </div>
              )}
            </button>
            <button
              onClick={() => triggerSkillStarlightBarrage()}
              disabled={skillCds.starlight_barrage > 0}
              className="relative w-11 h-12 flex flex-col items-center justify-center bg-stone-900 border border-stone-700 rounded-xl text-amber-200 active:scale-95 disabled:opacity-55"
            >
              <Sparkles className="w-4 h-4 text-amber-400 mb-0.5" />
              <span className="text-[9px] font-serif">笔阵</span>
              {skillCds.starlight_barrage > 0 && (
                <div className="absolute inset-0 bg-stone-950/75 rounded-xl flex items-center justify-center text-[11px] font-mono font-bold text-amber-300">
                  {skillCds.starlight_barrage.toFixed(1)}
                </div>
              )}
            </button>
            <button
              onClick={() => triggerHeroAttack()}
              className="w-13 h-13 flex flex-col items-center justify-center bg-stone-800 border-2 border-stone-600 rounded-2xl text-white active:scale-95 cursor-pointer"
            >
              <Sword className="w-5 h-5 text-stone-100 mb-0.5" />
              <span className="text-[10px] font-serif font-bold">落墨</span>
            </button>
          </div>

          {/* Luminous Ultimate Seal Button: River Immortal (临江仙) */}
          <button
            onClick={() => triggerSkillUltimate()}
            disabled={heroEnergy < 100 || skillCds.ultimate_landscape > 0}
            className={`relative flex flex-col items-center justify-center w-16 h-16 rounded-2xl border-2 shadow-2xl transition-all cursor-pointer ${
              heroEnergy >= 100 && skillCds.ultimate_landscape === 0
                ? 'bg-gradient-to-br from-amber-600 via-rose-700 to-amber-700 border-amber-300 text-white animate-pulse active:scale-95 shadow-[0_0_20px_rgba(245,158,11,0.6)]'
                : 'bg-stone-900/80 border-stone-800 text-stone-600 cursor-not-allowed'
            }`}
            title="【绝技】临江仙·水墨山河 (R): 全屏墨爆+全军狂暴！"
          >
            <Scroll className="w-6 h-6 text-amber-200 mb-0.5" />
            <span className="text-[10px] font-serif font-black tracking-wider">临江仙</span>
            {skillCds.ultimate_landscape > 0 && (
              <div className="absolute inset-0 bg-stone-950/80 rounded-2xl flex items-center justify-center text-xs font-mono font-bold text-amber-400">
                {skillCds.ultimate_landscape.toFixed(0)}
              </div>
            )}
          </button>
        </div>
      </div>

      {/* ===== 首战教学引导（仅第一折且未完成时展示） ===== */}
      {showTutorial && (
        <div className="absolute bottom-28 md:bottom-24 left-1/2 -translate-x-1/2 z-40 max-w-sm w-[calc(100%-2rem)] max-h-[42vh] overflow-y-auto animate-fade-in pointer-events-none">
          <div className="relative p-4 scroll-mount-thin text-ink">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-serif font-bold text-ink-strong flex items-center gap-1.5">
                <PenTool className="w-4 h-4 text-cinnabar" />
                初入战场 · 三步上手法
              </span>
              <button
                onClick={() => {
                  setShowTutorial(false);
                  onTutorialDone();
                }}
                className="p-1 text-ink-light hover:text-ink-strong cursor-pointer pointer-events-auto"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="text-xs text-ink-mid font-serif space-y-1.5 list-decimal list-inside leading-relaxed">
              <li>
                <strong className="text-daiqing">招募采墨侍</strong>
                （顶栏「采墨 50」）→ 他们会自动汲取墨韵运回墨阁
              </li>
              <li>
                <strong className="text-shilv">上下分区操控</strong>
                ：上区画字/划手势施法，下区点地漫步、点敌出剑；电脑端 WASD + J 攻击，右下技能键随时可点
              </li>
              <li>
                <strong className="text-cinnabar">横划屏幕</strong>
                施放断水斩，
                <strong className="text-cinnabar">画圆</strong>
                起竹影盾，攒满绝意释放「临江仙」大招！
              </li>
            </ol>
            <p className="mt-2 pt-2 border-t rule-ink text-[10px] text-ink-light">
              提示：ESC / P 暂停 · V 切武器（剑/伞）· 「字诀」逐笔写汉字施法（之山火水川心王墨龙）· 连墨越高伤害越高 · 普攻后快速接技能触发「衔招」· 连墨45召墨龙
            </p>
          </div>
        </div>
      )}

      {/* ===== 墨灵祝福三选一（战场凝滞中抉择） ===== */}
      {blessingOffer && (
        <BlessingModal
          offerings={blessingOffer}
          ownedCounts={ownedBlessings}
          onPick={handlePickBlessing}
        />
      )}

      {/* ===== 暂停遮罩 ===== */}
      {paused && (
        <PauseOverlay
          isMuted={isMuted}
          onToggleMute={toggleSound}
          onResume={togglePause}
          onRestart={onRestart}
          onExit={onExit}
        />
      )}
    </div>
  );
};
