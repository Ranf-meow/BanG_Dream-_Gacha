import React, { useEffect, useRef, useState } from 'react';
import { BAND_META } from '../data/bands';
import type { WikiCard } from '../types';
import {
  playMiracleAwakenFanfare,
  playMiracleChargeSound,
  playMiracleQuoteTick,
  playMiracleShatterSound,
  playMiracleStarStamp,
} from '../utils/sound';

interface MiracleRevealOverlayProps {
  card: WikiCard;
  onFinish: () => void;
}

const W = 1280;
const H = 720;

// Timeline boundaries (seconds) — crisp 13.8s MIRACLE 4-phase choreography
const T_PHASE2 = 3.15; // Pre-awakening reveal
const T_PHASE3 = 6.15; // Awakening quote typewriter
const T_PHASE4 = 9.45; // Awakening prism burst & 5-star stamp
const T_TOTAL = 14.2;

const PRISM_STAR_COLORS = [
  '#facc15', // gold
  '#a3e635', // lime
  '#34d399', // mint
  '#818cf8', // periwinkle
  '#e879f9', // prism violet
];

interface Bokeh {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  color: string;
  alpha: number;
  phase: number;
}

interface Confetti {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  color: string;
}

interface CrackLine {
  pts: { x: number; y: number }[];
  color: string;
  width: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBack(t: number): number {
  const x = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  color: string,
  alpha = 1,
  rot = 0
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / 4;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  fill: string,
  stroke = '#ffffff',
  scale = 1
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : outerR * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.shadowColor = fill;
  ctx.shadowBlur = 14;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

function drawSlantedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  skew = 16
) {
  ctx.beginPath();
  ctx.moveTo(x + skew, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - skew, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1,
  alignY = 0.25
) {
  const ir = img.width / img.height;
  const dr = dw / dh;
  let sw = img.width;
  let sh = img.height;
  let sx = 0;
  let sy = 0;
  if (ir > dr) {
    sw = img.height * dr;
    sx = (img.width - sw) * 0.5;
  } else {
    sh = img.width / dr;
    sy = (img.height - sh) * alignY;
  }
  const zw = sw / zoom;
  const zh = sh / zoom;
  sx += (sw - zw) * 0.5;
  sy += (sh - zh) * 0.35;
  ctx.drawImage(img, sx, sy, zw, zh, dx, dy, dw, dh);
}

export const MiracleRevealOverlay: React.FC<MiracleRevealOverlayProps> = ({
  card,
  onFinish,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const [phaseLabel, setPhaseLabel] = useState('✦ INTRO');
  const [canContinue, setCanContinue] = useState(false);

  const band = BAND_META[card.band] ?? BAND_META.general;
  const quoteText =
    card.flavorText ||
    `「${card.title}——在星光交匯的瞬間，傳說於此刻覺醒！」`;

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Load card image & band icon asynchronously
    let cardImg: HTMLImageElement | null = null;
    if (card.imageUrl) {
      const img = new Image();
      img.onload = () => {
        cardImg = img;
      };
      img.src = card.imageUrl;
    }

    let bandIconImg: HTMLImageElement | null = null;
    if (band.iconUrl) {
      const img = new Image();
      img.onload = () => {
        bandIconImg = img;
      };
      img.src = band.iconUrl;
    }

    // Deterministic procedural particles
    const bokehs: Bokeh[] = Array.from({ length: 46 }, (_, i) => ({
      x: ((i * 197) % W),
      y: H * 0.62 + ((i * 89) % (H * 0.42)),
      r: 10 + (i % 5) * 9,
      vy: -14 - (i % 4) * 8,
      vx: ((i % 3) - 1) * 7,
      color: ['#c084fc', '#f472b6', '#67e8f9', '#fde047', '#ffffff'][i % 5],
      alpha: 0.16 + (i % 4) * 0.08,
      phase: i * 0.7,
    }));

    const confetti: Confetti[] = Array.from({ length: 68 }, (_, i) => ({
      x: (i * 173) % W,
      y: -((i * 41) % H),
      w: 8 + (i % 4) * 3,
      h: 4 + (i % 3) * 2,
      vx: ((i % 5) - 2) * 22,
      vy: 70 + (i % 5) * 28,
      rot: (i * 1.1) % (Math.PI * 2),
      vrot: ((i % 2 === 0 ? 1 : -1) * (1.8 + (i % 4) * 0.7)),
      color: ['#facc15', '#34d399', '#38bdf8', '#f472b6', '#c084fc', '#ffffff'][
        i % 6
      ],
    }));

    // Pre-generate 14 jagged prism shatter cracks radiating from center
    const cracks: CrackLine[] = Array.from({ length: 14 }, (_, i) => {
      const baseAngle = (i / 14) * Math.PI * 2 + (i % 2) * 0.12;
      const pts: { x: number; y: number }[] = [{ x: W / 2, y: H * 0.47 }];
      let cx = W / 2;
      let cy = H * 0.47;
      for (let step = 1; step <= 6; step++) {
        const dist = step * 115;
        const jitter = ((i * 37 + step * 53) % 24 - 12) * 0.015;
        cx = W / 2 + Math.cos(baseAngle + jitter) * dist;
        cy = H * 0.47 + Math.sin(baseAngle + jitter) * dist;
        pts.push({ x: cx, y: cy });
      }
      return {
        pts,
        color: ['#67e8f9', '#6ee7b7', '#f472b6', '#fde047', '#ffffff'][i % 5],
        width: i % 3 === 0 ? 3.5 : 2.1,
      };
    });

    // Sound triggers (fire once per milestone)
    let chargePlayed = false;
    let shatterPlayed = false;
    let awakenPlayed = false;
    let continueMarked = false;
    let lastTypedChar = 0;
    const stampedStars = new Set<number>();
    let currentPhaseTag = '';

    const startTime = performance.now();
    let rafId = 0;

    const renderFrame = (now: number) => {
      const t = (now - startTime) / 1000;

      // Update phase chip label cleanly
      const nextPhase =
        t < T_PHASE2
          ? '✦ INTRO · 星核蓄力'
          : t < T_PHASE3
            ? '✦ 覺醒前 · LEGEND'
            : t < T_PHASE4
              ? '✦ 覺醒台詞'
              : '✦ 覺醒後 · MIRACLE LR+';
      if (nextPhase !== currentPhaseTag) {
        currentPhaseTag = nextPhase;
        setPhaseLabel(nextPhase);
      }

      if (t >= 11.4 && !continueMarked) {
        continueMarked = true;
        setCanContinue(true);
      }

      if (!chargePlayed && t >= 0.2) {
        chargePlayed = true;
        playMiracleChargeSound();
      }
      if (!shatterPlayed && t >= 2.48) {
        shatterPlayed = true;
        playMiracleShatterSound();
      }
      if (!awakenPlayed && t >= T_PHASE4 - 0.08) {
        awakenPlayed = true;
        playMiracleAwakenFanfare();
      }

      ctx.save();
      ctx.clearRect(0, 0, W, H);

      // ==================== PHASE 1: INTRO, ATOM-STAR & PRISM SHATTER ====================
      if (t < T_PHASE2) {
        // Screen shake during prism shatter (2.45s - 3.05s)
        if (t >= 2.45 && t < 3.05) {
          const intensity = 16 * (1 - (t - 2.45) / 0.65);
          ctx.translate(
            (Math.random() - 0.5) * intensity * 2,
            (Math.random() - 0.5) * intensity * 2
          );
        }

        // 0.0 - 0.35s blackout hold
        if (t < 0.32) {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, W, H);
        } else {
          const fadeIn = clamp((t - 0.32) / 0.35, 0, 1);

          // Deep midnight-indigo vertical stage gradient
          const bg = ctx.createLinearGradient(0, 0, 0, H);
          bg.addColorStop(0, '#030510');
          bg.addColorStop(0.6, '#090d22');
          bg.addColorStop(1, '#121533');
          ctx.fillStyle = bg;
          ctx.fillRect(-30, -30, W + 60, H + 60);

          // Sweeping translucent rainbow spotlight cones from top
          const coneColors = [
            'rgba(250, 204, 21, 0.11)',
            'rgba(52, 211, 153, 0.12)',
            'rgba(56, 189, 248, 0.12)',
            'rgba(168, 85, 247, 0.13)',
            'rgba(244, 114, 182, 0.12)',
          ];
          coneColors.forEach((col, i) => {
            const topX = W * (0.14 + i * 0.18);
            const sway = Math.sin(t * (1.2 + i * 0.25) + i) * 140;
            const g = ctx.createLinearGradient(topX, 0, topX + sway, H);
            g.addColorStop(0, col);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.save();
            ctx.globalAlpha = fadeIn;
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(topX - 24, 0);
            ctx.lineTo(topX + 24, 0);
            ctx.lineTo(topX + sway + 175, H);
            ctx.lineTo(topX + sway - 175, H);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          });

          // Lower bokeh bed
          for (const b of bokehs) {
            const by = ((b.y + t * b.vy - H * 0.45) % (H * 0.55) + H * 0.55) % (H * 0.55) + H * 0.5;
            const bx = b.x + Math.sin(t * 1.3 + b.phase) * 18;
            ctx.save();
            ctx.globalAlpha = b.alpha * fadeIn;
            ctx.fillStyle = b.color;
            ctx.shadowColor = b.color;
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.arc(bx, by, b.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Determine stepping Atom-Star rarity color (violet -> pink -> gold -> emerald/mint)
          let coreColor = '#a855f7';
          if (t >= 2.15) coreColor = '#34d399';
          else if (t >= 1.6) coreColor = '#facc15';
          else if (t >= 1.05) coreColor = '#f472b6';

          const cx = W / 2;
          const cy = H * 0.47;
          const charge = clamp((t - 0.35) / 2.2, 0, 1);

          // Radial aura behind Atom Star
          const auraR = 130 + charge * 180;
          const aura = ctx.createRadialGradient(cx, cy, 8, cx, cy, auraR);
          aura.addColorStop(0, '#ffffff');
          aura.addColorStop(0.28, coreColor);
          aura.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.save();
          ctx.globalAlpha = (0.55 + charge * 0.4) * fadeIn;
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Outward radial streaks (stronger from gold -> mint)
          if (t >= 1.45) {
            const streakAlpha = clamp((t - 1.45) / 0.8, 0, 1);
            ctx.save();
            ctx.globalAlpha = streakAlpha * 0.72;
            ctx.strokeStyle = coreColor;
            for (let i = 0; i < 36; i++) {
              const ang = (i / 36) * Math.PI * 2 + t * 0.6;
              const inner = 55 + ((i * 29 + t * 420) % 140);
              const len = 65 + (i % 4) * 45 + (t >= 2.45 ? 240 : 0);
              ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.2;
              ctx.beginPath();
              ctx.moveTo(cx + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
              ctx.lineTo(
                cx + Math.cos(ang) * (inner + len),
                cy + Math.sin(ang) * (inner + len)
              );
              ctx.stroke();
            }
            ctx.restore();
          }

          // 3 Tilted Elliptical Orbital Rings + orbiting light nodes
          const ringRx = 92 + charge * 58;
          const ringRy = 34 + charge * 22;
          for (let rIdx = 0; rIdx < 3; rIdx++) {
            const tilt = (rIdx * Math.PI) / 3 + t * 0.45;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(tilt);
            ctx.globalAlpha = (0.75 + charge * 0.25) * fadeIn;
            ctx.strokeStyle = rIdx === 0 ? '#ffffff' : coreColor;
            ctx.lineWidth = 2.6;
            ctx.shadowColor = coreColor;
            ctx.shadowBlur = 18;
            ctx.beginPath();
            ctx.ellipse(0, 0, ringRx, ringRy, 0, 0, Math.PI * 2);
            ctx.stroke();

            // Orbiting bright node
            const nodeA = t * (4.2 + rIdx * 1.1) + rIdx * 2.1;
            const nx = Math.cos(nodeA) * ringRx;
            const ny = Math.sin(nodeA) * ringRy;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Blazing Central 4-Point Atom Star
          const starPulse = 1 + Math.sin(t * 14) * 0.08 + charge * 0.45;
          drawFourPointStar(
            ctx,
            cx,
            cy,
            64 * starPulse,
            16 * starPulse,
            coreColor,
            0.7 * fadeIn,
            t * 0.4
          );
          drawFourPointStar(
            ctx,
            cx,
            cy,
            46 * starPulse,
            11 * starPulse,
            '#ffffff',
            fadeIn,
            t * 0.4
          );

          // Signature ★5 MIRACLE Prism Cracks & Concentric Shockwave Rings (2.45s - 3.15s)
          if (t >= 2.45) {
            const sp = clamp((t - 2.45) / 0.55, 0, 1);
            // Jagged prism cracks radiating out
            for (const crack of cracks) {
              ctx.save();
              ctx.strokeStyle = crack.color;
              ctx.lineWidth = crack.width;
              ctx.shadowColor = crack.color;
              ctx.shadowBlur = 14;
              ctx.globalAlpha = clamp(sp * 1.4, 0, 1);
              ctx.beginPath();
              const maxSeg = Math.max(2, Math.ceil(sp * crack.pts.length));
              for (let s = 0; s < maxSeg; s++) {
                const pt = crack.pts[s];
                if (s === 0) ctx.moveTo(pt.x, pt.y);
                else ctx.lineTo(pt.x, pt.y);
              }
              ctx.stroke();
              ctx.restore();
            }

            // Dual concentric shockwaves
            const rInner = easeOutCubic(sp) * 580;
            const rOuter = easeOutCubic(clamp((t - 2.52) / 0.52, 0, 1)) * 960;

            ctx.save();
            ctx.strokeStyle = '#67e8f9';
            ctx.lineWidth = 10 * (1 - sp * 0.65);
            ctx.shadowColor = '#67e8f9';
            ctx.shadowBlur = 24;
            ctx.globalAlpha = 1 - sp * 0.4;
            ctx.beginPath();
            ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 14 * (1 - sp * 0.7);
            ctx.globalAlpha = 0.85 * (1 - sp * 0.35);
            ctx.beginPath();
            ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Whiteout flash transition (2.92s - 3.15s)
          if (t >= 2.92) {
            const wf = clamp((t - 2.92) / 0.22, 0, 1);
            ctx.fillStyle = `rgba(255, 255, 255, ${wf})`;
            ctx.fillRect(-30, -30, W + 60, H + 60);
          }
        }
      }

      // ==================== PHASE 2: PRE-AWAKENING CARD REVEAL ====================
      else if (t < T_PHASE3) {
        const pt = t - T_PHASE2;

        // Sky-blue luminous backdrop
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#7dd3fc');
        sky.addColorStop(0.55, '#bae6fd');
        sky.addColorStop(1, '#334155');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        // Card artwork full-bleed with gentle zoom pan
        if (cardImg) {
          ctx.save();
          ctx.globalAlpha = 0.94;
          const zoom = 1.08 - easeOutCubic(clamp(pt / 2.6, 0, 1)) * 0.06;
          drawCoverImage(ctx, cardImg, 0, 0, W, H, zoom, 0.24);
          ctx.restore();

          // Soft sky tint & bottom contrast scrim for readable plates
          const scrim = ctx.createLinearGradient(0, 0, 0, H);
          scrim.addColorStop(0, 'rgba(125, 211, 252, 0.25)');
          scrim.addColorStop(0.55, 'rgba(15, 23, 42, 0.12)');
          scrim.addColorStop(1, 'rgba(9, 13, 28, 0.78)');
          ctx.fillStyle = scrim;
          ctx.fillRect(0, 0, W, H);
        }

        // Top-down radial sunburst rays
        ctx.save();
        ctx.translate(W / 2, -60);
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI + Math.sin(t * 0.6 + i) * 0.03;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(ang - 0.04) * 1200, Math.sin(ang - 0.04) * 1200);
          ctx.lineTo(Math.cos(ang + 0.04) * 1200, Math.sin(ang + 0.04) * 1200);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // Twinkling 4-point sparkles
        for (let i = 0; i < 18; i++) {
          const sx = (i * 193 + 80) % (W - 80);
          const sy = (i * 113 + 60) % (H - 120);
          const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 3 + i * 1.3));
          drawFourPointStar(ctx, sx, sy, 14 * tw, 3 * tw, '#ffffff', 0.85 * tw);
        }

        // Double-line glowing white frame border
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = '#bae6fd';
        ctx.shadowBlur = 12;
        ctx.strokeRect(22, 22, W - 44, H - 44);
        ctx.lineWidth = 1.1;
        ctx.globalAlpha = 0.55;
        ctx.strokeRect(30, 30, W - 60, H - 60);
        ctx.restore();

        // Corner glints
        drawFourPointStar(ctx, 22, 22, 20, 4, '#ffffff', 0.9);
        drawFourPointStar(ctx, W - 22, H - 22, 20, 4, '#ffffff', 0.9);

        // Subtle vertical outlined watermark upper-right
        ctx.save();
        ctx.font = '800 56px "Cinzel", serif';
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.8;
        ctx.textAlign = 'right';
        ctx.strokeText(band.shortName.toUpperCase(), W - 54, 102);
        ctx.restore();

        // Semi-transparent band icon upper-right below watermark
        if (bandIconImg) {
          ctx.save();
          ctx.globalAlpha = 0.45;
          ctx.drawImage(bandIconImg, W - 126, 120, 74, 74);
          ctx.restore();
        }

        // Bottom-left metadata plates (slide in smoothly)
        const slide = easeOutCubic(clamp(pt / 0.55, 0, 1));
        const bx = 56 - (1 - slide) * 80;
        ctx.save();
        ctx.globalAlpha = slide;

        // 5 sky-blue stars + MIRACLE label
        for (let s = 0; s < 5; s++) {
          drawFivePointStar(ctx, bx + 20 + s * 40, H - 178, 16, '#51aae1', '#ffffff');
        }
        ctx.font = 'italic 800 28px "Cinzel", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 14;
        ctx.fillText('MIRACLE', bx + 230, H - 168);
        ctx.shadowBlur = 0;

        // Slanted dark navy card title pill
        drawSlantedPill(ctx, bx, H - 148, 430, 38, 14);
        ctx.fillStyle = 'rgba(15, 27, 46, 0.88)';
        ctx.fill();
        ctx.strokeStyle = '#51aae1';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = '700 18px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#e0f2fe';
        ctx.fillText(`「${card.subtitle}」`, bx + 24, H - 122);

        // Angled white-to-silver name plate
        const plateGrad = ctx.createLinearGradient(bx, 0, bx + 560, 0);
        plateGrad.addColorStop(0, '#ffffff');
        plateGrad.addColorStop(0.75, 'rgba(226, 232, 240, 0.92)');
        plateGrad.addColorStop(1, 'rgba(203, 213, 225, 0)');
        drawSlantedPill(ctx, bx, H - 100, 560, 56, 18);
        ctx.fillStyle = plateGrad;
        ctx.fill();

        // Underline + 3 parallel slashes ///
        ctx.fillStyle = '#51aae1';
        ctx.fillRect(bx, H - 46, 460, 4.5);
        for (let k = 0; k < 3; k++) {
          drawSlantedPill(ctx, bx + 474 + k * 16, H - 94, 9, 44, 10);
          ctx.fillStyle = '#51aae1';
          ctx.fill();
        }

        ctx.font = '900 30px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(card.title, bx + 26, H - 61);
        ctx.restore();

        // Giant exit shockwave & white flash decay at phase entry (0 - 0.38s)
        if (pt < 0.42) {
          const ep = pt / 0.42;
          ctx.save();
          ctx.strokeStyle = '#a5f3fc';
          ctx.lineWidth = 12 * (1 - ep);
          ctx.globalAlpha = 1 - ep;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 220 + ep * 880, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - pt / 0.25)})`;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        }

        // Fade to void at end of Phase 2
        if (t > T_PHASE3 - 0.35) {
          const fo = clamp((t - (T_PHASE3 - 0.35)) / 0.35, 0, 1);
          ctx.fillStyle = `rgba(5, 10, 12, ${fo})`;
          ctx.fillRect(0, 0, W, H);
        }
      }

      // ==================== PHASE 3: AWAKENING DIALOGUE INTERLUDE ====================
      else if (t < T_PHASE4) {
        const pt = t - T_PHASE3;

        // Obsidian charcoal background + subtle dark-teal center vignette
        ctx.fillStyle = '#050a0c';
        ctx.fillRect(0, 0, W, H);
        const vig = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 560);
        vig.addColorStop(0, 'rgba(20, 83, 89, 0.28)');
        vig.addColorStop(1, 'rgba(5, 10, 12, 0)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);

        // Slow drifting white & mint dust motes
        for (let i = 0; i < 32; i++) {
          const dx = (i * 157 + pt * (10 + (i % 4) * 5)) % W;
          const dy = (i * 97 - pt * (8 + (i % 3) * 4) + H * 2) % H;
          ctx.save();
          ctx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(pt * 2 + i));
          ctx.fillStyle = i % 2 === 0 ? '#5eead4' : '#ffffff';
          ctx.beginPath();
          ctx.arc(dx, dy, 1.8 + (i % 3), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Framing hairlines fading smoothly at both ends
        const lineIn = easeOutCubic(clamp(pt / 0.45, 0, 1));
        const halfW = 470 * lineIn;
        const drawHairline = (y: number) => {
          const g = ctx.createLinearGradient(W / 2 - halfW, y, W / 2 + halfW, y);
          g.addColorStop(0, 'rgba(94, 234, 212, 0)');
          g.addColorStop(0.5, 'rgba(94, 234, 212, 0.9)');
          g.addColorStop(1, 'rgba(94, 234, 212, 0)');
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(W / 2 - halfW, y);
          ctx.lineTo(W / 2 + halfW, y);
          ctx.stroke();
        };
        drawHairline(H / 2 - 74);
        drawHairline(H / 2 + 74);

        // Asymmetric crisp 4-point white sparkles on hairlines
        if (lineIn > 0.4) {
          const spk = 0.65 + 0.35 * Math.sin(pt * 5);
          drawFourPointStar(ctx, W / 2 - 330, H / 2 - 74, 16 * spk, 3.2 * spk, '#ffffff', 0.95);
          drawFourPointStar(ctx, W / 2 + 330, H / 2 + 74, 16 * spk, 3.2 * spk, '#ffffff', 0.95);
        }

        // Character-by-character typewriter reveal with mint-cyan glow
        const chars = Array.from(quoteText);
        const typeStart = 0.25;
        const typeDuration = 2.0;
        const progressChars =
          clamp((pt - typeStart) / typeDuration, 0, 1) * chars.length;
        const visibleCount = Math.floor(progressChars);

        if (visibleCount > lastTypedChar && visibleCount % 2 === 1) {
          lastTypedChar = visibleCount;
          playMiracleQuoteTick();
        }

        ctx.save();
        ctx.font = '700 32px "Noto Serif TC", "Noto Sans TC", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const fullWidth = ctx.measureText(quoteText).width;
        let curX = W / 2 - Math.min(fullWidth, W - 180) / 2;
        ctx.textAlign = 'left';

        // Wrap nicely if long quote (> 22 chars)
        const maxPerLine = 22;
        const lines: string[][] = [];
        for (let i = 0; i < chars.length; i += maxPerLine) {
          lines.push(chars.slice(i, i + maxPerLine));
        }

        let globalIdx = 0;
        const lineHeight = 48;
        const startY = H / 2 - ((lines.length - 1) * lineHeight) / 2;

        lines.forEach((lineChars, lIdx) => {
          const lineStr = lineChars.join('');
          const lw = ctx.measureText(lineStr).width;
          curX = W / 2 - lw / 2;
          const ly = startY + lIdx * lineHeight;

          for (const ch of lineChars) {
            const diff = progressChars - globalIdx;
            if (diff > 0) {
              const alpha = clamp(diff * 1.4, 0, 1);
              ctx.globalAlpha = alpha;
              ctx.shadowColor = '#5eead4';
              ctx.shadowBlur = diff < 1.5 ? 22 : 12;
              ctx.fillStyle = diff < 1.0 ? '#99f6e4' : '#ffffff';
              ctx.fillText(ch, curX, ly);
            }
            curX += ctx.measureText(ch).width;
            globalIdx += 1;
          }
        });
        ctx.restore();

        // White-mint flash build at end of Phase 3
        if (t > T_PHASE4 - 0.22) {
          const fl = clamp((t - (T_PHASE4 - 0.22)) / 0.22, 0, 1);
          ctx.fillStyle = `rgba(230, 255, 250, ${fl})`;
          ctx.fillRect(0, 0, W, H);
        }
      }

      // ==================== PHASE 4: AWAKENED PRISM MIRACLE+ CLIMAX ====================
      else {
        const pt = t - T_PHASE4;

        // Subtle impact shake on awakening entry
        if (pt < 0.35) {
          const sh = 12 * (1 - pt / 0.35);
          ctx.translate((Math.random() - 0.5) * sh * 2, (Math.random() - 0.5) * sh * 2);
        }

        // Luminous mint-aqua to sky-blue & aurora violet backdrop
        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#99f6e4');
        bg.addColorStop(0.5, '#bae6fd');
        bg.addColorStop(1, '#c084fc');
        ctx.fillStyle = bg;
        ctx.fillRect(-20, -20, W + 40, H + 40);

        if (cardImg) {
          ctx.save();
          const zoom = 1.12 - easeOutCubic(clamp(pt / 1.4, 0, 1)) * 0.1;
          drawCoverImage(ctx, cardImg, 0, 0, W, H, zoom, 0.22);
          ctx.restore();

          // Luminous mint-cyan top wash + bottom plate contrast
          const wash = ctx.createLinearGradient(0, 0, 0, H);
          wash.addColorStop(0, 'rgba(153, 246, 228, 0.28)');
          wash.addColorStop(0.52, 'rgba(255, 255, 255, 0.04)');
          wash.addColorStop(1, 'rgba(10, 14, 28, 0.82)');
          ctx.fillStyle = wash;
          ctx.fillRect(0, 0, W, H);
        }

        // Brighter mint-cyan top-down god rays
        ctx.save();
        ctx.translate(W / 2, -50);
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI + Math.sin(t * 0.8 + i) * 0.04;
          ctx.fillStyle =
            i % 2 === 0
              ? 'rgba(153, 246, 228, 0.16)'
              : 'rgba(255, 255, 255, 0.13)';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(ang - 0.045) * 1250, Math.sin(ang - 0.045) * 1250);
          ctx.lineTo(Math.cos(ang + 0.045) * 1250, Math.sin(ang + 0.045) * 1250);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // Drifting multicolored celebration confetti
        for (const c of confetti) {
          const cy = ((c.y + pt * c.vy) % (H + 60) + (H + 60)) % (H + 60) - 30;
          const cx = ((c.x + pt * c.vx + Math.sin(pt * 2 + c.rot) * 24) % W + W) % W;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(c.rot + pt * c.vrot);
          ctx.fillStyle = c.color;
          ctx.globalAlpha = 0.88;
          ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
          ctx.restore();
        }

        // Twinkling 4-point sparkles across stage
        for (let i = 0; i < 24; i++) {
          const sx = (i * 181 + 45) % (W - 60);
          const sy = (i * 127 + 45) % (H - 80);
          const tw = 0.3 + 0.7 * Math.abs(Math.sin(t * 3.8 + i * 1.1));
          drawFourPointStar(
            ctx,
            sx,
            sy,
            16 * tw,
            3.5 * tw,
            i % 3 === 0 ? '#99f6e4' : '#ffffff',
            0.9 * tw
          );
        }

        // Prismatic glowing double-line border
        ctx.save();
        const borderGrad = ctx.createLinearGradient(0, 0, W, H);
        borderGrad.addColorStop(0, '#fde047');
        borderGrad.addColorStop(0.35, '#5eead4');
        borderGrad.addColorStop(0.7, '#38bdf8');
        borderGrad.addColorStop(1, '#e879f9');
        ctx.strokeStyle = borderGrad;
        ctx.lineWidth = 3.2;
        ctx.shadowColor = '#99f6e4';
        ctx.shadowBlur = 16;
        ctx.strokeRect(20, 20, W - 40, H - 40);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(29, 29, W - 58, H - 58);
        ctx.restore();

        // Corner sparkles
        drawFourPointStar(ctx, 20, 20, 24, 5, '#ffffff', 0.95);
        drawFourPointStar(ctx, W - 20, 20, 18, 4, '#99f6e4', 0.85);
        drawFourPointStar(ctx, W - 20, H - 20, 24, 5, '#ffffff', 0.95);

        // Upper-right watermark + band icon
        ctx.save();
        ctx.font = '800 58px "Cinzel", serif';
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.textAlign = 'right';
        ctx.strokeText(band.shortName.toUpperCase(), W - 52, 102);
        ctx.restore();
        if (bandIconImg) {
          ctx.save();
          ctx.globalAlpha = 0.55;
          ctx.drawImage(bandIconImg, W - 126, 118, 76, 76);
          ctx.restore();
        }

        // Bottom-left AWAKENED plates + Sequential Prism 5-Star Stamp-In!
        const bx = 56;

        // 5 Prism Stars stamping left-to-right (starting at pt = 0.45s, every 0.19s)
        for (let s = 0; s < 5; s++) {
          const starT = pt - (0.45 + s * 0.19);
          if (starT >= 0) {
            if (!stampedStars.has(s)) {
              stampedStars.add(s);
              playMiracleStarStamp(s);
            }
            const sc = easeOutBack(clamp(starT / 0.28, 0, 1));
            const sx = bx + 20 + s * 42;
            const sy = H - 182;
            drawFivePointStar(ctx, sx, sy, 17, PRISM_STAR_COLORS[s], '#ffffff', sc);

            // Expanding halo ring + oversized 4-point white cross-flare on stamp!
            if (starT < 0.48) {
              const fp = starT / 0.48;
              ctx.save();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 3 * (1 - fp);
              ctx.globalAlpha = 1 - fp;
              ctx.beginPath();
              ctx.arc(sx, sy, 14 + fp * 44, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();

              drawFourPointStar(
                ctx,
                sx,
                sy,
                42 * (1 - fp * 0.6),
                5 * (1 - fp * 0.5),
                '#ffffff',
                1 - fp
              );
            }
          }
        }

        // MIRACLE + upgraded label
        if (pt >= 0.45) {
          const ma = clamp((pt - 0.45) / 0.35, 0, 1);
          ctx.save();
          ctx.globalAlpha = ma;
          ctx.font = 'italic 800 30px "Cinzel", sans-serif';
          const mGrad = ctx.createLinearGradient(bx + 235, 0, bx + 450, 0);
          mGrad.addColorStop(0, '#fef08a');
          mGrad.addColorStop(0.5, '#5eead4');
          mGrad.addColorStop(1, '#f0abfc');
          ctx.fillStyle = mGrad;
          ctx.lineWidth = 5;
          ctx.strokeStyle = 'rgba(9, 13, 28, 0.78)';
          ctx.strokeText('MIRACLE LR +', bx + 236, H - 172);
          ctx.shadowColor = '#5eead4';
          ctx.shadowBlur = 16;
          ctx.fillText('MIRACLE LR +', bx + 236, H - 172);
          ctx.restore();
        }

        // Rainbow AWAKENED badge + slanted card subtitle pill
        drawSlantedPill(ctx, bx, H - 150, 144, 36, 12);
        const awGrad = ctx.createLinearGradient(bx, 0, bx + 144, 0);
        awGrad.addColorStop(0, '#ff3b72');
        awGrad.addColorStop(0.35, '#facc15');
        awGrad.addColorStop(0.68, '#34d399');
        awGrad.addColorStop(1, '#a855f7');
        ctx.fillStyle = awGrad;
        ctx.fill();
        ctx.font = '900 15px "Cinzel", sans-serif';
        ctx.fillStyle = '#09090c';
        ctx.fillText('AWAKENED', bx + 20, H - 126);

        drawSlantedPill(ctx, bx + 152, H - 150, 390, 36, 12);
        ctx.fillStyle = 'rgba(10, 18, 34, 0.9)';
        ctx.fill();
        ctx.strokeStyle = '#5eead4';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = '700 17px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#ccfbf1';
        ctx.fillText(`「${card.subtitle}」`, bx + 172, H - 126);

        // Angled white name plate with FULL RAINBOW UNDERLINE + 3 RGB slashes ///
        const plateGrad = ctx.createLinearGradient(bx, 0, bx + 610, 0);
        plateGrad.addColorStop(0, '#ffffff');
        plateGrad.addColorStop(0.78, 'rgba(241, 245, 249, 0.95)');
        plateGrad.addColorStop(1, 'rgba(226, 232, 240, 0)');
        drawSlantedPill(ctx, bx, H - 102, 610, 58, 18);
        ctx.fillStyle = plateGrad;
        ctx.fill();

        const rbBar = ctx.createLinearGradient(bx, 0, bx + 500, 0);
        rbBar.addColorStop(0, '#fb7185');
        rbBar.addColorStop(0.25, '#facc15');
        rbBar.addColorStop(0.5, '#34d399');
        rbBar.addColorStop(0.75, '#38bdf8');
        rbBar.addColorStop(1, '#c084fc');
        ctx.fillStyle = rbBar;
        ctx.fillRect(bx, H - 46, 500, 5);

        const slashColors = ['#fb7185', '#34d399', '#38bdf8'];
        slashColors.forEach((scol, k) => {
          drawSlantedPill(ctx, bx + 514 + k * 17, H - 96, 10, 46, 10);
          ctx.fillStyle = scol;
          ctx.fill();
        });

        ctx.font = '900 32px "Noto Sans TC", sans-serif';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(card.title, bx + 28, H - 62);

        // Awakening entry burst ring & flash decay (0 - 0.55s)
        if (pt < 0.55) {
          const bp = pt / 0.55;
          ctx.save();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 16 * (1 - bp);
          ctx.shadowColor = '#5eead4';
          ctx.shadowBlur = 24;
          ctx.globalAlpha = 1 - bp;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 70 + easeOutCubic(bp) * 860, 0, Math.PI * 2);
          ctx.stroke();

          if (pt < 0.25) {
            drawFourPointStar(
              ctx,
              W / 2,
              H / 2,
              320 * (1 - pt / 0.25),
              52 * (1 - pt / 0.25),
              '#ffffff',
              1 - pt / 0.25
            );
            ctx.fillStyle = `rgba(235, 255, 250, ${1 - pt / 0.25})`;
            ctx.fillRect(-20, -20, W + 40, H + 40);
          }
          ctx.restore();
        }
      }

      ctx.restore();

      if (t >= T_TOTAL) {
        onFinishRef.current();
        return;
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [band.iconUrl, band.shortName, card.id, card.imageUrl, card.subtitle, card.title, quoteText]);

  return (
    <div
      className="miracle-overlay"
      onClick={() => {
        if (canContinue) onFinish();
      }}
    >
      <div className="miracle-stage-wrap">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="miracle-canvas"
        />

        <div className="miracle-phase-pill">{phaseLabel}</div>

        <button
          className="ritual-skip"
          onClick={(e) => {
            e.stopPropagation();
            onFinish();
          }}
        >
          跳過演出 »
        </button>

        {canContinue && (
          <button
            className="miracle-continue-btn"
            onClick={(e) => {
              e.stopPropagation();
              onFinish();
            }}
          >
            點擊繼續展開卡包 →
          </button>
        )}
      </div>
    </div>
  );
};
