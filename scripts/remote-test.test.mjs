import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  parseCli,
  main,
  captureProof,
  verifyProof,
  verifyPackageRecord,
} from './remote-test.mjs';
import { artifactFiles } from './release-proof.mjs';
import { desktopPackageConfiguration } from './package-desktop.mjs';
import { digest } from './test-catalog.mjs';
import { releaseProofFixture } from '../tests/fixtures/release-proof.mjs';

function fullReleaseProof(release) {
  const verification = {
    ...release.verification,
    full: true,
    digest: undefined,
  };
  verification.digest = digest(verification);
  return { ...release, verification, planDigest: verification.digest };
}

test('Test builder configuration preserves the formal manifest and uses alternate associations', async () => {
  const file = new URL('../apps/desktop/package.json', import.meta.url);
  const formal = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(desktopPackageConfiguration(formal, 'release'), formal);
  const testConfig = desktopPackageConfiguration(formal, 'test');
  assert.deepEqual(testConfig.build.extraMetadata, {
    productName: 'VerdBoard Test',
    verdboardPackageChannel: 'test',
  });
  assert.equal(testConfig.build.appId, 'com.verdboard.desktop.test');
  assert.equal(testConfig.build.mac.icon, 'build/icon-test.icns');
  assert.equal(testConfig.build.dmg.icon, 'build/icon-test.icns');
  assert.ok(testConfig.build.files.includes('build/icon-test.png'));
  assert.deepEqual(
    testConfig.build.fileAssociations,
    formal.build.fileAssociations.map((item) => ({
      ...item,
      rank: 'Alternate',
    })),
  );
  assert.deepEqual(formal, JSON.parse(await fs.readFile(file, 'utf8')));
});

test('package evidence rejects failed, partial or changed installers', async (t) => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), 'verd-package-proof-'),
  );
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(directory, 'VerdBoard.dmg'),
    'validated installer',
  );
  const sha256 = createHash('sha256')
    .update('validated installer')
    .digest('hex');
  const checksumFile = path.join(directory, 'SHA256SUMS');
  await fs.writeFile(checksumFile, sha256 + '  VerdBoard.dmg\n');
  const manifest = {
    id: 'same-task',
    transportDigest: 'same-source',
    profileDigest: 'profile',
    proof: { releaseInputDigest: 'source', sourceDigest: 'business' },
  };
  const release = releaseProofFixture(
    {
      releaseInputDigest: 'source',
      versions: { desktop: '2.1.2' },
      reviewDigest: 'review',
      environmentDigest: 'environment',
      platform: 'darwin',
      arch: 'arm64',
      toolchain: { node: 'v24', pnpm: '11', electron: '44' },
      concurrency: { budget: 4 },
      remote: {
        id: manifest.id,
        transportDigest: manifest.transportDigest,
        profileDigest: manifest.profileDigest,
      },
    },
    { sourceDigest: 'business' },
  );
  const record = {
    format: 'verd-desktop-package',
    version: 1,
    status: 'passed',
    release,
    validations: { application: 'passed', installer: 'passed', e2e: 'passed' },
    diagnostics: [{ index: 'diagnostics/package/index.json', complete: true }],
    files: await artifactFiles(directory),
  };
  await verifyPackageRecord(record, directory, manifest);
  const testManifest = {
    ...manifest,
    command: ['pnpm', 'package:desktop', '--channel=test', '--full'],
  };
  const testRecord = { ...record, channel: 'test' };
  await assert.rejects(
    verifyPackageRecord(testRecord, directory, testManifest),
    /requires a full macOS release gate/,
  );
  const full = fullReleaseProof(record.release);
  await assert.rejects(
    verifyPackageRecord({ ...record, release: full }, directory, testManifest),
    /evidence/,
  );
  await verifyPackageRecord(
    { ...testRecord, release: full },
    directory,
    testManifest,
  );
  await assert.rejects(
    verifyPackageRecord({ ...testRecord, release: full }, directory, manifest),
    /evidence/,
  );
  await fs.rm(checksumFile);
  await assert.rejects(
    verifyPackageRecord(
      { ...record, files: await artifactFiles(directory) },
      directory,
      manifest,
    ),
    /checksum/i,
  );
  await fs.writeFile(checksumFile, '0'.repeat(64) + '  VerdBoard.dmg\n');
  await assert.rejects(
    verifyPackageRecord(
      { ...record, files: await artifactFiles(directory) },
      directory,
      manifest,
    ),
    /checksum/i,
  );
  await fs.writeFile(checksumFile, sha256 + '  VerdBoard.dmg\n');
  await assert.rejects(
    verifyPackageRecord({ ...record, diagnostics: [] }, directory, manifest),
    /evidence/,
  );
  await assert.rejects(
    verifyPackageRecord({ ...record, status: 'failed' }, directory, manifest),
    /evidence/,
  );
  await assert.rejects(
    verifyPackageRecord(
      { ...record, validations: { application: 'passed' } },
      directory,
      manifest,
    ),
    /evidence/,
  );
  await fs.writeFile(
    path.join(directory, 'VerdBoard.dmg'),
    'different installer',
  );
  await assert.rejects(
    verifyPackageRecord(record, directory, manifest),
    /bytes/,
  );
});

test('repository adapter preserves full gate and development selection requirements', () => {
  assert.deepEqual(parseCli([]), ['submit', '--json', 'ci', '--']);
  const args = [
    '--unit',
    'scripts/remote-test.test.mjs',
    '--desktop-e2e',
    'tests/desktop-e2e/src/dev-runtime.spec.ts',
  ];
  assert.deepEqual(parseCli(['dev', ...args]), [
    'submit',
    '--json',
    'dev',
    '--',
    ...args,
  ]);
  assert.throws(() => parseCli(['ci', ...args]));
  assert.deepEqual(
    parseCli(['dev', '--unit', 'scripts/remote-test.test.mjs']),
    ['submit', '--json', 'dev', '--', '--unit', 'scripts/remote-test.test.mjs'],
  );
  assert.deepEqual(parseCli(['fetch', 'fixture-123', '--raw']), [
    'fetch',
    'fixture-123',
    '--raw',
  ]);
  assert.deepEqual(parseCli(['artifacts', 'fixture-123']), [
    'artifacts',
    'fixture-123',
  ]);
  assert.throws(() => parseCli(['cancel', '../escape']));
});
test('repository entry forwards to user-level tool and preserves its exit code', async () => {
  let call;
  const root = path.resolve(new URL('../', import.meta.url).pathname);
  const code = await main(['doctor'], {
    root,
    execute: async (...args) => {
      call = args;
      return 9;
    },
  });
  assert.equal(code, 9);
  assert.equal(call[0], 'remote-test');
  assert.deepEqual(call[1], ['doctor']);
});
test('project proof binds quality record to source and task', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-remote-proof-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const { execFileSync } = await import('node:child_process');
  execFileSync('git', ['init', '-q', root]);
  await fs.mkdir(path.join(root, 'scripts'));
  await fs.mkdir(path.join(root, '.quality'));
  await fs.writeFile(
    path.join(root, 'scripts/release-review.mjs'),
    'export const sourceInventory = async () => ["current"]; export const hash = values => values.join(":");',
  );
  const proof = await captureProof(root);
  const file = path.join(root, '.quality/manifest.json');
  await fs.writeFile(file, JSON.stringify({ task: 'dev', proof }));
  const quality = path.join(root, '.quality/dev.json');
  await fs.writeFile(
    quality,
    JSON.stringify({
      mode: 'dev',
      status: 'passed',
      sourceDigest: 'current',
      identity: proof,
    }),
  );
  await verifyProof(file, root);
  await fs.writeFile(
    quality,
    JSON.stringify({ mode: 'ci', sourceDigest: 'current' }),
  );
  await assert.rejects(verifyProof(file, root), /captured source/);
  await fs.writeFile(
    quality,
    JSON.stringify({ mode: 'dev', sourceDigest: 'old' }),
  );
  await assert.rejects(verifyProof(file, root), /captured source/);
});

test('failed gate records can never serve as source proof', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-failed-proof-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const { execFileSync } = await import('node:child_process');
  execFileSync('git', ['init', '-q', root]);
  await fs.mkdir(path.join(root, 'scripts'));
  await fs.mkdir(path.join(root, '.quality'));
  await fs.writeFile(
    path.join(root, 'scripts/release-review.mjs'),
    'export const sourceInventory = async () => ["current"]; export const hash = () => "current";',
  );
  const file = path.join(root, '.quality/manifest.json');
  await fs.writeFile(
    file,
    JSON.stringify({ task: 'dev', proof: await captureProof(root) }),
  );
  await fs.writeFile(
    path.join(root, '.quality/dev.json'),
    JSON.stringify({ mode: 'dev', status: 'failed', sourceDigest: 'current' }),
  );
  await assert.rejects(verifyProof(file, root), /captured source/);
});
test('VM controls keep the original task ID and checkout', async () => {
  for (const action of ['wait', 'resume', 'summary', 'fetch', 'cancel']) {
    const id = 'vm-303f118f-5dff-4c83-b166-30332c31e0d6';
    const code = await main([action, id], {
      root: '/fixture',
      execute(binary, argv, options) {
        assert.equal(binary, 'remote-test');
        assert.deepEqual(argv, [action, id]);
        assert.equal(options.cwd, '/fixture');
        return 17;
      },
    });
    assert.equal(code, 17);
  }
});
