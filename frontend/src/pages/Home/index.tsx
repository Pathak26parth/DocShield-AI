import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion, useInView } from 'framer-motion';
import { ArrowRight, ArrowDown, Pause, Play, ScanText, Files, ClipboardList, FolderOpen } from 'lucide-react';
import {
  Button,
  Badge,
  SectionHeader,
  CountUp,
  Reveal,
  CyberTextScramble,
  CyberHUDCard,
} from '../../components/ui';
import { DocShieldLogo } from '../../components/common/DocShieldLogo';
import { Interactive3DScanHero, HeroScanner } from '../../components/security';

/* ---- Animation variants ---- */
const fadeUp = (delay = 0) => ({
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] as const } },
});

/* ---- Live status ticker with Holographic Radar & Real-time Attestation ---- */
const LiveTicker: React.FC = () => {
  return (
    <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border border-[var(--border-accent)] bg-[var(--surface)] text-xs text-[var(--text-2)] font-mono shadow-[0_0_20px_rgba(45,212,191,0.15)] animate-cyber-pulse">
      <span className="relative flex h-2 w-2">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--safe)] opacity-75" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--safe)]" />
      </span>
      <span>
        <span className="text-[var(--text-1)] font-bold">
          <CountUp value={4} />
        </span> supported document types
      </span>
    </div>
  );
};

/* ---- Hero Section with Futuristic Holographic Scanning Matrix ---- */
const Hero: React.FC = () => {
  return (
    <section className="relative min-h-screen flex items-center overflow-hidden pt-20 pb-12">
      {/* Background ambient lighting vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(circle at 50% 25%, rgba(45,212,191,0.09) 0%, transparent 65%)',
        }}
      />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 w-full">
        <div className="grid lg:grid-cols-12 gap-10 items-center">
          {/* Left Column: Copy, Cryptographic Decrypt Effect, & Action CTAs */}
          <div className="lg:col-span-6">
            <motion.div {...fadeUp(0)} className="mb-6 flex flex-wrap items-center gap-3">
              <LiveTicker />
            </motion.div>

            <motion.h1
              {...fadeUp(0.08)}
              className="text-4xl sm:text-5xl xl:text-6xl font-bold text-[var(--text-1)] tracking-tight leading-[1.08] mb-6"
            >
              Document security
              <br />
              <span className="accent-text">
                <CyberTextScramble text="built for AI threats" />
              </span>
              <br />
              <span className="text-[var(--text-2)] text-3xl sm:text-4xl xl:text-5xl font-normal">
                in real time.
              </span>
            </motion.h1>

            <motion.p {...fadeUp(0.14)} className="text-base sm:text-lg text-[var(--text-2)] leading-relaxed max-w-xl mb-8">
              DocShield AI reads identity fields, checks for inconsistencies and highlights signs of tampering for officer review.
            </motion.p>

            <motion.div {...fadeUp(0.2)} className="flex flex-wrap items-center gap-3">
              <Link to="/scanner">
                <Button size="lg" variant="primary" className="relative group overflow-hidden">
                  <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  Scan a Document
                </Button>
              </Link>

              <a href="#interactive-sandbox">
                <Button size="lg" variant="secondary" className="hover:border-[var(--accent)] hover:shadow-[0_0_20px_rgba(45,212,191,0.25)]">
                  <svg className="w-4 h-4 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                  Explore 3D Scan Demo
                </Button>
              </a>
            </motion.div>

            {/* Compliance certifications strip with Holographic Radar Mini */}
            <motion.div {...fadeUp(0.28)} className="mt-10 flex flex-wrap items-center gap-4 text-xs text-[var(--text-3)] font-mono">
              {['Passport', 'Visa', 'National ID', 'Driving Licence'].map((cert) => (
                <span key={cert} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--surface-raised)]/60 border border-[var(--border)]">
                  <svg className="w-3.5 h-3.5 text-[var(--safe)]" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                  </svg>
                  {cert}
                </span>
              ))}
            </motion.div>
          </div>

          {/* Right Column: Live 3D Document Security Scanner */}
          <motion.div {...fadeUp(0.12)} className="lg:col-span-6 relative flex justify-center items-center">
            <HeroScanner />
          </motion.div>
        </div>
      </div>
    </section>
  );
};

/* ---- Features Grid Section with Futuristic CyberHUD Cards & Laser Runners ---- */
const FEATURES = [
  {
    icon: '🛡️',
    label: 'Identity fields',
    description: 'Read names, dates and document numbers.',
    badge: 'OCR',
    badgeVariant: 'ai' as const,
    glow: 'violet' as const,
    link: '/scanner',
  },
  {
    icon: '🔒',
    label: 'Tampering analysis',
    description: 'Inspect image regions for possible edits.',
    badge: 'Forensics',
    badgeVariant: 'info' as const,
    glow: 'teal' as const,
    link: '/forensics',
  },
  {
    icon: '🧬',
    label: 'Face comparison',
    description: 'Compare a portrait with a live capture after liveness checks.',
    badge: 'Face match',
    badgeVariant: 'accent' as const,
    glow: 'teal' as const,
    link: '/scanner',
  },
  {
    icon: '🔑',
    label: 'Local watchlist',
    description: 'Investigate potential matches against local entries.',
    badge: 'Screening',
    badgeVariant: 'threat' as const,
    glow: 'red' as const,
    link: '/threats',
  },
  {
    icon: '⚖️',
    label: 'Screening reports',
    description: 'Review screening outcomes and export a summary.',
    badge: 'Reports',
    badgeVariant: 'safe' as const,
    glow: 'amber' as const,
    link: '/reports',
  },
  {
    icon: '🏛️',
    label: 'Document Vault',
    description: 'Reopen saved scans and download evidence for a document.',
    badge: 'Evidence',
    badgeVariant: 'accent' as const,
    glow: 'teal' as const,
    link: '/vault',
  },
];

const FeaturesSection: React.FC = () => (
  <section className="py-24 bg-transparent border-y border-[var(--border)] relative overflow-hidden">
    {/* Subtle grid accent */}
    <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10">
      <SectionHeader
        eyebrow="Intelligence Layer"
        title={
          <>
            Six screening tools,
            <br />
            <span className="text-[var(--text-2)] font-normal">
              one unified platform<span className="text-[var(--accent)]">.</span>
            </span>
          </>
        }
        description="Follow a document from its first scan to the evidence saved for review."
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {FEATURES.map((f) => (
          <Link key={f.label} to={f.link} className="block h-full group">
            <CyberHUDCard glowColor={f.glow} className="p-6 h-full flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between mb-4">
                  <span className="text-3xl filter drop-shadow-[0_0_8px_rgba(45,212,191,0.3)]">{f.icon}</span>
                  <Badge variant={f.badgeVariant} size="sm">
                    {f.badge}
                  </Badge>
                </div>
                <h3 className="text-sm font-bold text-[var(--text-1)] mb-2 group-hover:text-[var(--accent)] transition-colors">
                  <CyberTextScramble text={f.label} triggerOnHover />
                </h3>
                <p className="text-xs text-[var(--text-2)] leading-relaxed">{f.description}</p>
              </div>

              <div className="mt-5 pt-3 border-t border-[var(--border)] flex items-center justify-between text-[11px] font-mono text-[var(--accent)] font-semibold">
                <span>Explore tool</span>
                <span className="transform transition-transform duration-200 group-hover:translate-x-1">→</span>
              </div>
            </CyberHUDCard>
          </Link>
        ))}
      </div>
    </div>
  </section>
);

const StatsBar: React.FC = () => (
  <div className="py-10 border-y border-[var(--border)] bg-[var(--surface)]/40 backdrop-blur-md">
    <Reveal className="max-w-7xl mx-auto px-4 sm:px-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-8">
        <div className="text-center">
          <div className="text-2xl sm:text-3xl font-bold text-[var(--accent)] font-mono mb-1">OCR</div>
          <div className="text-xs text-[var(--text-3)] uppercase tracking-wider font-mono">Field extraction</div>
        </div>
        <div className="text-center">
          <div className="text-2xl sm:text-3xl font-bold text-[var(--accent)] font-mono mb-1">MRZ</div>
          <div className="text-xs text-[var(--text-3)] uppercase tracking-wider font-mono">Data checks</div>
        </div>
        <div className="text-center">
          <div className="text-2xl sm:text-3xl font-bold text-[var(--accent)] font-mono mb-1">Image</div>
          <div className="text-xs text-[var(--text-3)] uppercase tracking-wider font-mono">Tamper analysis</div>
        </div>
        <div className="text-center">
          <div className="text-2xl sm:text-3xl font-bold text-[var(--accent)] font-mono mb-1">Face</div>
          <div className="text-xs text-[var(--text-3)] uppercase tracking-wider font-mono">Live comparison</div>
        </div>
        <div className="text-center">
          <div className="text-2xl sm:text-3xl font-bold text-[var(--accent)] font-mono mb-1">PDF</div>
          <div className="text-xs text-[var(--text-3)] uppercase tracking-wider font-mono">Scan evidence</div>
        </div>
      </div>
    </Reveal>
  </div>
);

const steps = [
  {icon:ScanText, label:'Read', title:'Read the printed date', body:'Optical character recognition (OCR) reads the birth date on the page. A clear reading is only the first piece of evidence.'},
  {icon:Files, label:'Compare', title:'One year apart', body:'The machine-readable zone encodes 1999. The printed field says 1998. An OCR error or an altered field could explain the difference.'},
  {icon:ClipboardList, label:'Review', title:'Check the original', body:'Inspect both dates on the original document. If glare or blur hides a digit, request a clearer capture before making a decision.'},
];

function Walkthrough() {
  const [step, select] = useState(0);
  const reduced = useReducedMotion();
  const panel = React.useRef<HTMLElement>(null);
  const visible = useInView(panel, {amount: 0.25});
  const [playing, setPlaying] = useState(!reduced);
  React.useEffect(() => {
    if (!visible || !playing) return;
    const timer = window.setTimeout(() => select((step + 1) % steps.length), 3600);
    return () => window.clearTimeout(timer);
  }, [step, visible, playing]);
  const duration = reduced ? 0 : 0.45;
  return <section ref={panel} id="workflow" className="scroll-mt-24 border-y border-[var(--border)] bg-[var(--surface)]">
    <div className="max-w-7xl mx-auto px-5 lg:px-8 py-16 lg:py-24 grid items-center lg:grid-cols-2 gap-10 lg:gap-20">
      <div>
        <p className="font-mono text-xs tracking-widest font-bold text-teal-600">SAMPLE CASE / PASSPORT</p>
        <h2 className="text-3xl sm:text-4xl tracking-tight font-bold mt-4">Can you spot the mismatch?</h2>
        <div className="flex my-7 border-b border-[var(--border)]">
          {steps.map(({label,icon:Icon}, i)=><button key={label} aria-pressed={step===i} onClick={()=>select(i)}
            className="relative flex-1 flex items-center justify-center gap-2 py-4 text-sm font-semibold hover:text-teal-600">
            <Icon size={16}/>{label}
            {step===i && <motion.span layoutId="case-step" transition={{duration}} className="absolute bottom-0 inset-x-0 h-0.5 bg-teal-500"/>}
          </button>)}
        </div>
        <motion.div aria-live={playing ? "off" : "polite"} key={step} initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{duration}} className="min-h-36">
          <h3 className="font-bold text-xl">{steps[step].title}</h3>
          <p className="mt-2 leading-7 text-[var(--text-2)]">{steps[step].body}</p>
        </motion.div>
        <button className="inline-flex items-center gap-2 font-semibold text-sm py-3" onClick={()=>select((step+1)%steps.length)}>
          {['Reveal the encoded date','See the next action','Restart example'][step]} <ArrowRight size={17} className="text-teal-500"/>
        </button>
        <button className="ml-4 inline-flex items-center gap-2 text-sm p-2" onClick={()=>setPlaying(!playing)}>
          {playing ? <Pause size={15}/> : <Play size={15}/>} {playing ? 'Pause' : 'Play'}
        </button>
      </div>
      <div className="relative overflow-hidden rounded-3xl bg-[#091b30] text-white p-6 sm:p-10 font-mono shadow-xl">
        <div className="absolute inset-0 opacity-20" style={{backgroundImage:'radial-gradient(#6bd8cd 1px,transparent 1px)',backgroundSize:'18px 18px'}}/>
        <div className="relative">
          <div className="flex justify-between text-xs tracking-wider text-teal-300 mb-6"><span>DATE OF BIRTH</span><span>0{step+1} / 03</span></div>
          {['Printed field','Machine-readable zone'].map((label,i)=><div key={label} className="relative overflow-hidden rounded-xl border border-white/15 bg-[#102840] p-5 mb-3">
            <div className="text-xs text-slate-300">{label}</div>
            <div className="text-2xl sm:text-4xl mt-3 tracking-widest">{i===1 && !step ? <span aria-label="Hidden">••••</span> : <>19<span className={step?'bg-amber-300/15 text-amber-300 rounded px-1':''}>{i?'99':'98'}</span></>}</div>
            {i===Math.min(step,1) && step!==2 && !reduced && <motion.div key={step} initial={{top:0}} animate={{top:'100%'}} transition={{duration:0.9}} className="absolute inset-x-0 h-px bg-teal-300 shadow-[0_0_12px_3px_#2dd4bf]"/>}
          </div>)}
          <div className={'mt-6 flex items-center gap-3 text-sm '+(step?'text-amber-300':'text-teal-300')}><span className="w-2 h-2 rounded-full bg-current"/>{['Printed year extracted','Birth years differ','Manual review required'][step]}</div>
        </div>
      </div>
    </div>
  </section>;
}

export const HomePage: React.FC = () => {
  const reduced = useReducedMotion();
  return <div className="relative min-h-screen text-[var(--text-1)]">
    <Hero />
    <StatsBar />
    <FeaturesSection />
    <section className="max-w-7xl mx-auto px-5 lg:px-8 py-16 lg:py-24 grid lg:grid-cols-[.85fr_1.15fr] items-center gap-12">
      <div>
        <p className="text-xs font-bold font-mono tracking-widest text-teal-600">DOCSHIELD AI / IDENTITY SCREENING</p>
        <h1 className="mt-6 text-5xl sm:text-6xl xl:text-7xl leading-[1.06] tracking-[-.055em] font-bold">Four documents.<br/><span className="text-teal-600">One scanner.</span></h1>
        <p className="mt-6 text-lg leading-relaxed text-[var(--text-2)] max-w-lg">Screen passports, visas, national IDs and driving licences. Read identity fields, inspect signs of editing and compare the portrait with a live capture.</p>
        <div className="flex flex-wrap items-center gap-6 mt-8 text-sm font-semibold">
          <Link to="/scanner" className="flex gap-3 items-center bg-teal-400 hover:bg-teal-300 text-slate-950 rounded-xl px-6 py-4">Start a scan <ArrowRight size={18}/></Link>
          <a href="#workflow" className="flex items-center gap-2">Try a sample case <ArrowDown size={16}/></a>
        </div>
      </div>
      <Interactive3DScanHero/>
    </section>
    <Walkthrough/>
    <div className="max-w-7xl mx-auto px-5 lg:px-8 py-14">
      <section className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-r from-[#08192c] to-[#074c52] text-white p-8 sm:p-12 flex flex-wrap justify-between items-center gap-8">
        <svg aria-hidden="true" viewBox="0 0 600 300" className="absolute -z-10 h-full right-0 opacity-30">
          {Array.from({length:16},(_,i)=><motion.ellipse key={i} cx="300" cy="150" rx={80+i*18} ry={40+i*8} fill="none" stroke="#52edde" animate={{rotate:reduced?i*5:[i*5,i*5+180]}} transition={{duration:24,repeat:Infinity,ease:'linear'}}/>)}
        </svg>
        <div><h2 className="text-3xl font-bold tracking-tight">Ready for your own scan?</h2>
        <p className="mt-2 text-slate-200">Upload a document or revisit saved evidence.</p></div>
        <div className="flex flex-wrap gap-3 font-semibold text-sm">
          <Link className="bg-teal-400 text-slate-950 hover:bg-teal-300 px-5 py-3 rounded-xl" to="/scanner">Open Scanner</Link>
          <Link className="inline-flex gap-2 items-center bg-slate-950/40 border border-white/40 px-5 py-3 rounded-xl hover:bg-slate-900" to="/vault"><FolderOpen size={16}/>Open Vault</Link>
        </div>
      </section>
      <footer className="mt-12 flex flex-wrap items-center justify-between gap-5 text-sm">
        <DocShieldLogo size={36} animated={!reduced} showText/>
        <a href="#interactive-sandbox">Explore sample documents ↑</a>
      </footer>
    </div>
  </div>;
};

export default HomePage;
