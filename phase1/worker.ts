import { archive, github } from './input'
import { analyze, disposeParsers, progress, send } from './analysis'

self.onmessage = async ({ data }: { data: File | string }) => {
  try {
    progress('Checking input')
    const input =
      typeof data === 'string'
        ? await github(data, progress)
        : await archive(data, data.name)
    send({ result: await analyze(input) })
  } catch (error) {
    send({ error: error instanceof Error ? error.message : 'Analysis failed.' })
  } finally {
    disposeParsers()
  }
}
