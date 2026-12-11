import { useCallback, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import { Heart } from "lucide-react";

type Props = { onAccepted: () => void };
type Position = { left: number; top: number };

export default function LoveGate({ onAccepted }: Props) {
  const playgroundRef = useRef<HTMLDivElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const noRef = useRef<HTMLButtonElement>(null);
  const [noPosition, setNoPosition] = useState<Position | null>(null);
  const [celebrating, setCelebrating] = useState(false);

  const moveNoButton = useCallback(() => {
    const box = playgroundRef.current;
    const button = noRef.current;
    if (!box || !button) return;
    const bounds = box.getBoundingClientRect();
    const width = button.offsetWidth;
    const height = button.offsetHeight;
    const margin = 8;
    const yes = yesRef.current?.getBoundingClientRect();
    const minX = Math.max(bounds.left + margin, margin);
    const maxX = Math.min(bounds.right - width - margin, window.innerWidth - width - margin);
    const minY = Math.max(bounds.top + margin, margin);
    const maxY = Math.min(bounds.bottom - height - margin, window.innerHeight - height - margin);
    let candidate = { left: margin, top: margin };
    for (let attempt = 0; attempt < 32; attempt += 1) {
      candidate = {
        left: minX - bounds.left + Math.random() * Math.max(0, maxX - minX),
        top: minY - bounds.top + Math.random() * Math.max(0, maxY - minY),
      };
      const overlapsYes = yes &&
        candidate.left + bounds.left < yes.right + 8 &&
        candidate.left + bounds.left + width > yes.left - 8 &&
        candidate.top + bounds.top < yes.bottom + 8 &&
        candidate.top + bounds.top + height > yes.top - 8;
      if (!overlapsYes) break;
    }
    setNoPosition(candidate);
  }, []);

  function acceptLove() {
    if (celebrating) return;
    setCelebrating(true);
    void confetti({ particleCount: 70, spread: 58, origin: { y: 0.68 }, colors: ["#ee8198", "#f4bf9e", "#d9a7be", "#fff1de"] });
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
            transition={{ type: "spring", stiffness: 460, damping: 25 }}
            onPointerEnter={moveNoButton}
            onPointerDown={(event) => { if (event.pointerType === "touch") { event.preventDefault(); moveNoButton(); } }}
            onClick={(event) => { event.preventDefault(); moveNoButton(); }}
            aria-label="No (try to catch me)"
          >No</motion.button>
        </div>
        <AnimatePresence>{celebrating && <motion.div className="gate-love-note" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}><Heart size={16} fill="currentColor" /> I knew it!</motion.div>}</AnimatePresence>
        <p className="gate-private"><span /> Just the two of us</p>
      </motion.section>
    </main>
  );
}
