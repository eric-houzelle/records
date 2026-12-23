"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { sleeve } from "@/lib/format";

// Cover images need the session token, so they are fetched and kept as object URLs.
const cache = new Map<string, Promise<string>>();
function coverUrl(id: string, version: number) {
  const key = `${id}:${version}`;
  let p = cache.get(key);
  if (!p) {
    p = api.cover(id).then((b) => URL.createObjectURL(b));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

function useCover(id: string | undefined, version: number | null | undefined) {
  const key = id && version ? `${id}:${version}` : null;
  const [got, setGot] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!key || !id || !version) return;
    let live = true;
    coverUrl(id, version).then((url) => { if (live) setGot({ key, url }); }, () => {});
    return () => { live = false; };
  }, [key, id, version]);
  return got && got.key === key ? got.url : null;
}

/** The track's cover: its own image when it has one, otherwise a sleeve drawn from
 *  the names (15 bars, one per separated track, in a color that belongs to the artist). */
export function Cover({ artist, title, mini = false, id, version }: {
  artist: string; title: string; mini?: boolean; id?: string; version?: number | null;
}) {
  const url = useCover(id, version);
  const { hue, bars } = sleeve(artist, title);
  return (
    <div className={mini ? "art mini" : "art"} style={{ "--h": hue } as React.CSSProperties}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private blob URL, nothing for next/image to optimize
        <img className="art-img" src={url} alt="" />
      ) : (
        <>
          <div className="art-bars" aria-hidden="true">
            {bars.map((b, i) => <i key={i} style={{ height: `${b * 100}%` }} />)}
          </div>
          {!mini && (
            <>
              <div className="art-artist">{artist || "—"}</div>
              <div className="art-title">{title}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}
