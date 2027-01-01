import { and, desc, eq } from "drizzle-orm";
import type { AppDb } from "../db/app-db";
import { ragChunks, ragDocuments } from "../db/schema";

export interface RagDocumentSummary {
  id: string;
  title: string;
  filename: string;
  chunkCount: number;
  createdAt: Date;
}

export interface RagSourceCitation {
  documentId: string;
  title: string;
  filename: string;
  chunkIndex: number;
  snippet: string;
  score: number;
}

export function chunkText(
  rawText: string,
  chunkSize = 800,
  overlap = 120,
): string[] {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];
  if (cleaned.length <= chunkSize) return [cleaned];

  const chunks: string[] = [];
  const step = Math.max(1, chunkSize - overlap);
  let start = 0;

  while (start < cleaned.length) {
    const end = Math.min(cleaned.length, start + chunkSize);
    const slice = cleaned.slice(start, end).trim();
    if (slice) {
      chunks.push(slice);
    }
    if (end >= cleaned.length) break;
    start += step;
  }

  return chunks;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/**
 * Lightweight BM25 keyword scorer compatible with Bun & Cloudflare Workers.
 */
export function rankChunksBm25(
  query: string,
  chunks: Array<{
    documentId: string;
    title: string;
    filename: string;
    chunkIndex: number;
    content: string;
  }>,
  topK = 5,
): RagSourceCitation[] {
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0 || chunks.length === 0) return [];

  const docs = chunks.map((c) => {
    const terms = tokenize(c.content);
    const tf = new Map<string, number>();
    for (const term of terms) {
      tf.set(term, (tf.get(term) ?? 0) + 1);
    }
    return { ...c, terms, tf, len: terms.length };
  });

  const avgDl = docs.reduce((sum, d) => sum + d.len, 0) / Math.max(1, docs.length);
  const k1 = 1.5;
  const b = 0.75;
  const n = docs.length;

  const df = new Map<string, number>();
  for (const term of new Set(queryTerms)) {
    let count = 0;
    for (const doc of docs) {
      if (doc.tf.has(term)) count += 1;
    }
    df.set(term, count);
  }

  const scored: RagSourceCitation[] = [];
  for (const doc of docs) {
    let score = 0;
    for (const term of queryTerms) {
      const freq = doc.tf.get(term) ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log((n - docFreq + 0.5) / (docFreq + 0.5) + 1);
      const denom = freq + k1 * (1 - b + b * (doc.len / Math.max(1, avgDl)));
      score += idf * ((freq * (k1 + 1)) / denom);
    }
    if (score > 0) {
      scored.push({
        documentId: doc.documentId,
        title: doc.title,
        filename: doc.filename,
        chunkIndex: doc.chunkIndex,
        snippet: doc.content.slice(0, 400),
        score: Number(score.toFixed(4)),
      });
    }
  }

  return scored.sort((a, bScore) => bScore.score - a.score).slice(0, topK);
}

export async function listUserDocuments(
  appDb: AppDb,
  userId: string,
): Promise<RagDocumentSummary[]> {
  const rows = await appDb.db
    .select({
      id: ragDocuments.id,
      title: ragDocuments.title,
      filename: ragDocuments.filename,
      chunkCount: ragDocuments.chunkCount,
      createdAt: ragDocuments.createdAt,
    })
    .from(ragDocuments)
    .where(eq(ragDocuments.userId, userId))
    .orderBy(desc(ragDocuments.createdAt));

  return rows;
}

export async function createUserDocument(
  appDb: AppDb,
  userId: string,
  input: { title: string; filename: string; text: string },
): Promise<RagDocumentSummary> {
  const chunks = chunkText(input.text);
  const now = new Date();
  const docId = crypto.randomUUID();

  await appDb.db.insert(ragDocuments).values({
    id: docId,
    userId,
    title: input.title.trim().slice(0, 200),
    filename: input.filename.trim().slice(0, 200),
    chunkCount: chunks.length,
    createdAt: now,
  });

  if (chunks.length > 0) {
    await appDb.db.insert(ragChunks).values(
      chunks.map((content, chunkIndex) => ({
        id: crypto.randomUUID(),
        documentId: docId,
        userId,
        chunkIndex,
        content,
        createdAt: now,
      })),
    );
  }

  return {
    id: docId,
    title: input.title.trim().slice(0, 200),
    filename: input.filename.trim().slice(0, 200),
    chunkCount: chunks.length,
    createdAt: now,
  };
}

export async function deleteUserDocument(
  appDb: AppDb,
  userId: string,
  documentId: string,
): Promise<boolean> {
  const [deleted] = await appDb.db
    .delete(ragDocuments)
    .where(and(eq(ragDocuments.id, documentId), eq(ragDocuments.userId, userId)))
    .returning({ id: ragDocuments.id });
  return Boolean(deleted);
}

export async function retrieveUserChunks(
  appDb: AppDb,
  userId: string,
  query: string,
  topK = 5,
): Promise<RagSourceCitation[]> {
  const docs = await listUserDocuments(appDb, userId);
  if (docs.length === 0) return [];
  const docMap = new Map(docs.map((d) => [d.id, d]));

  const rows = await appDb.db
    .select({
      documentId: ragChunks.documentId,
      chunkIndex: ragChunks.chunkIndex,
      content: ragChunks.content,
    })
    .from(ragChunks)
    .where(eq(ragChunks.userId, userId));

  const enriched = rows
    .map((r) => {
      const doc = docMap.get(r.documentId);
      if (!doc) return null;
      return {
        documentId: r.documentId,
        title: doc.title,
        filename: doc.filename,
        chunkIndex: r.chunkIndex,
        content: r.content,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return rankChunksBm25(query, enriched, topK);
}
