"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import Stats from "stats.js";
import {
  CanvasTexture,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { SECTIONS } from "./sectionsData";

function drawFpsCanvas(ctx: CanvasRenderingContext2D, fps: number, accent: string) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);

  const label = String(fps).padStart(2, "0");
  const fontSize = label.length >= 3 ? 250 : 300;

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${fontSize}px "Syne", "Space Grotesk", Arial, sans-serif`;

  // Ambient glow (fits comfortably inside 1280x640 with generous padding)
  ctx.shadowColor = accent;
  ctx.shadowBlur = 28;

  // Visible architectural background watermark fill
  const grad = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.8);
  grad.addColorStop(0, accent + "88");
  grad.addColorStop(0.5, "rgba(255, 255, 255, 0.42)");
  grad.addColorStop(1, accent + "38");
  ctx.fillStyle = grad;
  ctx.fillText(label, w * 0.5, h * 0.52);

  // Crisp stroke outline so digits pop cleanly behind the butterfly
  ctx.shadowBlur = 0;
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = accent + "aa";
  ctx.strokeText(label, w * 0.5, h * 0.52);
  ctx.restore();
}

/**
 * Giant 3D background plane displaying real-time FPS from stats.js
 * using high-contrast editorial/display typography inside the Three.js scene.
 */
export default function FpsBackgroundPlane({ progressRef }: { progressRef: RefObject<number> }) {
  const meshRef = useRef<Mesh>(null);
  const { camera, size } = useThree();

  const statsRef = useRef<Stats | null>(null);
  const emaFpsRef = useRef(60);
  const redrawTimerRef = useRef(0);
  const lastDrawnFpsRef = useRef(-1);
  const lastAccentRef = useRef("");
  const forwardVec = useMemo(() => new Vector3(), []);

  const { ctx, tex, geo, mat } = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1280;
    c.height = 640;
    const context = c.getContext("2d")!;
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;

    // 2:1 unit geometry scaled responsively to camera frustum each frame
    const geometry = new PlaneGeometry(2, 1, 1, 1);
    const material = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
    });

    return { ctx: context, tex: texture, geo: geometry, mat: material };
  }, []);

  useEffect(() => {
    const stats = new Stats();
    stats.showPanel(0);
    statsRef.current = stats;

    drawFpsCanvas(ctx, 60, SECTIONS[0].accent);
    tex.needsUpdate = true;

    return () => {
      statsRef.current = null;
    };
  }, [ctx, tex]);

  useFrame((_, delta) => {
    const stats = statsRef.current;
    if (stats) {
      stats.update();
    }

    const dt = Math.max(0.001, Math.min(delta, 0.5));
    const instFps = 1 / dt;
    emaFpsRef.current = MathUtils.lerp(emaFpsRef.current, instFps, 0.16);
    redrawTimerRef.current += dt;

    if (redrawTimerRef.current >= 0.12) {
      redrawTimerRef.current = 0;
      const fps = Math.max(1, Math.round(emaFpsRef.current));

      const p = MathUtils.clamp(progressRef.current ?? 0, 0, 1);
      let nearest = SECTIONS[0];
      let bestDist = Infinity;
      for (const sec of SECTIONS) {
        const d = Math.abs(p - sec.t);
        if (d < bestDist) {
          bestDist = d;
          nearest = sec;
        }
      }

      if (fps !== lastDrawnFpsRef.current || nearest.accent !== lastAccentRef.current) {
        lastDrawnFpsRef.current = fps;
        lastAccentRef.current = nearest.accent;
        drawFpsCanvas(ctx, fps, nearest.accent);
        tex.needsUpdate = true;
      }
    }

    const mesh = meshRef.current;
    if (!mesh) return;

    // Anchor behind the butterfly along camera's view direction and fit responsively inside frustum
    const dist = 8.2;
    camera.getWorldDirection(forwardVec);
    mesh.position.copy(camera.position).addScaledVector(forwardVec, dist);
    mesh.quaternion.copy(camera.quaternion);

    const aspect = size.width / Math.max(1, size.height);
    const vFov = MathUtils.degToRad((camera as PerspectiveCamera).fov || 45);
    const visH = 2 * Math.tan(vFov / 2) * dist;
    const visW = visH * aspect;

    // Fit within 76% of viewport width AND 68% of viewport height so it never crops on PC or mobile
    const targetW = Math.min(visW * 0.76, visH * 0.68 * 2);
    const targetH = targetW * 0.5;
    mesh.scale.set(targetW * 0.5, targetH, 1);
  });

  return <mesh ref={meshRef} geometry={geo} material={mat} renderOrder={-10} frustumCulled={false} />;
}
