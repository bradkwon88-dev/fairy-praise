// 앱 설치(홈 화면 추가) 점검: node tests/pwa.cjs
// 설치 정보 파일·아이콘, 오프라인 실행, 설치 버튼(안드로이드)·설치 안내(아이폰)를 확인합니다.
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  → ' + detail : ''));
  if (!ok) failures++;
}
function pngSize(file) { const b = fs.readFileSync(file); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); }
const fakePrompt = () => {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  window.__prompted = false;
  e.prompt = () => { window.__prompted = true; };
  e.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(e);
};

(async () => {
  // 1. 설치 정보 파일과 아이콘
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  check('앱 이름', m.name === '칭찬 요정 반짝이' && m.short_name === '칭찬 요정');
  check('전체 화면 앱 모드', m.display === 'standalone' && m.start_url === './' && m.scope === './');
  for (const ic of m.icons) {
    const f = path.join(ROOT, ic.src);
    const ok = fs.existsSync(f) && (ic.type !== 'image/png' || pngSize(f) === ic.sizes);
    check('아이콘 ' + ic.src + (ic.purpose ? ' (' + ic.purpose + ')' : ''), ok, ic.type === 'image/png' && fs.existsSync(f) ? pngSize(f) : ic.sizes);
  }
  check('안드로이드용 꽉 찬 아이콘', m.icons.some(i => i.purpose === 'maskable'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const shell = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  check('오프라인 보관 목록의 파일이 모두 있음', shell.filter(x => x !== './').every(x => fs.existsSync(path.join(ROOT, x))), shell.length + '개');

  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  const base = 'http://localhost:' + server.address().port + '/';
  const browser = await chromium.launch();

  // 2. 오프라인 실행(안드로이드 크롬 기준)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
  check('오프라인 지원(서비스 워커) 작동', await page.evaluate(() => !!navigator.serviceWorker.controller));
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.FairyCore, null, { timeout: 10000 }).catch(() => {});
  check('인터넷 끊고 다시 열어도 실행', (await page.locator('.tile').count()) === 21);
  await page.click('.tile[data-sit="talk"]');
  check('오프라인에서 칭찬 동작', (await page.locator('#bubble').innerText()).length > 5);
  await ctx.setOffline(false);

  // 3. 설치 버튼(안드로이드 크롬이 설치 가능하다고 알려 줄 때)
  check('설치 전에는 안내 숨김', await page.locator('#install-hint').isHidden());
  await page.evaluate(fakePrompt);
  check('앱 설치 버튼 보임', await page.locator('#install-btn').isVisible());
  await page.click('#install-btn');
  check('앱 설치 버튼 → 설치 창 호출', await page.evaluate(() => window.__prompted) && await page.locator('#install-hint').isHidden());
  await page.evaluate(fakePrompt);
  await page.click('#install-close');
  await page.reload(); await page.waitForFunction(() => window.FairyCore);
  await page.evaluate(fakePrompt);
  check('“나중에” 누르면 다시 안 뜸', await page.locator('#install-hint').isHidden());
  if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'pwa-android.png') });
  await ctx.close();

  // 4. 아이폰 사파리: 설치 안내 문구
  const ios = await browser.newContext({ ...devices['iPhone 13'] });
  const ip = await ios.newPage();
  await ip.goto(base);
  await ip.waitForFunction(() => window.FairyCore);
  const it = await ip.locator('#install-hint').innerText().catch(() => '');
  check('아이폰: 홈 화면에 추가 안내', (await ip.locator('#install-hint').isVisible()) && it.includes('홈 화면에 추가') && await ip.locator('#install-btn').isHidden(), it.replace(/\n/g, ' / '));
  if (process.argv[2]) await ip.screenshot({ path: path.join(process.argv[2], 'pwa-iphone.png') });
  const ow = await ip.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('아이폰 화면 가로 넘침 없음', ow <= 0, ow);
  await ios.close();

  // 4-2. 안드로이드: 설치 신호가 없을 때 브라우저별 메뉴 안내, 신호가 오면 버튼
  const samsungUA = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36';
  for (const [label, opts, expect] of [
    ['삼성 인터넷', { ...devices['Galaxy S9+'], userAgent: samsungUA }, '현재 페이지 추가'],
    ['안드로이드 크롬', { ...devices['Pixel 7'] }, '앱 설치']
  ]) {
    const c = await browser.newContext(opts);
    const ap = await c.newPage();
    await ap.goto(base);
    await ap.waitForFunction(() => window.FairyCore);
    await ap.waitForTimeout(4000);
    const t = await ap.locator('#install-hint').innerText().catch(() => '');
    check(label + ': 메뉴로 설치하는 방법 안내', (await ap.locator('#install-hint').isVisible()) && t.includes(expect), t.replace(/\n/g, ' / '));
    if (process.argv[2] && label === '삼성 인터넷') await ap.screenshot({ path: path.join(process.argv[2], 'pwa-samsung.png') });
    await ap.evaluate(fakePrompt);
    check(label + ': 설치 신호가 오면 버튼으로 바뀜', await ap.locator('#install-btn').isVisible());
    await c.close();
  }

  // 5. 파일 하나 버전에는 설치 안내가 없음
  const one = await browser.newPage();
  await one.goto(base + 'dist/fairy-praise.html');
  await one.waitForFunction(() => window.FairyCore);
  await one.evaluate(fakePrompt);
  check('파일 하나 버전: 설치 안내 없음', await one.locator('#install-hint').isHidden());

  check('스크립트 오류 없음', errors.length === 0, errors.join(' | ') || '0건');
  await browser.close();
  server.close();
  console.log(failures ? '\n실패 ' + failures + '건' : '\n모두 통과');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
