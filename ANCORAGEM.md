# Telas no lugar: Fixa, Acompanhar e referência do cômodo

Data: 14/12/2026. Esta nota descreve o que o Glass faz hoje no Expo Go, o que é aproximação e o que precisaria de ARKit.

## O problema

O motor (`src/main.js`, `src/os.js`) só sabe para onde a cabeça aponta: são os sensores de orientação do celular (3DoF).
Ele não sabe onde a cabeça está. Cada janela é guardada como rumo, inclinação e distância em volta da cabeça.

Por isso, ao sair do cômodo e voltar, as janelas vêm junto. Guardar rumo e inclinação não resolve: andar não muda nenhum dos dois.

## 1. Fixa × Acompanhar (por janela, qualquer janela)

O botão ◎ fica na barra de baixo de toda janela, ao lado de ✕ e ⛶. Vale para apps do Glass, a Tela do PC e janelas do Windows, sem tratamento especial para vídeo.

- **Fixa** (padrão, ícone de percevejo): a janela fica parada no mundo quando você gira a cabeça. Sem a referência do cômodo, isso é só giro (3DoF): andar leva as janelas junto.
- **Acompanhar** (ícone aceso em azul): a janela fica na sua vista.
  - **Ao ligar:** ela vai para fora do centro, onde fica a mira. Vai para o lado ou para baixo do centro, o que deixar a janela maior.
  - **Tamanho:** fica inteira à vista, com a barra e os botões. O tamanho guardado não muda. Se não couber, só o desenho encolhe.
  - **Microgiros:** a zona morta é de 6°, então o tremor da cabeça não a mexe.
  - **Giro grande:** ela volta ao lugar dela suavemente (suavização por tempo, igual em 30 ou 120 qps).
  - **Giro brusco:** um limite rígido mantém a janela inteira dentro do que os dois olhos veem. No headset, essa área é a interseção dos frustos dos olhos, com margem.
  - **Olhar para ela:** virar a cabeça na direção dela não a faz fugir. Com a mira sobre ela, a janela espera.
  - **Mudar o lugar:** arraste a barra com toque, mouse, indicador ou pinça.
    - Com a mira da cabeça, o lugar anda junto com o giro da cabeça.
    - Os cantos ampliam, e a janela fica parada no mundo enquanto você segura.
  - **Na frente das fixas:** ela fica 5 cm mais perto que as fixas, para ficar por cima delas e receber o toque.
- **Desligar:** a janela volta exatamente à posição fixa de antes. Com a referência do cômodo, volta ao mesmo lugar do cômodo.
- **Fica guardado no aparelho:** o modo, o lugar na vista e a posição fixa original.
- **Cinema:** a janela de cinema fica parada à frente. Ao sair, volta a acompanhar.
- **Recentralizar:** as fixas vêm para a frente. As que acompanham continuam no lugar delas na vista. A posição fixa original delas gira junto com as outras.
- **Menu da palma:** o app escolhido abre onde você olha. As janelas que acompanham não empurram as novas.
- **Render pelo PC** (experimental): o celular manda a pose em que desenha a Tela do PC (lugar e escala), e o `render.html` desenha igual.
  - O `Glass.exe` em uso é o pacote antigo e ainda não aplica essa pose.
  - Para atualizar, feche o Glass e rode `npm run empacotar`.
  - Não foi feito agora para não derrubar o programa em uso.

Código: `src/acompanhar.js` (puro, `tests/acompanhar.test.js`) e `src/os.js`. Testes de navegador: `tests/acompanhar.spec.js`.

## 2. Referência do cômodo (o que dá no Expo Go)

**Escolha:** uma folha com um marcador ArUco (ID 100, dicionário ARUCO_MIP_36h12), presa num lugar fixo. A câmera traseira já usada pelas mãos procura a folha; não abre outra câmera.

- **Folha:** `public/referencia/folha-a4.svg`, gerada por `node scripts/folha-referencia.mjs`.
  - Imprima em papel comum, em tamanho real (100%). O quadrado preto mede 140 mm.
  - Não precisa de impressão 3D.
  - Alternativa: mostre `public/referencia/index.html` num monitor ou TV que não sai do lugar. Depois meça o quadrado preto com uma régua e digite o lado em **Mais → Cômodo**.
- **Detector:** o `js-aruco2` (MIT) já estava no projeto, em `public/controles`. Roda até ~8 vezes por segundo, no próprio motor, só com a referência ligada.
- **Posição da folha:** sai do centro (diagonais) e do tamanho aparente. Isso é estável.
- **Giro da cabeça:** vem sempre dos sensores. A normal crua do POSIT não é aplicada às janelas (de frente, ele confunde +θ com −θ).
- **Rumo do cômodo:** só é medido numa sessão nova (app reaberto), para reencontrar o lugar.
  - É estimado com a gravidade dos sensores e a perspectiva dos 4 cantos (busca 1-D).
  - Usa a mediana de 8 quadros, filtro de saltos e ignora medidas durante giros rápidos (> 30°/s).
- **Estados claros** (chip no topo, linha do app Sistema, aviso 3D no headset):

| Estado | Chip | O que acontece |
|---|---|---|
| procurando | Cômodo … | Ainda não viu a folha nesta sessão. Numa sessão nova, chegue a ~1 m dela. |
| presa | Cômodo ✓ | Vendo a folha: as telas fixas ficam presas ao cômodo. Andar move a posição delas. |
| perdida | Cômodo: só giro | Folha fora de vista: posição parada, só o giro (3DoF). |

Ao ver a folha de novo, as telas voltam ao lugar do cômodo (relocalização).

- **Âncoras:** cada janela fixa guarda onde está em relação à folha. Arrastar, Trazer à frente ou Centralizar atualizam esse lugar.
- **Esquecer posições no cômodo:** use quando mudar a folha de lugar.
- **Calibrar a 1 m da folha:** mede a focal da câmera com a folha a 1 m (meça). O padrão supõe ~68° no lado maior do vídeo.

### Limites (não é fixação física de verdade)

- **Entre uma vista e outra da folha a posição não é rastreada.** Andar sem ver a folha leva as janelas junto (3DoF) até ela aparecer de novo.
- **Precisão** (simulação, `tests/sala.test.js`, ±0,5 px nos cantos):
  - Andando com a folha à vista: ~1,5° e ~5 cm.
  - Sessão nova: 0,8° no caso testado.
  - No aparelho entram lente, foco, desfoque de movimento, luz e o atraso câmera × sensores. **Não medido no iPhone.**
- **Tamanho:** a folha de 140 mm é detectada até ~2–2,5 m (≥ 24–32 px no quadro de 640 px). Mais longe, use uma tela grande e informe o lado.
- **Folha deitada ou torta:** o rumo assume a folha em pé com o topo nivelado, ou deitada numa mesa.
- **Uma folha só:** o rumo do cômodo depende dela. Movê-la desloca todas as telas.
- **Distância e olhos:** a câmera fica a alguns centímetros dos olhos e isso não é compensado. As janelas continuam sempre de frente para você (billboard), mesmo presas ao cômodo.

## 3. Ancoragem física real (ARKit) — dependência exata

O caminho de verdade no iPhone é o ARKit, como no exemplo oficial da Apple [Saving and Loading World Data](https://developer.apple.com/documentation/arkit/saving-and-loading-world-data):

- uma `ARSession` com `ARWorldTrackingConfiguration` dá a pose 6DoF da cabeça;
- cada janela vira um `ARAnchor` (nome = id da janela);
- quando `ARFrame.worldMappingStatus` estiver `.mapped`, salva-se o `ARWorldMap` (`session.getCurrentWorldMap`), arquivado com `NSKeyedArchiver` num arquivo do app;
- ao voltar, roda-se a sessão com `configuration.initialWorldMap = mapa`;
- as janelas só são restauradas depois que `camera.trackingState` voltar a `.normal` (relocalizado). Antes disso, o estado é "procurando".

O que isso exige (por isso não foi feito agora):

1. **Código nativo novo.** Um módulo Swift (Expo Modules API ou módulo React Native) com a sessão ARKit e a ponte de poses para o motor, a 60 Hz.
   - O **Expo Go não carrega módulo nativo novo**. É preciso um *development build* próprio (`expo-dev-client`; veja https://docs.expo.dev/develop/development-builds/introduction/).
2. **Instalar o build no iPhone.**
   - Opção A: Xcode num Mac.
   - Opção B: EAS Build na nuvem, com assinatura da Apple.
   - As duas pedem uma conta de desenvolvedor Apple; para distribuição, o Apple Developer Program é pago. Não há compra nem publicação feitas aqui.
3. **Câmera exclusiva.** Com a `ARSession` rodando, o ARKit usa a câmera. O `getUserMedia` do WebView (mãos com MediaPipe) não roda junto. Seria preciso uma destas saídas:
   - mandar os quadros do ARKit (`capturedImage`) ao motor;
   - trocar as mãos por Vision/ARKit nativo.
   - Isso é uma mudança de arquitetura do motor.
4. **Motor 6DoF.** As janelas viram posições no mundo, não mais rumo/inclinação/distância em volta da cabeça. A cena passa a mover a câmera com a pose do ARKit.

Enquanto isso não existir, a folha de referência é a melhor alternativa verificável no Expo Go atual. Ela é apresentada como aproximação, com os estados acima, e nunca como fixação física real.

## Como validar no iPhone (sentado, com segurança)

O VR Box é fechado: você não vê o cômodo. **Faça tudo sentado**, sem andar de headset. Para "andar", use o celular na mão (sem o VR Box) ou role a cadeira com cuidado.

1. **Atualizar:** no PC, rode `npm run motor`. Com o Expo aberto, recarregue o Glass no Expo Go.
2. **Acompanhar** (celular na mão, depois no headset):
   - Abra o Relógio e o Sistema. Toque no ◎ do Relógio: ele vai para o lado ou para baixo e o botão acende.
   - Gire o corpo devagar: o Relógio vem junto e o Sistema fica.
   - Faça um giro rápido: o Relógio não pode sumir.
   - Toque no ◎ de novo: ele volta exatamente para onde estava.
   - Inverta: Sistema acompanhando, Relógio fixo.
   - Feche e reabra o app: os modos voltam iguais.
   - Repita com a Tela do PC ou uma janela do Windows.
   - No headset, com a mira e a pinça: o ◎ responde, a janela fica inteira na vista e não tapa a mira.
3. **Referência do cômodo:**
   - Imprima a folha. Confira os 50 mm da régua e os 140 mm do quadrado.
   - Prenda a folha reta numa parede, à altura dos olhos sentado, a ~1–1,5 m da cadeira.
   - Em **Mais → Cômodo**, ligue **Referência do cômodo**. O chip mostra "Cômodo …".
   - Olhe para a folha: deve mudar para "Cômodo ✓".
   - Em **Sistema → Detalhes**, confira "folha a X m" com uma trena. Se errar mais de ~5%, use **Calibrar a 1 m da folha**.
   - Com o celular na mão, chegue 30–50 cm mais perto da folha: as janelas fixas devem chegar mais perto, como objetos parados.
   - Vire para longe da folha: o chip mostra "Cômodo: só giro".
   - Volte a olhar para ela: "Cômodo ✓" e as janelas voltam ao lugar.
   - Feche o app, reabra, fique a ~1 m da folha: as janelas devem voltar ao mesmo lugar do cômodo. Anote o erro em graus ou centímetros.
