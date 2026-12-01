'use client';

import { useProgress } from '@react-three/drei';
import gsap from 'gsap';
import { useEffect, useRef, useState } from 'react';

export default function Preloader({
  sceneReady,
  onComplete,
}: {
  sceneReady: boolean;
  onComplete?: () => void;
}) {
  const { progress, active, total } = useProgress();
  const [fontsReady, setFontsReady] = useState(false);
  const [hidden, setHidden] = useState(false);

  const curtainRef = useRef<HTMLDivElement>(null);
  const line1Ref = useRef<HTMLSpanElement>(null);
  const line2Ref = useRef<HTMLSpanElement>(null);
  const subRef = useRef<HTMLParagraphElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const ruleRef = useRef<HTMLDivElement>(null);
  const exitStartedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) setFontsReady(true);
      });
    } else {
      setFontsReady(true);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Clean masked editorial entrance
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        [line1Ref.current, line2Ref.current],
        { yPercent: 110 },
        {
          yPercent: 0,
          duration: 0.9,
          stagger: 0.08,
          ease: 'expo.out',
        },
      );
      gsap.fromTo(
        subRef.current,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.7, delay: 0.25, ease: 'power3.out' },
      );
      gsap.fromTo(
        countRef.current,
        { yPercent: 40, opacity: 0 },
        { yPercent: 0, opacity: 1, duration: 0.8, delay: 0.1, ease: 'expo.out' },
      );
    }, curtainRef);

    return () => ctx.revert();
  }, []);

  const assetsDone = !active && (progress >= 100 || total === 0);
  const allReady = assetsDone && fontsReady && sceneReady;

  const targetPct = Math.min(
    100,
    Math.round(
      (assetsDone ? 70 : progress * 0.7) +
        (fontsReady ? 10 : 0) +
        (sceneReady ? 20 : 0),
    ),
  );

  useEffect(() => {
    if (ruleRef.current) {
      gsap.to(ruleRef.current, {
        scaleX: targetPct / 100,
        duration: 0.4,
        ease: 'power2.out',
      });
    }
  }, [targetPct]);

  // Architectural curtain wipe-up exit
  useEffect(() => {
    if (!allReady || exitStartedRef.current) return;
    exitStartedRef.current = true;

    const tl = gsap.timeline({
      delay: 0.18,
      onComplete: () => {
        onComplete?.();
        setHidden(true);
      },
    });

    tl.to(
      [line1Ref.current, line2Ref.current],
      {
        yPercent: -115,
        duration: 0.65,
        stagger: 0.05,
        ease: 'expo.in',
      },
      0,
    )
      .to(
        [subRef.current, countRef.current],
        {
          opacity: 0,
          y: -12,
          duration: 0.45,
          ease: 'power2.in',
        },
        0.05,
      )
      .to(
        curtainRef.current,
        {
          yPercent: -100,
          duration: 0.85,
          ease: 'expo.inOut',
        },
        0.28,
      );
  }, [allReady, onComplete]);

  if (hidden) return null;

  const statusText = !assetsDone
    ? 'Loading 3D scene'
    : !fontsReady
      ? 'Preparing typography'
      : !sceneReady
        ? 'Compiling shaders'
        : 'Ready';

  return (
    <div
      ref={curtainRef}
      className="fixed inset-0 z-50 flex flex-col justify-between bg-[#000005] px-8 py-10 md:px-16 md:py-14 select-none"
    >
      {/* Top minimal mark */}
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] tracking-[0.22em] uppercase text-white/40">
          Lepidoptera · 11
        </span>
        <p
          ref={subRef}
          className="font-mono text-[10px] tracking-[0.18em] uppercase text-white/50"
        >
          {statusText}
        </p>
      </div>

      {/* Center masked editorial title */}
      <div className="my-auto">
        <h1 className="font-editorial italic text-5xl sm:text-6xl md:text-8xl leading-[0.95] tracking-tight text-white/95">
          <span className="block overflow-hidden">
            <span ref={line1Ref} className="block will-change-transform">
              Fantasy
            </span>
          </span>
          <span className="block overflow-hidden">
            <span ref={line2Ref} className="block text-white/55 will-change-transform">
              Lepidoptera
            </span>
          </span>
        </h1>
      </div>

      {/* Bottom hairline + large editorial counter */}
      <div className="relative flex flex-col gap-4">
        <div className="flex items-end justify-between">
          <span className="font-mono text-[9px] tracking-[0.2em] uppercase text-white/30">
            WebGL · Scroll Experience
          </span>
          <span
            ref={countRef}
            className="font-editorial italic text-6xl md:text-8xl leading-none tabular-nums text-white/90"
          >
            {String(targetPct).padStart(2, '0')}
          </span>
        </div>

        <div className="h-px w-full bg-white/10 overflow-hidden">
          <div
            ref={ruleRef}
            className="h-full w-full origin-left scale-x-0 bg-white/80"
          />
        </div>
      </div>
    </div>
  );
}
