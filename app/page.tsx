"use client";

import dynamic from "next/dynamic";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { useCallback, useEffect, useRef, useState } from "react";
import CoordHUD from "./components/CoordHUD";
import FXControls from "./components/FXControls";
import Preloader from "./components/Preloader";
import { DEFAULT_PARAMS, type FXParams } from "./components/fxParams";
import { SECTIONS } from "./components/sectionsData";
import type { TrackPoint } from "./components/ButterflyScene";

const ButterflyScene = dynamic(() => import("./components/ButterflyScene"), {
  ssr: false,
  loading: () => null,
});

export default function Home() {
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [params, setParams] = useState<FXParams>(DEFAULT_PARAMS);
  const [activeSection, setActiveSection] = useState(0);
  const [sceneReady, setSceneReady] = useState(false);
  const modeRef = useRef(0);
  const progressRef = useRef(0);
  const mainRef = useRef<HTMLElement>(null);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);
  const lenisRef = useRef<Lenis | null>(null);
  const handleTrack = useCallback((pts: TrackPoint[]) => setPoints(pts), []);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const mainEl = mainRef.current;
    if (!mainEl) return;

    const lenis = new Lenis({
      duration: 1.3,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenisRef.current = lenis;
    lenis.on("scroll", ScrollTrigger.update);

    const onTick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);

    const ctx = gsap.context(() => {
      const scrollState = { progress: 0 };

      gsap.to(scrollState, {
        progress: 1,
        ease: "none",
        onUpdate: () => {
          progressRef.current = scrollState.progress;
        },
        scrollTrigger: {
          trigger: mainEl,
          start: "top top",
          end: "bottom bottom",
          scrub: 0.5,
          invalidateOnRefresh: true,
        },
      });

      sectionRefs.current.forEach((sec, idx) => {
        if (!sec) return;
        const card = sec.querySelector(".section-card");

        ScrollTrigger.create({
          trigger: sec,
          start: "top center",
          end: "bottom center",
          onEnter: () => setActiveSection(idx),
          onEnterBack: () => setActiveSection(idx),
        });

        if (card) {
          gsap.fromTo(
            card,
            { autoAlpha: 0.15, y: 36 },
            {
              autoAlpha: 1,
              y: 0,
              ease: "power2.out",
              scrollTrigger: {
                trigger: sec,
                start: "top 80%",
                end: "center center",
                scrub: 0.4,
              },
            },
          );
        }
      });

      ScrollTrigger.refresh();
    }, mainRef);

    return () => {
      ctx.revert();
      gsap.ticker.remove(onTick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  const scrollToSection = (idx: number) => {
    const target = sectionRefs.current[idx];
    if (!target) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(target, { duration: 1.3 });
    } else {
      target.scrollIntoView({ behavior: "smooth" });
    }
  };

  const currentSec = SECTIONS[activeSection] ?? SECTIONS[0];

  return (
    <div className='relative w-full bg-[#000005]'>
      {/* Unified Preloader: waits for 3D models, fonts, textures & shader compilation */}
      <Preloader sceneReady={sceneReady} />

      {/* Fixed 3D WebGL Canvas + PostFX */}
      <div className='fixed inset-0 z-0 overflow-hidden bg-[#000005] pointer-events-none'>
        <ButterflyScene
          onTrackUpdate={handleTrack}
          params={params}
          modeRef={modeRef}
          progressRef={progressRef}
          orbitEnabled={false}
          onSceneReady={() => setSceneReady(true)}
        />
      </div>

      {/* Fixed HUD & Controls (Markers active ONLY in Section 2; FXControls dev-only) */}
      <CoordHUD points={points} showMarkers={params.markers && activeSection === 1} />
      {process.env.NODE_ENV === 'development' && <FXControls params={params} onChange={setParams} />}

      <div className='fixed top-6 left-14 z-20 pointer-events-none'>
        <p className={`text-[11px] tracking-[6px] uppercase transition-colors duration-500 ${currentSec.fontClass}`} style={{ color: currentSec.accent }}>
          Fantasy Lepidoptera
        </p>
        <p className='font-mono text-[8px] tracking-[3px] uppercase text-cyan-500/40 mt-1'>{currentSec.code}</p>
      </div>

      {/* 8-Section Progress Indicator */}
      <nav aria-label='Section navigation' className='fixed left-6 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-3 pointer-events-auto'>
        {SECTIONS.map((s, idx) => {
          const active = activeSection === idx;
          return (
            <button key={s.index} type='button' onClick={() => scrollToSection(idx)} className='group flex items-center gap-2 text-left cursor-pointer'>
              <span
                className='block h-px transition-all duration-300'
                style={{
                  width: active ? 24 : 12,
                  backgroundColor: active ? s.accent : "rgba(148, 163, 184, 0.35)",
                  boxShadow: active ? `0 0 8px ${s.accent}` : "none",
                }}
              />
              <span className={`font-mono text-[9px] tracking-[2px] transition-colors ${active ? "opacity-100" : "opacity-40 group-hover:opacity-80"}`} style={{ color: active ? s.accent : "#94a3b8" }}>
                {s.index}
              </span>
            </button>
          );
        })}
      </nav>

      <div className='fixed bottom-5 right-6 z-20 pointer-events-none font-mono text-[8px] tracking-[3px] uppercase transition-colors duration-500 opacity-55' style={{ color: currentSec.accent }}>
        {`Scroll ${String(activeSection + 1).padStart(2, "0")}/11`}
      </div>

      {/* 11 ScrollTrigger Sections with per-section distinct fonts & colors */}
      <main ref={mainRef} className='relative z-10 w-full pointer-events-none'>
        {SECTIONS.map((sec, idx) => (
          <section
            key={sec.index}
            ref={(el) => {
              sectionRefs.current[idx] = el;
            }}
            className={`scroll-section relative w-full ${idx === 1 ? "h-[260vh]" : idx === 3 ? "h-[240vh]" : "h-[200vh]"}`}
          ></section>
        ))}
      </main>
    </div>
  );
}
