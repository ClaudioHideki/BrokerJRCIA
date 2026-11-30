import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const text = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

describe('release hardening', () => {
  it('publishes the Grupo candidate from the CI commit only after verification and explicit release intent', async () => {
    const workflow = await text('.github/workflows/ci.yml');
    const job = workflow.split('\n  publish-human-inbox-candidate:')[1];
    expect(job).toBeDefined();
    expect(job).toContain('needs: [verify, schema-0098-compat]');
    expect(workflow).toContain('uses: ./.github/workflows/schema-0098-compat.yml');
    expect(job).toContain("github.event_name == 'push'");
    expect(job).toContain("github.repository == 'ClaudioHideki/BrokerJRCIA'");
    expect(job).toContain("github.ref == 'refs/heads/codex/grupos-entrada-por-numero'");
    expect(job).toContain("startsWith(github.event.head_commit.message, '[release-grupo-jrc] ')");
    expect(job).toContain('uses: ./.github/workflows/images.yml');
    expect(job).toContain('include_recovery: false');
  });

  it.each(['.github/workflows/ci.yml', '.github/workflows/images.yml', '.github/workflows/schema-0098-compat.yml'])('%s pins actions and service images', async path => {
    const source = await text(path);
    for (const line of source.split(/\r?\n/).filter(line => /\buses:\s*/.test(line))) {
      // Local reusable workflows run from the caller's exact commit.
      const localWorkflows = ['uses: ./.github/workflows/images.yml', 'uses: ./.github/workflows/schema-0098-compat.yml'];
      if (path === '.github/workflows/ci.yml' && localWorkflows.includes(line.trim())) continue;
      expect(line, `movable action reference in ${path}`).toMatch(/uses:\s*[^@\s]+@[a-f0-9]{40}(?:\s*#.*)?$/);
    }
    for (const line of source.split(/\r?\n/).filter(line => /^\s+image:\s*(?:postgres|redis):/.test(line))) {
      expect(line, `movable service image in ${path}`).toMatch(/@sha256:[a-f0-9]{64}$/);
    }
  });

  it('publishes attestations and signs only explicitly approved image digests', async () => {
    const source = await text('.github/workflows/images.yml');
    expect(source).toContain('component:');
    expect(source).toContain("inputs.component == 'all' || inputs.component == 'api'");
    expect(source).toContain("inputs.component == 'all' || inputs.component == 'web'");
    expect(source).toContain('sbom: true');
    expect(source).toContain('provenance: mode=max');
    expect(source).toContain('cosign sign --yes "$IMAGE_BASE-api@${{ steps.api.outputs.digest }}"');
    expect(source).toContain('cosign sign --yes "$IMAGE_BASE-web@${{ steps.web.outputs.digest }}"');
    expect(source.match(/if: \$\{\{ inputs\.publish \}\}/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('uses digest-only application promotion and strong platform authentication in Dokploy', async () => {
    const [compose, environment] = await Promise.all([
      text('infra/dokploy/compose.yaml'), text('infra/dokploy/.env.example'),
    ]);
    expect(compose).toContain('image: ${JRC_API_IMAGE:?required}');
    expect(compose).toContain('image: ${JRC_WEB_IMAGE:?required}');
    expect(compose).toContain('PLATFORM_LOGIN_MODE: ${PLATFORM_LOGIN_MODE:-password_totp}');
    expect(environment).toContain('JRC_API_IMAGE=ghcr.io/claudiohideki/brokerjrcia-api@sha256:replace');
    expect(environment).toContain('JRC_WEB_IMAGE=ghcr.io/claudiohideki/brokerjrcia-web@sha256:replace');
    expect(environment).toContain('PLATFORM_LOGIN_MODE=password_totp');
  });

  it('retains only the sanitized image receipt even though its directory is hidden', async () => {
    const source = await text('.github/workflows/images.yml');
    const receiptUpload = source.split('- name: Retain sanitized image evidence')[1];
    expect(receiptUpload).toContain('path: .sessions/image-release.json');
    expect(receiptUpload).toContain('include-hidden-files: true');
    expect(receiptUpload).toContain('if-no-files-found: error');
  });
});
