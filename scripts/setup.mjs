// Prepara arquivos servidos localmente (sem CDN em tempo de execução):
// - wasm do MediaPipe copiado de node_modules
// - modelo hand_landmarker.task (Apache-2.0) baixado uma única vez
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
cpSync(new URL('node_modules/@mediapipe/tasks-vision/wasm', root), new URL('public/mediapipe', root), {
  recursive: true,
  filter: (src) => !src.includes('module_internal'), // só a variante clássica é usada
});

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const out = new URL('public/models/hand_landmarker.task', root);
if (!existsSync(out)) {
  mkdirSync(new URL('public/models/', root), { recursive: true });
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`Falha ao baixar modelo: HTTP ${res.status}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log('Modelo salvo em public/models/hand_landmarker.task');
}
