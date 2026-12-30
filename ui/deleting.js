// Deleting scans, from the list and from a scan's own page.

import { attempt, confirmBox } from './dom.js';
import { piecesOf } from '../lib/project.js';

const names = (list) => list.slice(0, 5).map((p) => `“${p.meta.name}”`).join(', ') + (list.length > 5 ? ` and ${list.length - 5} more` : '');

/** Asks first. True when something was deleted; `all` = every scan on this device */
export async function deleteScans(list, all) {
  if (!list.length) return false;
  const one = list.length === 1, going = new Set(list.map((p) => p.id)), joined = list.some((p) => piecesOf(p, all).some((q) => !going.has(q.scan.id)));
  const text = `${one ? '' : `${names(list)}. `}The photos, the RTI and all settings are removed from this device. This can’t be undone.${joined ? ' Other scans of the same cloth stay, and so does an RTI you already joined from them.' : ''}`;
  if (!(await confirmBox(one ? `Delete ${names(list)}?` : `Delete ${list.length} scans?`, text, one ? 'Delete' : `Delete ${list.length} scans`))) return false;
  let gone = 0;
  await attempt(async () => { for (const p of list) { await p.remove(); gone++; } });
  return gone > 0;
}
