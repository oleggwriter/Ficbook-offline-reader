const $=id=>document.getElementById(id);
let db,cur;
const open=indexedDB.open('polka',1);
open.onupgradeneeded=()=>open.result.createObjectStore('w',{keyPath:'id'});
open.onsuccess=()=>{db=open.result;list();navigator.storage?.persist?.()};
open.onerror=()=>alert('Не получилось открыть хранилище');
const store=m=>db.transaction('w',m).objectStore('w');
function save(){const r=store('readwrite').put(cur);r.onerror=()=>alert('Не удалось сохранить')}

const nice=t=>t.replace(/^\s*\d+\.\s+(?=\S)/,'');
function parse(raw,name){
  const lines=raw.replace(/^\uFEFF/,'').replace(/\r/g,'').split('\n');
  const t0=lines.findIndex(l=>l.trim());
  const title=(lines[t0]||name).trim().slice(0,150);
  const sep=lines.findIndex(l=>/^={5,}\s*$/.test(l.trim()));
  let head='';
  if(sep>t0){
    const hd=lines.slice(t0+1,sep),f=hd.findIndex(l=>l.trim());
    if(f>=0&&!/^[^:]{1,40}:/.test(hd[f])&&!/^(Описание|Публикация)/.test(hd[f].trim()))hd[f]='Автор: '+hd[f].trim();
    head=hd.join('\n').trim();
  }
  const body=lines.slice(sep>=0?sep+1:0);
  const dash=l=>/^\s*-{5,}\s*$/.test(l),next=i=>{let j=i+1;while(j<body.length&&!body[j].trim())j++;return j};
  const isHead=i=>/^\s*\d+\.\s+\S/.test(body[i])&&body[i].trim().length<120&&dash(body[next(i)]||'');
  const chapters=[];let c=null;
  const push=()=>{if(c&&c.x.join('').trim())chapters.push({t:c.t,x:c.x.join('\n').trim()})};
  for(let i=0;i<body.length;i++){
    if(isHead(i)){push();c={t:nice(body[i].trim()),x:[]};i=next(i)}
    else if(c)c.x.push(body[i]);
  }
  push();
  if(!chapters.length){
    const part=/^\s*((Часть|Глава)\s+\d+.*|Пролог.*|Эпилог.*)$/i;let d={t:'Текст работы',x:[]};
    for(const l of body){if(part.test(l)&&l.trim().length<100){if(d.x.join('').trim())chapters.push({t:d.t,x:d.x.join('\n').trim()});d={t:l.trim(),x:[]}}else if(!/^\s*[=\-]{5,}\s*$/.test(l))d.x.push(l)}
    if(d.x.join('').trim())chapters.push({t:d.t,x:d.x.join('\n').trim()});
  }
  const link=(raw.match(/Ссылка:\s*(https:\/\/ficbook\.net\/readfic\/[\w-]+)/)||raw.match(/(https:\/\/ficbook\.net\/readfic\/[\w-]+)/)||[])[1]||'';
  return{id:Date.now(),title,head,chapters,url:link,pos:0,scroll:0,review:''};
}

async function parseEpub(buf){
  const zip=await JSZip.loadAsync(buf);
  const xml=async(p,type='application/xml')=>new DOMParser().parseFromString(await zip.file(p).async('string'),type);
  const root=(await xml('META-INF/container.xml')).querySelector('rootfile').getAttribute('full-path');
  const opf=await xml(root),dir=root.slice(0,root.lastIndexOf('/')+1);
  const get=n=>opf.getElementsByTagName('dc:'+n)[0]?.textContent.trim()||'';
  const href={};for(const i of opf.querySelectorAll('manifest > item'))href[i.getAttribute('id')]=i.getAttribute('href');
  const text=body=>[...body.querySelectorAll('h1,h2,h3,p,li')].map(e=>e.textContent.trim()).filter(Boolean).join('\n\n');
  let head='';const chapters=[];
  for(const ref of opf.querySelectorAll('spine > itemref')){
    const id=ref.getAttribute('idref');if(id==='toc'||!href[id])continue;
    const d=await xml(dir+decodeURIComponent(href[id]),'text/html'),b=d.body;
    if(b.querySelector('.title-page')){
      b.querySelector('h1')?.remove();
      head=[...b.querySelectorAll('h2,p')].map(e=>e.textContent.trim()).filter(t=>!t.startsWith('Ссылка на работу')).join('\n');
      continue;
    }
    const h=b.querySelector('h1,h2'),t=h?.textContent.trim()||'Часть '+(chapters.length+1);
    h?.remove();
    const x=text(b);if(x)chapters.push({t,x});
  }
  const item=opf.querySelector('manifest > item[properties~="cover-image"]')||[...opf.querySelectorAll('manifest > item')].find(i=>i.getAttribute('id')===opf.querySelector('meta[name="cover"]')?.getAttribute('content'));
  let cover=null;
  const file=item&&zip.file(dir+decodeURIComponent(item.getAttribute('href')));
  if(file)cover=new Blob([await file.async('uint8array')],{type:item.getAttribute('media-type')});
  const source=get('source');
  return{cover,id:Date.now(),title:get('title')||'Без названия',head,chapters,
    url:source.startsWith('https://ficbook.net/')?source:'',pos:0,scroll:0,review:''};
}

$('file').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  const buf=await f.arrayBuffer();let w;
  try{
    if(/\.epub$/i.test(f.name))w=await parseEpub(buf);
    else{
      let text;
      try{text=new TextDecoder('utf-8',{fatal:true}).decode(buf)}
      catch{text=new TextDecoder('windows-1251').decode(buf)}
      w=parse(text,f.name.replace(/\.txt$/i,''));
    }
  }catch{e.target.value='';return alert('Не получилось открыть файл')}
  e.target.value='';
  if(!w.chapters.length)return alert('В файле не нашлось текста');
  cur=w;save();list();
};

function el(tag,text){const e=document.createElement(tag);e.textContent=text;return e}
const COVERS=['#7a3e2e','#3f5943','#384a66','#6b4a6e','#8a6a35','#2f5c5e'];
const field=(w,k)=>(w.head.match(new RegExp('^'+k+':[ \\t]*(.*)$','m'))||[])[1]?.trim()||'';
function list(){
  store('readonly').getAll().onsuccess=e=>{
    const box=$('list'),all=e.target.result.reverse(),q=$('search').value.trim().toLowerCase();
    const found=all.filter(w=>w.title.toLowerCase().includes(q));
    box.textContent='';
    if(!found.length)box.append(el('small',all.length?'Ничего не нашлось.':'Пока пусто. Добавь скачанный файл.'));
    for(const w of found){
      const item=el('div','');item.className='item';
      const book=el('button','');book.className='book';
      book.style.background=COVERS[w.id%COVERS.length];
      const dir=field(w,'Направленность');
      if(dir){const m=el('span',dir);m.className='mark';m.style.background=COLORS[dir]||'#b8b8b8';book.append(m)}
      const label=el('div','');label.className='label';
      label.append(el('small',field(w,'Фэндом')),el('strong',w.title));
      if(w.cover){
        const url=URL.createObjectURL(w.cover),art=el('div','');art.className='art';
        for(const c of['blur','main']){const img=el('img','');img.alt='';img.className=c;img.src=url;art.append(img)}
        art.lastChild.onload=e=>{const i=e.target,r=i.naturalWidth/i.naturalHeight;if(r>.55&&r<.8)i.style.objectFit='cover';URL.revokeObjectURL(url)};
        book.prepend(art)}
      book.append(label);book.onclick=()=>show(w);
      const pic=el('label','Обложка');pic.className='file del';
      const input=el('input','');input.type='file';input.accept='image/*';input.hidden=true;
      input.onchange=()=>{const f=input.files[0];if(!f)return;w.cover=f;const r=store('readwrite').put(w);r.onsuccess=list;r.onerror=()=>alert('Не удалось сохранить картинку')};
      pic.append(input);
      const del=el('button','Удалить');del.className='del';
      del.onclick=()=>{if(confirm('Удалить «'+w.title+'» и черновик отзыва?'))store('readwrite').delete(w.id).onsuccess=list};
      item.append(book,pic,del);box.append(item);
    }
  };
}
$('search').oninput=()=>list();

const BG={'Чёрный':'#000000','Серый':'#2c2c2e','Бежевый':'#f4ead5','Белый':'#ffffff'};
const INK={'Чёрный':'#161616','Серый':'#9d9d9d','Белый':'#ececec'};
const DEF={color:'#ececec',bg:'#000000',width:100,size:18,align:'left'};
let prefs={...DEF};
try{Object.assign(prefs,JSON.parse(localStorage.getItem('polka-prefs2')))}catch{}
function swatches(id,map,key){
  $(id).replaceChildren(...Object.entries(map).map(([name,v])=>{
    const b=el('button','');b.className='dot';b.style.background=v;b.title=name;b.ariaLabel=name;b.ariaPressed=prefs[key]===v;
    b.onclick=()=>{
      prefs[key]=v;
      if(key==='bg'){const light=v===BG['Белый']||v===BG['Бежевый'];prefs.color=light?INK['Чёрный']:INK['Белый']}
      applyPrefs();
    };
    return b;
  }));
}
function applyPrefs(){
  const t=$('text').style;
  t.color=prefs.color;t.background=prefs.bg;t.width=prefs.width+'%';t.fontSize=prefs.size+'px';t.textAlign=prefs.align;
  for(const k of['width','size','align'])$('p-'+k).value=prefs[k];
  swatches('p-bg',BG,'bg');swatches('p-color',INK,'color');
  try{localStorage.setItem('polka-prefs2',JSON.stringify(prefs))}catch{}
}
for(const k of['width','size','align'])$('p-'+k).oninput=e=>{prefs[k]=e.target.value;applyPrefs()};
$('p-reset').onclick=()=>{prefs={...DEF};applyPrefs()};
$('gear').onclick=()=>$('prefs').hidden=!$('prefs').hidden;
applyPrefs();

const textTop=()=>$('text').getBoundingClientRect().top+scrollY;
function jump(){
  const all=cur.marks||[],j=$('jump');
  j.replaceChildren(new Option(all.length?'К закладке…':'Закладок пока нет',''));
  all.forEach((m,n)=>j.append(new Option(nice(cur.chapters[m.ch].t)+' · '+Math.round(m.at*100)+'%',n)));
  j.disabled=!all.length;
}
$('jump').onchange=e=>{const m=cur.marks[+e.target.value];e.target.value='';if(!m)return;chapter(m.ch);scrollTo(0,textTop()+m.at*$('text').offsetHeight)};
function marks(){jump();
  const box=$('marks'),all=cur.marks||[];box.replaceChildren();
  if(!all.length)box.append(el('small','Закладок пока нет.'));
  all.forEach((m,n)=>{
    const row=el('div','');row.className='row';
    const go=el('button',nice(cur.chapters[m.ch].t)+' · '+Math.round(m.at*100)+'%'),del=el('button','✕');
    go.onclick=()=>{chapter(m.ch);scrollTo(0,textTop()+m.at*$('text').offsetHeight)};
    del.ariaLabel='Удалить закладку';del.onclick=()=>{all.splice(n,1);save();marks()};
    row.append(go,del);box.append(row);
  });
}
$('mark').onclick=()=>{
  const at=Math.min(1,Math.max(0,(scrollY-textTop())/$('text').offsetHeight));
  (cur.marks||=[]).push({ch:cur.pos,at});save();marks();
  $('mark').textContent='Сохранено ✓';setTimeout(()=>$('mark').textContent='+ Закладка',1200);
};

function chapter(i,y=0){
  cur.pos=i;cur.scroll=y;save();
  $('ch').value=i;$('text').textContent=cur.chapters[i].x;
  for(const b of document.querySelectorAll('.prev'))b.disabled=i==0;
  for(const b of document.querySelectorAll('.next'))b.disabled=i==cur.chapters.length-1;
  scrollTo(0,y);
}
const COLORS={'В процессе':'#ffc078','Заморожен':'#a5d8ff','Завершён':'#57c27a','G':'#4caf50','PG-13':'#b5e48c','R':'#ffc078','NC-17':'#ff8c1a','NC-21':'#f25c54',
  'Слэш':'#5aa9e6','Гет':'#57c27a','Фемслэш':'#f48fb1','Джен':'#c49a6c','Смешанная':'#b69cf0','Другие виды отношений':'#b8b8b8','Статья':'#b8b8b8'};
const ROLES={'Автор':'АВТОР','Бета':'БЕТА','Гамма':'ГАММА','Переводчик':'ПЕРЕВОДЧИК'};
function renderHead(head){
  const known=/^(Автор|Соавтор[^:]*|Бета|Гамма|Переводчик|Оригинал[^:]*|Ссылка|Серия|Направленность|Фэндом|Пэйринг и персонажи|Пейринг и персонажи|Пейринги и персонажи|Рейтинг|Размер|Статус|Метки|Описание|Примечания[^:]*|Посвящение|Публикация на других ресурсах)(?::\s*(.*))?$/;
  const f=[];let first='';
  for(const line of head.split('\n')){
    const l=line.trim();if(!l)continue;
    const m=l.match(known);
    if(m)f.push([m[1],m[2]||'']);
    else if(f.length){const last=f[f.length-1];last[1]+=(last[1]?'\n':'')+l}
    else first=l;
  }
  if(first&&!f.some(x=>x[0]==='Автор'))f.unshift(['Автор',first]);
  const get=k=>f.find(x=>x[0]===k)?.[1];
  const badges=['Направленность','Рейтинг','Статус'].map(get).filter(Boolean);
  $('badges').replaceChildren(...badges.map(t=>{const e=el('span',t),c=COLORS[t.trim()];if(c){e.style.background=c;e.style.color='#161616'}return e}));
  const box=$('head');box.replaceChildren();
  const clean=v=>v.replace(/\s*\(https?:[^)]*\)/g,'');
  const person=k=>k in ROLES||/^Соавтор/.test(k);
  for(const [k,v] of f){
    if(!v||!person(k))continue;
    const a=el('div',clean(v));a.className='author';
    const tag=el('span',ROLES[k]||'СОАВТОР');tag.className='role';a.append(tag);box.append(a);
  }
  for(const [k,v] of f){
    if(!v||person(k)||['Ссылка','Направленность','Рейтинг','Статус'].includes(k))continue;
    box.append(el('b',k+':'));
    const d=el('div','');
    if(k==='Метки'||/персонажи/.test(k)){d.className='tags';d.append(...v.split(/,\s*/).map(t=>el('span',t)))}
    else d.textContent=clean(v);
    box.append(d);
  }
  box.hidden=!box.childNodes.length;
}
function show(w){
  cur=w;$('lib').hidden=true;$('read').hidden=false;
  $('title').textContent=w.title;renderHead(w.head);
  $('ch').replaceChildren(...w.chapters.map((c,i)=>new Option(nice(c.t),i)));
  $('review').value=w.review;$('url').value=w.url;lockUrl(!!w.url);$('msg').textContent='';
  chapter(w.pos,w.scroll);marks();
}
let t;addEventListener('scroll',()=>{clearTimeout(t);t=setTimeout(()=>{if(!$('read').hidden){cur.scroll=scrollY;save()}},300)});
$('back').onclick=()=>{clearTimeout(t);cur.scroll=scrollY;save();$('read').hidden=true;$('lib').hidden=false;list()};
$('ch').onchange=e=>turn(+e.target.value);
const turn=i=>{chapter(i);scrollTo(0,$('ch').getBoundingClientRect().top+scrollY-8)};
for(const b of document.querySelectorAll('.prev'))b.onclick=()=>turn(cur.pos-1);
for(const b of document.querySelectorAll('.next'))b.onclick=()=>turn(cur.pos+1);
$('review').oninput=e=>{cur.review=e.target.value;save()};
function lockUrl(on){$('url').readOnly=on;$('urlEdit').hidden=!on&&!cur.url;$('urlEdit').textContent=on?'Изменить':'Готово'}
$('url').oninput=e=>{cur.url=e.target.value.trim();save()};
$('urlEdit').onclick=()=>{
  if($('url').readOnly){lockUrl(false);$('url').focus()}
  else if(/^https:\/\/ficbook\.net\//.test(cur.url))lockUrl(true);
  else $('msg').textContent='Ссылка должна начинаться с https://ficbook.net/';
};
$('send').onclick=()=>{
  const m=s=>$('msg').textContent=s;
  if(!navigator.onLine)return m('Нет интернета, черновик сохранён.');
  if(!cur.review.trim())return m('Сначала напиши отзыв.');
  if(!/^https:\/\/ficbook\.net\//.test(cur.url))return m('Вставь ссылку, начинающуюся с https://ficbook.net/');
  navigator.clipboard.writeText(cur.review).then(()=>m('Отзыв скопирован. Вставь его под работой.'),()=>m('Не удалось скопировать, сделай это вручную.'));
  window.open(cur.url,'_blank');
};
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
