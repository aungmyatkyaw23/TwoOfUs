import { useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { Expand, Gamepad2, Minimize2, RotateCcw, Sparkles, Target } from "lucide-react";
import ArcheryGame from "./ArcheryGame";
import TicTacToe from "./TicTacToe";
import { supabase } from "../lib/supabase";
import type { BingoState, Player } from "../types";

type GameChoice = "archery" | "bingo" | "tic-tac-toe";

function FullscreenButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return <button type="button" className="games-fullscreen-button" onClick={onClick} aria-label={active ? "Exit full screen" : "Play full screen"} title={active ? "Exit full screen" : "Play full screen"}>
    {active ? <Minimize2 size={16} /> : <Expand size={16} />}
    <span>{active ? "Exit" : "Full screen"}</span>
  </button>;
}

function parseBingoRow(value: unknown): BingoState | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const raw = row.state;
  if (!raw || typeof raw !== "object") return null;
  const state = raw as Record<string, unknown>;
  if (state.initialized !== true || !Array.isArray(state.numbers) || state.numbers.length !== 25) return null;
  if (state.turn !== "him" && state.turn !== "her") return null;
  if (state.status !== "playing" && state.status !== "won" && state.status !== "draw") return null;
  const marks = state.marks as Record<string, unknown> | null;
  const scores = state.scores as Record<string, unknown> | null;
  if (!marks || !Array.isArray(marks.him) || !Array.isArray(marks.her) || !scores) return null;
  return {
    initialized: true,
    numbers: state.numbers.map(Number),
    marks: { him: marks.him.map(Number), her: marks.her.map(Number) },
    turn: state.turn,
    status: state.status,
    winner: state.winner === "him" || state.winner === "her" ? state.winner : null,
    scores: { him: Number(scores.him ?? 0), her: Number(scores.her ?? 0) },
  };
}

function Bingo({ fullscreen, onToggleFullscreen }: { fullscreen: boolean; onToggleFullscreen: () => void }) {
  const [game, setGame] = useState<BingoState | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const priorResult = useRef("");

  useEffect(() => {
    const maybeClient = supabase;
    if (!maybeClient) return;
    const client: NonNullable<typeof maybeClient> = maybeClient;
    let alive = true;
    const channel = client.channel("twoofus-bingo-updates", { config: { private: true } })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pair_bingo", filter: "id=eq.true" }, (payload) => {
        const next = parseBingoRow(payload.new);
        if (next) setGame(next);
      })
      .subscribe();

    async function load() {
      const [{ data: row, error }, { data: role }] = await Promise.all([
        client.rpc("ensure_pair_bingo"),
        client.rpc("get_my_player"),
      ]);
      if (!alive) return;
      const next = !error ? parseBingoRow(row) : null;
      if (!next) {
        setNotice("Couldn’t connect to Bingo. Check your connection and refresh.");
        return;
      }
      priorResult.current = `${next.status}:${next.winner ?? ""}`;
      setGame(next);
      setPlayer(role === "him" || role === "her" ? role : null);
    }
    void load();
    return () => { alive = false; void client.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!game) return;
    const result = `${game.status}:${game.winner ?? ""}`;
    if (game.status === "won" && priorResult.current !== result) {
      void confetti({ particleCount: 75, spread: 65, origin: { y: .65 }, colors: ["#e11d48", "#f9a8d4", "#fcd34d"] });
    }
    priorResult.current = result;
  }, [game]);

  async function pick(index: number) {
    const maybeDb = supabase;
    if (!maybeDb || !game || !player || busy || game.status !== "playing" || game.turn !== player) return;
    const db: NonNullable<typeof maybeDb> = maybeDb;
    if (game.marks.him.includes(index) || game.marks.her.includes(index)) return;
    setBusy(true);
    setNotice("");
    const { data, error } = await db.rpc("make_pair_bingo_pick", { p_cell_index: index });
    if (error) setNotice(error.message.includes("turn") ? "It’s your person’s turn." : "That square couldn’t be marked. Please try again.");
    else {
      const next = parseBingoRow(data);
      if (next) setGame(next);
    }
    setBusy(false);
  }

  async function reset() {
    const maybeDb = supabase;
    if (!maybeDb || busy) return;
    const db: NonNullable<typeof maybeDb> = maybeDb;
    setBusy(true);
    setNotice("");
    const { data, error } = await db.rpc("reset_pair_bingo");
    if (error) setNotice("Couldn’t start a new round. Please try again.");
    else {
      const next = parseBingoRow(data);
      if (next) setGame(next);
    }
    setBusy(false);
  }

  const whoWon = game?.winner === player ? "You got Bingo!" : "Your person got Bingo!";
  const turnLabel = !game ? "Connecting your shared game…"
    : game.status === "won" ? whoWon
      : game.status === "draw" ? "A perfect little tie."
        : game.turn === player ? "Your turn — choose a square."
          : "Your person is choosing a square.";
  const youScore = player ? game?.scores[player] ?? 0 : 0;
  const theirPlayer = player === "him" ? "her" : "him";
  const theirScore = game ? game.scores[theirPlayer] : 0;

  return <section className="feature-card mini-game-card bingo-card">
    <div className="feature-heading"><div><span className="eyebrow">PICK A NUMBER, SWEETHEART</span><h2>Love Bingo</h2><p>Take turns, wherever you are.</p></div><div className="games-heading-actions"><FullscreenButton active={fullscreen} onClick={onToggleFullscreen}/><span className="feature-icon blush"><Sparkles size={19}/></span></div></div>
    <div className="bingo-scores"><span>You <b>{youScore}</b></span><i>♡</i><span>Your person <b>{theirScore}</b></span></div>
    <div className={`bingo-turn ${game?.status !== "playing" && game ? "winner-turn" : ""}`}>{turnLabel}<small>{game?.turn === player ? "Choose one unmarked square" : "Game updates on both devices"}</small></div>
    <div className="bingo-grid" role="grid" aria-label="Bingo card">{(game?.numbers ?? Array.from({ length: 25 }, (_, i) => i + 1)).map((num,index)=>{
      const markedBy = game?.marks.him.includes(index) ? "him" : game?.marks.her.includes(index) ? "her" : null;
      return <button key={`${num}-${index}`} role="gridcell" className={`bingo-cell ${markedBy === "him" ? "marked-him" : markedBy === "her" ? "marked-her" : ""}`} onClick={()=>void pick(index)} disabled={!game || !player || busy || game.status !== "playing" || game.turn !== player || markedBy !== null} aria-label={`Number ${num}${markedBy ? ` marked by ${markedBy}` : ""}`}>
        <span>{num}</span>{markedBy!==null&&<i>{markedBy === "him" ? "H" : "♡"}</i>}
      </button>;
    })}</div>
    <div className="bingo-rules"><span><i className="bingo-key him-key"/> Him</span><span><i className="bingo-key her-key"/> Her</span><span>First line wins</span></div>
    <div className="game-footer"><span>{player ? `You’re ${player === "him" ? "Him" : "Her"}` : "Connecting…"}</span>{game?.status !== "playing" && <button className="text-action" onClick={()=>void reset()} disabled={busy}><RotateCcw size={15}/> New round</button>}</div>
    {notice && <p className="game-sync-notice" role="status">{notice}</p>}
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
