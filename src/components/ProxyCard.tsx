import { ProxyMethodRow } from './ProxyMethodRow'
import type { ProxyEntry } from '../types'

type ProxyCardProps = {
  entry: ProxyEntry
  defaultOpen?: boolean
}

export function ProxyCard({ entry, defaultOpen = false }: ProxyCardProps) {
  return (
    <details className="proxy-card" open={defaultOpen}>
      <summary className="proxy-card__summary">
        <div>
          <h3>{entry.title}</h3>
          {entry.note ? <p>{entry.note}</p> : null}
        </div>
        <span className="proxy-card__count">{entry.methods.length}</span>
      </summary>
      <div className="proxy-card__methods">
        {entry.methods.map((method) => (
          <ProxyMethodRow key={method.id} method={method} />
        ))}
      </div>
    </details>
  )
}
