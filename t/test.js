const fs=require('fs');
const data=JSON.parse(fs.readFileSync('t/px.json'));
const W=data.W,H=data.H,px=Uint8Array.from(data.px);
const rgba=new Uint8ClampedArray(W*H*4);
for(let i=0;i<W*H;i++){rgba[i*4]=px[i*3];rgba[i*4+1]=px[i*3+1];rgba[i*4+2]=px[i*3+2];rgba[i*4+3]=255}
global.window={};
global.document={
  createElement(t){
    if(t!=='canvas')return {style:{},setAttribute(){},appendChild(){}};
    return {width:0,height:0,getContext(){return {drawImage(){},getImageData(){return {data:rgba}}}}};
  },
  head:{appendChild(el){setTimeout(()=>el.onerror&&el.onerror(new Error('no net')),0)}}
};
global.Image=function(){};
eval(fs.readFileSync('design.js','utf8'));
const img={width:data.iw,height:data.ih};
const t0=Date.now();
const m=window.WMDesign.measure(img);
console.log('ms',Date.now()-t0,'debug',m.debug,'cols',m.columns,'panel',!!m.panel,m.panelSide);
console.log('bg',m.bg.map(Math.round),'accent',m.accent.map(Math.round),'text',m.text.map(Math.round));
const spec=window.WMDesign.specFrom(m,[]);
console.log('spec',JSON.stringify({heading:spec.heading,sub:spec.sub,button:spec.button,panelText:spec.panelText,fields:spec.fields}));
const html=window.WMDesign.build(spec);
fs.writeFileSync('t/gen.html','<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">'+html+'</body></html>');
console.log('bytes',html.length);
const dbg=window.WMDesign.debugComps(img);
dbg.comps.filter(c=>c.w>0.1&&c.h>0.01&&c.h<0.2).forEach(c=>console.log(JSON.stringify(c)));
