import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Camera,
  Captions,
  Film,
  ImagePlus,
  LayoutTemplate,
  Maximize2,
  Mic,
  Music,
  Play,
  Plus,
  Power,
  Scissors,
  SeparatorHorizontal,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  BackgroundRemovalMode,
  ClipBackgroundMode,
  MediaAsset,
  MusicAsset,
  OverlayLayoutPreset,
  SeamDividerConfig,
  SoundEffectAsset,
  TextStylePreset,
  TransitionType,
  VideoClip,
} from '../types/editor';
import {
  DEFAULT_SEAM_DIVIDER,
  OVERLAY_LAYOUT_PRESETS,
  SEAM_DIVIDER_PRESETS,
  TEXT_STYLE_PRESETS,
  TRANSITION_OPTIONS,
} from '../data/presets';
import {
  getPreviewingMusicId,
  playSfxNow,
  stopPreviewAudio,
  togglePreviewMusic,
} from '../engine/soundEffects';
import {
  parseSubtitleFile,
  TimedCaptionCue,
} from '../engine/captions';
import {
  AiModelStatus,
  getAiModelError,
  getAiModelStatus,
  getAiModelTier,
  preloadAiSegmenter,
  retryAiSegmenter,
  subscribeAiModelStatus,
} from '../engine/backgroundRemoval';
import {
  translateCategoryLabel,
  translateLayoutLabel,
  translateSeamLabel,
  translateTransitionLabel,
  useI18n,
} from '../i18n/I18nContext';
import {
  isValidImageUpload,
  MAX_SUBTITLE_FILE_BYTES,
  stopMediaStreamTracks,
} from '../utils/security';

export type LeftToolTab =
  | 'videos'
  | 'format'
  | 'text'
  | 'line'
  | 'cutout'
  | 'sfx'
  | 'music';

const CUTOUT_SOLID_SWATCHES = ['#09090B', '#1E1B4B', '#064E3B', '#7F1D1D', '#F4F4F5'];
const CUTOUT_GRADIENT_SWATCHES: Array<{ label: string; c1: string; c2: string }> = [
  { label: 'Midnight', c1: '#0F172A', c2: '#4C1D95' },
  { label: 'Cyber', c1: '#083344', c2: '#1D4ED8' },
  { label: 'Sunset', c1: '#7C2D12', c2: '#831843' },
  { label: 'Studio', c1: '#18181B', c2: '#3F3F46' },
];
const CUTOUT_CHROMA_SWATCHES = ['#00FF00', '#0055FF', '#FFFFFF'];
const CUTOUT_OUTLINE_SWATCHES = ['#FFFFFF', '#C8FF00', '#00E5FF', '#FF3366'];

interface LeftAssetDrawerProps {
  assets: MediaAsset[];
  sfxAssets: SoundEffectAsset[];
  musicAssets: MusicAsset[];
  activeTab: LeftToolTab;
  isTimelinePlaying?: boolean;
  seamDivider?: SeamDividerConfig;
  activeLayout?: OverlayLayoutPreset;
  activeTransition?: TransitionType;
  canSwapTracks?: boolean;
  baseClips?: VideoClip[];
  overlayClips?: VideoClip[];
  selectedClip?: VideoClip | null;
  isBaseSplit?: boolean;
  onChangeTab: (tab: LeftToolTab) => void;
  onUploadVideoForTrack: (files: FileList, track: 'base' | 'overlay') => void;
  onUploadSfxFiles: (files: FileList) => void;
  onUploadMusicFiles: (files: FileList) => void;
  onAddClipToTrack: (asset: MediaAsset, track: 'base' | 'overlay') => void;
  onDeleteAsset?: (assetId: string) => void;
  onApplyOverlayLayout: (preset: OverlayLayoutPreset) => void;
  onSwapTracks?: () => void;
  onUpdateSeamDivider?: (patch: Partial<SeamDividerConfig>) => void;
  onSelectClip?: (clipId: string) => void;
  onUpdateClip?: (clipId: string, patch: Partial<VideoClip>) => void;
  onExpandBaseFullFrame?: () => void;
  onAddTextOverlay: (presetId: TextStylePreset, customText?: string) => void;
  onAddTimedCaptions?: (
    cues: TimedCaptionCue[],
    stylePreset?: TextStylePreset
  ) => void;
  onGenerateSyncedCaptions?: (
    scriptText: string,
    stylePreset: TextStylePreset
  ) => Promise<number>;
  onAddVoiceoverRecording?: (file: Blob, durationSec: number) => void;
  onAddSoundEffect: (sfxAsset: SoundEffectAsset) => void;
  onAddMusicClip: (musicAsset: MusicAsset) => void;
  onApplyTransitionToSelected: (transition: TransitionType) => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  onAddRecordedReaction?: (blob: Blob, durationSec: number) => void;
  baseVolume?: number;
  onUpdateBaseVolume?: (vol: number) => void;
}

export const LeftAssetDrawer: React.FC<LeftAssetDrawerProps> = ({
  assets,
  sfxAssets,
  musicAssets,
  activeTab,
  isTimelinePlaying = false,
  seamDivider = DEFAULT_SEAM_DIVIDER,
  activeLayout,
  activeTransition,
  canSwapTracks = false,
  baseClips = [],
  overlayClips = [],
  selectedClip = null,
  isBaseSplit = false,
  onChangeTab,
  onUploadVideoForTrack,
  onUploadSfxFiles,
  onUploadMusicFiles,
  onAddClipToTrack,
  onDeleteAsset,
  onApplyOverlayLayout,
  onSwapTracks,
  onUpdateSeamDivider,
  onSelectClip,
  onUpdateClip,
  onExpandBaseFullFrame,
  onAddTextOverlay,
  onAddTimedCaptions,
  onGenerateSyncedCaptions,
  onAddVoiceoverRecording,
  onAddSoundEffect,
  onAddMusicClip,
  onApplyTransitionToSelected,
  isPlaying = false,
  onTogglePlay,
  onAddRecordedReaction,
  baseVolume = 1,
  onUpdateBaseVolume,
}) => {
  const { t, isRtl } = useI18n();
  const viralInputRef = useRef<HTMLInputElement>(null);
  const reactionInputRef = useRef<HTMLInputElement>(null);
  const bgImageInputRef = useRef<HTMLInputElement>(null);
  const sfxInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceStartRef = useRef<number>(0);

  const [quickText, setQuickText] = useState('');
  const [captionScript, setCaptionScript] = useState('');
  const [captionStatus, setCaptionStatus] = useState<string | null>(null);
  const [isSyncingCaptions, setIsSyncingCaptions] = useState(false);
  const [isListeningCaptions, setIsListeningCaptions] = useState(false);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const [sfxCategory, setSfxCategory] = useState<string>('All');
  const [musicMood, setMusicMood] = useState<string>('All');
  const [previewMusicId, setPreviewMusicId] = useState<string | null>(null);
  const [dragOverTrack, setDragOverTrack] = useState<'base' | 'overlay' | null>(
    null
  );
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiModelStatus>(() =>
    getAiModelStatus()
  );
  const [aiError, setAiError] = useState<string | null>(() =>
    getAiModelError()
  );

  useEffect(() => {
    const unsubAi = subscribeAiModelStatus(() => {
      setAiStatus(getAiModelStatus());
      setAiError(getAiModelError());
    });
    return () => {
      unsubAi();
      stopPreviewAudio();
      if (voiceTimerRef.current) window.clearInterval(voiceTimerRef.current);
      if (webcamTimerRef.current) window.clearInterval(webcamTimerRef.current);
      if (webcamRafRef.current !== null) {
        cancelAnimationFrame(webcamRafRef.current);
        webcamRafRef.current = null;
      }
      try {
        mediaRecorderRef.current?.stop();
      } catch {
        // Ignore
      }
      try {
        webcamRecorderRef.current?.stop();
      } catch {
        // Ignore
      }
      stopMediaStreamTracks(micStreamRef.current);
      micStreamRef.current = null;
      stopMediaStreamTracks(webcamStreamRef.current);
      webcamStreamRef.current = null;
      try {
        void webcamAudioCtxRef.current?.close();
      } catch {
        // Ignore
      }
      webcamAudioCtxRef.current = null;
      try {
        speechRecRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, []);

  const handleToggleVoiceRecording = async () => {
    if (isRecordingVoice) {
      if (voiceTimerRef.current) {
        window.clearInterval(voiceTimerRef.current);
        voiceTimerRef.current = null;
      }
      try {
        mediaRecorderRef.current?.stop();
      } catch {
        // Ignore
      }
      setIsRecordingVoice(false);
      return;
    }

    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      voiceChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      voiceStartRef.current = performance.now();
      setVoiceSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        const elapsedSec = Math.max(
          0.5,
          Number(((performance.now() - voiceStartRef.current) / 1000).toFixed(2))
        );
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(voiceChunksRef.current, { type: mime });
        voiceChunksRef.current = [];
        if (blob.size > 0 && onAddVoiceoverRecording) {
          onAddVoiceoverRecording(blob, elapsedSec);
        }
      };

      recorder.start(120);
      setIsRecordingVoice(true);
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setVoiceError('Microphone permission denied or unavailable.');
    }
  };

  const handleToggleLiveSpeechCaptions = () => {
    if (isListeningCaptions) {
      try {
        speechRecRef.current?.stop();
      } catch {
        // Ignore
      }
      speechRecRef.current = null;
      setIsListeningCaptions(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{
            isFinal: boolean;
            0?: { transcript?: string };
          }>;
        }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: {
          resultIndex: number;
          results: ArrayLike<{
            isFinal: boolean;
            0?: { transcript?: string };
          }>;
        }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecCtor) {
      setCaptionStatus('Live dictation requires Chrome/Edge. Paste lines or import .srt/.vtt.');
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = navigator.language || 'en-US';
      let lastPhraseAt = performance.now();

      rec.onresult = (ev) => {
        const res = ev.results;
        const latest = res[res.length - 1];
        const text = latest?.[0]?.transcript?.trim();
        if (latest?.isFinal && text) {
          const now = performance.now();
          lastPhraseAt = now;
          setCaptionScript((prev) => (prev ? `${prev}\n${text}` : text));
          setCaptionStatus(`Captured: "${text.slice(0, 28)}..."`);
        } else {
          void lastPhraseAt;
        }
      };
      rec.onerror = () => {
        setIsListeningCaptions(false);
        setCaptionStatus('Speech recognition stopped.');
      };
      rec.onend = () => {
        setIsListeningCaptions(false);
        speechRecRef.current = null;
      };
      rec.start();
      speechRecRef.current = rec;
      setIsListeningCaptions(true);
      setCaptionStatus('Listening to microphone...');
    } catch {
      setCaptionStatus('Could not start speech dictation.');
    }
  };

  useEffect(() => {
    if ((activeTab !== 'music' || isTimelinePlaying) && previewMusicId) {
      stopPreviewAudio();
      setPreviewMusicId(null);
    }
  }, [activeTab, isTimelinePlaying, previewMusicId]);

  const [isWebcamActive, setIsWebcamActive] = useState(false);
  const [isRecordingWebcam, setIsRecordingWebcam] = useState(false);
  const [webcamSeconds, setWebcamSeconds] = useState(0);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const webcamVideoElRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const webcamRecorderRef = useRef<MediaRecorder | null>(null);
  const webcamChunksRef = useRef<BlobPart[]>([]);
  const webcamTimerRef = useRef<number | null>(null);
  const webcamStartRef = useRef<number>(0);
  const webcamRafRef = useRef<number | null>(null);
  const webcamAudioCtxRef = useRef<AudioContext | null>(null);

  const startWebcamModal = async () => {
    setWebcamError(null);
    setIsWebcamActive(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 720 }, height: { ideal: 1280 } },
        audio: true,
      });
      webcamStreamRef.current = stream;
      if (webcamVideoElRef.current) {
        webcamVideoElRef.current.srcObject = stream;
      }
    } catch {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 720;
        canvas.height = 1280;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          let hue = 0;
          const drawFrame = () => {
            hue = (hue + 1) % 360;
            ctx.fillStyle = `hsl(${hue}, 70%, 15%)`;
            ctx.fillRect(0, 0, 720, 1280);
            ctx.fillStyle = '#C8FF00';
            ctx.font = 'bold 36px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Live Reaction Cam (Active)', 360, 600);
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '24px sans-serif';
            ctx.fillText(new Date().toLocaleTimeString(), 360, 660);
            webcamRafRef.current = requestAnimationFrame(drawFrame);
          };
          drawFrame();
          const canvasStream = (canvas as unknown as { captureStream: (fps?: number) => MediaStream }).captureStream(30);
          try {
            const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
            webcamAudioCtxRef.current = audioCtx;
            const osc = audioCtx.createOscillator();
            const dst = audioCtx.createMediaStreamDestination();
            osc.connect(dst);
            osc.start();
            dst.stream.getAudioTracks().forEach(t => canvasStream.addTrack(t));
          } catch {}
          webcamStreamRef.current = canvasStream;
          if (webcamVideoElRef.current) {
            webcamVideoElRef.current.srcObject = canvasStream;
          }
          setWebcamError('Camera hardware unavailable. Using simulated live camera stream.');
          return;
        }
      } catch {}
      setWebcamError('Camera or microphone permission denied / unavailable.');
    }
  };

  const closeWebcamModal = () => {
    if (webcamTimerRef.current) {
      window.clearInterval(webcamTimerRef.current);
      webcamTimerRef.current = null;
    }
    if (webcamRafRef.current !== null) {
      cancelAnimationFrame(webcamRafRef.current);
      webcamRafRef.current = null;
    }
    try {
      webcamRecorderRef.current?.stop();
    } catch {}
    stopMediaStreamTracks(webcamStreamRef.current);
    webcamStreamRef.current = null;
    if (webcamVideoElRef.current) {
      webcamVideoElRef.current.srcObject = null;
    }
    try {
      void webcamAudioCtxRef.current?.close();
    } catch {}
    webcamAudioCtxRef.current = null;
    setIsRecordingWebcam(false);
    setIsWebcamActive(false);
  };

  const handleToggleRecordWebcam = () => {
    if (isRecordingWebcam) {
      if (webcamTimerRef.current) window.clearInterval(webcamTimerRef.current);
      try {
        webcamRecorderRef.current?.stop();
      } catch {}
      setIsRecordingWebcam(false);
      return;
    }

    const stream = webcamStreamRef.current;
    if (!stream) return;

    webcamChunksRef.current = [];
    try {
      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
          ? 'video/webm;codecs=vp9,opus'
          : 'video/webm',
      });
      webcamRecorderRef.current = recorder;
      webcamStartRef.current = performance.now();
      setWebcamSeconds(0);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) webcamChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const durationSec = Math.max(
          1,
          Number(((performance.now() - webcamStartRef.current) / 1000).toFixed(2))
        );
        const mime = recorder.mimeType || 'video/webm';
        const blob = new Blob(webcamChunksRef.current, { type: mime });
        webcamChunksRef.current = [];
        if (blob.size > 0 && onAddRecordedReaction) {
          onAddRecordedReaction(blob, durationSec);
        }
        closeWebcamModal();
      };

      recorder.start(100);
      setIsRecordingWebcam(true);
      webcamTimerRef.current = window.setInterval(() => {
        setWebcamSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setWebcamError('Could not start MediaRecorder for webcam.');
    }
  };

  const cutoutTargetClip =
    selectedClip || overlayClips[0] || baseClips[0] || null;

  const railItems: Array<{
    id: LeftToolTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'videos', label: t('tabVideos'), icon: <Film className="w-4 h-4" /> },
    {
      id: 'format',
      label: t('tabLayout'),
      icon: <LayoutTemplate className="w-4 h-4" />,
    },
    { id: 'text', label: t('tabText'), icon: <Type className="w-4 h-4" /> },
    {
      id: 'line',
      label: t('tabLine'),
      icon: <SeparatorHorizontal className="w-4 h-4" />,
    },
    {
      id: 'cutout',
      label: t('tabCutout'),
      icon: <Scissors className="w-4 h-4" />,
    },
    { id: 'sfx', label: t('tabSound'), icon: <Volume2 className="w-4 h-4" /> },
    { id: 'music', label: t('tabMusic'), icon: <Music className="w-4 h-4" /> },
  ];

  return (
    <aside className="flex h-full shrink-0 border-r border-[#262626] bg-[#090909] relative z-30">
      {/* Sleek Full-Height Icon Rail */}
      <div className="w-[56px] flex flex-col items-center py-2.5 gap-1.5">
        {railItems.map((item) => {
          const active = activeTab === item.id && isDrawerOpen;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (activeTab === item.id) {
                  setIsDrawerOpen((o) => !o);
                } else {
                  onChangeTab(item.id);
                  setIsDrawerOpen(true);
                }
              }}
              className={`w-11 py-2 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#191919] text-white'
                  : 'text-[#888888] hover:text-white hover:bg-[#191919]'
              }`}
            >
              <span className={active ? 'text-[#C8FF00]' : ''}>
                {item.icon}
              </span>
              <span className="text-[10px] font-medium leading-none truncate max-w-[42px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Floating Popover Drawer for Videos, Layout, Text, Split Line, Cutout, Sound & Music */}
      {isDrawerOpen && (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="absolute top-3 left-[64px] z-40 w-[264px] max-w-[calc(100vw-76px)] max-h-[calc(100%-24px)] rounded-xl border border-[#2a2a2e] bg-[#141416]/95 backdrop-blur-md shadow-[0_20px_50px_rgba(0,0,0,0.8)] flex flex-col min-h-0 overflow-hidden"
      >
        <div className="px-3 py-2 bg-[#1a1a1d]/90 border-b border-[#262626] flex items-center justify-between shrink-0">
          <h2 className="font-display text-[11px] font-semibold text-white tracking-wide">
            {activeTab === 'videos'
              ? t('headerVideos')
              : activeTab === 'format'
              ? t('headerLayout')
              : activeTab === 'text'
              ? t('headerText')
              : activeTab === 'line'
              ? t('headerLine')
              : activeTab === 'cutout'
              ? t('headerCutout')
              : activeTab === 'sfx'
              ? t('headerSfx')
              : t('headerMusic')}
          </h2>
          <button
            type="button"
            onClick={() => setIsDrawerOpen(false)}
            title={t('closePanel')}
            aria-label={t('closePanel')}
            className="p-1 rounded text-[#888888] hover:text-white hover:bg-[#262626] transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          {activeTab === 'videos' && (
            isWebcamActive ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                    <h3 className="text-xs font-bold text-white">{t('liveReactionStudio')}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeWebcamModal}
                    className="text-[10px] text-[#888888] hover:text-white underline cursor-pointer"
                  >
                    {t('backToLibrary')}
                  </button>
                </div>

                <div className="relative rounded-lg overflow-hidden bg-black aspect-[9/16] max-h-[240px] flex items-center justify-center border border-[#262626]">
                  <video
                    ref={webcamVideoElRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                    style={{ transform: 'scaleX(-1)' }}
                  />
                  <div className="absolute top-2 left-2 bg-black/60 px-2 py-0.5 rounded font-mono-tabular text-[10px] text-[#C8FF00] flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
                    <span>{String(Math.floor(webcamSeconds / 60)).padStart(2, '0')}:{String(webcamSeconds % 60).padStart(2, '0')}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[10px]">
                  <span className="inline-flex items-center gap-1 text-emerald-300 font-medium truncate">
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    <span className="truncate">{t('localPrivateBadge')}</span>
                  </span>
                  <button
                    type="button"
                    onClick={closeWebcamModal}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/15 hover:bg-red-500/30 text-red-300 font-semibold shrink-0 transition-colors cursor-pointer"
                  >
                    <Power className="w-2.5 h-2.5" />
                    <span>{t('killCamMic')}</span>
                  </button>
                </div>

                {webcamError && (
                  <p className="text-[10px] text-red-400 bg-red-500/10 p-2 rounded border border-red-500/30">
                    {webcamError}
                  </p>
                )}

                <div className="bg-[#090909] border border-[#262626] rounded-lg p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-[#888888] flex items-center gap-1">
                      <Volume2 className="w-3 h-3 text-[#C8FF00]" />
                      {t('viralAudioDucking')}
                    </span>
                    <span className="font-mono-tabular text-white font-semibold">
                      {Math.round(baseVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(baseVolume * 100)}
                    onChange={(e) => onUpdateBaseVolume?.(Number(e.target.value) / 100)}
                    className="w-full accent-[#C8FF00]"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  {onTogglePlay && (
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      className="px-2.5 py-1.5 rounded bg-[#191919] hover:bg-[#262626] border border-[#262626] text-[10px] font-medium text-white flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3 text-[#C8FF00]" />
                      <span>{isPlaying ? t('pause') : t('play')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleToggleRecordWebcam}
                    className={`flex-1 py-2 px-3 rounded-lg font-bold text-[10px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isRecordingWebcam
                        ? 'bg-red-500 hover:bg-red-600 text-white animate-pulse'
                        : 'bg-[#C8FF00] hover:bg-[#b5e600] text-[#090909]'
                    }`}
                  >
                    {isRecordingWebcam ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        <span>{t('stopAndAddV2')}</span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-3 h-3" />
                        <span>{t('startRecording')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    ref={viralInputRef}
                    type="file"
                    accept="video/*,image/*"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        onUploadVideoForTrack(e.target.files, 'base');
                        e.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => viralInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTrack('base');
                    }}
                    onDragLeave={() => setDragOverTrack(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverTrack(null);
                      if (e.dataTransfer.files?.length) {
                        onUploadVideoForTrack(e.dataTransfer.files, 'base');
                      }
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg border text-center transition-colors cursor-pointer ${
                      dragOverTrack === 'base'
                        ? 'bg-[#C8FF00]/15 border-[#C8FF00]'
                        : 'bg-[#090909] border-[#262626] hover:border-[#C8FF00]'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-md bg-[#262626] flex items-center justify-center text-[#C8FF00]">
                      <Upload className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-white leading-tight">
                        {t('viralV1')}
                      </p>
                      <p className="text-[10px] text-[#888888]">
                        {t('videoOrImage')}
                      </p>
                    </div>
                  </button>

                  <input
                    ref={reactionInputRef}
                    type="file"
                    accept="video/*,image/*"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        onUploadVideoForTrack(e.target.files, 'overlay');
                        e.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => reactionInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTrack('overlay');
                    }}
                    onDragLeave={() => setDragOverTrack(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverTrack(null);
                      if (e.dataTransfer.files?.length) {
                        onUploadVideoForTrack(e.dataTransfer.files, 'overlay');
                      }
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg border text-center transition-colors cursor-pointer ${
                      dragOverTrack === 'overlay'
                        ? 'bg-[#C8FF00]/15 border-[#C8FF00]'
                        : 'bg-[#090909] border-[#262626] hover:border-[#C8FF00]'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-md bg-[#262626] flex items-center justify-center text-[#C8FF00]">
                      <Plus className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-white leading-tight">
                        {t('reactionV2')}
                      </p>
                      <p className="text-[10px] text-[#888888]">
                        {t('videoOrImage')}
                      </p>
                    </div>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={startWebcamModal}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#191919] hover:bg-[#262626] border border-[#262626] hover:border-[#C8FF00] text-white transition-colors cursor-pointer mt-2"
                >
                  <Camera className="w-3.5 h-3.5 text-[#C8FF00]" />
                  <span className="text-[11px] font-semibold">{t('recordWebcamReaction')}</span>
                </button>

                <div className="space-y-2 pt-2 border-t border-[#262626]">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-[#888888]">
                      {t('clipLibrary')}
                    </p>
                    {assets.length > 0 && (
                      <span className="text-[10px] font-mono-tabular text-[#888888]">
                        {assets.length}
                      </span>
                    )}
                  </div>

                  {assets.length === 0 ? (
                    <p className="text-[11px] text-[#888888] py-2">
                      {t('clipLibraryEmpty')}
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5">
                      {assets.map((asset) => (
                        <div
                          key={asset.id}
                          className="bg-[#090909] border border-[#262626] rounded-md p-1.5 space-y-1.5"
                        >
                          <div className="relative h-12 rounded bg-[#090909] border border-[#262626] overflow-hidden flex items-center justify-center group">
                            {asset.thumbnailUrl ? (
                              <img
                                src={asset.thumbnailUrl}
                                alt={asset.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Film className="w-3.5 h-3.5 text-[#888888]" />
                            )}
                            {onDeleteAsset && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteAsset(asset.id);
                                }}
                                title="Delete from library"
                                aria-label={`Delete ${asset.name}`}
                                className="absolute top-1 right-1 p-1 rounded bg-black/75 hover:bg-red-500 text-white/80 hover:text-white transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                            <span className="absolute bottom-0.5 right-1 px-1 rounded bg-black/75 text-[9px] font-mono-tabular text-white">
                              {asset.duration.toFixed(1)}s
                            </span>
                          </div>
                          <p className="text-[10px] font-medium text-white truncate px-0.5">
                            {asset.name}
                          </p>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => onAddClipToTrack(asset, 'base')}
                              className="py-1 rounded bg-[#262626] hover:bg-[#C8FF00] hover:text-[#090909] text-[10px] font-semibold text-white transition-colors cursor-pointer"
                              title="Add to Viral track (V1)"
                            >
                              + V1
                            </button>
                            <button
                              type="button"
                              onClick={() => onAddClipToTrack(asset, 'overlay')}
                              className="py-1 rounded bg-[#262626] hover:bg-[#C8FF00] hover:text-[#090909] text-[10px] font-semibold text-white transition-colors cursor-pointer"
                              title="Add to Reaction track (V2)"
                            >
                              + V2
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          )}

          {activeTab === 'format' && (
            <div className="space-y-4">
              {/* Ultra-Compact Pro Layout Tiles + 1-Tap Swap */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#888888]">
                    {t('layoutLabel')}
                  </span>
                  {onSwapTracks && canSwapTracks && (
                    <button
                      type="button"
                      onClick={onSwapTracks}
                      title={t('swap')}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#090909] hover:bg-[#262626] border border-[#262626] hover:border-[#C8FF00] text-[10px] font-medium text-[#C8FF00] transition-colors cursor-pointer"
                    >
                      <ArrowUpDown className="w-2.5 h-2.5" />
                      <span>{t('swap')}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {OVERLAY_LAYOUT_PRESETS.map((preset) => {
                    const isActive = activeLayout === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.hint}
                        onClick={() => onApplyOverlayLayout(preset.id)}
                        className={`flex items-center gap-2 p-1.5 rounded-lg border text-start transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#191919] border-[#C8FF00]'
                            : 'bg-[#090909] border-[#262626] hover:border-[#888888]'
                        }`}
                      >
                        <div className="w-5 h-7 shrink-0 rounded-[3px] bg-[#090909] border border-[#262626] relative overflow-hidden">
                          <div
                            className="absolute bg-[#262626]"
                            style={{
                              left: `${
                                preset.baseBounds.x -
                                preset.baseBounds.widthPct / 2
                              }%`,
                              top: `${
                                preset.baseBounds.y -
                                preset.baseBounds.heightPct / 2
                              }%`,
                              width: `${preset.baseBounds.widthPct}%`,
                              height: `${preset.baseBounds.heightPct}%`,
                            }}
                          />
                          <div
                            className={`absolute ${
                              preset.overlayBounds.feather
                                ? ''
                                : isActive
                                ? 'bg-[#C8FF00]/75 border border-[#C8FF00]'
                                : 'bg-[#C8FF00]/30 border border-[#C8FF00]/60'
                            }`}
                            style={{
                              left: `${
                                preset.overlayBounds.x -
                                preset.overlayBounds.widthPct / 2
                              }%`,
                              top: `${
                                preset.overlayBounds.y -
                                preset.overlayBounds.heightPct / 2
                              }%`,
                              width: `${preset.overlayBounds.widthPct}%`,
                              height: `${preset.overlayBounds.heightPct}%`,
                              background: preset.overlayBounds.feather
                                ? 'linear-gradient(to bottom, rgba(200,255,0,0.75) 0%, rgba(200,255,0,0) 100%)'
                                : undefined,
                              borderRadius:
                                preset.overlayBounds.borderRadius >= 900
                                    ? '9999px'
                                  : `${Math.min(
                                      3,
                                      preset.overlayBounds.borderRadius / 6
                                    )}px`,
                            }}
                          />
                        </div>
                        <span className="text-[11px] font-medium text-white truncate">
                          {translateLayoutLabel(preset.id, preset.label, t)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact Transitions */}
              <div className="space-y-1.5 pt-2.5 border-t border-[#262626]">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#888888]">
                    {t('transitionLabel')}
                  </span>
                  {!activeTransition && (
                    <span className="text-[10px] text-[#888888]">
                      {t('selectClip')}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {TRANSITION_OPTIONS.map((tr) => {
                    const isActive = activeTransition === tr.id;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        title={tr.description}
                        onClick={() => onApplyTransitionToSelected(tr.id)}
                        className={`px-2 py-1.5 rounded-md border text-start text-[11px] font-medium truncate transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#191919] border-[#C8FF00] text-white'
                            : 'bg-[#090909] border-[#262626] hover:border-[#888888] text-white'
                        }`}
                      >
                        {translateTransitionLabel(tr.id, tr.label, t)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'line' && onUpdateSeamDivider && (
            <div className="space-y-4">
              <div className="bg-[#090909] border border-[#262626] rounded-lg p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white">
                    {t('hideSplitLine')}
                  </p>
                  <p className="text-[10px] text-[#888888] mt-0.5">
                    {t('blurColorFade')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSeamDivider({ enabled: !seamDivider.enabled })
                  }
                  className={`px-2.5 py-1 rounded-md text-[10px] font-semibold shrink-0 transition-colors cursor-pointer ${
                    seamDivider.enabled
                      ? 'bg-[#C8FF00] text-[#090909]'
                      : 'bg-[#262626] text-[#888888] hover:text-white'
                  }`}
                >
                  {seamDivider.enabled ? t('on') : t('off')}
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-medium text-[#888888]">
                  {t('stylePresets')}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {SEAM_DIVIDER_PRESETS.map((preset) => {
                    const active =
                      seamDivider.enabled &&
                      seamDivider.color.toLowerCase() ===
                        preset.color.toLowerCase() &&
                      seamDivider.secondaryColor.toLowerCase() ===
                        preset.secondaryColor.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateSeamDivider({
                            enabled: true,
                            blurAmount: preset.blurAmount,
                            thickness: preset.thickness,
                            color: preset.color,
                            secondaryColor: preset.secondaryColor,
                            opacity: preset.opacity,
                          })
                        }
                        className={`rounded-lg p-2 border text-start transition-colors cursor-pointer space-y-1.5 ${
                          active
                            ? 'bg-[#191919] border-[#C8FF00]'
                            : 'bg-[#090909] border-[#262626] hover:border-[#888888]'
                        }`}
                      >
                        <div
                          className="h-3 w-full rounded"
                          style={{
                            background: `linear-gradient(90deg, ${preset.color}, ${preset.secondaryColor})`,
                          }}
                        />
                        <p className="text-[11px] font-medium text-white truncate">
                          {translateSeamLabel(preset.id, preset.label, t)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {seamDivider.enabled && (
                <div className="space-y-3 pt-2 border-t border-[#262626]">
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#888888]">{t('blur')}</span>
                      <span className="font-mono-tabular text-white">
                        {seamDivider.blurAmount}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={seamDivider.blurAmount}
                      onChange={(e) =>
                        onUpdateSeamDivider({
                          blurAmount: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#C8FF00]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#888888]">{t('height')}</span>
                      <span className="font-mono-tabular text-white">
                        {seamDivider.thickness}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={36}
                      value={seamDivider.thickness}
                      onChange={(e) =>
                        onUpdateSeamDivider({
                          thickness: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#C8FF00]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#888888]">{t('position')}</span>
                      <span className="font-mono-tabular text-white">
                        {seamDivider.positionY}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={85}
                      value={seamDivider.positionY}
                      onChange={(e) =>
                        onUpdateSeamDivider({
                          positionY: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#C8FF00]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#888888]">{t('colorFade')}</span>
                      <span className="font-mono-tabular text-white">
                        {Math.round(seamDivider.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(seamDivider.opacity * 100)}
                      onChange={(e) =>
                        onUpdateSeamDivider({
                          opacity: Number(e.target.value) / 100,
                        })
                      }
                      className="w-full accent-[#C8FF00]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#888888]">{t('colors')}</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={seamDivider.color}
                        onChange={(e) =>
                          onUpdateSeamDivider({ color: e.target.value })
                        }
                        title="Start color"
                        className="w-7 h-6 rounded border border-[#262626] bg-transparent cursor-pointer"
                      />
                      <input
                        type="color"
                        value={seamDivider.secondaryColor}
                        onChange={(e) =>
                          onUpdateSeamDivider({
                            secondaryColor: e.target.value,
                          })
                        }
                        title="End color"
                        className="w-7 h-6 rounded border border-[#262626] bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'cutout' && (
            <div className="space-y-3">
              {!cutoutTargetClip || !onUpdateClip ? (
                <div className="bg-[#090909] border border-[#262626] rounded-lg p-3 text-center space-y-2">
                  <Scissors className="w-4 h-4 text-[#C8FF00] mx-auto" />
                  <p className="text-[11px] text-[#888888] leading-snug">
                    {t('cutoutEmptyDesc')}
                  </p>
                  <button
                    type="button"
                    onClick={() => onChangeTab('videos')}
                    className="px-2.5 py-1 rounded bg-[#C8FF00] text-[#090909] text-[10px] font-bold cursor-pointer"
                  >
                    {t('openVideos')}
                  </button>
                </div>
              ) : (
                <>
                  {/* Target Clip Picker */}
                  {(overlayClips.length > 0 || baseClips.length > 0) && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-medium text-[#888888] block">
                        {t('targetLayer')}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {[...overlayClips, ...baseClips].map((clip) => {
                          const isCurrent = cutoutTargetClip.id === clip.id;
                          return (
                            <button
                              key={clip.id}
                              type="button"
                              onClick={() => onSelectClip?.(clip.id)}
                              className={`px-2 py-1 rounded text-[10px] font-medium truncate max-w-[112px] border transition-colors cursor-pointer ${
                                isCurrent
                                  ? 'bg-[#191919] border-[#C8FF00] text-[#C8FF00]'
                                  : 'bg-[#090909] border-[#262626] text-[#888888] hover:text-white'
                              }`}
                              title={clip.label}
                            >
                              {clip.track === 'overlay' ? 'V2 · ' : 'V1 · '}
                              {clip.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Cutout Mode */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-white">
                        {t('cutoutMode')}
                      </span>
                      {(cutoutTargetClip.bgRemovalMode ?? 'none') !== 'none' && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClip(cutoutTargetClip.id, {
                              bgRemovalMode: 'none',
                            })
                          }
                          className="text-[9px] text-[#888888] hover:text-white cursor-pointer"
                        >
                          {t('reset')}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'none', label: t('modeOff') },
                          { id: 'ai', label: t('modeAi') },
                          { id: 'chroma', label: t('modeChroma') },
                        ] as Array<{ id: BackgroundRemovalMode; label: string }>
                      ).map((mode) => {
                        const active =
                          (cutoutTargetClip.bgRemovalMode ?? 'none') === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => {
                              if (mode.id === 'ai') {
                                preloadAiSegmenter().catch(() => {});
                              }
                              const replaceMode =
                                cutoutTargetClip.bgReplaceMode ?? 'transparent';
                                onUpdateClip(cutoutTargetClip.id, {
                                  bgRemovalMode: mode.id,
                                  bgReplaceMode: replaceMode,
                                  bgThreshold: cutoutTargetClip.bgThreshold ?? 0.5,
                                  bgEdgeSoftness:
                                    cutoutTargetClip.bgEdgeSoftness ?? 0.25,
                                  bgEdgeRefine:
                                    cutoutTargetClip.bgEdgeRefine ?? 0.55,
                                  chromaColor:
                                    cutoutTargetClip.chromaColor ?? '#00FF00',
                                  chromaTolerance:
                                    cutoutTargetClip.chromaTolerance ?? 0.28,
                                  ...(mode.id !== 'none' &&
                                  replaceMode === 'transparent'
                                    ? { borderWidth: 0, borderRadius: 0 }
                                    : {}),
                                });
                              }}
                              className={`py-1.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#C8FF00] text-[#090909] font-bold'
                                  : 'bg-[#090909] border border-[#262626] text-[#888888] hover:text-white'
                              }`}
                            >
                              {mode.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {cutoutTargetClip.bgRemovalMode === 'ai' &&
                      aiStatus === 'loading' && (
                        <p className="text-[10px] text-[#C8FF00]">
                          {t('loadingAiModel')}
                        </p>
                      )}

                    {cutoutTargetClip.bgRemovalMode === 'ai' &&
                      aiStatus === 'ready' && (
                        <div className="flex items-center justify-between text-[9px] text-[#888888]">
                          <span>{t('proMattingActive')}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#191919] border border-[#262626] text-[#C8FF00] font-mono-tabular">
                            {getAiModelTier() === 'multiclass'
                              ? t('hdHairBody')
                              : t('precision')}
                          </span>
                        </div>
                      )}

                  {cutoutTargetClip.bgRemovalMode === 'ai' &&
                    aiStatus === 'error' && (
                      <div className="bg-[#090909] border border-red-500/40 rounded-md p-2 space-y-1.5">
                        <p className="text-[10px] text-red-300 leading-snug">
                          {aiError || 'AI model unavailable. Try Color Key.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => retryAiSegmenter().catch(() => {})}
                          className="text-[10px] font-semibold text-[#C8FF00] hover:underline cursor-pointer"
                        >
                          {t('retryAiModel')}
                        </button>
                      </div>
                    )}

                  {(cutoutTargetClip.bgRemovalMode ?? 'none') !== 'none' && (
                    <div className="space-y-3 pt-2 border-t border-[#262626]">
                      {/* Replace Background */}
                      <div className="space-y-1.5">
                        <span className="text-[10px] text-[#888888] block">
                          {t('replaceBackground')}
                        </span>
                        <div className="grid grid-cols-5 gap-1">
                          {(
                            [
                              { id: 'transparent', label: t('bgNone') },
                              { id: 'blur', label: t('bgBlur') },
                              { id: 'solid', label: t('bgColor') },
                              { id: 'gradient', label: t('bgGrad') },
                              { id: 'image', label: t('bgPhoto') },
                            ] as Array<{
                              id: ClipBackgroundMode;
                              label: string;
                            }>
                          ).map((bg) => {
                            const active =
                              (cutoutTargetClip.bgReplaceMode ??
                                'transparent') === bg.id;
                            return (
                              <button
                                key={bg.id}
                                type="button"
                                onClick={() =>
                                  onUpdateClip(cutoutTargetClip.id, {
                                    bgReplaceMode: bg.id,
                                    bgColor:
                                      cutoutTargetClip.bgColor ?? '#0F172A',
                                    bgSecondaryColor:
                                      cutoutTargetClip.bgSecondaryColor ??
                                      '#4C1D95',
                                    ...(bg.id === 'transparent'
                                      ? { borderWidth: 0, borderRadius: 0 }
                                      : {}),
                                  })
                                }
                                className={`py-1 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#C8FF00] text-[#090909] font-bold'
                                    : 'bg-[#090909] border border-[#262626] text-[#888888] hover:text-white'
                                }`}
                              >
                                {bg.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {cutoutTargetClip.bgReplaceMode === 'solid' && (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {CUTOUT_SOLID_SWATCHES.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() =>
                                  onUpdateClip(cutoutTargetClip.id, {
                                    bgColor: hex,
                                  })
                                }
                                className={`w-5 h-5 rounded border cursor-pointer ${
                                  (
                                    cutoutTargetClip.bgColor ?? '#09090B'
                                  ).toLowerCase() === hex.toLowerCase()
                                    ? 'border-[#C8FF00] scale-110'
                                    : 'border-[#3F3F46]'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                          <input
                            type="color"
                            value={cutoutTargetClip.bgColor ?? '#09090B'}
                            onChange={(e) =>
                              onUpdateClip(cutoutTargetClip.id, {
                                bgColor: e.target.value,
                              })
                            }
                            className="w-7 h-6 rounded border border-[#262626] bg-transparent cursor-pointer"
                          />
                        </div>
                      )}

                      {cutoutTargetClip.bgReplaceMode === 'gradient' && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-4 gap-1">
                            {CUTOUT_GRADIENT_SWATCHES.map((g) => (
                              <button
                                key={g.label}
                                type="button"
                                onClick={() =>
                                  onUpdateClip(cutoutTargetClip.id, {
                                    bgColor: g.c1,
                                    bgSecondaryColor: g.c2,
                                  })
                                }
                                title={g.label}
                                className="h-5 rounded border border-[#262626] hover:border-[#C8FF00] cursor-pointer"
                                style={{
                                  background: `linear-gradient(135deg, ${g.c1}, ${g.c2})`,
                                }}
                              />
                            ))}
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-[#888888]">
                              {t('colors')}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={cutoutTargetClip.bgColor ?? '#0F172A'}
                                onChange={(e) =>
                                  onUpdateClip(cutoutTargetClip.id, {
                                    bgColor: e.target.value,
                                  })
                                }
                                className="w-7 h-6 rounded border border-[#262626] bg-transparent cursor-pointer"
                              />
                              <input
                                type="color"
                                value={
                                  cutoutTargetClip.bgSecondaryColor ?? '#4C1D95'
                                }
                                onChange={(e) =>
                                  onUpdateClip(cutoutTargetClip.id, {
                                    bgSecondaryColor: e.target.value,
                                  })
                                }
                                className="w-7 h-6 rounded border border-[#262626] bg-transparent cursor-pointer"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {cutoutTargetClip.bgReplaceMode === 'image' && (
                        <div className="space-y-1.5">
                          <input
                            ref={bgImageInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file || !isValidImageUpload(file)) return;
                              const url = URL.createObjectURL(file);
                              onUpdateClip(cutoutTargetClip.id, {
                                bgImageUrl: url,
                              });
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => bgImageInputRef.current?.click()}
                            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md bg-[#090909] border border-dashed border-[#262626] hover:border-[#C8FF00] text-[11px] font-medium text-white transition-colors cursor-pointer"
                          >
                            <ImagePlus className="w-3.5 h-3.5 text-[#C8FF00]" />
                            <span>
                              {cutoutTargetClip.bgImageUrl
                                ? t('changeBgPhoto')
                                : t('uploadBgPhoto')}
                            </span>
                          </button>
                        </div>
                      )}

                      {/* Place Cutout */}
                      <div className="space-y-1.5">
                        <span className="text-[10px] text-[#888888] block">
                          {t('placeCutout')}
                        </span>
                        <div className="grid grid-cols-5 gap-1">
                          {[
                            {
                              id: 'left',
                              label: t('posLeft'),
                              patch: {
                                x: 25,
                                y: 58,
                                widthPct: 50,
                                heightPct: 72,
                                scale: 1,
                              },
                            },
                            {
                              id: 'right',
                              label: t('posRight'),
                              patch: {
                                x: 75,
                                y: 58,
                                widthPct: 50,
                                heightPct: 72,
                                scale: 1,
                              },
                            },
                            {
                              id: 'top',
                              label: t('posTop'),
                              patch: {
                                x: 50,
                                y: 25,
                                widthPct: 68,
                                heightPct: 48,
                                scale: 1,
                              },
                            },
                            {
                              id: 'corner',
                              label: t('posCorner'),
                              patch: {
                                x: 74,
                                y: 74,
                                widthPct: 48,
                                heightPct: 48,
                                scale: 1,
                              },
                            },
                            {
                              id: 'full',
                              label: t('posFull'),
                              patch: {
                                x: 50,
                                y: 50,
                                widthPct: 100,
                                heightPct: 100,
                                scale: 1,
                              },
                            },
                          ].map((pos) => (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() =>
                                onUpdateClip(cutoutTargetClip.id, {
                                  ...pos.patch,
                                  ...(cutoutTargetClip.bgReplaceMode ===
                                  'transparent'
                                    ? { borderWidth: 0, borderRadius: 0 }
                                    : {}),
                                })
                              }
                              className="py-1 rounded bg-[#090909] border border-[#262626] hover:border-[#C8FF00] text-[10px] font-medium text-white transition-colors cursor-pointer"
                            >
                              {pos.label}
                            </button>
                          ))}
                        </div>

                        {cutoutTargetClip.track === 'overlay' &&
                          (cutoutTargetClip.bgReplaceMode ?? 'transparent') ===
                            'transparent' &&
                          isBaseSplit &&
                          onExpandBaseFullFrame && (
                            <button
                              type="button"
                              onClick={onExpandBaseFullFrame}
                              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md bg-[#191919] hover:bg-[#262626] border border-[#262626] text-[10px] font-medium text-[#C8FF00] transition-colors cursor-pointer"
                            >
                              <Maximize2 className="w-3 h-3" />
                              <span>{t('fillMainBehind')}</span>
                            </button>
                          )}
                      </div>

                      {cutoutTargetClip.bgRemovalMode === 'chroma' ? (
                        <div className="space-y-2.5 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] text-[#888888]">
                              {t('keyColor')}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {CUTOUT_CHROMA_SWATCHES.map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  onClick={() =>
                                    onUpdateClip(cutoutTargetClip.id, {
                                      chromaColor: hex,
                                    })
                                  }
                                  className={`w-4 h-4 rounded-full border cursor-pointer ${
                                    (
                                      cutoutTargetClip.chromaColor ?? '#00FF00'
                                    ).toLowerCase() === hex.toLowerCase()
                                      ? 'border-white scale-110'
                                      : 'border-[#3F3F46]'
                                  }`}
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                              <input
                                type="color"
                                value={cutoutTargetClip.chromaColor ?? '#00FF00'}
                                onChange={(e) =>
                                  onUpdateClip(cutoutTargetClip.id, {
                                    chromaColor: e.target.value,
                                  })
                                }
                                className="w-6 h-5 rounded border border-[#262626] bg-transparent cursor-pointer"
                              />
                            </div>
                          </div>

                          <div>
                            <div className="flex justify-between text-[10px] mb-1">
                              <span className="text-[#888888]">
                                {t('keyTolerance')}
                              </span>
                              <span className="font-mono-tabular text-white">
                                {Math.round(
                                  (cutoutTargetClip.chromaTolerance ?? 0.28) *
                                    100
                                )}
                                %
                              </span>
                            </div>
                            <input
                              type="range"
                              min={5}
                              max={60}
                              value={Math.round(
                                (cutoutTargetClip.chromaTolerance ?? 0.28) * 100
                              )}
                              onChange={(e) =>
                                onUpdateClip(cutoutTargetClip.id, {
                                  chromaTolerance: Number(e.target.value) / 100,
                                })
                              }
                              className="w-full"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div>
                            <div className="flex justify-between text-[10px] mb-1">
                              <span className="text-[#888888]">
                                {t('cutoutTightness')}
                              </span>
                              <span className="font-mono-tabular text-white">
                                {Math.round(
                                  (cutoutTargetClip.bgThreshold ?? 0.5) * 100
                                )}
                                %
                              </span>
                            </div>
                            <input
                              type="range"
                              min={15}
                              max={85}
                              value={Math.round(
                                (cutoutTargetClip.bgThreshold ?? 0.5) * 100
                              )}
                              onChange={(e) =>
                                onUpdateClip(cutoutTargetClip.id, {
                                  bgThreshold: Number(e.target.value) / 100,
                                })
                              }
                              className="w-full accent-[#C8FF00]"
                            />
                          </div>

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-[10px] text-[#888888]">
                              {t('invertSubject')}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateClip(cutoutTargetClip.id, {
                                  bgInvertMask: !(
                                    cutoutTargetClip.bgInvertMask ?? false
                                  ),
                                })
                              }
                              className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                                cutoutTargetClip.bgInvertMask
                                  ? 'bg-[#C8FF00] border-[#C8FF00] text-[#090909] font-bold'
                                  : 'bg-[#090909] border-[#262626] text-[#888888] hover:text-white'
                              }`}
                            >
                              {cutoutTargetClip.bgInvertMask ? t('on') : t('off')}
                            </button>
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="flex justify-between text-[10px] mb-1">
                          <span className="text-[#888888]">
                            {cutoutTargetClip.bgRemovalMode === 'chroma'
                              ? t('spillEdgeClean')
                              : t('edgeCleanAntiHalo')}
                          </span>
                          <span className="font-mono-tabular text-white">
                            {Math.round(
                              (cutoutTargetClip.bgEdgeRefine ?? 0.55) * 100
                            )}
                            %
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(
                            (cutoutTargetClip.bgEdgeRefine ?? 0.55) * 100
                          )}
                          onChange={(e) =>
                            onUpdateClip(cutoutTargetClip.id, {
                              bgEdgeRefine: Number(e.target.value) / 100,
                            })
                          }
                          className="w-full accent-[#C8FF00]"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[10px] mb-1">
                          <span className="text-[#888888]">{t('edgeSoftness')}</span>
                          <span className="font-mono-tabular text-white">
                            {Math.round(
                              (cutoutTargetClip.bgEdgeSoftness ?? 0.25) * 100
                            )}
                            %
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round(
                            (cutoutTargetClip.bgEdgeSoftness ?? 0.25) * 100
                          )}
                          onChange={(e) =>
                            onUpdateClip(cutoutTargetClip.id, {
                              bgEdgeSoftness: Number(e.target.value) / 100,
                            })
                          }
                          className="w-full accent-[#C8FF00]"
                        />
                      </div>

                      {/* Subject Outline / Sticker Rim */}
                      <div className="space-y-1.5 pt-1 border-t border-[#262626]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-[#888888]">
                            {t('subjectOutline')}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateClip(cutoutTargetClip.id, {
                                  bgOutlineWidth: 0,
                                })
                              }
                              className={`px-1.5 py-0.5 rounded text-[9px] font-medium border cursor-pointer ${
                                (cutoutTargetClip.bgOutlineWidth ?? 0) === 0
                                  ? 'bg-[#C8FF00] border-[#C8FF00] text-[#090909] font-bold'
                                  : 'bg-[#090909] border-[#262626] text-[#888888] hover:text-white'
                              }`}
                            >
                              {t('modeOff')}
                            </button>
                            {CUTOUT_OUTLINE_SWATCHES.map((hex) => {
                              const isActive =
                                (cutoutTargetClip.bgOutlineWidth ?? 0) > 0 &&
                                (
                                  cutoutTargetClip.bgOutlineColor ?? '#FFFFFF'
                                ).toLowerCase() === hex.toLowerCase();
                              return (
                                <button
                                  key={hex}
                                  type="button"
                                  onClick={() =>
                                    onUpdateClip(cutoutTargetClip.id, {
                                      bgOutlineColor: hex,
                                      bgOutlineWidth:
                                        (cutoutTargetClip.bgOutlineWidth ??
                                          0) > 0
                                          ? cutoutTargetClip.bgOutlineWidth
                                          : 6,
                                    })
                                  }
                                  className={`w-4 h-4 rounded-full border cursor-pointer ${
                                    isActive
                                      ? 'border-white scale-110'
                                      : 'border-[#3F3F46]'
                                  }`}
                                  style={{ backgroundColor: hex }}
                                />
                              );
                            })}
                            <input
                              type="color"
                              value={
                                cutoutTargetClip.bgOutlineColor ?? '#FFFFFF'
                              }
                              onChange={(e) =>
                                onUpdateClip(cutoutTargetClip.id, {
                                  bgOutlineColor: e.target.value,
                                  bgOutlineWidth:
                                    (cutoutTargetClip.bgOutlineWidth ?? 0) > 0
                                      ? cutoutTargetClip.bgOutlineWidth
                                      : 6,
                                })
                              }
                              className="w-5 h-5 rounded border border-[#262626] bg-transparent cursor-pointer"
                            />
                          </div>
                        </div>

                        {(cutoutTargetClip.bgOutlineWidth ?? 0) > 0 && (
                          <div>
                            <div className="flex justify-between text-[10px] mb-1">
                              <span className="text-[#888888]">
                                {t('outlineSize')}
                              </span>
                              <span className="font-mono-tabular text-white">
                                {cutoutTargetClip.bgOutlineWidth ?? 6}px
                              </span>
                            </div>
                            <input
                              type="range"
                              min={2}
                              max={22}
                              value={cutoutTargetClip.bgOutlineWidth ?? 6}
                              onChange={(e) =>
                                onUpdateClip(cutoutTargetClip.id, {
                                  bgOutlineWidth: Number(e.target.value),
                                })
                              }
                              className="w-full accent-[#C8FF00]"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'text' && (
            <div className="space-y-4">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  placeholder={t('writeCaption')}
                  className="flex-1 min-w-0 bg-[#090909] border border-[#262626] focus:border-[#C8FF00] rounded-lg px-2.5 py-2 text-xs text-white placeholder-[#888888] outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    onAddTextOverlay(
                      'highlight-box',
                      quickText.trim() || undefined
                    );
                    setQuickText('');
                  }}
                  className="px-3 py-2 rounded-lg bg-[#C8FF00] hover:bg-[#b5e600] text-xs font-bold text-[#090909] shrink-0 cursor-pointer transition-colors"
                >
                  {t('add')}
                </button>
              </div>

              {/* Auto-Captions & Subtitles */}
              <div className="bg-[#090909] border border-[#262626] rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                    <Captions className="w-3.5 h-3.5 text-[#C8FF00]" />
                    {t('autoCaptions')}
                  </span>
                  <input
                    ref={subtitleInputRef}
                    type="file"
                    accept=".srt,.vtt,text/plain"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file || !onAddTimedCaptions) return;
                      if (file.size <= 0 || file.size > MAX_SUBTITLE_FILE_BYTES) {
                        setCaptionStatus('Subtitle file must be under 2 MB.');
                        return;
                      }
                      const txt = await file.text();
                      const cues = parseSubtitleFile(txt);
                      if (cues.length > 0) {
                        onAddTimedCaptions(cues, 'caption-karaoke');
                        setCaptionStatus(`Added ${cues.length} subtitle cues.`);
                      } else {
                        setCaptionStatus('No valid .srt/.vtt cues found.');
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => subtitleInputRef.current?.click()}
                    className="px-2 py-0.5 rounded bg-[#191919] hover:bg-[#262626] border border-[#262626] hover:border-[#C8FF00] text-[10px] font-medium text-[#C8FF00] cursor-pointer transition-colors"
                  >
                    {t('importSrt')}
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={captionScript}
                  onChange={(e) => setCaptionScript(e.target.value)}
                  placeholder={t('captionPlaceholder')}
                  className="w-full bg-[#141414] border border-[#262626] focus:border-[#C8FF00] rounded-md p-2 text-[11px] text-white placeholder-[#666666] outline-none resize-none"
                />

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={handleToggleLiveSpeechCaptions}
                    className={`py-1.5 px-2 rounded-md border text-[10px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      isListeningCaptions
                        ? 'bg-red-500/20 border-red-500 text-red-400'
                        : 'bg-[#191919] border-[#262626] text-white hover:border-[#C8FF00]'
                    }`}
                  >
                    <Mic className="w-3 h-3" />
                    <span>{isListeningCaptions ? t('stopMic') : t('dictate')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncingCaptions || !onGenerateSyncedCaptions}
                    onClick={async () => {
                      if (!onGenerateSyncedCaptions) return;
                      setIsSyncingCaptions(true);
                      setCaptionStatus('Scanning speech pauses...');
                      try {
                        const count = await onGenerateSyncedCaptions(
                          captionScript,
                          'caption-karaoke'
                        );
                        setCaptionStatus(
                          count > 0
                            ? `Synced ${count} captions to audio!`
                            : 'Add a clip first.'
                        );
                        if (count > 0) setCaptionScript('');
                      } finally {
                        setIsSyncingCaptions(false);
                      }
                    }}
                    className="py-1.5 px-2 rounded-md bg-[#C8FF00] hover:bg-[#b5e600] disabled:opacity-50 text-[10px] font-bold text-[#090909] flex items-center justify-center gap-1 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{isSyncingCaptions ? t('syncing') : t('autoSync')}</span>
                  </button>
                </div>

                {captionStatus && (
                  <p className="text-[10px] text-[#888888] leading-snug">
                    {captionStatus}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                {TEXT_STYLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onAddTextOverlay(
                        preset.id,
                        quickText.trim() || preset.sample
                      )
                    }
                    className="w-full bg-[#090909] border border-[#262626] hover:border-[#C8FF00] rounded-lg p-3 text-start transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <span
                      className="inline-block px-2 py-0.5 rounded text-xs font-bold tracking-tight truncate"
                      style={{
                        fontFamily: preset.fontFamily,
                        color: preset.color,
                        backgroundColor: preset.hasBg
                          ? preset.bgColor
                          : 'transparent',
                      }}
                    >
                      {preset.sample}
                    </span>
                    <Plus className="w-3.5 h-3.5 text-[#888888] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'sfx' && (
            <div className="space-y-4">
              <input
                ref={sfxInputRef}
                type="file"
                accept="audio/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadSfxFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => sfxInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-lg bg-[#090909] border border-dashed border-[#262626] hover:border-[#C8FF00] text-[11px] font-medium text-white transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#C8FF00]" />
                  <span>{t('uploadAudio')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleVoiceRecording}
                  className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                    isRecordingVoice
                      ? 'bg-red-500/15 border-red-500 text-red-400'
                      : 'bg-[#090909] border-[#262626] hover:border-[#C8FF00] text-white'
                  }`}
                >
                  {isRecordingVoice ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current animate-pulse" />
                      <span className="font-mono-tabular">
                        {t('stopLabel')} ({voiceSeconds}s)
                      </span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5 text-[#C8FF00]" />
                      <span>{t('recordVoice')}</span>
                    </>
                  )}
                </button>
              </div>

              {voiceError && (
                <p className="text-[10px] text-red-400 leading-snug">
                  {voiceError}
                </p>
              )}

              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1">
                  {[
                    'All',
                    'Voiceover',
                    'News',
                    'Transition',
                    'Impact',
                    'Caption',
                    'Reaction',
                    'Glitch',
                    'Uploaded',
                  ].map((cat) => {
                    const count =
                      cat === 'All'
                        ? sfxAssets.length
                        : sfxAssets.filter((s) => s.category === cat).length;
                    if (
                      (cat === 'Uploaded' || cat === 'Voiceover') &&
                      count === 0
                    )
                      return null;
                    const active = sfxCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSfxCategory(cat)}
                        className={`px-2 py-1 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#C8FF00] text-[#090909] font-bold'
                            : 'bg-[#090909] border border-[#262626] text-[#888888] hover:text-white'
                        }`}
                      >
                        {translateCategoryLabel(cat, t)}
                      </button>
                    );
                  })}
                </div>

                {sfxAssets
                  .filter(
                    (s) => sfxCategory === 'All' || s.category === sfxCategory
                  )
                  .map((sfx) => (
                  <div
                    key={sfx.id}
                    className="bg-[#090909] border border-[#262626] rounded-lg px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => playSfxNow(sfx, 0.85)}
                      className="min-w-0 flex-1 text-start flex items-center gap-2.5 cursor-pointer group"
                      title={sfx.name}
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[#C8FF00] shrink-0 group-hover:scale-110 transition-transform" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">
                          {sfx.name}
                        </p>
                        <p className="text-[10px] text-[#888888] font-mono-tabular">
                          {sfx.duration.toFixed(2)}s · {translateCategoryLabel(sfx.category, t)}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playSfxNow(sfx, 0.75);
                        onAddSoundEffect(sfx);
                      }}
                      className="px-2.5 py-1 rounded bg-[#262626] hover:bg-[#C8FF00] hover:text-[#090909] text-[11px] font-semibold text-white shrink-0 transition-colors cursor-pointer"
                    >
                      {t('addPlus')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'music' && (
            <div className="space-y-4">
              <input
                ref={musicInputRef}
                type="file"
                accept="audio/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadMusicFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => musicInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#090909] border border-dashed border-[#262626] hover:border-[#C8FF00] text-xs font-medium text-white transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#C8FF00]" />
                <span>{t('uploadBgMusic')}</span>
              </button>

              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1">
                  {[
                    'All',
                    'News',
                    'Scary / Fear',
                    'Happy / Joy',
                    'Hype / Viral',
                    'Sad / Drama',
                    'Comedy',
                    'Uploaded',
                  ].map((mood) => {
                    const count =
                      mood === 'All'
                        ? musicAssets.length
                        : musicAssets.filter((m) => m.mood === mood).length;
                    if (mood === 'Uploaded' && count === 0) return null;
                    const active = musicMood === mood;
                    return (
                      <button
                        key={mood}
                        type="button"
                        onClick={() => setMusicMood(mood)}
                        className={`px-2 py-1 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#C8FF00] text-[#090909] font-bold'
                            : 'bg-[#090909] border border-[#262626] text-[#888888] hover:text-white'
                        }`}
                      >
                        {translateCategoryLabel(mood, t)}
                      </button>
                    );
                  })}
                </div>

                {musicAssets
                  .filter((m) => musicMood === 'All' || m.mood === musicMood)
                  .map((track) => {
                    const isPreviewing = previewMusicId === track.id;
                    return (
                      <div
                        key={track.id}
                        className={`rounded-lg px-3 py-2.5 flex items-center justify-between gap-2 border transition-colors ${
                          isPreviewing
                            ? 'bg-[#191919] border-[#C8FF00]'
                            : 'bg-[#090909] border-[#262626]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            if (isPreviewing) {
                              stopPreviewAudio();
                              setPreviewMusicId(null);
                              return;
                            }
                            setPreviewMusicId(track.id);
                            await togglePreviewMusic(track, 0.55);
                            setPreviewMusicId(getPreviewingMusicId());
                          }}
                          className="min-w-0 flex-1 text-start flex items-center gap-2.5 cursor-pointer group"
                          title={track.name}
                        >
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              isPreviewing
                                ? 'bg-[#C8FF00] text-[#090909]'
                                : 'bg-[#262626] text-[#C8FF00] group-hover:bg-[#C8FF00]/20'
                            }`}
                          >
                            {isPreviewing ? (
                              <Square className="w-2.5 h-2.5 fill-current" />
                            ) : (
                              <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-white truncate">
                              {track.name}
                            </p>
                            <p className="text-[10px] text-[#888888]">
                              {translateCategoryLabel(track.mood, t)}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            stopPreviewAudio();
                            setPreviewMusicId(null);
                            onAddMusicClip(track);
                          }}
                          className="px-2.5 py-1 rounded bg-[#262626] hover:bg-[#C8FF00] hover:text-[#090909] text-[11px] font-semibold text-white shrink-0 transition-colors cursor-pointer"
                        >
                          {t('addPlus')}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>
      )}


    </aside>
  );
};
