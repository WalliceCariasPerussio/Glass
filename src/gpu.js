// Nome da placa de vídeo que está desenhando (ex.: "NVIDIA GeForce RTX 5060", "Apple GPU"); '' se o navegador não diz.
export function nomeGPU() {
  const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const nome = gl && (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return String(nome ?? '').replace(/^ANGLE \((?:[^,]*,\s*)?([^(]+?)\s*(\(0x[0-9A-Fa-f]+\))?\s*(Direct3D|D3D|OpenGL|Vulkan).*$/, '$1').trim();
}
