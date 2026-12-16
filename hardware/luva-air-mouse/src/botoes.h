// Lógica dos 2 botões, sem Arduino, para testar no PC (test/botoes_teste.cpp).
#pragma once
#include <stdint.h>

enum Acao : uint8_t { NADA, APERTA, SOLTA, CLIQUE, PAUSA };

struct Botoes {
  // Espera o outro botão por este tempo para saber se foram "os dois juntos" (pausa).
  static const uint32_t JANELA_MS = 80;
  bool antes[2] = {}, enviado[2] = {}, combo = false;
  uint32_t desde[2] = {};

  // a[i] = botão i apertado agora. Põe em saida[i] o que mandar ao PC (PAUSA vem em saida[0]).
  // Devolve true se algum botão mudou fisicamente, para congelar o cursor.
  bool passo(const bool a[2], uint32_t agora, Acao saida[2]) {
    saida[0] = saida[1] = NADA;
    bool mudou = a[0] != antes[0] || a[1] != antes[1];
    for (int i = 0; i < 2; i++) if (a[i] && !antes[i]) desde[i] = agora;
    if (combo) {
      if (!a[0] && !a[1]) combo = false;
    } else if (a[0] && a[1] && !enviado[0] && !enviado[1]) {
      combo = true;
      saida[0] = PAUSA;
    } else {
      for (int i = 0; i < 2; i++) {
        if (a[i] && !enviado[i] && agora - desde[i] >= JANELA_MS) { enviado[i] = true; saida[i] = APERTA; }
        else if (!a[i] && enviado[i]) { enviado[i] = false; saida[i] = SOLTA; }
        else if (!a[i] && antes[i]) saida[i] = CLIQUE;  // toque mais curto que a janela
      }
    }
    antes[0] = a[0];
    antes[1] = a[1];
    return mudou;
  }
};
