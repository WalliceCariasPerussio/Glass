"""Run from repository root with trimesh, manifold3d and reportlab installed."""
import json, subprocess, shutil
from pathlib import Path
import trimesh as t
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.units import mm
from reportlab.lib.pagesizes import A4

out = Path('public/controles')
lib = Path('node_modules/js-aruco2')
(out/'vendor').mkdir(parents=True,exist_ok=True)
for name in ['aruco','cv','posit1','svd']:
    shutil.copy(lib/'src'/f'{name}.js',out/'vendor')
shutil.copy(lib/'LICENSE.txt',out/'vendor')
bits=json.loads(subprocess.check_output(['node','-e',"""console.log(JSON.stringify(new (require('./node_modules/js-aruco2/src/aruco.js').AR.Dictionary)('ARUCO_MIP_36h12').codeList.slice(0,10)))"""]))
# Print with the marked top face on the bed. Flared base at the end of the grip.
head=t.creation.box([48,48,48]).apply_translation([0,0,24])
profile=[(0,47),(19,47),(16,54),(15,66),(16,95),(15,133),(15,143),(18,148),(18,151),(16,153),(0,153),(0,47)]
handle=t.creation.revolve(profile,sections=80)
model=head.union(handle,engine='manifold')
model.export(out/'controle.stl')
check=t.load(out/'controle.stl')
assert check.is_volume and check.body_count==1
print(check.extents,check.volume/1000)
c=Canvas(str(out/'marcadores.pdf'),pagesize=A4)
c.setTitle('Glass | Controles ópticos')
c.scale(mm,mm)
def label(x,y,s,size=9):
    c.setFont('Helvetica-Bold',size*0.35278)
    c.drawString(x,y,s)
label(12,282,'GLASS    /    Controles ópticos',17)
label(12,274,'A4 a 100%  |  Confira a régua antes de cortar. Cada quadrado mede 48 mm. Preto interno: 38 mm.')
for hand in range(2):
    y=214-hand*124
    for j,face in enumerate(['Frente','Direita','Trás','Esquerda','Topo']):
        x=12+(j%3)*65
        b=y-(j//3)*60
        i=5*hand+j
        label(x,b+50,f'{"D" if hand else "E"}  /  {face}   #{i}')
        c.setLineWidth(.12)
        c.setStrokeGray(.65)
        c.rect(x,b,48,48)
        d=38/8
        for row in range(8):
            for col in range(8):
                if row in (0,7) or col in (0,7) or bits[i][(row-1)*6+col-1]=='0':
                    c.rect(x+5+d*col,b+5+d*(7-row),d,d,fill=1,stroke=0)
c.setStrokeGray(0)
c.line(12,19,62,19)
for x in [12,62]: c.line(x,17,x,21)
label(68,18,'50 mm     |     E = mão esquerda    D = mão direita')
label(12,10,'Mantenha o alto do papel para cima nas laterais. No topo, o alto do papel aponta para trás.')
c.save()
