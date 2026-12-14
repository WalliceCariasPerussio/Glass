import {chromium,webkit} from 'playwright'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
execFileSync('python',['-c',"import pymupdf as pdf;d=pdf.open('public/controles/marcadores.pdf');d[0].get_pixmap().save('.verificacao/optico.png')"])
for(const engine of [chromium,webkit]){
 const b=await engine.launch()
 try{
 const p=await b.newPage()
 p.on('pageerror',console.error)
 await p.goto(pathToFileURL('public/controles/index.html').href)
 const result=await p.evaluate(async url=>{
 const im=new Image();im.src=url;await im.decode()
 canvas.width=im.width;canvas.height=im.height
 ctx.drawImage(im,0,0)
 focal=400*72/25.4
 const hands=analyze()
 const ids=visible.map(m=>m.id).sort()
 const depths=visible.map(m=>pose(m,canvas.width,canvas.height).center[2])
 ctx.clearRect(0,0,canvas.width,canvas.height)
 return {ids,depths,hands:hands.map(h=>h?.id),lost:analyze()}
 },'data:image/png;base64,'+(await import('node:fs')).readFileSync('.verificacao/optico.png').toString('base64'))
 console.log(engine.name(),result)
 assert.deepEqual(result.ids,[0,1,2,3,4,5,6,7,8,9])
 assert.ok(result.depths.every(z=>Math.abs(z-424)<12))
 assert.ok(result.hands[0]<5&&result.hands[1]>=5)
 assert.deepEqual(result.lost,[null,null])
 }finally{await b.close()}
}
