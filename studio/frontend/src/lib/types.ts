export type GroupKey = "vox" | "drums" | "inst" | "rest";

export interface Metrics {
  rel_db: number;
  peak_dbfs: number;
  clipped: number;
  active_pct: number;
  empty: boolean;
}

export interface Channel {
  key: string;
  name: string;
  group: GroupKey;
  file: string;
  hint: string;
  metrics: Metrics;
}

export interface Summary {
  frames: number;
  duration_s: number;
  mix_rms_dbfs: number;
  sum_error_dbfs: number;
}

export interface Progress {
  stage: string | null;
  stage_label?: string;
  step?: number;
  steps?: number;
  pct: number;
  eta_s: number | null;
  elapsed_s?: number;
}

export type TrackStatus = "queued" | "processing" | "ready" | "failed";

export interface TrackSummary {
  id: string;
  artist: string;
  title: string;
  origin: "upload" | "spike";
  status: TrackStatus;
  /** Version of the cover image (a timestamp), or null when the track has none. */
  cover: number | null;
  error: string | null;
  created: number;
  source_file: string;
  summary: Summary | null;
  channel_count: number;
  progress: Progress | null;
  queue_position?: number | null;
}

export interface Track extends Omit<TrackSummary, "channel_count"> {
  channels: Channel[];
  summary: Summary;
}

export type Peaks = Record<string, number[]>;

export interface Status {
  sample_rate: number;
  chunk_s: number;
  queue_length: number;
}

export interface ChannelMix { db: number; pan: number; mute: boolean; solo: boolean }
export interface GroupMix { db: number; mute: boolean }
export interface MixState {
  channels: Record<string, ChannelMix>;
  groups: Record<string, GroupMix>;
  master: { db: number };
}

export interface SavedMix { state: MixState; saved: number }

export const GROUPS: Record<GroupKey, { name: string; color: string }> = {
  vox: { name: "Voix", color: "#e8a33d" },
  drums: { name: "Batterie", color: "#e0564f" },
  inst: { name: "Instruments", color: "#4aa3df" },
  rest: { name: "Reste", color: "#9aa0a8" },
};
