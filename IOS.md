# Glass OS no iPhone

O IPA inclui o motor, os ambientes e o modelo de mãos. Depois de assinar e instalar o app, abra-o sem o servidor Expo. O PC continua necessário para transmitir as janelas do Windows. O rastreamento do ambiente usa o motor do Glass. Esta versão ainda não integra ARKit ou LiDAR.

## Instalação pelo SideStore

1. Configure o [SideStore](https://docs.sidestore.io/docs/installation/install.html) e confirme que ele consegue renovar a própria assinatura.
2. Em **Sources**, adicione a fonte abaixo. Confira o nome **Glass OS**, o desenvolvedor **WalliceCariasPerussio** e as permissões antes de instalar.

   https://raw.githubusercontent.com/WalliceCariasPerussio/Glass/main/store.json

3. Se preferir instalar pelo arquivo, use a [página de versões](https://github.com/WalliceCariasPerussio/Glass/releases) e baixe `Glass.ipa` no iPhone. Em **My Apps**, toque em **+** e escolha o arquivo. O SideStore faz a assinatura no dispositivo.
4. Abra o Glass fora do visor. Permita o acesso à câmera para os gestos, aos sensores para a orientação e à rede local para usar o PC. Teste sentado. Para conectar o Windows, leia o QR da janela **Glass no PC** pelo leitor interno do Glass. Esse código é privado.

## Gerar o IPA

No GitHub, abra **Actions → Glass iOS → Run workflow** na branch `main`. O fluxo gera um projeto iOS com Expo Prebuild num Mac, compila em Release para iPhone físico e confere a arquitetura arm64, o identificador e o pacote JavaScript. Extraia o artefato **Glass-iPhone** para obter o IPA sem assinatura. Não envie credenciais Apple ou arquivos de pareamento ao GitHub.

## Atualizar a fonte

Publique o arquivo como `Glass.ipa` em uma nova release no repositório Glass. Use um número de build novo. Obtenha os metadados com `gh api repos/WalliceCariasPerussio/Glass/releases/tags/TAG` e salve a resposta em UTF-8 como `release.json`. Na raiz, execute `python scripts/fonte-ios.py Glass.ipa release.json`. O script verifica o pacote e compara o SHA-256 com o da release. Confira o diff de `store.json` e publique esse arquivo na branch `main`. A fonte só muda após essa etapa.
