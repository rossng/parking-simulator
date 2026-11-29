/**
 * Vehicle specifications. All distances in metres, angles in degrees.
 *
 * Steering is modelled with a constant steering ratio: every `steeringRatio`
 * degrees of steering-wheel rotation turns the (bicycle-model) road wheel by
 * one degree. Lock is reached at `maxRoadWheelAngleDeg`, so lock-to-lock turns
 * = 2 * steeringRatio * maxRoadWheelAngleDeg / 360.
 */
export interface CarSpec {
  id: string;
  name: string;
  /** One plain-language line for the garage. */
  blurb: string;
  /** Body style used by the procedural model. */
  body: 'city' | 'hatch' | 'suv' | 'van';
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  /** Distance between left and right wheel centres. */
  track: number;
  /** Front bumper to front axle. Rear overhang is derived. */
  frontOverhang: number;
  wheelRadius: number;
  wheelWidth: number;
  steeringRatio: number;
  /** Mean (bicycle-model) road-wheel angle at full lock. */
  maxRoadWheelAngleDeg: number;
  driverSide: 'left' | 'right';
  /** Driver eye height above the ground. */
  eyeHeight: number;
  color: number;
}

export const CAR_PRESETS: CarSpec[] = [
  {
    id: 'hatchback',
    name: 'Hatchback',
    body: 'hatch',
    blurb: 'The all-rounder. A good place to start.',
    length: 4.3,
    width: 1.8,
    height: 1.45,
    wheelbase: 2.65,
    track: 1.55,
    frontOverhang: 0.9,
    wheelRadius: 0.32,
    wheelWidth: 0.22,
    steeringRatio: 15,
    maxRoadWheelAngleDeg: 33,
    driverSide: 'right',
    eyeHeight: 1.15,
    color: 0xff6b4a,
  },
  {
    id: 'city',
    name: 'City car',
    body: 'city',
    blurb: 'Small and nimble. Turns tightly, easy to park.',
    length: 3.6,
    width: 1.65,
    height: 1.5,
    wheelbase: 2.4,
    track: 1.45,
    frontOverhang: 0.65,
    wheelRadius: 0.29,
    wheelWidth: 0.19,
    steeringRatio: 14,
    maxRoadWheelAngleDeg: 36,
    driverSide: 'right',
    eyeHeight: 1.18,
    color: 0x3ec5ff,
  },
  {
    id: 'suv',
    name: 'SUV',
    body: 'suv',
    blurb: 'Big and tall. Needs more room and more turns of the wheel.',
    length: 4.9,
    width: 1.95,
    height: 1.7,
    wheelbase: 2.95,
    track: 1.65,
    frontOverhang: 0.95,
    wheelRadius: 0.37,
    wheelWidth: 0.25,
    steeringRatio: 16,
    maxRoadWheelAngleDeg: 34,
    driverSide: 'right',
    eyeHeight: 1.4,
    color: 0x2fd39a,
  },
  {
    id: 'van',
    name: 'Panel van',
    body: 'van',
    blurb: 'Long and heavy to steer. The real challenge.',
    length: 5.4,
    width: 2.0,
    height: 2.1,
    wheelbase: 3.4,
    track: 1.72,
    frontOverhang: 0.95,
    wheelRadius: 0.36,
    wheelWidth: 0.23,
    steeringRatio: 18,
    maxRoadWheelAngleDeg: 36,
    driverSide: 'right',
    eyeHeight: 1.6,
    color: 0xffc93c,
  },
];

export const DEFAULT_CAR = CAR_PRESETS[0];

/** Steering-wheel angle at full lock (each way), degrees. */
export function lockDeg(spec: CarSpec): number {
  return spec.steeringRatio * spec.maxRoadWheelAngleDeg;
}

export function rearOverhang(spec: CarSpec): number {
  return spec.length - spec.wheelbase - spec.frontOverhang;
}

/** Distance from rear axle forward to the geometric centre of the body. */
export function centreOffset(spec: CarSpec): number {
  return spec.length / 2 - rearOverhang(spec);
}

export const DEG = Math.PI / 180;
