// Usage: npm run passcode -- <sarang|anna> <passcode>
import { ACCOUNTS } from '@ml/shared';
import { hashPasscode, readAccounts, writeAccounts } from '../accounts.ts';

const [name, passcode] = process.argv.slice(2);
const account = ACCOUNTS.find((a) => a.id === name?.toLowerCase());
if (!account || !passcode) {
  console.error(`Usage: npm run passcode -- <${ACCOUNTS.map((a) => a.id).join('|')}> <passcode>`);
  process.exit(1);
}
if (passcode.length < 6) {
  console.error('Passcode must be at least 6 characters.');
  process.exit(1);
}
const records = readAccounts();
records[account.id] = hashPasscode(passcode);
writeAccounts(records);
console.log(`Passcode set for ${account.displayName}.`);
