import {
  createCompany,
  createTestApp,
  createUser,
  resetDatabase,
  signIn,
  url,
  type TenantFixture,
  type TestApp,
} from './app';

/**
 * 5S audits (owner decision D13) on PostgreSQL with row-level security: the standard checklist per company,
 * company items with a consistent scoring structure, complete append-only audits stored with the scoring
 * version, trend per area, permissions and isolation.
 */
describe('5S audits (e2e)', () => {
  let t: TestApp;
  let tenant: TenantFixture;
  let pm: string;
  type Item = { id: string; code: string | null; pillar: string; text: string; standard: boolean; active: boolean };
  let items: Item[];
  const ymd = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const allScored = (score: (i: Item) => number | null) =>
    items.filter((i) => i.active).map((i) => ({ itemId: i.id, score: score(i) }));

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.PRODUCTION_MANAGER,
      email: 'pm@plant.test',
      name: 'PM',
    });
    pm = await signIn(t, 'pm@plant.test');
  }, 60_000);
  afterAll(() => t.close());

  it('gives every company the 20-item standard checklist, once', async () => {
    const r = await t.api(pm).get(url('/operations/5s/items')).expect(200);
    items = r.body.items;
    expect(items).toHaveLength(20);
    expect(r.body.pillars.map((p: { key: string }) => p.key)).toEqual([
      'sort',
      'set_in_order',
      'shine',
      'standardise',
      'sustain',
    ]);
    expect(r.body.scale).toHaveLength(5);
    await t.api(pm).get(url('/operations/5s/items')).expect(200);
    expect(await t.owner.fiveSItem.count({ where: { companyId: tenant.companyId } })).toBe(20);
  });

  it('lets an admin add company items and deactivate standard ones, never reword them', async () => {
    await t
      .api(pm)
      .post(url('/operations/5s/items'))
      .send({ pillar: 'shine', text: 'Dryer hoppers free of dust' })
      .expect(403);
    const added = await t
      .api()
      .post(url('/operations/5s/items'))
      .send({ pillar: 'shine', text: 'Dryer hoppers free of dust' })
      .expect(201);
    items = added.body.items;
    expect(items.filter((i) => i.pillar === 'shine')).toHaveLength(5);
    const std = items.find((i) => i.code === 'S5-3')!;
    await t
      .api()
      .patch(url(`/operations/5s/items/${std.id}`))
      .send({ text: 'Changed' })
      .expect(400);
    items = (
      await t
        .api()
        .patch(url(`/operations/5s/items/${std.id}`))
        .send({ active: false })
        .expect(200)
    ).body.items;
    expect(items.find((i) => i.code === 'S5-3')!.active).toBe(false);
  });

  it('records only complete audits, scored with method v1 and equal pillar weights', async () => {
    await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({ area: 'Moulding hall', scores: allScored(() => 3).slice(1) })
      .expect(400);
    const dup = allScored(() => 3);
    await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({ area: 'Moulding hall', scores: [...dup, dup[0]] })
      .expect(400);
    const inactive = items.find((i) => !i.active)!;
    await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({ area: 'Moulding hall', scores: [...allScored(() => 3), { itemId: inactive.id, score: 3 }] })
      .expect(400);
    await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({ area: 'Moulding hall', scores: allScored(() => 5) })
      .expect(400);
    await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({ area: 'Moulding hall', auditedOn: ymd(1), scores: allScored(() => 3) })
      .expect(400);

    // Sort 4, Shine items 2 (the company item N/A), others 3.
    const res = await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({
        area: 'Moulding hall',
        auditedOn: ymd(-30),
        scores: allScored((i) => (i.pillar === 'sort' ? 4 : i.pillar === 'shine' ? (i.standard ? 2 : null) : 3)),
      })
      .expect(201);
    expect(res.body).toMatchObject({
      number: '5S-0001',
      scoringVersion: 1,
      area: 'Moulding hall',
      auditor: 'pm@plant.test',
    });
    expect(res.body.pillars.map((p: { score: number }) => p.score)).toEqual([100, 75, 50, 75, 75]);
    expect(res.body.overall).toBe(75);
    expect(res.body.scores).toHaveLength(20); // 19 active standard + 1 company item
    expect(res.body.scores.find((s: { text: string }) => s.text === 'Dryer hoppers free of dust').score).toBeNull();
  });

  it('keeps a recorded audit exactly as it was, even after the checklist changes', async () => {
    const own = items.find((i) => !i.standard)!;
    await t
      .api()
      .patch(url(`/operations/5s/items/${own.id}`))
      .send({ text: 'Dryer hoppers and loaders free of dust' })
      .expect(200);
    const [audit] = (await t.api(pm).get(url('/operations/5s/audits')).expect(200)).body.audits;
    const again = await t
      .api(pm)
      .get(url(`/operations/5s/audits/${audit.id}`))
      .expect(200);
    expect(again.body.scores.map((s: { text: string }) => s.text)).toContain('Dryer hoppers free of dust');
    await expect(t.owner.fiveSAudit.update({ where: { id: audit.id }, data: { overall: 99 } })).rejects.toThrow(
      /append-only/,
    );
    const score = await t.owner.fiveSAuditScore.findFirstOrThrow({ where: { auditId: audit.id } });
    await expect(t.owner.fiveSAuditScore.update({ where: { id: score.id }, data: { score: 0 } })).rejects.toThrow(
      /append-only/,
    );
  });

  it('shows the trend per area', async () => {
    items = (await t.api(pm).get(url('/operations/5s/items')).expect(200)).body.items;
    await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({ area: 'Moulding hall', auditedOn: ymd(-1), scores: allScored(() => 4) })
      .expect(201);
    await t
      .api(pm)
      .post(url('/operations/5s/audits'))
      .send({ area: 'Stores', scores: allScored(() => 2) })
      .expect(201);
    const r = await t.api(pm).get(url('/operations/5s/audits')).expect(200);
    const hall = r.body.trend.find((x: { area: string }) => x.area === 'Moulding hall');
    expect(hall).toMatchObject({ audits: 2, latest: 100, change: 25 });
    expect(r.body.trend.find((x: { area: string }) => x.area === 'Stores')).toMatchObject({
      audits: 1,
      latest: 50,
      change: null,
    });
  });

  it('applies permissions and tenant isolation', async () => {
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.VIEWER,
      email: 'viewer@plant.test',
      name: 'V',
    });
    const viewer = await signIn(t, 'viewer@plant.test');
    expect((await t.api(viewer).get(url('/operations/5s/audits')).expect(200)).body.audits).toHaveLength(3);
    await t.api(viewer).post(url('/operations/5s/audits')).send({ area: 'x', scores: [] }).expect(403);
    const other = await createCompany(t, { name: 'Other Plant' });
    expect((await t.api(other.adminToken).get(url('/operations/5s/audits')).expect(200)).body.audits).toEqual([]);
    const theirs = await t.api(other.adminToken).get(url('/operations/5s/items')).expect(200);
    expect(theirs.body.items).toHaveLength(20);
    expect(theirs.body.items.map((i: Item) => i.id)).not.toContain(items[0].id);
  });
});
