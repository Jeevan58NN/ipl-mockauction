import assert from 'node:assert/strict';
import { bidIncrement, nextBidAmount, bidProblem, teamReserve, maxLegalBid } from '../server/rules.js';

assert.equal(bidIncrement(199), 10, 'Below ₹2 crore must increment by ₹10L.');
assert.equal(bidIncrement(200), 20, 'At ₹2 crore the increment becomes ₹20L.');
assert.equal(bidIncrement(999), 20, 'Below ₹10 crore the increment remains ₹20L.');
assert.equal(bidIncrement(1000), 25, 'At ₹10 crore the increment becomes ₹25L.');
assert.equal(bidIncrement(1999), 25, 'Below ₹20 crore the increment remains ₹25L.');
assert.equal(bidIncrement(2000), 50, 'At ₹20 crore the increment becomes ₹50L.');
assert.equal(nextBidAmount({ basePrice: 75, currentBid: 75, highestBidder: null }), 75);
assert.equal(nextBidAmount({ basePrice: 75, currentBid: 200, highestBidder: 'CSK' }), 220);

const team = { code: 'CSK', purse: 100, roster: Array.from({ length: 22 }, () => ({ overseas: false })) };
const domestic = { overseas: false };
const lot = { highestBidder: null };
assert.equal(teamReserve(22), 90, 'Three remaining slots require ₹90L reserve.');
assert.equal(maxLegalBid(100, 22), 40, 'Three slots and ₹100L purse permit a maximum ₹40L bid.');
assert.equal(bidProblem(team, domestic, 40, lot), null, '₹40L is legal with two remaining slots after purchase.');
assert.match(bidProblem(team, domestic, 41, lot), /keep at least ₹60 lakh/);
assert.match(bidProblem({ ...team, roster: Array.from({ length: 25 }, () => ({ overseas: false })) }, domestic, 30, lot), /already has 25/);
assert.match(bidProblem({ ...team, roster: [...Array.from({ length: 2 }, () => ({ overseas: false })), ...Array.from({ length: 8 }, () => ({ overseas: true }))] }, { overseas: true }, 30, lot), /all 8 overseas/);
assert.match(bidProblem(team, domestic, 40, { highestBidder: 'CSK' }), /already the highest bidder/);
console.log('Auction rule tests passed: bid bands, 10-second opening bid logic, reserve calculation, overseas cap and squad cap.');
