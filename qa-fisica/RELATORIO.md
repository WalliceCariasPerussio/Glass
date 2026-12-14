# QA física virtual: headset HoloKit caseiro, tampa VR e suporte de mesa

Data: 13/12/2026, segunda rodada (CAD com nervura do espelho, batente da lente, encosto central e batente do combinador mais alto). Verificação **offline e só de leitura**. Não alterei hardware, app nem perfis, e não acionei a impressora.

## Como reproduzir

```
python qa-fisica/verificar.py
```

- Roda em cerca de 7 s e grava `qa-fisica/resultado.json` (todas as medidas, os checks e o SHA-256 de cada entrada).
- Sai com código 1 se houver FALHA.
- Não roda os scripts de CAD, porque eles reescrevem os STL e o `optica.json` (o `tampa_vr.py` importa o `holokit_caseiro.py` e regrava tudo). Lê só as constantes do topo dos scripts.
- Importa o `src/headset.js` real pelo node, sem alterá-lo.
- Dependências: Python com numpy, scipy e manifold3d (as mesmas do CAD) e node.

Entradas desta rodada (SHA-256, 16 primeiros caracteres):

| Arquivo | Hash |
|---|---|
| `holokit_caseiro.3mf` | `ddb5ea1c18ffef1e` |
| `holokit_caseiro_direita.stl` | `baf4e6e870d167df` |
| `holokit_caseiro_esquerda.stl` | `747c8a716155dbc4` |
| `holokit_caseiro.py` | `5515e00080014df2` |
| `tampa_vr.3mf` | `93b85adec63a619a` |
| `tampa_vr.stl` | `7e6bd86ffe8d9836` |
| `tampa_vr.py` | `d7b5d2d05bc21267` |
| `optica.json` | `3d1b8d0794d8a8a7` |
| `src/headset.js` | `b2045ab8d9b6c529` |

Se algum hash mudar, rode de novo: os números abaixo valem para estes arquivos.

### O que mudou no script nesta rodada

- **AssertionError da linha 501:** a sonda do encosto varria a largura inteira (x −60..60) a partir de 40 mm acima do apoio, e o encosto central novo sobe exatamente até lá. Agora o encosto é medido em dois lugares: nas pontas (|x| 35..60, onde ficam as câmeras) e no centro (|x| < 5), mais a profundidade da face do centro. Todas as buscas binárias continuam com pré-condição verificada (o ponto inicial tem de estar livre e o final, bloqueado).
- **Novo:** nervura do espelho, contato do espelho com a tela do celular, efeito da tira de EVA, tampa VR (3MF, encaixe, trajeto de montagem, retenção e bloqueio da luz) e incerteza da focal medida.
- **3MF = STL:** agora compara a forma (diferença simétrica, com as 4 rotações de 90° em z que o fatiador pode aplicar), não só o número de triângulos. A tampa VR do 3MF (10:33) tem 300 triângulos e o STL (11:33, regerado junto com o headset) tem 288, mas a forma é a mesma: diferença de 0,0001 mm³.
- **Cópia em `build/`:** só acusa diferença no modelo ou no G-code; os `.config` de metadados da placa podem diferir.

## Resultado

**64 OK, 4 ALERTA, 0 FALHA (12 INFO).**

Os arquivos de impressão estão íntegros e coerentes entre si: STL, 3MF, G-code, `optica.json` e o app são da mesma geometria (focal 90 mm). Dos 10 alertas da rodada anterior, 9 foram resolvidos no CAD, no app ou na MONTAGEM, e 1 foi atenuado. Sobram 4 alertas, 3 deles novos.

### Alertas abertos, do mais importante ao menos

| # | Achado | Efeito | Como resolver | Evidência |
|---|---|---|---|---|
| 1 | **Novo: o espelho encostado na nervura toca a tela do celular.** A nervura põe a borda traseira do espelho a 11,15 mm (com fita de 0,1 mm). Os 70 mm ao longo da inclinação levam a quina de baixo da frente a z = 72,87, mas a tela encostada na aba fica em z = 72,60. | 0,27 mm de interferência em y = 104,8, a borda de cima do viewport. O celular raspa na quina do espelho ao entrar e fica afastado 0,27 mm no topo (ΔU de cerca de +0,3 mm, desprezível na óptica). A tira de EVA empurra o celular contra a quina e pode descolar o espelho. | Sem reimprimir: espelho de **73 × 69 mm** (o máximo é 69,6; o feixe precisa de 67,7). Ou `D_NERVURA` ≤ 10,87 (hoje 11,25), que continua dentro da janela do feixe (8,8 a 13,7). | `encaixes_mm.espelho`: espelho de 2 mm + fita como placa a 45°, deslizado até a nervura no STL; celular 16 Pro como caixa encostada na aba |
| 2 | **Novo: a tampa VR não entra deslizando de frente**, como diz a MONTAGEM. O lábio de cima (x ±76,2 a ±81,3) passa sobre a parede, mas a tampa do espelho sai acima da parede na frente (até y = 111,5, 5,2 mm acima do lábio) e ocupa x até ±79. | Deslizando, o lábio bate de topo na frente da tampa do espelho de 0,5 a 17,25 mm de curso (até 44 mm³ de sobreposição). Para passar, cada aba tem de abrir 3,1 mm. Sem o lábio de cima, o resto desliza livre. Montada, o lábio também encosta na quina da tampa do espelho (folga 0,00 mm). O `tampa_vr.py` afasta a tampa somando cópias do headset movidas 0,3 mm nos eixos, o que não afasta quinas, e o assert aceita 0,01 mm³ de contato. | Lábio de cima só à frente da tampa do espelho (z > 72,7) ou com rampa. Ou a MONTAGEM manda abrir as abas ao encaixar: o PETG de 2 mm com cerca de 9 cm livres provavelmente cede, mas isso não foi verificado. | `tampa_vr`: varredura de 0,25 em 0,25 mm do STL da tampa contra o headset montado |
| 3 | **Novo: o passo 2 da MONTAGEM mede a focal com viés.** Lâmpada → folha mede v = f·d/(d − f), não f. Além disso, não diz até qual face da lente medir. | Lâmpada a 3 m: +2,8 mm; regerando o CAD com esse valor, a imagem vai a 1,42 m. A 10 m: +0,8 mm (1,09 m). Medindo até a face lisa com as ranhuras viradas para a lâmpada: −1,3 mm (0,87 m). Cada mm de focal vale 0,11 D e 0,82% de escala no render. | Lâmpada a 10 m ou mais (um poste pela janela) ou corrigir com f = v·d/(v + d). Ranhuras viradas para a folha, medindo até a face das ranhuras. | `sensibilidade.focal_incerteza`; seção própria abaixo |
| 4 | **O cartão da lente ainda pode correr para dentro.** O batente externo novo (x = ±72) põe o centro óptico em 32,00 mm quando o cartão é empurrado para fora, como manda a MONTAGEM. | Nada o mantém lá: no vão de 2,70 mm o cartão corre até 6 mm para dentro (centro em 26), até 3,5° de erro de convergência (0,59° por mm). | Uma gota de cola ou um pedaço de fita no cartão já encostado no batente. | `encaixes_mm.cartao_lente` |

### Alertas da rodada anterior que foram resolvidos

| Antes | Agora | Evidência |
|---|---|---|
| Frustum do IPD 11× grande demais em `src/headset.js` | Corrigido com a linha proposta: pior erro de vergência 0,0000° em IPD 58–70 | `render_vs_fisica` |
| MONTAGEM não dizia onde colar o espelho | Nervura a 11,15 mm (com fita), dentro da janela do feixe (8,8 a 13,7), e MONTAGEM manda encostar no centro. Mas veja o alerta 1 | `encaixes_mm.espelho` |
| Batente do combinador 2,8 mm baixo (6,7% dos raios fora do vidro) | Batente 3 mm mais alto: vidro de 5,4 a 60,4 mm ao longo do plano, feixe de 16,6 a 60,2; 0% dos raios fora | `raios_fora_do_vidro`, `encaixes_mm.combinador` |
| Celular inclinava até 3,7° (topo da imagem a 1,59 m) | Encosto central de 40 mm: sem EVA, até 2,4° (topo a 1,27 m); com a tira de EVA da MONTAGEM, até 0,3° | `distancia_tela_lente.inclinacao_*`, `eva_1_5_rigido` |
| Cartão apoiado em abas de 0–1 mm | Janela menor: 2,6–3,0 mm atrás, 2,0–2,4 na frente, 2,0 no lado externo | `apoios_do_cartao_mm` |
| Capa do celular | MONTAGEM manda tirar | check "celular com capa" |
| Dica de polarização ineficaz | MONTAGEM reescrita: orientação fixa, só câmeras para cima | — |
| Focal nova não chegava ao app | MONTAGEM manda `npm run empacotar` e `npm run motor` | — |
| Espelho de acrílico reflete na face de trás | Agora INFO: a MONTAGEM documenta (0,78–0,87 m e mesma fita nos dois lados) | seção 5 do script |

## Evidências por área

### Malhas (STL e 3MF)

- As 4 malhas STL e as 4 peças dos 3MF são fechadas, orientadas, com 1 componente cada e sem triângulos degenerados. O manifold3d dá `NoError` em todas. O gênero 3 das metades do headset vem dos 3 furos de pino.
- Cada metade do headset tem 72,0 × 137,1 × 79,0 mm e 75,84 cm³. A tampa VR tem 162,6 × 134,6 × 36,4 mm e 45,52 cm³. O suporte, 85,0 × 34,5 × 80,0 mm e 62,34 cm³.
- As peças dos 3MF têm a mesma forma dos STL atuais (diferença simétrica abaixo de 0,01 mm³).
- `tampa_vr.3mf` de `hardware/` e de `build/` têm o mesmo modelo e o mesmo G-code; só diferem em `model_settings.config` e `slice_info.config`.

### Mesa do perfil e G-code

- **Perfil:** Bambu Lab A1, bico 0.4, 0.20mm Standard @BBL A1, Generic PETG Calibrated. A tampa VR confere com o seu `.bambu-cli.json`.
- **Mesa:** 256 × 256 × 256 mm, sem área de exclusão.
  - Headset: as metades ficam a pelo menos 55 mm da borda e a 2,0 mm uma da outra. Extrusões de x 55,2 a 200,8, y 59,9 a 196,1, até z 79,0.
  - Tampa VR: a 46,7 mm da borda. Extrusões de x 46,9 a 209,1, y 60,9 a 195,1, até z 36,4.
  - O G-code fixo da máquina (purga e limpeza do bico) fica de fora do check, porque usa de propósito posições fora da mesa.
- **Integridade:** o MD5 de cada G-code embutido confere.
- **Sem suporte:** cada metade apoia 75,9 cm² na mesa. A ponte mais longa é a tira da placa da lente na face de colagem: 44 × 2 mm, em z = 76 mm; se ceder, cai na janela a cerca de 0,6 mm dos raios mais internos (IPD 58). A tampa VR apoia 119,3 cm² e não tem ponte.

### Massa do fatiamento

| Peça | Massa | Filamento | Tempo | Preenchimento |
|---|---|---|---|---|
| Headset (2 metades) | **146,3 g** | 47,9 m | 5 h 52 min | 76% de 193 g maciço |
| Tampa VR | **51,9 g** | 17,0 m | 1 h 52 min 33 s | 90% de 58 g maciço |
| Suporte de mesa | **40,2 g** | 13,2 m | 1 h 56 min | 51% de 79 g maciço |

- A massa recalculada pelo comprimento × seção × 1,27 g/cm³ confere com o cabeçalho e com o `slice_info`. A MONTAGEM cita 146 g / 5 h 52 min e 52 g / 1 h 52 min, corretos.
- **Conjunto estimado:** ≈ 486 g com o iPhone 15 Pro (146 g de impressão, 82 g de vidro, 24 g de espelhos, 16 g de lentes, 30 g de faixa e 187 g de celular); a tampa VR soma 52 g. A MONTAGEM diz "cerca de 480 g com o celular".

### Dimensões, encaixes e folgas (medidos no STL montado)

O script reconstrói o headset no referencial do CAD a partir dos dois STL de impressão e confere que a esquerda é o espelho exato da direita, que as metades só se tocam na face de colagem (7,7 cm²) e que a caixa bate com as constantes do CAD. Depois mede cada encaixe por busca binária de colisão (precisão de 0,005 mm):

| Encaixe | Medido | Peça | Folga |
|---|---|---|---|
| Fenda do celular (espessura) | 9,40 mm | iPhone 8,25 | 1,15 (±0,57 em z) |
| Comprimento do berço | 152,0 mm | 16 Pro 149,6 / 15 Pro 146,6 | 2,4 / 5,4 |
| Apoio do celular | y = 50,99 | CAD 50,99 | centro do viewport 29,90 mm acima = `eixo_base_mm` |
| Encosto traseiro | 18,0 mm nas pontas, 40,0 mm no centro | — | face do centro em z = 82,50, 0,50 mm atrás da do encosto baixo |
| Entalhe da marca | aberto em ±64 mm | render desenha em 64 mm | — |
| Cartão da lente, profundidade | 49,40 mm | 49 | 0,40 (apertado para estilete) |
| Cartão da lente, vão vertical | 2,70 mm | espessura da lente? | pendência |
| Canal lateral dos cartões | −72 a +72 mm, com batente externo | 2 × 69 | 6 mm somados para dentro (alerta 4) |
| Trilhos do combinador (vão normal) | 4,40 mm | vidro 4 | 0,4 (acrílico 2 mm: calçar) |
| Largura no combinador | 152,0 mm | 150 | 1 por lado, 2 mm de trilho |
| Furos dos pinos | Ø 1,954, 8 mm por metade | filamento 1,75 ± 0,05 | 0,15–0,25 no diâmetro |
| Zona dos óculos | livre até z = 19,0 mm | CAD exige 18 | 1,0 |
| Espelho na nervura × tela | quina em z = 72,87 | tela em z = 72,60 | **−0,27** (alerta 1) |

No batente, a borda de baixo do combinador fica 17,8 mm abaixo dos olhos e 25,4 mm à frente deles (relevante para o nariz).

### Caminho da luz

O feixe completo é traçado do olho até a tela (combinador → lente → espelho) com lente fina paraxial e dobrado de volta ao espaço real. A amostra tem pupila de Ø4 mm em 9 pontos, viewport em grade 5 × 5 e os 2 olhos.

- **1.350 raios** (IPD 58, 64 e 70) testados contra o STL montado: **nenhum bloqueado** (a nervura nova não entra no feixe).
- **Controles:** um raio que atravessa a placa da lente fora da janela é detectado, e um raio no ar livre passa.
- **Pegadas:**
  - Na lente: x de −28,4 a +28,4 mm do centro óptico (o cartão vai de −29 a +40) e z de 24,7 a 67,3 (janela de 24,0 a 68,0).
  - No espelho: de 13,7 a 78,8 mm ao longo da tampa (82,5 mm) e x de 2,8 a 61,2.
  - No combinador: de 16,6 a 60,2 mm ao longo do plano; o vidro no batente vai de 5,4 a 60,4.

### Tampa do modo VR

A tampa é lida do STL de impressão e levada ao referencial do headset (z = 76,4 − altura de impressão; a reflexão inverte as faces, e o volume confere com o da malha).

| Check | Resultado |
|---|---|
| Interferência com o headset | nenhuma |
| Folga | 0,30 mm em toda parte, menos no lábio de cima: 0,00 mm na quina da tampa do espelho (x ±79, y 106–108, z 67–69) |
| Retenção | 0,5 mm de deslocamento já bate para os lados, para cima, para baixo e para trás |
| Trajeto de montagem (de frente para trás) | **bloqueado** pelo lábio de cima de 0,5 a 17,25 mm de curso (alerta 2) |
| Luz do mundo | 936 raios dos olhos (IPD 58/64/70, −24° a +24° na horizontal, −28° a +16° na vertical, de 4 em 4°): sem a tampa, todos saem para o mundo; com ela, nenhum. O celular entra como caixa, porque está sempre lá |
| Feixe da tela | a tampa fica fora do envelope convexo dos 1.350 raios |
| Óculos e câmeras | a tampa ocupa z 40,0 a 76,4: além da zona dos óculos (z < 18) e atrás das costas do celular (z 80,9), onde ficam as câmeras |

O controle "sem a tampa, todos saem" mostra que o teste de luz não é cego.

### Óptica: `optica.json` e o render

- **`optica.json` e CAD:** o `optica.json` bate com as constantes atuais do CAD (focal 90, tela→lente 82,04, lente→olho 72, near 88,41, viewport, eixos, base e marca). O campo `olho_em_relacao_tela_mm` não é lido por nenhum arquivo de `src/`.
- **`headset.js` e a peça:** o `headset.js` real (iPhone 15 Pro em paisagem: 852 px CSS, dpr 3, 460 ppi) põe os viewports de 58,4 × 47,72 mm em ±32 mm, com centro 29,90 mm acima do apoio medido, a marca em 64 mm e near 88,41 mm. Tudo cabe na tela útil de 141,1 × 65,1 mm.
- **Frustum com IPD ≠ 64:** corrigido. Contra o traçado paraxial, o pior erro de vergência em IPD 58–70 é 0,0000° (antes: 0,59° por mm de IPD).
- **Bundles:** os de `dist/` e `app-windows/` têm os mesmos valores do `optica.json`.

### Sensibilidade à focal (peça impressa para 90 mm, tela→lente fixa em 82,04 mm)

| Focal (mm) | Imagem (m) | Dioptrias | Near (mm) | Escala no render | FOV horizontal |
|---|---|---|---|---|---|
| 80 / 82 | sem imagem virtual | — | — | — | — |
| 84 | 3,59 | 0,28 | 83,72 | +5,6% | 38,5° |
| 86 | 1,86 | 0,54 | 85,36 | +3,6% | 37,8° |
| 88 | 1,28 | 0,78 | 86,92 | +1,7% | 37,1° |
| **90** | **1,00** | **1,00** | **88,41** | **0** | **36,6°** |
| 92 | 0,83 | 1,20 | 89,84 | −1,6% | 36,0° |
| 95 | 0,67 | 1,48 | 91,86 | −3,8% | 35,3° |
| 100 | 0,53 | 1,89 | 94,97 | −6,9% | 34,2° |

- "Escala no render" positiva quer dizer que os objetos aparecem maiores do que o app supõe, porque o app usa near fixo.
- Confere com a MONTAGEM: 84 mm dá cerca de 3,5 m, 100 mm dá cerca de 0,5 m, e abaixo de 82 mm não há imagem.

### Incerteza da focal medida

Perto de 90 mm, **cada mm de focal muda a imagem 0,11 D** (U muda 0,13 D por mm) **e a escala do render 0,82%**. Então o erro de medida da focal pesa quase tanto quanto o de U. O método da MONTAGEM tem dois vieses que dá para evitar:

| Origem | Erro na focal | Imagem se o CAD for regerado com esse valor (lente real de 90) |
|---|---|---|
| Lâmpada a 2 m | +4,2 mm | 1,80 m |
| Lâmpada a 3 m | +2,8 mm | 1,42 m |
| Lâmpada a 5 m | +1,7 mm | 1,21 m |
| Lâmpada a 10 m | +0,8 mm | 1,09 m |
| Medir até a face lisa com as ranhuras viradas para a lâmpada (lente de 2 mm) | −1,3 mm | 0,87 m |

- **Lâmpada:** a folha fica em v = f·d/(d − f), não em f. Use uma luz a 10 m ou mais (um poste visto pela janela) ou corrija: f = v·d/(v + d).
- **Face:** numa Fresnel (quase plano-convexa), o plano principal do lado da folha fica na face das ranhuras quando as ranhuras estão viradas para a folha. Medindo até essa face, o valor já é a focal. Ao contrário, mede f − t/n.
- **Cor:** o PMMA (Abbe ≈ 58) dá focal menor no azul. Com 90 mm no amarelo (588 nm), a imagem vai de 0,95 m no vermelho a 1,13 m no azul: só 0,16 D, dentro da profundidade de foco.
- **Resíduo com cuidado:** leitura ±0,5 mm e foco ±0,3 mm (abertura de 100 mm), cerca de ±0,8 mm. Somado à montagem recomendada, a imagem fica entre **0,73 e 0,94 m**.
- **Lupas-cartão empilhadas** (alternativa do COMPRAS): a focal não é declarada e depende do espaçamento entre elas. Meça a pilha como vai montada.

### Sensibilidade às distâncias (focal 90)

| Caso | ΔU | ΔE | Imagem (m) | Escala |
|---|---|---|---|---|
| Celular encostado na aba | −0,55 | 0 | 0,93 | +0,1% |
| Celular encostado atrás | +0,60 | 0 | 1,08 | −0,1% |
| Espelho acrílico 2 mm (sagital) | −1,30 | 0 | 0,86 | +0,3% |
| Espelho acrílico 2 mm (tangencial) | −2,39 | 0 | 0,77 | +0,5% |
| Fita de 0,5 mm sob o espelho | −0,71 | 0 | 0,92 | +0,2% |
| Vidro de 4 mm refletindo na face de cima | 0 | −2,83 | 1,00 | +0,3% |
| Olho 10 mm mais longe ou mais perto | 0 | ±10 | 1,01 / 0,99 | ∓1,0% |

- **Escala:** quase não depende das distâncias. O near varia 0,088 mm por mm de distância lente→olho e 0,73 mm por mm de focal. Quem manda na escala é a focal.
- **Deslocamentos laterais:**
  - lente em relação à tela: 0,59° por mm, só naquele olho, e é o que cria erro entre os olhos;
  - tela inteira: 0,65° por mm, os dois olhos juntos (o celular corre ±2,7 mm em x no 15 Pro);
  - olho: 0,057° por mm.

## Distância tela–lente: o que a controla e como conferir antes de montar

Com U = 82,04 ± 1 mm, a imagem fica entre 0,886 e 1,146 m: 0,13 dioptria por mm, menos que a profundidade de foco do olho (cerca de ±0,3 D). A montagem e a focal mexem mais do que esse ±1 mm.

### Que superfícies do CAD definem U

Desdobrando o espelho de 45°: **U = z_tela + K_espelho − y_lente.** A conta vale para qualquer raio. Só três superfícies entram, e todas foram medidas no STL montado:

| Superfície | Onde | Medido no STL | CAD | Como desvia U |
|---|---|---|---|---|
| Face de baixo da tampa (plano do espelho) | y = z + K | K = 34,892 em z = 30, 46 e 65 | 34,893 | 1:1 em K. Um afastamento d da tampa, na normal, vale −√2·d |
| Assento da lente (topo da placa) | y = 25,00, com o lábio traseiro em 27,70 | 25,00 nas 4 faixas | lente em 26,0 (meio de um cartão de 2 mm) | 1:1 (lente mais alta, U menor) |
| Contato da tela: face de trás da aba e dos postes | z = 72,60 | 72,60 na aba e nos postes | tela em 73,15 (meio da fenda) | 1:1 |
| Encosto traseiro (limita o recuo do celular) | z = 82,00 (18 mm de altura); centro em z = 82,50 (40 mm) | 82,00 / 82,50 | — | tela em até 73,75 (+0,6) |

Distância lente→olho, combinador e trilhos não entram em U. Eles mexem em E, e 1 mm de E muda a imagem só em 1 mm.

### Quanto cada coisa mexe em U (focal 90)

| Fonte | ΔU (mm) | Imagem (m) |
|---|---|---|
| Celular solto na fenda, em pé | −0,55 a +0,60 | 0,93 a 1,08 |
| Celular inclinado sem EVA, centro da imagem | −0,10 a +0,69 | 0,99 a 1,10 |
| Celular inclinado sem EVA, topo da imagem | −0,65 a +1,67 | 0,92 a 1,27 |
| Celular com a tira de EVA de 1,5 mm (rígida), topo da imagem | −0,59 a −0,36 | 0,93 a 0,95 |
| Lente de 2 mm, ranhuras para cima / para baixo | −1,00 / +0,34 | 0,89 / 1,05 |
| Cartão erguido até o lábio traseiro | −0,70 a 0 | 0,92 a 1,00 |
| Fita sob o espelho, 1 mm / 0,1 mm | −1,41 / −0,14 | 0,85 / 0,98 |
| Espelho acrílico 2 mm com face de trás refletora (tangencial / sagital) | −2,39 / −1,30 | 0,77 / 0,86 |
| Espelho de primeira superfície de 2 mm / 1 mm (dica da MONTAGEM) | −2,83 / −1,41 | 0,73 / 0,85 |
| OLED sob o vidro da tela (estimativa) | +0,4 a +0,6 | 1,05 a 1,08 |
| Escala da impressão ±0,3% (estimativa) | ±0,25 | 0,97 a 1,03 |

- **Montagem recomendada** (celular na aba, lente de 2 mm com ranhuras para baixo, acrílico atual, fita fina): U muda −1,2 a −2,2 mm, e a imagem fica a **0,78–0,87 m**. Com a incerteza da focal medida, 0,73–0,94 m.
- **A impressão quase não pesa** (±0,25 mm). Quem manda são a montagem e a focal.
- **Tira de EVA:** a face do encosto central fica 0,50 mm atrás da do encosto baixo, então a tira de 1,5 mm sobra 0,15 mm do celular encostado na aba e **não aperta**. Mesmo assim, limita a inclinação a 0,2° para trás e 0,3° para a frente. Uma de 2 mm apertaria 0,35 mm.

### Ficha de conferência (já está na MONTAGEM, seção 5)

O script confere que a tabela da MONTAGEM bate com a peça atual: altura total 137,1 mm, fenda 9,40 mm, aba 2,20 mm, L1 de 79,8 a 80,2 mm e **L1 + aba = 82,2 ± 0,3 mm**. Cada mm fora disso vira 1 mm em U. A medida L1 funciona porque a tampa é um plano de 45°: medindo rente à parede da frente, ela junta o espelho e o assento num número só.

## Limites (o que este QA não garante)

- **Modelo óptico:** é paraxial de lente fina, o mesmo do CAD. Não modela distorção, aberrações nem os anéis da Fresnel. O plano efetivo da lente usa a aproximação plano-convexa (n = 1,49, espessura de 2 mm suposta). Também não calcula brilho, fantasmas, transmissão nem a polarização real.
- **Espelho de acrílico:** os números são estimativas da fórmula de lâmina inclinada (PMMA n = 1,49, 2 mm), não medidas.
- **Focal:** os índices do PMMA são valores típicos (azul 1,4976, amarelo 1,4917, vermelho 1,4892). O resíduo de ±0,8 mm da medida é uma estimativa.
- **Impressão:** encolhimento, pé de elefante, furos que fecham e flechas de ponte não são simulados. As folgas são as nominais do STL.
- **Malhas:** sem teste de autointerseção. O fechamento e a orientação são verificados, e o manifold3d aceita as malhas.
- **iPhone:** caixa de quinas vivas com as medidas da ficha técnica. O módulo de câmeras não foi medido. No contato com o espelho (alerta 1), a tela é tratada como plana até y = 104,8 (54 mm acima da borda de baixo, longe da curvatura da borda). O `borda_tela_mm` = 2,76 é o do 15 Pro; no 16 Pro (2,44) a imagem sobe 0,3 mm na tela, cerca de 0,2° nos dois olhos.
- **EVA:** tratado como rígido, que é o melhor caso. Comprimido, deixa inclinar um pouco mais.
- **Tampa VR:** peças rígidas; a flexão das abas não é simulada. O teste de luz usa raios de 0,1 mm de 4 em 4° saindo de pontos fixos dos olhos; frestas finas (a folga é de 0,3 mm) em ângulos fora da grade não estão excluídas.
- **Render:** verificado só para o 15 Pro em paisagem (852 px CSS, dpr 3).
- **G-code:** os arcos G2/G3 entram só pelo ponto final, e o G-code fixo da máquina fica fora do check da mesa.
- **Rosto:** o nariz e a posição real dos olhos e dos óculos não foram modelados. O script só garante a zona livre do CAD.

## Pendências (precisam de medida física ou de decisão)

1. **Espelho × tela** (alerta 1): cortar o espelho em 73 × 69 mm (sem reimprimir) ou levar `D_NERVURA` a 10,87 ou menos. Decisão de quem cuida do hardware.
2. **Lábio de cima da tampa VR** (alerta 2): cortar, chanfrar ou documentar que as abas abrem. Testar o encaixe na primeira impressão da tampa.
3. **Focal real** das lentes, medida com luz a 10 m ou mais e as ranhuras viradas para a folha (alerta 3). Dela dependem a distância da imagem e a escala do render.
4. **Espessura** da lente Fresnel (o vão é de 2,70 mm) e o lado das ranhuras.
5. **Cartão da lente:** fixar com cola ou fita depois de encostar no batente (alerta 4).
6. **EVA de 1,5 ou 2 mm** no encosto central: a de 1,5 limita a inclinação, mas não aperta.
7. **Testar a impressão:** imprimir um corpo de prova com os furos dos pinos, a fenda de 49,4 mm e os trilhos de 4,4 mm, e medir com paquímetro, antes das 5 h 52 min do headset.
8. **Câmeras:** confirmar no aparelho que o ressalto cabe com as câmeras para cima ao lado do encosto central (inferido; o módulo não foi medido).
9. **Imagem a 0,73–0,94 m:** com a montagem recomendada, a imagem não fica em 1,0 m. Decidir se isso serve ou se vale compensar quando a focal real for medida.
