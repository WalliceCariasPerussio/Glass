# Comparação dos algoritmos de pré-correção

Gerado por `python scripts/visao-comparar.py` em 81 s. Retina SIMULADA com o modelo de `src/visao/optica.js` (PSF geométrica por canal, LCA ligada, pupila 4 mm, 12,1 px/grau, luz linear). Nada aqui foi medido num olho ou numa câmera.

- **SSIM**: retina simulada contra o alvo, luminância sRGB, sem normalizar (perda de contraste conta como erro).
- **SSIM afim**: igual, depois do melhor ajuste linear de brilho/contraste. Mede só estrutura (nitidez das bordas).
- **contraste**: desvio-padrão da luminância na retina ÷ no alvo (1 = contraste inteiro).
- **recorte %**: valores que o algoritmo quis pôr fora de [0, 1] (Wiener, nitidez) ou que ficaram presos no limite da caixa onde o alvo não estava (PGD); no estilo ChromaCorrect, pixels no limite a mais que no alvo.
- **ms**: tempo no Ryzen 7 9800X3D com numpy (CPU), imagem 288×288; não é o tempo do celular.

## s=1

| algoritmo | SSIM texto / linhas / foto | SSIM afim texto / linhas / foto | contraste | recorte % | ms |
|---|---|---|---|---|---|
| original | 0.939 / 0.726 / 0.955 | 0.963 / 0.864 / 0.959 | 0.84 | 0.0 | 0 |
| nitidez convencional q=1 | 0.944 / 0.726 / 0.983 | 0.965 / 0.864 / 0.985 | 0.86 | 34.1 | 4 |
| Wiener + recorte (a=1) | 0.944 / 0.701 / 0.982 | 0.965 / 0.874 / 0.983 | 0.84 | 24.2 | 5 |
| Wiener, contraste 0,8 | 0.935 / 0.661 / 0.834 | 0.975 / 0.907 / 0.984 | 0.71 | 13.5 | 5 |
| Wiener, contraste 0,6 | 0.910 / 0.568 / 0.712 | 0.982 / 0.920 / 0.984 | 0.55 | 3.1 | 5 |
| PGD-10 (a=0,8) | 0.938 / 0.687 / 0.841 | 0.975 / 0.899 / 0.989 | 0.73 | 21.8 | 55 |
| PGD-30 (a=0,8) | 0.938 / 0.687 / 0.841 | 0.975 / 0.899 / 0.989 | 0.73 | 22.1 | 163 |
| PGD-300 (referência) | 0.938 / 0.687 / 0.841 | 0.975 / 0.898 / 0.989 | 0.73 | 22.1 | 1620 |
| estilo ChromaCorrect (Adam-300) | 0.946 / 0.726 / 0.994 | 0.965 / 0.864 / 0.997 | 0.83 | 3.8 | 2651 |
| Wiener força 0 (λ=0,32), contraste 0,8 | 0.922 / 0.630 / 0.811 | 0.966 / 0.874 / 0.964 | 0.69 | 2.8 | 5 |
| Wiener força 0,3 (λ=0,16), contraste 0,8 | 0.932 / 0.660 / 0.823 | 0.973 / 0.898 / 0.975 | 0.71 | 9.3 | 5 |
| Wiener força 1 (λ=0,03), contraste 0,8 | 0.933 / 0.649 / 0.844 | 0.975 / 0.916 / 0.992 | 0.70 | 19.2 | 5 |
| PGD-30 força 0,3 | 0.937 / 0.686 / 0.835 | 0.975 / 0.898 / 0.984 | 0.72 | 19.2 | 162 |
| PGD-30 força 0,9 | 0.939 / 0.688 / 0.846 | 0.975 / 0.899 / 0.993 | 0.73 | 22.9 | 167 |
| PGD-30 contraste 1,0 | 0.946 / 0.726 / 0.987 | 0.965 / 0.864 / 0.988 | 0.86 | 1.5 | 164 |
| PGD-30 contraste 0,6 | 0.915 / 0.600 / 0.718 | 0.984 / 0.926 / 0.989 | 0.56 | 9.1 | 162 |

- PGD-10 (a=0,8) alcança 100%, 100%, 78% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- PGD-30 (a=0,8) alcança 100%, 100%, 79% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- Wiener, contraste 0,8 alcança 100%, 126%, 65% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.

## s=2

| algoritmo | SSIM texto / linhas / foto | SSIM afim texto / linhas / foto | contraste | recorte % | ms |
|---|---|---|---|---|---|
| original | 0.872 / 0.445 / 0.866 | 0.892 / 0.626 / 0.872 | 0.73 | 0.0 | 0 |
| nitidez convencional q=1 | 0.875 / 0.445 / 0.898 | 0.892 / 0.626 / 0.900 | 0.74 | 37.6 | 4 |
| Wiener + recorte (a=1) | 0.876 / 0.463 / 0.899 | 0.886 / 0.666 / 0.904 | 0.74 | 25.8 | 5 |
| Wiener, contraste 0,8 | 0.871 / 0.454 / 0.769 | 0.902 / 0.700 / 0.905 | 0.62 | 16.0 | 5 |
| Wiener, contraste 0,6 | 0.855 / 0.392 / 0.665 | 0.913 / 0.718 / 0.905 | 0.48 | 5.8 | 5 |
| PGD-10 (a=0,8) | 0.877 / 0.445 / 0.780 | 0.909 / 0.678 / 0.912 | 0.64 | 24.4 | 55 |
| PGD-30 (a=0,8) | 0.878 / 0.446 / 0.781 | 0.910 / 0.678 / 0.914 | 0.64 | 24.9 | 163 |
| PGD-300 (referência) | 0.878 / 0.446 / 0.781 | 0.910 / 0.678 / 0.914 | 0.64 | 24.9 | 1619 |
| estilo ChromaCorrect (Adam-300) | 0.881 / 0.446 / 0.948 | 0.898 / 0.633 / 0.959 | 0.71 | 8.8 | 2653 |
| Wiener força 0 (λ=0,32), contraste 0,8 | 0.862 / 0.394 / 0.748 | 0.895 / 0.639 / 0.878 | 0.60 | 3.9 | 5 |
| Wiener força 0,3 (λ=0,16), contraste 0,8 | 0.868 / 0.430 / 0.759 | 0.900 / 0.672 / 0.891 | 0.61 | 11.3 | 5 |
| Wiener força 1 (λ=0,03), contraste 0,8 | 0.868 / 0.447 / 0.781 | 0.897 / 0.720 / 0.921 | 0.61 | 20.7 | 5 |
| PGD-30 força 0,3 | 0.876 / 0.445 / 0.773 | 0.908 / 0.676 / 0.905 | 0.63 | 21.2 | 162 |
| PGD-30 força 0,9 | 0.879 / 0.446 / 0.789 | 0.911 / 0.679 / 0.923 | 0.64 | 26.3 | 162 |
| PGD-30 contraste 1,0 | 0.881 / 0.445 / 0.911 | 0.895 / 0.630 / 0.913 | 0.76 | 1.6 | 162 |
| PGD-30 contraste 0,6 | 0.863 / 0.431 / 0.675 | 0.919 / 0.733 / 0.914 | 0.51 | 15.7 | 165 |

- PGD-10 (a=0,8) alcança 97%, 100%, 46% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- PGD-30 (a=0,8) alcança 100%, 100%, 49% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- Wiener, contraste 0,8 alcança 60%, 142%, 38% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.

## s=3

| algoritmo | SSIM texto / linhas / foto | SSIM afim texto / linhas / foto | contraste | recorte % | ms |
|---|---|---|---|---|---|
| original | 0.829 / 0.211 / 0.794 | 0.840 / 0.323 / 0.798 | 0.64 | 0.0 | 0 |
| nitidez convencional q=1 | 0.832 / 0.211 / 0.817 | 0.840 / 0.323 / 0.819 | 0.66 | 41.1 | 4 |
| Wiener + recorte (a=1) | 0.842 / 0.242 / 0.833 | 0.840 / 0.362 / 0.832 | 0.71 | 19.7 | 5 |
| Wiener, contraste 0,8 | 0.841 / 0.233 / 0.732 | 0.852 / 0.386 / 0.833 | 0.58 | 12.4 | 5 |
| Wiener, contraste 0,6 | 0.830 / 0.208 / 0.643 | 0.861 / 0.417 / 0.833 | 0.45 | 6.6 | 5 |
| PGD-10 (a=0,8) | 0.837 / 0.219 / 0.728 | 0.857 / 0.380 / 0.840 | 0.56 | 19.4 | 55 |
| PGD-30 (a=0,8) | 0.838 / 0.220 / 0.730 | 0.858 / 0.381 / 0.843 | 0.56 | 20.9 | 161 |
| PGD-300 (referência) | 0.838 / 0.220 / 0.730 | 0.858 / 0.381 / 0.843 | 0.56 | 21.0 | 1605 |
| estilo ChromaCorrect (Adam-300) | 0.829 / 0.221 / 0.879 | 0.854 / 0.345 / 0.929 | 0.53 | 9.1 | 2687 |
| Wiener força 0 (λ=0,32), contraste 0,8 | 0.826 / 0.177 / 0.701 | 0.845 / 0.308 / 0.808 | 0.53 | 2.8 | 5 |
| Wiener força 0,3 (λ=0,16), contraste 0,8 | 0.835 / 0.206 / 0.717 | 0.850 / 0.353 / 0.822 | 0.56 | 8.1 | 5 |
| Wiener força 1 (λ=0,03), contraste 0,8 | 0.843 / 0.254 / 0.744 | 0.851 / 0.400 / 0.846 | 0.59 | 15.5 | 5 |
| PGD-30 força 0,3 | 0.835 / 0.218 / 0.721 | 0.855 / 0.377 / 0.831 | 0.55 | 17.4 | 160 |
| PGD-30 força 0,9 | 0.840 / 0.221 / 0.739 | 0.860 / 0.385 / 0.855 | 0.56 | 23.7 | 160 |
| PGD-30 contraste 1,0 | 0.839 / 0.217 / 0.839 | 0.845 / 0.335 / 0.841 | 0.68 | 1.5 | 161 |
| PGD-30 contraste 0,6 | 0.828 / 0.216 / 0.640 | 0.866 / 0.460 / 0.843 | 0.43 | 13.9 | 160 |

- PGD-10 (a=0,8) alcança 95%, 98%, 32% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- PGD-30 (a=0,8) alcança 100%, 100%, 34% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- Wiener, contraste 0,8 alcança 71%, 110%, 27% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.

## s=4,5

| algoritmo | SSIM texto / linhas / foto | SSIM afim texto / linhas / foto | contraste | recorte % | ms |
|---|---|---|---|---|---|
| original | 0.796 / 0.029 / 0.729 | 0.799 / 0.028 / 0.731 | 0.59 | 0.0 | 0 |
| nitidez convencional q=1 | 0.797 / 0.029 / 0.741 | 0.799 / 0.028 / 0.741 | 0.61 | 43.6 | 4 |
| Wiener + recorte (a=1) | 0.796 / 0.079 / 0.743 | 0.798 / 0.103 / 0.745 | 0.59 | 9.1 | 5 |
| Wiener, contraste 0,8 | 0.796 / 0.076 / 0.659 | 0.805 / 0.111 / 0.746 | 0.48 | 5.9 | 5 |
| Wiener, contraste 0,6 | 0.791 / 0.068 / 0.590 | 0.808 / 0.116 / 0.746 | 0.36 | 0.4 | 5 |
| PGD-10 (a=0,8) | 0.803 / 0.063 / 0.677 | 0.814 / 0.076 / 0.765 | 0.51 | 7.8 | 54 |
| PGD-30 (a=0,8) | 0.804 / 0.069 / 0.679 | 0.815 / 0.087 / 0.768 | 0.51 | 9.4 | 160 |
| PGD-300 (referência) | 0.804 / 0.069 / 0.679 | 0.815 / 0.087 / 0.768 | 0.51 | 9.5 | 1584 |
| estilo ChromaCorrect (Adam-300) | 0.795 / 0.114 / 0.809 | 0.810 / 0.165 / 0.866 | 0.44 | 12.8 | 2623 |
| Wiener força 0 (λ=0,32), contraste 0,8 | 0.789 / 0.059 / 0.642 | 0.795 / 0.080 / 0.722 | 0.45 | 0.0 | 5 |
| Wiener força 0,3 (λ=0,16), contraste 0,8 | 0.792 / 0.069 / 0.647 | 0.799 / 0.099 / 0.731 | 0.46 | 0.6 | 5 |
| Wiener força 1 (λ=0,03), contraste 0,8 | 0.801 / 0.077 / 0.677 | 0.808 / 0.111 / 0.762 | 0.52 | 10.1 | 5 |
| PGD-30 força 0,3 | 0.802 / 0.053 / 0.671 | 0.812 / 0.059 / 0.757 | 0.51 | 5.6 | 161 |
| PGD-30 força 0,9 | 0.806 / 0.093 / 0.688 | 0.818 / 0.135 / 0.781 | 0.52 | 13.7 | 161 |
| PGD-30 contraste 1,0 | 0.803 / 0.069 / 0.766 | 0.806 / 0.081 / 0.767 | 0.62 | 1.5 | 160 |
| PGD-30 contraste 0,6 | 0.798 / 0.064 / 0.605 | 0.820 / 0.093 / 0.768 | 0.39 | 2.4 | 160 |

- PGD-10 (a=0,8) alcança 94%, 35%, 25% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- PGD-30 (a=0,8) alcança 100%, 43%, 28% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- Wiener, contraste 0,8 alcança 38%, 61%, 11% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.

## astig s=2 c=2 eixo 30°

| algoritmo | SSIM texto / linhas / foto | SSIM afim texto / linhas / foto | contraste | recorte % | ms |
|---|---|---|---|---|---|
| original | 0.866 / 0.488 / 0.881 | 0.882 / 0.640 / 0.887 | 0.74 | 0.0 | 0 |
| nitidez convencional q=1 | 0.870 / 0.488 / 0.913 | 0.882 / 0.640 / 0.913 | 0.77 | 41.1 | 4 |
| Wiener + recorte (a=1) | 0.874 / 0.498 / 0.917 | 0.879 / 0.647 / 0.918 | 0.77 | 22.3 | 5 |
| Wiener, contraste 0,8 | 0.869 / 0.470 / 0.784 | 0.894 / 0.675 / 0.919 | 0.64 | 14.9 | 5 |
| Wiener, contraste 0,6 | 0.854 / 0.427 / 0.675 | 0.904 / 0.705 / 0.919 | 0.50 | 5.9 | 5 |
| PGD-10 (a=0,8) | 0.871 / 0.482 / 0.788 | 0.899 / 0.676 / 0.927 | 0.64 | 24.0 | 54 |
| PGD-30 (a=0,8) | 0.871 / 0.482 / 0.789 | 0.899 / 0.676 / 0.928 | 0.64 | 24.9 | 159 |
| PGD-300 (referência) | 0.871 / 0.482 / 0.789 | 0.899 / 0.676 / 0.928 | 0.64 | 24.9 | 1593 |
| estilo ChromaCorrect (Adam-300) | 0.877 / 0.492 / 0.952 | 0.888 / 0.646 / 0.964 | 0.71 | 7.9 | 2618 |
| Wiener força 0 (λ=0,32), contraste 0,8 | 0.858 / 0.432 / 0.756 | 0.885 / 0.647 / 0.893 | 0.61 | 4.4 | 5 |
| Wiener força 0,3 (λ=0,16), contraste 0,8 | 0.865 / 0.461 / 0.771 | 0.891 / 0.667 / 0.907 | 0.63 | 11.2 | 5 |
| Wiener força 1 (λ=0,03), contraste 0,8 | 0.867 / 0.466 / 0.795 | 0.889 / 0.662 / 0.933 | 0.64 | 19.1 | 5 |
| PGD-30 força 0,3 | 0.869 / 0.481 / 0.780 | 0.897 / 0.675 / 0.920 | 0.64 | 21.7 | 160 |
| PGD-30 força 0,9 | 0.873 / 0.483 / 0.797 | 0.901 / 0.677 / 0.937 | 0.65 | 26.3 | 160 |
| PGD-30 contraste 1,0 | 0.875 / 0.491 / 0.925 | 0.886 / 0.644 / 0.927 | 0.77 | 1.5 | 160 |
| PGD-30 contraste 0,6 | 0.858 / 0.442 / 0.679 | 0.909 / 0.723 / 0.928 | 0.50 | 13.3 | 160 |

- PGD-10 (a=0,8) alcança 97%, 100%, 52% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- PGD-30 (a=0,8) alcança 100%, 100%, 54% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.
- Wiener, contraste 0,8 alcança 68%, 97%, 42% (texto, linhas, foto) do ganho de SSIM afim da melhor referência.

## Verificação: gerador de PSF do ChromaCorrect

Portei em numpy `optical_aberration_generator` + `zernike_polynomial_generator` (−2 D, pupila 6 mm, 555 nm, imagem 256 px, campo 0,45°) e medi o raio de 80% da energia (EE80) em volta do centroide:

- PSF como no código deles: EE80 = 0.033°
- mesma óptica de Fourier com o Zernike normalizado na pupila (campo 1,5°, 1024 px): EE80 = 0.301°
- esperado pela óptica geométrica para −2 D: EE80 = 0.307°
- esperado para o desfoque encolhido pelo fator (ρ da grade na borda da pupila)² = 0.114, ou seja -0.23 D: EE80 geométrico = 0.035° (a difração soma um pouco)

## Conclusão (simulação)

1. **Conteúdo parado (texto, padrões, foto): PGD com restrição de caixa**, contraste 0,8, força 0,6, 30 iterações. No s=2 o SSIM afim do texto vai de 0.892 para 0.910, o das linhas de 0.626 para 0.678 e o da foto de 0.872 para 0.914. Para s ≤ 3, o PGD-30 alcança 100–100% do ganho da melhor referência (PGD-300 ou estilo ChromaCorrect) no texto e nas linhas; o PGD-10, 95–100%. Na foto fica mais longe (49% no s=2): fotos pedem mais iterações.
2. **A força quase não muda o PGD** (SSIM afim varia no máximo 0.076 entre força 0,3 e 0,9): o λ já é pequeno. **O contraste é o botão que importa**: 1,0 guarda contraste (retina com 0.76 do alvo no s=2) e ganha pouca estrutura; 0,6 ganha mais estrutura (texto 0.919, linhas 0.733) com a retina em 0.51. É ele que o exame deve calibrar.
3. **Wiener (uma passada só, serve para vídeo e 3D)**, s=2, SSIM afim texto / linhas / foto: força 0 (λ=0,32) 0.895 / 0.639 / 0.878; força 0,6 (λ=0,08, padrão) 0.902 / 0.700 / 0.905; força 1 (λ=0,03) 0.897 / 0.720 / 0.921; sem nada 0.892 / 0.626 / 0.872. Força alta faz halos coloridos (núcleo diferente por canal) e recorta 21% dos valores. O núcleo é o melhor de 9×9 resolvido direto (equações normais); a primeira versão, por FFT e recorte, piorava a imagem (texto 0,776) porque cortava o rabo do inverso. **Vídeo e 3D: Wiener (força 0,6), uma passada por quadro.**
4. **Estilo ChromaCorrect** guarda mais contraste (retina 0.71 contra 0.64 do PGD-30 no s=2) e vai bem na foto (0.959), mas no texto e nas linhas ganha menos estrutura (0.898 / 0.633 contra 0.910 / 0.678). São 300 passos de Adam com FFT da imagem inteira (2653 ms aqui para 288²): dá para pré-calcular no PC, não para rodar por quadro no A23.
5. **Nitidez convencional não é correção**: SSIM afim igual ao original no texto e nas linhas (s=2: 0.892 / 0.626 contra 0.892 / 0.626). Ela deixa a imagem exibida com cara de mais nítida, mas não desfaz a PSF, e recorta 38% dos valores. Ganha só um pouco na foto (0.900 contra 0.872).
6. **Limite físico**: com s=4,5 as linhas finas vão de 0.028 para no máximo 0.165 de SSIM afim, ou seja, continuam ilegíveis. Os ganhos são reais, pequenos e sempre custam contraste (no s=2 a retina fica com 0.64 do contraste do alvo com o PGD-30, contra 0.73 sem correção).
7. **Gerador de PSF do ChromaCorrect: problema verificado numericamente.** O Zernike é normalizado na grade inteira (linspace(−1, 1, tamanho da imagem)), não na pupila; por isso −2 D vira uma PSF de EE80 0.033°, quando o esperado é 0.307°, e o valor bate com o de um desfoque encolhido a -0.23 D (0.035°). Normalizando na pupila, a mesma óptica de Fourier dá 0.301°, o que também confirma a PSF geométrica de `optica.js`. O app usa a PSF geométrica; do ChromaCorrect aproveitei a formulação da otimização (perda após normalização min-max, Adam sobre a imagem recortada em [0, 1]).
