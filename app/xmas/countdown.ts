export type ChristmasCountdown = {
  targetYear: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
  isChristmasDay: boolean;
  decemberProgress: number;
};

export function getChristmasCountdown(now: Date = new Date()): ChristmasCountdown {
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed, 11 = December
  const day = now.getDate();

  if (month === 11 && day === 25) {
    return {
      targetYear: year,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMs: 0,
      isChristmasDay: true,
      decemberProgress: 100,
    };
  }

  const targetYear = month === 11 && day > 25 ? year + 1 : year;
  const target = new Date(targetYear, 11, 25, 0, 0, 0, 0);
  const diffMs = Math.max(0, target.getTime() - now.getTime());

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  // Progress from Dec 1 00:00 of the target year's season to Dec 25 00:00
  const seasonStart = new Date(targetYear, 11, 1, 0, 0, 0, 0).getTime();
  const seasonSpan = target.getTime() - seasonStart;
  const rawProgress = ((now.getTime() - seasonStart) / seasonSpan) * 100;
  const decemberProgress = Math.max(0, Math.min(100, Math.round(rawProgress)));

  return {
    targetYear,
    days,
    hours,
    minutes,
    seconds,
    totalMs: diffMs,
    isChristmasDay: false,
    decemberProgress,
  };
}
