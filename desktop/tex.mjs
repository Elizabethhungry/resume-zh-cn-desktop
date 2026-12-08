import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { checkedUrl, normalizeDraft, sections, visibleFields } from './model.mjs';

const replacements = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '#': '\\#', '$': '\\$', '%': '\\%',
  '&': '\\&', '_': '\\_', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};

function escapeTex(value = '') {
  return value.trim().replace(/[\\{}#$%&_~^]/g, char => replacements[char]).replace(/\s+/g, ' ');
}

function linked(value, scheme) {
  const label = escapeTex(value);
  const url = checkedUrl(value.trim(), scheme);
  return url ? `\\href{${url.replace(/[%&#_$]/g, char => `\\${char}`)}}{${label}}` : label;
}

const joinParts = (items, separator) => items.filter(Boolean).join(separator);

function list(items, compact = false) {
  return [compact ? '\\begin{itemize}[parsep=0.5ex]' : '\\begin{itemize}',
    ...items.map(item => `\\item ${item}`), '\\end{itemize}'].join('\n');
}

export function renderTex(value) {
  const draft = normalizeDraft(value);
  const contact = visibleFields(draft.contact, draft.hiddenContactFields);
  const icons = { education: '\\faGraduationCap', experience: '\\faUsers', skills: '\\faCogs', awards: '\\faHeartO', other: '\\faInfo' };
  const contactLine = joinParts([
    contact.email.trim() && `\\faEnvelope\\ ${linked(contact.email, 'mailto')}`,
    contact.phone.trim() && `\\phone{${escapeTex(contact.phone)}}`,
    contact.linkedin.trim() && `\\faLinkedin\\ ${linked(contact.linkedin, 'https')}`,
  ], ' \\textperiodcentered\\ ');

  const body = draft.sections.filter(section => !section.hidden).flatMap(section => {
    const rows = section.items.map(row => visibleFields(row, row.hiddenFields))
      .filter(row => Object.keys(sections[section.id].fields).some(key => row[key].trim()));
    if (!rows.length) return [];
    const title = escapeTex(section.title) || sections[section.id].title;
    const content = rows.map(row => {
      const detail = escapeTex(row.detail);
      if (section.id === 'skills' || section.id === 'other') return detail;
      const heading = escapeTex(row.title);
      const date = escapeTex(row.date);
      if (section.id === 'awards') {
        return `\\datedline{${joinParts([heading && `\\textit{${heading}}`, detail], ', ')}}{${date}}`;
      }
      const location = escapeTex(row.location);
      const label = joinParts([heading && `\\textbf{${heading}}`, location], ', ');
      const subheading = label || date ? `\\datedsubsection{${label}}{${date}}` : '';
      const role = escapeTex(row.role);
      if (section.id === 'education') return joinParts([subheading, joinParts([role && `\\textit{${role}}`, detail], ' \\ ')], '\n');
      const context = escapeTex(row.context);
      const bullets = row.bullets.split('\n').map(escapeTex).filter(Boolean);
      const narrative = joinParts([detail, bullets.length && list(bullets)], '\n');
      return joinParts([subheading, (role || context) && `\\role{${role}}{${context}}`, narrative &&
        (context && !row.location.trim() ? `\\begin{onehalfspacing}\n${narrative}\n\\end{onehalfspacing}` : narrative)], '\n');
    });
    return [`\\section{${icons[section.id]}\\  ${title}}`,
      section.id === 'skills' || section.id === 'other' ? list(content, true) : content.join('\n\n')];
  });

  return [
    '\\documentclass{resume}', '\\usepackage{NotoSerifCJKsc_external}', '\\usepackage{linespacing_fix}',
    '\\begin{document}', '\\pagenumbering{gobble}',
    contact.name.trim() && `\\name{${escapeTex(contact.name)}}`, contactLine && `\\basicInfo{${contactLine}}`,
    ...(body.length || contact.name.trim() || contactLine ? body : ['\\null']), '\\end{document}', '',
  ].filter(line => typeof line === 'string').join('\n');
}

const execute = promisify(execFile);

export async function compilePdf(draft, { engine, template }) {
  const work = await mkdtemp(join(tmpdir(), 'resume-zh-'));
  try {
    await writeFile(join(work, 'resume-input.tex'), renderTex(draft), 'utf8');
    const bin = dirname(engine);
    const texRoot = relative(template, join(bin, '..', '..')).replaceAll('\\', '/');
    // Relative search paths and direct process launches also work in Chinese installation paths.
    const options = {
      cwd: template,
      env: { ...process.env, TEXMFROOT: texRoot, TEXMFCNF: `${texRoot};${texRoot}/texmf-dist/web2c`,
        openin_any: 'p', openout_any: 'p' },
      timeout: 45_000,
      maxBuffer: 512 * 1024,
      windowsHide: true,
      encoding: 'utf8',
    };
    await execute(engine, ['-no-shell-escape', '-no-mktex=fmt', '-no-pdf', '-halt-on-error', '-interaction=nonstopmode',
      '-output-directory=' + work, 'resume-input.tex'], options);
    const output = join(work, 'resume-input.pdf');
    await execute(join(bin, 'xdvipdfmx.exe'), ['-q', '-o', output, join(work, 'resume-input.xdv')], options);
    const pdf = await readFile(output);
    if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('生成的文件不是 PDF。');
    return pdf;
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
