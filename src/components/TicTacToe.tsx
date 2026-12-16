import { useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { Expand, Minimize2, RotateCcw, Sparkles } from "lucide-react";
import { supabase } from "../lib/supabase";
import type { GameState, Player } from "../types";

function parseGame(value: unknown): GameState {
  const row = value as Record<string, unknown>;
  const score = row.score as Record<string, number>;
  return {
    id: Boolean(row.id),
    board: row.board as GameState["board"],
    turn: row.turn as Player,
    status: row.status as GameState["status"],
    winner: row.winner as Player | null,
    score: { him: Number(score.him ?? 0), her: Number(score.her ?? 0), ties: Number(score.ties ?? 0) },
    updated_at: String(row.updated_at ?? ""),
  };
}

export default function TicTacToe({ fullscreen, onToggleFullscreen }: { fullscreen: boolean; onToggleFullscreen: () => void }) {
  const [game, setGame] = useState<GameState | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const priorResult = useRef("");

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const db = client;
    let alive = true;
    async function load() {
      const [{ data: initialGame, error: gameError }, { data: roleData }] = await Promise.all([
        db.from("pair_game").select("*").eq("id", true).maybeSingle(),
        db.rpc("get_my_player"),
      ]);
      if (!alive) return;
      let gameData = initialGame;
      if (!gameData && !gameError) {
        const ensured = await db.rpc("ensure_pair_game");
        if (!ensured.error && ensured.data) gameData = ensured.data as unknown as NonNullable<typeof initialGame>;
      }
      if (gameError || !gameData) { setNotice("Couldn’t load the game. Please refresh."); return; }
      const next = parseGame(gameData);
      priorResult.current = `${next.status}:${next.winner ?? ""}`;
      setGame(next);
      setPlayer(roleData === "him" || roleData === "her" ? roleData : null);
    }
    void load();
    const channel = db.channel("twoofus-game-updates", { config: { private: true } })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pair_game", filter: "id=eq.true" }, (payload) => setGame(parseGame(payload.new)))
      .subscribe();
    return () => { alive = false; void db.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!game) return;
    const result = `${game.status}:${game.winner ?? ""}`;
    if (game.status !== "playing" && priorResult.current !== result) {
      void confetti({ particleCount: game.status === "won" ? 55 : 26, spread: 54, origin: { y: 0.64 }, colors: ["#e9889a", "#edbd92", "#88b9a8", "#ac9ac7"] });
    }
    priorResult.current = result;
  }, [game]);

  async function play(index: number) {
    if (!supabase || !game || !player || busy || game.status !== "playing" || game.turn !== player || game.board[index] !== null) return;
    setBusy(true);
    setNotice("");
    const { data, error } = await supabase.rpc("make_tic_tac_toe_move", { p_cell_index: index });
    if (error) setNotice(error.message.includes("turn") ? "It’s your person’s turn." : "That move couldn’t be saved. Please try again.");
    else if (data) setGame(parseGame(data));
    setBusy(false);
  }

  async function playAgain() {
    if (!supabase || busy) return;
    setBusy(true);
    setNotice("");
    const { data, error } = await supabase.rpc("reset_tic_tac_toe");
    if (error) setNotice("Couldn’t start a new round.");
    else if (data) setGame(parseGame(data));
    setBusy(false);
  }

  const yourTurn = Boolean(player && game?.turn === player);
  const myScore = player ? game?.score[player] ?? 0 : 0;
  const theirPlayer = player === "him" ? "her" : "him";
  const theirScore = game ? game.score[theirPlayer] : 0;
  let turnLabel = game?.status === "won" ? `${game.winner === player ? "You" : "Your person"} won this round!`
    : game?.status === "draw" ? "A perfect little tie."
    : yourTurn ? "Your turn — you’re X and the first move is yours."
    : "Your person is up next.";

  return (
    <section className="feature-card game-card">
      <div className="feature-heading">
        <div><span className="eyebrow">A TINY FRIENDLY RIVALRY</span><h2>Three in a row</h2><p>Take turns, wherever you are.</p></div>
        <div className="games-heading-actions">
          <button type="button" className="games-fullscreen-button" onClick={onToggleFullscreen} aria-label={fullscreen ? "Exit full screen" : "Play full screen"} title={fullscreen ? "Exit full screen" : "Play full screen"}>
            {fullscreen ? <Minimize2 size={16} /> : <Expand size={16} />}
            <span>{fullscreen ? "Exit" : "Full screen"}</span>
          </button>
          <span className="feature-icon lilac"><Sparkles size={19} /></span>
        </div>
      </div>
      <div className="score-strip">
        <div><span>YOU</span><strong>{myScore}</strong></div><i />
        <div><span>YOUR PERSON</span><strong>{theirScore}</strong></div><i />
        <div><span>TIES</span><strong>{game?.score.ties ?? 0}</strong></div>
      </div>
      <div className={`turn-message ${game?.status !== "playing" ? "round-over" : ""}`}>{turnLabel}</div>
      <div className="tic-board" role="group" aria-label="Tic-tac-toe board">
        {(game?.board ?? Array<null>(9).fill(null)).map((mark, index) => <button key={index} className={`tic-cell ${mark === "X" ? "mark-x" : mark === "O" ? "mark-o" : ""}`} onClick={() => void play(index)} disabled={!game || !yourTurn || game.status !== "playing" || mark !== null || busy} aria-label={`Cell ${index + 1}${mark ? `: ${mark}` : " empty"}`}>
          {mark && <span>{mark}</span>}
        </button>)}
      </div>
      <div className="game-footer">
        <span>{player ? `You are ${player === "him" ? "X" : "O"}` : "Finding your place…"}</span>
        {game?.status !== "playing" && <button className="text-action" onClick={() => void playAgain()} disabled={busy}><RotateCcw size={15} /> Play again</button>}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{notice}</p>
    </section>
  );
}
