import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const digest = value => createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');

export function createStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY, auth_hash TEXT NOT NULL, snapshot TEXT,
      updated_at TEXT, chat_id TEXT, account_name TEXT,
      pair_hash TEXT UNIQUE, pair_expires INTEGER
    );
    CREATE TABLE IF NOT EXISTS deliveries (
      shop_id TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL,
      attempted_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 1,
      message_id INTEGER, PRIMARY KEY(shop_id, date)
    );
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return {
    db,
    createShop() {
      const id = randomBytes(16).toString('hex');
      const key = secret();
      db.prepare('INSERT INTO shops(id, auth_hash) VALUES (?, ?)').run(id, digest(key));
      return { credential: `${id}.${key}` };
    },
    authenticate(credential = '') {
      const [id, key] = credential.split('.');
      if (!id || !key) return null;
      const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(id);
      if (!shop || !timingSafeEqual(Buffer.from(shop.auth_hash, 'hex'), Buffer.from(digest(key), 'hex'))) return null;
      return shop;
    },
    get(id) { return db.prepare('SELECT * FROM shops WHERE id=?').get(id); },
    sync(id, snapshot, now) {
      db.prepare('UPDATE shops SET snapshot=?, updated_at=? WHERE id=?')
        .run(JSON.stringify(snapshot), now.toISOString(), id);
    },
    pair(id, now) {
      const token = secret();
      db.prepare('UPDATE shops SET pair_hash=?, pair_expires=? WHERE id=?')
        .run(digest(token), now.getTime() + 10 * 60000, id);
      return token;
    },
    claim(token, chat, now) {
      const shop = db.prepare('SELECT * FROM shops WHERE pair_hash=? AND pair_expires>? AND chat_id IS NULL')
        .get(digest(token), now.getTime());
      if (!shop) return null;
      const name = chat.username ? `@${chat.username}` : (chat.first_name || 'Telegram');
      db.prepare('UPDATE shops SET chat_id=?, account_name=?, pair_hash=NULL, pair_expires=NULL WHERE id=?')
        .run(String(chat.id), name, shop.id);
      return this.get(shop.id);
    },
    disconnect(id) {
      db.prepare('UPDATE shops SET chat_id=NULL, account_name=NULL, pair_hash=NULL, pair_expires=NULL WHERE id=?').run(id);
    },
    connected() { return db.prepare('SELECT * FROM shops WHERE chat_id IS NOT NULL AND snapshot IS NOT NULL').all(); },
    forChat(chatId) { return this.connected().filter(shop => shop.chat_id === String(chatId)); },
    bindBot(botId) {
      const value = String(botId);
      const previous = db.prepare("SELECT value FROM metadata WHERE key='bot_id'").get()?.value;
      if (previous && previous !== value) {
        // An offset and account link from another bot are not valid for the replacement bot.
        db.exec('BEGIN');
        try {
          db.exec('UPDATE shops SET chat_id=NULL, account_name=NULL, pair_hash=NULL, pair_expires=NULL');
          this.setOffset(0);
          db.prepare("UPDATE metadata SET value=? WHERE key='bot_id'").run(value);
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      } else {
        db.prepare("INSERT OR IGNORE INTO metadata(key,value) VALUES ('bot_id',?)").run(value);
      }
    },
    offset() { return Number(db.prepare("SELECT value FROM metadata WHERE key='offset'").get()?.value || 0); },
    setOffset(value) {
      db.prepare("INSERT INTO metadata(key,value) VALUES ('offset',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run(String(value));
    },
    claimDelivery(id, date, now) {
      const current = db.prepare('SELECT * FROM deliveries WHERE shop_id=? AND date=?').get(id, date);
      if (current?.status === 'sent') return false;
      const retryDelay = Math.min(3600000, 60000 * 2 ** Math.min(current?.attempts || 0, 6));
      if (current && now.getTime() - current.attempted_at < retryDelay) return false;
      db.prepare(`INSERT INTO deliveries(shop_id,date,status,attempted_at) VALUES (?,?,'pending',?)
        ON CONFLICT(shop_id,date) DO UPDATE SET status='pending', attempted_at=excluded.attempted_at, attempts=attempts+1`)
        .run(id, date, now.getTime());
      return true;
    },
    delivered(id, date, messageId) {
      db.prepare("UPDATE deliveries SET status='sent',message_id=? WHERE shop_id=? AND date=?").run(messageId, id, date);
    },
    lastDelivery(id) {
      return db.prepare("SELECT date, attempted_at FROM deliveries WHERE shop_id=? AND status='sent' ORDER BY date DESC LIMIT 1").get(id);
    },
    close() { db.close(); },
  };
}
