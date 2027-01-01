// Highlight short single-line tokens as text. No HTML or source execution.
const pythonWords = new Set(
  'from import as if elif else def class return try except finally raise with for in while not and or is async await yield pass lambda break continue global nonlocal'.split(
    ' ',
  ),
)
const jsWords = new Set(
  'from import as if else function class return try catch finally throw for of in while async await yield break continue export default const let var new interface type extends implements public private readonly switch case typeof void fn func fun package use match impl struct trait pub mut val var enum record override internal static final abstract namespace using int float bool string println require let SELECT FROM CREATE TABLE JOIN WHERE INSERT UPDATE DELETE'.split(
    ' ',
  ),
)

export function highlight(text: string, python: boolean) {
  if (text.length > 2500) return text
  const words = python ? pythonWords : jsWords
  const pattern = python
    ? /(#.*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g
    : /(\/\/.*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([a-zA-Z_$][\w$]*)/g
  const parts = []
  let offset = 0
  for (const match of text.matchAll(pattern)) {
    const [token, comment, string, number] = match
    const end = match.index + token.length
    const tone = comment
      ? 'comment'
      : string
        ? 'string'
        : number
          ? 'number'
          : words.has(token)
            ? 'keyword'
            : text[end] === '('
              ? 'call'
              : undefined
    if (!tone) continue
    parts.push(
      text.slice(offset, match.index),
      <code key={match.index} data-token={tone}>
        {token}
      </code>,
    )
    offset = end
    if (parts.length >= 300) break
  }
  parts.push(text.slice(offset))
  return parts
}
