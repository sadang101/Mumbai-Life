// Local receiver for the walk bot (client/src/dev/walkBot.ts): saves what the page POSTs.
//   node tools/walkbot-receiver.mjs [outDir=production/qa/walkbot] [port=8899]
// POST /<name>.json  -> the report text;  POST /<name>.jpg -> a data URL from canvas.toDataURL.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? 'production/qa/walkbot');
const port = Number(process.argv[3] ?? 8899);
fs.mkdirSync(dir, { recursive: true });

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') return res.end();
  const name = (req.url ?? '/x').slice(1).replace(/[^a-z0-9_.-]/gi, '') || 'x.json';
  const body = [];
  req.on('data', (c) => body.push(c));
  req.on('end', () => {
    const text = Buffer.concat(body).toString();
    if (name.endsWith('.jpg')) fs.writeFileSync(path.join(dir, name), Buffer.from(text.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
    else fs.writeFileSync(path.join(dir, name), text);
    res.end('ok');
  });
}).listen(port, () => console.log(`walkbot receiver on :${port}, writing to ${dir}`));
