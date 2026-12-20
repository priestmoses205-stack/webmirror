/* WebMirror · design-to-code
   A screenshot is a DESIGN REFERENCE, never a rendered image.
   We measure the layout (colours, columns, boxes, text), read the words with OCR,
   then write real HTML/CSS that recreates the page. Admin edits the code before saving. */
(function(){
  var CDN='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js';
  var ocrReady=null;

  function loadScript(src){
    return new Promise(function(res,rej){
      var s=document.createElement('script');s.src=src;s.onload=function(){res()};s.onerror=function(){rej(new Error('ocr load failed'))};document.head.appendChild(s);
    });
  }
  function ensureOcr(){
    if(window.Tesseract)return Promise.resolve();
    if(!ocrReady)ocrReady=loadScript(CDN);
    return ocrReady;
  }
  function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
  function hex(c){function h(n){n=Math.max(0,Math.min(255,Math.round(n)));return ('0'+n.toString(16)).slice(-2)}return '#'+h(c[0])+h(c[1])+h(c[2])}
  function satOf(c){var r=c[0]/255,g=c[1]/255,b=c[2]/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b);return mx===0?0:(mx-mn)/mx}
  function lumOf(c){return (0.2126*c[0]+0.7152*c[1]+0.0722*c[2])/255}
  function mix(c,t){var f=t/100;return [c[0]+(255-c[0])*f,c[1]+(255-c[1])*f,c[2]+(255-c[2])*f]}
  function shade(c,t){var f=t/100;return [c[0]*(1-f),c[1]*(1-f),c[2]*(1-f)]}

  /* ---------- pixel work ---------- */
  function prepare(img,maxW){
    var sc=Math.min(1,(maxW||420)/img.width);
    var W=Math.max(80,Math.round(img.width*sc)),H=Math.max(80,Math.round(img.height*sc));
    var cv=document.createElement('canvas');cv.width=W;cv.height=H;
    var ctx=cv.getContext('2d');ctx.drawImage(img,0,0,W,H);
    return {W:W,H:H,data:ctx.getImageData(0,0,W,H).data,scale:W/img.width};
  }
  function palette(A){
    var hist={},p,i,key,e,total=A.W*A.H;
    for(p=0;p<total;p++){
      i=p*4;key=(A.data[i]>>4)+'-'+(A.data[i+1]>>4)+'-'+(A.data[i+2]>>4);
      e=hist[key]||(hist[key]={n:0,r:0,g:0,b:0});
      e.n++;e.r+=A.data[i];e.g+=A.data[i+1];e.b+=A.data[i+2];
    }
    var arr=Object.keys(hist).map(function(k){var x=hist[k];return {n:x.n,c:[x.r/x.n,x.g/x.n,x.b/x.n]}}).sort(function(a,b){return b.n-a.n});
    var light=null,dark=null,acc=null,txt=null;
    arr.forEach(function(o){
      var l=lumOf(o.c),sa=satOf(o.c);
      if(o.n>total*0.05){
        if(l>0.8&&(!light||o.n>light.n))light=o;
        if(l<0.5&&(!dark||o.n>dark.n))dark=o;
      }
      if(!acc&&o.n>total*0.0004&&o.n<total*0.05&&sa>0.3&&l>0.15&&l<0.85)acc=o.c;
      if(!txt&&o.n>total*0.0004&&o.n<total*0.05&&l<0.42)txt=o.c;
    });
    var bg=light?light.c:(dark?dark.c:arr[0].c);
    var panel=(light&&dark&&dark.n>total*0.08)?dark.c:null;
    var text=txt||shade(bg,78);
    return {bg:bg,panel:panel,accent:acc||[255,107,74],text:text};
  }
  function grayOf(A){
    var n=A.W*A.H,g=new Float32Array(n),d=A.data;
    for(var p=0;p<n;p++){var i=p*4;g[p]=(0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2])/255}
    return g;
  }
  function structMask(A){
    var W=A.W,H=A.H,g=grayOf(A),I=new Float64Array((W+1)*(H+1)),x,y;
    for(y=0;y<H;y++){
      var rs=0;
      for(x=0;x<W;x++){rs+=g[y*W+x];I[(y+1)*(W+1)+(x+1)]=I[y*(W+1)+(x+1)]+rs}
    }
    function area(x0,y0,x1,y1){
      if(x0<0)x0=0;if(y0<0)y0=0;if(x1>W)x1=W;if(y1>H)y1=H;
      var n=(x1-x0)*(y1-y0);
      if(n<=0)return 0;
      return (I[y1*(W+1)+x1]-I[y0*(W+1)+x1]-I[y1*(W+1)+x0]+I[y0*(W+1)+x0])/n;
    }
    var mask=new Uint8Array(W*H),r=4;
    for(y=0;y<H;y++)for(x=0;x<W;x++){
      if(Math.abs(g[y*W+x]-area(x-r,y-r,x+r+1,y+r+1))>0.028)mask[y*W+x]=1;
    }
    return mask;
  }
  function components(mask,W,H){
    var seen=new Uint8Array(W*H),out=[],x,y;
    for(y=0;y<H;y++)for(x=0;x<W;x++){
      var q=y*W+x;
      if(!mask[q]||seen[q])continue;
      var stack=[q],minx=x,maxx=x,miny=y,maxy=y,area=0;seen[q]=1;
      while(stack.length){
        var cur=stack.pop(),cy=(cur/W)|0,cx=cur-cy*W;area++;
        if(cx<minx)minx=cx;if(cx>maxx)maxx=cx;if(cy<miny)miny=cy;if(cy>maxy)maxy=cy;
        var nb=[cx-1,cy,cx+1,cy,cx,cy-1,cx,cy+1];
        for(var k=0;k<8;k+=2){
          var nx=nb[k],ny=nb[k+1];
          if(nx<0||ny<0||nx>=W||ny>=H)continue;
          var ni=ny*W+nx;
          if(mask[ni]&&!seen[ni]){seen[ni]=1;stack.push(ni)}
        }
      }
      out.push({x:minx,y:miny,w:maxx-minx+1,h:maxy-miny+1,area:area});
    }
    return out;
  }
  function ringCoverage(mask,W,H,b){
    var hits=0,total=0,t=Math.max(1,Math.round(Math.min(b.w,b.h)*0.14)),d,x,y;
    for(d=0;d<t;d++){
      var yy1=b.y+d,yy2=b.y+b.h-1-d,xx1=b.x+d,xx2=b.x+b.w-1-d;
      for(x=b.x;x<b.x+b.w;x++){total+=2;if(mask[yy1*W+x])hits++;if(mask[yy2*W+x])hits++}
      for(y=b.y;y<b.y+b.h;y++){total+=2;if(mask[y*W+xx1])hits++;if(mask[y*W+xx2])hits++}
    }
    return total?hits/total:0;
  }
  function rowBg(g,W,H){
    var out=new Float32Array(H);
    for(var y=0;y<H;y++){
      var vals=[];
      for(var x=0;x<W;x+=3)vals.push(g[y*W+x]);
      vals.sort(function(a,b){return a-b});
      out[y]=vals[Math.floor(vals.length/2)]||0;
    }
    return out;
  }
  function findBars(A){
    var W=A.W,H=A.H,g=grayOf(A),bg=rowBg(g,W,H),rows=[];
    for(var y=0;y<H;y++){
      var segs=[],x=0,base=bg[y];
      while(x<W){
        if(Math.abs(g[y*W+x]-base)>0.042){
          var x0=x;
          while(x<W&&Math.abs(g[y*W+x]-base)>0.042)x++;
          if(x-x0>=W*0.06)segs.push({x0:x0,x1:x,y:y});
        }else x++;
      }
      // keep only thin lines: the rows just above and below must look like background
      var keep=[];
      segs.forEach(function(sg){
        var mid=(sg.x0+sg.x1)>>1;
        var up=(y-3>=0)?Math.abs(g[(y-3)*W+mid]-base):1;
        var dn=(y+3<H)?Math.abs(g[(y+3)*W+mid]-base):1;
        if(up<0.02&&dn<0.02)keep.push(sg);
      });
      rows.push(keep);
    }
    var flat=[];
    rows.forEach(function(sg){sg.forEach(function(s){flat.push(s)})});
    var rects=[];
    for(var i=0;i<flat.length;i++){
      var a=flat[i];
      for(var j=0;j<flat.length;j++){
        if(i===j)continue;
        var b=flat[j];
        if(b.y<=a.y)continue;
        var dy=b.y-a.y;
        if(dy<H*0.024||dy>H*0.085)continue;
        if(Math.abs(a.x0-b.x0)>W*0.02||Math.abs(a.x1-b.x1)>W*0.02)continue;
        var w=a.x1-a.x0;
        if(w<W*0.1)continue;
        rects.push({x:a.x0,y:a.y,w:w,h:dy});
      }
    }
    // keep the smallest rect around each area, drop nested duplicates
    rects.sort(function(p,q){return (p.w*p.h)-(q.w*q.h)});
    var out=[];
    rects.forEach(function(r){
      var dup=out.some(function(o){
        return Math.abs(o.x-r.x)<W*0.02&&Math.abs(o.y-r.y)<H*0.01&&Math.abs(o.w-r.w)<W*0.03&&Math.abs(o.h-r.h)<H*0.015;
      });
      if(!dup)out.push(r);
    });
    return out.slice(0,40);
  }
  function innerStats(A,b){
    var x0=Math.round(b.x+b.w*0.28),x1=Math.round(b.x+b.w*0.72),y0=Math.round(b.y+b.h*0.3),y1=Math.round(b.y+b.h*0.7);
    var r=0,g=0,bl=0,n=0,d=A.data,vals=[],y,x;
    for(y=y0;y<y1;y++)for(x=x0;x<x1;x++){
      var i=(y*A.W+x)*4;r+=d[i];g+=d[i+1];bl+=d[i+2];n++;
      if((n%5)===0)vals.push((0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2])/255);
    }
    if(!n)return {c:[255,255,255],mean:1,sd:0};
    var mean=0,k;
    for(k=0;k<vals.length;k++)mean+=vals[k];
    mean/=vals.length||1;
    var v=0;for(k=0;k<vals.length;k++)v+=(vals[k]-mean)*(vals[k]-mean);
    return {c:[r/n,g/n,bl/n],mean:mean,sd:Math.sqrt(v/(vals.length||1))};
  }
  function innerColor(A,b){
    var st=innerStats(A,b);
    return st.c;
  }
  function mergeLines(list){
    list.sort(function(a,b){return a.y-b.y||a.x-b.x});
    var lines=[];
    list.forEach(function(b){
      var hit=null;
      for(var i=0;i<lines.length;i++){
        var L=lines[i];
        var oy=Math.min(L.y+L.h,b.y+b.h)-Math.max(L.y,b.y);
        if(oy>Math.min(L.h,b.h)*0.45&&b.x<L.x+L.w+10&&b.x+b.w>L.x-10){hit=L;break}
      }
      if(hit){
        var x0=Math.min(hit.x,b.x),y0=Math.min(hit.y,b.y),x1=Math.max(hit.x+hit.w,b.x+b.w),y1=Math.max(hit.y+hit.h,b.y+b.h);
        hit.x=x0;hit.y=y0;hit.w=x1-x0;hit.h=y1-y0;
      }else lines.push({x:b.x,y:b.y,w:b.w,h:b.h});
    });
    return lines;
  }

  function measure(img){
    var A=prepare(img,1100),pal=palette(A),W=A.W,H=A.H;
    var mask=structMask(A),comps=components(mask,W,H);
    var inputs=[],buttons=[],texts=[],cards=[];
    comps.forEach(function(b){
      if(b.w<8||b.h<5)return;
      var bw=b.w/W,bh=b.h/H,ar=b.w/b.h,fill=b.area/(b.w*b.h);
      var st=innerStats(A,b),ring=ringCoverage(mask,W,H,b);
      var boxy=(ar>=2.1&&bw>=0.11&&bh>=0.014&&bh<=0.13&&(ring>0.3||fill>0.6)&&st.sd<0.16);
      if(boxy){
        if(satOf(st.c)>0.18||st.mean<0.5){buttons.push(b);return}
        if(st.mean>0.5&&st.sd<0.08){inputs.push(b);return}
        buttons.push(b);return
      }
      if(bw>0.45&&bh>0.4&&st.sd<0.14&&st.mean>0.72){cards.push({b:b,st:st});return}
      if(bh<0.055&&bw<0.97)texts.push(b);
    });
    findBars(A).forEach(function(r){
      var bw=r.w/W,bh=r.h/H,ar=r.w/r.h;
      if(bw<0.12||bh<0.012||bh>0.11||ar<2)return;
      var st=innerStats(A,r);
      if(st.sd>0.09)return;
      var nearIn=inputs.some(function(o){return Math.abs((o.x+o.w/2)-(r.x+r.w/2))<W*0.05&&Math.abs((o.y+o.h/2)-(r.y+r.h/2))<H*0.02});
      var nearBt=buttons.some(function(o){return Math.abs((o.x+o.w/2)-(r.x+r.w/2))<W*0.05&&Math.abs((o.y+o.h/2)-(r.y+r.h/2))<H*0.02});
      if(nearIn||nearBt)return;
      if(satOf(st.c)>0.18||st.mean<0.5)buttons.push(r);
      else if(st.mean>0.5)inputs.push(r);
    });
    texts=mergeLines(texts);
    inputs.sort(function(a,b){return a.y-b.y||a.x-b.x});
    buttons.sort(function(a,b){return b.w*b.h-a.w*a.h});
    var cols=1;
    if(inputs.length>1){
      var xs=inputs.map(function(b){return (b.x+b.w/2)/W}).sort(function(a,b){return a-b});
      var gaps=[];for(var i=1;i<xs.length;i++)gaps.push(xs[i]-xs[i-1]);
      if(Math.max.apply(null,gaps)>0.18)cols=2;
    }
    var btn=buttons[0]||null;
    var btnColor=btn?innerStats(A,btn).c:pal.accent;
    var panelSide=null;
    if(pal.panel){
      var d=A.data,l=0,r=0,y,x;
      for(y=0;y<H;y+=3)for(x=0;x<W;x+=3){
        var i2=(y*W+x)*4;
        var dr=d[i2]-pal.panel[0],dg=d[i2+1]-pal.panel[1],db=d[i2+2]-pal.panel[2];
        if(dr*dr+dg*dg+db*db<900){if(x<W/2)l++;else r++}
      }
      panelSide=l>=r?'left':'right';
    }
    var card=cards.length?cards.sort(function(a,b){return b.b.w*b.b.h-a.b.w*a.b.h})[0]:null;
    return {
      W:W,H:H,scale:A.scale,
      bg:pal.bg,accent:btnColor,text:pal.text,panel:pal.panel,panelSide:panelSide,
      card:card?{bg:card.st.c}:null,
      fields:inputs.map(function(b){return {x:b.x/W,y:b.y/H,w:b.w/W,h:b.h/H}}),
      btn:btn?{x:btn.x/W,y:btn.y/H,w:btn.w/W,h:btn.h/H,color:btnColor}:null,
      lines:texts.map(function(b){return {x:b.x/W,y:b.y/H,w:b.w/W,h:b.h/H}}),
      columns:cols,
      debug:{inputs:inputs.length,buttons:buttons.length,texts:texts.length,comps:comps.length}
    };
  }

  /* ---------- OCR ---------- */
  function preprocess(img){
    var sc=Math.min(3,Math.max(1,2800/img.width));
    var W=Math.round(img.width*sc),H=Math.round(img.height*sc);
    function blank(){
      var cv=document.createElement('canvas');cv.width=W;cv.height=H;
      var ctx=cv.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
      ctx.drawImage(img,0,0,W,H);
      return {cv:cv,ctx:ctx};
    }
    var a=blank(),b=blank();
    try{
      var id=a.ctx.getImageData(0,0,W,H),d=id.data,i,g;
      // grayscale + histogram for an Otsu split
      var hist=new Array(256).fill(0),total=W*H;
      for(i=0;i<d.length;i+=4){g=(0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2])|0;d[i]=d[i+1]=d[i+2]=g;hist[g]++}
      a.ctx.putImageData(id,0,0);
      var sum=0;for(i=0;i<256;i++)sum+=i*hist[i];
      var sumB=0,wB=0,maxVar=0,thr=140;
      for(i=0;i<256;i++){
        wB+=hist[i];if(!wB)continue;
        var wF=total-wB;if(!wF)break;
        sumB+=i*hist[i];
        var mB=sumB/wB,mF=(sum-sumB)/wF,v=wB*wF*(mB-mF)*(mB-mF);
        if(v>maxVar){maxVar=v;thr=i}
      }
      var id2=b.ctx.getImageData(0,0,W,H),d2=id2.data;
      for(i=0;i<d2.length;i+=4){
        var lum=0.2126*d2[i]+0.7152*d2[i+1]+0.0722*d2[i+2];
        var v2=lum>thr?255:0;
        d2[i]=d2[i+1]=d2[i+2]=v2;
      }
      b.ctx.putImageData(id2,0,0);
    }catch(e){}
    return {gray:a.cv,bin:b.cv,W:W,H:H};
  }
  function readCanvas(cv,mode){
    return window.Tesseract.recognize(cv,'eng',{tessedit_pageseg_mode:mode}).then(function(res){
      var words=((res.data&&res.data.words)||[]).filter(function(w){return w.text&&w.text.trim()});
      return words.map(function(w){
        return {text:w.text.trim(),x0:w.bbox.x0,x1:w.bbox.x1,y0:w.bbox.y0,y1:w.bbox.y1,conf:w.confidence||0};
      });
    }).catch(function(){return []});
  }
  function ocr(img){
    return ensureOcr().then(function(){
      var pre=preprocess(img);
      return Promise.all([readCanvas(pre.gray,'6'),readCanvas(pre.bin,'11')]).then(function(sets){
        var out=[];
        sets.forEach(function(list){
          list.forEach(function(w){
            var dup=out.some(function(o){
              var ox=Math.min(o.x1,w.x1)-Math.max(o.x0,w.x0);
              var oy=Math.min(o.y1,w.y1)-Math.max(o.y0,w.y0);
              var minW=Math.min(o.x1-o.x0,w.x1-w.x0),minH=Math.min(o.y1-o.y0,w.y1-w.y0);
              return ox>minW*0.6&&oy>minH*0.5;
            });
            if(!dup&&w.conf>25)out.push(w);
          });
        });
        return out.map(function(w){
          return {text:w.text,x0:w.x0/pre.W,y0:w.y0/pre.H,x1:w.x1/pre.W,y1:w.y1/pre.H,h:(w.y1-w.y0)/pre.H,conf:w.conf};
        });
      });
    }).catch(function(){return []});
  }

  function ocrLines(words){
    if(!words||!words.length)return [];
    var ws=words.slice().sort(function(a,b){return ((a.y0+a.y1)/2)-((b.y0+b.y1)/2)});
    var lines=[];
    ws.forEach(function(w){
      var cy=(w.y0+w.y1)/2,h=Math.max(0.004,w.y1-w.y0),hit=null;
      for(var i=lines.length-1;i>=0&&i>=lines.length-3;i--){
        var L=lines[i];
        var near=Math.abs(cy-L.cy)<Math.max(0.010,Math.max(h,L.h)*0.62);
        var closeX=(w.x0<=L.maxX+0.055&&w.x1>=L.minX-0.055);
        if(near&&closeX){hit=L;break}
      }
      if(hit){
        hit.words.push(w);hit.h=Math.max(hit.h,h);
        hit.minX=Math.min(hit.minX,w.x0);hit.maxX=Math.max(hit.maxX,w.x1);
      }else lines.push({words:[w],cy:cy,h:h,minX:w.x0,maxX:w.x1});
    });
    return lines.map(function(L){
      L.words.sort(function(a,b){return a.x0-b.x0});
      var text=L.words.map(function(w){return w.text}).join(' ').replace(/\s+/g,' ').trim();
      var x0=Math.min.apply(null,L.words.map(function(w){return w.x0}));
      var x1=Math.max.apply(null,L.words.map(function(w){return w.x1}));
      return {text:text,x0:x0,x1:x1,cy:L.cy,h:L.h};
    }).filter(function(L){return L.text}).sort(function(a,b){return a.cy-b.cy});
  }
  var LABEL_RE=/^(e-?mail|email address|password|passcode|pwd|user ?name|username|phone|phone number|mobile|full name|first name|last name|name|otp|one[- ]time code|code|pin|address|company|card number|expiry|cvv|message|subject|workspace|team name)\b/i;
  var BTN_RE=/^(sign in|log ?in|login|continue|submit|next|verify|unlock|send|confirm|create account|sign ?up|register|get started|reset password|save|finish|done|proceed)\b/i;

  function specFrom(m,words){
    var lines=ocrLines(words||[]);
    var used={};
    var s={
      bg:m.bg,text:m.text,accent:m.accent,panel:m.panel,panelSide:m.panelSide,card:m.card,columns:m.columns,
      heading:'',sub:'',fields:[],button:'',btnColor:m.btnColor||m.accent,panelText:''
    };
    var labelLines=[],btnLine=null,rest=[];
    lines.forEach(function(L){
      if(LABEL_RE.test(L.text)&&L.text.length<=42&&L.text.replace(/[^a-z]/gi,'').length>1){labelLines.push(L);return}
      rest.push(L);
    });
    var lastLabelY=labelLines.length?Math.max.apply(null,labelLines.map(function(L){return L.cy})):0;
    var btnCands=rest.filter(function(L){return BTN_RE.test(L.text)&&L.text.length<=32&&L.cy>lastLabelY-0.02});
    if(m.btn){
      var inBox=btnCands.filter(function(L){
        return L.cy>=m.btn.y-0.012&&L.cy<=m.btn.y+m.btn.h+0.012;
      });
      if(inBox.length)btnLine=inBox.sort(function(a,b){return b.h-a.h})[0];
    }
    if(!btnLine&&btnCands.length)btnLine=btnCands.sort(function(a,b){return b.cy-a.cy})[0];
    if(btnLine)rest=rest.filter(function(L){return L!==btnLine});
    // if the pixel button exists, prefer the words sitting inside it
    if(m.btn){
      var inBtn=lines.filter(function(L){
        return L.cy>=m.btn.y-0.006&&L.cy<=m.btn.y+m.btn.h+0.006&&L.x0>=m.btn.x-0.02&&L.x1<=m.btn.x+m.btn.w+0.03;
      }).sort(function(a,b){return b.h-a.h});
      if(inBtn.length){btnLine=inBtn[0];rest=rest.filter(function(L){return L!==inBtn[0]})}
    }
    if(btnLine){
      var raw=btnLine.text.replace(/^[^A-Za-z0-9]+/,'').trim();
      var m2=raw.match(BTN_RE);
      if(m2&&raw.length>m2[0].length+2)raw=m2[0];
      s.button=raw.slice(0,32);
    }else{s.button='';}
    if(s.button)used[s.button]=1;
    // fields from labels, with the line under each label as its placeholder
    var seenY=[];
    labelLines.forEach(function(L){
      if(seenY.some(function(y){return Math.abs(y-L.cy)<0.02}))return;
      seenY.push(L.cy);
      var below=lines.filter(function(o){
        if(o===L||o===btnLine)return false;
        if(labelLines.indexOf(o)>=0)return false;
        if(!(o.cy>L.cy+0.012&&o.cy<L.cy+0.11))return false;
        return o.x0>=L.x0-0.06&&o.x0<=L.x0+0.32;
      }).sort(function(a,b){return a.cy-b.cy});
      var ph=below.length?below[0].text:'';
      var t=(L.text+' '+ph).toLowerCase();
      var type='text';
      if(/password|passcode|pwd/.test(t))type='password';
      else if(/e-?mail|mail address/.test(t))type='email';
      else if(/phone|mobile|whatsapp|tel/.test(t))type='tel';
      var label=L.text.replace(/[:*]+$/,'').trim();
      s.fields.push({label:label,placeholder:(ph&&ph.length<=48?ph:''),type:type,column:0,x:L.x0});
      if(ph)used[ph]=1;
    });
    // columns: from label x positions
    if(s.fields.length>1){
      var xs=s.fields.map(function(f){return f.x}).sort(function(a,b){return a-b});
      var gaps=[];for(var i=1;i<xs.length;i++)gaps.push(xs[i]-xs[i-1]);
      if(Math.max.apply(null,gaps)>0.2){
        s.columns=2;
        var splitAt=(xs[0]+xs[xs.length-1])/2;
        s.fields.forEach(function(f){f.column=f.x>splitAt?1:0});
      }
    }
    if(!s.fields.length){
      // no readable labels: use the pixel boxes, naming each from the line just above it
      if(m.fields.length){
        m.fields.forEach(function(f,i){
          var above=lines.filter(function(L){
            return L.cy>f.y-0.075&&L.cy<f.y+0.004&&L.x0>=f.x-0.05&&L.x0<=f.x+f.w*0.9;
          }).sort(function(a,b){return b.cy-a.cy});
          var inside=lines.filter(function(L){
            return L.cy>f.y&&L.cy<f.y+f.h+0.01&&L.x0>=f.x-0.03&&L.x0<=f.x+f.w*0.9;
          }).sort(function(a,b){return b.h-a.h});
          var lb=above.length?above[0].text.replace(/[:*]+$/,'').trim():'';
          var ph=inside.length?inside[0].text:'';
          var t=(lb+' '+ph).toLowerCase(),type='text';
          if(/password|passcode|pwd/.test(t))type='password';
          else if(/e-?mail|mail/.test(t))type='email';
          else if(/phone|mobile|tel/.test(t))type='tel';
          s.fields.push({label:lb||('Field '+(i+1)),placeholder:(ph&&ph.length<=48?ph:''),type:type,column:(f.x+f.w/2>0.5&&m.columns===2)?1:0,x:f.x});
        });
      }else{
        s.fields=[{label:'Email address',placeholder:'you@company.com',type:'email',column:0,x:0.3},{label:'Password',placeholder:'Enter your password',type:'password',column:0,x:0.3}];
      }
    }
    s.fields.forEach(function(f){delete f.x});
    // heading = biggest line above the first field label, inside the form column
    var formX=0.5;
    if(labelLines.length){
      var lx=labelLines.map(function(L){return L.x0}).sort(function(a,b){return a-b});
      formX=lx[Math.floor(lx.length/2)];
    }
    var inForm=function(L){return L.x0>formX-0.09&&L.x0<formX+0.30};
    var firstY=labelLines.length?labelLines[0].cy:1;
    var cand=rest.filter(function(L){
      if(L.cy>=firstY-0.004||used[L.text]||!inForm(L))return false;
      if(m.btn&&L.cy>=m.btn.y-0.012&&L.cy<=m.btn.y+m.btn.h+0.012)return false;
      return true;
    });
    var head=cand.slice().sort(function(a,b){return b.h-a.h});
    if(head.length){
      s.heading=head[0].text.slice(0,90);
      var subs=cand.filter(function(L){
        if(L===head[0]||L.h>head[0].h*0.95)return false;
        if(Math.abs(L.x0-head[0].x0)>0.12)return false;
        if(L.text.length<10||/@|www|\.com/i.test(L.text))return false;
        return true;
      }).sort(function(a,b){return a.cy-b.cy}).slice(0,2);
      s.sub=subs.map(function(L){return L.text}).join(' ').slice(0,200);
      if(!/^[A-Z0-9]/.test(s.sub)||s.sub.split(/\s+/).length<3)s.sub='';
    }
    if(!s.heading&&rest.length){s.heading=rest.slice().sort(function(a,b){return b.h-a.h})[0].text.slice(0,90)}
    function junk(t){
      if(!t)return true;
      if(/[\]\[|{}=+<>~^_]/.test(t))return true;
      var letters=(t.match(/[A-Za-z]/g)||[]).length;
      return letters<3||letters<t.replace(/\s/g,'').length*0.6;
    }
    if(junk(s.heading)){
      var anyLabel=s.fields.length?s.fields[0].label:'';
      s.heading=/pass/i.test(anyLabel)?'Sign in':(/email|mail/i.test(anyLabel)?'Sign in':'Continue');
    }
    if(junk(s.panelText))s.panelText='';
    if(!s.sub)s.sub='Enter your details to continue.';
    // brand text on the panel side
    if(m.panel){
      var leftSide=(m.panelSide||'left')==='left';
      var pl=rest.filter(function(L){
        if(used[L.text])return false;
        if(leftSide)return L.x1<formX-0.02;
        return L.x0>formX+0.30;
      }).sort(function(a,b){return b.h-a.h});
      s.panelText=pl.length?pl[0].text.slice(0,80):'';
      if(junk(s.panelText))s.panelText='';
    }
    return s;
  }

  /* ---------- code generation ---------- */
  function build(s){
    var bg=hex(s.bg),text=hex(s.text),accent=hex(s.btnColor||s.accent);
    var onAccent=lumOf(s.btnColor||s.accent)>0.62?'#12100E':'#ffffff';
    var muted=hex(mix(s.text,62));
    var line=hex(mix(s.text,86));
    var cardBg=s.card?hex(s.card):(lumOf(s.bg)>0.75?'#ffffff':hex(mix(s.bg,14)));
    var split=!!s.panel;
    var panelRight=s.panelSide==='right';
    var panelBg=s.panel?hex(s.panel):accent;
    var onPanel=lumOf(s.panel||[255,255,255])>0.62?'#12100E':'#ffffff';
    var ff0="Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
    var band=s.band?hex(s.band):'',onBand=s.band?(lumOf(s.band)>0.62?'#12100E':'#ffffff'):'';
    var foot=s.foot?hex(s.foot):'',onFoot=s.foot?(lumOf(s.foot)>0.62?'#12100E':'#ffffff'):'';

    function field(f){
      var t=f.type||'text';
      return '<label class="wmp-l" for="wm-'+esc(f.type)+'-'+Math.random().toString(36).slice(2,6)+'">'+esc(f.label)+'</label>'+
        '<input class="wmp-i" type="'+esc(t)+'" name="'+esc(f.label)+'" placeholder="'+esc(f.placeholder||'')+'"'+(t==='email'?' autocomplete="email"':t==='password'?' autocomplete="current-password"':'')+'>';
    }
    var formInner;
    if(s.columns===2){
      var c0=s.fields.filter(function(f){return !f.column}),c1=s.fields.filter(function(f){return f.column});
      if(!c0.length){c0=s.fields.slice(0,Math.ceil(s.fields.length/2));c1=s.fields.slice(c0.length)}
      formInner='<div class="wmp-row"><div>'+c0.map(field).join('')+'</div><div>'+c1.map(field).join('')+'</div></div>';
    }else{
      formInner=s.fields.map(field).join('');
    }
    var html='<style>'+
      '.wmp{min-height:100vh;display:flex;background:'+bg+';color:'+text+';font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;margin:0}'+
      '.wmp-panel{flex:1 1 46%;background:'+panelBg+';color:'+onPanel+';display:flex;align-items:center;padding:56px 48px}'+
      (panelRight?'.wmp-panel{order:2}':'')+
      '.wmp-panel h2{font-size:30px;line-height:1.15;font-weight:600;margin:0;max-width:16ch}'+
      '.wmp-side{flex:1 1 54%;display:flex;align-items:center;justify-content:center;padding:48px 24px}'+
      '.wmp-card{width:100%;max-width:400px;background:'+cardBg+';border:1px solid '+line+';border-radius:18px;padding:32px;box-shadow:0 18px 50px rgba(20,15,10,.07)}'+
      '.wmp-card.plain{border:0;box-shadow:none;background:transparent;padding:0}'+
      '.wmp h1{font-size:27px;line-height:1.15;font-weight:600;margin:0 0 8px}'+
      '.wmp p{font-size:14.5px;line-height:1.5;color:'+muted+';margin:0 0 22px}'+
      '.wmp-l{display:block;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:'+muted+';margin:16px 0 6px}'+
      '.wmp-i{width:100%;box-sizing:border-box;padding:13px 14px;font:15px inherit;color:'+text+';background:'+hex(mix(s.bg,96))+';border:1px solid '+line+';border-radius:10px;outline:none}'+
      '.wmp-i:focus{border-color:'+accent+';box-shadow:0 0 0 3px '+hex(mix(s.btnColor||s.accent,78))+';background:#fff}'+
      '.wmp-b{width:100%;margin-top:22px;padding:14px;border:0;border-radius:999px;background:'+accent+';color:'+onAccent+';font:600 15px inherit;cursor:pointer}'+
      '.wmp-b:hover{filter:brightness(.95)}'+
      '.wmp-row{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}'+
      '@media(max-width:820px){.wmp{flex-direction:column}.wmp-panel{padding:32px 24px}.wmp-panel h2{font-size:23px}.wmp-side{padding:28px 18px}.wmp-row{grid-template-columns:1fr}}'+
      '</style>'+
      '<div class="wmp">'+
        (band?'<div class="wmp-band" style="flex:1 1 100%;background:'+band+';color:'+onBand+';padding:15px 28px;font:600 12px/1 '+ff0+';letter-spacing:.09em;text-transform:uppercase">'+esc(s.bandText||'')+'</div>':'')+
        (split?'<div class="wmp-panel"><h2>'+esc(s.panelText||'')+'</h2></div>':'')+
        '<div class="wmp-side"><div class="wmp-card'+(split?'':' plain')+'">'+
          '<h1>'+esc(s.heading)+'</h1>'+
          (s.sub?'<p>'+esc(s.sub)+'</p>':'')+
          '<form novalidate>'+formInner+
          '<button class="wmp-b" type="submit">'+esc(s.button||'Continue')+'</button>'+
          '</form>'+
        '</div></div>'+
        (foot?'<div class="wmp-foot" style="flex:1 1 100%;background:'+foot+';color:'+onFoot+';padding:20px 28px;font:400 12.5px/1.6 '+ff0+'">'+esc(s.footText||'')+'</div>':'')+
      '</div>';
    var ff="Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
    html=html.replace('<div class="wmp">','<div class="wmp" style="min-height:100vh;display:flex;flex-wrap:wrap;background:'+bg+';color:'+text+';font-family:'+ff+';margin:0"');
    html=html.replace('<div class="wmp-panel">','<div class="wmp-panel" style="flex:1 1 380px;background:'+panelBg+';color:'+onPanel+';display:flex;align-items:center;padding:56px 48px"');
    html=html.replace('<div class="wmp-side">','<div class="wmp-side" style="flex:1 1 380px;display:flex;align-items:center;justify-content:center;padding:48px 24px"');
    html=html.replace('<div class="wmp-card plain"','<div class="wmp-card plain" style="width:100%;max-width:400px;background:transparent;border:0;padding:0"');
    html=html.replace('<div class="wmp-card"','<div class="wmp-card" style="width:100%;max-width:400px;background:'+cardBg+';border:1px solid '+line+';border-radius:18px;padding:32px;box-shadow:0 18px 50px rgba(20,15,10,.07)"');
    html=html.replace('<h1>','<h1 style="font-size:27px;line-height:1.15;font-weight:600;margin:0 0 8px;color:'+text+'"');
    html=html.replace('<p>','<p style="font-size:14.5px;line-height:1.5;color:'+muted+';margin:0 0 22px"');
    html=html.replace(/<label class="wmp-l"/g,'<label class="wmp-l" style="display:block;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:'+muted+';margin:16px 0 6px"');
    html=html.replace(/<input class="wmp-i"/g,'<input class="wmp-i" style="width:100%;box-sizing:border-box;padding:13px 14px;font-size:15px;color:'+text+';background:'+hex(mix(s.bg,96))+';border:1px solid '+line+';border-radius:10px;outline:none"');
    html=html.replace('<button class="wmp-b"','<button class="wmp-b" style="width:100%;margin-top:22px;padding:14px;border:0;border-radius:999px;background:'+accent+';color:'+onAccent+';font-size:15px;font-weight:600;cursor:pointer"');
    return html;
  }

  /* ---------- public API ---------- */
  function readOne(dataUrl){
    return new Promise(function(resolve){
      var img=new Image();
      img.onload=function(){
        var m;
        try{m=measure(img)}catch(e){m=null}
        ocr(img).then(function(words){
          var spec;
          if(!m){
            spec={bg:[255,255,255],text:[24,24,24],accent:[255,107,74],panel:null,card:null,columns:1,heading:'Sign in',sub:'Enter your details to continue.',fields:[{label:'Email address',placeholder:'you@company.com',type:'email',column:0},{label:'Password',placeholder:'Enter your password',type:'password',column:0}],button:'Continue',btnColor:[255,107,74]};
          }else{
            spec=specFrom(m,words);
          }
          resolve({dataUrl:dataUrl,spec:spec,html:build(spec)});
        });
      };
      img.onerror=function(){resolve(null)};
      img.src=dataUrl;
    });
  }
  function aiCfg(){
    try{
      var st=(JSON.parse(localStorage.getItem('wm_db_v1')||'{}').settings)||{};
      return {key:String(st.aiKey||'').trim(),model:String(st.aiModel||'gemini-2.5-flash').trim()||'gemini-2.5-flash'};
    }catch(e){return {key:'',model:'gemini-2.5-flash'}}
  }
  var AI_PROMPT='Recreate the UI in this screenshot as ONE self-contained HTML document. Put all CSS in a single <style> tag inside the document. Match the colours exactly as they appear (sample the real hex values from the image), the spacing, the type sizes and weights, the alignment and the overall layout. Reproduce every visible word exactly, including labels, headings and button text. Use real form controls: input with the right type (email, password, tel, text), label, button. Keep it responsive and centred like the original. No external images, no external fonts, no scripts, no JavaScript. Return only the HTML document, with no explanation and no markdown fences.';
  async function aiRead(dataUrl,cfg){
    var b64=String(dataUrl).split(',')[1]||'';
    var mime=(String(dataUrl).match(/^data:([^;]+);/)||[])[1]||'image/png';
    var body={contents:[{parts:[{text:AI_PROMPT},{inline_data:{mime_type:mime,data:b64}}]}]};
    var r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(cfg.model)+':generateContent?key='+encodeURIComponent(cfg.key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok){var t='';try{t=await r.text()}catch(e){}throw new Error('AI '+r.status+' '+t.slice(0,120))}
    var j=await r.json();
    var parts=(((j.candidates||[])[0]||{}).content||{}).parts||[];
    var text=parts.map(function(p){return p.text||''}).join('\n');
    var fence=text.match(/```(?:html)?\s*([\s\S]*?)```/i);
    if(fence)text=fence[1];
    text=text.trim();
    if(!/<html|<body|<div|<form/i.test(text))throw new Error('AI returned no HTML');
    return text;
  }
  function fromScreenshots(files,onDone,onError){
    var list=Array.prototype.slice.call(files),out=[],i=0;
    var cfg=aiCfg();
    if(cfg.key){
      function aiNext(){
        if(i>=list.length){onDone(out);return}
        var fr=new FileReader();
        fr.onload=function(){
          aiRead(fr.result,cfg).then(function(html){
            out.push({html:html,spec:null,ai:true,readTxt:'AI '+cfg.model,dataUrl:fr.result});
            i++;aiNext();
          }).catch(function(e){i++;aiNext()});
        };
        fr.onerror=function(){i++;aiNext()};
        fr.readAsDataURL(list[i]);
      }
      aiNext();return;
    }
    function next(){
      if(i>=list.length){onDone(out);return}
      var fr=new FileReader();
      fr.onload=function(){
        readOne(fr.result).then(function(r){
          if(r)out.push(r);
          i++;next();
        }).catch(function(e){i++;next()});
      };
      fr.onerror=function(){i++;next()};
      fr.readAsDataURL(list[i]);
    }
    next();
  }

  /* ---------- review before saving ---------- */
  function review(items,baseName,onSave){
    var css='.wmr{position:fixed;inset:0;background:rgba(20,16,12,.55);backdrop-filter:blur(4px);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px}'+
      '.wmr-in{background:#fff;border-radius:20px;width:100%;max-width:1180px;height:100%;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.3)}'+
      '.wmr-h{display:flex;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid #eee;flex-wrap:wrap}'+
      '.wmr-h b{font-family:Fraunces,Georgia,serif;font-weight:500;font-size:18px;margin-right:auto}'+
      '.wmr-tabs{display:flex;gap:6px;padding:10px 18px;border-bottom:1px solid #eee;overflow:auto}'+
      '.wmr-tab{border:1px solid #e6dfd4;background:#fff;border-radius:999px;padding:6px 14px;font:500 12px Inter,system-ui;cursor:pointer;white-space:nowrap}'+
      '.wmr-tab.on{background:#141210;color:#fff;border-color:#141210}'+
      '.wmr-b{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:0;min-height:0}'+
      '.wmr-b textarea{border:0;border-right:1px solid #eee;padding:16px;font:12.5px/1.6 ui-monospace,Menlo,Consolas,monospace;resize:none;outline:none;background:#FCFAF7;color:#26221c;height:100%}'+
      '.wmr-b iframe{border:0;width:100%;height:100%;background:#fff}'+
      '.wmr-theme{display:flex;gap:16px;align-items:center;padding:9px 18px;border-bottom:1px solid #eee;flex-wrap:wrap;background:#FCFAF7}'+
      '.wmr-theme label{font:600 10.5px Inter,system-ui;color:#8f897f;display:flex;gap:7px;align-items:center;text-transform:uppercase;letter-spacing:.07em}'+
      '.wmr-theme input[type=color]{width:32px;height:26px;border:1px solid #e6dfd4;border-radius:7px;background:#fff;padding:0;cursor:pointer}'+
      '.wmr-theme select{font:12px Inter,system-ui;border:1px solid #e6dfd4;border-radius:8px;padding:5px 7px;background:#fff}'+
      '.wmr-f{display:flex;gap:10px;align-items:center;padding:12px 18px;border-top:1px solid #eee;flex-wrap:wrap}'+
      '.wmr-f .note{font:12px Inter,system-ui;color:#8f897f;margin-right:auto}'+
      '.wmr-btn{border:0;border-radius:999px;padding:11px 20px;font:600 13px Inter,system-ui;cursor:pointer}'+
      '.wmr-btn.pri{background:#FF6B4A;color:#fff}.wmr-btn.gh{background:#F1EDE7;color:#26221c}'+
      '@media(max-width:820px){.wmr-b{grid-template-columns:1fr}.wmr-b textarea{border-right:0;border-bottom:1px solid #eee;min-height:220px}}';
    var style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
    var cur=0;
    var wrap=document.createElement('div');wrap.className='wmr';
    wrap.innerHTML='<div class="wmr-in">'+
      '<div class="wmr-h"><b>Design read · code generated</b><span style="font:12px Inter,system-ui;color:#8f897f">Edit anything, then save and go live</span></div>'+
      '<div class="wmr-tabs" id="wmr-tabs"></div>'+'<div class="wmr-theme" id="wmr-theme"></div>'+
      '<div class="wmr-b"><textarea id="wmr-code" spellcheck="false"></textarea><iframe id="wmr-pv"></iframe></div>'+
      '<div class="wmr-f"><span class="note" id="wmr-note"></span><button class="wmr-btn gh" id="wmr-reset">Undo my edits</button><button class="wmr-btn gh" id="wmr-cancel">Cancel</button><button class="wmr-btn pri" id="wmr-save">Save page</button></div>'+
      '</div>';
    document.body.appendChild(wrap);
    var tabs=wrap.querySelector('#wmr-tabs'),code=wrap.querySelector('#wmr-code'),pv=wrap.querySelector('#wmr-pv'),note=wrap.querySelector('#wmr-note'),saveBtn=wrap.querySelector('#wmr-save');
    var edited=items.map(function(x){return x.html});
    function clone(o){return JSON.parse(JSON.stringify(o||{}))}
    var specs=items.map(function(x){return clone(x.spec)});
    var fonts=items.map(function(){return ''});
    function arr2hex(v){
      if(typeof v==='string')return /^#[0-9a-f]{6}$/i.test(v)?v:'#ffffff';
      if(!v||!v.length)return '#ffffff';
      return '#'+v.slice(0,3).map(function(n){var h=Math.max(0,Math.min(255,Math.round(n))).toString(16);return h.length<2?'0'+h:h}).join('');
    }
    function hex2arr(h){return [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]}
    function applyFont(h,f){
      if(!f)return h;
      var stack=f==='serif'?'Georgia,"Times New Roman",serif':f==='mono'?'ui-monospace,Menlo,Consolas,monospace':'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
      return h.replace(/font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif/g,'font-family:'+stack);
    }
    function show(h){
      code.value=h;
      pv.srcdoc='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}</style></head><body>'+h+'</body></html>';
    }
    function repaint(){
      var sp=specs[cur]||{};
      edited[cur]=applyFont(build(sp),fonts[cur]);
      show(edited[cur]);
      paintTheme();
    }
    function paintTheme(){
      var theme=wrap.querySelector('#wmr-theme');
      if(items[cur]&&items[cur].ai){theme.innerHTML='';return}if(!theme)return;
      var sp=specs[cur]||{};
      var picks=[['bg','Background'],['panel','Panel'],['card','Card'],['text','Text'],['accent','Accent'],['band','Top strip'],['foot','Bottom strip']];
      var html=picks.filter(function(p){return p[0]!=='panel'||sp.panel}).map(function(p){
        var v=p[0]==='accent'?(sp.btnColor||sp.accent):sp[p[0]];
        return '<label>'+p[1]+'<input type="color" data-k="'+p[0]+'" value="'+arr2hex(v)+'"></label>';
      }).join('');
      html+='<label>Font<select id="wmr-font"><option value="">From design</option><option value="sans"'+(fonts[cur]==='sans'?' selected':'')+'>Clean sans</option><option value="serif"'+(fonts[cur]==='serif'?' selected':'')+'>Serif</option><option value="mono"'+(fonts[cur]==='mono'?' selected':'')+'>Mono</option></select></label>';
      html+='<button class="wmr-btn gh" id="wmr-band" style="padding:7px 13px;font-size:12px">'+(sp.band?'Remove top strip':'+ Top strip')+'</button>';
      html+='<button class="wmr-btn gh" id="wmr-foot" style="padding:7px 13px;font-size:12px">'+(sp.foot?'Remove bottom strip':'+ Bottom strip')+'</button>';
      if(sp.panel)html+='<button class="wmr-btn gh" id="wmr-swap" style="padding:7px 13px;font-size:12px">Swap panel side</button>';
      html+='<button class="wmr-btn gh" id="wmr-reread" style="padding:7px 13px;font-size:12px;margin-left:auto">Re-read from screenshot</button>';
      theme.innerHTML=html;
      theme.querySelectorAll('input[type=color]').forEach(function(inp){
        inp.oninput=function(){
          var k=inp.dataset.k,a=hex2arr(inp.value);
          if(k==='accent'){sp.accent=a;if(sp.btnColor)sp.btnColor=a}else sp[k]=a;
          repaint();
        };
      });
      theme.querySelector('#wmr-font').onchange=function(){fonts[cur]=this.value;repaint()};
      var b1=theme.querySelector('#wmr-band');
      if(b1)b1.onclick=function(){
        if(sp.band){delete sp.band;delete sp.bandText}
        else{sp.band=(sp.panel||sp.btnColor||sp.accent||[18,53,43]).slice();sp.bandText=(sp.panelText||'Your brand').slice(0,40)}
        repaint();
      };
      var b2=theme.querySelector('#wmr-foot');
      if(b2)b2.onclick=function(){
        if(sp.foot){delete sp.foot;delete sp.footText}
        else{sp.foot=(sp.panel||sp.btnColor||sp.accent||[18,53,43]).slice();sp.footText='© '+(new Date()).getFullYear()+' · All rights reserved'}
        repaint();
      };
      var b3=theme.querySelector('#wmr-swap');
      if(b3)b3.onclick=function(){sp.panelSide=sp.panelSide==='right'?'left':'right';repaint()};
      theme.querySelector('#wmr-reread').onclick=function(){specs[cur]=clone(items[cur].spec);fonts[cur]='';repaint();toast('Colours re-read from the screenshot')};
    }
    function label(i){return (items.length>1?baseName+' '+(i+1):baseName)}
    function paint(){
      tabs.innerHTML=items.map(function(_,i){return '<button class="wmr-tab'+(i===cur?' on':'')+'" data-i="'+i+'">Page '+(i+1)+'</button>'}).join('');
      tabs.querySelectorAll('.wmr-tab').forEach(function(b){b.onclick=function(){cur=+b.dataset.i;paint()}});
      show(edited[cur]);
      var spec=specs[cur]||{};
      var readTxt=(spec.fields||[]).map(function(f){return f.label}).join(' · ');
      note.textContent=(spec.columns===2?'2 columns · ':'1 column · ')+(spec.fields?spec.fields.length:0)+' field'+((spec.fields&&spec.fields.length===1)?'':'s')+(readTxt?' · read: '+readTxt:'')+' · accent '+arr2hex(spec.btnColor||spec.accent)+' · tweak colours, then save';
      if(items[cur]&&items[cur].ai)note.textContent='Rebuilt by AI from the screenshot · edit the code on the left, then save';
      paintTheme();
    }
    code.addEventListener('input',function(){
      edited[cur]=code.value;
      pv.srcdoc='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}</style></head><body>'+code.value+'</body></html>';
    });
    wrap.querySelector('#wmr-reset').onclick=function(){specs[cur]=clone(items[cur].spec);fonts[cur]='';edited[cur]=items[cur].html;paint();toast('Back to the generated code')};
    wrap.querySelector('#wmr-cancel').onclick=function(){wrap.remove()};
    saveBtn.onclick=function(){
      var out=edited.map(function(h,i){return {name:label(i),html:h,spec:specs[i]||items[i].spec,designRef:items[i].dataUrl}});
      wrap.remove();
      onSave(out);
    };
    paint();
  }

  function debugComps(img){
    var A=prepare(img,1100),pal=palette(A),W=A.W,H=A.H;
    var mask=structMask(A),comps=components(mask,W,H),out=[];
    comps.forEach(function(b){
      if(b.w<8||b.h<5)return;
      var st=innerStats(A,b);
      out.push({x:+(b.x/W).toFixed(3),y:+(b.y/H).toFixed(3),w:+(b.w/W).toFixed(3),h:+(b.h/H).toFixed(3),
        ar:+(b.w/b.h).toFixed(1),fill:+(b.area/(b.w*b.h)).toFixed(2),ring:+ringCoverage(mask,W,H,b).toFixed(2),
        mean:+st.mean.toFixed(2),sd:+st.sd.toFixed(2),sat:+satOf(st.c).toFixed(2)});
    });
    return {W:W,H:H,bg:pal.bg,panel:pal.panel,comps:out};
  }
  window.WMDesign={fromScreenshots:fromScreenshots,review:review,measure:measure,specFrom:specFrom,build:build,readOne:readOne,debugComps:debugComps,ocrLines:ocrLines,ocr:ocr};
})();
