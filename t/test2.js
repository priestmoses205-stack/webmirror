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
const img={width:data.iw,height:data.ih};
const m=window.WMDesign.measure(img);
// fabricate OCR words roughly where they are in this design (normalised coords)
function w(text,x0,y0,wd,hh){return {text:text,x0:x0,y0:y0,x1:x0+wd,y1:y0+hh,h:hh,conf:90}}
const words=[
 w('Manage',0.055,0.44,0.09,0.03),w('every',0.15,0.44,0.07,0.03),w('client',0.23,0.44,0.07,0.03),w('in',0.31,0.44,0.03,0.03),w('one',0.35,0.44,0.05,0.03),w('calm',0.41,0.44,0.06,0.03),
 w('place.',0.055,0.485,0.08,0.03),
 w('Sign',0.54,0.315,0.05,0.035),w('in',0.60,0.315,0.03,0.035),w('to',0.63,0.315,0.03,0.035),w('your',0.67,0.315,0.06,0.035),w('workspace',0.74,0.315,0.11,0.035),
 w('Welcome',0.54,0.375,0.09,0.022),w('back.',0.64,0.375,0.05,0.022),w('Use',0.70,0.375,0.04,0.022),w('your',0.75,0.375,0.05,0.022),w('work',0.81,0.375,0.05,0.022),w('email',0.87,0.375,0.05,0.022),w('to',0.93,0.375,0.02,0.022),w('continue.',0.54,0.398,0.08,0.022),
 w('EMAIL',0.54,0.455,0.06,0.018),w('ADDRESS',0.61,0.455,0.08,0.018),
 w('you@company.com',0.55,0.50,0.15,0.022),
 w('PASSWORD',0.54,0.552,0.09,0.018),
 w('Enter',0.55,0.597,0.05,0.022),w('your',0.61,0.597,0.04,0.022),w('password',0.66,0.597,0.08,0.022),
 w('Sign',0.71,0.628,0.04,0.024),w('in',0.76,0.628,0.02,0.024)
];
const spec=window.WMDesign.specFrom(m,words);
console.log(JSON.stringify(spec,null,1));
const html=window.WMDesign.build(spec);
fs.writeFileSync('t/gen.html','<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">'+html+'</body></html>');
console.log('bytes',html.length);
console.log('--- lines');
window.WMDesign.ocrLines(words).forEach(L=>console.log(L.cy.toFixed(3),JSON.stringify(L.text)));
