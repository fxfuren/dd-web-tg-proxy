import { ProxyCard } from './ProxyCard'
import type { ProxyGroup } from '../types'

type ProxyGroupSectionProps = {
  group: ProxyGroup
  defaultOpen?: boolean
}

export function ProxyGroupSection({
  group,
  defaultOpen = false,
}: ProxyGroupSectionProps) {
  return (
    <details className="group-section" open={defaultOpen}>
      <summary className="group-section__summary">
        <div>
          <h2>{group.title}</h2>
          {group.description ? <p>{group.description}</p> : null}
        </div>
        <div className="group-section__meta">
          {group.badge ? <span className="group-badge">{group.badge}</span> : null}
          <span className="group-count">{group.items.length}</span>
        </div>
      </summary>
      {group.items.length > 0 ? (
        <div className="group-grid">
          {group.items.map((entry, index) => (
            <ProxyCard key={entry.id} entry={entry} defaultOpen={index === 0} />
          ))}
        </div>
      ) : (
        <div className="empty-card">В этой группе пока нет доступных прокси.</div>
      )}
    </details>
  )
}
