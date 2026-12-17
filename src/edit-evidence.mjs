import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Evidence lives outside the transaction so rollback cannot erase the review.
export function createEditEvidence(projectDir, sceneIndex) {
  const id = randomUUID(), dir = path.join(projectDir, 'edit-evidence', id);
  fs.mkdirSync(dir, { recursive: true });
  const meta = { id, scene: sceneIndex + 1, createdAt: new Date().toISOString(), status: 'capturing' };
  const update = changes => {
    Object.assign(meta, changes);
    fs.writeFileSync(path.join(dir, 'review.json'), JSON.stringify(meta, null, 2));
  };
  update({});
  return {
    id,
    save(label, image) {
      if (!['before', 'after'].includes(label)) throw new Error('Nhãn ảnh bằng chứng không hợp lệ');
      fs.writeFileSync(path.join(dir, `${label}.jpg`), Buffer.from(image, 'base64'));
    },
    update,
  };
}
