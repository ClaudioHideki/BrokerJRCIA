import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path) => readFileSync(new URL('../apps/web/' + path, import.meta.url), 'utf8');
it.each(['index.html','embed.html','public/legal/privacy.html','public/legal/terms.html','public/legal/data-deletion.html'])(
  'usa a identidade JRC na entrada %s', page => {
    const html=read(page);
    expect(html).toContain('name="theme-color" content="#115fb9"');
    expect(html).toContain('rel="icon" type="image/svg+xml" href="/brand/favicon-jrc.svg"');
    expect(html).toContain('rel="apple-touch-icon" href="/brand/logo-jrc-2024.png"');
  }
);
it('preserva o logo oficial e usa um ícone local independente de fontes e recursos externos',()=>{
  const logo=readFileSync(new URL('../apps/web/public/brand/logo-jrc-2024.png',import.meta.url));
  expect(createHash('sha256').update(logo).digest('hex')).toBe('a86a302527e488e2297d578c8dfc0e285a93ea0512cd663c78d933d0f8b15692');
  const icon=read('public/brand/favicon-jrc.svg');
  expect(icon).toContain('fill="#115fb9"');
  expect(icon).not.toMatch(/<script|<text|href=|url\(/i);
});
