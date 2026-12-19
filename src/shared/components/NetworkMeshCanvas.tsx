'use client';

import React, { useEffect, useRef } from 'react';

interface NetworkNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  isHub: boolean;
  pulseOffset: number;
}

interface Palette {
  lineRgb: string;
  deepRgb: string;
  nodeRgb: string;
  glowRgb: string;
  lineAlpha: number;
  nodeAlpha: number;
  pointerLineAlpha: number;
}

const LIGHT_PALETTE: Palette = {
  lineRgb: '142, 95, 161',      // --accent (#8E5FA1)
  deepRgb: '81, 44, 122',       // --accent-deep (#512C7A)
  nodeRgb: '126, 82, 148',
  glowRgb: '169, 134, 190',
  lineAlpha: 0.34,
  nodeAlpha: 0.62,
  pointerLineAlpha: 0.42,
};

const DARK_PALETTE: Palette = {
  lineRgb: '176, 130, 197',     // --accent dark (#B082C5)
  deepRgb: '204, 166, 224',     // luminous lavender highlight
  nodeRgb: '192, 152, 212',
  glowRgb: '176, 130, 197',
  lineAlpha: 0.36,
  nodeAlpha: 0.68,
  pointerLineAlpha: 0.46,
};

function createSeededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface NetworkMeshCanvasProps {
  className?: string;
}

/**
 * Animated node-and-edge network chain constellation canvas blended into
 * DamsX's lilac-purple theme for both light and dark modes.
 * Respects `prefers-reduced-motion` and pauses when the tab is hidden.
 */
export function NetworkMeshCanvas({ className = '' }: NetworkMeshCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const container = canvas.parentElement;
    if (!container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let nodes: NetworkNode[] = [];
    let linkDist = 155;
    let animFrameId: number | null = null;
    let lastTime = 0;
    let isDark = document.documentElement.classList.contains('dark');

    const pointer = {
      x: -9999,
      y: -9999,
      active: false,
    };

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduceMotion = motionQuery.matches;

    const buildNodes = (w: number, h: number) => {
      if (w <= 0 || h <= 0) {
        nodes = [];
        return;
      }

      const isMobile = w < 640;
      const isTablet = w >= 640 && w < 1024;
      const targetCount = isMobile ? 28 : isTablet ? 44 : 66;
      linkDist = isMobile ? 120 : isTablet ? 145 : 172;

      const rand = createSeededRandom(20261219);
      const created: NetworkNode[] = [];

      for (let i = 0; i < targetCount; i++) {
        // Weight slightly more nodes toward center/right on wider screens so the
        // constellation frames the visual card while keeping hero copy legible.
        const rawX = rand();
        const biasedX = isMobile ? rawX : Math.pow(rawX, 0.82);
        const speed = 10 + rand() * 14;
        const angle = rand() * Math.PI * 2;
        const isHub = i % 5 === 0;

        created.push({
          x: biasedX * w,
          y: rand() * h,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          radius: isHub ? 2.6 + rand() * 1.1 : 1.5 + rand() * 1.1,
          isHub,
          pulseOffset: rand() * Math.PI * 2,
        });
      }

      nodes = created;
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(1, Math.round(rect.width));
      const nextH = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (nextW === width && nextH === height) return;
      const hadNodes = nodes.length > 0 && width > 0 && height > 0;
      const prevW = width;
      const prevH = height;

      width = nextW;
      height = nextH;

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!hadNodes || Math.abs(width - prevW) > 160) {
        buildNodes(width, height);
      } else {
        const sx = width / prevW;
        const sy = height / prevH;
        for (const n of nodes) {
          n.x *= sx;
          n.y *= sy;
        }
        linkDist = width < 640 ? 120 : width < 1024 ? 145 : 172;
      }

      if (reduceMotion) {
        drawFrame(0, 0);
      }
    };

    const drawFrame = (dt: number, elapsedSec: number) => {
      if (width <= 0 || height <= 0) return;
      ctx.clearRect(0, 0, width, height);

      const palette = isDark ? DARK_PALETTE : LIGHT_PALETTE;
      const margin = 24;

      // Update positions when animated
      if (dt > 0) {
        const clampedDt = Math.min(dt, 0.05);
        for (const n of nodes) {
          n.x += n.vx * clampedDt;
          n.y += n.vy * clampedDt;

          // Gentle interactive drift toward pointer on hover
          if (pointer.active) {
            const dxp = pointer.x - n.x;
            const dyp = pointer.y - n.y;
            const distSqP = dxp * dxp + dyp * dyp;
            const interactRadius = linkDist * 1.15;
            if (distSqP > 400 && distSqP < interactRadius * interactRadius) {
              const distP = Math.sqrt(distSqP);
              const pull = ((1 - distP / interactRadius) * 9) * clampedDt;
              n.x += (dxp / distP) * pull;
              n.y += (dyp / distP) * pull;
            }
          }

          if (n.x < -margin) n.x = width + margin;
          else if (n.x > width + margin) n.x = -margin;

          if (n.y < -margin) n.y = height + margin;
          else if (n.y > height + margin) n.y = -margin;
        }
      }

      const maxDistSq = linkDist * linkDist;

      // 1. Draw network chain edges between nearby nodes
      ctx.lineWidth = 1;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > maxDistSq) continue;

          const dist = Math.sqrt(dSq);
          const strength = 1 - dist / linkDist;
          const edgeAlpha = strength * strength * palette.lineAlpha;
          if (edgeAlpha < 0.015) continue;

          const useDeep = a.isHub && b.isHub;
          ctx.strokeStyle = `rgba(${useDeep ? palette.deepRgb : palette.lineRgb}, ${edgeAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // 2. Draw subtle interactive edges from cursor to nearest nodes
      if (pointer.active) {
        const pRadius = linkDist * 1.1;
        const pRadiusSq = pRadius * pRadius;
        ctx.lineWidth = 1.1;
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          const dx = pointer.x - n.x;
          const dy = pointer.y - n.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > pRadiusSq) continue;

          const dist = Math.sqrt(dSq);
          const strength = 1 - dist / pRadius;
          ctx.strokeStyle = `rgba(${palette.deepRgb}, ${(strength * palette.pointerLineAlpha).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(pointer.x, pointer.y);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
        }
      }

      // 3. Draw nodes & soft lilac-purple hub halos
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const pulse = reduceMotion ? 1 : 0.86 + 0.14 * Math.sin(elapsedSec * 1.6 + n.pulseOffset);

        if (n.isHub) {
          ctx.fillStyle = `rgba(${palette.glowRgb}, ${(0.18 * pulse).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.radius * 2.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${n.isHub ? palette.deepRgb : palette.nodeRgb}, ${(palette.nodeAlpha * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const stopLoop = () => {
      if (animFrameId !== null) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
    };

    const tick = (now: number) => {
      if (document.hidden || reduceMotion) {
        animFrameId = null;
        return;
      }
      if (lastTime === 0) lastTime = now;
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      drawFrame(dt, now / 1000);
      animFrameId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (reduceMotion) {
        drawFrame(0, 0);
        return;
      }
      if (animFrameId === null && !document.hidden) {
        lastTime = 0;
        animFrameId = requestAnimationFrame(tick);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x >= 0 && x <= rect.width && y >= 0 && y <= rect.height) {
        pointer.x = x;
        pointer.y = y;
        pointer.active = true;
      } else {
        pointer.active = false;
      }
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
      stopLoop();
      startLoop();
    };

    const themeObserver = new MutationObserver(() => {
      isDark = document.documentElement.classList.contains('dark');
      if (reduceMotion) {
        drawFrame(0, 0);
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    const resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(container);

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    container.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery.addEventListener('change', handleMotionChange);

    resize();
    startLoop();

    return () => {
      stopLoop();
      themeObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none select-none block w-full h-full ${className}`}
    />
  );
}
