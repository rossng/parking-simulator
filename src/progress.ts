/** Settings and best star ratings, kept in this browser only (storage may be unavailable). */
function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: lasts for this session only */
  }
}

const PROGRESS = 'parking-sim-progress-v1';
let stars: Record<string, number> = (() => {
  try {
    return JSON.parse(get(PROGRESS) ?? '{}');
  } catch {
    return {};
  }
})();

export const bestStars = (id: string): number => stars[id] ?? 0;

export function recordStars(id: string, n: number): boolean {
  if (n <= bestStars(id)) return false;
  stars = { ...stars, [id]: n };
  set(PROGRESS, JSON.stringify(stars));
  return true;
}

export const savedVehicle = () => get('parking-sim-vehicle');
export const saveVehicle = (id: string) => set('parking-sim-vehicle', id);
export const savedSteerMode = (): 'circular' | 'linear' => (get('parking-sim-steer-mode') === 'linear' ? 'linear' : 'circular');
export const saveSteerMode = (m: 'circular' | 'linear') => set('parking-sim-steer-mode', m);
