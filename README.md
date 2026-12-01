<div align="center">
  <img src="./public/logo.svg" alt="Fantasy Lepidoptera Logo" width="72" height="72" />
  <h1>Fantasy Lepidoptera</h1>
  <p>
    <strong>11-Chapter Interactive 3D WebGL &amp; GLSL Metamorphosis Experience</strong>
  </p>
  <p>
    Built with Next.js 16, React Three Fiber, Three.js, custom multi-pass GLSL PostFX, GSAP ScrollTrigger &amp; Lenis.
  </p>
</div>

<br />

<div align="center">
  <img src="./public/og-image.svg" alt="Fantasy Lepidoptera Preview" width="100%" />
</div>

## Highlights

- **11 Distinct Visual Chapters**: Scroll-driven journey from *Awakening* (`01`) through *Free Flight* (`08`), *Event Horizon* (`09`), *Metamorphosis* (`10`), and *Ignition* (`11`).
- **Manual Multi-Pass GLSL PostFX Pipeline** (`PostFX.tsx`): Ping-pong motion trails, dual-pass bloom (wide + sharp), spherical fisheye, FBM refractive smoke, dynamic glitch bursts, peripheral 6-fold kaleidoscope + Amber-Violet Cinema LUT, Sobel holographic thermal halftone, ASCII terminal matrix, Einstein-ring gravitational lensing, NFS Unbound cel-ink outlines, and fullscreen procedural fire.
- **3D Morphing & Procedural Rigs**:
  - Scale-adaptive Draco GLTF butterfly rig (`ButterflyScene.tsx`) following a `CatmullRomCurve3` extracted from `line.glb`.
  - Section `01`: Multi-layer parallax 3D flowers with custom botanical-vein GLSL shaders + wingbeat wind-gust shockwave.
  - Section `06`: Wingbeat aerodynamic wave-ripple plane, staggered in-out transition planes, and orbiting crystal shards.
  - Section `09`: Relativistic accretion disk shader and counter-rotating singularity rings.
  - Section `10`: 11-segment cel-shaded 3D caterpillar rig with ink-black comic outlines and 12fps stepped-frame lightning & graffiti smoke shaders.
  - Section `11`: Cracked volcanic obsidian chrysalis egg with magma veins, rising ember sparks, and fullscreen heat-haze fire.
- **Real-Time 3D Background Telemetry**: Frustum-responsive 3D FPS watermark powered by `stats.js` (`FpsBackgroundPlane.tsx`) + 3D WebGL section typography (`Section3DText.tsx`).
- **Production & Mobile Optimized**:
  - Named Three.js imports for lean tree-shaking.
  - Unified editorial GSAP preloader (`Preloader.tsx`) waiting for 3D models, fonts, and `gl.compile()` shader warmup.
  - Adaptive DPR (`PerformanceMonitor` scaling down to `0.5` on low-end mobile) + particle LOD without dropping section effects.
  - `FXControls` debug panel automatically stripped in production builds.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router) · React 19 · TypeScript |
| 3D & Shaders | Three.js · `@react-three/fiber` · `@react-three/drei` · Custom GLSL |
| Scroll & Motion | GSAP (`ScrollTrigger`) · Lenis Smooth Scroll |
| Telemetry & Styling | `stats.js` · Tailwind CSS 4 |

## Getting Started

```bash
# Install dependencies
npm install

# Start development server (includes FXControls debug panel)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Production & Deployment

```bash
# Type-check & build for production
npx tsc --noEmit
npm run build

# Start production server
npm start
```

Optional environment variable for canonical OpenGraph/SEO URLs:

```env
NEXT_PUBLIC_SITE_URL=https://your-domain.vercel.app
```

Deploy directly on **Vercel** with root directory set to the project folder.
