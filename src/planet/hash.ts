/** A 32-bit FNV-1a hash of a layer's bytes, as 8 hex digits: cheap proof that two planets are byte-identical. */
export function hashLayer(layer: ArrayBufferView): string {
  const bytes = new Uint8Array(layer.buffer, layer.byteOffset, layer.byteLength);
  let hash = 0x811C9DC5;
  for (const byte of bytes)
    hash = Math.imul(hash ^ byte, 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
