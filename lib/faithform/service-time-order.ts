type ServiceWhen = { dayOfWeek: number; startTime: string };

/**
 * Service times in date order: Sunday to Saturday, earliest first. Times are
 * the church's wall-clock "HH:MM[:SS]" values, compared numerically so "9:00"
 * never sorts after "10:00". Unreadable times go last within their day; ties
 * keep their order. Shared by the app API, the Church App editor and preview,
 * and the church profile loader, so the dashboard lists services the way
 * iPhone and Android show them.
 */
export function sortServiceTimes<T extends ServiceWhen>(services: T[]): T[];
export function sortServiceTimes<T>(services: T[], when: (service: T) => ServiceWhen): T[];
export function sortServiceTimes<T>(
  services: T[],
  when: (service: T) => ServiceWhen = (service) => service as unknown as ServiceWhen,
): T[] {
  const minutes = (value: string) => {
    const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
    return match ? Number(match[1]) * 60 + Number(match[2]) : Number.POSITIVE_INFINITY;
  };
  return [...services].sort((a, b) => {
    const left = when(a);
    const right = when(b);
    if (left.dayOfWeek !== right.dayOfWeek) return left.dayOfWeek - right.dayOfWeek;
    const diff = minutes(left.startTime) - minutes(right.startTime);
    return Number.isNaN(diff) ? 0 : diff;
  });
}
