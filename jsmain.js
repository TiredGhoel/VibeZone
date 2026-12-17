import { initGame, startGame, stopGame, receiveData, getPlayer } from './game.js';
import { RANKS, RANK_ICONS, getRank, getRankProgress, renderRankBadge } from './ranks.js';

const $ = id => document.getElementById(id);
const users = JSON.parse(localStorage.getItem('vs_users') || '{}');
let currentUser = null;
let peer = null, connections = [];
let isHost = false;
let roomCode = '';
let roomPlayers = [];
let currentMode = 'ranked';
let currentRole = 'solo';

const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || ('ontouchstart' in window && window.innerWidth < 1200);
const screens = ['loginScreen','menuScreen','roomScreen','statsScreen','ranksScreen','gameOverScreen'];
function showScreen(s){
  screens.forEach(x => $(x).classList.add('hidden'));
  if(s) $(s).classList.remove('hidden');
}
function hashPass(p){ let h=5381; for(let i=0;i<p.length;i++) h=((h<<5)+h+p.charCodeAt(i))|0; return 'h'+h.toString(36); }
function defaultStats(){ return {totalKills:0, totalDeaths:0, matches:0, wins:0, losses:0}; }
function loadStats(name, isGuest){
  if(isGuest) return defaultStats();
  const u = users[name];
  return { totalKills:u.totalKills||0, totalDeaths:u.totalDeaths||0, matches:u.matches||0, wins:u.wins||0, losses:u.losses||0 };
}
function saveStats(){
  if(!currentUser || currentUser.isGuest) return;
  const u = users[currentUser.name];
  if(!u) return;
  u.totalKills = currentUser.totalKills;
  u.totalDeaths = currentUser.totalDeaths;
  u.matches = currentUser.matches;
  u.wins = currentUser.wins;
  u.losses = currentUser.losses;
  localStorage.setItem('vs_users', JSON.stringify(users));
}

// ============ AUTH ============
$('loginBtn').onclick = () => {
  $('authError').textContent = '';
  const u = $('username').value.trim(), p = $('password').value;
  if(!u){
    currentUser = {name:'Гость'+Math.floor(100+Math.random()*900), isGuest:true, ...defaultStats()};
    enterMenu(); return;
  }
  if(!users[u]){ $('authError').textContent = 'Пользователь не найден'; return; }
  if(users[u].pass !== hashPass(p)){ $('authError').textContent = 'Неверный пароль'; return; }
  currentUser = {name:u, isGuest:false, ...loadStats(u, false)};
  enterMenu();
};
$('registerBtn').onclick = () => {
  $('authError').textContent = '';
  const u = $('username').value.trim(), p = $('password').value;
  if(u.length<3){ $('authError').textContent = 'Ник ≥ 3 символов'; return; }
  if(p.length<4){ $('authError').textContent = 'Пароль ≥ 4 символов'; return; }
  if(users[u]){ $('authError').textContent = 'Ник занят'; return; }
  users[u] = {pass:hashPass(p), ...defaultStats()};
  localStorage.setItem('vs_users', JSON.stringify(users));
  currentUser = {name:u, isGuest:false, ...defaultStats()};
  enterMenu();
};
$('logoutBtn').onclick = () => { currentUser = null; showScreen('loginScreen'); };

// ============ MENU ============
function enterMenu(){
  $('playerName').textContent = currentUser.name + (currentUser.isGuest?' (гость)':'');
  renderRankBadge($('menuRank'), currentUser.totalKills);
  const prog = getRankProgress(currentUser.totalKills);
  $('rankBar').style.width = prog.pct + '%';
  $('rankProgressText').textContent = prog.text;
  $('menuMatches').textContent = currentUser.matches;
  $('menuKD').textContent = (currentUser.totalKills / Math.max(1, currentUser.totalDeaths)).toFixed(1);
  $('menuWins').textContent = currentUser.wins;
  $('menuLosses').textContent = currentUser.losses;
  showScreen('menuScreen');
}

$('playRankedBtn').onclick = () => launchSolo('ranked');
$('playCasualBtn').onclick = () => launchSolo('casual');
$('playCoopBtn').onclick = () => openRoomScreen();

function launchSolo(mode){
  currentMode = mode; currentRole = 'solo';
  showScreen(null); $('hud').classList.remove('hidden');
  if(isMobile) $('touchControls').classList.add('active');
  initGame({mode, role:'solo'});
  renderRankBadge($('hudRank'), currentUser.totalKills);
  startGame({mode, role:'solo', playerName:currentUser.name});
}
$('menuBtn').onclick = () => { stopGame(); cleanupNet(); $('hud').classList.add('hidden'); $('touchControls').classList.remove('active'); enterMenu(); };

// ============ ROOM ============
function openRoomScreen(){
  roomPlayers = [{name: currentUser.name, isHost:true}];
  $('roomCodeDisplay').classList.add('hidden');
  $('roomStatus').textContent = '';
  $('joinPanel').classList.add('hidden');
  $('createPanel').classList.remove('hidden');
  $('tabCreate').className = 'btn-neon';
  $('tabJoin').className = 'btn-ghost';
  $('startRoomBtn').classList.add('hidden');
  $('roomPlayers').innerHTML = '';
  showScreen('roomScreen');
}
$('tabCreate').onclick = () => {
  $('createPanel').classList.remove('hidden');
  $('joinPanel').classList.add('hidden');
  $('tabCreate').className = 'btn-neon';
  $('tabJoin').className = 'btn-ghost';
};
$('tabJoin').onclick = () => {
  $('createPanel').classList.add('hidden');
  $('joinPanel').classList.remove('hidden');
  $('tabCreate').className = 'btn-ghost';
  $('tabJoin').className = 'btn-neon';
};
$('leaveRoomBtn').onclick = () => { cleanupNet(); showScreen('menuScreen'); };

function genCode(){
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for(let i=0;i<4;i++) s += chars[Math.floor(Math.random()*chars.length)];
  return s;
}

// Create room (host)
$('tabCreate').addEventListener('click', () => {}, false);
window.createRoom = () => {
  // called from button below
};

// We'll create a dedicated button dynamically - simpler: override create tab click
document.addEventListener('DOMContentLoaded', () => {}, {once:true});

// Actually wire up tabCreate to create a room when clicked (in addition to switching tab)
$('tabCreate').addEventListener('click', () => {
  if(peer) return;
  startHost();
});
$('tabJoin').addEventListener('click', () => {
  // just switch tab, wait for join button
});

function startHost(){
  isHost = true;
  roomCode = genCode();
  $('roomCodeDisplay').textContent = roomCode;
  $('roomCodeDisplay').classList.remove('hidden');
  $('roomStatus').textContent = 'Ожидаем игроков…';
  renderRoomPlayers();
  peer = new Peer('vibes-'+roomCode, {debug: 0});
  peer.on('open', () => {
    $('roomStatus').textContent = 'Комната создана. Поделись кодом с друзьями!';
    $('startRoomBtn').classList.remove('hidden');
  });
  peer.on('error', err => {
    if(err.type === 'unavailable-id'){
      // retry with new code
      peer.destroy(); peer = null;
      setTimeout(() => startHost(), 100);
    } else {
      $('roomStatus').textContent = 'Ошибка: ' + err.type;
    }
  });
  peer.on('connection', conn => {
    conn.on('data', data => handleHostData(conn, data));
    conn.on('open', () => {
      // wait for hello
    });
    conn.on('close', () => {
      connections = connections.filter(c => c !== conn);
      roomPlayers = roomPlayers.filter(p => p.peerId !== conn.peer);
      renderRoomPlayers();
    });
  });
}

function handleHostData(conn, data){
  if(data.type === 'hello'){
    conn.metadata = { name: data.name };
    roomPlayers.push({name: data.name, peerId: conn.peer, isHost:false});
    connections.push(conn);
    renderRoomPlayers();
    conn.send({type:'welcome', code: roomCode});
  }
}

function renderRoomPlayers(){
  $('roomPlayers').innerHTML = roomPlayers.map(p => `
    <div class="player-item ${p.isHost?'host':''}">
      <span>${p.name}</span>
      ${p.isHost?'<span class="tag">ХОСТ</span>':''}
    </div>
  `).join('');
}

$('startRoomBtn').onclick = () => {
  if(!isHost) return;
  // broadcast start
  const allies = roomPlayers.filter(p => !p.isHost).map(p => p.name);
  for(const c of connections){
    c.send({type:'start', allies: allies.filter(n => n !== (c.metadata?.name || ''))});
  }
  // start host game
  launchHostGame(allies);
};

function launchHostGame(allies){
  currentMode = 'coop'; currentRole = 'host';
  showScreen(null); $('hud').classList.remove('hidden');
  if(isMobile) $('touchControls').classList.add('active');
  initGame({mode:'coop', role:'host', emitData: hostEmit, emitData: hostEmit});
  renderRankBadge($('hudRank'), currentUser.totalKills);
  startGame({mode:'coop', role:'host', playerName:currentUser.name, allies});
}

function hostEmit(type, data){
  for(const c of connections){
    try { c.send({type, data}); } catch(e){}
  }
}

// Join room
$('joinRoomBtn').onclick = () => {
  const code = ($('joinCodeInput').value || '').trim().toUpperCase();
  if(code.length !== 4){ $('joinStatus').textContent = 'Введи 4-символьный код'; return; }
  $('joinStatus').textContent = 'Подключаемся…';
  peer = new Peer({debug: 0});
  peer.on('open', () => {
    const conn = peer.connect('vibes-'+code);
    conn.on('open', () => {
      $('joinStatus').textContent = 'Подключено! Ждём старта…';
      conn.send({type:'hello', name: currentUser.name});
      connections = [conn];
      isHost = false;
      conn.on('data', handleClientData);
      conn.on('close', () => { $('joinStatus').textContent = 'Хост отключился'; });
    });
    conn.on('error', err => { $('joinStatus').textContent = 'Ошибка: '+err.type; });
  });
  peer.on('error', err => { $('joinStatus').textContent = 'Ошибка: '+err.type; });
};

function handleClientData(data){
  if(data.type === 'welcome'){
    // ok
  }
  if(data.type === 'start'){
    launchClientGame(data.allies || []);
  }
  if(data.type === 'snapshot'){
    receiveData('snapshot', data.data);
  }
}

function launchClientGame(allies){
  currentMode = 'coop'; currentRole = 'client';
  showScreen(null); $('hud').classList.remove('hidden');
  if(isMobile) $('touchControls').classList.add('active');
  initGame({mode:'coop', role:'client', emitData: clientEmit});
  renderRankBadge($('hudRank'), currentUser.totalKills);
  startGame({mode:'coop', role:'client', playerName:currentUser.name, allies});
}

function clientEmit(type, data){
  if(connections[0]) try { connections[0].send({type, data}); } catch(e){}
}

function cleanupNet(){
  if(peer){ try{ peer.destroy(); }catch(e){} peer = null; }
  connections = [];
  isHost = false;
  roomCode = '';
}

// ============ STATS ============
$('statsBtn').onclick = () => { renderStatsScreen(); showScreen('statsScreen'); };
$('statsBackBtn').onclick = () => showScreen('menuScreen');
function renderStatsScreen(){
  renderRankBadge($('statsHeader'), currentUser.totalKills);
  $('stMatches').textContent = currentUser.matches;
  $('stKills').textContent = currentUser.totalKills;
  $('stWins').textContent = currentUser.wins;
  $('stLosses').textContent = currentUser.losses;
  $('stKD').textContent = (currentUser.totalKills / Math.max(1, currentUser.totalDeaths)).toFixed(2);
  $('stWinrate').textContent = currentUser.matches ? Math.round((currentUser.wins/currentUser.matches)*100)+'%' : '—';
  const all = Object.entries(users).map(([name,u]) => ({
    name, kills:u.totalKills||0,
    rank:getRank(u.totalKills||0)
  })).sort((a,b) => b.kills - a.kills).slice(0, 20);
  const lb = $('leaderboard');
  if(!all.length){ lb.innerHTML = '<div style="color:#667;font-size:13px;text-align:center;padding:10px;">Нет игроков</div>'; return; }
  lb.innerHTML = all.map((e,i) => {
    const cls = i===0?'gold':i===1?'silver':i===2?'bronze':'';
    const isMe = e.name === currentUser.name;
    return `<div class="lb-row ${isMe?'me':''}">
      <span class="lb-pos ${cls}">${i+1}</span>
      <span class="rank-icon" style="color:${e.rank.color};filter:drop-shadow(0 0 4px ${e.rank.color})">${RANK_ICONS[e.rank.icon]}</span>
      <span class="lb-name">${e.name}${isMe?' <span style="color:#00ff88;font-size:10px;">← ВЫ</span>':''}</span>
      <span class="lb-kills">${e.kills}</span>
    </div>`;
  }).join('');
}

// ============ RANKS ============
$('ranksBtn').onclick = () => { renderRanksScreen(); showScreen('ranksScreen'); };
$('ranksBackBtn').onclick = () => showScreen('menuScreen');
function renderRanksScreen(){
  renderRankBadge($('ranksHeader'), currentUser.totalKills);
  const curIdx = RANKS.indexOf(getRank(currentUser.totalKills));
  $('allRanksList').innerHTML = RANKS.map((r,i) => `
    <div class="rank-row ${i===curIdx?'current':''}" style="${i===curIdx?'border-color:'+r.color:''}">
      <span class="rank-icon" style="color:${r.color};filter:drop-shadow(0 0 4px ${r.color})">${RANK_ICONS[r.icon]}</span>
      <span class="rk-name" style="color:${r.color};font-weight:${i===curIdx?'bold':'normal'};">${r.name}</span>
      ${i===curIdx?'<span class="rk-here">ВЫ ЗДЕСЬ</span>':`<span class="rk-need">${r.min}+</span>`}
    </div>
  `).join('');
}

// ============ GAME OVER (handled by game) ============
// game.js endGame must be wired — we hook here
window.addEventListener('message', () => {});

// expose for game.js (game.js needs to call endGame with results)
// We'll monkey-patch: after each frame, check if gameActive false
let gameActiveWatcher = setInterval(() => {
  // game.js manages its own loop; we need to detect end.
  // Solution: use a global
  if(window.__gameEnded){
    const {win, kills, deaths, mode} = window.__gameEnded;
    window.__gameEnded = null;
    handleGameOver(win, kills, deaths, mode);
  }
}, 200);

function handleGameOver(win, kills, deaths, mode){
  if(mode === 'ranked'){
    currentUser.matches++;
    currentUser.totalKills += kills;
    currentUser.totalDeaths += deaths;
    if(win) currentUser.wins++; else currentUser.losses++;
    saveStats();
  }
  const rank = getRank(currentUser.totalKills);
  const prog = getRankProgress(currentUser.totalKills);
  const title = $('gameOverTitle');
  title.textContent = win ? '🏆 ПОБЕДА' : '💀 ПОРАЖЕНИЕ';
  title.style.color = win ? '#00ff88' : '#ff3366';
  title.style.textShadow = `0 0 20px ${win?'#00ff88':'#ff3366'}`;
  $('gameOverStats').innerHTML = `
    <div style="margin:12px 0;font-size:15px;line-height:1.8;">
      <div>Убийств: <span style="color:#00ff88;font-weight:bold">${kills}</span> · Смертей: <span style="color:#ff3366;font-weight:bold">${deaths}</span></div>
      ${mode==='ranked'?`<div style="color:#00aaff;font-size:13px;">+${kills} к рейтингу</div>`:'<div style="color:#667;font-size:12px;">Тренировка — ранг не изменён</div>'}
      <div style="margin-top:10px;"><span class="rank-badge" style="border:1px solid ${rank.color}"><span class="rank-icon" style="color:${rank.color};filter:drop-shadow(0 0 5px ${rank.color})">${RANK_ICONS[rank.icon]}</span><span style="color:${rank.color}">${rank.name}</span></span></div>
      <div class="rank-progress"><div style="width:${prog.pct}%"></div></div>
      <div style="font-size:12px;color:#667;margin-top:6px;">${prog.text}</div>
    </div>
  `;
  showScreen('gameOverScreen');
  $('playAgainBtn').onclick = () => {
    if(currentRole === 'host'){
      const allies = roomPlayers.filter(p => !p.isHost).map(p=>p.name);
      for(const c of connections) c.send({type:'start', allies});
      launchHostGame(allies);
    } else if(currentRole === 'client'){
      $('gameOverScreen').classList.add('hidden');
      // wait for host
    } else {
      launchSolo(currentMode);
    }
  };
  $('hud').classList.add('hidden');
  $('touchControls').classList.remove('active');
}

// ============ INIT ============
showScreen('loginScreen');