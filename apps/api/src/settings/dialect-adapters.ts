export type SupportedDwhDialect = 'postgres' | 'mysql' | 'sqlite';

export interface DialectAdapter {
  label: string;
  columnsQuery: string;
  foreignKeysQuery: string | null;
  sqlPromptHint: string;
}

export const DIALECT_ADAPTERS: Record<SupportedDwhDialect, DialectAdapter> = {
  postgres: {
    label: 'PostgreSQL',
    columnsQuery: `
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position
    `,
    foreignKeysQuery: `
      SELECT
        kcu.table_name AS from_table,
        kcu.column_name AS from_column,
        ccu.table_name AS to_table,
        ccu.column_name AS to_column
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
        AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_schema = 'public'
    `,
    sqlPromptHint:
      'Target SQL dialect: PostgreSQL. Use double quotes for identifiers if needed and standard LIMIT.',
  },
  mysql: {
    label: 'MySQL / MariaDB',
    columnsQuery: `
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = DATABASE()
      ORDER BY table_name, ordinal_position
    `,
    foreignKeysQuery: `
      SELECT
        table_name AS from_table,
        column_name AS from_column,
        referenced_table_name AS to_table,
        referenced_column_name AS to_column
      FROM information_schema.key_column_usage
      WHERE table_schema = DATABASE()
        AND referenced_table_name IS NOT NULL
    `,
    sqlPromptHint:
      'Target SQL dialect: MySQL/MariaDB. Use backticks for identifiers if needed and standard LIMIT.',
  },
  sqlite: {
    label: 'SQLite',
    columnsQuery: `
      SELECT m.name AS table_name, p.name AS column_name, p.type AS data_type
      FROM sqlite_master AS m
      JOIN pragma_table_info(m.name) AS p
      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'
      ORDER BY m.name, p.cid
    `,
    foreignKeysQuery: `
      SELECT m.name AS from_table, fk."from" AS from_column, fk."table" AS to_table, fk."to" AS to_column
      FROM sqlite_master AS m
      JOIN pragma_foreign_key_list(m.name) AS fk
      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%'
    `,
    sqlPromptHint:
      'Target SQL dialect: SQLite. Use double quotes for identifiers if needed and standard LIMIT.',
  },
};

export function detectSupportedDialect(
  connectionUrl: string,
  explicitDialect?: string
): SupportedDwhDialect {
  if (explicitDialect && explicitDialect !== 'auto') {
    const norm = explicitDialect.toLowerCase();
    if (norm === 'pg' || norm === 'postgres' || norm === 'postgresql') return 'postgres';
    if (norm === 'mysql' || norm === 'mariadb') return 'mysql';
    if (norm === 'sqlite' || norm === 'sqlite3') return 'sqlite';
    throw new Error(
      `Unsupported dialect "${explicitDialect}". Supported: postgres, mysql, sqlite`
    );
  }

  const lower = connectionUrl.toLowerCase();
  if (lower.startsWith('mysql://') || lower.startsWith('mariadb://')) return 'mysql';
  if (
    lower.startsWith('sqlite://') ||
    lower.startsWith('file:') ||
    lower.endsWith('.db') ||
    lower.endsWith('.sqlite') ||
    lower.endsWith('.sqlite3')
  ) {
    return 'sqlite';
  }
  return 'postgres';
}

export function getDialectAdapter(dialect?: string): DialectAdapter {
  const key = (dialect && dialect in DIALECT_ADAPTERS
    ? dialect
    : 'postgres') as SupportedDwhDialect;
  return DIALECT_ADAPTERS[key];
}
