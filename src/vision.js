// Câmera + MediaPipe Hand Landmarker. Tudo local: wasm e modelo vêm deste servidor ou, no app, do próprio celular.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { nativo, urlArquivo } from './arquivos.js';

export async function startCamera(video, facing) {
  video.srcObject?.getTracks().forEach((t) => t.stop());
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } },
  });
  video.srcObject = stream;
  await video.play();
  const s = stream.getVideoTracks()[0].getSettings();
  // Webcams de PC não informam facingMode: tratamos como frontal (espelhada).
  return { ...s, mirror: s.facingMode !== 'environment' };
}

let fileset;
export async function createLandmarker(delegate, numHands = 2) {
  fileset ??= nativo
    ? {
      wasmLoaderPath: await urlArquivo('/mediapipe/vision_wasm_internal.js', 'text/javascript'),
      wasmBinaryPath: await urlArquivo('/mediapipe/vision_wasm_internal.wasm', 'application/wasm'),
    }
    : await FilesetResolver.forVisionTasks('/mediapipe');
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: await urlArquivo('/models/hand_landmarker.task', 'application/octet-stream'), delegate },
    runningMode: 'VIDEO',
    numHands, // hipótese: com 2 e só uma mão à vista o detector de palma segue rodando atrás da outra; a medição A/B (🩺 Mãos) confirma ou não
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.5,
  });
}

export const HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;
