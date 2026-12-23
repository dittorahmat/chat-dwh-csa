import { describe, expect, test } from 'bun:test';
import {
  DIALECT_ADAPTERS,
  detectSupportedDialect,
  getDialectAdapter,
} from './dialect-adapters';

describe('settings/dialect-adapters', () => {
  test('auto-detects postgres, mysql, and sqlite from connection URL', () => {
    expect(detectSupportedDialect('postgresql://u:p@host/db')).toBe('postgres');
    expect(detectSupportedDialect('mysql://u:p@host/db')).toBe('mysql');
    expect(detectSupportedDialect('mariadb://u:p@host/db')).toBe('mysql');
    expect(detectSupportedDialect('sqlite://./data.db')).toBe('sqlite');
    expect(detectSupportedDialect('file:local.sqlite')).toBe('sqlite');
  });

  test('honors explicit dialect override and ignores "auto"', () => {
    expect(detectSupportedDialect('postgres://u:p@host/db', 'auto')).toBe('postgres');
    expect(detectSupportedDialect('unknown://host/db', 'mysql')).toBe('mysql');
    expect(() => detectSupportedDialect('postgres://u:p@host/db', 'oracle')).toThrow(
      'Unsupported dialect'
    );
  });

  test('every adapter provides columnsQuery, foreignKeysQuery, and sqlPromptHint', () => {
    for (const [key, adapter] of Object.entries(DIALECT_ADAPTERS)) {
      expect(adapter.label.length).toBeGreaterThan(0);
      expect(adapter.columnsQuery).toContain('table_name');
      expect(adapter.columnsQuery).toContain('column_name');
      expect(adapter.foreignKeysQuery).toBeTruthy();
      expect(adapter.sqlPromptHint.toLowerCase()).toContain(key === 'mysql' ? 'mysql' : key);
    }
    expect(getDialectAdapter('unknown').label).toBe('PostgreSQL');
  });
});
