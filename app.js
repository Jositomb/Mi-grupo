'use strict';
const $=id=>document.getElementById(id);
const escDate=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const day=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const shift=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const monthStart=d=>new Date(d.getFullYear(),d.getMonth(),1);
const monthEnd=d=>new Date(d.getFullYear(),d.getMonth()+1,1);
const weekStart=d=>shift(d,-((d.getDay()+6)%7));
const fmt=(d,opts)=>new Intl.DateTimeFormat('es-ES',opts).format(d);
const time=d=>fmt(d,{hour:'2-digit',minute:'2-digit',hour12:false});
const dateTime=(d,t)=>new Date(d+'T'+t+':00');
const hours=d=>String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
const now=()=>new Date();
const today=()=>day(escDate(now()));
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';
function stored(k,def){try{return JSON.parse(localStorage.getItem(k))??def}catch{return def}}
function store(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}
const defaults=window.MI_GRUPO_CONFIG||{};
const local=stored('miGrupo.settings.v1',{});
let settings={groupName:local.groupName||defaults.groupName||'Mi Grupo',clientId:local.clientId||defaults.clientId||'',calendarId:local.calendarId||defaults.calendarId||'',person:local.person||''};
const colors=[['10','#39856b','#e6f4ea','Verde'],['9','#477ac2','#e6eefb','Azul'],['3','#8969bc','#f0eafa','Violeta'],['6','#c48136','#fcf0dc','Naranja'],['11','#c95854','#fce9e7','Rojo'],['7','#188898','#def4f4','Turquesa'],['5','#b19a36','#faf4d8','Amarillo'],['8','#73818a','#e9edef','Gris']];
const cMap=Object.fromEntries(colors.map(c=>[c[0],c]));
const scope='https://www.googleapis.com/auth/calendar.events';
const demoMode=stored('miGrupo.mode.v1',settings.clientId&&settings.calendarId?'real':'demo')==='demo';
let authSeq=0;
let mode=demoMode?'demo':'real', token='',expiry=0, client=null, accessRole='', connectionMessage='', loading=false, dataKnown=false, loadSeq=0, lastSync=0;
let activeView='month',anchor=today(),selected=today(),events=[],allEvents=[],editing=null,chosenColor='10',busy=false;
let demo=stored('miGrupo.demo.v1',null);
if(!Array.isArray(demo)){demo=[makeDemo('demo1','Planificación del grupo','Ana','Reunión',1,'18:00','19:00','9'),makeDemo('demo2','Actividad conjunta','Carlos','Actividad',3,'10:00','12:00','10'),makeDemo('demo3','Revisión semanal','María','Actividad',5,'17:00','18:00','3'),makeDemo('demo4','Coordinación','Ana','Reunión',8,'19:00','20:00','6')];store('miGrupo.demo.v1',demo)}
function makeDemo(id,summary,responsible,category,offset,st,en,colorId){const d=escDate(shift(today(),offset));return{id,summary,start:{dateTime:dateTime(d,st).toISOString()},end:{dateTime:dateTime(d,en).toISOString()},colorId,extendedProperties:{shared:{miGrupoPerson:responsible,miGrupoCategory:category}},description:'Evento de ejemplo. Solo se guarda en este dispositivo.'}}
function element(tag,cls,txt){const el=document.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;return el}
function text(id,v){$(id).textContent=v}
function message(id,v){text(id,v||'');$(id).classList.toggle('hidden',!v)}
let toastTimer;
function notify(msg){text('toast',msg);$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),4200)}
function startOf(e){return e.start?.date?day(e.start.date):new Date(e.start?.dateTime)}
function endOf(e){return e.end?.date?day(e.end.date):new Date(e.end?.dateTime)}
const person=e=>e.extendedProperties?.shared?.miGrupoPerson||e.creator?.displayName||e.creator?.email||'Sin asignar';
const category=e=>e.extendedProperties?.shared?.miGrupoCategory||'Otro';
function isForDay(e,d){return startOf(e)<shift(d,1)&&endOf(e)>d}
function intersects(e,a,b){return startOf(e)<b&&endOf(e)>a}
function sortEvents(a,b){return startOf(a)-startOf(b)||String(a.summary).localeCompare(String(b.summary),'es')}
function validDate(d){return d instanceof Date&&!Number.isNaN(+d)}
function eventPeriod(e,d){if(e.start?.date)return 'Todo el día';const a=startOf(e),b=endOf(e);if(!d)return time(a)+' – '+time(b);if(escDate(a)!==escDate(d))return 'Continúa';return time(a)+' – '+(escDate(b)===escDate(d)?time(b):'…')}
function applyColor(node,e){const c=cMap[e.colorId]||colors[0];node.style.setProperty('--event-color',c[1]);node.style.setProperty('--event-bg',c[2])}
const connected=()=>mode==='real'&&!!token&&Date.now()<expiry;
const canWrite=()=>mode==='demo'||(connected()&&dataKnown&&['writer','owner'].includes(accessRole));
const editableAction=()=>{if(canWrite())return true;notify(mode==='real'&&!connected()?'Conecta Google para editar el calendario.':'No tienes permisos de edición o todavía no se ha cargado el calendario.');return false};
function updateStatus(){
 const online=connected()&&dataKnown&&!connectionMessage;
 $('statusButton').className='status'+(online?' connected':mode==='real'?' offline':'');
 text('statusText',mode==='demo'?'Demostración':online?'Conectado':loading?'Conectando…':connected()?'Revisar conexión':'Sin conexión');
 text('groupName',settings.groupName==='Mi Grupo'?'Calendario compartido':settings.groupName);
 const notice=$('notice');notice.className='notice'+(online?' online':'');
 const a=notice.querySelector('strong'), b=notice.querySelector('span');
 if(mode==='demo'){a.textContent='Modo demostración';b.textContent='Prueba la app con datos de ejemplo. No se comparten ni se sincronizan.';text('noticeAction','Configurar grupo')}
 else if(online){a.textContent=accessRole==='reader'||accessRole==='freeBusyReader'?'Calendario en solo lectura':'Calendario compartido conectado';b.textContent=(accessRole==='reader'||accessRole==='freeBusyReader'?'Solicita permiso para hacer cambios. ':'Los cambios se sincronizan con Google. ')+(lastSync?'Actualizado '+time(new Date(lastSync))+'.':'');text('noticeAction','Actualizar')}
 else{a.textContent=loading?'Cargando calendario…':'Conexión pendiente';b.textContent=connectionMessage||'Conecta tu cuenta de Google. No se guardarán eventos locales en el modo compartido.';text('noticeAction',connected()?'Reintentar':'Conectar Google')}
 $('newEvent').disabled=!canWrite();$('newOnDay').disabled=!canWrite();
 text('sideConnect',connected()?'Actualizar calendario':'Conectar Google');
}
function range(){const first=monthStart(anchor);return {a:weekStart(first),b:shift(monthEnd(first),62)}}
function listStart(){return escDate(monthStart(anchor))===escDate(monthStart(today()))?today():monthStart(anchor)}
function listEnd(){return shift(listStart(),60)}
function filterEvents(){const q=$('search').value.trim().toLocaleLowerCase('es'),p=$('personFilter').value,c=$('categoryFilter').value;events=allEvents.filter(e=>(!p||person(e)===p)&&(!c||category(e)===c)&&(!q||[e.summary,person(e),category(e),e.location,e.description].some(v=>String(v||'').toLocaleLowerCase('es').includes(q)))).sort(sortEvents)}
function updatePeople(){const select=$('personFilter'),old=select.value;select.replaceChildren(new Option('Todos',''));const names=[...new Set(allEvents.map(person))].sort((a,b)=>a.localeCompare(b,'es'));names.forEach(n=>select.add(new Option(n,n)));if(names.includes(old))select.value=old}
function renderStats(){if(!dataKnown){['monthCount','weekCount','peopleCount'].forEach(id=>text(id,'—'));return}
 const a=monthStart(anchor),b=monthEnd(anchor),t=today();const monthly=allEvents.filter(e=>intersects(e,a,b));
 text('monthCount',monthly.length);text('weekCount',allEvents.filter(e=>intersects(e,t,shift(t,7))).length);text('peopleCount',new Set(monthly.map(person).filter(p=>p!=='Sin asignar')).size)
}
function render(){text('dateHeading',fmt(now(),{weekday:'long',day:'numeric',month:'long'}));text('welcome',settings.groupName==='Mi Grupo'?'Organiza vuestro tiempo':settings.groupName);
 document.querySelectorAll('[data-view]').forEach(x=>{x.classList.toggle('active',x.dataset.view===activeView);x.setAttribute('aria-pressed',String(x.dataset.view===activeView))});
 updatePeople();filterEvents();renderStats();renderCalendar();renderDay();updateStatus();
}
function renderCalendar(){
 let title;if(activeView==='week'){const w=weekStart(selected);title=fmt(w,{day:'numeric',month:'short'})+' – '+fmt(shift(w,6),{day:'numeric',month:'short'})}
 else if(activeView==='list')title=fmt(anchor,{month:'long',year:'numeric'})+' · 60 días';else title=fmt(anchor,{month:'long',year:'numeric'});
 text('periodTitle',title);
 const host=$('calendar');host.replaceChildren();
 if(activeView==='month'){
 const weekdays=element('div','weekdays');['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].forEach(w=>weekdays.append(element('div','',w)));host.append(weekdays);
 const g=element('div','month-grid'),a=weekStart(monthStart(anchor)),b=monthEnd(anchor);const end=shift(weekStart(shift(b,-1)),7);
 for(let d=a;d<end;d=shift(d,1)){const cell=element('div','day-cell');if(d.getMonth()!==anchor.getMonth())cell.classList.add('outside');if(escDate(d)===escDate(selected))cell.classList.add('selected');if(escDate(d)===escDate(today()))cell.classList.add('is-today');
 const button=element('button','day-number',d.getDate());button.type='button';button.setAttribute('aria-label',fmt(d,{dateStyle:'full'}));button.setAttribute('aria-pressed',String(escDate(d)===escDate(selected)));cell.append(button);cell.addEventListener('click',()=>selectDay(d));
 const dayEvents=events.filter(e=>isForDay(e,d));dayEvents.slice(0,3).forEach(e=>cell.append(chip(e,d)));
 if(dayEvents.length>3)cell.append(element('span','more','+'+(dayEvents.length-3)+' más'));g.append(cell)}
 host.append(g);
 }else if(activeView==='week'){
 const grid=element('div','week-grid'),w=weekStart(selected);
 for(let i=0;i<7;i++){const d=shift(w,i),cell=element('div','week-cell');if(escDate(d)===escDate(selected))cell.classList.add('selected');if(escDate(d)===escDate(today()))cell.classList.add('is-today');
 const btn=element('button','week-label');btn.type='button';btn.append(element('span','',fmt(d,{weekday:'short'})),element('strong','',d.getDate()));btn.setAttribute('aria-label',fmt(d,{dateStyle:'full'}));btn.addEventListener('click',()=>selectDay(d));cell.append(btn);events.filter(e=>isForDay(e,d)).forEach(e=>cell.append(chip(e,d)));grid.append(cell)}host.append(grid)
 }else{
 const agenda=element('div','agenda-view');const list=events.filter(e=>intersects(e,listStart(),listEnd()));let current='';
 for(const e of list){let d=startOf(e);if(d<listStart())d=listStart();const key=escDate(d);if(key!==current){agenda.append(element('h4','agenda-date',fmt(d,{weekday:'long',day:'numeric',month:'long'})));current=key}agenda.append(eventRow(e,d))}
 if(!list.length)agenda.append(element('div','empty',emptyMessage('No hay eventos previstos en los próximos 60 días.')));host.append(agenda)
 }
}
function emptyMessage(fallback){return mode==='real'&&!dataKnown?'Conecta Google para ver los eventos del grupo.':fallback}
function chip(e,d){const btn=element('button','event-chip');btn.type='button';applyColor(btn,e);btn.title=(e.summary||'Sin título')+' · '+person(e);if(!e.start?.date&&escDate(startOf(e))===escDate(d)){btn.append(element('em','',time(startOf(e))+' '))}btn.append(document.createTextNode(e.summary||'Sin título'));btn.addEventListener('click',ev=>{ev.stopPropagation();openEvent(e)});return btn}
function eventRow(e,d){const btn=element('button','event-row');btn.type='button';applyColor(btn,e);btn.append(element('span','event-time',eventPeriod(e,d)));
 const detail=element('div','event-main');detail.append(element('strong','',e.summary||'Sin título'),element('small','',[person(e),category(e),e.location].filter(Boolean).join(' · ')));btn.append(detail,element('span','row-arrow','›'));btn.addEventListener('click',()=>openEvent(e));return btn}
function renderDay(){text('selectedTitle',fmt(selected,{weekday:'long',day:'numeric',month:'long'}));const host=$('dayEvents');host.replaceChildren();const list=events.filter(e=>isForDay(e,selected));if(!list.length)host.append(element('div','empty',emptyMessage('No hay eventos para este día.')));else list.forEach(e=>host.append(eventRow(e,selected)))}
function selectDay(d){const changed=d.getMonth()!==anchor.getMonth()||d.getFullYear()!==anchor.getFullYear();selected=d;anchor=d;render();if(changed)loadEvents()}
function navigate(n){if(activeView==='week'){selected=shift(selected,n*7);anchor=selected}else{anchor=new Date(anchor.getFullYear(),anchor.getMonth()+n,1);selected=anchor}render();loadEvents()}
function setView(view){activeView=view;render();loadEvents()}
function recurrenceKind(rule){if(!rule)return '';if(rule.includes('FREQ=WEEKLY')&&rule.includes('INTERVAL=2'))return 'BIWEEKLY';return (rule.match(/FREQ=(DAILY|WEEKLY|MONTHLY)/)||[])[1]||''}
function recurringRule(kind){return kind==='BIWEEKLY'?'RRULE:FREQ=WEEKLY;INTERVAL=2':'RRULE:FREQ='+kind}
function expandDemo(a,b){const list=[];for(const e of demo){if(!e.recurrence?.length){if(intersects(e,a,b))list.push(e);continue}const kind=recurrenceKind(e.recurrence[0]),start=startOf(e),end=endOf(e);if(!kind||!validDate(start)||!validDate(end))continue;const duration=end-start,days=(kind==='DAILY'?1:kind==='WEEKLY'?7:14);
 for(let i=0;i<10000;i++){let d;if(kind==='MONTHLY'){d=new Date(start);d.setDate(1);d.setMonth(start.getMonth()+i);d.setDate(start.getDate());if(d.getDate()!==start.getDate())continue}else{d=new Date(start);d.setDate(d.getDate()+days*i)}if(d>=b)break;const key=escDate(d);if(e.exclusions?.includes(key))continue;let endD;if(e.start.date){const delta=Math.round((day(e.end.date)-day(e.start.date))/86400000);endD=shift(d,delta)}else endD=new Date(+d+duration);if(endD<=a)continue;const instance={...e,id:e.id+'__'+key,recurringEventId:e.id,recurrence:undefined,originalStartTime:e.start.date?{date:key}:{dateTime:d.toISOString()},start:e.start.date?{date:key}:{dateTime:d.toISOString(),timeZone:zone},end:e.start.date?{date:escDate(endD)}:{dateTime:endD.toISOString(),timeZone:zone}};list.push(instance)}
 }return list}
function resetReal(){authSeq++;loadSeq++;token='';expiry=0;client=null;accessRole='';connectionMessage='';dataKnown=false;allEvents=[];events=[];lastSync=0;loading=false}
async function request(path,opts={}){
 if(!connected()){const err=new Error('Tu sesión de Google ha caducado. Vuelve a conectar.');err.code=401;throw err}
 const r=await fetch('https://www.googleapis.com/calendar/v3'+path,{...opts,headers:{Authorization:'Bearer '+token,...(opts.body?{'Content-Type':'application/json'}:{}),...opts.headers}});
 if(r.status===204)return null;let j;try{j=await r.json()}catch{j={}}
 if(!r.ok){const err=new Error(r.status===401?'Tu sesión de Google ha caducado. Vuelve a conectar.':r.status===403?'Google no permite esta operación. Comprueba los permisos del grupo y que la API está activada.':r.status===404?'No se encuentra el calendario o evento. Revisa el ID y acepta la invitación.':r.status===412?'Otra persona ha modificado este evento. Actualiza el calendario antes de editar de nuevo.':(j.error?.message||'Error de conexión ('+r.status+').'));err.code=r.status;throw err}return j
}
function base(){return '/calendars/'+encodeURIComponent(settings.calendarId)+'/events'}
async function fetchWindow(a,b){let items=[],pageToken='',role='';do{const p=new URLSearchParams({timeMin:a.toISOString(),timeMax:b.toISOString(),singleEvents:'true',orderBy:'startTime',showDeleted:'false',maxResults:'2500'});if(pageToken)p.set('pageToken',pageToken);const j=await request(base()+'?'+p);items.push(...(j.items||[]));role=j.accessRole||role;pageToken=j.nextPageToken||''}while(pageToken);return{items,role}}
function errorText(err){return err?.message==='Failed to fetch'?'No hay conexión con Google. Comprueba Internet e inténtalo otra vez.':err?.message||'No se ha podido completar la operación.'}
async function loadEvents(quiet=false){
 const seq=++loadSeq,{a,b}=range(),t=today(),tEnd=shift(t,7),includeNow=t<a||tEnd>b;
 if(mode==='demo'){allEvents=expandDemo(a,b);if(includeNow)allEvents.push(...expandDemo(t,tEnd));allEvents=[...new Map(allEvents.map(e=>[e.id,e])).values()];dataKnown=true;connectionMessage='';render();return}
 if(!connected()){dataKnown=false;allEvents=[];accessRole='';loading=false;render();return}
 loading=true;if(!quiet)updateStatus();
 try{const main=await fetchWindow(a,b);const other=includeNow?await fetchWindow(t,tEnd):{items:[]};if(seq!==loadSeq||mode!=='real')return;
 allEvents=[...new Map([...main.items,...other.items].filter(e=>e.status!=='cancelled'&&e.start&&e.end).map(e=>[e.id,e])).values()];accessRole=main.role;dataKnown=true;connectionMessage='';lastSync=Date.now();
 }catch(err){if(seq!==loadSeq)return;connectionMessage=errorText(err);if(err.code===401){token='';expiry=0;dataKnown=false;accessRole='';allEvents=[]}else{dataKnown=false;accessRole='';allEvents=[]}if(!quiet)notify(connectionMessage)}
 finally{if(seq===loadSeq){loading=false;render()}}
}
function configurationErrors(){if(!/^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/.test(settings.clientId))return 'Introduce el ID de cliente OAuth de tipo aplicación web.';if(!/^[^\s@]+@group\.calendar\.google\.com$/i.test(settings.calendarId))return 'Usa el ID de un calendario secundario compartido (@group.calendar.google.com), no tu calendario personal.';return ''}
function loadGis(){if(document.getElementById('googleScript'))return;const s=document.createElement('script');s.id='googleScript';s.src='https://accounts.google.com/gsi/client';s.async=true;s.onerror=()=>{s.remove();if(mode==='real'){connectionMessage='No se ha podido cargar el acceso de Google. Revisa la conexión.';updateStatus()}};document.head.append(s)}
function signIn(){const invalid=configurationErrors();if(invalid){openSettings();message('settingsError',invalid);return}mode='real';store('miGrupo.mode.v1','real');
 if(!window.google?.accounts?.oauth2){loadGis();connectionMessage='El acceso de Google se está cargando. Pulsa Conectar Google de nuevo.';allEvents=[];dataKnown=false;render();notify(connectionMessage);return}
 resetReal();mode='real';loading=true;render();const session=authSeq;
 try{client=google.accounts.oauth2.initTokenClient({client_id:settings.clientId,scope,callback:r=>{
  if(session!==authSeq||mode!=='real')return;loading=false;
  if(r.error){connectionMessage='Google no ha autorizado el acceso: '+(r.error_description||r.error);render();return}
  if(!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){connectionMessage='No se concedió el permiso de Calendario. Inténtalo de nuevo.';render();return}
  token=r.access_token;expiry=Date.now()+Number(r.expires_in||3600)*1000-15000;connectionMessage='';loadEvents();
 },error_callback:r=>{if(session!==authSeq||mode!=='real')return;loading=false;connectionMessage='No se completó el inicio de sesión. Permite ventanas emergentes o vuelve a intentarlo. ('+(r.type||'error')+')';render()}});
 client.requestAccessToken({prompt:'select_account'})
 }catch(err){loading=false;connectionMessage=errorText(err);render()}}
function connectionAction(){if(mode==='real'&&connected())loadEvents();else signIn()}
function openSettings(){text('settingsConnection',connected()?'Sesión de Google activa':'Sin conexión a Google');$('disconnect').classList.toggle('hidden',!connected());$('configName').value=settings.groupName;$('configClient').value=settings.clientId;$('configCalendar').value=settings.calendarId;$('configPerson').value=settings.person;message('settingsError','');if(!$('settingsDialog').open)$('settingsDialog').showModal();loadGis()}
$('settingsForm').addEventListener('submit',e=>{e.preventDefault();const previous=settings;settings={groupName:$('configName').value.trim()||'Mi Grupo',clientId:$('configClient').value.trim(),calendarId:$('configCalendar').value.trim(),person:$('configPerson').value.trim()};const invalid=configurationErrors();if(invalid){settings=previous;message('settingsError',invalid);return}store('miGrupo.settings.v1',settings);resetReal();mode='real';store('miGrupo.mode.v1','real');$('settingsDialog').close();render();signIn()});
$('disconnect').addEventListener('click',()=>{resetReal();mode='real';$('settingsDialog').close();render();notify('Sesión cerrada en este dispositivo.')});
$('tryDemo').addEventListener('click',()=>{resetReal();mode='demo';store('miGrupo.mode.v1','demo');$('settingsDialog').close();loadEvents();notify('Demostración local activa.')});
function selectColor(id){chosenColor=cMap[id]?id:'10';document.querySelectorAll('.color-button').forEach(b=>{b.classList.toggle('active',b.dataset.color===chosenColor);b.setAttribute('aria-pressed',String(b.dataset.color===chosenColor))})}
colors.forEach(c=>{const b=element('button','color-button');b.type='button';b.dataset.color=c[0];b.style.setProperty('--event-color',c[1]);b.setAttribute('aria-label',c[3]);b.title=c[3];b.addEventListener('click',()=>selectColor(c[0]));$('colors').append(b)});
function toggleAllDay(){const all=$('allDay').checked;document.querySelectorAll('.time-field').forEach(e=>e.classList.toggle('hidden',all));$('startTime').required=!all;$('endTime').required=!all}
function openEvent(e=null){if(!e&&!editableAction())return;editing=e;const readOnly=!canWrite();message('eventMessage','');
 text('eventTitle',e?(readOnly?'Detalles del evento':'Editar evento'):'Nuevo evento');
 const all=!!e?.start?.date;$('allDay').checked=all;
 const start=e?startOf(e):new Date(selected.getFullYear(),selected.getMonth(),selected.getDate(),9),end=e?endOf(e):new Date(selected.getFullYear(),selected.getMonth(),selected.getDate(),10);
 $('eventName').value=e?.summary||'';$('eventPerson').value=e? (person(e)==='Sin asignar'?'':person(e)):settings.person;$('eventCategory').value=e?category(e):'Actividad';if(!$('eventCategory').value)$('eventCategory').value='Otro';
 $('startDate').value=escDate(start);$('endDate').value=escDate(all?shift(end,-1):end);$('startTime').value=hours(start);$('endTime').value=hours(end);$('eventLocation').value=e?.location||'';$('eventNotes').value=e?.description||'';$('repeat').value='';$('repeatField').classList.toggle('hidden',!!e);selectColor(e?.colorId||'10');
 $('eventDetails').textContent=e?.recurringEventId?'Evento recurrente: los cambios o la eliminación afectan solo a esta fecha.':e?(mode==='demo'?'Los cambios permanecen en esta demostración local.':'Cambios visibles para todos los miembros con acceso al calendario.'):mode==='demo'?'Los cambios se guardarán únicamente en esta demostración local.':'Se guardará directamente en el calendario compartido.';
 const href=e?.htmlLink;const link=$('openGoogle');link.classList.add('hidden');link.removeAttribute('href');if(href){try{const u=new URL(href);if(u.protocol==='https:'&&u.hostname==='calendar.google.com'){link.href=u.href;link.classList.remove('hidden')}}catch{}}
 $('deleteEvent').classList.toggle('hidden',!e||readOnly);$('saveEvent').classList.toggle('hidden',readOnly);$('eventForm').querySelectorAll('input,textarea,select,.color-button').forEach(x=>x.disabled=readOnly);toggleAllDay();$('eventDialog').showModal()
}
$('allDay').addEventListener('change',toggleAllDay);
$('startDate').addEventListener('change',()=>{if($('endDate').value<$('startDate').value)$('endDate').value=$('startDate').value});
function buildPayload(){const name=$('eventName').value.trim(),a=$('startDate').value,b=$('endDate').value,all=$('allDay').checked;if(!name||!a||!b)throw Error('Indica el título y las fechas.');
 let start,end;if(all){if(b<a)throw Error('La fecha final no puede ser anterior a la inicial.');start={date:a};end={date:escDate(shift(day(b),1))}}else{const s=dateTime(a,$('startTime').value),en=dateTime(b,$('endTime').value);if(!validDate(s)||!validDate(en)||en<=s)throw Error('La fecha y hora final deben ser posteriores a las de inicio.');start={dateTime:s.toISOString(),timeZone:zone};end={dateTime:en.toISOString(),timeZone:zone}}
 const body={summary:name,start,end,description:$('eventNotes').value.trim(),location:$('eventLocation').value.trim(),colorId:chosenColor,extendedProperties:{shared:{...(editing?.extendedProperties?.shared||{}),miGrupoPerson:$('eventPerson').value.trim(),miGrupoCategory:$('eventCategory').value}}};if(!editing&&$('repeat').value)body.recurrence=[recurringRule($('repeat').value)];return body
}
function setBusy(on){busy=on;$('saveEvent').disabled=on;$('deleteEvent').disabled=on;text('saveEvent',on?'Guardando…':'Guardar')}
function excludeInstance(e){const series=demo.find(x=>x.id===e.recurringEventId);if(series){series.exclusions=[...new Set([...(series.exclusions||[]),escDate(startOf({start:e.originalStartTime}))])]}}
function newID(){return globalThis.crypto?.randomUUID?.()||'demo-'+Date.now()+'-'+Math.random().toString(36).slice(2)}
$('eventForm').addEventListener('submit',async ev=>{ev.preventDefault();if(busy||!editableAction())return;message('eventMessage','');let payload;try{payload=buildPayload()}catch(e){message('eventMessage',e.message);return}setBusy(true);
 try{if(mode==='demo'){const backup=JSON.parse(JSON.stringify(demo));if(editing?.recurringEventId){excludeInstance(editing);demo.push({...payload,id:newID()})}else if(editing){demo=demo.map(x=>x.id===editing.id?{...x,...payload}:x)}else demo.push({...payload,id:newID()});if(!store('miGrupo.demo.v1',demo)){demo=backup;throw Error('No se pudo guardar en el almacenamiento local.')}
 }else{const path=editing?base()+'/'+encodeURIComponent(editing.id):base();await request(path,{method:editing?'PATCH':'POST',headers:editing?.etag?{'If-Match':editing.etag}:{},body:JSON.stringify(payload)})}
 selected=day($('startDate').value);anchor=selected;$('eventDialog').close();notify(mode==='demo'?'Evento guardado en la demostración.':'Evento guardado en el calendario compartido.');await loadEvents()
 }catch(err){message('eventMessage',errorText(err));if(err.code===401){token='';expiry=0;loadEvents()}}finally{setBusy(false)}
});
$('deleteEvent').addEventListener('click',async()=>{if(!editing||busy||!editableAction())return;if(!confirm('¿Eliminar «'+(editing.summary||'este evento')+'»'+(mode==='real'?' del calendario del grupo':' de la demostración')+'?'))return;setBusy(true);try{if(mode==='demo'){const backup=JSON.parse(JSON.stringify(demo));if(editing.recurringEventId)excludeInstance(editing);else demo=demo.filter(x=>x.id!==editing.id);if(!store('miGrupo.demo.v1',demo)){demo=backup;throw Error('No se pudo guardar en este dispositivo.')}}else await request(base()+'/'+encodeURIComponent(editing.id),{method:'DELETE',headers:editing.etag?{'If-Match':editing.etag}:{}});$('eventDialog').close();notify('Evento eliminado.');await loadEvents()}catch(err){message('eventMessage',errorText(err));if(err.code===401){token='';expiry=0;loadEvents()}}finally{setBusy(false)}});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>{if(!busy)$(b.dataset.close).close()}));
$('eventDialog').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>setView(b.dataset.view)));
['settingsButton','mobileSettings','footerSettings'].forEach(id=>$(id).addEventListener('click',openSettings));
['statusButton','sideConnect','noticeAction'].forEach(id=>$(id).addEventListener('click',connectionAction));
$('prev').addEventListener('click',()=>navigate(-1));$('next').addEventListener('click',()=>navigate(1));$('today').addEventListener('click',()=>{anchor=today();selected=anchor;render();loadEvents()});
$('refresh').addEventListener('click',()=>mode==='demo'?loadEvents():connectionAction());
$('newEvent').addEventListener('click',()=>openEvent());$('newOnDay').addEventListener('click',()=>openEvent());
['search','personFilter','categoryFilter'].forEach(id=>$(id).addEventListener(id==='search'?'input':'change',()=>{filterEvents();renderCalendar();renderDay()}));
$('clearFilters').addEventListener('click',()=>{$('search').value='';$('personFilter').value='';$('categoryFilter').value='';filterEvents();renderCalendar();renderDay()});
$('mobileFilters').addEventListener('click',()=>{const body=$('mobileFilterBody');body.replaceChildren();for(const id of ['search','personFilter','categoryFilter']){const field=$(id).cloneNode(true);field.removeAttribute('id');field.value=$(id).value;const label=element('label','',id==='search'?'Buscar evento':id==='personFilter'?'Responsable':'Tipo de evento');label.append(field);body.append(label);field.addEventListener(id==='search'?'input':'change',()=>{$(id).value=field.value;filterEvents();renderCalendar();renderDay()})}const clear=element('button','button secondary','Limpiar filtros');clear.addEventListener('click',()=>{$('clearFilters').click();const controls=body.querySelectorAll('input,select');controls.forEach(x=>x.value='')});body.append(clear);$('filtersDialog').showModal()});
setInterval(()=>{if(mode==='real'){if(connected()&&!document.hidden&&!busy&&!$('eventDialog').open)loadEvents(true);else if(token&&!connected()){token='';expiry=0;dataKnown=false;accessRole='';allEvents=[];connectionMessage='La sesión de Google ha caducado. Vuelve a conectar.';render()}}},45000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&mode==='real'&&connected()&&!busy&&!$('eventDialog').open)loadEvents(true)});
window.addEventListener('online',()=>{if(connected())loadEvents(true)});
if(mode==='real')loadGis();loadEvents();
if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
