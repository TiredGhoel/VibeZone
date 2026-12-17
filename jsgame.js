import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || ('ontouchstart' in window && window.innerWidth < 1200);
const TARGET_SCORE = 25;
const BLUE_SPAWNS = [[4,12],[-4,12],[8,14],[-8,14],[0,15]];
const RED_SPAWNS  = [[0,-15],[5,-12],[-5,-12],[10,-10],[-10,-10]];
const PLAYER_SPAWN = [0,15];
const walls = [];
let renderer, scene, camera, weaponGroup, composer, bloomPass;
let clock = new THREE.Clock();
let gameActive = false;
let keys = {}, mouseLocked = false;
let sharedGeo = {}, sharedMat = {};
let bots = [], tracers = [], particles = null, player = null;
let teamScore = { blue:0, red:0 };
let localPlayerId = 'me';
let networkMode = 'solo';
let emitData = null, netRole = 'solo';

// player factory
function makePlayer(name, isLocal){
  return {
    id: isLocal?'me':name, name,
    pos: new THREE.Vector3(PLAYER_SPAWN[0],0,PLAYER_SPAWN[1]),
    yaw:0, pitch:0, health:100, ammo:30, maxAmmo:30,
    reloading:false, kills:0, deaths:0, radius:0.42, eyeHeight:1.7,
    fireCooldown:0, dead:false, respawnTimer:0, bobTime:0, weaponRecoil:0,
    isLocal: !!isLocal, isRemote: !isLocal, mesh: null, nameTag: null,
  };
}

// ============ INIT ============
export function initGame(opts){
  if (renderer) return;
  networkMode = opts.mode || 'solo';
  netRole = opts.role || 'solo';
  emitData = opts.emitData || null;
  renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile?1:1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.body.appendChild(renderer.domElement);
  scene = new THREE.Scene();
  scene.background = makeSkyTexture();
  scene.fog = new THREE.Fog(0x0a0a1e, 35, 90);
  camera = new THREE.PerspectiveCamera(80, window.innerWidth/window.innerHeight, 0.1, 220);
  camera.rotation.order = 'YXZ'; scene.add(camera);
  scene.add(new THREE.HemisphereLight(0x88aaff, 0x0a0a1e, 0.9));
  const dir = new THREE.DirectionalLight(0xffffff, 1.6);
  dir.position.set(25,40,20); dir.castShadow = true;
  dir.shadow.mapSize.set(1024,1024);
  dir.shadow.camera.left=-35; dir.shadow.camera.right=35; dir.shadow.camera.top=35; dir.shadow.camera.bottom=-35;
  dir.shadow.camera.near=1; dir.shadow.camera.far=120; dir.shadow.bias=-0.0005;
  scene.add(dir);
  [[0x00ff88,-14,6,-14],[0xff0055,14,6,14],[0x0096ff,14,6,-14],[0xaa55ff,-14,6,14]].forEach(([c,x,y,z])=>{
    const p = new THREE.PointLight(c, 2.5, 55, 2); p.position.set(x,y,z); scene.add(p);
  });
  buildSharedAssets(); buildMap(); buildWeapon(); buildTracers(); buildParticles();
  if(!isMobile) setupPostFX();
  window.addEventListener('resize', onResize);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('pointerlockchange', () => { mouseLocked = document.pointerLockElement === renderer.domElement; });
  document.addEventListener('mousedown', e => { if(e.button===0 && gameActive && !isMobile && mouseLocked && player && !player.dead) shoot(); });
  renderer.domElement.addEventListener('click', () => { if(!isMobile && gameActive && !mouseLocked && player) renderer.domElement.requestPointerLock(); });
  if(isMobile) setupTouch();
}

function setupPostFX(){
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.65, 0.45, 0.85);
  composer.addPass(bloomPass);
  bloomPass.setSize(window.innerWidth*0.75, window.innerHeight*0.75);
}
function onResize(){
  if(!camera) return;
  camera.aspect = window.innerWidth/window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if(composer) composer.setSize(window.innerWidth, window.innerHeight);
}

// ============ TEXTURES ============
function makeSkyTexture(){
  const c = document.createElement('canvas'); c.width=2; c.height=256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0,0,0,256);
  g.addColorStop(0,'#0a0a2e'); g.addColorStop(0.45,'#150a35'); g.addColorStop(1,'#0a0a1e');
  ctx.fillStyle=g; ctx.fillRect(0,0,2,256);
  return new THREE.CanvasTexture(c);
}
function makeGroundTexture(){
  const c = document.createElement('canvas'); c.width=c.height=512;
  const ctx = c.getContext('2d');
  ctx.fillStyle='#12122a'; ctx.fillRect(0,0,512,512);
  const img = ctx.getImageData(0,0,512,512);
  for(let i=0;i<img.data.length;i+=4){const n=(Math.random()-0.5)*12; img.data[i]+=n; img.data[i+1]+=n; img.data[i+2]+=n;}
  ctx.putImageData(img,0,0);
  ctx.strokeStyle='#00ff88'; ctx.globalAlpha=0.12; ctx.lineWidth=2;
  for(let i=0;i<=512;i+=64){
    ctx.beginPath(); ctx.moveTo(i,0); ctx.lineTo(i,512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0,i); ctx.lineTo(512,i); ctx.stroke();
  }
  ctx.globalAlpha=0.4; ctx.strokeStyle='#00ddff'; ctx.lineWidth=1;
  for(let i=0;i<=512;i+=128){
    ctx.beginPath(); ctx.moveTo(i,0); ctx.lineTo(i,512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0,i); ctx.lineTo(512,i); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping; tex.repeat.set(16,16);
  tex.anisotropy = isMobile?4:8;
  return tex;
}
function makeWallTexture(base, accent){
  const c = document.createElement('canvas'); c.width=c.height=256;
  const ctx = c.getContext('2d');
  ctx.fillStyle=base; ctx.fillRect(0,0,256,256);
  ctx.strokeStyle='rgba(0,0,0,0.4)'; ctx.lineWidth=6; ctx.strokeRect(6,6,244,244);
  ctx.strokeStyle=accent; ctx.globalAlpha=0.35; ctx.lineWidth=2; ctx.strokeRect(20,20,216,216);
  ctx.globalAlpha=1; ctx.fillStyle='rgba(255,255,255,0.15)';
  for(const [x,y] of [[28,28],[228,28],[28,228],[228,228],[128,28],[128,228],[28,128],[228,128]]){
    ctx.beginPath(); ctx.arc(x,y,5,0,Math.PI*2); ctx.fill();
  }
  ctx.fillStyle=accent; ctx.globalAlpha=0.5; ctx.fillRect(0,120,256,16);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = isMobile?4:8;
  return tex;
}

// ============ ASSETS ============
function buildSharedAssets(){
  sharedGeo.botBody = new THREE.BoxGeometry(0.68,1.2,0.48);
  sharedGeo.botHead = new THREE.SphereGeometry(0.27,14,12);
  sharedGeo.botGun  = new THREE.BoxGeometry(0.08,0.08,0.55);
  sharedGeo.barBg   = new THREE.PlaneGeometry(0.9,0.1);
  sharedGeo.barFill = new THREE.PlaneGeometry(0.9,0.1);
  sharedMat.blueBody = new THREE.MeshStandardMaterial({color:0x2288ff,emissive:0x0044cc,emissiveIntensity:0.7,roughness:0.4,metalness:0.6});
  sharedMat.redBody  = new THREE.MeshStandardMaterial({color:0xff2266,emissive:0xcc0044,emissiveIntensity:0.7,roughness:0.4,metalness:0.6});
  sharedMat.botGun   = new THREE.MeshStandardMaterial({color:0x181818,metalness:0.9,roughness:0.35});
  sharedMat.barBg    = new THREE.MeshBasicMaterial({color:0x000000,side:THREE.DoubleSide,transparent:true,opacity:0.7});
  sharedMat.barFill  = new THREE.MeshBasicMaterial({color:0x00ff88,side:THREE.DoubleSide});
}

function buildMap(){
  const groundMat = new THREE.MeshStandardMaterial({map:makeGroundTexture(),roughness:0.85,metalness:0.15});
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80,80), groundMat);
  ground.rotation.x = -Math.PI/2; ground.receiveShadow = true; scene.add(ground);
  const wallDefs = [];
  const addWall = (x,z,w,d,h,accent=false) => {
    wallDefs.push({x,z,w,d,h,accent});
    walls.push({minX:x-w/2,maxX:x+w/2,minZ:z-d/2,maxZ:z+d/2,minY:0,maxY:h});
  };
  addWall(0,-20,40,1,4.5); addWall(0,20,40,1,4.5);
  addWall(-20,0,1,40,4.5); addWall(20,0,1,40,4.5);
  addWall(-12,-12,4,4,3.2,true); addWall(12,-12,4,4,3.2,true);
  addWall(-12,12,4,4,3.2,true); addWall(12,12,4,4,3.2,true);
  addWall(-8,0,3,3,2.8); addWall(8,0,3,3,2.8);
  addWall(0,0,4,4,3.4,true);
  addWall(0,8,8,1,1.6); addWall(0,-8,8,1,1.6);
  addWall(-15,0,1,8,1.6); addWall(15,0,1,8,1.6);
  const regular = wallDefs.filter(w=>!w.accent), accent = wallDefs.filter(w=>w.accent);
  const wallMat = new THREE.MeshStandardMaterial({map:makeWallTexture('#2a2a3e','#00ff88'),roughness:0.6,metalness:0.5});
  const accentMat = new THREE.MeshStandardMaterial({map:makeWallTexture('#1e1e30','#00ff88'),roughness:0.4,metalness:0.7,emissive:0x00ff88,emissiveIntensity:0.15});
  const boxGeo = new THREE.BoxGeometry(1,1,1), dummy = new THREE.Object3D();
  const makeInstanced = (defs, mat) => {
    if(!defs.length) return;
    const inst = new THREE.InstancedMesh(boxGeo, mat, defs.length);
    inst.castShadow = true; inst.receiveShadow = true;
    defs.forEach((w,i) => {dummy.position.set(w.x,w.h/2,w.z); dummy.scale.set(w.w,w.h,w.d); dummy.updateMatrix(); inst.setMatrixAt(i,dummy.matrix);});
    inst.instanceMatrix.needsUpdate = true; scene.add(inst);
  };
  makeInstanced(regular, wallMat); makeInstanced(accent, accentMat);
}

function buildWeapon(){
  const g = new THREE.Group();
  const mB = new THREE.MeshStandardMaterial({color:0x1a1a1a,metalness:0.95,roughness:0.25});
  const mA = new THREE.MeshStandardMaterial({color:0x00ff88,emissive:0x00ff88,emissiveIntensity:1.2,metalness:0.4,roughness:0.3});
  const mD = new THREE.MeshStandardMaterial({color:0x0a0a0a,metalness:0.85,roughness:0.4});
  const add = (geo,mat,x,y,z,rot) => { const m = new THREE.Mesh(geo,mat); m.position.set(x,y,z); if(rot) m.rotation.x=rot; g.add(m); return m; };
  add(new THREE.BoxGeometry(0.1,0.14,0.6),mB,0,0,-0.35);
  add(new THREE.BoxGeometry(0.06,0.03,0.5),mD,0,0.08,-0.35);
  add(new THREE.CylinderGeometry(0.025,0.025,0.42,12),mD,0,0.02,-0.78,Math.PI/2);
  add(new THREE.CylinderGeometry(0.04,0.04,0.1,12),mB,0,0.02,-0.99,Math.PI/2);
  add(new THREE.BoxGeometry(0.025,0.06,0.18),mA,0,0.13,-0.42);
  add(new THREE.BoxGeometry(0.05,0.04,0.06),mA,0,0.12,-0.22);
  add(new THREE.BoxGeometry(0.075,0.2,0.1),mB,0,-0.14,-0.14,0.18);
  add(new THREE.BoxGeometry(0.07,0.18,0.09),mD,0,-0.16,-0.38,-0.1);
  add(new THREE.BoxGeometry(0.08,0.12,0.22),mB,0,-0.02,-0.02);
  const al = add(new THREE.BoxGeometry(0.02,0.02,0.4),mA,0.06,0.02,-0.45);
  const al2 = al.clone(); al2.position.x = -0.06; g.add(al2);
  g.position.set(0.24,-0.22,-0.12);
  camera.add(g); weaponGroup = g;
  const fl = new THREE.PointLight(0x88ddff, 0, 6, 2); fl.position.set(0.24,-0.15,-1.1); camera.add(fl);
  g.userData.flashLight = fl;
  const fs = new THREE.Mesh(new THREE.PlaneGeometry(0.25,0.25), new THREE.MeshBasicMaterial({color:0xaaffee,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false}));
  fs.position.set(0,0.02,-1.05); g.add(fs); g.userData.flashSprite = fs;
}

// ============ TRACERS + PARTICLES ============
function buildTracers(){
  for(let i=0;i<24;i++){
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6),3));
    const mat = new THREE.LineBasicMaterial({color:0xaaeeff,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false});
    const line = new THREE.Line(geo, mat); line.frustumCulled = false;
    scene.add(line);
    tracers.push({line,geo,mat,life:0,maxLife:0.12,active:false});
  }
}
function spawnTracer(from,to,color=0xaaeeff){
  for(const t of tracers){
    if(!t.active){
      const p = t.geo.attributes.position.array;
      p[0]=from.x;p[1]=from.y;p[2]=from.z;p[3]=to.x;p[4]=to.y;p[5]=to.z;
      t.geo.attributes.position.needsUpdate = true;
      t.mat.color.setHex(color); t.mat.opacity = 0.9; t.life = t.maxLife; t.active = true; t.line.visible = true;
      return;
    }
  }
}
function updateTracers(dt){
  for(const t of tracers){
    if(!t.active) continue;
    t.life -= dt;
    if(t.life<=0){t.active=false;t.line.visible=false;t.mat.opacity=0;}
    else t.mat.opacity = (t.life/t.maxLife)*0.9;
  }
}
function buildParticles(){
  const COUNT = 160;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(COUNT*3), col = new Float32Array(COUNT*3);
  for(let i=0;i<COUNT;i++) pos[i*3+1] = -1000;
  geo.setAttribute('position', new THREE.BufferAttribute(pos,3));
  geo.setAttribute('color', new THREE.BufferAttribute(col,3));
  const mat = new THREE.PointsMaterial({size:0.28,vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,sizeAttenuation:true});
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  scene.add(pts);
  const data = Array.from({length:COUNT}, () => ({active:false,life:0,vx:0,vy:0,vz:0}));
  particles = {geo,pts,data,COUNT,next:0};
}
function spawnParticles(pos, colorHex, count){
  const c = new THREE.Color(colorHex);
  const pa = particles.geo.attributes.position.array, ca = particles.geo.attributes.color.array;
  for(let n=0;n<count;n++){
    let idx = -1;
    for(let k=0;k<particles.COUNT;k++){
      const j = (particles.next+k)%particles.COUNT;
      if(!particles.data[j].active){idx = j; break;}
    }
    if(idx<0) return;
    particles.next = (idx+1)%particles.COUNT;
    const d = particles.data[idx];
    d.active = true; d.life = 0.55+Math.random()*0.3;
    const ang = Math.random()*Math.PI*2, spd = 2+Math.random()*4;
    d.vx = Math.cos(ang)*spd; d.vy = 1+Math.random()*4; d.vz = Math.sin(ang)*spd;
    pa[idx*3]=pos.x; pa[idx*3+1]=pos.y; pa[idx*3+2]=pos.z;
    ca[idx*3]=c.r; ca[idx*3+1]=c.g; ca[idx*3+2]=c.b;
  }
  particles.geo.attributes.position.needsUpdate = true;
  particles.geo.attributes.color.needsUpdate = true;
}
function updateParticles(dt){
  if(!particles) return;
  const pa = particles.geo.attributes.position.array, ca = particles.geo.attributes.color.array;
  let dirty = false;
  for(let i=0;i<particles.COUNT;i++){
    const d = particles.data[i];
    if(!d.active) continue;
    d.life -= dt;
    if(d.life<=0){d.active=false;pa[i*3+1]=-1000;dirty=true;continue;}
    d.vy -= 9*dt;
    pa[i*3]+=d.vx*dt; pa[i*3+1]+=d.vy*dt; pa[i*3+2]+=d.vz*dt;
    const f = Math.max(0, Math.min(1, d.life*1.6));
    if(f<=0.99){ca[i*3]*=0.94; ca[i*3+1]*=0.94; ca[i*3+2]*=0.94;}
    dirty = true;
  }
  if(dirty){
    particles.geo.attributes.position.needsUpdate = true;
    particles.geo.attributes.color.needsUpdate = true;
  }
}

// ============ BOTS ============
function spawnBot(team, id){
  const spawnArr = team === 'blue' ? BLUE_SPAWNS : RED_SPAWNS;
  let sp, tries = 0;
  do { sp = spawnArr[Math.floor(Math.random()*spawnArr.length)]; tries++; }
  while(tries<20 && Math.hypot(sp[0]-player.pos.x, sp[1]-player.pos.z)<6);
  const group = new THREE.Group();
  const matBody = team === 'blue' ? sharedMat.blueBody : sharedMat.redBody;
  const body = new THREE.Mesh(sharedGeo.botBody, matBody); body.position.y = 0.85; body.castShadow = true; group.add(body);
  const head = new THREE.Mesh(sharedGeo.botHead, matBody); head.position.y = 1.72; head.castShadow = true; group.add(head);
  const gun = new THREE.Mesh(sharedGeo.botGun, sharedMat.botGun); gun.position.set(0.28,1.15,0.35); gun.castShadow = true; group.add(gun);
  const barBg = new THREE.Mesh(sharedGeo.barBg, sharedMat.barBg); barBg.position.y = 2.25; group.add(barBg);
  const barFill = new THREE.Mesh(sharedGeo.barFill, sharedMat.barFill); barFill.position.set(0,2.25,0.01); group.add(barFill);
  group.position.set(sp[0], 0, sp[1]);
  scene.add(group);
  const bot = { mesh:group, team, id, health:100, maxHealth:100, barFill, dead:false, respawnTimer:0, fireCooldown:1+Math.random()*2, speed:3.2, radius:0.42, wanderDir:Math.random()*Math.PI*2 };
  bots.push(bot);
  return bot;
}
function clearBots(){ for(const b of bots) scene.remove(b.mesh); bots = []; }

// ============ RAYCAST ============
function segmentAABBT(origin, dir, w){
  let tmin = 0, tmax = Infinity;
  const axes = [[origin.x,dir.x,w.minX,w.maxX],[origin.y,dir.y,w.minY,w.maxY],[origin.z,dir.z,w.minZ,w.maxZ]];
  for(const [o,d,min,max] of axes){
    if(Math.abs(d)<1e-9){if(o<min||o>max) return null;}
    else {
      let t1 = (min-o)/d, t2 = (max-o)/d;
      if(t1>t2){const tmp=t1;t1=t2;t2=tmp;}
      tmin = Math.max(tmin,t1); tmax = Math.min(tmax,t2);
      if(tmin>tmax) return null;
    }
  }
  return tmin>=0 ? tmin : null;
}
function segmentIntersectsAABB(p1,p2,w){
  let tmin = 0, tmax = 1;
  const axes = [[p1.x,p2.x-p1.x,w.minX,w.maxX],[p1.y,p2.y-p1.y,w.minY,w.maxY],[p1.z,p2.z-p1.z,w.minZ,w.maxZ]];
  for(const [o,d,min,max] of axes){
    if(Math.abs(d)<1e-9){if(o<min||o>max) return false;}
    else {
      let t1=(min-o)/d, t2=(max-o)/d;
      if(t1>t2){const tmp=t1;t1=t2;t2=tmp;}
      tmin = Math.max(tmin,t1); tmax = Math.min(tmax,t2);
      if(tmin>tmax) return false;
    }
  }
  return true;
}
function hasLOS(from, to){ for(const w of walls) if(segmentIntersectsAABB(from,to,w)) return false; return true; }

// ============ SHOOTING ============
function shoot(){
  if(!gameActive || !player || player.dead || player.reloading || player.fireCooldown>0) return;
  if(player.ammo<=0){ reloadPlayer(); return; }
  player.ammo--; player.fireCooldown = 0.14; player.weaponRecoil = 1;
  updateHUD();
  const fl = weaponGroup.userData.flashLight; fl.intensity = 3;
  const fs = weaponGroup.userData.flashSprite; fs.material.opacity = 0.95;
  setTimeout(() => { fs.material.opacity = 0; }, 55);
  const origin = new THREE.Vector3(); camera.getWorldPosition(origin);
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  dir.x += (Math.random()-0.5)*0.012; dir.y += (Math.random()-0.5)*0.012; dir.z += (Math.random()-0.5)*0.012;
  dir.normalize();

  if(netRole === 'client'){
    // client sends shot to host
    if(emitData) emitData('shot', { origin:[origin.x,origin.y,origin.z], dir:[dir.x,dir.y,dir.z] });
    // local visual
    const end = origin.clone().addScaledVector(dir, 40);
    spawnTracer(origin.clone().addScaledVector(dir,0.5), end, 0xaaeeff);
    return;
  }
  // Host / solo: do full raycast
  let nearestDist = 120, hitBot = null, hitPoint = null;
  for(const w of walls){
    const t = segmentAABBT(origin, dir, w);
    if(t!==null && t<nearestDist){nearestDist=t;hitBot=null;hitPoint=origin.clone().addScaledVector(dir,t);}
  }
  if(dir.y<-0.001){const tg=-origin.y/dir.y;if(tg>0&&tg<nearestDist){nearestDist=tg;hitBot=null;hitPoint=origin.clone().addScaledVector(dir,tg);}}
  for(const bot of bots){
    if(bot.dead || bot.team==='blue') continue;
    const c = new THREE.Vector3(bot.mesh.position.x,1.2,bot.mesh.position.z);
    const toC = c.clone().sub(origin);
    const proj = toC.dot(dir);
    if(proj<0 || proj>nearestDist) continue;
    const closest = origin.clone().addScaledVector(dir,proj);
    if(closest.distanceTo(c)<0.9){hitBot=bot;nearestDist=proj;hitPoint=closest;}
  }
  const endPoint = hitPoint || origin.clone().addScaledVector(dir, nearestDist);
  spawnTracer(origin.clone().addScaledVector(dir,0.5), endPoint, 0xaaeeff);
  if(hitBot){
    hitBot.health -= 34;
    hitBot.barFill.scale.x = Math.max(0.001, hitBot.health/hitBot.maxHealth);
    spawnParticles(hitPoint, 0xff3355, 4);
    flashCrosshair(true);
    if(hitBot.health<=0) killBot(hitBot, 'player');
  } else flashCrosshair(false);
}

function botShoot(bot, target, targetDist){
  const origin = new THREE.Vector3(bot.mesh.position.x, 1.3, bot.mesh.position.z);
  const tPos = target.isPlayer ? new THREE.Vector3(player.pos.x, player.eyeHeight-0.3, player.pos.z) : new THREE.Vector3(target.mesh.position.x, 1.3, target.mesh.position.z);
  const dir = tPos.clone().sub(origin).normalize();
  dir.x += (Math.random()-0.5)*0.08; dir.y += (Math.random()-0.5)*0.08; dir.z += (Math.random()-0.5)*0.08;
  dir.normalize();
  let dist = 40;
  for(const w of walls){const t=segmentAABBT(origin,dir,w);if(t!==null&&t<dist)dist=t;}
  spawnTracer(origin, origin.clone().addScaledVector(dir, dist), bot.team==='blue'?0x55aaff:0xff4488);
  const hitChance = Math.max(0.15, 0.72 - targetDist/42);
  if(Math.random() > hitChance) return;
  if(target.isPlayer){
    if(player.dead) return;
    player.health -= 6 + Math.random()*8;
    flashDamage(); updateHUD();
    if(player.health<=0) killPlayer();
  } else {
    target.health -= 18;
    target.barFill.scale.x = Math.max(0.001, target.health/target.maxHealth);
    if(target.health<=0) killBot(target, bot.team);
  }
}

function killBot(bot, killerTeam){
  if(bot.dead) return;
  bot.dead = true; bot.mesh.visible = false; bot.respawnTimer = 3;
  spawnParticles(new THREE.Vector3(bot.mesh.position.x,1.2,bot.mesh.position.z), bot.team==='blue'?0x2288ff:0xff2266, 12);
  if(killerTeam === 'player' || killerTeam === 'blue'){
    teamScore.blue++;
    if(killerTeam === 'player' && player) player.kills++;
    updateHUD(); checkWin();
  } else if(killerTeam === 'red'){
    teamScore.red++;
    updateHUD(); checkWin();
  }
}
function killPlayer(){
  if(!player || player.dead) return;
  player.dead = true; player.respawnTimer = 2.2; player.health = 0;
  player.deaths++;
  teamScore.red++;
  updateHUD();
  document.getElementById('deadMsg').style.display = 'block';
  checkWin();
  if(netRole === 'client' && emitData) emitData('playerDied', {});
}
function checkWin(){
  if(!gameActive) return;
  if(teamScore.blue>=TARGET_SCORE) endGame(true);
  else if(teamScore.red>=TARGET_SCORE) endGame(false);
}
function reloadPlayer(){
  if(!player || player.reloading || player.ammo===player.maxAmmo) return;
  player.reloading = true;
  setTimeout(()=>{ if(!gameActive||!player) return; player.ammo=player.maxAmmo; player.reloading=false; updateHUD(); }, 1100);
}
function flashCrosshair(hit){
  const c = document.getElementById('crosshair');
  c.style.transform = `translate(-50%,-50%) scale(${hit?1.7:1.15})`;
  c.style.filter = hit?'brightness(1.6) drop-shadow(0 0 6px #00ff88)':'';
  setTimeout(()=>{c.style.transform='translate(-50%,-50%) scale(1)';c.style.filter='';},80);
}
function flashDamage(){ const f=document.getElementById('flash'); f.style.opacity=0.6; setTimeout(()=>f.style.opacity=0,130); }

// ============ INPUT ============
function onMouseMove(e){
  if(!mouseLocked || !gameActive || !player || player.dead) return;
  const s = 0.0022;
  player.yaw -= e.movementX*s; player.pitch -= e.movementY*s;
  player.pitch = Math.max(-Math.PI/2+0.05, Math.min(Math.PI/2-0.05, player.pitch));
}
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if(e.code==='KeyR' && gameActive && player && !player.dead) reloadPlayer();
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

let joystick = {active:false,x:0,y:0,cx:0,cy:0};
let lookTouchId = null, lookLast = {x:0,y:0}, fireHeld = false;
function setupTouch(){
  const joyEl = document.getElementById('joystick'), knob = document.getElementById('joystickKnob');
  joyEl.addEventListener('touchstart', e => { e.preventDefault(); const r = joyEl.getBoundingClientRect(); joystick.cx=r.left+r.width/2; joystick.cy=r.top+r.height/2; joystick.active=true; }, {passive:false});
  joyEl.addEventListener('touchmove', e => {
    e.preventDefault(); if(!joystick.active) return;
    const t = e.touches[0]; const dx = t.clientX-joystick.cx, dy = t.clientY-joystick.cy;
    const maxR = 52, r = Math.hypot(dx,dy), sc = r>maxR?maxR/r:1;
    const kx = dx*sc, ky = dy*sc;
    knob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
    joystick.x = kx/maxR; joystick.y = ky/maxR;
  }, {passive:false});
  const joyEnd = e => { e.preventDefault(); joystick.active=false; joystick.x=0; joystick.y=0; knob.style.transform='translate(-50%,-50%)'; };
  joyEl.addEventListener('touchend', joyEnd); joyEl.addEventListener('touchcancel', joyEnd);
  document.body.addEventListener('touchstart', e => {
    if(!gameActive || !isMobile) return;
    const t = e.target;
    if(t.closest && (t.closest('#joystick')||t.closest('#fireBtn')||t.closest('#reloadBtn')||t.closest('.overlay'))) return;
    if(lookTouchId===null){const touch=e.changedTouches[0]; lookTouchId=touch.identifier; lookLast.x=touch.clientX; lookLast.y=touch.clientY;}
  }, {passive:true});
  document.body.addEventListener('touchmove', e => {
    if(!gameActive || lookTouchId===null) return;
    for(const t of e.changedTouches) if(t.identifier===lookTouchId){
      const dx=t.clientX-lookLast.x, dy=t.clientY-lookLast.y;
      lookLast.x=t.clientX; lookLast.y=t.clientY;
      const s=0.006;
      if(player){player.yaw -= dx*s; player.pitch -= dy*s; player.pitch = Math.max(-Math.PI/2+0.05, Math.min(Math.PI/2-0.05, player.pitch));}
    }
  }, {passive:true});
  document.body.addEventListener('touchend', e => { for(const t of e.changedTouches) if(t.identifier===lookTouchId) lookTouchId=null; });
  document.getElementById('fireBtn').addEventListener('touchstart', e => { e.preventDefault(); fireHeld=true; if(gameActive&&player&&!player.dead) shoot(); }, {passive:false});
  document.getElementById('fireBtn').addEventListener('touchend', e => { e.preventDefault(); fireHeld=false; });
  document.getElementById('fireBtn').addEventListener('touchcancel', () => { fireHeld=false; });
  document.getElementById('reloadBtn').addEventListener('touchstart', e => { e.preventDefault(); if(gameActive&&player&&!player.dead) reloadPlayer(); }, {passive:false});
}

// ============ HUD ============
function updateHUD(){
  const $ = id => document.getElementById(id);
  $('blueScore').textContent = teamScore.blue;
  $('redScore').textContent = teamScore.red;
  if(player){
    $('killCount').textContent = player.kills;
    $('healthFill').style.width = Math.max(0, player.health) + '%';
    $('ammoCount').textContent = player.ammo;
    $('ammoMax').textContent = player.maxAmmo;
    $('ammo').classList.toggle('low', player.ammo <= 5);
  }
}

// ============ LOOP ============
function loop(){
  if(!gameActive) return;
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05);
  if(player) updatePlayer(dt);
  if(netRole === 'host' || netRole === 'solo') updateBots(dt);
  updateTracers(dt); updateParticles(dt);
  if(player) updateCamera();
  updateWeapon(dt);
  if(composer) composer.render(); else renderer.render(scene, camera);
  // Host sends state
  if(netRole === 'host' && emitData){
    hostTickAcc += dt;
    if(hostTickAcc >= 1/15){
      hostTickAcc = 0;
      const snap = {
        bots: bots.map(b=>({id:b.id,team:b.team,x:+b.mesh.position.x.toFixed(2),z:+b.mesh.position.z.toFixed(2),ry:+b.mesh.rotation.y.toFixed(2),hp:b.health,dead:b.dead})),
        score: {...teamScore},
        yourHealth: player? player.health : 100,
      };
      emitData('snapshot', snap);
    }
  }
  // Client sends input
  if(netRole === 'client' && emitData && player){
    clientTickAcc += dt;
    if(clientTickAcc >= 1/20){
      clientTickAcc = 0;
      emitData('input', {
        x: +player.pos.x.toFixed(2), z: +player.pos.z.toFixed(2),
        yaw: +player.yaw.toFixed(3), pitch: +player.pitch.toFixed(3),
      });
    }
  }
}
let hostTickAcc = 0, clientTickAcc = 0;

function updatePlayer(dt){
  if(!player) return;
  if(player.dead){
    player.respawnTimer -= dt;
    if(player.respawnTimer<=0) respawnPlayer();
    return;
  }
  let mx = 0, mz = 0;
  if(keys['KeyW']||keys['ArrowUp']) mz -= 1;
  if(keys['KeyS']||keys['ArrowDown']) mz += 1;
  if(keys['KeyA']||keys['ArrowLeft']) mx -= 1;
  if(keys['KeyD']||keys['ArrowRight']) mx += 1;
  if(joystick.active){mx += joystick.x; mz += joystick.y;}
  const len = Math.hypot(mx,mz);
  if(len>1){mx/=len; mz/=len;}
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  const speed = 6.2;
  const wx = (cy*mx + (-sy)*(-mz))*speed;
  const wz = (sy*mx + (-cy)*(-mz))*speed;
  player.pos.x += wx*dt; player.pos.z += wz*dt;
  for(const w of walls) collidePlayerWithWall(w, player);
  player.pos.x = Math.max(-19.4, Math.min(19.4, player.pos.x));
  player.pos.z = Math.max(-19.4, Math.min(19.4, player.pos.z));
  if(len>0.1) player.bobTime += dt*8; else player.bobTime *= 0.9;
  if(player.fireCooldown>0) player.fireCooldown -= dt;
  if(fireHeld && !player.dead) shoot();
  if(player.health<100 && player.health>0){ player.health = Math.min(100, player.health+6*dt); updateHUD(); }
}
function respawnPlayer(){
  player.dead = false; player.health = 100; player.ammo = player.maxAmmo;
  player.pos.set(PLAYER_SPAWN[0], 0, PLAYER_SPAWN[1]);
  player.yaw = 0; player.pitch = 0;
  document.getElementById('deadMsg').style.display = 'none';
  updateHUD();
}
function collidePlayerWithWall(w, p){
  const r = p.radius, pos = p.pos;
  const cx = Math.max(w.minX, Math.min(pos.x, w.maxX));
  const cz = Math.max(w.minZ, Math.min(pos.z, w.maxZ));
  const dx = pos.x-cx, dz = pos.z-cz;
  const d2 = dx*dx+dz*dz;
  if(d2 < r*r){
    if(d2<1e-6){
      const dl = pos.x-w.minX, dr = w.maxX-pos.x, db = pos.z-w.minZ, dtp = w.maxZ-pos.z;
      const m = Math.min(dl,dr,db,dtp);
      if(m===dl) pos.x = w.minX-r; else if(m===dr) pos.x = w.maxX+r;
      else if(m===db) pos.z = w.minZ-r; else pos.z = w.maxZ+r;
    } else {
      const d = Math.sqrt(d2), push = r-d;
      pos.x += (dx/d)*push; pos.z += (dz/d)*push;
    }
  }
}
function botCollides(x,z,r){
  for(const w of walls){
    const cx = Math.max(w.minX, Math.min(x, w.maxX));
    const cz = Math.max(w.minZ, Math.min(z, w.maxZ));
    if((x-cx)**2+(z-cz)**2 < r*r) return true;
  }
  return false;
}
function updateBots(dt){
  for(const bot of bots){
    if(bot.dead){ bot.respawnTimer -= dt; if(bot.respawnTimer<=0) respawnBot(bot); continue; }
    const bp = bot.mesh.position;
    let target = null, targetDist = Infinity, targetIsPlayer = false;
    if(bot.team === 'blue'){
      for(const b of bots) if(b.team==='red' && !b.dead){
        const d = Math.hypot(b.mesh.position.x-bp.x, b.mesh.position.z-bp.z);
        if(d<targetDist){targetDist=d;target=b;}
      }
    } else {
      for(const b of bots) if(b.team==='blue' && !b.dead){
        const d = Math.hypot(b.mesh.position.x-bp.x, b.mesh.position.z-bp.z);
        if(d<targetDist){targetDist=d;target=b;}
      }
      if(player && !player.dead){
        const dp = Math.hypot(player.pos.x-bp.x, player.pos.z-bp.z);
        if(dp<targetDist){targetDist=dp;target=null;targetIsPlayer=true;}
      }
    }
    if(!target && !targetIsPlayer){
      if(Math.random()<0.01) bot.wanderDir = Math.random()*Math.PI*2;
      const nx = bp.x + Math.cos(bot.wanderDir)*bot.speed*0.5*dt;
      const nz = bp.z + Math.sin(bot.wanderDir)*bot.speed*0.5*dt;
      if(!botCollides(nx,nz,bot.radius)){bp.x=nx;bp.z=nz;} else bot.wanderDir = Math.random()*Math.PI*2;
      continue;
    }
    const tPos = targetIsPlayer ? new THREE.Vector3(player.pos.x,1.2,player.pos.z) : new THREE.Vector3(target.mesh.position.x,1.2,target.mesh.position.z);
    const dx = tPos.x-bp.x, dz = tPos.z-bp.z, dist = Math.hypot(dx,dz);
    bot.mesh.rotation.y = Math.atan2(dx,dz);
    const from = new THREE.Vector3(bp.x,1.2,bp.z);
    const los = hasLOS(from, tPos);
    bot.fireCooldown -= dt;
    if(los && dist<45){
      if(dist>8){
        const nx=dx/dist, nz=dz/dist;
        const nX=bp.x+nx*bot.speed*dt, nZ=bp.z+nz*bot.speed*dt;
        if(!botCollides(nX,nZ,bot.radius)){bp.x=nX;bp.z=nZ;}
        else if(!botCollides(nX,bp.z,bot.radius))bp.x=nX;
        else if(!botCollides(bp.x,nZ,bot.radius))bp.z=nZ;
      }
      if(bot.fireCooldown<=0 && dist<30){
        bot.fireCooldown = 1.2+Math.random()*1.3;
        botShoot(bot, targetIsPlayer?{isPlayer:true}:target, dist);
      }
    } else if(dist>3){
      const nx=dx/dist, nz=dz/dist;
      const nX=bp.x+nx*bot.speed*0.7*dt, nZ=bp.z+nz*bot.speed*0.7*dt;
      if(!botCollides(nX,nZ,bot.radius)){bp.x=nX;bp.z=nZ;}
      else {
        const perp = Math.random()<0.5?1:-1;
        const px = bp.x+(-nz)*perp*bot.speed*dt, pz = bp.z+nx*perp*bot.speed*dt;
        if(!botCollides(px,pz,bot.radius)){bp.x=px;bp.z=pz;}
      }
    }
    bp.x = Math.max(-19.3, Math.min(19.3, bp.x));
    bp.z = Math.max(-19.3, Math.min(19.3, bp.z));
  }
}
function respawnBot(bot){
  const spawnArr = bot.team === 'blue' ? BLUE_SPAWNS : RED_SPAWNS;
  let sp, tries = 0;
  do { sp = spawnArr[Math.floor(Math.random()*spawnArr.length)]; tries++; }
  while(tries<20 && player && Math.hypot(sp[0]-player.pos.x, sp[1]-player.pos.z)<7);
  bot.dead = false; bot.health = bot.maxHealth; bot.barFill.scale.x = 1;
  bot.mesh.visible = true; bot.mesh.position.set(sp[0],0,sp[1]);
  bot.fireCooldown = 1+Math.random()*2;
}
function updateCamera(){
  if(!camera || !player) return;
  const bobY = Math.sin(player.bobTime)*0.05;
  camera.position.set(player.pos.x, player.eyeHeight+bobY, player.pos.z);
  camera.rotation.y = player.yaw; camera.rotation.x = player.pitch;
}
function updateWeapon(dt){
  if(!weaponGroup || !player) return;
  if(player.weaponRecoil>0) player.weaponRecoil = Math.max(0, player.weaponRecoil-dt*8);
  const rz = player.weaponRecoil*0.06;
  const bx = Math.sin(player.bobTime*0.5)*0.008, by = Math.cos(player.bobTime)*0.008;
  weaponGroup.position.set(0.24+bx, -0.22+by, -0.12+rz);
  weaponGroup.rotation.x = player.weaponRecoil*0.05;
  const fl = weaponGroup.userData.flashLight;
  if(fl.intensity>0) fl.intensity = Math.max(0, fl.intensity-dt*40);
}

// ============ API ============
export function startGame(opts){
  const {mode='solo', role='solo', playerName='You', allies=[], callbacks={}} = opts;
  netRole = role;
  gameActive = true;
  teamScore = {blue:0, red:0};
  clearBots();
  player = makePlayer(playerName, true);
  player.pos.set(PLAYER_SPAWN[0], 0, PLAYER_SPAWN[1]);
  clock.start();
  // spawn bots
  const humans = (mode==='coop') ? 1 + allies.length : 1;
  const allyBots = Math.max(0, 5 - humans);
  let botId = 0;
  for(let i=0;i<allyBots;i++) spawnBot('blue', botId++);
  for(let i=0;i<5;i++) spawnBot('red', botId++);
  // tag mode
  const tag = document.getElementById('modeTag');
  if(mode==='ranked'){tag.textContent='СОРЕВНИТЕЛЬНЫЙ'; tag.className='mode-tag ranked';}
  else if(mode==='coop'){tag.textContent='КООП С ДРУЗЬЯМИ'; tag.className='mode-tag coop';}
  else {tag.textContent='ТРЕНИРОВКА'; tag.className='mode-tag casual';}
  updateHUD();
  if(!isMobile) renderer.domElement.requestPointerLock();
  requestAnimationFrame(loop);
  return { player };
}
export function stopGame(){
  gameActive = false;
  if(document.pointerLockElement) document.exitPointerLock();
  clearBots();
}
export function receiveData(type, data){
  if(type === 'snapshot' && netRole === 'client'){
    // update bots
    for(const bs of data.bots || []){
      let b = bots.find(x => x.id === bs.id);
      if(!b){
        // create
        const group = new THREE.Group();
        const matBody = bs.team === 'blue' ? sharedMat.blueBody : sharedMat.redBody;
        const body = new THREE.Mesh(sharedGeo.botBody, matBody); body.position.y=0.85; body.castShadow=true; group.add(body);
        const head = new THREE.Mesh(sharedGeo.botHead, matBody); head.position.y=1.72; head.castShadow=true; group.add(head);
        const gun = new THREE.Mesh(sharedGeo.botGun, sharedMat.botGun); gun.position.set(0.28,1.15,0.35); gun.castShadow=true; group.add(gun);
        const barBg = new THREE.Mesh(sharedGeo.barBg, sharedMat.barBg); barBg.position.y=2.25; group.add(barBg);
        const barFill = new THREE.Mesh(sharedGeo.barFill, sharedMat.barFill); barFill.position.set(0,2.25,0.01); group.add(barFill);
        group.position.set(bs.x, 0, bs.z);
        scene.add(group);
        b = { mesh:group, team:bs.team, id:bs.id, health:bs.hp, maxHealth:100, barFill, dead:bs.dead };
        bots.push(b);
      }
      b.mesh.position.set(bs.x, 0, bs.z);
      b.mesh.rotation.y = bs.ry;
      b.health = bs.hp;
      b.barFill.scale.x = Math.max(0.001, bs.hp/100);
      b.dead = bs.dead;
      b.mesh.visible = !bs.dead;
    }
    teamScore = data.score;
    updateHUD();
    if(player && typeof data.yourHealth === 'number'){
      player.health = data.yourHealth;
    }
  }
}
export function getPlayer(){ return player; }
export function isActive(){ return gameActive; }