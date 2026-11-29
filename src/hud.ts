import { CarSpec, lockDeg, rearOverhang } from './config';
import { HAND_MAX } from './steering';
import { DemoId, DemoPlayer } from './demos';
import type { CoachView, MomentResult } from './coach';

const SVG = 'http://www.w3.org/2000/svg';
const RAD = 180 / Math.PI;

export interface HudState {
  wheelDeg: number;
  handX: number;
  handY: number;
  handActive: boolean;
  leftRad: number;
  rightRad: number;
  gear: 'D' | 'R';
  moving: boolean;
  /** 0..1 progress of holding still in the target. */
  hold: number;
  contact: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

/** Fraction of a turn as a friendly label: "¾ turn left", "1½ turns right". */
export function turnsLabel(deg: number): string {
  const q = Math.round(Math.abs(deg) / 90);
  if (q === 0) return Math.abs(deg) < 15 ? 'straight' : deg > 0 ? 'slightly right' : 'slightly left';
  const whole = Math.floor(q / 4);
  const frac = ['', '¼', '½', '¾'][q % 4];
  const n = `${whole || ''}${frac}` || '0';
  return `${n} turn${q > 4 ? 's' : ''} ${deg > 0 ? 'right' : 'left'}`;
}

/**
 * The in-game HUD is deliberately small: an objective line at the top and a
 * single steering cluster at the bottom (wheel, lock bar, front wheels, gear).
 */
export class Hud {
  readonly root = el('div', 'hud');
  private objective = el('div', 'objective');
  private kicker = el('div', 'kicker');
  private objText = el('div', 'text');
  private stepDots = el('div', 'steps');
  private holdBar = el('div', 'hold', '<i></i>');
  private cluster = el('div', 'cluster');
  private wheelRot!: SVGGElement;
  private wheelRim!: SVGCircleElement;
  private hand!: SVGCircleElement;
  private turnsSvg = document.createElementNS(SVG, 'svg');
  private turnsMarker!: SVGLineElement;
  private turnsText = el('div', 'turns-text');
  private mini = document.createElementNS(SVG, 'svg');
  private fl!: SVGGElement;
  private fr!: SVGGElement;
  private gear = el('div', 'gear');
  private tips = el('div', 'tips');
  private coach = el('div', 'coach');
  private verdictEl = el('div', 'verdict');
  private verdictTimer = 0;
  private toastEl = el('div', 'toast');
  private contact = el('div', 'contact', 'Contact!');
  private keys = el(
    'div',
    'keyline',
    [
      ['H', 'show me how'],
      ['C', 'camera'],
      ['+ −', 'zoom'],
      ['G', 'guides'],
      ['M', 'mirrors'],
      ['V', 'cutaway'],
      ['Esc', 'pause'],
    ]
      .map(([k, label]) => `<div><b>${label}</b><span>${k}</span></div>`)
      .join(''),
  );
  private lock = 495;
  private toastTimer = 0;

  constructor(parent: HTMLElement) {
    this.objective.append(this.kicker, this.objText, this.stepDots, this.holdBar);
    const wheelCol = el('div', 'wheel-col');
    wheelCol.append(this.buildWheel(), this.turnsSvg, this.turnsText);
    this.turnsSvg.classList.add('turnbar');
    this.mini.classList.add('mini');
    this.cluster.append(this.mini, wheelCol, this.gear);
    this.root.append(this.objective, this.coach, this.cluster, this.tips, this.toastEl, this.verdictEl, this.contact, this.keys);
    parent.append(this.root);
  }

  private buildWheel(): SVGSVGElement {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '-110 -110 220 220');
    s.classList.add('wheel');
    s.innerHTML = `
      <g class="rot">
        <circle r="86" class="rim"/>
        <path d="M -80 7 L -24 11 A 26 26 0 0 0 24 11 L 80 7 L 80 -7 L 24 -7 A 26 26 0 0 0 -24 -7 L -80 -7 Z" class="spoke"/>
        <path d="M -11 22 L -9 82 L 9 82 L 11 22 Z" class="spoke"/>
        <circle r="24" class="hub"/>
        <rect x="-6" y="-97" width="12" height="20" rx="3" class="marker"/>
      </g>
      <circle r="10" class="hand"/>`;
    this.wheelRot = s.querySelector('.rot')!;
    this.wheelRim = s.querySelector('.rim')!;
    this.hand = s.querySelector('.hand')!;
    return s;
  }

  setSpec(spec: CarSpec): void {
    this.lock = lockDeg(spec);
    // Lock bar with a tick every half turn.
    const W = 140;
    let ticks = '';
    const halves = Math.floor((this.lock / 180) * 1.0001);
    for (let h = -halves; h <= halves; h++) {
      const x = (W / 2) * (1 + (h * 180) / this.lock);
      ticks += `<line x1="${x}" x2="${x}" y1="${h % 2 ? 7 : 4}" y2="${h % 2 ? 13 : 16}" class="${h === 0 ? 'tick zero' : 'tick'}"/>`;
    }
    this.turnsSvg.setAttribute('viewBox', `-4 0 ${W + 8} 20`);
    this.turnsSvg.innerHTML = `<rect x="0" y="8" width="${W}" height="4" rx="2" class="track"/>${ticks}<line x1="${W / 2}" x2="${W / 2}" y1="2" y2="18" class="tmarker"/>`;
    this.turnsMarker = this.turnsSvg.querySelector('.tmarker')!;

    // Mini top-down car, nose up.
    const S = 22;
    const L = spec.wheelbase * S;
    const t = spec.track * S;
    const top = -(L / 2 + spec.frontOverhang * S);
    const bot = L / 2 + rearOverhang(spec) * S;
    const bw = spec.width * S;
    const wr = spec.wheelRadius * S;
    const ww = Math.max(spec.wheelWidth * S, 5);
    const wheel = (x: number, y: number, cls: string) =>
      `<g transform="translate(${x} ${y})"><g class="${cls}"><rect x="${-ww / 2}" y="${-wr}" width="${ww}" height="${2 * wr}" rx="1.5" class="tyre"/>${
        cls.startsWith('f') ? `<path d="M 0 ${-wr - 3} L 0 ${-wr - 22} M -4 ${-wr - 17} L 0 ${-wr - 23} L 4 ${-wr - 17}" class="arrow"/>` : ''
      }</g></g>`;
    this.mini.setAttribute('viewBox', `${-bw / 2 - 26} ${top - 34} ${bw + 52} ${bot - top + 42}`);
    this.mini.innerHTML = `
      <rect x="${-bw / 2}" y="${top}" width="${bw}" height="${bot - top}" rx="9" class="body"/>
      <rect x="${-bw / 2 + 4}" y="${top + (bot - top) * 0.32}" width="${bw - 8}" height="${(bot - top) * 0.44}" rx="5" class="cabin"/>
      ${wheel(-t / 2, L / 2, 'r')}${wheel(t / 2, L / 2, 'r')}${wheel(-t / 2, -L / 2, 'fl')}${wheel(t / 2, -L / 2, 'fr')}`;
    this.fl = this.mini.querySelector('g.fl')!;
    this.fr = this.mini.querySelector('g.fr')!;
  }

  setObjective(kicker: string, text: string, steps?: { index: number; count: number }): void {
    this.kicker.textContent = kicker;
    this.objText.textContent = text;
    this.objective.style.display = text ? '' : 'none';
    this.stepDots.innerHTML = steps
      ? Array.from({ length: steps.count }, (_, i) => `<i class="${i < steps.index ? 'done' : i === steps.index ? 'now' : ''}"></i>`).join('')
      : '';
  }

  private demo: DemoPlayer | null = null;

  /** The "show me how" panel (H): an animated demo of the manoeuvre. */
  setDemo(id?: DemoId): void {
    this.demo?.stop();
    this.demo = id ? new DemoPlayer(id) : null;
    this.tips.replaceChildren(...(this.demo ? [this.demo.el] : []));
  }

  toggleTips(force?: boolean): void {
    this.tips.classList.toggle('on', force ?? !this.tips.classList.contains('on'));
  }

  toast(text: string, seconds = 2.2): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    this.toastTimer = seconds;
  }

  /** Reference-point card: what to watch for, and what to do when you see it. */
  setCoach(v: CoachView | null): void {
    if (!v || v.mode === 'debrief') {
      this.coach.style.display = 'none';
      return;
    }
    this.coach.style.display = '';
    const guided = v.mode === 'guided';
    this.coach.className = `coach ${guided && v.now ? 'now' : ''}`;
    const html = `<div class="c-k">${guided ? (v.now ? 'Now' : 'Watch for') : 'Call it'} <span>${v.index + 1}/${v.count}</span></div>
      <div class="c-cue">${v.cue}</div>
      <div class="c-act">→ ${v.action}</div>
      ${guided ? `<div class="c-meter"><i style="width:${Math.round(v.near * 100)}%"></i></div>` : ''}`;
    if (this.coach.innerHTML !== html) this.coach.innerHTML = html;
  }

  verdict(text: string, kind: MomentResult['verdict']): void {
    this.verdictEl.textContent = text;
    this.verdictEl.className = `verdict on ${kind}`;
    this.verdictTimer = 1.6;
  }

  /** Panels that should fade out when they cover something important. */
  occluders(): HTMLElement[] {
    return [this.cluster, this.objective, this.keys, this.coach];
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
  }

  /** Layout-dependent tweaks; reads layout, so called at a low rate. */
  layout(): void {
    // On narrower screens the coach card sits just below the (possibly wrapped) objective pill.
    if (this.coach.style.display === 'none') return;
    const top = innerWidth <= 1180 ? `${Math.round(this.objective.getBoundingClientRect().bottom + 10)}px` : '';
    if (this.coach.style.top !== top) this.coach.style.top = top;
  }

  update(s: HudState, dt: number): void {
    this.toastTimer -= dt;
    this.verdictTimer -= dt;
    if (this.verdictTimer <= 0) this.verdictEl.classList.remove('on');
    if (this.toastTimer <= 0) this.toastEl.classList.remove('on');
    this.contact.classList.toggle('on', s.contact);

    const atLock = Math.abs(s.wheelDeg) >= this.lock - 1;
    this.wheelRot.setAttribute('transform', `rotate(${s.wheelDeg.toFixed(2)})`);
    this.wheelRim.classList.toggle('atlock', atLock);
    this.hand.setAttribute('cx', ((s.handX / HAND_MAX) * 96).toFixed(1));
    this.hand.setAttribute('cy', ((s.handY / HAND_MAX) * 96).toFixed(1));
    this.hand.classList.toggle('idle', !s.handActive);

    const mx = 70 * (1 + s.wheelDeg / this.lock);
    this.turnsMarker.setAttribute('x1', mx.toFixed(1));
    this.turnsMarker.setAttribute('x2', mx.toFixed(1));
    this.turnsMarker.classList.toggle('atlock', atLock);
    this.turnsText.textContent = atLock ? `full lock ${s.wheelDeg > 0 ? 'right' : 'left'}` : turnsLabel(s.wheelDeg);

    this.fl.setAttribute('transform', `rotate(${(-s.leftRad * RAD).toFixed(2)})`);
    this.fr.setAttribute('transform', `rotate(${(-s.rightRad * RAD).toFixed(2)})`);

    this.gear.textContent = s.gear;
    this.gear.className = `gear ${s.gear}${s.moving ? ' moving' : ''}`;

    this.holdBar.style.visibility = s.hold > 0 ? 'visible' : 'hidden';
    (this.holdBar.firstElementChild as HTMLElement).style.width = `${(s.hold * 100).toFixed(0)}%`;
  }
}
