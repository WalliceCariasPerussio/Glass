"""Regenerate the SideStore feed from a verified GitHub release of Glass. Usage: python scripts/fonte-ios.py Glass.ipa release.json"""
import hashlib
import json
import plistlib
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = 'WalliceCariasPerussio/Glass'
BUNDLE = 'com.wallicecariasperussio.glassos'


def metadata(ipa):
    with zipfile.ZipFile(ipa) as archive:
        if archive.testzip():
            raise ValueError('IPA corrompido')
        names = archive.namelist()
        [path] = [p for p in names if re.fullmatch(r'Payload/[^/]+\.app/Info.plist', p)]
        info = plistlib.loads(archive.read(path))
        base = path[:-len('Info.plist')]
        if info['CFBundleIdentifier'] != BUNDLE or 'iPhoneOS' not in info['CFBundleSupportedPlatforms']:
            raise ValueError('O pacote não é o Glass para iPhone físico')
        if any('.appex/' in p or p.endswith(('.mobileprovision', '.p12', '.pem')) for p in names):
            raise ValueError('Revise extensões, permissões e assinatura antes de publicar')
        for key in ['main.jsbundle', info['CFBundleExecutable']]:
            if archive.getinfo(base + key).file_size < 1:
                raise ValueError('Arquivo vazio: ' + key)
    return info


def update(ipa, release, output):
    info = metadata(ipa)
    [asset] = [a for a in release['assets'] if a['name'] == 'Glass.ipa']
    url = asset['browser_download_url']
    digest = hashlib.sha256(ipa.read_bytes()).hexdigest()
    if url != f"https://github.com/{REPO}/releases/download/{release['tag_name']}/Glass.ipa":
        raise ValueError('Endereço inesperado')
    if release['draft'] or asset['size'] != ipa.stat().st_size or asset['digest'] != 'sha256:' + digest:
        raise ValueError('A publicação não corresponde ao IPA local')
    version = dict(version=info['CFBundleShortVersionString'], buildVersion=info['CFBundleVersion'],
                   date=release['published_at'], size=asset['size'], sha256=digest,
                   minOSVersion=info['MinimumOSVersion'], downloadURL=url)
    privacy = {k: v for k, v in info.items() if k.startswith('NS') and k.endswith('UsageDescription')}
    icon = f'https://raw.githubusercontent.com/{REPO}/main/glass-os/assets/icon.png'
    app = dict(name='Glass OS', bundleIdentifier=BUNDLE, developerName='WalliceCariasPerussio',
               localizedDescription='Janelas espaciais no iPhone com gestos das mãos e conexão opcional ao PC.',
               iconURL=icon, appPermissions=dict(entitlements=[], privacy=privacy), versions=[version])
    if output.exists():
        [previous] = json.loads(output.read_text(encoding='utf8'))['apps']
        if previous['bundleIdentifier'] != BUNDLE:
            raise ValueError('Fonte de outro aplicativo')
        app['versions'].extend(v for v in previous['versions']
                               if (v['version'], v['buildVersion']) != (version['version'], version['buildVersion']))
    source = dict(name='Glass OS', iconURL=icon, website=f'https://github.com/{REPO}', apps=[app], news=[])
    output.write_text(json.dumps(source, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    update(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text(encoding='utf-8-sig')), ROOT / 'store.json')
