// Takes the store screenshots (docs/store-assets/*.png, 1280x800) from the built
// extension running in a headless Edge with a throwaway profile. The UI is the real
// one; LeetCode and GitHub are answered from fixtures, so no account, token or
// network is involved. The page behind the notes panel is a labelled placeholder.
//
//   pnpm build && pnpm screenshots
//
// Set BROWSER_PATH to use another Chromium build that still accepts --load-extension.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const EXTENSION = resolve('.output/chrome-mv3');
const OUT = resolve('docs/store-assets');
const BROWSER = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!existsSync(join(EXTENSION, 'manifest.json'))) throw new Error('Run `pnpm build` first.');

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
// The large fixture pads itself with generated problems; keep the recognisable ones.
const sample = json('fixtures/large.index.json');
for (const [slug, p] of Object.entries<{ title: string }>(sample.problems)) {
  if (p.title.startsWith('Practice Problem')) delete sample.problems[slug];
}
sample.activity = sample.activity.filter((a: { slug: string }) => a.slug in sample.problems);
const index = JSON.stringify(sample);
const details = json('fixtures/leetcode/submission-details-accepted.json');
details.data.submissionDetails.timestamp = Math.floor(Date.now() / 1000);
const question = json('fixtures/leetcode/question-two-sum.json');

const PLACEHOLDER = `<!doctype html><title>Two Sum</title><style>
  body{margin:0;height:100vh;background:#1a1a1a;color:#8b949e;font:16px/1.6 system-ui,sans-serif}
  main{padding:64px;max-width:640px} h1{color:#e6edf3;font-size:40px;line-height:1.2;margin:0 0 16px}
  small{display:block;margin-top:32px}</style>
  <main><h1>Write down how you solved it, while you still remember.</h1>
  <p>When a submission is accepted, LeetResume asks for your reasoning and commits it with your code.</p>
  <small>Placeholder page with sample data.</small></main>`;

// ---- a minimal DevTools protocol client -------------------------------------

type Params = Record<string, unknown>;
const profile = mkdtempSync(join(tmpdir(), 'leetresume-shots-'));
const browser = spawn(BROWSER, [
  '--headless=new',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  `--load-extension=${EXTENSION}`,
  `--disable-extensions-except=${EXTENSION}`,
  '--no-first-run',
  '--hide-scrollbars',
  'about:blank',
]);

// The browser writes its port and endpoint path here once DevTools is listening.
const portFile = join(profile, 'DevToolsActivePort');
let endpoint = '';
for (let i = 0; i < 80 && !endpoint; i++) {
  await new Promise((done) => setTimeout(done, 250));
  if (!existsSync(portFile)) continue;
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  if (port && path) endpoint = `ws://127.0.0.1:${port}${path}`;
}
if (!endpoint) {
  browser.kill();
  throw new Error('the browser did not start');
}

const socket = new WebSocket(endpoint);
await new Promise((done) => socket.addEventListener('open', done, { once: true }));
let nextId = 0;
const waiting = new Map<number, { done: (v: any) => void; fail: (e: Error) => void }>();
const listeners: Array<(method: string, params: any, sessionId?: string) => void> = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (message.id !== undefined) {
    const call = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) call?.fail(new Error(message.error.message));
    else call?.done(message.result);
  } else for (const listen of listeners) listen(message.method, message.params, message.sessionId);
});
const send = (method: string, params: Params = {}, sessionId?: string): Promise<any> =>
  new Promise((done, fail) => {
    const id = ++nextId;
    waiting.set(id, { done, fail });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Answers the requests a session makes so nothing reaches the network. */
function respond(method: string, params: any, sessionId?: string) {
  if (method !== 'Fetch.requestPaused') return;
  const { url, postData } = params.request;
  const path = new URL(url).pathname;
  let body = '{}';
  let type = 'application/json';
  if (url === 'https://leetcode.com/problems/two-sum/') [body, type] = [PLACEHOLDER, 'text/html'];
  else if (url === 'https://leetcode.com/graphql') body = JSON.stringify(String(postData).includes('submissionDetails') ? details : question);
  else if (path.endsWith('/submit/')) body = JSON.stringify({ submission_id: 1400000001 });
  else if (path === '/repos/your-name/leetcode') body = JSON.stringify({ default_branch: 'main', permissions: { push: true } });
  else if (path.includes('/git/ref/')) body = JSON.stringify({ object: { sha: 'abc123' } });
  else if (path.endsWith('/leetcode-index.json')) body = index;
  void send(
    'Fetch.fulfillRequest',
    {
      requestId: params.requestId,
      responseCode: 200,
      responseHeaders: [
        { name: 'content-type', value: type },
        { name: 'access-control-allow-origin', value: '*' },
        { name: 'access-control-allow-headers', value: '*' },
        { name: 'access-control-allow-methods', value: '*' },
      ],
      body: Buffer.from(body).toString('base64'),
    },
    sessionId,
  );
}
listeners.push(respond);

async function attach(targetId: string): Promise<string> {
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] }, sessionId);
  return sessionId;
}

async function evaluate(sessionId: string, expression: string): Promise<any> {
  const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? 'evaluation failed');
  return reply.result.value;
}

async function openPage(url: string, width: number, height: number): Promise<string> {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const sessionId = await attach(targetId);
  await send('Page.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, sessionId);
  await send('Page.navigate', { url }, sessionId);
  await sleep(1500);
  return sessionId;
}

async function screenshot(sessionId: string, clip?: Params): Promise<Buffer> {
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!clip, ...(clip ? { clip } : {}) }, sessionId);
  return Buffer.from(data, 'base64');
}

/** Frames a popup capture on a 1280x800 canvas with a caption. */
async function frame(name: string, popup: Buffer, heading: string, caption: string) {
  const html = `<!doctype html><style>
    body{margin:0;width:1280px;height:800px;display:flex;align-items:center;justify-content:center;gap:96px;
      background:#161b22;color:#e6edf3;font:20px/1.5 system-ui,sans-serif}
    div{max-width:520px} h1{font-size:44px;line-height:1.2;margin:0 0 20px} p{color:#8b949e;margin:0}
    img{max-height:740px;border:1px solid #30363d;border-radius:10px;box-shadow:0 16px 48px rgba(0,0,0,.6)}</style>
    <div><h1>${heading}</h1><p>${caption}</p></div><img src="data:image/png;base64,${popup.toString('base64')}">`;
  const page = await openPage('about:blank', 1280, 800);
  await evaluate(page, `document.open(); document.write(${JSON.stringify(html)}); document.close()`);
  await sleep(500);
  writeFileSync(join(OUT, name), await screenshot(page));
}

try {
  mkdirSync(OUT, { recursive: true });

  // The service worker tells us the extension id, and lets us answer its GitHub calls.
  // Edge ships extensions of its own, so ask each worker for its manifest name.
  let worker: { targetId: string; url: string } | undefined;
  let workerSession = '';
  for (let i = 0; i < 40 && !worker; i++) {
    const { targetInfos } = await send('Target.getTargets');
    for (const target of targetInfos.filter((t: any) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'))) {
      const session = await attach(target.targetId);
      if ((await evaluate(session, 'globalThis.chrome?.runtime?.getManifest?.().name').catch(() => '')) === 'LeetResume') {
        [worker, workerSession] = [target, session];
        break;
      }
    }
    if (!worker) await sleep(250);
  }
  if (!worker) throw new Error('the extension did not load');
  const id = new URL(worker.url).host;
  const popupUrl = `chrome-extension://${id}/popup.html`;

  async function popupShot(theme: 'light' | 'dark', prepare: string): Promise<Buffer> {
    const page = await openPage(popupUrl, 360, 800);
    await evaluate(page, `localStorage.setItem('leetresume-theme', '${theme}'); location.reload()`);
    await sleep(1500);
    await evaluate(page, prepare);
    await sleep(1500);
    const height = await evaluate(page, 'Math.ceil(document.body.getBoundingClientRect().height)');
    const width = await evaluate(page, 'Math.ceil(document.body.getBoundingClientRect().right)');
    return screenshot(page, { x: 0, y: 0, width, height, scale: 1 });
  }

  // First run, nothing configured.
  await frame('3-setup.png', await popupShot('light', '0'), 'Your repository, your data', 'Sign in with GitHub and choose one repository. There is no LeetResume server.');

  // The notes panel after an accepted submission.
  const problem = await openPage('https://leetcode.com/problems/two-sum/', 1280, 800);
  await evaluate(problem, `fetch('/problems/two-sum/submit/', { method: 'POST' }).then(() => true)`);
  await sleep(14_000); // the bridge waits 10 s for the page's own verdict before asking LeetCode
  const root = '[...document.documentElement.children].find((el) => el.shadowRoot).shadowRoot';
  for (const [field, value] of [
    ['#thought', 'Brute force checks every pair. But for each number I only need to know whether its complement was already seen, so one pass with a hash map is enough.'],
    ['#pattern', 'Hash map'],
    ['#time', 'O(n)'],
    ['#space', 'O(n)'],
    ['#takeaway', 'Trade memory for a second lookup.'],
  ]) {
    await evaluate(problem, `{ const el = ${root}.querySelector('${field}'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); }`);
  }
  await sleep(500);
  writeFileSync(join(OUT, '1-notes-panel.png'), await screenshot(problem));

  // Connected, browsing solved problems.
  await evaluate(workerSession, `chrome.storage.local.clear().then(() => chrome.storage.local.set({
    settings: { token: 'not-a-real-token', owner: 'your-name', repo: 'leetcode', branch: '', timezone: 'UTC' },
    syncStatus: { state: 'ok', pending: 0, failures: 0, warnings: [], rejected: [], lastSyncAt: Date.now() - 120000, lastCommit: 'abc123' },
  }))`);
  await frame(
    '2-popup.png',
    await popupShot('dark', `{ document.getElementById('notes-section').open = true; }`),
    'Edit your notes any time',
    'Every solved problem stays editable from the toolbar. Each change lands as its own commit.',
  );
  // The small promotional tile.
  const icon = readFileSync('public/icon/128.png').toString('base64');
  const tile = await openPage('about:blank', 440, 280);
  await evaluate(tile, `document.body.innerHTML = '<img src="data:image/png;base64,${icon}"><h1>LeetResume</h1><p>Your solutions, with the thinking</p>';
    document.body.style.cssText = 'margin:0;width:440px;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#161b22;color:#e6edf3;font:18px/1.4 system-ui,sans-serif';
    document.querySelector('h1').style.cssText = 'margin:4px 0;font-size:34px'; document.querySelector('p').style.cssText = 'margin:0;color:#8b949e'`);
  await sleep(500);
  writeFileSync(join(OUT, 'promo-tile-440x280.png'), await screenshot(tile));

  console.log(`Screenshots written to ${OUT}`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  // Browser.close also ends the child processes, which kill() on the launcher would leave running.
  await Promise.race([send('Browser.close').catch(() => {}), sleep(3000)]);
  socket.close();
  browser.kill();
  await sleep(1500);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  } catch {
    console.warn(`Left a temporary profile behind: ${profile}`);
  }
}
