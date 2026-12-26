import { Injectable } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import { ignoreDuplicates } from '../../common/errors/prisma-errors';
import { dayKey, startOfDay } from '../../common/utils/dates';
import { PrismaService, type Db } from '../../database/prisma.service';
import { nextNumber } from '../../database/numbering';
import type { FiveSPillar, Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { PILLAR_LABELS, PILLARS, SCORE_SCALE, scoreAudit, STANDARD_ITEMS, type Pillar } from './fives';
import { requestCompanyId, type Caller } from './operations.service';

const ID = /^[a-f0-9]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class FiveSItemDto {
  @ApiPropertyOptional({ enum: PILLARS }) @IsOptional() @IsIn(PILLARS) pillar?: Pillar;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) text?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}

export class FiveSScoreDto {
  @ApiPropertyOptional() @Matches(ID) itemId!: string;
  @ApiPropertyOptional({ description: '0–4, or null for not applicable', nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(4)
  score?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}

export class FiveSAuditDto {
  @ApiPropertyOptional({ description: 'Area audited, e.g. Moulding hall' }) @IsString() @MaxLength(120) area!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) machineCode?: string | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD (default today)' }) @IsOptional() @Matches(DAY) auditedOn?: string;
  @ApiPropertyOptional({ type: [FiveSScoreDto], description: 'Every active checklist item exactly once' })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => FiveSScoreDto)
  scores!: FiveSScoreDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) notes?: string | null;
}

const toPillar = (p: Pillar) => p.toUpperCase() as FiveSPillar;
const fromPillar = (p: FiveSPillar) => p.toLowerCase() as Pillar;

/** Creates the company's missing standard items (idempotent), inside its own request context. */
export async function ensureStandardFiveSItems(db: Db): Promise<void> {
  const have = new Set(
    (await db.fiveSItem.findMany({ where: { standard: true }, select: { code: true } })).map((r) => r.code),
  );
  const missing = STANDARD_ITEMS.map((s, i) => ({ ...s, position: i })).filter((s) => !have.has(s.code));
  if (!missing.length) return;
  await ignoreDuplicates(
    db.fiveSItem.createMany({
      data: missing.map((s) => ({
        code: s.code,
        pillar: toPillar(s.pillar),
        text: s.text,
        standard: true,
        position: s.position,
      })),
    }),
  );
}

/** 5S checklist and audits (owner decision D13); scoring in fives.ts. */
@Injectable()
export class FiveSService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async items() {
    await ensureStandardFiveSItems(this.prisma);
    const rows = await this.prisma.fiveSItem.findMany({
      orderBy: [{ pillar: 'asc' }, { standard: 'desc' }, { position: 'asc' }, { createdAt: 'asc' }],
    });
    const order = new Map(PILLARS.map((p, i) => [p, i]));
    return {
      pillars: PILLARS.map((p) => ({ key: p, label: PILLAR_LABELS[p] })),
      scale: SCORE_SCALE,
      items: rows
        .map((r) => ({
          id: r.id,
          code: r.code,
          pillar: fromPillar(r.pillar),
          text: r.text,
          standard: r.standard,
          active: r.active,
        }))
        .sort((a, b) => order.get(a.pillar)! - order.get(b.pillar)!),
    };
  }

  async addItem(dto: FiveSItemDto, caller: Caller) {
    const text = dto.text?.trim();
    if (!dto.pillar || !text) throw new BadRequestError('Choose a pillar and describe the item', { text: 'Required' });
    await this.prisma.transaction(async (tx) => {
      const count = await tx.fiveSItem.count({ where: { pillar: toPillar(dto.pillar!) } });
      const item = await tx.fiveSItem.create({
        data: { pillar: toPillar(dto.pillar!), text, standard: false, position: 100 + count },
      });
      await this.audit.record(
        {
          action: 'fives.item_added',
          entityType: 'five_s_item',
          entityId: item.id,
          companyId: requestCompanyId(),
          metadata: { pillar: dto.pillar, text, by: caller.email },
        },
        tx,
      );
    });
    return this.items();
  }

  async updateItem(id: string, dto: FiveSItemDto, caller: Caller) {
    await this.prisma.transaction(async (tx) => {
      const item = await tx.fiveSItem.findFirst({ where: { id } });
      if (!item) throw new NotFoundError('Checklist item not found');
      if (item.standard && (dto.text !== undefined || dto.pillar !== undefined))
        throw new BadRequestError('A standard item keeps its wording and pillar; deactivate it or add your own item.', {
          text: 'Standard item',
        });
      const text = dto.text === undefined ? undefined : dto.text.trim();
      if (text === '') throw new BadRequestError('Describe the item', { text: 'Required' });
      await tx.fiveSItem.update({
        where: { id },
        data: { text, pillar: dto.pillar ? toPillar(dto.pillar) : undefined, active: dto.active },
      });
      await this.audit.record(
        {
          action: 'fives.item_changed',
          entityType: 'five_s_item',
          entityId: id,
          companyId: requestCompanyId(),
          metadata: { ...dto, by: caller.email },
        },
        tx,
      );
    });
    return this.items();
  }

  private view(a: Prisma.FiveSAuditGetPayload<{ include: { scores: true } }> | Prisma.FiveSAuditGetPayload<object>) {
    return {
      id: a.id,
      number: a.number,
      area: a.area,
      machineCode: a.machineCode,
      auditedOn: a.auditedOn,
      scoringVersion: a.scoringVersion,
      overall: a.overall,
      pillars: a.pillarScores,
      scoringNotes: (a.pillarScores as Array<{ label: string; score: number | null }>)
        .filter((p) => p.score === null)
        .map((p) => `${p.label} has no scored item, so it is left out of the overall score.`),
      notes: a.notes,
      auditor: a.auditorEmail,
      createdAt: a.createdAt,
    };
  }

  async list(area?: string) {
    const rows = await this.prisma.fiveSAudit.findMany({
      where: { area: area?.trim() || undefined },
      orderBy: [{ auditedOn: 'desc' }, { createdAt: 'desc' }],
    });
    const audits = rows.map((r) => this.view(r));
    // Trend per area: audits in time order with the change from the previous one.
    const areas = [...new Set(rows.map((r) => r.area))].sort();
    const trend = areas.map((ar) => {
      const list = rows.filter((r) => r.area === ar).sort((x, y) => x.auditedOn.getTime() - y.auditedOn.getTime());
      const last = list[list.length - 1];
      const prev = list[list.length - 2];
      return {
        area: ar,
        audits: list.length,
        latest: last.overall,
        latestOn: last.auditedOn,
        change:
          prev && last.overall !== null && prev.overall !== null
            ? Math.round((last.overall - prev.overall) * 10) / 10
            : null,
        points: list.map((r) => ({ on: dayKey(r.auditedOn), overall: r.overall })),
      };
    });
    return { audits, trend };
  }

  async get(id: string) {
    const a = await this.prisma.fiveSAudit.findFirst({
      where: { id },
      include: { scores: { orderBy: { position: 'asc' } } },
    });
    if (!a) throw new NotFoundError('5S audit not found');
    return {
      ...this.view(a),
      scores: a.scores.map((s) => ({
        itemId: s.itemId,
        pillar: fromPillar(s.pillar),
        text: s.itemText,
        score: s.score,
        note: s.note,
      })),
    };
  }

  /** Record an audit: every active item once; the result is calculated and stored with the method version. */
  async create(dto: FiveSAuditDto, caller: Caller) {
    const area = dto.area?.trim();
    if (!area) throw new BadRequestError('Name the area audited', { area: 'Required' });
    const on = dto.auditedOn ? startOfDay(`${dto.auditedOn}T00:00:00`) : startOfDay();
    if (on > startOfDay())
      throw new BadRequestError('An audit cannot be dated in the future', { auditedOn: 'In the future' });
    const id = await this.prisma.transaction(async (tx) => {
      await ensureStandardFiveSItems(tx);
      const active = await tx.fiveSItem.findMany({ where: { active: true } });
      const given = new Map<string, FiveSScoreDto>();
      for (const s of dto.scores ?? []) {
        if (given.has(s.itemId)) throw new BadRequestError('An item is scored twice', { scores: 'Duplicate item' });
        given.set(s.itemId, s);
      }
      const unknown = [...given.keys()].filter((k) => !active.some((i) => i.id === k));
      if (unknown.length)
        throw new BadRequestError('Some scored items are not active checklist items', {
          scores: 'Unknown or inactive item',
        });
      const missing = active.filter((i) => !given.has(i.id));
      if (missing.length)
        throw new BadRequestError(
          `Score every active item (${missing.length} missing); use N/A where an item does not apply.`,
          {
            scores: 'Incomplete',
          },
        );
      if (dto.machineCode && !(await tx.machine.count({ where: { machineId: dto.machineCode.trim().toUpperCase() } })))
        throw new BadRequestError('Machine not found', { machineCode: 'Not found' });
      const order = new Map(PILLARS.map((p, i) => [p, i]));
      const items = active
        .map((i) => ({ item: i, pillar: fromPillar(i.pillar), s: given.get(i.id)! }))
        .sort((a, b) => order.get(a.pillar)! - order.get(b.pillar)! || a.item.position - b.item.position);
      const result = scoreAudit(items.map((x) => ({ pillar: x.pillar, score: x.s.score ?? null })));
      const number = await nextNumber(tx, 'fives', '5S-');
      const audit = await tx.fiveSAudit.create({
        data: {
          number,
          area,
          machineCode: dto.machineCode?.trim().toUpperCase() || null,
          auditedOn: on,
          scoringVersion: result.scoringVersion,
          overall: result.overall,
          pillarScores: result.pillars,
          notes: dto.notes?.trim() || null,
          auditorId: caller.userId,
          auditorEmail: caller.email,
        },
      });
      await tx.fiveSAuditScore.createMany({
        data: items.map((x, position) => ({
          auditId: audit.id,
          itemId: x.item.id,
          pillar: x.item.pillar,
          itemText: x.item.text,
          score: x.s.score ?? null,
          note: x.s.note?.trim() || null,
          position,
        })),
      });
      await this.audit.record(
        {
          action: 'fives.audit_recorded',
          entityType: 'five_s_audit',
          entityId: audit.id,
          companyId: requestCompanyId(),
          metadata: { number, area, overall: result.overall, scoringVersion: result.scoringVersion },
        },
        tx,
      );
      return audit.id;
    });
    return this.get(id);
  }
}
