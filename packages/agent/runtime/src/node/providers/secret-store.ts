import * as fs from 'node:fs/promises';
import path from 'node:path';
import type { ByokAgentProviderId } from '@w-sue/verd-board-workspace';
import type { AgentSecretStore, SecretSummary } from './types';

interface StoredSecretRecord {
  version: 1;
  encrypted: boolean;
  value: string;
  hint: string;
}

type SecretFilePayload = Partial<
  Record<ByokAgentProviderId, StoredSecretRecord>
>;

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '****';
  const prefix = trimmed.slice(0, Math.min(3, trimmed.length - 4));
  const suffix = trimmed.slice(-4);
  return `${prefix}...${suffix}`;
}

export interface FileSecretStoreOptions {
  encrypt?(plaintext: string): string;
  decrypt?(ciphertext: string): string;
  /** When true, refuse saving plaintext if encrypt() is unavailable. */
  requireEncryption?: boolean;
}

export function createFileSecretStore(
  secretFilePath: string,
  options: FileSecretStoreOptions = {},
): AgentSecretStore {
  async function readAll(): Promise<SecretFilePayload> {
    try {
      const raw = await fs.readFile(secretFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object'
        ? (parsed as SecretFilePayload)
        : {};
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return {};
      throw error;
    }
  }

  async function writeAll(payload: SecretFilePayload): Promise<void> {
    const dir = path.dirname(secretFilePath);
    await fs.mkdir(dir, { recursive: true });
    const temp = `${secretFilePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, JSON.stringify(payload, null, 2) + '\n', {
      mode: 0o600,
    });
    await fs.chmod(temp, 0o600).catch(() => {});
    await fs.rename(temp, secretFilePath);
    await fs.chmod(secretFilePath, 0o600).catch(() => {});
  }

  return {
    async get(provider) {
      const record = (await readAll())[provider];
      if (!record || typeof record.value !== 'string') return undefined;
      if (record.encrypted) {
        if (!options.decrypt)
          throw new Error('AGENT_SECRET_DECRYPTION_UNAVAILABLE');
        return options.decrypt(record.value);
      }
      return record.value;
    },
    async set(provider, value) {
      const trimmed = value.trim();
      if (!trimmed) {
        await this.delete(provider);
        return;
      }
      if (options.requireEncryption && !options.encrypt) {
        throw new Error('AGENT_SECRET_ENCRYPTION_UNAVAILABLE');
      }
      const payload = await readAll();
      const encrypted = Boolean(options.encrypt);
      payload[provider] = {
        version: 1,
        encrypted,
        value: options.encrypt ? options.encrypt(trimmed) : trimmed,
        hint: maskApiKey(trimmed),
      };
      await writeAll(payload);
    },
    async delete(provider) {
      const payload = await readAll();
      if (!(provider in payload)) return;
      delete payload[provider];
      await writeAll(payload);
    },
    async describe(provider): Promise<SecretSummary> {
      const record = (await readAll())[provider];
      if (!record || typeof record.value !== 'string') {
        return { hasApiKey: false };
      }
      return {
        hasApiKey: true,
        apiKeyHint: record.hint || '****',
      };
    },
  };
}

export function createMemorySecretStore(
  initial: Partial<Record<ByokAgentProviderId, string>> = {},
): AgentSecretStore {
  const entries = new Map<ByokAgentProviderId, string>();
  for (const [key, value] of Object.entries(initial)) {
    if (value?.trim()) entries.set(key as ByokAgentProviderId, value.trim());
  }
  return {
    async get(provider) {
      return entries.get(provider);
    },
    async set(provider, value) {
      const trimmed = value.trim();
      if (!trimmed) entries.delete(provider);
      else entries.set(provider, trimmed);
    },
    async delete(provider) {
      entries.delete(provider);
    },
    async describe(provider) {
      const value = entries.get(provider);
      return value
        ? { hasApiKey: true, apiKeyHint: maskApiKey(value) }
        : { hasApiKey: false };
    },
  };
}
