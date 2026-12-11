import { useEffect, useState } from "react";
import { Heart } from "lucide-react";

type CalendarAge = { years: number; months: number; days: number; hours: number; minutes: number; seconds: number };

function addMonthsClamped(date: Date, months: number) {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

function calculateAge(start: Date, now: Date): CalendarAge {
  if (now.getTime() < start.getTime()) return { years: 0, months: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };
  let years = now.getFullYear() - start.getFullYear();
  let anchor = addMonthsClamped(start, years * 12);
  if (anchor > now) { years -= 1; anchor = addMonthsClamped(start, years * 12); }
  let months = (now.getFullYear() - anchor.getFullYear()) * 12 + now.getMonth() - anchor.getMonth();
  let monthAnchor = addMonthsClamped(anchor, months);
  if (monthAnchor > now) { months -= 1; monthAnchor = addMonthsClamped(anchor, months); }
  let remainder = now.getTime() - monthAnchor.getTime();
  const days = Math.floor(remainder / 86_400_000);
  remainder -= days * 86_400_000;
  const hours = Math.floor(remainder / 3_600_000);
  remainder -= hours * 3_600_000;
  const minutes = Math.floor(remainder / 60_000);
  const seconds = Math.floor((remainder - minutes * 60_000) / 1000);
  return { years, months, days, hours, minutes, seconds };
}

const anniversaryValue = import.meta.env.VITE_ANNIVERSARY_DATE || "2020-02-14";
const anniversary = new Date(`${anniversaryValue}T00:00:00`);

export default function RelationshipCounter() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const age = calculateAge(anniversary, now);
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
      <div className="counter-footer"><span>Since {anniversary.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</span><Heart size={14} fill="currentColor" /></div>
    </section>
  );
}
