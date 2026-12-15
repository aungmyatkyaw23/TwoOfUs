import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Brush, Download, Eraser, RotateCcw } from "lucide-react";
import { supabase } from "../lib/supabase";
import type { Point, Stroke } from "../types";

const COLORS = ["#d7687d", "#e58a5b", "#e4bc62", "#63a594", "#7293c9", "#8e78af"];
const SIZES = [3, 6, 10];
const CHANNEL = "twoofus-doodle-room";

export default function DoodleBoard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const channelReadyRef = useRef(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const replaceStrokes = useCallback((next: Stroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
  }, []);

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2200);
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    const db = client;
    let alive = true;

    async function loadBoard() {
      const { data: initialData, error } = await db.from("pair_doodle").select("strokes").eq("id", true).maybeSingle();
      let data = initialData;
      if (!data && !error) {
        const ensured = await db.rpc("ensure_pair_doodle");
        if (!ensured.error && ensured.data) data = ensured.data as unknown as NonNullable<typeof initialData>;
      }
      if (!alive) return;
      if (error) flash("Couldn’t load the board. Check the Supabase setup.");
      else {
        const saved = (data?.strokes ?? []) as unknown as Stroke[];
        const savedIds = new Set(saved.map((stroke) => stroke.id));
        const liveById = new Map(strokesRef.current.map((stroke) => [stroke.id, stroke]));
        replaceStrokes([
          ...saved.map((stroke) => liveById.get(stroke.id) ?? stroke),
          ...strokesRef.current.filter((stroke) => !savedIds.has(stroke.id)),
        ]);
      }
      setLoading(false);
    }
    void loadBoard();

    const channel = db.channel(CHANNEL, { config: { private: true, broadcast: { self: false } } })
      .on("broadcast", { event: "stroke-start" }, ({ payload }) => {
        const incoming = payload.stroke as Stroke;
        if (!incoming?.id) return;
        if (!strokesRef.current.some((stroke) => stroke.id === incoming.id)) replaceStrokes([...strokesRef.current, incoming]);
      })
      .on("broadcast", { event: "stroke-point" }, ({ payload }) => {
        const { strokeId, point } = payload as { strokeId: string; point: Point };
        replaceStrokes(strokesRef.current.map((stroke) => stroke.id === strokeId ? { ...stroke, points: [...stroke.points, point] } : stroke));
      })
      .on("broadcast", { event: "stroke-end" }, ({ payload }) => {
        const completed = payload.stroke as Stroke;
        if (!completed?.id) return;
        const exists = strokesRef.current.some((stroke) => stroke.id === completed.id);
        replaceStrokes(exists
          ? strokesRef.current.map((stroke) => stroke.id === completed.id ? completed : stroke)
          : [...strokesRef.current, completed]);
      })
      .on("broadcast", { event: "snapshot" }, ({ payload }) => replaceStrokes((payload.strokes ?? []) as Stroke[]))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pair_doodle", filter: "id=eq.true" }, (payload) => {
        const next = (payload.new as { strokes?: unknown }).strokes;
        if (Array.isArray(next)) replaceStrokes(next as Stroke[]);
      })
      .subscribe((status) => {
        channelReadyRef.current = status === "SUBSCRIBED";
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") flash("Live drawing is unavailable. Refresh to reconnect.");
      });
    channelRef.current = channel;

    return () => {
      alive = false;
      channelReadyRef.current = false;
      channelRef.current = null;
      void db.removeChannel(channel);
    };
  }, [flash, replaceStrokes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(bounds.width * pixelRatio);
      canvas.height = Math.round(bounds.height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, bounds.width, bounds.height);
      for (const stroke of strokes) {
        if (!stroke.points.length) continue;
        context.strokeStyle = stroke.color;
        context.fillStyle = stroke.color;
        context.lineWidth = stroke.size;
        context.lineCap = "round";
        context.lineJoin = "round";
        const first = stroke.points[0];
        context.beginPath();
        context.moveTo(first.x * bounds.width, first.y * bounds.height);
        if (stroke.points.length === 1) {
          context.arc(first.x * bounds.width, first.y * bounds.height, stroke.size / 2, 0, Math.PI * 2);
          context.fill();
        } else {
          for (const point of stroke.points.slice(1)) context.lineTo(point.x * bounds.width, point.y * bounds.height);
          context.stroke();
        }
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [strokes]);

  function pointFromEvent(event: PointerEvent<HTMLCanvasElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)), y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)) };
  }

  function startStroke(event: PointerEvent<HTMLCanvasElement>) {
    if (loading) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointerRef.current = event.pointerId;
    const stroke: Stroke = { id: crypto.randomUUID(), color, size, points: [pointFromEvent(event)] };
    activeStrokeRef.current = stroke;
    replaceStrokes([...strokesRef.current, stroke]);
    if (channelReadyRef.current) void channelRef.current?.send({ type: "broadcast", event: "stroke-start", payload: { stroke } });
  }

  function moveStroke(event: PointerEvent<HTMLCanvasElement>) {
    const active = activeStrokeRef.current;
    if (!active || activePointerRef.current !== event.pointerId) return;
    event.preventDefault();
    if (active.points.length >= 10_000) { flash("That’s a very big doodle — save this stroke to keep it."); return; }
    const point = pointFromEvent(event);
    const nextStroke = { ...active, points: [...active.points, point] };
    activeStrokeRef.current = nextStroke;
    replaceStrokes(strokesRef.current.map((stroke) => stroke.id === active.id ? nextStroke : stroke));
    if (channelReadyRef.current) void channelRef.current?.send({ type: "broadcast", event: "stroke-point", payload: { strokeId: active.id, point } });
  }

  async function finishStroke(event: PointerEvent<HTMLCanvasElement>) {
    const stroke = activeStrokeRef.current;
    if (!stroke || activePointerRef.current !== event.pointerId) return;
    activeStrokeRef.current = null;
    activePointerRef.current = null;
    if (channelReadyRef.current) void channelRef.current?.send({ type: "broadcast", event: "stroke-end", payload: { stroke } });
    if (!supabase) return;
    const { error } = await supabase.rpc("append_doodle_stroke", { p_stroke: stroke });
    if (error) flash("This stroke didn’t sync. Please try again.");
  }

  async function saveState(next: Stroke[], message: string) {
    if (!supabase) return;
    const { error } = await supabase.rpc("save_doodle_snapshot", { p_strokes: next });
    if (error) { flash("Couldn’t save the board. Please try again."); return; }
    if (channelReadyRef.current) void channelRef.current?.send({ type: "broadcast", event: "snapshot", payload: { strokes: next } });
    flash(message);
  }

  function undo() {
    if (!strokesRef.current.length) return;
    const next = strokesRef.current.slice(0, -1);
    replaceStrokes(next);
    void saveState(next, "Last stroke undone");
  }

  function clearBoard() {
    if (!strokesRef.current.length) return;
    replaceStrokes([]);
    void saveState([], "Board cleared");
  }

  async function saveSnapshot() {
    const canvas = canvasRef.current;
    await saveState(strokesRef.current, "Snapshot saved");
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "our-little-doodle.png";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  return (
    <section className="feature-card doodle-card">
      <div className="feature-heading">
        <div><span className="eyebrow">MAKE SOMETHING TOGETHER</span><h2>Our doodle board</h2><p>Draw a little something. It appears on both screens.</p></div>
        <span className="feature-icon mint"><Brush size={19} /></span>
      </div>
      <div className="doodle-toolbar">
        <div className="color-picker" aria-label="Brush color">
          {COLORS.map((preset) => <button key={preset} className={`color-dot ${color === preset ? "selected" : ""}`} onClick={() => setColor(preset)} aria-label={`Choose ${preset} brush`} aria-pressed={color === preset}><span style={{ backgroundColor: preset }} /></button>)}
        </div>
        <div className="brush-sizes" aria-label="Brush size">
          {SIZES.map((preset) => <button key={preset} className={`size-button ${size === preset ? "selected" : ""}`} onClick={() => setSize(preset)} aria-label={`${preset}px brush`} aria-pressed={size === preset}><span style={{ width: preset, height: preset }} /></button>)}
        </div>
        <div className="doodle-actions">
          <button className="icon-action" onClick={undo} disabled={!strokes.length} aria-label="Undo last stroke"><RotateCcw size={17} /></button>
          <button className="icon-action" onClick={clearBoard} disabled={!strokes.length} aria-label="Clear board"><Eraser size={17} /></button>
        </div>
      </div>
      <div className={`canvas-wrap ${loading ? "canvas-loading" : ""}`}>
        {loading && <span className="canvas-loading-label">Opening the board…</span>}
        <canvas ref={canvasRef} className="doodle-canvas" onPointerDown={startStroke} onPointerMove={moveStroke} onPointerUp={(event) => void finishStroke(event)} onPointerCancel={(event) => void finishStroke(event)} aria-label="Shared doodle canvas" />
        {!loading && !strokes.length && <span className="canvas-placeholder">Your first masterpiece goes here ✿</span>}
      </div>
      <div className="doodle-footer"><span>Only the two of you can draw here</span><button className="text-action" onClick={() => void saveSnapshot()}><Download size={15} /> Save snapshot</button></div>
      <p className="sr-only" role="status" aria-live="polite">{notice}</p>
    </section>
  );
}
