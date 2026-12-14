# Glass • Controles ópticos sem eletrônica

Abra /controles/index.html no servidor HTTPS do Glass pelo Safari. Permita a câmera traseira. Faça o primeiro teste fora do visor, sentado e com boa iluminação.

1. Imprima marcadores.pdf em papel branco fosco A4, tamanho real. Confira os 50 mm da régua. O quadrado preto de cada código mede 38 mm, com margem branca até 48 mm. Mostre a folha inteira para testar E e D antes de gastar filamento.
2. Fatie duas cópias de controle.stl em milímetros, com o cubo na mesa e o cabo para cima. Ponto de partida para PLA com bico 0,4 mm, camada 0,2 mm, três paredes, quatro camadas de topo e base, preenchimento 10%, sem suporte. Confira a prévia. A peça tem 153 mm de altura. Não use para movimentos bruscos.
3. Recorte nos contornos cinza, mantendo toda a margem branca. Separe os códigos por mão e preserve a orientação da página. Segure o cabo para baixo com a face Frente voltada para você. Direita fica à sua direita e Esquerda à sua esquerda. Cole sem brilho nem rugas. Na face Topo a borda superior aponta para Trás.
4. Para calibrar, mostre só uma face, centralizada, paralela à tela e a 40 cm da câmera. Toque em Calibrar. Depois mostre as duas peças. Confira se as posições mudam de forma coerente ao aproximar, afastar e girar cada uma. Recalibre após mudar a orientação da tela.
5. Confirme que a abertura do VR Box deixa a câmera livre. Esta página é um diagnóstico externo em tela simples. Ela ainda não controla janelas no headset.

A pose é relativa à câmera. Perde-se o sinal se a mão cobrir o código ou sair do campo de visão. A troca da maior face visível pode causar saltos. O ajuste de escala usa uma focal aproximada, sem correção da distorção da lente. Não há botão ou gesto de clique neste protótipo.

Para desenvolvimento, o evento glass-controles da página entrega [esquerda, direita]. Cada entrada é null ou {id, center, axes}, com centro em mm e direções locais direita, cima e frente em coordenadas da câmera (X direita, Y cima, Z profundidade).

Na raiz do projeto, execute python hardware/controles/gerar.py com trimesh, manifold3d, reportlab e as dependências npm instaladas. O teste node tests/optico.mjs requer PyMuPDF e os navegadores Playwright Chromium e WebKit. O detector js-aruco2 está em vendor com sua licença.
