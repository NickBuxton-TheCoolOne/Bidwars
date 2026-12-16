'use strict';
// Unit tests for the pure parts of scripts/shareGame.js (npm run share). Requiring the
// script does not start anything: main() only runs when it is executed directly.

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  findTunnelUrl, namedTunnelReady, readEnvValue, readPort, tunnelArgs, tunnelSettings,
} = require('../../scripts/shareGame');

describe('tunnelSettings', () => {
  test('null (quick tunnel) when neither is set', () => {
    expect(tunnelSettings({})).toBeNull();
    expect(tunnelSettings({ tunnelName: ' ', publicUrl: '' })).toBeNull();
  });

  test('named tunnel when both are set; PUBLIC_URL is trimmed to its origin', () => {
    expect(tunnelSettings({ tunnelName: 'bidwars', publicUrl: 'https://play.example.com/' }))
      .toEqual({ tunnelName: 'bidwars', publicUrl: 'https://play.example.com' });
  });

  test.each([
    [{ tunnelName: 'bidwars' }, /PUBLIC_URL is not/],
    [{ publicUrl: 'https://play.example.com' }, /TUNNEL_NAME is not/],
    [{ tunnelName: 'bidwars', publicUrl: 'play.example.com' }, /not a web address/],
    [{ tunnelName: 'bidwars', publicUrl: 'http://play.example.com' }, /https:\/\//],
    [{ tunnelName: 'bidwars', publicUrl: 'https://play.example.com/game' }, /no path/],
  ])('rejects %o', (input, message) => {
    expect(() => tunnelSettings(input)).toThrow(message);
  });
});

describe('tunnelArgs', () => {
  test('quick tunnel without settings', () => {
    expect(tunnelArgs(3000, null)).toEqual(['tunnel', '--url', 'http://localhost:3000']);
  });

  test('named tunnel: flags go between run and the tunnel name', () => {
    expect(tunnelArgs(4000, { tunnelName: 'bidwars', publicUrl: 'https://play.example.com' }))
      .toEqual(['tunnel', 'run', '--url', 'http://localhost:4000', 'bidwars']);
  });
});

describe('namedTunnelReady', () => {
  test('true once cloudflared registers a connection', () => {
    expect(namedTunnelReady('2026-12-15T15:00:01Z INF Registered tunnel connection connIndex=0 connection=abc event=0 ip=198.41.200.13 location=den01 protocol=quic')).toBe(true);
  });

  test('false before that', () => {
    expect(namedTunnelReady('INF Starting tunnel tunnelID=abc')).toBe(false);
    expect(namedTunnelReady('')).toBe(false);
  });
});

describe('readEnvValue', () => {
  const names = ['SHARE_TEST_A', 'SHARE_TEST_B', 'SHARE_TEST_C'];
  let dir;
  let envPath;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shareGame-'));
    envPath = path.join(dir, '.env');
    fs.writeFileSync(envPath, 'SHARE_TEST_A=bidwars\r\nSHARE_TEST_B = "https://play.example.com"\nSHARE_TEST_C=\n');
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  afterEach(() => { for (const name of names) delete process.env[name]; });

  test('reads a value from the .env file (CRLF or LF, optional quotes)', () => {
    expect(readEnvValue('SHARE_TEST_A', envPath)).toBe('bidwars');
    expect(readEnvValue('SHARE_TEST_B', envPath)).toBe('https://play.example.com');
  });

  test('empty for a blank or missing setting', () => {
    expect(readEnvValue('SHARE_TEST_C', envPath)).toBe('');
    expect(readEnvValue('SHARE_TEST_MISSING', envPath)).toBe('');
    expect(readEnvValue('SHARE_TEST_A', path.join(dir, 'nope.env'))).toBe('');
  });

  test('the environment wins over .env', () => {
    process.env.SHARE_TEST_A = 'fromEnv';
    expect(readEnvValue('SHARE_TEST_A', envPath)).toBe('fromEnv');
  });
});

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
