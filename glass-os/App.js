// Glass OS (Expo): o sistema roda inteiro no celular. Este shell nativo dá tela cheia de verdade, tela sempre
// acesa, trava na horizontal no headset, leitor de QR para parear com o PC e entrega arquivos grandes ao motor.
// O motor (janelas espaciais, mundos, mãos com MediaPipe, estéreo) é o app web do projeto, embutido num WebView:
// o Expo Go não traz módulos nativos de visão computacional nem WebRTC, e o WKWebView do iOS traz os dois.
// Gerado por `npm run motor` na pasta de cima (motor/motor.js e assets/motor/).
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { WebView } from 'react-native-webview';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import * as ScreenOrientation from 'expo-screen-orientation';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import MOTOR from './motor/motor';
import ARQUIVOS from './motor/arquivos';
import { lerQR, pedacos } from './ponte.mjs';

export default function App() {
  useKeepAwake(); // usando só gestos ninguém toca na tela
  const web = useRef(null);
  const [permissao, pedirPermissao] = useCameraPermissions();
  const [escaneando, setEscaneando] = useState(false);
  const [semCamera, setSemCamera] = useState(false); // dá para usar sem câmera: toque e mira da cabeça (permanência)
  const lido = useRef(false);
  const js = (codigo) => web.current?.injectJavaScript(`${codigo};true;`);

  // o motor pede arquivos grandes (modelo das mãos, wasm, mundos) que vêm junto com o app: funciona sem internet
  async function enviarArquivo({ id, nome }) {
    try {
      const mod = ARQUIVOS[nome];
      if (!mod) throw new Error(`arquivo desconhecido: ${nome}`);
      const asset = await Asset.fromModule(mod).downloadAsync();
      const b64 = await new File(asset.localUri).base64();
      for (const { parte, fim } of pedacos(b64)) js(`glassNativo.parte(${id}, "${parte}", ${fim})`);
    } catch (e) {
      js(`glassNativo.erro(${id}, ${JSON.stringify(String(e?.message ?? e))})`);
    }
  }

  function aoMensagem(ev) {
    let m;
    try { m = JSON.parse(ev.nativeEvent.data); } catch { return; }
    if (m.tipo === 'arquivo') enviarArquivo(m);
    else if (m.tipo === 'escanear') { lido.current = false; setEscaneando(true); }
    else if (m.tipo === 'paisagem') {
      (m.on ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE) : ScreenOrientation.unlockAsync()).catch(() => {});
    }
  }

  function fecharLeitor() {
    setEscaneando(false);
    js("glassNativo.evento?.({ tipo: 'retomar' })"); // a câmera do leitor pode ter pausado a do motor
  }

  function aoLerQR({ data }) {
    const pc = lerQR(data);
    if (lido.current || !pc) return;
    lido.current = true;
    fecharLeitor();
    js(`glassNativo.evento(${JSON.stringify({ tipo: 'parear', ...pc })})`);
  }

  if (!permissao) return <View style={s.fundo} />;
  if (!permissao.granted && !semCamera) {
    return (
      <View style={[s.fundo, s.centro]}>
        <StatusBar hidden />
        <Text style={s.titulo}>Glass</Text>
        <Text style={s.texto}>O Glass usa a câmera para ver suas mãos. As imagens ficam no celular.</Text>
        <Pressable style={s.botao} onPress={pedirPermissao}><Text style={s.botaoTexto}>Permitir câmera</Text></Pressable>
        <Pressable style={s.secundario} onPress={() => setSemCamera(true)}>
          <Text style={s.secundarioTexto}>Continuar sem câmera (mira da cabeça)</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={s.fundo}>
      <StatusBar hidden />
      <WebView
        ref={web}
        style={s.fundo}
        // http://localhost conta como contexto seguro: câmera, sensores e WebRTC funcionam sem certificado
        source={{ html: MOTOR, baseUrl: 'http://localhost/' }}
        originWhitelist={['*']}
        onMessage={aoMensagem}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        javaScriptEnabled
        domStorageEnabled
        bounces={false}
        scrollEnabled={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        allowsBackForwardNavigationGestures={false}
        setSupportMultipleWindows={false}
        webviewDebuggingEnabled
      />
      {escaneando && (
        <View style={StyleSheet.absoluteFill}>
          <CameraView style={s.fundo} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={aoLerQR} />
          <View style={s.dica}><Text style={s.texto}>Aponte para o QR na tela do Glass no PC</Text></View>
          <Pressable style={[s.botao, s.cancelar]} onPress={fecharLeitor}><Text style={[s.botaoTexto, { color: "#fff" }]}>Cancelar</Text></Pressable>
        </View>
      )}
    </View>
  );
}

// mesmo visual do motor (visionOS): fundo escuro, texto branco, cápsulas; o branco é a ação principal
const s = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: '#000' },
  centro: { alignItems: 'center', justifyContent: 'center', padding: 28, gap: 18, backgroundColor: '#0b0c10' },
  titulo: { color: '#fff', fontSize: 40, fontWeight: '600' },
  texto: { color: 'rgba(255,255,255,0.85)', fontSize: 16, lineHeight: 23, textAlign: 'center' },
  botao: { backgroundColor: '#fff', borderRadius: 999, paddingVertical: 15, paddingHorizontal: 34, minHeight: 50 },
  botaoTexto: { color: '#16181d', fontSize: 16, fontWeight: '600' },
  secundario: { paddingVertical: 12, paddingHorizontal: 20, minHeight: 44 },
  secundarioTexto: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textDecorationLine: 'underline' },
  dica: {
    position: 'absolute', top: 60, left: 24, right: 24, paddingVertical: 12, paddingHorizontal: 18, borderRadius: 22,
    backgroundColor: 'rgba(24,26,31,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
  },
  cancelar: { position: 'absolute', bottom: 40, alignSelf: 'center', backgroundColor: 'rgba(24,26,31,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
});
