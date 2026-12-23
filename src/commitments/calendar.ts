import { isCivilDate } from "@/transactions/parse-transaction";

export function addMonthsClamped(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  return `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

export function dueOnDay(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  return `${year}-${String(month).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

export function nextMonth(today: string): string {
  const [year, month] = today.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month, 1));
  return `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthRange(mes: string): { de: string; ate: string } {
  const [year, month] = mes.split("-").map(Number);
  return { de: `${mes}-01`, ate: dueOnDay(year, month, 31) };
}

export function firstRecurrenceDue(startsOn: string, dueDay: number): string {
  const [year, month] = startsOn.split("-").map(Number);
  const candidate = dueOnDay(year, month, dueDay);
  if (candidate >= startsOn) return candidate;
  return addMonthsClamped(dueOnDay(year, month, dueDay), 1);
}

export function eachMonthDue(firstDue: string, lastMonth: string, dueDay: number): string[] {
  const dues: string[] = [];
  let current = firstDue;
  while (current.slice(0, 7) <= lastMonth) {
    dues.push(current);
    const [year, month] = current.split("-").map(Number);
    const next = new Date(Date.UTC(year, month, 1));
    current = dueOnDay(next.getUTCFullYear(), next.getUTCMonth() + 1, dueDay);
  }
  return dues;
}

export function isYearMonth(value: string): boolean {
  return /^\d{4}-\d{2}$/.test(value) && isCivilDate(`${value}-01`);
}