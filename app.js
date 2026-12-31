'use strict';
const app=document.getElementById('app');
const COUNT={3:[10,0],4:[15,0],5:[21,1],6:[30,1],7:[40,2],8:[50,2]};
let ws,view='login',me='',msg='',seeks=new Map(),sel=0,heard=0,g=null,ping,confirmKey='';
const send=s=>{if(ws&&ws.readyState===1)ws.send(s+'\n');};
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');

function connect(name,pass){
  msg='Connecting…';draw();
  if(ws){ws.onclose=null;ws.close();}
  ws=new WebSocket('wss://playtak.com/ws','binary');
  ws.binaryType='arraybuffer';
  ws.onopen=()=>{
    send('Client KaiTak-1.0');send('Protocol 4');
    if(name&&pass)return send('Login '+name+' '+pass);
    let t;try{t=localStorage.getItem('guest');}catch(e){}
    if(!t){t=Array.from(crypto.getRandomValues(new Uint8Array(20)),n=>'abcdefghijklmnopqrstuvwxyz'[n%26]).join('');
      try{localStorage.setItem('guest',t);}catch(e){}}
    send('Login Guest '+t);
  };
  ws.onmessage=e=>{const s=typeof e.data==='string'?e.data:new TextDecoder().decode(e.data);
    s.split('\n').forEach(l=>l.trim()&&line(l.replace(/\r$/,'')));draw();};
  ws.onclose=()=>{view='login';msg='Disconnected. Log in again to resume.';g=null;draw();};
  clearInterval(ping);ping=setInterval(()=>send('PING'),30000);
}

function line(l){
  const p=l.split(' '),w=l.match(/^Welcome (.+)!$/);
  if(w){me=w[1];view='lobby';msg='';seeks.clear();heard=0;}
  else if(l.startsWith('Seek new')){heard++;
    const s={id:p[2],name:p[3],size:+p[4],time:+p[5],inc:+p[6],color:p[8],komi:p[9]/2,to:p[16]==='0'?'':p[16],bot:p[17]==='1',open:+(p[18]||0)};
    if(!s.open&&(!s.to||s.to===me))seeks.set(s.id,s);}
  else if(l.startsWith('Seek remove'))seeks.delete(p[2]);
  else if(l.startsWith('Game Start')){
    const n=+p[7];
    g={id:p[2],n,white:p[3],black:p[5],mine:p[6]==='white'?'w':'b',pieces:+p[12],caps:+p[13],
       moves:[],cur:0,kind:0,hand:null,clock:[+p[8]*1000,+p[8]*1000],stamp:Date.now(),over:''};
    replay();view='game';msg='';}
  else if(g&&p[0]==='Game#'+g.id){
    const c=p[1];
    if(c==='P'||c==='M'){g.moves.push(p.slice(1).join(' '));replay();}
    else if(c==='Timems'){g.clock=[+p[2],+p[3]];g.stamp=Date.now();}
    else if(c==='Undo'){g.moves.pop();replay();msg='Move undone';}
    else if(c==='OfferDraw')msg='Draw offered. 7 accepts';
    else if(c==='RequestUndo')msg='Undo requested. 0 accepts';
    else if(c==='Over'){g.over=p[2];msg='Game over '+p[2]+'. 0 = lobby';}
    else if(c==='Abandoned.'){g.over='left';msg='Opponent left. 0 = lobby';}
  }
  else if(l==='NOK')msg='Server refused that';
  else if(l.startsWith('Error')||l.startsWith('Message')||/Authentication/.test(l))msg=l;
}

/* rules */
function sqName(i){return 'ABCDEFGH'[i%g.n]+(Math.floor(i/g.n)+1);}
function sqIndex(s){return s.charCodeAt(0)-65+(s[1]-1)*g.n;}
function replay(){
  g.board=Array.from({length:g.n*g.n},()=>[]);
  g.left={w:[g.pieces,g.caps],b:[g.pieces,g.caps]};
  g.moves.forEach((m,ply)=>{
    const p=m.split(' '),turn=ply%2?'b':'w';
    if(p[0]==='P'){
      const c=ply<2?(turn==='w'?'b':'w'):turn,t=p[2]==='W'?'S':p[2]==='C'?'C':'F';
      g.board[sqIndex(p[1])].push({c,t});g.left[c][t==='C'?1:0]--;
    }else{
      const a=sqIndex(p[1]),b=sqIndex(p[2]),drops=p.slice(3).map(Number);
      const step=(b-a)/drops.length;
      const hand=g.board[a].splice(-drops.reduce((x,y)=>x+y,0));
      drops.forEach((d,k)=>{const s=g.board[a+step*(k+1)],top=s[s.length-1];
        if(top&&top.t==='S')top.t='F';s.push(...hand.splice(0,d));});
    }
  });
  g.hand=null;g.kind=0;
}
const turnColor=()=>g.moves.length%2?'b':'w';
const myTurn=()=>!g.over&&turnColor()===g.mine;
function commit(m){g.moves.push(m);send('Game#'+g.id+' '+m);replay();msg='';}

function ok(){
  if(!myTurn()){msg=g.over?'Game over. 0 = lobby':'Not your turn';return;}
  const h=g.hand,s=g.board[g.cur],top=s[s.length-1];
  if(h){
    if(g.cur!==h.pos||!h.dir)return void(msg='Move with 2 4 6 8 first');
    h.drops[h.drops.length-1]++;h.left--;
    if(!h.left)commit('M '+sqName(h.from)+' '+sqName(h.pos)+' '+h.drops.join(' '));
  }else if(!top){
    const opening=g.moves.length<2,k=opening?0:g.kind;
    const colour=opening?(g.mine==='w'?'b':'w'):g.mine;
    if(g.left[colour][k===2?1:0]<1)return void(msg='None of those left');
    commit('P '+sqName(g.cur)+['',' W',' C'][k]);
  }else if(g.moves.length>=2&&top.c===g.mine){
    const max=Math.min(s.length,g.n);
    g.hand={from:g.cur,pos:g.cur,left:max,max,dir:null,drops:[]};
    msg='Move with 2 4 6 8';
  }else msg="That stack isn't yours";
}
function arrow(dx,dy){
  const x=g.cur%g.n+dx,y=Math.floor(g.cur/g.n)+dy;
  if(x<0||y<0||x>=g.n||y>=g.n)return;
  const next=y*g.n+x,h=g.hand;
  if(!h){g.cur=next;return;}
  if(h.dir&&(dx!==h.dir[0]||dy!==h.dir[1]))return void(msg='Stacks move in a straight line');
  if(h.dir&&!h.drops[h.drops.length-1])return void(msg='Press 5 to drop one here first');
  const s=g.board[next],top=s[s.length-1];
  const cap=g.board[h.from][g.board[h.from].length-1].t==='C';
  if(top&&(top.t==='C'||(top.t==='S'&&!(cap&&h.left===1))))return void(msg='Blocked');
  h.dir=[dx,dy];h.pos=g.cur=next;h.drops.push(0);msg='';
}

/* screens */
const clock=ms=>{ms=Math.max(0,ms);return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');};
function draw(){
  if(view==='login'){
    if(!document.getElementById('u')){
      app.innerHTML='<p><b>Tak on PlayTak</b></p><p>Leave blank to play as a guest.</p><input id="u" placeholder="Username"><input id="pw" type="password" placeholder="Password"><button id="go">Log in</button><p id="m"></p>';
      document.getElementById('go').onclick=()=>fullscreen()||connect(document.getElementById('u').value.trim(),document.getElementById('pw').value);
    }
    document.getElementById('m').textContent=msg;return;
  }
  if(view==='lobby'){
    const list=games();sel=Math.min(sel,Math.max(0,list.length-1));
    app.innerHTML='<p><b>'+esc(me)+'</b> · OK joins<br>5 or 6: offer a game (15+10, komi 2)<br>0: cancel my offer</p><ul>'+
      (list.map((s,i)=>'<li data-i="'+i+'" class="'+(i===sel?'on':'')+'">'+(s.bot?'[bot] ':'')+esc(s.name)+' '+s.size+'x'+s.size+' '+s.time/60+'+'+s.inc+' k'+s.komi+(s.color==='W'?' (you black)':s.color==='B'?' (you white)':'')+'</li>').join('')||'<li>No open games. Press 5 to offer one.</li>')+'</ul><p>'+esc(msg)+'</p><p>Version 8. Offers received: '+heard+'</p>';
    const on=app.querySelector('.on');if(on)on.scrollIntoView({block:'nearest'});return;
  }
  const t=turnColor(),gone=g.over||g.moves.length<2?0:Date.now()-g.stamp;
  const row=c=>{const i=c==='w'?0:1;return '<p>'+(t===c?'▶ ':'')+esc(c==='w'?g.white:g.black)+' '+clock(g.clock[i]-(t===c?gone:0))+' · '+g.left[c][0]+'+'+g.left[c][1]+'</p>';};
  const size=Math.max(140,Math.min(232,innerHeight-118)),cell=Math.floor((size-2*(g.n-1))/g.n);
  let h=row(g.mine==='w'?'b':'w')+'<div id="board" style="width:'+(cell*g.n+2*(g.n-1))+'px;grid-template-columns:repeat('+g.n+','+cell+'px);grid-auto-rows:'+cell+'px">';
  // Preview: the board as it looks with the pieces dropped so far.
  const view_=g.board.map(q=>q.slice()),hd=g.hand;let held=[];
  if(hd){
    held=view_[hd.from].splice(-(hd.left+hd.drops.reduce((x,y)=>x+y,0)));
    const step=hd.dir?hd.dir[1]*g.n+hd.dir[0]:0;
    hd.drops.forEach((d,k)=>{if(!d)return;const q=view_[hd.from+step*(k+1)],top=q[q.length-1];
      if(top&&top.t==='S')q[q.length-1]={c:top.c,t:'F'};
      q.push(...held.splice(0,d));});
  }
  for(let y=g.n-1;y>=0;y--)for(let x=0;x<g.n;x++){
    const i=y*g.n+x,q=view_[i],top=q[q.length-1];
    h+='<div class="sq'+(i===g.cur?' cur':'')+(hd&&hd.from===i?' from':'')+'" data-s="'+i+'">'+(top?'<div class="pc '+top.c+' '+top.t+'"></div>':'')+
      (q.length>1?'<small>'+q.length+'</small>':'')+'</div>';
  }
  const chips=(label,list,next)=>'<p class="row">'+label+' '+(list.map((q,i)=>'<i class="chip '+q.c+(next&&!i?' next':'')+'">'+(q.t==='F'?'':q.t==='S'?'W':'C')+'</i>').join('')||'empty')+'</p>';
  const first=g.moves.length<2;
  const hint=msg||(myTurn()?(first?'Place an opponent flat':'*: '+['flat','wall','capstone'][g.kind]):'Waiting');
  app.innerHTML=h+'</div>'+row(g.mine)+chips('Square:',view_[g.cur])+
    (hd?chips('Hand:',held,true)+'<p>'+esc(msg||'5 drops the outlined piece')+'</p><p>0 cancel'+(hd.dir?'':' · * carry fewer')+'</p>'
       :'<p>'+esc(hint)+'</p><p>7 draw · 0 undo · 9 resign</p>');
}

app.onclick=e=>{
  const li=e.target.closest('li[data-i]'),q=e.target.closest('[data-s]');
  if(li){sel=+li.dataset.i;join();}
  if(q&&g){const i=+q.dataset.s,dx=i%g.n-g.cur%g.n,dy=Math.floor(i/g.n)-Math.floor(g.cur/g.n);
    if(g.hand&&i!==g.cur){if(Math.abs(dx)+Math.abs(dy)===1)arrow(dx,dy);}else{g.cur=i;ok();}}
  draw();
};
function games(){return [...seeks.values()].sort((a,b)=>b.bot-a.bot||a.name.localeCompare(b.name)||a.size-b.size);}
function join(){const s=games()[sel];if(s)send('Accept '+s.id);}

document.addEventListener('keydown',e=>{
  let k=e.key;
  if(view==='login')return;
  const dir={ArrowUp:[0,1],2:[0,1],ArrowDown:[0,-1],8:[0,-1],ArrowLeft:[-1,0],4:[-1,0],ArrowRight:[1,0],6:[1,0]}[k];
  if(view==='lobby'){
    if(k==='ArrowUp')sel=Math.max(0,sel-1);
    else if(k==='ArrowDown')sel++;
    else if(k==='Enter')join();
    else if(k==='5'||k==='6'){send('Seek '+k+' 900 10 0 A 4 '+COUNT[k].join(' ')+' 0 0 0 0 0 ');msg='Offering '+k+'x'+k+'. Waiting…';}
    else if(k==='0'){send('Seek 0 0 0');msg='Offer cancelled';}
    else return;
  }else{
    const cmd=c=>send('Game#'+g.id+' '+c);
    if(dir)arrow(...dir);
    else if(k==='Enter'||k==='5')ok();
    else if((k==='*'&&!g.hand)||k==='SoftLeft'){const caps=g.left[g.mine][1];g.kind=(g.kind+1)%(caps?3:2);}
    else if(k==='*'&&g.hand&&!g.hand.dir){g.hand.left=g.hand.left>1?g.hand.left-1:g.hand.max;}
    else if(k==='0'){
      if(g.over){view='lobby';g=null;msg='';}
      else if(g.hand){replay();msg='';}
      else{cmd('RequestUndo');msg='Undo sent';}}
    else if(k==='7'){cmd('OfferDraw');msg='Draw sent';}
    else if(k==='9'&&!g.over){if(confirmKey==='9'){cmd('Resign');}else msg='Press 9 again to resign';}
    else return;
  }
  confirmKey=k;e.preventDefault();draw();
});
setInterval(()=>{if(view==='game')draw();},1000);
draw();

function fullscreen(){try{const p=document.documentElement.requestFullscreen();if(p)p.catch(()=>{});}catch(e){}}
// Keep the browser's own number-key shortcuts from firing outside the login boxes.
['keydown','keypress','keyup'].forEach(type=>window.addEventListener(type,e=>{
  if(view!=='login'&&/^[0-9*#]$/.test(e.key))e.preventDefault();
},true));
