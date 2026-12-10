import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { newShopState } from './shop-state.mjs';
import { validateSnapshot } from './report.mjs';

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
    CREATE TABLE IF NOT EXISTS owners (
      telegram_id TEXT PRIMARY KEY, shop_id TEXT NOT NULL UNIQUE,
      first_name TEXT NOT NULL, username TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_states (
      shop_id TEXT PRIMARY KEY, state TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, shop_id TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY, shop_id TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
  return {
    db,
    createShop() {
      const id = randomBytes(16).toString('hex');
      const key = secret();
      db.prepare('INSERT INTO shops(id, auth_hash) VALUES (?, ?)').run(id, digest(key));
      return { credential: `${id}.${key}` };
    },
    authenticate(credential = '', now = new Date()) {
      if (credential.startsWith('mini_')) {
        return db.prepare(`SELECT shops.*, owners.telegram_id AS owner_id FROM sessions
          JOIN shops ON shops.id=sessions.shop_id JOIN owners ON owners.shop_id=shops.id
          WHERE sessions.token_hash=? AND sessions.expires_at>?`).get(digest(credential), now.getTime()) || null;
      }
      const [id, key] = credential.split('.');
      if (!id || !key) return null;
      const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(id);
      if (!shop || !timingSafeEqual(Buffer.from(shop.auth_hash, 'hex'), Buffer.from(digest(key), 'hex'))) return null;
      return shop;
    },
    get(id) { return db.prepare('SELECT * FROM shops WHERE id=?').get(id); },
    owner(telegramId) { return db.prepare('SELECT * FROM owners WHERE telegram_id=?').get(String(telegramId)); },
    getState(id) {
      const row = db.prepare('SELECT * FROM shop_states WHERE shop_id=?').get(id);
      return row ? { state: JSON.parse(row.state), revision: row.revision, updatedAt: row.updated_at } : null;
    },
    login(user, now) {
      db.exec('BEGIN IMMEDIATE');
      try {
        let owner = this.owner(user.id);
        if (!owner) {
          const { credential } = this.createShop();
          const shop = this.authenticate(credential);
          db.prepare('INSERT INTO owners(telegram_id,shop_id,first_name,username,created_at) VALUES (?,?,?,?,?)')
            .run(user.id, shop.id, user.firstName, user.username, now.toISOString());
          const state = newShopState();
          db.prepare('INSERT INTO shop_states(shop_id,state,revision,updated_at) VALUES (?,?,0,?)')
            .run(shop.id, JSON.stringify(state), now.toISOString());
          this.sync(shop.id, validateSnapshot(state), now);
          owner = this.owner(user.id);
        }
        db.prepare('UPDATE owners SET first_name=?,username=? WHERE telegram_id=?').run(user.firstName, user.username, user.id);
        db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now.getTime());
        const token = `mini_${secret()}`;
        db.prepare('INSERT INTO sessions(token_hash,shop_id,expires_at) VALUES (?,?,?)')
          .run(digest(token), owner.shop_id, now.getTime() + 7 * 86400000);
        const result = { credential: token, owner: { id: user.id, firstName: user.firstName, username: user.username },
          ...this.getState(owner.shop_id) };
        db.exec('COMMIT');
        return result;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    saveState(id, state, revision, now) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = db.prepare('UPDATE shop_states SET state=?,revision=revision+1,updated_at=? WHERE shop_id=? AND revision=?')
          .run(JSON.stringify(state), now.toISOString(), id, revision);
        if (!result.changes) throw Object.assign(new Error('This shop changed on another device. Load the latest saved data.'),
          { status: 409, code: 'state_conflict' });
        this.sync(id, validateSnapshot(state), now);
        const saved = this.getState(id);
        db.exec('COMMIT');
        return { revision: saved.revision, updatedAt: saved.updatedAt };
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    connectOwner(id, telegramId, accountName) {
      db.prepare('UPDATE shops SET chat_id=?,account_name=?,pair_hash=NULL,pair_expires=NULL WHERE id=?')
        .run(String(telegramId), accountName, id);
    },
    feedback(id, message, now) {
      db.prepare('INSERT INTO feedback(shop_id,message,created_at) VALUES (?,?,?)').run(id, message, now.toISOString());
    },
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
