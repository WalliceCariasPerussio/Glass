// Ambiente 3D simples: placas de texto a 0,5 / 1 / 2 / 4 m girando devagar. Distância virtual só muda a vergência: no
// VR Box o foco da lente é o mesmo para tudo (conflito vergência-acomodação), então o borrão não muda com a distância.
import * as THREE from 'three';

export function criarCena3D() {
  const cena = new THREE.Scene();
  cena.background = new THREE.Color(0x202830);
  cena.add(new THREE.HemisphereLight(0xffffff, 0x404040, 2.2));
  const chao = new THREE.GridHelper(20, 40, 0x8899aa, 0x445566);
  chao.position.y = -1.2; cena.add(chao);
  const placas = [[0.5, -0.9, '0,5 m'], [1, 0.9, '1 m'], [2, -0.9, '2 m'], [4, 0.9, '4 m']].map(([z, x, rotulo]) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#000'; g.textAlign = 'center';
    g.font = '700 120px system-ui, sans-serif'; g.fillText(rotulo, 256, 170);
    g.font = '500 44px system-ui, sans-serif'; ['Texto a', 'distâncias', 'diferentes'].forEach((t, i) => g.fillText(t, 256, 280 + i * 60));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const lado = 0.3 * z; // mesmo tamanho angular (~17°) em todas as distâncias
    const m = new THREE.Mesh(new THREE.BoxGeometry(lado, lado, lado * 0.15), new THREE.MeshStandardMaterial({ map: tex }));
    m.position.set(x * z * 0.35, (z < 1.5 ? 0.25 : -0.25) * z, -z);
    cena.add(m);
    return m;
  });
  return { cena, animar(t) { placas.forEach((p, i) => { p.rotation.y = Math.sin(t * 0.0006 + i) * 0.5; }); } };
}
