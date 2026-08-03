#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const Database = require('better-sqlite3');

async function backupSqlite({ sourcePath, backupPath }) {
  const source = path.resolve(sourcePath);
  const destination = path.resolve(backupPath);
  if (source === destination) throw new Error('Backup path must differ from database path');
  if (!fs.existsSync(source)) throw new Error('SQLite database does not exist');

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const database = new Database(source, { readonly: true, fileMustExist: true });
  try {
    await database.backup(destination);
  } finally {
    database.close();
  }
  return destination;
}

function defaultBackupPath(databasePath, now = new Date()) {
  const timestamp = now.toISOString().replace(/[:.]/g, '-');
  return path.join(path.dirname(databasePath), 'backups', `${timestamp}.sqlite`);
}

async function main() {
  require('dotenv').config();
  const { loadConfig } = require('../server/config');
  const config = loadConfig();
  const backupPath = process.argv[2] || defaultBackupPath(config.databasePath);
  const destination = await backupSqlite({
    sourcePath: config.databasePath,
    backupPath,
  });
  console.log(`SQLite backup created: ${destination}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`SQLite backup failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  backupSqlite,
  defaultBackupPath,
};
