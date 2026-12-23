import { useEffect, useRef, useState } from "react";
import { Gamepad2, Sparkles, Target } from "lucide-react";
import ArcheryGame from "./ArcheryGame";
import TicTacToe from "./TicTacToe";
import Bingo from "./Bingo";

type GameChoice = "archery" | "bingo" | "tic-tac-toe";

export default function GamesHub() {
  const [choice, setChoice] = useState<GameChoice>("archery");
  const [fullscreen, setFullscreen] = useState(false);
  const gamePanelRef = useRef<HTMLDivElement | null>(null);

  async function toggleFullscreen() {
    if (fullscreen) {
      if (document.fullscreenElement === gamePanelRef.current) await document.exitFullscreen().catch(() => undefined);
      setFullscreen(false);
      return;
    }
    setFullscreen(true);
    try { await gamePanelRef.current?.requestFullscreen?.(); } catch { /* Use the in-app full-screen layout where native full screen is unavailable. */ }
  }

  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement === gamePanelRef.current) return;
      setFullscreen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return <div className="games-hub">
    {!fullscreen && <div className="games-switcher" role="tablist" aria-label="Choose a game">
      {([["archery","Archery",Target],["bingo","Bingo",Sparkles],["tic-tac-toe","Three in a row",Gamepad2]] as const).map(([key,label,Icon])=><button key={key} role="tab" aria-selected={choice===key} className={choice===key?"active":""} onClick={()=>setChoice(key)}><Icon size={15}/><span>{label}</span></button>)}
    </div>}
    <div ref={gamePanelRef} className={`games-game-panel${fullscreen ? " is-fullscreen" : ""}`}>
      {choice==="archery"?<ArcheryGame/>:choice==="bingo"?<Bingo fullscreen={fullscreen} onToggleFullscreen={() => void toggleFullscreen()}/>:<TicTacToe fullscreen={fullscreen} onToggleFullscreen={() => void toggleFullscreen()}/>}
    </div>
  </div>;
}
