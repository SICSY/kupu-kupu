'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  CanvasTexture,
  CatmullRomCurve3,
  DoubleSide,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { SECTIONS, type SectionConfig } from './sectionsData';

function make3DTextTexture(sec: SectionConfig): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 768, 256);

  // Subtle accent bar
  ctx.fillStyle = sec.accent;
  ctx.fillRect(24, 34, 4, 176);

  // Index + Code
  ctx.fillStyle = sec.accent;
  ctx.font = '600 22px monospace';
  ctx.fillText(`${sec.index} // ${sec.code}`, 48, 64);

  // Main Title with section's distinct font & glow
  ctx.save();
  ctx.shadowColor = sec.accent;
  ctx.shadowBlur = 18;
  ctx.fillStyle = sec.textColor;
  ctx.font = sec.canvasFont;
  ctx.fillText(sec.title.toUpperCase(), 48, 146);
  ctx.restore();

  // Short subtitle
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '400 20px monospace';
  const shortDesc = sec.desc.length > 48 ? sec.desc.slice(0, 48) + '...' : sec.desc;
  ctx.fillText(shortDesc, 48, 196);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3D WebGL Typography planes placed inside the Three.js scene so they are
 * directly processed by PostFX (Fisheye, Glitch, Grayscale, Halftone, ASCII).
 */
export default function Section3DText({
  curve,
  progressRef,
}: {
  curve: CatmullRomCurve3;
  progressRef: RefObject<number>;
}) {
  const meshRefs = useRef<(Mesh | null)[]>([]);

  const items = useMemo(() => {
    return SECTIONS.map((sec) => {
      const anchor = curve.getPointAt(sec.t);
      const tex = make3DTextTexture(sec);
      const mat = new MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      });
      return { sec, anchor, tex, mat };
    });
  }, [curve]);

  const geo = useMemo(() => new PlaneGeometry(2.6, 0.86, 1, 1), []);

  useEffect(() => {
    return () => {
      geo.dispose();
      items.forEach((item) => {
        item.tex.dispose();
        item.mat.dispose();
      });
    };
  }, [geo, items]);

  useFrame((state) => {
    const time = state.clock.elapsedTime;
    const progress = MathUtils.clamp(progressRef.current ?? 0, 0, 1);

    items.forEach((item, idx) => {
      const mesh = meshRefs.current[idx];
      if (!mesh) return;
      const { sec, anchor, mat } = item;
      const dist = Math.abs(progress - sec.t);
      const focus = 1 - MathUtils.smoothstep(dist, 0.018, 0.068);
      mesh.visible = focus > 0.015;
      if (!mesh.visible) return;

      const aspect = state.size.width / Math.max(1, state.size.height);
      const mobileXScale = MathUtils.clamp(aspect * 0.95, 0.22, 1);
      const mobileSizeScale = MathUtils.clamp(aspect * 1.25, 0.55, 1);

      // Position in 3D space opposite the PhotoPlane side
      mesh.position.set(
        anchor.x + sec.side * 1.45 * mobileXScale,
        anchor.y + (progress - sec.t) * 0.9 + Math.sin(time * 1.2 + idx) * 0.05,
        anchor.z - 0.35,
      );
      mesh.rotation.y = -sec.side * 0.16 + state.pointer.x * 0.06;
      mesh.rotation.x = -state.pointer.y * 0.04;
      mesh.scale.setScalar((0.85 + focus * 0.2) * mobileSizeScale);

      mat.opacity = focus * 0.94;
    });
  });

  return (
    <group>
      {items.map((item, idx) => (
        <mesh
          key={item.sec.index}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
          geometry={geo}
          material={item.mat}
        />
      ))}
    </group>
  );
}
