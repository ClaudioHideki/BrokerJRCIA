import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CURRENT_AUDIT_PROFILE } from '../scripts/security/audit-profile.mjs';
import {
  buildAuditSourceReference,
  generateSecurityAudit,
} from '../scripts/security/generate-security-audit.mjs';
import { TEST_SECRET_CANARIES } from '../scripts/security/secret-canaries.mjs';
import { renderAuditMarkdown } from '../scripts/security/render-markdown.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const EPOCH = CURRENT_AUDIT_PROFILE.sourceDateEpoch;
const FINGERPRINT_SECRET = 'reproducible-audit-fingerprint-test-key';
const AUDIT_GENERATION_TIMEOUT_MS = 240_000;
const temporaryDirectories = [];

async function removeOwnedDirectories(directories) {
  await Promise.all(directories.splice(0).map((directory) => {
    if (dirname(resolve(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith('jrc-audit-')) {
      throw new Error('Refusing to remove a directory outside this audit fixture');
    }
    return rm(directory, { recursive: true, force: true });
  }));
}

afterEach(() => removeOwnedDirectories(temporaryDirectories));

async function outputDirectory(owners = temporaryDirectories) {
  const directory = await mkdtemp(join(tmpdir(), 'jrc-audit-artifacts-'));
  owners.push(directory);
  return directory;
}

async function digest(path) {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

describe('artefatos reproduzíveis da auditoria de segurança', () => {
  it('mantém a referência de fonte ao versionar o próprio relatório', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'jrc-audit-source-reference-'));
    temporaryDirectories.push(directory);
    await mkdir(resolve(directory, 'apps/api/src'), { recursive: true });
    await mkdir(resolve(directory, CURRENT_AUDIT_PROFILE.outputDirectory), { recursive: true });
    await writeFile(resolve(directory, 'apps/api/src/app.ts'), 'export const app = true;\n');
    execFileSync('git', ['init', '--quiet'], { cwd: directory });
    execFileSync('git', ['config', 'user.email', 'audit@example.test'], { cwd: directory });
    execFileSync('git', ['config', 'user.name', 'Audit Test'], { cwd: directory });
    execFileSync('git', ['add', '.'], { cwd: directory });
    execFileSync('git', ['commit', '--quiet', '-m', 'runtime'], { cwd: directory });

    const beforeReport = buildAuditSourceReference({ rootDirectory: directory });
    await writeFile(
      resolve(directory, CURRENT_AUDIT_PROFILE.outputDirectory, 'relatorio-auditoria-seguranca.md'),
      '# relatório\n',
    );
    execFileSync('git', ['add', '.'], { cwd: directory });
    execFileSync('git', ['commit', '--quiet', '-m', 'audit report'], { cwd: directory });
    const afterReportCommit = buildAuditSourceReference({ rootDirectory: directory });

    expect(afterReportCommit).toBe(beforeReport);
    await writeFile(resolve(directory, 'apps/api/src/app.ts'), 'export const app = false;\n');
    expect(buildAuditSourceReference({ rootDirectory: directory })).not.toBe(beforeReport);
  }, 15_000);

  it('produz a mesma referência em checkout Git e pacote verificado por manifesto', async () => {
    const checkout = await mkdtemp(join(tmpdir(), 'jrc-audit-checkout-'));
    const packaged = await mkdtemp(join(tmpdir(), 'jrc-audit-package-'));
    temporaryDirectories.push(checkout, packaged);
    await mkdir(resolve(checkout, 'apps/api/src'), { recursive: true });
    await mkdir(resolve(checkout, 'docs/api'), { recursive: true });
    await writeFile(resolve(checkout, 'apps/api/src/app.ts'), 'export const app = true;\n');
    await writeFile(resolve(checkout, 'docs/api/openapi.json'), '{}\n');
    execFileSync('git', ['init', '--quiet'], { cwd: checkout });
    execFileSync('git', ['add', '.'], { cwd: checkout });
    const gitReference = buildAuditSourceReference({ rootDirectory: checkout });

    await cp(resolve(checkout, 'apps'), resolve(packaged, 'apps'), { recursive: true });
    await cp(resolve(checkout, 'docs'), resolve(packaged, 'docs'), { recursive: true });
    const entries = ['apps/api/src/app.ts', 'docs/api/openapi.json'];
    const manifest = [];
    for (const path of entries) {
      manifest.push(`${createHash('sha256').update(await readFile(resolve(packaged, path))).digest('hex').toUpperCase()}  ${path}`);
    }
    await writeFile(resolve(packaged, 'MANIFESTO_ARQUIVOS_SHA256.txt'), `${manifest.join('\n')}\n`);

    expect(buildAuditSourceReference({ rootDirectory: packaged })).toBe(gitReference);
    await writeFile(resolve(packaged, entries[0]), 'export const app = false;\n');
    expect(() => buildAuditSourceReference({ rootDirectory: packaged })).toThrow(/checksum mismatch/iu);
  });

  describe('artefatos completos compartilhados', () => {
    const sharedDirectories = [];
    let artifacts;

    // The same real repository/history, scans and PDF pipeline run twice.
    // Sharing their immutable results removes two duplicate full scans from
    // the layout/canary checks. On hosted runners, two generations exceeded
    // 300s in runs 52548114536 and 52549529448. Use the same bounded time
    // per generation as the standalone raster verification test.
    beforeAll(async () => {
      const first = await outputDirectory(sharedDirectories);
      const second = await outputDirectory(sharedDirectories);
      const source = JSON.parse(await readFile(resolve(ROOT, 'docs/security/phase-1-increment-2/findings.json'), 'utf8'));
      source.findings.push({ ...source.findings[0], id: 'JRC-SEC-999', severity: 'HIGH', status: 'OPEN', title: 'Achado sintético aberto' });
      source.findings.push({ ...source.findings[0], id: 'JRC-SEC-299', status: 'NOT_APPLICABLE', title: 'Controle sintético não aplicável' });
      const result = await generateSecurityAudit({ rootDirectory: ROOT, outputDirectory: first, sourceDateEpoch: EPOCH, fingerprintSecret: FINGERPRINT_SECRET, auditData: source });
      await generateSecurityAudit({ rootDirectory: ROOT, outputDirectory: second, sourceDateEpoch: EPOCH, fingerprintSecret: FINGERPRINT_SECRET, auditData: source });
      artifacts = { first, second, result };
    }, 2 * AUDIT_GENERATION_TIMEOUT_MS);

    afterAll(() => removeOwnedDirectories(sharedDirectories));

    it('gera duas vezes os mesmos JSON, Markdown, issues e PDF', async () => {
      const { first, second } = artifacts;

      for (const path of [
        'findings.json', 'route-inventory.json', 'secret-scan-summary.json',
        'relatorio-auditoria-seguranca.md', 'relatorio-auditoria-seguranca.pdf',
        'issues/001-jrc-sec-201.md', 'issues/002-jrc-sec-999.md',
        'issues/003-jrc-sec-299.md', 'pdf-verification.json',
      ]) {
        expect(await digest(resolve(first, path)), path).toBe(await digest(resolve(second, path)));
      }
      const markdown = await readFile(resolve(first, 'relatorio-auditoria-seguranca.md'), 'utf8');
      expect(markdown.split('## Pontos fracos')[1].split('## Tabela de achados')[0]).not.toContain('JRC-SEC-299');
      expect(markdown.split('## Tabela de achados')[1].split('## Prioridades')[0]).toContain('JRC-SEC-299');
    }, 90_000);

    it('preserva o layout, a paleta e todas as seções obrigatórias', async () => {
      const { first: directory, result } = artifacts;
      const markdown = await readFile(resolve(directory, 'relatorio-auditoria-seguranca.md'), 'utf8');
      const pdf = await readFile(resolve(directory, 'relatorio-auditoria-seguranca.pdf'));
      const verification = JSON.parse(await readFile(resolve(directory, 'pdf-verification.json'), 'utf8'));

      expect(markdown).toContain('# Relatório de Auditoria de Segurança — JRC WhatsApp Broker');
      expect(markdown).toContain('Incremento: 2 — Console web operacional JRC');
      expect(markdown).toMatch(/Referência da fonte: `sha256:[a-f0-9]{64}`/u);
      expect(markdown).not.toContain('- Commit:');
      for (const section of ['Resumo executivo', 'Escopo e nota metodológica', 'Distribuição por severidade', 'Pontos fortes', 'Pontos fracos', 'Tabela de achados', 'Prioridades', 'Inventário de rotas', 'Issues completas']) {
        expect(markdown).toContain(section);
      }
      expect(markdown).toContain('--- ISSUE 1 ---');
      expect(markdown).toContain('--- FIM ISSUE 1 ---');
      expect(verification).toMatchObject({
        pageCount: result.pageCount,
        chromePages: Array.from({ length: result.pageCount - 1 }, (_, index) => index + 2),
        minimumRasterDpi: 150,
        pageSize: 'A4',
        marginMillimeters: 18,
        headerFromPage: 2,
        palette: {
          CRITICAL: '#B91C1C', HIGH: '#EA580C', MEDIUM: '#D97706', LOW: '#2563EB',
          STRENGTH: '#059669', INFO: '#475569', BACKGROUND: '#F8FAFC',
        },
        headerText: 'JRC WhatsApp Broker | Auditoria de Segurança — Incremento 2',
      });
      expect(result.pageCount).toBeGreaterThanOrEqual(5);
      expect(pdf.toString('latin1').match(/\/Type \/Page\b/gu)).toHaveLength(result.pageCount);
      expect(pdf.toString('latin1')).toContain('/MediaBox [0 0 595.28 841.89]');
    }, 30_000);

    it('não inclui nenhum valor-canário nos artefatos e gera mesmo com finding HIGH aberto', async () => {
      const { first: directory } = artifacts;
      const generated = JSON.parse(await readFile(resolve(directory, 'findings.json'), 'utf8'));
      expect(generated.findings).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'JRC-SEC-999', severity: 'HIGH', status: 'OPEN' }),
        expect.objectContaining({ id: 'JRC-SEC-299', status: 'NOT_APPLICABLE' }),
      ]));

      const secondIssue = await readFile(resolve(directory, 'issues/002-jrc-sec-999.md'), 'utf8');
      expect(secondIssue).toContain('--- ISSUE 2 ---');
      expect(secondIssue).toContain('--- FIM ISSUE 2 ---');
      expect(secondIssue).not.toContain('--- ISSUE 1 ---');
      expect(secondIssue).not.toContain('--- FIM ISSUE 1 ---');

      for (const path of ['findings.json', 'secret-scan-summary.json', 'relatorio-auditoria-seguranca.md', 'relatorio-auditoria-seguranca.pdf']) {
        const content = await readFile(resolve(directory, path));
        for (const canary of Object.values(TEST_SECRET_CANARIES)) {
          expect(content.includes(Buffer.from(canary)), `${path} contém canário`).toBe(false);
        }
      }
    }, 30_000);
  });

  it('não apresenta findings não aplicáveis como pontos fracos', async () => {
    const source = JSON.parse(await readFile(resolve(ROOT, 'docs/security/phase-1-increment-2/findings.json'), 'utf8'));
    source.findings.push({
      ...source.findings[0],
      id: 'JRC-SEC-298',
      title: 'Controle sintético aplicável',
      status: 'OPEN',
    });
    source.findings.push({
      ...source.findings[0],
      id: 'JRC-SEC-299',
      title: 'Controle sintético não aplicável',
      status: 'NOT_APPLICABLE',
    });
    // This assertion is a rendering contract. The preceding tests retain the
    // complete history scan, generation, canary checks and PDF integration.
    const markdown = renderAuditMarkdown({
      auditData: source,
      routeInventory: [],
      sourceReference: 'synthetic-rendering-contract',
      referenceDate: new Date(EPOCH * 1000).toISOString().slice(0, 10),
      scanSummary: { scans: [] },
      profile: CURRENT_AUDIT_PROFILE,
    });
    const weakSection = markdown.split('## Pontos fracos')[1].split('## Tabela de achados')[0];
    expect(weakSection).toContain('JRC-SEC-298');
    expect(weakSection).not.toContain('JRC-SEC-299');
    expect(markdown.split('## Tabela de achados')[1].split('## Prioridades')[0]).toContain('JRC-SEC-299');
  }, 30_000);
});
