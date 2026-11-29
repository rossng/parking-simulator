/** Best star rating per challenge, kept in this browser only. */
const KEY = 'parking-sim-progress-v1';

type Progress = Record<string, number>;

function load(): Progress {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Progress;
  } catch {
    return {};
  }
}

let cache = load();

export function bestStars(id: string): number {
  return cache[id] ?? 0;
}

export function recordStars(id: string, stars: number): boolean {
  const improved = stars > bestStars(id);
  if (improved) {
    cache = { ...cache, [id]: stars };
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      /* storage unavailable: progress lasts for this session only */
    }
  }
  return improved;
}

const VEHICLE_KEY = 'parking-sim-vehicle';
export function savedVehicle(): string | null {
  try {
    return localStorage.getItem(VEHICLE_KEY);
  } catch {
    return null;
  }
}
export function saveVehicle(id: string): void {
  try {
    localStorage.setItem(VEHICLE_KEY, id);
  } catch {
    /* ignore */
  }
}

const STEER_KEY = 'parking-sim-steer-mode';
export function savedSteerMode(): 'circular' | 'linear' {
  try {
    return localStorage.getItem(STEER_KEY) === 'linear' ? 'linear' : 'circular';
  } catch {
    return 'circular';
  }
}
export function saveSteerMode(m: 'circular' | 'linear'): void {
  try {
    localStorage.setItem(STEER_KEY, m);
  } catch {
    /* ignore */
  }
}
