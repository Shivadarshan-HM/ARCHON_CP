// Embed the locally rendered JPEG in one landscape page. Offsets count bytes.
export function pdf(jpeg: Uint8Array, width: number, height: number) {
  const parts: BlobPart[] = []
  const offsets: number[] = []
  let length = 0
  function write(value: string) {
    const bytes = new TextEncoder().encode(value)
    parts.push(bytes)
    length += bytes.length
  }
  function object(n: number, body: string) {
    offsets.push(length)
    write(n + ' 0 obj\n' + body + '\n')
  }
  write('%PDF-1.4\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>\nendobj')
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj')
  object(
    3,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 440] /Resources << /XObject << /Map 4 0 R >> >> /Contents 5 0 R >>\nendobj',
  )
  object(
    4,
    '<< /Type /XObject /Subtype /Image /Width ' +
      width +
      ' /Height ' +
      height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
      jpeg.length +
      ' >>\nstream',
  )
  parts.push(new Uint8Array(jpeg))
  length += jpeg.length
  write('\nendstream\nendobj\n')
  const draw = 'q 800 0 0 440 0 0 cm /Map Do Q\n'
  object(5, '<< /Length ' + draw.length + ' >>\nstream\n' + draw + 'endstream\nendobj')
  const start = length
  write('xref\n0 6\n0000000000 65535 f \n')
  for (const offset of offsets) write(String(offset).padStart(10, '0') + ' 00000 n \n')
  write('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n')
  return new Blob(parts, { type: 'application/pdf' })
}
