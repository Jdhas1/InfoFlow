import { useEffect, useState } from "react";
import { AtlasView } from "./AtlasView";
import { HANDOFF_KEY, readHandoff } from "./handoff";

/** The Atlas on its own page (opened from Intake with "Open in a new tab"). */
export function AtlasPage() {
  const [data, setData] = useState(readHandoff);
  // Opening the Atlas again from Intake updates this tab too.
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === HANDOFF_KEY) setData(readHandoff()); };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  useEffect(() => { document.title = data ? `${data.name} · InfoMapper Atlas` : "InfoMapper Atlas"; }, [data]);
  return (
    <div className="atlas-page">
      {data ? <AtlasView data={data} /> : (
        <div className="atlas-empty" data-testid="atlas-missing">
          <div className="kicker">No map to show</div>
          <p>Open the Atlas from Map Intake: open a map, choose <strong>Map</strong>, then <strong>Open in a new tab</strong>.</p>
          <p><a href={location.pathname}>Go to Map Intake</a></p>
        </div>
      )}
    </div>
  );
}
