# HoloKit X caseiro: montagem

Headset de AR óptico no estilo HoloKit X para iPhone 15 Pro / 16 Pro (serve para outros iPhones de 460 ppi).
Você vê o mundo real através de um vidro semitransparente e, sobreposta a ele, a imagem do celular.
As medidas de base vêm do SDK HoloKit (licença MIT).

```
          tela do iPhone (em pé, paisagem, virada para você)
               │ luz vai para trás
   espelho 45° ◄┘
        │ desce
     [Fresnel]  ← uma por olho
        │
 combinador 45° ──► olho        (o mundo atravessa o combinador)
```

## 1. Lista de compras

Os anúncios conferidos estão em `COMPRAS.md` (cerca de R$ 320 no total). Peças usadas:

| Peça | Especificação | Quantidade |
|---|---|---|
| Lente Fresnel PMMA | 100 × 100 mm, **focal 90 mm** | **2** (uma por olho) |
| Espelho | Acrílico espelhado **prata**, 2 mm | 2 peças de **73 × 70 mm** |
| Fita dupla face fina | Cerca de 0,1 mm, **a mesma nos dois espelhos** | 1 rolo |
| Combinador | Vidro de teleprompter **SFHD**, 4 mm | 1 peça de **150 × 55 mm** (corte em vidraçaria) |
| Faixa de cabeça | Alça elástica de lanterna de cabeça | 1 |
| EVA ou espuma adesiva | 3 a 5 mm | 1 tira para a testa |
| EVA fino | Cerca de 1,5 mm | 1 tira para o encosto do celular |
| Paquímetro | Qualquer um (digital ajuda) | Para conferir as peças antes de colar |
| Filamento PETG (ou PLA) **preto** | O preto evita reflexos internos | cerca de 140 g |
| Pedaços de filamento 1,75 mm | Usados como pinos de alinhamento | 3 de 15 mm |
| Cola | Instantânea ou epóxi | |

## 2. Antes de imprimir: confira a lente

O arquivo está pronto para **focal de 90 mm** (a lente da lista). Ao receber, confira:

1. À noite, segure a lente entre uma luz **a 10 m ou mais** (um poste visto pela janela) e uma folha branca, com as **ranhuras viradas para a folha**.
2. Afaste e aproxime até a imagem da luz ficar nítida na folha.
3. A distância entre a **face das ranhuras** e a folha é a focal.
   - Luz mais perto erra para mais: a 3 m, cerca de +3 mm. Se só tiver luz perto, corrija com f = v·d/(v + d), sendo v a distância lente→folha e d a distância luz→lente.
   - Cada mm de erro na focal muda a distância da imagem (0,11 dioptria) e a escala do render (0,8%).

**Não aponte a lente para o sol: ela concentra calor e pode queimar ou pegar fogo.**

A peça impressa para 90 mm tolera lentes de **cerca de 84 a 100 mm**. Só muda a distância em que a imagem aparece: de cerca de 3,5 m (84 mm) a cerca de 0,5 m (100 mm). Abaixo de 82 mm não forma imagem.

Se der fora dessa faixa (ou se quiser a imagem exatamente a 1 m):

1. Edite `FOCAL` em `hardware/holokit_caseiro.py`.
2. Rode `python hardware/holokit_caseiro.py`. O script verifica sozinho o caminho da luz, a zona dos óculos, o encaixe do celular, das lentes e do vidro, e atualiza `optica.json`.
3. **A óptica vai embutida nos programas:** rode `npm run empacotar` (Glass para Windows) e `npm run motor` (app do celular). Sem isso, eles continuam com a focal antiga.
4. Abra `holokit_caseiro_direita.stl` e `holokit_caseiro_esquerda.stl` no Bambu Studio.

## 3. Imprimir

`hardware/holokit_caseiro.3mf` já está fatiado para a A1: PETG, 3 paredes, 0,20 mm, cerca de **5 h 50 min**, **146 g**. As duas metades vão na mesma placa, deitadas na parede lateral, sem suportes.

## 4. Cortar as peças ópticas

- **Lentes:** em cada lente, marque o centro óptico (o centro dos anéis). Corte com estilete (risque e quebre) em **69 × 49 mm**:
  - borda interna (lado do nariz) a **29 mm** do centro;
  - borda externa a **40 mm** do centro;
  - 24,5 mm para a frente e para trás do centro.
- **Espelhos:** duas peças de 73 × 70 mm (estilete). O lado de 70 mm pode ficar até 1 mm menor, mas **não maior que 70,5 mm**: maior que isso, a quina encosta na tela do celular.
- **Combinador:** peça à vidraçaria **150 × 55 mm** com as bordas lixadas. O vidro vem com um adesivo indicando o lado refletor; marque esse lado antes de cortar.
  - Se o nariz encostar, a vidraçaria pode chanfrar o centro da borda de baixo. Isso só corta um canto da imagem.

## 5. Antes de colar: conferência com paquímetro

A distância tela–lente define onde a imagem aparece. Cada 1 mm a mais ou a menos muda a imagem em cerca de 0,13 dioptria. Meça cada metade:

| Medida | Esperado |
|---|---|
| Altura total da metade | 137,1 mm |
| Fenda do celular | 9,40 mm |
| **L1:** do piso da lente até a tampa, rente à parede da frente | 79,8 a 80,2 mm |
| **Aba** frontal do berço (espessura) | 2,20 mm |
| **L1 + aba** | **82,2 ± 0,3 mm** |

Se L1 + aba sair da faixa, a peça ainda funciona, mas a imagem fica mais perto ou mais longe. Anote o valor para ajustar depois.

Meça também a **espessura da lente** e monte com as **ranhuras para baixo**. Para cima, a imagem muda cerca de 1 mm em U; para baixo, só 0,3 mm.

## 6. Montar (nesta ordem)

1. **Espelhos:** em cada metade, cole um espelho **por baixo** da tampa inclinada, com fita dupla face fina, a **mesma fita nos dois lados**.
   - **Posição:** encoste a borda traseira do espelho (lado de 73 mm) na **nervura** da tampa, que fica a cerca de 10 mm da borda traseira. Encoste a lateral no **centro**, na face onde as metades se colam, e não na parede.
   - **Face:** num espelho comum, a face refletora é a de trás (a pintada). Cole a face pintada na tampa.
   - **Espelho de primeira superfície:** cole a face de trás. Ele não dá imagem dupla, mas a face que reflete fica 2 mm mais baixa. Isso tira 1,4 a 2,8 mm de U, e a imagem fica a cerca de 0,73–0,85 m. Não precisa reimprimir.
2. **Lentes:** pela face central (a lisa, onde as metades se encontram), deslize cada lente no trilho acima da janela.
   - As ranhuras ficam para **baixo**, e a borda de 29 mm fica no lado do centro.
   - **Empurre o cartão para fora até o batente.** É ele que põe o centro óptico no lugar certo: 1 mm de folga já desvia a imagem daquele olho em 0,6°.
   - **Prenda o cartão ali** com uma gota de cola ou um pedaço de fita na borda. Solto, ele pode correr até 6 mm para dentro (3,5° de erro).
3. **Colar as metades:** encaixe os 3 pinos de filamento, passe cola nas faces centrais e una. Prenda até secar.
4. **Combinador:** deslize o vidro por baixo nos trilhos laterais até o batente, com o lado refletor (o do adesivo) virado para cima e para trás (para você). Se ficar folgado, calce com fita.
5. **Testa:** cole EVA na placa vertical acima dos olhos e passe a faixa elástica pelas fendas laterais.
6. **Defletor (opcional):** se cada olho enxergar um pouco da imagem do outro, cole um cartão preto em pé entre as lentes, até o espelho.

## 7. Usar

1. **Tire a capa do celular:** a fenda tem 9,4 mm para o celular de 8,25 mm.
2. No iPhone, abra o Glass **pelo ícone da Tela de Início** ou pelo app Glass OS. A calibração é medida a partir da borda física da tela, então precisa de tela cheia.
3. Toque em **Começar** e depois em **👓 Headset**.
4. Encaixe o iPhone deitado, de cima para baixo, entre as abas e o encosto, com a tela para você e as **câmeras para cima** (é o único jeito que o encosto aceita).
   - Cole uma tira de **EVA de cerca de 1,5 mm** (não use 2 mm: aperta o celular) no encosto, na parte central mais alta. Assim a tela fica encostada na aba e nos postes e o celular não inclina. Sem a tira, ele podia inclinar até 3,7°, e a imagem ficava inclinada e mais longe em cima.
5. Deslize o celular para os lados até a **linha branca** na tela ficar no **entalhe** da aba frontal.
6. Coloque o headset. Se a imagem dobrar ou desalinhar, ajuste o **IPD − / +** antes de encaixar (o padrão é 64 mm).
7. **Conferir sem PC:** no app 🩺 **Diagnóstico → Padrão e régua 64 mm**, as duas cruzes devem se fundir numa só. Antes de encaixar, encoste uma régua na tela: a régua desenhada deve medir 64 mm.

### Com e sem óculos

A posição dos olhos é definida pelo apoio na testa, não pelos óculos. Por isso o headset tem uma **zona livre de 18 mm à frente dos olhos**, sem nenhuma peça rígida (o script verifica isso):

- **Com óculos:** eles ficam nessa zona. Se a armação encostar, use EVA mais grosso na testa (a imagem quase não muda).
- **Sem óculos:** funciona igual. Se você tem miopia, o mundo real fica desfocado sem óculos, como sempre. A imagem virtual fica a cerca de 1 m (`DIST_IMAGEM` no script).

## Tampa do modo VR (opcional)

Sem a tampa, o headset é de realidade aumentada: o mundo real aparece pelo vidro. Com a tampa, a luz de fora é bloqueada e o mundo virtual (app **Mundos** do Glass OS) aparece cheio, como num Quest.

- **Imprimir:** `hardware/tampa_vr.3mf`, já fatiado para a A1: PETG **preto**, 0,20 mm, 3 paredes, sem suportes, cerca de **1 h 53 min** e **52 g**. A placa grande fica na mesa.
- **Encaixar:** deslize a tampa de frente para trás. As abas passam por fora das paredes laterais, a placa de baixo passa por baixo delas e um lábio curto, na frente, apoia no topo de cada parede.
- **Não cobre a câmera do iPhone:** ela fica acima do berço, e as mãos continuam sendo rastreadas.
- **Folga:** 0,3 mm (`FOLGA` em `hardware/tampa_vr.py`). Se ficar frouxa, passe um elástico; se ficar justa demais, aumente a folga e rode `python hardware/tampa_vr.py`.
- **Verificações automáticas do script:** ele confere que a luz de fora não chega aos olhos (nem pela frente nem por baixo do vidro), que a tampa não encosta no headset (nem nas quinas), que ela entra deslizando sem bater em nenhum ponto do curso e que não cobre a câmera.
- **Trocar o vidro:** com a tampa, o combinador não sai por baixo. Tire a tampa antes.

## Dicas de quem já montou (fóruns e fabricantes)

- **Polarização:**
  - A tela OLED do iPhone emite luz polarizada, e o vidro a 45° reflete mais ou menos conforme o ângulo dela.
  - Neste encaixe a orientação é fixa: o celular só entra com as câmeras para cima, e girar 180° não muda a polarização.
  - Se o reflexo ficar fraco, use um ambiente menos claro ou a tampa VR.
- **Espelho de acrílico:** ele reflete na face de trás.
  - Na montagem recomendada (tela na aba, lente de 2 mm com ranhuras para baixo, este espelho e fita de 0,1 mm), a imagem fica a cerca de 0,78–0,87 m em vez de 1 m, e 0,8° mais alta nos dois olhos. Isso é inofensivo, porque é igual nos dois.
  - Fitas de espessuras diferentes nos dois espelhos desalinham os olhos na vertical (0,9° por mm). Use a mesma fita.
- **Imagem dupla:** quase sempre vem da segunda face do vidro.
  - No vidro de teleprompter, a face refletora (a do adesivo) fica para cima e para trás.
  - Se o reflexo do espelho de cima também dobrar, troque-o por um **espelho de primeira superfície**, refletor na face da frente.
- **Fundo preto = transparente:**
  - Prefira conteúdo escuro com letras grandes e em negrito. Áreas grandes e brancas cansam a vista.
  - Num ambiente menos claro a imagem fica bem mais visível.
- **Calor:** o iPhone escurece a tela quando esquenta (acima de cerca de 35 °C de ambiente). Não use o Modo Pouca Energia para esfriar, porque ele limita a 30 quadros/s.
- **Peso:** cerca de 480 g com o celular. Uma alça por cima da cabeça e um contrapeso na nuca (por exemplo, uma power bank) aliviam muito o nariz e a testa.
- **Sol:** lente Fresnel concentra luz. Nunca deixe o headset ao sol, porque pode queimar a tela ou pegar fogo.
- **Recentralizar:** o rumo dos sensores do iPhone desvia com o tempo. Com o headset no rosto, faça **pinça com as duas mãos por 1 segundo**.

## Limitações desta versão

- Sem correção de distorção da lente. As bordas podem curvar um pouco.
- No modo headset, o cubo e os pontos das mãos ainda não estão alinhados com a mão real. Isso exige estimar a distância da mão e calibrar a câmera, o que é a próxima etapa.
- O caminho interno do HoloKit X não tem teardown público. Esta geometria é uma inferência coerente com o SDK, e as checagens do script garantem só a coerência geométrica, não a qualidade óptica.
