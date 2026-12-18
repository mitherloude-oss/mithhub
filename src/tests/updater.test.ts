import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildLinuxAppImageLaunchPlan,
  compareSemver,
  isTrustedGithubDownloadUrl,
  selectReleaseAsset,
  type GithubReleaseAsset,
} from '../shared/updater';

const SAMPLE_ASSETS: GithubReleaseAsset[] = [
  {
    name: 'Idle-Multi-Viewer-1.2.2-Setup-Win64.exe',
    browser_download_url:
      'https://github.com/muinoscaio/idle-multi-viewer/releases/download/v1.2.2/Idle-Multi-Viewer-1.2.2-Setup-Win64.exe',
  },
  {
    name: 'Idle-Multi-Viewer-1.2.2-Portable-Win64.exe',
    browser_download_url:
      'https://github.com/muinoscaio/idle-multi-viewer/releases/download/v1.2.2/Idle-Multi-Viewer-1.2.2-Portable-Win64.exe',
  },
  {
    name: 'Idle-Multi-Viewer-1.2.2-Linux-x86_64.AppImage',
    browser_download_url:
      'https://github.com/muinoscaio/idle-multi-viewer/releases/download/v1.2.2/Idle-Multi-Viewer-1.2.2-Linux-x86_64.AppImage',
  },
  {
    name: 'Idle-Multi-Viewer-1.2.2-Setup-Win64.exe',
    browser_download_url: 'https://evil.example.com/malware.exe',
  },
];

test('compareSemver orders versions properly with or without v prefix', () => {
  assert.ok(compareSemver('1.2.2', '1.2.1') > 0);
  assert.ok(compareSemver('v1.10.0', 'v1.2.9') > 0);
  assert.ok(compareSemver('2.0.0', '1.99.99') > 0);
  assert.equal(compareSemver('v1.2.1', '1.2.1'), 0);
  assert.ok(compareSemver('1.2.0', '1.2.1') < 0);
  assert.equal(compareSemver('invalid', '1.2.1'), 0);
});

test('isTrustedGithubDownloadUrl only allows official GitHub HTTPS URLs', () => {
  assert.equal(
    isTrustedGithubDownloadUrl('https://github.com/muinoscaio/idle-multi-viewer/releases/latest'),
    true,
  );
  assert.equal(
    isTrustedGithubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/foo.exe'),
    true,
  );
  assert.equal(
    isTrustedGithubDownloadUrl('http://github.com/muinoscaio/idle-multi-viewer/releases/latest'),
    false,
  );
  assert.equal(isTrustedGithubDownloadUrl('https://evil.example.com/foo.exe'), false);
});

test('selectReleaseAsset picks the right trusted binary for Windows setup, portable and Linux AppImage', () => {
  const winSetup = selectReleaseAsset(SAMPLE_ASSETS, 'win32', false);
  assert.equal(winSetup?.name, 'Idle-Multi-Viewer-1.2.2-Setup-Win64.exe');
  assert.ok(winSetup?.browser_download_url.startsWith('https://github.com/'));

  const winPortable = selectReleaseAsset(SAMPLE_ASSETS, 'win32', true);
  assert.equal(winPortable?.name, 'Idle-Multi-Viewer-1.2.2-Portable-Win64.exe');

  const linuxAppImage = selectReleaseAsset(SAMPLE_ASSETS, 'linux', false);
  assert.equal(linuxAppImage?.name, 'Idle-Multi-Viewer-1.2.2-Linux-x86_64.AppImage');

  const untrustedOnly = selectReleaseAsset(
    [{ name: 'Idle-Multi-Viewer-1.2.2-Setup-Win64.exe', browser_download_url: 'https://evil.example.com/a.exe' }],
    'win32',
    false,
  );
  assert.equal(untrustedOnly, null);
});

test('buildLinuxAppImageLaunchPlan enables extract-and-run and no-sandbox when FUSE or userns are restricted', () => {
  const normal = buildLinuxAppImageLaunchPlan({
    hasFuseDevice: true,
    hasLibFuse2: true,
    noNewPrivs: false,
    appArmorRestrictsUserNs: false,
    parentUsedNoSandbox: false,
  });
  assert.deepEqual(normal, { args: [], extractAndRun: false });

  const ubuntu24NoFuse = buildLinuxAppImageLaunchPlan({
    hasFuseDevice: true,
    hasLibFuse2: false,
    noNewPrivs: false,
    appArmorRestrictsUserNs: true,
    parentUsedNoSandbox: false,
  });
  assert.deepEqual(ubuntu24NoFuse, { args: ['--no-sandbox'], extractAndRun: true });

  const restrictedPrivs = buildLinuxAppImageLaunchPlan({
    hasFuseDevice: true,
    hasLibFuse2: true,
    noNewPrivs: true,
    appArmorRestrictsUserNs: false,
    parentUsedNoSandbox: true,
  });
  assert.deepEqual(restrictedPrivs, { args: ['--no-sandbox'], extractAndRun: true });
});
