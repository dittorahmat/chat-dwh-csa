import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROUTES_DIR = import.meta.dir;

const FORBIDDEN_ROUTE_IMPORTS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /from\s+['"][^'"]*settings\/crypto['"]/,
    reason: 'Use apps/api/src/settings/dwh-connection.ts instead of importing crypto directly in routes',
  },
  {
    pattern: /from\s+['"]@neondatabase\/serverless['"]/,
    reason: 'Keep Neon driver creation inside apps/api/src/settings/dwh-connection.ts',
  },
  {
    pattern: /from\s+['"]pg['"]/,
    reason: 'Keep pg driver creation inside apps/api/src/settings/dwh-connection.ts',
  },
  {
    pattern: /from\s+['"]drizzle-orm['"]/,
    reason: 'Keep Drizzle queries inside store/settings modules instead of route handlers',
  },
  {
    pattern: /from\s+['"][^'"]*db\/schema['"]/,
    reason: 'Keep App DB schema access inside store/settings modules instead of route handlers',
  },
];

describe('API route architectural seams', () => {
  const routeFiles = readdirSync(ROUTES_DIR).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts')
  );

  for (const file of routeFiles) {
    test(`${file} stays thin and respects architectural seams`, () => {
      const content = readFileSync(join(ROUTES_DIR, file), 'utf8');
      for (const rule of FORBIDDEN_ROUTE_IMPORTS) {
        expect(rule.pattern.test(content), `${file}: ${rule.reason}`).toBe(false);
      }
    });
  }
});
