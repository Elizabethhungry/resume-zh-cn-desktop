import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import sevenZip from '7zip-bin';
import { createDraft } from '../desktop/model.mjs';
import { compilePdf } from '../desktop/tex.mjs';

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('请在 Windows x64 上构建离线安装包。');

const root = dirname(import.meta.dirname);
const build = join(root, '.build');
const texlive = join(build, 'texlive');
const template = join(build, 'template');
const release = 'v2026.12.04';
const downloads = {
  'TinyTeX.exe': [
    `https://github.com/rstudio/tinytex-releases/releases/download/${release}/TinyTeX-windows-${release}.exe`,
    '4637f6112755e605ff26c2144e64b3e2642148d9d294838e493ab812c047811b',
  ],
};

// Keep the extra TeX Live packages pinned when the public CTAN mirror rolls forward.
const packages = {
  'xecjk.tar.xz': 'd393331e0d2536fc6125d253333085f9bd673abd30daf08ad220b687b3e647b3',
  'xecjk.doc.tar.xz': '7e3b438e4b621b2ca9062636b13fe9f982bd937f38d181f1467979c3ffe71aae',
  'xecjk.source.tar.xz': '265816500ff8a4d86e99a2a0193f97284a0c55ec8b126b977a5b587f45ac7337',
  'ctex.tar.xz': 'f37c278ab6d1cbdd94df9cdc8abeeaf7bc7a06685ea003b84d75a484ea7943b8',
  'ctex.source.tar.xz': '680879246f077435e56fcc5035a3a9d215c7c23ac4019d6f5b8727af21193258',
  'nth.tar.xz': 'b0cc7a2030c54291b08fafcb20fa066185bb6b8910fb8dda835eb8b604bb128b',
  'ifmtarg.tar.xz': 'e65c22cb964b5d373d9d4181b88627072b25d9f502dbc2913b3370e2b00b075f',
  'ifmtarg.doc.tar.xz': 'f04f5864457820c9c5f91a7fdc81730a4ab37d49498d9e481e851d503a4633fc',
};

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function download(name) {
  const [url, expected] = downloads[name];
  const destination = join(build, name);
  if (await sha256(destination).catch(() => '') === expected) return destination;
  console.log(`Downloading ${name}`);
  const partial = `${destination}.partial`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
    if (!response.ok || !response.body) throw new Error(`${name}: HTTP ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
    if (await sha256(partial) !== expected) throw new Error(`SHA-256 verification failed: ${name}`);
    await rename(partial, destination);
    return destination;
  } finally {
    await rm(partial, { force: true });
  }
}

const execute = promisify(execFile);
async function extract(archive, out, ...args) {
  await execute(sevenZip.path7za, ['x', archive, `-o${out}`, '-y', ...args], {
    maxBuffer: 4 * 1024 * 1024, windowsHide: true,
  });
}

function inStage(stage, path) {
  if (!path.startsWith(stage + '\\')) throw new Error('Invalid runtime staging path');
  return path;
}

async function provisionRuntime() {
  const marker = join(texlive, 'README.ResumeEditor.txt');
  const current = await readFile(marker, 'utf8').catch(() => '');
  if (current.includes(release) && current.includes('xeCJK, ctex, nth, and ifmtarg')) return;
  const engineArchive = await download('TinyTeX.exe');
  const stage = await mkdtemp(join(build, 'tex-stage-'));
  try {
    await extract(engineArchive, stage);
    const runtime = inStage(stage, join(stage, 'TinyTeX'));
    for (const [pkg, expected] of Object.entries(packages)) {
      const archive = join(import.meta.dirname, 'texlive-packages', pkg);
      if (await sha256(archive) !== expected) throw new Error(`SHA-256 verification failed: ${pkg}`);
      await extract(archive, stage);
      await extract(join(stage, pkg.slice(0, -3)), join(runtime, 'texmf-dist'), '-xr!tlpkg');
    }
    // Packages copied into TEXMFDIST need an updated ls-R file before the runtime is moved.
    const bin = join(runtime, 'bin', 'windows');
    await execute(join(bin, 'mktexlsr.exe'), [join(runtime, 'texmf-dist')], { windowsHide: true });
    await copyFile(join(root, 'desktop', 'third-party-tex.txt'), join(runtime, 'README.ResumeEditor.txt'));
    await rename(runtime, texlive);
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function stageTemplate() {
  const assets = [
    'resume.cls', 'linespacing_fix.sty', 'NotoSerifCJKsc_external.sty', 'LICENSE', 'fontawesome.sty',
    'fontawesomesymbols-generic.tex', 'fontawesomesymbols-xeluatex.tex',
    'fonts/fontawesome/opentype/FontAwesome.otf',
    'fonts/NotoSerifCJKsc/NotoSerifCJKsc-Regular.otf', 'fonts/NotoSerifCJKsc/NotoSerifCJKsc-Bold.otf',
    'fonts/Main/texgyretermes-regular.otf', 'fonts/Main/texgyretermes-bold.otf',
    'fonts/Main/texgyretermes-italic.otf', 'fonts/Main/texgyretermes-bolditalic.otf',
  ];
  await mkdir(template, { recursive: true });
  for (const asset of assets) {
    const target = join(template, asset);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(root, asset), target);
  }
  await copyFile(join(root, 'fonts', 'NotoSerifCJKsc', 'OFL.txt'), join(template, 'NotoSerifCJK-LICENSE.txt'));
}

await mkdir(build, { recursive: true });
await provisionRuntime();
await stageTemplate();
const engine = join(texlive, 'bin', 'windows', 'xelatex.exe');
await access(engine);
const pdf = await compilePdf(createDraft(), { engine, template });
await writeFile(join(build, 'sample.pdf'), pdf);
console.log(`XeLaTeX verified against the bundled example (${pdf.length} bytes).`);

