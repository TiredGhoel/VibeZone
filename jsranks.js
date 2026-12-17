const STAR = 'M12 2l3 7h7l-5.5 4.5 2 7L12 16.5 5.5 20.5l2-7L2 9h7z';
export const RANK_ICONS = {
  chevron1:`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16l6-6 6 6"/></svg>`,
  chevron2:`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18l6-6 6 6"/><path d="M6 12l6-6 6 6"/></svg>`,
  chevron3:`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 20l6-5 6 5"/><path d="M6 15l6-5 6 5"/><path d="M6 10l6-5 6 5"/></svg>`,
  chevronStar:`<svg viewBox="0 0 24 24" width="18" height="18"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l7-5 7 5"/><path d="M5 7l7-5 7 5"/></g><path d="${STAR}" transform="translate(12 18) scale(0.25) translate(-12 -12)" fill="currentColor"/></svg>`,
  star1:`<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="${STAR}"/></svg>`,
  star2:`<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="${STAR}" transform="translate(7 12) scale(0.45) translate(-12 -12)"/><path d="${STAR}" transform="translate(17 12) scale(0.45) translate(-12 -12)"/></svg>`,
  star3:`<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="${STAR}" transform="translate(12 6) scale(0.4) translate(-12 -12)"/><path d="${STAR}" transform="translate(6 17) scale(0.4) translate(-12 -12)"/><path d="${STAR}" transform="translate(18 17) scale(0.4) translate(-12 -12)"/></svg>`,
  eagle:`<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="${STAR}" transform="translate(12 12) scale(0.65) translate(-12 -12)"/><path d="M1 11l5 1.5-5 1.5z"/><path d="M23 11l-5 1.5 5 1.5z"/><path d="M2 15l4 .8-4 1.2z"/><path d="M22 15l-4 .8 4 1.2z"/></svg>`,
  star4:`<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="${STAR}" transform="translate(12 4.5) scale(0.32) translate(-12 -12)"/><path d="${STAR}" transform="translate(12 19.5) scale(0.32) translate(-12 -12)"/><path d="${STAR}" transform="translate(4.5 12) scale(0.32) translate(-12 -12)"/><path d="${STAR}" transform="translate(19.5 12) scale(0.32) translate(-12 -12)"/></svg>`,
  crown:`<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M3 18h18l-1-8-4 3-4-7-4 7-4-3z"/><circle cx="4" cy="10" r="1.5"/><circle cx="12" cy="6" r="1.5"/><circle cx="20" cy="10" r="1.5"/></svg>`,
};
export const RANKS = [
  { name:'Рядовой',   min:0,   color:'#8a8a9a', icon:'chevron1' },
  { name:'Ефрейтор',  min:10,  color:'#b0b0c0', icon:'chevron2' },
  { name:'Сержант',   min:30,  color:'#00ff88', icon:'chevron3' },
  { name:'Старшина',  min:60,  color:'#00ddff', icon:'chevronStar' },
  { name:'Лейтенант', min:100, color:'#0096ff', icon:'star1' },
  { name:'Капитан',   min:160, color:'#aa55ff', icon:'star2' },
  { name:'Майор',     min:240, color:'#ff55cc', icon:'star3' },
  { name:'Полковник', min:340, color:'#ff8800', icon:'eagle' },
  { name:'Генерал',   min:500, color:'#ff0044', icon:'star4' },
  { name:'Легенда',   min:800, color:'#ffdd00', icon:'crown' },
];
export function getRank(kills){let r=RANKS[0];for(const rk of RANKS)if(kills>=rk.min)r=rk;return r;}
export function getRankProgress(kills){
  const cur=getRank(kills),idx=RANKS.indexOf(cur),next=RANKS[idx+1];
  if(!next)return{pct:100,text:'Максимальное звание'};
  const span=next.min-cur.min,done=kills-cur.min;
  return{pct:Math.min(100,(done/span)*100),text:`${done} / ${span} до «${next.name}»`};
}
export function renderRankBadge(el,kills){
  const r=getRank(kills);
  el.innerHTML=`<span class="rank-icon" style="color:${r.color};filter:drop-shadow(0 0 6px ${r.color})">${RANK_ICONS[r.icon]}</span><span style="color:${r.color};text-shadow:0 0 10px ${r.color}">${r.name}</span>`;
}