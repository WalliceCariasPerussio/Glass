// Teste da lógica dos botões no PC (Prompt do VS Build Tools, nesta pasta):
//   cl /nologo /EHsc /utf-8 botoes_teste.cpp && botoes_teste.exe
#include <cassert>
#include <cstdio>
#include <string>
#include "../src/botoes.h"

// Roda uma sequência: cada letra é 10 ms. '.' nada, 'e' esquerdo, 'd' direito, 'x' os dois.
// Devolve as ações em ordem, como "E+ E- d* P" (+ aperta, - solta, * clique, P pausa).
static std::string roda(const char *seq) {
  Botoes b;
  std::string out;
  uint32_t t = 0;
  for (const char *c = seq; *c; c++, t += 10) {
    bool a[2] = {*c == 'e' || *c == 'x', *c == 'd' || *c == 'x'};
    Acao s[2];
    b.passo(a, t, s);
    for (int i = 0; i < 2; i++) {
      const char *nome = i ? "d" : "e";
      if (s[i] == APERTA) out += std::string(nome) + "+ ";
      if (s[i] == SOLTA) out += std::string(nome) + "- ";
      if (s[i] == CLIQUE) out += std::string(nome) + "* ";
      if (s[i] == PAUSA) out += "P ";
    }
  }
  return out;
}

int main() {
  assert(roda("..eee...") == "e* ");                 // toque rápido = um clique
  assert(roda("..eeeeeeeeeeeeeeee...") == "e+ e- "); // segurar = arrastar
  assert(roda("..ddddddddddddd..") == "d+ d- ");     // botão direito igual
  assert(roda("..eexxxxxxxxxx....") == "P ");        // os dois juntos = só pausa
  assert(roda("..xxxx..xxxx..") == "P P ");          // de novo = volta
  assert(roda("..xxxxeeee...eee..") == "P e* ");     // soltar um de cada vez não clica
  assert(roda("..eeeeeeeeeexxxxxxxxxxx...") == "e+ d+ e- d- "); // esquerdo já valendo + direito = botões normais
  puts("botoes: OK");
}
