/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  DISTRACTOR_WORDS,
  THEMES,
  ThemeColor,
  INITIAL_MEDALS,
  getRandomSentenceForStage,
  STAGE_THEMES,
  TUTORIAL_QUIZZES,
  TOTAL_REAL_STAGES,
  QuizQuestion,
} from './utils/constants.ts';
import {
  tokenizeSentence,
  generateLayerGraph,
  calculateGradeOutOf20,
  UserProfile,
  NetworkNodeData,
} from './utils/transformerLogic.ts';
import { soundManager } from './utils/soundEffects.ts';
import { NeuralNetworkCanvas } from './components/NeuralNetworkCanvas.tsx';
import { InGameHUD } from './components/InGameHUD.tsx';
import { MainMenu } from './components/MainMenu.tsx';
import { TutorialModal } from './components/TutorialModal.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { ShareCardModal } from './components/ShareCardModal.tsx';
import { getBestSubmission, setBestSubmission, submitScoreToBackend, shouldSubmitBestScore } from './utils/backend.ts';
import { QuizModal } from './components/QuizModal.tsx';

const STORAGE_KEY = 'neuroland_user_profile_v3';

const DEFAULT_PROFILE: UserProfile = {
  name: '',
  className: '',
  avatarId: 'programmer',
  scoreOutOf20: 0,
  completedStages: [],
  stageScores: {},
  highestStreak: 0,
  unlockedMedalIds: [],
  introCompleted: false,
};

/**
 * Converts a legacy (pre-tutorial) saved profile to the new stage indexing:
 * old real stages were 0..9, new real stages are 1..10 (0 is now the intro tutorial).
 */
function migrateLegacyProfile(parsed: Record<string, unknown>): UserProfile {
  const base = { ...DEFAULT_PROFILE, ...parsed } as UserProfile;
  if (parsed.introCompleted === undefined) {
    base.introCompleted = (base.completedStages?.length || 0) > 0;
    base.completedStages = (base.completedStages || []).map((s) => s + 1);
    const shiftedScores: Record<number, number> = {};
    Object.entries(base.stageScores || {}).forEach(([k, v]) => {
      shiftedScores[Number(k) + 1] = Number(v);
    });
    base.stageScores = shiftedScores;
  }
  return base;
}

// Friendly teaching messages shown during the intro tutorial stage (stage 0)
const INTRO_WELCOME_MESSAGE =
  '👋 مرحله آموزشی: به نورون‌های درخشان نگاه کن و روی کلمه درست ضربه بزن تا جمله ساخته شود!';
const INTRO_WRONG_MESSAGE =
  '❌ این نورون کلمه درستی نبود (احتمالش کم است). نورون درخشان دیگری را امتحان کن!';

function getIntroCoachFeedback(answeredLayer: number): string {
  switch (answeredLayer) {
    case 1:
      return '🎉 آفرین! با لمس نورون درست، توکن بعدی به جمله اضافه شد. حالا سراغ نورون بعدی برو!';
    case 2:
      return '🧠 عالی! شبکه بر اساس کلمه‌های قبلی، محتمل‌ترین کلمه بعدی را انتخاب می‌کند — دقیقاً مثل هوش مصنوعی!';
    default:
      return '🚀 فوق‌العاده! جمله آموزشی کامل شد!';
  }
}

export default function App() {
  // Load saved profile from localStorage
  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return migrateLegacyProfile(parsed);
      }
    } catch {
      // Ignore parse errors
    }
    return DEFAULT_PROFILE;
  });

  // Modal and screen navigation states
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(() => !userProfile.name);
  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isShareCardOpen, setIsShareCardOpen] = useState<boolean>(false);

  // Helper for progressive countdown timer in higher stages (stages 6-10)
  const getInitialTimeForStage = useCallback((stageIdx: number): number | null => {
    if (stageIdx < 6) return null; // Intro tutorial + stages 1 to 5 are relaxed and untimed
    switch (stageIdx) {
      case 6: return 28; // Stage 6
      case 7: return 25; // Stage 7
      case 8: return 22; // Stage 8
      case 9: return 20; // Stage 9
      case 10: return 18; // Stage 10
      default: return 20;
    }
  }, []);

  // Gameplay state:
  // Layer 0 is the starting prompt token (1 neuron, already given).
  // The player's active challenge always starts at index 1!
  const [currentSentenceIdx, setCurrentSentenceIdx] = useState<number>(0);
  const [currentSentence, setCurrentSentence] = useState<string>(() => getRandomSentenceForStage(0));
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(1);
  const [score, setScore] = useState<number>(0); // Total gamified XP
  const [streak, setStreak] = useState<number>(0);
  const [highestStreak, setHighestStreak] = useState<number>(userProfile.highestStreak || 0);
  const [feedbackText, setFeedbackText] = useState<string | null>(null);
  const [feedbackType, setFeedbackType] = useState<'success' | 'warning' | null>(null);
  const [noiseIntensity, setNoiseIntensity] = useState<number>(0.35);
  const [theme, setTheme] = useState<ThemeColor>(STAGE_THEMES[0] || THEMES[0]);
  const [timeRemaining, setTimeRemaining] = useState<number | null>(() => getInitialTimeForStage(0));
  const [activeQuiz, setActiveQuiz] = useState<QuizQuestion | null>(null);

  // Camera & interaction state
  const [resetCameraTrigger, setResetCameraTrigger] = useState<number>(0);
  const [isCameraCustomized, setIsCameraCustomized] = useState<boolean>(false);
  const [highlightHintNodeId, setHighlightHintNodeId] = useState<string | null>(null);
  const [strugglingAttempts, setStrugglingAttempts] = useState<number>(0);
  // Increments whenever the current stage is reset (manual or timeout) so the 3D
  // canvas clears its per-layer attempt counter and anti-double-tap lock.
  const [resetStageToken, setResetStageToken] = useState<number>(0);

  // Track attempts on current stage to calculate 0 to 2.0 stage score
  const stageAttemptsRef = useRef<{ total: number; mistakes: number }>({ total: 0, mistakes: 0 });
  const feedbackTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync profile to localStorage whenever it changes
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userProfile));
    } catch {
      // LocalStorage might fail in private or restricted mode
    }
  }, [userProfile]);

  // Compute tokens and graph for current sentence
  const tokens = useMemo(() => tokenizeSentence(currentSentence), [currentSentence]);

  const graph = useMemo(() => {
    return generateLayerGraph(tokens, DISTRACTOR_WORDS, currentSentenceIdx, 100 + currentSentenceIdx);
  }, [tokens, currentSentenceIdx]);

  // Reset to step 1 when sentence index changes
  useEffect(() => {
    setCurrentStepIndex(1);
    setFeedbackText(null);
    setHighlightHintNodeId(null);
    setStrugglingAttempts(0);
    setTimeRemaining(getInitialTimeForStage(currentSentenceIdx));
    stageAttemptsRef.current = { total: 0, mistakes: 0 };
  }, [currentSentenceIdx, getInitialTimeForStage]);

  // Show temporary feedback toast in 3D scene
  const triggerFeedback = useCallback((text: string, type: 'success' | 'warning', durationMs: number = 2500) => {
    setFeedbackText(text);
    setFeedbackType(type);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setFeedbackText(null);
      setFeedbackType(null);
    }, durationMs);
  }, []);

  // Welcoming teaching message whenever the player enters the intro tutorial stage
  useEffect(() => {
    if (currentSentenceIdx === 0) {
      triggerFeedback(INTRO_WELCOME_MESSAGE, 'warning', 4500);
    }
  }, [currentSentenceIdx, triggerFeedback]);

  // Medal unlocking checker
  const checkMedals = useCallback(
    (newStreak: number, completedStages: number[], stageScores: Record<number, number>) => {
      setUserProfile((prev) => {
        const unlocked = new Set(prev.unlockedMedalIds || []);

        // 1. First step medal
        if (completedStages.length >= 1) {
          unlocked.add('first_step');
        }
        // 2. Halfway medal
        if (completedStages.length >= 5) {
          unlocked.add('halfway');
        }
        // 3. Master medal (all 10 real stages)
        if (completedStages.length >= TOTAL_REAL_STAGES) {
          unlocked.add('master');
        }
        // 4. Combo King (5 streak)
        if (newStreak >= 5) {
          unlocked.add('combo_king');
        }
        // 5. Perfect 20/20 score
        const grade = calculateGradeOutOf20(stageScores);
        if (grade.numericGrade >= 20.0) {
          unlocked.add('genius_score');
        }

        const newUnlockedList = Array.from(unlocked);
        if (newUnlockedList.length !== (prev.unlockedMedalIds?.length || 0)) {
          return {
            ...prev,
            unlockedMedalIds: newUnlockedList,
          };
        }
        return prev;
      });
    },
    []
  );

  // Record intro tutorial completion (does not count towards the 0-20 grade)
  const markIntroCompleted = useCallback(() => {
    setUserProfile((prev) => (prev.introCompleted ? prev : { ...prev, introCompleted: true }));
  }, []);

  // Helper to record stage completion and grade out of 20
  const completeCurrentStage = useCallback(
    (stageIdx: number) => {
      // The intro tutorial stage (0) never awards grade points
      if (stageIdx <= 0) return;
      const mistakes = stageAttemptsRef.current.mistakes;
      const stageScore = Math.max(0.5, Number((2.0 - mistakes * 0.3).toFixed(1)));

      setUserProfile((prevProfile) => {
        const updatedCompleted = Array.from(new Set([...prevProfile.completedStages, stageIdx]));
        const updatedStageScores = {
          ...prevProfile.stageScores,
          [stageIdx]: Math.max(prevProfile.stageScores[stageIdx] || 0, stageScore),
        };
        const totalGrade = calculateGradeOutOf20(updatedStageScores);
        checkMedals(streak, updatedCompleted, updatedStageScores);

        return {
          ...prevProfile,
          completedStages: updatedCompleted,
          stageScores: updatedStageScores,
          scoreOutOf20: totalGrade.numericGrade,
        };
      });
    },
    [checkMedals, streak]
  );

  // Automatically record completion when reaching beyond the final token
  useEffect(() => {
    if (currentStepIndex >= graph.totalLayers && graph.totalLayers > 0) {
      soundManager.playVictory();
      if (currentSentenceIdx > 0) {
        completeCurrentStage(currentSentenceIdx);
      } else {
        markIntroCompleted();
      }
    }
  }, [currentStepIndex, graph.totalLayers, currentSentenceIdx, completeCurrentStage, markIntroCompleted]);

  // Progressive countdown timer for stages 6-10
  useEffect(() => {
    if (timeRemaining === null) return;
    if (isMenuOpen || isTutorialOpen || isSettingsOpen || isShareCardOpen || activeQuiz !== null) return;
    if (currentStepIndex >= graph.totalLayers) return; // Stage already completed

    const timer = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          // Time ran out!
          soundManager.playWrong();
          triggerFeedback('⏳ زمان به پایان رسید! کلمه را دوباره پیدا کن', 'warning');
          setCurrentStepIndex(1);
          setStrugglingAttempts((s) => s + 1);
          setResetStageToken((t) => t + 1);
          return getInitialTimeForStage(currentSentenceIdx);
        }
        const nextTime = prev - 1;
        if (nextTime <= 5) {
          soundManager.playTimerTick();
        }
        return nextTime;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [
    timeRemaining,
    isMenuOpen,
    isTutorialOpen,
    isSettingsOpen,
    isShareCardOpen,
    activeQuiz,
    currentStepIndex,
    graph.totalLayers,
    currentSentenceIdx,
    getInitialTimeForStage,
    triggerFeedback,
  ]);

  // When player guesses directly on a 3D node
  const handleGuessResult = useCallback(
    (result: {
      isCorrect: boolean;
      pointsEarned: number;
      newStreak: number;
      feedbackText: string;
      tappedNode: NetworkNodeData;
    }) => {
      stageAttemptsRef.current.total += 1;

      if (result.isCorrect) {
        soundManager.playCorrect();
        setTimeRemaining(getInitialTimeForStage(currentSentenceIdx));
        setScore((prev) => prev + result.pointsEarned);
        setStreak(result.newStreak);
        setHighestStreak((prev) => {
          const next = Math.max(prev, result.newStreak);
          setUserProfile((p) => ({ ...p, highestStreak: Math.max(p.highestStreak || 0, next) }));
          return next;
        });
        setStrugglingAttempts(0);
        setHighlightHintNodeId(null);
        if (currentSentenceIdx === 0) {
          // Intro tutorial: replace the generic XP toast with step-by-step coaching
          triggerFeedback(getIntroCoachFeedback(currentStepIndex), 'success', 4000);
        } else {
          triggerFeedback(result.feedbackText, 'success');
        }

        // Check streak medals
        checkMedals(result.newStreak, userProfile.completedStages, userProfile.stageScores);
      } else {
        soundManager.playWrong();
        stageAttemptsRef.current.mistakes += 1;
        setScore((prev) => Math.max(0, prev + result.pointsEarned));
        setStreak(0);
        const nextAttempts = strugglingAttempts + 1;
        setStrugglingAttempts(nextAttempts);

        // If player struggles (>= 2 attempts on the same word), illuminate the target node in 3D
        if (nextAttempts >= 2) {
          const targetNode = graph.targetPath[currentStepIndex];
          if (targetNode) {
            setHighlightHintNodeId(targetNode.id);
          }
        }

        if (currentSentenceIdx === 0) {
          triggerFeedback(INTRO_WRONG_MESSAGE, 'warning', 4000);
        } else {
          triggerFeedback(result.feedbackText, 'warning');
        }
      }
    },
    [
      currentSentenceIdx,
      getInitialTimeForStage,
      triggerFeedback,
      strugglingAttempts,
      graph.targetPath,
      currentStepIndex,
      checkMedals,
      userProfile.completedStages,
      userProfile.stageScores,
    ]
  );

  // Advance to next layer (called automatically after correct guess)
  const handleAdvanceToNextLayer = useCallback(() => {
    setCurrentStepIndex((prev) => {
      const next = prev + 1;
      if (next >= graph.totalLayers) {
        soundManager.playVictory();
        // Intro tutorial completion is recorded separately (no grade points)
        if (currentSentenceIdx > 0) {
          completeCurrentStage(currentSentenceIdx);
        }
      }
      return next;
    });
  }, [graph.totalLayers, currentSentenceIdx, completeCurrentStage]);

  // Stage transition helper
  const proceedToStage = useCallback((nextIdx: number) => {
    setCurrentSentenceIdx(nextIdx);
    setCurrentSentence(getRandomSentenceForStage(nextIdx));
    setTheme(STAGE_THEMES[nextIdx] || THEMES[0]);
    soundManager.playNextStage();
    triggerFeedback('🎉 مرحله جدید آغاز شد! آماده انتخاب توکن بعدی شو', 'success');
  }, [triggerFeedback]);

  // Next stage (with checkpoint quizzes after real stages 3, 6 and 9)
  const handleNextStage = useCallback(() => {
    if (currentSentenceIdx > 0) {
      completeCurrentStage(currentSentenceIdx);
      setScore((prev) => prev + 250);
    }

    // Check if checkpoint quiz exists for the stage just completed (after stage 3, 6, 9)
    const quiz = TUTORIAL_QUIZZES.find((q) => q.afterStage === currentSentenceIdx);
    if (quiz) {
      setActiveQuiz(quiz);
    } else {
      const nextStage = (currentSentenceIdx % TOTAL_REAL_STAGES) + 1;
      proceedToStage(nextStage);
    }
  }, [completeCurrentStage, currentSentenceIdx, proceedToStage]);

  // When player completes the 4-choice checkpoint quiz
  const handleQuizComplete = useCallback((earnedXp: number) => {
    setScore((prev) => prev + earnedXp);
    setActiveQuiz(null);
    const nextStage = (currentSentenceIdx % TOTAL_REAL_STAGES) + 1;
    proceedToStage(nextStage);
  }, [currentSentenceIdx, proceedToStage]);

  // Reset stage
  const handleResetStage = useCallback(() => {
    setCurrentStepIndex(1); // Reset to layer 1 (layer 0 is prompt)
    setStrugglingAttempts(0);
    setHighlightHintNodeId(null);
    setTimeRemaining(getInitialTimeForStage(currentSentenceIdx));
    stageAttemptsRef.current = { total: 0, mistakes: 0 };
    setResetStageToken((t) => t + 1);
    triggerFeedback('مرحله بازنشانی شد. کلمه دوم را حدس بزن!', 'success');
  }, [currentSentenceIdx, getInitialTimeForStage, triggerFeedback]);

  // User selects stage directly
  const handleSelectSentence = useCallback((idx: number) => {
    setCurrentSentenceIdx(idx);
    setCurrentSentence(getRandomSentenceForStage(idx));
    setTheme(STAGE_THEMES[idx] || THEMES[0]);
  }, []);

  // Hint button: reveals helpful context and temporarily highlights target node
  const handleTriggerHint = useCallback(() => {
    const targetNode = graph.targetPath[currentStepIndex];
    if (targetNode) {
      setHighlightHintNodeId(targetNode.id);
      const firstChar = targetNode.word.charAt(0);
      triggerFeedback(
        `💡 راهنمایی: کلمه بعدی با حرف «${firstChar}» شروع می‌شود و دارای بالاترین احتمال (${Math.round(
          targetNode.probability * 100
        )}%) است!`,
        'warning'
      );
    }
  }, [graph.targetPath, currentStepIndex, triggerFeedback]);

  // Reset camera to default game perspective
  const handleResetCamera = useCallback(() => {
    setResetCameraTrigger((prev) => prev + 1);
    setIsCameraCustomized(false);
    triggerFeedback('🎥 زاویه دید (Viewport) به حالت پیش‌فرض بازنشانی شد', 'success');
  }, [triggerFeedback]);

  // Start new game handler (always begins with the intro tutorial stage 0)
  const handleStartNewGame = useCallback((name: string, className: string, avatarId: string) => {
    setUserProfile((prev) => ({
      ...prev,
      name,
      className,
      avatarId,
    }));
    setIsMenuOpen(false);
    setCurrentSentenceIdx(0);
    setCurrentSentence(getRandomSentenceForStage(0));
    setTheme(STAGE_THEMES[0] || THEMES[0]);
    setCurrentStepIndex(1);
    setTimeRemaining(getInitialTimeForStage(0));
    triggerFeedback(INTRO_WELCOME_MESSAGE, 'warning', 4500);
  }, [getInitialTimeForStage, triggerFeedback]);

  // Resume game handler (returns to intro tutorial first if it was never completed)
  const handleResumeGame = useCallback(() => {
    setIsMenuOpen(false);
    let targetIdx = 1;
    if (!userProfile.introCompleted) {
      targetIdx = 0;
    } else {
      const lastUncompleted = Array.from({ length: TOTAL_REAL_STAGES }, (_, i) => i + 1).find(
        (idx) => !userProfile.completedStages.includes(idx)
      );
      targetIdx = lastUncompleted !== undefined ? lastUncompleted : 1;
    }
    setCurrentSentenceIdx(targetIdx);
    setCurrentSentence(getRandomSentenceForStage(targetIdx));
    setTheme(STAGE_THEMES[targetIdx] || THEMES[0]);
    setCurrentStepIndex(1);
    setTimeRemaining(getInitialTimeForStage(targetIdx));
    if (targetIdx === 0) {
      triggerFeedback(INTRO_WELCOME_MESSAGE, 'warning', 4500);
    }
  }, [userProfile.introCompleted, userProfile.completedStages, getInitialTimeForStage, triggerFeedback]);

  // Update profile from settings
  const handleUpdateProfile = useCallback((name: string, className: string, avatarId: string) => {
    setUserProfile((prev) => ({ ...prev, name, className, avatarId }));
  }, []);

  // Reset progress from settings
  const handleResetProgress = useCallback(() => {
    const freshProfile: UserProfile = {
      name: userProfile.name,
      className: userProfile.className,
      avatarId: userProfile.avatarId,
      scoreOutOf20: 0,
      completedStages: [],
      stageScores: {},
      highestStreak: 0,
      unlockedMedalIds: [],
      introCompleted: userProfile.introCompleted,
    };
    setUserProfile(freshProfile);
    setScore(0);
    setStreak(0);
    const restartIdx = userProfile.introCompleted ? 1 : 0;
    setCurrentSentenceIdx(restartIdx);
    setCurrentSentence(getRandomSentenceForStage(restartIdx));
    setTheme(STAGE_THEMES[restartIdx] || THEMES[0]);
    setCurrentStepIndex(1);
    setTimeRemaining(getInitialTimeForStage(restartIdx));
    triggerFeedback('تمام پیشرفت‌ها بازنشانی شدند.', 'warning');
  }, [userProfile.name, userProfile.avatarId, userProfile.introCompleted, getInitialTimeForStage, triggerFeedback]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isMenuOpen || isTutorialOpen || isSettingsOpen || isShareCardOpen) return;

      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handleTriggerHint();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        handleResetCamera();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleResetStage();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isMenuOpen,
    isTutorialOpen,
    isSettingsOpen,
    isShareCardOpen,
    handleTriggerHint,
    handleResetCamera,
    handleResetStage,
  ]);

  const hasSavedGame = Boolean(userProfile.name && userProfile.completedStages.length > 0);


  // ارسال بهترین نمره به بک‌اند: اگر بازیکن دوباره بازی کرد و نمرهٔ بالاتری
  // گرفت، نمرهٔ جدید فرستاده می‌شود تا بک‌اند ردیف را به بالاترین نمره ارتقا دهد.
  useEffect(() => {
    const totalStages = TOTAL_REAL_STAGES;
    if (userProfile.completedStages.length < totalStages) return;

    const grade = calculateGradeOutOf20(userProfile.stageScores);
    const className = userProfile.className || 'بدون کلاس';
    const best = getBestSubmission();

    if (
      !shouldSubmitBestScore(
        { name: userProfile.name, className, score: grade.numericGrade },
        best
      )
    ) {
      return;
    }

    submitScoreToBackend({
      session_id: userProfile.name + '-' + Date.now(),
      name: userProfile.name,
      className,
      score_out_of_20: grade.numericGrade,
      rank_title: grade.rankTitle,
      completed_stages: userProfile.completedStages.length,
      highest_streak: userProfile.highestStreak || 0,
      medals: userProfile.unlockedMedalIds?.length || 0,
    }).then((ok) => {
      if (ok) {
        setBestSubmission({
          name: userProfile.name,
          className,
          score: grade.numericGrade,
          submittedAt: new Date().toISOString(),
        });
      }
    });
  }, [
    userProfile.completedStages.length,
    userProfile.scoreOutOf20,
    userProfile.name,
    userProfile.className,
    userProfile.highestStreak,
    userProfile.unlockedMedalIds?.length,
  ]);
  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#030712] select-none text-gray-100 font-sans"
      data-testid="transformer-game-root"
      data-stage={currentSentenceIdx === 0 ? 'intro' : currentSentenceIdx}
      data-step={currentStepIndex}
    >
      {/* 3D Neural Network Game Canvas */}
      <NeuralNetworkCanvas
        graph={graph}
        currentStepIndex={currentStepIndex}
        theme={theme}
        noiseIntensity={noiseIntensity}
        streak={streak}
        resetCameraTrigger={resetCameraTrigger}
        highlightHintNodeId={highlightHintNodeId}
        onCameraIsCustomized={setIsCameraCustomized}
        onGuessResult={handleGuessResult}
        onAdvanceToNextLayer={handleAdvanceToNextLayer}
        resetStageToken={resetStageToken}
      />

      {/* Hologram Scanline Effect */}
      <div className="pointer-events-none absolute inset-0 scanline z-10 opacity-30" />

      {/* In-Game HUD Overlay (Minimal bottom dock, in-scene prompt, 0-20 score pill) */}
      {!isMenuOpen && (
        <InGameHUD
          graph={graph}
          currentSentenceIdx={currentSentenceIdx}
          currentStepIndex={currentStepIndex}
          score={score}
          streak={streak}
          highestStreak={highestStreak}
          userProfile={userProfile}
          feedbackText={feedbackText}
          feedbackType={feedbackType}
          isCameraCustomized={isCameraCustomized}
          strugglingAttempts={strugglingAttempts}
          timeRemaining={timeRemaining}
          onSelectSentence={handleSelectSentence}
          onResetStage={handleResetStage}
          onNextStage={handleNextStage}
          onTriggerHint={handleTriggerHint}
          onResetCamera={handleResetCamera}
          onOpenMenu={() => setIsMenuOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenShareCard={() => setIsShareCardOpen(true)}
          onOpenTutorial={() => setIsTutorialOpen(true)}
        />
      )}

      {/* Main Menu Modal / Landing Screen */}
      {isMenuOpen && (
        <MainMenu
          userProfile={userProfile}
          hasSavedGame={hasSavedGame}
          onStartNewGame={handleStartNewGame}
          onResumeGame={handleResumeGame}
          onOpenTutorial={() => setIsTutorialOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenShareCard={() => setIsShareCardOpen(true)}
        />
      )}

      {/* Educational Tutorial Modal */}
      <TutorialModal isOpen={isTutorialOpen} onClose={() => setIsTutorialOpen(false)} />

      {/* Settings Modal (Themes, Noise, Profile, Audio, Eitaa Support) */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        theme={theme}
        onChangeTheme={setTheme}
        noiseIntensity={noiseIntensity}
        onChangeNoise={setNoiseIntensity}
        userProfile={userProfile}
        onUpdateProfile={handleUpdateProfile}
        onResetProgress={handleResetProgress}
      />

      {/* Shareable 0-20 Report Card & Medals Modal */}
      <ShareCardModal
        isOpen={isShareCardOpen}
        onClose={() => setIsShareCardOpen(false)}
        userProfile={userProfile}
      />

      {/* Checkpoint Quiz Modal (Between stages: after stages 3, 6, 9) */}
      {activeQuiz && (
        <QuizModal
          quiz={activeQuiz}
          isOpen={Boolean(activeQuiz)}
          onComplete={handleQuizComplete}
        />
      )}
    </div>
  );
}
