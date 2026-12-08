const HOUR = 60 * 60 * 1000;

/** "Friday 18 December", in the studio's time zone. */
export function formatAvailableUntil(expiresAt: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone,
  }).format(new Date(expiresAt));
}

/** "6 days left", "30 hours left". Urgent under 48 hours (warning colour). */
export function timeLeft(expiresAt: string, now: number): { label: string; urgent: boolean } {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return { label: "Expired", urgent: true };
  const hours = ms / HOUR;
  if (hours < 1) return { label: "Less than an hour left", urgent: true };
  if (hours < 48) {
    const h = Math.floor(hours);
    return { label: `${h} ${h === 1 ? "hour" : "hours"} left`, urgent: true };
  }
  const days = Math.floor(hours / 24);
  return { label: `${days} days left`, urgent: false };
}

export function photoLabel(position: number): string {
  return `Photo ${position}`;
}
