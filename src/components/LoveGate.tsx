import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import { Heart } from "lucide-react";

type Props = { onAccepted: () => void };
type Position = { left: number; top: number };

const FLEE_RADIUS = 10; // pointer this close to the button (px) makes it run
const MIN_JUMP = 220;    // ideal minimum distance between pointer and new spot
const COOLDOWN_MS = 90;  // avoids jittery re-triggering mid-flight

export default function LoveGate({ onAccepted }: Props) {
  const playgroundRef = useRef<HTMLDivElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const noRef = useRef<HTMLButtonElement>(null);
  const lastMoveRef = useRef(0);
  const [noPosition, setNoPosition] = useState<Position | null>(null);
  const [celebrating, setCelebrating] = useState(false);

  const moveNoButton = useCallback((pointerX?: number, pointerY?: number) => {
    const box = playgroundRef.current;
    const button = noRef.current;
    if (!box || !button) return;
    const bounds = box.getBoundingClientRect();
    const width = button.offsetWidth;
    const height = button.offsetHeight;
    const margin = 8;
    const yes = yesRef.current?.getBoundingClientRect();

    const current = button.getBoundingClientRect();
    const px = pointerX ?? current.left + current.width / 2;
    const py = pointerY ?? current.top + current.height / 2;

    const minX = Math.max(bounds.left + margin, margin);
    const maxX = Math.min(bounds.right - width - margin, window.innerWidth - width - margin);
    const minY = Math.max(bounds.top + margin, margin);
    const maxY = Math.min(bounds.bottom - height - margin, window.innerHeight - height - margin);

    let best: Position = { left: margin, top: margin };
    let bestDist = -1;

    for (let attempt = 0; attempt < 32; attempt += 1) {
      const candidate = {
        left: minX - bounds.left + Math.random() * Math.max(0, maxX - minX),
        top: minY - bounds.top + Math.random() * Math.max(0, maxY - minY),
      };
      const overlapsYes = yes &&
        candidate.left + bounds.left < yes.right + 8 &&
        candidate.left + bounds.left + width > yes.left - 8 &&
        candidate.top + bounds.top < yes.bottom + 8 &&
        candidate.top + bounds.top + height > yes.top - 8;
      if (overlapsYes) continue;

      const cx = candidate.left + bounds.left + width / 2;
      const cy = candidate.top + bounds.top + height / 2;
      const dist = Math.hypot(cx - px, cy - py);

      if (dist > bestDist) {
        bestDist = dist;
        best = candidate;
      }
      if (dist >= MIN_JUMP) break;
    }

    lastMoveRef.current = performance.now();
    setNoPosition(best);
  }, []);

  useEffect(() => {
    if (celebrating) return;
    const onMove = (event: PointerEvent) => {
      const button = noRef.current;
      if (!button) return;
      if (performance.now() - lastMoveRef.current < COOLDOWN_MS) return;
      const r = button.getBoundingClientRect();
      const dx = Math.max(r.left - event.clientX, 0, event.clientX - r.right);
      const dy = Math.max(r.top - event.clientY, 0, event.clientY - r.bottom);
      if (Math.hypot(dx, dy) < FLEE_RADIUS) moveNoButton(event.clientX, event.clientY);
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [moveNoButton, celebrating]);

  function acceptLove() {
    if (celebrating) return;
    setCelebrating(true);
  
    const modernHeart = confetti.shapeFromPath({
      path: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'
    });
    const modernColors = ['#e11d48', '#f43f5e', '#fb7185', '#fda4af'];
  
    const popFirework = () => {
      void confetti({
        shapes: [modernHeart],
        colors: modernColors,
        scalar: 2.5,
        particleCount: 35,
        spread: 360,
        startVelocity: 20,
        decay: 0.9,
        gravity: 0.35,
        ticks: 200,
        flat: true,
        origin: {
          x: 0.2 + Math.random() * 0.6,
          y: 0.2 + Math.random() * 0.5
        }
      });
    };
  
    popFirework(); // Instant first pop
  
    const end = Date.now() + 2500;
    const interval = window.setInterval(() => {
      if (Date.now() > end) {
        window.clearInterval(interval);
        return;
      }
      popFirework();
    }, 350);
  
    window.setTimeout(onAccepted, 900);
  }

  return (
    <main className="gate-page">
      <motion.section className="gate-card" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55 }}>
        <div className="gate-heart"><Heart size={22} fill="currentColor" /></div>
        <p className="eyebrow">A LITTLE QUESTION</p>
        <h1>Do you love<br />me?</h1>
        <p className="gate-caption">There’s only one right answer here.</p>
        <div className="gate-playground" ref={playgroundRef}>
          <motion.button ref={yesRef} className="primary-button yes-button" onClick={acceptLove} whileTap={{ scale: 0.96 }}>
            Yes, always <Heart size={17} fill="currentColor" />
          </motion.button>
          <motion.button
            ref={noRef}
            className="secondary-button no-button"
            style={noPosition ? { position: "absolute", left: noPosition.left, top: noPosition.top } : undefined}
            animate={noPosition ? { left: noPosition.left, top: noPosition.top } : undefined}
            transition={{ type: "spring", stiffness: 700, damping: 32, mass: 0.6 }}
            onPointerEnter={(event) => moveNoButton(event.clientX, event.clientY)}
            onPointerDown={(event) => {
              if (event.pointerType === "touch") {
                event.preventDefault();
                moveNoButton(event.clientX, event.clientY);
              }
            }}
            onClick={(event) => {
              event.preventDefault();
              // event.detail is 0 for keyboard-triggered clicks, so there are no real coordinates then
              if (event.detail) moveNoButton(event.clientX, event.clientY);
              else moveNoButton();
            }}
            aria-label="No (try to catch me)"
          >No</motion.button>
        </div>
        <AnimatePresence>{celebrating && <motion.div className="gate-love-note" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}><Heart size={16} fill="currentColor" /> I knew it!</motion.div>}</AnimatePresence>
        <p className="gate-private"><span /> Just the two of us</p>
      </motion.section>
    </main>
  );
}