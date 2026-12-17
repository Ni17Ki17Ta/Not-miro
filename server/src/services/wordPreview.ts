import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { checkOfficeArchive } from './ooxml.js';
import { BoardError } from './boards.js';
import { logger } from '../logger.js';

const run = promisify(execFile);
const bundled = fileURLToPath(
  new URL('../../.office-runtime/26.8.3/opt/libreoffice26.8/program/soffice', import.meta.url)
);
const windows = join(
  process.env.ProgramFiles || 'C:/Program Files',
  'LibreOffice',
  'program',
  'soffice.com'
);
const systemOffice =
  process.platform === 'win32'
    ? windows
    : process.platform === 'darwin'
      ? '/Applications/LibreOffice.app/Contents/MacOS/soffice'
      : 'soffice';
const profileSettings = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
    <prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop>
  </item>
  <item oor:path="/org.openoffice.Office.Writer/Content/Update">
    <prop oor:name="Link" oor:op="fuse"><value>0</value></prop>
  </item>
</oor:items>`;
let active: { assetId: string; pdf: Promise<Buffer> } | undefined;

export function convertWordPreview(assetId: string, input: Uint8Array): Promise<Buffer> {
  if (active?.assetId === assetId) return active.pdf;
  if (active)
    throw new BoardError(
      'WORD_BUSY',
      'Сейчас обрабатывается другой документ. Повторите попытку.',
      429
    );
  try {
    checkOfficeArchive(input);
  } catch (error) {
    throw new BoardError(
      'WORD_INVALID',
      error instanceof Error ? error.message : 'Документ повреждён',
      422
    );
  }
  const pdf = convert(input).finally(() => {
    active = undefined;
  });
  active = { assetId, pdf };
  return pdf;
}

async function convert(content: Uint8Array) {
  const dir = await mkdtemp(join(tmpdir(), 'not-miro-word-'));
  try {
    const executable =
      process.env.LIBREOFFICE_PATH || (existsSync(bundled) ? bundled : systemOffice);
    const profile = join(dir, 'profile');
    const source = join(dir, 'document.docx');
    const output = join(dir, 'document.pdf');
    await mkdir(join(profile, 'user'), { recursive: true });
    await Promise.all([
      writeFile(join(profile, 'user', 'registrymodifications.xcu'), profileSettings),
      writeFile(source, content),
    ]);
    const system = [
      'PATH',
      'Path',
      'SYSTEMROOT',
      'SystemRoot',
      'WINDIR',
      'USERPROFILE',
      'LANG',
      'LC_ALL',
    ];
    const env = Object.fromEntries(
      system.flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : []))
    );
    await run(
      executable,
      [
        '-env:UserInstallation=' + pathToFileURL(profile).href,
        '--headless',
        '--norestore',
        '--convert-to',
        'pdf:writer_pdf_Export',
        '--outdir',
        dir,
        source,
      ],
      {
        timeout: 45000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        env: { ...env, HOME: dir, TMP: dir, TEMP: dir, TMPDIR: dir, SAL_USE_VCLPLUGIN: 'svp' },
      }
    );
    if ((await stat(output)).size > 32 * 1024 * 1024) throw new Error('Converted PDF too large');
    const pdf = await readFile(output);
    if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Unexpected converted document');
    return pdf;
  } catch (error) {
    logger.warn({ error }, 'Cannot render a Word preview');
    if (
      (error as NodeJS.ErrnoException).code === 'ENOENT' &&
      'syscall' in (error as object) &&
      String((error as NodeJS.ErrnoException).syscall).startsWith('spawn')
    )
      throw new BoardError('WORD_UNAVAILABLE', 'Модуль предпросмотра Word недоступен', 503);
    throw new BoardError(
      'WORD_PREVIEW_FAILED',
      'Не удалось подготовить превью Word. Проверьте, что документ открывается без пароля.',
      422
    );
  } finally {
    await rm(dir, { recursive: true, force: true }).catch((error) =>
      logger.warn({ error }, 'Cannot clean up local Word preview')
    );
  }
}
