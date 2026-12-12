export const MAX_DRAFTS_PER_USER = 20;

export type DraftResumeStep = "memo" | "share";

export interface PinDraft {
  id: string;
  ownerKey: string;
  origBlob: Blob;
  thumbBlob: Blob;
  caption: string;
  coords: { lat: number; lng: number };
  isPublic: boolean;
  selectedGroupIds: string[];
  lastStep: DraftResumeStep;
  dailyTopic: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavePinDraftInput {
  id?: string;
  ownerKey: string;
  origBlob: Blob;
  thumbBlob: Blob;
  caption: string;
  coords: { lat: number; lng: number };
  isPublic: boolean;
  selectedGroupIds: string[];
  lastStep: DraftResumeStep;
  dailyTopic: string;
  createdAt?: string;
}

interface StoredPinDraftRecord {
  id: string;
  ownerKey: string;
  origBuffer?: ArrayBuffer;
  origType?: string;
  thumbBuffer?: ArrayBuffer;
  thumbType?: string;
  origBlob?: Blob;
  thumbBlob?: Blob;
  caption: string;
  coords: { lat: number; lng: number };
  isPublic: boolean;
  selectedGroupIds: string[];
  lastStep: DraftResumeStep;
  dailyTopic: string;
  createdAt: string;
  updatedAt: string;
}

const DB_NAME = "fieldwork-pin-drafts";
const DB_VERSION = 1;
const STORE_NAME = "drafts";
const OWNER_INDEX_NAME = "by_owner";

const QUOTA_EXCEEDED_ERROR_MESSAGE =
  "端末の空き容量が不足しているため下書きを保存できませんでした。不要な下書きを削除してから再度お試しください。";

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return (
    name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED"
  );
}

function openDraftsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error("この環境では端末内ストレージ（IndexedDB）を利用できません。"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      let store: IDBObjectStore;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
      } else {
        store = request.transaction!.objectStore(STORE_NAME);
      }
      if (!store.indexNames.contains(OWNER_INDEX_NAME)) {
        store.createIndex(OWNER_INDEX_NAME, "ownerKey", { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };

    request.onerror = () => {
      reject(
        request.error ?? new Error("下書きデータベースの初期化に失敗しました。")
      );
    };
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("データベース操作に失敗しました。"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error ?? new Error("データベースの保存が中断されました。"));
    tx.onerror = () =>
      reject(tx.error ?? new Error("データベースの書き込みに失敗しました。"));
  });
}

function restoreBlob(
  buffer: ArrayBuffer | undefined,
  type: string | undefined,
  legacyBlob: Blob | undefined
): Blob | null {
  if (buffer instanceof ArrayBuffer) {
    return new Blob([buffer], { type: type || "image/webp" });
  }
  if (legacyBlob instanceof Blob) {
    return legacyBlob;
  }
  return null;
}

function toPinDraft(record: StoredPinDraftRecord): PinDraft | null {
  const origBlob = restoreBlob(
    record.origBuffer,
    record.origType,
    record.origBlob
  );
  const thumbBlob = restoreBlob(
    record.thumbBuffer,
    record.thumbType,
    record.thumbBlob
  );
  if (!origBlob || !thumbBlob) return null;

  return {
    id: record.id,
    ownerKey: record.ownerKey,
    origBlob,
    thumbBlob,
    caption: record.caption,
    coords: {
      lat: record.coords.lat,
      lng: record.coords.lng,
    },
    isPublic: Boolean(record.isPublic),
    selectedGroupIds: Array.isArray(record.selectedGroupIds)
      ? [...record.selectedGroupIds]
      : [],
    lastStep: record.lastStep === "share" ? "share" : "memo",
    dailyTopic: record.dailyTopic,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export async function listPinDrafts(ownerKey: string): Promise<PinDraft[]> {
  if (!ownerKey || !isIndexedDbAvailable()) return [];

  const db = await openDraftsDb();
  try {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index(OWNER_INDEX_NAME);
    const records = (await requestToPromise(
      index.getAll(IDBKeyRange.only(ownerKey))
    )) as StoredPinDraftRecord[];

    const drafts = records
      .map(toPinDraft)
      .filter((item): item is PinDraft => item !== null);

    drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return drafts;
  } finally {
    db.close();
  }
}

export async function savePinDraft(
  input: SavePinDraftInput
): Promise<PinDraft> {
  if (!isIndexedDbAvailable()) {
    throw new Error(
      "このブラウザ環境では端末内への下書き保存に対応していません。"
    );
  }

  // IndexedDB トランザクションを開く前に ArrayBuffer へ変換する（Safari 対策＋トランザクション自動コミット防止）
  const [origBuffer, thumbBuffer] = await Promise.all([
    input.origBlob.arrayBuffer(),
    input.thumbBlob.arrayBuffer(),
  ]);

  const origType = input.origBlob.type || "image/webp";
  const thumbType = input.thumbBlob.type || "image/webp";
  const nowIso = new Date().toISOString();
  const draftId = input.id || crypto.randomUUID();

  const db = await openDraftsDb();
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index(OWNER_INDEX_NAME);

    const existingRecord = input.id
      ? ((await requestToPromise(store.get(draftId))) as
          | StoredPinDraftRecord
          | undefined)
      : undefined;

    if (!existingRecord) {
      const currentCount = await requestToPromise(
        index.count(IDBKeyRange.only(input.ownerKey))
      );
      if (currentCount >= MAX_DRAFTS_PER_USER) {
        tx.abort();
        throw new Error(
          `下書きは最大${MAX_DRAFTS_PER_USER}件まで保存できます。不要な下書きを削除してください。`
        );
      }
    }

    const createdAt = existingRecord?.createdAt ?? input.createdAt ?? nowIso;
    const record: StoredPinDraftRecord = {
      id: draftId,
      ownerKey: input.ownerKey,
      origBuffer,
      origType,
      thumbBuffer,
      thumbType,
      caption: input.caption,
      coords: {
        lat: input.coords.lat,
        lng: input.coords.lng,
      },
      isPublic: input.isPublic,
      selectedGroupIds: [...input.selectedGroupIds],
      lastStep: input.lastStep,
      dailyTopic: input.dailyTopic,
      createdAt,
      updatedAt: nowIso,
    };

    try {
      await Promise.all([
        requestToPromise(store.put(record)),
        transactionDone(tx),
      ]);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error(QUOTA_EXCEEDED_ERROR_MESSAGE);
      }
      throw err;
    }

    return {
      id: record.id,
      ownerKey: record.ownerKey,
      origBlob: new Blob([origBuffer], { type: origType }),
      thumbBlob: new Blob([thumbBuffer], { type: thumbType }),
      caption: record.caption,
      coords: record.coords,
      isPublic: record.isPublic,
      selectedGroupIds: record.selectedGroupIds,
      lastStep: record.lastStep,
      dailyTopic: record.dailyTopic,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw new Error(QUOTA_EXCEEDED_ERROR_MESSAGE);
    }
    throw err;
  } finally {
    db.close();
  }
}

export async function deletePinDraft(id: string): Promise<void> {
  if (!id || !isIndexedDbAvailable()) return;

  const db = await openDraftsDb();
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    await Promise.all([
      requestToPromise(store.delete(id)),
      transactionDone(tx),
    ]);
  } finally {
    db.close();
  }
}

export async function clearPinDraftsForOwner(ownerKey: string): Promise<void> {
  if (!ownerKey || !isIndexedDbAvailable()) return;

  const db = await openDraftsDb();
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const index = store.index(OWNER_INDEX_NAME);
    const keys = await requestToPromise(
      index.getAllKeys(IDBKeyRange.only(ownerKey))
    );
    await Promise.all([
      ...keys.map((key) => requestToPromise(store.delete(key))),
      transactionDone(tx),
    ]);
  } finally {
    db.close();
  }
}
