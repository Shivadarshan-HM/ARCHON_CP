import { type inspectModule } from './model'
export function ModuleInspector({
  info,
  folder,
  open,
}: {
  info: ReturnType<typeof inspectModule>
  folder: string
  open: (path: string) => void
}) {
  const used = info.files.slice(0, 3).filter((f) => f.usedBy > 0)
  return (
    <section className="module-info" aria-label="Module inspector">
      <p>{info.languages.map(([lang, count]) => lang + ' · ' + count).join('  /  ')}</p>
      {used.length ? (
        <>
          <small>Most imported files</small>
          {used.map((f) => (
            <button
              key={f.path}
              title={f.path}
              aria-label={'Explore ' + f.path}
              onClick={() => open(f.path)}
            >
              <span>{f.path.slice(folder.length)}</span>
              <b>
                {f.usedBy} {f.usedBy === 1 ? 'importer' : 'importers'}
              </b>
            </button>
          ))}
        </>
      ) : (
        <p>No other parsed files import these files.</p>
      )}
    </section>
  )
}
