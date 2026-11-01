import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ACCOUNTS } from '@ml/shared';
import { config } from './config.ts';

export interface PasscodeRecord {
  salt: string;
  hash: string;
}

const accountsFile = path.join(config.configDir, 'accounts.json');
const devSeedFile = path.join(config.configDir, 'dev-seed.json');

export function hashPasscode(passcode: string, salt = crypto.randomBytes(16).toString('hex')): PasscodeRecord {
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash };
}

export function readAccounts(): Record<string, PasscodeRecord> {
  if (fs.existsSync(accountsFile)) return JSON.parse(fs.readFileSync(accountsFile, 'utf8'));
  return {};
}

export function writeAccounts(records: Record<string, PasscodeRecord>) {
  fs.mkdirSync(config.configDir, { recursive: true });
  fs.writeFileSync(accountsFile, JSON.stringify(records, null, 2));
}

/**
 * Loads passcodes. In development, accounts without a real passcode fall back to the
 * test passcodes in config/dev-seed.json. Production refuses to start without real ones.
 */
export function loadAccounts(): Record<string, PasscodeRecord> {
  const records = readAccounts();
  const missing = ACCOUNTS.filter((a) => !records[a.id]).map((a) => a.id);
  if (missing.length === 0) return records;
  if (config.production) {
    throw new Error(`No passcode set for: ${missing.join(', ')}. Run: npm run passcode -- <name> <passcode>`);
  }
  const seed: Record<string, string> = fs.existsSync(devSeedFile) ? JSON.parse(fs.readFileSync(devSeedFile, 'utf8')) : {};
  for (const id of missing) {
    if (!seed[id]) throw new Error(`No passcode for ${id} and no dev seed. Run: npm run passcode -- ${id} <passcode>`);
    records[id] = hashPasscode(seed[id]);
    console.warn(`[accounts] ${id}: using DEV test passcode from config/dev-seed.json`);
  }
  return records;
}

export function verifyPasscode(record: PasscodeRecord | undefined, passcode: string): boolean {
  if (!record) {
    // Spend the same time so unknown names can't be detected by timing.
    hashPasscode(passcode);
    return false;
  }
  const attempt = Buffer.from(hashPasscode(passcode, record.salt).hash, 'hex');
  const expected = Buffer.from(record.hash, 'hex');
  return attempt.length === expected.length && crypto.timingSafeEqual(attempt, expected);
}
