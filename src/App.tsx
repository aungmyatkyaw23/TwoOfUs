import { lazy, Suspense, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Brush, Clock, Gamepad2, Heart, List, LogOut, ShieldCheck } from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import type { Player } from "./types";

const LoveGate = lazy(() => import("./components/LoveGate"));
const PinLogin = lazy(() => import("./components/PinLogin"));
const RelationshipCounter = lazy(() => import("./components/RelationshipCounter"));
const MonthsaryStatus = lazy(() => import("./components/MonthsaryStatus"));
const DoodleBoard = lazy(() => import("./components/DoodleBoard"));
const TicTacToe = lazy(() => import("./components/TicTacToe"));
const SharedBucketList = lazy(() => import("./components/SharedBucketList"));

function FeatureLoading() {
  return <div className="feature-loading" aria-hidden="true"><span /><span /><span /></div>;
}

type Screen = "gate" | "pin";
type MobileTab = "time" | "doodle" | "game" | "bucket";
const GATE_KEY = "twoofus-welcome-complete";

function hasPassedWelcome() {
  try { return localStorage.getItem(GATE_KEY) === "yes"; }
  catch { return false; }
}

function rememberWelcome() {
  try { localStorage.setItem(GATE_KEY, "yes"); }
  catch { /* PIN login still works for this browser session. */ }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(supabase));
  const [screen, setScreen] = useState<Screen>(() => hasPassedWelcome() ? "pin" : "gate");
  const [player, setPlayer] = useState<Player | null>(null);
  const [activeTab, setActiveTab] = useState<MobileTab>("time");
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let alive = true;
    void client.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      if (data.session) { setScreen("pin"); rememberWelcome(); }
      setAuthLoading(false);
    });
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession) { setScreen("pin"); rememberWelcome(); }
      else setPlayer(null);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client || !session) return;
    let alive = true;
    void client.rpc("get_my_player").then(({ data }) => {
      if (alive && (data === "him" || data === "her")) setPlayer(data);
    });
    return () => { alive = false; };
  }, [session?.access_token]);

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setScreen("pin");
  }

  if (authLoading) return <main className="boot-screen"><div className="loading-mark"><Heart size={19} fill="currentColor" /></div><span>Opening our little space…</span></main>;
  if (session && supabase) {
    return <main className="app-shell">
      <header className="app-header">
        <a className="wordmark" href="#home" aria-label="twoOfUs home"><span className="wordmark-icon"><Heart size={18} fill="currentColor" /></span><span>two<span>of</span>Us</span></a>
        <div className="header-personal"><h1>Hello, {player === "him" ? "Koko" : "A Thel Tone Lay"} <span>♡</span></h1></div>
        <div className="header-actions"><span className="private-label"><ShieldCheck size={15} /> Just the two of us</span><button className="logout-button" onClick={() => void signOut()} aria-label="Lock and sign out"><LogOut size={16} /><span>Lock</span></button></div>
      </header>
      <section className="welcome-row" id="home">
        <div><p className="eyebrow">OUR LITTLE CORNER</p><h1>Hello,{player === "him" ? " Koko" : " A Thel Tone Lay"} <span>♡</span></h1><p className="welcome-copy">A place for our moments, scribbles, and rematches.</p></div>
        <div className="welcome-sparkle"><Heart size={23} fill="currentColor" /></div>
      </section>
      {!isSupabaseConfigured && <p className="setup-message">Supabase is not configured yet. Add the Vite environment variables to sign in.</p>}
      <div className="dashboard-grid">
        <section className={`dashboard-panel home-panel ${activeTab === "time" ? "is-active" : ""}`}>
          <div className="home-panel-content">
            {(!isMobile || activeTab === "time") && <Suspense fallback={<FeatureLoading />}><MonthsaryStatus /></Suspense>}
            {(!isMobile || activeTab === "time") && <Suspense fallback={<FeatureLoading />}><RelationshipCounter /></Suspense>}
          </div>
        </section>
        <section className={`dashboard-panel bucket-panel ${activeTab === "bucket" ? "is-active" : ""}`}>{(!isMobile || activeTab === "bucket") && <Suspense fallback={<FeatureLoading />}><SharedBucketList /></Suspense>}</section>
        <section className={`dashboard-panel feature-panel doodle-panel ${activeTab === "doodle" ? "is-active" : ""}`}>{(!isMobile || activeTab === "doodle") && <Suspense fallback={<FeatureLoading />}><DoodleBoard /></Suspense>}</section>
        <section className={`dashboard-panel feature-panel game-panel ${activeTab === "game" ? "is-active" : ""}`}>{(!isMobile || activeTab === "game") && <Suspense fallback={<FeatureLoading />}><TicTacToe /></Suspense>}</section>
      </div>
      <footer className="app-footer"><Heart size={13} fill="currentColor" /> made for our favorite two people</footer>
      <nav className="mobile-bottom-nav" aria-label="Main sections">
        {([
          ["time", "Our time", Clock],
          ["bucket", "Bucket", List],
          ["doodle", "Doodle", Brush],
          ["game", "Game", Gamepad2],
        ] as const).map(([tab, label, Icon]) => <button key={tab} className={activeTab === tab ? "active" : ""} onClick={() => { setActiveTab(tab); window.scrollTo({ top: 0, behavior: "smooth" }); }} aria-current={activeTab === tab ? "page" : undefined}>
          <Icon size={19} strokeWidth={activeTab === tab ? 2.4 : 1.9} /><span>{label}</span>
        </button>)}
      </nav>
    </main>;
  }

  if (screen === "gate") return <Suspense fallback={<main className="boot-screen">A little moment…</main>}><LoveGate onAccepted={() => { rememberWelcome(); setScreen("pin"); }} /></Suspense>;
  return <Suspense fallback={<main className="boot-screen">Opening our little space…</main>}><PinLogin onAuthenticated={(currentPlayer) => { setPlayer(currentPlayer); rememberWelcome(); }} onBack={() => setScreen("gate")} /></Suspense>;
}
