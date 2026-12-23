import { lin } from "./format";
import type { Channel, ChannelMix, GroupMix, MixState } from "./types";

export const neutral = (): MixState => ({ channels: {}, groups: {}, master: { db: 0 } });
export const DEFAULT_CH: ChannelMix = { db: 0, pan: 0, mute: false, solo: false };
export const DEFAULT_GROUP: GroupMix = { db: 0, mute: false };

export const ch = (m: MixState, k: string): ChannelMix => m.channels[k] ?? DEFAULT_CH;
export const grp = (m: MixState, g: string): GroupMix => m.groups[g] ?? DEFAULT_GROUP;

export type MixAction =
  | { type: "channel"; key: string; patch: Partial<ChannelMix> }
  | { type: "toggleMute"; key: string }
  | { type: "solo"; key: string; exclusive: boolean; keys: string[] }
  | { type: "group"; key: string; patch: Partial<GroupMix> }
  | { type: "master"; db: number }
  | { type: "load"; state: MixState };

export function mixReducer(m: MixState, a: MixAction): MixState {
  switch (a.type) {
    case "channel":
      return { ...m, channels: { ...m.channels, [a.key]: { ...ch(m, a.key), ...a.patch } } };
    case "toggleMute":
      return { ...m, channels: { ...m.channels, [a.key]: { ...ch(m, a.key), mute: !ch(m, a.key).mute } } };
    case "solo": {
      const channels = { ...m.channels };
      if (a.exclusive) {
        const alone = ch(m, a.key).solo && a.keys.filter((k) => ch(m, k).solo).length === 1;
        for (const k of a.keys) channels[k] = { ...ch(m, k), solo: false };
        channels[a.key] = { ...ch(m, a.key), solo: !alone };
      } else channels[a.key] = { ...ch(m, a.key), solo: !ch(m, a.key).solo };
      return { ...m, channels };
    }
    case "group":
      return { ...m, groups: { ...m.groups, [a.key]: { ...grp(m, a.key), ...a.patch } } };
    case "master":
      return { ...m, master: { db: a.db } };
    case "load":
      return { ...neutral(), ...a.state };
  }
}

export const anySolo = (m: MixState, chans: Channel[]) => chans.some((c) => ch(m, c.key).solo);
export function audible(m: MixState, chans: Channel[], k: string) {
  const c = ch(m, k);
  return !c.mute && (!anySolo(m, chans) || c.solo);
}
export const chanGain = (m: MixState, chans: Channel[], k: string) => (audible(m, chans, k) ? lin(ch(m, k).db) : 0);
export const groupGain = (m: MixState, g: string) => (grp(m, g).mute ? 0 : lin(grp(m, g).db));

export function isNeutral(m: MixState, chans: Channel[]) {
  if (m.master.db !== 0) return false;
  for (const c of chans) {
    const s = ch(m, c.key);
    if (s.db !== 0 || s.pan !== 0 || s.mute || s.solo) return false;
    const g = grp(m, c.group);
    if (g.db !== 0 || g.mute) return false;
  }
  return true;
}

/** What the server needs to render the mix: one linear gain and pan per channel. */
export function renderPayload(m: MixState, chans: Channel[]) {
  const channels: Record<string, { gain: number; pan: number }> = {};
  for (const c of chans) channels[c.key] = { gain: chanGain(m, chans, c.key) * groupGain(m, c.group), pan: ch(m, c.key).pan };
  return { channels, master: lin(m.master.db) };
}
