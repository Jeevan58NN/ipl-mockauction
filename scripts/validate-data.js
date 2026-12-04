import fs from 'node:fs';
const players = JSON.parse(fs.readFileSync(new URL('../data/auction-players.json', import.meta.url)));
const teams = JSON.parse(fs.readFileSync(new URL('../data/retained-teams.json', import.meta.url)));
const expected = {
  CSK: [19,6,2805], DC: [16,4,3950], GT: [22,6,875], KKR: [17,5,4165], LSG: [18,5,4745],
  MI: [16,6,3260], PBKS: [18,5,2560], RR: [19,5,2705], RCB: [20,7,1415], SRH: [18,5,4015]
};
const assert = (condition, message) => { if (!condition) throw new Error(message); };
assert(players.length === 282, `Expected 282 auction players, found ${players.length}`);
assert(new Set(players.map((p) => p.id)).size === 282, 'Auction player IDs are not unique.');
assert(players.every((p) => p.name && p.country && p.specialism && Number.isFinite(p.basePrice)), 'A player is missing a required field.');
assert(new Set(players.map((p) => p.setNo)).size === 39, 'Expected 39 sets.');
assert(Math.min(...players.map((p) => p.setNo)) === 1 && Math.max(...players.map((p) => p.setNo)) === 39, 'Set numbers must run from 1 to 39.');
for (const [code, [count, overseas, purse]] of Object.entries(expected)) {
  const t = teams[code];
  assert(t, `Missing team ${code}`);
  assert(t.playerCount === count, `${code}: expected ${count} retained players, found ${t.playerCount}`);
  assert(t.overseasCount === overseas, `${code}: expected ${overseas} overseas players, found ${t.overseasCount}`);
  assert(t.purse === purse, `${code}: expected purse ${purse}, found ${t.purse}`);
  assert(t.players.length === count, `${code}: roster size and count do not match.`);
}
assert(!teams.PBKS.players.some((p) => p.name.includes('Marco Jansen')), 'Marco Jansen must be removed from PBKS.');
console.log('Data validation passed: 282 players, 39 sets, 10 teams, retained counts and PBKS adjustment verified.');
