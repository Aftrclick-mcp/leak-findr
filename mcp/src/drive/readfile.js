// Reads one export file from a download folder, whole, up to 50 MB. The same care as the drop-folder reader: a link is not followed, only a plain file is opened,
// the file read is the file the name still leads to afterwards, and no more than the cap plus one byte is ever read.
import fs from 'node:fs';
import path from 'node:path';

export const MAX_EXPORT = 50 * 1024 * 1024;
export const TOO_BIG = Symbol('too_big');

// Returns the text, TOO_BIG, or null (could not be read as a plain file).
export function readExport(dir, name) {
  if (typeof name !== 'string' || !name || name.length > 255 || /[\\/\0]/.test(name) || name.includes('..')) return null;
  const file = path.join(dir, name);
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); } catch { return null; }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.nlink > 1) return null;
    if (st.size > MAX_EXPORT) return TOO_BIG;
    const buf = Buffer.alloc(Math.min(st.size, MAX_EXPORT) + 1); let got = 0;
    for (;;) { const n = fs.readSync(fd, buf, got, buf.length - got, null); if (!n) break; got += n; if (got > MAX_EXPORT) return TOO_BIG; if (got === buf.length) break; }
    if (got > st.size) return null;                                   // it grew while it was read
    let now; try { now = fs.lstatSync(file); } catch { now = null; }
    if (!now || !now.isFile() || now.ino !== st.ino || now.dev !== st.dev) return null;
    return buf.subarray(0, got).toString('utf8');
  } finally { fs.closeSync(fd); }
}
