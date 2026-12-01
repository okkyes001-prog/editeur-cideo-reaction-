import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

export type AiModelStatus = 'idle' | 'loading' | 'ready' | 'error';

const LOCAL_WASM_PATH = '/mediapipe/wasm';
const CDN_WASM_PATH =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';

const MULTICLASS_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float16/latest/selfie_multiclass_256x256.tflite';
const SELFIE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

let segmenter: ImageSegmenter | null = null;
let segmenterPromise: Promise<ImageSegmenter> | null = null;
let aiStatus: AiModelStatus = 'idle';
let aiError: string | null = null;
let activeModelTier: 'multiclass' | 'standard' | null = null;

let backgroundMaskIndex = -1;
let personMaskIndex = 1;
let invertSingleMask = false;

const statusListeners = new Set<() => void>();
const cutoutReadyListeners = new Set<() => void>();

export function subscribeAiModelStatus(cb: () => void): () => void {
  statusListeners.add(cb);
  return () => {
    statusListeners.delete(cb);
  };
}

export function subscribeCutoutReady(cb: () => void): () => void {
  cutoutReadyListeners.add(cb);
  return () => {
    cutoutReadyListeners.delete(cb);
  };
}

function notifyStatus() {
  statusListeners.forEach((cb) => cb());
}

function notifyCutoutReady() {
  cutoutReadyListeners.forEach((cb) => cb());
}

export function getAiModelStatus(): AiModelStatus {
  return aiStatus;
}

export function getAiModelError(): string | null {
  return aiError;
}

export function getAiModelTier(): 'multiclass' | 'standard' | null {
  return activeModelTier;
}

async function createSegmenterWithFallback(
  vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
): Promise<{ instance: ImageSegmenter; tier: 'multiclass' | 'standard' }> {
  const attempts: Array<{
    url: string;
    tier: 'multiclass' | 'standard';
    delegate: 'GPU' | 'CPU';
  }> = [
    { url: MULTICLASS_MODEL_URL, tier: 'multiclass', delegate: 'GPU' },
    { url: MULTICLASS_MODEL_URL, tier: 'multiclass', delegate: 'CPU' },
    { url: SELFIE_MODEL_URL, tier: 'standard', delegate: 'GPU' },
    { url: SELFIE_MODEL_URL, tier: 'standard', delegate: 'CPU' },
  ];

  let lastErr: unknown = null;
  for (const attempt of attempts) {
    try {
      const instance = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: attempt.url,
          delegate: attempt.delegate,
        },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
      return { instance, tier: attempt.tier };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Unable to initialize AI segmentation model');
}

async function initSegmenter(): Promise<ImageSegmenter> {
  aiStatus = 'loading';
  aiError = null;
  notifyStatus();

  try {
    let vision;
    try {
      vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_PATH);
    } catch {
      vision = await FilesetResolver.forVisionTasks(CDN_WASM_PATH);
    }

    const { instance, tier } = await createSegmenterWithFallback(vision);

    const labels = instance.getLabels?.() || [];
    const bgIdx = labels.findIndex((l) => /background/i.test(l));
    backgroundMaskIndex = bgIdx;

    if (labels.length >= 2) {
      const fgIdx = labels.findIndex((l) =>
        /person|selfie|foreground|body|face|hair/i.test(l)
      );
      personMaskIndex = fgIdx >= 0 ? fgIdx : bgIdx === 0 ? 1 : 0;
      invertSingleMask = false;
    } else if (labels.length === 1) {
      personMaskIndex = 0;
      invertSingleMask = /background/i.test(labels[0]);
    } else {
      backgroundMaskIndex = 0;
      personMaskIndex = 1;
      invertSingleMask = false;
    }

    segmenter = instance;
    activeModelTier = tier;
    aiStatus = 'ready';
    aiError = null;
    notifyStatus();
    notifyCutoutReady();
    return instance;
  } catch (err) {
    aiStatus = 'error';
    aiError =
      err instanceof Error
        ? err.message
        : 'Failed to load AI cutout model. Check connection or use Color Key.';
    segmenterPromise = null;
    notifyStatus();
    throw err;
  }
}

export function preloadAiSegmenter(): Promise<ImageSegmenter> {
  if (segmenter) return Promise.resolve(segmenter);
  if (!segmenterPromise) {
    segmenterPromise = initSegmenter();
  }
  return segmenterPromise;
}

export function retryAiSegmenter(): Promise<ImageSegmenter> {
  if (aiStatus === 'error') {
    segmenterPromise = null;
  }
  return preloadAiSegmenter();
}

interface PendingAiRequest {
  video: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  videoTime: number;
  threshold: number;
  softness: number;
  edgeRefine: number;
  invertMask: boolean;
  configKey: string;
}

interface ClipMaskCacheEntry {
  maskCanvas: HTMLCanvasElement;
  maskCtx: CanvasRenderingContext2D;
  scratchCanvas: HTMLCanvasElement;
  scratchCtx: CanvasRenderingContext2D;
  imageData: ImageData | null;
  lastVideoTime: number;
  lastRawTime: number;
  lastConfigKey: string;
  inFlight: boolean;
  pending: PendingAiRequest | null;
  // Reusable Float32 buffers for O(N) guided filtering & temporal stabilization
  bufSize: number;
  luma: Float32Array;
  rawProb: Float32Array;
  guidedOut: Float32Array;
  boxTmp: Float32Array;
  meanI: Float32Array;
  meanP: Float32Array;
  meanII: Float32Array;
  meanIP: Float32Array;
  coeffA: Float32Array;
  coeffB: Float32Array;
  meanA: Float32Array;
  meanB: Float32Array;
  alphaBuf: Float32Array;
  prevLuma: Float32Array | null;
  prevAlpha: Float32Array | null;
  prevW: number;
  prevH: number;
}

const clipMaskCache = new Map<string, ClipMaskCacheEntry>();

function allocateBuffers(entry: ClipMaskCacheEntry, size: number) {
  if (entry.bufSize === size) return;
  entry.bufSize = size;
  entry.luma = new Float32Array(size);
  entry.rawProb = new Float32Array(size);
  entry.guidedOut = new Float32Array(size);
  entry.boxTmp = new Float32Array(size);
  entry.meanI = new Float32Array(size);
  entry.meanP = new Float32Array(size);
  entry.meanII = new Float32Array(size);
  entry.meanIP = new Float32Array(size);
  entry.coeffA = new Float32Array(size);
  entry.coeffB = new Float32Array(size);
  entry.meanA = new Float32Array(size);
  entry.meanB = new Float32Array(size);
  entry.alphaBuf = new Float32Array(size);
}

function getOrCreateCacheEntry(clipId: string): ClipMaskCacheEntry | null {
  let entry = clipMaskCache.get(clipId);
  if (entry) return entry;

  const maskCanvas = document.createElement('canvas');
  const maskCtx = maskCanvas.getContext('2d');
  const scratchCanvas = document.createElement('canvas');
  const scratchCtx = scratchCanvas.getContext('2d', {
    willReadFrequently: true,
  });

  if (!maskCtx || !scratchCtx) return null;

  const empty = new Float32Array(0);
  entry = {
    maskCanvas,
    maskCtx,
    scratchCanvas,
    scratchCtx,
    imageData: null,
    lastVideoTime: -999,
    lastRawTime: -999,
    lastConfigKey: '',
    inFlight: false,
    pending: null,
    bufSize: 0,
    luma: empty,
    rawProb: empty,
    guidedOut: empty,
    boxTmp: empty,
    meanI: empty,
    meanP: empty,
    meanII: empty,
    meanIP: empty,
    coeffA: empty,
    coeffB: empty,
    meanA: empty,
    meanB: empty,
    alphaBuf: empty,
    prevLuma: null,
    prevAlpha: null,
    prevW: 0,
    prevH: 0,
  };
  clipMaskCache.set(clipId, entry);
  return entry;
}

export function clearClipMaskCache(clipId: string): void {
  clipMaskCache.delete(clipId);
}

export function getCachedAiMask(clipId: string): HTMLCanvasElement | null {
  const entry = clipMaskCache.get(clipId);
  if (!entry || entry.lastVideoTime < -900) return null;
  return entry.maskCanvas;
}

function computeScaledDims(sw: number, sh: number, maxDim = 360) {
  const safeW = Math.max(2, sw);
  const safeH = Math.max(2, sh);
  const capped = Math.max(128, Math.min(maxDim, Math.max(safeW, safeH)));
  if (safeW >= safeH) {
    const w = capped;
    const h = Math.max(2, Math.round((capped * safeH) / safeW));
    return { w, h };
  }
  const h = capped;
  const w = Math.max(2, Math.round((capped * safeW) / safeH));
  return { w, h };
}

function getSourceMediaInfo(
  src: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): { sw: number; sh: number; isReady: boolean; isStaticImage: boolean } {
  if (src instanceof HTMLVideoElement) {
    return {
      sw: src.videoWidth,
      sh: src.videoHeight,
      isReady: src.readyState >= 2 && src.videoWidth > 0,
      isStaticImage: false,
    };
  }
  if (src instanceof HTMLImageElement) {
    return {
      sw: src.naturalWidth,
      sh: src.naturalHeight,
      isReady: src.complete && src.naturalWidth > 0,
      isStaticImage: true,
    };
  }
  return {
    sw: src.width,
    sh: src.height,
    isReady: src.width > 0 && src.height > 0,
    isStaticImage: false,
  };
}

/**
 * O(W*H) separable sliding-window box filter with exact clamped boundary counts.
 */
function boxFilterFloat32(
  src: Float32Array,
  dst: Float32Array,
  tmp: Float32Array,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(1, r);

  // Horizontal pass: src -> tmp
  for (let y = 0; y < h; y++) {
    const rowOffset = y * w;
    let sum = 0;
    let count = 0;
    const initEnd = Math.min(w - 1, rad);
    for (let x = 0; x <= initEnd; x++) {
      sum += src[rowOffset + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      const addIdx = x + rad;
      if (x > 0 && addIdx < w) {
        sum += src[rowOffset + addIdx];
        count++;
      }
      const remIdx = x - rad - 1;
      if (remIdx >= 0) {
        sum -= src[rowOffset + remIdx];
        count--;
      }
      tmp[rowOffset + x] = sum / count;
    }
  }

  // Vertical pass: tmp -> dst
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    const initEnd = Math.min(h - 1, rad);
    for (let y = 0; y <= initEnd; y++) {
      sum += tmp[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      const addIdx = y + rad;
      if (y > 0 && addIdx < h) {
        sum += tmp[addIdx * w + x];
        count++;
      }
      const remIdx = y - rad - 1;
      if (remIdx >= 0) {
        sum -= tmp[remIdx * w + x];
        count--;
      }
      dst[y * w + x] = sum / count;
    }
  }
}

/**
 * Fast Guided Image Filter: aligns soft neural probabilities to sharp RGB luma contours
 * so hair wisps, glasses, clothing, and shoulders snap cleanly without blocky halos.
 */
function applyGuidedFilter(
  entry: ClipMaskCacheEntry,
  w: number,
  h: number,
  radius: number,
  eps: number
) {
  const total = w * h;
  const {
    luma: I,
    rawProb: P,
    boxTmp: tmp,
    meanI,
    meanP,
    meanII,
    meanIP,
    coeffA,
    coeffB,
    meanA,
    meanB,
    guidedOut,
  } = entry;

  for (let i = 0; i < total; i++) {
    const iv = I[i];
    const pv = P[i];
    coeffA[i] = iv * iv;
    coeffB[i] = iv * pv;
  }

  boxFilterFloat32(I, meanI, tmp, w, h, radius);
  boxFilterFloat32(P, meanP, tmp, w, h, radius);
  boxFilterFloat32(coeffA, meanII, tmp, w, h, radius);
  boxFilterFloat32(coeffB, meanIP, tmp, w, h, radius);

  for (let i = 0; i < total; i++) {
    const mI = meanI[i];
    const mP = meanP[i];
    const varI = Math.max(0, meanII[i] - mI * mI);
    const covIP = meanIP[i] - mI * mP;
    const a = covIP / (varI + eps);
    const b = mP - a * mI;
    coeffA[i] = a;
    coeffB[i] = b;
  }

  boxFilterFloat32(coeffA, meanA, tmp, w, h, radius);
  boxFilterFloat32(coeffB, meanB, tmp, w, h, radius);

  for (let i = 0; i < total; i++) {
    const q = meanA[i] * I[i] + meanB[i];
    guidedOut[i] = q <= 0 ? 0 : q >= 1 ? 1 : q;
  }
}

function resampleBilinear(
  src: Float32Array,
  sw: number,
  sh: number,
  dst: Float32Array,
  dw: number,
  dh: number,
  invert: boolean
) {
  if (sw === dw && sh === dh) {
    const total = sw * sh;
    for (let i = 0; i < total; i++) {
      const v = src[i];
      dst[i] = invert ? 1 - v : v;
    }
    return;
  }

  const xRatio = sw / dw;
  const yRatio = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.max(0, (y + 0.5) * yRatio - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = sy - y0;
    const row0 = y0 * sw;
    const row1 = y1 * sw;
    const dstRow = y * dw;

    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.max(0, (x + 0.5) * xRatio - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = sx - x0;

      const v00 = src[row0 + x0];
      const v10 = src[row0 + x1];
      const v01 = src[row1 + x0];
      const v11 = src[row1 + x1];

      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      const v = top + (bot - top) * fy;
      dst[dstRow + x] = invert ? 1 - v : v;
    }
  }
}

function runSegmentationSync(
  inst: ImageSegmenter,
  entry: ClipMaskCacheEntry,
  video: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  videoTime: number,
  threshold: number,
  softness: number,
  edgeRefine: number,
  invertMask: boolean,
  configKey: string,
  targetMaxDim: number
): boolean {
  const { sw, sh, isReady } = getSourceMediaInfo(video);

  if (!sw || !sh || !isReady) {
    return false;
  }

  const { w, h } = computeScaledDims(sw, sh, targetMaxDim);
  const total = w * h;

  if (entry.scratchCanvas.width !== w || entry.scratchCanvas.height !== h) {
    entry.scratchCanvas.width = w;
    entry.scratchCanvas.height = h;
    entry.maskCanvas.width = w;
    entry.maskCanvas.height = h;
    entry.imageData = entry.maskCtx.createImageData(w, h);
  } else if (!entry.imageData) {
    entry.imageData = entry.maskCtx.createImageData(w, h);
  }

  allocateBuffers(entry, total);

  entry.scratchCtx.drawImage(video, 0, 0, w, h);
  const frameRgba = entry.scratchCtx.getImageData(0, 0, w, h).data;
  const luma = entry.luma;
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    luma[i] =
      (0.299 * frameRgba[p] +
        0.587 * frameRgba[p + 1] +
        0.114 * frameRgba[p + 2]) /
      255;
  }

  let wrote = false;
  inst.segment(entry.scratchCanvas, (result) => {
    try {
      const masks = result.confidenceMasks;
      if (!masks || masks.length === 0 || !entry.imageData) return;

      let maskIndex = 0;
      let shouldInvertRaw = false;

      if (masks.length > 2 && backgroundMaskIndex >= 0 && backgroundMaskIndex < masks.length) {
        // Multiclass model: foreground = 1 - backgroundConfidence
        maskIndex = backgroundMaskIndex;
        shouldInvertRaw = !invertMask;
      } else if (masks.length >= 2) {
        if (backgroundMaskIndex >= 0 && backgroundMaskIndex < masks.length) {
          maskIndex = backgroundMaskIndex;
          shouldInvertRaw = !invertMask;
        } else {
          maskIndex = Math.min(personMaskIndex, masks.length - 1);
          shouldInvertRaw = invertMask;
        }
      } else {
        maskIndex = 0;
        shouldInvertRaw = invertSingleMask !== invertMask;
      }

      const mask = masks[maskIndex];
      const floats = mask.getAsFloat32Array();
      const maskW = mask.width || w;
      const maskH = mask.height || h;

      if (maskW * maskH !== floats.length) return;

      resampleBilinear(floats, maskW, maskH, entry.rawProb, w, h, shouldInvertRaw);

      // Edge-aware guided refinement aligns neural mask to real RGB contours
      const refineAmt = Math.max(0, Math.min(1, edgeRefine));
      let probSource = entry.rawProb;

      if (refineAmt > 0.05) {
        const radius = Math.max(3, Math.round(Math.min(w, h) * 0.015));
        const eps = 0.012 - refineAmt * 0.0108; // 0.012 (soft) -> 0.0012 (razor crisp)
        applyGuidedFilter(entry, w, h, radius, Math.max(0.0008, eps));
        const blend = 0.42 + refineAmt * 0.58;
        const raw = entry.rawProb;
        const guided = entry.guidedOut;
        for (let i = 0; i < total; i++) {
          // Preserve deep confident interior/background, snap transition band to guided edges
          const r = raw[i];
          const edgeWeight = r > 0.02 && r < 0.98 ? blend : blend * 0.65;
          guided[i] = r + (guided[i] - r) * edgeWeight;
        }
        probSource = guided;
      }

      // Matte choke + clean contrast ramp (trims bright edge halos cleanly)
      const chokeBias = (refineAmt - 0.35) * 0.11;
      const effectiveThreshold = Math.min(
        0.88,
        Math.max(0.12, threshold + chokeBias)
      );
      const softBand = 0.014 + Math.max(0, Math.min(1, softness)) * 0.135;
      const low = effectiveThreshold - softBand;
      const span = softBand * 2;

      const alphaBuf = entry.alphaBuf;
      for (let i = 0; i < total; i++) {
        let t = (probSource[i] - low) / span;
        if (t <= 0) {
          t = 0;
        } else if (t >= 1) {
          t = 1;
        } else {
          t = t * t * (3 - 2 * t);
          // Slight outer-tail suppression removes wispy background haze
          if (refineAmt > 0.25 && t < 0.38) {
            const tail = t / 0.38;
            t = 0.38 * Math.pow(tail, 1 + refineAmt * 0.65);
          }
        }
        alphaBuf[i] = t;
      }

      // Motion-adaptive temporal stabilization for video frames (eliminates hair/edge flicker)
      const dt = Math.abs(videoTime - entry.lastRawTime);
      const canTemporalStabilize =
        entry.lastRawTime > -900 &&
        dt > 0.0005 &&
        dt < 0.22 &&
        entry.prevW === w &&
        entry.prevH === h &&
        entry.prevLuma !== null &&
        entry.prevAlpha !== null;

      if (canTemporalStabilize && entry.prevLuma && entry.prevAlpha) {
        const pLuma = entry.prevLuma;
        const pAlpha = entry.prevAlpha;
        for (let i = 0; i < total; i++) {
          const curA = alphaBuf[i];
          if (curA > 0.01 && curA < 0.99) {
            const dL = Math.abs(luma[i] - pLuma[i]);
            const motion = Math.min(1, Math.max(0, (dL - 0.02) / 0.09));
            const prevWeight = (1 - motion) * 0.42;
            alphaBuf[i] = curA * (1 - prevWeight) + pAlpha[i] * prevWeight;
          }
        }
      }

      if (!entry.prevLuma || entry.prevLuma.length !== total) {
        entry.prevLuma = new Float32Array(total);
        entry.prevAlpha = new Float32Array(total);
      }
      entry.prevLuma.set(luma);
      entry.prevAlpha?.set(alphaBuf);
      entry.prevW = w;
      entry.prevH = h;
      entry.lastRawTime = videoTime;

      const data = entry.imageData.data;
      for (let i = 0; i < total; i++) {
        const p = i * 4;
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
        data[p + 3] = Math.round(alphaBuf[i] * 255);
      }

      entry.maskCtx.putImageData(entry.imageData, 0, 0);
      entry.lastVideoTime = videoTime;
      entry.lastConfigKey = configKey;
      wrote = true;
    } finally {
      result.close();
    }
  });

  return wrote;
}

function scheduleAsyncSegmentation(
  clipId: string,
  entry: ClipMaskCacheEntry,
  req: PendingAiRequest,
  targetMaxDim: number
) {
  entry.inFlight = true;
  const inst = segmenter;
  if (!inst) {
    entry.inFlight = false;
    return;
  }

  window.setTimeout(() => {
    try {
      const updated = runSegmentationSync(
        inst,
        entry,
        req.video,
        req.videoTime,
        req.threshold,
        req.softness,
        req.edgeRefine,
        req.invertMask,
        req.configKey,
        targetMaxDim
      );
      if (updated) {
        notifyCutoutReady();
      }
    } catch {
      // Ignore transient decode state errors while seeking
    } finally {
      entry.inFlight = false;
      const queued = entry.pending;
      entry.pending = null;
      if (queued && segmenter) {
        const stillNeeds =
          Math.abs(queued.videoTime - entry.lastVideoTime) >= 0.02 ||
          entry.lastConfigKey !== queued.configKey;
        if (stillNeeds) {
          const info = getSourceMediaInfo(queued.video);
          if (info.isReady) {
            scheduleAsyncSegmentation(
              clipId,
              entry,
              queued,
              info.isStaticImage ? 540 : 360
            );
          }
        }
      }
    }
  }, 0);
}

export function requestAiMaskUpdate(params: {
  clipId: string;
  video: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  videoTime: number;
  threshold?: number;
  softness?: number;
  edgeRefine?: number;
  invertMask?: boolean;
}): HTMLCanvasElement | null {
  const {
    clipId,
    video,
    videoTime,
    threshold = 0.5,
    softness = 0.25,
    edgeRefine = 0.55,
    invertMask = false,
  } = params;

  const entry = getOrCreateCacheEntry(clipId);
  if (!entry) return null;

  const configKey = `${threshold.toFixed(2)}|${softness.toFixed(
    2
  )}|${edgeRefine.toFixed(2)}|${invertMask ? 1 : 0}`;
  const { isReady, isStaticImage } = getSourceMediaInfo(video);
  const needsUpdate =
    Math.abs(videoTime - entry.lastVideoTime) >= 0.025 ||
    entry.lastConfigKey !== configKey;

  if (!segmenter) {
    if (aiStatus === 'idle') {
      preloadAiSegmenter().catch(() => {});
    }
    return entry.lastVideoTime > -900 ? entry.maskCanvas : null;
  }

  if (needsUpdate && isReady) {
    const req: PendingAiRequest = {
      video,
      videoTime,
      threshold,
      softness,
      edgeRefine,
      invertMask,
      configKey,
    };
    if (entry.inFlight) {
      entry.pending = req;
    } else {
      scheduleAsyncSegmentation(clipId, entry, req, isStaticImage ? 540 : 360);
    }
  }

  return entry.lastVideoTime > -900 ? entry.maskCanvas : null;
}

export async function generateAiMaskForExport(params: {
  clipId: string;
  video: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  videoTime: number;
  threshold?: number;
  softness?: number;
  edgeRefine?: number;
  invertMask?: boolean;
}): Promise<HTMLCanvasElement | null> {
  const {
    clipId,
    video,
    videoTime,
    threshold = 0.5,
    softness = 0.25,
    edgeRefine = 0.55,
    invertMask = false,
  } = params;

  const entry = getOrCreateCacheEntry(clipId);
  if (!entry) return null;

  const configKey = `${threshold.toFixed(2)}|${softness.toFixed(
    2
  )}|${edgeRefine.toFixed(2)}|${invertMask ? 1 : 0}`;

  if (
    entry.lastVideoTime > -900 &&
    Math.abs(videoTime - entry.lastVideoTime) < 0.045 &&
    entry.lastConfigKey === configKey
  ) {
    return entry.maskCanvas;
  }

  try {
    const inst = await preloadAiSegmenter();
    runSegmentationSync(
      inst,
      entry,
      video,
      videoTime,
      threshold,
      softness,
      edgeRefine,
      invertMask,
      configKey,
      540
    );
    return entry.lastVideoTime > -900 ? entry.maskCanvas : null;
  } catch {
    return null;
  }
}

// Fast YCbCr Chroma Key Mask for solid colored walls / green screens
let chromaWorkCanvas: HTMLCanvasElement | null = null;
let chromaMaskCanvas: HTMLCanvasElement | null = null;
let chromaMaskImageData: ImageData | null = null;
let chromaAlphaScratch = new Float32Array(0);
let chromaAlphaSmoothed = new Float32Array(0);

interface CachedChromaEntry {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  configKey: string;
}
const chromaKeyCache = new Map<string, CachedChromaEntry>();

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 255,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 255,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [0, 255, 0];
}

function rgbToYCbCr(r: number, g: number, b: number): [number, number, number] {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return [y, cb, cr];
}

export function buildChromaKeyMask(
  video: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  keyColor = '#00FF00',
  tolerance = 0.28,
  softness = 0.25,
  cacheKey?: string,
  frameKey?: string,
  edgeRefine = 0.55
): HTMLCanvasElement | null {
  const { sw, sh, isReady, isStaticImage } = getSourceMediaInfo(video);

  if (!sw || !sh || !isReady) {
    return null;
  }

  const fullConfigKey = cacheKey
    ? `${keyColor}|${tolerance.toFixed(3)}|${softness.toFixed(
        3
      )}|${edgeRefine.toFixed(2)}|${frameKey ?? ''}|${sw}x${sh}`
    : '';

  if (cacheKey) {
    const cached = chromaKeyCache.get(cacheKey);
    if (cached && cached.configKey === fullConfigKey) {
      return cached.canvas;
    }
  }

  const { w, h } = computeScaledDims(sw, sh, isStaticImage ? 540 : 420);
  const total = w * h;

  if (!chromaWorkCanvas) chromaWorkCanvas = document.createElement('canvas');
  if (!chromaMaskCanvas) chromaMaskCanvas = document.createElement('canvas');

  if (chromaWorkCanvas.width !== w || chromaWorkCanvas.height !== h) {
    chromaWorkCanvas.width = w;
    chromaWorkCanvas.height = h;
    chromaMaskCanvas.width = w;
    chromaMaskCanvas.height = h;
    chromaMaskImageData = null;
  }

  if (chromaAlphaScratch.length !== total) {
    chromaAlphaScratch = new Float32Array(total);
    chromaAlphaSmoothed = new Float32Array(total);
  }

  const wCtx = chromaWorkCanvas.getContext('2d', { willReadFrequently: true });
  const mCtx = chromaMaskCanvas.getContext('2d');
  if (!wCtx || !mCtx) return null;

  wCtx.drawImage(video, 0, 0, w, h);
  const srcData = wCtx.getImageData(0, 0, w, h).data;
  if (!chromaMaskImageData) {
    chromaMaskImageData = mCtx.createImageData(w, h);
  }
  const outData = chromaMaskImageData.data;

  const [kr, kg, kb] = hexToRgb(keyColor);
  const [ky, kcb, kcr] = rgbToYCbCr(kr, kg, kb);

  const tolDist = 14 + tolerance * 130 + (edgeRefine - 0.5) * 10;
  const softSpan = Math.max(5, softness * 40);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = srcData[p];
    const g = srcData[p + 1];
    const b = srcData[p + 2];

    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

    const chromaDist = Math.hypot(cb - kcb, cr - kcr);
    const lumaDiff = Math.abs(y - ky) * 0.18;
    const dist = chromaDist + lumaDiff;

    let alpha = 1;
    if (dist <= tolDist) {
      alpha = 0;
    } else if (dist < tolDist + softSpan) {
      const t = (dist - tolDist) / softSpan;
      alpha = t * t * (3 - 2 * t);
    }
    chromaAlphaScratch[i] = alpha;
  }

  // 3x3 Gaussian edge anti-aliasing on transition band removes jagged staircase pixels
  if (edgeRefine > 0.1) {
    chromaAlphaSmoothed.set(chromaAlphaScratch);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const c = chromaAlphaScratch[idx];
        if (c > 0.02 && c < 0.98) {
          const avg =
            (chromaAlphaScratch[idx - w - 1] +
              2 * chromaAlphaScratch[idx - w] +
              chromaAlphaScratch[idx - w + 1] +
              2 * chromaAlphaScratch[idx - 1] +
              4 * c +
              2 * chromaAlphaScratch[idx + 1] +
              chromaAlphaScratch[idx + w - 1] +
              2 * chromaAlphaScratch[idx + w] +
              chromaAlphaScratch[idx + w + 1]) /
            16;
          chromaAlphaSmoothed[idx] = avg;
        }
      }
    }
  } else {
    chromaAlphaSmoothed.set(chromaAlphaScratch);
  }

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    outData[p] = 255;
    outData[p + 1] = 255;
    outData[p + 2] = 255;
    outData[p + 3] = Math.round(chromaAlphaSmoothed[i] * 255);
  }

  mCtx.putImageData(chromaMaskImageData, 0, 0);

  if (cacheKey) {
    let entry = chromaKeyCache.get(cacheKey);
    if (!entry) {
      if (chromaKeyCache.size >= 24) {
        const firstKey = chromaKeyCache.keys().next().value;
        if (firstKey !== undefined) chromaKeyCache.delete(firstKey);
      }
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d');
      if (ctx) {
        entry = { canvas: c, ctx, configKey: '' };
        chromaKeyCache.set(cacheKey, entry);
      }
    }
    if (entry) {
      if (entry.canvas.width !== w || entry.canvas.height !== h) {
        entry.canvas.width = w;
        entry.canvas.height = h;
      }
      entry.ctx.clearRect(0, 0, w, h);
      entry.ctx.drawImage(chromaMaskCanvas, 0, 0);
      entry.configKey = fullConfigKey;
      return entry.canvas;
    }
  }

  return chromaMaskCanvas;
}

/**
 * Neutralizes green/blue/key-color bounce light (spill) on subject fringes after chroma key.
 */
export function suppressChromaSpill(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  keyColor = '#00FF00',
  strength = 0.55
) {
  if (strength <= 0.05 || w <= 0 || h <= 0) return;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const [kr, kg, kb] = hexToRgb(keyColor);
  const s = Math.max(0, Math.min(1, strength));
  const len = d.length;

  // Determine dominant channel of key color (usually green or blue)
  const isGreenDom = kg >= kr && kg >= kb && kg > 80;
  const isBlueDom = !isGreenDom && kb >= kr && kb > 80;

  if (!isGreenDom && !isBlueDom) return;

  for (let p = 0; p < len; p += 4) {
    const a = d[p + 3];
    if (a === 0) continue;

    const r = d[p];
    const g = d[p + 1];
    const b = d[p + 2];

    if (isGreenDom) {
      const limit = Math.max(r, b);
      if (g > limit) {
        const excess = (g - limit) * s;
        d[p + 1] = Math.max(0, Math.round(g - excess));
        // Slightly restore natural skin/neutral luminance
        const boost = excess * 0.25;
        d[p] = Math.min(255, Math.round(r + boost));
        d[p + 2] = Math.min(255, Math.round(b + boost));
      }
    } else if (isBlueDom) {
      const limit = Math.max(r, g);
      if (b > limit) {
        const excess = (b - limit) * s;
        d[p + 2] = Math.max(0, Math.round(b - excess));
        const boost = excess * 0.22;
        d[p] = Math.min(255, Math.round(r + boost));
        d[p + 1] = Math.min(255, Math.round(g + boost));
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}
