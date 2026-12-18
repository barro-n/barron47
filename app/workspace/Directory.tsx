import { memo, useEffect, useState } from "react";
import { WorkspaceSnow } from "./WorkspaceSnow";

export const Clock = memo(function Clock() {
  const [now, setNow] = useState<Date>();
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="desk-clock">
      <i aria-hidden="true" />
      <WorkspaceSnow />
      <div>
        <strong>
          {now?.toTimeString().slice(0, 5) ?? "--:--"}
          <small>{now?.toTimeString().slice(6, 8) ?? "--"}</small>
        </strong>
        <span>
          {now?.toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
        </span>
      </div>
    </div>
  );
});
