const fs = require('node:fs/promises');
const path = require('node:path');
const nodeCrypto = require('node:crypto');

module.exports = class RemoteReporter {
  constructor() {
    this.job = process.env.REMOTE_TEST_JOB_DIR;
    if (!this.job) throw new Error('REMOTE_TEST_JOB_DIR is required');
    this.id = nodeCrypto.randomUUID();
    this.root = path.join(this.job, 'diagnostics', this.id);
    this.index = {
      version: 1,
      complete: false,
      tests: [],
      errors: [],
      issues: [],
    };
  }
  async save() {
    await fs.mkdir(this.root, { recursive: true });
    const tmp = path.join(this.root, 'index.json.tmp');
    await fs.writeFile(tmp, JSON.stringify(this.index, null, 2));
    await fs.rename(tmp, path.join(this.root, 'index.json'));
  }
  async onBegin(_config, suite) {
    this.suite = suite;
    await this.save();
  }
  async onTestEnd(test, result) {
    const entry = {
      id: test.id,
      title: test.titlePath().join(' > '),
      status: result.status,
      expectedStatus: test.expectedStatus,
      retry: result.retry,
      attachments: [],
    };
    for (const [i, attachment] of result.attachments.entries()) {
      try {
        const base = nodeCrypto
          .createHash('sha256')
          .update(test.id + ':' + result.retry + ':' + i)
          .digest('hex');
        const filename =
          base +
          '-' +
          path
            .basename(attachment.path || attachment.name || 'attachment')
            .replace(/[^\w.-]/g, '_');
        const target = path.join(this.root, filename);
        if (attachment.path) {
          const original = await fs.realpath(attachment.path);
          const owned = await fs.realpath(this.job);
          if (!original.startsWith(owned + path.sep))
            throw new Error(
              'Attachment outside task directory: ' + attachment.name,
            );
          await fs.copyFile(
            original,
            target,
            require('node:fs').constants.COPYFILE_FICLONE,
          );
        } else if (attachment.body) await fs.writeFile(target, attachment.body);
        else continue;
        entry.attachments.push({
          name: attachment.name,
          contentType: attachment.contentType,
          path: path.relative(this.job, target),
          original: attachment.path
            ? path.relative(
                await fs.realpath(this.job),
                await fs.realpath(attachment.path),
              )
            : null,
        });
      } catch (error) {
        this.index.issues.push(error.message);
      }
    }
    this.index.tests.push(entry);
    await this.save();
  }
  async onError(error) {
    this.index.errors.push(error.message || String(error));
    await this.save();
  }
  async onEnd(result) {
    const outcomes = new Map(
      (this.suite?.allTests() || []).map((test) => [test.id, test.outcome()]),
    );
    for (const entry of this.index.tests)
      entry.failure =
        entry.status === 'interrupted' ||
        outcomes.get(entry.id) === 'unexpected';
    this.index.status = result.status;
    this.index.complete = this.index.issues.length === 0;
    await this.save();
  }
};
