import { describe, expect, test } from 'bun:test';
import { decryptSecret, encryptSecret, maskConnectionUrl } from './crypto';

describe('settings/crypto', () => {
  const key = 'test-encryption-key-for-mdl-studio';

  test('round-trips encrypted credentials using AES-256-GCM', () => {
    const raw = 'postgres://dwh_user:SuperSecret!@db.internal:5432/csap_dwh';
    const encrypted = encryptSecret(raw, key);
    expect(encrypted).not.toBe(raw);
    expect(encrypted).not.toContain('SuperSecret!');
    expect(encrypted.split(':').length).toBe(3);

    const decrypted = decryptSecret(encrypted, key);
    expect(decrypted).toBe(raw);
  });

  test('fails to decrypt with wrong key', () => {
    const encrypted = encryptSecret('postgres://u:p@localhost/db', key);
    expect(() => decryptSecret(encrypted, 'wrong-key')).toThrow();
  });

  test('requires non-empty encryption key', () => {
    expect(() => encryptSecret('secret', '')).toThrow('SETTINGS_ENCRYPTION_KEY');
    expect(() => decryptSecret('a:b:c', '   ')).toThrow('SETTINGS_ENCRYPTION_KEY');
  });

  test('masks password in connection URLs', () => {
    const masked = maskConnectionUrl('postgres://admin:MyP@ssw0rd@localhost:5432/dwh');
    expect(masked).not.toContain('MyP@ssw0rd');
    expect(masked).toContain('********');
    expect(masked).toContain('localhost:5432/dwh');
  });

  test('masks password via regex fallback for non-standard URLs', () => {
    const masked = maskConnectionUrl('postgres://user:secretpass@bad host/dwh');
    expect(masked).not.toContain('secretpass');
    expect(masked).toContain('********');
  });
});
