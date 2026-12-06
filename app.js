// ============ FIREBASE + АВТОРИЗАЦИЯ + ОБЛАКО ============
let firebaseReady=false;
let currentUserData=null;
let cloudSaveTimeout=null;

function setCloudStatus(txt){const el=document.getElementById('cloudStatus');if(el)el.textContent=txt}

function checkAuth(){
if(typeof auth==='undefined'||typeof db==='undefined'){setCloudStatus(' · офлайн');return}
firebaseReady=true;
auth.onAuthStateChanged(user=>{
if(!user){window.location.href='login.html';return}
db.collection('users').doc(user.uid).get().then(doc=>{
if(doc.exists){
currentUserData=doc.data();
if(currentUserData.blocked){auth.signOut();alert('Аккаунт заблокирован');window.location.href='login.html';return}
document.getElementById('profileEmail').textContent=user.email;
document.getElementById('profileRole').textContent=currentUserData.role==='admin'?'Администратор':'Пользователь';
saveLoginHistory(user);
}else{
db.collection('users').doc(user.uid).set({email:user.email,createdAt:firebase.firestore.FieldValue.serverTimestamp(),lastLogin:firebase.firestore.FieldValue.serverTimestamp(),lastLoginDevice:navigator.userAgent,role:'user',blocked:false});
currentUserData={email:user.email,role:'user'};
document.getElementById('profileEmail').textContent=user.email;
document.getElementById('profileRole').textContent='Пользователь';
saveLoginHistory(user);
}
})
})
}

async function saveLoginHistory(user){
try{await db.collection('users').doc(user.uid).collection('loginHistory').add({timestamp:firebase.firestore.FieldValue.serverTimestamp(),device:navigator.userAgent,platform:navigator.platform,language:navigator.language})}catch(e){}
}

async function saveToCloud(){
if(!firebaseReady||!auth.currentUser)return;
setCloudStatus(' · ☁️');
try{await db.collection('users').doc(auth.currentUser.uid).set({appData:state,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});setCloudStatus(' · ✓')}catch(e){setCloudStatus(' · ⚠')}
}

async function loadFromCloud(){
if(!firebaseReady||!auth.currentUser)return null;
try{const doc=await db.collection('users').doc(auth.currentUser.uid).get();if(doc.exists&&doc.data().appData)return doc.data().appData}catch(e){}
return null;
}

function debouncedCloudSave(){clearTimeout(cloudSaveTimeout);cloudSaveTimeout=setTimeout(saveToCloud,1200)}

async function forceSync(){
if(!firebaseReady||!auth.currentUser){showToast('Нет подключения к облаку');return}
showToast('Синхронизация...');
await saveToCloud();
showToast('✓ Данные в облаке');
}

function logout(){
if(!confirm('Выйти из аккаунта?'))return;
if(firebaseReady&&auth){auth.signOut().then(()=>{window.location.href='login.html'}).catch(()=>{window.location.href='login.html'})}
else{window.location.href='login.html'}
}

async function loadLoginHistory(){
if(!firebaseReady||!auth.currentUser){document.getElementById('loginHistory').innerHTML='<div style="text-align:center;padding:10px;color:var(--muted);font-size:12px">Нет подключения</div>';return}
const container=document.getElementById('loginHistory');
try{
const snap=await db.collection('users').doc(auth.currentUser.uid).collection('loginHistory').orderBy('timestamp','desc').limit(20).get();
if(snap.empty){container.innerHTML='<div style="text-align:center;padding:10px;color:var(--muted);font-size:12px">Нет данных</div>';return}
let html='';
snap.forEach(doc=>{const d=doc.data();const time=d.timestamp?new Date(d.timestamp.seconds*1000).toLocaleString('ru-RU'):'—';const device=d.device||'Неизвестно';const shortDevice=device.length>50?device.substring(0,50)+'...':device;html+=`<div class="login-item"><div>${time}</div><div class="login-device">${escapeHtml(shortDevice)}</div></div>`});
container.innerHTML=html;
}catch(e){container.innerHTML='<div style="text-align:center;padding:10px;color:var(--danger);font-size:12px">Ошибка загрузки</div>'}
}

function changePassword(){
const current=document.getElementById('currentPassword').value;
const newP=document.getElementById('newPassword').value;
const conf=document.getElementById('confirmPassword').value;
if(!current||!newP){showToast('Заполните все поля');return}
if(newP.length<6){showToast('Пароль минимум 6 символов');return}
if(newP!==conf){showToast('Пароли не совпадают');return}
const user=auth.currentUser;
const credential=firebase.auth.EmailAuthProvider.credential(user.email,current);
user.reauthenticateWithCredential(credential).then(()=>user.updatePassword(newP)).then(()=>{
showToast('✓ Пароль изменён');
document.getElementById('currentPassword').value='';
document.getElementById('newPassword').value='';
document.getElementById('confirmPassword').value='';
}).catch(err=>{const msgs={'auth/wrong-password':'Неверный текущий пароль','auth/weak-password':'Слишком слабый пароль'};showToast('Ошибка: '+(msgs[err.code]||err.message))});
}

async function deleteMyAccount(){
if(!confirm('Удалить аккаунт? Все данные будут потеряны.'))return;
if(!confirm('Это действие необратимо. Продолжить?'))return;
const user=auth.currentUser;
if(!user)return;
try{await db.collection('users').doc(user.uid).delete();await user.delete();showToast('Аккаунт удалён');setTimeout(()=>{window.location.href='login.html'},1000)}
catch(err){if(err.code==='auth/requires-recent-login'){showToast('Войдите заново для удаления');logout()}else showToast('Ошибка: '+err.message)}
}

// ============ ТИКЕТЫ + УВЕДОМЛЕНИЯ ============
let currentTicketType='question';
let lastCheckedReply=null;
let audioNotification=null;
let unreadTicketReplies=0;
let ticketPollingInterval=null;

try{const saved=localStorage.getItem('lastCheckedReply');if(saved)lastCheckedReply=parseInt(saved)}catch(e){}
function saveLastCheckedReply(){try{localStorage.setItem('lastCheckedReply',''+lastCheckedReply)}catch(e){}}

function initAudioNotification(){if(!audioNotification){try{audioNotification=new(window.AudioContext||window.webkitAudioContext)()}catch(e){}}if(audioNotification&&audioNotification.state==='suspended')audioNotification.resume().catch(()=>{})}
function playNotificationSound(){initAudioNotification();if(!audioNotification)return;try{const now=audioNotification.currentTime;[0,0.15,0.3].forEach((d,i)=>{const o=audioNotification.createOscillator(),g=audioNotification.createGain();o.connect(g);g.connect(audioNotification.destination);o.type='sine';o.frequency.value=880+i*220;g.gain.setValueAtTime(0.2,now+d);g.gain.exponentialRampToValueAtTime(0.01,now+d+0.3);o.start(now+d);o.stop(now+d+0.3)})}catch(e){}}
function sendSystemNotification(title,body){if('Notification' in window&&Notification.permission==='granted'){try{const n=new Notification(title,{body,icon:'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y="80" font-size="80">🦷</text></svg>',tag:'ticket-'+Date.now()});n.onclick=()=>{window.focus();n.close();switchTab('account');switchAccountTab('tickets')};setTimeout(()=>n.close(),8000)}catch(e){}}}
function requestNotificationPermission(){if('Notification' in window&&Notification.permission==='default'){Notification.requestPermission().then(p=>{if(p==='granted')showToast('🔔 Уведомления включены')})}}

function openTicketModal(type){currentTicketType=type;const titles={question:'❓ Вопрос',problem:'⚠️ Проблема',request:'📝 Запрос'};document.getElementById('ticketModalTitle').textContent=titles[type]||'Новый тикет';document.getElementById('ticketSubject').value='';document.getElementById('ticketDescription').value='';document.getElementById('ticketModal').classList.add('show')}
function closeTicketModal(){document.getElementById('ticketModal').classList.remove('show')}

async function sendTicket(){
const subject=document.getElementById('ticketSubject').value.trim();
const description=document.getElementById('ticketDescription').value.trim();
if(!subject){showToast('Введите тему');return}
if(!description){showToast('Введите описание');return}
if(!firebaseReady||!auth.currentUser){showToast('Нет подключения');return}
try{
await db.collection('tickets').add({userId:auth.currentUser.uid,userEmail:auth.currentUser.email,type:currentTicketType,subject:subject,description:description,status:'open',createdAt:firebase.firestore.FieldValue.serverTimestamp(),messages:[{role:'user',text:description,timestamp:new Date()}]});
showToast('✓ Тикет отправлен');closeTicketModal();loadTickets();
}catch(e){showToast('Ошибка: '+e.message)}
}

async function loadTickets(checkNew){
if(!firebaseReady||!auth.currentUser){document.getElementById('ticketsList').innerHTML='<div style="text-align:center;padding:20px;color:var(--muted);font-size:13px">Нет подключения</div>';return}
const container=document.getElementById('ticketsList');
try{
const snap=await db.collection('tickets').where('userId','==',auth.currentUser.uid).get();
if(snap.empty){container.innerHTML='<div class="empty-state"><div class="empty-state-icon">📭</div><div>Нет тикетов</div></div>';return}
const tickets=[];
snap.forEach(doc=>tickets.push({id:doc.id,...doc.data()}));
tickets.sort((a,b)=>{const timeA=a.createdAt?.seconds||0;const timeB=b.createdAt?.seconds||0;return timeB-timeA});
let html='';
let newReplies=0;
tickets.forEach(d=>{
const time=d.createdAt?new Date(d.createdAt.seconds*1000).toLocaleString('ru-RU'):'—';
const typeLabels={question:'❓ Вопрос',problem:'⚠️ Проблема',request:'📝 Запрос'};
const statusLabels={open:'Открыт',resolved:'Решён',closed:'Закрыт'};
html+=`<div class="ticket-card"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><div style="font-size:14px;font-weight:700">${escapeHtml(d.subject||'Без темы')}</div><span class="ticket-status ${d.status||'open'}">${statusLabels[d.status]||'Открыт'}</span></div><div style="font-size:11px;color:var(--muted);margin-bottom:8px">${typeLabels[d.type]||d.type} · ${time}</div><div class="ticket-message user"><div class="role">Вы</div><div>${escapeHtml(d.description||'')}</div></div>`;
if(d.messages&&d.messages.length>1){
d.messages.slice(1).forEach(m=>{
const mTime=m.timestamp?new Date(m.timestamp.seconds?m.timestamp.seconds*1000:m.timestamp).toLocaleString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
const msgSeconds=m.timestamp?.seconds||0;
const isNewReply=checkNew&&m.role==='admin'&&msgSeconds>0&&(!lastCheckedReply||msgSeconds>lastCheckedReply);
if(isNewReply)newReplies++;
html+=`<div class="ticket-message ${m.role}" style="${isNewReply?'background:#fef3c7;border-left-color:#f59e0b':''}"><div class="role">${m.role==='admin'?'👨‍💼 Админ':'Вы'}${isNewReply?' <span style="color:#f59e0b;font-size:10px">НОВОЕ</span>':''}</div><div>${escapeHtml(m.text||'')}</div><div class="meta">${mTime}</div></div>`;
});
}
html+=`</div>`;
});
container.innerHTML=html;

tickets.forEach(t=>{if(t.messages){t.messages.forEach(m=>{if(m.role==='admin'){const msgTime=m.timestamp?.seconds||0;if(msgTime>0&&(!lastCheckedReply||msgTime>lastCheckedReply))lastCheckedReply=msgTime}})}});
saveLastCheckedReply();

if(newReplies>0){unreadTicketReplies+=newReplies;updateAccountBadge();playNotificationSound();sendSystemNotification('👨‍💼 Новый ответ админа',`У вас ${newReplies} новых ответов`);showToast(`👨‍💼 ${newReplies} новых ответов!`)}
}catch(e){console.error('Tickets load error:',e);container.innerHTML='<div style="text-align:center;padding:20px;color:var(--danger);font-size:13px">Ошибка загрузки</div>'}
}

function updateAccountBadge(){
const tab=document.querySelector('.tab-btn[data-tab="account"]');
if(!tab)return;
let badge=tab.querySelector('.badge');
if(!badge){badge=document.createElement('span');badge.className='badge';badge.style.cssText='position:absolute;top:-4px;right:-4px;background:var(--danger);color:#fff;font-size:10px;font-weight:700;min-width:18px;height:18px;border-radius:9px;display:flex;align-items:center;justify-content:center;padding:0 4px;border:2px solid var(--primary)';tab.style.position='relative';tab.appendChild(badge)}
if(unreadTicketReplies>0){badge.textContent=unreadTicketReplies;badge.style.display='flex'}else{badge.style.display='none'}
}

function switchAccountTab(tab){
document.querySelectorAll('.account-tab').forEach(t=>t.classList.remove('active'));
document.querySelector(`.account-tab[data-acc="${tab}"]`).classList.add('active');
document.getElementById('accountProfile').style.display=tab==='profile'?'block':'none';
document.getElementById('accountTickets').style.display=tab==='tickets'?'block':'none';
if(tab==='profile')loadLoginHistory();
if(tab==='tickets'){loadTickets(false);unreadTicketReplies=0;updateAccountBadge()}
}

function startTicketPolling(){
requestNotificationPermission();
if(ticketPollingInterval)clearInterval(ticketPollingInterval);
ticketPollingInterval=setInterval(()=>{if(!firebaseReady||!auth.currentUser)return;loadTickets(true)},30000);
}

// ============ УВЕДОМЛЕНИЯ С ПРОЧТЕНИЕМ ============
let readAlerts={replacements:new Set(),stock:new Set()};
function loadReadAlerts(){try{const saved=localStorage.getItem('readAlerts');if(saved){const data=JSON.parse(saved);readAlerts.replacements=new Set(data.replacements||[]);readAlerts.stock=new Set(data.stock||[])}}catch(e){}}
function saveReadAlerts(){localStorage.setItem('readAlerts',JSON.stringify({replacements:[...readAlerts.replacements],stock:[...readAlerts.stock]}))}
function getAlertId(alert){return alert.type+'_'+(alert.group?alert.group.id:alert.title)+'_'+Math.floor(alert.time.getTime()/60000)}

function getAlerts(){
const alerts=[];
state.settings.groups.forEach(group=>{
const timer=state.timers[group.id];
if(timer&&timer.nextChangeTime){
const remaining=new Date(timer.nextChangeTime).getTime()-Date.now();
if(remaining<=0)alerts.push({type:'alarm',category:'replacements',group,icon:'🔔',title:'Пора менять тяги!',text:group.name+' — время вышло',time:new Date(timer.nextChangeTime)});
else if(remaining<3600000)alerts.push({type:'soon',category:'replacements',group,icon:'⏰',title:'Скоро замена',text:group.name+' — менее часа',time:new Date(timer.nextChangeTime)});
}
});
state.settings.bands.forEach(band=>{
let totalPerDay=0;
state.settings.groups.forEach(group=>{const usage=getGroupBandUsage(group);const qty=usage[band.id]||0;if(qty>0)totalPerDay+=qty*(24/group.periodHours)});
if(totalPerDay===0)return;
const daysLeft=Math.floor(band.remaining/totalPerDay);
const thresholdDays=DELIVERY_LAG_DAYS+1;
if(band.remaining<LOW_STOCK_THRESHOLD)alerts.push({type:'stock',category:'stock',icon:'📦',title:'Мало тяг: '+band.name,text:`Осталось ${band.remaining} шт, хватит на ${daysLeft} дн.`,time:new Date()});
});
return alerts;
}

function updateBellBadges(){
const alerts=getAlerts();
const replacements=alerts.filter(a=>a.category==='replacements');
const stock=alerts.filter(a=>a.category==='stock');
const unreadReplacements=replacements.filter(a=>!readAlerts.replacements.has(getAlertId(a))).length;
const unreadStock=stock.filter(a=>!readAlerts.stock.has(getAlertId(a))).length;
const repBadge=document.getElementById('replacementsBadge');
const stockBadge=document.getElementById('stockBadge');
repBadge.textContent=unreadReplacements>0?unreadReplacements:'';
stockBadge.textContent=unreadStock>0?unreadStock:'';
const repBtn=document.querySelector('.bell-btn[onclick*="replacements"]');
const stockBtn=document.querySelector('.bell-btn[onclick*="stock"]');
if(repBtn)repBtn.classList.toggle('read',unreadReplacements===0);
if(stockBtn)stockBtn.classList.toggle('read',unreadStock===0);
}

function openBellModal(type){
const alerts=getAlerts().filter(a=>a.category===type);
const list=document.getElementById('bellList');
const title=document.getElementById('bellModalTitle');
title.textContent=type==='replacements'?'🔔 Замены':'📦 Остатки';
if(alerts.length===0){list.innerHTML='<div class="empty-state"><div class="empty-state-icon">✓</div><div>Нет уведомлений</div></div>'}
else{list.innerHTML=alerts.map(a=>{const id=getAlertId(a);const isRead=type==='replacements'?readAlerts.replacements.has(id):readAlerts.stock.has(id);return`<div class="bell-item ${isRead?'read':'unread'}"><div class="icon">${a.icon}</div><div class="text"><strong>${escapeHtml(a.title)}</strong>${escapeHtml(a.text)}<div class="time">${a.time.toLocaleString('ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</div></div><button class="mark-read-btn" onclick="markAlertRead('${type}','${id}')" title="Отметить прочитанным">${isRead?'✓':'○'}</button></div>`}).join('')}
document.getElementById('bellModal').classList.add('show');
}

function markAlertRead(type,id){if(type==='replacements')readAlerts.replacements.add(id);else readAlerts.stock.add(id);saveReadAlerts();openBellModal(type);updateBellBadges()}
function markAllRead(){const type=document.getElementById('bellModalTitle').textContent.includes('Замены')?'replacements':'stock';const alerts=getAlerts().filter(a=>a.category===type);alerts.forEach(a=>{const id=getAlertId(a);if(type==='replacements')readAlerts.replacements.add(id);else readAlerts.stock.add(id)});saveReadAlerts();openBellModal(type);updateBellBadges();showToast('✓ Все отмечены как прочитанные')}
function closeBellModal(){document.getElementById('bellModal').classList.remove('show')}
// ============ ОСНОВНОЙ КОД ============
const STORAGE_KEY='braces_bands_v8';
const COLORS=['#f472b6','#a855f7','#0ea5e9','#10b981','#f59e0b','#ef4444','#6366f1','#14b8a6','#ffffff'];
const DELIVERY_LAG_DAYS=3;
const LOW_STOCK_THRESHOLD=200;

const TEETH_FDI=[];
const TEETH_FDI_MAP={};
(function(){
const xStart=35,xEnd=565;
const xStep=(xEnd-xStart)/15;
const upperY=100,lowerY=240;
const upperTeeth=[18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28];
const lowerTeeth=[38,37,36,35,34,33,32,31,41,42,43,44,45,46,47,48];
upperTeeth.forEach((num,i)=>{
const id='f'+num;
const tooth={id,x:xStart+i*xStep,y:upperY,jaw:'upper',number:num,system:'fdi'};
TEETH_FDI.push(tooth);
TEETH_FDI_MAP[id]=tooth;
});
lowerTeeth.forEach((num,i)=>{
const id='f'+num;
const tooth={id,x:xStart+i*xStep,y:lowerY,jaw:'lower',number:num,system:'fdi'};
TEETH_FDI.push(tooth);
TEETH_FDI_MAP[id]=tooth;
});
})();

const TEETH_ALT=[];
const TEETH_ALT_MAP={};
(function(){
const xStart=35,xEnd=565;
const xStep=(xEnd-xStart)/15;
const upperY=100,lowerY=240;
for(let i=0;i<16;i++){
const num=i+1;
const id='a'+num;
const tooth={id,x:xStart+i*xStep,y:upperY,jaw:'upper',number:num,system:'alt'};
TEETH_ALT.push(tooth);
TEETH_ALT_MAP[id]=tooth;
}
for(let i=0;i<16;i++){
const num=17+i;
const id='a'+num;
const tooth={id,x:xStart+i*xStep,y:lowerY,jaw:'lower',number:num,system:'alt'};
TEETH_ALT.push(tooth);
TEETH_ALT_MAP[id]=tooth;
}
})();

const FDI_TO_ALT={};
const ALT_TO_FDI={};
(function(){
const fdiUpper=[18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28];
const fdiLower=[38,37,36,35,34,33,32,31,41,42,43,44,45,46,47,48];
fdiUpper.forEach((f,i)=>{
FDI_TO_ALT['f'+f]='a'+(i+1);
ALT_TO_FDI['a'+(i+1)]='f'+f;
});
fdiLower.forEach((f,i)=>{
FDI_TO_ALT['f'+f]='a'+(17+i);
ALT_TO_FDI['a'+(17+i)]='f'+f;
});
})();

let state={
settings:{startDate:'',endDate:'',bands:[],groups:[],sleepStart:'23:00',sleepEnd:'07:00',activeSlots:null},
timers:{},
history:[],
dismissedAlarms:{},
archive:[],
purchases:[]
};
let currentEditGroupId=null;
let currentPath=[];
let constructorSymmetric=false;
let constructorBandId='';
let currentNotation='fdi';
let audioCtx=null;
let alarmInterval=null;
let activeAlarmGroupId=null;
let saveDebounce=null;
let brokenGroupId=null;

function normalizeState(s){
if(!s.settings)s.settings={};
if(!s.settings.bands)s.settings.bands=[];
if(!s.settings.groups)s.settings.groups=[];
if(!s.timers)s.timers={};
if(!s.history)s.history=[];
if(!s.dismissedAlarms)s.dismissedAlarms={};
if(!s.archive)s.archive=[];
if(!s.purchases)s.purchases=[];
if(!s.settings.sleepStart)s.settings.sleepStart='23:00';
if(!s.settings.sleepEnd)s.settings.sleepEnd='07:00';
if(!s.settings.activeSlots)s.settings.activeSlots=new Array(48).fill(1);
return s;
}

async function loadState(){
if(firebaseReady){
const cloud=await loadFromCloud();
if(cloud){
state=normalizeState(cloud);
localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
migrateData();
return;
}
}
try{
const saved=localStorage.getItem(STORAGE_KEY);
if(saved){
state=normalizeState(JSON.parse(saved));
migrateData();
return;
}
}catch(e){}
state={
settings:{startDate:'',endDate:'',bands:[],groups:[],sleepStart:'23:00',sleepEnd:'07:00',activeSlots:new Array(48).fill(1)},
timers:{},history:[],dismissedAlarms:{},archive:[],purchases:[]
};
saveState();
}

function migrateData(){
let changed=false;
state.settings.groups.forEach(group=>{
if(group.bandId){
(group.schemes||[]).forEach(s=>{
if(!s.bandId){s.bandId=group.bandId;changed=true}
});
delete group.bandId;
changed=true;
}
});
if(changed)saveState();
}

function saveState(){
try{
state.readAlerts={replacements:[...readAlerts.replacements],stock:[...readAlerts.stock]};
localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
}catch(e){}
debouncedCloudSave();
}
function debouncedSave(){clearTimeout(saveDebounce);saveDebounce=setTimeout(saveState,300)}
function formatDateISO(d){return d.toISOString().split('T')[0]}
function getGroupQuantity(group){return(group.schemes||[]).length}
function getGroupBandUsage(group){
const usage={};
(group.schemes||[]).forEach(s=>{
if(s.bandId)usage[s.bandId]=(usage[s.bandId]||0)+1;
});
return usage;
}
function getBandColor(bandId){
const band=state.settings.bands.find(b=>b.id===bandId);
return band?.color||'#94a3b8';
}
function getBandName(bandId){
const band=state.settings.bands.find(b=>b.id===bandId);
return band?.name||'—';
}
function getMirrorToothFDI(toothId){
const tooth=TEETH_FDI_MAP[toothId];
if(!tooth)return null;
const quadrant=Math.floor(tooth.number/10);
const toothNum=tooth.number%10;
let mq;
if(quadrant===1)mq=2;else if(quadrant===2)mq=1;
else if(quadrant===3)mq=4;else mq=3;
return 'f'+(mq*10+toothNum);
}

function getSleepSlots(){
const sleepStart=state.settings.sleepStart||'23:00';
const sleepEnd=state.settings.sleepEnd||'07:00';
const [sh,sm]=sleepStart.split(':').map(Number);
const [eh,em]=sleepEnd.split(':').map(Number);
const sleepStartSlot=sh*2+Math.floor(sm/30);
let sleepEndSlot=eh*2+Math.floor(em/30);
if(sleepEndSlot<=sleepStartSlot)sleepEndSlot+=48;
const sleepSlots=new Set();
for(let i=sleepStartSlot;i<sleepEndSlot&&i<48;i++)sleepSlots.add(i%48);
return sleepSlots;
}
function isInSleepPeriod(date){
const slots=getSleepSlots();
if(slots.size===0)return false;
const slot=date.getHours()*2+Math.floor(date.getMinutes()/30);
return slots.has(slot);
}
function getNextWakeTime(){
const sleepEnd=state.settings.sleepEnd||'07:00';
const [eh,em]=sleepEnd.split(':').map(Number);
const now=new Date();
const wake=new Date(now);
wake.setHours(eh,em,0,0);
if(wake<=now)wake.setDate(wake.getDate()+1);
return wake;
}
function getPrevSleepStart(){
const sleepStart=state.settings.sleepStart||'23:00';
const [sh,sm]=sleepStart.split(':').map(Number);
const now=new Date();
const s=new Date(now);
s.setHours(sh,sm,0,0);
if(s>now)s.setDate(s.getDate()-1);
return s;
}
function checkSleepConflict(nextTime){
if(!isInSleepPeriod(nextTime))return null;
return{wakeTime:getNextWakeTime(),sleepStartTime:getPrevSleepStart()};
}

function switchTab(tab){
document.querySelectorAll('.tab-content').forEach(t=>t.classList.remove('active'));
document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
document.getElementById('tab-'+tab).classList.add('active');
document.querySelector(`.tab-btn[data-tab="${tab}"]`).classList.add('active');
if(tab==='home')renderHome();
if(tab==='constructor')renderConstructorPage();
if(tab==='stock')renderStock();
if(tab==='cheat')renderCheat();
if(tab==='account'){loadLoginHistory();loadTickets()}
if(tab==='settings')renderSettings();
document.querySelector('main').scrollTop=0;
}
function getActiveHours(){
const slots=state.settings.activeSlots||new Array(48).fill(1);
return slots.filter(s=>s===1).length*0.5;
}
function calcNextChangeTime(periodHours,fromTime){
const activeHours=getActiveHours();
if(activeHours<=0)return new Date(fromTime.getTime()+periodHours*3600000);
const ratio=24/activeHours;
return new Date(fromTime.getTime()+periodHours*ratio*3600000);
}

function renderOnboarding(){
const hint=document.getElementById('onboardingHint');
const btn=document.getElementById('homeActionBtn');
const hasBands=state.settings.bands.length>0;
const hasGroups=state.settings.groups.length>0;
if(!hasBands){
hint.innerHTML='<div class="onboarding-hint"><strong>👋 Добро пожаловать!</strong>Начните с добавления видов тяг. Перейдите в <b>Настройки</b> и создайте первый вид (например, «Розовые, 100 шт»).</div>';
btn.textContent='⚙ Добавить вид тяг';
}else if(!hasGroups){
hint.innerHTML='<div class="onboarding-hint"><strong>👍 Виды тяг добавлены!</strong>Теперь создайте группу тяг и настройте схемы установки в конструкторе.</div>';
btn.textContent='🔗 Создать группу';
}else{
hint.innerHTML='';
btn.textContent='🔧 Настроить схемы';
}
}
function onHomeAction(){
const hasBands=state.settings.bands.length>0;
const hasGroups=state.settings.groups.length>0;
if(!hasBands){switchTab('settings');}
else if(!hasGroups){addGroup();renderHome();}
else{switchTab('constructor');}
}

function renderHome(){
const start=state.settings.startDate?new Date(state.settings.startDate):null;
const end=state.settings.endDate?new Date(state.settings.endDate+'T23:59:59'):null;
const now=new Date();
const endDisplay=document.getElementById('endDateDisplay');
const progressFill=document.getElementById('treatmentProgress');
if(end){
const daysLeft=Math.ceil((end-now)/(1000*60*60*24));
if(daysLeft<0){endDisplay.textContent='Лечение завершено ✓';progressFill.style.width='100%'}
else if(daysLeft===0){endDisplay.textContent='Сегодня финальный день!';progressFill.style.width='100%'}
else{
endDisplay.textContent=`${daysLeft} ${pluralize(daysLeft,'день','дня','дней')}`;
if(start){
const total=end-start;const passed=now-start;
progressFill.style.width=Math.max(0,Math.min(100,(passed/total)*100))+'%';
}
}
}else{endDisplay.textContent='Укажите срок в настройках';progressFill.style.width='0%'}
updateBellBadges();
renderOnboarding();
const list=document.getElementById('groupsList');
if(state.settings.groups.length===0){
if(state.settings.bands.length===0){
list.innerHTML='<div class="empty-state"><div class="empty-state-icon">🦷</div><div>Сначала добавьте виды тяг в настройках</div></div>';
}else{
list.innerHTML='<div class="empty-state"><div class="empty-state-icon">🔗</div><div>Создайте первую группу</div></div>';
}
return;
}
list.innerHTML=state.settings.groups.map(group=>{
const timer=state.timers[group.id];
let timerHtml='';
let progressPct=0;
let statusClass='ok';
let isAlarming=false;
let sleepWarningHtml='';
const qty=getGroupQuantity(group);
if(timer&&timer.nextChangeTime){
const nowMs=Date.now();
const next=new Date(timer.nextChangeTime).getTime();
const startMs=new Date(timer.startTime).getTime();
const total=next-startMs;
const elapsed=nowMs-startMs;
const remaining=next-nowMs;
progressPct=Math.max(0,Math.min(100,(elapsed/total)*100));
const nextDate=new Date(timer.nextChangeTime);
const sleepConflict=checkSleepConflict(nextDate);
if(sleepConflict){
const wakeStr=sleepConflict.wakeTime.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
const sleepStartStr=sleepConflict.sleepStartTime.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
sleepWarningHtml='<div class="sleep-warning"><strong>😴 Замена попадает на сон</strong>Замените тяги <b>до '+sleepStartStr+'</b> или <b>после '+wakeStr+'</b> (окончание сна)</div>';
}
if(remaining<=0){
statusClass='urgent';
timerHtml='<div class="timer-value urgent">⚠ Пора менять!</div>';
const dismissedAt=state.dismissedAlarms[group.id]||0;
if(nowMs-dismissedAt>60000){
isAlarming=true;
if(!activeAlarmGroupId)triggerAlarm(group);
}
}else{
const h=Math.floor(remaining/3600000);
const m=Math.floor((remaining%3600000)/60000);
const s=Math.floor((remaining%60000)/1000);
if(h<1)statusClass='urgent';
timerHtml='<div class="timer-value '+statusClass+'">'+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')+'</div>';
}
}else{
timerHtml='<div class="timer-value">Не запущен</div>';
}
const progressClass=progressPct>80?'urgent':'';
const cardClass=isAlarming?'alarming':(statusClass==='urgent'?'urgent':'');
const usage=getGroupBandUsage(group);
const stockInfo=Object.entries(usage).map(([bid,q])=>{
const band=state.settings.bands.find(b=>b.id===bid);
return band?band.name+': '+band.remaining+' шт':'';
}).filter(Boolean).join(' · ');
return '<div class="group-card '+cardClass+'">'+
'<div class="group-header"><div class="group-icon">🔗</div><div class="group-name">'+escapeHtml(group.name)+'</div><button class="group-edit" onclick="openGroupModal(\''+group.id+'\')">⚙</button></div>'+
'<div class="group-info"><div class="group-info-chip">⏱ '+group.periodHours+'ч</div><div class="group-info-chip">🔢 '+qty+' тяг</div><div class="group-info-chip">📦 '+(stockInfo||'нет')+'</div></div>'+
'<div class="timer-display"><div><div class="timer-label">До замены</div>'+timerHtml+'</div></div>'+
sleepWarningHtml+
'<div class="timer-progress"><div class="timer-progress-fill '+progressClass+'" style="width:'+progressPct+'%"></div></div>'+
'<div class="group-actions">'+
'<button class="btn btn-secondary btn-sm" onclick="openTimeModal(\''+group.id+'\')">⏱</button>'+
'<button class="btn btn-warning btn-sm" onclick="openBrokenModal(\''+group.id+'\')">⚠ Порвалась</button>'+
'<button class="btn btn-success" onclick="markGroupReplaced(\''+group.id+'\')">✓ Заменено</button>'+
'</div></div>';
}).join('');
}

function markGroupReplaced(groupId){
const group=state.settings.groups.find(g=>g.id===groupId);
if(!group)return;
const usage=getGroupBandUsage(group);
const totalQty=Object.values(usage).reduce((a,b)=>a+b,0);
if(totalQty===0){showToast('⚠ Сначала настройте схемы');return}
for(const [bandId,qty] of Object.entries(usage)){
const band=state.settings.bands.find(b=>b.id===bandId);
if(!band){showToast('⚠ Не указан вид тяг');return}
if(band.remaining<qty){showToast('⚠ '+band.name+': нужно '+qty+', есть '+band.remaining);return}
}
const now=new Date();
const next=calcNextChangeTime(group.periodHours,now);
state.timers[groupId]={startTime:now.toISOString(),nextChangeTime:next.toISOString()};
for(const [bandId,qty] of Object.entries(usage)){
state.settings.bands.find(b=>b.id===bandId).remaining-=qty;
}
state.history.push({groupId,timestamp:now.toISOString(),quantity:totalQty,usage,type:'replace'});
saveState();
renderHome();
showToast('✓ Заменено '+totalQty+' шт');
}
function openBrokenModal(groupId){
brokenGroupId=groupId;
const group=state.settings.groups.find(g=>g.id===groupId);
document.getElementById('brokenGroupInfo').textContent=group.name+' — '+getGroupQuantity(group)+' тяг в группе';
document.getElementById('brokenCount').value=1;
document.getElementById('brokenModal').classList.add('show');
}
function closeBrokenModal(){document.getElementById('brokenModal').classList.remove('show');brokenGroupId=null}
function confirmBroken(){
if(!brokenGroupId)return;
const group=state.settings.groups.find(g=>g.id===brokenGroupId);
const count=parseInt(document.getElementById('brokenCount').value)||1;
const usage=getGroupBandUsage(group);
const totalQty=Object.values(usage).reduce((a,b)=>a+b,0);
if(totalQty===0){showToast('⚠ Нет схем');return}
const brokenPerBand={};
let distributed=0;
const bandIds=Object.keys(usage);
bandIds.forEach((bid,i)=>{
if(i===bandIds.length-1){brokenPerBand[bid]=count-distributed}
else{const share=Math.round(count*(usage[bid]/totalQty));brokenPerBand[bid]=share;distributed+=share}
});
for(const [bid,qty] of Object.entries(brokenPerBand)){
if(qty<=0)continue;
const band=state.settings.bands.find(b=>b.id===bid);
if(!band)continue;
if(band.remaining<qty){showToast('⚠ '+band.name+': недостаточно');return}
band.remaining-=qty;
}
state.history.push({groupId:brokenGroupId,timestamp:new Date().toISOString(),quantity:count,usage:brokenPerBand,type:'broken'});
saveState();
closeBrokenModal();
renderHome();
showToast('⚠ Списано '+count+' шт (порвались)');
}

function triggerAlarm(group){
activeAlarmGroupId=group.id;
document.getElementById('alarmTitle').textContent='Пора менять тяги!';
document.getElementById('alarmText').textContent=group.name+' — время вышло';
document.getElementById('alarmOverlay').classList.add('show');
startAlarmSound();
if(navigator.vibrate)navigator.vibrate([300,200,300,200,300]);
}
function startAlarmSound(){
stopAlarmSound();
try{
if(!audioCtx)audioCtx=new(window.AudioContext||window.webkitAudioContext)();
if(audioCtx.state==='suspended')audioCtx.resume();
const playBeep=()=>{
if(!activeAlarmGroupId)return;
[0,0.2,0.4].forEach((delay,i)=>{
const osc=audioCtx.createOscillator();
const gain=audioCtx.createGain();
osc.connect(gain);gain.connect(audioCtx.destination);
osc.type='sine';osc.frequency.value=880+i*110;
const t=audioCtx.currentTime+delay;
gain.gain.setValueAtTime(0,t);
gain.gain.linearRampToValueAtTime(0.3,t+0.02);
gain.gain.linearRampToValueAtTime(0,t+0.15);
osc.start(t);osc.stop(t+0.16);
});
};
playBeep();
alarmInterval=setInterval(playBeep,1500);
}catch(e){}
}
function stopAlarmSound(){if(alarmInterval){clearInterval(alarmInterval);alarmInterval=null}}
function dismissAlarm(){
stopAlarmSound();
document.getElementById('alarmOverlay').classList.remove('show');
if(activeAlarmGroupId){
state.dismissedAlarms[activeAlarmGroupId]=Date.now();
saveState();
}
activeAlarmGroupId=null;
renderHome();
}

function openTimeModal(groupId){
currentEditGroupId=groupId;
const group=state.settings.groups.find(g=>g.id===groupId);
document.getElementById('timeModalTitle').textContent='Время: '+group.name;
const timer=state.timers[groupId];
if(timer&&timer.nextChangeTime){
const dt=new Date(timer.nextChangeTime);
const remaining=dt.getTime()-Date.now();
document.getElementById('manualHours').value=Math.max(0.5,(remaining/3600000)).toFixed(1);
const local=new Date(dt.getTime()-dt.getTimezoneOffset()*60000).toISOString().slice(0,16);
document.getElementById('manualDatetime').value=local;
}else{
document.getElementById('manualHours').value=group.periodHours;
const future=new Date(Date.now()+group.periodHours*3600000);
const local=new Date(future.getTime()-future.getTimezoneOffset()*60000).toISOString().slice(0,16);
document.getElementById('manualDatetime').value=local;
}
document.getElementById('timeModal').classList.add('show');
}
function closeTimeModal(){document.getElementById('timeModal').classList.remove('show');currentEditGroupId=null}
function applyManualTime(){
if(!currentEditGroupId)return;
const hours=parseFloat(document.getElementById('manualHours').value);
const dtVal=document.getElementById('manualDatetime').value;
let nextTime;const now=new Date();
if(dtVal)nextTime=new Date(dtVal);
else if(hours>0)nextTime=new Date(now.getTime()+hours*3600000);
else{showToast('Укажите время');return}
state.timers[currentEditGroupId]={startTime:now.toISOString(),nextChangeTime:nextTime.toISOString()};
saveState();closeTimeModal();renderHome();showToast('⏱ Время установлено');
}

function setNotation(not){
currentNotation=not;
document.querySelectorAll('.notation-toggle button').forEach(b=>b.classList.remove('active'));
document.querySelector('.notation-toggle button[data-not="'+not+'"]').classList.add('active');
renderConstructorSvg();
renderSchemeList();
}
function renderConstructorPage(){
const groupSelect=document.getElementById('constructorGroup');
const bandSelect=document.getElementById('constructorBand');
if(state.settings.groups.length===0){
groupSelect.innerHTML='<option value="">Сначала создайте группу</option>';
bandSelect.innerHTML='<option value="">—</option>';
renderConstructorSvg();
document.getElementById('schemeList').innerHTML='';
updateBandIndicator();
return;
}
const currentGroupVal=groupSelect.value;
groupSelect.innerHTML=state.settings.groups.map(g=>'<option value="'+g.id+'">'+escapeHtml(g.name)+'</option>').join('');
if(currentGroupVal&&state.settings.groups.find(g=>g.id===currentGroupVal))groupSelect.value=currentGroupVal;
if(state.settings.bands.length===0){
bandSelect.innerHTML='<option value="">Сначала добавьте вид</option>';
}else{
bandSelect.innerHTML=state.settings.bands.map(b=>'<option value="'+b.id+'">'+escapeHtml(b.name)+'</option>').join('');
if(!constructorBandId||!state.settings.bands.find(b=>b.id===constructorBandId))constructorBandId=state.settings.bands[0].id;
bandSelect.value=constructorBandId;
}
renderConstructorSvg();
renderSchemeList();
updateConstructorInfo();
updateBandIndicator();
renderTimeline();
}
function onGroupChange(){currentPath=[];renderConstructorSvg();renderSchemeList();updateConstructorInfo()}
function onConstructorBandChange(){constructorBandId=document.getElementById('constructorBand').value;updateBandIndicator();renderConstructorSvg()}
function updateBandIndicator(){
const indicator=document.getElementById('bandIndicator');
if(!constructorBandId||state.settings.bands.length===0){indicator.innerHTML='';return}
const color=getBandColor(constructorBandId);
const isWhite=color==='#ffffff';
indicator.innerHTML='<div class="band-indicator-dot" style="background:'+color+';'+(isWhite?'border:1px solid #cbd5e1':'')+'"></div><span>'+escapeHtml(getBandName(constructorBandId))+'</span>';
}
function getTeethForNotation(){return currentNotation==='fdi'?TEETH_FDI:TEETH_ALT}
function convertPointToNotation(pointId,target){
if(!pointId)return null;
if(target==='fdi')return pointId;
return FDI_TO_ALT[pointId]||null;
}

let currentZoom=1;
function setZoom(z){
currentZoom=z;
const svg=document.getElementById('constructorSvg');
const wrap=document.getElementById('svgWrap');
svg.style.width=(600*z)+'px';
svg.style.height=(340*z)+'px';
svg.style.transform='none';
wrap.style.overflowX=z>=1?'auto':'hidden';
document.getElementById('zoomLabel').textContent='Масштаб: '+Math.round(z*100)+'%';
document.querySelectorAll('.zoom-btn').forEach(b=>b.classList.remove('active'));
const pct=Math.round(z*100);
document.querySelectorAll('.zoom-btn').forEach(b=>{if(b.textContent===pct+'%')b.classList.add('active')});
if(z>1){
const maxScroll=wrap.scrollWidth-wrap.clientWidth;
if(maxScroll>0)wrap.scrollLeft=maxScroll/2;
}
const hint=document.getElementById('scrollHint');
if(hint){if(z>1){hint.style.display='block';setTimeout(()=>{hint.style.display='none'},3000)}else hint.style.display='none'}
}
function autoZoom(){
const w=window.innerWidth-40;
if(w<400)setZoom(0.6);
else if(w<500)setZoom(0.75);
else if(w<600)setZoom(0.9);
else setZoom(1);
const wrap=document.getElementById('svgWrap');
if(wrap)wrap.scrollLeft=0;
}

function renderConstructorSvg(){
const svg=document.getElementById('constructorSvg');
const groupId=document.getElementById('constructorGroup').value;
const group=state.settings.groups.find(g=>g.id===groupId);
const W=600,H=340;
const teeth=getTeethForNotation();
let html='<defs><linearGradient id="gumGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fecaca"/><stop offset="1" stop-color="#fca5a5"/></linearGradient></defs>';
html+='<rect width="'+W+'" height="'+H+'" fill="#f8fafc" rx="8"/>';
html+='<text x="'+W/2+'" y="18" text-anchor="middle" font-size="12" font-weight="700" fill="#991b1b" font-family="sans-serif">ВЕРХНЯЯ ЧЕЛЮСТЬ</text>';
html+='<text x="'+W/2+'" y="'+(H-8)+'" text-anchor="middle" font-size="12" font-weight="700" fill="#991b1b" font-family="sans-serif">НИЖНЯЯ ЧЕЛЮСТЬ</text>';
html+='<text x="8" y="175" font-size="10" fill="#64748b" font-family="sans-serif">Правая</text>';
html+='<text x="540" y="175" font-size="10" fill="#64748b" font-family="sans-serif">Левая</text>';
html+='<path d="M 20 80 Q '+W/2+' 50 '+(W-20)+' 80 L '+(W-20)+' 115 Q '+W/2+' 90 20 115 Z" fill="url(#gumGrad)" stroke="#991b1b" stroke-width="1.5" opacity="0.5"/>';
html+='<path d="M 20 225 Q '+W/2+' 250 '+(W-20)+' 225 L '+(W-20)+' 260 Q '+W/2+' 275 20 260 Z" fill="url(#gumGrad)" stroke="#991b1b" stroke-width="1.5" opacity="0.5"/>';
if(!group){
svg.innerHTML=html+'<text x="'+W/2+'" y="'+H/2+'" text-anchor="middle" font-size="13" fill="#64748b" font-family="sans-serif">Выберите группу</text>';
return;
}
const drawScheme=(fdiPoints,color,opacity,dash)=>{
if(fdiPoints.length<2)return;
const isWhite=color==='#ffffff';
const closed=[...fdiPoints,fdiPoints[0]];
for(let i=0;i<closed.length-1;i++){
const p1=TEETH_FDI_MAP[closed[i]];
const p2=TEETH_FDI_MAP[closed[i+1]];
if(p1&&p2){
html+='<path d="M '+p1.x+' '+p1.y+' L '+p2.x+' '+p2.y+'" fill="none" stroke="'+color+'" stroke-width="2.5" stroke-linecap="round" opacity="'+opacity+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>';
if(isWhite)html+='<path d="M '+p1.x+' '+p1.y+' L '+p2.x+' '+p2.y+'" fill="none" stroke="#94a3b8" stroke-width="1" stroke-linecap="round" opacity="'+(opacity*0.6)+'"'+(dash?' stroke-dasharray="'+dash+'"':'')+'/>';
}
}
};
(group.schemes||[]).forEach(scheme=>drawScheme(scheme.points,getBandColor(scheme.bandId),0.85,''));
const currentColor=getBandColor(constructorBandId);
if(currentPath.length>0)drawScheme(currentPath,currentColor,0.9,'6,4');
const usedFDI=new Set();
(group.schemes||[]).forEach(s=>s.points.forEach(p=>usedFDI.add(p)));
currentPath.forEach(p=>usedFDI.add(p));
teeth.forEach(tooth=>{
const fdiId=ALT_TO_FDI[tooth.id]||tooth.id;
const isInCurrentPath=currentPath.includes(fdiId);
const isUsed=usedFDI.has(fdiId);
const fill=isInCurrentPath?'#f59e0b':isUsed?'#10b981':'#ffffff';
const stroke=isInCurrentPath?'#b45309':isUsed?'#047857':'#64748b';
const r=isInCurrentPath?11:9;
html+='<circle class="tooth-point" cx="'+tooth.x+'" cy="'+tooth.y+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="2"/>';
const yOff=tooth.jaw==='upper'?-18:24;
const label=currentNotation==='fdi'?tooth.number:(tooth.number<=16?tooth.number:tooth.number-16);
html+='<text x="'+tooth.x+'" y="'+(tooth.y+yOff)+'" text-anchor="middle" font-size="10" font-weight="700" fill="#1e293b" font-family="sans-serif" pointer-events="none">'+label+'</text>';
});
teeth.forEach(tooth=>{
html+='<circle class="tooth-hit" cx="'+tooth.x+'" cy="'+tooth.y+'" r="22" data-fdi="'+(ALT_TO_FDI[tooth.id]||tooth.id)+'"/>';
});
svg.innerHTML=html;
svg.querySelectorAll('.tooth-hit').forEach(el=>{
el.addEventListener('click',(e)=>{e.stopPropagation();handlePointClick(el.dataset.fdi)});
el.addEventListener('touchend',(e)=>{e.preventDefault();e.stopPropagation();handlePointClick(el.dataset.fdi)},{passive:false});
});
}

function handlePointClick(fdiId){
if(currentPath.includes(fdiId)){showToast('Точка уже в цепочке');return}
if(currentPath.length>=6){showToast('Максимум 6 точек');return}
currentPath.push(fdiId);
if(constructorSymmetric){
const mirrorKey=getMirrorToothFDI(fdiId);
if(mirrorKey&&!currentPath.includes(mirrorKey)&&mirrorKey!==fdiId&&currentPath.length<6)currentPath.push(mirrorKey);
}
renderConstructorSvg();
updateConstructorInfo();
updateLoopHint();
}
function updateLoopHint(){
const hint=document.getElementById('loopHint');
if(currentPath.length>=2){
hint.style.display='block';
const last=currentNotation==='fdi'?currentPath[currentPath.length-1]:convertPointToNotation(currentPath[currentPath.length-1],'alt');
const first=currentNotation==='fdi'?currentPath[0]:convertPointToNotation(currentPath[0],'alt');
hint.textContent='🔵 Замкнётся: '+last+' → '+first;
}else hint.style.display='none';
}
function undoPoint(){
if(currentPath.length===0)return;
if(constructorSymmetric&&currentPath.length>=2){currentPath.pop();currentPath.pop()}
else currentPath.pop();
renderConstructorSvg();
updateConstructorInfo();
updateLoopHint();
}
function clearCurrentPath(){currentPath=[];renderConstructorSvg();updateConstructorInfo();updateLoopHint()}
function finishPath(){
if(currentPath.length<2){showToast('Минимум 2 точки');return}
const groupId=document.getElementById('constructorGroup').value;
const group=state.settings.groups.find(g=>g.id===groupId);
if(!group)return;
if(!group.schemes)group.schemes=[];
const id='s'+Date.now();
group.schemes.push({id,name:'Схема '+(group.schemes.length+1),bandId:constructorBandId,points:[...currentPath]});
currentPath=[];
saveState();
renderConstructorSvg();
renderSchemeList();
updateConstructorInfo();
updateLoopHint();
showToast('✓ Тяга замкнута');
}
function updateSchemeName(idx,name){
const groupId=document.getElementById('constructorGroup').value;
const group=state.settings.groups.find(g=>g.id===groupId);
if(group&&group.schemes[idx]){group.schemes[idx].name=name;saveState()}
}
function updateSchemeBand(idx,bandId){
const groupId=document.getElementById('constructorGroup').value;
const group=state.settings.groups.find(g=>g.id===groupId);
if(group&&group.schemes[idx]){group.schemes[idx].bandId=bandId;saveState();renderConstructorSvg();renderSchemeList()}
}
function removeScheme(idx){
const groupId=document.getElementById('constructorGroup').value;
const group=state.settings.groups.find(g=>g.id===groupId);
if(group){group.schemes.splice(idx,1);saveState();renderConstructorSvg();renderSchemeList();updateConstructorInfo()}
}
function toggleSymmetry(){constructorSymmetric=!constructorSymmetric;document.getElementById('symSwitch').classList.toggle('on',constructorSymmetric)}
function updateConstructorInfo(){
document.getElementById('currentPathCount').textContent=currentPath.length;
const groupId=document.getElementById('constructorGroup').value;
const group=state.settings.groups.find(g=>g.id===groupId);
document.getElementById('totalPathsCount').textContent=group?(group.schemes||[]).length:0;
}
function renderSchemeList(){
const groupId=document.getElementById('constructorGroup').value;
const group=state.settings.groups.find(g=>g.id===groupId);
const list=document.getElementById('schemeList');
if(!group||(group.schemes||[]).length===0){
list.innerHTML='<div style="text-align:center;padding:10px;color:var(--muted);font-size:12px">Нет схем</div>';
return;
}
list.innerHTML=group.schemes.map((s,i)=>{
const color=getBandColor(s.bandId);
const isWhite=color==='#ffffff';
const displayPoints=s.points.map(p=>convertPointToNotation(p,currentNotation));
return '<div class="scheme-item" style="border-left-color:'+color+';'+(isWhite?'border-left-color:#94a3b8':'')+'">'+
'<div class="scheme-item-row">'+
'<input type="text" class="name-input" value="'+escapeHtml(s.name||'Схема '+(i+1))+'" oninput="updateSchemeName('+i+',this.value)">'+
'<select class="band-select" onchange="updateSchemeBand('+i+',this.value)" style="border-left:3px solid '+color+';'+(isWhite?'border-left-color:#94a3b8':'')+'">'+
state.settings.bands.map(b=>'<option value="'+b.id+'"'+(b.id===s.bandId?' selected':'')+'>'+escapeHtml(b.name)+'</option>').join('')+
'</select>'+
'<button class="remove" onclick="removeScheme('+i+')">×</button>'+
'</div>'+
'<div class="points">'+
displayPoints.map((p,j)=>'<span class="point">'+p+'</span>'+(j<displayPoints.length-1?'<span class="arrow">→</span>':'')).join('')+
(displayPoints.length>1?'<span class="arrow">→</span><span class="point" style="background:#e0f2fe">'+displayPoints[0]+'</span>':'')+
'</div></div>';
}).join('');
}

function renderTimeline(){
const grid=document.getElementById('timelineGrid');
const slots=state.settings.activeSlots||new Array(48).fill(1);
const sleepSlots=getSleepSlots();
grid.innerHTML='';
for(let i=0;i<48;i++){
const cell=document.createElement('div');
cell.className='timeline-cell';
if(sleepSlots.has(i))cell.classList.add('sleep');
else if(slots[i]===1)cell.classList.add('active');
cell.addEventListener('click',()=>{
if(sleepSlots.has(i)){showToast('Это время сна');return}
state.settings.activeSlots[i]=state.settings.activeSlots[i]===1?0:1;
debouncedSave();
renderTimeline();
});
grid.appendChild(cell);
}
document.getElementById('activeHoursCount').textContent=getActiveHours()+' ч/день';
}

function renderCheat(){
const container=document.getElementById('cheatContent');
if(state.settings.groups.length===0){
container.innerHTML='<div class="empty-state"><div class="empty-state-icon">📋</div><div>Нет групп</div></div>';
return;
}
container.innerHTML=state.settings.groups.map(group=>{
if((group.schemes||[]).length===0)return '';
const svg=renderGroupSvg(group);
return '<div class="cheat-card">'+
'<div class="cheat-img" style="width:100%;aspect-ratio:16/10;background:linear-gradient(135deg,#e0f2fe,#f0f9ff);display:flex;align-items:center;justify-content:center;padding:12px">'+svg+'</div>'+
'<div class="card" style="margin:0;border:none;box-shadow:none">'+
'<div style="font-size:15px;font-weight:700;margin-bottom:8px">'+escapeHtml(group.name)+' <span style="font-size:12px;color:var(--muted);font-weight:400">· '+group.periodHours+'ч · '+group.schemes.length+' схем</span></div>'+
group.schemes.map(s=>{
const color=getBandColor(s.bandId);
const isWhite=color==='#ffffff';
const displayPoints=s.points.map(p=>convertPointToNotation(p,'fdi'));
return '<div style="padding:8px;background:var(--bg);border-radius:8px;margin-bottom:6px">'+
'<div style="font-size:12px;font-weight:600;margin-bottom:4px;display:flex;align-items:center;gap:6px">'+
'<div style="width:8px;height:8px;border-radius:50%;background:'+color+';'+(isWhite?'border:1px solid #cbd5e1':'')+'"></div>'+
escapeHtml(s.name||'Схема')+
'<span style="font-size:10px;color:var(--muted);font-weight:400">· '+escapeHtml(getBandName(s.bandId))+'</span>'+
'</div>'+
'<div style="display:flex;flex-wrap:wrap;gap:4px">'+
displayPoints.map(p=>'<span style="background:#fff;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600;color:var(--primary);border:1px solid var(--border)">'+p+'</span>').join('')+
(displayPoints.length>1?'<span style="background:#e0f2fe;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600;color:var(--primary)">↺ '+displayPoints[0]+'</span>':'')+
'</div></div>';
}).join('')+
'</div></div>';
}).join('');
}

function renderGroupSvg(group){
const W=600,H=340;
let svg='<svg viewBox="0 0 '+W+' '+H+'" xmlns="http://www.w3.org/2000/svg">';
svg+='<rect width="'+W+'" height="'+H+'" fill="#f0f9ff" rx="8"/>';
svg+='<path d="M 20 80 Q '+W/2+' 50 '+(W-20)+' 80 L '+(W-20)+' 115 Q '+W/2+' 90 20 115 Z" fill="#fecaca" stroke="#991b1b" stroke-width="1.5" opacity="0.5"/>';
svg+='<path d="M 20 225 Q '+W/2+' 250 '+(W-20)+' 225 L '+(W-20)+' 260 Q '+W/2+' 275 20 260 Z" fill="#fecaca" stroke="#991b1b" stroke-width="1.5" opacity="0.5"/>';
(group.schemes||[]).forEach(scheme=>{
if(scheme.points.length<2)return;
const color=getBandColor(scheme.bandId);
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
}
});
TEETH_FDI.forEach(tooth=>{
const isActive=(group.schemes||[]).some(s=>s.points.includes(tooth.id));
svg+='<circle cx="'+tooth.x+'" cy="'+tooth.y+'" r="7" fill="'+(isActive?'#f472b6':'#ffffff')+'" stroke="'+(isActive?'#ec4899':'#94a3b8')+'" stroke-width="1.5"/>';
const yOff=tooth.jaw==='upper'?-16:22;
svg+='<text x="'+tooth.x+'" y="'+(tooth.y+yOff)+'" text-anchor="middle" font-size="9" font-weight="700" fill="#1e293b" font-family="sans-serif">'+tooth.number+'</text>';
});
svg+='</svg>';
return svg;
}

function renderStock(){
const list=document.getElementById('stockList');
if(state.settings.bands.length===0){
list.innerHTML='<div class="empty-state"><div class="empty-state-icon">📦</div><div>Добавьте виды тяг в настройках</div></div>';
return;
}
list.innerHTML=state.settings.bands.map(band=>{
let totalPerDay=0;
state.settings.groups.forEach(group=>{
const usage=getGroupBandUsage(group);
const qty=usage[band.id]||0;
if(qty>0)totalPerDay+=qty*(24/group.periodHours);
});
const daysLeft=totalPerDay>0?Math.floor(band.remaining/totalPerDay):Infinity;
const low=band.remaining<LOW_STOCK_THRESHOLD;
const isWhite=band.color==='#ffffff';
return '<div class="band-item">'+
'<div class="band-item-header">'+
'<div class="band-dot" style="background:'+band.color+';'+(isWhite?'border:1px solid #cbd5e1;box-shadow:none':'')+'"></div>'+
'<div style="flex:1;font-weight:700">'+escapeHtml(band.name)+'</div>'+
'<div style="font-size:13px;font-weight:700;padding:4px 10px;border-radius:10px;background:'+(low?'#fef2f2':'var(--bg)')+';color:'+(low?'var(--danger)':'var(--text)')+'">'+band.remaining+' шт</div>'+
'</div>'+
'<div class="pack-info">'+
'<div><div class="label">Всего куплено</div><div class="val">'+band.totalPacks*band.packSize+' шт</div></div>'+
'<div><div class="label">Расход/день</div><div class="val">'+totalPerDay.toFixed(1)+'</div></div>'+
'<div><div class="label">Хватит на</div><div class="val">'+(daysLeft===Infinity?'∞':daysLeft+' дн.')+'</div></div>'+
'</div></div>';
}).join('');
}

function openPurchaseModal(){
const select=document.getElementById('purchaseBand');
if(state.settings.bands.length===0)select.innerHTML='<option value="">Сначала добавьте вид</option>';
else select.innerHTML=state.settings.bands.map(b=>'<option value="'+b.id+'">'+escapeHtml(b.name)+'</option>').join('');
document.getElementById('purchasePacks').value=1;
document.getElementById('purchasePackSize').value=100;
document.getElementById('purchasePrice').value=0;
document.getElementById('purchaseDate').value=formatDateISO(new Date());
renderPurchaseHistory();
document.getElementById('purchaseModal').classList.add('show');
}
function closePurchaseModal(){document.getElementById('purchaseModal').classList.remove('show')}
function addPurchase(){
const bandId=document.getElementById('purchaseBand').value;
const packs=parseInt(document.getElementById('purchasePacks').value)||0;
const packSize=parseInt(document.getElementById('purchasePackSize').value)||100;
const price=parseFloat(document.getElementById('purchasePrice').value)||0;
const date=document.getElementById('purchaseDate').value||formatDateISO(new Date());
if(!bandId){showToast('Выберите вид');return}
if(packs<=0){showToast('Укажите кол-во');return}
const band=state.settings.bands.find(b=>b.id===bandId);
if(band){band.remaining+=packs*packSize;band.totalPacks=(band.totalPacks||0)+packs}
state.purchases.push({id:'p'+Date.now(),bandId,packs,packSize,price,date,timestamp:Date.now()});
saveState();
renderPurchaseHistory();
renderStock();
showToast('✓ Добавлено '+packs*packSize+' шт');
}
function renderPurchaseHistory(){
const container=document.getElementById('purchaseHistory');
if(state.purchases.length===0){
container.innerHTML='<div style="text-align:center;padding:10px;color:var(--muted);font-size:12px">Нет покупок</div>';
return;
}
container.innerHTML=[...state.purchases].reverse().map(p=>{
const band=state.settings.bands.find(b=>b.id===p.bandId);
return '<div class="purchase-item">'+
'<div class="dot" style="background:'+(band?.color||'#94a3b8')+'"></div>'+
'<div class="info"><div class="name">'+(band?escapeHtml(band.name):'Удалено')+' · '+p.packs+' пач. × '+p.packSize+' шт</div><div class="meta">'+p.date+' · '+p.price+' ₽/пач.</div></div>'+
'<button class="btn btn-danger btn-sm" style="flex:0;padding:6px 10px" onclick="removePurchase(\''+p.id+'\')">×</button>'+
'</div>';
}).join('');
}
function removePurchase(id){
if(!confirm('Удалить запись? Остаток не изменится.'))return;
state.purchases=state.purchases.filter(p=>p.id!==id);
saveState();
renderPurchaseHistory();
}

function renderSettings(){
document.getElementById('startDate').value=state.settings.startDate||'';
document.getElementById('endDate').value=state.settings.endDate||'';
document.getElementById('sleepStart').value=state.settings.sleepStart||'23:00';
document.getElementById('sleepEnd').value=state.settings.sleepEnd||'07:00';
const bandsContainer=document.getElementById('bandsSettings');
if(state.settings.bands.length===0){
bandsContainer.innerHTML='<div style="text-align:center;padding:20px;color:var(--muted);font-size:13px">Добавьте первый вид тяг</div>';
}else{
bandsContainer.innerHTML=state.settings.bands.map(band=>{
const isWhite=band.color==='#ffffff';
return '<div class="band-item" data-id="'+band.id+'">'+
'<div class="band-item-header">'+
'<div class="band-dot" style="background:'+band.color+';'+(isWhite?'border:1px solid #cbd5e1;box-shadow:none':'')+'"></div>'+
'<input type="text" class="form-input" value="'+escapeHtml(band.name)+'" data-field="name" oninput="autoSaveBand(\''+band.id+'\',\'name\',this.value)" style="flex:1;padding:6px 10px;font-size:14px;font-weight:600">'+
'<button class="band-remove" onclick="removeBand(\''+band.id+'\')">×</button>'+
'</div>'+
'<div class="form-row">'+
'<div><label class="form-label">Размер пачки</label><select class="form-select" data-field="packSize" onchange="autoSaveBand(\''+band.id+'\',\'packSize\',this.value)"><option value="50"'+(band.packSize==50?' selected':'')+'>50 шт</option><option value="100"'+(band.packSize==100?' selected':'')+'>100 шт</option></select></div>'+
'<div><label class="form-label">Цена пачки (₽)</label><input type="number" class="form-input" value="'+band.packCost+'" data-field="packCost" oninput="autoSaveBand(\''+band.id+'\',\'packCost\',this.value)" min="0" step="10"></div>'+
'</div>'+
'<div class="form-row" style="margin-top:8px">'+
'<div><label class="form-label">Кол-во пачек</label><input type="number" class="form-input" value="'+band.totalPacks+'" data-field="totalPacks" oninput="autoSaveBand(\''+band.id+'\',\'totalPacks\',this.value)" min="0" step="1"></div>'+
'<div><label class="form-label">Остаток (шт)</label><input type="number" class="form-input" value="'+band.remaining+'" data-field="remaining" oninput="autoSaveBand(\''+band.id+'\',\'remaining\',this.value)" min="0" step="1"></div>'+
'</div>'+
'<div style="margin-top:10px"><label class="form-label">Цвет</label><div class="color-picker">'+
COLORS.map(c=>'<div class="color-option '+(c===band.color?'selected':'')+'" style="background:'+c+';'+(c==='#ffffff'?'border:1px solid #cbd5e1':'')+'" onclick="selectColor(\''+band.id+'\',\''+c+'\')"></div>').join('')+
'</div></div></div>';
}).join('');
}
const groupsContainer=document.getElementById('groupsSettings');
if(state.settings.groups.length===0){
groupsContainer.innerHTML='<div style="text-align:center;padding:20px;color:var(--muted);font-size:13px">Нет групп</div>';
}else{
groupsContainer.innerHTML=state.settings.groups.map(group=>{
const usage=getGroupBandUsage(group);
const bandsSummary=Object.keys(usage).map(bid=>getBandName(bid)+' ('+usage[bid]+')').join(', ')||'нет схем';
return '<div class="band-item">'+
'<div class="band-item-header">'+
'<div style="font-size:20px">🔗</div>'+
'<div style="flex:1;font-weight:700">'+escapeHtml(group.name)+'</div>'+
'<button class="band-remove" onclick="openGroupModal(\''+group.id+'\')">⚙</button>'+
'</div>'+
'<div style="font-size:12px;color:var(--muted)">Период: '+group.periodHours+'ч · Тяг: '+(group.schemes||[]).length+'<br>Виды: '+escapeHtml(bandsSummary)+'</div>'+
'</div>';
}).join('');
}
}

function autoSaveDates(){state.settings.startDate=document.getElementById('startDate').value;state.settings.endDate=document.getElementById('endDate').value;debouncedSave()}
function autoSaveSleep(){state.settings.sleepStart=document.getElementById('sleepStart').value;state.settings.sleepEnd=document.getElementById('sleepEnd').value;debouncedSave()}
function autoSaveBand(bandId,field,value){
const band=state.settings.bands.find(b=>b.id===bandId);
if(!band)return;
if(field==='packSize'||field==='packCost'||field==='totalPacks'||field==='remaining')band[field]=parseFloat(value)||0;
else band[field]=value;
debouncedSave();
}
function selectColor(bandId,color){const band=state.settings.bands.find(b=>b.id===bandId);if(band){band.color=color;saveState();renderSettings()}}
function addBand(){const id='b'+Date.now();state.settings.bands.push({id,name:'Новая тяга',color:COLORS[state.settings.bands.length%COLORS.length],packSize:100,packCost:400,totalPacks:1,remaining:100});saveState();renderSettings()}
function removeBand(id){if(!confirm('Удалить вид?'))return;state.settings.bands=state.settings.bands.filter(b=>b.id!==id);saveState();renderSettings()}
function addGroup(){const id='g'+Date.now();state.settings.groups.push({id,name:'Новая группа',periodHours:12,schemes:[]});saveState();renderSettings()}
function openGroupModal(groupId){currentEditGroupId=groupId;const group=state.settings.groups.find(g=>g.id===groupId);if(!group)return;document.getElementById('groupNameInput').value=group.name;document.getElementById('groupPeriodInput').value=group.periodHours;document.getElementById('groupModal').classList.add('show')}
function saveGroupModal(){if(!currentEditGroupId)return;const group=state.settings.groups.find(g=>g.id===currentEditGroupId);if(!group)return;group.name=document.getElementById('groupNameInput').value.trim()||'Без названия';group.periodHours=parseInt(document.getElementById('groupPeriodInput').value)||12;saveState();document.getElementById('groupModal').classList.remove('show');renderSettings();showToast('✓ Сохранено')}
function deleteGroup(){if(!currentEditGroupId)return;if(!confirm('Удалить группу?'))return;state.settings.groups=state.settings.groups.filter(g=>g.id!==currentEditGroupId);delete state.timers[currentEditGroupId];saveState();document.getElementById('groupModal').classList.remove('show');renderSettings()}
function exportData(){const data=JSON.stringify(state,null,2);const blob=new Blob([data],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='braces-'+formatDateISO(new Date())+'.json';a.click();URL.revokeObjectURL(url);showToast('📤 Экспортировано')}
function importData(event){const file=event.target.files[0];if(!file)return;const reader=new FileReader();reader.onload=(e)=>{try{const data=JSON.parse(e.target.result);if(data.settings&&data.history!==undefined){state=normalizeState(data);migrateData();saveState();showToast('✓ Импортировано');renderHome()}else showToast('⚠ Неверный формат')}catch(err){showToast('⚠ Ошибка')}};reader.readAsText(file);event.target.value=''}
function resetAll(){if(!confirm('Удалить ВСЕ данные (включая облако)?'))return;if(!confirm('Вы уверены?'))return;localStorage.removeItem(STORAGE_KEY);localStorage.removeItem('readAlerts');localStorage.removeItem('lastCheckedReply');if(firebaseReady&&auth.currentUser)db.collection('users').doc(auth.currentUser.uid).set({appData:null},{merge:true}).catch(()=>{});location.reload()}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function pluralize(n,one,two,five){n=Math.abs(n)%100;const n1=n%10;if(n>10&&n<20)return five;if(n1>1&&n1<5)return two;if(n1===1)return one;return five}
function showToast(msg){const t=document.getElementById('toast');t.textContent=msg;t.classList.add('show');clearTimeout(t._timer);t._timer=setTimeout(()=>t.classList.remove('show'),2200)}

function tick(){
const activeTab=document.querySelector('.tab-content.active');
if(activeTab&&activeTab.id==='tab-home')renderHome();
updateBellBadges();
state.settings.groups.forEach(group=>{
const timer=state.timers[group.id];
if(timer&&timer.nextChangeTime){
const remaining=new Date(timer.nextChangeTime).getTime()-Date.now();
if(remaining<=0&&!activeAlarmGroupId){
const dismissedAt=state.dismissedAlarms[group.id]||0;
if(Date.now()-dismissedAt>60000)triggerAlarm(group);
}
}
});
}

// ============ ЗАПУСК ============
checkAuth();
loadReadAlerts();
setTimeout(async()=>{
await loadState();
renderHome();
autoZoom();
if(firebaseReady&&auth.currentUser)startTicketPolling();
},300);
setInterval(tick,1000);
window.addEventListener('beforeunload',saveState);
window.addEventListener('resize',()=>{autoZoom()});
document.getElementById('timeModal').addEventListener('click',(e)=>{if(e.target.id==='timeModal')closeTimeModal()});
document.getElementById('groupModal').addEventListener('click',(e)=>{if(e.target.id==='groupModal')document.getElementById('groupModal').classList.remove('show')});
document.getElementById('purchaseModal').addEventListener('click',(e)=>{if(e.target.id==='purchaseModal')closePurchaseModal()});
document.getElementById('brokenModal').addEventListener('click',(e)=>{if(e.target.id==='brokenModal')closeBrokenModal()});
document.getElementById('bellModal').addEventListener('click',(e)=>{if(e.target.id==='bellModal')closeBellModal()});
document.getElementById('ticketModal').addEventListener('click',(e)=>{if(e.target.id==='ticketModal')closeTicketModal()});
document.addEventListener('touchstart',()=>{initAudioNotification()},{once:true});
document.addEventListener('click',()=>{initAudioNotification()},{once:true});
