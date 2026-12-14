# QA espacial: janelas e gestos (relatório para quem implementa)

Rodada de 13/12/2026 às 10:14, no código em edição naquele momento. Resultado: **`npm test` com 22 ok. Testes novos: 18 ok, 16 falhas reproduzíveis e 7 pulados.** Os pulados são intencionais: os testes do modo mouse rodam só no projeto `iphone`.

## Como rodar

```bash
node qa-espacial/verificar.mjs          # npm test + unidade + navegador; código 1 se algo falhar
node qa-espacial/verificar.mjs --watch  # repete ao salvar (debounce de 600 ms, uma rodada por vez)
```

- **Resumo da última rodada:** `qa-espacial/.resultados/resumo.txt`.
- **Prints e contexto das falhas:** `qa-espacial/.resultados/test-results/`.
- **Isolamento:** build próprio em `qa-espacial/.dist`, porta **8445** (o e2e principal usa 8444 e `dist/`). `/pc/ping` e `/controle/eventos` são interceptados pelo teste e o servidor recebe `GLASS_MOUSE_FALSO=1`, então o mouse real nunca é tocado.
- **O que o `--watch` ignora:** `node_modules`, `dist`, `test-results`, `app-windows`, pastas com ponto, `qa-espacial/.*` e o arquivo temporário `vite.config.js.timestamp-*.mjs`. Isso evita laço por artefatos.
- **Como os testes funcionam:** mãos sintéticas entram em `glass.processHands` a cerca de 30 Hz em tempo real, o mesmo caminho do MediaPipe. O resto do caminho é o real: motor de gestos, PointerEvents e o DOM ou `/controle`.

## Falhas reproduzíveis

Todas aparecem em toda execução de `node qa-espacial/verificar.mjs`. Linhas conferidas às 10:14.

| # | Gravidade | Teste (arquivo) | O que acontece | Onde e sugestão |
|---|---|---|---|---|
| F1 | alta | `gestos.test.mjs` 1 e 2; spec "mão que volta ainda em pinça…" (iphone e desktop) | A mão some durante a pinça (o cancelamento está certo), mas volta com os dedos ainda fechados: depois de 2 quadros sai um `down` novo e, ao abrir, um clique onde ela reapareceu. Uma mão que **entra** na imagem já em pinça também clica. No modo mouse, isso vira clique no PC. | `src/gestures.js:79`: só armar a pinça depois de ver a mão aberta (`ratio > pressRatio + releaseGap`). O slot começa desarmado (`newSlot`) e volta a desarmar em `lose()`. |
| F2 | média | spec "perder a mão no meio do arraste não entrega o item" (ambos) | Um `pointercancel` é tratado como soltar: o ◆ conta "Recebido" mesmo com a ação cancelada. | `src/manip.js:29` passa o evento para `onEnd`. Em `src/ui.js:85`, se `e.type === 'pointercancel'`, voltar o item para casa sem entregar. Mesma regra para todo `onEnd` futuro. |
| F3 | média | spec "redimensionar com duas mãos não clica no botão sob a segunda mão" (ambos) | A 2ª mão começa sobre o botão A, estica a janela e solta: A recebe um clique. | `src/pointer.js:26`: não sintetizar `click` quando o `pointerdown` foi consumido. O `manipulate` chama `preventDefault`, então `dispatchEvent` devolve `false`; guardar isso em `captured`. Uma alternativa é um limiar de movimento. |
| F4 | média | spec "janela arrastada para fora da tela pode ser recuperada" (ambos) | Com `object-fit: cover` o cursor passa da borda: no iPhone em retrato, cerca de 550 px de cada lado. A janela sai da tela e não volta por nenhum caminho: arrastar não alcança, fechar e reabrir pelo menu mantém o `transform`, e "Recentralizar" só mexe no 3D. | `src/ui.js:24-26`: limitar `st.x`/`st.y` para manter pelo menos 48 px da barra na tela, considerando a escala. Também: `setPanel(id, true)` ou "Recentralizar" voltam a janela à posição e escala padrão. |
| F5 | média | spec "janela ampliada… mantém a barra alcançável" (iphone; no desktop passa) | Esticar o Status com 2 mãos pela barra leva a escala a 2,5× em torno do centro, e a barra e o ✕ saem pelo topo. O primeiro ponteiro precisa estar na barra (`ui.js:22`), então a janela não move nem fecha por gesto, e o menu não a traz de volta. | Mesma correção da F4: limitar considerando a escala, ou usar `transform-origin` no topo. |
| F6 | média | spec "linha de status não cobre a barra de título das janelas" (iphone) | Com uma mensagem na `#status-line` ("Para usar com o PC…", "Procurando o PC…"), as janelas Relógio, Status e Capacidades do iPhone (`top: 56px`) ficam com a barra embaixo dela (`z-index: 4`). A pinça cai na mensagem, então não dá para arrastar nem fechar. É exatamente o uso "iPhone sem PC". | `src/style.css:120`: `pointer-events: none` na `#status-line`, que é só informativa. Outra opção é descer as janelas do topo no layout ≤700 px (`style.css:192/198`). |
| F7 | resolvida | spec "modo headset: pinça sem cursor visível…" | Era assim: no headset a pinça clicava em "Sair" da barra do headset sem nenhum cursor visível. Passa desde a mudança `if (state.stereo) olharPorPinca(events)` (`main.js:35`). | Teste mantido como regressão. Confirmar no aparelho (roteiro B8). |
| F8 | alta | spec "câmera congelada durante a pinça… solta o botão do PC" (iphone) | O motor só avança quando chegam quadros. Se a câmera para no meio da pinça (Central de Controle, troca de app, calor), o `cancel` nunca acontece e o **botão do mouse do Windows fica preso**. O servidor só solta após 15 min ocioso. | `src/main.js`: um vigia por tempo. Se passar mais de cerca de 300 ms sem `processHands`, ou se vier `visibilitychange` oculto ou a trilha ficar `mute`, alimentar o motor com quadros vazios até o `cancel`, ou criar um `engine.cancelarTudo()`. `controlepc.js` já transforma `cancel` em `u`. |
| F9 | alta | spec "falha de rede ao enviar o soltar…" (iphone) | Se o Wi-Fi perde o lote que contém o `u`, `enviar()` descarta o lote (`src/controlepc.js:13-19`) e o botão do PC fica preso, mesmo com a mão visível e outros lotes chegando depois. | Em caso de erro, devolver o lote para a frente da `fila` (pelo menos `d`/`u`/`rd`/`ru`) e tentar de novo com espera. Outra opção é mandar o estado do botão em todo lote. |
| F10 | média | spec "PC reconecta no meio de um arraste de janela…" (iphone) | Com o mouse pedido e o PC fora, a mão arrasta o Relógio. O PC volta no meio da pinça e `controlando()` passa a ser `true`. A partir daí o DOM não recebe mais `up`/`cancel`, e o Relógio fica com o ponteiro 1001 preso em `manipulate`. Quando o PC cai de novo, arrastar o Laboratório **move o Relógio junto**. | `src/main.js:36`: quando o destino da mão muda (DOM → PC, e também DOM → headset/`olharPorPinca`), mandar `pointercancel` para os ponteiros capturados. Por exemplo, um `cancelarCapturas()` em `src/pointer.js`. |
| F11 | baixa | spec "sem ligar o mouse, a página nunca fica marcada como controlando" (iphone) | `state.controle` começa `undefined` (`main.js:22`), então `controlando()` devolve `undefined` e `classList.toggle('controlling', undefined)` (`main.js:220`) **alterna** a classe a cada ping de 2 s. Hoje nenhum CSS usa a classe, mas testes e estilos futuros vão usar. | `main.js:149`: `!!(state.controle && pc.ok && codigoPC)`, ou começar com `controle: false`. |

## O que passou (comportamento confirmado)

- Uma falha curta de rastreamento (até 6 quadros) no meio do arraste não solta nem cancela, e o arraste continua.
- Uma pinça trêmula no limiar de fechar e no de soltar gera um único clique.
- Depois de um cancelamento, abrir a mão e pinçar de novo funciona.
- Perder a outra mão não cancela a pinça em andamento.
- Perder a mão em pinça sobre um botão não clica e mostra "perdeu a mão: ação cancelada".
- Perder a mão arrastando uma janela não a trava: a próxima pinça arrasta de novo.
- Modo mouse: perder a mão solta o botão (`u`) e desligar o mouse no meio da pinça também solta.
- Windows reinicia: em menos de 6 s aparece "Procurando o PC…", e quando o PC volta o controle retoma sozinho com o mesmo código, sem QR.

## Observações (não são falhas, mas são decisões a tomar)

- A tolerância de perda é contada em **quadros** (6): 100 ms a 60 Hz, 400 ms a cerca de 15 Hz (WebKit com CPU). Talvez seja melhor contar em tempo.
- Não há service worker: com o PC desligado, o app não abre pelo ícone. Só continua funcionando se já estava aberto.
- Na reconexão, o mouse volta a ser controlado sozinho, sem confirmação no celular.
- No modo mouse, quando a mão do cursor some e a outra está visível, a outra vira o cursor e o cursor do PC salta.
- O `npm test` oscilou enquanto o outro Claude editava: às 10:09 falhou `tests/unit.test.js` "tela do PC" (`pedindo()` e `compartilhando()` mudaram de tipo); às 10:14, 22/22 ok.

## Não coberto

- WebKit e Chrome iOS reais: usei Chromium emulando 390×844.
- MediaPipe real: as mãos são sintéticas.
- O Glass OS novo (`src/os.js`, janelas 3D, `olharPorPinca`) ainda não tem testes próprios.
- Latência e Wi-Fi reais. Para esses pontos, ver `ROTEIRO-FISICO.md`.
