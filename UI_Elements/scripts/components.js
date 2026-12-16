/*
 * components.js — DOM builders for the Bidwars UI components.
 *
 * One builder per component on the Figma "Components" page. Markup and class
 * names match styles/components.css. Data shapes are the schemas in openapi.yaml
 * (OpenItem, ClosedItem, PublicPlayer, PlayerResult, LeaderboardEntry,
 * StaffAccount); builders take those objects as they come from the API.
 *
 * Conventions:
 *   - Static components return an HTMLElement.
 *   - Components that change while a screen is open (stat, timer, bidRow)
 *     return { element, update(...) } so a poll can refresh them in place
 *     without losing input focus.
 *   - User text (nicknames, usernames) is only ever set with textContent.
 *
 * Load in a page with <script src="scripts/components.js"></script>; the API is
 * on window.bidwarsUi. Under Node (Jest) the pure helpers are module.exports.
 */
(function (root) {
  'use strict';

  const svgNs = 'http://www.w3.org/2000/svg';

  // Player colours, by join order. Winners and leaders use coin gold instead.
  const playerColors = [
    'var(--color-bg-accent)',
    'var(--color-bg-info)',
    'var(--color-bg-success)',
    'var(--color-bg-warning)',
    'var(--color-bg-danger)',
    'var(--color-text-accent)',
    'var(--color-bg-coin)',
    'var(--color-text-secondary)',
  ];

  // ---------- Pure helpers (no DOM) ----------

  function playerColor(index) {
    return playerColors[((index % playerColors.length) + playerColors.length) % playerColors.length];
  }

  /** Milliseconds → "m:ss", rounding up so 0:00 only shows when time is up. */
  function formatClock(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return minutes + ':' + String(seconds).padStart(2, '0');
  }

  // Every round lasts 15 seconds (SPEC.md §7). Running matches report it as
  // settings.roundDurationMs; the create-match form uses this before a match exists.
  const roundDurationMs = 15000;

  /**
   * How long a match of `totalRounds` rounds takes, for the create-match form
   * (AC-13b): "12 rounds = 3:00". Empty for anything that is not a whole number ≥ 1.
   */
  function matchLengthLabel(totalRounds, roundMs = roundDurationMs) {
    const rounds = Number(totalRounds);
    if (!Number.isInteger(rounds) || rounds < 1) return '';
    return rounds + (rounds === 1 ? ' round' : ' rounds') + ' = ' + formatClock(rounds * roundMs);
  }

  /** Minimum extra bid that lifts my running total above the current bid. */
  function minBidToLead(currentBid, myTotal) {
    return Math.max(1, currentBid - (myTotal || 0) + 1);
  }

  /**
   * Quick-bid stepper (AC-22): the amount after adding `delta` (a step button or a
   * quick-amount chip; Infinity for "Max"), kept between the smallest bid that takes
   * the lead and the player's coins. An empty or non-numeric amount starts from that
   * smallest bid, so delta 0 gives the prefill. Null when even that bid is unaffordable.
   */
  function stepBid({ amount, delta = 0, currentBid, myTotal, coins }) {
    const min = minBidToLead(currentBid, myTotal);
    if (!(coins >= min)) return null;
    const typed = amount === '' || amount === null || amount === undefined ? NaN : Number(amount);
    const base = Number.isInteger(typed) ? typed : min;
    return Math.min(coins, Math.max(min, base + delta));
  }

  /**
   * Client-side bid check (AC-1, AC-2, AC-3, AC-8c). The server still decides;
   * this only keeps the Bid button off for bids that would be rejected.
   * Returns { ok, reason } where reason is one of:
   *   'pending' | 'empty' | 'notWholeNumber' | 'belowOne' | 'cantAfford' | 'tooLow' | null
   */
  function checkBid({ amount, coins, currentBid, myTotal, myBidThisRound }) {
    if (myBidThisRound) return { ok: false, reason: 'pending' };
    if (amount === '' || amount === null || amount === undefined) return { ok: false, reason: 'empty' };
    const value = Number(amount);
    if (!Number.isInteger(value)) return { ok: false, reason: 'notWholeNumber' };
    if (value < 1) return { ok: false, reason: 'belowOne' };
    if (value > coins) return { ok: false, reason: 'cantAfford' };
    if ((myTotal || 0) + value <= currentBid) return { ok: false, reason: 'tooLow' };
    return { ok: true, reason: null };
  }

  /**
   * Tag for one of my bids (AC-4 "My current bids"):
   * 'pending' (bid placed this round), 'leading', 'outbid', or 'open' (not bid yet).
   */
  function bidStatus(item, myPlayerId) {
    if (item.myBidThisRound) return 'pending';
    if (!item.myTotal) return 'open';
    const holderId = item.currentBidHolder && item.currentBidHolder.playerId;
    return holderId === myPlayerId ? 'leading' : 'outbid';
  }

  function roundsLeftLabel(roundsLeft) {
    return roundsLeft <= 1 ? 'Last round' : roundsLeft + ' rounds left';
  }

  function initialOf(nickname) {
    const first = Array.from(String(nickname || '?').trim())[0];
    return (first || '?').toUpperCase();
  }

  /** Join-form link with the code filled in (index.html reads ?code=). Encoded in the lobby QR code (AC-13c). */
  function joinLink(origin, code) {
    return String(origin).replace(/\/+$/, '') + '/index.html?code=' + encodeURIComponent(String(code));
  }

  /** True for addresses that only this computer can open, so a QR code pointing at them won't work on a phone. */
  function isLocalHostname(hostname) {
    const name = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    return name === 'localhost' || name.endsWith('.localhost') || name === '::1' || name === '0.0.0.0' || /^127\./.test(name);
  }

  // ---------- DOM helpers ----------

  function el(tag, className, children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    appendAll(node, children);
    return node;
  }

  function appendAll(node, children) {
    if (children === undefined || children === null) return node;
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
    }
    return node;
  }

  function svg(tag, attrs, children) {
    const node = document.createElementNS(svgNs, tag);
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, String(value));
    appendAll(node, children);
    return node;
  }

  function avatar(nickname, color) {
    const node = el('span', 'avatar', initialOf(nickname));
    node.style.setProperty('--player-color', color);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  // ---------- Basic components ----------

  /** Button. style: primary | secondary | danger | ghost; size: medium | large. */
  function button({ label, style = 'primary', size = 'medium', disabled = false, type = 'button', onClick } = {}) {
    const node = el('button', 'button button--' + style + (size === 'large' ? ' button--large' : ''), label);
    node.type = type;
    node.disabled = Boolean(disabled);
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }

  /**
   * Badge. tone: neutral | accent | success | danger | warning | coin | info.
   * size: small (default) | large — large reads from across the room on the central display.
   */
  function badge({ label, tone = 'neutral', size = 'small' } = {}) {
    const classes = ['badge'];
    if (tone !== 'neutral') classes.push('badge--' + tone);
    if (size === 'large') classes.push('badge--large');
    return el('span', classes.join(' '), label);
  }

  /**
   * Labelled text input. Returns the wrapper; wrapper.input is the <input>.
   * Call setInputError(wrapper, message) to show or clear a field error.
   */
  function textInput({ label, name, type = 'text', placeholder = '', value = '', helper = '', disabled = false, maxLength, autocomplete } = {}) {
    const id = 'field-' + (name || Math.random().toString(36).slice(2));
    const input = el('input', 'text-input__field');
    Object.assign(input, { id, name: name || id, type, placeholder, value, disabled: Boolean(disabled) });
    if (maxLength) input.maxLength = maxLength;
    if (autocomplete) input.autocomplete = autocomplete;
    const labelNode = el('label', 'text-input__label', label);
    labelNode.htmlFor = id;
    const helperNode = el('span', 'text-input__helper', helper);
    helperNode.id = id + '-helper';
    input.setAttribute('aria-describedby', helperNode.id);
    const wrapper = el('div', 'text-input' + (disabled ? ' text-input--disabled' : ''), [labelNode, input, helperNode]);
    wrapper.input = input;
    wrapper.dataset.helper = helper;
    return wrapper;
  }

  function setInputError(wrapper, message) {
    const helperNode = wrapper.querySelector('.text-input__helper');
    wrapper.classList.toggle('text-input--error', Boolean(message));
    wrapper.input.setAttribute('aria-invalid', message ? 'true' : 'false');
    helperNode.textContent = message || wrapper.dataset.helper || '';
  }

  // ---------- Toast ----------

  const toastGlyphs = { error: '!', success: '✓', info: 'i', warning: '!' };

  /** Toast. tone: error | success | info | warning. */
  function toast({ tone = 'error', title, message } = {}) {
    const node = el('div', 'toast' + (tone === 'error' ? '' : ' toast--' + tone), [
      el('span', 'toast__icon', toastGlyphs[tone] || '!'),
      el('div', 'toast__content', [el('div', 'toast__title', title), message ? el('div', 'toast__message', message) : null]),
    ]);
    node.setAttribute('role', tone === 'error' || tone === 'warning' ? 'alert' : 'status');
    return node;
  }

  /** Shows a toast in the bottom-right stack and removes it after durationMs. */
  function showToast(options, { durationMs = 4000 } = {}) {
    let stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = el('div', 'toast-stack');
      document.body.append(stack);
    }
    const node = toast(options);
    stack.append(node);
    setTimeout(() => {
      node.classList.add('toast--leaving');
      node.addEventListener('animationend', () => node.remove(), { once: true });
    }, durationMs);
    return node;
  }

  /** Bid-rejected toast for a 409 / 422 bid response (AC-2): always says "not charged". */
  function bidRejectedToast(serverMessage) {
    return showToast({
      tone: 'error',
      title: 'Bid rejected',
      message: 'You were not charged.' + (serverMessage ? ' ' + serverMessage : ''),
    });
  }

  // ---------- Stat (coins / score) ----------

  /**
   * Coin or score counter. type: coins | score.
   * update(newValue) animates the change: coins up = gain (income), coins down =
   * spend (accepted bid), score up = points won.
   */
  function stat({ type = 'coins', value = 0, label } = {}) {
    const valueNode = el('span', 'stat__value', value);
    const node = el('div', 'stat stat--' + type, [
      el('span', 'stat__icon', type === 'coins' ? '¢' : '★'),
      el('div', 'stat__text', [el('span', 'stat__label', label || (type === 'coins' ? 'Coins' : 'Score')), valueNode]),
    ]);
    node.setAttribute('aria-live', 'polite');
    let current = value;
    let clearTimer = null;

    function update(newValue) {
      if (newValue === current) return;
      const delta = newValue - current;
      current = newValue;
      valueNode.textContent = newValue;
      node.querySelector('.stat__delta')?.remove();
      node.classList.remove('stat--gain', 'stat--spend');
      void node.offsetWidth; // restart the animation
      node.classList.add(delta > 0 ? 'stat--gain' : 'stat--spend');
      node.append(el('span', 'stat__delta', (delta > 0 ? '+' : '−') + Math.abs(delta)));
      clearTimeout(clearTimer);
      clearTimer = setTimeout(() => {
        node.classList.remove('stat--gain', 'stat--spend');
        node.querySelector('.stat__delta')?.remove();
      }, 1200);
    }

    /** Sets the value without the change animation (e.g. on the first poll). */
    function set(newValue) {
      current = newValue;
      valueNode.textContent = newValue;
    }

    return { element: node, update, set };
  }

  // ---------- Timer ----------

  const lowTimeMs = { round: 3000, match: 30000 };

  /**
   * Round or match countdown. type: round | match.
   * update({ remainingMs, totalMs, label }) — remainingMs should come from the
   * server clock (endsAt − serverNow) so the countdown doesn't drift (§7).
   */
  function timer({ type = 'round', label, remainingMs = 0, totalMs = 1 } = {}) {
    const labelNode = el('span', 'timer__label', label || (type === 'round' ? 'Round' : 'Match'));
    const timeNode = el('span', 'timer__time');
    const progressNode = el('div', 'timer__progress');
    const node = el('div', 'timer timer--' + type, [
      el('div', 'timer__header', [labelNode, timeNode]),
      el('div', 'timer__track', progressNode),
    ]);
    node.setAttribute('role', 'timer');

    function update(next) {
      if (next.label !== undefined) labelNode.textContent = next.label;
      const remaining = Math.max(0, next.remainingMs);
      const total = Math.max(1, next.totalMs || totalMs);
      timeNode.textContent = formatClock(remaining);
      progressNode.style.width = Math.min(100, (remaining / total) * 100) + '%';
      node.classList.toggle('timer--low', remaining <= lowTimeMs[type]);
    }

    update({ remainingMs, totalMs, label });
    return { element: node, update };
  }

  // ---------- Central display ----------

  /** Item card for the central display (AC-6, AC-7). Takes an OpenItem. */
  function itemCard(item, { isNew = false } = {}) {
    const noBids = !item.currentBid;
    const lastRound = item.roundsLeft <= 1;
    const classes = ['item-card'];
    if (noBids) classes.push('item-card--no-bids');
    if (isNew) classes.push('item-card--new');
    else if (lastRound) classes.push('item-card--last-round');

    // Rounds left: a boxed big number with a small caption, readable from across the
    // room (Figma "Rounds Left" component).
    const roundsBox = el('div', 'rounds-left' + (lastRound ? ' rounds-left--last' : ''), [
      el('span', 'rounds-left__count', item.roundsLeft),
      el('span', 'rounds-left__label', lastRound ? 'last round' : 'rounds left'),
    ]);
    roundsBox.setAttribute('aria-label', roundsLeftLabel(item.roundsLeft));

    // A new item has no bids yet, so its bid area shows the New tag instead of "No bids".
    let bidContent;
    if (noBids) bidContent = isNew ? badge({ label: 'New', tone: 'accent', size: 'large' }) : el('span', 'item-card__amount', 'No bids');

    return el('article', classes.join(' '), [
      el('div', 'item-card__header', [
        el('div', 'item-card__points', [
          el('span', 'item-card__points-value', item.pointValue),
          el('span', 'item-card__points-unit', 'pts'),
        ]),
        roundsBox,
      ]),
      el('div', 'item-card__divider'),
      el('div', 'item-card__bid', [
        el('span', 'item-card__bid-label', 'Current bid'),
        el('div', 'item-card__bid-row', noBids
          ? bidContent
          : [
            el('span', 'item-card__amount', item.currentBid),
            el('span', 'item-card__holder', item.currentBidHolder ? item.currentBidHolder.nickname : ''),
          ]),
      ]),
    ]);
  }

  /** Winner reveal when an item closes (AC-8). Takes a ClosedItem. */
  function winnerReveal(closedItem) {
    const hasWinner = Boolean(closedItem.winner);
    const node = el('div', 'winner-reveal' + (hasWinner ? '' : ' winner-reveal--none'), [
      badge({ label: hasWinner ? 'Sold' : 'Closed', tone: hasWinner ? 'coin' : 'neutral' }),
      el('div', 'winner-reveal__points', closedItem.pointValue + ' pts'),
      el('div', 'winner-reveal__winner', hasWinner ? closedItem.winner.nickname : 'No winner'),
      el('div', 'winner-reveal__detail', hasWinner
        ? 'won with ' + closedItem.winningBid + ' coin' + (closedItem.winningBid === 1 ? '' : 's')
        : 'Nobody bid on this item'),
    ]);
    node.setAttribute('role', 'status');
    return node;
  }

  /**
   * One live-standings row (AC-10). player is a PublicPlayer.
   * Options: rank, colorIndex, isMe, isLeader.
   */
  function standingsRow(player, { rank, colorIndex = 0, isMe = false, isLeader = false } = {}) {
    const modifier = isMe ? ' standings-row--me' : isLeader ? ' standings-row--leader' : '';
    const color = isLeader && !isMe ? 'var(--color-bg-coin)' : playerColor(colorIndex);
    return el('div', 'standings-row' + modifier, [
      el('span', 'standings-row__rank', rank),
      avatar(player.nickname, color),
      el('span', 'standings-row__nickname', isMe ? 'You (' + player.nickname + ')' : player.nickname),
      el('span', 'standings-row__score', player.score),
    ]);
  }

  /** Whole standings list, ranked by score. players: PublicPlayer[] in join order. */
  function standingsList(players, { myPlayerId } = {}) {
    const colorById = new Map(players.map((p, i) => [p.playerId, i]));
    const ranked = [...players].sort((a, b) => b.score - a.score);
    const topScore = ranked.length ? ranked[0].score : 0;
    let rank = 0;
    return el('div', 'scoreboard', ranked.map((p, i) => {
      if (i === 0 || p.score !== ranked[i - 1].score) rank = i + 1;
      return standingsRow(p, {
        rank,
        colorIndex: colorById.get(p.playerId),
        isMe: p.playerId === myPlayerId,
        isLeader: topScore > 0 && p.score === topScore,
      });
    }));
  }

  // ---------- Player screen ----------

  const bidNotes = {
    pending: 'Bid placed — wait for round end',
    tooLow: 'Your total must beat the current bid',
    cantAfford: (coins) => 'You have ' + coins + ' coin' + (coins === 1 ? '' : 's'),
    notWholeNumber: 'Whole coins only',
    belowOne: 'Bid at least 1',
  };
  const statusBadges = {
    pending: { label: 'Pending this round', tone: 'warning' },
    leading: { label: 'Leading', tone: 'success' },
    outbid: { label: 'Outbid', tone: 'danger' },
  };

  /**
   * Bid card for the player screen, built mobile-first (US-12, AC-22; also AC-1,
   * AC-1b, AC-2, AC-3, AC-4, AC-8c). update(item, me) refreshes it from the latest
   * poll; item is an OpenItem (with myTotal / myBidThisRound), me is MyPlayerState.
   * onBid(item, amount) is called with a whole-number amount that passed checkBid.
   *
   * The point value is the largest text. The current bid and the player's total are
   * large numbers. The amount is entered with a − / + stepper and +1 / +5 / Max
   * chips (big tap targets), prefilled with the smallest bid that takes the lead, or
   * typed; there is no separate "min to lead" figure.
   */
  function bidRow(item, me, { onBid } = {}) {
    const pointsValue = el('span', 'bid-card__points-value');
    const roundsCount = el('span', 'rounds-left__count');
    const roundsLabel = el('span', 'rounds-left__label');
    const roundsBox = el('div', 'rounds-left', [roundsCount, roundsLabel]);
    const statusNode = el('div', 'bid-card__status');
    const currentValue = el('span', 'bid-card__number-value');
    const currentHolder = el('span', 'bid-card__number-sub');
    const totalValue = el('span', 'bid-card__number-value');

    const stepButton = (labelText, ariaLabel, className) => {
      const node = el('button', className, labelText);
      node.type = 'button';
      node.setAttribute('aria-label', ariaLabel);
      return node;
    };
    const minusButton = stepButton('−', 'Bid 1 less', 'bid-card__step');
    const plusButton = stepButton('+', 'Bid 1 more', 'bid-card__step');
    const amountInput = el('input', 'bid-card__amount');
    Object.assign(amountInput, { type: 'number', min: '1', step: '1', inputMode: 'numeric', enterKeyHint: 'send' });
    amountInput.setAttribute('aria-label', 'Bid amount');
    const quickAmounts = [['+1', 1, 'Add 1 coin'], ['+5', 5, 'Add 5 coins'], ['Max', Infinity, 'Bid all your coins']]
      .map(([labelText, delta, ariaLabel]) => ({ delta, node: stepButton(labelText, ariaLabel, 'bid-card__chip') }));
    const bidButton = button({ label: 'Bid', size: 'large', type: 'submit' });
    bidButton.classList.add('bid-card__submit');
    const noteNode = el('div', 'bid-card__note');
    noteNode.setAttribute('aria-live', 'polite');

    const number = (labelText, row) => el('div', 'bid-card__number', [el('span', 'bid-card__number-label', labelText), row]);
    const form = el('form', 'bid-card', [
      el('div', 'bid-card__top', [
        el('div', 'bid-card__points', [pointsValue, el('span', 'bid-card__points-unit', 'pts')]),
        roundsBox,
      ]),
      statusNode,
      el('div', 'bid-card__numbers', [
        number('Current bid', el('div', 'bid-card__number-row', [currentValue, currentHolder])),
        number('Your total', el('div', 'bid-card__number-row', [totalValue])),
      ]),
      el('div', 'bid-card__controls', [
        el('div', 'bid-card__stepper', [minusButton, amountInput, plusButton]),
        el('div', 'bid-card__chips', quickAmounts.map((q) => q.node)),
        bidButton,
        noteNode,
      ]),
    ]);

    let state = { item, me };
    // True once the player steps or types; until then each poll refreshes the prefill.
    let edited = false;

    const bidInputs = () => {
      const { item: it, me: player } = state;
      return { currentBid: it.currentBid, myTotal: it.myTotal, coins: player.coins };
    };

    function render() {
      const { item: it, me: player } = state;
      const status = bidStatus(it, player.playerId);
      const pending = status === 'pending';
      const prefill = stepBid(bidInputs());
      if (pending || prefill === null) {
        amountInput.value = '';
        edited = false;
      } else if (!edited || amountInput.value === '') {
        amountInput.value = String(prefill);
        edited = false;
      }
      const check = checkBid({
        amount: amountInput.value,
        coins: player.coins,
        currentBid: it.currentBid,
        myTotal: it.myTotal,
        myBidThisRound: it.myBidThisRound,
      });
      const amount = Number(amountInput.value);
      const canBid = !pending && prefill !== null;

      form.className = 'bid-card' + (status === 'leading' || status === 'outbid' ? ' bid-card--' + status : '');
      pointsValue.textContent = it.pointValue;
      const lastRound = it.roundsLeft <= 1;
      roundsBox.className = 'rounds-left' + (lastRound ? ' rounds-left--last' : '');
      roundsBox.setAttribute('aria-label', roundsLeftLabel(it.roundsLeft));
      roundsCount.textContent = it.roundsLeft;
      roundsLabel.textContent = lastRound ? 'last round' : 'rounds left';
      statusNode.replaceChildren(...(statusBadges[status] ? [badge(statusBadges[status])] : []));

      const holder = it.currentBidHolder;
      currentValue.textContent = it.currentBid ? it.currentBid : 'No bids';
      currentValue.className = 'bid-card__number-value' + (it.currentBid ? '' : ' bid-card__number-value--empty');
      currentHolder.textContent = !it.currentBid || !holder ? '' : holder.playerId === player.playerId ? 'You' : holder.nickname;
      totalValue.textContent = it.myTotal || 0;
      totalValue.className = 'bid-card__number-value' + (it.myTotal ? ' bid-card__number-value--accent' : '');

      amountInput.disabled = !canBid;
      amountInput.classList.toggle('bid-card__amount--invalid', check.reason === 'cantAfford');
      minusButton.disabled = !canBid || !(amount > minBidToLead(it.currentBid, it.myTotal));
      plusButton.disabled = !canBid || !(amount < player.coins);
      for (const q of quickAmounts) q.node.disabled = !canBid;
      bidButton.disabled = !check.ok;
      bidButton.textContent = (check.ok ? 'Bid ' + amount : pending ? 'Bid placed' : prefill === null ? 'Not enough coins' : 'Bid');

      let note = '';
      if (pending) note = bidNotes.pending;
      else if (prefill === null || check.reason === 'cantAfford') note = bidNotes.cantAfford(player.coins);
      else if (check.reason === 'tooLow') note = bidNotes.tooLow;
      else if (check.reason === 'notWholeNumber' || check.reason === 'belowOne') note = bidNotes[check.reason];
      noteNode.textContent = note;
      noteNode.className = 'bid-card__note' + (prefill === null || check.reason === 'cantAfford' ? ' bid-card__note--danger' : '');
    }


    function step(delta) {
      const next = stepBid(Object.assign({ amount: amountInput.value, delta }, bidInputs()));
      if (next === null) return;
      amountInput.value = String(next);
      edited = true;
      render();
    }

    minusButton.addEventListener('click', () => step(-1));
    plusButton.addEventListener('click', () => step(1));
    for (const q of quickAmounts) q.node.addEventListener('click', () => step(q.delta));
    amountInput.addEventListener('input', () => { edited = true; render(); });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const { item: it, me: player } = state;
      const check = checkBid({ amount: amountInput.value, coins: player.coins, currentBid: it.currentBid, myTotal: it.myTotal, myBidThisRound: it.myBidThisRound });
      if (!check.ok || !onBid) return;
      const amount = Number(amountInput.value);
      edited = false;
      amountInput.blur();
      onBid(it, amount);
      render();
    });

    function update(nextItem, nextMe) {
      state = { item: nextItem || state.item, me: nextMe || state.me };
      render();
    }

    render();
    return { element: form, update };
  }

  /** Won / lost alert for a closed item the player bid on (US-4, AC-8). */
  function itemResultToast(closedItem, myPlayerId) {
    const won = closedItem.winner && closedItem.winner.playerId === myPlayerId;
    return showToast(won
      ? { tone: 'success', title: 'You won ' + closedItem.pointValue + ' pts', message: 'Paid ' + closedItem.winningBid + ' coins in total.' }
      : { tone: 'info', title: 'Lost to ' + (closedItem.winner ? closedItem.winner.nickname : 'nobody'), message: 'The ' + closedItem.pointValue + '-pt item went for ' + closedItem.winningBid + ' coins.' });
  }

  // ---------- Lobby ----------

  /** Player chip for the waiting room and host lobby. */
  function playerChip(player, { colorIndex = 0, isMe = false } = {}) {
    return el('span', 'player-chip' + (isMe ? ' player-chip--me' : ''), [
      avatar(player.nickname, isMe ? 'var(--color-bg-accent)' : playerColor(colorIndex)),
      el('span', null, isMe ? player.nickname + ' (you)' : player.nickname),
    ]);
  }

  /** Large join code for the host lobby (AC-13). */
  function joinCode({ code, hint = 'Open Bidwars on your phone and enter this code.' } = {}) {
    const node = el('div', 'join-code', [
      el('span', 'join-code__label', 'Join code'),
      el('div', 'join-code__code', Array.from(String(code)).map((ch) => el('span', 'join-code__char', ch))),
      el('span', 'join-code__hint', hint),
    ]);
    node.querySelector('.join-code__code').setAttribute('aria-label', 'Join code ' + Array.from(String(code)).join(' '));
    return node;
  }

  /**
   * QR code of the join link for the host lobby (AC-13c). Needs the qrcode-generator
   * script (vendor/qrcodeGenerator.js) loaded first; without it only the link shows.
   * `warning` is shown under the link (e.g. when the page was opened on localhost).
   */
  function joinQr({ url, warning = '' } = {}) {
    const node = el('div', 'join-qr');
    if (typeof root.qrcode === 'function') {
      const qr = root.qrcode(0, 'M'); // 0 = smallest version that fits the link
      qr.addData(String(url));
      qr.make();
      const count = qr.getModuleCount();
      const quietZone = 4; // modules of white border the QR standard asks for
      let path = '';
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (!qr.isDark(row, col)) continue;
          let run = 1;
          while (col + run < count && qr.isDark(row, col + run)) run += 1;
          path += 'M' + col + ' ' + row + 'h' + run + 'v1h-' + run + 'z';
          col += run - 1;
        }
      }
      const size = count + quietZone * 2;
      node.append(svg('svg', {
        class: 'join-qr__code',
        viewBox: [-quietZone, -quietZone, size, size].join(' '),
        role: 'img',
        'aria-label': 'QR code that opens ' + url,
        'shape-rendering': 'crispEdges',
      }, [
        svg('rect', { x: -quietZone, y: -quietZone, width: size, height: size, fill: '#ffffff' }),
        svg('path', { d: path, fill: '#000000' }),
      ]));
      node.append(el('span', 'join-qr__label', 'Scan to join'));
    }
    node.append(el('span', 'join-qr__url', String(url)));
    if (warning) node.append(el('span', 'join-qr__warning', warning));
    return node;
  }

  // ---------- Results ----------

  /** Final scoreboard (AC-18). rankings: PlayerResult[] (already ranked by the API). */
  function scoreboard(rankings) {
    const header = el('div', 'scoreboard__header', ['Rank', 'Player', 'Score', 'Behind', 'Items won', 'Coins spent'].map((t) => el('span', null, t)));
    const rows = rankings.map((p, i) => el('div', 'scoreboard-row' + (p.isWinner ? ' scoreboard-row--winner' : ''), [
      el('span', 'scoreboard-row__rank', p.rank),
      el('div', 'scoreboard-row__player', [
        avatar(p.nickname, p.isWinner ? 'var(--color-bg-coin)' : playerColor(i)),
        el('span', 'scoreboard-row__nickname', p.nickname),
        p.isWinner ? badge({ label: 'Winner', tone: 'coin' }) : null,
      ]),
      el('span', 'scoreboard-row__score', p.finalScore),
      el('span', 'scoreboard-row__cell scoreboard-row__cell--behind', p.gapToWinner ? '−' + p.gapToWinner : '—'),
      el('span', 'scoreboard-row__cell', p.itemsWon),
      el('span', 'scoreboard-row__cell', p.coinsSpent),
    ]));
    return el('div', 'scoreboard', [header].concat(rows));
  }

  function niceMax(value) {
    if (value <= 0) return 10;
    const step = value <= 50 ? 10 : value <= 200 ? 50 : 100;
    return Math.ceil(value / step) * step;
  }

  /**
   * Score-over-time graph in plain SVG (AC-19, AC-20): one stepped line per
   * player, labelled with the nickname at the right. rankings: PlayerResult[].
   */
  function scoreGraph(rankings, { totalRounds, width = 480, height = 320, title = 'Score by round' } = {}) {
    const rounds = totalRounds !== undefined ? totalRounds : Math.max(0, ...rankings.map((p) => p.scoreByRound.length - 1));
    const pad = { top: 12, right: 72, bottom: 40, left: 40 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const yMax = niceMax(Math.max(0, ...rankings.map((p) => p.finalScore)));
    const x = (round) => pad.left + (rounds === 0 ? 0 : (round / rounds) * plotW);
    const y = (score) => pad.top + plotH - (score / yMax) * plotH;

    const chart = svg('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': title + ': ' + rankings.map((p) => p.nickname + ' ' + p.finalScore).join(', ') });

    const yStep = yMax / 4;
    for (let v = 0; v <= yMax; v += yStep) {
      chart.append(
        svg('line', { class: 'score-graph__grid', x1: pad.left, x2: pad.left + plotW, y1: y(v), y2: y(v) }),
        svg('text', { class: 'score-graph__axis-label', x: pad.left - 8, y: y(v) + 4, 'text-anchor': 'end' }, String(Math.round(v))),
      );
    }
    const xStep = rounds <= 10 ? 1 : rounds <= 30 ? 5 : 10;
    for (let r = 0; r <= rounds; r += xStep) {
      chart.append(svg('text', { class: 'score-graph__axis-label', x: x(r), y: pad.top + plotH + 18, 'text-anchor': 'middle' }, String(r)));
    }
    chart.append(svg('text', { class: 'score-graph__axis-title', x: pad.left + plotW / 2, y: height - 4, 'text-anchor': 'middle' }, 'Round'));

    // Lines (draw the winner last so it sits on top).
    const labels = [];
    // Gold marks a sole winner; tied winners keep their own colours so the lines stay distinct.
    const soleWinner = rankings.filter((p) => p.isWinner).length === 1;
    rankings.map((p, i) => ({ p, i })).reverse().forEach(({ p, i }) => {
      const color = p.isWinner && soleWinner ? 'var(--color-bg-coin)' : playerColor(i);
      const scores = p.scoreByRound;
      let d = 'M' + x(0) + ' ' + y(scores[0] || 0);
      for (let r = 1; r < scores.length; r += 1) d += ' H' + x(r) + ' V' + y(scores[r]);
      chart.append(svg('path', { class: 'score-graph__line', d, style: 'stroke:' + color }));
      labels.push({ text: p.nickname, color, y: y(scores[scores.length - 1] || 0) });
    });

    // End labels, nudged apart so they never overlap.
    labels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i += 1) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 16);
    for (const label of labels) {
      chart.append(svg('text', { class: 'score-graph__line-label', x: pad.left + plotW + 8, y: label.y + 4, style: 'fill:' + label.color }, label.text));
    }

    return el('figure', 'score-graph', [el('figcaption', 'score-graph__title', title), chart]);
  }

  /** All-time leaderboard row (AC-14). entry is a LeaderboardEntry. */
  function leaderboardRow(entry, { rank } = {}) {
    const date = entry.finishedAt
      ? new Date(entry.finishedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      : '';
    return el('div', 'leaderboard-row' + (rank <= 3 ? ' leaderboard-row--top' : ''), [
      el('span', 'leaderboard-row__rank', rank),
      el('span', 'leaderboard-row__nickname', entry.nickname),
      el('span', 'leaderboard-row__date', date),
      el('span', 'leaderboard-row__score', entry.score),
    ]);
  }

  // ---------- Admin ----------

  /** Host list row (AC-21). host is a StaffAccount; onDisable(host) only for active hosts. */
  function hostRow(host, { onDisable } = {}) {
    return el('div', 'host-row' + (host.isActive ? '' : ' host-row--disabled'), [
      el('span', 'host-row__username', host.username),
      badge(host.isActive ? { label: 'Active', tone: 'success' } : { label: 'Disabled', tone: 'neutral' }),
      host.isActive ? button({ label: 'Disable', style: 'danger', onClick: () => onDisable && onDisable(host) }) : null,
    ]);
  }

  // ---------- Shared ----------

  /** Confirm dialog markup (no overlay). Used by confirmDialog and the gallery. */
  function confirmDialogElement({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', confirmStyle = 'danger' } = {}) {
    const node = el('div', 'confirm-dialog', [
      el('h2', 'confirm-dialog__title', title),
      message ? el('p', 'confirm-dialog__message', message) : null,
      el('div', 'confirm-dialog__actions', [
        button({ label: cancelLabel, style: 'secondary' }),
        button({ label: confirmLabel, style: confirmStyle }),
      ]),
    ]);
    node.setAttribute('role', 'alertdialog');
    node.setAttribute('aria-modal', 'true');
    return node;
  }

  /**
   * Opens a modal confirm step (end match AC-15, disable host AC-21).
   * Resolves true on confirm, false on cancel, Escape or a click outside.
   */
  function confirmDialog(options) {
    return new Promise((resolve) => {
      const dialog = confirmDialogElement(options);
      const overlay = el('div', 'dialog-overlay', dialog);
      const [cancelButton, confirmButton] = dialog.querySelectorAll('.button');
      const previousFocus = document.activeElement;
      const close = (result) => {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        if (previousFocus && previousFocus.focus) previousFocus.focus();
        resolve(result);
      };
      const onKey = (event) => { if (event.key === 'Escape') close(false); };
      cancelButton.addEventListener('click', () => close(false));
      confirmButton.addEventListener('click', () => close(true));
      overlay.addEventListener('click', (event) => { if (event.target === overlay) close(false); });
      document.addEventListener('keydown', onKey);
      document.body.append(overlay);
      cancelButton.focus();
    });
  }

  /** Connection-lost banner. Toggle with banner.hidden = true / false. */
  function connectionBanner({ message = 'Connection lost — retrying…', detail = 'Timers keep counting from the last update.' } = {}) {
    const node = el('div', 'connection-banner', [
      el('span', 'connection-banner__message', message),
      el('span', 'connection-banner__detail', detail),
    ]);
    node.setAttribute('role', 'alert');
    return node;
  }

  const pure = {
    roundDurationMs, formatClock, matchLengthLabel, minBidToLead, stepBid, checkBid, bidStatus, roundsLeftLabel,
    initialOf, playerColor, niceMax, joinLink, isLocalHostname,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = pure;
  } else {
    root.bidwarsUi = Object.assign({}, pure, {
      button, badge, textInput, setInputError,
      toast, showToast, bidRejectedToast, itemResultToast,
      stat, timer,
      itemCard, winnerReveal, standingsRow, standingsList,
      bidRow,
      playerChip, joinCode, joinQr,
      scoreboard, scoreGraph, leaderboardRow,
      hostRow,
      confirmDialogElement, confirmDialog, connectionBanner,
    });
  }
}(typeof window !== 'undefined' ? window : globalThis));
