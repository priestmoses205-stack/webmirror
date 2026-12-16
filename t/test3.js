const fs=require('fs');
const data=JSON.parse(fs.readFileSync('t/px.json'));
const W=data.W,H=data.H,px=Uint8Array.from(data.px);
const rgba=new Uint8ClampedArray(W*H*4);
for(let i=0;i<W*H;i++){rgba[i*4]=px[i*3];rgba[i*4+1]=px[i*3+1];rgba[i*4+2]=px[i*3+2];rgba[i*4+3]=255}
global.window={};
global.document={createElement(t){if(t!=='canvas')return {style:{},setAttribute(){},appendChild(){}};
  return {width:0,height:0,getContext(){return {drawImage(){},getImageData(){return {data:rgba}}}}};},
  head:{appendChild(el){setTimeout(()=>el.onerror&&el.onerror(new Error('no net')),0)}}};
global.Image=function(){};
eval(fs.readFileSync('design.js','utf8'));
const m=window.WMDesign.measure({width:data.iw,height:data.ih});
console.log('inputs',m.fields.length,'buttons',m.btn?1:0,'cols',m.columns,'debug',JSON.stringify(m.debug));
m.fields.forEach(f=>console.log('  field y',f.y.toFixed(3),'x',f.x.toFixed(3),'w',f.w.toFixed(3),'h',f.h.toFixed(3)));
