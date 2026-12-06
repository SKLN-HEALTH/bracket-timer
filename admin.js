let currentResetEmail=null;
let allTickets=[];
let lastCheckedTicket=null;
let audioNotification=null;
let newTicketCount=0;
let usersData=[];

// ============ ЗУБЫ (FDI) ============
const TEETH_FDI=[];
const TEETH_FDI_MAP={};
(function(){
const xStart=35,xEnd=565,xStep=(xEnd-xStart)/15,upperY=100,lowerY=240;
const upperTeeth=[18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28];
const lowerTeeth=[38,37,36,35,34,33,32,31,41,42,43,44,45,46,47,48];
upperTeeth.forEach((num,i)=>{
const id='f'+num;
const t={id,x:xStart+i*xStep,y:upperY,jaw:'upper',number:num};
TEETH_FDI.push(t);
TEETH_FDI_MAP[id]=t;
});
lowerTeeth.forEach((num,i)=>{
const id='f'+num;
const t={id,x:xStart+i*xStep,y:lowerY,jaw:'lower',number:num};
TEETH_FDI.push(t);
TEETH_FDI_MAP[id]=t;
});
})();

function bandColor(appData,bandId){
const b=(appData.settings&&appData.settings.bands)||[];
const x=b.find(y=>y.id===bandId);
return x?x.color:'#94a3b8';
}
function bandName(appData,bandId){
const b=(appData.settings&&appData.settings.bands)||[];
const x=b.find(y=>y.id===bandId);
return x?x.name:'—';
}

function renderGroupSvg(appData,group){
const W=600,H=340;
let svg='<svg viewBox="0 0 '+W+' '+H+'" xmlns="http://www.w3.org/2000/svg">';
svg+='<rect width="'+W+'" height="'+H+'" fill="#f0f9ff" rx="8"/>';
svg+='<path d="M 20 80 Q '+W/2+' 50 '+(W-20)+' 80 L '+(W-20)+' 115 Q '+W/2+' 90 20 115 Z" fill="#fecaca" stroke="#991b1b" stroke-width="1.5" opacity="0.5"/>';
svg+='<path d="M 20 225 Q '+W/2+' 250 '+(W-20)+' 225 L '+(W-20)+' 260 Q '+W/2+' 275 20 260 Z" fill="#fecaca" stroke="#991b1b" stroke-width="1.5" opacity="0.5"/>';
(group.schemes||[]).forEach(scheme=>{
if((scheme.points||[]).length<2)return;
const color=bandColor(appData,scheme.bandId);
const isWhite=color==='#ffffff';
const closed=[...scheme.points,scheme.points[0]];
for(let i=0;i<closed.length-1;i++){
const p1=TEETH_FDI_MAP[closed[i]];
const p2=TEETH_FDI_MAP[closed[i+1]];
if(p1&&p2){
svg+='<path d="M '+p1.x+' '+p1.y+' L '+p2.x+' '+p2.y+'" fill="none" stroke="'+color+'" stroke-width="3.5" stroke-linecap="round" opacity="0.9"/>';
if(isWhite)svg+='<path d="M '+p1.x+' '+p1.y+' L '+p2.x+' '+p2.y+'" fill="none" stroke="#94a3b8" stroke-width="1" stroke-linecap="round" opacity="0.6"/>';
}
}
});
TEETH_FDI.forEach(tooth=>{
const isActive=(group.schemes||[]).some(s=>(s.points||[]).includes(tooth.id));
svg+='<circle cx="'+tooth.x+'" cy="'+tooth.y+'" r="7" fill="'+(isActive?'#f472b6':'#ffffff')+'" stroke="'+(isActive?'#ec4899':'#94a3b8')+'" stroke-width="1.5"/>';
const yOff=tooth.jaw==='upper'?-16:22;
svg+='<text x="'+tooth.x+'" y="'+(tooth.y+yOff)+'" text-anchor="middle" font-size="9" font-weight="700" fill="#1e293b">'+tooth.number+'</text>';
});
svg+='</svg>';
return svg;
}

// ============ ЗВУК / УВЕДОМЛЕНИЯ ============
function initAudio(){
if(!audioNotification){
try{audioNotification=new(window.AudioContext||window.webkitAudioContext)()}catch(e){}
}
if(audioNotification&&audioNotification.state==='suspended')audioNotification.resume().catch(()=>{});
}
function playNotificationSound(){
initAudio();
if(!audioNotification)return;
try{
const now=audioNotification.currentTime;
[0,0.15,0.3].forEach((d,i)=>{
const o=audioNotification.createOscillator();
const g=audioNotification.createGain();
o.connect(g);
g.connect(audioNotification.destination);
o.type='sine';
o.frequency.value=880+i*220;
g.gain.setValueAtTime(0.2,now+d);
g.gain.exponentialRampToValueAtTime(0.01,now+d+0.3);
o.start(now+d);
o.stop(now+d+0.3);
});
}catch(e){}
}
function sendSystemNotification(title,body){
if('Notification' in window&&Notification.permission==='granted'){
try{new Notification(title,{body,tag:'admin-'+Date.now()})}catch(e){}
}
}
function requestNotifPermission(){
if('Notification' in window&&Notification.permission==='default')Notification.requestPermission();
}

// ============ ЗАГРУЗКА ДАННЫХ ============
auth.onAuthStateChanged(async function(user){
if(!user){window.location.href='login.html';return}
const doc=await db.collection('users').doc(user.uid).get();
if(!doc.exists||doc.data().role!=='admin'){
alert('Доступ запрещён');
window.location.href='index.html';
return;
}
requestNotifPermission();
await loadAllData();
startTicketPolling();
});

async function loadAllData(){
await loadUsersFull();
await loadTickets(false);
renderStats();
renderUsers();
renderAnalytics();
}

async function loadUsersFull(){
const snap=await db.collection('users').get();
usersData=[];
for(const doc of snap.docs){
const d=doc.data();
let loginCount=0;
try{
const lh=await db.collection('users').doc(doc.id).collection('loginHistory').count().get();
loginCount=lh.data().count;
}catch(e){}
usersData.push({
id:doc.id,
email:d.email||'—',
role:d.role||'user',
blocked:!!d.blocked,
appData:d.appData||null,
lastLogin:d.lastLogin||null,
lastLoginDevice:d.lastLoginDevice||'',
createdAt:d.createdAt||null,
loginCount:loginCount
});
}
usersData.sort((a,b)=>(b.lastLogin?.seconds||0)-(a.lastLogin?.seconds||0));
}

function computeUserMetrics(appData){
if(!appData)return{groups:0,schemes:0,replaces:0,broken:0,overdue:0,lowStock:0,totalRemaining:0,readCount:0,lastReplace:null};
const g=appData.settings?.groups||[];
const schemes=g.reduce((s,gr)=>s+(gr.schemes||[]).length,0);
const hist=appData.history||[];
const replaces=hist.filter(h=>h.type==='replace').length;
const broken=hist.filter(h=>h.type==='broken').length;
const lastReplace=hist.filter(h=>h.type==='replace').sort((a,b)=>new Date(b.timestamp)-new Date(a.timestamp))[0]||null;
const now=Date.now();
let overdue=0;
const timers=appData.timers||{};
g.forEach(gr=>{
const t=timers[gr.id];
if(t&&t.nextChangeTime&&new Date(t.nextChangeTime).getTime()<now)overdue++;
});
const bands=appData.settings?.bands||[];
let lowStock=0,totalRemaining=0;
bands.forEach(b=>{
totalRemaining+=(b.remaining||0);
if((b.remaining||0)<200)lowStock++;
});
const ra=appData.readAlerts||{};
const readCount=(ra.replacements||[]).length+(ra.stock||[]).length;
return{groups:g.length,schemes:schemes,replaces:replaces,broken:broken,overdue:overdue,lowStock:lowStock,totalRemaining:totalRemaining,readCount:readCount,lastReplace:lastReplace};
}

function renderStats(){
const bar=document.getElementById('statsBar');
let total=0,active=0,blocked=0,overdue=0,lowStock=0,replaces=0,broken=0;
usersData.forEach(u=>{
total++;
if(u.blocked)blocked++;else active++;
const m=computeUserMetrics(u.appData);
overdue+=m.overdue;
lowStock+=m.lowStock;
replaces+=m.replaces;
broken+=m.broken;
});
const openT=allTickets.filter(t=>t.status==='open').length;
bar.innerHTML=
'<div class="stat-card"><div class="stat-value">'+total+'</div><div class="stat-label">Пользователей</div></div>'+
'<div class="stat-card"><div class="stat-value">'+active+'</div><div class="stat-label">Активных</div></div>'+
'<div class="stat-card"><div class="stat-value '+(blocked?'danger':'')+'">'+blocked+'</div><div class="stat-label">Заблокировано</div></div>'+
'<div class="stat-card"><div class="stat-value '+(openT?'warn':'')+'">'+openT+'</div><div class="stat-label">Открытых тикетов</div></div>'+
'<div class="stat-card"><div class="stat-value '+(overdue?'danger':'')+'">'+overdue+'</div><div class="stat-label">Просроченных таймеров</div></div>'+
'<div class="stat-card"><div class="stat-value '+(lowStock?'warn':'')+'">'+lowStock+'</div><div class="stat-label">Низкий остаток</div></div>'+
'<div class="stat-card"><div class="stat-value">'+replaces+'</div><div class="stat-label">Всего замен</div></div>'+
'<div class="stat-card"><div class="stat-value '+(broken?'danger':'')+'">'+broken+'</div><div class="stat-label">Порвано тяг</div></div>';
}

function renderUsers(){
const list=document.getElementById('userList');
if(usersData.length===0){
list.innerHTML='<div style="padding:30px;text-align:center;color:#64748b">Нет пользователей</div>';
return;
}
list.innerHTML=usersData.map(u=>{
const lastLogin=u.lastLogin?new Date(u.lastLogin.seconds*1000).toLocaleString('ru-RU'):'Никогда';
const created=u.createdAt?new Date(u.createdAt.seconds*1000).toLocaleDateString('ru-RU'):'';
const dev=u.lastLoginDevice?u.lastLoginDevice.substring(0,60):'Неизвестно';
return '<div class="user-item">'+
'<div class="user-email">'+escapeHtml(u.email)+
(u.blocked?'<span class="badge badge-blocked">Заблокирован</span>':'')+
(u.role==='admin'?'<span class="badge badge-admin">Админ</span>':'')+
'</div>'+
'<div class="user-meta">Регистрация: '+created+' · Входов: '+u.loginCount+' · Последний вход: '+lastLogin+'</div>'+
'<div class="user-meta">Устройство: '+escapeHtml(dev)+'</div>'+
'<div class="user-actions">'+
(!u.blocked?'<button class="btn btn-warning" onclick="toggleBlock(\''+u.id+'\',true)">Блокировать</button>':'')+
(u.blocked?'<button class="btn btn-success" onclick="toggleBlock(\''+u.id+'\',false)">Разблокировать</button>':'')+
'<button class="btn btn-primary" onclick="openResetModal(\''+escapeHtml(u.email)+'\')">Сбросить пароль</button>'+
'<button class="btn btn-secondary" onclick="goToAnalytics(\''+escapeHtml(u.email)+'\')">📊 Данные</button>'+
'</div></div>';
}).join('');
}

async function toggleBlock(userId,block){
if(!confirm(block?'Заблокировать?':'Разблокировать?'))return;
await db.collection('users').doc(userId).update({blocked:block});
showToast(block?'Заблокирован':'Разблокирован');
await loadAllData();
}

function openResetModal(email){
currentResetEmail=email;
document.getElementById('resetEmail').textContent=email;
document.getElementById('resetModal').classList.add('show');
}
function closeResetModal(){
document.getElementById('resetModal').classList.remove('show');
currentResetEmail=null;
}
async function confirmReset(){
if(!currentResetEmail)return;
try{
await auth.sendPasswordResetEmail(currentResetEmail);
showToast('✓ Письмо отправлено');
closeResetModal();
}catch(e){showToast('Ошибка: '+e.message,true)}
}

function goToAnalytics(email){
switchTab(null,'analytics');
document.getElementById('analyticsSearch').value=email;
renderAnalytics();
}

function renderAnalytics(){
const q=(document.getElementById('analyticsSearch')?.value||'').toLowerCase();
const list=document.getElementById('analyticsList');
const filtered=usersData.filter(u=>u.email.toLowerCase().includes(q));
if(filtered.length===0){
list.innerHTML='<div class="empty-note">Нет пользователей</div>';
return;
}
list.innerHTML=filtered.map(u=>{
const m=computeUserMetrics(u.appData);
const appData=u.appData;
if(!appData){
return '<div class="user-card"><div class="user-card-head"><div class="user-card-title">👤 '+escapeHtml(u.email)+' <span class="badge badge-overdue">нет данных</span></div><span class="user-card-toggle">▸</span></div></div>';
}
const groups=appData.settings?.groups||[];
const bands=appData.settings?.bands||[];
const timers=appData.timers||{};
const hist=appData.history||[];
const now=Date.now();

const stockRows=bands.map(b=>{
const low=(b.remaining||0)<200;
return '<div class="stock-row"><div class="stock-dot" style="background:'+b.color+';'+(b.color==='#ffffff'?'border:1px solid #cbd5e1':'')+'"></div><div class="stock-name">'+escapeHtml(b.name)+'</div><div class="stock-val '+(low?'danger':'')+'">'+(b.remaining||0)+' шт</div></div>';
}).join('')||'<div class="empty-note">Видов тяг нет</div>';

const groupsHtml=groups.map(gr=>{
const t=timers[gr.id];
let timerInfo='Таймер не запущен';
let badge='';
if(t&&t.nextChangeTime){
const rem=new Date(t.nextChangeTime).getTime()-now;
if(rem<=0){
timerInfo='⚠ Просрочено';
badge='<span class="badge badge-overdue">просрочено</span>';
}else{
const h=Math.floor(rem/3600000);
const mm=Math.floor(rem%3600000/60000);
timerInfo='Через '+h+'ч '+mm+'м';
badge='<span class="badge badge-ok">активен</span>';
}
}
const schemesList=(gr.schemes||[]).map((s,idx)=>{
const color=bandColor(appData,s.bandId);
const isWhite=color==='#ffffff';
const dots=(s.points||[]).map(p=>p.replace('f','')).join(' → ')+(s.points.length>1?' → '+s.points[0].replace('f',''):'');
return '<div class="scheme-item-admin" style="border-left-color:'+color+';'+(isWhite?'border-left-color:#94a3b8':'')+'">'+
'<div style="font-size:11px;font-weight:700;color:#64748b">Схема '+(idx+1)+'</div>'+
'<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px">'+
'<span style="width:10px;height:10px;border-radius:50%;background:'+color+';'+(isWhite?'border:1px solid #cbd5e1':'')+';display:inline-block"></span>'+
'<span style="font-size:12px;font-weight:600">'+escapeHtml(s.name||'Схема')+'</span>'+
'<span style="font-size:10px;color:#64748b">· '+escapeHtml(bandName(appData,s.bandId))+'</span>'+
'</div>'+
'<div style="font-size:11px;color:#0ea5e9;font-weight:600;margin-top:4px;font-family:monospace">'+dots+'</div>'+
'</div>';
}).join('');
const groupSvg=renderGroupSvg(appData,gr);
return '<div class="group-block">'+
'<h4>🔗 '+escapeHtml(gr.name)+' '+badge+'</h4>'+
'<div class="gmeta">Период: '+gr.periodHours+'ч · Схем: '+(gr.schemes||[]).length+' · '+timerInfo+'</div>'+
'<div class="scheme-svg-wrap">'+groupSvg+'</div>'+
(schemesList||'<div class="empty-note">Схем нет</div>')+
'</div>';
}).join('')||'<div class="empty-note">Групп нет</div>';

const histRows=hist.slice().reverse().slice(0,15).map(h=>{
const time=new Date(h.timestamp).toLocaleString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
const cls=h.type==='broken'?'hb':'ht';
const label=h.type==='broken'?'Порвано':'Замена';
return '<div class="hist-item"><span class="'+cls+'">'+label+'</span> '+(h.quantity||0)+' шт · '+time+'</div>';
}).join('')||'<div class="empty-note">Истории нет</div>';

const purchases=(appData.purchases||[]).slice().reverse().slice(0,8).map(p=>{
const b=bands.find(x=>x.id===p.bandId);
return '<div class="hist-item">🛒 '+(b?escapeHtml(b.name):'—')+' · '+p.packs+'×'+p.packSize+' шт · '+(p.date||'')+'</div>';
}).join('')||'<div class="empty-note">Покупок нет</div>';

const lastRep=m.lastReplace?new Date(m.lastReplace.timestamp).toLocaleString('ru-RU'):'—';

return '<div class="user-card">'+
'<div class="user-card-head" onclick="this.parentElement.classList.toggle(\'open\')">'+
'<div class="user-card-title">👤 '+escapeHtml(u.email)+
(u.blocked?'<span class="badge badge-blocked">заблок</span>':'')+
(m.overdue>0?'<span class="badge badge-overdue">'+m.overdue+' просроч.</span>':'')+
(m.lowStock>0?'<span class="badge badge-overdue">'+m.lowStock+' низк.остаток</span>':'')+
'</div>'+
'<span class="user-card-toggle">▸</span>'+
'</div>'+
'<div class="user-card-body">'+
'<div class="subsection"><div class="subsection-title">Сводка</div>'+
'<div class="kv-grid">'+
'<div class="kv-item"><div class="k">Групп</div><div class="v">'+m.groups+'</div></div>'+
'<div class="kv-item"><div class="k">Схем</div><div class="v">'+m.schemes+'</div></div>'+
'<div class="kv-item"><div class="k">Замен всего</div><div class="v">'+m.replaces+'</div></div>'+
'<div class="kv-item"><div class="k">Порвано</div><div class="v '+(m.broken?'danger':'')+'">'+m.broken+'</div></div>'+
'<div class="kv-item"><div class="k">Просроч. тайм.</div><div class="v '+(m.overdue?'danger':'ok')+'">'+m.overdue+'</div></div>'+
'<div class="kv-item"><div class="k">Всего на складе</div><div class="v '+(m.totalRemaining<200?'danger':'')+'">'+m.totalRemaining+' шт</div></div>'+
'<div class="kv-item"><div class="k">Входов</div><div class="v">'+u.loginCount+'</div></div>'+
'<div class="kv-item"><div class="k">Прочитано</div><div class="v">'+m.readCount+'</div></div>'+
'</div></div>'+
'<div class="subsection"><div class="subsection-title">Последняя замена</div><div class="hist-item">'+lastRep+'</div></div>'+
'<div class="subsection"><div class="subsection-title">Остатки</div>'+stockRows+'</div>'+
'<div class="subsection"><div class="subsection-title">Группы и схемы</div>'+groupsHtml+'</div>'+
'<div class="subsection"><div class="subsection-title">История замен</div>'+histRows+'</div>'+
'<div class="subsection"><div class="subsection-title">Покупки</div>'+purchases+'</div>'+
'</div></div>';
}).join('');
}

async function loadTickets(showNotification){
try{
const snap=await db.collection('tickets').orderBy('createdAt','desc').get();
const list=document.getElementById('ticketList');
allTickets=[];
snap.forEach(doc=>allTickets.push({id:doc.id,...doc.data()}));
if(allTickets.length===0){
list.innerHTML='<div style="padding:30px;text-align:center;color:#64748b">Нет тикетов</div>';
renderStats();
return;
}
const typeLabels={question:'❓ Вопрос',problem:'⚠️ Проблема',request:'📝 Запрос'};
const statusLabels={open:'Открыт',resolved:'Решён',closed:'Закрыт'};
let newTickets=0;
list.innerHTML=allTickets.map(t=>{
const time=t.createdAt?new Date(t.createdAt.seconds*1000).toLocaleString('ru-RU'):'—';
const isNew=showNotification&&(!lastCheckedTicket||(t.createdAt?.seconds||0)>lastCheckedTicket);
if(isNew)newTickets++;
let messagesHtml='';
if(t.messages&&t.messages.length){
messagesHtml='<div class="ticket-messages">'+t.messages.map(m=>{
let mTime='';
if(m.timestamp){
if(m.timestamp.seconds){
mTime=new Date(m.timestamp.seconds*1000).toLocaleString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
}else{
mTime=new Date(m.timestamp).toLocaleString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
}
}
return '<div class="ticket-message '+m.role+'">'+
'<div class="role">'+(m.role==='admin'?'👨‍💼 Админ':'👤 '+escapeHtml(t.userEmail||'Пользователь'))+'</div>'+
'<div>'+escapeHtml(m.text||'')+'</div>'+
'<div class="meta">'+mTime+'</div>'+
'</div>';
}).join('')+'</div>';
}
return '<div class="ticket-item '+(isNew?'new':'')+'">'+
'<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">'+
'<div class="ticket-subject">'+escapeHtml(t.subject||'Без темы')+' <span class="ticket-status status-'+(t.status||'open')+'">'+(statusLabels[t.status]||'Открыт')+'</span></div>'+
'<div style="font-size:11px;color:#64748b">'+(typeLabels[t.type]||t.type)+'</div>'+
'</div>'+
'<div class="ticket-meta">От: '+escapeHtml(t.userEmail||'—')+' · '+time+'</div>'+
messagesHtml+
'<div class="reply-form">'+
'<textarea id="reply-'+t.id+'" placeholder="Ваш ответ..."></textarea>'+
'<button class="btn btn-success" onclick="sendReply(\''+t.id+'\')">Ответить</button>'+
'<button class="btn btn-primary" onclick="resolveTicket(\''+t.id+'\')">✓ Решён</button>'+
'<button class="btn btn-secondary" onclick="closeTicket(\''+t.id+'\')">Закрыть</button>'+
'<button class="btn btn-danger" onclick="deleteTicket(\''+t.id+'\')">🗑</button>'+
'</div></div>';
}).join('');
if(newTickets>0&&showNotification){
newTicketCount+=newTickets;
updateBadge();
playNotificationSound();
sendSystemNotification('🎫 Новый тикет','Получено '+newTickets+' новых тикетов');
showToast('🎫 '+newTickets+' новых тикетов!');
const first=allTickets[0];
if(first&&first.createdAt)lastCheckedTicket=first.createdAt.seconds;
}
renderStats();
}catch(e){
console.error('Load tickets error:',e);
}
}

async function sendReply(ticketId){
const ta=document.getElementById('reply-'+ticketId);
const text=ta.value.trim();
if(!text){showToast('Введите ответ',true);return}
try{
const ticket=allTickets.find(t=>t.id===ticketId);
const messages=ticket.messages||[];
messages.push({role:'admin',text:text,timestamp:new Date()});
await db.collection('tickets').doc(ticketId).update({
messages:messages,
adminReply:text,
adminReplyAt:new Date(),
lastAdminReply:new Date()
});
showToast('✓ Ответ отправлен');
await loadTickets(false);
}catch(e){showToast('Ошибка: '+e.message,true)}
}

async function resolveTicket(id){
await db.collection('tickets').doc(id).update({status:'resolved'});
showToast('Решён');
await loadTickets(false);
}

async function closeTicket(id){
await db.collection('tickets').doc(id).update({status:'closed'});
showToast('Закрыт');
await loadTickets(false);
}

async function deleteTicket(id){
if(!confirm('Удалить тикет?'))return;
await db.collection('tickets').doc(id).delete();
showToast('Удалён');
await loadTickets(false);
}

function updateBadge(){
const b=document.getElementById('newTicketBadge');
if(newTicketCount>0){
b.textContent=newTicketCount;
b.style.display='inline-block';
document.title='('+newTicketCount+') Админ';
}else{
b.style.display='none';
document.title='Админ-панель';
}
}

function startTicketPolling(){
setInterval(function(){
const tabTickets=document.getElementById('tab-tickets');
if(tabTickets&&tabTickets.classList.contains('active')){
loadTickets(true);
}
},30000);
}

function switchTab(e,tab){
document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
document.querySelectorAll('.tab-content').forEach(t=>t.classList.remove('active'));
if(e){
e.target.classList.add('active');
}else{
const tabs=document.querySelectorAll('.tab');
tabs.forEach(t=>{
if(t.textContent.toLowerCase().includes(tab==='users'?'пользователи':tab==='analytics'?'аналитика':'тикеты')){
t.classList.add('active');
}
});
}
const tc=document.getElementById('tab-'+tab);
if(tc)tc.classList.add('active');
if(tab==='analytics')renderAnalytics();
if(tab==='tickets'){
newTicketCount=0;
updateBadge();
loadTickets(false);
}
}

function logout(){
auth.signOut().then(()=>{window.location.href='login.html'});
}

function showToast(msg,isError){
const t=document.getElementById('toast');
t.textContent=msg;
t.className='toast show'+(isError?' error':'');
setTimeout(()=>{t.className='toast'},3000);
}

function escapeHtml(s){
return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
