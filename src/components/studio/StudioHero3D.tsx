import React, { useState } from "react";
import { Sparkles, ShieldCheck, Layers } from "lucide-react";

/**
 * Interactive 3D isometric studio showcase using pure CSS 3D transforms
 * (perspective, preserve-3d, translateZ) with pointer-reactive tilt.
 */
const StudioHero3D: React.FC = () => {
  const [tilt, setTilt] = useState({ rx: 8, ry: -12 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Math.round(-ny * 22),
      ry: Math.round(nx * 24),
    });
  };

  const resetTilt = () => setTilt({ rx: 8, ry: -12 });

  return (
    <div
      className="relative mx-auto w-56 h-36 sm:w-64 sm:h-40 flex items-center justify-center select-none"
      style={{ perspective: "900px" }}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      aria-hidden="true"
    >
      {/* Ambient 3D shadow */}
      <div className="absolute bottom-1 w-36 h-5 rounded-full bg-primary/20 blur-xl" />

      {/* 3D Layered Card Stack */}
      <div
        className="relative w-44 h-28 sm:w-48 sm:h-32 transition-transform duration-300 ease-out"
        style={{
          transformStyle: "preserve-3d",
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        }}
      >
        {/* Back layer */}
        <div
          className="absolute inset-0 rounded-2xl border border-primary/25 bg-gradient-to-br from-indigo-500/20 via-purple-500/15 to-pink-500/20 backdrop-blur-sm shadow-lg"
          style={{ transform: "translateZ(-24px) translateX(-10px) translateY(8px)" }}
        />

        {/* Middle layer */}
        <div
          className="absolute inset-0 rounded-2xl border border-primary/30 bg-card/85 backdrop-blur-md shadow-xl flex items-end justify-between p-3"
          style={{ transform: "translateZ(0px)" }}
        >
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-muted-foreground">
            <Layers size={11} className="text-primary" />
            AVIF · WebP
          </span>
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            -84%
          </span>
        </div>

        {/* Front floating glass card */}
        <div
          className="studio-float absolute inset-0 rounded-2xl border border-white/25 bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-2xl p-3.5 flex flex-col justify-between"
          style={{ transform: "translateZ(26px)" }}
        >
          <div className="flex items-center justify-between">
            <img
              src="/icons/icon-192.png"
              alt=""
              className="w-7 h-7 rounded-lg shadow-sm ring-1 ring-white/30"
            />
            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/15 backdrop-blur-sm">
              <ShieldCheck size={10} />
              Local
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-bold tracking-tight">ImageProx Studio</p>
              <p className="text-[10px] text-white/75">Client-side Engine</p>
            </div>
            <Sparkles size={15} className="text-amber-300" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudioHero3D;
