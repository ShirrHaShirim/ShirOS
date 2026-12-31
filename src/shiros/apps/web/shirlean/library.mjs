// The only module is distributed with the kernel. A program cannot choose a
// URL, evaluate code or read local files. No I/O is needed for proof search.
const path = new URL('./ArrowCells.shir',import.meta.url);
async function readLibrary() {
  if (path.protocol === 'file:' && typeof process !== 'undefined' && process.versions?.node) {
    const {readFile} = await import('node:fs/promises');
    return readFile(path,'utf8');
  }
  const response = await fetch(path,{credentials:'same-origin',redirect:'error'});
  if (!response.ok) throw new Error('ArrowCells unavailable');
  return response.text();
}

export const arrowCellsSource = (await readLibrary().catch(() => '')).replace(/\r\n?/g,'\n');
