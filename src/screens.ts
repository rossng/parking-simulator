import { CAR_PRESETS, CarSpec, lockDeg, rearOverhang } from './config';
import { ALL_CHALLENGES, CHAPTERS, Challenge, DIFFICULTIES, PRACTICE } from './challenges';
import { bestStars } from './progress';
import { DemoPlayer } from './demos';
import type { MomentResult } from './coach';
import { controls, say } from './controls';

export type MenuView = 'home' | 'learn' | 'practice' | 'garage';

export type Action =
  | { type: 'play'; id: string }
  | { type: 'continue' }
  | { type: 'practice'; id: string }
  | { type: 'free' }
  | { type: 'start' }
  | { type: 'resume' }
  | { type: 'restart' }
  | { type: 'newLayout' }
  | { type: 'next' }
  | { type: 'menu' }
  | { type: 'view'; view: MenuView }
  | { type: 'vehicle'; id: string }
  | { type: 'steerMode' };

export interface ResultInfo {
  stars: number;
  moves: number;
  par: number;
  contacts: number;
  seconds: number;
  improved: boolean;
  tutorial: boolean;
  hasNext: boolean;
  moments?: MomentResult[];
}

const stars = (n: number, max = 3) =>
  `<span class="stars">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const act = (a: Action) => `data-action='${JSON.stringify(a)}'`;

// --- Pictograms for the practice cards ---------------------------------------
const car = (x: number, y: number, w: number, h: number, cls = 'pc') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" class="${cls}"/>`;
const me = (x: number, y: number, w = 24, h = 12) => car(x, y, w, h, 'me');
const path = (d: string) => `<path d="${d}" class="route" marker-end="url(#ah)"/>`;
const DEFS = `<defs><marker id="ah" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="ahead"/></marker></defs>`;
const bays = (fill: boolean[]) =>
  fill.map((f, i) => `<line x1="${8 + i * 18}" y1="4" x2="${8 + i * 18}" y2="30" class="mark"/>${f ? car(10 + i * 18, 6, 14, 22) : ''}`).join('') +
  `<line x1="${8 + fill.length * 18}" y1="4" x2="${8 + fill.length * 18}" y2="30" class="mark"/>`;
const kerb = `<rect x="0" y="0" width="120" height="8" class="kerb"/>`;

const PICTOS: Record<string, string> = {
  sidestep: `${me(78, 44)}<rect x="20" y="14" width="30" height="16" rx="3" class="slot"/>${path('M 76 50 C 60 50, 64 22, 50 22')}`,
  turn: `<rect x="0" y="0" width="120" height="7" class="kerb"/><rect x="0" y="63" width="120" height="7" class="kerb"/>${me(14, 42)}${path('M 40 48 Q 62 46, 66 16')}${path('M 64 14 Q 54 34, 80 42')}${path('M 82 40 Q 92 24, 60 18')}`,
  'bay-fwd': `${bays([true, true, false, true, true, false])}${me(4, 48)}${path('M 30 54 Q 50 54, 52 32')}`,
  'bay-rev': `${bays([true, false, false, true, true, false])}${me(84, 48)}${path('M 82 54 Q 52 54, 52 32')}`,
  parallel: `${kerb}${car(4, 10, 26, 12)}${car(84, 10, 30, 12)}${me(86, 32)}${path('M 84 38 C 70 38, 62 16, 34 16')}`,
  'parallel-full': `${kerb}${car(4, 10, 26, 12)}${car(84, 10, 30, 12)}${me(4, 46)}${path('M 30 52 L 104 52 Q 112 48, 106 40')}${path('M 96 36 C 74 36, 62 16, 34 16')}`,
};
const picto = (id: string) => `<svg viewBox="0 0 120 70" class="picto">${DEFS}${PICTOS[id] ?? ''}</svg>`;

// --- Vehicle traits as simple bars ----------------------------------------
function traits(s: CarSpec): { label: string; v: number }[] {
  const turning = 2 * Math.hypot(s.wheelbase / Math.tan((s.maxRoadWheelAngleDeg * Math.PI) / 180) + s.width / 2, s.wheelbase + s.frontOverhang);
  const turns = (2 * lockDeg(s)) / 360;
  const clamp = (x: number) => Math.max(0.08, Math.min(1, x));
  return [
    { label: 'Size', v: clamp((s.length + rearOverhang(s) * 0 - 3.3) / 2.3) },
    { label: 'Turning circle', v: clamp((turning - 9) / 5) },
    { label: 'Wheel turns', v: clamp((turns - 2.3) / 1.5) },
  ];
}

function lessonSub(c: Challenge): string {
  if (c.steps) return 'Learn how to steer and drive';
  if (c.pool) return 'A random manoeuvre, no aids';
  return c.objective;
}

/** Full-screen cards for everything that isn't driving. */
export class Screens {
  readonly root = document.createElement('div');
  private practiceD = DIFFICULTIES[0].d;
  private primary: Action | null = null;
  private vehicleId = CAR_PRESETS[0].id;
  view: MenuView = 'home';

  constructor(
    parent: HTMLElement,
    private onAction: (a: Action) => void,
  ) {
    parent.append(this.root);
    this.root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action], [data-diff]');
      if (!t) return;
      if (t.dataset.diff) {
        this.practiceD = Number(t.dataset.diff);
        this.root.querySelectorAll('[data-diff]').forEach((b) => b.classList.toggle('sel', b === t));
        return;
      }
      this.onAction(JSON.parse(t.dataset.action!) as Action);
    });
    addEventListener('keydown', (e) => {
      if (this.root.style.display === 'none') return;
      if (this.primary && e.code === 'Enter') {
        e.preventDefault();
        this.onAction(this.primary);
      } else if (e.code === 'Escape' && this.view !== 'home' && this.isMenu) {
        this.onAction({ type: 'view', view: 'home' });
      }
    });
  }

  get difficulty(): number {
    return this.practiceD;
  }

  private isMenu = false;

  hide(): void {
    this.demo?.stop();
    this.demo = null;
    this.root.style.display = 'none';
    this.primary = null;
    this.isMenu = false;
  }

  private demo: DemoPlayer | null = null;

  private show(html: string, primary: Action | null, cls = 'dim'): void {
    this.demo?.stop();
    this.demo = null;
    this.root.innerHTML = html;
    this.root.className = `screen ${cls}`;
    this.root.style.display = '';
    this.primary = primary;
  }

  /** Render one of the menu views. */
  menu(view: MenuView, vehicleId: string, nextId: string | null): void {
    this.view = view;
    this.vehicleId = vehicleId;
    this.isMenu = true;
    switch (view) {
      case 'home':
        return this.home(nextId);
      case 'learn':
        return this.learn(nextId);
      case 'practice':
        return this.practice();
      case 'garage':
        return this.garage();
    }
  }

  /** Segmented switch between circular and linear steering. */
  private steerToggle(): string {
    const icon = (lin: boolean) =>
      lin
        ? '<svg viewBox="0 0 24 24"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>'
        : '<svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.05-4.95M19 4v4h-4"/></svg>';
    return `<button class="steer-toggle" ${act({ type: 'steerMode' })} title="How you turn the wheel">
      <small>Steering</small>
      <span class="opts"><span class="${controls.linear ? '' : 'sel'}">${icon(false)}${controls.touch ? 'Turn' : 'Circles'}</span><span class="${controls.linear ? 'sel' : ''}">${icon(true)}Slide</span></span>
    </button>`;
  }

  private back(): string {
    return `<button class="back" ${act({ type: 'view', view: 'home' })}>← Back</button>`;
  }

  private home(nextId: string | null): void {
    const done = ALL_CHALLENGES.filter((c) => bestStars(c.id) > 0).length;
    const total = ALL_CHALLENGES.length;
    const next = ALL_CHALLENGES.find((c) => c.id === nextId);
    const v = CAR_PRESETS.find((p) => p.id === this.vehicleId)!;
    const learnCta = next ? (done === 0 ? 'Start learning' : `Continue: ${esc(next.title)}`) : 'Course complete';
    this.show(
      `<div class="home">
        <div class="brand">
          <h1>Parking<br/>Simulator</h1>
          <p>${controls.touch ? 'Turn the wheel with your fingers' : 'Steer with your mouse'} like a real wheel. Learn to park properly.</p>
        </div>
        <div class="tiles">
          <button class="tile hero" ${act(next ? { type: 'continue' } : { type: 'view', view: 'learn' })}>
            <span class="tile-k">Learn</span>
            <span class="tile-t">${learnCta}</span>
            <span class="progress"><i style="width:${(done / total) * 100}%"></i></span>
            <span class="tile-s">${done} of ${total} lessons</span>
          </button>
          <button class="tile link" ${act({ type: 'view', view: 'learn' })}>
            <span class="tile-k">All lessons</span><span class="tile-s">Pick any lesson</span>
          </button>
          <button class="tile" ${act({ type: 'view', view: 'practice' })}>
            <span class="tile-k">Practice</span><span class="tile-s">Endless random layouts</span>
          </button>
          <button class="tile" ${act({ type: 'free' })}>
            <span class="tile-k">Free drive</span><span class="tile-s">An open car park</span>
          </button>
        </div>
        <div class="chips-row">
          <button class="vehicle-chip" ${act({ type: 'view', view: 'garage' })}>
            <span class="swatch" style="background:#${v.color.toString(16).padStart(6, '0')}"></span>
            <span><small>Your vehicle</small>${esc(v.name)}</span><span class="chev">›</span>
          </button>
          ${this.steerToggle()}
        </div>
      </div>`,
      next ? { type: 'continue' } : null,
      'home-bg',
    );
  }

  private learn(nextId: string | null): void {
    const chapters = CHAPTERS.map(
      (ch, ci) => `
      <section class="chap">
        <div class="chap-h"><span class="num">${ci + 1}</span>${esc(ch.title)}</div>
        <div class="lessons">
          ${ch.challenges
            .map((c) => {
              const b = bestStars(c.id);
              const badge = c.steps ? (b ? '<span class="done">✓ Done</span>' : '') : stars(b);
              return `<button class="lesson ${c.id === nextId ? 'next' : ''} ${b ? 'complete' : ''}" ${act({ type: 'play', id: c.id })}>
                ${c.id === nextId ? '<span class="up">Up next</span>' : ''}
                <span class="l-t">${esc(c.title)}</span>
                <span class="l-s">${esc(lessonSub(c))}</span>
                <span class="l-b">${badge}${c.guides === 'off' ? '<span class="noaid">No guides</span>' : ''}</span>
              </button>`;
            })
            .join('')}
        </div>
      </section>`,
    ).join('');
    this.show(`<div class="page">${this.back()}<h2 class="page-t">Lessons</h2><div class="chaps">${chapters}</div></div>`, null);
  }

  private practice(): void {
    const diffs = DIFFICULTIES.map(
      (d) => `<button class="seg ${d.d === this.practiceD ? 'sel' : ''}" data-diff="${d.d}">${d.label}</button>`,
    ).join('');
    const cards = PRACTICE.map(
      (p) => `<button class="pcard" ${act({ type: 'practice', id: p.id })}>
        ${picto(p.id)}
        <span class="l-t">${esc(p.title)}</span>
        <span class="l-s">${esc(p.desc)}</span>
      </button>`,
    ).join('');
    this.show(
      `<div class="page">${this.back()}
        <div class="page-head"><h2 class="page-t">Practice</h2><div class="segs">${diffs}</div></div>
        <p class="page-sub">A new random layout every time. Guides can be toggled with G.</p>
        <div class="pgrid">${cards}</div>
      </div>`,
      null,
    );
  }

  private garage(): void {
    const cards = CAR_PRESETS.map((p) => {
      const bars = traits(p)
        .map((t) => `<div class="trait"><span>${t.label}</span><i><b style="width:${(t.v * 100).toFixed(0)}%"></b></i></div>`)
        .join('');
      return `<button class="vcard ${p.id === this.vehicleId ? 'sel' : ''}" ${act({ type: 'vehicle', id: p.id })}>
        <span class="v-h"><span class="swatch" style="background:#${p.color.toString(16).padStart(6, '0')}"></span>${esc(p.name)}</span>
        <span class="l-s">${esc(p.blurb)}</span>
        ${bars}
      </button>`;
    }).join('');
    this.show(
      `<div class="garage">
        ${this.back()}
        <h2 class="page-t">Garage</h2>
        <div class="vlist">${cards}</div>
        <button class="primary big" ${act({ type: 'view', view: 'home' })}>Done</button>
      </div>`,
      { type: 'view', view: 'home' },
      'garage-bg',
    );
  }

  briefing(c: Challenge, kicker: string): void {
    this.isMenu = false;
    this.show(
      `<div class="card brief">
        <div class="kicker">${esc(kicker)}</div>
        <h2>${esc(c.title)}</h2>
        <p>${esc(say(c.brief))}</p>
        ${c.demo ? '<div class="demo-slot"></div>' : ''}
        ${c.guides === 'off' ? '<div class="badges"><span class="badge off">No guides</span></div>' : ''}
        <button class="primary big" ${act({ type: 'start' })}>${controls.touch ? 'Take the wheel' : 'Click to take the wheel'}</button>
        <p class="hint">${
          controls.touch
            ? `${controls.linear ? 'Drag across the wheel' : 'Turn the wheel'} to steer · hold ▲ / ▼ to drive · pinch to zoom`
            : `${controls.linear ? 'Slide the mouse left / right' : 'Mouse in circles'} to steer · W / S to drive · scroll to zoom · Esc to pause`
        }</p>
        <button class="linkbtn" ${act({ type: 'menu' })}>Back to menu</button>
      </div>`,
      { type: 'start' },
    );
    if (c.demo) {
      this.demo = new DemoPlayer(c.demo);
      this.root.querySelector('.demo-slot')!.append(this.demo.el);
    }
  }

  pause(canNewLayout: boolean): void {
    this.isMenu = false;
    this.show(
      `<div class="card pause">
        <h2>Paused</h2>
        <button class="primary big" ${act({ type: 'resume' })}>Resume</button>
        <div class="pause-steer">${this.steerToggle()}</div>
        <div class="btns">
          <button class="ghost" ${act({ type: 'restart' })}>Restart</button>
          ${canNewLayout ? `<button class="ghost" ${act({ type: 'newLayout' })}>New layout</button>` : ''}
          <button class="ghost" ${act({ type: 'menu' })}>Menu</button>
        </div>
        <p class="hint">Shift creep · Space brake · C camera · G guides · M mirrors · V cutaway · H show me how · Q/E look (driver view)</p>
      </div>`,
      { type: 'resume' },
    );
  }

  result(r: ResultInfo): void {
    this.isMenu = false;
    const mins = Math.floor(r.seconds / 60);
    const secs = Math.floor(r.seconds % 60).toString().padStart(2, '0');
    let advice = '';
    if (!r.tutorial) {
      const parTxt = `in ${r.par} move${r.par > 1 ? 's' : ''}`;
      if (r.stars === 3) advice = 'Clean, efficient and no contact. Perfect.';
      else if (r.contacts > 0 && r.moves > r.par) advice = `Next time: no contact, and try it ${parTxt}.`;
      else if (r.contacts > 0) advice = 'Great positioning. Now do it without touching anything.';
      else advice = `No contact. Try it ${parTxt} for three stars.`;
    }
    const next: Action = r.hasNext ? { type: 'next' } : { type: 'newLayout' };
    this.show(
      `<div class="card result">
        <h2>${r.tutorial ? 'You have the controls' : 'Parked!'}</h2>
        ${r.tutorial ? '<p>That is all there is to it. Now put it to use.</p>' : stars(r.stars)}
        ${r.improved && !r.tutorial ? '<div class="newbest">New best</div>' : ''}
        ${
          r.tutorial
            ? ''
            : `<div class="stats">
            <div><b>${r.moves}</b><span>moves (par ${r.par})</span></div>
            <div><b>${r.contacts}</b><span>contacts</span></div>
            <div><b>${mins}:${secs}</b><span>time</span></div>
          </div>
          <p class="advice">${advice}</p>`
        }
        ${
          r.moments?.length
            ? `<div class="debrief"><h4>Your reference points</h4>${r.moments
                .map(
                  (m) => `<div class="dm"><span class="v ${m.verdict}">${m.verdict === 'perfect' ? 'Perfect' : m.verdict === 'good' ? 'Good' : m.verdict === 'missed' ? 'Missed' : m.verdict === 'early' ? 'Early' : 'Late'}</span>
                  <span class="dm-t"><b>${esc(m.cue)}</b><small>${esc(m.action)} · ${esc(m.detail)}</small></span></div>`,
                )
                .join('')}</div>`
            : ''
        }
        <button class="primary big" ${act(next)}>${r.hasNext ? 'Next lesson →' : 'Another layout →'}</button>
        <div class="btns">
          ${r.hasNext && !r.tutorial ? `<button class="ghost" ${act({ type: 'newLayout' })}>Try a new layout</button>` : ''}
          <button class="ghost" ${act({ type: 'menu' })}>Menu</button>
        </div>
      </div>`,
      next,
    );
  }
}
