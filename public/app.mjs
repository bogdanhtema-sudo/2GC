import { youtubeVideo } from './video.mjs';

const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(_){}};
const uid=()=>crypto.randomUUID(),today=()=>new Date().toISOString().slice(0,10);
let S={users:[],levels:[],admins:[],revision:0},me=null,accounts=[],view='levels',op=null,edit=null;
let th=ls('gdl_t')==='light'?'light':'dark',PS=null,arm='',busy=false,ready=false;
const U=id=>S.users.find(user=>user.id===id);
const isA=(name,admins=S.admins)=>admins.some(admin=>admin.toLowerCase()===name.toLowerCase());
const ordered=levels=>[...levels.filter(level=>level.pts>0),...levels.filter(level=>level.pts===0)];

async function api(path, method='GET', data) {
 const options={method};
 if(data!==undefined) {
  options.headers={'Content-Type':'application/json'};
  options.body=JSON.stringify(data);
 }
 const response=await fetch('/api/'+path, options);
 const result=await response.json();
 if(!response.ok) {
  if(response.status===401 && path!=='login') me=null;
  throw new Error(result.error);
 }
 return result;
}
const sp=(n,c,admins)=>`<span class="pn" style="color:${isA(n,admins)?'#ff3b3b':esc(c||'inherit')}">${esc(n)}</span>`,nm=u=>u?sp(u.name,u.color):'<i class="mu">—</i>';
const pfp=u=>u&&u.pfp?`<img class="pf" src="${esc(u.pfp)}" alt="">`:`<span class="pf">${esc(((u&&u.name)||'?')[0]).toUpperCase()}</span>`;
const ord=()=>ordered(S.levels);
const W=l=>[...new Set([...(l.w||[]),l.ver].filter(Boolean))];
const PT=L=>{const m={};L.forEach(l=>W(l).forEach(i=>m[i]=(m[i]||0)+l.pts));return m};
const toast=m=>{const t=$('#ts');t.textContent=m;t.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>t.style.display='none',2600)};
const sure=(k,t)=>{if(arm===k){arm='';return true}arm=k;const o=t.textContent;t.textContent='Sure?';setTimeout(()=>{if(arm===k){arm='';t.textContent=o}},2500);return false};
async function save(){
 busy=true;
 const main=$('#main');
 main.inert=true;
 main.setAttribute('aria-busy','true');
 try {
  const {users,levels,revision}=S;
  Object.assign(S,await api('list','PUT',{users,levels,revision}));
  toast('Changes saved');
 } catch(error) {
  S=committed;
  try { S=await api('list'); } catch {}
  toast(error.message);
 } finally {
  committed=structuredClone(S);
  busy=false;
  main.inert=false;
  main.removeAttribute('aria-busy');
  render();
 }
}
let committed=structuredClone(S);
let historyRequest=0;
async function loadPast(){
 const day=$('#pd').value||today();
 const request=++historyRequest;
 PS={d:day,s:null};
 try {
  const snapshot=await api('history?day='+encodeURIComponent(day));
  if(request!==historyRequest) return;
  PS={d:day,s:snapshot};
  if(view==='past' && $('#pb')) $('#pb').innerHTML=pastB();
 } catch(error) {
  if(request===historyRequest && view==='past') $('#pb').textContent=error.message;
 }
}
const rankClass=i=>i===0?' rank-1':'';
const columns=name=>`<div class="list-columns" aria-hidden="true"><span>Rank</span><span>${name}</span><span>Points</span></div>`;
const box=(i,n,p,x,ranked=true)=>`<div class="lv${ranked?rankClass(i):''}"><div class="rw"><b class="rk">#${i+1}</b><span class="ln">${x||''}${n}</span><span class="pt">${p} pts</span></div></div>`;
function row(l,i){
 const w=l.w||[];
 const link=(url,label,cls)=>url?`<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`:'';
 const videos=`<div class="video-links">${link(l.yt,'Completion video','yt')}<div class="extras">${link(l.showcase,'Showcase','bt')}${link(l.frame,'Frame counter','bt')}</div></div>`;
 return `<div class="lv${l.pts>0?rankClass(i):''}"><div class="rw" data-o="${l.id}"><b class="rk">#${i+1}</b><button class="ln toggle" type="button" aria-expanded="${op===l.id}">${esc(l.name)}</button><span class="pt">${+l.pts||0} pts</span>${me?`<span class="ct"><button data-a="up" aria-label="Move level up" data-i="${l.id}">▲</button><button data-a="dn" aria-label="Move level down" data-i="${l.id}">▼</button><button data-a="ed" aria-label="Edit level" data-i="${l.id}">✎</button><button data-a="rm" aria-label="Remove level" data-i="${l.id}">✕</button></span>`:''}</div>${op===l.id?`<div class="dt">${videos}<p>ID <b class="level-id">${esc(l.gd)}</b> <button class="copy" data-a="copy" data-i="${l.id}">Copy</button></p><p>Verified on: <b>${esc(l.vd||'—')}</b> · Added to the list: <b>${esc(l.ad)}</b> by <b>${esc(l.by)}</b></p><p>Creator: ${nm(U(l.cr))} · Verifier: ${nm(U(l.ver))}</p><p>Beaten by (${w.length}): ${w.map(i=>nm(U(i))+(me?`<button class="x" data-a="rw" data-i="${l.id}" data-u="${i}">✕</button>`:'')).join(', ')||'<i>nobody yet</i>'}</p>${me?`<p><select id="ws"><option value="">— pick player —</option>${S.users.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select><button data-a="aw" data-i="${l.id}">+ Add winner</button></p>`:''}</div>`:''}</div>`;
}
function levelsV(){
 const o=ord();if(!o.length)return `<p class="empty">No levels yet.${me?'':' Admins can add them from the Admin tab.'}</p>`;
 const k=o.findIndex(l=>!(+l.pts>0));
 return columns('Level')+o.map((l,i)=>(i===k?'<h2>Extended list</h2>':'')+row(l,i)).join('');
}
function playersV(){
 const m=PT(S.levels),a=S.users.filter(u=>!isA(u.name)).sort((x,y)=>(m[y.id]||0)-(m[x.id]||0)||x.name.localeCompare(y.name));
 return a.length?columns('Player')+a.map((u,i)=>box(i,nm(u),m[u.id]||0,pfp(u))).join(''):'<p class="empty">No players yet.</p>';
}
const pastV=()=>`<div class="cd"><label for="pd">Pick a day</label> <input type="date" id="pd" max="${today()}" value="${PS?PS.d:today()}"></div><div id="pb"></div>`;
function pastB(){
 if(!PS||!PS.s)return '<p class="empty">Nothing was recorded on or before that day.</p>';
 const s=PS.s,L=ordered(s.levels),k=L.findIndex(l=>l.pts===0),m=PT(L);
 const players=s.users.filter(user=>!isA(user.name,s.admins)).sort((a,b)=>(m[b.id]||0)-(m[a.id]||0)||a.name.localeCompare(b.name));
 return `<p class="mu">Lists as they were on <b>${esc(s.day)}</b></p><h2>Levels</h2>`
  +(L.length?columns('Level'):'')+L.map((l,i)=>(i===k?'<h2>Extended list</h2>':'')+box(i,esc(l.name),l.pts,null,l.pts>0)).join('')
  +'<h2>Players</h2>'+(players.length?columns('Player'):'')+players.map((user,i)=>box(i,sp(user.name,user.color,s.admins),m[user.id]||0)).join('');

}
function adminV(){
 const e=S.levels.find(l=>l.id===edit)||{},sel=(i,v)=>`<select id="${i}"><option value="">— pick —</option>${S.users.map(u=>`<option value="${u.id}"${u.id===v?' selected':''}>${esc(u.name)}</option>`).join('')}</select>`,chip=x=>`<span class="pt" style="margin:2px;display:inline-block">${x}</span>`;
 let h=`<div class="cd"><b>${e.id?'Edit':'Add'} level</b><br><input id="fn" placeholder="Level name" value="${esc(e.name)}"><input id="fp" type="number" min="0" placeholder="Points" value="${e.pts??''}" style="width:100px"><input id="fk" type="number" min="1" placeholder="Position #" value="${e.id?ord().indexOf(e)+1:''}" style="width:110px"><br><label>ID <input id="fg" inputmode="numeric" pattern="[1-9][0-9]*" maxlength="16" required value="${esc(e.gd)}"></label><div class="video-inputs">${[['fy','Completion video',e.yt],['fs','Showcase video',e.showcase],['ff','Frame counter video',e.frame]].map(([id,label,value])=>`<label>${label}<input id="${id}" type="url" required value="${esc(value)}"></label>`).join('')}</div><span class="mu">Creator</span> ${sel('fc',e.cr)} <span class="mu">Verifier</span> ${sel('fv',e.ver)} <span class="mu">Verified on</span> <input id="fd" type="date" value="${esc(e.vd)}"><br><button class="pri" data-a="sl">${e.id?'Save changes':'Add level'}</button>${e.id?' <button data-a="ce">Cancel</button>':''} <span class="mu">0 points = Extended list. Empty position = end of the list.</span></div>`;
 h+=`<div class="cd"><b>Usernames</b><br><input id="nu" placeholder="New username"><button data-a="au">Add</button><div style="margin-top:6px">${S.users.map(u=>chip(nm(u)+` <button class="copy" data-a="eu" data-u="${u.id}">Rename</button><button class="x" aria-label="Remove ${esc(u.name)}" data-a="ru" data-u="${u.id}">✕</button>`)).join('')||'<span class="mu">none yet</span>'}</div></div>`;
 if(me.owner){
  h+=`<div class="cd"><b>Admins</b><br><input id="an" aria-label="Administrator name" placeholder="Name"><input id="ap" type="password" aria-label="New administrator password" placeholder="Password (16+ characters)" autocomplete="new-password"><button data-a="aa">Add admin</button>
  ${accounts.map(account=>`<div><b>${esc(account.name)}</b>${account.owner?' (owner)':''}<br><input class="new-password" aria-label="New password for ${esc(account.name)}" type="password" autocomplete="new-password" placeholder="New password (16+ characters)"><button data-a="pa" data-u="${esc(account.name)}">Change password</button>${account.owner?'':` <button data-a="ra" data-u="${esc(account.name)}">Remove</button>`}</div>`).join('')}</div>`;
  h+=`<div class="cd"><b>Player looks</b>${S.users.map(u=>`<div style="display:flex;align-items:center;gap:8px;margin:6px 0;flex-wrap:wrap">${pfp(u)}<span style="min-width:110px">${nm(u)}</span>${isA(u.name)?'<span class="mu">red (admin)</span>':`<input type="color" data-a="col" data-u="${u.id}" value="${/^#[0-9a-f]{6}$/i.test(u.color)?u.color:'#ffffff'}">`}<label><input type="file" accept="image/*" data-a="pic" data-u="${u.id}" hidden><span class="bt">Picture</span></label><button data-a="cl" data-u="${u.id}">Reset</button></div>`).join('')||'<p class="mu">Add usernames first.</p>'}</div>`;
 }
 return h+(me.owner?'<p><a class="bt" href="/api/backup">Download data backup</a></p>':'')+'<p><button data-a="lo">Log out</button></p>';
}
const viewTitles={levels:'Level rankings',players:'Player rankings',past:'Ranking history',admin:'Admin'};
function render(){
 if(!me&&view==='admin')view='levels';
 document.documentElement.dataset.theme=th;
 $('#th').textContent=th==='dark'?'Light mode':'Dark mode';$('#adm').textContent=me?'Admin ✓':'Admin';
 $('#view-title').textContent=viewTitles[view];
 $('#level-count').textContent=S.levels.filter(level=>level.pts>0).length;
 $('#player-count').textContent=S.users.filter(user=>!isA(user.name)).length;
 $('#list-stats').hidden=false;
 $('#tabs').innerHTML=['levels','players','past'].map(t=>`<button class="${view===t?'on':''}"${view===t?' aria-current="true"':''} data-a="v" data-v="${t}">${t[0].toUpperCase()+t.slice(1)}</button>`).join('');
 $('#main').innerHTML={levels:levelsV,players:playersV,past:pastV,admin:adminV}[view]();
 if(view==='past')loadPast();
}
document.addEventListener('click',async e=>{
 if(!ready||busy)return;
 if(e.target.closest('a'))return;
 const t=e.target.closest('[data-a]');
 if(!t){const r=e.target.closest('.rw[data-o]');if(r){const restoreFocus=e.target.matches('.toggle');op=op===r.dataset.o?null:r.dataset.o;render();if(restoreFocus)$(`[data-o="${r.dataset.o}"] .toggle`).focus()}return}
 const a=t.dataset.a,i=t.dataset.i,u=t.dataset.u,l=S.levels.find(x=>x.id===i);
 if(/^(up|dn|ed|rm|sl|au|eu|ru|aw|rw)$/.test(a)&&!me)return;
 if(/^(aa|ra|pa|cl)$/.test(a)&&!(me&&me.owner))return;
 if(a==='v'){view=t.dataset.v;edit=null;render();if(view==='past')try{$('#pd').showPicker()}catch(_){}}
 else if(a==='th'){th=th==='dark'?'light':'dark';ls('gdl_t',th);render()}
 else if(a==='adm'){
  if(me){
   try { if(me.owner) accounts=await api('admins'); view='admin';edit=null;render(); }
   catch(error){toast(error.message);render();}
  } else {
   $('#le').textContent='';$('#md').style.display='flex';$('#ln').focus();
  }
 }
 else if(a==='cm'){$('#md').style.display='none';$('#lp').value='';}
 else if(a==='go'){
  busy=true;
  try {
   me=await api('login','POST',{name:$('#ln').value,password:$('#lp').value});
   $('#md').style.display='none';$('#lp').value='';view='admin';
   if(me.owner) accounts=await api('admins');
   S=await api('list');committed=structuredClone(S);
   render();
  } catch(error){$('#le').textContent=error.message;if(me){toast(error.message);render();}}
  finally{busy=false;}
 }
 else if(a==='lo'){
  try { await api('logout','POST');me=null;accounts=[];view='levels';render(); }
  catch(error){toast(error.message);if(!me)render();}
 }
 else if(a==='copy' && l){
  try{await navigator.clipboard.writeText(l.gd);toast('Level ID copied');}
  catch{toast('Copy failed. Select the ID to copy it manually.');}
 }
 else if(a==='up'||a==='dn'){const o=ord(),k=o.findIndex(x=>x.id===i),j=k+(a==='up'?-1:1),n=o[j];if(n&&(+n.pts>0)===(+o[k].pts>0)){[o[k],o[j]]=[n,o[k]];S.levels=o;save()}}
 else if(a==='ed'){edit=i;view='admin';render();scrollTo(0,0)}
 else if(a==='ce'){edit=null;render()}
 else if(a==='rm'){if(sure('rm'+i,t)){S.levels=S.levels.filter(x=>x.id!==i);save()}}
 else if(a==='sl'){
  const n=$('#fn').value.trim();if(!n)return toast('Level name is required');
  const gd=$('#fg').value.trim();
  if(!/^[1-9]\d{0,15}$/.test(gd)||S.levels.some(level=>level.id!==edit&&level.gd===gd))return toast('Enter a unique numerical Geometry Dash level ID');
  const [yt,showcase,frame]=['#fy','#fs','#ff'].map(id=>youtubeVideo($(id).value));
  if(!yt||!showcase||!frame||new Set([yt,showcase,frame]).size!==3)return toast('Enter three different YouTube video links');
  let x=S.levels.find(y=>y.id===edit);
  if(!x){x={id:uid(),w:[],ad:today(),by:me.name};S.levels.push(x)}
  Object.assign(x,{name:n,pts:Math.max(0,+$('#fp').value||0),gd,yt,showcase,frame,cr:$('#fc').value,ver:$('#fv').value,vd:$('#fd').value});
  const k=parseInt($('#fk').value);if(k>0){const o=ord().filter(y=>y!==x);o.splice(Math.min(k-1,o.length),0,x);S.levels=o}
  edit=null;save();
 }
 else if(a==='au'){const n=$('#nu').value.trim();if(!n)return;if(S.users.some(x=>x.name.toLowerCase()===n.toLowerCase()))return toast('That username already exists');S.users.push({id:uid(),name:n,color:'',pfp:''});save()}
 else if(a==='eu'){
  const player=U(u);
  if(!player)return;
  const name=prompt('Player username',player.name)?.trim();
  if(!name||name===player.name)return;
  if(S.users.some(user=>user.id!==u&&user.name.toLowerCase()===name.toLowerCase()))return toast('That username already exists');
  player.name=name;
  save();
 }
 else if(a==='ru'){if(sure('ru'+u,t)){S.users=S.users.filter(x=>x.id!==u);S.levels.forEach(x=>{x.w=(x.w||[]).filter(y=>y!==u);if(x.cr===u)x.cr='';if(x.ver===u)x.ver=''});save()}}
 else if(a==='aw'){const w=$('#ws').value;if(l&&w&&!(l.w||[]).includes(w)){l.w=[...(l.w||[]),w];save()}}
 else if(a==='rw'){if(l){l.w=(l.w||[]).filter(x=>x!==u);save()}}
 else if(['aa','ra','pa'].includes(a)){
  if(a==='ra'&&!sure('ra'+u,t)) return;
  const field=a==='aa'?$('#ap'):t.parentElement.querySelector('.new-password');
  busy=true;
  try {
   await api('admins',{aa:'POST',ra:'DELETE',pa:'PATCH'}[a],{name:a==='aa'?$('#an').value:u,password:field?.value});
   if(a==='pa' && u===me.name){me=null;accounts=[];view='levels';toast('Password changed. Log in again.');}
   else{accounts=await api('admins');S.admins=accounts.map(account=>account.name);toast('Administrator settings saved');}
   committed=structuredClone(S);
   render();
  } catch(error){toast(error.message);if(!me)render();}
  finally{busy=false;}
 }
 else if(a==='cl'){const x=U(u);if(x){x.color='';x.pfp='';save()}}
});
document.addEventListener('change',e=>{
 const t=e.target,a=t.dataset.a;
 if(t.id==='pd')loadPast();
 if(busy||!(me&&me.owner))return;
 if(a==='col'&&U(t.dataset.u)){U(t.dataset.u).color=t.value;save()}
 if(a==='pic'&&t.files[0]){const f=new FileReader();f.onload=()=>{const im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=c.height=64;const s=Math.min(im.width,im.height);c.getContext('2d').drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,64,64);const x=U(t.dataset.u);if(x&&me?.owner&&!busy){x.pfp=c.toDataURL('image/jpeg',.7);save()}};im.src=f.result};f.readAsDataURL(t.files[0])}
});
$('#lp').addEventListener('keydown',e=>{if(e.key==='Enter')document.querySelector('[data-a=go]').click()});
$('#ln').addEventListener('keydown',e=>{if(e.key==='Enter')$('#lp').focus()});
async function initialize(){
 $('#main').textContent='Loading rankings…';
 try {
  [S,me]=await Promise.all([api('list'),api('session')]);
  committed=structuredClone(S);
  ready=true;render();
 } catch {
  $('#main').textContent='Could not load the rankings. ';
  const retry=document.createElement('button');
  retry.textContent='Retry';
  retry.onclick=initialize;
  $('#main').append(retry);
 }
}
initialize();
setInterval(async()=>{
 if(!ready||busy||document.hidden||me)return;
 try {
  const data=await api('list');
  if(!me&&!busy&&(data.revision!==S.revision||data.admins.join()!==S.admins.join())){
   S=data;committed=structuredClone(S);render();
  }
 } catch {}
},60000);
