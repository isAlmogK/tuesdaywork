// Standup days: ISO weekdays, 1 = Monday … 7 = Sunday (prefs.standupDays).

export const WEEKDAYS = [
  { day: 1, short: "M", name: "Monday" }, { day: 2, short: "T", name: "Tuesday" }, { day: 3, short: "W", name: "Wednesday" },
  { day: 4, short: "T", name: "Thursday" }, { day: 5, short: "F", name: "Friday" }, { day: 6, short: "S", name: "Saturday" },
  { day: 7, short: "S", name: "Sunday" },
];

const utc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

export const isoWeekday = (iso: string) => ((new Date(utc(iso)).getUTCDay() + 6) % 7) + 1;
export const isStandupDay = (days: number[], iso: string) => days.includes(isoWeekday(iso));
/** The days are saved in every team; the first team that has any wins. */
export const pickDays = (lists: number[][]) => lists.find((l) => l.length > 0) ?? [];
export const bannerKey = (iso: string) => `tuesday:standup-banner:${iso}`;
