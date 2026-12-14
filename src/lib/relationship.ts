export type CalendarAge = {
  years: number;
  months: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

export type MilestoneDate = {
  date: Date;
  label: string;
  current: boolean;
  anniversary?: boolean;
};

const configuredStart = import.meta.env.VITE_ANNIVERSARY_DATE || "2022-05-14";
const parsedStart = new Date(`${configuredStart}T00:00:00`);
export const anniversaryStart = Number.isNaN(parsedStart.getTime())
  ? new Date(2022, 4, 14)
  : parsedStart;

export function addMonthsClamped(date: Date, months: number) {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

export function calculateRelationshipAge(start: Date, now: Date): CalendarAge {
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

function localDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function daysBetween(from: Date, to: Date) {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.max(0, Math.round((toUtc - fromUtc) / 86_400_000));
}

function milestoneForMonth(year: number, month: number, day: number) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, lastDay));
}

function shortDate(date: Date) {
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function getMilestoneSummary(now: Date, start: Date = anniversaryStart) {
  const today = localDay(now);
  const age = calculateRelationshipAge(start, now);
  const monthMarker = milestoneForMonth(now.getFullYear(), now.getMonth(), start.getDate());
  const nextMonthary = monthMarker > today
    ? monthMarker
    : milestoneForMonth(now.getFullYear(), now.getMonth() + 1, start.getDate());
  const annualMarker = new Date(now.getFullYear(), start.getMonth(), start.getDate());
  const nextAnniversary = annualMarker > today
    ? annualMarker
    : new Date(now.getFullYear() + 1, start.getMonth(), start.getDate());
  const isMonthsary = now.getDate() === start.getDate() && today >= localDay(start);
  const isAnniversary = isMonthsary && now.getMonth() === start.getMonth();
  const yearsUntilAnniversary = Math.max(1, nextAnniversary.getFullYear() - start.getFullYear());

  const previousMonth = milestoneForMonth(now.getFullYear(), now.getMonth() - 1, start.getDate());
  const nextMonthMarker = milestoneForMonth(nextMonthary.getFullYear(), nextMonthary.getMonth() + 1, start.getDate());
  const milestones: MilestoneDate[] = [
    ...(previousMonth >= localDay(start) ? [{ date: previousMonth, label: "Last monthsary", current: false }] : []),
    { date: monthMarker, label: isMonthsary ? "Today" : "This monthsary", current: isMonthsary, anniversary: isAnniversary },
    { date: nextMonthary, label: "Next monthsary", current: false },
    { date: nextMonthMarker, label: "Monthsary", current: false },
    { date: nextAnniversary, label: `${yearsUntilAnniversary} year${yearsUntilAnniversary === 1 ? "" : "s"}`, current: false, anniversary: true },
  ];
  const uniqueMilestones = milestones
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .filter((milestone, index, list) => list.findIndex((item) => item.date.getTime() === milestone.date.getTime()) === index)
    .map((milestone) => {
      const isNextAnniversary = milestone.date.getTime() === nextAnniversary.getTime();
      return {
        ...milestone,
        label: isNextAnniversary && !milestone.current ? `${yearsUntilAnniversary}-year anniversary` : milestone.label,
        anniversary: milestone.anniversary || isNextAnniversary,
        dateLabel: shortDate(milestone.date),
      };
    });

  return {
    age,
    totalMonths: age.years * 12 + age.months,
    isMonthsary,
    isAnniversary,
    nextMonthary,
    daysUntilMonthsary: daysBetween(today, nextMonthary),
    nextAnniversary,
    daysUntilAnniversary: daysBetween(today, nextAnniversary),
    yearsUntilAnniversary,
    milestones: uniqueMilestones,
  };
}
