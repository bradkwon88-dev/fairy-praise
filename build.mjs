// app.html(화면 본문)으로 두 가지를 만듭니다. 사용: node build.mjs
//  1) index.html            : GitHub Pages 등 웹 주소에 올리는 버전(홈 화면 설치·오프라인 지원)
//  2) dist/fairy-praise.html : 파일 하나로 열리는 버전(아이콘 내장, 내려받아 바로 열기)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const body = readFileSync(join(here, 'app.html'), 'utf8').trim();
const reset = '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>';
const common = [
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
  '<meta name="theme-color" content="#EEF7F3" media="(prefers-color-scheme: light)">',
  '<meta name="theme-color" content="#0E1D28" media="(prefers-color-scheme: dark)">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="칭찬 요정">'
];
const page = headLinks => ['<!doctype html>', '<html lang="ko">', '<head>', ...common, ...headLinks, reset, '</head>', '<body>'].join('\n') + '\n' + body + '\n</body>\n</html>\n';

// 1) 웹 주소용
writeFileSync(join(here, 'index.html'), page([
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="icon" href="icon.svg" type="image/svg+xml">',
  '<link rel="apple-touch-icon" href="apple-touch-icon.png">'
]));

// 2) 파일 하나 버전: 아이콘을 파일 안에 넣고, 설치용 연결(manifest)은 뺌
const svg = readFileSync(join(here, 'icon.svg'));
const png = readFileSync(join(here, 'apple-touch-icon.png'));
mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'fairy-praise.html'), page([
  '<link rel="icon" href="data:image/svg+xml;base64,' + svg.toString('base64') + '" type="image/svg+xml">',
  '<link rel="apple-touch-icon" href="data:image/png;base64,' + png.toString('base64') + '">'
]));
console.log('index.html, dist/fairy-praise.html 생성 완료');
