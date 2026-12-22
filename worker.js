// 理事選舉匿名投票系統（Cloudflare Workers + Durable Object，免費方案可用）
// 選票與「哪些序號或裝置投過票」分開存放，兩者沒有關聯，也不記錄 IP 與投票時間。
import { DurableObject } from "cloudflare:workers";

const PAGES = {"/": "<!DOCTYPE html>\n<html lang=\"zh-Hant\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\">\n<meta name=\"format-detection\" content=\"telephone=no\">\n<meta name=\"theme-color\" content=\"#fbe5ea\">\n<title>投票</title>\n<style>\n:root{--ink:#1d1b38;--sub:#605d7a;--line:#d8d3e2;--indigo:#2c2a72;--pink:#fbe5ea;--rose:#efb9c5;--stamp:#d01f2b;--gold:#ffcb52;--paper:#fff}\n*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}\n[hidden]{display:none!important}\nhtml{-webkit-text-size-adjust:100%;text-size-adjust:100%}\nbody{margin:0;background:var(--pink);color:var(--ink);font:17px/1.55 -apple-system,BlinkMacSystemFont,\"PingFang TC\",\"Noto Sans TC\",\"Noto Sans CJK TC\",\"Microsoft JhengHei\",sans-serif}\nbutton,input{font:inherit;color:inherit}\nbutton{cursor:pointer;touch-action:manipulation}\n:focus-visible{outline:3px solid var(--indigo);outline-offset:2px}\n.wrap{max-width:620px;margin:0 auto}\nheader{padding:26px 18px 18px}\nheader p{margin:0}\n#org{font-size:16px}\nh1{word-break:keep-all;overflow-wrap:anywhere;margin:4px 0 10px;font-size:31px;line-height:1.25;font-weight:800;text-wrap:balance}\n#rule{color:var(--sub);font-size:16px}\n.tools{position:sticky;top:0;z-index:5;background:var(--pink);padding:8px 12px 10px;display:flex;gap:8px}\n.tools input,.code input{min-width:0;height:50px;border:0;border-radius:25px;background:var(--paper);padding:0 20px;font-size:17px;-webkit-appearance:none;appearance:none}\n.tools input{flex:1}\n.tools button{flex:none;height:50px;padding:0 8px;border:0;background:none;font-size:16px;font-weight:600;color:var(--indigo)}\nul{list-style:none;margin:0;padding:0}\n#list{display:grid;grid-template-columns:1fr 1fr;margin:0 12px 136px;background:var(--paper);border:2px solid var(--ink);border-width:2px 1px 1px 2px}\n#list li{border:solid var(--ink);border-width:0 1px 1px 0;min-width:0}\n#list label{display:grid;grid-template-columns:1fr auto;align-items:center;gap:2px 8px;min-height:88px;height:100%;padding:8px 10px 10px 12px;cursor:pointer;touch-action:manipulation;position:relative}\n#list input{position:absolute;opacity:0;width:1px;height:1px}\n#list .no{align-self:end}\n.no{color:var(--sub);font-size:15px;font-variant-numeric:tabular-nums}\n#list .nm{grid-column:1;grid-row:2;align-self:start}\n.nm{min-width:0;font-size:21px;line-height:1.3;font-weight:700;overflow-wrap:anywhere}\n.nm small{display:block;font-size:14px;font-weight:400;color:var(--sub)}\n.mark{grid-column:2;grid-row:1/3;width:40px;height:40px;border-radius:50%;border:2px solid var(--rose);display:grid;place-items:center}\n.mark svg{width:21px;height:21px;opacity:0}\n#list input:checked~.mark{border:4px solid var(--stamp)}\n#list input:checked~.mark svg{opacity:1}\n@media(prefers-reduced-motion:no-preference){#list input:checked~.mark{animation:st .16s ease-out}@keyframes st{from{transform:scale(1.5) rotate(-14deg)}}}\n#list li.on{background:#fff3f4}\n#list input:focus-visible~.mark{outline:3px solid var(--indigo);outline-offset:2px}\n.empty{padding:32px 16px;text-align:center}\n.bar{position:fixed;left:0;right:0;bottom:0;z-index:6;background:var(--indigo);color:#fff;padding:12px 16px calc(12px + env(safe-area-inset-bottom))}\n.bar .wrap{display:flex;align-items:center;gap:12px}\n#count{flex:1;font-size:18px}\n#count b{font-size:32px;line-height:1;font-variant-numeric:tabular-nums}\n.go{border:0;border-radius:27px;background:var(--indigo);color:#fff;min-height:54px;padding:0 28px;font-size:18px;font-weight:700}\n.bar .go{background:#fff;color:var(--indigo)}\n.go:disabled{opacity:.45}\n.ghost{border:0;background:none;min-height:54px;padding:0 14px;font-size:18px;font-weight:600;color:var(--indigo)}\n.veil{position:fixed;top:0;right:0;bottom:0;left:0;z-index:20;background:rgba(29,27,56,.66);display:flex;align-items:flex-end;justify-content:center}\n.sheet{width:100%;max-width:620px;max-height:92%;overflow:auto;background:var(--paper);border-radius:22px 22px 0 0;padding:26px 20px calc(18px + env(safe-area-inset-bottom))}\n.sheet h2{margin:0 0 4px;font-size:25px;font-weight:800}\n.sheet p{margin:0 0 12px;color:var(--sub)}\n.sheet li{display:flex;align-items:baseline;gap:16px;padding:10px 0;border-top:1px solid var(--line);font-size:21px;font-weight:700}\n.row{display:flex;gap:10px;margin-top:16px}\n.row .go{flex:1}\n.sheet .err{color:var(--stamp);font-weight:600;margin:12px 0 0}\n.code{margin:0 12px 12px;padding:16px 16px 18px;background:var(--gold);border-radius:14px}\n.code label{display:block;font-weight:800;font-size:20px}\n.code p{margin:2px 0 10px;font-size:16px}\n.code input{width:100%;font-size:22px;letter-spacing:4px;text-transform:uppercase}\n.code input::placeholder{letter-spacing:0;text-transform:none;font-size:18px}\n.full{min-height:88vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px}\n.full h2{word-break:keep-all;overflow-wrap:anywhere;font-size:32px;line-height:1.3;font-weight:800;margin:24px 0 8px;text-wrap:balance}\n.full p{margin:0 0 22px;max-width:20em}\n.big{width:148px;height:148px;border:12px solid var(--stamp);border-radius:50%;display:grid;place-items:center;transform:rotate(-8deg)}\n.big svg{width:78px;height:78px}\n#toast{position:fixed;z-index:30;left:16px;right:16px;bottom:104px;margin:0 auto;max-width:420px;padding:14px 18px;border-radius:14px;background:var(--gold);color:var(--ink);font-weight:600;text-align:center}\n</style>\n</head>\n<body>\n<svg width=\"0\" height=\"0\" style=\"position:absolute\" aria-hidden=\"true\"><symbol id=\"bu\" viewBox=\"0 0 20 20\"><path d=\"M8 1v18M8 8l7 4\" fill=\"none\" stroke=\"#d01f2b\" stroke-width=\"3\" stroke-linecap=\"round\"/></symbol></svg>\n<div class=\"wrap\" id=\"app\">\n  <div class=\"full\" id=\"msg\"><h2 id=\"msgT\">載入中…</h2><p id=\"msgP\"></p><button class=\"go\" id=\"msgB\" hidden></button></div>\n  <main id=\"form\" hidden>\n    <header><p id=\"org\"></p><h1 id=\"title\"></h1><p id=\"rule\"></p></header>\n    <div class=\"code\" id=\"codeBox\" hidden><label for=\"code\">投票序號</label><p id=\"codeHint\"></p><input id=\"code\" autocomplete=\"off\" autocapitalize=\"characters\" autocorrect=\"off\" spellcheck=\"false\" maxlength=\"9\" placeholder=\"6 碼英數字\"></div>\n    <div class=\"tools\"><input id=\"q\" type=\"search\" placeholder=\"搜尋編號或姓名\" aria-label=\"搜尋編號或姓名\" autocomplete=\"off\"><button id=\"sort\">依姓名排</button></div>\n    <ul id=\"list\"></ul>\n    <p class=\"empty\" id=\"none\" hidden>找不到符合的候選人</p>\n  </main>\n</div>\n<div class=\"bar\" id=\"bar\" hidden><div class=\"wrap\"><div id=\"count\" aria-live=\"polite\">已選 <b id=\"n\">0</b> / <span id=\"mx\"></span> 人</div><button class=\"go\" id=\"next\" disabled>確認選票</button></div></div>\n<div class=\"veil\" id=\"veil\" hidden><div class=\"sheet\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"dt\"><h2 id=\"dt\">確定投給以下候選人？</h2><p id=\"dp\"></p><ul id=\"picked\"></ul><p class=\"err\" id=\"err\" role=\"alert\" hidden></p><div class=\"row\"><button class=\"ghost\" id=\"back\">返回修改</button><button class=\"go\" id=\"send\">送出選票</button></div></div></div>\n<div id=\"toast\" role=\"status\" hidden></div>\n<script>\n(function(){\n/* 標題過長時，優先在「暨」之前換行 */\nfunction ttl(e,t){e.textContent='';t.split(/(?=暨)/).forEach(function(x,i){if(i)e.appendChild(document.createElement('wbr'));e.appendChild(document.createTextNode(x))})}\nvar $=function(i){return document.getElementById(i)},S=null,picks=[],byName=false,rid=null,fp='',busy=false,K='ev_dev';\n\n/* ---- 裝置識別：LocalStorage + IndexedDB + Cookie（由伺服器設定） ---- */\nfunction lsGet(){try{return localStorage.getItem(K)}catch(e){return null}}\nfunction idb(mode,fn){return new Promise(function(ok){\n  var t=setTimeout(function(){ok(null)},1200),end=function(v){clearTimeout(t);ok(v)};\n  try{var r=indexedDB.open('evote',1);\n    r.onupgradeneeded=function(){r.result.createObjectStore('kv')};\n    r.onerror=function(){end(null)};\n    r.onsuccess=function(){try{var q=fn(r.result.transaction('kv',mode).objectStore('kv'));q.onsuccess=function(){end(q.result)};q.onerror=function(){end(null)}}catch(e){end(null)}};\n  }catch(e){end(null)}\n})}\nfunction tokens(){return idb('readonly',function(s){return s.get(K)}).then(function(b){return [lsGet(),b].filter(function(x){return typeof x==='string'&&x})})}\nfunction keep(t){try{localStorage.setItem(K,t)}catch(e){}return idb('readwrite',function(s){return s.put(t,K)})}\n\n/* 匿名裝置特徵：只取硬體與系統特性，不含任何個人資料；伺服器只存加鹽雜湊 */\nfunction fingerprint(){\n  var n=navigator,s=screen,a=[];\n  function add(f){try{a.push(String(f()))}catch(e){a.push('-')}}\n  add(function(){return Math.max(s.width,s.height)+'x'+Math.min(s.width,s.height)+'x'+s.colorDepth});\n  add(function(){return window.devicePixelRatio});\n  add(function(){return Intl.DateTimeFormat().resolvedOptions().timeZone});\n  add(function(){return n.language});\n  add(function(){return [n.platform,n.hardwareConcurrency,n.deviceMemory,n.maxTouchPoints]});\n  add(function(){var g=document.createElement('canvas').getContext('webgl'),x=g.getExtension('WEBGL_debug_renderer_info');\n    return [g.getParameter(x?x.UNMASKED_VENDOR_WEBGL:g.VENDOR),g.getParameter(x?x.UNMASKED_RENDERER_WEBGL:g.RENDERER),g.getParameter(g.MAX_TEXTURE_SIZE)]});\n  function draw(){var c=document.createElement('canvas');c.width=220;c.height=48;var x=c.getContext('2d');\n    x.textBaseline='top';x.font='17px Arial';x.fillStyle='#e60';x.fillRect(90,2,70,22);x.fillStyle='#069';x.fillText('投票 Vote 58/19 \\ud83d\\uddf3',3,14);\n    x.globalCompositeOperation='multiply';x.fillStyle='rgba(120,220,0,.6)';x.arc(60,24,20,0,7);x.fill();return c.toDataURL()}\n  /* 有些瀏覽器會加入隨機雜訊；兩次結果不同就不採用 */\n  add(function(){var d=draw();if(d!==draw())return 'noise';var h=5381;for(var i=0;i<d.length;i++)h=((h*33)^d.charCodeAt(i))>>>0;return h});\n  return a.join('|');\n}\n\nfunction post(u,b){\n  var c=window.AbortController?new AbortController():null,t=setTimeout(function(){if(c)c.abort()},15000);\n  return fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),credentials:'same-origin',signal:c?c.signal:undefined})\n   .then(function(r){return r.json().then(function(j){clearTimeout(t);if(!r.ok){var e=new Error(j.error||'系統忙碌，請再試一次');e.code=j.code;throw e}return j})})\n   .catch(function(e){clearTimeout(t);if(!e.code&&!(e instanceof SyntaxError)&&(e.name==='TypeError'||e.name==='AbortError')){e=new Error('網路連線不穩，請再按一次；重按不會重複計票')}else if(e instanceof SyntaxError){e=new Error('系統忙碌，請再試一次')}throw e});\n}\n\nfunction show(t,p,btn,fn,stamp){\n  $('form').hidden=$('bar').hidden=$('veil').hidden=$('toast').hidden=true;$('msg').hidden=false;\n  var o=$('msg').querySelector('.big');if(o)o.remove();\n  if(stamp){var d=document.createElement('div');d.className='big';d.innerHTML='<svg><use href=\"#bu\"/></svg>';$('msg').insertBefore(d,$('msgT'))}\n  ttl($('msgT'),t);$('msgP').textContent=p||'';$('msgB').hidden=!btn;if(btn){$('msgB').textContent=btn;$('msgB').onclick=fn}\n  window.scrollTo(0,0);\n}\nfunction done(){\n  if(S.mode==='code')show('投票完成','您的選票已匿名送出，可以關閉此頁。','換下一位投票',function(){load()},true);\n  else show('投票完成','您的選票已匿名送出，可以關閉此頁。',null,null,true);\n}\n\nvar timer=null;\nfunction wait(){timer=setTimeout(function(){document.hidden?wait():load()},25000+Math.random()*10000)}\nfunction load(){\n  clearTimeout(timer);\n  return tokens().then(function(t){if(!fp)fp=fingerprint();return post('/api/session',{tokens:t,fp:fp})}).then(function(j){\n    S=j;document.title=j.title;picks=[];rid=null;\n    if(j.token)keep(j.token);\n    if(j.voted)return show('您已完成投票','每人限投一次，請勿重複提交。',null,null,true);\n    if(j.phase==='ready'){show(j.title,'投票尚未開始。主持人宣布開始後，請按下方按鈕。','重新整理',load);wait();return}\n    if(j.phase==='closed')return show('投票已截止','感謝您的參與，請留意現場開票結果。');\n    $('org').textContent=[j.org,j.date].filter(Boolean).join('　');ttl($('title'),j.title);\n    $('rule').textContent='無記名投票，應選 '+j.seats+' 人，每票最多選 '+j.max+' 人';\n    $('mx').textContent=j.max;$('q').value='';$('code').value='';\n    codeUI();render();count();$('msg').hidden=true;$('form').hidden=$('bar').hidden=false;window.scrollTo(0,0);\n  }).catch(function(e){show('無法載入',e.message.replace('；重按不會重複計票',''),'重新載入',load)});\n}\nfunction codeUI(){\n  $('codeBox').hidden=!S.needCode;\n  $('codeHint').textContent=S.mode==='code'?'請輸入報到時領取的序號，每組限用一次。':'已有相同特徵的裝置投過票（同型號手機可能發生）。若您尚未投票，請向服務台索取序號。';\n}\nfunction render(){\n  var q=$('q').value.trim().toLowerCase(),ul=$('list'),a=S.candidates.slice();\n  if(byName)a.sort(function(x,y){return x.name.localeCompare(y.name,'zh-Hant-TW-u-co-stroke')||0});\n  a=a.filter(function(c){return !q||(c.id+' '+c.name+' '+(c.note||'')).toLowerCase().indexOf(q)>=0});\n  ul.textContent='';\n  a.forEach(function(c){\n    var li=document.createElement('li'),l=document.createElement('label'),i=document.createElement('input'),no=document.createElement('span'),nm=document.createElement('span'),m=document.createElement('span');\n    i.type='checkbox';i.checked=picks.indexOf(c.id)>=0;li.className=i.checked?'on':'';\n    no.className='no';no.textContent=c.id;nm.className='nm';nm.textContent=c.name;\n    if(c.note){var s=document.createElement('small');s.textContent=c.note;nm.appendChild(s)}\n    m.className='mark';m.innerHTML='<svg aria-hidden=\"true\"><use href=\"#bu\"/></svg>';\n    i.onchange=function(){\n      if(i.checked){if(picks.length>=S.max){i.checked=false;toast('最多選 '+S.max+' 人，請先取消其他人選');return}picks.push(c.id)}\n      else picks=picks.filter(function(x){return x!==c.id});\n      li.className=i.checked?'on':'';rid=null;count();\n    };\n    l.appendChild(i);l.appendChild(no);l.appendChild(nm);l.appendChild(m);li.appendChild(l);ul.appendChild(li);\n  });\n  $('none').hidden=a.length>0;\n}\nfunction count(){$('n').textContent=picks.length;$('next').disabled=!picks.length}\nvar tt;function toast(m){$('toast').textContent=m;$('toast').hidden=false;clearTimeout(tt);tt=setTimeout(function(){$('toast').hidden=true},2600)}\n$('q').oninput=render;\n$('sort').onclick=function(){byName=!byName;this.textContent=byName?'依編號排':'依姓名排';render()};\n$('code').oninput=function(){rid=null};\n$('next').onclick=function(){\n  if(S.needCode&&!$('code').value.trim()){toast('請先輸入投票序號');$('code').scrollIntoView({block:'center'});$('code').focus();return}\n  var ul=$('picked');ul.textContent='';\n  S.candidates.forEach(function(c){if(picks.indexOf(c.id)<0)return;var li=document.createElement('li'),b=document.createElement('span');b.className='no';b.textContent=c.id;li.appendChild(b);li.appendChild(document.createTextNode(c.name));ul.appendChild(li)});\n  $('dp').textContent='共 '+picks.length+' 人'+(picks.length<S.max?'，還可再選 '+(S.max-picks.length)+' 人':'')+'。送出後無法修改。';\n  $('toast').hidden=true;$('err').hidden=true;$('veil').hidden=false;$('send').focus();\n};\nfunction close(){if(!busy)$('veil').hidden=true}\n$('back').onclick=close;$('veil').onclick=function(e){if(e.target===this)close()};\ndocument.addEventListener('keydown',function(e){if(e.key==='Escape')close()});\n$('send').onclick=function(){\n  if(busy)return;busy=true;$('send').disabled=$('back').disabled=true;$('send').textContent='送出中…';\n  if(!rid){rid='';for(var i=0;i<4;i++)rid+=Math.random().toString(36).slice(2,9)}\n  tokens().then(function(t){if(S.token)t.push(S.token);return post('/api/vote',{tokens:t,fp:fp,code:$('code').value,picks:picks,rid:rid})}).then(done,function(e){\n    if(e.code==='voted')return show('您已完成投票',e.message,null,null,true);\n    if(e.code==='phase')return load();\n    if(e.code==='needcode'){S.needCode=true;codeUI()}\n    $('err').textContent=e.message;$('err').hidden=false;\n  }).then(function(){busy=false;$('send').disabled=$('back').disabled=false;$('send').textContent='送出選票'});\n};\n/* 從背景或上一頁快取回來時重新確認狀態，但不清掉尚未送出的選擇 */\nwindow.addEventListener('pageshow',function(e){if(e.persisted&&!picks.length)load()});\nload();\n})();\n</script>\n</body></html>\n", "/admin": "<!DOCTYPE html>\n<html lang=\"zh-Hant\">\n<head>\n<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>選舉管理</title>\n<style>\n:root{--ink:#1d1b38;--sub:#605d7a;--line:#d8d3e2;--indigo:#2c2a72;--pink:#fbe5ea;--rose:#efb9c5;--stamp:#d01f2b;--gold:#ffcb52;--paper:#fff}\n*{box-sizing:border-box}[hidden]{display:none!important}\nbody{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 \"PingFang TC\",\"Noto Sans TC\",\"Noto Sans CJK TC\",\"Microsoft JhengHei\",sans-serif}\nbutton,input{font:inherit;color:inherit}\n:focus-visible{outline:3px solid var(--gold);outline-offset:2px}\n#app{display:grid;grid-template-columns:360px minmax(0,1fr);min-height:100vh}\naside{background:var(--indigo);color:#fff;padding:32px 30px;position:sticky;top:0;height:100vh;overflow:auto;display:flex;flex-direction:column;gap:20px}\naside p{margin:0}\nh1{word-break:keep-all;overflow-wrap:anywhere;font-size:27px;line-height:1.3;font-weight:800;margin:2px 0 0;text-wrap:balance}\n#ph{font-size:20px;font-weight:700;color:var(--gold)}\n.cnt{display:flex;align-items:baseline;gap:8px;line-height:1;margin-top:8px}.cnt b{font-size:68px;font-weight:800;font-variant-numeric:tabular-nums}\n.acts{display:grid;gap:10px}\nbutton,a.b{display:inline-block;border:0;background:var(--pink);color:var(--ink);border-radius:23px;padding:10px 22px;cursor:pointer;text-decoration:none;font-weight:600;line-height:1.6;text-align:center}\nbutton:hover,a.b:hover{filter:brightness(.96)}\n.p{background:var(--indigo);color:#fff}\naside .p{background:var(--gold);color:var(--ink);font-size:19px;font-weight:800;padding:13px;border-radius:29px}\naside button:not(.p),aside a.b{background:rgba(255,255,255,.14);color:#fff}\n.d{background:var(--stamp);color:#fff}\n.qr{background:#fff;color:var(--ink);border-radius:18px;padding:8px 16px 16px;text-align:center}\n#qr{width:100%;max-width:216px;display:block;margin:0 auto}\n.url{overflow-wrap:anywhere;font-size:15px;font-weight:600;margin:0 0 10px!important}\nmain{padding:34px clamp(20px,5vw,72px) 80px;max-width:900px}\n.w{background:var(--gold);border-radius:18px;padding:20px 24px;margin:0 0 26px}\n.w h2{margin:0 0 4px;font-size:21px;font-weight:800}.w p{margin:0 0 12px}\n.w button{background:var(--ink);color:#fff}\ndetails{border-top:2px solid var(--ink)}details:last-of-type{border-bottom:2px solid var(--ink)}\nsummary{display:flex;align-items:baseline;gap:14px;padding:17px 0;cursor:pointer;list-style:none;font-size:21px;font-weight:800}\nsummary::-webkit-details-marker{display:none}\nsummary span{margin-left:auto;font-size:16px;font-weight:400;color:var(--sub);text-align:right}\nsummary::after{content:\"\";flex:none;width:9px;height:9px;border:solid var(--ink);border-width:0 2px 2px 0;transform:rotate(45deg) translate(-3px,-3px)}\ndetails[open]>summary::after{transform:rotate(-135deg)}\n.in{padding:0 0 28px}\n.h{color:var(--sub);margin:0 0 14px;max-width:44em}\n.f{display:grid;grid-template-columns:1fr 1fr;gap:16px 20px}\nlabel{display:block;font-weight:600}\ninput[type=text],input[type=number],input[type=password],input:not([type]){width:100%;height:46px;border:1px solid #8f8aa6;border-radius:10px;padding:0 13px;background:#fff;font-weight:400;margin-top:4px}\ninput:disabled{background:#f1eff5;color:var(--sub)}\ninput[type=checkbox],input[type=radio]{width:20px;height:20px;flex:none;margin:3px 0 0;accent-color:var(--indigo)}\n.ck{display:flex;gap:11px;align-items:flex-start;font-weight:400}\nfieldset{border:0;padding:0;margin:22px 0}legend{font-weight:600;padding:0;margin-bottom:8px}\n.op{border:1px solid #8f8aa6;border-radius:14px;padding:14px 16px;margin-bottom:10px;cursor:pointer}\n.op:has(input:checked){border:2px solid var(--indigo);padding:13px 15px;background:#f5f4fb}\n.op b{display:block}\n.btns{display:flex;flex-wrap:wrap;align-items:center;gap:10px}\n#cands{columns:3;max-height:270px;overflow:auto;margin-top:18px}\n#log{max-height:200px;overflow:auto;margin:0;padding:0;list-style:none;font-size:15px}\n#note{position:fixed;right:28px;bottom:26px;background:var(--ink);color:#fff;border-radius:14px;padding:14px 22px;max-width:min(460px,90vw);z-index:9;font-weight:600}\n#login{min-height:100vh;display:grid;place-items:center;background:var(--indigo);color:#fff;padding:20px}\n#login form{width:100%;max-width:360px}#login h1{font-size:36px;margin-bottom:20px}#login input{color:var(--ink);height:52px}#login p{margin:10px 0 20px}\n#login button{background:var(--gold);width:100%;font-size:18px;padding:12px;border-radius:27px}\n@media(max-width:860px){#app{display:block}aside{position:static;height:auto}#cands{columns:2}.f{grid-template-columns:1fr}}\n</style>\n</head>\n<body>\n<div id=\"login\" hidden><form id=\"lf\"><h1>選舉管理</h1><label>管理密碼<input id=\"pw\" type=\"password\" autocomplete=\"current-password\"></label><p>就是您在 Cloudflare 設定的 ADMIN_PASSWORD。</p><button>登入</button></form></div>\n<div id=\"app\" hidden>\n<aside>\n <div><p id=\"org\"></p><h1 id=\"ti\"></h1></div>\n <div><p id=\"ph\"></p><div class=\"cnt\"><b id=\"ba\"></b>張選票</div></div>\n <div class=\"acts\"><button class=\"p\" id=\"open\">開始投票</button><button class=\"p\" id=\"close\">截止投票</button><a class=\"b\" id=\"disp\" target=\"_blank\">開啟開票大螢幕</a><a class=\"b\" id=\"csv\" href=\"/api/admin/results.csv\">匯出開票結果</a><a class=\"b\" id=\"bcsv\" href=\"/api/admin/ballots.csv\">匯出選票明細</a><button id=\"reopen\">重新開放投票</button></div>\n <div class=\"qr\"><img id=\"qr\" alt=\"投票 QR Code\"><p class=\"url\" id=\"url\"></p><a class=\"b\" style=\"background:var(--pink);color:var(--ink)\" href=\"/qr.png?dl=1\">下載 QR Code</a></div>\n</aside>\n<main>\n<details id=\"s1\"><summary>候選人名單<span id=\"cn\"></span></summary><div class=\"in\"><div id=\"cedit\"><p class=\"h\">上傳 CSV（編號,姓名,備註）或 JSON，會取代現有名單。Excel 存出的檔案可直接使用。</p><div class=\"btns\"><input type=\"file\" id=\"file\" accept=\".csv,.json,.txt\" aria-label=\"選擇名單檔案\"></div></div><div id=\"cands\"></div></div></details>\n<details id=\"s2\"><summary>選舉資料與投票方式<span id=\"md\"></span></summary><div class=\"in\"><form id=\"cf\">\n <div class=\"f\"><label>大標題（活動主題）<input name=\"title\"></label><label>小標題（選舉名稱）<input name=\"org\" placeholder=\"第十屆理事選舉\"></label><label>選舉日期<input name=\"date\" placeholder=\"115年12月26日\"></label><label>固定網址<input name=\"publicUrl\" placeholder=\"尚未設定\"></label><label>每票最多投幾人<input name=\"votesPerBallot\" type=\"number\" min=\"1\"></label><label>應選名額<input name=\"seats\" type=\"number\" min=\"1\"></label></div>\n <fieldset><legend>如何防止重複投票</legend>\n <label class=\"ck op\"><input type=\"radio\" name=\"mode\" value=\"code\"><span><b>一人一組序號（正式選舉建議）</b>報到時每人抽一張序號，輸入後才能投票，用過即失效。</span></label>\n <label class=\"ck op\"><input type=\"radio\" name=\"mode\" value=\"device\"><span><b>辨識手機</b>不需序號，掃碼就能投，一支手機一票。同型號手機可能被誤擋，需要備用序號放行。</span></label></fieldset>\n <label class=\"ck\" style=\"margin-bottom:22px\"><input type=\"checkbox\" name=\"hideUntilClose\"><span>投票期間大螢幕只顯示張數，截止後才揭曉票數</span></label>\n <div class=\"btns\"><button class=\"p\">儲存設定</button><span class=\"h\" style=\"margin:0\" id=\"lk\">人數、名額與投票方式已鎖定，要更改請先清除選票。</span></div></form></div></details>\n<details id=\"s4\"><summary><span id=\"ct\" style=\"all:unset\"></span><span id=\"cd\"></span></summary><div class=\"in\"><p class=\"h\" id=\"ch\"></p><div class=\"btns\"><label class=\"btns\">新增<input id=\"cc\" type=\"number\" min=\"1\" max=\"2000\" value=\"100\" style=\"width:110px;margin:0\">組</label><button id=\"gen\">產生序號</button><a class=\"b\" href=\"/admin/codes\" target=\"_blank\">列印未使用的序號</a></div></div></details>\n<details><summary>操作紀錄<span></span></summary><div class=\"in\"><ul id=\"log\"></ul></div></details>\n<details><summary>清除選票，重新開始<span>演練後使用</span></summary><div class=\"in\"><p class=\"h\">所有選票會永久刪除並回到「尚未開始」，無法復原。正式選舉的結果請先匯出。</p><label class=\"ck\" style=\"margin-bottom:14px\"><input type=\"checkbox\" id=\"dc\"><span>同時作廢所有序號。不勾選的話，已印好的序號可以繼續使用。</span></label><div class=\"btns\"><input id=\"rc\" placeholder=\"輸入「清除」\" aria-label=\"輸入清除以確認\" style=\"width:180px;margin:0\"><button class=\"d\" id=\"reset\">清除所有選票</button></div></div></details>\n</main></div>\n<div id=\"note\" role=\"status\" hidden></div>\n<script>\n(function(){\n/* 標題過長時，優先在「暨」之前換行 */\nfunction ttl(e,t){e.textContent='';t.split(/(?=暨)/).forEach(function(x,i){if(i)e.appendChild(document.createElement('wbr'));e.appendChild(document.createTextNode(x))})}\nvar $=function(i){return document.getElementById(i)},I=null,first=true,qu='',nt;\nfunction note(m){$('note').textContent=m;$('note').hidden=false;clearTimeout(nt);nt=setTimeout(function(){$('note').hidden=true},4500)}\nfunction api(u,b){return fetch(u,b?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}:{}).then(function(r){return r.json().then(function(j){if(!r.ok){var e=new Error(j.error);e.s=r.status;throw e}return j})})}\nfunction act(u,b,ok){return api(u,b).then(function(){note(ok);first=true;return load()}).catch(function(e){note(e.message==='Failed to fetch'?'連線失敗，請確認程式仍在執行':e.message)})}\nfunction load(){return api('/api/admin/info').then(function(i){\n  I=i;$('login').hidden=true;$('app').hidden=false;var c=i.config,p=i.phase;\n  $('org').textContent=c.org;ttl($('ti'),c.title);$('ph').textContent={ready:'尚未開始',open:'投票中',closed:'已截止'}[p];\n  $('ba').textContent=i.ballots;$('cn').textContent=i.candidates.length+' 位';$('cd').textContent=i.codes?'已用 '+i.codesUsed+'，共 '+i.codes+' 組':'尚未產生';$('md').textContent=c.mode==='code'?'一人一組序號':'辨識手機';$('ct').textContent=c.mode==='code'?'投票序號':'備用序號';$('lk').hidden=p==='ready';\n  $('open').hidden=p!=='ready';$('close').hidden=p!=='open';$('reopen').hidden=$('csv').hidden=$('bcsv').hidden=p!=='closed';$('disp').href=i.displayPath;\n  $('url').textContent=i.voteUrl;if(qu!==i.voteUrl){qu=i.voteUrl;$('qr').src='/qr.png?u='+encodeURIComponent(qu)}\n  $('ch').textContent=c.mode==='code'?'序號就是電子選票的「領票」。報到核對身分後，每人從打散的紙條中抽一張，掃 QR Code 後輸入，投完即失效。不要登記誰拿到哪一組，就能維持匿名。':'一般投票者不需要序號。只有當某人的手機被誤判為「已投票」時，由服務台核對確實沒投過，再給他一組序號放行。';\n  if(first){first=false;var f=$('cf').elements;['org','title','date','publicUrl','votesPerBallot','seats','mode'].forEach(function(k){f[k].value=c[k]});f.hideUntilClose.checked=c.hideUntilClose;\n   f.publicUrl.placeholder=i.cloud?'使用自己的網域時才需填寫':'尚未設定';[f.votesPerBallot,f.seats,f.mode[0],f.mode[1]].forEach(function(x){x.disabled=p!=='ready'});$('cedit').hidden=p!=='ready';\n   $('cands').textContent='';i.candidates.forEach(function(x){var d=document.createElement('div');d.textContent=x.id+'　'+x.name;$('cands').appendChild(d)});\n   $('log').textContent='';(i.log||[]).slice().reverse().forEach(function(x){var l=document.createElement('li');l.textContent=x.at+'　'+x.text;$('log').appendChild(l)})}\n }).catch(function(e){if(e.s===401){$('app').hidden=true;$('login').hidden=false}else note('連線失敗，請確認程式仍在執行')})}\n$('lf').onsubmit=function(e){e.preventDefault();api('/api/admin/login',{password:$('pw').value.trim()}).then(function(){$('pw').value='';first=true;load()}).catch(function(e){note(e.message)})};\n$('open').onclick=function(){if(confirm('開始投票後，名單、可投人數與名額都會鎖定。確定開始？'))act('/api/admin/phase',{to:'open'},'投票已開始')};\n$('close').onclick=function(){if(confirm('確定截止投票？截止後手機端將無法送出選票。'))act('/api/admin/phase',{to:'closed'},'投票已截止')};\n$('reopen').onclick=function(){if(confirm('重新開放會記入操作紀錄。確定？'))act('/api/admin/phase',{to:'open'},'投票已重新開放')};\n$('gen').onclick=function(){act('/api/admin/codes',{count:+$('cc').value},'序號已產生')};\n$('reset').onclick=function(){act('/api/admin/reset',{confirm:$('rc').value.trim(),dropCodes:$('dc').checked},'已清除所有選票').then(function(){$('rc').value=''})};\n$('file').onchange=function(){var f=this.files[0],me=this;if(!f)return;var r=new FileReader();r.onload=function(){var t;try{t=new TextDecoder('utf-8',{fatal:true}).decode(r.result)}catch(e){t=new TextDecoder('big5').decode(r.result)}act('/api/admin/candidates',{text:t},'名單已更新，請核對下方姓名').then(function(){me.value=''})};r.readAsArrayBuffer(f)};\n$('cf').onsubmit=function(e){e.preventDefault();var f=this.elements;act('/api/admin/config',{org:f.org.value,title:f.title.value,date:f.date.value,publicUrl:f.publicUrl.value,votesPerBallot:+f.votesPerBallot.value,seats:+f.seats.value,mode:f.mode.value,hideUntilClose:f.hideUntilClose.checked},'設定已儲存')};\nload();setInterval(function(){if(!$('app').hidden&&!document.hidden)load()},8000);\n})();\n</script>\n</body></html>\n", "/admin/codes": "<!DOCTYPE html>\n<html lang=\"zh-Hant\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>投票序號</title>\n<style>\nbody{margin:0;padding:16px;font-family:\"Noto Sans TC\",\"Noto Sans CJK TC\",\"Microsoft JhengHei\",\"PingFang TC\",sans-serif;color:#17272d}\nbutton{font:inherit;padding:10px 20px;margin-right:12px}\n#g{display:grid;grid-template-columns:repeat(3,1fr);margin-top:14px;border-top:1px dashed #888;border-left:1px dashed #888}\n.s{border-right:1px dashed #888;border-bottom:1px dashed #888;padding:11px 8px;text-align:center;break-inside:avoid;font-size:12px;height:31mm}\n.s b{display:block;font:700 25px/1.5 Consolas,Menlo,monospace;letter-spacing:4px}\n@media print{.np{display:none}body{padding:0}@page{size:A4;margin:10mm}}\n</style></head><body>\n<div class=\"np\"><button onclick=\"print()\">列印</button><span id=\"m\"></span></div><div id=\"g\"></div>\n<script>\nfetch('/api/admin/codes').then(function(r){return r.json()}).then(function(j){\n if(j.error){m.textContent=j.error;return}\n m.textContent='未使用的序號共 '+j.codes.length+' 組。請剪下、打散後隨機發放，不要登記誰拿到哪一組。';\n var g=document.getElementById('g');j.codes.forEach(function(c){var d=document.createElement('div');d.className='s';var b=document.createElement('b');b.textContent=c;d.appendChild(document.createTextNode(j.title+'　投票序號'));d.appendChild(b);d.appendChild(document.createTextNode('掃描現場 QR Code 後輸入。限用一次，請勿告訴他人'));g.appendChild(d)})});\n</script></body></html>\n", "/display": "<!DOCTYPE html>\n<html lang=\"zh-Hant\">\n<head>\n<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>開票</title>\n<style>\n:root{--ink:#1d1b38;--sub:#605d7a;--line:#d8d3e2;--indigo:#2c2a72;--pink:#fbe5ea;--rose:#efb9c5;--stamp:#d01f2b;--gold:#ffcb52;--paper:#fff}\n*{box-sizing:border-box}[hidden]{display:none!important}\nhtml,body{height:100%}\nbody{margin:0;background:var(--pink);color:var(--ink);font-family:\"PingFang TC\",\"Noto Sans TC\",\"Noto Sans CJK TC\",\"Microsoft JhengHei\",sans-serif;display:flex;flex-direction:column;overflow:hidden}\nheader{display:flex;align-items:center;gap:2.6vw;flex:none;background:var(--indigo);color:#fff;padding:1.8vh 1.6vw}\nheader div:first-child{flex:1;min-width:0}\n#org{font-size:2.1vh}\nh1{margin:0;font-size:4.4vh;line-height:1.2;font-weight:800}\n.stat{font-size:1.9vh;white-space:nowrap}\n.stat b{display:block;font-size:4.4vh;line-height:1.15;font-weight:800;font-variant-numeric:tabular-nums}\n#phase.open{color:var(--gold)}\n#board{flex:1;min-height:0;margin:.6vh 1.6vw 1.4vh}\n.sec{display:flex;align-items:center;gap:1vw;height:var(--sh);font-size:calc(var(--sh)*.56);font-weight:800}\n.sec i{flex:1;height:2px;background:currentColor}\n.sec.lose{color:var(--stamp)}.sec.lose i{height:4px}\n.grid{display:grid;grid-auto-flow:column;grid-template-columns:repeat(var(--c),minmax(0,1fr));column-gap:.6vw}\n.r{height:var(--h);padding:calc(var(--h)*.045) 0}\n.r>div{height:100%;display:flex;align-items:center;gap:.5vw;padding:0 .8vw;background:#fff;border-radius:calc(var(--h)*.14);font-size:calc(var(--h)*.47)}\n.win .r>div{background:var(--indigo);color:#fff}\n.tie .r>div{background:var(--gold)}\n.rk{min-width:1.9em;font-variant-numeric:tabular-nums;font-size:.78em;opacity:.8}\n.nm{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:700}\n.nm small{font-weight:400;opacity:.8;margin-right:.5em;font-size:.76em}\n.v{font-weight:800;font-size:1.24em;font-variant-numeric:tabular-nums}\n#off{flex:none;background:var(--stamp);color:#fff;text-align:center;font-size:2.2vh;padding:.8vh}\n@media(max-width:800px){body{overflow:auto;display:block}h1{font-size:24px}header{flex-wrap:wrap;gap:10px 24px;padding:16px}header div:first-child{flex:1 0 100%}#board{margin:0 12px 20px}.stat,#org{font-size:14px}.stat b{font-size:22px}}\n</style>\n</head>\n<body>\n<header><div><div id=\"org\"></div><h1 id=\"title\">連線中…</h1></div><div class=\"stat\">狀態<b id=\"phase\">–</b></div><div class=\"stat\">已投選票<b id=\"bal\">–</b></div><div class=\"stat\">應選名額<b id=\"seats\">–</b></div></header>\n<div id=\"off\" hidden></div>\n<main id=\"board\"></main>\n<script>\n(function(){\nvar $=function(i){return document.getElementById(i)},last='',data=null,key=new URLSearchParams(location.search).get('key')||'';\nfunction el(c,t){var e=document.createElement('div');e.className=c;if(t!=null)e.textContent=t;return e}\nfunction draw(){\n  if(!data)return;var d=data,b=$('board'),W=innerWidth,small=W<=800,total=d.rows.reduce(function(s,r){return s+r.votes},0);\n  $('org').textContent=[d.org,d.date].filter(Boolean).join('　');$('title').textContent=document.title=d.title;\n  $('phase').textContent={ready:'尚未開始',open:'投票中',closed:'投票截止'}[d.phase];$('phase').className=d.phase;\n  $('bal').textContent=d.ballots+' 張';$('seats').textContent=d.seats+' 人';\n  var g={win:[],tie:[],lose:[]};d.rows.forEach(function(r){g[r.status].push(r)});\n  var fin=d.phase==='closed',S=[];\n  if(d.hidden)S.push(['plain','投票進行中，票數於截止後揭曉',d.rows]);\n  else if(!total)S.push(['plain','候選人名單，尚無得票',d.rows]);\n  else{\n    if(g.win.length)S.push(['win',(fin?'當選':'目前領先')+'　'+g.win.length+' 人'+(g.tie.length?'':'（前 '+g.win.length+' 名）'),g.win]);\n    if(g.tie.length)S.push(['tie','同票待抽籤　'+g.tie.length+' 人同為 '+g.tie[0].votes+' 票，抽出 '+d.draw+' 席',g.tie]);\n    if(g.lose.length)S.push(['lose',(g.tie.length||g.win.length<d.seats)?'未進入應選名額':'第 '+d.seats+' 名與第 '+(d.seats+1)+' 名分界',g.lose]);\n  }\n  var cols=small?1:W<1200?3:4,H=b.clientHeight,n=0;\n  S.forEach(function(s){n+=Math.ceil(s[2].length/cols)});\n  /* 自動計算列高，讓全部候選人剛好放進一個畫面；區段標題高度為列高的 0.8 */\n  var h=small?44:Math.min(H/(n+S.length*.8),innerHeight*.075);\n  b.style.setProperty('--h',h+'px');b.style.setProperty('--sh',(small?36:h*.8)+'px');b.style.setProperty('--c',cols);\n  b.textContent='';\n  S.forEach(function(s){\n    var t=el('sec '+s[0]);t.appendChild(document.createTextNode(s[1]));t.appendChild(document.createElement('i'));b.appendChild(t);\n    var gr=el('grid '+s[0]);gr.style.gridTemplateRows='repeat('+Math.ceil(s[2].length/cols)+',auto)';\n    s[2].forEach(function(r){var o=el('r'),x=el(''),nm=el('nm'),sm=document.createElement('small');\n      if(!d.hidden&&total)x.appendChild(el('rk',r.rank));\n      sm.textContent=r.id;nm.appendChild(sm);nm.appendChild(document.createTextNode(r.name));x.appendChild(nm);\n      if(!d.hidden)x.appendChild(el('v',r.votes));o.appendChild(x);gr.appendChild(o)});\n    b.appendChild(gr)});\n}\nfunction off(m){var c=$('off').hidden!==!m;$('off').hidden=!m;$('off').textContent=m||'';if(c)draw()}\nfunction tick(){\n  fetch('/api/results?key='+encodeURIComponent(key)).then(function(r){return r.text().then(function(t){\n    if(r.status===401)return off('請由管理頁重新開啟開票畫面');if(!r.ok)throw 0;\n    off('');if(t!==last){last=t;data=JSON.parse(t);draw()}})}).catch(function(){off('連線中斷，正在重新連線。畫面為最後一次收到的票數')}).then(function(){setTimeout(tick,2500)});\n}\naddEventListener('resize',draw);tick();\n})();\n</script>\n</body></html>\n"};
const DEFAULTS = { org: "理事選舉", title: "中原扶青家庭日暨社員大會", date: "", votesPerBallot: 5, seats: 17, mode: "code", hideUntilClose: false, publicUrl: "" };
const SAMPLE = Array.from({ length: 52 }, (_, i) => { const n = String(i + 1).padStart(2, "0"); return { id: n, name: "候選人" + n, note: "" }; });
const HEAD = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" };

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (PAGES[p]) {
      if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "不支援的操作" });
      return new Response(PAGES[p], { headers: { ...HEAD, "Content-Type": "text/html; charset=utf-8" } });
    }
    if (!p.startsWith("/api/") && p !== "/qr.png") return new Response("找不到頁面", { status: 404, headers: { ...HEAD, "Content-Type": "text/plain; charset=utf-8" } });
    // 整場選舉只使用一個物件，所有寫入依序處理，不會重複計票
    return env.ELECTION.get(env.ELECTION.idFromName("main"), { locationHint: "apac" }).fetch(req);
  },
};

// ---- 工具 ----
class Fail extends Error { constructor(status, code, msg) { super(msg); this.status = status; this.code = code; } }
const bad = (msg) => new Fail(400, "bad", msg);
const json = (status, v, extra) => new Response(JSON.stringify(v), { status, headers: { ...HEAD, "Content-Type": "application/json; charset=utf-8", ...extra } });
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const te = new TextEncoder();
async function sign(key, msg) {
  const k = await crypto.subtle.importKey("raw", te.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, te.encode(msg)));
}
function same(a, b) {
  if (typeof a !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // 去除容易看錯的 0 O 1 I L
function randCode(n) {
  let s = "";
  while (s.length < n) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 248) s += ALPHABET[b % 31]; }
  return s;
}
const cookie = (req, name) => { const m = (req.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)")); return m ? m[1] : ""; };
const setCookie = (url, name, val, days, ss) => ({ "Set-Cookie": `${name}=${val}; Path=/; Max-Age=${days * 86400}; HttpOnly; ${url.protocol === "https:" ? "Secure; " : ""}SameSite=${ss}` });
const now = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
const str = (v) => (typeof v === "string" ? v.trim() : "");
async function body(req) {
  if (!(req.headers.get("Content-Type") || "").startsWith("application/json")) throw new Fail(415, "bad", "格式錯誤");
  const t = await req.text();
  if (t.length > 1 << 20) throw bad("資料過大");
  let v;
  try { v = JSON.parse(t); } catch { throw bad("資料格式錯誤"); }
  if (!v || typeof v !== "object") throw bad("資料格式錯誤");
  return v;
}

// 錯誤嘗試逐一排隊並延遲回應，防止大量猜測；輸入正確的人不受影響
const gates = { login: Promise.resolve(), code: Promise.resolve() };
function penalty(name, ms) { return (gates[name] = gates[name].then(() => new Promise((r) => setTimeout(r, ms)))); }

function parseCSV(t) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && f === "") q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (q) throw bad("CSV 格式有誤：引號沒有成對");
  row.push(f); rows.push(row);
  return rows;
}
function parseCandidates(t) {
  t = t.replace(/^\uFEFF/, "").trim();
  let out;
  if (t[0] === "[") {
    let a;
    try { a = JSON.parse(t); } catch { throw bad("JSON 格式有誤"); }
    out = a.map((r) => ({ id: String(r?.id ?? ""), name: String(r?.name ?? ""), note: String(r?.note ?? "") }));
  } else {
    out = [];
    parseCSV(t).forEach((r, i) => {
      if (!r.join("").trim()) return;
      if (r.length < 2) throw bad(`第 ${i + 1} 列至少要有「編號,姓名」兩欄`);
      if (i === 0 && ["姓名", "name"].includes(r[1].trim().toLowerCase())) return;
      out.push({ id: r[0], name: r[1], note: r[2] || "" });
    });
  }
  const seen = new Set();
  out.forEach((c, i) => {
    c.id = c.id.trim(); c.name = c.name.trim(); c.note = c.note.trim();
    if (!c.id || !c.name) throw bad(`第 ${i + 1} 位候選人缺少編號或姓名`);
    if (seen.has(c.id)) throw bad(`編號 ${c.id} 重複`);
    seen.add(c.id);
  });
  if (!out.length) throw bad("名單是空的");
  if (out.length > 500) throw bad("名單最多 500 位");
  return out;
}

// 依得票排序；應選名額邊界同票者標為待抽籤，得 0 票者不列當選
function tally(cands, ballots, seats) {
  const n = new Map();
  for (const b of ballots) for (const p of b) n.set(p, (n.get(p) || 0) + 1);
  const rows = cands.map((c) => ({ ...c, votes: n.get(c.id) || 0, rank: 0, status: "lose" })).sort((a, b) => b.votes - a.votes);
  rows.forEach((r, i) => { r.rank = i && r.votes === rows[i - 1].votes ? rows[i - 1].rank : i + 1; });
  const tie = rows.length > seats && rows[seats - 1].votes > 0 && rows[seats - 1].votes === rows[seats].votes ? rows[seats].votes : -1;
  let wins = 0;
  rows.forEach((r, i) => { if (r.votes === tie) r.status = "tie"; else if (i < seats && r.votes > 0) { r.status = "win"; wins++; } });
  return { rows, draw: tie < 0 ? 0 : seats - wins };
}

function csv(name, rows) {
  const cell = (v) => { v = String(v ?? ""); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return new Response("\uFEFF" + rows.map((r) => r.map(cell).join(",") + "\r\n").join(""), { headers: { ...HEAD, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}

export class Election extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // ballots 以隨機值為主鍵且不保留寫入順序，無法由順序回推投票者
    for (const q of [
      "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID",
      "CREATE TABLE IF NOT EXISTS ballots (id TEXT PRIMARY KEY, picks TEXT NOT NULL) WITHOUT ROWID",
      "CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, rid TEXT NOT NULL) WITHOUT ROWID",
      "CREATE TABLE IF NOT EXISTS prints (id TEXT PRIMARY KEY) WITHOUT ROWID",
      "CREATE TABLE IF NOT EXISTS codes (id TEXT PRIMARY KEY, rid TEXT NOT NULL) WITHOUT ROWID",
    ]) this.sql.exec(q);
    this.m = {};
    for (const r of this.sql.exec("SELECT k, v FROM meta")) this.m[r.k] = JSON.parse(r.v);
    const init = { cfg: DEFAULTS, phase: "ready", secret: randHex(32), key: randHex(32), candidates: SAMPLE, log: [] };
    for (const k in init) if (!(k in this.m)) this.set(k, init[k]);
    this.ballots = [...this.sql.exec("SELECT picks FROM ballots")].map((r) => JSON.parse(r.picks));
  }
  set(k, v) { this.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", k, JSON.stringify(v)); this.m[k] = v; }
  log(text) { this.set("log", [...this.m.log, { at: now(), text }].slice(-200)); }
  one(q, ...a) { return [...this.sql.exec(q, ...a)][0]; }

  async fetch(req) {
    const url = new URL(req.url);
    try {
      const h = ROUTES[req.method + " " + url.pathname];
      if (!h) return json(404, { error: "找不到此功能" });
      if (url.pathname.startsWith("/api/admin/") && url.pathname !== "/api/admin/login" && !(await this.isAdmin(req))) return json(401, { error: "請先登入" });
      return await h.call(this, req, url);
    } catch (e) {
      if (e instanceof Fail) return json(e.status, { error: e.message, code: e.code });
      console.error(e);
      return json(500, { error: "系統忙碌，請再試一次", code: "save" });
    }
  }
  password() {
    const p = str(this.env.ADMIN_PASSWORD);
    if (p.length < 10) throw new Fail(503, "setup", "尚未設定管理密碼。請到 Cloudflare 後台此 Worker 的 Settings → Variables and Secrets，新增名稱為 ADMIN_PASSWORD 的 Secret，至少 10 個字元，並按 Deploy");
    return p;
  }
  async isAdmin(req) { const c = cookie(req, "ev_admin"); return !!c && same(c, await sign(this.m.key, "admin:" + this.password())); }
  async displayKey() { return (await sign(this.m.key, "display")).slice(0, 24); }
  voteUrl(url) { return (this.m.cfg.publicUrl || url.origin) + "/"; }
  async mac(id) { return (await sign(this.m.secret, "dev:" + id)).slice(0, 32); }
  async tokens(req, list) {
    const ids = [];
    for (const t of [...(Array.isArray(list) ? list.slice(0, 8) : []), cookie(req, "ev_dev")]) {
      if (typeof t !== "string") continue;
      const [id, mac] = t.split(".");
      if (id && mac && !ids.includes(id) && same(mac, await this.mac(id))) ids.push(id);
    }
    return ids;
  }

  // ---- 投票端 ----
  async session(req, url) {
    const q = await body(req), { cfg } = this.m, device = cfg.mode === "device";
    const out = { org: cfg.org, title: cfg.title, date: cfg.date, phase: this.m.phase, mode: cfg.mode, max: cfg.votesPerBallot, seats: cfg.seats, candidates: this.m.candidates, voted: false, needCode: !device };
    if (!device) return json(200, out);
    const ids = await this.tokens(req, q.tokens);
    let id = ids[ids.length - 1];
    for (const x of ids) if (this.one("SELECT 1 FROM devices WHERE id = ?", x)) { out.voted = true; id = x; break; }
    id = id || randHex(16);
    out.token = id + "." + (await this.mac(id));
    out.needCode = !!this.one("SELECT 1 FROM prints WHERE id = ?", await sign(this.m.secret, "fp:" + q.fp));
    return json(200, out, setCookie(url, "ev_dev", out.token, 180, "Lax"));
  }
  async vote(req) {
    const q = await body(req), rid = q.rid, secret = this.m.secret;
    if (typeof rid !== "string" || rid.length < 8 || rid.length > 64) throw bad("資料不完整，請重新整理頁面");
    const code = str(q.code).replace(/[\s\-]/g, "").toUpperCase();
    const ids = await this.tokens(req, q.tokens);
    const print = await sign(secret, "fp:" + q.fp);
    let r;
    try {
      if (secret !== this.m.secret) throw bad("選舉已重新開始，請重新整理頁面");
      // 以下到寫入完成都沒有 await，同時送出的選票會依序處理
      r = this.cast(q, rid, code, ids, print);
    } catch (e) {
      if (e.code === "badcode") await penalty("code", 150);
      throw e;
    }
    if (r) this.ballots.push(r);
    return json(200, { ok: true });
  }
  cast(q, rid, code, ids, print) {
    const { cfg } = this.m, device = cfg.mode === "device";
    const c = code ? this.one("SELECT rid FROM codes WHERE id = ?", code) : undefined;
    if (c && c.rid === rid) return null; // 斷線重送，視為同一次投票
    if (device) for (const id of ids) {
      const d = this.one("SELECT rid FROM devices WHERE id = ?", id);
      if (d) { if (d.rid === rid) return null; throw new Fail(409, "voted", "您已完成投票，請勿重複提交"); }
    }
    if (this.m.phase !== "open") throw new Fail(403, "phase", "目前不在投票時間");
    if (!Array.isArray(q.picks)) throw bad("選票內容有誤，請重新整理頁面");
    const picks = [...q.picks].sort(), valid = new Set(this.m.candidates.map((x) => x.id));
    if (picks.some((p, i) => !valid.has(p) || p === picks[i - 1])) throw bad("選票內容有誤，請重新整理頁面");
    if (!picks.length) throw bad("請至少選擇 1 人");
    if (picks.length > cfg.votesPerBallot) throw new Fail(400, "over", `每張選票最多 ${cfg.votesPerBallot} 人`);
    let useCode = !device;
    if (device) {
      if (!ids.length) throw bad("無法識別裝置，請重新整理頁面後再試");
      if (typeof q.fp !== "string" || q.fp.length < 8) throw bad("無法取得裝置特徵，請重新整理頁面後再試");
      if (this.one("SELECT 1 FROM prints WHERE id = ?", print)) {
        useCode = true;
        if (!code) throw new Fail(409, "needcode", "此裝置特徵已有投票紀錄。若您尚未投票，請向服務台索取投票序號");
      }
    }
    if (useCode) {
      if (!c) throw new Fail(403, "badcode", "投票序號不正確，請再確認一次");
      if (c.rid) throw new Fail(409, "usedcode", "這組投票序號已經使用過");
    }
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("INSERT INTO ballots (id, picks) VALUES (?, ?)", randHex(16), JSON.stringify(picks));
      if (useCode) this.sql.exec("UPDATE codes SET rid = ? WHERE id = ?", rid, code);
      if (device) {
        for (const id of ids) this.sql.exec("INSERT INTO devices (id, rid) VALUES (?, ?)", id, rid);
        this.sql.exec("INSERT OR IGNORE INTO prints (id) VALUES (?)", print);
      }
    });
    return picks;
  }
  async results(req, url) {
    if (!same(url.searchParams.get("key") || "", await this.displayKey()) && !(await this.isAdmin(req))) return json(401, { error: "請由管理頁開啟開票畫面" });
    const { cfg, phase, candidates } = this.m, hidden = cfg.hideUntilClose && phase !== "closed";
    return json(200, { org: cfg.org, title: cfg.title, date: cfg.date, phase, seats: cfg.seats, max: cfg.votesPerBallot, ballots: this.ballots.length, hidden, ...tally(candidates, hidden ? [] : this.ballots, cfg.seats) });
  }
  async qr(req, url) {
    const u = this.voteUrl(url);
    if (this.qrFor !== u) { this.qrPng = await qrPNG(u, 1200); this.qrFor = u; }
    return new Response(this.qrPng, { headers: { ...HEAD, "Content-Type": "image/png", ...(url.searchParams.get("dl") ? { "Content-Disposition": 'attachment; filename="vote-qrcode.png"' } : {}) } });
  }

  // ---- 管理端 ----
  async login(req, url) {
    const q = await body(req), pw = this.password();
    if (!same(await sign(this.m.key, String(q.password)), await sign(this.m.key, pw))) { await penalty("login", 700); return json(401, { error: "密碼不正確" }); }
    return json(200, { ok: true }, setCookie(url, "ev_admin", await sign(this.m.key, "admin:" + pw), 7, "Strict"));
  }
  async info(req, url) {
    const n = this.one("SELECT COUNT(*) AS n, COALESCE(SUM(rid <> ''), 0) AS u FROM codes");
    return json(200, { config: this.m.cfg, phase: this.m.phase, ballots: this.ballots.length, candidates: this.m.candidates, codes: n.n, codesUsed: n.u, voteUrl: this.voteUrl(url), displayPath: "/display?key=" + (await this.displayKey()), log: this.m.log, cloud: true, reached: true });
  }
  async config(req) {
    const q = await body(req), old = this.m.cfg;
    const n = { org: str(q.org), title: str(q.title), date: str(q.date), votesPerBallot: q.votesPerBallot, seats: q.seats, mode: q.mode, hideUntilClose: !!q.hideUntilClose, publicUrl: str(q.publicUrl).replace(/\/+$/, "") };
    if (!Number.isInteger(n.votesPerBallot) || !Number.isInteger(n.seats) || n.votesPerBallot < 1 || n.seats < 1) throw bad("每票可投人數與應選名額都必須至少為 1");
    if (n.mode !== "device" && n.mode !== "code") throw bad("投票方式有誤");
    if (n.publicUrl && (!/^https?:\/\/\S+$/.test(n.publicUrl) || n.publicUrl.length > 200)) throw bad("固定網址必須以 https:// 開頭");
    if (this.m.phase !== "ready" && (n.votesPerBallot !== old.votesPerBallot || n.seats !== old.seats || n.mode !== old.mode)) throw bad("投票開始後不能更改可投人數、應選名額與防重複方式");
    this.set("cfg", n);
    return json(200, { ok: true });
  }
  async names(req) {
    const q = await body(req);
    if (this.m.phase !== "ready") throw bad("投票開始後不能更換名單");
    const c = parseCandidates(String(q.text || ""));
    this.set("candidates", c); this.log(`載入候選人名單，共 ${c.length} 位`);
    return json(200, { ok: true });
  }
  async phase(req) {
    const { to } = await body(req), { cfg, phase, candidates } = this.m;
    if (to === "open" && phase === "ready") {
      if (cfg.votesPerBallot > candidates.length || cfg.seats > candidates.length) throw bad("候選人數少於可投人數或應選名額，請先檢查設定");
      if (cfg.mode === "code" && !this.one("SELECT 1 FROM codes LIMIT 1")) throw bad("請先在「投票序號」產生序號，再開始投票");
      this.log(`開始投票（候選人 ${candidates.length} 位、每票最多 ${cfg.votesPerBallot} 人、應選 ${cfg.seats} 人）`);
    } else if (to === "open" && phase === "closed") this.log(`重新開放投票（當時已收 ${this.ballots.length} 張）`);
    else if (to === "closed" && phase === "open") this.log(`截止投票，共收 ${this.ballots.length} 張選票`);
    else throw bad("狀態已變更，請重新整理");
    this.set("phase", to);
    return json(200, { ok: true });
  }
  async reset(req) {
    const q = await body(req);
    if (q.confirm !== "清除") throw bad("請輸入「清除」以確認");
    const n = this.ballots.length, secret = randHex(32);
    this.ctx.storage.transactionSync(() => {
      for (const t of ["ballots", "devices", "prints"]) this.sql.exec("DELETE FROM " + t);
      this.sql.exec(q.dropCodes ? "DELETE FROM codes" : "UPDATE codes SET rid = '' WHERE rid <> ''");
      this.set("secret", secret); this.set("phase", "ready"); this.log(`清除所有選票並重新準備（清除前 ${n} 張）`);
    });
    this.ballots = [];
    return json(200, { ok: true });
  }
  async newCodes(req) {
    const { count } = await body(req), have = this.one("SELECT COUNT(*) AS n FROM codes").n;
    if (!Number.isInteger(count) || count < 1 || count + have > 2000) throw bad("序號總數需介於 1 到 2000");
    this.ctx.storage.transactionSync(() => {
      for (let i = 0; i < count; ) { const c = randCode(6); if (!this.one("SELECT 1 FROM codes WHERE id = ?", c)) { this.sql.exec("INSERT INTO codes (id, rid) VALUES (?, '')", c); i++; } }
      this.log(`新增 ${count} 組投票序號，累計 ${have + count} 組`);
    });
    return json(200, { ok: true });
  }
  async listCodes(req, url) {
    return json(200, { codes: [...this.sql.exec("SELECT id FROM codes WHERE rid = '' ORDER BY id")].map((r) => r.id), org: this.m.cfg.org, title: this.m.cfg.title, url: this.voteUrl(url) });
  }
  closed() { if (this.m.phase !== "closed") throw bad("截止投票後才能匯出"); }
  async resultsCSV() {
    this.closed();
    const { cfg, candidates } = this.m, { rows, draw } = tally(candidates, this.ballots, cfg.seats), L = { win: "當選", tie: `同票待抽籤（抽出 ${draw} 席）`, lose: "" };
    return csv("results.csv", [[cfg.title, cfg.org, cfg.date], ["選票數", this.ballots.length, "應選", cfg.seats], ["名次", "編號", "姓名", "備註", "得票數", "結果"], ...rows.map((r) => [r.rank, r.id, r.name, r.note, r.votes, L[r.status]])]);
  }
  async ballotsCSV() {
    this.closed();
    const n = new Map(this.m.candidates.map((c) => [c.id, c.id + " " + c.name]));
    return csv("ballots.csv", [["選票（順序已隨機打散）"], ...[...this.sql.exec("SELECT picks FROM ballots ORDER BY id")].map((r, i) => [i + 1, ...JSON.parse(r.picks).map((p) => n.get(p))])]);
  }
}
const P = Election.prototype;
const ROUTES = {
  "POST /api/session": P.session, "POST /api/vote": P.vote, "GET /api/results": P.results, "GET /qr.png": P.qr,
  "POST /api/admin/login": P.login, "GET /api/admin/info": P.info, "POST /api/admin/config": P.config, "POST /api/admin/candidates": P.names,
  "POST /api/admin/phase": P.phase, "POST /api/admin/reset": P.reset, "POST /api/admin/codes": P.newCodes, "GET /api/admin/codes": P.listCodes,
  "GET /api/admin/results.csv": P.resultsCSV, "GET /api/admin/ballots.csv": P.ballotsCSV,
};

// ---- QR Code（byte mode、容錯等級 M、版本 1–10）----
const Q_TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346], Q_ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], Q_BLK = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const Q_ALIGN = [, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
function gf(a, b) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((b >>> i) & 1) * a; } return z & 255; }
function rs(data, n) {
  const div = new Array(n).fill(0); div[n - 1] = 1; let root = 1;
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { div[j] = gf(div[j], root); if (j + 1 < n) div[j] ^= div[j + 1]; } root = gf(root, 2); }
  const res = new Array(n).fill(0);
  for (const b of data) { const f = b ^ res.shift(); res.push(0); for (let i = 0; i < n; i++) res[i] ^= gf(div[i], f); }
  return res;
}
function qrEncode(text) {
  const data = te.encode(text); let ver = 0, cap = 0;
  for (let v = 1; v <= 10; v++) { cap = Q_TOTAL[v] - Q_ECC[v] * Q_BLK[v]; if (4 + (v > 9 ? 16 : 8) + 8 * data.length <= cap * 8) { ver = v; break; } }
  if (!ver) throw bad("網址過長，無法產生 QR Code");
  const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(data.length, ver > 9 ? 16 : 8); data.forEach((b) => put(b, 8));
  for (let i = 0; i < 4 && bits.length < cap * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let p = 0xec; cw.length < cap; p ^= 0xec ^ 0x11) cw.push(p);
  const nb = Q_BLK[ver], ne = Q_ECC[ver], short = Math.floor(cap / nb), ns = nb - (cap % nb), ds = [], es = [], all = [];
  for (let i = 0, k = 0; i < nb; i++) { const d = cw.slice(k, (k += short + (i >= ns ? 1 : 0))); ds.push(d); es.push(rs(d, ne)); }
  for (let i = 0; i <= short; i++) for (const d of ds) if (i < d.length) all.push(d[i]);
  for (let i = 0; i < ne; i++) for (const e of es) all.push(e[i]);
  const S = ver * 4 + 17, m = Array.from({ length: S }, () => new Uint8Array(S)), fn = Array.from({ length: S }, () => new Uint8Array(S));
  const set = (x, y, d) => { m[y][x] = d ? 1 : 0; fn[y][x] = 1; };
  for (let i = 0; i < S; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [S - 4, 3], [3, S - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
    if (x >= 0 && x < S && y >= 0 && y < S) set(x, y, d !== 2 && d !== 4);
  }
  const al = Q_ALIGN[ver], L = al.length - 1;
  al.forEach((ax, i) => al.forEach((ay, j) => {
    if ((!i && !j) || (!i && j === L) || (i === L && !j)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask) => {
    let r = mask; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((mask << 10) | r) ^ 0x5412, g = (i) => (b >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, g(i));
    set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
    for (let i = 0; i < 8; i++) set(S - 1 - i, 8, g(i));
    for (let i = 8; i < 15; i++) set(8, S - 15 + i, g(i));
    set(8, S - 8, 1);
  };
  format(0);
  if (ver >= 7) {
    let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (ver << 12) | r;
    for (let i = 0; i < 18; i++) { const d = (b >>> i) & 1, a = S - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, d); set(c, a, d); }
  }
  let k = 0;
  for (let right = S - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < S; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = (right + 1) & 2 ? v : S - 1 - v;
      if (!fn[y][x] && k < all.length * 8) { m[y][x] = (all[k >>> 3] >>> (7 - (k & 7))) & 1; k++; }
    }
  }
  // 固定使用遮罩並擇優；只比較大面積色塊與深淺比例，節省免費方案的運算時間
  const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
  const apply = (f) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (!fn[y][x] && !f(x, y)) m[y][x] ^= 1; };
  let best = 0, low = Infinity;
  MASK.forEach((f, i) => {
    apply(f); format(i);
    let p = 0, dark = 0;
    for (let y = 0; y < S; y++) for (let x = 0, h = 1, v = 1; x < S; x++) {
      dark += m[y][x];
      if (x) { h = m[y][x] === m[y][x - 1] ? h + 1 : 1; v = m[x][y] === m[x - 1][y] ? v + 1 : 1; if (h === 5) p += 3; else if (h > 5) p++; if (v === 5) p += 3; else if (v > 5) p++; }
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
    p += Math.floor(Math.abs(dark * 20 - S * S * 10) / (S * S)) * 10;
    if (p < low) { low = p; best = i; }
    apply(f);
  });
  apply(MASK[best]); format(best);
  return m;
}
async function qrPNG(text, target) {
  const m = qrEncode(text), n = m.length + 8, s = Math.max(1, Math.floor(target / n)), W = n * s, stride = (W + 7) >> 3, raw = new Uint8Array((stride + 1) * W).fill(255);
  for (let y = 0; y < W; y++) raw[y * (stride + 1)] = 0;
  for (let y = 0; y < m.length; y++) {
    const line = new Uint8Array(stride).fill(255);
    for (let x = 0; x < m.length; x++) if (m[y][x]) for (let i = (x + 4) * s; i < (x + 5) * s; i++) line[i >> 3] &= ~(128 >> (i & 7));
    for (let k = 0; k < s; k++) raw.set(line, ((y + 4) * s + k) * (stride + 1) + 1);
  }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const T = new Uint32Array(256).map((_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1; return i; });
  const chunk = (type, d) => {
    const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); o.set(te.encode(type), 4); o.set(d, 8);
    let c = 0xffffffff; for (let i = 4; i < d.length + 8; i++) c = T[(c ^ o[i]) & 255] ^ (c >>> 8);
    v.setUint32(d.length + 8, (c ^ 0xffffffff) >>> 0); return o;
  };
  const ih = new Uint8Array(13), dv = new DataView(ih.buffer); dv.setUint32(0, W); dv.setUint32(4, W); ih[8] = 1;
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", z), chunk("IEND", new Uint8Array(0))]).arrayBuffer();
}
