// Find LF boundaries in UTF-8 before decoding. Preserve a non-initial BOM
// and trim only CRs belonging to CRLF, including at the end of a window.
export function previewLines(bytes: Uint8Array, start: number, end: number) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 1 ||
    end < start ||
    end - start > 18 ||
    bytes.includes(0)
  )
    throw Error('Invalid preview.')
  let from = 0
  for (let line = 1; line < start; line++) {
    const lf = bytes.indexOf(10, from)
    if (lf < 0) throw Error('Line outside file.')
    from = lf + 1
  }
  let to = from
  for (let line = start; line <= end; line++) {
    const lf = bytes.indexOf(10, to)
    if (lf < 0) {
      if (line !== end) throw Error('Line outside file.')
      to = bytes.length
    } else if (line === end) to = lf > to && bytes[lf - 1] === 13 ? lf - 1 : lf
    else to = lf + 1
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: start !== 1 })
    .decode(bytes.subarray(from, to))
    .replace(/\r\n/g, '\n')
}
