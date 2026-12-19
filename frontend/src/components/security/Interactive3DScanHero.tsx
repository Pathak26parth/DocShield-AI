import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion';
import { BookOpen, Stamp, CreditCard, Car, Pause, Play, ScanLine } from 'lucide-react';

const samples = [
  {name:'Passport', icon:BookOpen, title:'PASSPORT', colors:['#f9f4df','#e0f3ec','#e5e6fa'], band:'#19465e',
    number:'DEMO 0042', focus:'Birth date', result:'Printed 1998 · Encoded 1999', box:[237,203,207,47]},
  {name:'Visa', icon:Stamp, title:'VISA', colors:['#ffebd0','#fff4db','#f5c6bd'], band:'#993e2e',
    number:'V 007142', focus:'Validity window', result:'01 Jun 2025 – 31 Aug 2025', box:[236,257,427,49]},
  {name:'National ID', icon:CreditCard, title:'NATIONAL ID', colors:['#ddf4f8','#e3ecff','#c2cff5'], band:'#254795',
    number:'ID 0004 2301', focus:'ID number', result:'ID 0004 2301', box:[235,346,408,62]},
  {name:'Driving Licence', icon:Car, title:'DRIVING LICENCE', colors:['#eae1fc','#f6edfa','#d8cff9'], band:'#55378a',
    number:'DL 05261', focus:'Vehicle class', result:'B · Passenger car', box:[237,207,190,47]},
];

function Specimen({kind, playing}: {kind:number; playing:boolean}) {
  const sample=samples[kind];
  const [x,y,w,h]=sample.box;
  const ink=kind===0?'#af501a':sample.band;
  const visa=kind===1, id=kind===2, licence=kind===3;
  const fields = [
    [245,114, visa?'ENTRIES':licence?'CLASS':id?'REGION':'TYPE', visa?'MULT':licence?'B':id?'NORTH':'P'],
    [362,114,visa?'STAY':'COUNTRY',visa?'90 DAYS':'AUR'],
    [493,114,visa?'VISA NUMBER':licence?'LICENCE NO.':id?'CARD SERIAL':'DOCUMENT NO.',id?'SP 0004':sample.number],
    [245,165,'SURNAME','RIVERA'],[493,165,'GIVEN NAMES','MIRA'],
    [245,218,licence?'VEHICLE CATEGORY':'DATE OF BIRTH',licence?'PASSENGER CAR':'14 MAY 1998'],
    [493,218,visa?'PURPOSE':licence?'RESTRICTIONS':'NATIONALITY',visa?'VISITOR':licence?'NONE':'AURELIAN'],
    [245,270,visa?'VALID FROM':'DATE OF ISSUE',visa?'01 JUN 2025':'02 JUN 2024'],
    [493,270,visa?'VALID UNTIL':'DATE OF EXPIRY',visa?'31 AUG 2025':'01 JUN 2034'],
  ] as const;
  return <svg viewBox="0 0 720 450" role="img" aria-label={sample.name+" specimen. "+sample.focus+" - "+sample.result} style={{display:'block',width:'100%',borderRadius:'2.6%'}}>
    <defs>
      <linearGradient id="pageTint" x2="1" y2=".6"><stop stopColor={sample.colors[0]}/><stop offset=".48" stopColor={sample.colors[1]}/><stop offset="1" stopColor={sample.colors[2]}/></linearGradient>
      <linearGradient id="portraitTint" x2="0" y2="1"><stop stopColor="#d0e1e6"/><stop offset="1" stopColor="#96b4c5"/></linearGradient>
      <linearGradient id="foil" x2="1" y2="1"><stop stopColor="#f5c871"/><stop offset=".3" stopColor="#8cd9cf"/><stop offset=".55" stopColor="#afa5e5"/><stop offset="1" stopColor="#eacc7c"/></linearGradient>
      <pattern id="engraving" patternUnits="userSpaceOnUse" width="116" height="10"><path d="M0 5Q29 -5 58 5T116 5" fill="none" stroke="#448f96" strokeWidth=".7" opacity=".32"/></pattern>
      <clipPath id="photoCrop"><rect x="44" y="97" width="171" height="208" rx="4"/></clipPath>
      <clipPath id="scanWindow"><rect x={x} y={y} width={w} height={h} rx="6"/></clipPath>
    </defs>
    <rect width="720" height="450" fill="url(#pageTint)"/>
    <rect width="720" height="450" fill="url(#engraving)"/>
    <g fill="none" stroke="#6b8db2" opacity=".26" strokeWidth=".7">
      {Array.from({length:42},(_,i)=><ellipse key={i} cx="600" cy="205" rx="160" ry="64" transform={'rotate('+i*4.28+' 600 205)'}/>)}
    </g>
    <rect x="17" y="16" width="686" height="418" rx="9" stroke="#7897a4" fill="none"/>
    <g fontFamily="Arial, sans-serif" fill="#1d4254">
      <rect width="720" height="80" fill={sample.band} opacity={kind===0?0:1}/>
      <g fill={kind===0?sample.band:'#fff'}>
        <text x="40" y="46" fontSize={licence?22:28} fontWeight="700" letterSpacing="2">{sample.title}</text>
        <text x="41" y="65" fontSize="11" letterSpacing="3">SPECIMEN</text>
        <text x="320" y="44" fontSize="18" letterSpacing="2.5" fontWeight="700">REPUBLIC OF AURELIA</text>
        <text x="320" y="63" fontSize="10" letterSpacing="2">FICTIONAL DOCUMENT</text>
      </g>
      <path d="M40 81H680" stroke="#668e99"/>
      <g transform="translate(635 36)" fill="none" stroke={kind===0?sample.band:"#fff"} strokeWidth="3"><rect width="43" height="30" rx="4"/><path d="M0 15H43"/><circle cx="21.5" cy="15" r="8" fill="#e8eaf6"/></g>
      <g clipPath="url(#photoCrop)">
        <rect x="44" y="97" width="171" height="208" fill="url(#portraitTint)"/>
        <path d="M45 320Q48 268 101 257L157 257Q209 269 216 320" fill="#28445e"/>
        <path d="M104 224V258L130 285L155 258V224" fill="#b57e64"/>
        <path d="M93 262L110 251L130 276L149 251L168 262L146 312H112Z" fill="#f8f7f1"/>
        <ellipse cx="130" cy="185" rx="52" ry="65" fill="#24354a"/>
        <g fill="#dca282"><ellipse cx="85" cy="198" rx="8" ry="14"/><ellipse cx="175" cy="198" rx="8" ry="14"/>
        <path d="M85 173Q90 136 130 134Q175 135 175 173L171 211Q162 242 130 250Q98 243 89 211Z"/></g>
        <path d="M81 187Q67 136 103 123Q142 96 174 138Q189 156 176 185L166 159Q127 164 102 144L91 166Z" fill="#23334a"/>
        <g fill="none" stroke="#4e3936" strokeWidth="3" strokeLinecap="round"><path d="M98 181Q107 176 117 181M143 181Q152 176 162 181"/><path d="M118 223Q130 227 142 223M130 192L125 209L133 210" strokeWidth="2"/></g>
        <g fill="#2a3442"><circle cx="109" cy="190" r="3.6"/><circle cx="151" cy="190" r="3.6"/></g>
        <rect x="44" y="97" width="171" height="208" fill="url(#engraving)"/>
      </g>
      {fields.map(([a,b,k,v])=>
        <g key={k} transform={'translate('+a+' '+b+')'}><text fontSize="11" fontWeight="600" letterSpacing="1" fill="#456778">{k}</text><text y="23" fontFamily="monospace" fontWeight="700" fontSize="20" fill="#183042">{v}</text></g>)}
      <g transform="translate(206 288)" opacity=".86"><circle r="34" fill="url(#foil)"/>{Array.from({length:16},(_,i)=><ellipse key={i} rx="12" ry="30" fill="none" stroke="#fff" transform={'rotate('+i*11.25+')'}/>)}</g>
      {id ? <g>
        <rect x="35" y="324" width="650" height="98" rx="10" fill="#fff" opacity=".62"/>
        <rect x="64" y="342" width="84" height="61" rx="10" fill="#ebcc8a" stroke="#9a7733"/>
        <path d="M64 362H148M64 383H148M88 342V403M124 342V403" fill="none" stroke="#977630" strokeWidth="2"/>
        <rect x="88" y="354" width="36" height="38" rx="8" fill="#f3dbac" stroke="#977630"/>
        <text x="245" y="343" fontSize="12" letterSpacing="3">IDENTITY NUMBER</text>
        <text x="250" y="388" fontSize="34" fontWeight="bold" letterSpacing="6">{sample.number}</text>
      </g> : licence ? <g>
        <rect x="40" y="335" width="640" height="77" rx="9" fill="#fff" opacity=".65"/>
        <path d="M60 385V367L78 363L95 347H144L165 364L190 369V385Z" fill={sample.band}/>
        <path d="M90 362L100 352H139L153 362Z" fill="#ece4ff"/>
        <circle cx="88" cy="385" r="11"/><circle cx="164" cy="385" r="11"/>
        <text x="220" y="383" fontSize="21" fontWeight="bold">B   /   PASSENGER CAR</text>
        <path d="M509 390Q553 322 542 389Q570 347 573 381T654 372" fill="none" stroke={sample.band} strokeWidth="3"/>
      </g> : <g>
        <rect x="24" y="332" width="672" height="94" rx="5" fill="#fffef4" opacity=".83"/>
        <g fontFamily="monospace" fontSize="21" fontWeight="600" fill="#263e4a">
          <text x="43" y="368" textLength="632" lengthAdjust="spacingAndGlyphs">{((visa?'V':'P')+'<AURRIVERA<<MIRA').padEnd(44,'<')}</text>
          <text x="43" y="402" textLength="632" lengthAdjust="spacingAndGlyphs">{(visa?'V007142<<0AUR9805140F2508310':'DEMO0042<0AUR9905140F3406010').padEnd(44,'<')}</text>
        </g>
        {visa && <g transform="translate(600 323) rotate(-15)" stroke="#ae412e" fill="none" opacity=".72">
          <circle r="58" strokeWidth="4"/><circle r="51"/><rect x="-61" y="-16" width="122" height="32" rx="4" fill="#fff3d9"/>
          <text textAnchor="middle" y="7" fontSize="19" fontWeight="bold" fill="#ae412e">SAMPLE</text>
        </g>}
      </g>}
    </g>
    <rect x={x} y={y} width={w} height={h} rx="6" stroke={ink} strokeWidth="3" fill={ink} fillOpacity=".09"/>
    {playing && <motion.g initial={{y:15}} animate={{y:432}} transition={{duration:1.7,repeat:Infinity,repeatType:'reverse',ease:'easeInOut'}}>
      <rect x="10" width="700" height="17" fill="#13cebb" opacity=".2"/>
      <path d="M10 8H710" stroke="#049a92" strokeWidth="2"/>
      <path d="M10 10H710" stroke="white" strokeWidth="2"/>
    </motion.g>}
  </svg>;
}

export const Interactive3DScanHero:React.FC=()=>{
  const reduced=useReducedMotion();
  const [kind,setKind]=useState(0);
  const [playing,setPlaying]=useState(!reduced);
  const sample=samples[kind];
  const x=useMotionValue(0), y=useMotionValue(0);
  const rotateX=useSpring(x,{stiffness:120,damping:19});
  const rotateY=useSpring(y,{stiffness:120,damping:19});
  useEffect(()=>{
    if (!playing) return;
    const timer=window.setTimeout(()=>setKind(k=>(k+1)%samples.length),3400);
    return ()=>window.clearTimeout(timer);
  },[playing,kind]);
  return <div id="interactive-sandbox" className="scroll-mt-24">
    <div className="relative rounded-[28px] overflow-hidden text-white shadow-2xl border border-white/10" style={{background:'radial-gradient(ellipse at 52% 40%, #235859, #0c2638 58%, #061625)'}}>
      <div className="absolute inset-0 opacity-20" style={{backgroundImage:'radial-gradient(#9acbd6 1px,transparent 1px)',backgroundSize:'20px 20px'}}/>
      <div className="relative flex items-center justify-between px-5 sm:px-7 pt-5">
        <div className="flex items-center gap-2 text-teal-200 font-mono text-xs tracking-widest uppercase"><ScanLine size={17}/> Sample scan</div>
        <button aria-label={playing?'Pause demo':'Play demo'} onClick={()=>setPlaying(!playing)} className="rounded-full bg-white/10 border border-white/20 p-2.5 hover:bg-white/20">{playing?<Pause size={15}/>:<Play size={15}/>}</button>
      </div>
      <div className="relative flex items-center justify-center py-9 sm:py-14" style={{perspective:1100}}
        onPointerMove={e=>{
          if(reduced || e.pointerType==='touch')return;
          const r=e.currentTarget.getBoundingClientRect();
          x.set((.5-(e.clientY-r.top)/r.height)*17);
          y.set(((e.clientX-r.left)/r.width-.5)*23);
        }} onPointerLeave={()=>{x.set(0);y.set(0);}}>
        <motion.div style={{rotateX,rotateY,transformStyle:'preserve-3d',width:'79%'}}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={kind} initial={reduced?false:{opacity:0,rotateY:55,x:68,scale:.93}} animate={{opacity:1,rotateY:0,x:0,scale:1}}
              exit={reduced?{}:{opacity:0,rotateY:-48,x:-75,scale:.94}} transition={{duration:.38,ease:'easeOut'}} style={{transformStyle:'preserve-3d'}}>
              <motion.div animate={{y:playing && !reduced?[0,-6,0]:0,rotateZ:reduced?0:-3}} transition={{duration:4,repeat:playing&&!reduced?Infinity:0,ease:'easeInOut'}} style={{transformStyle:'preserve-3d'}}>
                <div className="absolute inset-0 rounded-[4%]" style={{background:sample.band,border:'1px solid #cdb67b',transform:'translateZ(-13px) rotate(-4deg) translate(-2%,2%)',boxShadow:'0 28px 35px #020c19aa'}}/>
                <div className="absolute inset-0 rounded-[3%]" style={{background:'#d3cdb6',transform:'translateZ(-5px) rotate(-1deg) translateY(1%)',boxShadow:'0 3px #9b9988,0 5px #e0dccd'}}/>
                <div style={{transform:'translateZ(1px)'}}><Specimen kind={kind} playing={playing && !reduced}/></div>
              </motion.div>
            </motion.div>
          </AnimatePresence>
        </motion.div>
      </div>
      <motion.div key={sample.name} initial={{opacity:0}} animate={{opacity:1}} className="relative mx-5 sm:mx-7 flex items-center justify-between border-t border-white/15 py-5 gap-3">
        <span className="text-slate-300 text-xs sm:text-sm">{sample.focus}</span>
        <strong className="text-sm text-right text-teal-100">{sample.result}</strong>
      </motion.div>
    </div>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4" role="group" aria-label="Choose a sample document">
      {samples.map(({name,icon:Icon},i)=><button key={name} aria-pressed={kind===i} onClick={()=>setKind(i)}
        className={'relative overflow-hidden flex sm:flex-col justify-center items-center gap-2 border rounded-xl py-3 text-xs font-semibold transition-colors '+(kind===i?'border-teal-500 bg-teal-500/10 text-[var(--text-1)]':'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-teal-500/60')}>
        <Icon size={19} strokeWidth={1.7}/>{name}
        {kind===i && <motion.span key={String(playing)} initial={{scaleX:playing?0:1}} animate={{scaleX:1}} transition={{duration:playing?3.4:0,ease:'linear'}} className="absolute bottom-0 left-0 h-0.5 w-full bg-teal-500 origin-left"/>}
      </button>)}
    </div>
  </div>;
};

export default Interactive3DScanHero;
