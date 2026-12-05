import { Platform } from 'react-native';

import {
  analyzeChugContactFrames,
  ChugDetectionFrame,
  ChugDetectionResult,
  getAverageLandmarkVisibility,
  getFaceAnchorFromLandmarks,
  getFaceBoxFromLandmarks,
  getLowerFaceBoxFromFaceBox,
  getMouthBoxFromLandmarks,
} from './chugDetection';
import { getChugFraming, type ChugFraming } from './chugCameraRecorder';
import {
  CHUG_EXPECTED_REFINE_FRAMES,
  getCoarseSampleTimes,
  getRefineSampleTimes,
} from './chugSampling';

// Exact versions only: public/sw.js keeps these files for good, so a URL must
// never change what it points at.
const FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const OBJECT_MODEL_URL = 'https://storage.googleapis.com/mediapipe-tasks/object_detector/efficientdet_lite0_uint8.tflite';
const MEDIAPIPE_VERSION = '0.10.35';
const MEDIAPIPE_MODULE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;
const WASM_URL = `${MEDIAPIPE_MODULE_URL}/wasm`;
// Every frame is scaled to this long edge before detection. The models work
// at 192-320px inside, so nothing is lost, and the pixel distances in
// chugDetection.ts mean the same thing on every phone.
export const CHUG_ANALYSIS_FRAME_MAX_EDGE = 640;
// About 19 MB on first use; preloadChugAnalysis starts it when the modal opens.
const CHUG_MODEL_LOAD_TIMEOUT_MS = 60000;
const CHUG_VIDEO_LOAD_TIMEOUT_MS = 10000;
const CHUG_VIDEO_SEEK_TIMEOUT_MS = 5000;
// Frame analysis only. Loading the models has its own budget above.
const CHUG_ANALYSIS_TIMEOUT_MS = 45000;
const CHUG_ANALYSIS_TIMEOUT_MESSAGE = 'Automatic chug timing took too long. Send it to a mate for manual timing.';
const MOUTH_LANDMARK_IDS = [13, 14, 61, 291, 78, 308];
const BOTTLE_LABELS = new Set(['bottle', 'cup', 'wine glass']);

export type ChugVideoAnalysisInput = {
  uri: string;
  blob?: Blob;
  // Known length, for recordings whose file does not say how long they are.
  durationMs?: number;
};

export type ChugAnalysisOptions = {
  // 0 to 1, as frames are analyzed.
  onProgress?: (fraction: number) => void;
};

type MediaPipeVisionModule = {
  FilesetResolver: any;
  FaceLandmarker: any;
  ObjectDetector: any;
};

type MediaPipeDetectionCategory = {
  categoryName?: string;
  score?: number;
};

type MediaPipeDetection = {
  categories?: MediaPipeDetectionCategory[];
  boundingBox?: {
    originX: number;
    originY: number;
    width: number;
    height: number;
  };
};

type MediaPipeNormalizedLandmark = {
  x: number;
  y: number;
  visibility?: number;
};

type ChugDetectors = {
  faceLandmarker: any;
  objectDetector: any;
};

type FrameCanvas = {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
};

let mediaPipeVisionPromise: Promise<MediaPipeVisionModule> | null = null;
let chugDetectorsPromise: Promise<ChugDetectors> | null = null;

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

const canAnalyzeChugsHere = () => Platform.OS === 'web' && typeof document !== 'undefined';

const getBottleDetectionScore = (detection: MediaPipeDetection) => (
  Math.max(
    0,
    ...(detection.categories || [])
      .filter((category) => BOTTLE_LABELS.has((category.categoryName || '').toLowerCase()))
      .map((category) => category.score || 0)
  )
);

const loadMediaPipeVision = () => {
  if (!mediaPipeVisionPromise) {
    const browserImport = new Function('moduleUrl', 'return import(moduleUrl)') as (
      moduleUrl: string
    ) => Promise<MediaPipeVisionModule>;
    mediaPipeVisionPromise = browserImport(MEDIAPIPE_MODULE_URL).catch((error) => {
      mediaPipeVisionPromise = null;
      throw error;
    });
  }
  return mediaPipeVisionPromise;
};

const createOnCpu = (
  TaskClass: any,
  vision: unknown,
  modelAssetPath: string,
  options: Record<string, unknown>
) => TaskClass.createFromOptions(vision, { ...options, baseOptions: { modelAssetPath, delegate: 'CPU' } });

// The GPU is faster for the face model, but some phones refuse it, and a GPU
// task can be created and still crash on its first frame. So it must detect
// one blank frame before it is trusted; otherwise the CPU is used.
const createWithGpuFallback = async (
  TaskClass: any,
  vision: unknown,
  modelAssetPath: string,
  options: Record<string, unknown>
) => {
  try {
    const task = await TaskClass.createFromOptions(vision, { ...options, baseOptions: { modelAssetPath, delegate: 'GPU' } });
    try {
      task.detect(createFrameCanvas(64, 64).canvas);
      return task;
    } catch {
      task.close?.();
    }
  } catch {
    // Fall through to the CPU.
  }
  return createOnCpu(TaskClass, vision, modelAssetPath, options);
};

// Created once and kept. IMAGE mode, because analysis jumps between frames
// and VIDEO mode would need ever-increasing timestamps across attempts.
const loadChugDetectors = () => {
  if (!chugDetectorsPromise) {
    chugDetectorsPromise = withTimeout(
      (async () => {
        const { FilesetResolver, FaceLandmarker, ObjectDetector } = await loadMediaPipeVision();
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        const [faceLandmarker, objectDetector] = await Promise.all([
          createWithGpuFallback(FaceLandmarker, vision, FACE_MODEL_URL, {
            runningMode: 'IMAGE',
            numFaces: 1,
          }),
          // The quantized object model is built for the CPU. On the GPU it
          // crashes on its first frame ("divide by zero").
          createOnCpu(ObjectDetector, vision, OBJECT_MODEL_URL, {
            runningMode: 'IMAGE',
            scoreThreshold: 0.35,
            maxResults: 5,
          }),
        ]);
        return { faceLandmarker, objectDetector };
      })(),
      CHUG_MODEL_LOAD_TIMEOUT_MS,
      CHUG_ANALYSIS_TIMEOUT_MESSAGE
    ).catch((error) => {
      chugDetectorsPromise = null;
      throw error;
    });
  }
  return chugDetectorsPromise;
};

// Starts the download while the user picks a beer and a verifier, so the
// models are ready by the time the chug is filmed.
export const preloadChugAnalysis = () => {
  if (!canAnalyzeChugsHere()) return;
  loadChugDetectors().catch(() => undefined);
};

const waitForVideoEvent = (
  video: HTMLVideoElement,
  eventName: keyof HTMLMediaElementEventMap,
  timeoutMs: number,
  message: string
) => withTimeout(
  new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener(eventName, handleEvent);
      video.removeEventListener('error', handleError);
    };
    const handleEvent = () => {
      cleanup();
      resolve();
    };
    const handleError = () => {
      cleanup();
      reject(new Error(video.error?.message || message));
    };

    video.addEventListener(eventName, handleEvent);
    video.addEventListener('error', handleError);
  }),
  timeoutMs,
  message
);

const waitForVideoMetadata = (video: HTMLVideoElement) => {
  if (video.readyState >= 1) return Promise.resolve();
  return waitForVideoEvent(video, 'loadedmetadata', CHUG_VIDEO_LOAD_TIMEOUT_MS, 'Could not load chug video for analysis.');
};

const waitForVideoFrame = (video: HTMLVideoElement) => {
  if (video.readyState >= 2) return Promise.resolve();
  return waitForVideoEvent(video, 'loadeddata', CHUG_VIDEO_LOAD_TIMEOUT_MS, 'Could not prepare chug video for analysis.');
};

const seekVideoTo = async (video: HTMLVideoElement, timeSeconds: number) => {
  const finiteDuration = Number.isFinite(video.duration) ? video.duration : null;
  const maxSeekSeconds = finiteDuration && finiteDuration > 0 ? Math.max(0, finiteDuration - 0.001) : timeSeconds;
  const targetSeconds = Math.max(0, Math.min(timeSeconds, maxSeekSeconds));
  if (Math.abs(video.currentTime - targetSeconds) < 0.001) {
    await waitForVideoFrame(video);
    return;
  }

  await withTimeout(
    new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener('seeked', handleSeeked);
        video.removeEventListener('error', handleError);
      };
      const handleSeeked = () => {
        cleanup();
        resolve();
      };
      const handleError = () => {
        cleanup();
        reject(new Error(video.error?.message || CHUG_ANALYSIS_TIMEOUT_MESSAGE));
      };

      video.addEventListener('seeked', handleSeeked);
      video.addEventListener('error', handleError);
      try {
        video.currentTime = targetSeconds;
      } catch (error) {
        cleanup();
        reject(error);
      }
    }),
    CHUG_VIDEO_SEEK_TIMEOUT_MS,
    CHUG_ANALYSIS_TIMEOUT_MESSAGE
  );
  await waitForVideoFrame(video);
};

// Files made by MediaRecorder often say their duration is Infinity. Seeking
// far past the end makes the browser work out the real length.
export const resolveVideoDurationMs = async (video: HTMLVideoElement, knownDurationMs?: number) => {
  if (Number.isFinite(video.duration) && video.duration > 0) return Math.round(video.duration * 1000);

  await withTimeout(
    new Promise<void>((resolve) => {
      const handleDurationChange = () => {
        if (!Number.isFinite(video.duration)) return;
        video.removeEventListener('durationchange', handleDurationChange);
        resolve();
      };
      video.addEventListener('durationchange', handleDurationChange);
      video.currentTime = Number.MAX_SAFE_INTEGER;
    }),
    CHUG_VIDEO_SEEK_TIMEOUT_MS,
    'Could not read the chug video length.'
  ).catch(() => undefined);

  if (Number.isFinite(video.duration) && video.duration > 0) return Math.round(video.duration * 1000);
  return knownDurationMs ?? 0;
};

const createFrameCanvas = (width: number, height: number): FrameCanvas => {
  const scale = Math.min(1, CHUG_ANALYSIS_FRAME_MAX_EDGE / Math.max(width, height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare chug video for analysis.');
  return { canvas, context };
};

// One frame through both models, in the canvas's (at most 640px) coordinates.
const detectChugFrame = (
  detectors: ChugDetectors,
  frameCanvas: FrameCanvas,
  source: HTMLVideoElement,
  timeMs: number
): ChugDetectionFrame => {
  const { canvas, context } = frameCanvas;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);

  const faceResult = detectors.faceLandmarker.detect(canvas);
  const objectResult = detectors.objectDetector.detect(canvas);
  const faceLandmarks = (faceResult.faceLandmarks?.[0] || []) as MediaPipeNormalizedLandmark[];
  const normalizedFaceLandmarks = faceLandmarks
    .filter(Boolean)
    .map((landmark) => ({ x: landmark.x, y: landmark.y, visibility: landmark.visibility }));
  const mouthLandmarks = MOUTH_LANDMARK_IDS
    .map((index) => faceLandmarks[index])
    .filter(Boolean)
    .map((landmark) => ({ x: landmark.x, y: landmark.y, visibility: landmark.visibility }));

  const mouthBox = getMouthBoxFromLandmarks(mouthLandmarks, canvas.width, canvas.height);
  const faceBox = getFaceBoxFromLandmarks(normalizedFaceLandmarks, canvas.width, canvas.height);
  const lowerFaceBox = getLowerFaceBoxFromFaceBox(faceBox);
  const faceAnchor = getFaceAnchorFromLandmarks(normalizedFaceLandmarks, canvas.width, canvas.height);
  const mouthVisibility = getAverageLandmarkVisibility(mouthLandmarks);
  const bottle = (objectResult.detections as MediaPipeDetection[] | undefined)
    ?.filter((detection) => getBottleDetectionScore(detection) > 0)
    .sort((a, b) => getBottleDetectionScore(b) - getBottleDetectionScore(a))[0];
  const box = bottle?.boundingBox;
  const bottleBox = box
    ? { x: box.originX, y: box.originY, width: box.width, height: box.height }
    : null;
  const bottleScore = bottle ? getBottleDetectionScore(bottle) : null;

  return { timeMs, mouthBox, bottleBox, lowerFaceBox, faceAnchor, mouthVisibility, bottleScore };
};

export const analyzeChugVideo = async (
  input: ChugVideoAnalysisInput,
  options: ChugAnalysisOptions = {}
): Promise<ChugDetectionResult> => {
  if (!canAnalyzeChugsHere()) {
    throw new Error('Chug timing is available in the web app for this version.');
  }

  const detectors = await loadChugDetectors();
  const objectUrl = input.blob ? URL.createObjectURL(input.blob) : input.uri;

  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;
    video.load();

    await waitForVideoMetadata(video);
    await waitForVideoFrame(video);
    // Safari decodes no frames for a video that has never played. Muted
    // videos may play without a tap, so a play and pause unlocks seeking.
    await video.play().catch(() => undefined);
    video.pause();

    const videoDurationMs = await resolveVideoDurationMs(video, input.durationMs);
    const frameCanvas = createFrameCanvas(video.videoWidth, video.videoHeight);
    const analysisStartedAt = Date.now();
    const coarseTimes = getCoarseSampleTimes(videoDurationMs);
    const expectedFrames = coarseTimes.length + CHUG_EXPECTED_REFINE_FRAMES;
    let analyzedFrames = 0;

    const sampleFrames = async (times: number[]) => {
      const frames: ChugDetectionFrame[] = [];
      for (const timeMs of times) {
        if (Date.now() - analysisStartedAt > CHUG_ANALYSIS_TIMEOUT_MS) {
          throw new Error(CHUG_ANALYSIS_TIMEOUT_MESSAGE);
        }
        await seekVideoTo(video, timeMs / 1000);
        frames.push(detectChugFrame(detectors, frameCanvas, video, timeMs));
        analyzedFrames += 1;
        options.onProgress?.(Math.min(0.99, analyzedFrames / expectedFrames));
      }
      return frames;
    };

    // Find the chug in the whole clip, then sharpen its start and end.
    const coarseFrames = await sampleFrames(coarseTimes);
    const coarseResult = analyzeChugContactFrames(coarseFrames);
    const refineTimes = getRefineSampleTimes(coarseResult, videoDurationMs, coarseTimes);
    const fineFrames = await sampleFrames(refineTimes);
    options.onProgress?.(1);
    return fineFrames.length ? analyzeChugContactFrames([...coarseFrames, ...fineFrames]) : coarseResult;
  } finally {
    if (input.blob) URL.revokeObjectURL(objectUrl);
  }
};

// Reused between preview checks; rebuilt when the camera size changes.
let framingCanvas: { sourceSize: string; frameCanvas: FrameCanvas } | null = null;

// One quick look at the live camera preview: is there a face and a bottle?
// Returns null until the preview has a frame or when analysis cannot run here.
export const detectChugFraming = async (preview: HTMLVideoElement): Promise<ChugFraming | null> => {
  if (!canAnalyzeChugsHere() || !preview.videoWidth || !preview.videoHeight) return null;
  const detectors = await loadChugDetectors();
  const sourceSize = `${preview.videoWidth}x${preview.videoHeight}`;
  if (framingCanvas?.sourceSize !== sourceSize) {
    framingCanvas = { sourceSize, frameCanvas: createFrameCanvas(preview.videoWidth, preview.videoHeight) };
  }
  return getChugFraming(detectChugFrame(detectors, framingCanvas.frameCanvas, preview, 0));
};
