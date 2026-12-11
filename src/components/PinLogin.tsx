import { useState, type KeyboardEvent } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Delete, Heart, LockKeyhole } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import type { Player } from "../types";

type Props = { onAuthenticated: (player: Player) => void; onBack: () => void };
type VerifyResponse = { player: Player; session: { access_token: string; refresh_token: string } };

export default function PinLogin({ onAuthenticated, onBack }: Props) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function pressDigit(digit: string) {
    setError("");
    setPin((current) => current.length < 6 ? current + digit : current);
  }

  async function submit() {
    if (pin.length < 4 || !supabase || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: functionError } = await supabase.functions.invoke<VerifyResponse>("verify-pin", { body: { pin } });
      if (functionError || !data?.session?.access_token || !data.session.refresh_token) {
        throw new Error("That PIN didn’t match. Try again.");
      }
      const { error: authError } = await supabase.auth.setSession(data.session);
      if (authError) throw new Error("We couldn’t start your private session. Please try again.");
      setPin("");
      onAuthenticated(data.player);
    } catch (cause) {
      setPin("");
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (/^\d$/.test(event.key)) pressDigit(event.key);
    if (event.key === "Backspace") setPin((current) => current.slice(0, -1));
    if (event.key === "Enter") void submit();
  }

  return (
    <main className="gate-page" onKeyDown={handleKey} tabIndex={-1}>
      <motion.section className="pin-card" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }}>
        <button className="back-button" onClick={onBack} aria-label="Back to the welcome screen"><ArrowLeft size={19} /></button>
        <div className="gate-heart"><LockKeyhole size={21} /></div>
        <p className="eyebrow">WELCOME BACK</p>
        <h1>Just us,<br />come on in.</h1>
        <p className="gate-caption">Enter your private PIN to unlock our little space.</p>
        {!isSupabaseConfigured && <p className="setup-message">Add your Supabase URL and public key to <code>.env</code> to enable sign-in.</p>}
        <div className="pin-dots" aria-label={`${pin.length} of 6 PIN digits entered`}>
          {Array.from({ length: 6 }, (_, index) => <span key={index} className={index < pin.length ? "filled" : ""} />)}
        </div>
        <div className="pin-pad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "delete"].map((value, index) => value ? (
            <motion.button key={value === "delete" ? "delete" : value} className={`pin-key ${value === "delete" ? "pin-delete" : ""}`} whileTap={{ scale: 0.92 }} onClick={() => value === "delete" ? setPin((current) => current.slice(0, -1)) : pressDigit(value)} aria-label={value === "delete" ? "Delete last digit" : `Digit ${value}`}>
              {value === "delete" ? <Delete size={19} /> : value}
            </motion.button>
          ) : <span key={`empty-${index}`} />)}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button pin-submit" onClick={() => void submit()} disabled={pin.length < 4 || busy || !isSupabaseConfigured}>
          {busy ? "Checking…" : "Unlock our space"} {!busy && <Heart size={16} fill="currentColor" />}
        </button>
        <p className="gate-private"><span /> Only our two PINs work here</p>
      </motion.section>
    </main>
  );
}
