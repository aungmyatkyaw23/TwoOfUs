import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { anniversaryStart, calculateRelationshipAge, type CalendarAge } from "../lib/relationship";

export default function RelationshipCounter() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const age = calculateRelationshipAge(anniversaryStart, now);
  const units: [keyof CalendarAge, string][] = [["years", "years"], ["months", "months"], ["days", "days"], ["hours", "hours"], ["minutes", "mins"], ["seconds", "secs"]];
  return (
    <section className="counter-card">
      <div className="card-topline"><span className="card-icon blush"><Heart size={19} fill="currentColor" /></span><span className="live-caption"><i /> COUNTING EVERY MOMENT</span></div>
      <p className="eyebrow">OUR LITTLE TIMELINE</p>
      <h2>Us, since day one.</h2>
      <p className="counter-subtitle">Every second is better with you.</p>
      <div className="counter-grid">
        {units.map(([key, label]) => <div className={`counter-unit ${key === "seconds" ? "seconds-unit" : ""}`} key={key}>
          <strong>{String(age[key]).padStart(2, "0")}</strong><span>{label}</span>
        </div>)}
      </div>
      <div className="counter-footer"><span>Since {anniversaryStart.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</span><Heart size={14} fill="currentColor" /></div>
    </section>
  );
}
