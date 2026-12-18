import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days for disposable rooms

export class RoomStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.rooms = new Map();
    this._writeQueue = Promise.resolve();
    this._load();
  }

  _load() {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        if (raw.trim()) {
          const arr = JSON.parse(raw);
          const now = Date.now();
          for (const room of arr) {
            const age = now - new Date(room.createdAt || now).getTime();
            if (age <= DEFAULT_TTL_MS) {
              this.rooms.set(room.id, room);
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to load room store:', err);
    }
  }

  async _persist() {
    const payload = JSON.stringify(Array.from(this.rooms.values()), null, 2);
    const tmpPath = `${this.filePath}.tmp`;
    this._writeQueue = this._writeQueue.then(async () => {
      await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
      await fs.promises.writeFile(tmpPath, payload, 'utf8');
      await fs.promises.rename(tmpPath, this.filePath);
    });
    return this._writeQueue;
  }

  get(roomId) {
    if (!roomId) return null;
    return this.rooms.get(String(roomId).trim().toUpperCase()) || null;
  }

  async save(room) {
    this.rooms.set(room.id, room);
    await this._persist();
    return room;
  }

  async delete(roomId) {
    const id = String(roomId).trim().toUpperCase();
    const existed = this.rooms.delete(id);
    if (existed) {
      await this._persist();
    }
    return existed;
  }
}
