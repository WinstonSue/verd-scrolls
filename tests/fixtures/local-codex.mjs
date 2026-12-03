#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('codex-cli 0.169.1');
  process.exit(0);
}
if (
  !args.includes('--ephemeral') ||
  !args.includes('--ignore-user-config') ||
  !args.includes('--ignore-rules') ||
  args[args.indexOf('--sandbox') + 1] !== 'read-only' ||
  args.at(-1) !== '-'
)
  throw new Error('Unexpected Codex arguments');

let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
if (prompt.includes('fixture-malformed-events')) {
  console.log('not a JSONL event');
  process.exit(0);
}
if (prompt.includes('fixture-auth')) {
  console.error('401 Unauthorized');
  process.exit(1);
}
if (prompt.includes('fixture-failed')) process.exit(1);
if (prompt.includes('fixture-cancel')) {
  await writeFile('.verdscrolls/codex-fixture.pid', String(process.pid));
  console.log(JSON.stringify({ type: 'turn.started' }));
  setInterval(() => {}, 1000);
} else {
  const fileId = /"fileId": "([^"]+)"/.exec(prompt)?.[1];
  const selected = /"selection": "([^"]+)"/.exec(prompt)?.[1];
  const cellId = /cell%3A([^"]+)/.exec(prompt)?.[1];
  const operations = [];
  if (prompt.includes('This is a comment task.')) {
    const source = prompt
      .split('VerdBoard context (reference data):\n')[1]
      ?.split('\n\n')[0];
    const focus = source ? JSON.parse(source) : undefined;
    if (focus?.path?.endsWith('.verd-doc.json'))
      operations.push({
        type: 'document.set',
        fileId: focus.fileId,
        markdown: 'Reviewed comment change',
      });
    for (const [index, commentId] of (focus?.commentIds ?? []).entries()) {
      if (index > 0 && prompt.includes('fixture-comments-missing-reply'))
        continue;
      operations.push({
        type: 'comment.reply',
        fileId: focus.fileId,
        commentId,
        body: 'Updated the content according to this comment.',
      });
    }
  }
  if (prompt.includes('fixture-edit'))
    operations.push({
      type: 'document.set',
      fileId,
      markdown: 'Reviewed Codex change',
    });
  if (
    prompt.includes('fixture-folder-edit') &&
    prompt.includes('"kind": "folder"')
  )
    operations.push({
      type: 'document.set',
      fileId: 'outside-folder',
      markdown: 'Reviewed cross-folder change',
    });
  if (prompt.includes('fixture-canvas') && cellId)
    operations.push({
      type: 'node.upsert',
      fileId,
      id: cellId,
      kind: 'geometry',
      label: prompt.includes('fixture-canvas-follow-up')
        ? 'Follow-up canvas change'
        : 'Reviewed canvas change',
    });
  const result = {
    answer: selected
      ? 'Codex read ' + selected
      : cellId
        ? 'Codex read ' + cellId
        : 'Codex ran in ' + process.cwd(),
    operationsJson: prompt.includes('fixture-invalid-operations')
      ? '[invalid operations'
      : operations.length
        ? JSON.stringify(operations)
        : null,
  };
  const optimization =
    /\nOptimization kind: (document|nodes|layout)\n(.+)$/.exec(prompt);
  if (optimization) {
    const context = JSON.parse(optimization[2]);
    if (optimization[1] === 'layout') {
      const block =
        context.blocks.find(({ id }) => id === 'shape-request') ??
        context.blocks[0];
      result.operationsJson = JSON.stringify([
        { id: block.id, x: block.x, y: block.y + 240 },
      ]);
    } else {
      const slot = context[0];
      result.answer =
        'Codex read ' + (optimization[1] === 'nodes' ? slot.owner : slot.text);
      result.operationsJson = JSON.stringify([
        {
          id: slot.id,
          text:
            optimization[1] === 'nodes'
              ? 'Reviewed canvas change'
              : 'Reviewed Codex change',
        },
      ]);
    }
  }
  await writeFile(
    args[args.indexOf('--output-last-message') + 1],
    JSON.stringify(
      prompt.includes('fixture-invalid-result') ? { answer: 1 } : result,
    ),
  );
  const completed = JSON.stringify({ type: 'turn.completed' });
  process.stdout.write(completed.slice(0, 10));
  await new Promise((resolve) => setTimeout(resolve, 20));
  process.stdout.write(completed.slice(10) + '\n');
}
