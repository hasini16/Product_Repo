import { useState } from 'react'
import type { Insights } from '../../shared/types.ts'
import { plural, shortDate } from './lib.tsx'

export interface Bar { key: string; label: string; sub?: string; value: number; count: number; tone?: 'reach' | 'study' }

/** Horizontal bars in marks. Every value is printed, so the chart doubles as its own table. */
export function Bars({ rows, total }: { rows: Bar[]; total: number }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return (
    <ul className="bars">
      {rows.map(r => (
        <li key={r.key} tabIndex={0} aria-label={`${r.label}: ${plural(r.value, 'mark')} from ${plural(r.count, 'question')}`}>
          <span className="bar-label">{r.label}{r.sub && <small>{r.sub}</small>}</span>
          <span className="bar-track"><i className={r.tone ?? 'study'} style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <b>{r.value}</b>
          <span className="tip" aria-hidden="true">{plural(r.count, 'question')} · {total ? Math.round((r.value / total) * 100) : 0}% of marks lost</span>
        </li>
      ))}
    </ul>
  )
}

/** One mock's marks split into what was scored, what was in reach, and what needs study. */
export function ScoreBar({ score, inReach, max }: { score: number; inReach: number; max: number }) {
  const got = Math.max(0, score)
  const reach = Math.min(inReach, max - got)
  const study = Math.max(0, max - got - reach)
  const parts = [
    { key: 'got', label: 'Scored', value: got },
    { key: 'reach', label: 'In reach', value: reach },
    { key: 'study', label: 'Needs study or pacing', value: study },
  ]
  return (
    <div className="scorebar">
      <div className="segments" role="img" aria-label={parts.map(p => `${p.label} ${p.value}`).join(', ')}>
        {parts.filter(p => p.value > 0).map(p => <i key={p.key} className={p.key} style={{ flexGrow: p.value }} title={`${p.label}: ${p.value}`} />)}
      </div>
      <ul className="legend">{parts.map(p => <li key={p.key}><i className={p.key} />{p.label} <b>{p.value}</b></li>)}</ul>
    </div>
  )
}

export function Trend({ points }: { points: Insights['trend'] }) {
  const [hover, setHover] = useState<number | null>(null)
  if (points.length < 2) return <p className="muted">Your score trend appears after two mocks.</p>
  const W = 640, H = 220, L = 40, R = 48, T = 16, B = 30
  const x = (i: number) => L + (i * (W - L - R)) / (points.length - 1)
  const y = (pct: number) => T + (1 - pct / 100) * (H - T - B)
  const last = points.length - 1
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.pct)}`).join('')
  const at = hover === null ? null : points[hover]
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - box.left) / box.width) * W
    setHover(Math.min(last, Math.max(0, Math.round(((px - L) / (W - L - R)) * last))))
  }
  return (
    <div className="trend">
      <svg viewBox={`0 0 ${W} ${H}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img"
        aria-label={`Score by mock: ${points.map(p => `${p.title} ${p.pct}%`).join(', ')}`}>
        {[0, 50, 100].map(v => (
          <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v}%</text></g>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="cross" />}
        <path d={`${path}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} className="area" />
        <path d={path} className="line" />
        {points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.pct)} r={hover === i ? 6 : 4.5} className="dot" />)}
        <text x={x(last) + 12} y={y(points[last].pct) + 5} className="end">{points[last].pct}%</text>
        <text x={x(0)} y={H - 8}>{shortDate(points[0].date)}</text>
        <text x={x(last)} y={H - 8} textAnchor="end">{shortDate(points[last].date)}</text>
      </svg>
      {at && <div className="trend-tip" style={{ left: `${(x(hover!) / W) * 100}%` }}><b>{at.score}/{at.max}</b> {at.title}<small>{shortDate(at.date)}</small></div>}
      <details><summary>Show as a table</summary>
        <div className="scroll"><table><thead><tr><th>Mock</th><th>Date</th><th className="num">Score</th><th className="num">%</th></tr></thead>
          <tbody>{points.map((p, i) => <tr key={i}><td>{p.title}</td><td>{shortDate(p.date)}</td><td className="num">{p.score}/{p.max}</td><td className="num">{p.pct}</td></tr>)}</tbody></table></div>
      </details>
    </div>
  )
}

export function InsightPanels({ insights: i }: { insights: Insights }) {
  return (
    <>
      <section className="card">
        <h2>Where your marks go</h2>
        <ul className="legend"><li><i className="reach" />In reach: no new learning needed</li><li><i className="study" />Needs study or pacing</li></ul>
        <Bars total={i.totalLost} rows={i.byReason.map(b => ({ key: b.key, label: b.label, value: b.marks, count: b.count, tone: b.inReach ? 'reach' : 'study' }))} />
      </section>
      <section className="card">
        <h2>Leakiest chapters</h2>
        <p className="muted">Marks lost, all mocks</p>
        <Bars total={i.totalLost} rows={i.byChapter.map(b => ({ key: b.key, label: b.label, sub: b.subject, value: b.marks, count: b.count }))} />
      </section>
      <section className="card wide"><h2>Mock scores</h2><p className="muted">Percent of maximum marks</p><Trend points={i.trend} /></section>
    </>
  )
}
