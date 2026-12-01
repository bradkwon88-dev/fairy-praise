// 칭찬 요정 동작 점검: node tests/smoke.cjs [스크린샷 폴더]
// 가짜 마이크(크롬 테스트용 삐- 소리)로 녹음까지 확인합니다.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.argv[2] || null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function makeWav(sec, freq) {
  const sr = 44100, n = Math.floor(sr * sec), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / sr) * 12000), 44 + i * 2);
  return b;
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  → ' + detail : ''));
  if (!ok) failures++;
}

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  // PAGE=dist/fairy-praise.html 처럼 주면 파일 하나 버전을 점검
  const url = 'http://localhost:' + server.address().port + '/' + (process.env.PAGE || '');

  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: false, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(url);
  await page.waitForFunction(() => window.FairyCore);

  // 1. 이름 + 조사
  const j = await page.evaluate(() => {
    const f = window.FairyCore.fill;
    return [f('{아}, {이}가 최고', '하늘'), f('{아}, {이}가 최고', '바다'), f('{아}', 'Jay'), f('{아}', ''), f('{이}의', '하린')];
  });
  check('조사: 하늘 → 하늘아/하늘이가', j[0] === '하늘아, 하늘이가 최고', j[0]);
  check('조사: 바다 → 바다야/바다가', j[1] === '바다야, 바다가 최고', j[1]);
  check('조사: 영문 이름', j[2] === 'Jay야', j[2]);
  check('조사: 이름 없으면 친구야', j[3] === '친구야', j[3]);
  check('조사: 하린 → 하린이의', j[4] === '하린이의', j[4]);

  // 2. 요정 톤 변환: 길이 유지 + 음높이 상승
  const ps = await page.evaluate(() => {
    const sr = 48000, n = sr * 2, f0 = 200, x = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / sr; x[i] = 0.5 * Math.sin(2 * Math.PI * f0 * t) + 0.25 * Math.sin(2 * Math.PI * 2 * f0 * t) + 0.12 * Math.sin(2 * Math.PI * 3 * f0 * t); }
    const t0 = performance.now();
    const y = window.FairyCore.pitchShift(x, sr, 5);
    const ms = performance.now() - t0;
    // 가운데 구간 자기상관으로 기본 주파수 측정
    const seg = y.subarray(Math.floor(y.length * 0.3), Math.floor(y.length * 0.3) + 4800);
    let bestLag = 0, best = -Infinity;
    for (let lag = Math.floor(sr / 600); lag <= Math.floor(sr / 120); lag++) {
      let s = 0; for (let i = 0; i + lag < seg.length; i++) s += seg[i] * seg[i + lag];
      if (s > best) { best = s; bestLag = lag; }
    }
    return { lenRatio: y.length / x.length, freq: sr / bestLag, expected: f0 * Math.pow(2, 5 / 12), ms };
  });
  check('요정 톤: 길이 유지(±3%)', Math.abs(ps.lenRatio - 1) < 0.03, ps.lenRatio.toFixed(3));
  check('요정 톤: +5음 → 약 267Hz(±3%)', Math.abs(ps.freq / ps.expected - 1) < 0.03, ps.freq.toFixed(1) + 'Hz, 2초 처리 ' + ps.ms.toFixed(0) + 'ms');

  // 3. 첫 화면
  check('제목', (await page.title()) === '칭찬 요정 반짝이');
  check('3살 상황 타일 21개', (await page.locator('.tile').count()) === 21);
  check('첫 버튼이 말 예쁘게 잘하기', (await page.locator('.tile .tile-label').first().innerText()) === '말 예쁘게 잘하기');
  check('이름 안내 보임', await page.locator('#name-hint').isVisible());
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '1-first-light.png') });

  // 4. 톱니 짧게 누르면 안 열림, 길게 누르면 열림
  await page.click('#gear');
  check('톱니 짧게 → 설정 안 열림', await page.locator('#sheet').isHidden());
  const g = await page.locator('#gear').boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down(); await page.waitForTimeout(950); await page.mouse.up();
  check('톱니 길게 → 설정 열림', await page.locator('#sheet').isVisible());
  await page.waitForTimeout(550);

  await page.fill('#name-a', '바다');
  await page.selectOption('#age-a', '3');
  await page.fill('#name-b', '하늘');
  await page.selectOption('#age-b', '7');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '3-settings.png'), fullPage: false });

  // 5. 녹음(가짜 마이크) → 저장
  const row = page.locator('.rec-row[data-slot="a:teeth"]');
  await row.locator('[data-act="rec"]').click();
  await page.waitForTimeout(1600);
  check('녹음 중 표시', await row.evaluate(r => r.classList.contains('recording')));
  await row.locator('[data-act="rec"]').click();
  await page.waitForFunction(() => window.FairyCore.clipKeys.has('a:teeth'), null, { timeout: 8000 }).catch(() => {});
  check('녹음 저장됨', await page.evaluate(() => window.FairyCore.clipKeys.has('a:teeth')));
  const playBtn = page.locator('.rec-row[data-slot="a:teeth"] [data-act="play"]');
  check('요정 톤 듣기 버튼 켜짐', await playBtn.isEnabled());
  await playBtn.click();
  await page.waitForFunction(() => window.FairyCore.debug.lastClip, null, { timeout: 8000 }).catch(() => {});
  const lc = await page.evaluate(() => window.FairyCore.debug.lastClip);
  check('녹음이 요정 톤으로 변환·재생됨', !!lc && lc.duration > 0.5 && lc.semis === 5, lc && (lc.duration.toFixed(2) + '초, +' + lc.semis + '음'));

  // 5-2. 파일 넣기: 정상 녹음 파일(WAV)과 소리 파일이 아닌 파일
  // 실제 휴대폰처럼 한글 파일 이름으로(경로 대신 파일 내용을 직접 넘김: 시스템 언어 설정과 무관)
  const goodFile = { name: '새로운 녹음 3.wav', mimeType: 'audio/wav', buffer: makeWav(1.5, 220) };
  const badFile = { name: 'memo.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('소리 파일이 아님') };
  const upRow = page.locator('.rec-row[data-slot="a:general"]');
  const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), upRow.locator('[data-act="file"]').click()]);
  check('파일 넣기 → 파일 선택 창 열림', !!fc);
  await fc.setFiles(goodFile);
  await page.waitForFunction(() => window.FairyCore.clipKeys.has('a:general'), null, { timeout: 8000 }).catch(() => {});
  check('WAV 파일 저장됨', await page.evaluate(() => window.FairyCore.clipKeys.has('a:general')));
  const upMsg = await page.locator('.rec-row[data-slot="a:general"] .rec-msg').innerText().catch(() => '');
  check('파일 넣기 결과 안내', upMsg.includes('넣었어요'), upMsg);
  const badRow = page.locator('.rec-row[data-slot="a:wash"]');
  const [fc2] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), badRow.locator('[data-act="file"]').click()]);
  await fc2.setFiles(badFile);
  await page.waitForFunction(() => /형식/.test((document.querySelector('.rec-row[data-slot="a:wash"] .rec-msg') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
  const badMsg = await badRow.locator('.rec-msg').innerText().catch(() => '');
  check('소리 아닌 파일 → 이유 안내, 저장 안 함', badMsg.includes('형식') && !(await page.evaluate(() => window.FairyCore.clipKeys.has('a:wash'))), badMsg);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '6-upload.png') });

  // 5-3. 요정 꾸미기: 그림자가 드리운 종이 사진 같은 그림 → 스티커, 요정 이름
  const gp = await browser.newPage({ viewport: { width: 300, height: 360 } });
  await gp.setContent('<body style="margin:0;width:300px;height:360px;background:linear-gradient(90deg,#efe9df 0 55%,#c4c8d2 70%)"><div style="position:absolute;left:90px;top:80px;width:120px;height:200px;border-radius:40px;background:#3b82c4"></div><div style="position:absolute;left:120px;top:30px;width:60px;height:60px;border-radius:50%;background:#e8b48e"></div></body>');
  const drawing = await gp.screenshot();
  await gp.close();
  await page.locator('#g-fairy').scrollIntoViewIfNeeded();
  await page.fill('#fairy-name', '보석이');
  const [fcImg] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.click('#fairy-pick')]);
  await fcImg.setFiles({ name: '요정 그림.png', mimeType: 'image/png', buffer: drawing });
  await page.waitForFunction(() => /넣었어요/.test(document.getElementById('fairy-msg').textContent), null, { timeout: 10000 }).catch(() => {});
  check('요정 그림 넣기', (await page.locator('#fairy-msg').innerText()).includes('넣었어요') && await page.locator('#fairy-preview img').isVisible());
  const px = await page.evaluate(async () => {
    const im = new Image(); im.src = window.FairyCore.fairyImgs.a; await im.decode();
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    const at = (a, b) => Array.from(x.getImageData(a, b, 1, 1).data);
    return { w: c.width, h: c.height, corner: at(0, 0)[3], cornerBR: at(c.width - 1, c.height - 1)[3], center: at(c.width >> 1, Math.round(c.height * 0.6)) };
  });
  check('종이·그림자는 투명, 그림은 남음', px.corner === 0 && px.cornerBR === 0 && px.center[3] === 255 && px.center[2] > px.center[0] && px.w < 260 && px.h < 330, JSON.stringify(px));

  await page.click('#sheet-close');
  check('설정 닫힘', await page.locator('#sheet').isHidden());
  await page.locator('#fairy-img').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  check('그림 요정으로 바뀜(왼쪽 아이)', await page.locator('#fairy-img').isVisible() && await page.locator('#fairy').isHidden());
  const hello = await page.locator('#bubble').innerText();
  check('인사말에 요정 이름', hello.startsWith('보석이 요정') && hello.includes('나는 보석이 요정이야'), hello.replace(/\n/g, ' / '));

  // 6. 칭찬: 이름 부르기, 별, 녹음 우선
  check('이름 안내 사라짐', await page.locator('#name-hint').isHidden());
  check('양치 타일에 녹음 표시', await page.locator('.tile[data-sit="teeth"] .rec-dot').isVisible());
  await page.click('.tile[data-sit="meal"]');
  const b1 = await page.locator('#bubble').innerText();
  check('3살 칭찬에 "바다야"', b1.includes('바다야'), b1.replace(/\n/g, ' / '));
  check('별 1개', (await page.locator('.slots li.on').count()) === 1);
  await page.click('.tile[data-sit="meal"]');
  check('같은 칭찬 20초 안 → 별 그대로', (await page.locator('.slots li.on').count()) === 1);
  await page.click('.tile[data-sit="talk"]');
  const bt = await page.locator('#bubble').innerText();
  check('말 예쁘게 잘하기 칭찬에 "바다야"', bt.includes('바다야') && (await page.evaluate(() => window.FairyCore.LINES.little.talk)).some(l => bt.includes(l.split('{아}').join('바다야').split('{이}').join('바다'))), bt.replace(/\n/g, ' / '));
  await page.evaluate(() => { window.FairyCore.debug.lastClip = null; });
  await page.click('.tile[data-sit="teeth"]');
  await page.waitForFunction(() => window.FairyCore.debug.lastClip, null, { timeout: 8000 }).catch(() => {});
  const b2 = await page.locator('#bubble').innerText();
  check('녹음 있는 상황 → 녹음 재생', !!(await page.evaluate(() => window.FairyCore.debug.lastClip)) && b2.includes('녹음'), b2.replace(/\n/g, ' / '));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '2-praise-light.png') });

  // 7. 7살로 바꾸기
  await page.click('#kid-b');
  const labels = await page.locator('.tile-label').allInnerTexts();
  check('7살 타일에 공부·숙제', labels.includes('공부·숙제'), labels.join(','));
  check('7살 타일에 화장실 없음', !labels.includes('화장실 가기'));
  check('7살 타일에 말 예쁘게·영상 약속·안전', ['말 예쁘게 잘하기', '영상 약속 지키기', '안전 지키기'].every(x => labels.includes(x)));
  check('7살 타일 21개', labels.length === 21);
  check('오른쪽 아이는 기본 요정·반짝이', await page.locator('#fairy').isVisible() && await page.locator('#fairy-img').isHidden() && (await page.locator('#bubble').innerText()).startsWith('반짝이 요정'));
  await page.click('.tile[data-sit="homework"]');
  const b3 = await page.locator('#bubble').innerText();
  check('7살 칭찬에 "하늘아"', b3.includes('하늘아'), b3.replace(/\n/g, ' / '));
  check('스티커 제목 "하늘이의"', (await page.locator('#stick-title').innerText()).startsWith('하늘이의'));

  // 8. 별 10개 → 왕관
  const sits = await page.locator('.tile').evaluateAll(ts => ts.map(t => t.dataset.sit));
  for (const s of sits.filter(x => x !== 'homework').slice(0, 9)) await page.click('.tile[data-sit="' + s + '"]');
  check('별 10개 채움', (await page.locator('.slots li.on').count()) === 10);
  await page.evaluate(() => speechSynthesis.cancel());   // 헤드리스 음성 끝 이벤트 대신
  await page.waitForSelector('#party:not([hidden])', { timeout: 30000 }).catch(() => {});
  check('왕관 축하 화면', await page.locator('#party').isVisible());
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '4-party.png') });
  await page.click('#party-close');
  check('왕관 1개, 별 0개', (await page.locator('#crown-count').innerText()) === '왕관 1개' && (await page.locator('.slots li.on').count()) === 0);

  // 9. 새로고침해도 유지
  await page.reload();
  await page.waitForFunction(() => window.FairyCore);
  await page.waitForTimeout(300);
  check('새로고침 후 이름 유지', (await page.locator('#kid-a .kid-name').innerText()) === '바다');
  await page.click('#kid-a');
  await page.waitForTimeout(200);
  check('새로고침 후 녹음 유지', await page.locator('.tile[data-sit="teeth"] .rec-dot').isVisible());

  // 9-2. 칭찬 버튼 고르기: 왼쪽 아이만 그림·만들기 끄기
  const g2 = await page.locator('#gear').boundingBox();
  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2);
  await page.mouse.down(); await page.waitForTimeout(950); await page.mouse.up();
  await page.waitForTimeout(550);
  await page.click('#chips .chip[data-sit="art"]');
  check('버튼 끄기 표시', (await page.locator('#chips .chip[data-sit="art"]').getAttribute('aria-pressed')) === 'false');
  check('끈 버튼은 녹음 목록에서 빠짐', (await page.locator('.rec-row[data-slot="a:art"]').count()) === 0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '7-chips.png') });
  await page.click('#sheet-close');
  check('왼쪽 아이 화면에서 그림·만들기 숨김', (await page.locator('.tile[data-sit="art"]').count()) === 0 && (await page.locator('.tile').count()) === 20);
  await page.click('#kid-b');
  check('오른쪽 아이는 그림·만들기 그대로', (await page.locator('.tile[data-sit="art"]').count()) === 1);
  await page.reload(); await page.waitForFunction(() => window.FairyCore); await page.waitForTimeout(200);
  await page.click('#kid-a');
  check('새로고침 후 숨김 유지', (await page.locator('.tile[data-sit="art"]').count()) === 0);
  await page.waitForFunction(() => !!window.FairyCore.fairyImgs.a, null, { timeout: 5000 }).catch(() => {});
  await page.locator('#fairy-img').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  const afterReload = { img: await page.locator('#fairy-img').isVisible(), loaded: await page.evaluate(() => !!window.FairyCore.fairyImgs.a), bubble: (await page.locator('#bubble').innerText()).replace(/\n/g, ' / ') };
  check('새로고침 후 그림 요정·이름 유지', afterReload.img && afterReload.bubble.includes('보석이'), JSON.stringify(afterReload));
  await page.click('.tile[data-sit="talk"]');
  check('그림 요정 말풍선', (await page.locator('#bubble').innerText()).startsWith('🎙️ 보석이 요정') || (await page.locator('#bubble').innerText()).startsWith('보석이 요정'));
  const g3 = await page.locator('#gear').boundingBox();
  await page.mouse.move(g3.x + g3.width / 2, g3.y + g3.height / 2);
  await page.mouse.down(); await page.waitForTimeout(950); await page.mouse.up();
  await page.waitForTimeout(550);
  await page.locator('#g-fairy').scrollIntoViewIfNeeded();
  await page.click('#fairy-reset'); await page.click('#fairy-reset');
  await page.click('#sheet-close');
  check('기본 요정으로 되돌리기', await page.locator('#fairy').isVisible() && await page.locator('#fairy-img').isHidden());

  // 10. 가로 스크롤 없음 + 어두운 화면
  const ow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('가로 넘침 없음(390px)', ow <= 0, ow);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('.tile[data-sit="sleep"]');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '5-praise-dark.png') });
  const p320 = await browser.newPage({ viewport: { width: 320, height: 640 } });
  await p320.goto(url); await p320.waitForFunction(() => window.FairyCore);
  const ow2 = await p320.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('가로 넘침 없음(320px)', ow2 <= 0, ow2);

  check('스크립트 오류 없음', errors.length === 0, errors.join(' | ') || '0건');

  await browser.close();
  server.close();
  console.log(failures ? '\n실패 ' + failures + '건' : '\n모두 통과');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
