import { lazy, Suspense, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Heart, LogOut, ShieldCheck } from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import type { Player } from "./types";

const LoveGate = lazy(() => import("./components/LoveGate"));
const PinLogin = lazy(() => import("./components/PinLogin"));
const RelationshipCounter = lazy(() => import("./components/RelationshipCounter"));
const DoodleBoard = lazy(() => import("./components/DoodleBoard"));
const TicTacToe = lazy(() => import("./components/TicTacToe"));

function FeatureLoading() {
  return <div className="feature-loading" aria-hidden="true"><span /><span /><span /></div>;
}

type Screen = "gate" | "pin";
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
  const [authLoading, setAuthLoading] = useState(true);
  const [screen, setScreen] = useState<Screen>(() => hasPassedWelcome() ? "pin" : "gate");
  const [player, setPlayer] = useState<Player | null>(null);

  useEffect(() => {
    const client = supabase;
    if (!client) { setAuthLoading(false); return; }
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
        <div className="header-actions"><span className="private-label"><ShieldCheck size={15} /> Just the two of us</span><button className="logout-button" onClick={() => void signOut()} aria-label="Lock and sign out"><LogOut size={16} /><span>Lock</span></button></div>
      </header>
      <section className="welcome-row" id="home">
        <div><p className="eyebrow">YOUR LITTLE CORNER OF THE INTERNET</p><h1>Hi, love <span>♡</span></h1><p className="welcome-copy">A place for our moments, scribbles, and rematches.</p></div>
        <div className="welcome-sparkle"><Heart size={23} fill="currentColor" /></div>
      </section>
      {player && <p className="signed-in-note">You’re signed in as <strong>{player === "him" ? "Him" : "Her"}</strong></p>}
      {!isSupabaseConfigured && <p className="setup-message">Supabase is not configured yet. Add the Vite environment variables to sign in.</p>}
      <div className="dashboard-grid">
        <div className="counter-span"><Suspense fallback={<FeatureLoading />}><RelationshipCounter /></Suspense></div>
        <Suspense fallback={<FeatureLoading />}><DoodleBoard /></Suspense>
        <Suspense fallback={<FeatureLoading />}><TicTacToe /></Suspense>
      </div>
      <footer className="app-footer"><Heart size={13} fill="currentColor" /> made for our favorite two people</footer>
    </main>;
  }

  if (screen === "gate") return <Suspense fallback={<main className="boot-screen">A little moment…</main>}><LoveGate onAccepted={() => { rememberWelcome(); setScreen("pin"); }} /></Suspense>;
  return <Suspense fallback={<main className="boot-screen">Opening our little space…</main>}><PinLogin onAuthenticated={(currentPlayer) => { setPlayer(currentPlayer); rememberWelcome(); }} onBack={() => setScreen("gate")} /></Suspense>;
}
