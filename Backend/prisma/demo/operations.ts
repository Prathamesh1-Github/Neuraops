/**
 * Operations Intelligence in the demo: runs inside the day-by-day simulation, so every scan sees exactly
 * the records that existed that morning and every project step carries its historical timestamp.
 *
 *   08:50  settings changes (Company Admin)
 *   08:55  detection run by the production manager (weekly, and on the last day)
 *   09:05  triage of problems detected on an earlier day: validate, dismiss with a reason, priority override
 *   09:20  improvement project steps scheduled for the day (baseline, causes, actions, stage gates,
 *          checks, decisions, verified benefits), each by the employee who would do it
 *
 * Everything goes through OperationsService / ProjectsService, the same code the API runs, so stage gates,
 * permissions, append-only baselines and audit records apply exactly as they would in the app.
 */
import { SYSTEM_ROLES } from '../../src/modules/access/catalog';
import type { PrismaService } from '../../src/database/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { IntelligenceService } from '../../src/modules/intelligence/intelligence.service';
import type { Stage } from '../../src/modules/operations/lifecycle';
import { OperationsService, type Caller } from '../../src/modules/operations/operations.service';
import { ProjectsService } from '../../src/modules/operations/projects.service';
import { FmeaService } from '../../src/modules/operations/fmea.service';
import { PokaYokeService } from '../../src/modules/operations/pokayoke.service';
import { FiveSService } from '../../src/modules/operations/fives.service';
import { day } from './calendar';
import { isPast, setClock } from './clock';
import type { OnboardedCompany } from './platform';
import type { Actors, Profile } from './profile';

type Who = keyof Actors;
type Raci = 'responsible' | 'accountable' | 'consulted' | 'informed';
type FishboneCategory = 'man' | 'machine' | 'method' | 'material' | 'measurement' | 'environment';

/** One step of an improvement story, run on its day (steps of the same day run in the order listed). */
export type StoryStep =
  | { do: 'create' }
  | { do: 'stage'; to: Stage; note?: string; by?: Who }
  | { do: 'baseline' | 'check' | 'monitor'; from: number; to: number; reason?: string; by?: Who }
  | { do: 'cause'; text: string; category: FishboneCategory; evidence?: string; by?: Who }
  | { do: 'causeStatus'; text: string; status: 'investigating' | 'verified' | 'rejected'; evidence?: string; by?: Who }
  | { do: 'action'; title: string; phase: 'plan' | 'do' | 'check' | 'act'; owner: Who; due: number; by?: Who }
  | { do: 'actionDone'; title: string; by?: Who }
  | { do: 'member'; who: Who; role: Raci }
  | { do: 'update'; patch: Record<string, unknown>; by?: Who }
  | { do: 'decide'; decision: 'adopt' | 'adapt' | 'abandon'; note: string }
  | { do: 'benefit'; amount: number; note: string };

export interface ProjectStory {
  title: string;
  statement: string;
  methodology: 'pdca' | 'dmaic' | 'a3' | 'quick_fix';
  kpiId: string;
  /** Machine the KPI is measured on (none: company-wide). */
  machine?: string;
  /** Link to the open problem raised by this rule on the same machine, if there is one. */
  fromRule?: string;
  owner: Who;
  startDay: number;
  steps: Array<[number, StoryStep]>;
}

type Ratings = { severity: number; occurrence: number; detection: number; rationale: string };

/** One step of an FMEA item's story (traditional RPN; people rate, never the app). */
export type FmeaStep =
  | { do: 'create'; initial?: Ratings; by?: Who }
  | { do: 'plan'; action: string; owner: Who; due: number; by?: Who }
  | { do: 'taken'; text: string; by?: Who }
  | { do: 'rate'; stage: 'initial' | 'revised'; ratings: Ratings; by?: Who }
  | { do: 'close'; by?: Who };

export interface FmeaStory {
  processStep: string;
  failureMode: string;
  effect: string;
  cause: string;
  preventionControls?: string;
  detectionControls?: string;
  /** Defect type code (must exist on the day the item is created). */
  defect?: string;
  machine?: string;
  steps: Array<[number, FmeaStep]>;
}

/** One step of a Poka-Yoke proposal (verification is an approver's act, with evidence: owner decision OI-10). */
export type PokaStep =
  | { do: 'propose'; by?: Who }
  | { do: 'trial'; from: number; to?: number; result?: string; by?: Who }
  | { do: 'verify'; evidence: string; by?: Who }
  | { do: 'reject'; reason: string; by?: Who };

export interface PokaStory {
  title: string;
  description: string;
  kind: 'prevention' | 'detection';
  method: 'contact' | 'fixed_value' | 'motion_step';
  defect?: string;
  machine?: string;
  /** Index of the FMEA story this proposal addresses. */
  fmea?: number;
  steps: Array<[number, PokaStep]>;
}

export interface OperationsProfile {
  /** Weekday of the routine detection run (1 = Monday). */
  scanWeekday: number;
  /** Rules whose problems the production manager validates at the next triage. */
  validate: string[];
  /** Problems judged not to be problems, with the reason given. `match` filters on the scope label. */
  dismiss: Array<{ rule: string; match?: string; reason: string; days: number }>;
  overrides?: Array<{ rule: string; match?: string; level: 1 | 2 | 3 | 4; rationale: string }>;
  settings?: { day: number; rules: Record<string, { params: Record<string, number> }> };
  /** Problems a manager closes once the latest scan no longer finds them (e.g. the material arrived). */
  resolveWhenGone?: Array<{ rule: string; note: string }>;
  /** KPI targets the Company Admin sets (history kept; a later entry for the same KPI and machine replaces it). */
  targets?: Array<{ day: number; kpiId: string; machine?: string; target: number; reason: string }>;
  projects: ProjectStory[];
  /** FMEA register entries the production team builds (runs at 09:15). */
  fmea?: FmeaStory[];
  /** Poka-Yoke proposals (run at 09:16, after the FMEA work). */
  pokaYoke?: PokaStory[];
  /**
   * 5S audits (owner decision D13) by the production manager at 09:18. `level` is the typical item score
   * (0–4); items vary around it deterministically, and `na` item codes are marked not applicable.
   */
  fiveS?: Array<{ day: number; area: string; level: number; na?: string[]; notes?: string }>;
}

export class OperationsPlayer {
  private readonly ops: OperationsService;
  private readonly projects: ProjectsService;
  private readonly fmea: FmeaService;
  private readonly fmeaIds = new Map<number, string>();
  private readonly poka: PokaYokeService;
  private readonly pokaIds = new Map<number, string>();
  private readonly fives: FiveSService;
  private readonly ids = new Map<string, string>();
  private readonly done = new Set<string>();
  private lastScan: Date | null = null;
  readonly stats = { scans: 0, problems: 0, validated: 0, dismissed: 0, projects: 0 };

  constructor(
    private readonly prisma: PrismaService,
    private readonly p: Profile,
    private readonly c: OnboardedCompany,
    private readonly cfg: OperationsProfile,
  ) {
    const audit = new AuditService(prisma);
    this.ops = new OperationsService(prisma, new IntelligenceService(prisma), audit);
    this.projects = new ProjectsService(prisma, this.ops, audit);
    this.fmea = new FmeaService(prisma, audit);
    this.poka = new PokaYokeService(prisma, audit);
    this.fives = new FiveSService(prisma, audit);
  }

  private async runPoka(i: number, story: PokaStory, step: PokaStep): Promise<void> {
    const who = step.by ?? (step.do === 'verify' ? 'admin' : 'production');
    const id = this.pokaIds.get(i);
    if (step.do === 'propose') {
      const defect = story.defect
        ? await this.c.as(this.p.actors[who], () =>
            this.prisma.defectType.findFirstOrThrow({ where: { code: story.defect } }),
          )
        : null;
      const res = await this.as(who, (c) =>
        this.poka.create(
          {
            title: story.title,
            description: story.description,
            kind: story.kind,
            method: story.method,
            defectTypeId: defect?.id,
            machineCode: story.machine,
            fmeaItemId: story.fmea === undefined ? undefined : this.fmeaIds.get(story.fmea),
          },
          c,
        ),
      );
      this.pokaIds.set(i, res.id);
      return;
    }
    if (!id) return;
    const ymd = (d: number) => day(d).toISOString().slice(0, 10);
    if (step.do === 'trial')
      await this.as(who, (c) =>
        this.poka.update(
          id,
          {
            status: 'trial',
            trialFrom: ymd(step.from),
            trialTo: step.to === undefined ? undefined : ymd(step.to),
            testResult: step.result,
          },
          c,
        ),
      );
    else if (step.do === 'verify') await this.as(who, (c) => this.poka.verify(id, { evidence: step.evidence }, c));
    else await this.as(who, (c) => this.poka.update(id, { status: 'rejected', rejectionReason: step.reason }, c));
  }

  private async runFmea(i: number, story: FmeaStory, step: FmeaStep): Promise<void> {
    const who = step.by ?? 'production';
    const id = this.fmeaIds.get(i);
    if (step.do === 'create') {
      const defect = story.defect
        ? await this.c.as(this.p.actors[who], () =>
            this.prisma.defectType.findFirstOrThrow({ where: { code: story.defect } }),
          )
        : null;
      const res = await this.as(who, (c) =>
        this.fmea.create(
          {
            processStep: story.processStep,
            failureMode: story.failureMode,
            effect: story.effect,
            cause: story.cause,
            preventionControls: story.preventionControls,
            detectionControls: story.detectionControls,
            defectTypeId: defect?.id,
            machineCode: story.machine,
            initial: step.initial ? { ...step.initial, stage: 'initial' } : undefined,
          },
          c,
        ),
      );
      this.fmeaIds.set(i, res.id);
      return;
    }
    if (!id) return;
    if (step.do === 'plan')
      await this.as(who, (c) =>
        this.fmea.update(
          id,
          {
            recommendedAction: step.action,
            actionOwnerUserId: this.c.people.get(this.p.actors[step.owner])!.userId,
            actionDueDate: day(step.due).toISOString().slice(0, 10),
            status: 'action_planned',
          },
          c,
        ),
      );
    else if (step.do === 'taken')
      await this.as(who, (c) => this.fmea.update(id, { actionTaken: step.text, status: 'action_taken' }, c));
    else if (step.do === 'rate')
      await this.as(who, (c) => this.fmea.rate(id, { ...step.ratings, stage: step.stage }, c));
    else await this.as(who, (c) => this.fmea.update(id, { status: 'closed' }, c));
  }

  /** The employee's permissions, as their system role grants them. */
  private caller(who: Who): Caller {
    const email = this.p.actors[who];
    const person = this.c.people.get(email)!;
    const role = SYSTEM_ROLES.find((r) => r.key === person.roleKey);
    const perms = new Set<string>(role?.permissions ?? []);
    return { can: (x) => perms.has(x), userId: person.userId, email };
  }

  private as<T>(who: Who, fn: (caller: Caller) => Promise<T>): Promise<T> {
    return this.c.as(this.p.actors[who], () => fn(this.caller(who)));
  }

  private at(d: number, h: number, m: number): boolean {
    const t = day(d, h, m);
    if (!isPast(t)) return false;
    setClock(t);
    return true;
  }

  /** Called every working day by the simulation, before the goods-received slot. */
  async morning(d: number): Promise<void> {
    const cfg = this.cfg;
    if (cfg.settings?.day === d && this.at(d, 8, 50)) {
      await this.as('admin', (c) => this.ops.updateSettings({ rules: cfg.settings!.rules }, c));
    }
    const targets = (cfg.targets ?? []).filter((t) => t.day === d);
    if (targets.length && this.at(d, 8, 52)) {
      for (const t of targets)
        await this.as('admin', (c) =>
          this.ops.setTarget({ kpiId: t.kpiId, machineCode: t.machine, target: t.target, reason: t.reason }, c),
        );
    }
    if ((day(d).getDay() === cfg.scanWeekday || d === 0) && this.at(d, 8, 55)) {
      const r = await this.as('production', (c) => this.ops.scan(c));
      this.lastScan = new Date(r.ranAt);
      this.stats.scans += 1;
      this.stats.problems += r.created;
    }
    // The last morning's detections stay "to review", as they would in a real plant.
    if (d !== 0 && this.at(d, 9, 5)) await this.triage();
    // FMEA work at 09:15 (steps on a Sunday or holiday run the next working morning).
    for (const [i, story] of (cfg.fmea ?? []).entries()) {
      for (const [j, [sd, step]] of story.steps.entries()) {
        const key = `fmea:${i}:${j}`;
        if (sd > d || this.done.has(key)) continue;
        if (!this.at(d, 9, 15)) break;
        await this.runFmea(i, story, step);
        this.done.add(key);
      }
    }
    for (const [i, a] of (cfg.fiveS ?? []).entries()) {
      const key = `5s:${i}`;
      if (a.day > d || this.done.has(key) || !this.at(d, 9, 18)) continue;
      await this.as('production', async (c) => {
        const { items } = await this.fives.items();
        const scores = items
          .filter((x) => x.active)
          .map((x, n) => ({
            itemId: x.id,
            score:
              x.code && a.na?.includes(x.code)
                ? null
                : Math.max(0, Math.min(4, Math.round(a.level + ((n * 7) % 5) / 4 - 0.5))),
          }));
        await this.fives.create({ area: a.area, scores, notes: a.notes }, c);
      });
      this.done.add(key);
    }
    for (const [i, story] of (cfg.pokaYoke ?? []).entries()) {
      for (const [j, [sd, step]] of story.steps.entries()) {
        const key = `poka:${i}:${j}`;
        if (sd > d || this.done.has(key)) continue;
        if (!this.at(d, 9, 16)) break;
        await this.runPoka(i, story, step);
        this.done.add(key);
      }
    }
    // Steps scheduled on a Sunday or holiday run the next working morning.
    for (const [i, story] of cfg.projects.entries()) {
      let minute = 20 + i * 5;
      for (const [j, [sd, step]] of story.steps.entries()) {
        const key = `${i}:${j}`;
        if (sd > d || this.done.has(key)) continue;
        if (!this.at(d, 9 + Math.floor(minute / 60), minute % 60)) return;
        await this.run(story, step);
        this.done.add(key);
        minute += 1;
      }
    }
  }

  private async triage(): Promise<void> {
    // Each manager reviews the problems their role can see (production, delivery, stock).
    const NOTES: Partial<Record<Who, string>> = {
      production: 'Checked against the shift log and confirmed with the shift in-charge.',
      sales: 'Confirmed against the open order book and the dispatch register.',
      stores: 'Confirmed with a physical check in the store.',
    };
    const handled = new Set<string>();
    for (const who of ['production', 'sales', 'stores'] as const) {
      const { items } = await this.as(who, (c) => this.ops.problems({ status: 'detected' }, c));
      for (const p of items) {
        if (handled.has(p.id)) continue;
        // Reviewed the working day after they appear.
        if (new Date(p.firstDetectedAt).toDateString() === new Date().toDateString()) continue;
        handled.add(p.id);
        const dismiss = this.cfg.dismiss.find(
          (x) => x.rule === p.ruleKey && (!x.match || p.scopeLabel.includes(x.match)),
        );
        if (dismiss) {
          await this.as(who, (c) => this.ops.dismiss(p.id, { reason: dismiss.reason, suppressDays: dismiss.days }, c));
          this.stats.dismissed += 1;
        } else if (this.cfg.validate.includes(p.ruleKey)) {
          await this.as(who, (c) => this.ops.validate(p.id, { note: NOTES[who] }, c));
          this.stats.validated += 1;
        }
      }
    }
    // Close what the latest scan no longer finds, with what happened (never done automatically by the app).
    for (const who of ['stores', 'sales', 'production'] as const) {
      if (!this.lastScan) break;
      const { items } = await this.as(who, (c) => this.ops.problems({ status: 'detected,validated' }, c));
      for (const p of items) {
        const rule = this.cfg.resolveWhenGone?.find((x) => x.rule === p.ruleKey);
        if (!rule || handled.has(`resolved:${p.id}`) || new Date(p.lastDetectedAt) >= this.lastScan) continue;
        handled.add(`resolved:${p.id}`);
        await this.as(who, (c) => this.ops.resolve(p.id, { note: rule.note }, c));
      }
    }
    for (const o of this.cfg.overrides ?? []) {
      const { items: open } = await this.as('admin', (c) => this.ops.problems({ status: 'validated' }, c));
      const hit = open.find(
        (p) => p.ruleKey === o.rule && (!o.match || p.scopeLabel.includes(o.match)) && !p.priority.overridden,
      );
      if (hit)
        await this.as('admin', (c) => this.ops.overridePriority(hit.id, { level: o.level, rationale: o.rationale }, c));
    }
  }

  private async run(story: ProjectStory, step: StoryStep): Promise<void> {
    const iso = (n: number) => {
      const x = day(n);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    };
    if (step.do === 'create') {
      const problem = story.fromRule
        ? (await this.as(story.owner, (c) => this.ops.problems({ status: 'validated' }, c))).items.find(
            (p) => p.ruleKey === story.fromRule && (p.scope.machine ?? undefined) === story.machine,
          )
        : undefined;
      const owner = this.c.people.get(this.p.actors[story.owner])!.userId;
      const res = await this.as(story.owner, (c) =>
        this.projects.create(
          problem
            ? {
                problemId: problem.id,
                title: story.title,
                problemStatement: story.statement,
                methodology: story.methodology,
                ownerUserId: owner,
              }
            : {
                title: story.title,
                problemStatement: story.statement,
                methodology: story.methodology,
                kpiId: story.kpiId,
                ...(story.machine ? { machineCode: story.machine } : {}),
                ownerUserId: owner,
              },
          c,
        ),
      );
      this.ids.set(story.title, res.id);
      this.stats.projects += 1;
      return;
    }
    const id = this.ids.get(story.title);
    if (!id) return;
    const by: Who = 'by' in step && step.by ? step.by : story.owner;
    switch (step.do) {
      case 'stage':
        await this.as(
          step.by ?? (['approved', 'standardised', 'closed', 'cancelled'].includes(step.to) ? 'admin' : story.owner),
          (c) => this.projects.changeStage(id, { to: step.to, note: step.note }, c),
        );
        return;
      case 'baseline':
      case 'check':
      case 'monitor':
        await this.as(by, (c) =>
          this.projects.measure(id, { kind: step.do, from: iso(step.from), to: iso(step.to), reason: step.reason }, c),
        );
        return;
      case 'cause':
        await this.as(by, (c) =>
          this.projects.addCause(id, { description: step.text, category: step.category, evidence: step.evidence }, c),
        );
        return;
      case 'causeStatus': {
        const p = await this.as(by, (c) => this.projects.get(id, c));
        const cause = p.causes.find((x) => x.description === step.text);
        if (cause)
          await this.as(by, (c) =>
            this.projects.updateCause(id, cause.id, { status: step.status, evidence: step.evidence }, c),
          );
        return;
      }
      case 'action': {
        const owner = this.c.people.get(this.p.actors[step.owner])!.userId;
        await this.as(by, (c) =>
          this.projects.addAction(
            id,
            { title: step.title, phase: step.phase, ownerUserId: owner, dueDate: iso(step.due) },
            c,
          ),
        );
        return;
      }
      case 'actionDone': {
        const p = await this.as(by, (c) => this.projects.get(id, c));
        const a = p.actions.find((x) => x.title === step.title);
        if (a) await this.as(by, (c) => this.projects.updateAction(id, a.id, { status: 'done' }, c));
        return;
      }
      case 'member': {
        const userId = this.c.people.get(this.p.actors[step.who])!.userId;
        await this.as(story.owner, (c) => this.projects.addMember(id, { userId, role: step.role }, c));
        return;
      }
      case 'update': {
        // "__DAY__-30" → the date 30 days before today (dates in profiles are day offsets).
        const patch = Object.fromEntries(
          Object.entries(step.patch).map(([k, v]) => {
            const m = typeof v === 'string' ? /^__DAY__(-?\d+)$/.exec(v) : null;
            return [k, m ? iso(Number(m[1])) : v];
          }),
        );
        await this.as(by, (c) => this.projects.update(id, patch, c));
        return;
      }
      case 'decide':
        await this.as('admin', (c) => this.projects.decide(id, { decision: step.decision, note: step.note }, c));
        return;
      case 'benefit':
        await this.as('admin', (c) => this.projects.verifyBenefit(id, { amount: step.amount, note: step.note }, c));
        return;
    }
  }
}
