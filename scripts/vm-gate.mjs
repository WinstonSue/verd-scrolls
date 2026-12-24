import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash } from './release-review.mjs';
import { releaseInputs, assertReleaseContext } from './release-proof.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const cli = (...args) =>
  JSON.parse(
    execFileSync('vm-manage', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
const bootstrap = `set -eu
git init -q
git add -- .
git -c user.name=vm -c user.email=vm@localhost commit -qm snapshot
export VERD_TEST_EXECUTION=remote REMOTE_TEST_REPORTER="$PWD/scripts/vm-reporter.cjs"
trap 'for p in .quality "$VM_MANAGE_JOB_DIR/diagnostics"; do if test -d "$p"; then cp -R "$p" "$VM_MANAGE_ARTIFACTS/"; fi; done' EXIT
cache="\${VM_MANAGE_CACHE:?}/caches"
export pnpm_config_cache_dir="$cache/pnpm-metadata" npm_config_cache_dir="$cache/pnpm-metadata" pnpm_config_store_dir="$cache/pnpm" npm_config_store_dir="$cache/pnpm"
export XDG_CACHE_HOME="$cache"
export PLAYWRIGHT_BROWSERS_PATH="$cache/playwright" electron_config_cache="$cache/electron"
pnpm install --store-dir "$cache/pnpm" --frozen-lockfile --prefer-offline
node scripts/vm-gate.mjs "$@"`;

export function submitGate(task, args, extra = []) {
  const opts = task === 'scripts' ? [] : ['--desktop'];
  const job = cli(
    'submit',
    '--mode=snapshot',
    '--include=.npmrc',
    ...opts,
    ...extra,
    '--',
    '/bin/sh',
    '-ec',
    bootstrap,
    'verd',
    task,
    ...args,
  );
  console.log('Remote task ' + job.id);
  return job;
}
export function checkedResults(job) {
  const status = cli('wait', job.id);
  if (
    status.state !== 'passed' ||
    status.transportDigest !== job.transportDigest
  )
    throw Error('Executor did not validate this snapshot');
  return cli('fetch', job.id).dest;
}
export async function runVmGate(task, args) {
  const before = await releaseInputs(root);
  const job = submitGate(task, args);
  const result = checkedResults(job);
  if (
    (await releaseInputs(root)).releaseInputDigest !== before.releaseInputDigest
  )
    throw Error('Workspace changed while testing');
  return result;
}
async function guest([task, ...args]) {
  const out = process.env.VM_MANAGE_ARTIFACTS;
  if (
    !out ||
    process.env.VM_MANAGE_EXECUTION !== 'remote' ||
    !process.env.VM_MANAGE_EXECUTION_TARGET ||
    (task !== 'scripts' && process.env.VM_MANAGE_DESKTOP !== 'isolated')
  )
    throw Error('Expected an isolated remote-test job');
  const run = (cmd, ...argv) => execFileSync(cmd, argv, { stdio: 'inherit' });
  const { runGate, gateDiagnostics } = await import('./quality-gate.mjs');
  if (task === 'scripts')
    return run('node', 'scripts/validate-scripts.mjs', ...args);
  if (task === 'benchmark')
    return run('node', 'scripts/benchmark-tests.mjs', ...args);
  if (task === 'packaged') {
    const [file, digest, name, channel] = args;
    const actual = execFileSync('shasum', ['-a', '256', file], {
      encoding: 'utf8',
    }).split(' ')[0];
    if (actual !== digest) throw Error('Installer digest mismatch');
    const mount = await fs.mkdtemp(path.join(process.env.TMPDIR, 'volume-'));
    run(
      'hdiutil',
      'attach',
      '-readonly',
      '-nobrowse',
      '-mountpoint',
      mount,
      file,
    );
    try {
      run('ditto', path.join(mount, name), path.join(process.env.TMPDIR, name));
    } finally {
      run('hdiutil', 'detach', mount);
    }
    process.env.VERDBOARD_PACKAGED_APP = path.join(process.env.TMPDIR, name);
    process.env.VERDBOARD_PACKAGED_CHANNEL = channel;
    run(
      'pnpm',
      'exec',
      'playwright',
      'test',
      '--config',
      'tests/desktop-e2e/playwright.packaged.config.ts',
      '--output',
      'test-results/desktop-packaged',
      'packaged.spec.ts',
    );
    const reports = await gateDiagnostics();
    if (reports.length !== 1 || !reports[0].complete)
      throw Error('Missing packaged diagnostics');
    await fs.writeFile(
      path.join(out, 'installed.json'),
      JSON.stringify({ digest, reports }),
    );
    return;
  }
  run('pnpm', 'exec', 'playwright', 'install', 'chromium');
  run('pnpm', 'exec', 'install-electron');
  if (task !== 'package') return runGate(task, args);
  return runGate('release', args, {
    consume: async ({ context }) => {
      await assertReleaseContext(context, { runId: context.proof.runId });
      let i = 0;
      for (const artifact of Object.values(context.artifacts)) {
        await fs.cp(artifact.path, path.join(out, 'build', String(i++)), {
          recursive: true,
        });
      }
      await fs.writeFile(
        path.join(out, 'context.json'),
        JSON.stringify(context),
      );
    },
  });
}

export async function packageGate(mode, args, { consume }) {
  if (mode !== 'release') throw Error('Expected release gate');
  const out = await runVmGate('package', args);
  const context = await read(path.join(out, 'context.json'));
  if (
    context.digest !==
    hash({ proof: context.proof, artifacts: context.artifacts })
  )
    throw Error('Damaged task context');
  let i = 0;
  for (const entry of Object.values(context.artifacts))
    entry.path = path.join(out, 'build', String(i++));
  context.digest = hash({ proof: context.proof, artifacts: context.artifacts });
  const contextFile = path.join(out, 'local-context.json');
  await fs.writeFile(contextFile, JSON.stringify(context));
  await assertReleaseContext(context, { runId: context.proof.runId });
  // Only materialize the two compiled desktop directories the builder reads.
  await fs.mkdir(path.join(root, '.quality'), { recursive: true });
  const restore = [];
  try {
    for (const [key, name] of [
      ['desktop', 'dist'],
      ['electron', 'dist-electron'],
    ]) {
      const dest = path.join(root, 'apps/desktop', name);
      const backup = path.join(
        root,
        '.quality',
        name + '.before-' + context.proof.runId,
      );
      const prior = await fs.rename(dest, backup).then(
        () => true,
        (e) => {
          if (e.code !== 'ENOENT') throw e;
          return false;
        },
      );
      restore.unshift(async () => {
        await fs.rm(dest, { recursive: true, force: true });
        if (prior) await fs.rename(backup, dest);
      });
      await fs.cp(context.artifacts[key].path, dest, { recursive: true });
      context.artifacts[key].path = dest;
    }
    context.digest = hash({
      proof: context.proof,
      artifacts: context.artifacts,
    });
    await fs.writeFile(contextFile, JSON.stringify(context));
    return await consume({ context, contextFile });
  } finally {
    for (const undo of restore) await undo();
  }
}
export async function checkInstaller(file, name, channel) {
  const tmp = await fs.mkdtemp(path.join(root, '.quality/installer-'));
  try {
    const copy = path.join(tmp, 'installer.dmg');
    await fs.copyFile(file, copy);
    const digest = execFileSync('shasum', ['-a', '256', file], {
      encoding: 'utf8',
    }).split(' ')[0];
    const rel = path.relative(root, copy);
    const job = submitGate(
      'packaged',
      [rel, digest, name, channel],
      ['--include=' + rel],
    );
    const result = await read(path.join(checkedResults(job), 'installed.json'));
    if (
      result.digest !== digest ||
      execFileSync('shasum', ['-a', '256', file], { encoding: 'utf8' }).split(
        ' ',
      )[0] !== digest
    )
      throw Error('Installer changed during verification');
    return result.reports.map((report) => ({ ...report, job: job.id, digest }));
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  await guest(process.argv.slice(2));
