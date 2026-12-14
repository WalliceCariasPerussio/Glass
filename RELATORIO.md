# Relatório: Glass AR v0.1 (12/12/2026)

## 1. Pesquisa e reaproveitamento

| Projeto | Licença | Uso neste protótipo | Por que não foi usado diretamente |
|---|---|---|---|
| Google MediaPipe Hand Landmarker (`@mediapipe/tasks-vision`) | Apache-2.0 | Motor de rastreamento: 21 pontos por mão, 2 mãos, `worldLandmarks` em metros | Usado diretamente. Versão fixada na **1.2.3**, porque a 1.4.0 saiu em 11/12/2026 e é recente demais. |
| Three.js r187 | MIT | Cena 3D, raycast e `StereoCamera` do modo estéreo | Usado diretamente. |
| [HoloKit Unity SDK](https://github.com/holokit/holokit-unity-sdk) | MIT | Parâmetros ópticos do HoloKit X: IPD padrão de 64 mm, faixa de 54 a 74 mm. `Runtime/DeviceProfile.cs` traz as medidas do visor para a próxima etapa. | Depende de Unity e ARKit nativo, e o build para iOS exige Mac com Xcode (ou Unity Build Automation na nuvem). O rastreamento de mãos dele usa Apple Vision **com LiDAR**, só no app nativo. |
| [holokit-app](https://github.com/realitydeslab/holokit-app) | **GPL-3.0** | Apenas referência | Copiar código obrigaria o projeto inteiro a ser GPL. Também é Unity com plugins nativos. |
| [Project North Star](https://github.com/leapmotion/ProjectNorthStar) | Mecânica Apache-2.0; raiz GPL-3.0 | Referência de óptica (combinador reflexivo) para o headset | Parado desde 2020. Depende do sensor Ultraleap: a empresa entrou em administração judicial em out/2026 e o kit Stereo IR 170 está esgotado. |
| WebXR | padrão W3C | Detectado em tempo de execução no painel **Capacidades** | O Safari do iPhone (iOS 27.2) **não suporta** `immersive-ar` nem `immersive-vr`. Na Apple, só o visionOS tem WebXR. |
| ARKit | Apple | Nenhum | Só existe em app nativo, que precisa de Mac/Xcode (ou build na nuvem) para compilar e assinar. |

## 2. O que funciona, em três camadas

| Camada | Status | O que significa de verdade |
|---|---|---|
| **Sobreposição 2D** (HUD) | ✅ Funcional | Janelas, menu, relógio e cursores desenhados sobre a câmera. Ficam presos à tela, não ao ambiente. |
| **Rastreamento de mãos** | ✅ Funcional | 2 mãos, 21 pontos cada, na imagem, mais profundidade relativa estimada pelo modelo. Não há posição métrica da mão no ambiente. |
| **AR espacial verdadeira** (6DoF, ancoragem, oclusão, LiDAR) | ❌ Não existe neste protótipo | O cubo é 3D com perspectiva, mas a câmera virtual é fixa: ao mover o celular, ele não fica parado no ambiente. O navegador do iPhone não oferece isso, e a página informa no painel **Capacidades**. |

### Recursos pedidos

| Recurso | Status |
|---|---|
| Câmera traseira em tempo real, com troca para a frontal | ✅ Menu → Câmera. A frontal é espelhada. |
| 2 mãos simultâneas com 21 pontos | ✅ Validado com o MediaPipe real em foto de duas mãos |
| Esqueleto com opção de ocultar | ✅ Menu → Esqueleto |
| Cursor no indicador | ✅ Suavizado com filtro One Euro |
| Clique por pinça | ✅ Com histerese e mecanismos anti-acidente (abaixo) |
| Arrastar e soltar | ✅ Peça "Arraste" → "Solte aqui", e janelas pela barra de título |
| Redimensionar com as duas mãos | ✅ Janelas e cubo |
| Janelas virtuais interativas | ✅ Relógio, Status, Laboratório e Capacidades (abrir/fechar, mover, escalar) |
| Objeto 3D manipulável | ✅ Cubo: uma mão gira; duas mãos movem e escalam; recentralizar e giro automático no menu |
| FPS, latência e qualidade | ✅ Chips no topo e painel Status: render, Hz do rastreamento, inferência, captura→resultado quando o navegador informa, confiança e tremor do cursor |
| Relógio, painéis flutuantes, menu, área de testes | ✅ |
| Tela cheia | ✅ no Chrome/PC. ⚠️ No iPhone o Safari não permite: o botão explica como usar "Adicionar à Tela de Início". |
| Estéreo experimental | ✅ Lado a lado, IPD ajustável de 54 a 74 mm, fundo preto para óptica see-through. ⚠️ Sem calibração (veja limitações). |
| HTTPS na rede local | ✅ Certificado autoassinado, porta 8443, regra de firewall restrita à sub-rede local |

**Contra cliques acidentais** (`src/gestures.js`, `CFG`):
- A pinça precisa durar 2 quadros seguidos, e a soltura também.
- Histerese: fecha abaixo de 0,30 e só solta acima de 0,45. A razão é a distância polegar-indicador dividida pela distância pulso-base do indicador, em metros, então não depende da distância até a câmera.
- A pinça é ignorada com a mão em movimento rápido (acima de 1500 px/s) ou com confiança abaixo de 60%.
- Há um intervalo mínimo de 200 ms entre cliques.
- O clique usa a posição do cursor de cerca de 100 ms antes, para compensar o indicador "caindo" em direção ao polegar.
- Perder a mão por até 6 quadros é tolerado. Depois disso, a ação é cancelada (`pointercancel`), sem clique fantasma.
- O clique só conta se a pinça soltar sobre o mesmo alvo em que começou.
- O alvo sob o cursor fica destacado em âmbar antes da pinça.

## 3. Testes executados

- **8 testes unitários** (`npm test`): filtro, mapeamento de tela, pinça de 2 quadros, histerese, intervalo entre cliques, mão rápida não clica, posição retroativa do clique, cancelamento por perda de rastreamento e identidade das mãos quando o MediaPipe troca a ordem. Um deles achou um defeito real (pinça aceita no início de um movimento rápido), já corrigido.
- **14 testes de navegador com Playwright**, mais 1 pulado, em 3 perfis: Chromium 1280×800, Chromium 390×844 (iPhone) e **WebKit emulando iPhone 15**.
  - O MediaPipe real detecta as 2 mãos com 21 pontos e `worldLandmarks` em todos os perfis.
  - Câmera simulada com foto real → pipeline completo → esqueleto desenhado. Só no Chromium: o WebKit do Windows não tem API de câmera, e esse é o teste pulado.
  - Gestos injetados no pipeline real: clique em alvo, arrastar e soltar, menu por gesto, mover janela, redimensionar janela com duas mãos, escalar o cubo com duas mãos.
  - Modo estéreo liga e desliga, e o IPD ajusta.
  - O layout cabe na tela, sem estouro horizontal.
- **Desempenho medido no Chrome do PC com a RTX 5060** (WebGL via D3D11): inferência de **13,8 ms** por quadro, rastreamento a 28 Hz (limitado pela câmera simulada de cerca de 30 fps) e render a 60 fps.
- **Achado no WebKit:** com o backend **GPU**, o MediaPipe encontrou só **1 das 2 mãos** em todos os quadros. Com **CPU** encontrou as 2, em cerca de 52 ms por quadro no WebKit do Windows. Por isso o padrão em navegadores WebKit (todos os do iPhone) é **CPU**. Dá para trocar em Menu → Backend.

### O que NÃO foi testado (depende de você)

- **iPhone real**: Safari, câmera traseira, desempenho, GPU vs. CPU no aparelho.
- **Mão real**: os limiares da pinça foram calibrados com dados sintéticos. Ajuste com − / + no Laboratório.
- Rótulo esquerda/direita: a documentação do MediaPipe 1.2.3 diz que vem do ponto de vista da pessoa com imagem não espelhada, que é o que o app envia. Não foi conferido com mão real.
- Latência total até a imagem na tela (glass-to-glass): software não mede isso; precisa de uma câmera de alta velocidade filmando a tela.

## 4. Limitações reais

- **Safari no iPhone:**
  - Sem WebXR, sem LiDAR ou profundidade, sem ancoragem 6DoF.
  - Sem Fullscreen API em páginas (use a Tela de Início).
  - A câmera pausa quando o app vai para segundo plano; o app retoma ao voltar.
  - O contexto WebGL pode se perder ao voltar do segundo plano (issue #5122 do MediaPipe): recarregue a página.
  - "Captura → resultado" aparece como "n/d" porque o Safari não informa `captureTime`. Nesse caso o chip de latência mostra o tempo de inferência.
- **Certificado autoassinado:** o aviso aparece na primeira vez e a cada renovação, a cada 30 dias.
- **Rede:** o Wi-Fi deste PC está como **Pública**. Criei a regra de firewall `Glass AR (HTTPS 8443, rede local)`, que libera só a porta TCP 8443 e só para a sub-rede local. Redes com **isolamento de clientes** (comuns em redes corporativas, de condomínio ou de convidados) bloqueiam o iPhone mesmo assim. Nesse caso, use um hotspot ou o roteador de casa.
- **Estéreo experimental:**
  - Sem correção de distorção da lente ou combinador, sem FOV por olho e sem alinhamento câmera↔olho.
  - Mostra o cubo e os pontos das mãos em 3D. As janelas 2D não aparecem no estéreo.
  - A interação continua no espaço da câmera, não da óptica.
- **Profundidade das mãos:** relativa e estimada (`z` do MediaPipe), não métrica.

## 5. Arquitetura

```
câmera (getUserMedia) ─► vision.js (MediaPipe, 1 detecção por quadro via requestVideoFrameCallback)
        └─► main.processHands(resultado, t) ◄── outras fontes (app nativo/ARKit, testes, JARVIS)
              ├─► gestures.js  (puro: suavização, pinça, identidade)  ─► eventos down/move/up/cancel
              ├─► pointer.js   (PointerEvents reais no DOM)  ─► ui.js / manip.js / scene.js
              ├─► overlay.js   (esqueleto + cursores)
              └─► bus.js       ('hands', 'gesture', 'status')  ─► integrações futuras
```

Como os gestos viram `PointerEvent`s comuns, qualquer componente novo funciona com mão, toque e mouse sem código extra.

## 6. Próximas etapas rumo ao headset físico

**A. Validar no iPhone (custo zero)**
1. Abra `https://<IP do PC>:8443` e teste. No painel Status, anote o Hz do rastreamento e a inferência com CPU e com GPU (Menu → Backend). Confira se a GPU acha as duas mãos.
2. Calibre a pinça no Laboratório e me passe o valor que funcionou melhor, para virar o padrão.
3. Confira se o seu iPhone tem LiDAR (modelos Pro a partir do 12 Pro). Isso define o caminho C.

**B. Visor impresso na Bambu A1 (custo: filamento e um combinador)**

4. Imprima um suporte no estilo HoloKit: o celular fica deitado e a tela reflete num combinador semitransparente à frente dos olhos. Use as medidas de `DeviceProfile.cs` do HoloKit (MIT) como ponto de partida. A mecânica do North Star (Apache-2.0) serve de referência. Um acrílico transparente de 2 a 3 mm já funciona como combinador fraco para os primeiros testes.
5. Complete a calibração no modo estéreo:
   - espelhamento da imagem (a reflexão inverte);
   - deslocamento vertical e horizontal por olho;
   - FOV;
   - distorção por shader;
   - perfil salvo por aparelho.

**C. AR espacial de verdade (exige app nativo)**

6. 6DoF, ancoragem, oclusão e LiDAR só existem com ARKit nativo. Sem Mac, há duas opções: Unity Build Automation (nuvem) com o HoloKit Unity SDK (MIT, que já traz estéreo, ARKit e mãos), ou um Mac emprestado ou na nuvem. Para instalar no próprio iPhone, uma conta Apple gratuita basta para builds de 7 dias via Xcode. TestFlight exige o programa pago.
7. Ponte entre o app nativo e esta interface: o app envia pose 6DoF e mãos 3D por WebSocket para `glass.processHands`, ou carrega a interface num WKWebView. Assim a UI deste protótipo é reaproveitada.

**D. ESP32, JARVIS e controle do PC**

8. ESP32 como botão de clique físico, IMU extra ou retorno tátil no pulso. Atenção: o Safari do iPhone **não tem Web Bluetooth**. Use Wi-Fi (WebSocket ESP32 → PC → página) ou BLE só a partir do app nativo.
9. JARVIS no PC: a RTX 5060 roda localmente reconhecimento de voz e um LLM. A página envia os eventos do `bus` por WebSocket.
10. Controle do computador por gestos: um pequeno serviço local no Windows recebe os eventos `gesture` e move ou clica o mouse do sistema. Ele precisa de autenticação, porque controla o PC.

## 7. Atualização de 13/12/2026: Glass para Windows e headset na placa de vídeo

**Programa de Windows** (`desktop/`, Electron 42.11.18, que inclui as correções de segurança da 42.11.16):
- **Execução:** `app-windows/Glass/Glass.exe` roda sem Node instalado e é aberto pelos atalhos **Glass** da Área de Trabalho e do Menu Iniciar.
- **Servidor:** o próprio programa serve o app (`desktop/servidor.js`). Não depende do Vite, bloqueia leitura fora da pasta do build e reaproveita o certificado que o celular já aceitou.
- **Uso no dia a dia:** fica na bandeja, tem a opção "Iniciar com o Windows" e compartilha a tela sem a janela de escolha.
- **Por que o 42 e não o mais novo:** a versão mais nova do Electron exige Node 22 para instalar. O `scripts/instalar-electron.mjs` baixa o binário oficial e confere o SHA-256.

**Headset desenhado na GPU, no estilo Air Link:**
- **Fluxo:** o celular manda a orientação da cabeça (3DoF) e o estado da cena. A janela oculta `render.html` desenha o quadro estéreo na resolução nativa do iPhone 15 Pro, com o monitor virtual vindo da captura da tela sem compressão intermediária, e devolve vídeo H.264 por WebRTC.
- **Sem o PC:** se não chegar quadro por 0,5 s, o celular volta a desenhar sozinho.

| Medida (rede local, celular simulado) | Resultado |
|---|---|
| Codec / resolução / taxa no envio | H.264, 2556×1178, **58 quadros/s**, sem limitação de CPU ou de banda |
| Antes (VP8, padrão do WebRTC) | ~15 quadros/s, porque é codificado na CPU |
| Placa usada | NVIDIA GeForce RTX 5060 (via ANGLE/D3D11) |

**Ainda não medido no iPhone real:**
- latência entre o giro da cabeça e a imagem;
- nitidez do texto;
- aquecimento do aparelho.

O Chromium não expõe se o codificador é o NVENC. A taxa de 58 quadros/s nessa resolução, sem limitação de CPU, é forte indício de hardware, mas não é confirmação.

## 8. Atualização de 13/12/2026 (tarde): Glass OS no celular, sem depender do PC

Pedido: um "sistema" próprio nos óculos, que roda no celular e só chama o PC quando você quer, em app React Native (Expo) e não no navegador. A direção de produto acrescentou:
- início com apps locais e dock recuperável;
- janelas com barra para mover e cantos para redimensionar;
- destaque de alvo e toque alternativo;
- layout salvo;
- comando para trazer tudo à frente;
- modo cinema;
- centro inicial 5° abaixo dos olhos;
- campo de visão real;
- 3DoF explícito.

### O que já existia e foi reaproveitado
- Rastreamento das mãos (MediaPipe), motor de gestos com pinça, ponte mão → ponteiro e manipulação por 1 ou 2 ponteiros.
- Estéreo físico do HoloKit (`headset.js` e `optica.json`), sensores de orientação com predição e recentralização por pinça dupla.
- Pareamento por QR, controle do mouse, tela do PC por WebRTC e Glass para Windows.

### O que foi implementado
- **Glass OS** (`src/os.js` e `src/apps.js`):
  - **Janelas espaciais** em esfera ao redor da cabeça, sempre de frente para você.
    - A barra de baixo move, os cantos de baixo redimensionam, ✕ fecha e ⛶ liga o modo cinema.
    - O conteúdo só recebe cliques.
    - O destaque acende sob o ponteiro, inclusive nos botões dentro dos apps.
  - **Ponteiros:**
    - no headset, o olhar (mira) com pinça, ou toque na tela como alternativa;
    - com o celular na mão, toque, mouse ou indicador.
  - **Posição e tamanho:**
    - o centro inicial fica 5° abaixo dos olhos;
    - o tamanho padrão é 60% do campo de visão real (óptica do headset ou câmera), no máximo 40° × 24°;
    - o app aberto pelo dock aparece onde você olha;
    - o layout inicial é lado a lado.
  - **Dock:** fica 22° abaixo dos olhos e segue o rumo da cabeça com folga de 35°, por isso sempre é recuperável.
  - **Comandos:**
    - *À frente* gira o conjunto até a cabeça, mantendo as posições relativas;
    - *Centralizar* faz a frente nova levar o layout junto;
    - o *modo cinema* deixa a janela na linha dos olhos com o mundo escurecido e, ao sair, volta exatamente ao layout anterior.
  - **Layout e mundo** ficam salvos no aparelho.
  - **Animações** dependem do tempo, não da taxa de quadros.
- **Apps locais (offline):** Relógio com cronômetro, Calculadora sem `eval`, Notas (com teclado do celular), Mundos, PC e Sistema.
  - O Sistema mostra 3DoF ou 0DoF de forma explícita, o campo de visão usado e os quadros/s, e tem os comandos.
- **Mundos:** 6 panoramas 360° CC0 do Poly Haven, escolhidos entre os mais baixados e reduzidos para 4096×2048.
  - Para 3DoF, panorama é o formato certo, porque sem posição da cabeça não há paralaxe.
- **Janelas individuais do Windows:**
  - o Glass para Windows lista as janelas abertas (com miniatura);
  - o celular pede as que quer e cada uma é capturada sozinha (funciona atrás de outras janelas);
  - todas vão como vídeos separados numa conexão WebRTC, cada uma uma janela solta no mundo.
- **App Expo** (`glass-os/`, SDK 58, Expo Go):
  - tela cheia real, tela sempre acesa, trava na horizontal no headset e leitor de QR nativo para parear com o PC;
  - o motor (o app web) vai embutido num WebView `http://localhost`, que é um contexto seguro: câmera, sensores e WebRTC funcionam sem certificado;
  - o modelo das mãos, o wasm e os mundos vão dentro do app, pela ponte e em pedaços, e ficam em cache.
  - O PC atende o app na porta 8442 (HTTP na rede local, CORS só para a origem do app), com regra de firewall `LocalSubnet`.
- **Tampa do modo VR** (`hardware/tampa_vr.py` e `.3mf`):
  - bloqueia a luz da frente e de baixo do vidro;
  - não cobre a câmera;
  - 1 h 53 min, 52 g;
  - o script verifica as folgas (também nas quinas), o encaixe deslizando de frente e os raios de luz.

### Testes
- Unitários (`npm test`, 22):
  - geometria do Glass OS: 5°, FOV real, à frente, lado a lado e cinema;
  - calculadora;
  - fontes pedidas pelo celular (lixo descartado);
  - rota da lista de janelas (só com código).
- Navegador (Playwright), no Glass OS sem PC:
  - início com duas janelas e 0DoF explícito;
  - abrir app pelo dock e clicar no conteúdo (7 + 8 = 15);
  - destaque da barra;
  - mover sem clicar no conteúdo e redimensionar pelo canto;
  - cinema e volta idêntica;
  - giro de 90° com 3DoF, *À frente* mantendo as posições relativas e *Centralizar*;
  - mundo e reabrir com layout e mundo iguais.
- Motor do app sem internet e sem PC:
  - com toda a rede bloqueada, mãos, janelas e mundo vêm pela ponte simulada;
  - ao reabrir, vem tudo do cache, sem usar a ponte.
- Expo:
  - `expo export --platform ios` empacota o bundle Hermes de 3,2 MB com os 9 arquivos;
  - `expo-doctor` passa em 20/20 checagens.

### Pendente (precisa do iPhone ou do headset)
- Abrir no Expo Go do iPhone 15 Pro.
- Confirmar no WKWebView:
  - câmera (`getUserMedia` em `http://localhost`);
  - pedido de permissão dos sensores;
  - Cache Storage;
  - vídeo das janelas do PC como textura.
- Medir os quadros/s com o Glass OS e um mundo no celular.
- No headset real:
  - alinhar a mira do olhar com a óptica;
  - conferir o conforto do dock a 22° e o tamanho das janelas;
  - testar o encaixe da tampa (folga de 0,3 mm).
- Janelas do Windows no Glass.exe real com o celular: listar, abrir duas ao mesmo tempo, medir a latência.
- **Abrir sem o PC desde o primeiro toque:** em modo de desenvolvimento o Expo Go carrega o código do PC. Isso exige `eas update` (login Expo seu) ou um app próprio.

## 9. Verificação automática e correções do QA (13/12/2026, fim da manhã)

Regra nova: a cada entrega rodo `npm run verificar` (`scripts/verificar.mjs`), corrijo e repito. O resumo separa **SIMULAÇÃO** de **HARDWARE**.

### Corrigido a partir dos testes do QA espacial (`qa-espacial/`)
Todos os testes do QA passam agora (0 falhas).
- **F1:** a mão que entra ou volta já em pinça não clica, porque a pinça só arma depois de ver a mão aberta.
- **F2:** ação cancelada, como mão perdida, não entrega o item arrastado.
- **F3:** arrastar ou redimensionar não vira clique no botão embaixo.
- **F4 e F5:** a janela 2D nunca sai da tela de forma irrecuperável (a barra fica sempre alcançável), e reabrir pelo menu volta à posição padrão.
- **F6:** a linha de status não bloqueia a pinça.
- **F8:** se a câmera congela no meio de uma pinça, o botão do mouse do PC é solto em cerca de 0,3 s. O vigia se adapta a aparelhos lentos.
- **F9:** um "soltar" perdido na rede é reenviado.
- **F10:** quando a mão passa a controlar o PC ou o headset, o que ela segurava na tela é cancelado.
- **F11:** a marca "controlando o PC" não pisca mais sozinha.

### Outros problemas que os testes revelaram
- **Ângulo da tela incoerente:** num dos motores (WebKit), em retrato, a câmera girava de lado. Corrigido.
- **Predição da cabeça:** podia disparar com leituras velhas do sensor. Agora tem limite de 720°/s.
- **Queda do PC:** com o PC caindo no meio do vídeo, a janela volta a "Aguardando o PC…" e se recupera sozinha.
- **Reprojeção:** um quadro com o número ilegível agora usa a última pose conhecida.

### Testes novos do app (`tests/glass-os.spec.js`, motor do Expo, entradas simuladas)
Rede bloqueada; ponte nativa e PC simulados.
- Abrir sem internet e sem PC e reabrir do cache.
- Layout salvo (mover, ampliar, cinema e reabrir).
- Parear pelo QR, PC cair e voltar sozinho com o mesmo código, e código trocado.
- Recentralizar (giro de 90°, pinça dupla) e travar na horizontal no headset.
- Também: `glass-os/tests/ponte.test.mjs` (leitura do QR e envio de arquivos em pedaços) e a validação do bundle iOS (`expo export` e `expo-doctor`).

## 10. Autodiagnóstico no celular (13/12/2026)

O app opcional **🩺 Diagnóstico** antecipa os testes físicos sem PC. Ele reaproveita o layout físico do headset (`headset.js` e `optica.json`), o laço real de desenho, a estrutura de apps do Glass OS e o nome da GPU (`src/gpu.js`, que agora também é usado pelo `render.js`).

### O que ele faz
- **Padrão estéreo:** centro de cada olho, com círculos de 5 e 10 mm e a distância entre os centros.
- **Régua de 64 mm na escala de 460 ppi:** a conferência com uma régua de verdade é registrada como medição do usuário.
- **Fluidez:** mede os quadros reais da cena atual por tempo limitado (10 s): qps, p50/p95/p99, pior quadro e engasgos (quadros acima de 1,5× a mediana, ou seja, que perderam um refresh).
- **Sensores:** frequência real do giroscópio, se há pedido de permissão, 3DoF ou 0DoF, ajustes da câmera (sem ler quadros), mãos em Hz, contexto seguro, WebRTC, cache e tela sempre acesa.
- **Relatório local:** os últimos 10, com as seções **MEDIDO** e **SIMULADO**. Também registra a cena testada (janelas, mundo, headset).
- **Cancelamento** a qualquer momento: o relatório fica marcado e sem números.
- **Sem imagens e sem temperatura:** nenhuma imagem é lida nem gravada. A temperatura não é medida nem deduzida do FPS.

### Testes
- **Unitários** (`tests/diagnostico.test.js`):
  - percentis e engasgos;
  - classificação simulado × medido;
  - limite de relatórios;
  - régua de 64 mm e centros dos olhos na geometria do iPhone 15 Pro.
- **App** (`tests/glass-os.spec.js`, offline e sem PC):
  - padrão e régua;
  - fluidez com p95 e giroscópio sintético, tudo marcado como simulado;
  - cancelamento pelo botão;
  - o relatório sobrevive a reabrir o app;
  - um espião confirma que nenhum quadro da câmera é desenhado em canvas.
