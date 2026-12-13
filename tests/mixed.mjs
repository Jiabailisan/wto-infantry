import assert from 'node:assert/strict';
import test from 'node:test';
delete process.env.WTO_INFANTRY_B1;
delete process.env.WTO_INFANTRY_EVENT;
const { default: mod } = await import('../server/index.ts');

function vehicle(country, name, unitClass = 'exp_tank', rank = 10) {
  return { country: `country_${country}`, name, unitClass, economicRankHistorical: rank,
    economicRankArcade: rank, inTechTree: true, parts: [] };
}
const mission = { name: 'demo_infdom', playerSlots: { teamA: 64, teamB: 64 },
  missionParams: [{ name: 'useHumanBots', value: { type: 'bool', value: true } }] };
const tanks = [vehicle('usa', 'us'), vehicle('ussr', 'ru')];
function launch(overrides = {}, candidates = tanks) {
  const hooks = {};
  mod.setup({ logger: { info() {}, warn() {} }, hooks: {
    onDatasetsLoaded(fn) { hooks.data = fn; }, onCataloguesReady(fn) { hooks.ready = fn; },
    onServerClosing(fn) { hooks.close = fn; },
  } });
  hooks.data({ multiplayerMissions: { categories: [{ name: 'infdom', missions: [mission.name] }],
    missions: { [mission.name]: mission } }, vehicles: [vehicle('usa', 'a', 'exp_human'),
    vehicle('ussr', 'b', 'exp_human'), ...candidates] });
  const original = { modeId: 108, modeName: 'infantry_event_realistic', mission, country: 'usa',
    playerTeam: 1, minMrank: 9, maxMrank: 11, customBots: { tanks: [] }, ...overrides };
  const enqueue = () => ({ ok: true, launch: original });
  const battleMatchmaker = { enqueue };
  hooks.ready({ gameModes: { byId() {}, definitions() { return []; } }, battleMatchmaker });
  const result = battleMatchmaker.enqueue({}).launch;
  hooks.close();
  assert.equal(battleMatchmaker.enqueue, enqueue);
  assert.equal(result.customBots.tanks, original.customBots.tanks);
  return result;
}
test('historical: one model per side, team order and unchanged player count', () => {
  const plan = launch();
  assert.equal(plan.maxPlayers, 48);
  assert.equal(plan.maxBots, 47);
  assert.equal(plan.customBots.humans.length, 2);
  assert.deepEqual(plan.infantryB1Pair, ['us', 'ru']);
  assert.deepEqual(launch({ playerTeam: 2 }).infantryB1Pair, ['ru', 'us']);
});
test('no pair in arcade, PvE, undersized matches or with incomplete data', () => {
  for (const change of [{ modeId: 107, modeName: 'infantry_event' }, { isPve: true }, { playerTeam: 0 },
    { mission: { ...mission, playerSlots: { teamA: 16, teamB: 16 } } }, { minMrank: 12 }]) {
    assert.equal(launch(change).infantryB1Pair, undefined);
  }
  for (const bad of [{ event: true }, { name: '../x' }, { premiumPack: true }, { economicRankHistorical: 2 }]) {
    assert.equal(launch({}, [tanks[0], { ...tanks[1], ...bad }]).infantryB1Pair, undefined);
  }
});
test('opt out keeps the human roster', () => {
  process.env.WTO_INFANTRY_B1 = '0';
  try {
    const plan = launch();
    assert.equal(plan.infantryB1Pair, undefined);
    assert.equal(plan.customBots.humans.length, 2);
  } finally { delete process.env.WTO_INFANTRY_B1; }
});
