'use strict';
// Unit tests for the pure (no-DOM) helpers in UI_Elements/scripts/components.js.
// Under Node the file exports only these helpers; the DOM builders need a browser.

const {
  roundDurationMs, matchLengthLabel, formatClock, minBidToLead, stepBid, checkBid, bidStatus, roundsLeftLabel, initialOf, playerColor, niceMax,
  joinLink, isLocalHostname,
} = require('../../UI_Elements/scripts/components');

describe('joinLink (AC-13c)', () => {
  test('points at the join form with the code filled in', () => {
    expect(joinLink('https://abc-def.trycloudflare.com', 'K7QX2P')).toBe('https://abc-def.trycloudflare.com/index.html?code=K7QX2P');
  });

  test('does not double the slash after the origin', () => {
    expect(joinLink('http://192.168.1.20:3000/', 'K7QX2P')).toBe('http://192.168.1.20:3000/index.html?code=K7QX2P');
  });

  test('encodes the code as a query value', () => {
    expect(joinLink('https://x.test', 'A B&C')).toBe('https://x.test/index.html?code=A%20B%26C');
  });
});

describe('isLocalHostname (AC-13c)', () => {
  test.each(['localhost', 'LOCALHOST', 'app.localhost', '127.0.0.1', '127.1.2.3', '::1', '[::1]', '0.0.0.0'])('%s is local', (name) => {
    expect(isLocalHostname(name)).toBe(true);
  });

  test.each(['abc-def.trycloudflare.com', '192.168.1.20', '10.0.0.5', 'localhost.example.com', ''])('%s is not local', (name) => {
    expect(isLocalHostname(name)).toBe(false);
  });
});

describe('formatClock', () => {
  test.each([
    [0, '0:00'],
    [-500, '0:00'],
    [1, '0:01'],
    [999, '0:01'],
    [1000, '0:01'],
    [1001, '0:02'],
    [7000, '0:07'],
    [59999, '1:00'],
    [60000, '1:00'],
    [61000, '1:01'],
    [180000, '3:00'],
    [1800000, '30:00'],
  ])('%i ms -> %s', (ms, text) => {
    expect(formatClock(ms)).toBe(text);
  });

  test('rounds up, so 0:00 only shows once time is up', () => {
    expect(formatClock(1)).not.toBe('0:00');
  });
});

describe('matchLengthLabel (AC-13b)', () => {
  test('rounds are 15 seconds', () => {
    expect(roundDurationMs).toBe(15000);
  });

  test.each([
    [1, '1 round = 0:15'],
    [4, '4 rounds = 1:00'],
    [12, '12 rounds = 3:00'],
    [13, '13 rounds = 3:15'],
    [120, '120 rounds = 30:00'],
    ['12', '12 rounds = 3:00'],
  ])('%p -> %s', (rounds, label) => {
    expect(matchLengthLabel(rounds)).toBe(label);
  });

  test('uses the round length it is given', () => {
    expect(matchLengthLabel(3, 7000)).toBe('3 rounds = 0:21');
  });

  test.each([0, -1, 2.5, '', 'abc', null, undefined])('empty for %p', (rounds) => {
    expect(matchLengthLabel(rounds)).toBe('');
  });
});

describe('minBidToLead', () => {
  test.each([
    [0, 0, 1],
    [0, undefined, 1],
    [5, 0, 6],
    [9, 4, 6],
    [9, 9, 1],
    [9, 20, 1],
  ])('current bid %i, my total %p -> %i', (currentBid, myTotal, min) => {
    expect(minBidToLead(currentBid, myTotal)).toBe(min);
  });

  test('the minimum always passes checkBid when affordable', () => {
    for (const [currentBid, myTotal] of [[0, 0], [5, 0], [9, 4], [9, 9]]) {
      const amount = minBidToLead(currentBid, myTotal);
      expect(checkBid({ amount, coins: 100, currentBid, myTotal, myBidThisRound: false }).ok).toBe(true);
      if (amount > 1) {
        expect(checkBid({ amount: amount - 1, coins: 100, currentBid, myTotal, myBidThisRound: false }).reason)
          .toBe('tooLow');
      }
    }
  });
});

describe('stepBid (quick-bid stepper, AC-22)', () => {
  // current bid 9, my total 4: the smallest bid that takes the lead is 6.
  const base = { currentBid: 9, myTotal: 4, coins: 20 };
  const step = (amount, delta) => stepBid({ ...base, amount, delta });

  test('prefills the smallest bid that takes the lead', () => {
    expect(step('', 0)).toBe(6);
    expect(step(undefined, 0)).toBe(6);
    expect(step('abc', 0)).toBe(6);
    expect(stepBid({ currentBid: 0, myTotal: 0, coins: 25 })).toBe(1);
  });

  test('+ and − move by one', () => {
    expect(step('8', 1)).toBe(9);
    expect(step('8', -1)).toBe(7);
  });

  test('never goes below the smallest bid that takes the lead', () => {
    expect(step('6', -1)).toBe(6);
    expect(step('2', 0)).toBe(6);
  });

  test('never goes above the player\'s coins', () => {
    expect(step('19', 5)).toBe(20);
    expect(step('50', 0)).toBe(20);
  });

  test('+1 / +5 chips add to the amount; Max bids every coin', () => {
    expect(step('6', 1)).toBe(7);
    expect(step('6', 5)).toBe(11);
    expect(step('6', Infinity)).toBe(20);
    expect(step('', 5)).toBe(11);
  });

  test('starts from the typed amount when it is a whole number', () => {
    expect(step(10, 1)).toBe(11);
    expect(step('7.5', 1)).toBe(7);
  });

  test('null when even the smallest leading bid is unaffordable', () => {
    expect(stepBid({ currentBid: 30, myTotal: 0, coins: 9, amount: '', delta: 0 })).toBeNull();
    expect(stepBid({ currentBid: 30, myTotal: 0, coins: 9, amount: '5', delta: Infinity })).toBeNull();
  });

  test('every amount it returns passes checkBid', () => {
    for (const [currentBid, myTotal, coins] of [[0, 0, 25], [9, 4, 20], [12, 12, 3], [5, 0, 6]]) {
      for (const delta of [0, 1, -1, 5, Infinity]) {
        const amount = stepBid({ currentBid, myTotal, coins, amount: '', delta });
        expect(checkBid({ amount, coins, currentBid, myTotal, myBidThisRound: false }).ok).toBe(true);
      }
    }
  });
});

describe('checkBid', () => {
  const base = { amount: 6, coins: 10, currentBid: 5, myTotal: 0, myBidThisRound: false };
  const reason = (overrides) => checkBid({ ...base, ...overrides }).reason;

  test('accepts a whole, affordable bid that lifts my total above the current bid', () => {
    expect(checkBid(base)).toEqual({ ok: true, reason: null });
  });

  test('accepts the amount as a string, as typed into an input', () => {
    expect(checkBid({ ...base, amount: '6' }).ok).toBe(true);
  });

  test('accepts spending every coin', () => {
    expect(checkBid({ ...base, amount: 10 }).ok).toBe(true);
  });

  test('counts earlier bids toward the total (cumulative bidding)', () => {
    expect(reason({ amount: 2, myTotal: 4 })).toBeNull();
    expect(reason({ amount: 1, myTotal: 4 })).toBe('tooLow');
  });

  test.each([
    ['pending', { myBidThisRound: true }],
    ['empty', { amount: '' }],
    ['empty', { amount: null }],
    ['empty', { amount: undefined }],
    ['notWholeNumber', { amount: 2.5 }],
    ['notWholeNumber', { amount: 'abc' }],
    ['belowOne', { amount: 0 }],
    ['belowOne', { amount: -3 }],
    ['cantAfford', { amount: 11 }],
    ['tooLow', { amount: 5 }],
    ['tooLow', { amount: 3, myTotal: 2 }],
  ])('%s for %j', (expected, overrides) => {
    expect(checkBid({ ...base, ...overrides })).toEqual({ ok: false, reason: expected });
  });

  test('a pending bid wins over every other reason', () => {
    expect(reason({ myBidThisRound: true, amount: '' })).toBe('pending');
  });
});

describe('bidStatus', () => {
  const me = 'p1';
  test.each([
    ['pending', { myBidThisRound: true, myTotal: 5, currentBidHolder: { playerId: 'p2' } }],
    ['open', { myBidThisRound: false, myTotal: 0, currentBidHolder: null }],
    ['open', { myBidThisRound: false, myTotal: undefined, currentBidHolder: { playerId: 'p2' } }],
    ['leading', { myBidThisRound: false, myTotal: 5, currentBidHolder: { playerId: 'p1' } }],
    ['outbid', { myBidThisRound: false, myTotal: 5, currentBidHolder: { playerId: 'p2' } }],
    ['outbid', { myBidThisRound: false, myTotal: 5, currentBidHolder: null }],
  ])('%s for %j', (expected, item) => {
    expect(bidStatus(item, me)).toBe(expected);
  });
});

describe('roundsLeftLabel', () => {
  test.each([
    [0, 'Last round'],
    [1, 'Last round'],
    [2, '2 rounds left'],
    [5, '5 rounds left'],
  ])('%i -> %s', (roundsLeft, label) => {
    expect(roundsLeftLabel(roundsLeft)).toBe(label);
  });
});

describe('initialOf', () => {
  test.each([
    ['alice', 'A'],
    ['  bob', 'B'],
    ['Émile', 'É'],
    ['😀party', '😀'],
    ['', '?'],
    ['   ', '?'],
    [null, '?'],
    [undefined, '?'],
  ])('%p -> %s', (nickname, initial) => {
    expect(initialOf(nickname)).toBe(initial);
  });
});

describe('playerColor', () => {
  const colors = Array.from({ length: 8 }, (_, i) => playerColor(i));

  test('gives the first 8 players different colours', () => {
    expect(new Set(colors).size).toBe(8);
    for (const c of colors) expect(c).toMatch(/^var\(--color-[a-z-]+\)$/);
  });

  test('wraps around after 8 players', () => {
    expect(playerColor(8)).toBe(colors[0]);
    expect(playerColor(17)).toBe(colors[1]);
  });

  test('never returns undefined for a negative index', () => {
    expect(playerColor(-1)).toBe(colors[7]);
  });
});

describe('niceMax', () => {
  test.each([
    [0, 10],
    [-5, 10],
    [1, 10],
    [10, 10],
    [11, 20],
    [50, 50],
    [51, 100],
    [200, 200],
    [201, 300],
    [950, 1000],
  ])('%i -> %i', (value, max) => {
    expect(niceMax(value)).toBe(max);
  });

  test('is never below the value it is given', () => {
    for (let v = 1; v <= 500; v += 7) expect(niceMax(v)).toBeGreaterThanOrEqual(v);
  });
});
