import { X } from 'lucide-react'
import ModalDialog from './ModalDialog'

export default function LiveTickerReports({ items, onClose }) {
  return (
    <ModalDialog onClose={onClose} aria-labelledby="live-reports-title" className="live-reports-dialog">
      <header className="live-reports-header">
        <h2 id="live-reports-title">Live reports</h2>
        <button type="button" onClick={onClose} autoFocus aria-label="Close live reports" className="live-reports-close">
          <X size={22} aria-hidden="true" />
        </button>
      </header>
      <ol className="live-reports-list">
        {items.map(item => (
          <li key={item.id} className="live-reports-item">
            <p>{item.text}</p>
            <p className="live-reports-details">{item.details}</p>
            <time dateTime={item.createdAt}>{item.time}</time>
          </li>
        ))}
      </ol>
    </ModalDialog>
  )
}
