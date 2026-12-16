// Fala (speechSynthesis) e escuta (reconhecimento de voz do Chrome) em português. O reconhecimento do Chrome manda o
// áudio para o servidor do Google; sem ele o exame segue pelo controle do VR Box ou pelo teclado.

export function criarVoz() {
  const synth = globalThis.speechSynthesis;
  const Rec = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
  let rec = null, aoOuvir = null, escutando = false, falando = false;
  const vozPt = () => synth?.getVoices().find((v) => /pt[-_]BR/i.test(v.lang)) ?? synth?.getVoices().find((v) => /^pt/i.test(v.lang));
  const ligar = () => { if (escutando && !falando) try { rec.start(); } catch { /* já ligado */ } };

  const api = {
    ouvidoOk: !!Rec,
    // fala e espera terminar (com limite: sem voz instalada o onend pode nunca vir)
    falar(texto) {
      return new Promise((ok) => {
        if (!synth) return ok();
        falando = true;
        try { rec?.abort(); } catch { /* parado */ } // não ouvir a própria voz ("melhor ou pior?")
        const fim = () => { clearTimeout(t); falando = false; setTimeout(ligar, 150); ok(); };
        const t = setTimeout(fim, 1200 + texto.length * 85);
        const u = new SpeechSynthesisUtterance(texto);
        u.lang = 'pt-BR'; u.voice = vozPt() ?? null; u.rate = 1.05;
        u.onend = u.onerror = fim;
        synth.cancel(); synth.speak(u);
      });
    },
    // escuta contínua até parar(); cada frase vai para cb(alternativas[])
    escutar(cb) {
      aoOuvir = cb;
      if (!Rec || escutando) return;
      rec = new Rec();
      rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = false; rec.maxAlternatives = 4;
      rec.onresult = (e) => {
        if (falando) return;
        const r = e.results[e.results.length - 1];
        aoOuvir?.([...r].map((a) => a.transcript));
      };
      rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { api.ouvidoOk = false; escutando = false; } };
      rec.onend = () => setTimeout(ligar, 250); // o Android encerra depois de um silêncio
      escutando = true;
      ligar();
    },
    parar() { escutando = false; try { rec?.abort(); } catch { /* parado */ } synth?.cancel(); },
  };
  return api;
}
