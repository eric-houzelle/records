import demo from "@/assets/split-demo.json";
import { GROUPS, type GroupKey } from "@/lib/types";

/** A real song (its stored waveforms, about 70 s of it) unfolding from the mix
 *  into its 15 separated tracks, then folding back. CSS only; it stays unfolded
 *  for people who prefer reduced motion. */
export function SplitDemo() {
  return (
    <div className="split" style={{ "--n": demo.lanes.length } as React.CSSProperties} aria-hidden="true">
      <div className="split-mix">
        <span className="split-tag">Le morceau</span>
        <svg viewBox={`0 0 ${demo.bars} 100`} preserveAspectRatio="none"><path d={demo.mix} /></svg>
      </div>
      {demo.lanes.map((l, i) => (
        <div key={l.key} className="split-lane"
          style={{ "--c": GROUPS[l.group as GroupKey].color, "--i": i } as React.CSSProperties}>
          <span className="split-name">{l.name}</span>
          <svg viewBox={`0 0 ${demo.bars} 100`} preserveAspectRatio="none"><path d={l.d} /></svg>
        </div>
      ))}
      <div className="split-head" />
    </div>
  );
}
