import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import * as zlib from 'node:zlib';
import {
  extractZipEntries,
  parseExtensionManifest,
  sanitizeExtensionSlug,
  unwrapCrxToZip,
} from '../shared/extensions';

function buildMinimalZip(files: Array<{ name: string; content: Buffer; deflate?: boolean }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const method = file.deflate ? 8 : 0;
    const payload = file.deflate ? zlib.deflateRawSync(file.content) : file.content;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(file.content.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(file.content.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, payload);
    centralParts.push(central);
    offset += local.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

test('sanitizeExtensionSlug cleans archive extensions and unsafe chars', () => {
  assert.equal(sanitizeExtensionSlug('Ronin Wallet 1.2.crx'), 'ronin-wallet-1-2');
  assert.equal(sanitizeExtensionSlug('../../../bad.zip'), 'bad');
});

test('parseExtensionManifest extracts name, version, description, popup fallbacks and unsupported Electron APIs', () => {
  const parsed = parseExtensionManifest(
    JSON.stringify({
      name: 'Ronin Wallet',
      version: '2.15.0',
      description: 'Wallet extension',
      action: { default_popup: '/popup.html' },
      permissions: ['storage', 'tabs'],
    }),
  );
  assert.deepEqual(parsed, {
    name: 'Ronin Wallet',
    version: '2.15.0',
    description: 'Wallet extension',
    popupPath: 'popup.html',
    unsupportedApis: [],
  });

  const localizedMetaMaskStyle = parseExtensionManifest(
    JSON.stringify({
      name: '__MSG_appName__',
      version: '13.59.0.0',
      description: '__MSG_appDescription__',
      side_panel: { default_path: '/sidepanel.html' },
      permissions: ['storage', 'offscreen', 'notifications', 'sidePanel'],
    }),
    {
      appName: { message: 'MetaMask' },
      appDescription: { message: 'An Ethereum Wallet in your Browser' },
    },
  );
  assert.deepEqual(localizedMetaMaskStyle, {
    name: 'MetaMask',
    version: '13.59.0.0',
    description: 'An Ethereum Wallet in your Browser',
    popupPath: 'sidepanel.html',
    unsupportedApis: ['sidePanel', 'offscreen', 'notifications'],
  });

  const homeFallback = parseExtensionManifest(
    JSON.stringify({
      name: 'Fallback Wallet',
      version: '1.0.0',
      permissions: ['identity'],
    }),
    undefined,
    ['home.html'],
  );
  assert.deepEqual(homeFallback, {
    name: 'Fallback Wallet',
    version: '1.0.0',
    description: '',
    popupPath: 'home.html',
    unsupportedApis: ['identity'],
  });
});

test('extractZipEntries unpacks both Store and Deflate entries and CRX3 wrappers safely', () => {
  const manifestBuf = Buffer.from('{"name":"Test Ext","version":"1.0.0"}', 'utf8');
  const scriptBuf = Buffer.from('console.log("hello extension world");'.repeat(10), 'utf8');
  const zip = buildMinimalZip([
    { name: 'manifest.json', content: manifestBuf, deflate: false },
    { name: 'js/bg.js', content: scriptBuf, deflate: true },
  ]);

  const fakeCrxHeader = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const crx3 = Buffer.alloc(12 + fakeCrxHeader.length + zip.length);
  crx3.write('Cr24', 0, 'ascii');
  crx3.writeUInt32LE(3, 4);
  crx3.writeUInt32LE(fakeCrxHeader.length, 8);
  fakeCrxHeader.copy(crx3, 12);
  zip.copy(crx3, 12 + fakeCrxHeader.length);

  assert.equal(unwrapCrxToZip(crx3).length, zip.length);

  const entries = extractZipEntries(crx3);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].name, 'manifest.json');
  assert.equal(entries[0].data.toString('utf8'), manifestBuf.toString('utf8'));
  assert.equal(entries[1].name, 'js/bg.js');
  assert.equal(entries[1].data.toString('utf8'), scriptBuf.toString('utf8'));
});

test('extractZipEntries rejects Zip-Slip path traversal entries', () => {
  const maliciousZip = buildMinimalZip([
    { name: '../../evil.txt', content: Buffer.from('nope', 'utf8'), deflate: false },
  ]);
  assert.throws(() => extractZipEntries(maliciousZip), /inseguro/i);
});

test('refuses a small file that unpacks to more than it says', () => {
  const zip = buildMinimalZip([{ name: 'manifest.json', content: Buffer.alloc(4_000_000, 97), deflate: true }]);
  // Both headers say 100 bytes.
  zip.writeUInt32LE(100, 22);
  zip.writeUInt32LE(100, zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24);
  assert.throws(() => extractZipEntries(zip), /limite seguro/);
});
