/*
 * Qibusha v2 - Acceptance Tests T01..T17 (spec section 7)
 * Run: node tools/test_v2_rules.js
 * Every case emits assertable log lines in the required format:
 *   [turn=3][phase=play][event=DAMAGE][src=P1][dst=P2][type=fire][value=2][by=card:D_A_FIRE_01]
 */
'use strict';

const path = require('path');
const Core = require(path.join(__dirname, '..', 'src', 'js', 'engine', 'core.js'));
const Cards = require(path.join(__dirname, '..', 'src', 'js', 'engine', 'cards.js'));
const Skills = require(path.join(__dirname, '..', 'src', 'js', 'engine', 'skills.js'));
const AI = require(path.join(__dirname, '..', 'src', 'js', 'ai', 'ai.js'));

let passed = 0, failed = 0;
const failures = [];

function makeCard(key, suit, rank) {
  const d = Core.Data.cardByKey[key];
  if (!d) throw new Error('card key not found: ' + key);
  const c = Object.assign({}, d, { markers: {} });
  if (suit) { c.suit = suit; c.color = (suit === 'heart' || suit === 'diamond') ? 'red' : 'black'; }
  if (rank) c.rank = rank;
  return c;
}
function newGame(opts) {
  opts = Object.assign({ seed: 1, disableSkills: true }, opts || {});
  const game = Core.newGame(opts);
  const lines = [];
  game.on('ruleLog', function (e) { lines.push(e.line); });
  const g = Object.assign(game.raw, {
    api: game.api, step: game.step, on: game.on, serialize: game.serialize,
    getState: game.getState, legalActions: game.legalActions, game: game
  });
  return { g: g, api: game.api, game: game, lines: lines };
}
function setHand(g, pid, keys) { g.players[pid].hand = keys.map(function (k) { return makeCard(k); }); }
function setEquip(g, pid, key) { g.api.equip(pid, makeCard(key)); }
function putDeckTop(g, key, suit, rank) { g.deck.push(makeCard(key, suit, rank)); }
function enterPlay(g, pid) { g.phase = 'play'; g.current = pid; g.pending = { type: 'play', pid: pid }; }
function drainResp(g, plan, max) {
  let i = 0;
  max = max || 40;
  while (g.resp.length && i < max) {
    const f = g.resp[g.resp.length - 1];
    const want = plan[i++];
    const card = want ? g.players[f.pid].hand.filter(function (c) { return c.key === want || c.card_id === want; })[0] : null;
    g.step({ type: 'respond', pid: f.pid, cardUid: card ? card.card_id : null, allow: f.allow });
  }
  return i;
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function lineOf(lines, event, pred) {
  return lines.filter(function (l) {
    return l.indexOf('[event=' + event + ']') >= 0 && (!pred || pred(l));
  });
}
function run(id, title, fn) {
  const lines = [];
  const hook = function (e) { lines.push(e.line); };
  // Re-bind via global ruleLog sink installed by test harness
  currentLines = lines;
  try {
    fn(lines);
    passed++;
    console.log('=== ' + id + ' ' + title);
    lines.forEach(function (l) { console.log(l); });
    console.log('PASS ' + id + ' ' + title);
  } catch (e) {
    failed++;
    failures.push(id + ': ' + e.message);
    console.log('=== ' + id + ' ' + title);
    lines.forEach(function (l) { console.log(l); });
    console.log('FAIL ' + id + ' ' + e.message + '\n' + (e.stack || '').split('\n').slice(1, 4).join('\n'));
  }
}

// Global ruleLog tap: every game created by newGame forwards to currentLines.
let currentLines = [];
const origNewGame = Core.newGame;
Core.newGame = function (opts) {
  const g = origNewGame.call(Core, opts);
  g.on('ruleLog', function (e) { if (currentLines) currentLines.push(e.line); });
  return g;
};

// ---------------------------------------------------------------------------
// T01: no armor, normal strike -> 1 damage, dodgeable
// ---------------------------------------------------------------------------
run('T01', 'no armor vs normal strike: damage 1 and dodgeable', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setHand(g, 0, ['strike']);
  setHand(g, 1, ['dodge']);
  const hp0 = g.players[1].hp;
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  drainResp(g, ['dodge']);
  assert(lineOf(lines, 'DODGE').length === 1, 'expected DODGE line');
  assert(g.players[1].hp === hp0, 'dodge must negate damage');

  setHand(g, 0, ['strike']);
  setHand(g, 1, []);
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  drainResp(g, [null]);
  const dmg = lineOf(lines, 'DAMAGE');
  assert(dmg.length === 1 && dmg[0].indexOf('[value=1]') >= 0 && dmg[0].indexOf('[type=normal]') >= 0,
    'expected 1 normal damage');
  assert(g.players[1].hp === hp0 - 1, 'hp must drop by 1');
});

// ---------------------------------------------------------------------------
// T02: vine armor blocks normal strike, never enters damage
// ---------------------------------------------------------------------------
run('T02', 'vine armor blocks normal strike before damage', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setEquip(g, 1, 'vine_armor');
  setHand(g, 0, ['strike']);
  const hp = g.players[1].hp;
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  assert(lineOf(lines, 'ARMOR_INTERCEPT').length === 1, 'expected ARMOR_INTERCEPT');
  assert(lineOf(lines, 'DAMAGE').length === 0, 'damage stage must not be entered');
  assert(g.players[1].hp === hp, 'hp unchanged');
});

// ---------------------------------------------------------------------------
// T03: vine armor vs strike_fire -> 2 damage (pierce + fire vuln)
// ---------------------------------------------------------------------------
run('T03', 'vine armor vs fire strike: 2 damage', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setEquip(g, 1, 'vine_armor');
  setHand(g, 0, ['strike_fire']);
  const hp = g.players[1].hp;
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  drainResp(g, [null]);
  const dmg = lineOf(lines, 'DAMAGE');
  assert(dmg.length === 1 && dmg[0].indexOf('[type=fire]') >= 0 && dmg[0].indexOf('[value=2]') >= 0,
    'expected fire 2 damage, got ' + JSON.stringify(dmg));
  assert(g.players[1].hp === hp - 2, 'hp must drop by 2');
});

// ---------------------------------------------------------------------------
// T04: vine armor vs strike_thunder -> 1 damage (pierce, no bonus)
// ---------------------------------------------------------------------------
run('T04', 'vine armor vs thunder strike: 1 damage', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setEquip(g, 1, 'vine_armor');
  setHand(g, 0, ['strike_thunder']);
  const hp = g.players[1].hp;
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  drainResp(g, [null]);
  const dmg = lineOf(lines, 'DAMAGE');
  assert(dmg.length === 1 && dmg[0].indexOf('[type=thunder]') >= 0 && dmg[0].indexOf('[value=1]') >= 0,
    'expected thunder 1 damage, got ' + JSON.stringify(dmg));
  assert(g.players[1].hp === hp - 1, 'hp must drop by 1');
});

// ---------------------------------------------------------------------------
// T05: holy armor blocks black strike_thunder
// ---------------------------------------------------------------------------
run('T05', 'holy armor blocks thunder (black) strike', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setEquip(g, 1, 'holy_armor');
  setHand(g, 0, ['strike_thunder']);
  const hp = g.players[1].hp;
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  assert(lineOf(lines, 'ARMOR_INTERCEPT').length === 1, 'expected ARMOR_INTERCEPT');
  assert(lineOf(lines, 'DAMAGE').length === 0, 'no damage stage');
  assert(g.players[1].hp === hp, 'hp unchanged');
});

// ---------------------------------------------------------------------------
// T06: holy armor vs red strike_fire -> 1 damage
// ---------------------------------------------------------------------------
run('T06', 'holy armor vs fire (red) strike: 1 damage', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setEquip(g, 1, 'holy_armor');
  setHand(g, 0, ['strike_fire']);
  const hp = g.players[1].hp;
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  drainResp(g, [null]);
  const dmg = lineOf(lines, 'DAMAGE');
  assert(dmg.length === 1 && dmg[0].indexOf('[value=1]') >= 0 && dmg[0].indexOf('[type=fire]') >= 0,
    'expected fire 1 damage, got ' + JSON.stringify(dmg));
  assert(g.players[1].hp === hp - 1, 'hp must drop by 1');
});

// ---------------------------------------------------------------------------
// T07: gatling allows 5 strikes in one play phase
// ---------------------------------------------------------------------------
run('T07', 'gatling allows 5 strikes per play phase', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setEquip(g, 0, 'gatling');
  setHand(g, 0, ['strike', 'strike', 'strike_fire', 'strike_thunder', 'strike']);
  setHand(g, 1, []);
  g.players[1].maxHp = 10; g.players[1].hp = 10; // isolate counter test from hero HP
  for (let i = 0; i < 5; i++) {
    const c = g.players[0].hand[0];
    assert(Cards.canPlay(g, api, 0, c), 'strike #' + (i + 1) + ' must be legal');
    api.removeHandCard(0, c.card_id);
    g.discard.push(c);
    Cards.use(g, api, c, 0, [1], {});
    drainResp(g, [null]);
  }
  assert(Cards.strikeUsed(g, 0) === 5, 'strike counter must be 5');
  assert(lineOf(lines, 'DAMAGE').length === 5, 'expected 5 damage events');
});

// ---------------------------------------------------------------------------
// T08: without gatling, 2nd strike (even elemental) rejected
// ---------------------------------------------------------------------------
run('T08', 'without gatling, 2nd strike of any damage_type is rejected', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setHand(g, 0, ['strike', 'strike_fire', 'strike_thunder']);
  setHand(g, 1, []);
  const c1 = g.players[0].hand[0];
  assert(Cards.canPlay(g, api, 0, c1), 'first strike legal');
  api.removeHandCard(0, c1.card_id); g.discard.push(c1);
  Cards.use(g, api, c1, 0, [1], {});
  drainResp(g, [null]);
  assert(!Cards.canPlay(g, api, 0, g.players[0].hand[0]), 'fire strike must be rejected');
  assert(!Cards.canPlay(g, api, 0, g.players[0].hand[1]), 'thunder strike must be rejected');
});

// ---------------------------------------------------------------------------
// T09: 3-layer pendant chain (trick + pendant + counter-pendant) -> effective
// ---------------------------------------------------------------------------
run('T09', 'three-layer pendant chain returns trick to not-nullified', function (lines) {
  // 3 layers = trick(L1) + pendant(L2) + counter-pendant(L3)
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  setHand(g, 0, ['paradox']);
  setHand(g, 1, ['pendant']);
  setHand(g, 2, ['pendant']);
  const before = g.players[0].hand.length;
  Cards.use(g, api, g.players[0].hand[0], 0, [0], {});
  drainResp(g, ['pendant', 'pendant']);
  assert(lineOf(lines, 'TRICK_NEGATED').length === 0, 'trick must NOT be negated');
  assert(g.players[0].hand.length === before + 2, 'paradox must draw 2 cards');
  assert(lineOf(lines, 'PENDANT').length === 1 && lineOf(lines, 'PENDANT_NEGATED').length === 1,
    'expected 1 effective pendant and 1 negated pendant');

  // Extended parity check: 3 pendants (odd chain) -> 1 effective pendant -> trick nullified
  const s2 = newGame(), g2 = s2.g;
  enterPlay(g2, 0);
  setHand(g2, 0, ['paradox']);
  for (let i = 1; i <= 3; i++) setHand(g2, i, ['pendant']);
  const before2 = g2.players[0].hand.length;
  Cards.use(g2, g2.api, g2.players[0].hand[0], 0, [0], {});
  drainResp(g2, ['pendant', 'pendant', 'pendant']);
  assert(g2.players[0].hand.length === before2, '3-pendant odd chain must nullify paradox');
});

// ---------------------------------------------------------------------------
// T10: playing dodge never triggers on_card_used
// ---------------------------------------------------------------------------
run('T10', 'play(dodge) does not trigger on_card_used', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  let usedEvents = 0, playEvents = 0;
  g.on(Core.TIMING.BEFORE_USE_CARD, function () { usedEvents++; });
  g.on(Core.TIMING.AFTER_USE_CARD, function () { usedEvents++; });
  g.on(Core.TIMING.BEFORE_PLAY_CARD, function () { playEvents++; });
  g.on(Core.TIMING.AFTER_PLAY_CARD, function () { playEvents++; });
  enterPlay(g, 0);
  setHand(g, 0, ['strike']);
  setHand(g, 1, ['dodge']);
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  const beforeUsed = usedEvents;
  drainResp(g, ['dodge']);
  assert(usedEvents === beforeUsed, 'dodge play must not fire BEFORE/AFTER_USE_CARD');
  assert(playEvents === 2, 'dodge play must fire BEFORE/AFTER_PLAY_CARD');
  assert(lineOf(lines, 'USE_CARD').length === 1, 'only strike should log USE_CARD');
});

// ---------------------------------------------------------------------------
// T11: starfall judges spade 5 -> 3 thunder damage, source null
// ---------------------------------------------------------------------------
run('T11', 'starfall on spade 5 deals 3 thunder damage with null source', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  g.players[1].hp = 4;
  putDeckTop(g, 'strike', 'spade', 5);
  Cards.resolveDelayed(g, api, makeCard('starfall', 'spade', 1), 1);
  const dmg = lineOf(lines, 'DAMAGE');
  assert(dmg.length === 1, 'expected exactly 1 damage line, got ' + JSON.stringify(dmg));
  assert(dmg[0].indexOf('[dst=P1]') >= 0 && dmg[0].indexOf('[type=thunder]') >= 0 &&
         dmg[0].indexOf('[value=3]') >= 0 && dmg[0].indexOf('[src=') < 0,
    'expected 3 thunder damage with null source: ' + dmg[0]);
  assert(g.players[1].hp === 1, 'hp must drop by 3');
});

// ---------------------------------------------------------------------------
// T12: starfall judges spade 10 -> no damage, moves to next player
// ---------------------------------------------------------------------------
run('T12', 'starfall on spade 10 does not hit and moves on', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  putDeckTop(g, 'strike', 'spade', 10);
  const starfall = makeCard('starfall', 'spade', 1);
  Cards.resolveDelayed(g, api, starfall, 1);
  assert(lineOf(lines, 'DAMAGE').length === 0, 'no damage expected');
  assert(lineOf(lines, 'STARFALL_MOVE').length === 1, 'expected STARFALL_MOVE');
  assert(g.players[2].judge.some(function (c) { return c.card_id === starfall.card_id; }),
    'starfall must move to P2 judge zone');
});

// ---------------------------------------------------------------------------
// T13: three chained players hit by thunder strike -> conduction, no back-infect
// ---------------------------------------------------------------------------
run('T13', 'chained P1/P2/P3 thunder strike conducts once without back-infection', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  enterPlay(g, 0);
  [1, 2, 3].forEach(function (id) { api.setChained(id, true); });
  [1, 2, 3, 4].forEach(function (id) { g.players[id].maxHp = 5; g.players[id].hp = 5; });
  setHand(g, 0, ['strike_thunder']);
  Cards.use(g, api, g.players[0].hand[0], 0, [1], {});
  drainResp(g, [null]);
  const dmg = lineOf(lines, 'DAMAGE');
  assert(dmg.length === 3, 'expected 3 damage events, got ' + dmg.length);
  assert(dmg[0].indexOf('[dst=P1]') >= 0 && dmg[0].indexOf('extra=transmitted') < 0, 'P1 primary hit');
  assert(dmg[1].indexOf('[dst=P2]') >= 0 && dmg[1].indexOf('extra=transmitted') >= 0, 'P2 transmitted');
  assert(dmg[2].indexOf('[dst=P3]') >= 0 && dmg[2].indexOf('extra=transmitted') >= 0, 'P3 transmitted');
  assert(g.players[4].hp === 5, 'unchained P4 unaffected');
  assert(g.players[1].hp === 4, 'original target not re-infected');
});

// ---------------------------------------------------------------------------
// T14: equip discarded -> distance cache immediately refreshed
// ---------------------------------------------------------------------------
run('T14', 'equip loss refreshes bidirectional distance cache', function (lines) {
  const s = newGame(), g = s.g, api = s.api;
  assert(api.distance(0, 2) === 2, 'base distance 0->2 should be 2');
  setEquip(g, 0, 'flame_moto'); // -1 mount on self reduces distance self->other
  assert(api.distance(0, 2) === 1, 'with -1 mount distance 0->2 should be 1');
  assert(api.distance(2, 0) === 2, 'reverse direction unchanged by -1 mount');
  const beforeInv = g.stats.distanceInvalidations;
  api.discardAny(0, g.players[0].equip.horseMinus.card_id);
  assert(api.distance(0, 2) === 2, 'distance must refresh immediately after equip discard');
  assert(g.stats.distanceInvalidations > beforeInv, 'cache invalidation must be counted');
  setEquip(g, 2, 'iron_horse'); // +1 mount on other increases other->other
  assert(api.distance(0, 2) === 3, 'with +1 mount on target distance 0->2 should be 3');
  api.discardAny(2, g.players[2].equip.horsePlus.card_id);
  assert(api.distance(0, 2) === 2, 'distance back to 2 after +1 mount discarded');
});

// ---------------------------------------------------------------------------
// T15: awakening skill + save/load -> bonus persists, no second awakening
// ---------------------------------------------------------------------------
run('T15', 'awakening persists across save/load and does not re-trigger', function (lines) {
  const s = newGame({ disableSkills: false }), g = s.g, api = s.api;
  const sid = 'skill_keliaode_famuzhe';
  const spec = Core.Data.skillById[sid];
  assert(!!spec && spec.type === 'awakening', 'awakening spec must exist');
  const entry = { owner: 0, spec: spec, timing: 'PHASE_START', primary: true };
  api.addMarker(g.players[0], 'SOLDIER', 3);
  g.phase = 'prepare';
  g.flags.disabledSkills = {};
  const before = g._skills.stats.executed;
  Skills.runHandler(g, api, g._skills, entry, {}, true);
  assert(g._skills.stats.executed === before + 1, 'awakening should execute once');
  assert(!!g.players[0].flags['awakened.' + sid], 'awakened flag must be set');
  assert(!!g.players[0].flags['ultimate.' + sid], 'ultimate flag must persist');

  const snap = g.serialize();
  const g2 = Core.deserialize(snap);
  assert(!!g2.raw.players[0].flags['awakened.' + sid], 'awakened flag must survive load');
  assert(!!g2.raw.players[0].flags['ultimate.' + sid], 'ultimate flag must survive load');
  assert(!g2.api.canUseLimited(0, sid, 'PER_GAME'), 'awakening must not be reusable after load');
  const count2 = g2.raw._skills.stats.executed;
  Skills.runHandler(g2.raw, g2.api, g2.raw._skills, entry, {}, true);
  assert(g2.raw._skills.stats.executed === count2, 'awakening must not re-trigger after load');
});

// ---------------------------------------------------------------------------
// T16: ultimate skill + save/load -> cannot be used again
// ---------------------------------------------------------------------------
run('T16', 'ultimate skill remains exhausted after save/load', function (lines) {
  const s = newGame({ disableSkills: false }), g = s.g, api = s.api;
  const sid = 'skill_jiesen_mengyan';
  const spec = Core.Data.skillById[sid];
  assert(!!spec && spec.type === 'ultimate' && spec.limit_domain === 'PER_GAME', 'ultimate spec must exist');
  const entry = { owner: 0, spec: spec, timing: 'PHASE_START', primary: true };
  g.phase = 'play';
  g.flags.disabledSkills = {};
  assert(api.canUseLimited(0, sid, 'PER_GAME'), 'ultimate usable before consumption');
  const before = g._skills.stats.executed;
  Skills.runHandler(g, api, g._skills, entry, {}, true);
  assert(g._skills.stats.executed === before + 1, 'ultimate should execute once');
  assert(!!g.players[0].flags['ultimate.' + sid], 'ultimate flag must be set');
  assert(!api.canUseLimited(0, sid, 'PER_GAME'), 'ultimate exhausted');

  const g2 = Core.deserialize(g.serialize());
  assert(!!g2.raw.players[0].flags['ultimate.' + sid], 'ultimate flag must survive load');
  assert(!g2.api.canUseLimited(0, sid, 'PER_GAME'), 'ultimate still exhausted after load');
  const count2 = g2.raw._skills.stats.executed;
  Skills.runHandler(g2.raw, g2.api, g2.raw._skills, entry, {}, true);
  assert(g2.raw._skills.stats.executed === count2, 'ultimate must not re-execute after load');
});

// ---------------------------------------------------------------------------
// T17: AI must preserve every legal target for all / all_other cards
// ---------------------------------------------------------------------------
run('T17', 'AI keeps full target lists for group cards', function (lines) {
  const s = newGame(), g = s.g;
  enterPlay(g, 0);
  ['barrage', 'bloom'].forEach(function (key) {
    setHand(g, 0, [key]);
    const state = g.getState(0);
    state.pending = { type: 'play', pid: 0 };
    state.legal = g.legalActions(0);
    const action = AI.aiDecide(state, 0, 3);
    const expected = Cards.targetsFor(g, s.api, 0, g.players[0].hand[0]);
    assert(action.cardUid === g.players[0].hand[0].card_id, key + ' must be selected');
    assert(action.targets.join(',') === expected.join(','),
      key + ' targets must stay complete: ' + action.targets.join(',') + ' vs ' + expected.join(','));
    assert(expected.length === (key === 'bloom' ? 5 : 4), key + ' fixture target count changed');
  });
});

// ===========================================================================
// T27 · Mode & SG40 acceptance cases (M01–M07)
// ===========================================================================
function runMode(id, title, fn) { run(id, title, fn); }

runMode('M01', 'duel: 2 seats, distance 1, random first, first draw -1, instant win', function (lines) {
  const s = newGame({ mode: 'duel', seed: 7 }), g = s.g, state = g.getState(0);
  assert(state.mode === 'duel' && state.seatCount === 2 && state.players.length === 2, 'duel must have 2 seats');
  assert(state.players.every(p => p.identity === 'duelist'), 'roles must be duelist');
  assert(g.api.distance(0, 1) === 1, 'duel distance must be 1');
  assert(state.firstPlayer === 0 || state.firstPlayer === 1, 'first player must be 0 or 1');
  assert(state.players[0].maxHp === (Core.Data.heroById[state.players[0].heroId].hp || 3), 'no lord HP bonus in duel');
  // First player's first draw phase is 1 card (2 - 1), so at play phase hand = 4 + 1 = 5
  const fp = state.firstPlayer;
  assert(g.players[fp].hand.length === 5, 'first player first draw must be 1 card (hand 5), got ' + g.players[fp].hand.length);
  assert(g.players[1 - fp].hand.length === 4, 'second player untouched hand must be 4');
  // Death ends game immediately
  g.api.kill(1 - fp, fp);
  assert(g.gameOver && g.winnerPid === fp, 'one death must end duel with survivor winning');
});

runMode('M02', 'duel ban list: must-ban 5, balanced +7 suggest-ban, reasons present', function (lines) {
  const pool = Core.getSelectionPool({ mode: 'duel', seed: 3 });
  const balanced = Core.getSelectionPool({ mode: 'duel', seed: 3, duelBalance: true });
  assert(pool.mustBan.length === 5 && pool.suggestBan.length === 7, 'ban counts 5 / 7');
  assert(pool.banned.length === 5 && pool.offers.length === 5, 'normal duel bans 5 and offers 5');
  assert(balanced.banned.length === 12 && balanced.offers.length === 5, 'balanced duel bans 12');
  const reasons = Core.banReasons();
  pool.mustBan.forEach(id => assert(!!reasons[id], 'must-ban reason missing for ' + id));
  pool.offers.forEach(id => assert(pool.banned.indexOf(id) < 0, 'offer must not be banned'));
  const s = newGame({ mode: 'duel', seed: 3, heroIds: [pool.mustBan[0], pool.mustBan[1]] });
  const picked = s.g.players.map(p => p.heroId);
  assert(picked.indexOf(pool.mustBan[0]) < 0 && picked.indexOf(pool.mustBan[1]) < 0, 'banned hero must not enter duel seat');
});

runMode('M03', 'identity5: roles, lord bonus, rebel reward +3, loyalist kill penalty', function (lines) {
  const s = newGame({ mode: 'identity5', seed: 5 }), g = s.g, api = g.api;
  assert(g.players.length === 5, 'identity5 has 5 seats');
  assert(g.players.map(p => p.role).join(',') === 'lord,loyalist,rebel,rebel,traitor', 'identity5 role composition');
  assert(g.players[0].revealed && g.current === 0, 'lord first and revealed');
  assert(g.players[0].maxHp === Core.Data.heroById[g.players[0].heroId].hp + 1, 'lord maxHp +1');
  // rebel death by P0 -> P0 draws 3
  g.players.forEach(p => { p.hand = []; });
  g.players[2].maxHp = 4; g.players[2].hp = 1;
  api.damage(2, 1, 0, null, { damage_type: 'normal' });
  assert(g.players[2].dead, 'rebel should die');
  assert(g.players[0].hand.length === 3, 'killer must draw 3 on rebel death, got ' + g.players[0].hand.length);
  // loyalist killed by lord -> lord discards all hand & equip
  setEquip(g, 0, 'revolver');
  g.players[0].hand = [makeCard('strike'), makeCard('dodge')];
  g.players[1].hand = [];
  g.players[1].maxHp = 4; g.players[1].hp = 1;
  api.damage(1, 1, 0, null, { damage_type: 'normal' });
  assert(g.players[1].dead, 'loyalist should die');
  assert(g.players[0].hand.length === 0 && !g.players[0].equip.weapon, 'lord must discard all hand & equip');
});

runMode('M04', 'identity8: 8 seats, roles 1/2/4/1, max distance 4, selection 3', function (lines) {
  const s = newGame({ mode: 'identity8', seed: 9 }), g = s.g, api = g.api;
  assert(g.players.length === 8, 'identity8 has 8 seats');
  assert(g.players.map(p => p.role).join(',') === 'lord,loyalist,loyalist,rebel,rebel,rebel,rebel,traitor', 'identity8 role composition');
  assert(api.distance(0, 4) === 4 && api.distance(0, 7) === 1, 'ring distance max 4 / wrap 1');
  assert(Core.MODES.identity8.selection === 3, 'identity selection is 3');
  const pool = Core.getSelectionPool({ mode: 'identity8', seed: 2 });
  assert(pool.offers.length === 3 && pool.seats === 8, 'identity8 selection pool 3 of 82');
});

runMode('M05', 'lord skill gated by current identity, not kingdom', function (lines) {
  const lordSkill = 'sg_caocao_2';
  assert(Core.Data.isLordSkill(lordSkill), 'sg_caocao_2 must be a lord skill');
  const ids = ['sg_zhaoyun', 'sg_caocao', 'sg_guanyu', 'sg_zhangfei', 'sg_zhenji', 'sg_ganning', 'sg_huatuo', 'sg_pangde'];
  const s = newGame({ mode: 'identity8', seed: 11, heroIds: ids }), st = s.g.getState(0);
  const p1 = st.players[1];
  assert(p1.skills.some(sk => sk.skill_id === lordSkill && sk.disabled === true), 'non-lord seat must grey out lord skill');
  assert(p1.skills.filter(sk => !sk.disabled).length === p1.skills.length - 1, 'lord skill excluded from skill count');
  const s2 = newGame({ mode: 'identity8', seed: 11, heroIds: ['sg_caocao'].concat(ids.slice(1)) });
  const p0 = s2.g.getState(0).players[0];
  assert(p0.skills.some(sk => sk.skill_id === lordSkill && sk.disabled === false), 'lord seat enables lord skill');
  const s3 = newGame({ mode: 'duel', seed: 11, heroIds: ['sg_caocao', 'sg_zhaoyun'] });
  assert(s3.g.getState(0).players.every(p => p.skills.every(sk => sk.skill_id !== lordSkill || sk.disabled === true)),
    'duel mode disables lord skills');
});

runMode('M06', 'flip downgrade to skip next turn; CHUANG marker persists & clears on death', function (lines) {
  const s = newGame({ mode: 'identity5', seed: 13 }), g = s.g, api = g.api;
  api.flip(1);
  assert(g.players[1].skipNextTurn === true && g.players[1].flipped === true, 'flip must set skipNextTurn');
  g.phase = 'end'; g.current = 0; g.pending = null;
  g.step({ type: 'pass', pid: 0 }); // next -> P1 prepare -> skip -> end
  assert(lineOf(lines, 'TURN_SKIPPED').length >= 1, 'TURN_SKIPPED must be emitted');
  assert(g.players[1].skipNextTurn === false, 'skip flag cleared after skipped turn');
  api.addMarker(g.players[2], 'CHUANG', 3);
  const g2 = Core.deserialize(g.serialize());
  assert(g2.raw.players[2].markers.CHUANG === 3, 'CHUANG marker must persist across save/load');
  g2.api.kill(2, 0);
  assert(!g2.raw.players[2].markers.CHUANG, 'CHUANG marker must clear on death');
});

runMode('M07', 'SG40 catalogue 82 heroes / 66 skills + 20 mixed AI games', function (lines) {
  assert(Core.listHeroes().length === 82, '82 heroes expected');
  assert(Core.Data.sg40Spec.length === 66, '66 SG40 skills expected');
  assert(Core.Data.sg40Spec.every(s => !!Core.Data.lang.skills[s.skill_id]), 'all SG40 skill text in lang pack');
  const modes = ['duel', 'identity5', 'identity8'];
  let ok = 0;
  for (let i = 0; i < 20; i++) {
    const mode = modes[i % 3];
    const g = origNewGame.call(Core, { mode: mode, seed: 200 + i, duelBalance: (i % 2 === 0) });
    let steps = 0, stuck = false;
    while (!g.getState(0).gameOver && steps < 4000) {
      const st0 = g.getState();
      const pid = st0.pending ? st0.pending.pid : st0.current;
      g.step(AI.aiDecide(g.getState(pid), pid, 2));
      steps++;
    }
    if (g.getState(0).gameOver) ok++; else stuck = true;
    if (stuck) throw new Error('mixed mode ' + mode + ' seed ' + (200 + i) + ' stuck at round ' + g.getState(0).round);
  }
  console.log('MIXED_AI_SMOKE ' + ok + '/20 games terminated (duel/identity5/identity8)');
  assert(ok === 20, 'all 20 mixed games must terminate');
});

// ---------------------------------------------------------------------------
// Extra smoke: 10 full AI games after rule tests (no deadlock)
// ---------------------------------------------------------------------------
(function aiSmoke() {
  let ok = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const g = origNewGame.call(Core, { seed: seed });
    let steps = 0;
    while (!g.getState(0).gameOver && steps < 4000) {
      const st0 = g.getState();
      const pid = st0.pending ? st0.pending.pid : st0.current;
      g.step(AI.aiDecide(g.getState(pid), pid, 2));
      steps++;
    }
    if (g.getState(0).gameOver) ok++;
  }
  console.log('AI_SMOKE ' + ok + '/10 games terminated');
  if (ok !== 10) { failed++; failures.push('AI_SMOKE only ' + ok + '/10 terminated'); }
})();

console.log('\n=== RESULT: T01-T17 + M01-M07 ' + passed + '/24 passed, ' + failed + ' failed ===');
if (failures.length) {
  failures.forEach(function (f) { console.log('  FAIL ' + f); });
  process.exit(1);
}
process.exit(0);
