#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseGateOptions } from './test-plan.mjs';
import { changedFiles } from './test-catalog.mjs';
import { readInstallerChecksums } from './remote-results.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseSelection } from './quality-gate.mjs';
import {
  releaseInputs,
  assertFullRelease,
  verifyReleaseUnits,
  artifactFiles,
} from './release-proof.mjs';
import { hash } from './release-review.mjs';
import {
  installerDirectory,
  manifestPackageChannel,
  parsePackageFlags,
} from './package-channel.mjs';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export function parseCli(input) {
  const args = input[0] === '--' ? input.slice(1) : [...input];
  const action = args.shift() ?? 'ci';
  if (
    ['ci', 'dev', 'release', 'package', 'scripts', 'benchmark'].includes(action)
  ) {
    if (['ci', 'dev', 'release'].includes(action)) {
      const options = parseGateOptions(args);
      if (action !== 'dev' && options.selectors.length)
        throw new Error('CI/release do not accept individual test filters');
      if (action === 'dev') parseSelection(options.selectors);
    }
    if (action === 'package') parsePackageFlags(args);
    if (
      action === 'scripts' &&
      (!args.length ||
        args.some((arg) => !/^scripts\/[\w.-]+\.test\.mjs$/.test(arg)))
    )
      throw new Error('Select repository script test files');
    if (action === 'benchmark' && args.length)
      throw new Error('Benchmark uses its fixed comparison suite');
    return ['submit', '--json', action, '--', ...args];
  }
  if (action === 'doctor' && !args.length) return [action];
  if (
    [
      'wait',
      'resume',
      'summary',
      'status',
      'logs',
      'fetch',
      'cancel',
      'artifacts',
    ].includes(action)
  ) {
    const id = args.shift();
    if (
      id &&
      /^[a-zA-Z0-9][a-zA-Z0-9-]{5,90}$/.test(id) &&
      (!args.length ||
        (action === 'fetch' && args.length === 1 && args[0] === '--raw') ||
        (action === 'summary' && args.length === 1 && args[0] === '--json') ||
        (['wait', 'resume'].includes(action) &&
          args.length === 2 &&
          args[0] === '--timeout' &&
          /^\d+(?:\.\d+)?$/.test(args[1]) &&
          Number.isFinite(Number(args[1]))))
    )
      return [action, id, ...args];
  }
  throw new Error(
    'Use pnpm test:remote [ci|dev <selectors>|release|package [--with-zip] [--full] [--channel=test]|scripts <test-files>|benchmark|doctor|wait/resume <ID> [--timeout <seconds>]|status/logs/artifacts/fetch/cancel <ID> [--raw]]',
  );
}
export async function captureProof(root = ROOT) {
  const { hash, sourceInventory } = await import(
    pathToFileURL(path.join(root, 'scripts/release-review.mjs')).href
  );
  return {
    sourceDigest: hash(await sourceInventory(root)),
    ...(await releaseInputs(root)),
  };
}
export async function verifyProof(
  manifestFile = process.env.REMOTE_TEST_MANIFEST,
  root = ROOT,
) {
  const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
  const mode = manifest.task === 'package' ? 'release' : manifest.task;
  const quality = JSON.parse(
    await fs.readFile(path.join(root, '.quality', mode + '.json'), 'utf8'),
  );
  if (
    quality.status !== 'passed' ||
    quality.mode !== mode ||
    quality.sourceDigest !== manifest.proof?.sourceDigest ||
    (await captureProof(root)).sourceDigest !== manifest.proof?.sourceDigest ||
    quality.identity?.releaseInputDigest !==
      manifest.proof?.releaseInputDigest ||
    (await releaseInputs(root)).releaseInputDigest !==
      manifest.proof?.releaseInputDigest
  )
    throw new Error('Gate did not validate the captured source');
  if (['release', 'package'].includes(manifest.task))
    await verifyReleaseUnits(quality, root);
  if (manifest.task === 'package') {
    const record = JSON.parse(
      await fs.readFile(path.join(root, '.quality/package.json'), 'utf8'),
    );
    await verifyPackageRecord(
      record,
      path.join(root, installerDirectory(manifestPackageChannel(manifest))),
      manifest,
    );
    if (hash(record.release) !== hash(quality))
      throw new Error(
        'Package and release proofs belong to different gate results',
      );
  }
}

export async function verifyPackageRecord(record, directory, manifest) {
  assertFullRelease(record.release);
  const channel = manifestPackageChannel(manifest);
  const expected =
    record.release.identity.platform === 'darwin' ? 'passed' : 'not-applicable';
  if (
    channel === 'test' &&
    (expected !== 'passed' ||
      record.release.verification.full !== true ||
      record.release.verification.units.some((unit) => unit.action !== 'run'))
  )
    throw new Error('Test package evidence requires a full macOS release gate');
  if (
    record.format !== 'verd-desktop-package' ||
    record.version !== 1 ||
    record.status !== 'passed' ||
    (record.channel ?? 'release') !== channel ||
    ['application', 'installer', 'e2e'].some(
      (key) => record.validations?.[key] !== expected,
    ) ||
    (expected === 'passed' &&
      (record.diagnostics?.length !== 1 ||
        record.diagnostics.some((report) => !report.complete))) ||
    record.release.identity.remote?.id !== manifest.id ||
    record.release.identity.remote?.transportDigest !==
      manifest.transportDigest ||
    record.release.identity.remote?.profileDigest !== manifest.profileDigest ||
    record.release.identity.releaseInputDigest !==
      manifest.proof?.releaseInputDigest ||
    record.release.sourceDigest !== manifest.proof?.sourceDigest ||
    !record.files ||
    hash(await artifactFiles(directory)) !== hash(record.files)
  )
    throw new Error(
      'Package evidence or installer bytes do not match the validated task',
    );
  const checksums = await readInstallerChecksums(directory);
  const installers = Object.keys(record.files).filter((file) =>
    /\.(?:dmg|zip|exe|AppImage|deb)$/.test(file),
  );
  if (
    !record.files.SHA256SUMS ||
    !checksums ||
    !installers.length ||
    hash(Object.keys(checksums).sort()) !== hash([...installers].sort())
  )
    throw new Error('Installer checksum manifest is missing or incomplete');
  for (const file of installers) {
    const checksum = createHash('sha256');
    for await (const chunk of createReadStream(path.join(directory, file)))
      checksum.update(chunk);
    if (checksum.digest('hex') !== checksums[file])
      throw new Error('Installer SHA-256 checksum mismatch: ' + file);
  }
}

export async function main(args, { execute, root = ROOT } = {}) {
  if (args[0] === '--') args = args.slice(1);
  if (args[0] === '--capture-proof') {
    console.log(JSON.stringify(await captureProof(root)));
    return 0;
  }
  if (args[0] === '--verify-proof') {
    await verifyProof(undefined, root);
    return 0;
  }
  args = args.filter((arg) => arg !== '--verbose');
  const forwarded = parseCli(args);
  const baseIndex = forwarded.indexOf('--base');
  if (baseIndex >= 0) {
    const changes = await changedFiles(forwarded[baseIndex + 1], root);
    changes.sourceDigest = (await releaseInputs(root)).releaseInputDigest;
    forwarded.splice(
      baseIndex,
      2,
      '--changes',
      Buffer.from(JSON.stringify(changes)).toString('base64url'),
    );
  }
  if (args[0] === 'scripts')
    for (const file of args.slice(1)) {
      if (!(await fs.stat(path.join(root, file)).catch(() => null))?.isFile())
        throw new Error('Missing script test: ' + file);
    }
  const action = args[0] ?? 'ci';
  if (action === 'package') {
    const { packageDesktop } = await import('./package-desktop.mjs');
    return packageDesktop(args.slice(1));
  }
  if (forwarded[0] === 'submit') {
    const { runVmGate } = await import('./vm-gate.mjs');
    console.log(
      'Results: ' +
        (await runVmGate(action, forwarded.slice(forwarded.indexOf('--') + 1))),
    );
    return 0;
  }
  if (execute) return execute('remote-test', forwarded, { cwd: root });
  return new Promise((resolve, reject) => {
    const child = spawn('remote-test', forwarded, {
      cwd: root,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.stack);
    process.exitCode = 1;
  }
}
