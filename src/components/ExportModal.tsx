import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, Film, X } from 'lucide-react';
import {
  AspectRatio,
  ExportRecord,
  MediaAsset,
  MusicAsset,
  MusicClip,
  SeamDividerConfig,
  SoundEffectAsset,
  SoundEffectClip,
  TextOverlay,
  VideoClip,
} from '../types/editor';
import { getCanvasDimensions } from '../data/presets';
import { exportWithWebCodecs } from '../engine/webCodecsExporter';
import { useI18n } from '../i18n/I18nContext';

interface ExportModalProps {
  projectId: string;
  projectTitle: string;
  aspectRatio: AspectRatio;
  duration: number;
  baseClips: VideoClip[];
  overlayClips: VideoClip[];
  textOverlays: TextOverlay[];
  soundEffects: SoundEffectClip[];
  musicClips: MusicClip[];
  assetsById: Map<string, MediaAsset>;
  sfxById: Map<string, SoundEffectAsset>;
  musicById: Map<string, MusicAsset>;
  seamDivider?: SeamDividerConfig;
  onClose: () => void;
  onExportComplete: (record: ExportRecord) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  projectId,
  projectTitle,
  aspectRatio,
  duration,
  baseClips,
  overlayClips,
  textOverlays,
  soundEffects,
  musicClips,
  assetsById,
  sfxById,
  musicById,
  seamDivider,
  onClose,
  onExportComplete,
}) => {
  const { t, isRtl } = useI18n();
  const [resolution, setResolution] = useState<'720p' | '1080p'>('720p');
  const [fps, setFps] = useState<30 | 60>(30);
  const [status, setStatus] = useState<'idle' | 'rendering' | 'done' | 'error'>(
    'idle'
  );
  const [progress, setProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [outputMime, setOutputMime] = useState('video/mp4');
  const [sizeLabel, setSizeLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const abortControllerRef = useRef<AbortController | null>(null);

  const dims = getCanvasDimensions(aspectRatio, resolution);

  const handleCancelExport = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStatus('idle');
    setProgress(0);
    setErrorMsg('');
  };

  const handleStartExport = async () => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setStatus('rendering');
    setProgress(0);
    setErrorMsg('');

    try {
      const result = await exportWithWebCodecs({
        aspectRatio,
        duration,
        resolution,
        fps,
        baseClips,
        overlayClips,
        textOverlays,
        soundEffects,
        musicClips,
        assetsById,
        sfxById,
        musicById,
        seamDivider,
        signal: controller.signal,
        onProgress: setProgress,
      });

      if (controller.signal.aborted) return;

      setDownloadUrl(result.blobUrl);
      setOutputMime(result.mimeType);
      setSizeLabel(result.sizeLabel);
      setStatus('done');

      onExportComplete({
        id: `exp-${Date.now()}`,
        projectId,
        projectTitle,
        format: result.mimeType.includes('mp4') ? 'MP4 H.264' : 'WebM VP9',
        resolution: `${dims.width} × ${dims.height}`,
        duration,
        fileSizeLabel: result.sizeLabel,
        createdAt: 'Just now',
        downloadUrl: result.blobUrl,
      });
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        setStatus('idle');
        setProgress(0);
        return;
      }
      setStatus('error');
      setErrorMsg(
        err instanceof Error ? err.message : 'Browser video encoding failed.'
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className="w-full max-w-md bg-[#191919] border border-[#262626] rounded-xl overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-[#262626] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#C8FF00]" />
            <h3 className="font-display text-base font-semibold text-white">
              {t('exportVideo')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              if (status === 'rendering') {
                handleCancelExport();
              }
              onClose();
            }}
            title={status === 'rendering' ? t('cancelExport') : t('closePanel')}
            className="p-1 rounded text-[#888888] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="bg-[#090909] border border-[#262626] rounded-lg px-4 py-3 flex items-center justify-between text-xs">
            <span className="text-[#888888]">{t('outputSequence')}</span>
            <span className="font-mono-tabular text-white" dir="ltr">
              {dims.width} × {dims.height} · {duration.toFixed(1)}s
            </span>
          </div>

          {status === 'idle' && (
            <>
              <div className="space-y-2">
                <label className="text-xs font-medium text-[#888888] block">
                  {t('resolution')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['720p', '1080p'] as const).map((res) => (
                    <button
                      key={res}
                      type="button"
                      onClick={() => setResolution(res)}
                      className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        resolution === res
                          ? 'bg-[#222222] border-[#C8FF00] text-white font-semibold'
                          : 'bg-[#090909] border-[#262626] text-[#888888] hover:text-white'
                      }`}
                    >
                      {res === '720p' ? t('res720') : t('res1080')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-medium text-[#888888] block">
                  {t('frameRate')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([30, 60] as const).map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setFps(rate)}
                      className={`py-2 px-3 rounded-lg border text-xs font-mono-tabular transition-colors cursor-pointer ${
                        fps === rate
                          ? 'bg-[#222222] border-[#C8FF00] text-white font-semibold'
                          : 'bg-[#090909] border-[#262626] text-[#888888] hover:text-white'
                      }`}
                    >
                      {rate} FPS
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleStartExport}
                className="w-full py-2.5 px-4 rounded-lg bg-[#C8FF00] hover:bg-[#b5e600] text-[#090909] text-sm font-bold transition-colors cursor-pointer"
              >
                {t('renderExportVideo')}
              </button>
            </>
          )}

          {status === 'rendering' && (
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white">
                  {t('compositingMsg')}
                </span>
                <span className="font-mono-tabular text-[#C8FF00] font-bold">
                  {progress}%
                </span>
              </div>
              <div className="h-2 w-full bg-[#090909] rounded-full overflow-hidden border border-[#262626]">
                <div
                  className="h-full bg-[#C8FF00] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <button
                type="button"
                onClick={handleCancelExport}
                className="w-full py-2 px-4 rounded-lg bg-[#090909] hover:bg-[#262626] border border-[#262626] hover:border-red-400/60 text-xs font-medium text-[#888888] hover:text-red-400 transition-colors cursor-pointer"
              >
                {t('cancelExport')}
              </button>
            </div>
          )}

          {status === 'done' && downloadUrl && (
            <div className="space-y-4">
              <div className="flex items-center gap-2.5 text-sm text-[#C8FF00] font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {t('renderComplete')} ({sizeLabel})
                </span>
              </div>

              <video
                key={downloadUrl}
                src={downloadUrl}
                controls
                playsInline
                preload="auto"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.currentTime === 0) {
                    v.currentTime = 0.001;
                  }
                }}
                className="w-full max-h-56 rounded-lg bg-black border border-[#262626]"
              />

              <div className="flex gap-2">
                <a
                  href={downloadUrl}
                  download={`${projectTitle
                    .toLowerCase()
                    .replace(/\s+/g, '-')}.${outputMime.includes('mp4') ? 'mp4' : 'webm'}`}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#C8FF00] hover:bg-[#b5e600] text-[#090909] text-sm font-bold transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{t('downloadMp4')}</span>
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg bg-[#262626] hover:bg-[#333333] text-xs font-medium text-white cursor-pointer"
                >
                  {t('done')}
                </button>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="space-y-3">
              <p className="text-xs text-[#EF4444]">{errorMsg}</p>
              <button
                type="button"
                onClick={() => setStatus('idle')}
                className="w-full py-2 px-4 rounded-lg bg-[#262626] text-white text-xs font-medium cursor-pointer"
              >
                {t('tryAgain')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
