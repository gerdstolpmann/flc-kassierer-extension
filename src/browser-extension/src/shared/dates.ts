/** Zeitzone für Datumsangaben in der Buchhaltung. */
export const TIME_ZONE = 'Europe/Berlin';

/** Tag des Zeitpunkts (ISO 8601) in deutscher Zeit, als YYYY-MM-DD. */
export function berlinDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
}
