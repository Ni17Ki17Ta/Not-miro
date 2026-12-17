import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const version = '26.8.3';
const packageName = 'LibreOffice_' + version + '_Linux_x86-64_deb.tar.gz';
const checksum = 'e7cd3538e85818ff9dd9bb65386769fde927011242aace5a144989f4000dcabf';
const urls = [
  'https://download.documentfoundation.org/libreoffice/stable/' +
    version +
    '/deb/x86_64/' +
    packageName,
  'https://downloadarchive.documentfoundation.org/libreoffice/old/' +
    version +
    '.1/deb/x86_64/' +
    packageName.replace(version, version + '.1'),
];
const cache = fileURLToPath(new URL('../.office-runtime/', import.meta.url));
const program = join('opt', 'libreoffice26.8', 'program', 'soffice');

async function install() {
  if (process.platform !== 'linux' || process.arch !== 'x64' || process.env.LIBREOFFICE_PATH)
    return;
  if (spawnSync('soffice', ['--version'], { stdio: 'ignore', timeout: 5000 }).status === 0) return;
  if (
    await access(join(cache, version, program), constants.X_OK).then(
      () => true,
      () => false
    )
  )
    return;

  console.log('Preparing the native LibreOffice preview engine');
  await mkdir(cache, { recursive: true });
  const dir = await mkdtemp(join(cache, 'install-'));
  try {
    const tar = join(dir, packageName);
    let downloaded = false;
    for (const url of urls) {
      try {
        execFileSync(
          'curl',
          [
            '-fsSL',
            '--retry',
            '2',
            '--connect-timeout',
            '15',
            '--max-time',
            '180',
            '--output',
            tar,
            url,
          ],
          { stdio: 'inherit' }
        );
        const digest = createHash('sha256');
        for await (const chunk of createReadStream(tar)) digest.update(chunk);
        if (digest.digest('hex') !== checksum)
          throw new Error('LibreOffice archive checksum mismatch');
        downloaded = true;
        break;
      } catch (error) {
        console.warn(error.message);
      }
    }
    if (!downloaded) throw new Error('Cannot download the verified LibreOffice release');

    execFileSync('tar', [
      '-xzf',
      tar,
      '-C',
      dir,
      '--wildcards',
      '*/DEBS/*.deb',
      '--strip-components=2',
    ]);
    const root = join(dir, 'runtime');
    await mkdir(root);
    for (const file of (await readdir(dir)).filter(
      (name) => name.endsWith('.deb') && !name.includes('desktop-integration')
    )) {
      execFileSync('dpkg-deb', ['-x', join(dir, file), root]);
    }
    const { Document, Packer, Paragraph, Table, TableRow, TableCell } = await import('docx');
    const source = join(dir, 'preview-test.docx');
    const smoke = new Document({
      sections: [
        {
          children: [
            new Table({
              rows: [
                new TableRow({
                  children: [new TableCell({ children: [new Paragraph('Таблица')] })],
                }),
              ],
            }),
            new Paragraph({ text: 'Вторая страница', pageBreakBefore: true }),
          ],
        },
      ],
    });
    await writeFile(source, await Packer.toBuffer(smoke));
    execFileSync(
      join(root, program),
      [
        '-env:UserInstallation=' + pathToFileURL(join(dir, 'profile')).href,
        '--headless',
        '--convert-to',
        'pdf:writer_pdf_Export',
        '--outdir',
        dir,
        source,
      ],
      { env: { ...process.env, SAL_USE_VCLPLUGIN: 'svp' }, stdio: 'inherit', timeout: 30000 }
    );
    const smokePdf = await readFile(join(dir, 'preview-test.pdf'));
    if (smokePdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length !== 2)
      throw new Error('Preview engine did not render both test pages');
    await rename(root, join(cache, version));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

await install();
