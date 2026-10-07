// pnpm smoke [url]: a real purchase through the web app, in a headless Chrome over the DevTools
// protocol (no dependencies). It opens the ticket, connects the burner wallet, takes test USDC
// from the faucet if the wallet is short, races the makers, buys the best signed quote, and opens
// the armed cover's page. It fails on any step that doesn't happen, and on any console error or
// failed request on the way. Test clusters only: the burner and the faucet exist nowhere else.
//
//   pnpm smoke                                 # https://setakiss.vercel.app
//   pnpm smoke http://localhost:3000 --market ETH
//
// Chrome comes from CHROME, else the usual macOS and Linux paths. Its profile is kept between runs
// (in the system temp directory), so the burner wallet and its test USDC carry over and the
// faucet, which grants a client twice in ten minutes, is needed only now and then.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    market: { type: 'string', default: 'SOL' },
    payout: { type: 'string', default: '5' },
    width: { type: 'string', default: '1440' },
  },
});
const site = (positionals[0] ?? 'https://setakiss.vercel.app').replace(/\/$/, '');
const chromePath =
  process.env.CHROME ??
  [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find(existsSync);
if (!chromePath) throw new Error('no Chrome found: set CHROME');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = 9_400 + Math.floor(Math.random() * 400);
const profile = join(tmpdir(), 'kiss-smoke-profile');
mkdirSync(profile, { recursive: true });
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    `--window-size=${values.width},1000`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws: WebSocket | undefined;
const problems: string[] = [];
const started = Date.now();
const step = (text: string) =>
  console.log(`  ${((Date.now() - started) / 1000).toFixed(1).padStart(5)} s  ${text}`);

try {
  let target: { webSocketDebuggerUrl: string } | undefined;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    const list = (await fetch(`http://127.0.0.1:${port}/json`)
      .then((r) => r.json())
      .catch(() => [])) as Array<{ type: string; webSocketDebuggerUrl: string }>;
    target = list.find((t) => t.type === 'page');
  }
  if (!target) throw new Error('Chrome did not start');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  ws = socket;
  await new Promise((r) => socket.addEventListener('open', r));
  let id = 0;
  const pending = new Map<number, (m: { result?: unknown; error?: unknown }) => void>();
  socket.addEventListener('message', (event) => {
    const m = JSON.parse(String(event.data));
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    } else if (m.method === 'Runtime.exceptionThrown') {
      problems.push(
        `exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`,
      );
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      problems.push(
        `console: ${m.params.args.map((a: { value?: unknown; description?: string }) => a.value ?? a.description).join(' ')}`,
      );
    } else if (
      m.method === 'Network.responseReceived' &&
      m.params.response.status >= 400 &&
      // The faucet's throttle answering 429 is handled below, not a fault.
      !(m.params.response.status === 429 && m.params.response.url.endsWith('/api/faucet'))
    ) {
      problems.push(`HTTP ${m.params.response.status}: ${m.params.response.url}`);
    }
  });
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<{ result?: { result?: { value?: unknown } } }>((resolve) => {
      id += 1;
      pending.set(id, resolve as never);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const run = async <T>(expression: string): Promise<T> =>
    (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
      ?.result?.value as T;
  /** Polls `expression` until it is truthy. */
  const until = async <T>(what: string, expression: string, ms = 30_000): Promise<T> => {
    const end = Date.now() + ms;
    for (;;) {
      const value = await run<T>(expression);
      if (value) return value;
      if (Date.now() > end) throw new Error(`timed out: ${what}`);
      await sleep(250);
    }
  };
  /** Clicks the first enabled button whose text matches. */
  const click = (what: string, pattern: RegExp) =>
    until(
      what,
      `(() => { const b = [...document.querySelectorAll('button')].find((b) => !b.disabled && ${pattern}.test(b.textContent)); if (b) b.click(); return Boolean(b); })()`,
    );
  const text = () => run<string>('document.body.innerText');

  for (const domain of ['Runtime', 'Network', 'Page']) await send(`${domain}.enable`);
  const terms = new URLSearchParams({ market: values.market, payout: values.payout });
  await send('Page.navigate', { url: `${site}/cover?${terms}` });
  await until('the ticket', `document.body.innerText.includes('Watch one pay out')`);
  step('the ticket loaded');
  // The intro covers the page on a full load; any key skips it.
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await click('the demo terms', /Watch one pay out/);
  // The kept profile reconnects its burner on its own; a fresh one connects it here.
  const connected = await until<string>(
    'the wallet state',
    `(document.body.innerText.includes('Wallet balance') && 'connected') || ([...document.querySelectorAll('button')].some((b) => /Connect a wallet to get quotes/.test(b.textContent)) && 'not connected')`,
  );
  if (connected === 'not connected') {
    await click('connect', /Connect a wallet to get quotes/);
    await click('the burner wallet', /Burner wallet/);
    await until('a connected wallet', `document.body.innerText.includes('Wallet balance')`);
    step('the burner wallet connected');
  } else step('the burner wallet reconnected from the kept profile');

  const balance = () =>
    run<number>(
      `(() => { const m = document.body.innerText.match(/Wallet balance\\s+([\\d,.]+)/); return m ? Number(m[1].replaceAll(',', '')) : -1; })()`,
    );
  await until('a balance', `!/Wallet balance\\s+…/.test(document.body.innerText)`);
  if ((await balance()) < 5) {
    // The faucet grants once per 30 s across everyone after a burst: a busy one is waited out.
    for (let attempt = 1; ; attempt++) {
      await click('the faucet', /Get [\d.]+ test USDC/);
      await sleep(500); // let the click clear the last reply before reading the new one
      const reply = await until<string>(
        'the faucet',
        `(/Sent to this wallet/.test(document.body.innerText) && 'sent') || (/faucet is busy/.test(document.body.innerText) && 'busy')`,
        60_000,
      );
      if (reply === 'sent') break;
      if (attempt === 3)
        throw new Error('the faucet stayed busy (a client gets two grants in ten minutes)');
      step('the faucet is busy; waiting 60 s');
      await sleep(60_000);
    }
    await until(
      'the new balance',
      `(() => { const m = document.body.innerText.match(/Wallet balance\\s+([\\d,.]+)/); return m && Number(m[1].replaceAll(',', '')) >= 5; })()`,
      60_000,
    );
    step(`the faucet sent test USDC (balance ${await balance()})`);
  } else step(`the wallet already holds ${await balance()} test USDC`);

  await click('get quotes', /Get signed quotes/);
  await until(
    'signed quotes',
    `/Buy for [\\d.]+/.test(document.body.innerText) || /No offer/.test(document.body.innerText)`,
  );
  const offers = await run<string[]>(
    `[...document.querySelectorAll('li')].map((li) => li.innerText.replace(/\\s+/g, ' ')).filter((t) => /Maker/.test(t))`,
  );
  step(`offers: ${offers.join(' | ')}`);
  await click('buy the best offer', /Buy for [\d.]+/);
  // Editing the next cover must not retire a fill already being signed or confirmed.
  await until(
    'purchase progress',
    `/Checking your USDC balance|Approve the transaction|Confirming on|Cover armed\\./.test(document.body.innerText)`,
  );
  await run(`(() => {
    const input = document.querySelector('#payout');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '11');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(250);
  if (
    !(await run<boolean>(
      `/Checking your USDC balance|Approve the transaction|Confirming on|Cover armed\\./.test(document.body.innerText)`,
    ))
  )
    throw new Error('editing terms hid an active purchase');
  await until('the cover armed', `document.body.innerText.includes('Cover armed.')`, 90_000);
  const cover = await run<string>(
    `[...document.querySelectorAll('a')].find((a) => /Watch your cover/.test(a.textContent))?.getAttribute('href')`,
  );
  step(`armed: ${site}${cover}`);

  await send('Page.navigate', { url: `${site}${cover}` });
  await until(
    'the cover page',
    `/Escrowed for the buyer|Touched, proven, paid/.test(document.body.innerText)`,
    30_000,
  );
  const status = (await text()).match(/\b(armed|tripped|expired)\b/i)?.[0];
  step(`the cover page reads it from chain: ${status}`);

  if (problems.length > 0) {
    console.error(
      `\nFAILED: ${problems.length} problem(s) on the way:\n  ${problems.join('\n  ')}`,
    );
    process.exitCode = 1;
  } else
    console.log(`\nSmoke green: ${site}, a cover on ${values.market}/USD bought and read back.`);
} catch (e) {
  console.error(`\nFAILED: ${(e as Error).message}`);
  if (problems.length) console.error(`  ${problems.join('\n  ')}`);
  process.exitCode = 1;
} finally {
  // Close the browser cleanly, so the profile keeps the burner's key; a killed Chrome can lose
  // localStorage it hasn't flushed.
  const exited = new Promise((r) => chrome.once('exit', r));
  ws?.send(JSON.stringify({ id: 1e9, method: 'Browser.close' }));
  await Promise.race([exited, sleep(5_000)]);
  ws?.close();
  chrome.kill();
}
