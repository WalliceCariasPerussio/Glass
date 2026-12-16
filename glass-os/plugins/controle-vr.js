// Plugin do Expo: o controle Bluetooth do VR Box vira o controle do Glass (injeta código no MainActivity.kt, porque o
// Voltar fecharia o app e o clique cairia onde estiver a setinha do mouse, não no que a mira aponta).
// Medido no A23 em 16/12/2026 (getevent, botão por botão): o controle só tem 4 sinais. No modo @+D: A e R1 = clique
// (BTN_MOUSE), B e R2 = Voltar (BTN_SIDE), C/D = volume +/−; o @ sozinho não manda nada. No modo @+C os pares se
// repetem (A=R1, B=R2): estão ligados juntos dentro do controle.
// No Glass: R1/A aperta e solta onde a mira aponta (só no headset; fora dele é um clique de mouse comum), o direcional
// rola e, para os lados, é a lupa da janela do PC (só no headset), R2/B volta/desfaz (eventos 'controleVR' para o
// motor), C/D continuam sendo o volume do Android. Só aparelho externo: a tela e os botões do celular seguem iguais.
const { withMainActivity } = require('expo/config-plugins');

const MARCA = '// controle do VR Box (plugins/controle-vr.js)';
const IMPORTS = [
  'import android.content.pm.ActivityInfo', 'import android.view.InputDevice', 'import android.view.KeyEvent',
  'import android.view.MotionEvent', 'import com.facebook.react.ReactApplication',
  'import com.facebook.react.modules.core.DeviceEventManagerModule',
];
const CORPO = `
  ${MARCA}
  private fun vrExterno(d: InputDevice?) = d != null && Build.VERSION.SDK_INT >= 29 && d.isExternal

  // o app só trava na horizontal durante o modo headset (App.js, mensagem 'paisagem' do motor)
  private fun vrHeadset() = requestedOrientation == ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE

  private fun vrMouse(e: MotionEvent) = e.isFromSource(InputDevice.SOURCE_MOUSE) && vrExterno(e.device) && vrHeadset()

  private fun vrEmitir(botao: String) {
    (application as ReactApplication).reactHost?.currentReactContext
      ?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)?.emit("controleVR", botao)
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean { // B/R2: Voltar do controle não fecha o app
    if (event.keyCode != KeyEvent.KEYCODE_BACK || !vrExterno(event.device)) return super.dispatchKeyEvent(event)
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) vrEmitir("voltar")
    return true
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean { // A/R1 no headset: aperta e solta onde a mira aponta
    if (!vrMouse(event)) return super.dispatchTouchEvent(event)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> vrEmitir("aperta")
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> vrEmitir("solta")
    }
    return true
  }

  private var vrRolagem = 0f
  private var vrZoom = 0f

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
    if (!vrMouse(event)) return super.dispatchGenericMotionEvent(event)
    // direcional no headset: rola (a janela do PC sob a mira) em vez de mexer a setinha. Medido: ±16–24 a cada ~45 ms
    if (event.actionMasked == MotionEvent.ACTION_HOVER_MOVE) {
      vrRolagem += event.getAxisValue(MotionEvent.AXIS_RELATIVE_Y)
      while (vrRolagem <= -60f) { vrRolagem += 60f; vrEmitir("rolar+1") }
      while (vrRolagem >= 60f) { vrRolagem -= 60f; vrEmitir("rolar-1") }
      vrZoom += event.getAxisValue(MotionEvent.AXIS_RELATIVE_X) // para os lados: lupa (passos mais espaçados)
      while (vrZoom >= 150f) { vrZoom -= 150f; vrEmitir("zoom+1") }
      while (vrZoom <= -150f) { vrZoom += 150f; vrEmitir("zoom-1") }
      return true
    }
    val botao = event.actionMasked == MotionEvent.ACTION_BUTTON_PRESS || event.actionMasked == MotionEvent.ACTION_BUTTON_RELEASE
    return if (botao) true else super.dispatchGenericMotionEvent(event)
  }
`;

function injetar(src) {
  if (src.includes(MARCA)) return src;
  const faltam = IMPORTS.filter((i) => !src.includes(i)).join('\n');
  const comImports = src.replace(/^import android\.os\.Bundle$/m, (l) => `${l}\n${faltam}`);
  if (comImports === src) throw new Error('controle-vr: MainActivity.kt sem "import android.os.Bundle"');
  const fim = comImports.lastIndexOf('}');
  return `${comImports.slice(0, fim)}${CORPO}}\n`;
}

module.exports = (config) => withMainActivity(config, (c) => {
  c.modResults.contents = injetar(c.modResults.contents);
  return c;
});
module.exports.injetar = injetar;
