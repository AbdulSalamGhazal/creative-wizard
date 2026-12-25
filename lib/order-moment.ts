const riyadh = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** "Dec 25, 2026, 8:12 AM" on the store's own clock, wherever it is read. */
export const orderMoment = (iso: string): string => riyadh.format(new Date(iso));
