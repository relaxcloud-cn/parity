import type { LiveRunSnapshot, ServiceChannelTelemetry } from "../../types/agui";

export function resolveActiveChannelIndices(
  channels: ServiceChannelTelemetry[],
  liveRun: LiveRunSnapshot | undefined,
  isBusy: boolean,
): number[] {
  if (!isBusy) return [];
  const phase = liveRun?.currentPhase ?? "";
  const indices: number[] = [];
  channels.forEach((ch, idx) => {
    if (ch.id === "llm_engine") indices.push(idx);
    if (
      ch.id === "feishu_service" &&
      (phase.includes("邮箱") || phase.includes("邮件") || phase.includes("审批"))
    ) {
      indices.push(idx);
    }
    if (ch.id === "ocr_engine" && phase.includes("识别")) {
      indices.push(idx);
    }
  });
  return indices;
}

export function FlowConnectorSvg({
  direction,
  activeIndices,
  readyIndices,
}: {
  direction: "in" | "out";
  activeIndices: number[];
  readyIndices: number[];
}) {
  const ys = [30, 100, 170];
  return (
    <svg
      viewBox="0 0 72 200"
      className="hidden h-[200px] w-16 shrink-0 lg:block"
      fill="none"
      aria-hidden="true"
    >
      {ys.map((y, idx) => {
        const d =
          direction === "in"
            ? `M 0 ${y} C 36 ${y}, 36 100, 72 100`
            : `M 0 100 C 36 100, 36 ${y}, 72 ${y}`;
        const active = activeIndices.includes(idx);
        const ready = readyIndices.includes(idx);
        return (
          <g key={y}>
            <path
              d={d}
              stroke={active ? "rgba(0,113,227,0.22)" : "rgba(0,0,0,0.08)"}
              strokeWidth={active ? 2.5 : 1.25}
              strokeLinecap="round"
            />
            {active ? (
              <>
                <path
                  d={d}
                  stroke="#0071e3"
                  strokeWidth={2}
                  strokeLinecap="round"
                  className="topology-dash-active"
                />
                <circle r="3" fill="#0071e3">
                  <animateMotion dur="1.15s" repeatCount="indefinite" path={d} />
                </circle>
              </>
            ) : (
              ready && (
                <>
                  <path
                    d={d}
                    stroke="rgba(0,113,227,0.26)"
                    strokeWidth={1.25}
                    strokeLinecap="round"
                    className="topology-dash-idle"
                  />
                  <circle r="2" fill="rgba(0,113,227,0.45)">
                    <animateMotion
                      dur={`${3.4 + idx * 0.6}s`}
                      begin={`${idx * 0.9}s`}
                      repeatCount="indefinite"
                      path={d}
                    />
                  </circle>
                </>
              )
            )}
          </g>
        );
      })}
    </svg>
  );
}
