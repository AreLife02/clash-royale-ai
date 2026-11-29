const DATABASE_NAME = 'clash-royale-ai-replay-assets';
const STORE_NAME = 'frames';
const DATABASE_VERSION = 1;

let databasePromise: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Bu ortam kalıcı kare depolamayı desteklemiyor.'));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        databasePromise = undefined;
        reject(request.error ?? new Error('Kare depolama alanı açılamadı.'));
      };
      request.onblocked = () => {
        databasePromise = undefined;
        reject(new Error('Kare depolama alanı başka bir işlem tarafından kilitlendi.'));
      };
    });
  }
  return databasePromise;
}

export function imageDataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:(image\\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new Error('Geçersiz görüntü verisi.');
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: match[1] });
}

export async function saveFrameAsset(id: string, dataUrl: string): Promise<void> {
  if (!id.trim()) throw new Error('Kare kimliği boş olamaz.');
  const blob = imageDataUrlToBlob(dataUrl);
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(blob, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Kare kaydedilemedi.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Kare kaydı iptal edildi.'));
  });
}

export async function loadFrameAsset(id: string): Promise<Blob | null> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
    request.onerror = () => reject(request.error ?? new Error('Kare okunamadı.'));
  });
}

export async function deleteFrameAsset(id: string): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Kare silinemedi.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Kare silme işlemi iptal edildi.'));
  });
}

export async function clearFrameAssets(): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Kareler temizlenemedi.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Kare temizleme işlemi iptal edildi.'));
  });
}
