/**
 * Local Concurrency Queue for MP4 Renders & AI Jobs.
 * Prevents multiple Chromium/FFmpeg processes from competing for CPU/RAM at once.
 */
export class RenderQueue {
  constructor({ maxConcurrent = 1, maxPerUser = 0, exemptUsers = ['local-admin'], onQueueUpdate = null } = {}) {
    this.maxConcurrent = Math.max(1, Number(maxConcurrent) || 1);
    this.maxPerUser = Math.max(0, Number(maxPerUser) || 0);
    this.exemptUsers = new Set(Array.isArray(exemptUsers) ? exemptUsers : ['local-admin']);
    this.onQueueUpdate = onQueueUpdate;
    this.active = new Map();
    this.waiting = [];
    this._seq = 0;
  }

  status() {
    return {
      maxConcurrent: this.maxConcurrent,
      maxPerUser: this.maxPerUser,
      activeCount: this.active.size,
      queuedCount: this.waiting.length,
      active: [...this.active.values()].map((j) => ({
        projectId: j.id,
        userId: j.userId,
        priority: j.priority,
        stage: j.stage || null,
        startedAt: j.startedAt,
      })),
      queue: this.waiting.map((j, idx) => ({
        position: idx + 1,
        projectId: j.id,
        userId: j.userId,
        priority: j.priority,
        stage: j.stage || null,
        enqueuedAt: j.enqueuedAt,
      })),
    };
  }

  isQueued(projectId) {
    return this.waiting.some((j) => j.id === projectId);
  }

  cancel(projectId) {
    if (!projectId) return false;
    const removed = [];
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      if (this.waiting[i].id === projectId) {
        removed.push(this.waiting.splice(i, 1)[0]);
      }
    }
    if (removed.length === 0) return false;
    this._notifyPositions();
    for (const item of removed) {
      try {
        item.resolve({ cancelled: true, cancelledFromQueue: true });
      } catch {
        // ignore resolve error
      }
    }
    return true;
  }

  enqueue({ id, userId = 'local-admin', priority = 1, stage = null, run }) {
    return new Promise((resolve, reject) => {
      const item = {
        id,
        userId,
        priority: Number(priority) || 1,
        stage: stage || null,
        enqueuedAt: Date.now(),
        run,
        resolve,
        reject,
      };

      let inserted = false;
      for (let i = 0; i < this.waiting.length; i++) {
        if (item.priority > this.waiting[i].priority) {
          this.waiting.splice(i, 0, item);
          inserted = true;
          break;
        }
      }
      if (!inserted) this.waiting.push(item);

      this._notifyPositions();
      this._pump();
    });
  }

  _notifyPositions() {
    if (typeof this.onQueueUpdate !== 'function') return;
    const total = this.waiting.length;
    this.waiting.forEach((job, idx) => {
      try {
        this.onQueueUpdate(job, idx + 1, total);
      } catch {
        // ignore listener errors
      }
    });
  }

  _pump() {
    while (this.active.size < this.maxConcurrent && this.waiting.length > 0) {
      let pickIdx = 0;
      if (this.maxPerUser > 0) {
        const activeByUser = new Map();
        for (const job of this.active.values()) {
          activeByUser.set(job.userId, (activeByUser.get(job.userId) || 0) + 1);
        }
        pickIdx = this.waiting.findIndex(
          (job) => this.exemptUsers.has(job.userId) || (activeByUser.get(job.userId) || 0) < this.maxPerUser
        );
        if (pickIdx < 0) break;
      }

      const job = this.waiting.splice(pickIdx, 1)[0];
      const key = `${job.id}#${++this._seq}`;
      job.startedAt = Date.now();
      this.active.set(key, job);
      this._notifyPositions();

      Promise.resolve()
        .then(() => job.run())
        .then(
          (res) => {
            this.active.delete(key);
            job.resolve(res);
            this._pump();
          },
          (err) => {
            this.active.delete(key);
            job.reject(err);
            this._pump();
          }
        );
    }
  }
}
