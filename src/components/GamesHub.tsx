import { useEffect, useMemo, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { Expand, Gamepad2, Minimize2, RotateCcw, Sparkles, Target } from "lucide-react";
import ArcheryGame from "./ArcheryGame";
import TicTacToe from "./TicTacToe";

type GameChoice = "archery" | "bingo" | "tic-tac-toe";

function makeBingoNumbers() {
  return Array.from({ length: 25 }, (_, i) => i + 1).sort(() => Math.random() - .5);
}

function FullscreenButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return <button type="button" className="games-fullscreen-button" onClick={onClick} aria-label={active ? "Exit full screen" : "Play full screen"} title={active ? "Exit full screen" : "Play full screen"}>
    {active ? <Minimize2 size={16} /> : <Expand size={16} />}
    <span>{active ? "Exit" : "Full screen"}</span>
  </button>;
}

function Bingo({ fullscreen, onToggleFullscreen }: { fullscreen: boolean; onToggleFullscreen: () => void }) {
  const [numbers, setNumbers] = useState(makeBingoNumbers);
  const [marks, setMarks] = useState<[number[], number[]]>([[], []]);
  const [turn, setTurn] = useState(0);
  const [winner, setWinner] = useState<number | null>(null);
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const lines = useMemo(() => {
    const result: number[][] = [];
    for (let n=0;n<5;n++) result.push(Array.from({length:5},(_,i)=>n*5+i),Array.from({length:5},(_,i)=>i*5+n));
    result.push([0,6,12,18,24],[4,8,12,16,20]);
    return result;
  }, []);

  function pick(index: number) {
    if (winner !== null || marks[turn].includes(index)) return;
    const next: [number[],number[]] = [[...marks[0]],[...marks[1]]];
    next[turn].push(index);
    const won = lines.some((line)=>line.every((cell)=>next[turn].includes(cell)));
    setMarks(next);
    if(won){setWinner(turn);setScores((old)=>{const score:[number,number]=[...old];score[turn]+=1;return score;});void confetti({particleCount:75,spread:65,origin:{y:.65},colors:["#e11d48","#f9a8d4","#fcd34d"]});}
    else setTurn(1-turn);
  }

  function reset() { setNumbers(makeBingoNumbers());setMarks([[],[]]);setTurn(1-turn);setWinner(null); }

  return <section className="feature-card mini-game-card bingo-card">
    <div className="feature-heading"><div><span className="eyebrow">PICK A NUMBER, SWEETHEART</span><h2>Love Bingo</h2><p>Take turns marking a line of five.</p></div><div className="games-heading-actions"><FullscreenButton active={fullscreen} onClick={onToggleFullscreen}/><span className="feature-icon blush"><Sparkles size={19}/></span></div></div>
    <div className="bingo-scores"><span>Him <b>{scores[0]}</b></span><i>♡</i><span>Her <b>{scores[1]}</b></span></div>
    <div className={`bingo-turn ${winner!==null?"winner-turn":""}`}>{winner!==null?`Player ${winner+1} got BINGO!`:`Player ${turn+1}’s turn`}<small>Choose one unmarked square</small></div>
    <div className="bingo-grid" role="grid" aria-label="Bingo card">{numbers.map((num,index)=>{
      const who=marks.findIndex((list)=>list.includes(index));
      return <button key={`${num}-${index}`} role="gridcell" className={`bingo-cell ${who===0?"marked-him":who===1?"marked-her":""}`} onClick={()=>pick(index)} disabled={winner!==null||who!==-1} aria-label={`Number ${num}${who===-1?"":" marked"}`}>
        <span>{num}</span>{who!==-1&&<i>{who===0?"H":"♡"}</i>}
      </button>;
    })}</div>
    <div className="bingo-rules"><span><i className="bingo-key him-key"/> Him</span><span><i className="bingo-key her-key"/> Her</span><span>First line wins</span></div>
    <div className="game-footer"><span>Every new round gets a fresh card</span><button className="text-action" onClick={reset}><RotateCcw size={15}/> New round</button></div>
  </section>;
}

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
