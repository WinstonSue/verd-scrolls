import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

export const schemaRuntimePackages = new Set([
  '@w-sue/schema-settings-core',
  '@w-sue/schema-settings-react',
  '@w-sue/schema-core',
  '@w-sue/schema-core-engine',
  '@w-sue/schema-core-path',
  '@w-sue/schema-core-reactive',
  '@w-sue/schema-core-schema',
  '@w-sue/schema-core-shared',
  '@w-sue/schema-core-validator',
  '@w-sue/schema-view-react',
  '@w-sue/schema-view-grid',
]);

/** Candidate packages are confined to disposable installs; committed manifests use registry versions. */
export function readSchemaArtifacts() {
  const index = process.argv.indexOf('--schema-artifacts');
  const file =
    index >= 0 ? process.argv[index + 1] : process.env.VERD_SCHEMA_ARTIFACTS;
  if (!file) return {};
  if (!path.isAbsolute(file))
    throw new Error('Schema artifact manifest must be an absolute path');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const names = manifest.packages.map((pkg) => pkg.name);
  if (new Set(names).size !== names.length)
    throw new Error('Duplicate Schema artifact package');
  for (const name of schemaRuntimePackages)
    if (!names.includes(name))
      throw new Error(`Missing Schema runtime package ${name}`);
  return Object.fromEntries(
    manifest.packages.map((pkg) => {
      if (!schemaRuntimePackages.has(pkg.name))
        throw new Error(`Unexpected Schema runtime package ${pkg.name}`);
      const archive = path.resolve(path.dirname(file), pkg.archive);
      const digest = crypto
        .createHash('sha256')
        .update(fs.readFileSync(archive))
        .digest('hex');
      if (digest !== pkg.sha256)
        throw new Error(`Schema archive checksum mismatch: ${pkg.name}`);
      return [pkg.name, `file:${archive}`];
    }),
  );
}
