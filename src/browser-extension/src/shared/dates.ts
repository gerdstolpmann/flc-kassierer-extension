/** Zeitzone für Datumsangaben in der Buchhaltung. */
export const TIME_ZONE = 'Europe/Berlin';

/** Tag des Zeitpunkts (ISO 8601) in deutscher Zeit, als YYYY-MM-DD. */
export function berlinDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
}

/** Beginn des Tages `date` (YYYY-MM-DD) in deutscher Zeit, als ISO 8601 mit Offset. */
export function berlinMidnight(date: string): string {
  // Offset zu Mitternacht UTC des Tages; die Zeitumstellung liegt erst um
  // 2 bzw. 3 Uhr deutscher Zeit, Mitternacht hat also denselben Offset.
  const probe = new Date(`${date}T00:00:00Z`);
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(probe)
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(name ?? '');
  const offset = m ? `${m[1]}:${m[2] ?? '00'}` : '+00:00';
  return `${date}T00:00:00${offset}`;
}
