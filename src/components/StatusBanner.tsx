type StatusBannerProps = {
  tone: 'info' | 'success' | 'warning' | 'danger'
  message: string
}

const toneClasses: Record<StatusBannerProps['tone'], string> = {
  info: 'bg-state-info-bg text-state-info-text',
  success: 'bg-state-success-bg text-state-success-text',
  warning: 'bg-state-warning-bg text-state-warning-text',
  danger: 'bg-state-danger-bg text-state-danger-text',
}

export function StatusBanner({ tone, message }: StatusBannerProps) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border border-white/45 px-4 py-3 font-semibold ${toneClasses[tone]}`}
    >
      {message}
    </div>
  )
}
