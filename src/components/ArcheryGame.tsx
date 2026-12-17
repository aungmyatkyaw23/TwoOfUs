import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { Json, Player } from '../types';

// Logical canvas dimensions
const LOGICAL_W = 800;
const LOGICAL_H = 450;

// Physics constants
const GRAVITY = 460;
const WIND_ACCEL = 17;
const MIN_SPEED = 185;
const MAX_SPEED = 760;
const MAX_DRAG = 135;
const MIN_DRAG = 14;
const SUBSTEPS = 10;

const P1_X = 84;
const P2_X = 716;

type GamePhase = 'AIMING' | 'FLYING' | 'RESOLVING' | 'GAME_OVER';
type ArcherExpression = 'idle' | 'cry' | 'laugh';

interface PlayerState {
  id: 0 | 1;
  name: string;
  avatar: string;
  color: string;
  darkColor: string;
  x: number;
  hp: number;
  cupidLeft: number;
  lovestruck: boolean;
  expression: ArcherExpression;
  exprTimer: number;
  shots: number;
  hits: number;
  headshots: number;
}

interface Obstacle {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'pillar' | 'floating';
  seed: number;
}

interface ActiveArrow {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  isCupid: boolean;
  powerRatio: number;
  shooter: 0 | 1;
  heartSpawnAccum: number;
}

interface StuckArrow {
  x: number;
  y: number;
  angle: number;
  isCupid: boolean;
}

interface RemoteArrowFrame {
  shotId: string;
  shooter: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  isCupid: boolean;
  receivedAt: number;
}

interface SharedArcheryState {
  initialized: true;
  players: [PlayerState, PlayerState];
  activePlayer: 0 | 1;
  phase: 'AIMING' | 'GAME_OVER';
  wind: number;
  cupidArmed: false;
  obstacles: Obstacle[];
  stuckArrows: StuckArrow[];
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  kind: 'spark' | 'heart' | 'dust' | 'confetti';
  rot: number;
  vRot: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  stroke: string;
  size: number;
  life: number;
  maxLife: number;
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
  speed: number;
}

interface WindStreak {
  x: number;
  y: number;
  len: number;
  speedMul: number;
  alpha: number;
}

interface DragState {
  active: boolean;
  pointerId: number | null;
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

// Smooth uneven terrain with a prominent hill in the middle and flat archer footing
function getTerrainY(x: number): number {
  const base = 382;
  const centerHill = 68 * Math.exp(-Math.pow(x - 400, 2) / (2 * Math.pow(95, 2)));
  // Gentle natural ripples that fade out near the two archer positions
  const edgeFade1 = 1 - Math.exp(-Math.pow(x - P1_X, 2) / (2 * 45 * 45));
  const edgeFade2 = 1 - Math.exp(-Math.pow(x - P2_X, 2) / (2 * 45 * 45));
  const ripple = (4.5 * Math.sin(x * 0.028) + 2.5 * Math.cos(x * 0.06)) * edgeFade1 * edgeFade2;
  return base - centerHill - ripple;
}

function generateObstacles(): Obstacle[] {
  const count = Math.random() < 0.5 ? 3 : 4;
  // Mostly pillars on the ground, plus 1 floating block
  const floatingIndex = Math.floor(Math.random() * count);
  const startX = 185;
  const span = 430;
  const slotW = span / count;
  const obstacles: Obstacle[] = [];

  for (let i = 0; i < count; i++) {
    const isFloating = i === floatingIndex;
    const w = isFloating ? Math.round(randRange(48, 68)) : Math.round(randRange(32, 44));
    const slotCenter = startX + (i + 0.5) * slotW;
    const x = Math.round(clamp(slotCenter - w / 2 + randRange(-18, 18), startX + i * slotW + 6, startX + (i + 1) * slotW - w - 6));

    if (isFloating) {
      const h = Math.round(randRange(28, 42));
      const y = Math.round(randRange(112, 205));
      obstacles.push({
        id: i + 1,
        x,
        y,
        w,
        h,
        kind: 'floating',
        seed: Math.random() * 1000,
      });
    } else {
      const h = Math.round(randRange(70, 165));
      const groundY = Math.min(getTerrainY(x + 2), getTerrainY(x + w - 2));
      const y = Math.round(groundY - h);
      obstacles.push({
        id: i + 1,
        x,
        y,
        w,
        h: h + 16, // Extend slightly underground visually & physically
        kind: 'pillar',
        seed: Math.random() * 1000,
      });
    }
  }

  return obstacles;
}

function rollWind(): number {
  // Integer wind from -10 to +10
  return Math.floor(Math.random() * 21) - 10;
}

function createInitialPlayers(): [PlayerState, PlayerState] {
  return [
    {
      id: 0,
      name: 'Him',
      avatar: '🐱',
      color: '#e11d48',
      darkColor: '#9d174d',
      x: P1_X,
      hp: 100,
      cupidLeft: 2,
      lovestruck: false,
      expression: 'idle',
      exprTimer: 0,
      shots: 0,
      hits: 0,
      headshots: 0,
    },
    {
      id: 1,
      name: 'Her',
      avatar: '🦁',
      color: '#be185d',
      darkColor: '#831843',
      x: P2_X,
      hp: 100,
      cupidLeft: 2,
      lovestruck: false,
      expression: 'idle',
      exprTimer: 0,
      shots: 0,
      hits: 0,
      headshots: 0,
    },
  ];
}

function getArcherHitboxes(x: number) {
  const feetY = getTerrainY(x);
  return {
    feetY,
    head: { cx: x, cy: feetY - 49, r: 10.5 },
    body: { x: x - 11, y: feetY - 39, w: 22, h: 39 },
    bowCenter: { x, y: feetY - 33 },
  };
}

function pointInRect(px: number, py: number, rx: number, ry: number, rw: number, rh: number): boolean {
  return px >= rx && px <= rx + rw && py >= ry && py <= ry + rh;
}

function pointInCircle(px: number, py: number, cx: number, cy: number, r: number): boolean {
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

// Lightweight Web Audio synth SFX (zero external network assets)
class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    if (this.muted) return;
    const ctx = this.ensureCtx();
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
  }

  playShoot(isCupid: boolean) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isCupid ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isCupid ? 520 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(isCupid ? 880 : 95, now + 0.14);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playHit(isHeadshot: boolean) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isHeadshot ? 'sawtooth' : 'square';
    osc.frequency.setValueAtTime(isHeadshot ? 340 : 180, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + (isHeadshot ? 0.28 : 0.16));
    gain.gain.setValueAtTime(isHeadshot ? 0.22 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isHeadshot ? 0.3 : 0.18));
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  playCupidHit() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const now = ctx.currentTime + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    });
  }

  playThud() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.1);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playLaugh() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const pitches = [620, 560, 510, 460, 540];
    pitches.forEach((baseFreq, idx) => {
      const start = ctx.currentTime + 0.08 + idx * 0.095;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, start);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, start + 0.035);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.85, start + 0.075);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.13, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.08);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.085);
    });
  }

  playCry() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now + 0.08);
    osc.frequency.linearRampToValueAtTime(340, now + 0.42);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + 0.08);
    osc.stop(now + 0.46);
  }

  playWin() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, idx) => {
      const now = ctx.currentTime + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.42);
    });
  }
}

function parseArcheryRow(value: unknown): { state: SharedArcheryState; revision: number } | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (!row.state || typeof row.state !== 'object') return null;
  const raw = row.state as Record<string, unknown>;
  if (raw.initialized !== true || !Array.isArray(raw.players) || raw.players.length !== 2) return null;
  if ((raw.activePlayer !== 0 && raw.activePlayer !== 1) || (raw.phase !== 'AIMING' && raw.phase !== 'GAME_OVER')) return null;
  if (!Array.isArray(raw.obstacles) || !Array.isArray(raw.stuckArrows)) return null;
  const players = raw.players as PlayerState[];
  if (players.some((player, index) => !player || player.id !== index || typeof player.hp !== 'number' || typeof player.name !== 'string')) return null;
  return {
    state: {
      initialized: true,
      players: players.map((player) => ({ ...player, expression: player.expression === 'cry' || player.expression === 'laugh' ? player.expression : 'idle', exprTimer: Number.isFinite(Number(player.exprTimer)) ? Number(player.exprTimer) : 0 })) as [PlayerState, PlayerState],
      activePlayer: raw.activePlayer,
      phase: raw.phase,
      wind: Number.isFinite(Number(raw.wind)) ? Number(raw.wind) : 0,
      cupidArmed: false,
      obstacles: raw.obstacles as Obstacle[],
      stuckArrows: raw.stuckArrows as StuckArrow[],
    },
    revision: Number(row.revision ?? 0),
  };
}

interface CharacterDrawConfig {
  id: 0 | 1;
  role: 'boy' | 'girl';
  color: string; // e.g. '#ef4444' (boy) or '#3b82f6' (girl)
  x: number;
  feetY: number;
  expression: ArcherExpression;
  lovestruck?: boolean;
}

function drawCartoonArcher(
  ctx: CanvasRenderingContext2D,
  player: CharacterDrawConfig,
  time: number,
  aimAngle: number | null = null,
  powerRatio = 0
) {
  const facing = player.id === 0 ? 1 : -1;
  const isGirl = player.role === 'girl';
  const expr: ArcherExpression = player.lovestruck ? 'idle' : player.expression;

  const breath = Math.sin(time * 3.4 + player.id * 2) * 1.4;
  const laughBounce = expr === 'laugh' ? Math.abs(Math.sin(time * 22)) * 4.5 : 0;
  const cryShake = expr === 'cry' ? Math.sin(time * 42) * 1.8 : 0;

  const cx = player.x + cryShake;
  const feetY = player.feetY;
  const hipY = feetY - 15 - laughBounce + breath * 0.4;
  const shoulderY = feetY - 33 - laughBounce + breath;
  const headY = feetY - 46 - laughBounce + breath;

  ctx.save();

  // Ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
  ctx.beginPath();
  ctx.ellipse(player.x, feetY + 2, 18, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Quiver
  ctx.save();
  ctx.translate(cx - facing * 9, shoulderY + 6);
  ctx.rotate(-facing * 0.32);
  ctx.fillStyle = '#92400e';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-4, -9, 8, 17, 3);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Legs & boots
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 5, hipY);
  ctx.lineTo(cx - 7, feetY - 3);
  ctx.moveTo(cx + 5, hipY);
  ctx.lineTo(cx + 7, feetY - 3);
  ctx.stroke();

  ctx.fillStyle = isGirl ? '#ec4899' : '#78350f';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(cx - 7, feetY - 2, 5.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx + 7, feetY - 2, 5.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tunic / Dress + Belt
  ctx.fillStyle = player.color;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  if (isGirl) {
    ctx.moveTo(cx - 8, shoulderY);
    ctx.lineTo(cx + 8, shoulderY);
    ctx.lineTo(cx + 12, hipY + 3);
    ctx.lineTo(cx - 12, hipY + 3);
    ctx.closePath();
  } else {
    ctx.roundRect(cx - 9, shoulderY, 18, hipY - shoulderY + 2, 5);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#451a03';
  ctx.fillRect(cx - 9, hipY - 5, 18, 3.5);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(cx - 2.5, hipY - 5.5, 5, 4.5);

  // Girl's bouncy pigtail + bow
  if (isGirl) {
    const bounce = Math.sin(time * 6 + 1) * 2.5 - laughBounce * 0.4;
    ctx.fillStyle = '#92400e';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx - facing * 13, headY + 2 + bounce, 5.5, 8.5, facing * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.arc(cx - facing * 10, headY - 4 + bounce * 0.5, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head + cheeks
  ctx.fillStyle = '#fde68a';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, headY, 12.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isGirl ? 'rgba(244, 114, 182, 0.45)' : 'rgba(248, 113, 113, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx + facing * 6.5, headY + 3.2, 3.2, 2, 0, 0, Math.PI * 2);
  ctx.ellipse(cx - facing * 3.5, headY + 3.2, 2.6, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair & headwear
  if (isGirl) {
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.arc(cx, headY - 3, 12, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();

    ctx.fillStyle = '#3b82f6';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(cx - 12, headY - 9.5, 24, 4.5, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.arc(cx - facing * 6, headY - 12, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(cx - facing * 6, headY - 12, 1.6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#c2410c';
    ctx.beginPath();
    ctx.moveTo(cx + facing * 4, headY - 10);
    ctx.lineTo(cx + facing * 10, headY - 14);
    ctx.lineTo(cx + facing * 7, headY - 7);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 13, headY - 6);
    ctx.quadraticCurveTo(cx - 2, headY - 21, cx + 13, headY - 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const featherWobble = Math.sin(time * 7) * 1.5;
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - facing * 5, headY - 13);
    ctx.quadraticCurveTo(cx - facing * 13, headY - 22 + featherWobble, cx - facing * 16, headY - 18 + featherWobble);
    ctx.stroke();
  }

  // Facial Expressions: Cry / Laugh / Idle
  const eye1X = cx + facing * 5.2;
  const eye2X = cx - facing * 1.6;
  const eyeY = headY - 1.5;

  if (expr === 'cry') {
    // Scrunched `> <` eyes
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(eye2X - 2.5, eyeY - 2.5);
    ctx.lineTo(eye2X + 1.5, eyeY);
    ctx.lineTo(eye2X - 2.5, eyeY + 2.5);
    ctx.moveTo(eye1X + 2.5, eyeY - 2.5);
    ctx.lineTo(eye1X - 1.5, eyeY);
    ctx.lineTo(eye1X + 2.5, eyeY + 2.5);
    ctx.stroke();

    // Animated waterfall tear streams
    const tearStream = Math.sin(time * 24) * 1.8;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(eye2X - 2, eyeY + 2);
    ctx.quadraticCurveTo(eye2X - 6, eyeY + 8, eye2X - 5, eyeY + 15 + tearStream);
    ctx.moveTo(eye1X + 2, eyeY + 2);
    ctx.quadraticCurveTo(eye1X + 6, eyeY + 8, eye1X + 5, eyeY + 15 - tearStream);
    ctx.stroke();

    // Wide wailing mouth
    ctx.fillStyle = '#991b1b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx + facing * 2, headY + 5.8, 4.2, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'laugh') {
    // Happy squinting `^ ^` eyes
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(eye2X, eyeY + 1, 2.6, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(eye1X, eyeY + 1, 2.6, Math.PI, Math.PI * 2);
    ctx.stroke();

    // Wide laughing D-mouth + tongue
    ctx.fillStyle = '#991b1b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx + facing * 2, headY + 3.5, 4.6, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(cx + facing * 2, headY + 6.8, 2.2, Math.PI, Math.PI * 2);
    ctx.fill();
  } else {
    // Goofy asymmetric eyes + cheeky `:P` tongue
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(eye1X, eyeY, 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(eye2X, eyeY, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const pupilShift = aimAngle !== null ? -facing * 0.4 : facing * 0.8;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(eye1X + pupilShift, eyeY, 1.4, 0, Math.PI * 2);
    ctx.arc(eye2X - pupilShift * 0.5, eyeY, 1.3, 0, Math.PI * 2);
    ctx.fill();

    if (isGirl) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(eye1X + facing * 2, eyeY - 2.4);
      ctx.lineTo(eye1X + facing * 3.8, eyeY - 4);
      ctx.stroke();
    }

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(cx + facing * 2, headY + 3.5, 3.8, 0.15, Math.PI - 0.15);
    ctx.stroke();

    if (aimAngle !== null || isGirl) {
      ctx.fillStyle = '#fb7185';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx + facing * 4.2, headY + 6.4, 2.1, 0, Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Arms + Bow
  const drawAngle = aimAngle !== null ? aimAngle : facing === 1 ? -0.22 : Math.PI + 0.22;
  const pull = aimAngle !== null ? 5 + powerRatio * 13 : 3;
  const bowX = cx + Math.cos(drawAngle) * 15;
  const bowY = shoulderY + 6 + Math.sin(drawAngle) * 15;
  const stringPullX = bowX - Math.cos(drawAngle) * pull;
  const stringPullY = bowY - Math.sin(drawAngle) * pull;

  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, shoulderY + 5);
  ctx.lineTo(bowX, bowY);
  ctx.moveTo(cx, shoulderY + 5);
  ctx.lineTo(stringPullX, stringPullY);
  ctx.stroke();

  ctx.save();
  ctx.translate(bowX, bowY);
  ctx.rotate(drawAngle);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-2, -16);
  ctx.lineTo(-pull, 0);
  ctx.lineTo(-2, 16);
  ctx.stroke();
  ctx.strokeStyle = isGirl ? '#db2777' : '#92400e';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(-4, 0, 16.5, -Math.PI * 0.44, Math.PI * 0.44);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

export default function ArcheryGame() {
  const [muted, setMuted] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const toggleImmersive = useCallback(async () => {
    if (immersive) {
      if (document.fullscreenElement === rootRef.current) {
        await document.exitFullscreen().catch(() => undefined);
      }
      setImmersive(false);
      return;
    }

    setImmersive(true);
    try {
      await rootRef.current?.requestFullscreen?.();
    } catch {
      // Keep the in-app full-screen layout as a fallback (for iOS browsers).
    }
  }, [immersive]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement === rootRef.current) return;
      setImmersive(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) setImmersive(false);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // React UI state mirrored from game state
  const [players, setPlayers] = useState<[PlayerState, PlayerState]>(() => createInitialPlayers());
  const [activePlayer, setActivePlayer] = useState<0 | 1>(0);
  const [phase, setPhase] = useState<GamePhase>('AIMING');
  const [wind, setWind] = useState<number>(() => rollWind());
  const [cupidArmed, setCupidArmed] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [winner, setWinner] = useState<PlayerState | null>(null);
  const [syncReady, setSyncReady] = useState(!supabase);
  const [syncNotice, setSyncNotice] = useState(supabase ? 'Connecting to your shared duel…' : '');
  const [myRole, setMyRole] = useState<Player | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const soundRef = useRef<SoundEngine>(new SoundEngine());
  const turnTimerRef = useRef<number | null>(null);
  const myRoleRef = useRef<Player | null>(null);
  const latestRevisionRef = useRef(0);
  const archeryChannelRef = useRef<RealtimeChannel | null>(null);
  const realtimeConnectedRef = useRef(false);
  const remoteArrowRef = useRef<RemoteArrowFrame | null>(null);
  const activeShotIdRef = useRef<string | null>(null);
  const shotSequenceRef = useRef(0);
  const lastArrowBroadcastAtRef = useRef(0);

  // Mutable simulation state for smooth 60fps canvas loop without React re-render churn
  const simRef = useRef({
    players: createInitialPlayers(),
    activePlayer: 0 as 0 | 1,
    phase: 'AIMING' as GamePhase,
    wind: wind,
    cupidArmed: false,
    obstacles: generateObstacles(),
    activeArrow: null as ActiveArrow | null,
    stuckArrows: [] as StuckArrow[],
    particles: [] as Particle[],
    floatingTexts: [] as FloatingText[],
    shakeTime: 0,
    shakeMag: 0,
    time: 0,
    pointerRatioX: 0,
    drag: {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      currX: 0,
      currY: 0,
    } as DragState,
    clouds: [
      { x: 110, y: 68, scale: 1.0, speed: 9 },
      { x: 340, y: 46, scale: 0.78, speed: 6 },
      { x: 590, y: 82, scale: 1.12, speed: 11 },
      { x: 760, y: 55, scale: 0.72, speed: 7.5 },
    ] as Cloud[],
    windStreaks: Array.from({ length: 16 }, (_, i) => ({
      x: (i * 57) % LOGICAL_W,
      y: 35 + ((i * 43) % 255),
      len: 28 + (i % 4) * 14,
      speedMul: 0.75 + (i % 3) * 0.28,
      alpha: 0.18 + (i % 4) * 0.08,
    })) as WindStreak[],
  });

  // Keep initial React state wind synced with simRef on first mount
  useEffect(() => {
    simRef.current.wind = wind;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncUiFromSim = useCallback(() => {
    const s = simRef.current;
    setPlayers([{ ...s.players[0] }, { ...s.players[1] }]);
    setActivePlayer(s.activePlayer);
    setPhase(s.phase);
    setWind(s.wind);
    setCupidArmed(s.cupidArmed);
  }, []);

  const snapshotFromSim = useCallback((): SharedArcheryState => {
    const s = simRef.current;
    return {
      initialized: true,
      players: [{ ...s.players[0] }, { ...s.players[1] }],
      activePlayer: s.activePlayer,
      phase: s.phase === 'GAME_OVER' ? 'GAME_OVER' : 'AIMING',
      wind: s.wind,
      cupidArmed: false,
      obstacles: s.obstacles.map((obstacle) => ({ ...obstacle })),
      stuckArrows: s.stuckArrows.map((arrow) => ({ ...arrow })),
    };
  }, []);

  const applyArcheryRow = useCallback((value: unknown) => {
    const parsed = parseArcheryRow(value);
    if (!parsed || parsed.revision < latestRevisionRef.current) return;
    latestRevisionRef.current = parsed.revision;
    const s = simRef.current;
    s.players = parsed.state.players;
    s.activePlayer = parsed.state.activePlayer;
    s.phase = parsed.state.phase;
    s.wind = parsed.state.wind;
    s.cupidArmed = false;
    s.obstacles = parsed.state.obstacles;
    s.stuckArrows = parsed.state.stuckArrows;
    s.activeArrow = null;
    remoteArrowRef.current = null;
    activeShotIdRef.current = null;
    s.drag = { active: false, pointerId: null, startX: 0, startY: 0, currX: 0, currY: 0 };
    syncUiFromSim();
    const champ = parsed.state.phase === 'GAME_OVER' ? parsed.state.players.find((player) => player.hp > 0) ?? null : null;
    setWinner(champ ? { ...champ } : null);
    setStatusMsg(champ ? `${champ.name} wins the duel!` : `${parsed.state.players[parsed.state.activePlayer].name}'s turn — synced`);
    setSyncReady(true);
    setSyncNotice('Duel synced across both devices');
  }, [syncUiFromSim]);

  const broadcastArrowEvent = useCallback((event: 'arrow-flight' | 'arrow-resolved', payload: Record<string, unknown>) => {
    const channel = archeryChannelRef.current;
    if (!channel || !realtimeConnectedRef.current) return;
    void channel.send({ type: 'broadcast', event, payload });
  }, []);

  const persistArcheryState = useCallback(async (actor: Player) => {
    const maybeClient = supabase;
    if (!maybeClient) return;
    const client: NonNullable<typeof maybeClient> = maybeClient;
    const { data, error } = await client.rpc('save_pair_archery_turn', {
      p_actor: actor,
      p_expected_revision: latestRevisionRef.current,
      p_state: snapshotFromSim() as unknown as Json,
    });
    if (error) {
      setSyncNotice('This turn could not sync. Reload to get the latest game.');
      const latest = await client.rpc('ensure_pair_archery');
      if (!latest.error) applyArcheryRow(latest.data);
      return;
    }
    applyArcheryRow(data);
  }, [applyArcheryRow, snapshotFromSim, syncUiFromSim]);

  useEffect(() => {
    const maybeClient = supabase;
    if (!maybeClient) return;
    const client: NonNullable<typeof maybeClient> = maybeClient;
    let alive = true;
    const channel = client.channel('twoofus-archery-updates', { config: { private: true } })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pair_archery', filter: 'id=eq.true' }, (payload) => {
        if (alive) applyArcheryRow(payload.new);
      })
      .on('broadcast', { event: 'arrow-flight' }, ({ payload }) => {
        if (!alive || !payload || typeof payload !== 'object') return;
        const frame = payload as Record<string, unknown>;
        const shooter = frame.shooter;
        if ((shooter !== 0 && shooter !== 1) || myRoleRef.current === (shooter === 0 ? 'him' : 'her')) return;
        if (typeof frame.shotId !== 'string' || typeof frame.x !== 'number' || typeof frame.y !== 'number' || typeof frame.vx !== 'number' || typeof frame.vy !== 'number' || typeof frame.angle !== 'number') return;
        remoteArrowRef.current = {
          shotId: frame.shotId,
          shooter,
          x: frame.x,
          y: frame.y,
          vx: frame.vx,
          vy: frame.vy,
          angle: frame.angle,
          isCupid: frame.isCupid === true,
          receivedAt: performance.now(),
        };
      })
      .on('broadcast', { event: 'arrow-resolved' }, ({ payload }) => {
        if (!alive || !payload || typeof payload !== 'object') return;
        const event = payload as Record<string, unknown>;
        const shotId = event.shotId;
        if (typeof shotId === 'string' && remoteArrowRef.current?.shotId === shotId) remoteArrowRef.current = null;
        const expression = event.expression;
        const playerIndex = event.playerIndex;
        const shooter = event.shooter;
        if ((expression !== 'cry' && expression !== 'laugh') || (playerIndex !== 0 && playerIndex !== 1)) return;
        if ((shooter === 0 || shooter === 1) && myRoleRef.current === (shooter === 0 ? 'him' : 'her')) return;
        const reactingPlayer = simRef.current.players[playerIndex];
        reactingPlayer.expression = expression;
        reactingPlayer.exprTimer = expression === 'cry' ? 1.5 : 1.6;
        syncUiFromSim();
        if (expression === 'cry') soundRef.current.playCry();
        else soundRef.current.playLaugh();
      })
      .subscribe((status) => {
        realtimeConnectedRef.current = status === 'SUBSCRIBED';
      });
    archeryChannelRef.current = channel;

    async function load() {
      const [{ data: row, error }, { data: role }] = await Promise.all([
        client.rpc('ensure_pair_archery'),
        client.rpc('get_my_player'),
      ]);
      if (!alive) return;
      if (role === 'him' || role === 'her') {
        myRoleRef.current = role;
        setMyRole(role);
      }
      if (error) {
        setSyncNotice('Couldn’t connect to the shared duel. Refresh to try again.');
        return;
      }
      const rowState = row && typeof row === 'object' ? (row as Record<string, unknown>).state : null;
      const isInitialized = Boolean(rowState && typeof rowState === 'object' && (rowState as Record<string, unknown>).initialized === true);
      if (!isInitialized) {
        const s = simRef.current;
        s.activePlayer = Math.random() < 0.5 ? 0 : 1;
        s.phase = 'AIMING';
        const { data: initialized, error: initError } = await client.rpc('initialize_pair_archery', { p_state: snapshotFromSim() as unknown as Json });
        if (!alive) return;
        if (initError) { setSyncNotice('Couldn’t start the shared duel. Refresh to try again.'); return; }
        applyArcheryRow(initialized);
        return;
      }
      if (!parseArcheryRow(row)) {
        setSyncNotice('Couldn’t load the shared duel. Refresh to try again.');
        return;
      }
      applyArcheryRow(row);
    }
    void load();
    return () => { alive = false; realtimeConnectedRef.current = false; archeryChannelRef.current = null; remoteArrowRef.current = null; void client.removeChannel(channel); };
  }, [applyArcheryRow, snapshotFromSim]);

  const toggleMute = () => {
    const next = !muted;
    soundRef.current.muted = next;
    if (!next) soundRef.current.unlock();
    setMuted(next);
  };

  const toggleCupid = () => {
    const s = simRef.current;
    if (s.phase !== 'AIMING' || !syncReady || (supabase && myRoleRef.current !== (s.activePlayer === 0 ? 'him' : 'her'))) return;
    if (s.players[s.activePlayer].cupidLeft <= 0) return;
    s.cupidArmed = !s.cupidArmed;
    setCupidArmed(s.cupidArmed);
  };

  const spawnBurst = (
    x: number,
    y: number,
    count: number,
    kind: Particle['kind'],
    colors: string[],
    speedMin: number,
    speedMax: number
  ) => {
    const s = simRef.current;
    for (let i = 0; i < count; i++) {
      const ang = randRange(0, Math.PI * 2);
      const spd = randRange(speedMin, speedMax);
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (kind === 'heart' ? 40 : 60),
        size: kind === 'heart' ? randRange(7, 11) : randRange(2.5, 5),
        life: 0,
        maxLife: randRange(0.45, 0.95),
        color: colors[Math.floor(Math.random() * colors.length)],
        kind,
        rot: randRange(-0.5, 0.5),
        vRot: randRange(-4, 4),
      });
    }
  };

  const spawnConfetti = () => {
    const s = simRef.current;
    const palette = ['#ef4444', '#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6'];
    for (let i = 0; i < 95; i++) {
      s.particles.push({
        x: randRange(60, LOGICAL_W - 60),
        y: randRange(-40, 80),
        vx: randRange(-140, 140),
        vy: randRange(40, 200),
        size: randRange(5, 9),
        life: 0,
        maxLife: randRange(2.2, 3.8),
        color: palette[i % palette.length],
        kind: 'confetti',
        rot: randRange(0, Math.PI * 2),
        vRot: randRange(-7, 7),
      });
    }
  };

  const addFloatingText = (
    x: number,
    y: number,
    text: string,
    color: string,
    size = 20,
    stroke = '#0f172a'
  ) => {
    simRef.current.floatingTexts.push({
      x,
      y,
      vy: -36,
      text,
      color,
      stroke,
      size,
      life: 0,
      maxLife: 1.35,
    });
  };

  const advanceTurnAfterDelay = useCallback(
    (delayMs: number) => {
      if (turnTimerRef.current !== null) {
        window.clearTimeout(turnTimerRef.current);
      }
      turnTimerRef.current = window.setTimeout(() => {
        const s = simRef.current;
        if (s.phase === 'GAME_OVER') return;
        const actor: Player = s.activePlayer === 0 ? 'him' : 'her';

        const nextCandidate: 0 | 1 = s.activePlayer === 0 ? 1 : 0;
        const nextWind = rollWind();
        s.wind = nextWind;
        s.cupidArmed = false;

        if (s.players[nextCandidate].lovestruck) {
          // Consume the lovestruck skip; activePlayer stays the same
          s.players[nextCandidate].lovestruck = false;
          s.phase = 'AIMING';
          const skippedName = s.players[nextCandidate].name;
          const shooterName = s.players[s.activePlayer].name;
          setStatusMsg(`${skippedName} is lovestruck and skips a turn! ${shooterName} shoots again.`);
        } else {
          s.activePlayer = nextCandidate;
          s.phase = 'AIMING';
          const currName = s.players[s.activePlayer].name;
          setStatusMsg(`${currName}'s turn`);
        }
        syncUiFromSim();
        if (myRoleRef.current === actor) void persistArcheryState(actor);
      }, delayMs);
    },
    [persistArcheryState, syncUiFromSim]
  );

  const restartGame = useCallback(() => {
    if (turnTimerRef.current !== null) {
      window.clearTimeout(turnTimerRef.current);
      turnTimerRef.current = null;
    }
    const s = simRef.current;
    s.players = createInitialPlayers();
    s.activePlayer = Math.random() < 0.5 ? 0 : 1;
    s.phase = 'AIMING';
    s.wind = rollWind();
    s.cupidArmed = false;
    s.obstacles = generateObstacles();
    s.activeArrow = null;
    remoteArrowRef.current = null;
    activeShotIdRef.current = null;
    s.stuckArrows = [];
    s.particles = [];
    s.floatingTexts = [];
    s.shakeTime = 0;
    s.shakeMag = 0;
    s.drag = { active: false, pointerId: null, startX: 0, startY: 0, currX: 0, currY: 0 };

    setWinner(null);
    setStatusMsg('New duel! Drag anywhere on the arena to aim and release to shoot.');
    syncUiFromSim();
    const maybeClient = supabase;
    if (maybeClient) {
      const client: NonNullable<typeof maybeClient> = maybeClient;
      setSyncReady(false);
      setSyncNotice('Starting a new shared duel…');
      void client.rpc('reset_pair_archery', { p_state: snapshotFromSim() as unknown as Json }).then(async ({ data, error }) => {
        if (error) {
          setSyncNotice('Couldn’t restart the shared duel. Reloading the current game…');
          const latest = await client.rpc('ensure_pair_archery');
          if (!latest.error) applyArcheryRow(latest.data);
          else setSyncReady(true);
        } else applyArcheryRow(data);
      });
    }
  }, [applyArcheryRow, snapshotFromSim, syncUiFromSim]);

  useEffect(() => {
    return () => {
      if (turnTimerRef.current !== null) {
        window.clearTimeout(turnTimerRef.current);
      }
    };
  }, []);

  // Convert client pointer position to 800x450 logical canvas coordinates
  const toLogicalCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * LOGICAL_W;
    const y = ((clientY - rect.top) / rect.height) * LOGICAL_H;
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    soundRef.current.unlock();
    const s = simRef.current;
    if (s.phase !== 'AIMING' || !syncReady || (supabase && myRoleRef.current !== (s.activePlayer === 0 ? 'him' : 'her'))) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const pt = toLogicalCoords(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    s.drag = {
      active: true,
      pointerId: e.pointerId,
      startX: pt.x,
      startY: pt.y,
      currX: pt.x,
      currY: pt.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toLogicalCoords(e.clientX, e.clientY);
    const s = simRef.current;
    s.pointerRatioX = clamp((pt.x / LOGICAL_W) * 2 - 1, -1, 1);

    if (!s.drag.active || s.drag.pointerId !== e.pointerId) return;
    s.drag.currX = pt.x;
    s.drag.currY = pt.y;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = simRef.current;
    if (!s.drag.active || s.drag.pointerId !== e.pointerId) return;

    const pt = toLogicalCoords(e.clientX, e.clientY);
    s.drag.currX = pt.x;
    s.drag.currY = pt.y;
    const dx = s.drag.startX - s.drag.currX;
    const dy = s.drag.startY - s.drag.currY;
    const dragLen = Math.hypot(dx, dy);

    s.drag.active = false;
    s.drag.pointerId = null;

    if (s.phase !== 'AIMING' || dragLen < MIN_DRAG) {
      return;
    }

    const powerRatio = clamp(dragLen / MAX_DRAG, 0.08, 1);
    const angle = Math.atan2(dy, dx);
    const speed = MIN_SPEED + powerRatio * (MAX_SPEED - MIN_SPEED);
    const shooter = s.players[s.activePlayer];
    const hb = getArcherHitboxes(shooter.x);

    const isCupid = s.cupidArmed && shooter.cupidLeft > 0;
    if (isCupid) {
      shooter.cupidLeft -= 1;
    }
    shooter.shots += 1;
    s.cupidArmed = false;

    const launchX = hb.bowCenter.x + Math.cos(angle) * 16;
    const launchY = hb.bowCenter.y + Math.sin(angle) * 16;

    s.activeArrow = {
      x: launchX,
      y: launchY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle,
      isCupid,
      powerRatio,
      shooter: s.activePlayer,
      heartSpawnAccum: 0,
    };
    const shotId = `${Date.now()}-${s.activePlayer}-${++shotSequenceRef.current}`;
    activeShotIdRef.current = shotId;
    lastArrowBroadcastAtRef.current = 0;
    broadcastArrowEvent('arrow-flight', { shotId, ...s.activeArrow });
    s.phase = 'FLYING';
    soundRef.current.playShoot(isCupid);
    setStatusMsg(isCupid ? `${shooter.name} fired a Cupid arrow! 💘` : `${shooter.name} loosed an arrow!`);
    syncUiFromSim();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = simRef.current;
    if (s.drag.pointerId === e.pointerId) {
      s.drag.active = false;
      s.drag.pointerId = null;
    }
  };

  // Main 60fps simulation & render loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const stepSimulation = (dt: number) => {
      const s = simRef.current;
      s.time += dt;
      for (const player of s.players) {
        if (player.exprTimer > 0) {
          player.exprTimer = Math.max(0, player.exprTimer - dt);
          if (player.exprTimer === 0) player.expression = 'idle';
        }
      }

      if (s.shakeTime > 0) {
        s.shakeTime = Math.max(0, s.shakeTime - dt);
      }

      // Drifting clouds
      for (const c of s.clouds) {
        c.x += (c.speed + s.wind * 1.1) * dt;
        if (c.x > LOGICAL_W + 90) c.x = -90;
        if (c.x < -90) c.x = LOGICAL_W + 90;
      }

      // Wind streaks
      if (s.wind !== 0) {
        const windDir = Math.sign(s.wind);
        const windSpd = (38 + Math.abs(s.wind) * 18) * windDir;
        for (const ws of s.windStreaks) {
          ws.x += windSpd * ws.speedMul * dt;
          if (windDir > 0 && ws.x > LOGICAL_W + ws.len) ws.x = -ws.len;
          if (windDir < 0 && ws.x < -ws.len) ws.x = LOGICAL_W + ws.len;
        }
      }

      // Particles
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          s.particles.splice(i, 1);
          continue;
        }
        if (p.kind === 'heart') {
          p.vy -= 28 * dt; // gently float up
          p.vx += s.wind * 2 * dt;
        } else if (p.kind === 'confetti') {
          p.vy += 120 * dt;
          p.vx += Math.sin(s.time * 6 + i) * 35 * dt;
        } else {
          p.vy += 420 * dt;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
      }

      // Floating texts
      for (let i = s.floatingTexts.length - 1; i >= 0; i--) {
        const ft = s.floatingTexts[i];
        ft.life += dt;
        ft.y += ft.vy * dt;
        ft.vy *= 0.96;
        if (ft.life >= ft.maxLife) {
          s.floatingTexts.splice(i, 1);
        }
      }

      // Active arrow sub-stepped flight physics. Broadcast positions so the other
      // device can render the same projectile without running a second damage simulation.
      if (s.phase === 'FLYING' && s.activeArrow) {
        const arrow = s.activeArrow;
        const shooterRole: Player = arrow.shooter === 0 ? 'him' : 'her';
        const now = performance.now();
        if (myRoleRef.current === shooterRole && now - lastArrowBroadcastAtRef.current >= 55) {
          const shotId = activeShotIdRef.current;
          if (shotId) broadcastArrowEvent('arrow-flight', { shotId, shooter: arrow.shooter, x: arrow.x, y: arrow.y, vx: arrow.vx, vy: arrow.vy, angle: arrow.angle, isCupid: arrow.isCupid });
          lastArrowBroadcastAtRef.current = now;
        }
        const finishArrowBroadcast = (expression?: ArcherExpression, playerIndex?: 0 | 1) => {
          const shotId = activeShotIdRef.current;
          if (shotId && myRoleRef.current === shooterRole) {
            broadcastArrowEvent('arrow-resolved', { shotId, shooter: arrow.shooter, expression, playerIndex });
          }
          activeShotIdRef.current = null;
        };
        const makeOpponentLaugh = () => {
          const opponentIndex: 0 | 1 = arrow.shooter === 0 ? 1 : 0;
          const opponent = s.players[opponentIndex];
          opponent.expression = 'laugh';
          opponent.exprTimer = 1.6;
          soundRef.current.playLaugh();
          finishArrowBroadcast('laugh', opponentIndex);
        };
        const opponentIdx: 0 | 1 = arrow.shooter === 0 ? 1 : 0;
        const opponent = s.players[opponentIdx];
        const oppHb = getArcherHitboxes(opponent.x);

        if (arrow.isCupid) {
          arrow.heartSpawnAccum += dt;
          if (arrow.heartSpawnAccum >= 0.045) {
            arrow.heartSpawnAccum = 0;
            s.particles.push({
              x: arrow.x - Math.cos(arrow.angle) * 8,
              y: arrow.y - Math.sin(arrow.angle) * 8,
              vx: randRange(-18, 18),
              vy: randRange(-35, -10),
              size: randRange(7, 10),
              life: 0,
              maxLife: 0.75,
              color: Math.random() < 0.5 ? '#ec4899' : '#fb7185',
              kind: 'heart',
              rot: randRange(-0.25, 0.25),
              vRot: randRange(-1.5, 1.5),
            });
          }
        }

        const sdt = dt / SUBSTEPS;
        let resolved = false;

        for (let step = 0; step < SUBSTEPS; step++) {
          arrow.vx += s.wind * WIND_ACCEL * sdt;
          arrow.vy += GRAVITY * sdt;
          arrow.x += arrow.vx * sdt;
          arrow.y += arrow.vy * sdt;
          arrow.angle = Math.atan2(arrow.vy, arrow.vx);

          // Tip position of the arrow for accurate hit detection
          const tipX = arrow.x + Math.cos(arrow.angle) * 10;
          const tipY = arrow.y + Math.sin(arrow.angle) * 10;

          // 1. Check Headshot (circle hitbox)
          const hitHead =
            pointInCircle(tipX, tipY, oppHb.head.cx, oppHb.head.cy, oppHb.head.r) ||
            pointInCircle(arrow.x, arrow.y, oppHb.head.cx, oppHb.head.cy, oppHb.head.r);

          // 2. Check Body hit (rectangle hitbox)
          const hitBody =
            !hitHead &&
            (pointInRect(tipX, tipY, oppHb.body.x, oppHb.body.y, oppHb.body.w, oppHb.body.h) ||
              pointInRect(arrow.x, arrow.y, oppHb.body.x, oppHb.body.y, oppHb.body.w, oppHb.body.h));

          if (hitHead || hitBody) {
            resolved = true;
            s.activeArrow = null;

            if (arrow.isCupid) {
              finishArrowBroadcast();
              // Cupid hit: no damage, +10 HP, lovestruck skip turn
              opponent.hp = Math.min(100, opponent.hp + 10);
              opponent.lovestruck = true;
              s.players[arrow.shooter].hits += 1;

              soundRef.current.playCupidHit();
              spawnBurst(tipX, tipY, 18, 'heart', ['#ec4899', '#f43f5e', '#fb7185'], 45, 160);
              addFloatingText(opponent.x, oppHb.head.cy - 28, 'Lovestruck!', '#ec4899', 22, '#831843');
              addFloatingText(opponent.x, oppHb.head.cy - 8, '+10 HP', '#10b981', 16, '#064e3b');
              setStatusMsg(`💘 Direct hit! ${opponent.name} healed +10 HP and is lovestruck!`);
              s.phase = 'RESOLVING';
              syncUiFromSim();
              advanceTurnAfterDelay(900);
            } else {
              // Damage scales with shot power around base 50 (head) / 20 (body)
              opponent.expression = 'cry';
              opponent.exprTimer = 1.5;
              soundRef.current.playCry();
              finishArrowBroadcast('cry', opponentIdx);

              const baseDmg = hitHead ? 50 : 20;
              const powerScale = 0.65 + 0.55 * arrow.powerRatio;
              const dmg = Math.max(1, Math.round(baseDmg * powerScale));

              opponent.hp = Math.max(0, opponent.hp - dmg);
              s.players[arrow.shooter].hits += 1;
              if (hitHead) s.players[arrow.shooter].headshots += 1;

              soundRef.current.playHit(hitHead);
              spawnBurst(
                tipX,
                tipY,
                hitHead ? 28 : 16,
                'spark',
                hitHead ? ['#dc2626', '#ef4444', '#f97316', '#facc15'] : ['#dc2626', '#ef4444', '#fb7185'],
                70,
                hitHead ? 260 : 185
              );

              s.shakeMag = hitHead ? 11 : 5;
              s.shakeTime = hitHead ? 0.36 : 0.2;

              if (hitHead) {
                addFloatingText(opponent.x, oppHb.head.cy - 22, `HEADSHOT -${dmg}`, '#facc15', 22, '#7f1d1d');
                setStatusMsg(`🎯 HEADSHOT! ${opponent.name} took ${dmg} damage!`);
              } else {
                addFloatingText(opponent.x, oppHb.body.y - 10, `-${dmg}`, '#ef4444', 19, '#450a0a');
                setStatusMsg(`💥 Direct hit! ${opponent.name} took ${dmg} damage.`);
              }

              if (opponent.hp <= 0) {
                s.phase = 'GAME_OVER';
                const champ = s.players[arrow.shooter];
                soundRef.current.playWin();
                spawnConfetti();
                setWinner({ ...champ });
                setStatusMsg(`🏆 ${champ.name} wins the duel!`);
                syncUiFromSim();
                const actor: Player = arrow.shooter === 0 ? 'him' : 'her';
                if (myRoleRef.current === actor) void persistArcheryState(actor);
              } else {
                s.phase = 'RESOLVING';
                syncUiFromSim();
                advanceTurnAfterDelay(800);
              }
            }
            break;
          }

          // 3. Check Obstacle hit
          let hitObs = false;
          for (const obs of s.obstacles) {
            if (pointInRect(tipX, tipY, obs.x, obs.y, obs.w, obs.h)) {
              hitObs = true;
              break;
            }
          }
          if (hitObs) {
            resolved = true;
            makeOpponentLaugh();
            s.activeArrow = null;
            s.stuckArrows = [...s.stuckArrows.slice(-11), { x: tipX, y: tipY, angle: arrow.angle, isCupid: arrow.isCupid }];
            soundRef.current.playThud();
            spawnBurst(tipX, tipY, 10, 'dust', ['#94a3b8', '#cbd5e1', '#64748b'], 35, 115);
            addFloatingText(tipX, tipY - 14, 'Blocked!', '#e2e8f0', 15, '#1e293b');
            setStatusMsg(arrow.isCupid ? 'Cupid arrow hit a stone block!' : 'Shot blocked by stone!');
            s.phase = 'RESOLVING';
            syncUiFromSim();
            advanceTurnAfterDelay(650);
            break;
          }

          // 4. Check Terrain hit
          const terrY = getTerrainY(tipX);
          if (tipX >= 0 && tipX <= LOGICAL_W && tipY >= terrY) {
            resolved = true;
            makeOpponentLaugh();
            s.activeArrow = null;
            s.stuckArrows = [...s.stuckArrows.slice(-11), { x: tipX, y: terrY, angle: arrow.angle, isCupid: arrow.isCupid }];
            soundRef.current.playThud();
            spawnBurst(tipX, terrY, 9, 'dust', ['#4ade80', '#22c55e', '#92400e'], 30, 110);
            setStatusMsg(arrow.isCupid ? 'Cupid arrow missed into the grass!' : 'Missed! Arrow hit the ground.');
            s.phase = 'RESOLVING';
            syncUiFromSim();
            advanceTurnAfterDelay(650);
            break;
          }

          // 5. Out of bounds
          if (arrow.x < -50 || arrow.x > LOGICAL_W + 50 || arrow.y > LOGICAL_H + 50) {
            resolved = true;
            makeOpponentLaugh();
            s.activeArrow = null;
            setStatusMsg('Shot flew out of bounds!');
            s.phase = 'RESOLVING';
            syncUiFromSim();
            advanceTurnAfterDelay(550);
            break;
          }
        }

        if (resolved) {
          // Ensure no leftover drag
          s.drag.active = false;
        }
      }
    };

    const drawHeart = (ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = color;
      ctx.beginPath();
      const s = size * 0.5;
      ctx.moveTo(0, s * 0.45);
      ctx.bezierCurveTo(-s * 1.1, -s * 0.4, -s * 0.55, -s * 1.35, 0, -s * 0.55);
      ctx.bezierCurveTo(s * 0.55, -s * 1.35, s * 1.1, -s * 0.4, 0, s * 0.45);
      ctx.fill();
      ctx.restore();
    };

    const drawArrowGraphic = (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      angle: number,
      isCupid: boolean
    ) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      // Shaft
      ctx.strokeStyle = isCupid ? '#f43f5e' : '#78350f';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();

      // Fletching feathers
      ctx.strokeStyle = isCupid ? '#fbcfe8' : '#f8fafc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(-18, -3.5);
      ctx.moveTo(-14, 0);
      ctx.lineTo(-18, 3.5);
      ctx.moveTo(-10, 0);
      ctx.lineTo(-14, -3.5);
      ctx.moveTo(-10, 0);
      ctx.lineTo(-14, 3.5);
      ctx.stroke();

      // Tip
      if (isCupid) {
        ctx.save();
        ctx.translate(11, 0);
        ctx.rotate(Math.PI / 2);
        drawHeart(ctx, 0, 0, 10, '#ec4899');
        ctx.restore();
      } else {
        ctx.fillStyle = '#cbd5e1';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(15, 0);
        ctx.lineTo(7, -3.5);
        ctx.lineTo(9, 0);
        ctx.lineTo(7, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    };

    const drawCloud = (ctx: CanvasRenderingContext2D, x: number, y: number, scale: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.arc(18, -5, 22, 0, Math.PI * 2);
      ctx.arc(38, 0, 17, 0, Math.PI * 2);
      ctx.arc(19, 8, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawMountains = (
      ctx: CanvasRenderingContext2D,
      offsetX: number,
      baseY: number,
      color: string,
      peaks: Array<[number, number]>
    ) => {
      ctx.save();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-40, LOGICAL_H);
      for (const [px, py] of peaks) {
        ctx.lineTo(px + offsetX, baseY - py);
      }
      ctx.lineTo(LOGICAL_W + 40, LOGICAL_H);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawObstacle = (ctx: CanvasRenderingContext2D, obs: Obstacle) => {
      const { x, y, w, h, kind, seed } = obs;
      ctx.save();

      // Drop shadow for floating blocks
      if (kind === 'floating') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
        ctx.beginPath();
        ctx.roundRect(x + 4, y + 6, w, h, 6);
        ctx.fill();
      }

      // Main stone block
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, '#94a3b8');
      grad.addColorStop(0.55, '#64748b');
      grad.addColorStop(1, '#475569');
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();
      ctx.stroke();

      // Top/Left highlight bevel
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + h - 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.lineTo(x + w - 4, y + 4);
      ctx.stroke();

      // Stone seam / cracks
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
      ctx.lineWidth = 1.5;
      const rows = Math.max(1, Math.floor(h / 34));
      for (let r = 1; r <= rows; r++) {
        const ry = y + (h * r) / (rows + 1);
        ctx.beginPath();
        ctx.moveTo(x + 3, ry);
        ctx.lineTo(x + w * (0.45 + ((seed + r * 17) % 30) / 100), ry);
        ctx.stroke();
      }

      // Subtle moss cap on top of stone
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.roundRect(x + 2, y + 1, w - 4, 4, 2);
      ctx.fill();

      ctx.restore();
    };

    const drawArcher = (
      ctx: CanvasRenderingContext2D,
      player: PlayerState,
      isActive: boolean,
      aimAngle: number | null,
      powerRatio: number,
      isCupidArmed: boolean
    ) => {
      const s = simRef.current;
      const hb = getArcherHitboxes(player.x);

      if (isActive && s.phase === 'AIMING') {
        ctx.save();
        ctx.strokeStyle = player.color;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.45 + 0.25 * Math.sin(s.time * 5);
        ctx.beginPath();
        ctx.ellipse(player.x, hb.feetY + 2, 22, 6, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      drawCartoonArcher(ctx, {
        id: player.id,
        role: player.id === 0 ? 'boy' : 'girl',
        color: player.color,
        x: player.x,
        feetY: hb.feetY,
        expression: player.exprTimer > 0 ? player.expression : 'idle',
        lovestruck: player.lovestruck,
      }, s.time, aimAngle, powerRatio);

      if (aimAngle !== null) {
        const drawAngle = aimAngle;
        const pull = 5 + powerRatio * 13;
        const bowX = player.x + Math.cos(drawAngle) * 15;
        const bowY = hb.feetY - 27 + Math.sin(drawAngle) * 15;
        drawArrowGraphic(ctx, bowX - Math.cos(drawAngle) * (pull * 0.65), bowY - Math.sin(drawAngle) * (pull * 0.65), drawAngle, isCupidArmed);

        const barW = 54;
        const barH = 8;
        const barX = player.x - barW / 2;
        const barY = hb.feetY - 82;
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.beginPath();
        ctx.roundRect(barX - 2, barY - 2, barW + 4, barH + 4, 5);
        ctx.fill();
        ctx.fillStyle = powerRatio > 0.75 ? '#ef4444' : powerRatio > 0.45 ? '#f59e0b' : '#22c55e';
        ctx.beginPath();
        ctx.roundRect(barX, barY, Math.max(4, barW * powerRatio), barH, 3);
        ctx.fill();
        ctx.font = '700 11px "Lilita One", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3;
        const pctLabel = `${Math.round(powerRatio * 100)}%`;
        ctx.strokeText(pctLabel, player.x, barY - 5);
        ctx.fillText(pctLabel, player.x, barY - 5);
        ctx.restore();
      }

      if (player.lovestruck) {
        const bob = Math.sin(s.time * 5) * 3;
        ctx.font = '18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('😍', player.x, hb.feetY - 74 + bob);
      } else if (isActive && s.phase === 'AIMING' && aimAngle === null) {
        const bob = Math.sin(s.time * 5.2) * 4;
        const markerY = hb.feetY - 70 + bob;
        ctx.fillStyle = player.color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(player.x, markerY + 9);
        ctx.lineTo(player.x - 7, markerY - 2);
        ctx.lineTo(player.x + 7, markerY - 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    };

    const drawTrajectoryPreview = (
      ctx: CanvasRenderingContext2D,
      shooter: PlayerState,
      angle: number,
      powerRatio: number,
      isCupid: boolean
    ) => {
      const s = simRef.current;
      const hb = getArcherHitboxes(shooter.x);
      const speed = MIN_SPEED + powerRatio * (MAX_SPEED - MIN_SPEED);
      let x = hb.bowCenter.x + Math.cos(angle) * 16;
      let y = hb.bowCenter.y + Math.sin(angle) * 16;
      let vx = Math.cos(angle) * speed;
      let vy = Math.sin(angle) * speed;

      const simDt = 1 / 60;
      const sub = 4;
      const sdt = simDt / sub;
      const maxSteps = 95;
      const points: Array<{ x: number; y: number }> = [];
      let blockedAt: { x: number; y: number } | null = null;

      for (let f = 0; f < maxSteps; f++) {
        let hit = false;
        for (let k = 0; k < sub; k++) {
          vx += s.wind * WIND_ACCEL * sdt;
          vy += GRAVITY * sdt;
          x += vx * sdt;
          y += vy * sdt;

          if (x < 0 || x > LOGICAL_W || y > LOGICAL_H) {
            hit = true;
            break;
          }
          if (y >= getTerrainY(x)) {
            blockedAt = { x, y: getTerrainY(x) };
            hit = true;
            break;
          }
          for (const obs of s.obstacles) {
            if (pointInRect(x, y, obs.x, obs.y, obs.w, obs.h)) {
              blockedAt = { x, y };
              hit = true;
              break;
            }
          }
          if (hit) break;
        }
        if (hit) break;
        if (f % 3 === 0) {
          points.push({ x, y });
        }
      }

      ctx.save();
      for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        const alpha = Math.max(0.18, 0.9 - (i / points.length) * 0.7);
        ctx.fillStyle = isCupid
          ? `rgba(236, 72, 153, ${alpha})`
          : `rgba(255, 255, 255, ${alpha})`;
        ctx.strokeStyle = `rgba(15, 23, 42, ${alpha * 0.65})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.8, 3.6 - i * 0.05), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (blockedAt) {
        ctx.strokeStyle = isCupid ? '#ec4899' : '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(blockedAt.x, blockedAt.y, 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    };

    const renderScene = (ctx: CanvasRenderingContext2D) => {
      const s = simRef.current;

      ctx.save();
      // Screen shake
      if (s.shakeTime > 0) {
        const intensity = s.shakeMag * (s.shakeTime / 0.36);
        ctx.translate(randRange(-intensity, intensity), randRange(-intensity, intensity));
      }

      // 1. Sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
      skyGrad.addColorStop(0, '#f9a8d4');
      skyGrad.addColorStop(0.58, '#fce7f3');
      skyGrad.addColorStop(1, '#fff5f8');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // 2. Sun
      const sunX = 675;
      const sunY = 74;
      const sunGlow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 72);
      sunGlow.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
      sunGlow.addColorStop(0.45, 'rgba(253, 224, 71, 0.35)');
      sunGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 72, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(sunX, sunY, 24, 0, Math.PI * 2);
      ctx.fill();

      // 3. Far & Near Parallax Mountains
      const pShift = s.pointerRatioX;
      drawMountains(ctx, -pShift * 8, LOGICAL_H, '#7ea8be', [
        [0, 145],
        [95, 220],
        [205, 165],
        [330, 245],
        [455, 175],
        [585, 232],
        [700, 168],
        [840, 205],
      ]);
      drawMountains(ctx, -pShift * 16, LOGICAL_H, '#4d908e', [
        [-20, 110],
        [75, 168],
        [175, 120],
        [285, 185],
        [400, 135],
        [520, 178],
        [635, 118],
        [745, 162],
        [850, 120],
      ]);

      // 4. Drifting clouds
      for (const c of s.clouds) {
        drawCloud(ctx, c.x, c.y, c.scale);
      }

      // 5. Wind streaks
      if (s.wind !== 0) {
        ctx.save();
        ctx.lineCap = 'round';
        for (const ws of s.windStreaks) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${ws.alpha})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(ws.x, ws.y);
          ctx.lineTo(ws.x + ws.len, ws.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 6. Layered Dirt & Grassy Ground
      ctx.beginPath();
      ctx.moveTo(0, LOGICAL_H);
      for (let x = 0; x <= LOGICAL_W; x += 6) {
        ctx.lineTo(x, getTerrainY(x));
      }
      ctx.lineTo(LOGICAL_W, LOGICAL_H);
      ctx.closePath();

      const dirtGrad = ctx.createLinearGradient(0, 310, 0, LOGICAL_H);
      dirtGrad.addColorStop(0, '#92400e');
      dirtGrad.addColorStop(0.45, '#78350f');
      dirtGrad.addColorStop(1, '#451a03');
      ctx.fillStyle = dirtGrad;
      ctx.fill();

      // Lighter earth band
      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(180, 83, 9, 0.35)';
      ctx.beginPath();
      ctx.moveTo(0, LOGICAL_H);
      for (let x = 0; x <= LOGICAL_W; x += 8) {
        ctx.lineTo(x, getTerrainY(x) + 18 + Math.sin(x * 0.04) * 3);
      }
      ctx.lineTo(LOGICAL_W, LOGICAL_H);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Lush grassy surface rim
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 14;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let x = 0; x <= LOGICAL_W; x += 6) {
        const gy = getTerrainY(x) + 4;
        if (x === 0) ctx.moveTo(x, gy);
        else ctx.lineTo(x, gy);
      }
      ctx.stroke();

      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let x = 0; x <= LOGICAL_W; x += 6) {
        const gy = getTerrainY(x) + 0.5;
        if (x === 0) ctx.moveTo(x, gy);
        else ctx.lineTo(x, gy);
      }
      ctx.stroke();

      // 7. Stone Obstacles
      for (const obs of s.obstacles) {
        drawObstacle(ctx, obs);
      }

      // 8. Stuck Arrows
      for (const sa of s.stuckArrows) {
        drawArrowGraphic(ctx, sa.x, sa.y, sa.angle, sa.isCupid);
      }

      // Compute drag aim state if active
      let aimAngle: number | null = null;
      let aimPower = 0;
      if (s.drag.active && s.phase === 'AIMING') {
        const dx = s.drag.startX - s.drag.currX;
        const dy = s.drag.startY - s.drag.currY;
        const len = Math.hypot(dx, dy);
        if (len >= MIN_DRAG) {
          aimAngle = Math.atan2(dy, dx);
          aimPower = clamp(len / MAX_DRAG, 0.08, 1);
        }
      }

      // 9. Trajectory Preview (behind archers/active arrow)
      if (aimAngle !== null && s.phase === 'AIMING') {
        drawTrajectoryPreview(ctx, s.players[s.activePlayer], aimAngle, aimPower, s.cupidArmed);
      }

      // 10. Archers
      drawArcher(
        ctx,
        s.players[0],
        s.activePlayer === 0,
        s.activePlayer === 0 ? aimAngle : null,
        s.activePlayer === 0 ? aimPower : 0,
        s.activePlayer === 0 && s.cupidArmed
      );
      drawArcher(
        ctx,
        s.players[1],
        s.activePlayer === 1,
        s.activePlayer === 1 ? aimAngle : null,
        s.activePlayer === 1 ? aimPower : 0,
        s.activePlayer === 1 && s.cupidArmed
      );

      // 11. Active Flying Arrow
      if (s.activeArrow) {
        drawArrowGraphic(
          ctx,
          s.activeArrow.x,
          s.activeArrow.y,
          s.activeArrow.angle,
          s.activeArrow.isCupid
        );
      }
      const remoteArrow = remoteArrowRef.current;
      if (remoteArrow) {
        const elapsed = Math.min(0.12, Math.max(0, (performance.now() - remoteArrow.receivedAt) / 1000));
        const windAccel = s.wind * WIND_ACCEL;
        const x = remoteArrow.x + remoteArrow.vx * elapsed + 0.5 * windAccel * elapsed * elapsed;
        const y = remoteArrow.y + remoteArrow.vy * elapsed + 0.5 * GRAVITY * elapsed * elapsed;
        const vx = remoteArrow.vx + windAccel * elapsed;
        const vy = remoteArrow.vy + GRAVITY * elapsed;
        drawArrowGraphic(ctx, x, y, Math.atan2(vy, vx), remoteArrow.isCupid);
      }

      // 12. Subtle slingshot pull handle where user pressed
      if (s.drag.active && s.phase === 'AIMING') {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(s.drag.startX, s.drag.startY);
        ctx.lineTo(s.drag.currX, s.drag.currY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(s.drag.startX, s.drag.startY, 7, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = s.cupidArmed ? 'rgba(236, 72, 153, 0.7)' : 'rgba(255, 255, 255, 0.75)';
        ctx.beginPath();
        ctx.arc(s.drag.currX, s.drag.currY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 13. Particles
      for (const p of s.particles) {
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        if (p.kind === 'heart') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          drawHeart(ctx, 0, 0, p.size, p.color);
        } else if (p.kind === 'confetti') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 14. Floating Damage / Lovestruck Popups
      for (const ft of s.floatingTexts) {
        const alpha = ft.life < 0.8 ? 1 : Math.max(0, 1 - (ft.life - 0.8) / (ft.maxLife - 0.8));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${ft.size}px "Lilita One", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4.5;
        ctx.strokeStyle = ft.stroke;
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      stepSimulation(dt);

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const targetW = LOGICAL_W * dpr;
        const targetH = LOGICAL_H * dpr;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderScene(ctx);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [advanceTurnAfterDelay, broadcastArrowEvent, persistArcheryState, syncUiFromSim]);

  const activePlayerObj = players[activePlayer];
  const windStrength = Math.abs(wind);
  const windLabel = wind === 0 ? 'Calm' : `${wind > 0 ? '→' : '←'} ${windStrength}`;

  return (
    <div
      ref={rootRef}
      className={`archery-replacement${immersive ? ' archery-immersive' : ''}`}
    >
      <div className="archery-shell max-w-5xl mx-auto flex flex-col gap-3 sm:gap-4">
        {/* Header Bar */}
        <header className="archery-header flex items-center justify-between gap-2 sm:gap-4">
          <div className="archery-title-block">
            <span className="archery-eyebrow">A LITTLE FRIENDLY RIVALRY</span>
            <h1 className="font-display select-none whitespace-nowrap">Archery Duel <span aria-hidden="true">♡</span></h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleImmersive}
              aria-label={immersive ? 'Exit full screen' : 'Play full screen'}
              aria-pressed={immersive}
              className="archery-icon-button"
            >
              {immersive ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{immersive ? 'Exit' : ''}</span>
            </button>

            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="archery-icon-button"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{muted ? 'Muted' : ''}</span>
            </button>

          </div>
        </header>

        {/* HUD above canvas */}
        <section aria-label="Match HUD" className="archery-hud">
          {/* Player 1 Card */}
          <div
            className={`archery-player-card archery-player-one ${
              activePlayer === 0 && phase !== 'GAME_OVER'
                ? 'is-active'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="archery-avatar leading-none select-none" aria-hidden="true">
                  {players[0].avatar}
                </span>
                <div className="min-w-0">
                  <div className="font-display leading-tight truncate">
                    {players[0].name}
                  </div>
                  <div className="archery-love-count flex items-center gap-1.5">
                    <span>💘 ×{players[0].cupidLeft}</span>
                    {players[0].lovestruck && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-pink-700 font-medium">Lovestruck 😍</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="archery-hp font-display tabular-nums shrink-0">
                {players[0].hp} <span>HP</span>
              </div>
            </div>
            <div className="archery-health-track">
              <div
                className="h-full bg-gradient-to-r from-rose-600 to-rose-400 transition-all duration-300"
                style={{ width: `${players[0].hp}%` }}
              />
            </div>
          </div>

          {/* Player 2 Card */}
          <div
            className={`archery-player-card archery-player-two ${
              activePlayer === 1 && phase !== 'GAME_OVER'
                ? 'is-active'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="archery-avatar leading-none select-none" aria-hidden="true">
                  {players[1].avatar}
                </span>
                <div className="min-w-0">
                  <div className="font-display leading-tight truncate">
                    {players[1].name}
                  </div>
                  <div className="archery-love-count flex items-center gap-1.5">
                    <span>💘 ×{players[1].cupidLeft}</span>
                    {players[1].lovestruck && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-pink-700 font-medium">Lovestruck 😍</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="archery-hp font-display tabular-nums shrink-0">
                {players[1].hp} <span>HP</span>
              </div>
            </div>
            <div className="archery-health-track">
              <div
                className="h-full bg-gradient-to-r from-fuchsia-700 to-pink-400 transition-all duration-300"
                style={{ width: `${players[1].hp}%` }}
              />
            </div>
          </div>
        </section>

        {/* Status Message & Action Controls */}
        <div className="archery-actions">
          <p className="archery-status-copy">
            {statusMsg || (syncReady ? `${players[activePlayer].name}'s turn` : 'Connecting to shared duel…')}
          </p>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleCupid}
              disabled={!syncReady || (supabase && myRole !== (activePlayer === 0 ? 'him' : 'her')) || phase !== 'AIMING' || activePlayerObj.cupidLeft <= 0}
              className={`archery-cupid-button ${
                cupidArmed
                  ? 'is-armed'
                  : ''
              }`}
            >
              <span aria-hidden="true">💘</span>
              <span>
                {cupidArmed ? 'Cupid Armed' : 'Cupid'} ({activePlayerObj.cupidLeft})
              </span>
            </button>

            <button
              type="button"
              onClick={restartGame}
              disabled={!syncReady}
              className="archery-restart-button"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Restart</span>
            </button>
          </div>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{syncNotice}</p>

        {/* Canvas Arena */}
        <div className="archery-arena">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            style={{ touchAction: 'none' }}
            className="block w-full h-full cursor-crosshair"
          />

          <div className="archery-wind"><span>💨</span><strong>{windLabel}</strong></div>

          {/* Turn Banner */}
          {/* {phase !== 'GAME_OVER' && (
            <div
              key={turnBanner.key}
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 animate-turn-banner"
            >
              <div
                className={`font-display text-s px-1 py-1 sm:px-4 sm:py-2 rounded-xl shadow-md border whitespace-nowrap ${
                  turnBanner.color === 'red'
                    ? 'bg-cyan-600 text-white border-rose-300'
                    : 'bg-pink-400 text-white border-fuchsia-300'
                }`}
              >
                {turnBanner.text}
              </div>
            </div>
          )} */}

          {/* Victory Modal */}
          {winner && phase === 'GAME_OVER' && (
            <div className="archery-victory-backdrop">
              <div className="animate-modal-enter archery-victory-card">
                <div className="text-5xl leading-none" aria-hidden="true">
                  🏆
                </div>
                <h2 className="font-display">
                  {winner.name} Wins!
                </h2>
                <div className="archery-victory-stats">
                  <span>{winner.hp} HP left</span>
                  <span aria-hidden="true">·</span>
                  <span>{winner.hits} hits</span>
                  <span aria-hidden="true">·</span>
                  <span>{winner.headshots} headshots</span>
                </div>
                <button
                  type="button"
                  onClick={restartGame}
                  className="archery-play-again"
                >
                  Play again
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Concise Controls Hint */}
        <footer className="archery-help">
        </footer>
      </div>
    </div>
  );
}

