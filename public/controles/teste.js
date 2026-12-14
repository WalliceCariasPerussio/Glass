const video=document.querySelector('video'), canvas=document.querySelector('canvas')
const ctx=canvas.getContext('2d',{willReadFrequently:true})
const outputs=document.querySelectorAll('output'), msg=document.querySelector('#msg')
const detector=new AR.Detector({maxHammingDistance:2})
const names=['Esquerda','Direita']
let focal=0, visible=[], frame
const neg=a=>a.map(n=>-n)
const add=(a,b,s)=>a.map((v,i)=>v+s*b[i])
function pose(m,w,h){
  const pts=m.corners.map(p=>({x:p.x-w/2,y:h/2-p.y}))
  const p=new POS.Posit(38,focal||Math.max(w,h)*0.85).pose(pts)
  const [r,u,n]=[0,1,2].map(i=>p.bestRotation.map(row=>row[i]))
  // POSIT uses positive depth. Its third column points into the cube.
  const center=add(p.bestTranslation,n,24)
  const axes=[[r,u,neg(n)],[neg(n),u,neg(r)],[neg(r),u,n],[n,u,r],[r,neg(n),neg(u)]][m.id%5]
  return {id:m.id,center,axes}
}
function analyze(){
  const {width:w,height:h}=canvas
  visible=detector.detect(ctx.getImageData(0,0,w,h)).filter(m=>m.id>=0&&m.id<10)
  for(const m of visible){
    const [a,b,c,d]=m.corners
    m.area=Math.abs((c.x-a.x)*(d.y-b.y)-(c.y-a.y)*(d.x-b.x))/2
  }
  visible.sort((a,b)=>b.area-a.area)
  const f=focal||Math.max(w,h)*0.85
  const project=([x,y,z])=>[w/2+x*f/z,h/2-y*f/z]
  const hands=names.map((name,i)=>{
    const m=visible.find(m=>Math.floor(m.id/5)===i&&m.area>400)
    const p=m&&pose(m,w,h)
    outputs[i].textContent=name+' · sem sinal'
    if(!p||!p.center.concat(...p.axes).every(Number.isFinite)||p.center[2]<=0)return null
    outputs[i].textContent=name+' #'+p.id+' · '+p.center.map((v,j)=>'XYZ'[j]+' '+(v/10).toFixed(1)).join('  ')
    ctx.lineWidth=3
    ctx.strokeStyle=outputs[i].style.color
    ctx.beginPath()
    for(const c of m.corners)ctx.lineTo(c.x,c.y)
    ctx.closePath();ctx.stroke()
    p.axes.forEach((axis,j)=>{
      ctx.strokeStyle=['#ff5454','#50ff94','#589aff'][j]
      ctx.beginPath();ctx.moveTo(...project(p.center));ctx.lineTo(...project(add(p.center,axis,36)));ctx.stroke()
    })
    return p
  })
  window.dispatchEvent(new CustomEvent('glass-controles',{detail:hands}))
  return hands
}
function loop(){
  if(video.readyState>=2){
    const scale=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight))
    const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;focal=0}
    ctx.drawImage(video,0,0,w,h)
    analyze()
  }
  frame=requestAnimationFrame(loop)
}
document.querySelector('#cal').onclick=()=>{
  if(visible.length!==1||visible[0].area<400){msg.textContent='Mostre uma única face de frente, com boa luz, a 40 cm.';return}
  focal=Math.sqrt(visible[0].area)*400/38
  msg.textContent='Escala aproximada ajustada. Focal de '+Math.round(focal)+' px.'
}
const start=document.querySelector('#start')
function stop(){
  cancelAnimationFrame(frame)
  video.srcObject?.getTracks().forEach(t=>t.stop())
  video.srcObject=null;visible=[];focal=0
  start.textContent='Ligar câmera'
  outputs.forEach((o,i)=>o.textContent=names[i]+' · sem sinal')
  ctx.clearRect(0,0,canvas.width,canvas.height)
  window.dispatchEvent(new CustomEvent('glass-controles',{detail:[null,null]}))
}
window.addEventListener('pagehide',stop)
start.onclick=async()=>{
  if(video.srcObject){stop();msg.textContent='Câmera desligada.';return}
  start.disabled=true
  try{
    video.srcObject=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false})
    await video.play()
    start.textContent='Desligar câmera'
    loop()
  }catch(e){stop();msg.textContent='Verifique o HTTPS e a permissão da câmera. '+e.message}
  finally{start.disabled=false}
}
