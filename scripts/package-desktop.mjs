import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  mkdtemp,
  readdir,
  readFile,
  writeFile,
  mkdir,
  cp,
  rm,
  access,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runGate, gateDiagnostics } from './quality-gate.mjs';
import { assertReleaseContext, artifactFiles } from './release-proof.mjs';
import { writeRecord } from './gate-runner.mjs';
import { replaceReleaseDirectory } from './package-output.mjs';
import { hash } from './release-review.mjs';
import {
  installerDirectory,
  installerHistoryDirectory,
  packageChannel,
  parsePackageFlags,
} from './package-channel.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktop = path.join(root, 'apps/desktop');

export function desktopPackageConfiguration(source, channel) {
  if (channel === 'release') return source;
  const productName = 'VerdBoard Test';
  const icon = 'build/icon-test.icns';
  return {
    ...source,
    productName,
    build: {
      ...source.build,
      appId: 'com.verdboard.desktop.test',
      productName,
      artifactName: 'VerdBoard-Test-${version}-${arch}.${ext}',
      extraMetadata: {
        ...source.build.extraMetadata,
        productName,
        verdboardPackageChannel: channel,
      },
      files: [...source.build.files, 'build/icon-test.png'],
      mac: { ...source.build.mac, icon },
      dmg: { ...source.build.dmg, icon },
      fileAssociations: source.build.fileAssociations.map((association) => ({
        ...association,
        rank: 'Alternate',
      })),
    },
  };
}

function run(program, args, options = {}) {
  const result = spawnSync(program, args, {
    cwd: root,
    stdio: 'inherit',
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${program} exited with ${result.status}`);
}

async function unregisterMacApps(directory) {
  if (process.platform !== 'darwin') return;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(directory, entry.name);
    if (entry.name.endsWith('.app'))
      spawnSync(
        '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister',
        ['-u', file],
        { stdio: 'ignore' },
      );
    else await unregisterMacApps(file);
  }
}

async function cleanupPackageStaging(staging, productName) {
  await unregisterMacApps(staging);
  await rm(staging, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 200,
  });
  // Restore the canonical installation after unregistering temporary copies.
  if (process.platform === 'darwin') {
    const installed = path.join('/Applications', `${productName}.app`);
    if (
      await access(installed).then(
        () => true,
        () => false,
      )
    )
      execFileSync(
        '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister',
        ['-f', installed],
        { stdio: 'pipe' },
      );
  }
}

async function nativeFiles(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['.verdboard', '.verdscrolls'].includes(entry.name)) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory())
      files.push(
        ...(await nativeFiles(path.join(directory, entry.name), relative)),
      );
    else if (/\.verd(?:(?:-doc)?\.json)?$/.test(entry.name))
      files.push(relative);
  }
  return files.sort();
}

async function validateMacApp(app, config) {
  const contents = path.join(app, 'Contents');
  const plist = JSON.parse(
    execFileSync(
      'plutil',
      ['-convert', 'json', '-o', '-', path.join(contents, 'Info.plist')],
      { encoding: 'utf8' },
    ),
  );
  if (
    plist.CFBundleIdentifier !== config.build.appId ||
    plist.CFBundleDisplayName !== config.productName ||
    plist.CFBundleShortVersionString !== config.version
  )
    throw new Error(
      'Packaged application identity/version does not match source',
    );
  const resources = path.join(contents, 'Resources');
  const icon = plist.CFBundleIconFile;
  if (
    !icon ||
    icon === 'electron.icns' ||
    !path.basename(icon).endsWith('.icns')
  )
    throw new Error('Packaged application is missing its brand icon');
  if (
    !(await readFile(path.join(resources, icon))).equals(
      await readFile(path.join(desktop, config.build.mac.icon)),
    )
  )
    throw new Error('Packaged application icon differs from source');
  const require = createRequire(import.meta.url);
  const builderRequire = createRequire(require.resolve('electron-builder'));
  const asar = createRequire(builderRequire.resolve('app-builder-lib'))(
    '@electron/asar',
  );
  const archive = path.join(resources, 'app.asar');
  const metadata = JSON.parse(asar.extractFile(archive, 'package.json'));
  if (
    metadata.productName !== config.productName ||
    metadata.verdboardPackageChannel !==
      config.build.extraMetadata?.verdboardPackageChannel
  )
    throw new Error('Packaged runtime identity does not match the build');
  if (metadata.verdboardPackageChannel === 'test') {
    const windowIcon = 'build/icon-test.png';
    if (
      !asar
        .extractFile(archive, windowIcon)
        .equals(await readFile(path.join(desktop, windowIcon)))
    )
      throw new Error('Packaged Test window icon differs from source');
  }
  const source = path.join(root, 'workspace');
  const bundled = path.join(resources, 'workspace');
  const expected = await nativeFiles(source);
  if (JSON.stringify(expected) !== JSON.stringify(await nativeFiles(bundled)))
    throw new Error('Packaged native workspace file list differs from source');
  for (const file of expected) {
    if (
      !(await readFile(path.join(source, file))).equals(
        await readFile(path.join(bundled, file)),
      )
    )
      throw new Error(`Packaged workspace differs: ${file}`);
  }
  console.log(
    `Validated ${expected.length} native workspace files, identity and brand icon`,
  );
}

async function validateMacDmg(file, config, staging, e2eApplication) {
  const mount = path.join(staging, 'verify-volume');
  await mkdir(mount);
  execFileSync(
    'hdiutil',
    ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, file],
    { stdio: 'pipe' },
  );
  try {
    const app = path.join(mount, `${config.productName}.app`);
    await validateMacApp(app, config);
    if (
      !(await readFile(path.join(mount, '.VolumeIcon.icns'))).equals(
        await readFile(path.join(desktop, config.build.dmg.icon)),
      )
    )
      throw new Error('Installer volume is missing its brand icon');
    if (e2eApplication) {
      await mkdir(path.dirname(e2eApplication));
      execFileSync('ditto', [app, e2eApplication], { stdio: 'pipe' });
    }
  } finally {
    await unregisterMacApps(mount);
    execFileSync('hdiutil', ['detach', mount], { stdio: 'pipe' });
  }
}

export async function packageDesktop(input = []) {
  const flags = parsePackageFlags(input);
  const channel = packageChannel(flags);
  const gate =
    process.env.GITHUB_ACTIONS === 'true'
      ? runGate
      : (await import('./vm-gate.mjs')).packageGate;
  if (channel === 'test' && process.platform !== 'darwin')
    throw new Error('The Test package requires a macOS runner');
  return gate('release', flags.includes('--full') ? ['--full'] : [], {
    consume: async ({ context, contextFile }) => {
      const previousContext = process.env.VERD_RELEASE_CONTEXT;
      const previousRun = process.env.VERD_RELEASE_RUN_ID;
      process.env.VERD_RELEASE_CONTEXT = contextFile;
      process.env.VERD_RELEASE_RUN_ID = context.proof.runId;
      const evidence = {
        format: 'verd-desktop-package',
        version: 1,
        channel,
        status: 'failed',
        release: context.proof,
      };
      try {
        await assertReleaseContext(context);
        await buildPackage(flags, channel, context, evidence);
        evidence.status = 'passed';
      } catch (error) {
        evidence.error = error.message;
        throw error;
      } finally {
        await writeRecord(path.join(root, '.quality/package.json'), evidence);
        if (previousContext === undefined)
          delete process.env.VERD_RELEASE_CONTEXT;
        else process.env.VERD_RELEASE_CONTEXT = previousContext;
        if (previousRun === undefined) delete process.env.VERD_RELEASE_RUN_ID;
        else process.env.VERD_RELEASE_RUN_ID = previousRun;
      }
      return 0;
    },
  });
}

async function buildPackage(flags, channel, context, evidence) {
  const source = JSON.parse(
    await readFile(path.join(desktop, 'package.json'), 'utf8'),
  );
  const config = desktopPackageConfiguration(source, channel);
  const output = path.join(root, installerDirectory(channel));
  const staging = await mkdtemp(path.join(tmpdir(), 'verd-desktop-package-'));
  try {
    const targets =
      process.platform === 'darwin'
        ? ['dmg', ...(flags.includes('--with-zip') ? ['zip'] : [])]
        : undefined;
    const stagingConfig = {
      beforePack: path.resolve(desktop, config.build.beforePack),
      directories: { ...config.build.directories, output: staging },
    };
    let builderConfig = stagingConfig;
    if (channel === 'test') {
      // An on-disk config replaces the manifest's association list. Builder
      // merges arrays supplied as programmatic overrides into that list.
      builderConfig = path.join(staging, 'test.builder.json');
      await writeFile(
        builderConfig,
        JSON.stringify({ ...config.build, ...stagingConfig }),
      );
    }
    // Keep electron-builder's process-wide environment and exit hooks out of
    // the gate process that must revalidate the snapshot and report failures.
    const receipt = path.join(staging, 'builder-artifacts.json');
    run(process.execPath, [
      fileURLToPath(import.meta.url),
      '--builder-worker',
      JSON.stringify({ targets, builderConfig, receipt }),
    ]);
    const artifacts = JSON.parse(await readFile(receipt, 'utf8'));
    if (process.platform === 'darwin') {
      const app = path.join(
        staging,
        process.arch === 'arm64' ? 'mac-arm64' : 'mac',
        `${config.productName}.app`,
      );
      await validateMacApp(app, config);
      const dmgs = artifacts.filter((file) => file.endsWith('.dmg'));
      if (channel === 'test' && dmgs.length !== 1)
        throw new Error('The Test package requires exactly one DMG');
      const e2eApplication =
        channel === 'test'
          ? path.join(staging, 'verify-installed', `${config.productName}.app`)
          : null;
      for (const file of dmgs)
        await validateMacDmg(file, config, staging, e2eApplication);
      if (process.env.GITHUB_ACTIONS !== 'true') {
        if (dmgs.length !== 1) throw Error('Expected one DMG for isolated E2E');
        const { checkInstaller } = await import('./vm-gate.mjs');
        evidence.diagnostics = await checkInstaller(
          dmgs[0],
          config.productName + '.app',
          channel,
        );
      } else {
        const previousDiagnostics = new Set(
          (await gateDiagnostics()).map((report) => report.index),
        );
        run(
          'pnpm',
          [
            'exec',
            'playwright',
            'test',
            '--config',
            'tests/desktop-e2e/playwright.packaged.config.ts',
            '--output',
            'test-results/desktop-packaged',
            'packaged.spec.ts',
          ],
          {
            env: {
              ...process.env,
              VERDBOARD_PACKAGED_APP: e2eApplication ?? app,
              VERDBOARD_PACKAGED_CHANNEL: channel,
            },
          },
        );
        if (process.env.VM_MANAGE_JOB_DIR) {
          evidence.diagnostics = (await gateDiagnostics()).filter(
            (report) => !previousDiagnostics.has(report.index),
          );
          if (
            evidence.diagnostics.length !== 1 ||
            evidence.diagnostics.some((report) => !report.complete)
          )
            throw new Error(
              'Packaged E2E diagnostics are missing or incomplete',
            );
        }
      }
    }
    evidence.validations = {
      application: process.platform === 'darwin' ? 'passed' : 'not-applicable',
      installer: process.platform === 'darwin' ? 'passed' : 'not-applicable',
      e2e: process.platform === 'darwin' ? 'passed' : 'not-applicable',
    };
    await assertReleaseContext(context);
    const installers = artifacts.filter((file) =>
      /\.(dmg|zip|exe|AppImage|deb)$/.test(file),
    );
    if (!installers.length) throw new Error('No installers were generated');
    const prepared = path.join(staging, 'verified-installers');
    await mkdir(prepared);
    const checksums = [];
    for (const file of installers) {
      await cp(file, path.join(prepared, path.basename(file)));
      const digest = createHash('sha256')
        .update(await readFile(file))
        .digest('hex');
      checksums.push(`${digest}  ${path.basename(file)}`);
    }
    await writeFile(
      path.join(prepared, 'SHA256SUMS'),
      `${checksums.join('\n')}\n`,
    );
    evidence.files = await artifactFiles(prepared);
    await replaceReleaseDirectory(
      prepared,
      output,
      path.join(root, installerHistoryDirectory(channel), String(Date.now())),
      async (directory) => {
        if (hash(await artifactFiles(directory)) !== hash(evidence.files))
          throw new Error('Installer bytes changed while staging');
      },
    );
    console.log(`Installers: ${output}`);
  } catch (cause) {
    await cleanupPackageStaging(staging, config.productName).catch(
      (cleanupError) => {
        console.error(
          'Unable to clean temporary desktop package',
          cleanupError,
        );
      },
    );
    throw cause;
  }
  await cleanupPackageStaging(staging, config.productName);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    if (process.argv[2] === '--builder-worker') {
      const context = JSON.parse(
        await readFile(process.env.VERD_RELEASE_CONTEXT, 'utf8'),
      );
      await assertReleaseContext(context);
      const { targets, builderConfig, receipt } = JSON.parse(process.argv[3]);
      const { build, Platform } = createRequire(import.meta.url)(
        'electron-builder',
      );
      const platform =
        process.platform === 'darwin'
          ? Platform.MAC
          : process.platform === 'win32'
            ? Platform.WINDOWS
            : Platform.LINUX;
      const artifacts = await build({
        projectDir: desktop,
        targets: platform.createTarget(targets),
        publish: 'never',
        config: builderConfig,
      });
      await writeFile(receipt, JSON.stringify(artifacts), { flag: 'wx' });
    } else {
      process.exitCode = await packageDesktop(process.argv.slice(2));
    }
  } catch (error) {
    console.error(error.stack);
    process.exitCode = error.exitCode ?? 1;
  }
}
