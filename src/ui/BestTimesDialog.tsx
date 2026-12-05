import { PRESETS, type PresetName } from '../presets'
import type { BestTimes } from '../storage'
import { Dialog } from './Dialog'

type Props = {
  best: BestTimes
  onClose: () => void
  onReset: () => void
}

const ORDER: PresetName[] = ['beginner', 'intermediate', 'expert']

export function BestTimesDialog({ best, onClose, onReset }: Props) {
  return (
    <Dialog title="Best times" onClose={onClose}>
      <table className="times">
        <tbody>
          {ORDER.map((name) => (
            <tr key={name}>
              <th scope="row">{PRESETS[name].label}</th>
              <td>{best[name] == null ? '—' : `${best[name]}s`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onReset}>
          Reset
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  )
}
