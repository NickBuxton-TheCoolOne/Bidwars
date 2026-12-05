'use strict';
// Unit tests for the pure parts of scripts/shareGame.js (npm run share). Requiring the
// script does not start anything: main() only runs when it is executed directly.

const { findTunnelUrl, readPort } = require('../../scripts/shareGame');

describe('findTunnelUrl', () => {
  test('finds the address in cloudflared\'s boxed banner line', () => {
    const output = [
      '2026-12-02T10:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...',
      '2026-12-02T10:00:02Z INF +--------------------------------------------------------------------------------------------+',
      '2026-12-02T10:00:02Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |',
      '2026-12-02T10:00:02Z INF |  https://quiet-river-blue-1234.trycloudflare.com                                           |',
    ].join('\n');
    expect(findTunnelUrl(output)).toBe('https://quiet-river-blue-1234.trycloudflare.com');
  });

  test('ignores the plain trycloudflare.com mention before the address exists', () => {
    expect(findTunnelUrl('INF Requesting new quick Tunnel on trycloudflare.com...')).toBeNull();
  });

  test('null for output with no address', () => {
    expect(findTunnelUrl('')).toBeNull();
    expect(findTunnelUrl('ERR failed to connect')).toBeNull();
  });
});

describe('readPort', () => {
  const saved = process.env.PORT;
  afterEach(() => {
    if (saved === undefined) delete process.env.PORT;
    else process.env.PORT = saved;
  });

  test('uses PORT from the environment when set', () => {
    process.env.PORT = '4321';
    expect(readPort()).toBe(4321);
  });

  test('otherwise returns a port number (from .env, or 3000)', () => {
    delete process.env.PORT;
    expect(Number.isInteger(readPort())).toBe(true);
  });
});
