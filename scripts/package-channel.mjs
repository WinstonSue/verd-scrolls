const usage = 'Use package [--with-zip] [--full] [--channel=test]';

export function parsePackageFlags(flags) {
  const options = [...new Set(flags)];
  if (
    options.some(
      (flag) => !['--with-zip', '--full', '--channel=test'].includes(flag),
    )
  )
    throw new Error(usage);
  if (options.includes('--channel=test') && !options.includes('--full'))
    throw new Error('The Test package requires --full');
  return options;
}

export function packageChannel(flags) {
  return flags.includes('--channel=test') ? 'test' : 'release';
}

export function manifestPackageChannel(manifest) {
  if (!manifest.command) return 'release';
  const entry = manifest.command.indexOf('package:desktop');
  if (entry === -1) throw new Error('Invalid desktop package task command');
  return packageChannel(parsePackageFlags(manifest.command.slice(entry + 1)));
}

export function installerDirectory(channel) {
  return channel === 'test'
    ? 'apps/desktop/release-test'
    : 'apps/desktop/release';
}

export function installerHistoryDirectory(channel) {
  return channel === 'test'
    ? 'apps/desktop/release-history/test'
    : 'apps/desktop/release-history';
}
