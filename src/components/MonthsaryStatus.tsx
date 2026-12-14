import { useEffect, useState } from "react";
import { CalendarDays, ChevronRight, Heart, PartyPopper, Sparkles } from "lucide-react";
import { anniversaryStart, getMilestoneSummary } from "../lib/relationship";

function dayMessage(days: number) {
  if (days === 0) return "today";
  if (days === 1) return "in 1 day";
  return `in ${days} days`;
}

function anniversaryMessage(days: number, date: Date, now: Date) {
  const months = (date.getFullYear() - now.getFullYear()) * 12 + date.getMonth() - now.getMonth();
  if (months > 0 && days >= 28) return `in ${months} month${months === 1 ? "" : "s"}`;
  return dayMessage(days);
}

function ordinal(value: number) {
  const remainder100 = value % 100;
  const suffix = remainder100 >= 11 && remainder100 <= 13 ? "th"
    : value % 10 === 1 ? "st" : value % 10 === 2 ? "nd" : value % 10 === 3 ? "rd" : "th";
  return `${value}${suffix}`;
}

export default function MonthsaryStatus() {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = getMilestoneSummary(today, anniversaryStart);
  const ageLabel = summary.age.years > 0
    ? `${summary.age.years} Year${summary.age.years === 1 ? "" : "s"} & ${summary.age.months} Month${summary.age.months === 1 ? "" : "s"}`
    : `${summary.totalMonths} Months together`;
  const milestoneLabel = summary.isAnniversary ? `Happy ${ordinal(summary.age.years)} anniversary!`
    : summary.isMonthsary ? "Happy monthsary, love!"
    : "A little more in love each month.";

  return (
    <section className="milestone-card" aria-labelledby="milestone-heading">
      <div className="milestone-card-top">
        <span className="milestone-icon"><CalendarDays size={17} /></span>
        <span className="milestone-eyebrow">MONTHSARIES & ANNIVERSARIES</span>
        {(summary.isMonthsary || summary.isAnniversary) && <span className="today-badge"><Sparkles size={12} /> Today</span>}
      </div>
      <div className="milestone-main">
        <div className="milestone-copy">
          <p className="eyebrow">OUR MILESTONE</p>
          <h2 id="milestone-heading">{ageLabel}</h2>
          <p>{milestoneLabel}</p>
        </div>
        <div className="milestone-heart"><Heart size={22} fill="currentColor" /></div>
      </div>
      <div className="milestone-countdowns">
        <div>
          <span>NEXT MONTHSARY</span><strong>{dayMessage(summary.daysUntilMonthsary)}</strong><small>{summary.nextMonthary.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small>
        </div>
        <div>
          <span>NEXT ANNIVERSARY</span><strong>{anniversaryMessage(summary.daysUntilAnniversary, summary.nextAnniversary, today)}</strong><small>{summary.daysUntilAnniversary} days · {summary.nextAnniversary.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</small>
        </div>
      </div>
      <div className="milestone-strip-label"><PartyPopper size={14} /><span>Little dates worth celebrating</span><ChevronRight size={14} /></div>
      <div className="milestone-strip" aria-label="Relationship milestone timeline">
        {summary.milestones.map((milestone) => <div className={`milestone-stop ${milestone.current ? "current" : ""} ${milestone.anniversary ? "anniversary-stop" : ""}`} key={`${milestone.date.toISOString()}-${milestone.label}`}>
          <span className="milestone-dot" /><strong>{milestone.dateLabel}</strong><small>{milestone.label}</small>
        </div>)}
      </div>
    </section>
  );
}
