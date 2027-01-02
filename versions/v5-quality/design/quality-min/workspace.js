/* One independent local demo database. Snapshots and their decisions commit together. */
globalThis.openQualityWorkspace = async function () {
  const request = op => new Promise((resolve, reject) => {
    op.onsuccess = () => resolve(op.result);
    op.onerror = () => reject(op.error);
  });
  const open = indexedDB.open('shipcycle-quality-min', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('workspaces');
  const db = await request(open);
  const key = 'demo-v1';
  const initial = await request(db.transaction('workspaces').objectStore('workspaces').get(key));
  let revision = initial?.revision || 0;
  return {
    initial: initial?.data,
    save(data) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction('workspaces', 'readwrite');
        const store = tx.objectStore('workspaces');
        const current = store.get(key);
        current.onsuccess = () => {
          if ((current.result?.revision || 0) !== revision) {
            tx.abort();
            reject(new Error('其他页面已更新演示数据，请刷新后重试。'));
            return;
          }
          store.put({revision: revision + 1, data}, key);
        };
        tx.oncomplete = () => { revision++; resolve(); };
        tx.onabort = () => reject(new Error('浏览器无法保存本次修改，请检查可用空间。'));
      });
    },
  };
};
