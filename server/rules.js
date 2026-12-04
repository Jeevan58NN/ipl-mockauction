export const MAX_SQUAD = 25;
export const MAX_OVERSEAS = 8;
export const MIN_SLOT_RESERVE = 30;
export const BID_SECONDS = 10;

export function bidIncrement(currentBid) {
  if (currentBid < 200) return 10;
  if (currentBid < 1000) return 20;
  if (currentBid < 2000) return 25;
  return 50;
}

export function nextBidAmount(currentLot) {
  if (!currentLot) return null;
  return currentLot.highestBidder ? currentLot.currentBid + bidIncrement(currentLot.currentBid) : currentLot.basePrice;
}

export function teamReserve(rosterCount) {
  return Math.max(0, MAX_SQUAD - rosterCount) * MIN_SLOT_RESERVE;
}

export function maxLegalBid(purse, rosterCount) {
  const slots = Math.max(0, MAX_SQUAD - rosterCount);
  if (slots === 0) return 0;
  return purse - Math.max(0, slots - 1) * MIN_SLOT_RESERVE;
}

export function bidProblem(team, player, amount, currentLot) {
  if (!team) return 'Select a team before bidding.';
  const slots = MAX_SQUAD - team.roster.length;
  if (slots <= 0) return 'This squad already has 25 players.';
  if (player.overseas && team.roster.filter((p) => p.overseas).length >= MAX_OVERSEAS) return 'This team has already used all 8 overseas slots.';
  const reserveAfter = (slots - 1) * MIN_SLOT_RESERVE;
  if (team.purse - amount < reserveAfter) return `Illegal bid: keep at least ₹${reserveAfter} lakh reserved for the other ${slots - 1} squad slot(s).`;
  if (team.purse < amount) return 'The bid is above the available purse.';
  if (currentLot.highestBidder === team.code) return 'Your team is already the highest bidder.';
  return null;
}
