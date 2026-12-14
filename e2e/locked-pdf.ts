// A made-up PDF locked with a made-up password, built here so the tests need no fixture file and no PDF
// library: the standard security handler, revision 3 (RC4, 128-bit key), as in the PDF 1.7 spec, 7.6.3.
// Each page is a coloured box; nothing in it comes from a real document.
import { createHash } from "node:crypto";

const PAD = Buffer.from("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a", "hex");
const md5 = (...parts: Buffer[]) => createHash("md5").update(Buffer.concat(parts)).digest();

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const out = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

const padded = (password: string) => Buffer.concat([Buffer.from(password, "latin1"), PAD]).subarray(0, 32);
/** Revision 3 hashes 50 more times... */
const rehash = (h: Buffer) => {
  for (let i = 0; i < 50; i++) h = md5(h);
  return h;
};
/** ...and runs RC4 19 more times, with the key XOR the pass number. */
const rc4Twenty = (key: Buffer, data: Buffer) => {
  let out = rc4(key, data);
  for (let i = 1; i <= 19; i++) out = rc4(Buffer.from(key.map((b) => b ^ i)), out);
  return out;
};

export function lockedPdf(password: string, pages = 2): Buffer {
  const id = md5(Buffer.from("made-up file id"));
  const permissions = Buffer.alloc(4);
  permissions.writeInt32LE(-4); // everything allowed
  const owner = rc4Twenty(rehash(md5(padded(`${password}-owner`))).subarray(0, 16), padded(password));
  const key = rehash(md5(padded(password), owner, permissions, id)).subarray(0, 16);
  const user = Buffer.concat([rc4Twenty(key, md5(PAD, id)), Buffer.alloc(16)]);
  const objectKey = (n: number) => md5(key, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])).subarray(0, 16);

  const chunks: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Buffer) => {
    const bytes = typeof part === "string" ? Buffer.from(part, "latin1") : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (n: number, ...parts: (string | Buffer)[]) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    parts.forEach(push);
    push("\nendobj\n");
  };

  const pageId = (i: number) => 4 + i * 2;
  push("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${pages} >>`);
  object(3, `<< /Filter /Standard /V 2 /R 3 /Length 128 /P -4 /O <${owner.toString("hex")}> /U <${user.toString("hex")}> >>`);
  for (let i = 0; i < pages; i++) {
    const n = pageId(i);
    const content = rc4(objectKey(n + 1), Buffer.from(`0.2 0.4 0.8 rg 72 ${100 + (i % 10) * 60} 450 200 re f`, "latin1"));
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${n + 1} 0 R >>`);
    object(n + 1, `<< /Length ${content.length} >>\nstream\n`, content, "\nendstream");
  }
  const count = pageId(pages);
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Encrypt 3 0 R /ID [<${id.toString("hex")}> <${id.toString("hex")}>] >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}
