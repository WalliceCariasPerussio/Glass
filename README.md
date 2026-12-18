# Glass AR — protótipo web de AR com rastreamento de mãos

Interface estilo HUD sobre a câmera, controlada por gestos (MediaPipe + Three.js). Roda no navegador do iPhone (Safari) e no Chrome do Windows, sem app, sem Mac e sem APIs pagas. Todo o processamento é local.

## Iniciar

**Glass para Windows (recomendado):** abra o atalho **Glass**, na Área de Trabalho ou no Menu Iniciar. O programa:

- sobe o servidor e abre a página do PC com o QR;
- fica perto do relógio do Windows: fechar a janela só esconde, e para sair use o ícone → **Sair do Glass**;
- no ícone também há a opção **Iniciar com o Windows**;
- usa a placa de vídeo para desenhar o modo 👓 Headset do celular. Se o PC não estiver disponível, o celular desenha sozinho.

No iPhone, na mesma rede Wi-Fi, escaneie o QR da janela do Glass. Na primeira vez, o navegador avisa que a conexão não é particular (o certificado é local): toque em **Mostrar Detalhes → visitar este site**.

Se o Windows mostrar "Alerta de Segurança do Windows" para o Glass ou o Electron, clique em **Permitir acesso**. **Não clique em Cancelar**: isso bloqueia o acesso do celular.

**Atualizar o programa depois de mudar o código:** `npm run empacotar`, que gera `app-windows/Glass/Glass.exe`. Os atalhos continuam valendo.

**Desenvolvimento:** `iniciar.bat` ou `npm run app` (Electron a partir do projeto), ou `npm start` (só o servidor, pelo navegador).

## Glass OS (app Expo no iPhone, roda sem o PC)

O "sistema" dos óculos roda inteiro no celular. O PC é opcional: serve para trazer janelas do Windows quando você quiser.

**Abrir no iPhone (Expo Go):**
1. Instale o **Expo Go** pela App Store.
2. No PC, uma vez por mudança de código: `npm run motor`. Isso gera o motor embutido e os arquivos do app em `glass-os/`.
3. Inicie o servidor do app: `cd glass-os`, depois `npx expo start`. Precisa do Node 22; o portátil está em `.ferramentas/node22`.
4. Escaneie com a câmera do iPhone o QR que aparece no terminal (ou o de `glass-os/abrir-no-iphone.html`). Abre no Expo Go.

**O que tem:**
- **Início:** Relógio e Sistema abertos lado a lado. O centro fica 5° abaixo da linha dos olhos (recomendação do Android XR).
- **Visual (inspirado no visionOS):** janelas de vidro fosco com cantos redondos, borda de luz e sombra suave. O vidro mostra o mundo atrás, borrado e escurecido, para o texto branco ficar legível sobre neve e sobre noite. Os ícones são de um traço só, iguais na tela e no espaço. Ao apontar, o alvo acende de leve; na pinça, o botão afunda; ao abrir, a janela cresce em ~0,2 s.
- **Dock único:** um vidro flutuante embaixo da tela, com os apps (Relógio com cronômetro, Calculadora, Notas, Mundos, PC, Sistema, Diagnóstico), **Mouse do PC**, **Tela do PC**, **Headset** e **Mais**.
  - **Mais** abre, sob demanda, os controles secundários: código do PC, mãos e cubo, **Trazer tudo à frente**, janelas de teste e opções avançadas.
  - Com o celular em pé ou deitado na mão, os apps ficam no painel do botão **Apps**, para o dock caber na tela.
  - **No headset** (onde a tela não está à mão) o dock é 3D: fica a 22° abaixo dos olhos, com os mesmos apps e **À frente**, e acompanha o rumo da cabeça quando você vira mais de 35°. Basta olhar para baixo.
- **Janelas (como no Vision Pro):**
  - **barra de baixo:** pinça e arraste para mover;
  - **cantos de baixo:** redimensionar;
  - **✕:** fechar;
  - **⛶:** modo cinema;
  - **◎ Fixa/Acompanhar:** fixa (padrão) fica parada no mundo; acompanhando, a janela fica na sua vista, num canto e sem tapar a mira, inteira à vista. Microgiros não a mexem e giros bruscos não a tiram da vista. Arraste a barra para mudar o lugar; tocar de novo volta à posição fixa de antes. Vale para qualquer janela (apps, Tela do PC, janelas do Windows) e fica guardado. Detalhes em `ANCORAGEM.md`.
  - O conteúdo só recebe cliques.
  - O alvo sob o ponteiro acende antes da pinça.
  - O app aberto pelo dock aparece onde você olha.
- **Ponteiro:**
  - **No headset, por padrão**, use a mira no centro da visão e a pinça. Tocar na tela também funciona como pinça.
  - **VR Box com duas mãos (experimental)** — antes de vestir, libere a câmera traseira, selecione o perfil VR direto e abra **Mais → Mãos**. Deixe **Pinça: clica**, toque em **Mira no headset: cabeça** para trocar para **indicadores** e confira se há duas mãos rastreadas em **Avançado**. A escolha da mira fica salva. Ao desligar a pinça, volta a valer a mira da cabeça.
  - Mostre as mãos abertas. Os anéis azul e laranja seguem os indicadores e ficam verdes durante a pinça. Para clicar, pince e solte no mesmo alvo. Para mover, pince a barra inferior e arraste. Para ampliar ou reduzir, pince com os dois indicadores em pontos separados da mesma janela e afaste ou aproxime as mãos. Soltar uma mão ou perder seu rastreamento encerra o redimensionamento. Abra ambas antes do próximo gesto.
  - A câmera precisa enxergar os dedos. Cada indicador controla uma direção na cena, sem medir a profundidade real da mão. A precisão e o encaixe da câmera ainda precisam de validação no iPhone dentro do visor. Teste sentado, com boa luz.
  - **Menu de apps na palma (headset, sem controles):**
    - **Abrir:** mostre a **palma esquerda aberta, virada para o rosto**, por cerca de meio segundo. Aparece junto à palma um botão com o ícone de apps, e o anel em volta dele enche. Quando o anel fica verde, **pince com essa mão**: o menu de apps vem para a sua frente, um pouco abaixo dos olhos e acima do dock.
    - **Escolher:** aponte para um app (mira ou indicador) e confirme como sempre. O app abre onde você olha e o menu recolhe.
    - **Fechar:** repita o gesto.
    - **Dock:** continua no lugar e acessível.
    - **Proteções:**
      - Só a palma esquerda aberta e virada para o rosto conta: dorso, punho, mão de lado e a mão direita não fazem nada.
      - Uma pinça antes do anel ficar verde zera o anel.
      - Uma pinça abre ou fecha uma vez só; para repetir, abra a mão e mostre a palma de novo.
      - A pinça usada pela palma não clica em nada nem chega ao PC.
      - O fundo do menu segura o clique: nada passa para a janela atrás.
      - O gesto não começa enquanto outra mão arrasta ou amplia, enquanto uma janela está sendo movida, nem com o mouse do PC ligado.
      - Pinça das duas mãos ao mesmo tempo continua sendo **Centralizar**.
      - Perder a mão no rastreamento cancela o botão.
    - **Desligar:** **Mais → Mãos → Menu na palma**. A escolha fica salva.
  - **Com o celular na mão:** o indicador, o toque ou o mouse.
- **Modo cinema:** uma janela grande na linha dos olhos, com o mundo escurecido. O ⛶ volta exatamente ao layout anterior.
- **À frente:** traz todas as janelas para onde você olha, mantendo as posições entre elas.
- **Centralizar:**
  - Use **Sistema → Centralizar**. Na mira da cabeça também funciona pinçar com as duas mãos por 1 s. Na mira dos indicadores o gesto fica reservado ao redimensionamento.
  - O que faz: a direção de agora vira a frente e o layout vem junto.
- **Mundos:** 6 panoramas 360° (Poly Haven, licença CC0): Via Láctea, Cidade à noite, Lareira, Pôr do sol, Praia, Montanhas. Ou "Realidade", sem mundo.
  - Com a tampa `hardware/tampa_vr.3mf` no headset, o mundo aparece cheio, como num Quest.
- **Layout salvo no celular:** ao reabrir, as janelas, as posições e o mundo voltam iguais.
- **Rastreamento explícito:** o canto da tela e o app Sistema mostram **3DoF** (só rotação, sem posição) ou **0DoF** (sem sensores). Os números técnicos (campo de visão, qps, Hz das mãos) ficam em **Sistema → Detalhes**.
- **🩺 Diagnóstico (no próprio celular, sem PC, opcional):**
  - **Padrão e régua 64 mm:** centros dos olhos com círculos de 5 e 10 mm e uma régua de 64 mm. Encoste uma régua de verdade na tela para conferir a escala; no headset, os dois centros devem se fundir num só.
  - **Rodar (12 s):** lê os sensores (2 s) e mede a fluidez da cena real (10 s): qps, tempo de quadro p50/p95/p99 e engasgos.
  - **Cancelar** a qualquer momento.
  - **Relatório:** fica só no aparelho (os últimos 10) e separa **MEDIDO** de **SIMULADO**. Automação, eventos de sensor gerados por programa e GPU por software contam como simulado.
  - Nenhuma imagem é lida nem gravada. A temperatura não é medida nem deduzida do FPS.
- **Olhar e ler não acionam nada (padrão):** a mira da cabeça (centro da vista) e o indicador só **destacam**, por quanto tempo for (também ao entrar sem câmera e para quem tinha a mira antiga ligada).
  - **Confirmar sem pinça:** **Espaço** ou **Enter** (teclado ou controle Bluetooth), o botão grande **Confirmar** da tela (celular na mão) ou um toque na tela (no headset). Uma ação por aperto; tecla segurada não repete. Age no que está destacado: o dedo, se houver mão à vista; senão, a mira.
  - **Controle Bluetooth do VR Box (testado no Android, Galaxy A23 + Chrome):** pareie no celular. No headset, **A** confirma o que a mira aponta. Ele chega como clique de mouse, então a setinha do direcional não pode estar sobre a barra. **B** chega como "Voltar" do Android e **centraliza** a vista, sem sair do Glass, mesmo apertado várias vezes seguidas. **C/D** mudam o volume do celular, **@** não faz nada e o **direcional** só move a setinha do mouse do Android. No iPhone o controle só funciona como mouse: precisa do AssistiveTouch e só o clique chega (não testado).
  - **Duas etapas (opcional, sem acessório):** **Mais → Confirmar: duas etapas**. Ao focar um controle do Glass por 0,6 s, aparece um alvo **Confirmar** pequeno ao lado, fora do conteúdo. Só aciona se você levar a mira até ele e ficar estável 0,5 s. Some sozinho em 5 s e não volta no mesmo controle até a mira sair dele. Perder a mira, a mão ou o sensor cancela.
  - **Permanência (acessibilidade, escolha explícita):** **Mais → Confirmar: permanência**. Parar sobre um botão por 0,9 s (0,4 a 3 s) aciona uma vez, com um anel de progresso. Vale para a mira e para o indicador.
  - **Nunca sozinho:** nada vai ao Windows pela mira, e ações sensíveis (Notas → Limpar, Layout inicial, Mouse do PC, Escanear QR, abrir janela do Windows, respostas do 🩺, trocar a confirmação) não acionam por duas etapas nem por permanência, só por Espaço/Enter, Confirmar, toque ou pinça.
  - **Mover janelas sem pinça:** confirme a **barra** da janela (tecla, Confirmar, duas etapas ou permanência). A janela segue o ponteiro; fixe com Espaço/Enter, Confirmar ou um toque (nos modos automáticos, parando). **Cancelar** (na tela, ou acima do dock no headset) ou perder a mão ou o sensor devolve a janela ao lugar.
  - **Ligar a mira na tela única:** **Usar sem câmera** ou **Começar sem pinça** na tela inicial (também no app, sem dar a câmera), **Sistema → Mira da cabeça** ou **Mais → Mira da cabeça na tela**. No headset a mira está sempre lá. A barra do headset tem **Confirmar: …** para escolher antes de vestir. O item **Mira** do dock do headset pausa ou retoma as confirmações automáticas.
- **Pinça (opcional):** **Mais → Pinça: clica/desligada**. **Calibrar pinça** mede a mão aberta (3 s) e a pinça confortável (2 s) e só aplica um limiar pessoal se nenhum quadro da mão aberta virar clique (o padrão global não muda). **Pinça padrão** desfaz. Trava contra clique repetido: a mesma pinça trêmula no mesmo botão em menos de 0,45 s conta uma vez.
- **Retorno das mãos:** o chip no topo diz **Sem mão / 1 mão / 2 mãos / Pinça**. No headset, dois pontinhos sob a mira mostram cada mão (apagado = não vista, branco = vista, azul = pinça).
- **🩺 Diagnóstico → Mãos (25 s):** mede no próprio celular, sem imagens: Hz do rastreamento, inferência p50/p95, quadros da câmera pulados, % do tempo com a mão vista, perdas por minuto e travas da página. Compara a configuração atual com o outro backend (CPU/GPU) e com 1 mão só, e volta à de antes.
- **Funciona sem internet e sem PC:** o modelo das mãos, o wasm e os mundos vão dentro do app e ficam em cache depois da primeira abertura.

**Trazer janelas do Windows:**
1. No PC, abra o Glass para Windows.
2. No app, abra **🖥 PC → Escanear QR do PC**.
3. Escolha **Tela inteira** ou qualquer janela aberta (Orca, navegador...).
4. Cada janela vira uma janela solta no seu mundo, que você move e redimensiona como as outras. Ela pode ficar atrás de outras no Windows, mas não minimizada.

O app fala com o PC por HTTP na porta **8442** da rede local, porque o WebView do iOS recusa o certificado local. Proteções:
- a mesma permissão do QR;
- o vídeo é sempre criptografado (WebRTC);
- só a origem do app tem CORS.

**Limitações:**
- **Expo Go em modo de desenvolvimento carrega o código do PC** (servidor do Expo). Depois de aberto, tudo roda sem o PC.
  - Para abrir sem o PC desde o início: publique com `npx eas-cli update` (conta Expo grátis; o login é seu) ou gere um app próprio (exige Mac ou conta de desenvolvedor Apple).
- O rastreamento é só rotação (3DoF): andar não move o mundo.
  - **Referência do cômodo (opcional, aproximação):** imprima `public/referencia/folha-a4.svg` (folha A4, sem impressão 3D) e ligue **Mais → Cômodo → Referência do cômodo**. Vendo a folha, as janelas fixas ficam presas ao cômodo e voltam ao lugar quando você volta a vê-la. Sem vê-la, só o giro. O chip no topo mostra **Cômodo …** (procurando), **Cômodo ✓** (presa) e **Cômodo: só giro** (fora de vista).
  - Fixação física de verdade exige ARKit (build nativo fora do Expo Go). Veja `ANCORAGEM.md`.
- O Expo Go não tem visão computacional nativa. As mãos rodam no WebView (MediaPipe) dentro do app.

**Prints de comparação do visual:** `npm run prints` gera os três cenários (início, mundos, mesa) em 1440×810 em `prints-glass/depois/`. Os originais ficam na raiz de `prints-glass/`.

## Glass OS no Android com o controle do VR Box

Estas instruções valem para o app Android com o motor atualizado. No Chrome, o Android trata parte dos botões como mouse e as funções mudam.

Pareie o controle e entre no headset. Olhe para baixo para encontrar a bandeja de apps. O ícone sob a mira aumenta e os vizinhos escurecem. Um ponto abaixo do ícone indica que o app está aberto. Pare a mira por cerca de um segundo para ler a dica de uso.

| Objetivo | Como fazer |
| --- | --- |
| Abrir um app ou trazer a janela de volta | Mire no ícone e aperte **R1/A**. |
| Recuperar uma janela encoberta, inclusive do Windows | Abra **Sistema → Janelas**. Use **↑↓** para trocar de página e **R1/A** no nome da janela para trazê-la à frente. **Voltar** retorna ao painel do Sistema. |
| Acessar a parte da janela coberta pela bandeja | Aperte **R2/B** para esconder a bandeja. Para exibi-la de novo, olhe acima dela e depois para baixo. |
| Mover uma janela | Aperte **R1** sobre a barra inferior, olhe para o novo lugar e aperte **R1** de novo. **R2/B** cancela o movimento e restaura o tamanho anterior. |
| Ajustar o tamanho | Mire na janela e use **←/→**. Também funciona durante o movimento. |
| Recuperar uma janela fechada pelo × | Aperte **R2** em até 6 segundos. Se houver um menu ou modo ativo, o botão sai dele primeiro. |
| Centralizar as janelas | Sem nada pendente para desfazer, aperte **R2 duas vezes** em menos de 700 ms, sem outro comando entre os toques. |
| Percorrer a lista de janelas do PC | Mire no painel **PC** e use **↑/↓** para mudar de página. |
| Ler uma nota longa | Mire em **Notas** e use **↑/↓** ou selecione as setas ao lado do título. Para digitar, saia do headset e toque em **Editar**. |
| Usar uma transmissão do Windows | Mire no vídeo. **R1** clica, **↑/↓** rola, **←/→** ajusta a lupa e **R2** sai da lupa. |

## Verificação automática (a cada entrega)

`npm run verificar` roda, em sequência, tudo o que dá para testar sem o aparelho:
- testes unitários e a ponte do app (`glass-os/tests`);
- geometria do headset e da tampa;
- geração do motor do app;
- bundle iOS do Expo e `expo-doctor`;
- todos os testes de navegador do projeto e do app (`tests/glass-os.spec.js`: offline, layout salvo, perda de conexão com o PC, recentralização, com entradas simuladas);
- os testes do QA espacial (`qa-espacial/verificar.mjs`, quando existir).

O resumo (`.verificacao/resumo.txt`) separa **SIMULAÇÃO** (executado aqui) de **HARDWARE** (o que só o iPhone, o headset e o Windows real confirmam). Use `--rapido` para pular navegador e bundle.

## Usar com o PC (mouse por gestos e tela do PC no celular)

1. No PC, abra o **Glass** (ou https://localhost:8443/pc.html). A tela inicial é só o QR.
2. No iPhone, aponte a câmera para o QR e abra o link. **Isso dá a permissão geral e é feito uma vez só:** o celular guarda o código, e o Glass para Windows o mantém mesmo depois de reiniciar o PC.
3. Daqui em diante tudo é decidido no celular, sem voltar ao PC. Toque em **Começar** e use a barra de baixo (no modo headset, os mesmos botões ficam na barra de cima):
   - **🖱 Mouse do PC**: liga e desliga o controle. O indicador move o mouse e a pinça clica. Com a outra mão, uma pinça rápida faz o clique direito e pinça e arrastar rola a página.
   - **🖥 Tela do PC**: abre a tela do PC como uma janela do Glass OS. O PC começa a compartilhar sozinho e para quando você fecha a janela.
   - **👓 Headset**: modo estéreo para o HoloKit caseiro.
   - **⚙ Mais**: código manual, janelas (Laboratório, Status), câmera, cubo e opções avançadas.

A página do PC só avisa o que o celular está usando: "O celular está controlando o mouse" e "O celular está vendo esta tela".

**Segurança:**
- O código do QR é a permissão. Sem ele, nenhum aparelho da rede mexe no mouse nem vê a tela, e outros aparelhos não abrem a página do PC.
- 10 tentativas erradas trocam o código.
- **Para tirar a permissão na hora:** clique em **Desconectar o celular** na página do PC. O código muda, o mouse para e o celular precisa escanear de novo. O mouse também desliga sozinho após 15 minutos sem uso.
- Num navegador comum (`npm start`), o Windows pode exigir um clique para compartilhar a tela. Nesse caso, a página do PC mostra o botão.
- Janelas de administrador (UAC) não aceitam o mouse simulado, e só o monitor principal é controlado.

Para depurar, há a opção **Ver a câmera do celular no PC (espelho)**, em "Avançado" na página do PC.

## Óptica do headset: HoloKit ou visor VR direto

O app tem dois perfis ópticos (**Mais → Headset → Óptica**, ou o botão **Óptica** na barra do modo headset):
- **HoloKit (espelho e vidro):** a peça impressa deste projeto. A geometria vem do CAD (`hardware/optica.json`) e não mudou. Mantém a marca branca que casa com o entalhe.
- **VR direto (2 lentes):** visor de visão direta (tela → lente → olho), sem espelho nem combinador. Não há reflexão, então a imagem de cada olho não é espelhada. O fundo é preto (VR), e o campo de visão é maior (cerca de 70° por olho com as lentes de 45 mm).
  - **Correção de distorção:** a lente simples estica as bordas. O app desenha cada olho com a distorção inversa (k1, k2), centrada no eixo de cada lente. Com k = 0, não há custo extra.
  - **Lentes:** 2 biconvexas de visor de cartão, 45 mm de focal nominal, Ø 37 mm (útil cerca de 35). Monte com a **face convexa voltada para o celular** e a mais plana para o olho. Meça a focal ao receber.
  - **Visor de mão para imprimir (plano B):** fica em `hardware/vr-provisorio/manual/`. O CAD em Python gera o STL, o 3MF já fatiado para a A1 e o `optica_vr_direto.json` que este perfil usa, então o app e a peça têm sempre os mesmos números. A montagem está em `MONTAGEM.md`, na mesma pasta. A focal e a espessura da lente seguem provisórias até medir.
- **Teste de alinhamento (🩺 Diagnóstico → Alinhamento):** desenha o padrão no perfil ativo: centro de cada olho com círculos de 5 e 10 mm (os dois devem se fundir num só), régua de 64 mm e, no VR direto, uma grade já corrigida, que pela lente deve parecer reta.
  - **↑/↓** (teclado ou controle Bluetooth) ou **− k1 / + k1** no app ajustam a distorção até a grade ficar reta.
  - **←/→** ajustam o IPD.
  - O ajuste fica guardado no aparelho.

## HoloKit X caseiro (headset)

O guia completo está em `hardware/MONTAGEM.md`: lista de compras, como medir a lente, lista de compras conferida (`hardware/COMPRAS.md`), impressão (`hardware/holokit_caseiro.3mf`, cerca de 5 h 50 min), montagem e uso com ou sem óculos. Tampa do modo VR: `hardware/tampa_vr.3mf` (cerca de 1 h 53 min, 52 g). No app, use **Menu → Headset (estéreo)**, abrindo pelo ícone da Tela de Início.

## Suporte impresso para testes

`hardware/suporte_celular.3mf` já está fatiado para a A1 (PETG, cerca de 2 h, 40 g). Use o celular **deitado (paisagem)**, com a tela para você e as mãos atrás dele. Para capa mais grossa, mude `FOLGA` em `hardware/suporte_celular.py`, rode `python hardware/suporte_celular.py` e abra o `.stl` no Bambu Studio.

## Gestos

| Gesto | Ação |
|---|---|
| Mover o indicador | move o cursor (anel colorido) |
| Pinça (polegar + indicador) | clique; o anel enche conforme os dedos se aproximam |
| Pinça e mover | arrastar (barra de título das janelas, peça "Arraste", cubo) |
| Pinça com as duas mãos | redimensiona a janela ou o cubo (afaste ou aproxime as mãos) |
| Pinça no cubo com uma mão | gira o cubo |
| Palma esquerda aberta para o rosto (~0,5 s) e pinça com ela | no headset: abre ou fecha o menu de apps |

Toque e mouse funcionam igual, inclusive dois dedos para redimensionar no iPhone. Se a pinça disparar fácil ou difícil demais, ajuste em **Laboratório → Pinça − / +**.

## Desenvolvimento

```
npm install         # baixa dependências, copia o wasm do MediaPipe e baixa o modelo (uma vez)
npm run dev         # servidor com recarga automática (HTTPS, porta 8443)
npm test            # testes unitários da lógica de gestos
npm run test:e2e    # testes de navegador (Chromium desktop/iPhone + WebKit)
```

Requer Node 18 ou superior. As versões estão fixadas para continuar funcionando com Node 18.

## Estrutura

| Arquivo | Função |
|---|---|
| `src/vision.js` | câmera e MediaPipe Hand Landmarker (wasm e modelo servidos localmente) |
| `src/gestures.js` | lógica pura de gestos: filtro One Euro, pinça com histerese, anti-clique acidental, identidade das mãos |
| `src/palma.js` | lógica pura do menu na palma: palma × dorso, dedos abertos, tempo até o botão ficar pronto e a pinça que é da palma |
| `src/pointer.js` | converte gestos em `PointerEvent`s reais do DOM, então mão, toque e mouse usam o mesmo código |
| `src/manip.js` | arrastar com 1 ponteiro e escalar com 2 ponteiros |
| `src/scene.js` | cena Three.js: cubo e renderização estéreo experimental |
| `src/acompanhar.js` | lógica pura do modo Acompanhar por janela: zona morta, suavização por tempo, limite rígido na interseção dos olhos |
| `src/sala.js` · `src/marcador.js` | referência do cômodo: estados (procurando/presa/perdida), âncoras das janelas em relação à folha, detector ArUco |
| `src/overlay.js` | esqueleto das mãos e cursores |
| `src/ui.js` | janelas, relógio, laboratório e painel de capacidades |
| `src/bus.js` | barramento de eventos (`hands`, `gesture`, `status`), ponto de integração futura com o JARVIS |
| `src/main.js` | orquestração, modos (barra de baixo), pareamento com o PC e linha de status |
| `src/controlepc.js` · `src/telapc.js` | no celular: envia o mouse ao PC; recebe a tela do PC |
| `pc.html` · `src/pc.js` | página do PC: QR de pareamento, ligar mouse, compartilhar tela |
| `scripts/pareamento.js` | servidor: código único de pareamento e rotas da página do PC |
| `scripts/controle.js` | servidor: move o mouse do Windows (PowerShell + user32) |
| `scripts/mirror-signal.js` | servidor: sinalização WebRTC do espelho e da tela do PC |

Para integrar, use `window.glass.bus` para ouvir eventos e `window.glass.processHands(resultado, t)` para injetar mãos de outra fonte, por exemplo um app nativo com ARKit.

Veja `RELATORIO.md` para a pesquisa, as limitações reais e as próximas etapas.

## Remover a regra de firewall criada

```powershell
Remove-NetFirewallRule -DisplayName "Glass AR (HTTPS 8443, rede local)"
```
