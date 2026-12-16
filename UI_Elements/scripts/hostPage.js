/*
 * hostPage.js — host screen (host.html?matchId=…).
 * Screen router on match status: lobby → join code + players + Start,
 * running → central display, finished → results.html.
 */
(function () {
  'use strict';

  const ui = window.bidwarsUi;
  const api = window.bidwarsApi;
  const $ = (id) => document.getElementById(id);

  const staff = window.bidwarsStaffHeader($('staffInfo'));
  if (!staff) return;
  const matchId = api.queryParam('matchId');
  if (!matchId) {
    window.location.replace('createMatch.html');
    return;
  }
  const matchPath = '/api/matches/' + encodeURIComponent(matchId);

  const views = { lobby: $('lobbyView'), running: $('displayView'), error: $('errorView') };
  function showView(name) {
    for (const [key, node] of Object.entries(views)) node.hidden = key !== name;
    $('hud').hidden = name !== 'running';
    $('staffInfo').hidden = name === 'running';
  }

  const banner = ui.connectionBanner();
  banner.hidden = true;
  $('banner').append(banner);

  // Header HUD for the running match.
  const roundTimer = ui.timer({ type: 'round', label: 'Round' });
  const matchTimer = ui.timer({ type: 'match', label: 'Match' });
  const endButton = ui.button({ label: 'End match', style: 'danger', onClick: endMatch });
  $('hud').append(roundTimer.element, matchTimer.element, endButton);

  const startButton = ui.button({ label: 'Start match', size: 'large', disabled: true, onClick: startMatch });
  startButton.style.width = '100%';
  $('startSlot').append(startButton);

  let lastState = null;
  let renderedCode = null;
  let renderedRevealId = null;
  const cardCache = new Map(); // itemId -> { key, element }

  const poller = api.createMatchPoller({
    matchId,
    token: staff.token,
    onState: render,
    onConnection: (online) => { banner.hidden = online; },
    onFatal: (error) => {
      $('errorMessage').textContent = error.status === 401
        ? 'Your session has expired. Sign in again.'
        : error.status === 403 ? 'Only the host who created this match, or an admin, can run it.' : 'This match does not exist.';
      showView('error');
    },
  });

  setInterval(tickTimers, 200);

  function tickTimers() {
    if (!lastState || lastState.status !== 'running') return;
    const now = poller.now();
    const s = lastState.settings;
    roundTimer.update({
      label: 'Round ' + lastState.currentRound + ' / ' + s.totalRounds,
      remainingMs: new Date(lastState.roundEndsAt).getTime() - now,
      totalMs: s.roundDurationMs,
    });
    matchTimer.update({ remainingMs: new Date(lastState.matchEndsAt).getTime() - now, totalMs: s.durationSeconds * 1000 });
  }

  function render(state) {
    lastState = state;
    if (state.joinCode && state.joinCode !== renderedCode) {
      renderedCode = state.joinCode;
      $('codeBadge').replaceChildren(ui.badge({ label: 'Code ' + state.joinCode }));
      $('joinCode').replaceChildren(ui.joinCode({ code: state.joinCode, hint: 'Players: scan the QR code, or open Bidwars and enter this code' }));
      // The QR link uses this page's own address, so open the host page from the
      // address players can reach (the npm run share link), not localhost (AC-13c).
      const local = ui.isLocalHostname(window.location.hostname);
      $('joinQr').replaceChildren(ui.joinQr({
        url: ui.joinLink(window.location.origin, state.joinCode),
        warning: local ? 'Phones can\'t open localhost. Open this page from the npm run share link to get a QR code that works.' : '',
      }));
    }

    if (state.status === 'finished') {
      poller.stop();
      window.location.replace('results.html?matchId=' + encodeURIComponent(matchId));
      return;
    }
    if (state.status === 'lobby') {
      renderLobby(state);
      showView('lobby');
      return;
    }
    renderDisplay(state);
    showView('running');
    tickTimers();
  }

  function renderLobby(state) {
    const s = state.settings;
    $('settingsLine').textContent = ui.matchLengthLabel(s.totalRounds, s.roundDurationMs) + ' · ' + s.startingCoins + ' starting coins · +' + s.roundCoinIncome + ' per round';
    $('playerCount').replaceChildren(ui.badge({ label: state.players.length + ' / ' + s.maxPlayers, tone: 'accent' }));
    $('lobbyPlayers').replaceChildren(...state.players.map((p, i) => ui.playerChip(p, { colorIndex: i })));
    $('noPlayers').hidden = state.players.length > 0;
    if (!startButton.dataset.busy) startButton.disabled = state.players.length < 2;
  }

  function renderDisplay(state) {
    $('openCount').replaceChildren(ui.badge({ label: state.openItems.length + ' open' }));
    // Rebuild a card only when its data changes, so the "new" animation plays once.
    const cards = state.openItems.map((item) => {
      const isNew = item.spawnRound === state.currentRound;
      const key = [item.roundsLeft, item.currentBid, item.currentBidHolder && item.currentBidHolder.playerId, isNew].join('|');
      const cached = cardCache.get(item.itemId);
      if (cached && cached.key === key) return cached.element;
      const element = ui.itemCard(item, { isNew });
      cardCache.set(item.itemId, { key, element });
      return element;
    });
    const openIds = new Set(state.openItems.map((item) => item.itemId));
    for (const itemId of cardCache.keys()) if (!openIds.has(itemId)) cardCache.delete(itemId);
    const grid = $('itemGrid');
    if (cards.length !== grid.children.length || cards.some((card, i) => grid.children[i] !== card)) grid.replaceChildren(...cards);
    $('noItems').hidden = state.openItems.length > 0;

    // Latest closed item (AC-8); only rebuilt when it changes so the reveal animates once.
    const latest = [...state.closedItems].sort((a, b) => b.closedRound - a.closedRound || b.pointValue - a.pointValue)[0];
    if (!latest) {
      if (renderedRevealId !== 'none') {
        renderedRevealId = 'none';
        const note = document.createElement('section');
        note.className = 'panel';
        note.innerHTML = '<h2 class="panel__title">Latest result</h2><p class="panel__note">Each item closes when its rounds run out. The winner shows here.</p>';
        $('revealSlot').replaceChildren(note);
      }
    } else if (latest.itemId !== renderedRevealId) {
      renderedRevealId = latest.itemId;
      $('revealSlot').replaceChildren(ui.winnerReveal(latest));
    }

    // Live standings (AC-10). The host has no "me".
    $('standings').replaceChildren(ui.standingsList(state.players));
  }

  async function startMatch() {
    startButton.disabled = true;
    startButton.dataset.busy = '1';
    try {
      await api.apiRequest(matchPath + '/start', { method: 'POST', token: staff.token });
      poller.refresh();
    } catch (error) {
      ui.showToast({ tone: 'error', title: 'Could not start', message: error.message });
    } finally {
      delete startButton.dataset.busy;
    }
  }

  // End early with a confirm step (AC-15).
  async function endMatch() {
    const ok = await ui.confirmDialog({
      title: 'End this match now?',
      message: 'Open items are resolved right away and everyone moves to the results.',
      confirmLabel: 'End match',
    });
    if (!ok) return;
    endButton.disabled = true;
    try {
      await api.apiRequest(matchPath + '/end', { method: 'POST', token: staff.token });
      poller.refresh();
    } catch (error) {
      ui.showToast({ tone: 'error', title: 'Could not end the match', message: error.message });
      endButton.disabled = false;
    }
  }
}());
