import {randomUUID} from 'node:crypto';
import {loadDb, saveDb} from './store.mjs';
import {sendArrivalCard, isFeishuConfigured} from './feishu.mjs';

export function queueArrival(items) {
  if (!items.length || !isFeishuConfigured()) return;
  const id = randomUUID();
  loadDb().outbox[id] = {id,items,created:Date.now(),attempts:0,next:0};
}

let sending = false;
export async function flushOutbox(retry=false) {
  if (sending || !isFeishuConfigured()) return;
  sending = true;
  try {
    for (const job of Object.values(loadDb().outbox)) {
      if (!retry && (job.next>Date.now() || job.attempts>=6)) continue;
      const result = await sendArrivalCard(job.items);
      const db = loadDb();
      if (result.ok) delete db.outbox[job.id];
      else {
        const current = db.outbox[job.id];
        current.attempts++;
        current.next = Date.now() + Math.min(60,2**(current.attempts-1))*60000;
      }
      saveDb();
    }
  } finally { sending = false; }
}
