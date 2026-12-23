/**
 * Minimal in-memory Firestore for DAO/route tests.
 *
 * Unlike chained jest mocks, queries here actually filter stored documents, so a test
 * fails if production code queries the wrong field, collection, or user path.
 *
 * Usage:
 *   jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);
 *   const db = new FakeFirestore();
 *   const dao = new FirestoreDAO(db.asFirestore());
 */
import type { Firestore } from 'firebase-admin/firestore';

export type DocData = Record<string, unknown>;
type WhereOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'array-contains';

export class FakeTimestamp {
  constructor(private readonly ms: number) {}
  static now(): FakeTimestamp { return new FakeTimestamp(Date.now()); }
  static fromDate(date: Date): FakeTimestamp { return new FakeTimestamp(date.getTime()); }
  toDate(): Date { return new Date(this.ms); }
  toMillis(): number { return this.ms; }
}

class IncrementOp { constructor(readonly by: number) {} }
class ServerTimestampOp {}
class DeleteOp {}
class ArrayUnionOp { constructor(readonly items: unknown[]) {} }

export const fakeFieldValue = {
  increment: (by: number): IncrementOp => new IncrementOp(by),
  serverTimestamp: (): ServerTimestampOp => new ServerTimestampOp(),
  delete: (): DeleteOp => new DeleteOp(),
  arrayUnion: (...items: unknown[]): ArrayUnionOp => new ArrayUnionOp(items),
};

/** Drop-in replacement for the 'firebase-admin/firestore' module. */
export const firestoreModuleMock = {
  FieldValue: fakeFieldValue,
  Timestamp: FakeTimestamp,
};

const isPlainObject = (value: unknown): value is DocData =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  && !(value instanceof FakeTimestamp) && Object.getPrototypeOf(value) === Object.prototype;

const comparable = (value: unknown): unknown => {
  if (value instanceof Date) return value.getTime();
  if (value instanceof FakeTimestamp) return value.toMillis();
  return value;
};

const getField = (data: DocData, fieldPath: string): unknown =>
  fieldPath.split('.').reduce<unknown>((acc, key) => (isPlainObject(acc) ? acc[key] : undefined), data);

const resolveValue = (current: unknown, incoming: unknown, merge: boolean): unknown => {
  if (incoming instanceof IncrementOp) return (typeof current === 'number' ? current : 0) + incoming.by;
  if (incoming instanceof ServerTimestampOp) return FakeTimestamp.now();
  if (incoming instanceof Date) return FakeTimestamp.fromDate(incoming); // Firestore stores dates as timestamps
  if (incoming instanceof ArrayUnionOp) {
    const existing = Array.isArray(current) ? current : [];
    return [...existing, ...incoming.items.filter(item => !existing.includes(item))];
  }
  if (isPlainObject(incoming)) {
    return applyFields(merge && isPlainObject(current) ? current : {}, incoming, merge);
  }
  return incoming;
};

function applyFields(base: DocData, incoming: DocData, merge: boolean): DocData {
  const result: DocData = { ...base };
  for (const [key, value] of Object.entries(incoming)) {
    if (value instanceof DeleteOp) {
      delete result[key];
    } else {
      result[key] = resolveValue(result[key], value, merge);
    }
  }
  return result;
}

function applyUpdate(base: DocData, incoming: DocData): DocData {
  const result: DocData = applyFields(base, {}, true);
  for (const [path, value] of Object.entries(incoming)) {
    const keys = path.split('.');
    let target = result;
    for (const key of keys.slice(0, -1)) {
      if (!isPlainObject(target[key])) target[key] = {};
      target[key] = { ...(target[key] as DocData) };
      target = target[key] as DocData;
    }
    const last = keys[keys.length - 1];
    if (value instanceof DeleteOp) {
      delete target[last];
    } else {
      // Like real Firestore, update() replaces a map field wholesale (use dotted paths to merge)
      target[last] = resolveValue(target[last], value, false);
    }
  }
  return result;
}

interface Filter { field: string; op: WhereOp; value: unknown }
interface Order { field: string; dir: 'asc' | 'desc' }

export class FakeDocSnapshot {
  constructor(readonly ref: FakeDocRef, private readonly stored: DocData | undefined) {}
  get id(): string { return this.ref.id; }
  get exists(): boolean { return this.stored !== undefined; }
  data(): DocData | undefined { return this.stored === undefined ? undefined : { ...this.stored }; }
  get(field: string): unknown { return this.stored === undefined ? undefined : getField(this.stored, field); }
}

export class FakeDocRef {
  constructor(private readonly db: FakeFirestore, readonly path: string) {}
  get id(): string { return this.path.split('/').pop() as string; }
  collection(name: string): FakeQuery { return new FakeQuery(this.db, `${this.path}/${name}`); }
  async get(): Promise<FakeDocSnapshot> { return new FakeDocSnapshot(this, this.db.read(this.path)); }
  async set(data: DocData, options?: { merge?: boolean }): Promise<void> { this.db.applySet(this.path, data, !!options?.merge); }
  async update(data: DocData): Promise<void> { this.db.applyUpdate(this.path, data); }
  async delete(): Promise<void> { this.db.remove(this.path); }
}

export class FakeQuery {
  constructor(
    private readonly db: FakeFirestore,
    private readonly collectionPath: string,
    private readonly filters: Filter[] = [],
    private readonly orders: Order[] = [],
    private readonly max?: number,
    private readonly isGroup = false,
  ) {}

  doc(id?: string): FakeDocRef {
    return new FakeDocRef(this.db, `${this.collectionPath}/${id ?? this.db.nextId()}`);
  }

  where(field: string, op: WhereOp, value: unknown): FakeQuery {
    return new FakeQuery(this.db, this.collectionPath, [...this.filters, { field, op, value }], this.orders, this.max, this.isGroup);
  }

  orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): FakeQuery {
    return new FakeQuery(this.db, this.collectionPath, this.filters, [...this.orders, { field, dir }], this.max, this.isGroup);
  }

  limit(n: number): FakeQuery {
    return new FakeQuery(this.db, this.collectionPath, this.filters, this.orders, n, this.isGroup);
  }

  count(): { get: () => Promise<{ data: () => { count: number } }> } {
    return { get: async () => { const count = this.run().length; return { data: () => ({ count }) }; } };
  }

  async get(): Promise<{ empty: boolean; size: number; docs: FakeDocSnapshot[] }> {
    const docs = this.run();
    return { empty: docs.length === 0, size: docs.length, docs };
  }

  private run(): FakeDocSnapshot[] {
    const matches = this.db.listDocs(this.collectionPath, this.isGroup)
      .filter(({ data }) => this.filters.every(f => FakeQuery.matches(getField(data, f.field), f)));
    for (const order of [...this.orders].reverse()) {
      matches.sort((a, b) => {
        const av = comparable(getField(a.data, order.field)) as number;
        const bv = comparable(getField(b.data, order.field)) as number;
        const diff = av < bv ? -1 : av > bv ? 1 : 0;
        return order.dir === 'desc' ? -diff : diff;
      });
    }
    const limited = this.max === undefined ? matches : matches.slice(0, this.max);
    return limited.map(({ path, data }) => new FakeDocSnapshot(new FakeDocRef(this.db, path), data));
  }

  private static matches(raw: unknown, filter: Filter): boolean {
    const value = comparable(raw);
    const target = comparable(filter.value);
    switch (filter.op) {
      case '==': return value === target;
      case '!=': return value !== undefined && value !== target;
      case '<': return value !== undefined && (value as number) < (target as number);
      case '<=': return value !== undefined && (value as number) <= (target as number);
      case '>': return value !== undefined && (value as number) > (target as number);
      case '>=': return value !== undefined && (value as number) >= (target as number);
      case 'in': return (filter.value as unknown[]).map(comparable).includes(value);
      case 'array-contains': return Array.isArray(raw) && raw.includes(filter.value);
      default: throw new Error(`Unsupported operator ${String(filter.op)}`);
    }
  }
}

type BatchOp = () => void;

export class FakeFirestore {
  private readonly docs = new Map<string, DocData>();
  private idCounter = 0;
  /** Number of batch/transaction commits, for atomicity assertions. */
  commits = 0;

  asFirestore(): Firestore { return this as unknown as Firestore; }

  nextId(): string { this.idCounter += 1; return `auto${this.idCounter}`; }

  collection(name: string): FakeQuery { return new FakeQuery(this, name); }

  collectionGroup(name: string): FakeQuery { return new FakeQuery(this, name, [], [], undefined, true); }

  doc(path: string): FakeDocRef { return new FakeDocRef(this, path); }

  /** Seed a document directly (no sentinel processing besides nested objects). */
  seed(path: string, data: DocData): void { this.docs.set(path, applyFields({}, data, false)); }

  read(path: string): DocData | undefined {
    const data = this.docs.get(path);
    return data === undefined ? undefined : { ...data };
  }

  applySet(path: string, data: DocData, merge: boolean): void {
    this.docs.set(path, applyFields(merge ? this.docs.get(path) ?? {} : {}, data, merge));
  }

  applyUpdate(path: string, data: DocData): void {
    const existing = this.docs.get(path);
    if (existing === undefined) throw new Error(`NOT_FOUND: No document to update: ${path}`);
    this.docs.set(path, applyUpdate(existing, data));
  }

  remove(path: string): void { this.docs.delete(path); }

  listDocs(collectionPath: string, isGroup: boolean): Array<{ path: string; data: DocData }> {
    const result: Array<{ path: string; data: DocData }> = [];
    for (const [path, data] of this.docs) {
      const segments = path.split('/');
      const inCollection = isGroup
        ? segments.length >= 2 && segments[segments.length - 2] === collectionPath
        : path.startsWith(`${collectionPath}/`) && segments.length === collectionPath.split('/').length + 1;
      if (inCollection) result.push({ path, data });
    }
    return result;
  }

  batch(): {
    set: (ref: FakeDocRef, data: DocData, options?: { merge?: boolean }) => void;
    update: (ref: FakeDocRef, data: DocData) => void;
    delete: (ref: FakeDocRef) => void;
    commit: () => Promise<void>;
  } {
    const ops: BatchOp[] = [];
    return {
      set: (ref, data, options) => { ops.push(() => this.applySet(ref.path, data, !!options?.merge)); },
      update: (ref, data) => { ops.push(() => this.applyUpdate(ref.path, data)); },
      delete: (ref) => { ops.push(() => this.remove(ref.path)); },
      commit: async () => {
        // Real Firestore rejects batches over 500 writes
        if (ops.length > 500) throw new Error('INVALID_ARGUMENT: maximum 500 writes allowed per request');
        this.commits += 1;
        ops.forEach(op => op());
      },
    };
  }

  async runTransaction<T>(fn: (tx: {
    get: (ref: FakeDocRef) => Promise<FakeDocSnapshot>;
    set: (ref: FakeDocRef, data: DocData, options?: { merge?: boolean }) => void;
    update: (ref: FakeDocRef, data: DocData) => void;
  }) => Promise<T>): Promise<T> {
    const ops: BatchOp[] = [];
    const result = await fn({
      get: (ref) => ref.get(),
      set: (ref, data, options) => { ops.push(() => this.applySet(ref.path, data, !!options?.merge)); },
      update: (ref, data) => { ops.push(() => this.applyUpdate(ref.path, data)); },
    });
    this.commits += 1;
    ops.forEach(op => op());
    return result;
  }
}
