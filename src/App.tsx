import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { GameMode, LevelConfig, PlayerProgress, BattleResultStats, AchievementDef } from './types/game';
import { CHAPTER_LEVELS, ENDLESS_LEVEL, ACHIEVEMENTS, BLESSINGS } from './data/gameData';
import {
  DAILY_LEVEL_ID,
  DAILY_REWARD_JADE,
  todayKey,
} from './data/dailyTrial';
import {
  WEEKLY_LEVEL_ID,
  WEEKLY_REWARD_JADE,
  weekKey,
} from './data/weeklyTrial';
import {
  MAX_STORY_LEVEL_ID,
  getChapterByLevelId,
  getChapterFoldPosition,
  CN_NUMS,
} from './data/story';
import { BattleView } from './components/BattleView';
import { ChapterSelect } from './components/ChapterSelect';
import { PavilionUpgrades } from './components/PavilionUpgrades';
import { PavilionArchive } from './components/PavilionArchive';
import { VictoryDefeatModal } from './components/VictoryDefeatModal';
import { LoreModal } from './components/LoreModal';
import { AchievementsModal } from './components/AchievementsModal';
import { AchievementToast } from './components/AchievementToast';
import { PwaUpdatePrompt } from './components/PwaUpdatePrompt';
import { sound } from './utils/audio';
import bgInkMountains from './assets/images/bg_ink_mountains_1791652099827.jpg';
import bgHeroAvatar from './assets/images/hero_poet_avatar_1791652089636.jpg';
import {
  BookOpen,
  Scroll,
  Sparkles,
  Volume2,
  VolumeX,
  Play,
  RotateCcw,
  Award,
  Library,
} from 'lucide-react';

const STORAGE_KEY = 'ink_and_steel_progress_v1';

const INITIAL_PROGRESS: PlayerProgress = {
  unlockedLevel: 1,
  completedLevels: [],
  storySeen: [],
  jadeSparks: 120, // Starting bonus for exploring
  heroUpgrades: {
    attackLevel: 0,
    hpLevel: 0,
    cooldownLevel: 0,
    resonanceLevel: 0,
    runeLevel: 0,
    blessingLuckLevel: 0,
  },
  unitUpgrades: {
    SCRIBE: 0,
    SWORD: 0,
    ARCHER: 0,
    GUARDIAN: 0,
    HARPIST: 0,
  },
  citadelUpgrades: {
    baseHpLevel: 0,
    gatherSpeedLevel: 0,
  },
  levelStars: {},
  endlessBest: 0,
  achievements: [],
  tutorialDone: false,
  totalKills: 0,
};

/** 旧存档迁移：合并新增字段，避免升级后读取失败 */
function migrateProgress(raw: any): PlayerProgress {
  return {
    ...INITIAL_PROGRESS,
    ...raw,
    heroUpgrades: { ...INITIAL_PROGRESS.heroUpgrades, ...(raw?.heroUpgrades || {}) },
    unitUpgrades: { ...INITIAL_PROGRESS.unitUpgrades, ...(raw?.unitUpgrades || {}) },
    citadelUpgrades: { ...INITIAL_PROGRESS.citadelUpgrades, ...(raw?.citadelUpgrades || {}) },
    levelStars: raw?.levelStars || {},
    achievements: Array.isArray(raw?.achievements) ? raw.achievements : [],
    storySeen: Array.isArray(raw?.storySeen) ? raw.storySeen : [],
  };
}

/** 成就检查：返回本次新解锁的成就 */
function checkAchievements(
  progress: PlayerProgress,
  stats: BattleResultStats,
  isVictory: boolean,
  isEndless: boolean
): AchievementDef[] {
  const newly: AchievementDef[] = [];
  const has = (id: string) => progress.achievements.includes(id);
  const add = (id: string) => {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def && !has(id)) newly.push(def);
  };

  if (isVictory && !isEndless) {
    if (progress.completedLevels.length >= 1 || progress.unlockedLevel >= 2) add('first_clear');
    if (progress.completedLevels.includes(3)) add('chapter_half');
    if (progress.completedLevels.includes(5)) add('chapter_clear');
    if (progress.completedLevels.includes(8)) add('chapter2_half');
    if (progress.completedLevels.includes(10)) add('chapter2_clear');
    if (progress.completedLevels.includes(13)) add('chapter3_half');
    if (progress.completedLevels.includes(15)) add('chapter3_clear');
    if (progress.completedLevels.includes(18)) add('chapter4_half');
    if (progress.completedLevels.includes(20)) add('chapter4_clear');
    if (progress.completedLevels.includes(23)) add('chapter5_half');
    if (progress.completedLevels.includes(25)) add('chapter5_clear');
    if (progress.completedLevels.includes(28)) add('chapter6_half');
    if (progress.completedLevels.includes(30)) add('chapter6_clear');
    if (progress.completedLevels.includes(33)) add('chapter7_half');
    if (progress.completedLevels.includes(35)) add('chapter7_clear');
    if (progress.completedLevels.includes(38)) add('chapter8_half');
    if (progress.completedLevels.includes(40)) add('chapter8_clear');
    if (progress.completedLevels.includes(43)) add('chapter9_half');
    if (progress.completedLevels.includes(45)) add('chapter9_clear');
    if (progress.completedLevels.includes(48)) add('chapter10_half');
    if (progress.completedLevels.includes(50)) add('chapter10_clear');
    if (stats.baseHpPct >= 0.7) add('perfect_defense');
  }
  if (stats.maxCombo >= 20) add('combo_dragon');
  if (stats.maxCombo >= 45) add('combo_transcend');
  if (stats.kills >= 40) add('slayer_40');
  if (isEndless && (stats.endlessWave || 0) >= 10) add('endless_10');
  if (isEndless && (stats.endlessWave || 0) >= 20) add('endless_20');

  return newly;
}

/** 修行线成就检查（Task 45）：progress 字段变化即查——墨阁购买/每日首胜/累计击破即时解锁，
 *  不再只等战斗结算。与 checkAchievements（战斗结算路径）互不覆盖，has() 防重保证收敛。 */
function checkProgressAchievements(progress: PlayerProgress): AchievementDef[] {
  const newly: AchievementDef[] = [];
  const has = (id: string) => progress.achievements.includes(id);
  const add = (id: string) => {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def && !has(id)) newly.push(def);
  };
  const hu = progress.heroUpgrades;
  const runeLv = hu.runeLevel ?? 0;
  const luckLv = hu.blessingLuckLevel ?? 0;

  if ((progress.dailyStreak ?? 0) >= 3) add('daily_streak_3');
  if ((progress.dailyStreak ?? 0) >= 7) add('daily_streak_7');
  if (runeLv >= 3) add('rune_adept');
  if (runeLv >= 6) add('rune_master');
  if (luckLv >= 3) add('blessing_charm');
  if (luckLv >= 6) add('blessing_fortune');
  if (progress.totalKills >= 5000) add('kills_5000');
  if (progress.totalKills >= 20000) add('kills_20000');
  if (progress.endlessBest >= 40) add('endless_40');
  // 墨阁鼎盛：六线皆三重（冷却轨战斗侧生效上限 Lv5，计入即可）
  if (
    hu.attackLevel >= 3 &&
    hu.hpLevel >= 3 &&
    hu.cooldownLevel >= 3 &&
    hu.resonanceLevel >= 3 &&
    runeLv >= 3 &&
    luckLv >= 3
  )
    add('upgrade_zenith');

  return newly;
}

export default function App() {
  const [mode, setMode] = useState<GameMode>('MENU');
  const [currentLevel, setCurrentLevel] = useState<LevelConfig>(CHAPTER_LEVELS[0]);
  // 战斗会话序号：每次开战自增，作为 BattleView 的 key —— 保证切折/重开时全新挂载，
  // 根治「进入下一关仍残留旧场景致卡死」（旧组件全部 ref/波次时间线随卸载清零）
  const [battleSession, setBattleSession] = useState(0);
  const [progress, setProgress] = useState<PlayerProgress>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return migrateProgress(JSON.parse(saved));
    } catch {}
    return INITIAL_PROGRESS;
  });

  const [showLore, setShowLore] = useState(false);
  const [showAchievements, setShowAchievements] = useState(false);
  const [battleResult, setBattleResult] = useState<{
    status: 'VICTORY' | 'DEFEAT';
    stats: BattleResultStats;
    newAchievements: AchievementDef[];
    isEndless: boolean;
  } | null>(null);

  const [isMuted, setIsMuted] = useState(sound.getMuted());
  // Task 47：成就解锁浮提示队列（progress 驱动即时解锁的修行反馈）
  const [achievementToasts, setAchievementToasts] = useState<AchievementDef[]>([]);
  /** 队列出栈：按 id 移除（has() 防重保证 id 不重复，直接过滤即可） */
  const handleToastExpire = useCallback((id: string) => {
    setAchievementToasts((q) => q.filter((t) => t.id !== id));
  }, []);

  // Task 50：结算页 DEV 预览缝（仅 DEV 构建暴露，生产构建常量折叠剔除）——
  // 验证脚本以 __vdDebug.preview(kind) 可控触发 大捷 / 折戟 / 长夜负 三形态。
  // 直接 setBattleResult 不走 handleVictory/handleDefeat，零进度/成就持久化副作用；
  // mock 数据按真实 BattleResultStats 字段构造，victoryEpilogue 等下游 useMemo 自然生效。
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as Record<string, any>).__vdDebug = {
      preview: (kind: 'VICTORY' | 'DEFEAT' | 'ENDLESS_DEFEAT') => {
        const base = {
          stars: 0,
          jadeEarned: 0,
          kills: 0,
          maxCombo: 0,
          durationSec: 0,
          baseHpPct: 1,
        };
        const stats: BattleResultStats =
          kind === 'VICTORY'
            ? {
                ...base,
                stars: 3,
                jadeEarned: 260,
                kills: 87,
                maxCombo: 12,
                durationSec: 214,
                baseHpPct: 0.86,
              }
            : kind === 'ENDLESS_DEFEAT'
              ? {
                  ...base,
                  kills: 41,
                  maxCombo: 6,
                  durationSec: 328,
                  baseHpPct: 0.24,
                  endlessWave: 23,
                }
              : { ...base, kills: 31, maxCombo: 5, durationSec: 96, baseHpPct: 0.12 };
        setBattleResult({
          status: kind === 'VICTORY' ? 'VICTORY' : 'DEFEAT',
          stats,
          newAchievements:
            kind === 'VICTORY' && ACHIEVEMENTS.length > 0 ? [ACHIEVEMENTS[0]] : [],
          isEndless: kind === 'ENDLESS_DEFEAT',
        });
      },
    };
    return () => {
      delete (window as unknown as Record<string, any>).__vdDebug;
    };
  }, []);

  // Save progress
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {}
  }, [progress]);

  // 修行线成就：progress 变化即查（墨阁购买/每日首胜/击破累计即时解锁）；
  // newly 为空时不 setState，防循环（append 后再查 has() 全真自然收敛）
  // Task 47：首跑为存量补账（老玩家回归一次性入档），保持静默不打扰；
  // 此后真实游玩中的即时解锁 → 浮提示 + 印鉴双音，补上修行反馈最后一跳。
  // 战斗结算路径成就仍由 VictoryDefeatModal 展示，浮提示不与之重复。
  const progressEffectFirstRun = useRef(true);
  useEffect(() => {
    const firstRun = progressEffectFirstRun.current;
    progressEffectFirstRun.current = false;
    const newly = checkProgressAchievements(progress);
    if (newly.length > 0) {
      setProgress((p) => ({
        ...p,
        achievements: [...p.achievements, ...newly.map((a) => a.id)],
      }));
      if (!firstRun) {
        sound.playAchievementChime();
        setAchievementToasts((q) => [...q, ...newly].slice(0, 6));
      }
    }
  }, [progress]);

  const handleStartBattle = (level: LevelConfig) => {
    setCurrentLevel(level);
    setBattleResult(null);
    setMode('BATTLE');
    // 会话序号自增 → key 变化 → 旧 BattleView 完全卸载（RAF/定时器/部队/波次全清）后全新开战场
    setBattleSession((s) => s + 1);
    sound.startBGM();
  };

  const handleVictory = (stats: BattleResultStats) => {
    const level = currentLevel;
    const isFirstClear = !progress.completedLevels.includes(level.id);

    // ===== 每日试炼：独立结算（不入主线解锁链，首胜独享灵玉赏格） =====
    if (level.id === DAILY_LEVEL_ID) {
      const today = todayKey();
      const firstWinToday = progress.dailyDone !== today;
      const yesterday = todayKey(new Date(Date.now() - 86400000));
      const nextStreak = firstWinToday
        ? progress.dailyDone === yesterday
          ? (progress.dailyStreak ?? 0) + 1
          : 1
        : (progress.dailyStreak ?? 0);
      const bonusJade = firstWinToday ? DAILY_REWARD_JADE + (nextStreak - 1) * 30 : 0;

      setProgress((prev) => ({
        ...prev,
        jadeSparks: prev.jadeSparks + bonusJade,
        dailyDone: firstWinToday ? today : prev.dailyDone,
        dailyStreak: nextStreak,
        totalKills: prev.totalKills + stats.kills,
      }));
      setBattleResult({
        status: 'VICTORY',
        stats: bonusJade > 0 ? { ...stats, jadeEarned: stats.jadeEarned + bonusJade } : stats,
        newAchievements: [],
        isEndless: false,
      });
      return;
    }

    // ===== 周试炼：独立结算（不入主线解锁链，本周首胜独享灵玉赏格） =====
    if (level.id === WEEKLY_LEVEL_ID) {
      const wk = weekKey();
      const firstWinWeek = progress.weeklyDone !== wk;
      const bonusJade = firstWinWeek ? WEEKLY_REWARD_JADE : 0;

      setProgress((prev) => ({
        ...prev,
        jadeSparks: prev.jadeSparks + bonusJade,
        weeklyDone: firstWinWeek ? wk : prev.weeklyDone,
        totalKills: prev.totalKills + stats.kills,
      }));
      setBattleResult({
        status: 'VICTORY',
        stats: bonusJade > 0 ? { ...stats, jadeEarned: stats.jadeEarned + bonusJade } : stats,
        newAchievements: [],
        isEndless: false,
      });
      return;
    }

    // 先本地合并出"本战之后"的进度快照：成就判定必须包含本折通关，
    // 否则首次通关终折时章成就（漱玉绝响等）会因读到过期 state 而漏发
    const nextUnlocked = Math.max(
      progress.unlockedLevel,
      Math.min(MAX_STORY_LEVEL_ID, level.id + 1)
    );
    const mergedProgress: PlayerProgress = {
      ...progress,
      completedLevels: Array.from(new Set([...progress.completedLevels, level.id])),
      unlockedLevel: nextUnlocked,
    };

    setProgress((prev) => {
      const completed = Array.from(new Set([...prev.completedLevels, level.id]));
      // 跨章解锁链：本折通关即解锁下一折（若已是已启章节末折，则解锁下一大章首折）
      const next = Math.max(prev.unlockedLevel, Math.min(MAX_STORY_LEVEL_ID, level.id + 1));
      const prevStars = prev.levelStars[level.id] || 0;
      return {
        ...prev,
        completedLevels: completed,
        unlockedLevel: next,
        jadeSparks: prev.jadeSparks + stats.jadeEarned,
        levelStars: {
          ...prev.levelStars,
          [level.id]: Math.max(prevStars, stats.stars),
        },
        totalKills: prev.totalKills + stats.kills,
        achievements: [...prev.achievements],
      };
    });

    const newAchievements = checkAchievements(mergedProgress, stats, true, false);
    if (newAchievements.length > 0) {
      const ids = newAchievements.map((a) => a.id);
      setProgress((prev) => ({
        ...prev,
        achievements: Array.from(new Set([...prev.achievements, ...ids])),
      }));
    }

    setBattleResult({
      status: 'VICTORY',
      stats,
      newAchievements,
      isEndless: false,
    });
  };

  const handleDefeat = (stats: BattleResultStats) => {
    const isEndless = !!currentLevel.endless;

    setProgress((prev) => {
      if (isEndless && stats.endlessWave && stats.endlessWave > prev.endlessBest) {
        return {
          ...prev,
          endlessBest: stats.endlessWave,
          jadeSparks: prev.jadeSparks + stats.endlessWave * 18,
          totalKills: prev.totalKills + stats.kills,
        };
      }
      return { ...prev, totalKills: prev.totalKills + stats.kills };
    });

    const newAchievements = checkAchievements(progress, stats, false, isEndless);
    if (newAchievements.length > 0) {
      const ids = newAchievements.map((a) => a.id);
      setProgress((prev) => ({
        ...prev,
        achievements: Array.from(new Set([...prev.achievements, ...ids])),
      }));
    }

    setBattleResult({
      status: 'DEFEAT',
      stats,
      newAchievements,
      isEndless,
    });
  };

  const handleNextLevel = () => {
    const nextIdx = CHAPTER_LEVELS.findIndex((l) => l.id === currentLevel.id) + 1;
    if (nextIdx < CHAPTER_LEVELS.length) {
      handleStartBattle(CHAPTER_LEVELS[nextIdx]);
    } else {
      setBattleResult(null);
      setMode('LEVEL_SELECT');
    }
  };

  /** 章前引子已读标记（每章仅首次自动弹出） */
  const handleMarkStorySeen = (chapterId: number) => {
    setProgress((prev) =>
      prev.storySeen.includes(chapterId)
        ? prev
        : { ...prev, storySeen: [...prev.storySeen, chapterId] }
    );
  };

  /** 终折通关时展示所属大章的尾声卷宗 */
  const victoryEpilogue = (() => {
    if (!battleResult || battleResult.status !== 'VICTORY' || currentLevel.endless) return undefined;
    if (currentLevel.id === DAILY_LEVEL_ID) return undefined;
    const chapter = getChapterByLevelId(currentLevel.id);
    if (!chapter || chapter.status !== 'RELEASED') return undefined;
    const levels = chapter.levels ?? [];
    const isFinalFold = levels.length > 0 && levels[levels.length - 1].id === currentLevel.id;
    return isFinalFold ? chapter.epilogue || undefined : undefined;
  })();

  /** 下一折按钮文案：跨章时提示「启下一章」 */
  const nextLevelLabel = (() => {
    if (currentLevel.endless || currentLevel.id === DAILY_LEVEL_ID) return '下一折';
    const curCh = getChapterByLevelId(currentLevel.id);
    const nextLevel = CHAPTER_LEVELS.find((l) => l.id === currentLevel.id + 1);
    if (!curCh || !nextLevel) return '下一折';
    const nextCh = getChapterByLevelId(nextLevel.id);
    return nextCh && nextCh.id !== curCh.id ? '启下一章' : '下一折';
  })();

  const toggleSound = () => {
    const muted = sound.toggleMute();
    setIsMuted(muted);
  };

  const handleResetProgress = () => {
    if (confirm('确定要重置所有感悟进度与赋诗灵玉吗？')) {
      setProgress(INITIAL_PROGRESS);
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
    }
  };

  const endlessUnlocked = progress.completedLevels.includes(5);
  /** 文心殿·藏卷：任一大章完卷即开殿 */
  const archiveOpen = (() => {
    try {
      // 完卷判定：任一已启大章的终折 id（5 的倍数）已在通关列表
      return [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].some((id) =>
        progress.completedLevels.includes(id)
      );
    } catch {
      return false;
    }
  })();

  return (
    <div className="w-full h-full min-h-screen bg-ink-strong text-paper font-sans selection:bg-cinnabar selection:text-paper-soft">
      {/* PWA 版本巡检与更新浮签（全视图常驻） */}
      <PwaUpdatePrompt />
      {/* Task 47：成就解锁浮提示（右上墨韵签，全视图常驻） */}
      <AchievementToast toasts={achievementToasts} onExpire={handleToastExpire} />
      {/* View Router */}
      {mode === 'MENU' && (
        <div className="relative min-h-screen flex flex-col justify-between overflow-x-hidden paper-grain text-ink">
          {/* 远山淡墨：纸面顶部若隐若现 */}
          <div className="absolute inset-x-0 top-0 h-64 md:h-80 pointer-events-none overflow-hidden">
            <img
              src={bgInkMountains}
              alt="远山淡墨"
              referrerPolicy="no-referrer"
              onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
              className="w-full h-full object-cover object-top opacity-18 grayscale contrast-125 mix-blend-multiply"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-paper/35 to-paper" />
          </div>

          {/* 天杆：题签横档 */}
          <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-4 sm:gap-8 sm:px-8 py-4 border-b rule-ink-strong">
            <div className="flex items-center gap-3">
              <span className="seal w-8 h-8 flex items-center justify-center text-base font-bold shrink-0" aria-hidden="true">墨</span>
              <span className="text-xl font-bold font-serif tracking-widest text-ink-strong">
                墨韵战纪 · 风雅篇
              </span>
            </div>

            <nav className="hidden md:flex items-center gap-6 text-sm text-ink-mid">
              <button
                onClick={() => setMode('LEVEL_SELECT')}
                className="hover:text-ink-strong border-b border-transparent hover:border-cinnabar/70 pb-0.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                选折启程
              </button>
              <button
                onClick={() => setMode('UPGRADES')}
                className="hover:text-ink-strong border-b border-transparent hover:border-cinnabar/70 pb-0.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                赋诗研习
              </button>
              {archiveOpen && (
                <button
                  onClick={() => setMode('ARCHIVE')}
                  className="hover:text-ink-strong border-b border-transparent hover:border-cinnabar/70 pb-0.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  文心殿·藏卷
                </button>
              )}
              <button
                onClick={() => setShowLore(true)}
                className="hover:text-ink-strong border-b border-transparent hover:border-cinnabar/70 pb-0.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                兵法心诀
              </button>
            </nav>

            <div className="flex items-center gap-3 shrink-0">
              <div className="flex items-center gap-2 px-3 py-1.5 panel-paper-deep">
                <Sparkles className="w-3.5 h-3.5 text-tenghuang" />
                <span className="text-xs text-ink-mid">灵玉</span>
                <span className="text-sm font-bold text-ink-strong font-mono tabular-nums">
                  {progress.jadeSparks}
                </span>
              </div>
              <button
                onClick={toggleSound}
                className="btn-ink-quiet p-2"
                title="音频开关"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {/* Hero Center Display */}
          <main className="relative z-10 flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-12 flex flex-col md:flex-row items-center justify-between gap-6 md:gap-12">
            {/* Left Column: Calligraphy Title & Pitch */}
            <div className="flex-1 max-w-lg space-y-6">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
                className="flex items-center gap-2.5 text-xs text-ink-mid tracking-widest font-serif"
              >
                <span className="inline-block w-6 h-px bg-cinnabar/70" aria-hidden="true" />
                <span>水墨风雅</span>
                <span aria-hidden="true" className="text-cinnabar/60">·</span>
                <span>独创剑仙主角</span>
                <span aria-hidden="true" className="text-cinnabar/60">·</span>
                <span>火柴人战争新篇</span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.08 }}
                className="text-4xl md:text-5xl font-brush-kai tracking-widest text-ink-strong leading-tight"
              >
                一砚清霜写江山
                <br />
                <span className="text-cinnabar">剑破千峰墨染云</span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.16 }}
                className="text-sm text-ink-mid font-serif leading-loose max-w-md"
              >
                告别单调纯旁观的阵线对撞！亲临前线操控「云砚剑仙」，手握落墨三式与绝技「水墨山河」，统领采墨侍、折柳剑客、抚竹射手与墨岩卫，征战十章水墨长卷。第一大章《风雅集》与第二大章《山河谣》已启，更有墨灵祝福、文房四宝、墨龙卷与墨滞时刻等奇遇机制，通关后更可入无尽长夜，迎战无穷墨潮！
              </motion.p>

              {/* Action Buttons */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.24 }}
                className="flex flex-wrap items-center gap-2.5 sm:gap-4 pt-2"
              >
                <button
                  onClick={() => setMode('LEVEL_SELECT')}
                  className="btn-seal py-3 px-7 font-serif font-bold text-sm tracking-widest flex items-center gap-2.5 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  启卷入战
                </button>

                <button
                  onClick={() => setMode('UPGRADES')}
                  className="btn-ink py-3 px-6 font-serif text-sm tracking-widest flex items-center gap-2 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-daiqing" />
                  翰墨赋诗阁
                </button>

                {archiveOpen && (
                  <button
                    onClick={() => setMode('ARCHIVE')}
                    className="btn-ink-quiet py-3 px-4 font-serif text-sm tracking-widest flex items-center gap-2 cursor-pointer"
                  >
                    <Library className="w-4 h-4 text-tenghuang" />
                    文心殿·藏卷
                  </button>
                )}

                <button
                  onClick={() => setShowLore(true)}
                  className="btn-ink-quiet py-3 px-4 font-serif text-sm tracking-widest flex items-center gap-2 cursor-pointer"
                >
                  <Scroll className="w-4 h-4" />
                  兵法心诀
                </button>
              </motion.div>

              {/* Level Progress Indicator */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.6, delay: 0.32 }}
                className="pt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-light font-serif"
              >
                <span>
                  当前进度:{' '}
                  {(() => {
                    const pos = getChapterFoldPosition(Math.min(progress.unlockedLevel, MAX_STORY_LEVEL_ID));
                    return pos
                      ? `第${CN_NUMS[pos.chapterNo] ?? pos.chapterNo}章 · 第${CN_NUMS[pos.foldNo] ?? pos.foldNo}折`
                      : `第 ${progress.unlockedLevel} 关`;
                  })()}
                </span>
                <span aria-hidden="true" className="text-cinnabar/50">·</span>
                <span>已通关: <span className="font-mono text-ink-mid">{progress.completedLevels.length}</span> 关</span>
                {progress.endlessBest > 0 && (
                  <>
                    <span aria-hidden="true" className="text-cinnabar/50">·</span>
                    <span className="text-daiqing">无尽最佳: <span className="font-mono">{progress.endlessBest}</span> 波</span>
                  </>
                )}
              </motion.div>
            </div>

            {/* Right Column: 装裱立轴式英雄画框 */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, delay: 0.15 }}
              className="relative shrink-0 scroll-mount-thin p-3 md:p-4"
            >
              <div className="flex gap-3">
                <div className="relative w-full max-w-[16rem] h-56 sm:w-64 sm:h-72 md:w-72 md:h-80 overflow-hidden">
                  <img
                    src={bgHeroAvatar}
                    alt="云砚·青莲剑仙"
                    referrerPolicy="no-referrer"
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                    className="w-full h-full object-cover object-center contrast-110"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-ink-strong/85 via-transparent to-transparent" />
                  <div className="absolute bottom-3 inset-x-3 text-center">
                    <span className="text-sm font-serif font-bold text-paper tracking-wider">
                      阵心主角 · 云砚剑笔仙
                    </span>
                    <p className="text-[11px] text-paper-dim font-serif mt-0.5">
                      身随剑动 · 墨意通灵 · 随君冲锋
                    </p>
                  </div>
                </div>
                {/* 竖排题跋签条 */}
                <div className="hidden sm:flex w-9 py-4 items-start justify-center panel-paper-deep border-rule-ink">
                  <span className="verse-v text-[13px] font-brush-xing text-ink-mid">
                    十步杀一人 千里不留行
                  </span>
                </div>
              </div>
            </motion.div>
          </main>

          {/* 地杆：卷尾 */}
          <footer className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-8 py-4 border-t rule-ink text-xs text-ink-light">
            <span className="font-serif tracking-wider">《墨韵战纪》主线十章徐徐展开 —— 风雅、山河两卷已备</span>
            <div className="flex items-center gap-4">
              <button
                onClick={() => setShowAchievements(true)}
                className="text-ink-mid hover:text-cinnabar transition-colors flex items-center gap-1.5 cursor-pointer min-h-[44px] px-1"
              >
                <Award className="w-3.5 h-3.5" />
                文心宝箓（{progress.achievements.length}/{ACHIEVEMENTS.length}）
              </button>
              <button
                onClick={handleResetProgress}
                className="text-ink-light hover:text-ink-mid transition-colors flex items-center gap-1.5 cursor-pointer min-h-[44px] px-1"
              >
                <RotateCcw className="w-3 h-3" />
                重置感悟进度
              </button>
            </div>
          </footer>
        </div>
      )}

      {mode === 'LEVEL_SELECT' && (
        <ChapterSelect
          progress={progress}
          onSelectLevel={handleStartBattle}
          onOpenUpgrades={() => setMode('UPGRADES')}
          onBackToMenu={() => setMode('MENU')}
          onMarkStorySeen={handleMarkStorySeen}
        />
      )}

      {mode === 'UPGRADES' && (
        <PavilionUpgrades
          progress={progress}
          onUpdateProgress={setProgress}
          onBack={() => setMode(progress.completedLevels.length > 0 ? 'LEVEL_SELECT' : 'MENU')}
        />
      )}

      {mode === 'ARCHIVE' && (
        <PavilionArchive progress={progress} onBack={() => setMode('MENU')} />
      )}

      {mode === 'BATTLE' && (
        <BattleView
          key={`${currentLevel.id}-${battleSession}`}
          level={currentLevel}
          progress={progress}
          onVictory={handleVictory}
          onDefeat={handleDefeat}
          onExit={() => setMode('LEVEL_SELECT')}
          onRestart={() => handleStartBattle(currentLevel)}
          onTutorialDone={() =>
            setProgress((prev) => ({ ...prev, tutorialDone: true }))
          }
          initialBlessings={
            currentLevel.dailyBlessings?.length
              ? (currentLevel.dailyBlessings
                  .map((id) => BLESSINGS.find((b) => b.id === id))
                  .filter((b): b is NonNullable<typeof b> => !!b))
              : undefined
          }
        />
      )}

      {/* Victory / Defeat Modal */}
      {battleResult && (
        <VictoryDefeatModal
          isVictory={battleResult.status === 'VICTORY'}
          levelTitle={currentLevel.title}
          poeticVerse={currentLevel.poeticVerse}
          epilogue={victoryEpilogue}
          jadeEarned={battleResult.stats.jadeEarned}
          stars={battleResult.stats.stars}
          kills={battleResult.stats.kills}
          maxCombo={battleResult.stats.maxCombo}
          durationSec={battleResult.stats.durationSec}
          baseHpPct={battleResult.stats.baseHpPct}
          endlessWave={battleResult.stats.endlessWave}
          endlessBest={progress.endlessBest}
          newAchievements={battleResult.newAchievements}
          onNextLevel={
            !currentLevel.endless &&
            currentLevel.id !== DAILY_LEVEL_ID &&
            currentLevel.id < MAX_STORY_LEVEL_ID
              ? handleNextLevel
              : undefined
          }
          nextLevelLabel={nextLevelLabel}
          onRetry={() => handleStartBattle(currentLevel)}
          onBackToMap={() => {
            setBattleResult(null);
            setMode('LEVEL_SELECT');
          }}
        />
      )}

      {/* Lore & Controls Modal */}
      {showLore && <LoreModal onClose={() => setShowLore(false)} />}

      {/* Achievements Modal */}
      {showAchievements && (
        <AchievementsModal
          unlocked={progress.achievements}
          onClose={() => setShowAchievements(false)}
        />
      )}
    </div>
  );
}
