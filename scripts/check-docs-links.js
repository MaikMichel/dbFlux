// Checks links the strict build of the docs site does not see:
//   - links to the site in README.md, CHANGELOG.md, package.json and src/ name a built page and anchor
//   - links inside the built pages lead to a built file (a nav entry without a page passes the build)
// usage: node scripts/check-docs-links.js [root]   (after zensical build)
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const siteDir = path.join(root, 'site');
const SITE_URL = 'https://maikmichel.github.io/dbFlux/';
const problems = [];

const filesBelow = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const file = path.join(dir, entry.name);
  return entry.isDirectory() ? filesBelow(file) : [file];
});

// the problem with a site URL, or undefined
function problemWith(url) {
  const base = new URL(SITE_URL);
  // dbFlow's docs are on the same host; their pages are not checked
  if (url.pathname.startsWith('/dbFlow/')) {
    return undefined;
  }
  if (!url.pathname.startsWith(base.pathname)) {
    return url.pathname + '/' === base.pathname ? undefined : 'is outside the site';
  }
  let file = path.join(siteDir, decodeURIComponent(url.pathname.slice(base.pathname.length)));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    file = path.join(file, 'index.html');
  }
  if (!fs.existsSync(file)) {
    return 'has no page';
  }
  const anchor = decodeURIComponent(url.hash.slice(1));
  if (anchor && file.endsWith('.html') && !fs.readFileSync(file, 'utf8').includes(`id="${anchor}"`)) {
    return 'has no such anchor';
  }
  return undefined;
}

function check(source, link, base) {
  const url = new URL(link, base);
  if (url.origin !== new URL(SITE_URL).origin) {
    return;
  }
  const problem = problemWith(url);
  if (problem) {
    problems.push(`${path.relative(root, source)}: ${link} ${problem}`);
  }
}

const pages = fs.existsSync(siteDir) ? filesBelow(siteDir).filter(file => file.endsWith('.html')) : [];
if (pages.length === 0) {
  console.error('No built pages in site/. Run "zensical build --clean --strict" first.');
  process.exit(1);
}

const sources = ['README.md', 'CHANGELOG.md', 'package.json'].map(file => path.join(root, file))
  .concat(filesBelow(path.join(root, 'src')));
let siteLinks = 0;
for (const source of sources) {
  const links = fs.readFileSync(source, 'utf8').match(/https?:\/\/maikmichel\.github\.io\/dbFlux(?![\w-])[^\s"'`<>()[\]\\]*/gi) || [];
  siteLinks += links.length;
  links.forEach(link => check(source, link.replace(/[.,;:!?]+$/, ''), SITE_URL));
}

for (const page of pages) {
  const pageUrl = new URL(path.relative(siteDir, page).split(path.sep).join('/'), SITE_URL);
  const links = [...fs.readFileSync(page, 'utf8').matchAll(/<a\s[^>]*?href="([^"]*)"/g)].map(match => match[1].replace(/&amp;/g, '&'));
  // anchors inside the site are the strict build's job
  new Set(links.map(link => link.replace(/#.*$/, ''))).forEach(link => link && check(page, link, pageUrl));
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${siteLinks} links to the docs site and ${pages.length} built pages checked, no problems.`);
