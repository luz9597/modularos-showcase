const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});

/** "8 Dec, 20:28" in UTC. Pages say "times in UTC" next to these. */
export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

/** "20:28:04" in UTC, for "ran at" labels. */
export function formatClock(iso: string): string {
  return clock.format(new Date(iso));
}

export const STATUS_LABEL = { in_progress: "In progress", completed: "Completed" } as const;
