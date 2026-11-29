import { Generator, bay, boxDrive, carPark, orient, parallel, sidestep, tutorialArea, turnInRoad } from './generators';
import { Rng, pick } from './scenario';
import type { DemoId } from './demos';
import type { CoachMode } from './coach';
import type { Text } from './controls';

/** Live values that tutorial steps can check. */
export interface StepContext {
  wheelDeg: number;
  lockDeg: number;
  /** Distance driven forwards / in reverse since the step began. */
  fwd: number;
  rev: number;
  parked: boolean;
}

export interface Step {
  text: Text;
  done: (c: StepContext) => boolean;
}

export type GuideRule = 'on' | 'off' | 'optional';

export interface Challenge {
  id: string;
  title: string;
  /** One-line objective shown in the HUD. */
  objective: string;
  /** Short briefing paragraph. */
  brief: Text;
  /** Animated demo shown on the briefing and with H in game. */
  demo?: DemoId;
  /** Reference-point coaching, where the layout supports it. */
  coach?: CoachMode;
  guides: GuideRule;
  difficulty: number;
  generator: Generator;
  steps?: Step[];
  /** Exam: a random generator from a pool for every attempt. */
  pool?: { gen: Generator; objective: string; demo: DemoId }[];
}

export interface Chapter {
  title: string;
  challenges: Challenge[];
}


const tutorialSteps: Step[] = [
  {
    text: ({ touch, linear }) =>
      touch
        ? linear
          ? 'Put a finger on the wheel and drag right to turn it right. Keep going until it stops: that is full lock.'
          : 'Put a finger on the wheel rim and turn it clockwise, like a real wheel. Keep going, hand over hand, until it stops: that is full lock.'
        : linear
          ? 'Slide the mouse to the right to turn the wheel right. Keep going until it stops: that is full lock.'
          : 'Move the mouse in a clockwise circle to turn the wheel right. Keep going until it stops: that is full lock.',
    done: (c) => c.wheelDeg >= c.lockDeg - 2,
  },
  {
    text: ({ touch, linear }) =>
      linear
        ? `Now ${touch ? 'drag' : 'slide'} left to bring it back. Stop when the yellow marker is at the top.`
        : `Now ${touch ? 'turn it' : 'circle'} anticlockwise to bring it back. Stop when the yellow marker is at the top.`,
    done: (c) => Math.abs(c.wheelDeg) < 12,
  },
  {
    text: 'Watch the little car: its front wheels point where you steer. Turn one full turn to the left.',
    done: (c) => c.wheelDeg <= -330,
  },
  {
    text: ({ touch }) => `Hold ${touch ? 'the ▲ pedal' : 'W'} to drive forwards. The yellow lines on the ground show where your wheels will go.`,
    done: (c) => c.fwd > 6,
  },
  {
    text: ({ touch }) => `Hold ${touch ? 'the ▼ pedal' : 'S'} to reverse. In reverse the guides switch to show the path behind you.`,
    done: (c) => c.rev > 4,
  },
  {
    text: 'Last one: drive into the coned box and stop with the car straight inside it.',
    done: (c) => c.parked,
  },
];

export const CHAPTERS: Chapter[] = [
  {
    title: 'Getting started',
    challenges: [
      {
        id: 'tutorial',
        title: 'Controls',
        objective: '',
        brief: ({ touch, linear }) =>
          touch
            ? linear
              ? 'Drag across the steering wheel to turn it: right to turn right, left to turn left. The pedals on the right drive forwards and back.'
              : 'The steering wheel on screen works like the real thing: put your fingers on the rim and turn it. The pedals on the right drive forwards and back.'
            : linear
              ? 'Your mouse turns the steering wheel. Slide it right to turn right and left to turn left.'
              : 'Your mouse is your hands on the steering wheel. Move it in circles to turn the wheel, just like the real thing.',
        guides: 'on',
        difficulty: 0,
        generator: tutorialArea,
        steps: tutorialSteps,
      },
      {
        id: 'box-fwd',
        title: 'Stop in the box',
        objective: 'Drive into the coned box and stop',
        brief: 'Steer into the box and stop with the whole car inside. Your first reference point: stop when the middle cones are level with you, out of your side window. Which part lines up depends on your car.',
        demo: 'box-fwd',
        coach: 'guided',
        guides: 'on',
        difficulty: 0.2,
        generator: boxDrive(1),
      },
      {
        id: 'box-rev',
        title: 'Reverse into the box',
        objective: 'Reverse into the coned box and stop',
        brief: 'Now the box is behind you. In reverse the back of the car follows the rear wheels, and the front swings out. Same reference point as before, but this time you call it.',
        demo: 'box-rev',
        coach: 'call',
        guides: 'on',
        difficulty: 0.2,
        generator: boxDrive(-1),
      },
    ],
  },
  {
    title: 'Steering feel',
    challenges: [
      {
        id: 'sidestep-fwd',
        title: 'Sidestep',
        objective: 'Move across into the box, ending up straight',
        brief: 'The box is beside your path, facing the same way as you. Moving the car sideways takes two opposite turns of the wheel.',
        demo: 'sidestep-fwd',
        guides: 'on',
        difficulty: 0.3,
        generator: sidestep(1),
      },
      {
        id: 'sidestep-rev',
        title: 'Sidestep in reverse',
        objective: 'Reverse across into the box, ending up straight',
        brief: 'Same again, backwards. This is the core movement of parallel parking.',
        demo: 'sidestep-rev',
        guides: 'on',
        difficulty: 0.4,
        generator: sidestep(-1),
      },
      {
        id: 'turn-wide',
        title: 'Turn in the road',
        objective: 'Turn round to face the other way in the opposite lane',
        brief: 'The road is too narrow to turn in one go. Turn round with forward and reverse moves, without touching the kerbs.',
        demo: 'turn',
        guides: 'on',
        difficulty: 0.15,
        generator: turnInRoad,
      },
    ],
  },
  {
    title: 'Bay parking',
    challenges: [
      {
        id: 'bay-fwd',
        title: 'Drive into a bay',
        objective: 'Drive forwards into the marked bay',
        brief: 'Turn into the empty bay and stop straight between the lines.',
        demo: 'bay-fwd',
        guides: 'on',
        difficulty: 0.1,
        generator: bay(false),
      },
      {
        id: 'bay-rev',
        title: 'Reverse into a bay',
        objective: 'Reverse into the marked bay',
        brief: 'Learn the reference points. Watch for each highlighted cue on your car and in the world, and act the moment it turns green.',
        demo: 'bay-rev',
        coach: 'guided',
        guides: 'on',
        difficulty: 0.25,
        generator: bay(true),
      },
      {
        id: 'bay-rev-busy',
        title: 'Busy car park',
        objective: 'Reverse into the marked bay',
        brief: 'Call it yourself: no highlights now. Act when you see each reference point and you’ll see how close you were.',
        demo: 'bay-rev',
        coach: 'call',
        guides: 'off',
        difficulty: 0.55,
        generator: orient(bay(true), { mirror: true }),
      },
    ],
  },
  {
    title: 'Parallel parking',
    challenges: [
      {
        id: 'parallel-easy',
        title: 'Big gap',
        objective: 'Reverse into the gap, close to the kerb',
        brief: 'Learn the reference points: what to look for, and what to do when you see it. Act the moment each cue turns green.',
        demo: 'parallel',
        coach: 'guided',
        guides: 'on',
        difficulty: 0.1,
        generator: parallel(false),
      },
      {
        id: 'parallel-mid',
        title: 'No guides',
        objective: 'Reverse into the gap, close to the kerb',
        brief: 'Call it yourself: a smaller gap and no highlights. Act on each reference point and get instant timing feedback.',
        demo: 'parallel',
        coach: 'call',
        guides: 'off',
        difficulty: 0.45,
        generator: parallel(false),
      },
      {
        id: 'parallel-hard',
        title: 'Tight street',
        objective: 'Find the gap and parallel park',
        brief: 'Drive up, line up and park in a tight gap with no help. Your reference points are scored afterwards.',
        demo: 'parallel',
        coach: 'debrief',
        guides: 'off',
        difficulty: 0.8,
        generator: parallel(true),
      },
    ],
  },
  {
    title: 'No aids',
    challenges: [
      {
        id: 'turn-narrow',
        title: 'Narrow street',
        objective: 'Turn round to face the other way in the opposite lane',
        brief: 'A narrow street with parked cars. Use as few moves as you can.',
        demo: 'turn',
        guides: 'off',
        difficulty: 0.85,
        generator: turnInRoad,
      },
      {
        id: 'bay-tight',
        title: 'Tight bays',
        objective: 'Reverse into the marked bay',
        brief: 'Narrow bays, a narrow aisle and no help. Afterwards you’ll see how well you timed each reference point.',
        demo: 'bay-rev',
        coach: 'debrief',
        guides: 'off',
        difficulty: 0.95,
        generator: orient(bay(true), { mirror: true, rotate: true }),
      },
      {
        id: 'exam',
        title: 'The exam',
        objective: '',
        brief: 'A random manoeuvre on a random layout, with no aids. Three stars on this means you can really park.',
        coach: 'debrief',
        guides: 'off',
        difficulty: 0.85,
        generator: turnInRoad,
        pool: [
          { gen: orient(bay(true), { mirror: true, rotate: true }), objective: 'Reverse into the marked bay', demo: 'bay-rev' },
          { gen: orient(bay(false), { mirror: true, rotate: true }), objective: 'Drive forwards into the marked bay', demo: 'bay-fwd' },
          { gen: orient(parallel(true), { rotate: true }), objective: 'Find the gap and parallel park', demo: 'parallel' },
          { gen: orient(turnInRoad, { rotate: true }), objective: 'Turn round to face the other way', demo: 'turn' },
        ],
      },
    ],
  },
];

export const ALL_CHALLENGES = CHAPTERS.flatMap((c) => c.challenges);

/** Practice: any manoeuvre at any difficulty, guides optional, layouts rotate. */
export interface PracticeType {
  id: string;
  title: string;
  desc: string;
  objective: string;
  demo: DemoId;
  gen: Generator;
}

export const PRACTICE: PracticeType[] = [
  { id: 'sidestep', desc: 'Shift sideways into a box, backwards', title: 'Sidestep (reverse)', objective: 'Reverse across into the box', demo: 'sidestep-rev', gen: orient(sidestep(-1), { rotate: true, mirror: true }) },
  { id: 'turn', desc: 'Face the other way on a narrow road', title: 'Turn in the road', objective: 'Turn round to face the other way', demo: 'turn', gen: orient(turnInRoad, { rotate: true }) },
  { id: 'bay-fwd', desc: 'Nose first into a parking bay', title: 'Bay: forwards', objective: 'Drive forwards into the marked bay', demo: 'bay-fwd', gen: orient(bay(false), { rotate: true, mirror: true }) },
  { id: 'bay-rev', desc: 'Back into a parking bay', title: 'Bay: reverse', objective: 'Reverse into the marked bay', demo: 'bay-rev', gen: orient(bay(true), { rotate: true, mirror: true }) },
  { id: 'parallel', desc: 'Reverse into a gap from alongside', title: 'Parallel park', objective: 'Reverse into the gap, close to the kerb', demo: 'parallel', gen: orient(parallel(false), { rotate: true }) },
  { id: 'parallel-full', desc: 'Drive up, line up and park', title: 'Parallel park (full)', objective: 'Find the gap and parallel park', demo: 'parallel', gen: orient(parallel(true), { rotate: true }) },
];

export const DIFFICULTIES = [
  { label: 'Easy', d: 0.15 },
  { label: 'Medium', d: 0.5 },
  { label: 'Hard', d: 0.9 },
];

export const FREE_DRIVE: Challenge = {
  id: 'free',
  title: 'Free drive',
  objective: 'Drive anywhere. Pause for the menu.',
  brief: 'An open car park to practise in at your own pace.',
  guides: 'optional',
  difficulty: 0,
  generator: carPark,
};

export function practiceChallenge(type: PracticeType, d: number): Challenge {
  return {
    id: `practice-${type.id}`,
    title: type.title,
    objective: type.objective,
    brief: ({ touch }) => `A new random layout every time. ${touch ? 'Tap the guides button' : 'Press G'} to toggle the guides.`,
    demo: type.demo,
    coach: 'call',
    guides: 'optional',
    difficulty: d,
    generator: type.gen,
  };
}

/** Resolve exam pools into a concrete challenge for this attempt. */
export function resolveAttempt(c: Challenge, rng: Rng): Challenge {
  if (!c.pool) return c;
  const p = pick(rng, c.pool);
  return { ...c, generator: p.gen, objective: p.objective, demo: p.demo };
}
