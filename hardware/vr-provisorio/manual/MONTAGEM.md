# Visor VR de mão (plano B): montagem

Visor tipo Cardboard para o iPhone 15 Pro **sem capa**, com o perfil **VR direto** do app. Não tem espelhos: tela → lente → olho. Você segura com as duas mãos, e o EVA de 5 mm encosta no rosto.

Os números ópticos são **provisórios**. A lente ainda não chegou, então a focal (45 mm) e a espessura (7 mm) são estimadas. Veja o passo 5.

## 1. Arquivos

| Arquivo | O que é |
|---|---|
| `visor_vr_manual.3mf` | Pronto para a A1: PETG preto, 0,20 mm, 3 paredes, sem suportes, placa texturizada. Traz a peça e os 4 anéis. Cerca de **4 h 02 min** e **110 g**. |
| `visor_vr_manual.stl` / `aneis_lente.stl` | As mesmas peças em STL, já na posição de impressão: rosto na mesa. |
| `visor_vr_manual.py` | O CAD. Rode `python visor_vr_manual.py` depois de mudar medidas: ele refaz os STL, confere tudo e atualiza `optica_vr_direto.json`. |
| `optica_vr_direto.json` | O que o app usa no perfil VR direto (`src/perfis.js`). São os mesmos números desta peça. |

**Não imprimi nada.** O 3MF está só fatiado.

## 2. Material

- 2 lentes Ø 37 mm, focal 45 mm (`../COMPRAS.md`, item 1).
- EVA preto de 5 mm (item 2) e cola de contato. O EVA não vem com adesivo.
- 1 elástico (de cabelo ou de dinheiro) para segurar o celular.
- PETG preto, que já está na A1.

## 3. Lentes

1. Antes de montar, limpe as lentes com pano de microfibra.
2. Coloque cada lente pelo **lado de dentro** da caixa (pela janela grande, por onde fica a tela), com a **face convexa virada para o celular**. A face plana encosta no lábio, do lado do rosto.
3. Se ficar folgada, prenda com 3 pedacinhos de fita na borda, fora da área útil (Ø 35 mm).
4. Os **anéis de 1 mm** vão entre o lábio e a lente, só se o passo 5 pedir.

## 4. EVA no rosto

1. Corte uma moldura do tamanho da face da peça (156 × 73 mm), com os furos das lentes (Ø 35 mm) e o recorte do nariz. Use a própria peça como molde: apoie no EVA e risque.
2. Cole com cola de contato na face plana, do lado das lentes. Espere secar.
3. O EVA não pode cobrir a área das lentes.

## 5. Medir e ajustar ao receber

1. **Focal:** use o método da `../../MONTAGEM.md`, seção 2: luz a 10 m ou mais e uma folha branca, com o lado convexo virado para a folha. As duas lentes devem dar o mesmo número.
2. **Espessura no centro**, com paquímetro.
3. Ponha os dois valores em `FOCAL` e `LENTE_ESP`, no topo do `visor_vr_manual.py`, e rode o script.
   - Se a tela precisar ficar mais perto da lente (focal menor que 45), coloque anéis: cada anel aproxima a lente 1 mm da tela.
   - Se a focal for maior, a imagem só fica mais perto, por volta de 0,5 m, e continua usável.
4. Depois de rodar o script, rode `npm run motor` (e `npm run empacotar` para o Glass do Windows). Assim o app passa a usar os números novos.

## 6. Celular

1. Use o iPhone 15 Pro **sem capa**.
2. Deite o celular com a tela virada para as lentes e as **câmeras para baixo**.
   - O lábio de trás fica no meio da borda de baixo, e o elástico passa pela parte de cima do verso. Com as câmeras para baixo, nenhum dos dois cobre as câmeras.
3. Desça o celular por cima até ele apoiar nas duas pontas do berço.
   - As pontas centram o celular.
   - O meio fica livre, para não apertar os botões laterais.
4. Passe o elástico pelos dois pinos atrás das pontas, por cima do verso do celular.

## 7. No app

1. **Mais → Headset → Óptica: VR direto (visor de mão)**, ou o botão **Óptica** na barra do headset.
2. **👓 Headset.** Abra o Glass pelo ícone da Tela de Início, para ficar em tela cheia.
3. **🩺 Diagnóstico → Alinhamento**, com o celular no visor:
   - os dois centros devem se fundir num só;
   - a régua deve medir 64 mm;
   - a grade deve parecer reta. Se as linhas curvarem para fora ou para dentro, ajuste **k1** com **↑/↓** (teclado ou controle Bluetooth) ou com **− k1 / + k1**.
4. Para confirmar sem pinça, use **Espaço/Enter**, o botão **Confirmar** ou um toque (veja o README).

## 8. O que o CAD confere sozinho

- O celular cabe e apoia no piso, de modo que o eixo das lentes fica a 35,3 mm da borda apoiada. A tela encosta no degrau, e o meio do piso não toca os botões.
- A lente de Ø 37 mm cabe, e o lábio a segura.
- Nada bloqueia o que cada olho vê: da abertura da lente até a área de 62 × 62 mm da tela. Pelo septo, um olho não vê a metade do outro.
- O nariz não corta o encaixe das lentes, e sobra face para o EVA.
- O lábio e os pinos não ficam sobre as câmeras.
- Não há balanço sem apoio, então imprime sem suporte, e a peça cabe na mesa da A1.
- A tela fica a 43,03 mm da lente, a imagem a 1 m, com cerca de 71° de campo por olho.

## 9. Limites

- A focal, a espessura da lente e a distância do olho à lente (18 mm, depende do rosto e do EVA) são estimativas. Uma diferença de 1 mm na distância da tela à lente muda bastante a distância da imagem. Por isso existem os anéis e o passo 5.
- A distorção da lente não é publicada. O app começa com 0, e você calibra com a grade.
- Não há ajuste de IPD físico: os centros ficam fixos a 64 mm. O app ajusta o IPD da imagem (← e → no Alinhamento).
