# Roteiro físico curto (~10 min) — iPhone 15 Pro (Chrome iOS) + Windows

Só o que a automação não alcança: câmera real, Wi-Fi real, mouse real do Windows. Os códigos **F1…F10** são as falhas de `RELATORIO.md`.

**Preparação:** Glass.exe aberto no PC. iPhone na mesma Wi-Fi, com o app aberto pelo QR ou pelo ícone. Toque em **Começar**, depois em ⚙ **Mais → Laboratório**.

## A. iPhone sem PC (gestos e janelas)

1. Feche o Glass.exe (ou desligue o Wi-Fi do PC) e espere 5 s. **Esperado:** o app continua rodando e o chip mostra `PC …`.
2. Faça uma pinça em A, outra em B e outra em C. **Esperado:** cada contador sobe exatamente 1.
3. Faça uma pinça em A e tire a mão da frente da câmera sem abrir os dedos. Volte com os dedos ainda juntos sobre C e só então abra. **Esperado:** nenhum contador sobe. *(Hoje C sobe: F1.)*
4. Arraste ◆ até "Solte aqui" e tire a mão da câmera ainda em pinça. **Esperado:** "Recebido" não aparece. *(Hoje aparece: F2.)*
5. Arraste o Relógio pela barra até bem depois da borda esquerda. Tente trazê-lo de volta pelo ⚙ Mais (Relógio duas vezes) ou por Recentralizar. **Esperado:** o Relógio volta. *(Hoje não volta: F4.)*
6. Com as duas mãos na barra do Status, estique para os lados. **Esperado:** a barra e o ✕ continuam na tela. *(Hoje somem pelo topo: F5.)*
7. Toque em 🖱 **Mouse do PC** com o PC desligado. Com a mensagem aparecendo no topo, tente arrastar o Relógio pela barra. **Esperado:** o Relógio é arrastado. *(Hoje a mensagem cobre a barra: F6.)*
8. No meio de uma pinça, puxe a Central de Controle e depois volte ao app. **Esperado:** a câmera volta e não aparece nenhum clique fantasma.
9. Feche o app e abra pelo ícone com o PC desligado. **Anote o que aparece.** Não há modo offline, então hoje o esperado é um erro do navegador.

## B. Reconexão com o Windows (mouse e headset)

Para saber se o botão do mouse ficou preso, mova o mouse físico: se ele **seleciona ou arrasta**, o botão está preso. Um clique no mouse físico solta.

1. Abra o Glass.exe. O celular deve mostrar `PC ✓`. Toque em 🖱 **Mouse do PC** e abra no PC um Bloco de Notas com texto.
2. Selecione texto com pinça e arraste. No meio, tire a mão da câmera. **Esperado:** o botão solta.
3. Faça uma pinça e segure. Puxe a Central de Controle, o que pausa a câmera. **Esperado:** o botão solta em cerca de 1 s. *(Hoje fica preso: F8.)*
4. Com o mouse ligado no celular, feche o Glass.exe. **Esperado:** em até 4 s o celular mostra "Procurando o PC…" e nenhum botão fica preso.
5. Abra o Glass.exe de novo, sem escanear o QR. **Esperado:** em até 4 s aparecem `PC ✓` e "Controlando o PC". Anote se o cursor voltar a se mexer sozinho e isso surpreender.
6. Na página do PC, clique em **Desconectar o celular**. **Esperado:** o celular pede para escanear o QR de novo e o mouse para.
7. Toque em 👓 **Headset** com o PC ligado: deve aparecer "⚡ placa de vídeo do PC". Feche o Glass.exe: em menos de 1 s deve aparecer "desenho no celular". Abra o Glass.exe de novo e **anote em quanto tempo** volta ao "⚡ placa de vídeo do PC".
8. Ainda no headset, faça uma pinça com a mão no alto, no centro da imagem. **Esperado:** nada acontece na barra do headset. *(F7 já está corrigida no código e o teste automático passa: confirmar no aparelho.)*

**Para anotar em cada passo:** OK ou falhou, o que apareceu e quanto tempo levou.
