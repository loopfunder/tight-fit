// The local entry point and CI use the same base item, fixture and copy checks.
import { join } from 'node:path';
import { checkFile, layoutVerdict } from './layout.mjs';

export function runTemplateCheck({ file, itemId, root, published = false }) {
  return layoutVerdict(itemId, checkFile(file, {
    itemId, published,
    specsDir: join(root, 'desk', 'items'),
    existingDir: join(root, 'layouts'),
  }));
}
