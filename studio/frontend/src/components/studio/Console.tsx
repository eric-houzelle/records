"use client";

import { memo, useRef, type CSSProperties, type Dispatch } from "react";
import { fmtDb, todb } from "@/lib/format";
import { audible, ch, grp, type MixAction } from "@/lib/mix";
import { GROUPS, type Channel, type ChannelMix, type GroupKey, type GroupMix, type MixState } from "@/lib/types";
import { useFrame } from "./context";
import { Fader, Knob, Meter } from "./controls";

const gc = (color: string) => ({ "--gc": color }) as CSSProperties;

interface StripProps {
  channel: Channel;
  index: number;
  state: ChannelMix;
  isAudible: boolean;
  allKeys: string[];
  dispatch: Dispatch<MixAction>;
}

const ChannelStrip = memo(function ChannelStrip({ channel: c, index, state, isAudible, allKeys, dispatch }: StripProps) {
  const color = GROUPS[c.group]?.color ?? "#999";
  const m = c.metrics;
  const title = `Niveau moyen : ${fmtDb(m.rel_db)} dB par rapport au mix · active ${m.active_pct} % du temps · crête ${fmtDb(m.peak_dbfs)} dBFS`
    + (c.hint ? `\n\n${c.hint}` : "");
  return (
    <div className={m.empty ? "strip dead" : "strip"} style={gc(color)} data-key={c.key}>
      <div className="scribble" title={title}>
        <span className="num">{String(index).padStart(2, "0")}</span>
        <span className="name">{c.name}</span>
      </div>
      <div className="badges">
        {m.empty && <span className="badge empty" title="Cette piste est quasi silencieuse sur ce morceau.">vide</span>}
        {m.clipped > 0 && (
          <span className="badge clip" title={`${m.clipped.toLocaleString("fr")} échantillons écrêtés à la séparation : leur excès est dans « Reste ».`}>écrête</span>
        )}
      </div>
      <Knob value={state.pan} color={color} onChange={(pan) => dispatch({ type: "channel", key: c.key, patch: { pan } })} />
      <div className="ms">
        <button className={state.mute ? "m on" : !isAudible ? "m implicit" : "m"} title="Muet"
          onClick={() => dispatch({ type: "toggleMute", key: c.key })}>M</button>
        <button className={state.solo ? "s on" : "s"} title="Solo · Alt+clic : solo exclusif"
          onClick={(e) => dispatch({ type: "solo", key: c.key, exclusive: e.altKey, keys: allKeys })}>S</button>
      </div>
      <div className="fadersec">
        <Fader db={state.db} onChange={(db) => dispatch({ type: "channel", key: c.key, patch: { db } })} />
        <Meter k={c.key} />
      </div>
      <div className={isAudible ? "dbval" : "dbval off"}>{fmtDb(state.db)}</div>
      <div className="lvl" title={title}>
        {fmtDb(m.rel_db, 0)} dB<br />{Math.round(m.active_pct)} % actif
      </div>
    </div>
  );
});

const BusStrip = memo(function BusStrip({ group, state, dispatch }: { group: GroupKey; state: GroupMix; dispatch: Dispatch<MixAction> }) {
  const g = GROUPS[group];
  return (
    <div className="strip bus" style={gc(g.color)}>
      <div className="scribble"><span className="num">BUS</span><span className="name">{g.name}</span></div>
      <div className="badges" />
      <div style={{ height: 55 }} />
      <div className="ms">
        <button className={state.mute ? "m on" : "m"} title="Couper tout le groupe"
          onClick={() => dispatch({ type: "group", key: group, patch: { mute: !state.mute } })}>M</button>
      </div>
      <div className="fadersec">
        <Fader db={state.db} title={`Bus ${g.name.toLowerCase()} : règle tout le groupe d'un coup`}
          onChange={(db) => dispatch({ type: "group", key: group, patch: { db } })} />
        <Meter k={`group:${group}`} />
      </div>
      <div className="dbval">{fmtDb(state.db)}</div>
      <div className="lvl">groupe</div>
    </div>
  );
});

function MasterStrip({ db, dispatch }: { db: number; dispatch: Dispatch<MixAction> }) {
  const peakEl = useRef<HTMLDivElement>(null);
  const clipL = useRef<HTMLDivElement>(null);
  const clipR = useRef<HTMLDivElement>(null);
  const peak = useRef(0);
  useFrame(({ levels }) => {
    const l = levels["master:L"] || 0, r = levels["master:R"] || 0;
    const pk = Math.max(l, r);
    if (pk > peak.current && peakEl.current) {
      peak.current = pk;
      const d = todb(pk);
      peakEl.current.textContent = `crête ${fmtDb(d)}`;
      peakEl.current.classList.toggle("hot", d > -0.1);
    }
    if (l >= 0.999) clipL.current?.classList.add("on");
    if (r >= 0.999) clipR.current?.classList.add("on");
  });
  const reset = () => {
    peak.current = 0;
    clipL.current?.classList.remove("on");
    clipR.current?.classList.remove("on");
    if (peakEl.current) { peakEl.current.textContent = "crête −∞"; peakEl.current.classList.remove("hot"); }
  };
  return (
    <div className="strip master" style={gc("#ff6b5e")}>
      <div className="scribble"><span className="num">SORTIE</span><span className="name">Master</span></div>
      <div className="masterleds">
        <div ref={clipL} className="clipled" title="Saturation gauche · clic pour effacer" onClick={reset} />
        <div ref={clipR} className="clipled" title="Saturation droite · clic pour effacer" onClick={reset} />
      </div>
      <div style={{ height: 55, display: "flex", alignItems: "center" }}>
        <div ref={peakEl} className="peakread" title="Crête maximale du master depuis l'ouverture · clic pour remettre à zéro" onClick={reset}>crête −∞</div>
      </div>
      <div className="ms" />
      <div className="fadersec">
        <Fader db={db} title="Master" onChange={(v) => dispatch({ type: "master", db: v })} />
        <Meter k="master:L" />
        <Meter k="master:R" />
      </div>
      <div className="dbval">{fmtDb(db)}</div>
      <div className="lvl">stéréo</div>
    </div>
  );
}

export function Console({ channels, groups, mix, allKeys, dispatch }: {
  channels: Channel[]; groups: GroupKey[]; mix: MixState; allKeys: string[]; dispatch: Dispatch<MixAction>;
}) {
  return (
    <div className="console">
      <div className="cheek" />
      {groups.map((g) => {
        const list = channels.filter((c) => c.group === g);
        return (
          <div key={g} className="bank" style={gc(GROUPS[g].color)}>
            <div className="bankname">{GROUPS[g].name}</div>
            <div className="strips">
              {list.map((c) => (
                <ChannelStrip key={c.key} channel={c} index={channels.indexOf(c) + 1} state={ch(mix, c.key)}
                  isAudible={audible(mix, channels, c.key)} allKeys={allKeys} dispatch={dispatch} />
              ))}
              {list.length > 1 && <BusStrip group={g} state={grp(mix, g)} dispatch={dispatch} />}
            </div>
          </div>
        );
      })}
      <div className="bank" style={gc("#ff6b5e")}>
        <div className="bankname">Sortie</div>
        <div className="strips"><MasterStrip db={mix.master.db} dispatch={dispatch} /></div>
      </div>
      <div className="cheek r" />
    </div>
  );
}
